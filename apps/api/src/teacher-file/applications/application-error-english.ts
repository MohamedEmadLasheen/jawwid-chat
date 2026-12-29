import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import { Request, Response } from 'express';
import { CommError } from '../../platform/errors';
import { CommErrorFilter } from '../../communication/api/http-exception.filter';

/** The English of every message the public application endpoints can answer (exact Arabic -> English). */
const EN: Record<string, string> = {
  'وظيفة غير صحيحة': 'This job is not valid',
  'انتهت صلاحية الصفحة، حدّثها وحاول مرة أخرى': 'This page expired. Refresh it and try again',
  'نوع الملف غير مدعوم. المسموح: صور وPDF وفيديو MP4 أو MOV أو WebM وملفات صوتية': 'This file type is not supported. Allowed: images, PDF, MP4/MOV/WebM video and audio files',
  'نوع الملف غير مدعوم. المسموح: صور وPDF وفيديو وملفات صوتية': 'This file type is not supported. Allowed: images, PDF, video and audio files',
  'حجم الملف غير صحيح': 'The file size is not valid',
  'سؤال غير صحيح': 'This question is not valid',
  'نوع الملف لا يناسب هذا السؤال': 'This file type does not fit this question',
  'الخدمة مشغولة الآن، حاول بعد قليل': 'The service is busy right now. Try again in a moment',
  'الملف ليس من النوع الذي اخترته': 'The file is not the type you chose',
  'لم يكتمل رفع الملف، أعد المحاولة': 'The upload did not finish. Try again',
  'أرسلت الطلب بسرعة كبيرة، حاول مرة أخرى': 'You sent the application too fast. Try again',
  'الملفات لم تعد متاحة، أعد رفعها': 'The files are no longer available. Upload them again',
  'يوجد طلب مفتوح بهذا البريد الإلكتروني بالفعل. راجع بريدك لتجد رابط متابعة الطلب.': 'There is already an open application with this email address. Check your inbox for the tracking link.',
  'لا يمكن إرسال إجابة على هذه المرحلة': 'You cannot send an answer at this stage',
  'لا توجد مهمة لهذا الطلب': 'There is no task for this application',
  'كثير من الملفات قيد الرفع، حاول بعد قليل': 'Too many files are uploading. Try again in a moment',
  'الإجابة أطول من المسموح': 'The answer is longer than allowed',
  'الرابط غير صحيح': 'The link is not valid',
  'عدد الروابط أكبر من المسموح': 'There are more links than allowed',
  'عدد الملفات أكبر من المسموح': 'There are more files than allowed',
  'اكتب إجابتك أو أرفق ملفًا أو رابطًا': 'Write your answer, or attach a file or a link',
  'وصلت إلى الحد الأقصى من الإجابات لهذه المهمة': 'You reached the maximum number of answers for this task',
  'اكتب الإجابة': 'Write the answer',
  'هذا الحقل مطلوب': 'This field is required',
  'اكتب رقمًا صحيحًا': 'Enter a valid number',
  'نشترط خبرة سنة واحدة على الأقل مع الطلاب الخليجيين': 'We need at least one year of experience with Gulf students',
  'اختر نعم أو لا': 'Choose yes or no',
  'اختر من القائمة': 'Choose from the list',
  'الملف لم يكتمل رفعه': 'The file did not finish uploading',
  'نوع الملف غير مناسب': 'The file type does not fit',
  'البريد الإلكتروني غير صحيح': 'The email address is not valid',
  'رقم الواتساب غير صحيح': 'The WhatsApp number is not valid',
  'اختر المادة': 'Choose the subject',
};

/** Translates one message; the size message carries a number. Anything unknown stays as it is (Arabic), never blank. */
export function englishMessage(ar: string): string {
  const hit = EN[ar];
  if (hit) return hit;
  const m = /^الملف أكبر من الحد المسموح \((\d+) ميجاباي/.exec(ar);
  return m ? `The file is larger than the allowed size (${m[1]} MB)` : ar;
}

/** The public application endpoints answer in English when the request says so (`?lang=en` or `Accept-Language: en`). */
@Catch(CommError)
export class PublicApplyErrorFilter extends CommErrorFilter {
  override catch(exception: CommError, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<Request>();
    const wantsEn = req?.query?.lang === 'en' || /^en\b/i.test(String(req?.headers?.['accept-language'] ?? ''));
    if (wantsEn) {
      exception.message = englishMessage(exception.message);
      const d = exception.detail as { fields?: Array<{ message?: string }> } | undefined;
      if (d && Array.isArray(d.fields)) for (const f of d.fields) if (typeof f?.message === 'string') f.message = englishMessage(f.message);
    }
    super.catch(exception, host);
  }
}
