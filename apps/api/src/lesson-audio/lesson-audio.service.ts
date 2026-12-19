import { Inject, Injectable, Optional } from '@nestjs/common';
import type { ObjectStorage } from '../communication/attachments/object-storage';
import { CommError, CommErrorCode } from '../platform/errors';
import { OBJECT_STORAGE } from '../platform/tokens';
import type { Actor } from '../platform/types';
import { lessonAudioAllowed, type LessonAudioViewer } from './lesson-audio-gate';
import { lessonAudioKey } from './lesson-audio-key';
import type { ClipRow, LessonAudioStore } from './lesson-audio.store';
import { lessonText, type LessonText } from './lesson-texts';
import { VOICE_SOURCES, familyLicence, lessonVoice, type VoiceSource } from './voice-sources';

export const LESSON_AUDIO_STORE = Symbol('LESSON_AUDIO_STORE');
/** The voices that may be served (voice-sources.ts); a token so a spec can record a licence. */
export const LESSON_VOICE_SOURCES = Symbol('LESSON_VOICE_SOURCES');
/** The lessons' approved text (lesson-texts.ts); a token so a spec can use an approved lesson. */
export const LESSON_TEXTS = Symbol('LESSON_TEXTS');
/** The ONE voice a lesson is served in (lesson-voices.json); a token so a spec can pin one. */
export const LESSON_VOICE_PINS = Symbol('LESSON_VOICE_PINS');
/** How long a signed clip URL stays valid: one sitting. */
export const LESSON_AUDIO_URL_TTL_SECONDS = 3600;
/** What the lesson engine receives (apps/lessons, message `jawwid:lesson-audio`). */
export interface LearnerClip {
  id: string;
  audio: { key: string; url: string; sha256: string; textSha256: string };
}

/**
 * The newest clip with its approvals complete, per string, among the clips of
 * its CURRENT text in the lesson's ONE voice -- unless a reviewer decided "no
 * audio" for that text, which wins over any clip (review of #254, P1).
 */
export function servedClip(clips: ReadonlyArray<ClipRow>, textSha256: string, voice: string | null, noAudio: boolean): ClipRow | null {
  if (noAudio || voice === null) return null;
  const ok = clips.filter((c) => c.textSha256 === textSha256 && c.state === 'approved' && `${c.vendor}:${c.voice}` === voice);
  return ok.length ? ok.reduce((a, b) => (b.createdAt > a.createdAt ? b : a)) : null;
}

/**
 * PD-48: lesson voice-over (docs/product/pd048-lesson-voice-over-design.md §7, §9).
 *
 * learnerAudio -- what a signed-in account hears in a lesson. FAIL CLOSED: a
 *   string gets a clip only if (1) it is in the lesson's approved text as the
 *   API was built with it, (2) a clip of exactly that text has two approvals
 *   from two people and no rejection or withdrawal, in THIS account's
 *   organization, and no reviewer decided "no audio" for that text, (3) its
 *   voice is the lesson's one pinned voice (lesson-voices.json) and listed in
 *   voice-sources.ts, and (4) the release gate lets THIS account hear that
 *   voice. Every URL is signed here, after those checks, for a key derived from
 *   the row: no request field names a key or a clip.
 *
 * (The reviewers' page and its routes were removed with the Lesson audio admin page, 2026-12.)
 */
@Injectable()
export class LessonAudioService {
  constructor(
    @Inject(LESSON_AUDIO_STORE) private readonly store: LessonAudioStore,
    @Optional() @Inject(OBJECT_STORAGE) private readonly storage: Pick<ObjectStorage, 'signedReadUrl'> | null = null,
    @Optional() @Inject(LESSON_VOICE_SOURCES) private readonly voices: ReadonlyMap<string, VoiceSource> = VOICE_SOURCES,
    @Optional() @Inject(LESSON_TEXTS) private readonly texts: (lesson: string) => LessonText | null = lessonText,
    @Optional() @Inject(LESSON_VOICE_PINS) private readonly pin: (lesson: string) => string | null = lessonVoice,
  ) {}

  // --- the learner ---------------------------------------------------------------

  async learnerAudio(lesson: string, actor: Actor): Promise<{ lesson: string; clips: LearnerClip[] }> {
    const text = this.textOf(lesson);
    if (!this.storage) return { lesson, clips: [] };
    const gate = await this.store.gate();
    const viewer: LessonAudioViewer = { kind: actor.kind, actorId: actor.actorId, staffRole: actor.staffRole };
    // Nobody at all: no query, no signing.
    if (!lessonAudioAllowed(gate, true, viewer)) return { lesson, clips: [] };
    // Testers hear an unapproved lesson file's clips (to check them in place); nobody else does.
    const tester = lessonAudioAllowed({ ...gate, audience: 'staff_test' }, false, viewer);
    if (!text.lessonApproved && !tester) return { lesson, clips: [] };
    // Organization-scoped: an account hears only its own organization's approved clips.
    const org = actor.organizationId;
    const voice = this.pin(lesson);
    if (!org || voice === null) return { lesson, clips: [] };
    const [all, decisions] = await Promise.all([this.store.clips(org, lesson), this.store.decisions(org, lesson)]);
    const silent = new Set(decisions.filter((d) => d.decision === 'no_audio').map((d) => `${d.stringId}:${d.textSha256}`));
    const byString = new Map<string, ClipRow[]>();
    for (const c of all) byString.set(c.stringId, [...(byString.get(c.stringId) ?? []), c]);
    const clips: LearnerClip[] = [];
    for (const s of text.strings.values()) {
      const c = servedClip(byString.get(s.id) ?? [], s.sha256, voice, silent.has(`${s.id}:${s.sha256}`));
      if (!c) continue;
      const source = this.voices.get(`${c.vendor}:${c.voice}`);
      if (!source) continue; // a voice taken out of voice-sources.ts is off for everyone
      if (!lessonAudioAllowed(gate, familyLicence(source) !== null, viewer)) continue;
      const key = lessonAudioKey(lesson, s.id, c.audioSha256);
      if (key !== c.objectKey) continue; // the stored key must be the derived one
      const url = await this.storage.signedReadUrl(key, LESSON_AUDIO_URL_TTL_SECONDS, { cacheControl: 'private, no-store' });
      clips.push({ id: s.id, audio: { key, url, sha256: c.audioSha256, textSha256: s.sha256 } });
    }
    return { lesson, clips };
  }

  private textOf(lesson: string): LessonText {
    const text = this.texts(lesson);
    if (!text) throw new CommError(CommErrorCode.LESSON_AUDIO_NOT_FOUND, `no lesson ${lesson} with voice-over`);
    return text;
  }
}
