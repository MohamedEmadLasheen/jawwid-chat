# Generated avatars ("Shamsa")

Samples of the pictures the server draws (apps/api/src/avatars). `contact-sheet.png` shows every sample on a light and a dark
background, large (512 px) above and small (144 px) below; `png/` holds the files. The single avatar slot stores the SMALL variant.

Samples: three Operations supervisors on different palette colours (sky, green, purple), child groups يوسف / ليلى / عبد الرحمن,
a group with no supervisor (teal), family groups of 2 and of 3 children (the same fixed emblem: three interlaced eight-point stars, no letters, so it never changes when a child is added or removed) and one with no supervisor, a teacher, a parent, a Sales staff member (star on Jawwid teal) and a management group (logo).

Regenerate: `cd apps/api && npx tsx <script that calls renderAvatarPng(spec, 'large' | 'small')>`; the specs are in
`test/unit/avatars/`. Fonts: Amiri Bold and Aref Ruqaa Bold (SIL OFL, `apps/api/assets/fonts/`).

## In-app check (390x844, light and dark)
Screenshots of Admin Web at phone width are in `in-app/` (chat list, headers for a single-child group, 2- and 3-child family groups and a logo room, parent profile, teacher file). The iOS Simulator run was not completed (see PR notes).
