/**
 * Which ready (library) stickers each kind of account may see and send. Decided by the owner on 2026-12-26.
 *
 *   staff (the supervisor, management, every staff account): the whole library, payment stickers included
 *   teacher: every still sticker EXCEPT the 115 in the "not for the teacher" list (the daily-homework sticker 115 IS allowed)
 *   parent and student (a family login): ONLY the 174 in the parent list
 *
 * The ids are the stable ids of the STILL stickers (`libraryKey`). An animated twin has the same id plus `-a` and always
 * follows its still twin. A library sticker that is in no list below (a new one) is for staff only until it is added here.
 * `audience` in the library file means who a sticker is addressed TO and is deliberately not used for this.
 */
export type StickerRole = 'staff' | 'teacher' | 'family';

const ids = (s: string): ReadonlySet<string> => new Set(s.split(/\s+/).filter(Boolean));

/**
 * The 174 still stickers a parent or a student may use. Everything about money is for staff only (owner, 2026-12-26): 221 "تم الدفع"
 * and 222 "أرسلت صورة التحويل" were in this list and are out of it, so the count went from 176 to 174.
 */
const FAMILY_STILL_IDS = ids(`
  1 1-b 2 3 3-b 4 5 5-b 6 7 7-b 13 13-b 14 17 17-b 101 102 105 107 107-f 134 139 140 196 196-f 197 197-f 198
  199 200 201 202 203 203-f 204 204-f 204-b 204-b-f 205 205-f 205-b 205-b-f 206 207 208 208-f 209 209-f 210
  210-f 211 211-f 212 212-f 213 213-f 214 215 216 216-f 216-b 216-b-f 217 217-f 218 218-f 219 219-f 220
  223 224 224-f 225 225-f 226 227 228 233 243 244 245 246 246-f 246-b 246-b-f 247 248 248-b 249 249-b 250
  251 252 252-b 253 253-f 253-b 253-b-f 254 254-b 255 255-b 256 256-b 257 258 259 260 261 262 263 263-b 264
  265 265-b 267 268 268-b 270 271 273 274 274-b 275 276 276-b 277 277-b 278 279 280 285 285-f 286 287 288
  288-f 289 290 291 292 293 294 295 296 297 298 299 300 301 302 303 304 305 306 307 308 309 310 311 312 313
  314 315 316 316-b 335 335-b 336 336-b 339 353 354
`);

/** The 499 still stickers a teacher may use: all 614 of the library minus the 115 that are not for the teacher. */
const TEACHER_STILL_IDS = ids(`
  1 1-b 2 3 3-b 4 5 5-b 6 7 7-b 8 8-f 8-b 8-b-f 9 9-f 10 10-f 11 11-f 12 12-f 13 13-b 14 15 15-f 16 16-f 16-b
  16-b-f 17 17-b 18 18-f 18-b 18-b-f 19 19-b 20 20-b 21 21-f 21-b 21-b-f 22 22-f 22-b 22-b-f 23 23-f 24 24-f
  24-b 24-b-f 25 25-f 25-b 25-b-f 26 26-f 27 27-f 28 29 29-b 30 30-b 31 32 33 34 35 35-f 36 36-f 36-b 36-b-f
  37 37-f 38 39 39-f 40 40-f 41 41-f 41-b 41-b-f 42 42-f 43 43-f 44 44-f 45 45-f 45-b 45-b-f 46 46-f 47 47-f
  48 48-f 48-b 48-b-f 49 49-b 50 50-f 51 52 53 54 55 56 57 58 58-f 59 59-f 60 60-f 61 61-f 62 63 63-f 64 64-f
  65 65-f 66 67 68 69 70 70-f 71 72 73 74 75 76 77 78 79 80 81 82 83 83-b 84 84-f 85 86 86-f 86-b 86-b-f 87
  87-b 88 88-f 88-b 88-b-f 89 89-f 90 90-f 91 91-f 92 92-f 93 94 95 95-b 96 96-f 97 97-f 98 99 99-b 100 100-f
  101 102 103 103-f 104 104-f 105 106 106-f 107 107-f 108 108-f 109 109-f 110 111 112 113 114 114-f 115 115-b
  116 116-f 116-b 116-b-f 117 117-f 118 119 120 121 122 123 124 125 134 136 136-f 137 138 139 140 141 142
  142-f 142-b 142-b-f 143 143-f 143-b 143-b-f 144 144-f 145 145-f 146 146-f 167 167-b 168 169 169-b 170 170-b
  171 172 172-f 173 174 174-b 175 176 177 178 178-f 179 180 180-f 181 181-f 188 189 189-f 231 233 234 236
  236-f 237 237-f 240 241 242 243 244 245 246 246-f 246-b 246-b-f 247 248 248-b 249 249-b 250 251 252 252-b
  253 253-f 253-b 253-b-f 254 254-b 255 255-b 256 256-b 257 258 259 260 261 262 263 263-b 264 265 265-b 266
  266-f 267 268 268-b 269 270 271 272 273 274 274-b 275 276 276-b 277 277-b 278 279 280 281 281-f 281-b
  281-b-f 282 283 283-b 284 285 285-f 286 287 288 288-f 289 290 291 292 293 294 295 296 297 298 299 300 301
  302 303 304 305 306 307 308 309 310 311 312 313 314 315 316 316-b 317 317-b 318 319 320 320-b 321 322 322-b
  323 323-b 324 325 326 327 328 329 330 331 331-b 332 333 334 335 335-b 336 336-b 337 337-b 338 339 340 341
  342 343 344 345 346 347 348 349 350 351 351-f 352 352-f 353 354 badge-surah-001 badge-surah-078
  badge-surah-079 badge-surah-080 badge-surah-081 badge-surah-082 badge-surah-083 badge-surah-084
  badge-surah-085 badge-surah-086 badge-surah-087 badge-surah-088 badge-surah-089 badge-surah-090
  badge-surah-091 badge-surah-092 badge-surah-093 badge-surah-094 badge-surah-095 badge-surah-096
  badge-surah-097 badge-surah-098 badge-surah-099 badge-surah-100 badge-surah-101 badge-surah-102
  badge-surah-103 badge-surah-104 badge-surah-105 badge-surah-106 badge-surah-107 badge-surah-108
  badge-surah-109 badge-surah-110 badge-surah-111 badge-surah-112 badge-surah-113 badge-surah-114 badge-juz-01
  badge-juz-02 badge-juz-03 badge-juz-04 badge-juz-05 badge-juz-06 badge-juz-07 badge-juz-08 badge-juz-09
  badge-juz-10 badge-juz-11 badge-juz-12 badge-juz-13 badge-juz-14 badge-juz-15 badge-juz-16 badge-juz-17
  badge-juz-18 badge-juz-19 badge-juz-20 badge-juz-21 badge-juz-22 badge-juz-23 badge-juz-24 badge-juz-25
  badge-juz-26 badge-juz-27 badge-juz-28 badge-juz-29 badge-juz-30
`);

/**
 * Everything about money (owner, 2026-12-26): the "payment reminder" and "thank you after payment" sections (149-166), "the
 * subscription is done" (187) and the parent's "paid" / "I sent the transfer" (221, 222). Staff only to see and send, and a
 * teacher or parent who RECEIVES one in a chat may see it there but never save it, favourite it or send it (a saved copy keeps
 * the id of its library original in `rootId`, so a copy is held to the same rule).
 */
const MONEY_STILL_IDS = ids(`
  149 150 151 151-b 152 153 154 155 156 157 158 159 159-b 160 161 162 163 163-b 164 165 166 187 187-b 221 222
`);

export function isMoneySticker(libraryKey: string | null | undefined): boolean {
  return !!libraryKey && MONEY_STILL_IDS.has(stillIdOf(libraryKey));
}

export const FAMILY_STICKER_COUNT = FAMILY_STILL_IDS.size;
export const TEACHER_STICKER_COUNT = TEACHER_STILL_IDS.size;

/** `204-b-f-a` follows `204-b-f`: the still twin's id. */
export function stillIdOf(libraryKey: string): string {
  return libraryKey.endsWith('-a') ? libraryKey.slice(0, -2) : libraryKey;
}

/** The sticker role of an actor kind; null for the system, which never uses the picker. */
export function stickerRoleOfActorKind(kind: string | null | undefined): StickerRole | null {
  if (kind === 'staff') return 'staff';
  if (kind === 'teacher') return 'teacher';
  if (kind === 'contact') return 'family';
  return null;
}

/** May an account of this role see and send this library sticker? Staff: always. A key in no list (a new sticker): staff only. */
export function libraryStickerAllowed(role: StickerRole, libraryKey: string | null): boolean {
  if (role === 'staff') return true;
  if (!libraryKey) return false;
  return (role === 'teacher' ? TEACHER_STILL_IDS : FAMILY_STILL_IDS).has(stillIdOf(libraryKey));
}
