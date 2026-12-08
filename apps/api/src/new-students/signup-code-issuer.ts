import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { FIRST_LOGIN_MAILER, sendWithin, type MailSender } from '../account-recovery/recovery-delivery';
import { PrismaService } from '../platform/prisma.service';
import { issueSignupCode, parentSignupMail } from '../platform/auth/parent-signup.service';

/**
 * The parent's sign-up code is issued WHEN THE ACADEMY REGISTERS THE FAMILY (owner, 2026-12-04), not when the parent
 * first taps a button and a supervisor then relays it. It is e-mailed to the parent's own address when the mail channel
 * is configured, and it is shown to the staff who may read it out (the family card in Admin Web) -- so it never arrives
 * by e-mail only, and a family whose mail did not arrive is one phone call away from signing up.
 *
 * Never throws: registration stands whether or not the code could be issued or sent.
 */
@Injectable()
export class SignupCodeIssuer {
  private readonly log = new Logger('SignupCodeIssuer');

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(FIRST_LOGIN_MAILER) private readonly mailer?: MailSender,
  ) {}

  /** Issue the code for the family account and e-mail it. Returns whether a code now exists. */
  async issueAndSend(account: { id: string; organizationId: string }, email: string): Promise<boolean> {
    let code: string;
    try {
      code = await issueSignupCode(this.prisma, account);
    } catch (e) {
      this.log.warn(`sign-up code not issued: ${e instanceof Error ? e.name : 'error'}`);
      return false;
    }
    if (this.mailer) {
      const sent = await sendWithin(this.mailer, email, parentSignupMail(code, email), 8_000);
      if (!sent.sent) this.log.warn(`sign-up code e-mail not sent (${sent.failure})`);
    }
    return true;
  }
}
