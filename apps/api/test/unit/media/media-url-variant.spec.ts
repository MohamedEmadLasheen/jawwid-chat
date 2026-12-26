import { MediaUrlSigner, type MediaVariant } from '../../../src/platform/media-url';

/** PD-90 PR 5: 'v' (a video sticker's clip) is a valid variant for stickers only; every other kind still knows 'o' and 't'. */
describe('media link variants', () => {
  const OLD = process.env.JWT_ACCESS_SECRET;
  beforeAll(() => { process.env.JWT_ACCESS_SECRET = 'x'.repeat(40); });
  afterAll(() => { if (OLD === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = OLD; });
  const signer = new MediaUrlSigner();
  const actor = '11111111-1111-4111-8111-111111111111';
  const id = '22222222-2222-4222-8222-222222222222';
  const claims = (kind: 'stickers' | 'attachments', variant: MediaVariant) => {
    const url = new URL(signer.url(kind, id, variant, actor, 600), 'https://x.test');
    return { kind, attachmentId: id, variant, actorId: actor, expires: Number(url.searchParams.get('e')), sig: url.searchParams.get('s')! };
  };

  it('accepts the clip variant for a sticker', () => {
    expect(signer.verify(claims('stickers', 'v'))).toBe(true);
  });
  it('refuses the clip variant for anything else, and a variant changed after signing', () => {
    expect(signer.verify(claims('attachments', 'v'))).toBe(false);
    expect(signer.verify({ ...claims('stickers', 'o'), variant: 'v' })).toBe(false);
    expect(signer.verify(claims('stickers', 'o'))).toBe(true);
    expect(signer.verify(claims('attachments', 't'))).toBe(true);
  });
});
