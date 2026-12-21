/**
 * The colours of the generated avatars ("Shamsa").
 *
 * SUPERVISOR_COLOURS is the Admin Web supervisor palette (apps/admin-web/src/features/schedule/palette.tsx, the light-scheme
 * `fill` of each key). The server stores only the key (chat.staff_calendar_color); the hex lives here so a PNG can be drawn.
 * avatar-palette.spec.ts fails if the two tables drift. The four retired keys keep a colour so a row stored before they were
 * retired still draws, but they are never offered.
 */
export const BRAND = {
  teal: '#195766',
  tealDark: '#123F4A',
  gold: '#DEAA56',
  goldDark: '#B9853A',
  ivory: '#F7F1E3',
} as const;

export const SUPERVISOR_COLOURS: Readonly<Record<string, string>> = {
  sky: '#1f6fb5',
  green: '#2e7d32',
  purple: '#7a4cb0',
  teal: '#0f766e',
  amber: '#946200',
  indigo: '#3b4cb8',
  olive: '#617016',
  slate: '#52646b',
  // retired (never offered); kept so an old row still draws
  red: '#b3261e',
  peach: '#c2410c',
  pink: '#b0366b',
  brown: '#6d4c41',
};

/** The hex for a supervisor's colour key, or the Jawwid teal when she has none (or an unknown key). */
export function colourForKey(key: string | null | undefined): string {
  return (key && SUPERVISOR_COLOURS[key]) || BRAND.teal;
}
