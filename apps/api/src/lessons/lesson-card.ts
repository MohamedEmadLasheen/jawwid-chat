import { CardKind, LessonOutcome, RulingDecision } from '../communication/contracts/vocab';
import { performanceLabel, taskLabel, topicLabel } from './report-vocab';
import { surahOf } from '../materials/quran-surahs';
import { markerLine } from './length-marker';

export type CardLanguage = 'ar' | 'en';

/** PD-52: the longest parent's quote a shared-praise card shows (the feedback itself may hold 2000). */
export const PRAISE_QUOTE_MAX = 500;

/** At most `max` characters (code points, so an emoji is never split), with an ellipsis when cut. */
function clip(text: string, max: number): string {
  const chars = Array.from(text.trim());
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

/**
 * The plain-text body of a card message, in the family's language. A client
 * that knows cards draws `card.payload`; one that does not still shows this,
 * so a build that predates PD-11 reads a sensible message instead of nothing.
 *
 * Pure, and deliberately plain: no names of anyone but the learner, and no time
 * zone guessed for the reader (the card's own timestamps are what clients format).
 */
export function renderCardBody(kind: string, p: Record<string, unknown>, lang: CardLanguage): string {
  const ar = lang === 'ar';
  const learner = String(p.learnerName ?? '');
  const line = (label: string, value: unknown) =>
    value === null || value === undefined || value === '' ? null : `${label}: ${String(value)}`;
  const join = (...parts: Array<string | null>) => parts.filter((x): x is string => x !== null).join('\n');
  // PD-50: an excuse's category is the family's to read; the free text is not (PD-15).
  const category = line(ar ? 'السبب' : 'Reason', reasonWords(p, ar));

  switch (kind) {
    case CardKind.LESSON_REPORT:
      // PD-15: the teacher's private note is never on the card.
      return reportBody(p, ar, ar ? `📘 تقرير حصة ${learner}` : `📘 Lesson report — ${learner}`);
    case CardKind.LESSON_CORRECTED:
      return join(
        ar ? `✏️ تم تصحيح سجل حصة ${learner}` : `✏️ ${learner}'s lesson record was corrected`,
        line(ar ? 'السجل الآن' : 'Now recorded as', outcomeLabel(String(p.outcome ?? ''), String(p.apologyTiming ?? ''), ar)),
        p.outcome === LessonOutcome.HELD ? reportBody(p, ar, null) || null : null,
      );
    case CardKind.LESSON_COUNT_CHANGED: {
      // PD-63: what a supervisor decided about whether the lesson counts, and why. The reason is on the card by design.
      const counted = p.counted === true;
      const wasCounted = p.wasCounted === true;
      return join(
        counted
          ? ar ? `✅ حُسبت حصة ${learner} من الباقة` : `✅ ${learner}'s lesson is counted`
          : ar ? `↩️ لم تُحتسب حصة ${learner}` : `↩️ ${learner}'s lesson was not counted`,
        line(ar ? 'السبب' : 'Reason', reasonWords(p, ar)),
        line(ar ? 'ملاحظة' : 'Note', p.reason),
        !counted && wasCounted
          ? ar ? 'أُعيدت حصة واحدة إلى الباقة.' : 'One lesson was returned to the package.'
          : counted && !wasCounted
            ? ar ? 'خُصمت حصة واحدة من الباقة.' : 'One lesson was taken from the package.'
            : null,
      );
    }
    case CardKind.LESSON_LENGTH_CHANGED: {
      // PD-79: what a supervisor did to the lesson's length. No reason text: the family reads what changed, not why.
      const action = String(p.action ?? '');
      const minutes = Number(p.minutes ?? 0);
      const previous = Number(p.previousMinutes ?? 0);
      if (action === 'merge') {
        return join(
          ar ? `🔗 دُمجت حصة ${learner} مع الحصة التالية` : `🔗 ${learner}'s lesson was merged with the next one`,
          markerLine(p, ar),
          ar ? 'ستُحتسب حصتين من الباقة، وأُزيلت الحصة التالية من الجدول.' : 'It counts as two lessons of the package, and the next lesson was removed from the schedule.',
        );
      }
      if (action === 'extend') {
        return join(
          ar ? `⏱️ تغيّرت مدة حصة ${learner}` : `⏱️ ${learner}'s lesson length changed`,
          markerLine(p, ar),
          p.scope === 'rest'
            ? ar ? `تنطبق المدة الجديدة على ${String(p.lessons ?? '')} حصص من الباقة.` : `The new length applies to ${String(p.lessons ?? '')} lessons of the package.`
            : null,
          ar ? 'تُحتسب حصة واحدة من الباقة.' : 'It counts as one lesson of the package.',
        );
      }
      return join(
        ar ? `↩️ أُلغي تغيير مدة حصة ${learner}` : `↩️ The change to ${learner}'s lesson length was undone`,
        p.mergedLessonRestored === true
          ? ar ? 'عادت الحصة التالية إلى الجدول، وتُحتسب الحصة حصة واحدة.' : 'The next lesson is back on the schedule; this lesson counts as one.'
          : ar ? `عادت المدة إلى ${minutes} دقيقة بدل ${previous}.` : `The length is back to ${minutes} min (was ${previous}).`,
      );
    }
    case CardKind.LESSON_ABSENCE:
      return join(
        ar ? `⏰ لم يحضر ${learner} الحصة` : `⏰ ${learner} did not attend the lesson`,
        category,
        typeof p.lessonNumber === 'number' && typeof p.lessonTotal === 'number'
          ? ar ? `الحصة ${p.lessonNumber} من ${p.lessonTotal}` : `Lesson ${p.lessonNumber} of ${p.lessonTotal}`
          : null,
        line(ar ? 'ملاحظة' : 'Note', p.note),
        ar ? 'إذا كان هناك ظرف طارئ يمكنكم تقديم اعتذار متأخر.' : 'If there was an emergency, you can send a late apology.',
      );
    case CardKind.LESSON_APOLOGY:
      // A supervisor's excuse carries no reason (PD-15): only the family's own does.
      return p.timing === 'after_start'
        ? join(
            ar ? `🙏 سُجّل اعتذار ${learner} عن حصة اليوم بعد بدايتها` : `🙏 ${learner}'s absence from today's lesson is excused`,
            category,
            madeUpLine(p, ar),
          )
        : join(
            ar ? `🙏 لدى ${learner} عذر ولن يتمكن من حضور الحصة` : `🙏 ${learner} has an excuse and will not attend the lesson`,
            category,
            line(ar ? 'السبب' : 'Reason', p.reason),
            madeUpLine(p, ar),
          );
    case CardKind.LESSON_TEACHER_APOLOGY:
      // The teacher's reason is internal (PD-15): the family is told only that a make-up follows.
      return join(
        ar ? `🙏 اعتذر المعلم عن حصة ${learner}` : `🙏 The teacher cannot teach ${learner}'s lesson`,
        ar ? 'سيتم ترتيب حصة تعويضية.' : 'A make-up lesson will be arranged.',
      );
    // PD-70: a request is not an apology. It says what was asked and that nothing is decided; the decision follows.
    case CardKind.LESSON_APOLOGY_REQUESTED:
      return p.side === 'teacher'
        ? join(
            ar ? `📨 طلب المعلم الاعتذار عن حصة ${learner}` : `📨 The teacher asked to be excused from ${learner}'s lesson`,
            ar ? 'بانتظار موافقة الإدارة.' : 'Waiting for the supervision team.',
          )
        : join(
            ar ? `📨 طلب اعتذار عن حصة ${learner}` : `📨 Apology request for ${learner}'s lesson`,
            category,
            line(ar ? 'السبب' : 'Reason', p.reason),
            ar ? 'بانتظار موافقة الإدارة.' : 'Waiting for the supervision team.',
          );
    case CardKind.LESSON_APOLOGY_REJECTED:
      return join(
        ar ? `ℹ️ لم يُقبل طلب الاعتذار عن حصة ${learner}` : `ℹ️ The apology request for ${learner}'s lesson was not accepted`,
        line(ar ? 'ملاحظة' : 'Note', p.note),
        ar ? 'تبقى الحصة في موعدها.' : 'The lesson stays as scheduled.',
      );
    case CardKind.LESSON_CANCELLED:
      return p.outcome === LessonOutcome.TEACHER_NO_SHOW
        ? join(
            ar ? `⚠️ لم تُعقد حصة ${learner} لغياب المعلم` : `⚠️ ${learner}'s lesson did not take place: the teacher was absent`,
            ar ? 'سيتم ترتيب حصة تعويضية.' : 'A make-up lesson will be arranged.',
          )
        : join(
            ar ? `❌ أُلغيت حصة ${learner}` : `❌ ${learner}'s lesson was cancelled`,
            line(ar ? 'السبب' : 'Reason', p.reason),
          );
    case CardKind.LESSON_LATE_APOLOGY:
      return join(
        ar ? `🕊️ اعتذار متأخر عن حصة ${learner}` : `🕊️ Late apology for ${learner}'s lesson`,
        category,
        line(ar ? 'السبب' : 'Reason', p.reason),
        ar ? 'ستراجعه الإدارة.' : 'The supervision team will review it.',
      );
    case CardKind.LESSON_RULING:
      return join(
        p.decision === RulingDecision.EXCUSED
          ? ar ? `✅ قُبل الاعتذار عن حصة ${learner}` : `✅ The apology for ${learner}'s lesson was accepted`
          : ar ? `ℹ️ سُجّلت حصة ${learner} غيابًا` : `ℹ️ ${learner}'s lesson is recorded as an absence`,
        p.decision === RulingDecision.EXCUSED ? category : null,
        line(ar ? 'ملاحظة' : 'Note', p.note),
        p.decision === RulingDecision.EXCUSED && typeof p.madeUp === 'boolean' ? madeUpLine(p, ar) : null,
      );
    case CardKind.LESSON_SCHEDULED:
      // The time is the card's own startsAt, which clients draw in the reader's zone.
      return ar ? `📅 أُضيفت حصة جديدة لـ ${learner}` : `📅 A new lesson was added for ${learner}`;
    case CardKind.LESSON_MOVED:
      // The times are the card's own timestamps, which clients draw in the reader's zone.
      return ar ? `📅 تغيّر موعد حصة ${learner}` : `📅 ${learner}'s lesson was moved`;
    case CardKind.LESSON_UNSCHEDULED:
      return ar
        ? `📅 لا يستطيع المعلم الجديد حضور إحدى حصص ${learner} في موعدها؛ ستحدد الإدارة موعدًا جديدًا لها`
        : `📅 The new teacher cannot take one of ${learner}'s lessons at its time; the team will set a new time`;
    case CardKind.LESSON_MAKEUP_BOOKED:
      return ar ? `📅 تم تحديد موعد حصة تعويضية لـ ${learner}` : `📅 A make-up lesson is scheduled for ${learner}`;
    case CardKind.LESSON_MAKEUP_RESOLVED:
      return join(
        ar ? `ℹ️ تمت معالجة الحصة التي لم يقدمها المعلم لـ ${learner}` : `ℹ️ The lesson ${learner} missed through the teacher has been resolved`,
        line(ar ? 'الإجراء' : 'Action', makeupActionLabel(String(p.action ?? ''), ar)),
        line(ar ? 'ملاحظة' : 'Note', p.note),
      );
    case CardKind.SCHEDULE_CHANGE_REQUESTED:
      return join(
        ar ? `🗓️ طلب تغيير مواعيد حصص ${learner}` : `🗓️ Request to change ${learner}'s regular lesson times`,
        line(ar ? 'ملاحظة' : 'Note', p.note),
        ar ? 'ستراجعه الإدارة.' : 'The supervision team will review it.',
      );
    case CardKind.SCHEDULE_CHANGE_DECIDED:
      return join(
        p.decision === 'approved'
          ? ar ? `✅ تم اعتماد المواعيد الجديدة لحصص ${learner}` : `✅ ${learner}'s new regular lesson times are confirmed`
          : ar ? `ℹ️ لم يُعتمد طلب تغيير مواعيد ${learner}` : `ℹ️ The request to change ${learner}'s times was not approved`,
        line(ar ? 'ملاحظة' : 'Note', p.note),
      );
    case CardKind.LEARNER_TRANSFERRED:
      return ar
        ? `👋 سيدرّس ${String(p.teacherName ?? '')} ${learner} ابتداءً من الآن.`
        : `👋 ${String(p.teacherName ?? '')} will teach ${learner} from now on.`;
    case CardKind.LEARNER_HANDOVER:
      return join(
        ar ? `📝 انضم إليك ${learner}` : `📝 ${learner} is now your student`,
        line(ar ? 'المعلم السابق' : 'Previous teacher', p.fromTeacherName),
        line(ar ? 'ملاحظات التسليم' : 'Handover', p.handoverNote),
      );
    case CardKind.LEARNER_SUSPENDED:
      return p.kind === 'temporary'
        ? ar ? `⏸️ توقفت حصص ${learner} مؤقتًا حتى ${String(p.returnOn)}` : `⏸️ ${learner}'s lessons are paused until ${String(p.returnOn)}`
        : ar ? `⏹️ توقفت حصص ${learner}` : `⏹️ ${learner}'s lessons have stopped`;
    case CardKind.LEARNER_RETURN_SOON:
      return ar
        ? `🔔 تعود حصص ${learner} يوم ${String(p.returnOn)}`
        : `🔔 ${learner}'s lessons resume on ${String(p.returnOn)}`;
    case CardKind.LEARNER_RESUMED:
      return ar ? `▶️ عادت حصص ${learner}` : `▶️ ${learner}'s lessons have resumed`;
    case CardKind.TEACHER_BONUS:
      return join(ar ? '🏅 مكافأة' : '🏅 A bonus for you', line(ar ? 'السبب' : 'Reason', p.reason));
    // PD-52 (plan §11 c): the child's first name and the parent's words -- never the parent's name.
    // The quote is cut to PRAISE_QUOTE_MAX characters; the payload keeps the whole text.
    case CardKind.TEACHER_PRAISE_SHARED: {
      const quote = clip(String(p.body ?? ''), PRAISE_QUOTE_MAX);
      return join(
        ar ? `💐 ثناء من ولي أمر ${String(p.childFirstName ?? '')}` : `💐 Praise from ${String(p.childFirstName ?? '')}'s parent`,
        ar ? `«${quote}»` : `“${quote}”`,
      );
    }
    case CardKind.SUBSCRIPTION_GRACE:
      return ar
        ? `⏳ انتهت حصص اشتراك ${learner}. ${graceLeftLabel(Number(p.graceLeft), true)} حتى التجديد.`
        : `⏳ ${learner}'s subscription lessons are used up. ${graceLeftLabel(Number(p.graceLeft), false)} until renewal.`;
    case CardKind.SUBSCRIPTION_LOCKED:
      return join(
        ar ? `⏸️ توقّف حجز حصص جديدة لـ${learner}` : `⏸️ New lessons for ${learner} are paused`,
        lockReasonLines(p, ar),
        ar
          ? 'الحصص المحجوزة مسبقًا تُقام في موعدها. لحجز حصص جديدة، جدّدوا الاشتراك أو ادفعوا القسط من «الاشتراكات».'
          : 'Lessons already booked go ahead. To book new lessons, renew or pay the instalment in Subscriptions.',
      );
    case CardKind.LESSONS_PAUSED:
      // PD-30 D-3 (owner, 2026-11-06). The group card: the teacher reads it, so nothing financial.
      return ar
        ? `⏸️ توقّف حجز حصص جديدة لـ${learner} مؤقتًا. الحصص المحجوزة مسبقًا تُقام في موعدها، والمحادثة تبقى مفتوحة.`
        : `⏸️ New lessons for ${learner} are paused for now. Lessons already booked go ahead, and this chat stays open.`;
    case CardKind.SUBSCRIPTION_UNLOCKED:
      return ar ? `▶️ عادت الحصص الجديدة لـ${learner} إلى الجدول.` : `▶️ New lessons for ${learner} are back on the schedule.`;
    // PD-63 stage 4. Plain words, no code and no flag: what happened and what it means for the family. The group card is read
    // by the teacher too, so it carries nothing financial.
    case CardKind.PACKAGE_CLOSED:
      // PD-97 case B: one subject of a chat that holds several finished, the chat itself stays open for the others.
      if (p.chatStaysOpen === true) {
        return ar
          ? `🔒 انتهت حصص باقة ${learner}. تتوقف حصص هذه المادة فقط، وتبقى المحادثة مفتوحة لباقي المواد.`
          : `🔒 ${learner}'s package is finished. Only the lessons of this subject stop; this group stays open for the other subjects.`;
      }
      return ar
        ? `🔒 انتهت حصص باقة ${learner}. تبقى المحادثة للقراءة فقط للأسرة حتى تجديد الباقة، ولا تُحجز حصص جديدة.`
        : `🔒 ${learner}'s package is finished. The family can read this group but not write in it until the package is renewed, and no new lessons are booked.`;
    case CardKind.PACKAGE_REOPENED:
      return ar ? `🔓 جُدِّدت باقة ${learner}، وعادت المحادثة مفتوحة.` : `🔓 ${learner}'s package was renewed and this group is open again.`;
    case CardKind.PACKAGE_LAST_LESSON:
      return ar
        ? `⏳ بقيت حصة واحدة في باقة ${learner}. جدّدوا الباقة قبل ${String(p.renewByLabel ?? '')} حتى لا تتوقف المحادثة.`
        : `⏳ One lesson is left in ${learner}'s package. Renew before ${String(p.renewByLabel ?? '')} so the group does not close.`;
    case CardKind.RENEWAL_REQUESTED:
      return ar ? `🔁 طلب ولي الأمر تجديد اشتراك ${learner}.` : `🔁 The parent asked to renew ${learner}'s subscription.`;
    default:
      return ar ? 'تحديث على الحصة' : 'Lesson update';
  }
}

/**
 * PD-63 stage 3: the one sentence that says what became of an apologised lesson -- made up, or consumed because the month's
 * apology allowance was used. A card from before this field (no `madeUp`) reads as it always did: a make-up can be arranged.
 */
function madeUpLine(p: Record<string, unknown>, ar: boolean): string {
  if (p.madeUp === false) {
    return ar
      ? 'احتُسبت هذه الحصة من الباقة ولن تُعوَّض، لأن حدّ الاعتذارات المُعوَّضة لهذا الشهر قد استُنفد.'
      : 'This lesson counts toward the package and will not be made up, because this month\'s allowance of made-up apologies is used.';
  }
  return ar ? 'يمكن ترتيب حصة تعويضية بالاتفاق مع المعلم.' : 'A make-up lesson can be arranged with the teacher.';
}

/** PD-63 stage 2: a reason's words in the reader's language, from the labels the card carries (the table's, never a list here). */
function reasonWords(p: Record<string, unknown>, ar: boolean): string | null {
  const v = ar ? p.reasonLabelAr : p.reasonLabelEn;
  return typeof v === 'string' && v !== '' ? v : null;
}

/** PD-30: "2 grace lessons left" / "1 grace lesson left". */
function graceLeftLabel(n: number, ar: boolean): string {
  if (ar) return n === 1 ? 'تبقّت حصة سماح واحدة' : n === 2 ? 'تبقّت حصتا سماح' : `تبقّت ${n} حصص سماح`;
  return n === 1 ? '1 grace lesson left' : `${n} grace lessons left`;
}

/** PD-30: why a child's lessons are paused, one line per reason. */
function lockReasonLines(p: Record<string, unknown>, ar: boolean): string | null {
  const reasons = Array.isArray(p.reasons) ? p.reasons.map(String) : [];
  const lines: string[] = [];
  if (reasons.includes('balance')) lines.push(ar ? 'انتهت حصص الاشتراك' : 'The subscription\'s lessons are used up');
  if (reasons.includes('overdue')) {
    const label = String(p.instalmentLabel ?? '');
    const since = String(p.overdueSince ?? '');
    lines.push(ar ? `القسط ${label} متأخر منذ ${since}` : `Instalment ${label} overdue since ${since}`);
  }
  return lines.length ? lines.join('\n') : null;
}

/** The report's own lines, shared by the report card and a correction to held. */
function reportBody(p: Record<string, unknown>, ar: boolean, title: string | null): string {
  const list = (v: unknown, label: (code: string, ar: boolean) => string) =>
    Array.isArray(v) && v.length > 0 ? v.map((c) => label(String(c), ar)).join('، ') : null;
  const line = (label: string, value: unknown) =>
    value === null || value === undefined || value === '' ? null : `${label}: ${String(value)}`;
  const performance = typeof p.rating === 'number' ? performanceLabel(p.rating, ar) : null;
  return [
    title,
    // PD-79: a merged or extended lesson says so at the top of its report.
    markerLine(p, ar),
    // PD-30: "2 of 24" when the report kept its subscription's lessons.
    line(
      ar ? 'رقم الحصة' : 'Lesson no.',
      typeof p.lessonNumber === 'number' && typeof p.lessonTotal === 'number'
        ? ar ? `${p.lessonNumber} من ${p.lessonTotal}` : `${p.lessonNumber} of ${p.lessonTotal}`
        : p.lessonNumber,
    ),
    line(ar ? 'ما تمت دراسته' : 'Covered', list(p.coveredTopics, topicLabel)),
    line(ar ? 'التفاصيل' : 'Details', p.covered),
    line(ar ? 'مستوى الأداء' : 'Performance', performance),
    line(ar ? 'المطلوب للحصة القادمة' : 'For next lesson', list(p.nextTasks, taskLabel)),
    line(ar ? 'الواجب' : 'Homework', p.homework),
    line(ar ? 'تدريب هذا الأسبوع' : 'Practice this week', practiceLabel(p.practice, ar)),
  ].filter((x): x is string => x !== null).join('\n');
}

/** PD-29: a report's practice in one line -- "Al-Mulk 1–10، <item title>". */
function practiceLabel(v: unknown, ar: boolean): string | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const parts = v.map((raw) => {
    const p = (raw ?? {}) as Record<string, unknown>;
    if (p.kind === 'item') return String(p.title ?? '');
    const surah = surahOf(Number(p.surah));
    if (!surah) return '';
    const name = ar ? `سورة ${surah.nameAr}` : surah.nameEn;
    const whole = p.ayahFrom === 1 && p.ayahTo === surah.ayahCount;
    return whole ? name : `${name} ${String(p.ayahFrom)}–${String(p.ayahTo)}`;
  }).filter((x) => x !== '');
  return parts.length ? parts.join(ar ? '، ' : ', ') : null;
}

/** A lesson outcome as a family reads it. */
export function outcomeLabel(outcome: string, timing: string, ar: boolean): string {
  switch (outcome) {
    case LessonOutcome.HELD: return ar ? 'حضر الطالب' : 'The student attended';
    case LessonOutcome.STUDENT_NO_SHOW: return ar ? 'لم يحضر الطالب' : 'The student did not attend';
    case LessonOutcome.STUDENT_APOLOGY:
      return timing === 'after_start'
        ? ar ? 'عذر للطالب بعد بداية الحصة' : 'Student excused after the start'
        : ar ? 'عذر للطالب قبل بداية الحصة' : 'Student excused before the start';
    case LessonOutcome.TEACHER_APOLOGY: return ar ? 'اعتذار المعلم' : 'The teacher apologised';
    case LessonOutcome.TEACHER_NO_SHOW: return ar ? 'غياب المعلم' : 'The teacher was absent';
    case LessonOutcome.ADMIN_CANCELLED: return ar ? 'أُلغيت الحصة' : 'Cancelled';
    case LessonOutcome.VOIDED: return ar ? 'حُذفت الحصة من السجل' : 'Removed from the record';
    default: return outcome;
  }
}

function makeupActionLabel(action: string, ar: boolean): string {
  switch (action) {
    case 'substitute_teacher': return ar ? 'معلم بديل' : 'A substitute teacher';
    case 'family_credit': return ar ? 'رصيد للأسرة' : 'A credit to the family';
    case 'package_extension': return ar ? 'تمديد الباقة' : 'The package is extended';
    case 'waived': return ar ? 'لا حاجة لحصة تعويضية' : 'No make-up needed';
    default: return action;
  }
}
