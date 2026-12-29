import type { DeviceType, Masked, Scope } from '@pos/domain';
import { AlertReceiptsResponse, AlertsInboxResponse, RequestsToAnswerResponse, type SendTestAlertPayload } from '@pos/events';
import type { HubError, HubResult } from '../../api/hub-admin';
import { createReadHealth, JOIN_MAX_AGE_MS, REQUEST_TIMEOUT_MS, type ReadHealth } from '../../api/net';
import { reloadFirstError } from '../../app/new-version';
import { newUlid } from '../../app/ulid';
import type { ReceiptsData } from '../alerts/Receipts';
import { auditLogPath, AuditLogResponse, AuditStaffResponse, type AuditPage, type AuditQuery, type AuditStaffRow, type BusinessDayWindow } from '../audit/api';
import type { RequestRow } from '../alerts/RequestsToAnswer';

// 01d task 41: the staff entry's hub client on the device routes (00 §6.3): the device token as
// `Authorization: Bearer`, the staff session as `X-Session-Token`. Sign-in is 00's `POST /auth/pin` (the staff
// PIN flow the admin-stock page uses, on the device route), sign-out `POST /auth/logout`. The session token is
// held in memory only. The F §6.3 envelope ids come from the page (`PageMeta`, served by the hub).

export interface Device {
  token: string;
  id: string;
  type: DeviceType;
}

/** What the hub puts into /staff/index.html (apps/hub/src/server.ts, proposed AD). */
export interface PageMeta {
  tenantId: string;
  branchId: string;
  branchName: string;
  hubNowMs: number;
  utcOffsetMs: number;
}

export function readPageMeta(doc: Document = document): PageMeta | null {
  const get = (name: string) => doc.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? null;
  const tenantId = get('pos-tenant-id');
  const branchId = get('pos-branch-id');
  if (tenantId === null || branchId === null) return null;
  const num = (name: string) => {
    const v = Number(get(name));
    return Number.isFinite(v) ? v : 0;
  };
  return { tenantId, branchId, branchName: get('pos-branch-name') ?? '', hubNowMs: num('pos-hub-now-ms'), utcOffsetMs: num('pos-hub-utc-offset-ms') };
}

export interface RosterPerson {
  staff_id: string;
  display_name: string;
  locked_until: number | null;
}

export interface SignedIn {
  session_token: string;
  session_id: string;
  staff_id: string;
  display_name: string;
  role_ids: string[];
  idle_ttl_ms: number;
}

/**
 * 01b §3.3 effective permission, kept whole (02a §3.15, R5): `scope` on a granting result, the approver roles on
 * `requires_approval` (shape of apps/hub/src/auth/staff-directory.ts Resolution).
 */
export type Resolution = (
  | { grant: 'allowed'; scope: Scope }
  | { grant: 'requires_approval'; approver_role_ids: string[]; scope: Scope }
  | { grant: 'not_granted' }
  | { grant: 'denied' }
) & { masked?: Masked };

export interface SessionInfo {
  permissions: Record<string, Resolution>;
  /** §6.7: the session's person (the hub sends it; ⚠️ 12 v1.6 D-21 checks a reload's hand-over against it) */
  staff?: { staff_id: string } | null | undefined;
  /** 05a §6.7: this device's profile (`access`, `screens`); absent on a hub that does not send it yet */
  device?: { device_id: string; screens: string[]; access: 'everyone' | 'listed'; point_id: string | null } | undefined;
}

/**
 * 02b §3.12 / 00 H-1: a queued command is replayed with its own id, its queue time and its person's session.
 * `sessionToken` and `actorId` go together: the hub refuses an envelope whose actor_id is not the session's staff
 * (commands/route.ts:106), so a replay as the person who queued it (Q-2) names both; without them, the signed-in
 * session and person.
 */
export type CommandOptions = {
  /** the queue entry's command_id (the same id on every replay, M19) */
  commandId?: string;
  /**
   * hub-clock ms the command was queued at → `X-Queued-At` (read by the hub on queueable commands only). Sent
   * rounded to whole ms; a value that is not a finite number ≥ 0 sends no header (the hub accepts /^\d{1,15}$/ only).
   */
  queuedAt?: number;
} & (
  | {
      /** the session of the person who queued it (memory only, Q-2) */
      sessionToken: string;
      /** that person's staff id (the entry's staff_id) */
      actorId: string;
    }
  | { sessionToken?: undefined; actorId?: undefined }
);

/** `X-Queued-At` value: Math.round of the hub-clock estimate, or null when it is not usable. */
export function queuedAtHeader(queuedAt: number): string | null {
  if (!Number.isFinite(queuedAt) || queuedAt < 0) return null;
  const whole = Math.round(queuedAt);
  return whole <= 999_999_999_999_999 ? String(whole) : null;
}

/** The hub's command route (apps/hub/src/commands/registry.ts toKebab): `OpenTable` → `open-table`. */
export function toKebab(commandType: string): string {
  return commandType
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

export type InboxPage = ReturnType<(typeof AlertsInboxResponse)['parse']>;

/** The session is gone (ended, idle, replaced): the page signs out. */
const SIGNED_OUT = new Set(['SESSION_INVALID', 'SESSION_EXPIRED']);

export interface StaffApiOptions {
  device: Device;
  meta: PageMeta;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  baseUrl?: string;
  newCommandId?: () => string;
  onSignedOut: () => void;
  /** ⚠️ 00 v1.16 CR-1: the time limit of one request (default REQUEST_TIMEOUT_MS, 10 s) */
  timeoutMs?: number;
  /** ⚠️ 00 v1.16 CR-2: the page's monotonic clock (default performance.now) — how long a read has been in flight */
  now?: () => number;
  /** ⚠️ 12 v1.6 (QA, owner D-18; QA R3-22): true while the page is on an old build — every command is refused on the device */
  reloadFirst?: () => boolean;
}

/** ⚠️ 00 v1.16 CR-4 / CR-5: what let a request go — none: the network or the time limit (CR-1) */
type Why = 'superseded' | 'session' | 'caller';

/** ⚠️ 00 v1.16 CR-4 / CR-5: the page let the request go; nothing to show, no sign of a bad network */
const ABORTED = { ok: false, error: { kind: 'network', aborted: true } } as const satisfies HubResult<never>;

export function createStaffApi(o: StaffApiOptions) {
  const fetchFn = o.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const base = o.baseUrl ?? '';
  const newCommandId = o.newCommandId ?? (() => newUlid());
  const timeoutMs = o.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const now = o.now ?? (() => performance.now());
  let session: { token: string; staffId: string } | null = null;
  // ⚠️ 00 v1.16 §8.7 (QA14 NET): every request in flight with the session token it carried (CR-4); the reads in flight
  // by session and path (CR-2: joined; one older than JOIN_MAX_AGE_MS is aborted and sent again)
  interface Flight {
    token: string | null;
    read: boolean;
    ctrl: AbortController;
    why: Why | null;
  }
  const flights = new Set<Flight>();
  /** CR-2: a read in flight; `after` the one follow-up read its later callers share (00 v1.19 IQ26-1) */
  type ReadEntry = {
    seq: number;
    at: number;
    flight: Flight;
    joinable: boolean;
    ended: Promise<HubResult<unknown>>;
    done: Promise<HubResult<unknown>>;
    next?: Promise<HubResult<unknown>>;
    after?: Promise<HubResult<unknown>>;
  };
  const reads = new Map<string, ReadEntry>();
  let readSeq = 0;
  /** CR-6: the hub's reads answer (false from a request with no answer until the next answer) */
  const health: ReadHealth = createReadHealth();
  /** CR-4: a sign-in, a switch, a sign-out or an end lets every read of the other sessions go (commands finish) */
  const abortReadsExcept = (keep: string | null) => {
    for (const f of [...flights]) {
      if (!f.read || f.token === null || f.token === keep) continue;
      f.why ??= 'session';
      f.ctrl.abort();
    }
  };

  /** one request on the wire: the time limit covers the reply's body too (CR-1) */
  async function once(f: Flight, path: string, init: RequestInit): Promise<{ status: number; parsed: unknown } | Why | 'network'> {
    flights.add(f);
    const timer = setTimeout(() => f.ctrl.abort(), timeoutMs);
    try {
      const response = await fetchFn(base + path, { ...init, signal: f.ctrl.signal });
      const parsed: unknown = await response.json().catch(() => (f.ctrl.signal.aborted ? ABORTED : null));
      if (parsed === ABORTED) return f.why ?? 'network';
      return { status: response.status, parsed };
    } catch {
      return f.why ?? 'network';
    } finally {
      clearTimeout(timer);
      flights.delete(f);
    }
  }

  /** `schema`: the @pos/events Zod schema of the whole reply body; a reply that does not match is refused. */
  function send<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    withSession = true,
    schema?: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
    extra?: { sessionToken?: string; queuedAt?: number; signal?: AbortSignal },
  ): Promise<HubResult<T>> {
    const headers: Record<string, string> = { Authorization: `Bearer ${o.device.token}` };
    if (extra?.sessionToken !== undefined) headers['X-Session-Token'] = extra.sessionToken;
    else if (withSession && session !== null) headers['X-Session-Token'] = session.token;
    const token = headers['X-Session-Token'] ?? null;
    const queued = extra?.queuedAt === undefined ? null : queuedAtHeader(extra.queuedAt);
    if (queued !== null) headers['X-Queued-At'] = queued;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const init: RequestInit = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const flight = (): Flight => ({ token, read: method === 'GET', ctrl: new AbortController(), why: null });
    const run = (f: Flight) => once(f, path, init).then((r) => answer<T>(r, token, withSession, schema, extra?.sessionToken !== undefined));
    // CR-5: a read for a selection (its own signal) is never joined; the caller's abort lets it go
    const signal = extra?.signal;
    if (method !== 'GET' || signal !== undefined) {
      const f = flight();
      if (signal !== undefined) {
        if (signal.aborted) return Promise.resolve(ABORTED);
        signal.addEventListener('abort', () => ((f.why ??= 'caller'), f.ctrl.abort()), { once: true });
      }
      return run(f);
    }
    // CR-2: one read in flight per session and path
    const key = `${token ?? ''} ${path}`;
    const start = (): Promise<HubResult<unknown>> => {
      const old = reads.get(key);
      const f = flight();
      const entry: ReadEntry = { seq: (readSeq += 1), at: now(), flight: f, joinable: true, ended: Promise.resolve(ABORTED), done: Promise.resolve(ABORTED) };
      // ⚠️ Changed by 00 v1.19 (IQ26-1): joined only within the task that sent it; a later caller may have learned of
      // a change the hub committed after this read left
      queueMicrotask(() => (entry.joinable = false));
      entry.ended = run(f).then((r) => {
        if (reads.get(key) === entry) reads.delete(key);
        return r;
      });
      // superseded by a fresh copy of the same read: its callers get the new answer
      entry.done = entry.ended.then((r) => (f.why === 'superseded' && entry.next !== undefined ? entry.next : r));
      reads.set(key, entry);
      if (old !== undefined) {
        old.next = entry.done;
        old.flight.why ??= 'superseded';
        old.flight.ctrl.abort();
      }
      return entry.done;
    };
    const inFlight = reads.get(key);
    if (inFlight === undefined || now() - inFlight.at > JOIN_MAX_AGE_MS) return start() as Promise<HubResult<T>>;
    if (inFlight.joinable) return inFlight.done as Promise<HubResult<T>>;
    // ⚠️ Changed by 00 v1.19 (IQ26-1): never the answer of a read that left before this caller asked: every later
    // caller shares one follow-up read, sent when the one in flight ends (never two at once); a read of the same path
    // started since (a stuck one sent again) is already newer, so it is joined instead
    inFlight.after ??= inFlight.ended.then(() => {
      const newer = reads.get(key);
      return newer !== undefined && newer.seq > inFlight.seq ? newer.done : start();
    });
    return inFlight.after as Promise<HubResult<T>>;
  }

  function answer<T>(
    r: { status: number; parsed: unknown } | Why | 'network',
    token: string | null,
    withSession: boolean,
    schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } } | undefined,
    replay: boolean,
  ): HubResult<T> {
    if (r === 'network') {
      health.report(false);
      return { ok: false, error: { kind: 'network' } };
    }
    if (typeof r === 'string') return ABORTED;
    health.report(true);
    const { status, parsed } = r;
    if (status >= 200 && status < 300) {
      // a 2xx whose body was lost or cut: the outcome is unknown, so it reads as a lost reply (a queued command is
      // sent again with the same id and gets the hub's stored answer, M19)
      if (parsed === null || typeof parsed !== 'object') return { ok: false, error: { kind: 'network' } };
      if (schema === undefined) return { ok: true, data: (parsed as { data: T }).data };
      const checked = schema.safeParse(parsed);
      if (checked.success) return { ok: true, data: checked.data };
      return { ok: false, error: { kind: 'api', status, code: 'INVALID_RESPONSE', details: {} } };
    }
    const err = (parsed as { error?: { code?: unknown; details?: unknown } } | null)?.error;
    const code = typeof err?.code === 'string' ? err.code : 'INTERNAL_ERROR';
    const details = (typeof err?.details === 'object' && err.details !== null ? err.details : {}) as Record<string, unknown>;
    if (withSession && SIGNED_OUT.has(code)) {
      // ⚠️ 00 v1.16 CR-4 (QA14-6): only the session this request carried, and only while it is still the page's, signs
      // out. Another person's queued replay (Q-2) gets the code (its caller logs it); an earlier session's reply is
      // dropped (a poll that left before a PIN switch never signs the new person out).
      if (token !== null && token === session?.token) {
        session = null;
        abortReadsExcept(null);
        o.onSignedOut();
        return { ok: false, error: { kind: 'signed_out' } };
      }
      if (!replay) return ABORTED;
    }
    return { ok: false, error: { kind: 'api', status, code, details } satisfies HubError };
  }

  /** 00 §6.3 envelope to `POST /commands/<kebab(commandType)>`; `opts` for a queued replay (02b §3.12). */
  async function command<T>(commandType: string, payload: unknown, opts: CommandOptions = {}): Promise<HubResult<T>> {
    // ⚠️ 12 v1.6 (QA, owner D-18; QA R3-22): a page on an old build sends nothing (sign-in, sign-out and reads still go)
    if (o.reloadFirst?.() === true) return { ok: false, error: reloadFirstError() };
    // a token without its person would be refused by the hub (actor_id ≠ session) and land in the queue log: refused
    // here, nothing sent
    if ((opts.sessionToken === undefined) !== (opts.actorId === undefined))
      return { ok: false, error: { kind: 'api', status: 0, code: 'CLIENT_SESSION_WITHOUT_ACTOR', details: { local: true } } };
    const extra: { sessionToken?: string; queuedAt?: number } = {};
    if (opts.sessionToken !== undefined) extra.sessionToken = opts.sessionToken;
    if (opts.queuedAt !== undefined) extra.queuedAt = opts.queuedAt;
    const answer = await send<{ result: T }>(
      'POST',
      `/commands/${toKebab(commandType)}`,
      {
        command_id: opts.commandId ?? newCommandId(),
        tenant_id: o.meta.tenantId,
        branch_id: o.meta.branchId,
        command_type: commandType,
        payload,
        occurred_at: Date.now(),
        actor_id: opts.actorId ?? session?.staffId ?? null,
        device_id: o.device.id,
      },
      true,
      undefined,
      extra,
    );
    if (!answer.ok) return answer;
    // 00 §6.3: `{ data: { command_id, event_ids, result } }`; anything else is a lost reply (as above)
    const data = answer.data as { result?: T } | null | undefined;
    if (data === null || typeof data !== 'object' || !('result' in data)) return { ok: false, error: { kind: 'network' } };
    return { ok: true, data: data.result as T };
  }

  /**
   * `GET <path>` with the session; the reply's `data`. `schema` (a Zod schema of `data`): a reply that does not
   * match is refused as INVALID_RESPONSE.
   */
  async function query<T>(
    path: string,
    schema?: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
    opts: { signal?: AbortSignal } = {},
  ): Promise<HubResult<T>> {
    const answer = await send<T>('GET', path, undefined, true, undefined, opts.signal === undefined ? undefined : { signal: opts.signal });
    if (!answer.ok || schema === undefined) return answer;
    const checked = schema.safeParse(answer.data);
    return checked.success ? { ok: true, data: checked.data } : { ok: false, error: { kind: 'api', status: 200, code: 'INVALID_RESPONSE', details: {} } };
  }

  return {
    device: o.device,
    meta: o.meta,
    sessionToken: () => session?.token ?? null,
    /** the signed-in person's staff id (a queue entry remembers it with the token, Q-2) */
    staffId: () => session?.staffId ?? null,
    command,
    query,
    /** ⚠️ 00 v1.16 CR-6: do the hub's reads answer (the header's Live) */
    health,

    /** 00 staff-roster: people with a PIN (01b B3), no session; countsAsActivity false. 08c G-3 (a): + no_pin_staff (ids, names). */
    roster: () => send<{ staff: RosterPerson[]; active_session: { staff_id: string; display_name: string } | null; no_pin_staff?: { staff_id: string; name: string }[] }>('GET', '/queries/staff-roster', undefined, false),

    async signIn(staffId: string, pin: string, takeover: boolean): Promise<HubResult<SignedIn>> {
      const answer = await send<SignedIn>('POST', '/auth/pin', { staff_id: staffId, pin, takeover }, false);
      if (answer.ok) {
        session = { token: answer.data.session_token, staffId: answer.data.staff_id };
        abortReadsExcept(session.token); // ⚠️ 00 v1.16 CR-4: the earlier person's polls go
      }
      return answer;
    },

    async signOut(): Promise<void> {
      abortReadsExcept(null); // ⚠️ 00 v1.16 CR-4: the session's reads go; the logout itself is a command
      const was = session;
      if (was !== null) await send('POST', '/auth/logout', {});
      if (session === was) session = null;
    },

    /** The session ended on the hub (4401, idle): forget it without a call. */
    drop(): void {
      session = null;
      abortReadsExcept(null); // ⚠️ 00 v1.16 CR-4
    },

    /**
     * ⚠️ 05 v1.0.50 QD-13 (R3-35, lead ruling): a phone's kept session after a reload — used only until the hub's
     * session read (the caller's next call) confirms it; a refusal there forgets it as any SESSION_* answer does.
     */
    restore(s: { token: string; staffId: string }): void {
      session = { token: s.token, staffId: s.staffId };
      abortReadsExcept(s.token);
    },

    session: () => send<SessionInfo>('GET', '/queries/session'),
    /** §6.7: a page of the inbox (50), with the cursor of the next page. */
    async inbox(cursor: string | null): Promise<HubResult<{ alerts: InboxPage['data']['alerts']; next_cursor: string | null }>> {
      const query = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      const answer = await send<InboxPage>('GET', `/queries/alerts-inbox?limit=50${query}`, undefined, true, AlertsInboxResponse);
      if (!answer.ok) return answer;
      return { ok: true, data: { alerts: answer.data.data.alerts, next_cursor: answer.data.meta.next_cursor } };
    },
    /** 12r v0.10 §6.5: the picture of a door payment; null = not available (deleted, a restored hub, no answer) */
    async doorPhoto(door_payment_id: string): Promise<Blob | null> {
      const headers: Record<string, string> = { Authorization: `Bearer ${o.device.token}`, ...(session === null ? {} : { 'X-Session-Token': session.token }) };
      try {
        const res = await fetchFn(`${base}/delivery/door-payments/${encodeURIComponent(door_payment_id)}/photo`, { headers, signal: AbortSignal.timeout(timeoutMs) });
        return res.ok ? await res.blob() : null;
      } catch {
        return null;
      }
    },
    /** F §6.3: a cursor-paged query (05 §6.26 Z list): the reply's `data` with `meta.next_cursor`. */
    async page<T>(path: string): Promise<HubResult<{ data: T; next_cursor: string | null }>> {
      const answer = await send('GET', path, undefined, true, PAGE_REPLY);
      if (!answer.ok) return answer;
      return { ok: true, data: { data: answer.data.data as T, next_cursor: answer.data.meta.next_cursor } };
    },
    /** 04 v1.0.4 §6.5 (VU2): a page of the audit log, with the cursor of the next page. */
    async auditLog(q: AuditQuery, cursor: string | null, limit?: number): Promise<HubResult<AuditPage>> {
      const answer = await send('GET', auditLogPath(q, cursor, limit), undefined, true, AuditLogResponse);
      if (!answer.ok) return answer;
      return { ok: true, data: { entries: answer.data.data.entries, next_cursor: answer.data.meta.next_cursor } };
    },
    /** 04 v1.0.4 §6.5b (VU2): everyone in staff_names, leavers marked by in_directory false. */
    /** ⚠️ 05 v1.0.81 QA21-19: the business day (open, else the last closed one) — the Activity log's default date */
    businessDay: (): Promise<HubResult<{ day: BusinessDayWindow | null }>> => query<{ day: BusinessDayWindow | null }>('/queries/business-day'),
    async auditStaff(): Promise<HubResult<AuditStaffRow[]>> {
      const answer = await send('GET', '/queries/audit-staff', undefined, true, AuditStaffResponse);
      return answer.ok ? { ok: true, data: answer.data.data.staff } : answer;
    },
    async requests(): Promise<HubResult<{ requests: RequestRow[] }>> {
      const answer = await send('GET', '/queries/requests-to-answer', undefined, true, RequestsToAnswerResponse);
      return answer.ok ? { ok: true, data: answer.data.data } : answer;
    },
    async receipts(alertId: string): Promise<HubResult<ReceiptsData>> {
      const answer = await send('GET', `/queries/alert-receipts?alert_id=${encodeURIComponent(alertId)}`, undefined, true, AlertReceiptsResponse);
      return answer.ok ? { ok: true, data: answer.data.data } : answer;
    },
    /** §6.23 hub_time (S47): the hub clock again after sign-in; null when the hub has no config yet. */
    async hubTime(): Promise<HubResult<{ now_ms: number; utc_offset_ms: number } | null>> {
      const answer = await send<{ hub_time?: { now_ms?: unknown; utc_offset_ms?: unknown } } | null>('GET', '/queries/branch-config');
      if (!answer.ok) return answer;
      const time = answer.data?.hub_time;
      const ok = typeof time?.now_ms === 'number' && typeof time.utc_offset_ms === 'number';
      return { ok: true, data: ok ? { now_ms: time.now_ms as number, utc_offset_ms: time.utc_offset_ms as number } : null };
    },
    markSeen: (alertIds: string[]) => command<{ seen: string[] }>('MarkAlertsSeen', { alert_ids: alertIds }),
    sendTestAlert: (target: SendTestAlertPayload['target']) => command<{ alert_id: string }>('SendTestAlert', { target }),
  };
}

/** A paged reply (F §6.3): an object `data` and `meta.next_cursor` string | null; its `data` is the caller's to read. */
const PAGE_REPLY = {
  safeParse(v: unknown): { success: true; data: { data: unknown; meta: { next_cursor: string | null } } } | { success: false } {
    const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
    const meta = typeof o?.['meta'] === 'object' && o['meta'] !== null ? (o['meta'] as Record<string, unknown>) : null;
    const next = meta?.['next_cursor'];
    if (o === null || typeof o['data'] !== 'object' || o['data'] === null || !(next === null || typeof next === 'string')) return { success: false };
    return { success: true, data: { data: o['data'], meta: { next_cursor: next } } };
  },
};

export type StaffApi = ReturnType<typeof createStaffApi>;
