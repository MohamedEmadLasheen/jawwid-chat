import { Inject, Logger, OnModuleDestroy, Optional, UseFilters } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  MessageBody,
  ConnectedSocket,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { processErrorTracker } from '../../infra/observability/error-tracker';
import { WsErrorReportFilter } from '../../infra/observability/ws-error-report.filter';
import { AuthorizationService } from '../../platform/authorization.service';
import { Actor } from '../../platform/types';
import {
  CommEvent,
  CommEventName,
  CommEventPayloads,
  CONVERSATION_ACCESS_REVOKED,
  room,
} from '../contracts/events';
import { DeliveryAudience, RealtimePublisher } from './realtime.publisher';
import { isCountableReader } from '../messages/receipt-view';
import { parseActivity, TypingActivity, TypingService } from './typing.service';
import { RevocationConfirmer } from './revocation-confirmer.service';
import { realtimeMetrics } from '../../platform/realtime-metrics';
import { PresenceService } from './presence.service';
import { PresencePolicy } from './presence-policy';
import { MessageService } from '../messages/message.service';
import { ConversationService, isUuid } from '../conversations/conversation.service';
import { ActorKind, ReceiptState } from '../contracts/vocab';
import { AuthService } from '../../platform/auth/auth.service';
import { bearerToken } from '../../platform/auth/auth.guard';
import { ActionScope, actionRateLimitKey, configInteger } from '../../platform/auth/action-throttle.guard';
import { RATE_LIMIT_STORE, RateLimitStore } from '../../platform/auth/login-rate-limit';
import { AppConfigService, COMMUNICATION_CONFIG_DEFAULTS } from '../../platform/app-config.service';
import { FrameBudget } from './frame-budget';
import { DeliveryQueue, deliveryConcurrency } from './delivery-queue';
import {
  RealtimeRevocationHub,
  RevocationUnconfirmedError,
  type RealtimeRevocation,
} from '../../platform/realtime-revocation';

/**
 * RT-009: how often every open socket is re-validated. Bounds how long a change
 * no API call announces (a deactivation, a `can_message` withdrawal, a role
 * change, a removal made by sync) can keep a socket connected or in a room.
 */
export const REALTIME_REVALIDATE_INTERVAL_MS = 15_000;

/**
 * How long a socket's handshake may take to verify who it is (the token check
 * and the session re-check) before the connection is dropped and retried.
 */
export const REALTIME_HANDSHAKE_TIMEOUT_MS = 10_000;

/** Server-to-server events: "deliver this to YOUR sockets, after YOUR check". */
const NODE_THREAD = 'rt009:deliver-thread';
const NODE_USERS = 'rt009:deliver-users';
/**
 * PD-37: a thread delivery for part of the room (DeliveryAudience). A channel
 * of its own, not an extra argument on NODE_THREAD: a node from before PD-37
 * would ignore the argument and deliver to the whole room. On its own channel
 * such a node drops the event instead -- it fails closed.
 */
const NODE_THREAD_AUDIENCE = 'rt009:deliver-thread-audience';

/**
 * RT-009 COMPLETION BARRIER -- why the row locks are not enough on their own.
 *
 * A delivery decides under row locks and proves they are still held
 * (`stillHeld`) just before it emits. But the database can only vouch for the
 * moment it answered: if the connection is lost, or Prisma's timer rolls the
 * transaction back, AFTER that answer, the locks are released, a revocation
 * commits without waiting, and the decision is still in hand. Emits cannot be
 * part of a transaction, so no database lock can close that window.
 *
 * The node's own event loop can. Every node keeps a FENCE GENERATION. A
 * delivery takes it before reading anything and, after its last await, emits
 * only if it is unchanged -- synchronously, with no await until the last emit.
 * A revoking operation, after it commits, bumps the generation on every node
 * (`confirmRevoked`) and returns success only when each one has acknowledged.
 * A node acknowledges from a handler that bumps first and acks second, on the
 * same single thread as its deliveries: so either a delivery's emits completed
 * before that node acknowledged -- before the revocation could return -- or
 * the acknowledgement came first and the delivery's check refuses to emit. A
 * refused delivery is re-decided from scratch against the committed state.
 *
 * Which nodes must acknowledge comes from a registry of LEASES in Redis, not
 * from who happens to be subscribed: a node partitioned from Redis is still in
 * the registry until its lease runs out, so it cannot be silently skipped. A
 * node delivers only while it holds its own lease, with a margin, and a gap in
 * its lease voids every decision made before it.
 *
 * An EXPIRED lease is not proof that a node has stopped: a node suspended
 * between its final check and its emits (GC, SIGSTOP, a frozen container)
 * renews nothing, yet resumes mid-emit. So a revoker leaves an expired node
 * out only when that node's own Redis connection (named per node) is gone
 * too -- a suspended process keeps its TCP connections; a dead one does not.
 * This also makes an early expiry (a Redis clock jump) harmless for every
 * connected node. And a registry Redis has LOST (restart without persistence,
 * flush, eviction, failover) cannot vouch for who is missing from it, so a
 * registry younger than one lease is not trusted at all.
 */
const NODE_FENCE = 'rt009:fence';

/** A node's registration lives this long in Redis unless renewed. */
export const NODE_LEASE_MS = 30_000;
/**
 * A node stops delivering this long BEFORE its registration can expire, so a
 * revoker that no longer sees the node is never racing a node that still
 * thinks it may deliver. See the report's assumptions for what this bounds.
 */
export const NODE_LEASE_MARGIN_MS = 10_000;
export const NODE_LEASE_RENEW_MS = 5_000;
/** Each step of a confirmation; on expiry the revocation is NOT confirmed. */
const FENCE_STEP_TIMEOUT_MS = 6_000;
/** A delivery superseded this many times in a row is dropped (fail closed). */
const DELIVERY_ATTEMPTS = 3;

/** The registry's own field: when Redis (re)created it, on Redis's clock. Never a node uid. */
const REGISTRY_CREATED = '@created';
/** Each node names its Redis command connection after itself, so a revoker can see it is alive. */
const NODE_CONNECTION_PREFIX = 'rt009-node:';

/** Renew this node's lease, on Redis's clock. KEYS[1] registry; ARGV uid, ttl ms. */
const RENEW_LEASE = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
redis.call('HSETNX', KEYS[1], '${REGISTRY_CREATED}', now)
redis.call('HSET', KEYS[1], ARGV[1], now + tonumber(ARGV[2]))
return 1`;
/** Redis's time and the whole registry, in one atomic read. */
const READ_REGISTRY = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
return { now, redis.call('HGETALL', KEYS[1]) }`;
/** Drop a node's entry only if it is STILL expired -- never one renewed meanwhile. ARGV uid. */
const PRUNE_IF_EXPIRED = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local v = redis.call('HGET', KEYS[1], ARGV[1])
if v and tonumber(v) <= now then redis.call('HDEL', KEYS[1], ARGV[1]) return 1 end
return 0`;

/** What the barrier needs from the Redis adapter (present on @socket.io/redis-adapter). */
interface ClusterAdapter {
  readonly uid: string;
  readonly channel: string;
  readonly pubClient: {
    eval(script: string, keys: number, ...args: string[]): Promise<unknown>;
    hdel(key: string, field: string): Promise<unknown>;
    client(subcommand: string, ...args: string[]): Promise<unknown>;
  };
}

/** Scoped like the adapter's own channels: exactly the nodes that can fence each other. */
const registryKey = (c: ClusterAdapter) => `${c.channel}rt009-nodes`;

/** `p`, or a rejection once `ms` have passed -- never a silent success. */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer within ${ms} ms`)), ms);
  });
  return Promise.race([p, expiry]).finally(() => clearTimeout(timer));
}

/**
 * Deliveries run one at a time PER CONVERSATION (event order) and at most
 * deliveryConcurrency() at once per node: each holds a short row-locking
 * transaction (see ConversationService.withDeliveryLocks), so this bounds them
 * to that many pool connections (a third of DATABASE_POOL_MAX). Actor-addressed
 * events (calls, approvals, stories, presence, tasks) are ordered PER ACTOR: one
 * delivery to several actors is ordered within each of theirs. See delivery-queue.ts.
 */
const deliveryKey = {
  conversation: (conversationId: string) => `conversation:${conversationId}`,
  actor: (actorId: string) => `actor:${actorId}`,
};

/** The rows a revocation of any of these sockets' recipients would UPDATE. */
function lockScopeOf(sockets: readonly AuthedSocket[], conversationId?: string) {
  const known = sockets.filter((s) => s.actor && s.accountId);
  const byKind = (kind: string) => known.filter((s) => s.actor?.kind === kind).map((s) => s.actor!.actorId);
  return {
    conversationId,
    actorIds: known.map((s) => s.actor!.actorId),
    sessionIds: known.flatMap((s) => sessionIdsOf(s)),
    accountIds: known.map((s) => s.accountId!),
    contactIds: byKind('contact'),
    staffIds: byKind('staff'),
    teacherIds: byKind('teacher'),
  };
}

/**
 * RT-019: the most message ids one legacy `message.delivered { messageIds }`
 * frame may carry. 100 is the default largest message page the API hands a
 * client (`communication.page_size_max`; the starred list is clamped to 100
 * too), so a client acknowledging what it has just received needs no more in
 * one frame, and can split a larger backlog into several. Fixed rather than
 * read from config, so the bound cannot be configured away.
 */
export const MAX_DELIVERED_MESSAGE_IDS = 100;

/**
 * RT-019: the legacy frame's ids, de-duplicated, or null when the payload is
 * not a non-empty array of at most MAX_DELIVERED_MESSAGE_IDS UUID strings.
 */
function deliveredMessageIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_DELIVERED_MESSAGE_IDS) return null;
  if (!raw.every(isUuid)) return null;
  return [...new Set(raw as string[])];
}

/** The sessions a socket answers to: the one it connected with, plus rotated successors. */
function sessionIdsOf(client: { rooms: Iterable<string> }): string[] {
  const prefix = room.session('');
  return [...client.rooms].filter((r) => r.startsWith(prefix)).map((r) => r.slice(prefix.length));
}

interface AuthedSocket extends Socket {
  /** Written ONLY by bindIdentity, ONLY from a verified token. */
  actor?: Actor;
  accountId?: string;
  sessionId?: string;
  /**
   * The handshake middleware's binding of this socket (true: bound; false:
   * refused). handleConnection acts on it, so the token is verified once.
   */
  identityBound?: Promise<boolean>;
}

/**
 * The token, from the handshake.
 *
 * `auth: { token }` is the contracted position (API-CONTRACT section 1,
 * "WebSocket: socket.io handshake auth: { token } on the default namespace").
 * The Authorization header is accepted as well because some socket.io clients
 * cannot set `auth` on a reconnect, and a client that falls back to the header
 * should not silently become unauthenticated.
 *
 * Everything else in the handshake is data, not identity. In particular
 * `auth.actorId` -- the old seam -- is not read here or anywhere else.
 */
function handshakeToken(client: Socket): string | null {
  const fromAuth = (client.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof fromAuth === 'string' && fromAuth.length > 0 && fromAuth === fromAuth.trim()) {
    return fromAuth;
  }
  return bearerToken(client.handshake.headers?.authorization);
}

/**
 * Socket.IO gateway. Horizontal scaling uses the Redis adapter (wired in main.ts),
 * so a message sent on one node reaches sockets held by every other node.
 *
 * AUTHENTICATION: the handshake carries a bearer token and nothing else that
 * matters. It is verified by AuthService.authenticate() -- the same method the
 * HTTP guard uses -- and the resolved Actor is the socket's identity for its
 * lifetime. `handshake.auth.actorId`, the pre-PR-B seam, is not read.
 *
 * AUTHORIZATION: a client never joins a room by naming it. It asks to subscribe
 * to a conversationId, the server runs the same AuthorizationService the REST
 * path uses, and only then joins. Guessing or forging a room name gains nothing.
 */
@WebSocketGateway({ cors: { origin: false } })
// Nest applies no global filter to gateways: an unexpected handler exception
// reaches the error tracker only through this (ws-error-report.filter.ts).
// The client is answered exactly as before.
@UseFilters(new WsErrorReportFilter())
export class RealtimeGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy,
    RealtimePublisher,
    RealtimeRevocation
{
  private readonly log = new Logger(RealtimeGateway.name);
  private sweep?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private readonly deliveries = new DeliveryQueue(deliveryConcurrency(), (key, e) => {
    realtimeMetrics.deliveryFailed++;
    this.log.error(`realtime delivery failed (${key.split(':')[0]}): ${(e as Error | undefined)?.name ?? typeof e}`);
  });

  // RT-009 completion barrier (see NODE_FENCE).
  private fenceGeneration = 0;
  /** performance.now() until which this node may deliver (cluster only). */
  private leaseValidUntil = 0;
  private leaseTimer?: ReturnType<typeof setInterval>;
  private renewing = false;
  private closed = false;
  private lastNoLeaseLog = 0;
  /** Lease timings; a test may shorten them. */
  leaseMs = NODE_LEASE_MS;
  leaseMarginMs = NODE_LEASE_MARGIN_MS;

  /**
   * TEST SEAM ONLY -- undefined in production. Awaited after a delivery has
   * DECIDED its recipients and before it EMITS, so a test can hold a delivery
   * at exactly that point and race a revocation against it.
   */
  deliveryBarrier?: () => Promise<void>;

  /**
   * TEST SEAM ONLY -- undefined in production, and then not even awaited.
   * Runs AFTER the final transaction-liveness check, so a test can hold a
   * delivery inside the window a lost connection or a transaction timeout can
   * open once the database can no longer vouch for the decision.
   */
  afterLivenessCheck?: () => Promise<void>;

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    private readonly typing: TypingService,
    private readonly presence: PresenceService,
    private readonly messages: MessageService,
    // IDENTITY_SERVICE is deliberately NOT injected any more. It was here only
    // to resolve the actor the client named; AuthService now resolves the actor
    // from the token, and leaving a second way to obtain an Actor in this class
    // is how the old path would find its way back.
    private readonly auth: AuthService,
    // RT-009. Optional only so a test can build the gateway without the module;
    // in the application PlatformModule always provides it.
    @Optional() private readonly revocationHub?: RealtimeRevocationHub,
    // RT-032. Confirms deactivations written to the database (by any writer)
    // with this node's completion barrier. Optional for the same reason.
    @Optional() private readonly revocationConfirmer?: RevocationConfirmer,
    // Phase 8 frame budget. Optional for the same reason; without it the
    // compiled default limit applies, never "no limit".
    @Optional() private readonly config?: AppConfigService,
    // PD-37: who may see whose presence. Optional so a test can build the
    // gateway without it; without it nothing is announced (never "everyone").
    @Optional() private readonly presencePolicy?: PresencePolicy,
    // PD-37: the HTTP action budget's store, so the socket form of a cursor
    // move spends the SAME per-actor budget as POST …/messages/delivered.
    @Optional() @Inject(RATE_LIMIT_STORE) private readonly rateLimits?: RateLimitStore,
  ) {}

  /**
   * PD-37: how often this node sweeps for people whose online state lapsed --
   * after a clean disconnect's grace, a stalled connection, or a crashed node --
   * and announces them offline. Every node sweeps; each lapse is claimed by one
   * (PresenceService.claimLapsed), so nobody is announced twice.
   */
  presenceSweepMs = 5_000;
  private presenceSweep?: NodeJS.Timeout;

  /**
   * PD-37: one cursor move against `abuse.throttle.receipt_cursor_actor`, the
   * budget the HTTP routes spend (ActionThrottleGuard). Fails OPEN like the
   * guard: an unavailable store must not stop receipts.
   */
  private async withinReceiptBudget(actorId: string): Promise<boolean> {
    if (!this.rateLimits) return true;
    try {
      const limit =
        configInteger(await this.config?.get('abuse.throttle.receipt_cursor_actor'), 0) ??
        COMMUNICATION_CONFIG_DEFAULTS['abuse.throttle.receipt_cursor_actor'];
      const windowSeconds =
        configInteger(await this.config?.get('abuse.throttle.window_seconds'), 1) ??
        COMMUNICATION_CONFIG_DEFAULTS['abuse.throttle.window_seconds'];
      const result = await this.rateLimits.reserve(
        [actionRateLimitKey(ActionScope.RECEIPT_CURSOR, actorId)],
        [limit],
        windowSeconds,
      );
      return result.exceeded === 0;
    } catch (e) {
      this.log.warn(`receipt budget unavailable; allowing: ${(e as Error).name}`);
      return true;
    }
  }

  /**
   * RT-009. Once Socket.IO has a server, revocations decided elsewhere are
   * carried out here, and every open socket is re-validated on an interval.
   */
  afterInit(): void {
    this.installHandshake();
    this.revocationHub?.attach(this);
    this.startPresenceSweep();
    // Deliveries forwarded by another node are authorized HERE, against this
    // node's sockets -- never trusted because a peer already checked its own.
    const server = this.server as unknown as { on(event: string, fn: (...a: never[]) => void): void };
    server.on(NODE_THREAD, (conversationId: string, event: string, payload: unknown, except?: string) =>
      void this.deliverToConversationLocally(conversationId, event, payload, except));
    server.on(NODE_USERS, (actorIds: string[], event: string, payload: unknown) =>
      void this.deliverToActorsLocally(actorIds, event, payload));
    server.on(
      NODE_THREAD_AUDIENCE,
      (conversationId: string, event: string, payload: unknown, except: string | null, audience: DeliveryAudience) =>
        void this.deliverToConversationLocally(conversationId, event, payload, except ?? undefined, audience),
    );
    // The completion barrier's acknowledgement: fence FIRST, then answer --
    // synchronously, so no delivery of this node can sit between the two.
    server.on(NODE_FENCE, (ack: (uid: string) => void) => {
      this.fenceGeneration++;
      ack(this.cluster()?.uid ?? '');
    });
    this.startRevalidation(REALTIME_REVALIDATE_INTERVAL_MS);
    this.startLease(NODE_LEASE_RENEW_MS);
    this.revocationConfirmer?.start();
  }

  /** RT-009. (Re)starts the periodic re-validation; a test may shorten it. */
  startRevalidation(intervalMs: number): void {
    if (this.sweep) clearInterval(this.sweep);
    this.sweep = setInterval(() => void this.revalidateConnections(), intervalMs);
    this.sweep.unref?.();
  }

  /** RT-009. (Re)starts lease renewal -- a cluster node delivers only while it holds one. */
  startLease(intervalMs: number): void {
    this.stopLease();
    if (!this.cluster()) return;
    void this.renewLease();
    this.leaseTimer = setInterval(() => void this.renewLease(), intervalMs);
    this.leaseTimer.unref?.();
  }

  /** Stops renewing; the lease then runs out and this node stops delivering. */
  stopLease(): void {
    if (this.leaseTimer) clearInterval(this.leaseTimer);
    this.leaseTimer = undefined;
  }

  /** Whether this node may deliver at this moment (it holds its lease, or is the only node). */
  canDeliver(): boolean {
    return this.deliveryPermit() !== null;
  }

  async onModuleDestroy(): Promise<void> {
    this.revocationConfirmer?.stop();
    if (this.presenceSweep) clearInterval(this.presenceSweep);
    if (this.sweep) clearInterval(this.sweep);
    // Fence first, then leave the registry: nothing decided before this line
    // is emitted, so a revoker that no longer counts this node is right not to.
    this.closed = true;
    this.fenceGeneration++;
    this.stopLease();
    const cluster = this.cluster();
    if (cluster) await this.deregister(cluster);
  }

  private cluster(): ClusterAdapter | null {
    const adapter = this.server?.of('/').adapter as unknown as
      | (ClusterAdapter & { constructor?: { name?: string } })
      | undefined;
    // The in-memory `Adapter` is one node: nothing else can deliver.
    if (!adapter || adapter.constructor?.name === 'Adapter') return null;
    return adapter;
  }

  private async renewLease(): Promise<void> {
    const cluster = this.cluster();
    if (!cluster || this.renewing || this.closed) return;
    this.renewing = true;
    const sentAt = performance.now();
    try {
      await within(
        (async () => {
          // Named on every renewal (a reconnect drops the name): this is what a
          // revoker looks for before it may leave this node out.
          await cluster.pubClient.client('SETNAME', `${NODE_CONNECTION_PREFIX}${cluster.uid}`);
          await cluster.pubClient.eval(RENEW_LEASE, 1, registryKey(cluster), cluster.uid, String(this.leaseMs));
        })(),
        FENCE_STEP_TIMEOUT_MS,
        'lease renewal',
      );
    } catch (e) {
      this.log.warn(`realtime lease not renewed; this node stops delivering when it runs out: ${(e as Error).message}`);
      return;
    } finally {
      this.renewing = false;
    }
    if (this.closed) {
      await this.deregister(cluster);
      return;
    }
    // Answered after the previous lease ran out: the registration may have
    // lapsed in between, and a revoker that read the registry then did not ask
    // this node. Void every decision made before now.
    if (performance.now() >= this.leaseValidUntil) this.fenceGeneration++;
    this.leaseValidUntil = sentAt + this.leaseMs - this.leaseMarginMs;
  }

  private async deregister(cluster: ClusterAdapter): Promise<void> {
    try {
      await within(cluster.pubClient.hdel(registryKey(cluster), cluster.uid), FENCE_STEP_TIMEOUT_MS, 'deregistration');
    } catch {
      /* the registration expires with its lease */
    }
  }

  /** The generation a delivery decides under, or null when this node may not deliver at all. */
  private deliveryPermit(): number | null {
    if (this.closed) return null;
    if (this.cluster() && performance.now() >= this.leaseValidUntil) return null;
    return this.fenceGeneration;
  }

  /**
   * RT-009 completion barrier, delivery side. `attempt` runs under a permit
   * taken BEFORE it reads anything, and must call `permitted()` after its
   * last await and emit only if it returns true. A fence since then -- a
   * revocation anywhere, a gap in this node's lease -- makes it false: the
   * attempt emits nothing and is re-decided from scratch, against the state
   * the revocation committed. Bounded; past the bound the event is dropped.
   */
  private async fenced(attempt: (permitted: () => boolean) => Promise<void>): Promise<void> {
    for (let i = 0; i < DELIVERY_ATTEMPTS; i++) {
      const permit = this.deliveryPermit();
      if (permit === null) {
        if (performance.now() - this.lastNoLeaseLog > 10_000) {
          this.lastNoLeaseLog = performance.now();
          this.log.warn('this node holds no realtime lease; deliveries are refused until it does');
        }
        return;
      }
      let superseded = false;
      const permitted = () => {
        superseded = this.deliveryPermit() !== permit;
        return !superseded;
      };
      try {
        await attempt(permitted);
      } catch (e) {
        // Superseded, and then its transaction failed to commit -- typically
        // the lost connection that let the revocation through. Nothing was
        // emitted; re-decide.
        if (!superseded) throw e;
      }
      if (!superseded) return;
      realtimeMetrics.deliverySuperseded++;
    }
    realtimeMetrics.deliveryDropped++;
    this.log.error('a delivery was superseded on every attempt and was dropped (fail closed)');
  }

  /**
   * RT-001 CLOSED (2026-09-23). Identity comes from a verified token and from
   * nothing else.
   *
   * This used to read `handshake.auth.actorId` and resolve it verbatim, so any
   * caller who could reach the socket could name any active actor and receive
   * that actor's conversation traffic, call events and presence. PR-B closed
   * the HTTP half of that seam; this closes the WebSocket half, and with it the
   * boot restriction that kept such a build out of production.
   *
   * ONE IMPLEMENTATION, NOT TWO. `AuthService.authenticate()` is the same
   * method the global AuthenticatedGuard calls for every HTTP request: same
   * signature verification, same session lookup, same revocation check, same
   * account-status check, same token-claims-versus-database reconciliation. A
   * second verifier written for sockets is a second thing to get wrong, and the
   * two would drift the first time either changed.
   *
   * WHO, NOT WHAT. This method answers "who is this actor?" and stops there.
   * What the actor may do stays with AuthorizationService, which `subscribe`
   * below consults with the same rules the REST path uses.
   */
  async handleConnection(client: AuthedSocket): Promise<void> {
    // Nest does not await this hook's promise, so a rejection here was an
    // UNHANDLED rejection -- and that terminates the process. A database blip
    // during one handshake (observed on a live stack: Prisma P1001 from
    // AuthService.authenticate) took the whole API down with every other
    // socket and request on it. Fail closed for THIS socket only.
    try {
      // Normally bound already, by the handshake middleware (installHandshake).
      // A server without it -- a harness driving the gateway directly -- binds here.
      const bound = await (client.identityBound ?? this.bindIdentity(client));
      if (!bound) {
        // No credential, a refused one, or a support session: a SERVER
        // disconnect, which clients read as "unauthorized". A socket without
        // identity has no room it could legitimately join.
        client.disconnect(true);
        return;
      }
      await this.markOnline(client);
    } catch (e) {
      realtimeMetrics.handshakeFailed++;
      this.log.error(`realtime handshake failed; closing that socket: ${(e as Error).name}`);
      // The error and two labels -- never the socket, its handshake or its
      // token. One kind of failure per window (error-budget.ts), so a burst of
      // reconnects during an outage is one event, not one per client.
      // Guarded: a throw here would reject handleConnection -- the unhandled
      // rejection this catch exists to prevent.
      try {
        processErrorTracker().captureException(e, { route: 'WS handshake', component: 'api' });
      } catch {
        /* reporting an error must never become the error */
      }
      // Close the TRANSPORT, not `disconnect(true)`: clients read a server
      // disconnect as "your credential was refused" and spend their one
      // refresh on it, while a transport close is an ordinary drop they retry
      // with backoff -- which is what an infrastructure error is.
      client.conn?.close();
    }
  }

  /**
   * Binds the identity BEFORE Socket.IO tells the client `connect`.
   *
   * Without this the client saw `connect` while `handleConnection` was still
   * verifying the token, and its first frames -- a subscribe, a typing.start --
   * were refused as `COMM.UNKNOWN_ACTOR` / `ok:false` (QA, Android,
   * 2026-10-27). Clients retried around it; now there is nothing to retry.
   *
   * The middleware never refuses the connection itself: `next(error)` reaches
   * the client as `connect_error`, an ordinary drop it retries, where a refusal
   * must be a server disconnect it reads as "unauthorized". So it always lets
   * the connection through, and handleConnection refuses -- or closes the
   * transport on an infrastructure error -- exactly as before.
   */
  private installHandshake(): void {
    const server = this.server as unknown as
      | { use?(fn: (socket: AuthedSocket, next: (err?: Error) => void) => void): void }
      | undefined;
    server?.use?.((socket, next) => {
      const bound = within(this.bindIdentity(socket), this.handshakeTimeoutMs, 'realtime handshake');
      socket.identityBound = bound;
      // The rejection is handled where it is awaited (handleConnection).
      bound.then(() => next(), () => next());
    });
  }

  /**
   * How long the handshake may take to bind a socket's identity before it is
   * given up -- the connection then proceeds unbound and handleConnection
   * closes its transport, an ordinary drop the client retries. Without a bound,
   * a hung database would hold the connection open with `next()` never called,
   * and Socket.IO cleans up a socket whose client left only once it is. A test
   * may shorten it.
   *
   * A binding that finishes after the timeout is harmless: by then the socket
   * is closed, Socket.IO has made its joins no-ops, and presence is recorded
   * only by handleConnection, which has already given up on it.
   */
  handshakeTimeoutMs = REALTIME_HANDSHAKE_TIMEOUT_MS;

  /**
   * Who this socket is, from its token and nothing else: true once the actor
   * is attached, its frame budget installed and its identity rooms joined;
   * false for no credential, a refused one, or a support session. Throws only
   * on an infrastructure error.
   */
  private async bindIdentity(client: AuthedSocket): Promise<boolean> {
    const token = handshakeToken(client);
    if (!token) return false;

    const authenticated = await this.auth.authenticate(token);
    // PD-21: a support session (an administrator acting as a parent or teacher)
    // never holds a socket: it would mark the person online, acknowledge
    // deliveries in their name, and bypass the HTTP allowlist and trail.
    if (!authenticated || !authenticated.actor.isActive || authenticated.impersonation) return false;

    client.actor = authenticated.actor;
    client.accountId = authenticated.accountId;
    client.sessionId = authenticated.sessionId;

    // Phase 8. Bound how fast this socket may send, before it can join anything.
    await this.installFrameBudget(client);

    // Every socket joins its own actor room, so multi-device fan-out is free.
    // The room is named from the RESOLVED actor, never from anything the client
    // sent, so a forged handshake field cannot place a socket in another
    // actor's room.
    await client.join(room.actor(authenticated.actor.actorId));
    // RT-009: addressable for revocation -- by session (logout) and by account
    // (refresh-token reuse revokes every session).
    await client.join(room.session(authenticated.sessionId));
    await client.join(room.account(authenticated.accountId));

    // RT-009: re-checked LAST, after the joins. A socket in the middle of its
    // handshake is not yet among the namespace's sockets, so a logout or a
    // refresh rotation that commits while the token is being checked pushes
    // its revocation past it, and it would connect under a session that has
    // already ended -- until the periodic sweep. From the moment of this check
    // it is in its session room, and connected a tick later.
    //
    // revalidateRealtime directly, not liveIdentities: that one fails closed
    // to null, which here would be a refusal -- a client reads it as "signed
    // out" -- where a database error is an ordinary drop (thrown, so
    // handleConnection closes the transport).
    const [fresh] = await this.auth.revalidateRealtime([
      {
        accountId: authenticated.accountId,
        // Only the session it connected with: no rotation can have rebound a
        // socket that is not connected yet.
        sessionIds: [authenticated.sessionId],
        actorId: authenticated.actor.actorId,
        kind: authenticated.actor.kind,
      },
    ]);
    if (!fresh) {
      await this.unbindIdentity(client);
      return false;
    }
    client.actor = fresh;
    return true;
  }

  /** Undoes bindIdentity, for a session that ended while the handshake ran. */
  private async unbindIdentity(client: AuthedSocket): Promise<void> {
    const rooms = [
      client.actor && room.actor(client.actor.actorId),
      client.sessionId && room.session(client.sessionId),
      client.accountId && room.account(client.accountId),
    ].filter((r): r is string => !!r);
    client.actor = undefined;
    client.accountId = undefined;
    client.sessionId = undefined;
    for (const r of rooms) await client.leave(r);
  }

  /** Presence, once the connection exists: a nicety that never refuses a socket. */
  private async markOnline(client: AuthedSocket): Promise<void> {
    const actor = client.actor;
    if (!actor) return;
    const cameOnline = await this.presence.online(actor.actorId, client.id).catch((e: Error) => {
      this.log.warn(`presence not recorded: ${e.name}`);
      return false;
    });
    if (cameOnline) this.wentOnline(actor);
  }

  /**
   * PD-37: announce a change of presence to the people PresencePolicy allows,
   * never anyone else; last seen only to those it allows that too. Addressed
   * to actor rooms, so each recipient's identity is re-checked at delivery
   * (RT-009). A nicety: a failure is logged, never thrown into a connection.
   */
  private async announcePresence(subject: Actor, state: 'online' | 'offline'): Promise<void> {
    if (!this.presencePolicy) return;
    try {
      const audience = await this.presencePolicy.audienceOf(subject);
      const seen = state === 'offline' ? ((await this.presence.lastSeen(subject.actorId))?.toISOString() ?? null) : null;
      if (audience.withLastSeen.length > 0) {
        await this.toUsers(audience.withLastSeen, CommEvent.PRESENCE_CHANGED, { actorId: subject.actorId, state, lastSeenAt: seen });
      }
      if (audience.withoutLastSeen.length > 0) {
        await this.toUsers(audience.withoutLastSeen, CommEvent.PRESENCE_CHANGED, { actorId: subject.actorId, state, lastSeenAt: null });
      }
    } catch (e) {
      this.log.warn(`presence not announced: ${(e as Error).name}`);
    }
  }

  private wentOnline(subject: Actor): void {
    void this.announcePresence(subject, 'online');
  }

  /**
   * PD-37: announce offline everyone whose online state lapsed, whatever the
   * cause. Exposed for tests; the interval below calls it.
   */
  async sweepPresence(now = Date.now()): Promise<void> {
    if (!this.presencePolicy) return;
    try {
      for (const actorId of await this.presence.claimLapsed(now)) {
        const subject = await this.conversations.requireActor(actorId).catch(() => null);
        if (subject) await this.announcePresence(subject, 'offline');
      }
    } catch (e) {
      this.log.warn(`presence sweep failed: ${(e as Error).name}`);
    }
  }

  private startPresenceSweep(): void {
    // Only with a policy to announce under, and a store that can be swept.
    if (!this.presencePolicy || typeof this.presence.claimLapsed !== 'function' || this.presenceSweep) return;
    this.presenceSweep = setInterval(() => void this.sweepPresence(), this.presenceSweepMs);
    this.presenceSweep.unref?.();
  }

  /**
   * Phase 8: drop a socket that stops behaving like a client.
   *
   * Socket middleware rather than a check in each handler, because the thing
   * worth bounding is FRAMES -- including frames for events nothing subscribes
   * to, which reach no handler and would be free in a per-handler check.
   * Installed only once the token is verified (bindIdentity), so a socket
   * without identity cannot spend anything: it never gets a budget, and
   * handleConnection disconnects it.
   *
   * Over budget, the frame is REFUSED (never passed on, so no handler runs) AND
   * the connection is ended. Refusing alone would leave a runaway client looping
   * against a socket that keeps answering it, costing this node the parse on
   * every iteration. A server disconnect, not a transport close: socket.io
   * clients do not auto-reconnect from one, which is what ends the loop. The
   * frame is dropped rather than failed with `next(error)` because a socket
   * error with no listener is printed to stderr per frame -- the noise the
   * budget exists to stop.
   */
  private async installFrameBudget(client: AuthedSocket): Promise<void> {
    const limit = await this.frameLimit();
    const budget = new FrameBudget(limit);
    let refused = false;
    client.use((_packet, next) => {
      if (refused) return;
      if (budget.admit()) return next();
      refused = true;
      realtimeMetrics.framesOverBudget++;
      this.log.warn(`socket ${client.id} exceeded ${limit} frames/minute; disconnecting it`);
      client.disconnect(true);
    });
  }

  /** `abuse.realtime.frames_per_socket_per_minute`, or its default if unreadable. */
  private async frameLimit(): Promise<number> {
    const key = 'abuse.realtime.frames_per_socket_per_minute';
    try {
      return configInteger(await this.config?.get(key), 0) ?? COMMUNICATION_CONFIG_DEFAULTS[key];
    } catch {
      return COMMUNICATION_CONFIG_DEFAULTS[key];
    }
  }

  async handleDisconnect(client: AuthedSocket): Promise<void> {
    if (!client.actor) return;
    // Not awaited by Nest either: a rejection here would end the process.
    // The last connection closing starts the grace; the sweep announces the
    // offline once it lapses (on whichever node claims it).
    await this.presence.offline(client.actor.actorId, client.id).catch((e: Error) =>
      this.log.warn(`presence not cleared: ${e.name}`),
    );
  }

  @SubscribeMessage('conversation.subscribe')
  async subscribe(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { conversationId?: string },
  ): Promise<{ ok: boolean; code?: string }> {
    if (!body?.conversationId) return { ok: false, code: 'COMM.UNKNOWN_ACTOR' };
    // RT-009: decided on the actor as it is NOW, never on the one cached at
    // connect time. An identity that is no longer entitled is disconnected.
    const actor = await this.currentActor(client);
    if (!actor) return { ok: false, code: 'COMM.UNKNOWN_ACTOR' };

    const check = await this.authorize(actor, body.conversationId);
    if (!check.ok) return check;

    const name = room.conversation(body.conversationId);
    await client.join(name);
    // RT-009: re-check AFTER joining, so a revocation that committed between
    // the first check and the join does not leave a stale room entry. Room
    // hygiene only: delivery is authorized per recipient at delivery time
    // (deliverToConversationLocally), so a stale entry would receive nothing.
    const recheck = await this.authorize(actor, body.conversationId);
    if (!recheck.ok) {
      await client.leave(name);
      return recheck;
    }
    return { ok: true };
  }

  @SubscribeMessage('conversation.unsubscribe')
  async unsubscribe(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { conversationId?: string },
  ): Promise<{ ok: boolean }> {
    if (!body?.conversationId) return { ok: false };
    await client.leave(room.conversation(body.conversationId));
    return { ok: true };
  }

  /**
   * Chat basics (owner, 2026-12-18; overrides PD-37 / PD-7): "is typing" and
   * "is recording" come from anyone who may WRITE in the conversation (a seated
   * member, or staff with standing) and reach every socket that may READ it,
   * each authorized at delivery (RT-009). Never stored.
   */
  @SubscribeMessage('typing.start')
  async typingStart(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { conversationId?: string; activity?: unknown },
  ): Promise<{ ok: boolean }> {
    const conversationId = body?.conversationId;
    if (!conversationId || !isUuid(conversationId) || !client.actor) return { ok: false };
    return this.startTyping(client.actor.actorId, () => this.currentActor(client), conversationId, parseActivity(body?.activity), client.id);
  }

  @SubscribeMessage('typing.stop')
  async typingStop(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { conversationId?: string },
  ): Promise<{ ok: boolean }> {
    const conversationId = body?.conversationId;
    if (!conversationId || !isUuid(conversationId) || !client.actor) return { ok: false };
    return this.stopTyping(client.actor.actorId, () => this.currentActor(client), conversationId, client.id);
  }

  /**
   * PD-37: the HTTP form of typing (POST /conversations/:id/typing), for a
   * client whose transport cannot send frames. The SAME rules as the socket
   * frames, through the same two methods below. [actor] is the one the
   * request's guard resolved moments ago (RT-009: as they are NOW), so it is
   * not resolved a second time.
   */
  async typingFromHttp(actor: Actor, conversationId: string, typing: boolean, activity: TypingActivity = 'typing'): Promise<{ ok: boolean }> {
    if (!isUuid(conversationId)) return { ok: false };
    const resolve = async () => actor;
    return typing
      ? this.startTyping(actor.actorId, resolve, conversationId, activity)
      : this.stopTyping(actor.actorId, resolve, conversationId);
  }

  /**
   * "Started": debounced in Redis BEFORE any database read -- a repeat ping
   * inside the TTL, or one inside the broadcast floor, is answered from Redis
   * alone, so a socket frame costs no query. (An HTTP ping has already paid
   * for its request's authentication; see TypingController.) Only a ping that
   * would announce resolves the actor (RT-009: as they are NOW) and is
   * authorized.
   */
  private async startTyping(
    actorId: string,
    resolve: () => Promise<Actor | null>,
    conversationId: string,
    activity: TypingActivity,
    exceptSocketId?: string,
  ): Promise<{ ok: boolean }> {
    if (!(await this.typing.start(conversationId, actorId, activity))) return { ok: true };
    const actor = await resolve();
    if (!actor || !(await this.mayWriteForTyping(actor, conversationId))) {
      // Refused: forget the key, so nothing a refused ping set can look typed.
      await this.typing.stop(conversationId, actorId);
      return { ok: false };
    }
    // PD-94: a parent's typing in a lesson group's chat is never shown to the other families.
    if (await this.conversations.typingHidden(actor, conversationId)) return { ok: true };
    // RT-009: authorized per recipient at delivery -- every socket that may read it.
    await this.deliverToConversation(
      conversationId,
      CommEvent.TYPING_STARTED,
      { conversationId, ...(await this.typingNames(actor, conversationId)), activity },
      exceptSocketId,
    );
    return { ok: true };
  }

  /** PD-61: a substitute's typing names the supervisor she covers; everyone else's names themselves. */
  private async typingNames(actor: Actor, conversationId: string): Promise<{ actorId: string; displayName: string }> {
    const covered = actor.kind === ActorKind.STAFF ? await this.conversations.typingIdentityFor(actor.actorId, conversationId) : null;
    return covered ?? { actorId: actor.actorId, displayName: actor.displayName };
  }

  /**
   * "Stopped": only a start that was announced has a key, so nothing else needs
   * one. A stop needs no SEAT -- someone silenced or made an observer mid-word
   * can still clear "typing…" from everyone else's screen -- but it still needs
   * READ access (RT-009): a member who was REMOVED broadcasts nothing into the
   * room any more, and their indicator expires on the clients instead.
   */
  private async stopTyping(
    actorId: string,
    resolve: () => Promise<Actor | null>,
    conversationId: string,
    exceptSocketId?: string,
  ): Promise<{ ok: boolean }> {
    const ended = await this.typing.stopped(conversationId, actorId);
    if (ended === null) return { ok: true };
    const actor = await resolve();
    if (!actor) return { ok: false };
    if (!(await this.authorize(actor, conversationId)).ok) return { ok: false };
    if (await this.conversations.typingHidden(actor, conversationId)) return { ok: true };
    await this.deliverToConversation(
      conversationId,
      CommEvent.TYPING_STOPPED,
      { conversationId, ...(await this.typingNames(actor, conversationId)), activity: ended },
      exceptSocketId,
    );
    return { ok: true };
  }

  /**
   * Chat basics: may this actor signal "typing" / "recording" here? They may
   * write in the conversation: a seated member who is not silent or an
   * observer, or staff who may write by standing (the super admin, a manager).
   */
  private async mayWriteForTyping(actor: Actor, conversationId: string): Promise<boolean> {
    try {
      const conv = await this.conversations.requireConversation(conversationId);
      if (actor.kind === ActorKind.CONTACT && !actor.canMessage) return false;
      const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
      return await this.conversations.mayWriteHere(actor, conv, membership);
    } catch {
      return false;
    }
  }

  @SubscribeMessage('presence.heartbeat')
  async heartbeat(@ConnectedSocket() client: AuthedSocket): Promise<{ ok: boolean }> {
    if (!client.actor) return { ok: false };
    // A heartbeat after every entry lapsed (a long stall) is a return online.
    if (await this.presence.heartbeat(client.actor.actorId, client.id)) this.wentOnline(client.actor);
    return { ok: true };
  }

  /**
   * The client confirms it has messages on device.
   *
   * PD-37: preferably as a CURSOR, `{ conversationId, upToSeq }` -- one frame
   * per incoming message or page, forward-only, and it moves the authors'
   * ticks to grey ✓✓ (`message.status`). The older `{ messageIds }` form still
   * updates the caller's own receipts and announces nothing.
   */
  @SubscribeMessage('message.delivered')
  async delivered(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { messageIds?: string[]; conversationId?: string; upToSeq?: string },
  ): Promise<{ ok: boolean; updated: number }> {
    if (body?.conversationId && body.upToSeq !== undefined) {
      if (!isUuid(body.conversationId)) return { ok: false, updated: 0 };
      // RT-009: the identity as it is now; the service re-checks read access.
      const current = await this.currentActor(client);
      if (!current) return { ok: false, updated: 0 };
      if (!(await this.withinReceiptBudget(current.actorId))) return { ok: false, updated: 0 };
      try {
        await this.messages.markDeliveredUpTo(body.conversationId, current.actorId, String(body.upToSeq));
        return { ok: true, updated: 0 };
      } catch {
        return { ok: false, updated: 0 };
      }
    }
    // RT-019: the frame is checked before anything else runs -- a non-empty
    // array of at most MAX_DELIVERED_MESSAGE_IDS message ids, every one a UUID
    // string -- and refused whole otherwise (never truncated: a silently
    // partial acknowledgement is worse than a refusal the client can see).
    const messageIds = deliveredMessageIds(body?.messageIds);
    if (!messageIds || !client.actor) return { ok: false, updated: 0 };
    // RT-009: the identity as it is now, as for the cursor form.
    const current = await this.currentActor(client);
    if (!current) return { ok: false, updated: 0 };
    // RT-019: one frame spends the same per-actor receipt budget as a cursor move.
    if (!(await this.withinReceiptBudget(current.actorId))) return { ok: false, updated: 0 };
    // Scoped to this actor's own receipt rows; a client cannot acknowledge for
    // somebody else.
    const updated = await this.messages.markState(messageIds, current.actorId, ReceiptState.DELIVERED);
    return { ok: true, updated };
  }

  /**
   * RT-009. The socket's identity as it stands NOW, re-read through
   * AuthService's gates (session-precise); the cached actor is refreshed with
   * it. An identity no longer entitled to a connection is disconnected and null
   * is returned. Fails closed: an error is a disconnect.
   */
  private async currentActor(client: AuthedSocket): Promise<Actor | null> {
    // Not authenticated: since installHandshake, a client sees `connect` only
    // once its identity is bound, so this is a harness without the middleware
    // or a socket being refused. Refuse the frame without disconnecting -- a
    // mobile client treats a server disconnect as "unauthorized" and would churn.
    if (!client.actor || !client.accountId) return null;
    const [fresh] = await this.liveIdentities([client]);
    if (!fresh) {
      client.disconnect(true);
      return null;
    }
    client.actor = fresh;
    return fresh;
  }

  /** The current actor for each socket (session-precise), or null. Fails closed. */
  private async liveIdentities(sockets: readonly AuthedSocket[]): Promise<Array<Actor | null>> {
    const asked = sockets.map((s) =>
      s.actor && s.accountId
        ? { accountId: s.accountId, sessionIds: sessionIdsOf(s), actorId: s.actor.actorId, kind: s.actor.kind }
        : null,
    );
    const known = asked.filter((a): a is NonNullable<typeof a> => a !== null);
    let answers: Array<Actor | null> = [];
    try {
      answers = known.length ? await this.auth.revalidateRealtime(known) : [];
    } catch (e) {
      realtimeMetrics.revalidationFailed++;
      this.log.error(`realtime re-validation failed; refusing delivery: ${(e as Error).name}`);
      return sockets.map(() => null);
    }
    let i = 0;
    return asked.map((a) => (a ? (answers[i++] ?? null) : null));
  }

  /** Sockets on THIS node in any of these rooms. */
  private localSocketsIn(rooms: readonly string[]): AuthedSocket[] {
    if (!this.server) return [];
    const nsp = this.server.of('/');
    const ids = new Set<string>();
    for (const r of rooms) for (const id of nsp.adapter.rooms.get(r) ?? []) ids.add(id);
    return [...ids].map((id) => nsp.sockets.get(id)).filter((x): x is AuthedSocket => !!x);
  }

  /**
   * One delivery at a time per key on this node, so the per-check awaits below
   * can never reorder two events of the same conversation; different keys run
   * side by side, DELIVERY_CONCURRENCY at most.
   */
  private serialize(key: string | readonly string[], task: () => Promise<void>): Promise<void> {
    return this.deliveries.run(key, task);
  }

  /**
   * RT-009 -- THE delivery control. Every protected conversation event this
   * node hands to a socket passes here, and is decided per recipient at the
   * moment of delivery, against the database:
   *   - the conversation's LIVE membership, read now;
   *   - the recipient's identity, re-read session-precisely (AuthService);
   *   - AuthorizationService.canRead on that fresh actor.
   * A recipient that fails receives nothing: it leaves the room and is told,
   * or, if its identity is gone, is disconnected. So once a revocation has
   * COMMITTED, no node delivers to the revoked socket -- whether or not any
   * eviction message ever reached that node. Room membership is an index of
   * who to ASK, never the authorization itself.
   */
  async deliverToConversationLocally(
    conversationId: string,
    event: string,
    payload: unknown,
    exceptSocketId?: string,
    /** PD-37: narrow WHO it is for, after the checks above decided who MAY have it. */
    audience?: DeliveryAudience,
  ): Promise<void> {
    const name = room.conversation(conversationId);
    await this.serialize(deliveryKey.conversation(conversationId), () => this.fenced(async (permitted) => {
      const sockets = this.localSocketsIn([name]).filter((x) => x.id !== exceptSocketId);
      if (sockets.length === 0) return;
      await this.conversations.withDeliveryLocks(lockScopeOf(sockets, conversationId), async (stillHeld) => {
        let conv: Awaited<ReturnType<ConversationService['requireConversation']>>;
        try {
          conv = await this.conversations.requireConversation(conversationId);
        } catch {
          return; // no conversation, no delivery
        }
        const actors = await this.liveIdentities(sockets);
        const members = await this.conversations.liveMembershipsOf(
          conv.id,
          actors.filter((a): a is Actor => !!a).map((a) => a.actorId),
        );
        // Staff scope is a resolved fact, decided once per staff actor rather
        // than once per socket (one person, several tabs).
        const inScope = new Map<string, boolean>();
        for (const actor of actors) {
          if (actor && actor.kind === ActorKind.STAFF && !inScope.has(actor.actorId)) {
            inScope.set(actor.actorId, await this.conversations.staffInScope(actor, conv));
          }
        }
        // Staff groups: nothing reaches a member who does not have the feature (flag off hides everything).
        const hiddenFor = new Set<string>();
        if (conv.type === 'staff_group') {
          for (const actor of actors) {
            if (actor && !hiddenFor.has(actor.actorId) && !(await this.authz.staffGroupsEnabled(actor.actorId))) {
              hiddenFor.add(actor.actorId);
            }
          }
        }
        // Group package lock: a parent of an ended package gets nothing from the group (no history, no live messages).
        for (const actor of actors) {
          if (actor && actor.kind === ActorKind.CONTACT && !hiddenFor.has(actor.actorId) && (await this.authz.historyHiddenFrom(actor, conv.id))) {
            hiddenFor.add(actor.actorId);
          }
        }
        const allowed = sockets.map((socket, i) => {
          const actor = actors[i];
          return (
            !!actor &&
            !hiddenFor.has(actor.actorId) &&
            this.authz.canRead(
              actor,
              conv,
              members.get(actor.actorId) ?? null,
              inScope.get(actor.actorId) ?? false,
            ).allowed
          );
        });
        // PD-37: of those allowed, who the event is FOR. Decided on the same
        // live membership rows, so a member who just went silent or left gets
        // no typing and no ticks.
        const wanted = sockets.map((_, i) => {
          const actor = actors[i];
          if (!actor || !audience) return true;
          if (audience.onlyActors && !audience.onlyActors.includes(actor.actorId)) return false;
          if (audience.exceptActors?.includes(actor.actorId)) return false;
          if (audience.countableOnly) {
            const m = members.get(actor.actorId);
            if (!m || !isCountableReader(m)) return false;
          }
          return true;
        });
        await this.deliveryBarrier?.();
        // Must be the last await before the emits: proves the locks are still
        // held, so no revocation of these rows can have completed.
        await stillHeld();
        if (this.afterLivenessCheck) await this.afterLivenessCheck();
        // The completion barrier. No await from here to the last emit: this
        // node acknowledges a revocation only between turns of its event loop,
        // so either these emits finish first, or the fence already voided them.
        if (!permitted()) return;
        let refusedIdentity = 0;
        let refusedRead = 0;
        sockets.forEach((socket, i) => {
          const actor = actors[i];
          if (!actor) {
            refusedIdentity++;
            socket.disconnect(true);
            return;
          }
          socket.actor = actor;
          if (allowed[i]) {
            // Outside the audience is not a loss of access: nothing is sent,
            // and the socket stays in the room.
            if (wanted[i]) socket.emit(event, audience?.perActor?.[actor.actorId] ?? payload);
            return;
          }
          refusedRead++;
          void socket.leave(name);
          socket.emit(CONVERSATION_ACCESS_REVOKED, { conversationId });
        });
        // Never silent. A socket in the room that is refused at delivery is
        // either a revocation working as designed or a wrong denial -- and the
        // only way to tell them apart afterwards is that it was recorded.
        // Counts and the event name only: no ids, no content.
        if (refusedIdentity + refusedRead > 0) {
          realtimeMetrics.deliveryRefusedIdentity += refusedIdentity;
          realtimeMetrics.deliveryRefusedRead += refusedRead;
          this.log.warn(
            `${event}: delivery refused to ${refusedIdentity} socket(s) with no live identity and ${refusedRead} that may no longer read the conversation`,
          );
        }
      });
    }));
  }

  /**
   * RT-009. Actor-addressed events (calls, approvals, stories) go only to
   * sockets whose identity is still live, session-precisely. WHICH actors is
   * decided by the caller (call participants, story recipients) and is not
   * re-decided here.
   */
  async deliverToActorsLocally(actorIds: readonly string[], event: string, payload: unknown): Promise<void> {
    await this.serialize(actorIds.map(deliveryKey.actor), () => this.fenced(async (permitted) => {
      const sockets = this.localSocketsIn(actorIds.map(room.actor));
      if (sockets.length === 0) return;
      await this.conversations.withDeliveryLocks(lockScopeOf(sockets), async (stillHeld) => {
        const actors = await this.liveIdentities(sockets);
        await this.deliveryBarrier?.();
        await stillHeld(); // the last await before the emits (see above)
        if (this.afterLivenessCheck) await this.afterLivenessCheck();
        if (!permitted()) return; // the completion barrier (see above)
        sockets.forEach((socket, i) => {
          const actor = actors[i];
          if (!actor || !actorIds.includes(actor.actorId)) {
            socket.disconnect(true);
            return;
          }
          socket.actor = actor;
          socket.emit(event, payload);
        });
      });
    }));
  }

  /** Local, then every other node -- each authorizing its own sockets. */
  private async deliverToConversation(
    conversationId: string,
    event: string,
    payload: unknown,
    exceptSocketId?: string,
    audience?: DeliveryAudience,
  ): Promise<void> {
    await this.deliverToConversationLocally(conversationId, event, payload, exceptSocketId, audience);
    if (audience) {
      this.toOtherNodes(NODE_THREAD_AUDIENCE, conversationId, event, payload, exceptSocketId ?? null, audience);
    } else {
      this.toOtherNodes(NODE_THREAD, conversationId, event, payload, exceptSocketId);
    }
  }

  /**
   * Only a cluster adapter has other nodes; the in-memory adapter (one node)
   * does not support server-side emits at all, and needs none.
   */
  private toOtherNodes(event: string, ...args: unknown[]): void {
    // The base in-memory `Adapter` (one node) throws on serverSideEmit -- and,
    // like every adapter, it HAS serverCount(), so that is not the test.
    const adapter = this.server?.of('/').adapter as unknown as { constructor?: { name?: string } } | undefined;
    if (!this.server || !adapter || adapter.constructor?.name === 'Adapter') return;
    try {
      (this.server as unknown as { serverSideEmit(e: string, ...a: unknown[]): void }).serverSideEmit(event, ...args);
    } catch (e) {
      this.log.error(`could not forward a delivery to other nodes: ${(e as Error).name}`);
    }
  }

  /**
   * RT-009. Re-validate every socket THIS node holds: disconnect identities no
   * longer entitled to a connection, and remove every socket from each
   * conversation room it may no longer read. Hygiene and a bound on how long a
   * dead identity HOLDS a connection -- delivery itself is already decided per
   * event above. Runs on an interval; a test may also call it. Never overlaps.
   */
  async revalidateConnections(): Promise<void> {
    if (this.sweeping || !this.server) return;
    this.sweeping = true;
    try {
      const sockets = [...this.server.of('/').sockets.values()] as AuthedSocket[];
      const actors = await this.liveIdentities(sockets);
      for (let i = 0; i < sockets.length; i++) {
        const client = sockets[i];
        const actor = actors[i];
        if (!client.actor) continue; // still authenticating
        if (!actor) {
          client.disconnect(true);
          continue;
        }
        client.actor = actor;
        const prefix = room.conversation('');
        for (const joined of [...client.rooms]) {
          if (!joined.startsWith(prefix)) continue;
          const conversationId = joined.slice(prefix.length);
          if ((await this.authorize(actor, conversationId)).ok) continue;
          await client.leave(joined);
          client.emit(CONVERSATION_ACCESS_REVOKED, { conversationId });
        }
      }
    } finally {
      this.sweeping = false;
    }
  }

  // --- RealtimeRevocation (RT-009) ---
  // Cleanup and prompt client notice. Through `this.server`, so the Redis
  // adapter carries each to every node -- but NONE of these is what denies
  // delivery: `deliverToConversationLocally` decides that, per event.

  leaveConversation(actorIds: readonly string[], conversationId: string): void {
    if (!this.server || actorIds.length === 0) return;
    const actorRooms = actorIds.map(room.actor);
    this.server.in(actorRooms).socketsLeave(room.conversation(conversationId));
    this.server.to(actorRooms).emit(CONVERSATION_ACCESS_REVOKED, { conversationId });
  }

  disconnectSessions(sessionIds: readonly string[]): void {
    if (!this.server || sessionIds.length === 0) return;
    this.server.in(sessionIds.map(room.session)).disconnectSockets(true);
  }

  disconnectAccount(accountId: string): void {
    this.server?.in(room.account(accountId)).disconnectSockets(true);
  }

  /**
   * A refresh rotated a session: its sockets also answer to the successor, so
   * session-precise checks keep accepting them and a later logout of the
   * successor reaches them. If this does not reach a node, that node's checks
   * see only the retired session and refuse -- fail closed (the client
   * reconnects with its new token).
   */
  sessionRotated(from: string, to: string): void {
    this.server?.in(room.session(from)).socketsJoin(room.session(to));
  }

  /**
   * Every node that may still be able to emit: each live lease, and each
   * EXPIRED lease whose node still holds its Redis connection (it may be
   * suspended mid-emit). Only a node that is both expired and disconnected is
   * left out -- and its entry pruned, unless it renewed meanwhile.
   */
  private async nodesThatMustAcknowledge(cluster: ClusterAdapter): Promise<string[]> {
    const key = registryKey(cluster);
    const [now, flat] = (await cluster.pubClient.eval(READ_REGISTRY, 1, key)) as [number, string[]];
    const entries = new Map<string, number>();
    for (let i = 0; i + 1 < flat.length; i += 2) entries.set(flat[i], Number(flat[i + 1]));
    const created = entries.get(REGISTRY_CREATED);
    entries.delete(REGISTRY_CREATED);
    // Redis lost the registry (or never had it long enough): it cannot tell
    // who is missing, until every node that could still deliver has renewed.
    if (created === undefined || Number(now) - created < this.leaseMs - this.leaseMarginMs) {
      throw new RevocationUnconfirmedError('the server registry was recently created');
    }
    const expected: string[] = [];
    const expired: string[] = [];
    for (const [uid, expiry] of entries) (expiry > Number(now) ? expected : expired).push(uid);
    if (expired.length === 0) return expected;
    const listing = String(await cluster.pubClient.client('LIST'));
    const connected = new Set(
      [...listing.matchAll(new RegExp(` name=${NODE_CONNECTION_PREFIX}(\\S+)`, 'g'))].map((m) => m[1]),
    );
    for (const uid of expired) {
      if (connected.has(uid)) expected.push(uid); // expired, but alive: it may be suspended mid-emit
      else await cluster.pubClient.eval(PRUNE_IF_EXPIRED, 1, key, uid);
    }
    return expected;
  }

  /**
   * THE COMPLETION BARRIER (see NODE_FENCE). Called by a revoking operation
   * after it commits. Resolves only when every node holding a live lease --
   * every node that could still emit on a decision made before the commit --
   * has fenced itself and acknowledged. Anything less throws; a wait that runs
   * out is a failure, never a success.
   */
  async confirmRevoked(): Promise<void> {
    if (!this.server) throw new RevocationUnconfirmedError('realtime server not started');
    // This node, synchronously: from this line, no decision taken before it
    // can pass its final check -- and none is between that check and its emits.
    this.fenceGeneration++;
    const cluster = this.cluster();
    if (!cluster) return; // the only node
    let expected: string[];
    let acked: string[];
    try {
      // Read AFTER the commit: a node registering later decides later too.
      expected = await within(this.nodesThatMustAcknowledge(cluster), FENCE_STEP_TIMEOUT_MS, 'node registry');
      acked = (await within(
        (this.server as unknown as { serverSideEmitWithAck(e: string): Promise<string[]> }).serverSideEmitWithAck(NODE_FENCE),
        FENCE_STEP_TIMEOUT_MS,
        'node acknowledgements',
      )) as string[];
    } catch (e) {
      if (e instanceof RevocationUnconfirmedError) throw e;
      throw new RevocationUnconfirmedError('a server did not answer in time');
    }
    const missing = expected.filter((uid) => uid !== cluster.uid && !acked.includes(uid));
    if (missing.length > 0) {
      realtimeMetrics.barrierUnconfirmed++;
      this.log.error(`revocation not confirmed: ${missing.length} live node(s) did not acknowledge the fence`);
      throw new RevocationUnconfirmedError(`${missing.length} server(s) did not acknowledge`);
    }
  }

  private async authorize(
    actor: Actor,
    conversationId: string,
  ): Promise<{ ok: boolean; code?: string }> {
    try {
      const conv = await this.conversations.requireConversation(conversationId);
      const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
      const decision = await this.conversations.canReadResolved(actor, conv, membership);
      return decision.allowed ? { ok: true } : { ok: false, code: decision.code };
    } catch {
      return { ok: false, code: 'COMM.CONVERSATION_NOT_FOUND' };
    }
  }

  // --- RealtimePublisher ---

  // RT-009: never a raw room broadcast. Each node authorizes its own sockets.

  async toThread<E extends CommEventName>(
    conversationId: string,
    event: E,
    payload: CommEventPayloads[E],
  ): Promise<void> {
    await this.deliverToConversation(conversationId, event, payload);
  }

  async toUsers<E extends CommEventName>(
    actorIds: string[],
    event: E,
    payload: CommEventPayloads[E],
  ): Promise<void> {
    if (actorIds.length === 0) return;
    await this.deliverToActorsLocally(actorIds, event, payload);
    this.toOtherNodes(NODE_USERS, actorIds, event, payload);
  }

  // PD-37: part of the room, still through every delivery-time check.
  async toThreadAudience<E extends CommEventName>(
    conversationId: string,
    event: E,
    payload: CommEventPayloads[E],
    audience: DeliveryAudience,
  ): Promise<void> {
    await this.deliverToConversation(conversationId, event, payload, undefined, audience);
  }
}
