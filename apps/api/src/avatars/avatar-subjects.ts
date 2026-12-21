import { createHash } from 'node:crypto';
import { isOfferedPaletteKey } from '../calendar/palette';
import type { AvatarSpec } from './avatar-design';
import { BRAND, colourForKey } from './palette';

/**
 * Who gets which generated design (owner decisions, 2026-12). Pure: a subject in, a spec out.
 *
 *   staff, the official academy account ........ logo on ivory
 *   staff, any other (Operations supervisor, backup, Sales, Teachers Supervision, managers, super admin, ...) ...
 *       supervisor star; on HER palette colour when she has an offered one, on Jawwid teal otherwise
 *   teacher .................................... teacher shamsa
 *   parent (contact) ........................... parent
 *   a group of several children ................ family emblem on its primary supervisor's colour (teal with none), no letters
 *   a child / family / class / trial group ..... child group on its primary supervisor's colour (teal with none)
 *   a management / official / internal group ... logo on ivory
 */
export type AvatarSubject =
  | { kind: 'staff'; id: string; name: string; isOfficialAcademy: boolean; colourKey: string | null }
  | { kind: 'teacher'; id: string; name: string }
  | { kind: 'contact'; id: string; name: string }
  | { kind: 'conversation'; id: string; type: string; title: string | null; childName: string | null; severalChildren?: boolean; supervisorColourKey: string | null };

/** Group types that are the academy's own rooms, never about one child. */
export const LOGO_GROUP_TYPES: ReadonlySet<string> = new Set(['official', 'department_room', 'staff_group', 'teacher_supervision']);

/** The colour of a supervisor's key: only an offered key counts (a retired shade is "no colour"). */
export function supervisorColour(key: string | null | undefined): string {
  return key && isOfferedPaletteKey(key) ? colourForKey(key) : BRAND.teal;
}

export function specFor(s: AvatarSubject): AvatarSpec {
  switch (s.kind) {
    case 'staff':
      return s.isOfficialAcademy ? { design: 'logo' } : { design: 'star', colour: supervisorColour(s.colourKey), name: s.name };
    case 'teacher':
      return { design: 'teacher', name: s.name };
    case 'contact':
      return { design: 'parent', name: s.name };
    case 'conversation': {
      if (LOGO_GROUP_TYPES.has(s.type)) return { design: 'logo' };
      // More than one child: a fixed family emblem, no letters, nothing that changes when a child comes or goes.
      if (s.severalChildren) return { design: 'family', colour: supervisorColour(s.supervisorColourKey) };
      const name = (s.childName ?? s.title ?? '').trim();
      if (!name) return { design: 'logo' };
      return { design: 'child', colour: supervisorColour(s.supervisorColourKey), name };
    }
  }
}

/**
 * Bump when a design changes, so every generated avatar is regenerated once. It is part of the key below.
 */
export const AVATAR_DESIGN_VERSION = 1;

/**
 * A generated avatar's object key is `avatars/<kind>/<id>/<uuid>`, like every avatar key, with a DETERMINISTIC uuid: the hash
 * of the spec (version nibble 5). So "is this avatar up to date" is "does the stored key equal the key of the spec", with no
 * extra column, and the same inputs are the same key. An uploaded picture's uuid is a random v4: that is how a management-set
 * group picture is told apart from a generated one and is never overwritten by regeneration.
 */
export function generatedKey(kind: 'staff' | 'teacher' | 'contact' | 'conversation', id: string, spec: AvatarSpec): string {
  const h = createHash('sha256').update(JSON.stringify([AVATAR_DESIGN_VERSION, spec])).digest('hex');
  const uuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  return `avatars/${kind}/${id}/${uuid}`;
}

/** True for a key made by generatedKey (uuid version 5); false for an upload (uuid v4) and for null. */
export function isGeneratedKey(key: string | null | undefined): boolean {
  if (!key) return false;
  const last = key.split('/')[3];
  return !!last && last[14] === '5';
}
