import { Inject, Injectable, Logger } from '@nestjs/common';
import { FIRST_LOGIN_MAILER, sendWithin, type MailSender } from '../../account-recovery/recovery-delivery';

const MAIL_TIMEOUT_MS = 8_000;

/** PD-92: the stage e-mail. Plain text, the message and the tracking link. Never throws; says whether it went. */
@Injectable()
export class ApplicationMailer {
  private readonly log = new Logger('TeacherApplicationMail');
  constructor(@Inject(FIRST_LOGIN_MAILER) private readonly mailer: MailSender) {}

  get available(): boolean {
    return this.mailer.available;
  }

  async send(to: string, subject: string, text: string, ref: string): Promise<boolean> {
    const r = await sendWithin(this.mailer, to, { subject, text }, MAIL_TIMEOUT_MS);
    if (!r.sent) this.log.warn(`application e-mail ${ref} not sent: ${r.failure}`);
    return r.sent;
  }
}
