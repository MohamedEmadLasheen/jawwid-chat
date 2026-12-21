# Generated avatars ("Shamsa")

Samples of the pictures the server draws (apps/api/src/avatars). `contact-sheet.png` shows every sample on a light and a dark
background, large (512 px) above and small (144 px) below; `png/` holds the files. The single avatar slot stores the SMALL variant.

Samples: three Operations supervisors on different palette colours (sky, green, purple), child groups يوسف / ليلى / عبد الرحمن,
a group with no supervisor (teal), a teacher, a parent, a Sales staff member (star on Jawwid teal) and a management group (logo).

Regenerate: `cd apps/api && npx tsx <script that calls renderAvatarPng(spec, 'large' | 'small')>`; the specs are in
`test/unit/avatars/`. Fonts: Amiri Bold and Aref Ruqaa Bold (SIL OFL, `apps/api/assets/fonts/`).
