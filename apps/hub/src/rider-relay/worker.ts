/// <reference types="node" />
import { RELAY_MESSAGE_LIMIT, type RelayDown, type RelayHubAnswer, type RelayHubRequest } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../lib/clock.js';
import type { RelayClient } from './client.js';
import { noteKeyUsed, relayDevices, relayKey, riderOnline } from './keys.js';
import { open, seal, type SealContext } from './seal.js';

// 12r v0.10 §3.11, §6.12: the hub's third outbound worker. It asks the cloud mailbox for the riders' sealed messages, runs
// each through the hub's own routes (so the device guard, the rider allow-list, the session and every command rule are
// the Wi-Fi's) and hands the sealed answers over at the next ask. Nothing of a message is logged (§7).

const ASK_MS = 5_000; // RL-1
const IDLE_MS = 30_000; // nothing is OUT, or switched off: only looks at its own tables
const BACK_OFF_MAX_MS = 60_000;
const AFTER_LAST_OUT_MS = 2 * 3_600_000; // RL-1
const REMEMBERED = 500;
const CALLER = '192.0.2.1'; // RL-2: never loopback, which some routes trust

/** RL-2: all that the relay carries. */
const CALLS = new Map<string, { method: 'GET' | 'POST'; url: string }>([
  ['my-trips', { method: 'GET', url: '/queries/my-trips' }],
  ['mark-delivery-delivered', { method: 'POST', url: '/commands/mark-delivery-delivered' }],
  ['mark-delivery-came-back', { method: 'POST', url: '/commands/mark-delivery-came-back' }],
  ['record-door-payment', { method: 'POST', url: '/commands/record-door-payment' }],
  ['track', { method: 'POST', url: '/delivery/track' }],
]);

const HeaderText = z.string().regex(/^[\x21-\x7e]{1,200}$/);
const Envelope = z
  .object({
    call: z.string(),
    query: z.record(z.string(), z.string()).optional(),
    body: z.unknown().optional(),
    device_token: HeaderText,
    session_token: HeaderText.optional(),
    queued_at: z.number().int().nonnegative().optional(),
  })
  .strict();

type UpMessage = RelayHubAnswer['up'][number];
type DownMessage = RelayHubRequest['down'][number];

export interface RelayWorker {
  /** One step; the time to wait before the next. */
  tick(): Promise<number>;
  /** Messages that could not be opened or run, or name no call of RL-2, since the start. */
  dropped(): number;
  start(): void;
  stop(): void;
}

export interface RelayWorkerDeps {
  app: FastifyInstance;
  db: Database.Database;
  clock: Clock;
  port: number;
  client: RelayClient;
  log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
  /** tests: the wait before the first step */
  firstMs?: number;
}

export function createRelayWorker(deps: RelayWorkerDeps): RelayWorker {
  const { db } = deps;
  let answers: DownMessage[] = [];
  let done: RelayHubRequest['ack'] = [];
  /** The token list the cloud holds, as text; null = unknown, so it is sent. */
  let atCloud: string | null = null;
  let failures = 0;
  let lastOutAt: number | null = null;
  let dropped = 0;
  const remembered = new Map<string, DownMessage>();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** RL-1: a delivery is OUT, or the last one was less than 2 h ago. */
  function active(now: number): boolean {
    // the second condition is the partial index's own (delivery_keys_open)
    if (db.prepare("SELECT 1 FROM delivery_keys WHERE state = 'out' AND state NOT IN ('settled','cancelled') LIMIT 1").get() !== undefined) {
      lastOutAt = now;
      return true;
    }
    lastOutAt ??= db.prepare('SELECT MAX(MAX(COALESCE(delivered_at, 0), COALESCE(came_back_at, 0))) FROM delivery_keys').pluck().get() as number | null;
    return lastOutAt !== null && now - lastOutAt < AFTER_LAST_OUT_MS;
  }

  async function ask(request: RelayHubRequest): Promise<RelayHubAnswer | null> {
    const result = await deps.client.ask(request);
    if (result.kind === 'ok') {
      if (failures > 0) deps.log.info({ failures }, 'rider_relay.back');
      failures = 0;
      if (request.devices !== undefined) atCloud = JSON.stringify(request.devices);
      done = [];
      answers = [];
      return result.data;
    }
    if (failures === 0) deps.log.warn({ status: result.status }, 'rider_relay.unreachable');
    failures += 1;
    if (result.status === 400 || result.status === 413) {
      // the same call would be refused again: the phones ask again for what is lost here
      done = [];
      answers = [];
      atCloud = null;
    }
    return null;
  }

  const backOff = (): number => Math.min(BACK_OFF_MAX_MS, ASK_MS * 2 ** (failures - 1));

  async function tick(): Promise<number> {
    const online = riderOnline();
    if (online === null) return IDLE_MS;
    const now = deps.clock.branchNow();
    if (!online) {
      answers = [];
      done = [];
      // Told once, also when it was switched off while the hub was down; a branch that never had it says nothing.
      const known = atCloud ?? (db.prepare('SELECT 1 FROM rider_relay_keys LIMIT 1').get() === undefined ? '[]' : null);
      if (known === '[]') return IDLE_MS;
      return (await ask({ ack: [], down: [], devices: [] })) === null ? backOff() : IDLE_MS;
    }
    if (!active(now)) return IDLE_MS;

    const devices = relayDevices(db, now);
    const got = await ask({ ack: done, down: answers, ...(JSON.stringify(devices) === atCloud ? {} : { devices }) });
    if (got === null) return backOff();
    if (got.need_devices) atCloud = null;
    const before = dropped;
    for (const message of got.up) {
      if (stopped || riderOnline() !== true) return ASK_MS;
      done.push({ device_id: message.device_id, msg_id: message.msg_id });
      const answer = await handle(message).catch((): null => {
        dropped += 1; // one rider's message never holds up the others; why is not logged, it could quote the message
        return null;
      });
      if (answer !== null) answers.push(answer);
    }
    if (dropped > before) deps.log.warn({ dropped: dropped - before, total: dropped }, 'rider_relay.dropped');
    return answers.length > 0 || got.need_devices ? 0 : ASK_MS;
  }

  /** Null = dropped: no answer ever says why (RL-3). */
  async function handle(up: UpMessage): Promise<DownMessage | null> {
    const key = relayKey(db, up.device_id, up.key_id);
    if (key === undefined) return { device_id: up.device_id, msg_id: up.msg_id, error: 'unknown_key' };
    const context = { device_id: up.device_id, key_id: up.key_id, msg_id: up.msg_id };
    const plain = open(key, { ...context, direction: 'up' }, Buffer.from(up.sealed, 'base64'));
    const envelope = plain === null ? undefined : Envelope.safeParse(parsed(plain));
    const call = envelope?.success === true ? CALLS.get(envelope.data.call) : undefined;
    if (envelope?.success !== true || call === undefined) {
      dropped += 1;
      return null;
    }
    // the same message again (its answer was lost): the answer it had, not run twice
    const id = `${up.device_id}|${up.key_id}|${up.msg_id}`;
    const known = remembered.get(id);
    if (known !== undefined) return known;
    noteKeyUsed(db, up.device_id, up.key_id);
    const { status, text } = await run(call, envelope.data);
    const down = sealed(key, { ...context, direction: 'down' }, status, text);
    if (down.sealed.length > RELAY_MESSAGE_LIMIT) {
      // the cloud would refuse the whole call; the phone keeps its tap and asks again on the Wi-Fi (RC-3)
      deps.log.warn({ call: envelope.data.call, status, size: down.sealed.length }, 'rider_relay.answer_too_large');
      return sealed(key, { ...context, direction: 'down' }, 503, UNAVAILABLE);
    }
    if (status < 500) remember(id, down);
    return down;
  }

  async function run(call: { method: 'GET' | 'POST'; url: string }, envelope: z.infer<typeof Envelope>): Promise<{ status: number; text: string }> {
    const response = await deps.app.inject({
      method: call.method,
      url: call.url,
      remoteAddress: CALLER,
      headers: {
        host: `127.0.0.1:${deps.port}`,
        authorization: `Bearer ${envelope.device_token}`,
        ...(envelope.session_token === undefined ? {} : { 'x-session-token': envelope.session_token }),
        ...(envelope.queued_at === undefined ? {} : { 'x-queued-at': String(envelope.queued_at) }),
        ...(call.method === 'POST' ? { 'content-type': 'application/json' } : {}),
      },
      ...(envelope.query === undefined ? {} : { query: envelope.query }),
      ...(call.method === 'POST' ? { payload: JSON.stringify(envelope.body ?? null) } : {}),
    });
    return { status: response.statusCode, text: response.body };
  }

  function remember(id: string, down: DownMessage): void {
    remembered.set(id, down);
    if (remembered.size > REMEMBERED) remembered.delete(remembered.keys().next().value!);
  }

  function schedule(ms: number): void {
    timer = setTimeout(() => {
      void tick()
        .catch((err: unknown) => {
          deps.log.error({ err }, 'rider_relay.failed');
          return BACK_OFF_MAX_MS;
        })
        .then((next) => {
          if (!stopped) schedule(next);
        });
    }, ms);
    timer.unref();
  }

  return {
    tick,
    dropped: () => dropped,
    start() {
      if (timer === null && !stopped) schedule(deps.firstMs ?? ASK_MS);
    },
    stop() {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    },
  };
}

const UNAVAILABLE = JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'SERVICE_UNAVAILABLE', details: {}, request_id: '' } });

/** `body` is the route's JSON as it is. */
function sealed(key: Buffer, context: SealContext, status: number, body: string): Extract<RelayDown, { sealed: string }> & { device_id: string } {
  const text = seal(key, context, `{"status":${status},"body":${body === '' ? 'null' : body}}`).toString('base64');
  return { device_id: context.device_id, msg_id: context.msg_id, key_id: context.key_id, sealed: text };
}

function parsed(plain: Buffer): unknown {
  try {
    return JSON.parse(plain.toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
}

const workers = new WeakMap<FastifyInstance, RelayWorker>();

export function bindRelayWorker(app: FastifyInstance, worker: RelayWorker): void {
  workers.set(app, worker);
}

export function relayWorker(app: FastifyInstance): RelayWorker {
  const worker = workers.get(app);
  if (worker === undefined) throw new Error('rider relay worker is not bound');
  return worker;
}
