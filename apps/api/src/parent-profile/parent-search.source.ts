import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import type { Actor } from '../platform/types';
import { ActorKind } from '../communication/contracts/vocab';
import { billingAccessOf, familyInScopeSql } from '../billing/billing-access';
import type { SearchHit, SearchStatus } from '../search/search-contract';
import { emailMatch, idMatch, nameMatch, nameRank, phoneMatch, stripeMatch, type ParsedSearch, type SearchFilters } from '../search/search-query';
import { bestMatch, whereAll, type SearchSource } from '../search/search-source';

/**
 * Detailed search, families and parents: exactly the families the Parents list shows this caller (billingAccessOf +
 * familyInScopeSql, the one rule of the Parents list, its count and the Parent Profile). Lives here because
 * chat.parent_file (phone, e-mail) is named only in src/parent-profile (parent-file-confinement.spec).
 *
 * One row per family. It matches by the family's name, a parent's name, phone (any format; last seven digits) or e-mail,
 * a child's name, an id, a Stripe reference, and the supervisor or Sales owner assigned. A phone is shown by its last
 * four digits only. The row opens the Parent Profile of the matched parent (or the family's first parent).
 */
@Injectable()
export class ParentSearchSource implements SearchSource {
  readonly type = 'family' as const;
  readonly keys = ['parents.view'] as const;

  constructor(private readonly prisma: PrismaService) {}

  async search(actor: Actor, q: ParsedSearch, f: SearchFilters, limit: number) {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return null;
    const scope = (await billingAccessOf(this.prisma, actor)).scope;
    if (!scope) return null;
    const org = actor.organizationId;

    const phone = Prisma.sql`pf.phone`;
    const branches = [
      { field: 'id', value: Prisma.sql`left(f.id::text, 8)`, rank: 1, where: idMatch(Prisma.sql`f.id`, q) },
      {
        field: 'stripe',
        value: Prisma.sql`(SELECT x.ref FROM (
            SELECT sc.stripe_customer_id AS ref, ${stripeMatch(Prisma.sql`sc.stripe_customer_id`, q) ?? Prisma.sql`FALSE`} AS hit FROM chat.stripe_customer sc WHERE sc.family_id = f.id
            UNION ALL SELECT p.stripe_payment_intent_id, ${stripeMatch(Prisma.sql`p.stripe_payment_intent_id`, q) ?? Prisma.sql`FALSE`} FROM chat.payment p WHERE p.family_id = f.id
            UNION ALL SELECT p.stripe_charge_id, ${stripeMatch(Prisma.sql`p.stripe_charge_id`, q) ?? Prisma.sql`FALSE`} FROM chat.payment p WHERE p.family_id = f.id
            UNION ALL SELECT p.stripe_customer_id, ${stripeMatch(Prisma.sql`p.stripe_customer_id`, q) ?? Prisma.sql`FALSE`} FROM chat.payment p WHERE p.family_id = f.id
          ) x WHERE x.hit LIMIT 1)`,
        rank: 1,
        where: q.stripe
          ? Prisma.sql`(EXISTS (SELECT 1 FROM chat.stripe_customer sc WHERE sc.family_id = f.id AND ${stripeMatch(Prisma.sql`sc.stripe_customer_id`, q)})
              OR EXISTS (SELECT 1 FROM chat.payment p WHERE p.family_id = f.id AND (${stripeMatch(Prisma.sql`p.stripe_payment_intent_id`, q)}
                OR ${stripeMatch(Prisma.sql`p.stripe_charge_id`, q)} OR ${stripeMatch(Prisma.sql`p.stripe_customer_id`, q)})))`
          : null,
      },
      { field: 'name', value: Prisma.sql`f.display_name`, rank: Prisma.sql`3 + ${nameRank(Prisma.sql`f.display_name`, q)}`, where: nameMatch(Prisma.sql`f.display_name`, q) },
      {
        field: 'child',
        value: Prisma.sql`(SELECT l.name FROM chat.learner l WHERE l.family_id = f.id AND l.purged_at IS NULL AND ${nameMatch(Prisma.sql`l.name`, q) ?? Prisma.sql`FALSE`} ORDER BY l.name LIMIT 1)`,
        rank: 8,
        where: q.words.length === 0 ? null : Prisma.sql`EXISTS (SELECT 1 FROM chat.learner l WHERE l.family_id = f.id AND l.purged_at IS NULL AND ${nameMatch(Prisma.sql`l.name`, q)})`,
      },
      {
        field: 'sales',
        value: Prisma.sql`(SELECT st.name FROM chat.family_sales_owner o JOIN chat.staff st ON st.id = o.staff_id WHERE o.family_id = f.id)`,
        rank: 9,
        where: q.words.length === 0 ? null : Prisma.sql`EXISTS (SELECT 1 FROM chat.family_sales_owner o JOIN chat.staff st ON st.id = o.staff_id WHERE o.family_id = f.id AND ${nameMatch(Prisma.sql`st.name`, q)})`,
      },
      {
        field: 'supervisor',
        value: Prisma.sql`(SELECT st.name FROM chat.learner l JOIN chat.learner_supervision ls ON ls.learner_id = l.id JOIN chat.staff st ON st.id = ls.supervisor_id
                            WHERE l.family_id = f.id AND ${nameMatch(Prisma.sql`st.name`, q) ?? Prisma.sql`FALSE`} LIMIT 1)`,
        rank: 9,
        where: q.words.length === 0 ? null : Prisma.sql`EXISTS (SELECT 1 FROM chat.learner l JOIN chat.learner_supervision ls ON ls.learner_id = l.id JOIN chat.staff st ON st.id = ls.supervisor_id
                            WHERE l.family_id = f.id AND l.purged_at IS NULL AND ${nameMatch(Prisma.sql`st.name`, q)})`,
      },
    ];
    // A parent: the row opens that parent's profile.
    const contactBranches = [
      { field: 'id', value: Prisma.sql`left(c.id::text, 8)`, rank: 1, where: idMatch(Prisma.sql`c.id`, q) },
      { field: 'phone', value: Prisma.sql`'…' || right(chat.phone_digits(${phone}), 4)`, rank: 2, where: phoneMatch(phone, q) },
      { field: 'email', value: Prisma.sql`pf.email`, rank: 3, where: emailMatch(Prisma.sql`pf.email`, q) },
      { field: 'parent', value: Prisma.sql`c.name`, rank: Prisma.sql`3 + ${nameRank(Prisma.sql`c.name`, q)}`, where: nameMatch(Prisma.sql`c.name`, q) },
    ].map((b) => ({ ...b, extra: Prisma.sql`c.id` }));

    const familyBest = bestMatch(branches);
    const contactBest = bestMatch(contactBranches);
    const rows = await this.prisma.$queryRaw<
      Array<{ family_id: string; family_name: string; contact_id: string; status: string; field: string; value: string; children: Array<{ id: string; name: string }> | null }>
    >`
      SELECT f.id AS family_id, f.display_name AS family_name,
             COALESCE(best.contact_id, first_contact.id) AS contact_id,
             COALESCE((SELECT CASE WHEN bool_or(s = 'active') THEN 'active' WHEN bool_or(s = 'trial') THEN 'trial'
                                   WHEN bool_or(s = 'paused') THEN 'paused' ELSE 'ended' END
                         FROM (SELECT chat.search_learner_status(l.id) AS s FROM chat.learner l WHERE l.family_id = f.id AND l.purged_at IS NULL) x
                       HAVING count(*) > 0), 'trial') AS status,
             best.field, best.value,
             (SELECT json_agg(json_build_object('id', k.id, 'name', k.name) ORDER BY k.name)
                FROM (SELECT l.id, l.name FROM chat.learner l WHERE l.family_id = f.id AND l.purged_at IS NULL ORDER BY l.name LIMIT 6) k) AS children
        FROM chat.family f
        CROSS JOIN LATERAL (SELECT c.id FROM chat.contact c WHERE c.family_id = f.id AND c.is_active AND c.purged_at IS NULL ORDER BY c.created_at, c.id LIMIT 1) first_contact
        CROSS JOIN LATERAL (
          SELECT field, value, rank, contact_id FROM (
            SELECT field, value, rank, NULL::uuid AS contact_id FROM ${familyBest} fb WHERE fb.field IS NOT NULL
            UNION ALL
            SELECT cb.field, cb.value, cb.rank, cb.contact_id
              FROM chat.contact c LEFT JOIN chat.parent_file pf ON pf.contact_id = c.id
             CROSS JOIN LATERAL ${contactBest} cb
             WHERE c.family_id = f.id AND c.is_active AND c.purged_at IS NULL AND cb.field IS NOT NULL
          ) u ORDER BY rank LIMIT 1) best
       WHERE f.organization_id = ${org}::uuid AND f.purged_at IS NULL
         AND ${familyInScopeSql(actor.actorId, scope, Prisma.sql`f.id`)}
         AND ${whereAll(this.filters(f))}
       ORDER BY best.rank, f.display_name, f.id
       LIMIT ${limit + 1}`;
    const hits: SearchHit[] = rows.slice(0, limit).map((r) => ({
      type: 'family',
      id: r.family_id,
      title: r.family_name,
      subtitle: null,
      status: r.status as SearchStatus,
      matched: { field: r.field as 'id' | 'name', value: r.value },
      path: `/parents/${r.contact_id}`,
      children: (r.children ?? []).map((c) => ({ id: c.id, name: c.name, path: `/students/${c.id}` })),
    }));
    return { hits, truncated: rows.length > limit };
  }

  private filters(f: SearchFilters): Prisma.Sql[] {
    const out: Prisma.Sql[] = [];
    const fam = Prisma.sql`f.id`;
    if (f.status) {
      out.push(Prisma.sql`COALESCE((SELECT CASE WHEN bool_or(s = 'active') THEN 'active' WHEN bool_or(s = 'trial') THEN 'trial'
                                   WHEN bool_or(s = 'paused') THEN 'paused' ELSE 'ended' END
                         FROM (SELECT chat.search_learner_status(l.id) AS s FROM chat.learner l WHERE l.family_id = ${fam} AND l.purged_at IS NULL) x
                       HAVING count(*) > 0), 'trial') = ${f.status}::text`);
    }
    if (f.supervisor) {
      out.push(Prisma.sql`(EXISTS (SELECT 1 FROM chat.learner l JOIN chat.learner_supervision ls ON ls.learner_id = l.id WHERE l.family_id = ${fam} AND ls.supervisor_id = ${f.supervisor}::uuid)
        OR EXISTS (SELECT 1 FROM chat.family_billing_supervision b WHERE b.family_id = ${fam} AND b.supervisor_id = ${f.supervisor}::uuid))`);
    }
    if (f.department) {
      out.push(Prisma.sql`(EXISTS (SELECT 1 FROM chat.learner l JOIN chat.learner_supervision ls ON ls.learner_id = l.id JOIN chat.department_member dm ON dm.staff_id = ls.supervisor_id
                                    WHERE l.family_id = ${fam} AND dm.department_id = ${f.department}::uuid)
        OR EXISTS (SELECT 1 FROM chat.family_sales_owner o JOIN chat.department_member dm ON dm.staff_id = o.staff_id WHERE o.family_id = ${fam} AND dm.department_id = ${f.department}::uuid))`);
    }
    return out;
  }
}
