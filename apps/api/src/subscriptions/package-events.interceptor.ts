import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { mergeMap, type Observable } from 'rxjs';
import { SubscriptionEffects } from './subscription-effects.service';

/**
 * PD-63 stage 4: a renewal reopens a closed group in the request that brought it. The database already says "open" the
 * moment the ledger row commits (the state is computed); this posts the group's "reopened" line (and any other package
 * notice waiting) right after the write, instead of at the worker's next sweep. Every writer of the ledger -- staff, a
 * paid link, an instalment plan, the payment webhook -- already records its package event in its own transaction
 * (chat.refresh_learner_access), so one hook after any write request covers them all.
 *
 * Reads never run it. A failure never fails the request: the worker's sweep announces what is left.
 */
@Injectable()
export class PackageEventsInterceptor implements NestInterceptor {
  private readonly log = new Logger(PackageEventsInterceptor.name);

  constructor(private readonly effects: SubscriptionEffects) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const method = String(context.switchToHttp().getRequest<{ method?: string }>()?.method ?? 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next.handle();
    return next.handle().pipe(
      mergeMap(async (value) => {
        try {
          await this.effects.applyPackageEventsIfPending();
        } catch (e) {
          this.log.warn(`package notices left for the sweep: ${(e as Error).name}`);
        }
        return value;
      }),
    );
  }
}
