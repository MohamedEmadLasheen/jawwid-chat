import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.provider';
import { AppConfigService } from '../../platform/app-config.service';

/**
 * Typing indicators are transient. They live in Redis with a TTL and are never
 * written to Postgres - a typing event is not a business record.
 *
 * Server-side debounce: repeated "typing" pings inside the TTL only refresh the
 * key, so a chatty client cannot amplify fan-out.
 *
 * PD-37: and a broadcast FLOOR. Stop-then-start toggling would otherwise
 * announce on every keystroke; a "started" goes out at most once per
 * BROADCAST_FLOOR_SECONDS per person per conversation.
 */
const BROADCAST_FLOOR_SECONDS = 3;

/** What the person is doing: writing text, or recording a voice note. */
export type TypingActivity = 'typing' | 'recording';

/** Anything but 'recording' is plain typing (an absent or unknown value, an old client). */
export function parseActivity(raw: unknown): TypingActivity {
  return raw === 'recording' ? 'recording' : 'typing';
}

/**
 * While someone keeps typing, "started" is re-announced this often. Clients
 * drop an indicator they have not heard about for realtime.typing_ttl_seconds
 * (in case a stop is lost), so a long burst of typing must keep saying so.
 */
const REANNOUNCE_SECONDS = 5;

@Injectable()
export class TypingService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: AppConfigService,
  ) {}

  private key(threadId: string, userId: string) {
    return `typing:${threadId}:${userId}`;
  }

  private floorKey(threadId: string, userId: string) {
    return `typing:floor:${threadId}:${userId}`;
  }

  private announcedKey(threadId: string, userId: string) {
    return `typing:announced:${threadId}:${userId}`;
  }

  /**
   * Returns true when this is a new typing state worth broadcasting. Costs two
   * Redis round trips and never a database read, so the gateway can call it
   * before it authorizes anything.
   */
  async start(threadId: string, userId: string, activity: TypingActivity = 'typing'): Promise<boolean> {
    const ttl = await this.config.get('realtime.typing_ttl_seconds');
    const key = this.key(threadId, userId);
    const created = await this.redis.set(key, activity, 'EX', ttl, 'NX');
    if (created === null) {
      // A change of activity (typing -> recording, or back) is announced at
      // once, whatever the floor and the re-announce interval say.
      const current = await this.redis.get(key);
      if (current !== null && current !== activity) {
        await this.redis.set(key, activity, 'EX', ttl);
        await this.redis.set(this.announcedKey(threadId, userId), '1', 'EX', REANNOUNCE_SECONDS);
        return true;
      }
      // Still typing: keep it alive, and say so again once REANNOUNCE_SECONDS
      // have passed since the last announcement -- never more often.
      await this.redis.expire(key, ttl);
      const due = await this.redis.set(this.announcedKey(threadId, userId), '1', 'EX', REANNOUNCE_SECONDS, 'NX');
      return due !== null;
    }
    const floor = await this.redis.set(this.floorKey(threadId, userId), '1', 'EX', BROADCAST_FLOOR_SECONDS, 'NX');
    if (floor === null) {
      // Announced moments ago. Forget this start, so the next ping after the
      // floor announces instead of being taken for "still typing".
      await this.redis.del(key);
      return false;
    }
    await this.redis.set(this.announcedKey(threadId, userId), '1', 'EX', REANNOUNCE_SECONDS);
    return true;
  }

  async stop(threadId: string, userId: string): Promise<boolean> {
    return (await this.stopped(threadId, userId)) !== null;
  }

  /** Like `stop`, but says which activity ended (null when nothing was announced). */
  async stopped(threadId: string, userId: string): Promise<TypingActivity | null> {
    const current = await this.redis.get(this.key(threadId, userId));
    const [removed] = await Promise.all([
      this.redis.del(this.key(threadId, userId)),
      this.redis.del(this.announcedKey(threadId, userId)),
    ]);
    return removed > 0 ? parseActivity(current) : null;
  }
}
