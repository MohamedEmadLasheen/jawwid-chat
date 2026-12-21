import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUPERVISOR_COLOURS } from '../../../src/avatars/palette';
import { PALETTE_KEYS, RETIRED_PALETTE_KEYS } from '../../../src/calendar/palette';

describe('generated avatars: the supervisor palette', () => {
  const web = readFileSync(join(__dirname, '../../../../admin-web/src/features/schedule/palette.tsx'), 'utf8');

  it('matches the Admin Web light fill of every offered key', () => {
    for (const key of PALETTE_KEYS.filter((k) => !(RETIRED_PALETTE_KEYS as readonly string[]).includes(k))) {
      const m = new RegExp(`\\b${key}: \\{ light: \\{ fill: '(#[0-9a-f]{6})'`, 'i').exec(web);
      expect(m?.[1]?.toLowerCase()).toBe(SUPERVISOR_COLOURS[key]!.toLowerCase());
    }
  });

  it('has a colour for every key the server knows', () => {
    for (const key of PALETTE_KEYS) expect(SUPERVISOR_COLOURS[key]).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
