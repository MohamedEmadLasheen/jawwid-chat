import { Inject, Injectable, Logger } from '@nestjs/common';
import type Stripe from 'stripe';
import { PrismaService } from '../platform/prisma.service';
import { CHAT_STRIPE_SYSTEM, STRIPE_GATEWAY, type StripeGateway } from './stripe.gateway';
import { isUuid } from '../communication/conversations/conversation.service';

export type ChargeOutcome = 'charge_recorded' | 'charge_needs_matching' | 'charge_refund_recorded' | 'already_recorded' | 'ignored';

/** The tag a charge gets: a subscription's first invoice is Sales, its renewals Operations, anything else follows the family's history. */
export function departmentForBillingReason(reason: string | null | undefined): 'sales' | 'operations' | null {
  if (reason === 'subscription_create') return 'sales';
  if (reason === 'subscription_cycle' || reason === 'subscription_update') return 'operations';
  return null;
}

/**
 * PD-75 phase 3: every Stripe charge reaches Chat. A charge Chat opened itself is a chat.payment already (this only fills its fee);
 * any other (a recurring monthly charge, a payment taken outside Chat's checkout) is kept in chat.stripe_charge: matched to a family
 * by the family id Chat put on the Stripe customer or charge, by the customer of an earlier payment, or by the parent's e-mail, and
 * otherwise left for the super admin to match. It is NOT a chat.payment: it credits no lessons and notifies no parent.
 * Off (and answering `ignored`) unless chat.config feature.money_in.ingest is true.
 */
@Injectable()
export class StripeChargeIntake {
  private readonly log = new Logger(StripeChargeIntake.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
  ) {}

  private async org(): Promise<string | null> {
    const [row] = await this.prisma.$queryRaw<{ id: string; on: boolean }[]>`
      select chat.default_organization_id()::text as id, chat.money_in_feature_on(chat.default_organization_id()) as on`;
    return row?.on ? row.id : null;
  }

  /** `charge.succeeded`. */
  async charge(charge: Stripe.Charge): Promise<ChargeOutcome> {
    const org = await this.org();
    if (!org) return 'ignored';
    if (!charge.paid || charge.status !== 'succeeded' || charge.amount <= 0) return 'ignored';
    const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id ?? null;

    // Chat's own checkout: it is (or will be) a chat.payment; the fee is filled by fillMissingFees.
    const own = await this.prisma.payment.findFirst({
      where: { OR: [{ stripeChargeId: charge.id }, ...(pi ? [{ stripePaymentIntentId: pi }] : [])] },
      select: { id: true },
    });
    if (own) {
      await this.fillFee('payment', own.id, charge.id);
      return 'already_recorded';
    }
    if (charge.metadata?.paymentRequestId || charge.metadata?.system === CHAT_STRIPE_SYSTEM) return 'ignored';

    const currency = charge.currency.toUpperCase();
    const email = charge.billing_details?.email ?? charge.receipt_email ?? null;
    const customer = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id ?? null;
    const invoiceId = typeof (charge as unknown as { invoice?: unknown }).invoice === 'string' ? (charge as unknown as { invoice: string }).invoice : null;
    let facts: Awaited<ReturnType<StripeGateway['chargeFacts']>> | null = null;
    if (this.stripe.checkoutAvailable) {
      try { facts = await this.stripe.chargeFacts(charge.id); } catch { this.log.warn('stripe charge: the fee could not be read yet; the sweep will retry'); }
    }
    const familyId = await this.match(org, charge.metadata?.familyId ?? null, customer, email);
    const tag = departmentForBillingReason(facts?.billingReason);
    const inserted = await this.prisma.$executeRaw`
      insert into chat.stripe_charge (organization_id, charge_id, payment_intent_id, customer_id, invoice_id, billing_reason, amount_minor, currency,
                                      paid_on, fee_minor, fee_currency, plan_months, payer_email, livemode, family_id, status, department)
      values (${org}::uuid, ${charge.id}, ${pi}, ${customer}, ${invoiceId}, ${facts?.billingReason ?? null}, ${charge.amount}, ${currency},
              (to_timestamp(${charge.created}) at time zone coalesce((select value #>> '{}' from chat.config where key = 'schedule.timezone'), 'Africa/Cairo'))::date,
              ${facts?.feeMinor ?? null}, ${facts?.feeCurrency ?? null}, ${facts?.planMonths ?? null}, ${email}, ${charge.livemode},
              ${familyId}::uuid, ${familyId ? 'matched' : 'needs_matching'},
              ${familyId ? (tag ?? (await this.defaultDepartment(familyId))) : null})
      on conflict (charge_id) do nothing`;
    if (inserted === 0) return 'already_recorded';
    await this.postPending(org);
    return familyId ? 'charge_recorded' : 'charge_needs_matching';
  }

  /** `charge.refunded` for a charge that is not a chat.payment: the new refunded amount becomes a refund row. null: not ours. */
  async refund(charge: Stripe.Charge): Promise<ChargeOutcome | null> {
    const org = await this.org();
    if (!org) return null;
    const [row] = await this.prisma.$queryRaw<{ id: string; refunded_minor: bigint }[]>`
      select id::text, refunded_minor from chat.stripe_charge where charge_id = ${charge.id}`;
    if (!row) return null;
    const delta = charge.amount_refunded - Number(row.refunded_minor);
    if (delta <= 0) return 'already_recorded';
    await this.prisma.$transaction([
      this.prisma.$executeRaw`
        insert into chat.stripe_charge_refund (organization_id, stripe_charge_id, stripe_refund_id, amount_minor)
        values (${org}::uuid, ${row.id}::uuid, ${`${charge.id}:${charge.amount_refunded}`}, ${delta}) on conflict (stripe_refund_id) do nothing`,
      this.prisma.$executeRaw`update chat.stripe_charge set refunded_minor = ${charge.amount_refunded} where id = ${row.id}::uuid`,
    ]);
    await this.postPending(org);
    return 'charge_refund_recorded';
  }

  /** Sales when this is the family's first paid subscription, else Operations (chat.money_in_default_department). */
  private async defaultDepartment(familyId: string): Promise<'sales' | 'operations'> {
    const [r] = await this.prisma.$queryRaw<{ d: 'sales' | 'operations' }[]>`select chat.money_in_default_department(${familyId}::uuid, null) as d`;
    return r!.d;
  }

  /** The family a charge belongs to, or null: Chat's own family id on the charge, an earlier payment of the same customer, a parent's e-mail. */
  private async match(org: string, metaFamily: string | null, customer: string | null, email: string | null): Promise<string | null> {
    if (metaFamily && isUuid(metaFamily)) {
      const [f] = await this.prisma.$queryRaw<{ id: string }[]>`select id::text from chat.family where id = ${metaFamily}::uuid and organization_id = ${org}::uuid and purged_at is null`;
      if (f) return f.id;
    }
    if (customer) {
      const rows = await this.prisma.$queryRaw<{ family_id: string }[]>`
        select distinct family_id::text from (
          select p.family_id from chat.payment p where p.stripe_customer_id = ${customer} and p.family_id is not null
          union all select c.family_id from chat.stripe_charge c where c.customer_id = ${customer} and c.family_id is not null and c.status = 'matched') x`;
      if (rows.length === 1) return rows[0]!.family_id;
    }
    if (email) {
      const rows = await this.prisma.$queryRaw<{ family_id: string }[]>`
        select distinct c.family_id::text from chat.contact c join chat.account a on a.id = c.account_id
         where lower(a.subject) = lower(${email}) and c.organization_id = ${org}::uuid and c.is_active and c.purged_at is null`;
      if (rows.length === 1) return rows[0]!.family_id;
    }
    return null;
  }

  private async fillFee(source: 'payment' | 'stripe', id: string, chargeId: string): Promise<void> {
    if (!this.stripe.checkoutAvailable) return;
    try {
      const facts = await this.stripe.chargeFacts(chargeId);
      if (facts.feeMinor === null || facts.feeCurrency === null) return;
      if (source === 'payment') {
        await this.prisma.$executeRaw`update chat.payment set stripe_fee_minor = ${facts.feeMinor}, stripe_fee_currency = ${facts.feeCurrency} where id = ${id}::uuid and stripe_fee_minor is null`;
      } else {
        await this.prisma.$executeRaw`update chat.stripe_charge set fee_minor = ${facts.feeMinor}, fee_currency = ${facts.feeCurrency} where id = ${id}::uuid and fee_minor is null`;
      }
    } catch {
      // Stripe unreachable: the sweep tries again.
    }
  }

  /** The sweep: fees still missing (Stripe had not settled the charge yet), then whatever is waiting to be posted. */
  async sweep(): Promise<{ fees: number; posted: number }> {
    const org = await this.org();
    if (!org) return { fees: 0, posted: 0 };
    const missing = await this.prisma.$queryRaw<{ source: 'payment' | 'stripe'; id: string; charge: string }[]>`
      (select 'payment' as source, id::text, stripe_charge_id as charge from chat.payment
        where method = 'card' and stripe_charge_id is not null and stripe_fee_minor is null and voided_at is null and recorded_at > now() - interval '60 days' limit 50)
      union all
      (select 'stripe', id::text, charge_id from chat.stripe_charge
        where status = 'matched' and fee_minor is null and created_at > now() - interval '60 days' limit 50)`;
    for (const m of missing) await this.fillFee(m.source, m.id, m.charge);
    return { fees: missing.length, posted: await this.postPending(org) };
  }

  /** Post what is waiting to the books; never throws (a payment is recorded whether or not the books take it yet). */
  async postPending(org?: string): Promise<number> {
    try {
      const o = org ?? (await this.org());
      if (!o) return 0;
      const [r] = await this.prisma.$queryRaw<{ posted: number }[]>`select posted from chat.money_in_post_pending(${o}::uuid)`;
      return r?.posted ?? 0;
    } catch (e) {
      this.log.warn(`money-in posting failed: ${(e as Error).name}`);
      return 0;
    }
  }
}
