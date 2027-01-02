import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { IDENTITY_SERVICE } from '../platform/tokens';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind } from '../communication/contracts/vocab';
import { MAX_NAME, MAX_VIEWS, parseImport, parseNewView, parseRename, sameContent, type ViewBody } from './schedule-view-rules';

export interface SavedViewDto {
  id: string;
  name: string;
  view: 'day' | 'week' | 'month';
  lists: Record<string, string[]>;
  scalars: Record<string, string>;
  clientKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ImportResult {
  /** Browser keys now on the server as new rows. */
  imported: string[];
  /** Browser keys that were already there (same key, or the same name and filters): nothing added. */
  existing: string[];
  /** Browser keys refused: `limit` (the person already has 50: keep it on the browser) or `invalid` (can never be stored). */
  skipped: { clientKey: string; reason: 'limit' | 'invalid' }[];
  views: SavedViewDto[];
}

type Row = {
  id: string; name: string; view: 'day' | 'week' | 'month'; lists: Record<string, string[]>; scalars: Record<string, string>;
  client_key: string | null; created_at: Date; updated_at: Date;
};
const COLS = Prisma.sql`id::text, name, view, lists, scalars, client_key, created_at, updated_at`;
const dto = (r: Row): SavedViewDto => ({
  id: r.id, name: r.name, view: r.view, lists: r.lists, scalars: r.scalars, clientKey: r.client_key,
  createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(),
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PD-38: saved schedule filters, per person. Only an active staff member has any, and only their own: every statement below is
 * keyed on the caller's staff id, so another person's id reads exactly like an unknown one (404). Nothing here is shared.
 */
@Injectable()
export class ScheduleViewsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
  ) {}

  private async owner(actorId: string): Promise<string> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF) throw new CommError(CommErrorCode.SCHEDULE_VIEW_NOT_FOUND, 'not found', 404);
    return actor.actorId;
  }

  private lock(tx: Prisma.TransactionClient, staffId: string) {
    return tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${'schedule_saved_view:' + staffId}, 0))`;
  }

  private list(tx: Prisma.TransactionClient | PrismaService, staffId: string): Promise<Row[]> {
    return tx.$queryRaw<Row[]>`select ${COLS} from chat.schedule_saved_view where staff_id = ${staffId}::uuid order by created_at, id`;
  }

  async mine(actorId: string): Promise<{ views: SavedViewDto[]; limits: { maxViews: number; maxNameLength: number } }> {
    const staffId = await this.owner(actorId);
    return { views: (await this.list(this.prisma, staffId)).map(dto), limits: { maxViews: MAX_VIEWS, maxNameLength: MAX_NAME } };
  }

  /** Returns the view and whether it was newly made (false: the same client key was already saved; nothing is added). */
  async create(actorId: string, raw: unknown): Promise<{ view: SavedViewDto; created: boolean }> {
    const body = parseNewView(raw);
    const staffId = await this.owner(actorId);
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, staffId);
      const rows = await this.list(tx, staffId);
      const same = body.clientKey ? rows.find((r) => r.client_key === body.clientKey) : undefined;
      if (same) return { view: dto(same), created: false };
      if (rows.length >= MAX_VIEWS) throw new CommError(CommErrorCode.SCHEDULE_VIEW_LIMIT, `at most ${MAX_VIEWS} saved views; delete one first`, 409);
      return { view: dto(await this.insert(tx, staffId, body)), created: true };
    });
  }

  private async insert(tx: Prisma.TransactionClient, staffId: string, b: ViewBody): Promise<Row> {
    const [row] = await tx.$queryRaw<Row[]>`
      insert into chat.schedule_saved_view (staff_id, name, view, lists, scalars, client_key)
      values (${staffId}::uuid, ${b.name}, ${b.view}, ${JSON.stringify(b.lists)}::jsonb, ${JSON.stringify(b.scalars)}::jsonb, ${b.clientKey})
      returning ${COLS}`;
    return row!;
  }

  /** The move-up of a browser's own list. Idempotent: running it again adds nothing. Partial: one refused view never stops the rest. */
  async importViews(actorId: string, raw: unknown): Promise<ImportResult> {
    const { valid, invalid } = parseImport(raw);
    const staffId = await this.owner(actorId);
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, staffId);
      const rows = await this.list(tx, staffId);
      const result: ImportResult = { imported: [], existing: [], skipped: invalid.map((clientKey) => ({ clientKey, reason: 'invalid' as const })), views: [] };
      for (const b of valid) {
        const key = b.clientKey!;
        const present = rows.some((r) => r.client_key === key)
          || rows.some((r) => sameContent({ name: r.name, view: r.view, lists: r.lists, scalars: r.scalars }, b));
        if (present) { result.existing.push(key); continue; }
        if (rows.length >= MAX_VIEWS) { result.skipped.push({ clientKey: key, reason: 'limit' }); continue; }
        rows.push(await this.insert(tx, staffId, b));
        result.imported.push(key);
      }
      result.views = rows.map(dto);
      return result;
    });
  }

  async rename(actorId: string, id: string, raw: unknown): Promise<SavedViewDto> {
    const name = parseRename(raw);
    const staffId = await this.owner(actorId);
    if (!UUID.test(id)) throw new CommError(CommErrorCode.SCHEDULE_VIEW_NOT_FOUND, 'not found', 404);
    const [row] = await this.prisma.$queryRaw<Row[]>`
      update chat.schedule_saved_view set name = ${name} where id = ${id}::uuid and staff_id = ${staffId}::uuid returning ${COLS}`;
    if (!row) throw new CommError(CommErrorCode.SCHEDULE_VIEW_NOT_FOUND, 'not found', 404);
    return dto(row);
  }

  async remove(actorId: string, id: string): Promise<void> {
    const staffId = await this.owner(actorId);
    if (!UUID.test(id)) throw new CommError(CommErrorCode.SCHEDULE_VIEW_NOT_FOUND, 'not found', 404);
    const n = await this.prisma.$executeRaw`delete from chat.schedule_saved_view where id = ${id}::uuid and staff_id = ${staffId}::uuid`;
    if (n === 0) throw new CommError(CommErrorCode.SCHEDULE_VIEW_NOT_FOUND, 'not found', 404);
  }
}
