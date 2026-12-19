/** touchSession writes last_seen_at at most once a minute per session. */
import { AuthService } from '@platform/auth/auth.service';

function build() {
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = { session: { updateMany } };
  const svc = new AuthService(prisma as never, {} as never, {} as never);
  return { svc, updateMany };
}

describe('AuthService.touchSession throttle', () => {
  it('writes once, then skips within a minute without touching the database', async () => {
    const { svc, updateMany } = build();
    const t0 = 1_000_000;
    await svc.touchSession('s1', t0);
    await svc.touchSession('s1', t0 + 1_000);
    await svc.touchSession('s1', t0 + 59_999);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it('writes again after a minute', async () => {
    const { svc, updateMany } = build();
    const t0 = 1_000_000;
    await svc.touchSession('s1', t0);
    await svc.touchSession('s1', t0 + 60_000);
    expect(updateMany).toHaveBeenCalledTimes(2);
  });

  it('throttles per session', async () => {
    const { svc, updateMany } = build();
    await svc.touchSession('s1', 5_000_000);
    await svc.touchSession('s2', 5_000_001);
    expect(updateMany).toHaveBeenCalledTimes(2);
  });

  it('carries a SQL guard so concurrent processes cannot pile on one row', async () => {
    const { svc, updateMany } = build();
    const now = 9_000_000;
    await svc.touchSession('s1', now);
    const arg = updateMany.mock.calls[0][0];
    expect(arg.where.id).toBe('s1');
    expect(arg.where.OR).toEqual([{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(now - 60_000) } }]);
    expect(arg.data.lastSeenAt).toEqual(new Date(now));
  });

  it('swallows database errors', async () => {
    const { svc, updateMany } = build();
    updateMany.mockRejectedValueOnce(new Error('pool timeout'));
    await expect(svc.touchSession('s1', 1)).resolves.toBeUndefined();
  });
});
