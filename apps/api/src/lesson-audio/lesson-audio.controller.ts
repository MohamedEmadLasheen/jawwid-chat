import { Controller, Get, Header, Param, UseFilters } from '@nestjs/common';
import { CurrentActor } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { ActionScope, RateLimited } from '../platform/auth/action-throttle.guard';
import { SelfService } from '../platform/permissions/route-access';
import type { Actor } from '../platform/types';
import { LessonAudioService } from './lesson-audio.service';

/**
 * PD-48: lesson voice-over (docs/product/pd048-lesson-voice-over-design.md §7.4, §9).
 * No route takes an object key: every URL is signed by the service after its checks.
 * The admin review routes (access, review, approve/reject/withdraw, decision) are gone
 * (2026-12, with the Lesson audio admin page); only the learner's list remains.
 */
@Controller('lesson-audio')
@UseFilters(CommErrorFilter)
export class LessonAudioController {
  constructor(private readonly audio: LessonAudioService) {}

  // -- the learner -------------------------------------------------------------

  /** A lesson's approved clips this account may hear, each a short-lived signed URL. */
  // PD-40: any signed-in account asks; the release gate decides -- self-service, as GET /quran/ayahs.
  @SelfService()
  @RateLimited(ActionScope.LESSON_AUDIO_READ)
  @Get(':lesson')
  @Header('Cache-Control', 'private, no-store')
  learner(@Param('lesson') lesson: string, @CurrentActor() actor: Actor) {
    return this.audio.learnerAudio(lesson, actor);
  }
}
