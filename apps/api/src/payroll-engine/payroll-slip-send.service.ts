import { Injectable } from '@nestjs/common';
import { ConversationService } from '../communication/conversations/conversation.service';
import { MessageService } from '../communication/messages/message.service';
import { closed, forbidden, invalid, parseMonth, parseText, parseUuid } from '../finance/finance-rules';
import { PayrollEngineService } from './payroll-engine.service';
import { canInputFor, parsePayeeKind } from './payroll-rules';

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'] as const;

/** "ديسمبر 2026" for a YYYY-MM month. */
export const monthLabelAr = (month: string): string => `${MONTHS_AR[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** The owner's exact wording (PD-82 part B). The name and the month are the only variables. */
const FIXED = (name: string, month: string): string =>
  `السلام عليكم ورحمة الله يا أ. ${name}، دي قسيمة مرتب شهر ${monthLabelAr(month)}. جزاك الله خيرًا على مجهودك مع طلاب جَوِّد، ونسأل الله يبارك لك في رزقك ووقتك. لو عندك أي استفسار عن أي سطر فيها، ابعتلنا هنا.`;

/** One warm sentence, only when the slip carries a KPI line and/or a grant (bonus) line; otherwise nothing. */
export const slipHighlightSentence = (lines: ReadonlyArray<{ key: string }>): string => {
  const kpi = lines.some((l) => l.key === 'kpi');
  const grant = lines.some((l) => l.key === 'bonus');
  if (kpi && grant) return 'تم إضافة KPIs ومنحة لحضرتك في القسيمة.';
  if (kpi) return 'تم إضافة KPIs لحضرتك في القسيمة.';
  if (grant) return 'تم إضافة منحة لحضرتك في القسيمة.';
  return '';
};

/** The owner's fixed text; with a KPI and/or grant line on the slip, one more sentence follows it (the fixed text is never changed). */
export const payslipMessage = (name: string, month: string, lines: ReadonlyArray<{ key: string }> = []): string => {
  const extra = slipHighlightSentence(lines);
  return extra ? `${FIXED(name, month)} ${extra}` : FIXED(name, month);
};

/**
 * PD-82 part B: "إرسال". The payslip image goes into the private (direct) conversation between the sender and the teacher or staff
 * member, through the ordinary chat path (the conversation service decides who may open it, the message service who may write and
 * validates the attachment). Two steps, because the chat upload is authorized per conversation: `open` returns the conversation and the
 * text; the client uploads the image there, then `send` posts it. Only an APPROVED or PAID payslip is sent (its numbers are frozen), by a
 * person who may enter inputs for that payee; never to oneself.
 */
@Injectable()
export class PayrollSlipSendService {
  constructor(
    private readonly engine: PayrollEngineService,
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
  ) {}

  private async target(actorId: string, rawKind: unknown, id: string, rawMonth: unknown) {
    const w = await this.engine.gate(actorId);
    parseUuid(id, 'id');
    const p = await this.engine.payeeOf(w, parsePayeeKind(rawKind), id);
    if (!canInputFor(w.viewer, p.dept, p)) throw forbidden('you do not send this person\'s payslip');
    if (p.id === actorId) throw invalid('you cannot send a payslip to yourself');
    const month = parseMonth(rawMonth).slice(0, 7);
    const { slip } = await this.engine.slip(actorId, p.kind, p.id, month);
    if (slip.status !== 'approved' && slip.status !== 'paid') throw closed('the owner must approve the payslip before it is sent');
    return { p, month, text: payslipMessage(p.name, month, slip.lines) };
  }

  /** Opens (or finds) the private conversation; returns it and the exact text the message will carry. */
  async open(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const t = await this.target(actorId, rawKind, id, body.month);
    const conv = await this.conversations.getOrCreateDirect(actorId, t.p.id);
    return { conversationId: conv.id, text: t.text };
  }

  /** Posts the image (already uploaded to the conversation `open` returned) with the text. Retry-safe through clientMessageId. */
  async send(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const t = await this.target(actorId, rawKind, id, body.month);
    const a = body.attachment && typeof body.attachment === 'object' ? (body.attachment as Record<string, unknown>) : null;
    if (!a || typeof a.objectKey !== 'string' || typeof a.byteSize !== 'number' || a.mimeType !== 'image/png') throw invalid('attachment must be the uploaded image/png');
    const conv = await this.conversations.getOrCreateDirect(actorId, t.p.id);
    const clientMessageId = body.clientMessageId === undefined ? undefined : parseText(body.clientMessageId, 'clientMessageId', 100);
    const sent = await this.messages.send({
      conversationId: conv.id,
      senderId: actorId,
      type: 'text',
      body: t.text,
      clientMessageId,
      attachments: [{
        kind: 'image', objectKey: a.objectKey, mimeType: 'image/png', byteSize: a.byteSize, originalName: `payslip-${t.month}.png`,
        width: typeof a.width === 'number' ? a.width : null, height: typeof a.height === 'number' ? a.height : null,
      }],
    });
    await this.engine.recordSent(actorId, t.p, t.month, sent.id);
    return { conversationId: conv.id, messageId: sent.id };
  }
}
