import { DomainError, MONEY_PERMISSIONS, OWNER_CLOSE_REASONS, type REQUEST_DECISIONS } from '@pos/domain';
import {
  latestVersion,
  type AlertClosedPayload,
  type AlertDetails,
  type AlertDisplay,
  type AlertLinkTarget,
  type AlertRaisedPayloadV12,
  type AlertTarget,
  type EventDraft,
  type PosEvent,
} from '@pos/events';
import type Database from 'better-sqlite3';
import { deviceProfile } from '../auth/device-profile.js';
import type { StaffDirectory } from '../auth/staff-directory.js';
import type { CommandCtx } from '../commands/registry.js';
import { rawDbOf } from '../engine-host/read-only-tx.js';
import type { WriterTx } from '../engine-host/writer.js';
import type { WsHub } from '../ws/server.js';
import { kindOf, safeLink, type AlertKind, type AlertRecord, type RequestResultValues } from './kinds.js';
import { askRoutes, routeAsk, routeRecipients, type RouteRow } from './routes.js';
import { alertTxCache, batchReads, resolveStep, type AlertRequestPart, type AlertRow, type Recipient, type RecipientRow } from './targets.js';
import { recordReceipt } from './receipts.js';
import { cachedPrepare } from './statements.js';

// 01d §6.1 / §4.2 `alerts.raise` / `alerts.raiseMany`: pure on the transaction (the caller appends the
// drafts). Dedupe on (kind, dedupe_key) (open alert or a key returned earlier in this transaction), schema
// checks of values / details (§3.12), the request part, step 0 resolved and routed (§3.4), or the G1-9d
// shortcut for approval kinds whose step-0 answerers have no route (§3.5). Statements ≤ 6 + R + T
// (dedupe 1, the cached fixed reads 5, one call per resolver kind and per registered route); raiseMany
// costs the same as one raise. `details` is never logged (§7).
// ⚠️ Changed by 05a (row D-2), 01d v1.3.5 §4.2 gap G-d: `ctx.permission` is read only for `masked === 'downgraded'`
// (05a §3.3a, §3.9 rule 1): an approval kind is then stored `named` (receiver = the requester, a listed device of theirs
// connected now) or `holders` (the kind's range_permission, else its base_permission); no statement (was: "never read", v0.4 m7).

/** §4.2 `tickCtx(tx, now)` shape: a tick-raised alert has `raised_device_id = 'hub'`. */
export interface TickCtx {
  tx: WriterTx;
  now: number;
  actor_id: null;
  device_id: 'hub';
  session: null;
  permission: null;
}

/** A command handler's ctx, or a tick's. */
export type AlertCtx = CommandCtx | TickCtx;

/** §4.2, exactly. */
export interface RaiseInput {
  kind: string;
  subject: { stream_type: PosEvent['stream_type']; stream_id: string };
  target: AlertTarget;
  values?: Record<string, unknown>;
  display: AlertDisplay;
  details?: AlertDetails;
  dedupe_key: string;
  requester_staff_id?: string | null;
  /**
   * ⚠️ 05 v1.0.41 DB-28 (G-23): `holders: true` stores an `approval` kind's request as `holders` of its own permission
   * (the range permission, else the base one) — the shape the downgraded raise stores when no listed device reaches the
   * requester — whatever the requester's grant: a request raised for a person by another command (VerifyPayment's
   * "Not received" reopen), answered by a different holder.
   */
  request?: { approver_role_ids?: string[]; receiver_staff_id?: string; holders?: true; beneficiary_staff_id?: string };
  /**
   * 01d §3.10 (v1.0 #2, R2): the seat a personal notice is hidden from (`AlertRaised.hidden_from`): the
   * session and device that sent the answer or the PIN. Omitted or null → not hidden. Internal to 01d's
   * personal notices (pin_use_failed, approval_receipt, answered_on_requester_device).
   */
  hidden_from?: { session_id: string; device_id: string } | null;
  /**
   * 01d v1.2.5 D-2 (G-8), internal: when every routed step-0 recipient is this person (or there is none), the
   * input raises nothing (`events: []`); judged on the real recipients, no extra statement. Used by
   * AnswerRequest's `result_also_to` raise (= the requester).
   */
  drop_if_only?: string;
}

export interface RaiseResult {
  alert_id: string;
  events: EventDraft[];
  deduped: boolean;
  requester_staff_id: string | null;
}

/** What raise needs beyond the transaction: the hub's directory and socket lists (in memory, no statement). */
export interface AlertEnv {
  directory(): StaffDirectory;
  ws(): WsHub;
}

const envs = new WeakMap<Database.Database, AlertEnv>();

/** Bound once per hub database by `registerAlerts` (tests bind a fake WsHub). */
export function bindAlertEnv(db: Database.Database, env: AlertEnv): void {
  envs.set(db, env);
}

function envOf(tx: WriterTx): AlertEnv {
  // keyed by the connection, also through a readOnlyTx view (prepare / preRead); reads still use tx.db
  const env = envs.get(rawDbOf(tx.db));
  if (env === undefined) throw new Error('alerts: env is not bound (registerAlerts)');
  return env;
}

/** The hub's directory for a tick transaction (the flag pass, §3.9), in memory, no statement. */
export function alertDirectoryOf(tx: WriterTx): StaffDirectory {
  return envOf(tx).directory();
}

/** The envelope facts of a raise; `'actor' in ctx` tells a command ctx from a tick ctx (no getter is read). */
function envelopeOf(ctx: AlertCtx): { now: number; actor_id: string | null; device_id: string } {
  if ('actor' in ctx) return { now: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  return { now: ctx.now, actor_id: ctx.actor_id, device_id: ctx.device_id };
}

/** 05a §3.3 `MONEY_PERMISSIONS`: the permissions whose `allowed` grant the session view downgrades. */
const MONEY: ReadonlySet<string> = new Set(MONEY_PERMISSIONS);

const dedupeKey = (kind: string, key: string): string => `${kind}\u0000${key}`;

function kindFor(name: string): AlertKind {
  const kind = kindOf(name);
  if (kind === undefined) throw new Error(`alerts.raise: kind '${name}' is not registered`);
  return kind;
}

function invalid(issue: 'values_invalid' | 'details_invalid', kind: string, paths: PropertyKey[][]): DomainError {
  // paths only: never the values (§7)
  return new DomainError('VALIDATION_FAILED', { issue, kind, fields: paths.map((path) => path.map(String).join('.')) });
}

/**
 * ⚠️ Changed by 05a (row D-2), 05a §3.9 rule 1 (a), 01d v1.3.5 §3.3 "Raise from a downgraded grant": the requester is
 * on ≥ 1 unrevoked `listed` device (the in-memory `deviceProfile` map holds unrevoked devices only) that is connected
 * now. ⚠️ Changed by 05a v1.0.4 (G-h (a)): route-level — the device counts only if it would reach the requester now:
 * the requester's OWN open staff session socket on it, or its alert-mode socket when it is bound to them permanently
 * (`listed` with exactly one person, §3.8). Someone else signed in on a listed device listing them does not count.
 * The hub's in-memory socket lists, no statement.
 */
function listedDeviceConnected(ws: WsHub, staffId: string): boolean {
  const listed = (deviceId: string, only: boolean): boolean => {
    const profile = deviceProfile(deviceId);
    return profile !== undefined && profile.access === 'listed' && profile.staff_ids.has(staffId) && (!only || profile.staff_ids.size === 1);
  };
  return (
    ws.connectedSessions().some((s) => s.kind === 'staff' && s.staffId === staffId && listed(s.deviceId, false)) ||
    ws.alertSockets().some((s) => listed(s.deviceId, true))
  );
}

/** The downgraded raise's stored right (05a §3.9 rule 1): `named` to this person, or (null) `holders`. Chosen once, at raise. */
type Downgraded = { named: string | null };

/**
 * §6.1 (5): the request part as stored (`AlertRaised.request`). ⚠️ 01d v1.3.15 DN-8 (05 v1.0.47 R-Q5): the input's
 * `beneficiary_staff_id` (the person the request's money goes to) is stored with the part whatever its right mode;
 * absent → no key (AlertRaised v9, optional).
 */
function requestPart(kind: AlertKind, input: RaiseInput, downgraded: Downgraded | null): AlertRequestPart | null {
  const part = requestPartOf(kind, input, downgraded);
  const beneficiary = input.request?.beneficiary_staff_id;
  return part === null || beneficiary === undefined ? part : { ...part, beneficiary_staff_id: beneficiary };
}

function requestPartOf(kind: AlertKind, input: RaiseInput, downgraded: Downgraded | null): AlertRequestPart | null {
  const request = kind.request;
  if (request === null) return null;
  const base = { answers: [...request.answers], needs_pin: request.needs_pin };
  if (request.right.mode === 'approval' && input.request?.holders === true) {
    const permission = request.right.range_permission ?? request.right.base_permission;
    return { ...base, right_mode: 'holders', base_permission: permission, range_permission: null, approver_role_ids: [], receiver_staff_id: null };
  }
  if (request.right.mode === 'approval' && downgraded !== null) {
    // ⚠️ Changed by 05a (row D-2), 05a §3.9 rule 1, A-2: the kind's own request (same kind, values, details, steps) with
    // the stored right in place of `approval`; AlertRaised v5's right modes, no event version change.
    if (downgraded.named !== null) {
      return { ...base, right_mode: 'named', base_permission: null, range_permission: null, approver_role_ids: [], receiver_staff_id: downgraded.named };
    }
    const permission = request.right.range_permission ?? request.right.base_permission;
    return { ...base, right_mode: 'holders', base_permission: permission, range_permission: null, approver_role_ids: [], receiver_staff_id: null };
  }
  if (request.right.mode === 'approval') {
    const roles = input.request?.approver_role_ids;
    if (roles === undefined) throw new Error(`alerts.raise('${kind.kind}'): request.approver_role_ids is required for an approval kind`);
    return {
      ...base,
      right_mode: 'approval',
      base_permission: request.right.base_permission,
      range_permission: request.right.range_permission ?? null,
      approver_role_ids: [...roles],
      receiver_staff_id: null,
    };
  }
  // ⚠️ Changed by 05 (row D-1), 01d v1.3.4 §3.3 rule 6: the holders permission is stored in `base_permission`
  // (AlertRaised v5 `right_mode: 'holders'`); no approver roles (the requester's grant is not read), no receiver.
  if (request.right.mode === 'holders') {
    return { ...base, right_mode: 'holders', base_permission: request.right.permission, range_permission: null, approver_role_ids: [], receiver_staff_id: null };
  }
  const receiver = input.request?.receiver_staff_id;
  if (receiver === undefined || receiver === '') throw new Error(`alerts.raise('${kind.kind}'): request.receiver_staff_id is required for a named kind`);
  return { ...base, right_mode: 'named', base_permission: null, range_permission: null, approver_role_ids: [], receiver_staff_id: receiver };
}

interface Pending {
  index: number;
  kind: AlertKind;
  input: RaiseInput;
  row: AlertRow;
  payload: AlertRaisedPayloadV12; // ⚠️ 05 v1.0.103 FB-13: the v12 permission list
  /** the G1-9d candidate: the kind's first escalation step, for approval kinds */
  escalation: number | null;
}

/** §4.2 `alerts.raiseMany`: one dedupe statement, the cached fixed reads, one call per resolver and route. */
function raiseMany(ctx: AlertCtx, inputs: readonly RaiseInput[]): RaiseResult[] {
  const tx = ctx.tx;
  const cache = alertTxCache(tx);
  const kinds = inputs.map((input) => kindFor(input.kind)); // §6.1 (1)
  const env = envelopeOf(ctx);
  // 05a §3.9 rule 1 / 01d §4.2 G-d: `ctx.permission` read only for `masked === 'downgraded'` (a tick's is null); the
  // grant is read only when an approval kind is raised, and the socket lists only for a downgraded one, once per
  // requester per call (memory, no statement); other raises (close's request_result, notices) never read it
  let downgradedGrant: boolean | undefined;
  const connected = new Map<string, boolean>();
  const downgradedFor = (kind: AlertKind, requester: string | null): Downgraded | null => {
    if (kind.request?.right.mode !== 'approval') return null;
    downgradedGrant ??= 'actor' in ctx && ctx.permission?.masked === 'downgraded';
    if (!downgradedGrant) return null;
    // a downgraded grant is a money permission's (05a §3.3a): the kind it raises must be a money kind's own request
    if (!MONEY.has(kind.request.right.base_permission)) {
      throw new Error(`alerts.raise('${kind.kind}'): downgraded grant raising a kind whose base_permission is not a money permission`);
    }
    if (requester === null) return { named: null };
    let on = connected.get(requester);
    if (on === undefined) {
      on = listedDeviceConnected(envOf(tx).ws(), requester);
      connected.set(requester, on);
    }
    return { named: on ? requester : null };
  };

  // §6.1 (2): open (kind, key) in one statement, unless this transaction returned the key already
  const ask = new Map<string, [string, string]>();
  for (const i of inputs) {
    const k = dedupeKey(i.kind, i.dedupe_key);
    if (!cache.keys.has(k)) ask.set(k, [i.kind, i.dedupe_key]);
  }
  const open = new Map<string, { alert_id: string; requester_staff_id: string | null }>();
  if (ask.size > 0) {
    const rows = cachedPrepare(
      tx.db,
      `SELECT alert_id, kind, dedupe_key, requester_staff_id FROM alerts
       WHERE state = 'open' AND (kind, dedupe_key) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?))`,
    ).all(JSON.stringify([...ask.values()])) as Array<{
      alert_id: string;
      kind: string;
      dedupe_key: string;
      requester_staff_id: string | null;
    }>;
    for (const row of rows) open.set(dedupeKey(row.kind, row.dedupe_key), { alert_id: row.alert_id, requester_staff_id: row.requester_staff_id });
  }

  const results: Array<RaiseResult | null> = inputs.map(() => null);
  const pending: Pending[] = [];
  // keys of this call; kept in the transaction's map only once the whole call returns (a throw keeps none)
  const fresh = new Map<string, { alert_id: string; requester_staff_id: string | null }>();
  inputs.forEach((input, index) => {
    const kind = kinds[index] as AlertKind;
    const key = dedupeKey(input.kind, input.dedupe_key);
    const hit = cache.keys.get(key) ?? fresh.get(key) ?? open.get(key);
    if (hit !== undefined) {
      results[index] = { alert_id: hit.alert_id, events: [], deduped: true, requester_staff_id: hit.requester_staff_id };
      return;
    }
    // §6.1 (3)
    const values = kind.values_schema.safeParse(input.values ?? {});
    if (!values.success) throw invalid('values_invalid', kind.kind, values.error.issues.map((i) => i.path));
    let details: AlertDetails | null = null;
    if (kind.details_schema === null) {
      if (input.details !== undefined) throw invalid('details_invalid', kind.kind, []);
    } else {
      const parsed = kind.details_schema.safeParse(input.details);
      if (!parsed.success) throw invalid('details_invalid', kind.kind, parsed.error.issues.map((i) => i.path));
      details = parsed.data as AlertDetails;
    }
    if (kind.steps[0] === undefined) throw new Error(`alerts.raise('${kind.kind}'): the kind has no step 0`);
    // §6.1 (4), (5)
    const alert_id = tx.ids.next();
    const requester = input.requester_staff_id ?? null;
    const request = requestPart(kind, input, input.request?.holders === true ? null : downgradedFor(kind, requester));
    const valuesOut = values.data as Record<string, unknown>;
    const payload: AlertRaisedPayloadV12 = {
      alert_id,
      kind: kind.kind,
      family: kind.family,
      subject_stream_type: input.subject.stream_type,
      subject_stream_id: input.subject.stream_id,
      dedupe_key: input.dedupe_key,
      requester_staff_id: requester,
      target: input.target,
      values: valuesOut,
      display: input.display,
      details,
      hidden_from: input.hidden_from == null ? null : { session_id: input.hidden_from.session_id, device_id: input.hidden_from.device_id },
      request,
    };
    const row: AlertRow = { alert_id, kind: kind.kind, requester_staff_id: requester, target: input.target, values: valuesOut, request, step: -1, raised_at: env.now };
    // G1-9d candidate. ⚠️ Changed by 05a (row D-2; owner Q-3 (a)), 01d v1.3.5 §3.5: keyed on the STORED right, so a
    // downgraded request stored `named` / `holders` gets no shortcut and escalates by its steps.
    const esc = request?.right_mode === 'approval' ? kind.steps.findIndex((s) => s.escalation === true) : -1;
    pending.push({ index, kind, input, row, payload, escalation: esc > 0 ? esc : null });
    fresh.set(key, { alert_id, requester_staff_id: requester });
  });

  if (pending.length > 0) {
    const directory = 'actor' in ctx ? ctx.directory : envOf(tx).directory();
    // §6.1 (6): step 0 and, for approval kinds, the escalation step, resolved and routed in one batch
    const items: StepItem[] = [];
    for (const p of pending) {
      items.push({ row: p.row, kind: p.kind, step: 0 });
      if (p.escalation !== null) items.push({ row: p.row, kind: p.kind, step: p.escalation });
    }
    const routed = routeSteps(tx, items, { previousStep: false, now: env.now, directory });
    let next = 0;
    const resolved = pending.map((p) => {
      const step0 = routed[next++] as RoutedStep;
      return { step0, escalation: p.escalation === null ? null : (routed[next++] as RoutedStep) };
    });

    pending.forEach((p, i) => {
      const r = resolved[i] as (typeof resolved)[number];
      const only = p.input.drop_if_only;
      if (only !== undefined && r.step0.recipients.every((x) => x.staff_id === only)) {
        // D-2 (G-8): routes only to that person (or nobody): no alert, and its key is not kept in the tx. The input
        // still used an id (minted above), so this result's alert_id names no alert; drop_if_only keys must be unique in the call.
        fresh.delete(dedupeKey(p.input.kind, p.input.dedupe_key));
        results[p.index] = { alert_id: p.row.alert_id, events: [], deduped: false, requester_staff_id: p.row.requester_staff_id };
        return;
      }
      const raised = draftOf(p.input, env, 'AlertRaised', p.payload);
      let events: EventDraft[];
      if (p.escalation !== null && r.escalation !== null && !answererHasRoute(r.step0)) {
        // G1-9d shortcut (§3.5, v1.0 #4): skip every step before the first escalation step, send it now
        events = [raised];
        for (let step = 0; step < p.escalation; step += 1) {
          events.push(draftOf(p.input, env, 'StepSkipped', { alert_id: p.row.alert_id, step, reason: 'shortcut' }));
        }
        events.push(draftOf(p.input, env, 'EscalationStepped', stepPayload(p.row.alert_id, p.escalation, r.escalation)));
      } else {
        const type = p.kind.steps[0]?.escalation === true ? 'EscalationStepped' : 'AttemptSent';
        events = [raised, draftOf(p.input, env, type, stepPayload(p.row.alert_id, 0, r.step0))];
      }
      results[p.index] = { alert_id: p.row.alert_id, events, deduped: false, requester_staff_id: p.row.requester_staff_id };
    });
  }
  for (const [key, value] of fresh) cache.keys.set(key, value);
  return results as RaiseResult[];
}

/** G1-9d: some step-0 answerer row has a route (from routeRecipients only: rows + no_route). */
function answererHasRoute(step: { recipients: RecipientRow[]; no_route: string[] }): boolean {
  const none = new Set(step.no_route);
  return step.recipients.some((r) => r.set === 'answerer' && r.staff_id !== null && r.for_staff_id === null && !none.has(r.staff_id));
}

/** One step of one alert to resolve and route (raise: step 0 / the G1-9d escalation step; the tick: the latest due step). */
export interface StepItem {
  row: AlertRow;
  kind: AlertKind;
  step: number;
}

/** A routed step: its recipient rows, route rows and the person recipients with no route (§3.4.3). */
export type RoutedStep = ReturnType<typeof routeRecipients>;

/**
 * §3.4 / §3.5 "Reads per tick", shared by raise and the tick: every item's step resolved and routed in ONE
 * batch — `batchReads` (the cached fixed reads, (7) when `previousStep`, one call per resolver kind), then
 * one `routesFor` per registered route over every person of every item (read 10). The rest is in memory.
 * Results are in `items` order. `directory` defaults to the hub's (a command passes its own ctx.directory).
 */
export function routeSteps(
  tx: WriterTx,
  items: readonly StepItem[],
  o: { previousStep: boolean; now: number; directory?: StaffDirectory },
): RoutedStep[] {
  if (items.length === 0) return [];
  const env = envOf(tx);
  const directory = o.directory ?? env.directory();
  const ws = env.ws();
  const rows = new Map<string, AlertRow>();
  const steps = new Map<string, number[]>();
  for (const item of items) {
    rows.set(item.row.alert_id, item.row);
    steps.set(item.row.alert_id, [...(steps.get(item.row.alert_id) ?? []), item.step]);
  }
  const reads = batchReads(tx, [...rows.values()], { previousStep: o.previousStep, steps });
  const resolved = items.map((item) => {
    const step = item.kind.steps[item.step];
    if (step === undefined) throw new Error(`alerts: kind '${item.kind.kind}' has no step ${item.step}`);
    return resolveStep(step, item.row, reads, directory, ws);
  });
  reads.routes = askRoutes(
    tx,
    routeAsk(
      items.map((item, i) => ({ recipients: resolved[i] as Recipient[], kind: item.kind })),
      reads,
      directory,
    ),
  );
  return items.map((item, i) => routeRecipients(resolved[i] as Recipient[], item.kind, reads, directory, ws, o.now, item.row.requester_staff_id, item.row.values));
}

/** A step event payload (AttemptSent / EscalationStepped, §4.2). */
export function stepPayload(alertId: string, step: number, routed: { recipients: RecipientRow[]; routes: RouteRow[] }): Record<string, unknown> {
  return { alert_id: alertId, step, recipients: routed.recipients, routes: routed.routes };
}

function draftOf(
  input: RaiseInput,
  env: { now: number; actor_id: string | null; device_id: string },
  eventType: string,
  payload: Record<string, unknown>,
): EventDraft {
  return draftOn(input.subject, env, eventType, payload);
}

/** An event draft on the alert's subject with the raise / tick envelope (tick: actor_id null, device_id 'hub'). */
export function draftOn(
  subject: RaiseInput['subject'],
  env: { now: number; actor_id: string | null; device_id: string },
  eventType: string,
  payload: Record<string, unknown>,
): EventDraft {
  return {
    stream_type: subject.stream_type,
    stream_id: subject.stream_id,
    event_type: eventType,
    // 01d v1.1.2 D-2: each event at its latest version (AlertRaised v5 since 05 row D-1, G-16; every other alert event is v1).
    schema_version: latestVersion(eventType),
    payload,
    occurred_at: env.now,
    actor_id: env.actor_id,
    device_id: env.device_id,
  };
}

/** §4.2 `alerts.raise`. */
function raise(ctx: AlertCtx, input: RaiseInput): RaiseResult {
  return raiseMany(ctx, [input])[0] as RaiseResult;
}

// ----------------------------------------------------------------------------------------------- close

export type OwnerCloseReason = (typeof OWNER_CLOSE_REASONS)[number];
type RequestDecision = (typeof REQUEST_DECISIONS)[number];

/** §4.2 `closeMany` item. */
export interface CloseItem {
  alert_id: string;
  reason: OwnerCloseReason;
  note?: string;
}

/** Alert ids `close` / `closeMany` returned an AlertClosed draft for in this transaction (appended or not). */
const closedInTx = new WeakMap<WriterTx, Set<string>>();

/** The facts of the request a `request_result` is about (§3.10). */
export interface ResultOf {
  alert_id: string;
  kind: string;
  subject: RaiseInput['subject'];
  requester_staff_id: string;
  display: AlertDisplay;
  /** 01d v1.3 §3.10 note / §3.13.1: the request's target (`safeLink` on its values), stored as `values.link` */
  link: AlertLinkTarget | null;
  /** ⚠️ 01d v1.3.32 (05 v1.0.81 QA21-34): the request's signed-in details — its bill and amount are copied (card only) */
  details?: Record<string, unknown> | null;
}

/**
 * 01d v1.3 §3.13.1 (M4): a stored request's target, from its kind's `link` on its `values_json`, guarded: an unknown
 * kind, unreadable values, a throwing `link` or a result outside the schema → null. Never throws, no log, no statement.
 * Computed before the copy kind's `values_schema` validation, so a bad result can never become `VALIDATION_FAILED`.
 */
export function storedRequestLink(kind: string, values_json: string): AlertLinkTarget | null {
  const def = kindOf(kind);
  if (def === undefined) return null;
  let values: unknown;
  try {
    values = JSON.parse(values_json);
  } catch {
    return null;
  }
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return null;
  return safeLink(def, values as Record<string, unknown>);
}

/**
 * §3.10 `request_result` input: to the requester, on the request's subject, with the request's lock-safe
 * display; the decision and answerer (answer) or the closer and reason (close) as values, the closer's note
 * as signed-in-only `details.reason` (§3.12, at most 200 characters; the full note stays on AlertClosed).
 */
export function requestResultInput(
  request: ResultOf,
  outcome: { close_reason: RequestResultValues['close_reason']; decision: RequestDecision | null; by_staff_id: string | null; by_name?: string | null; note?: string | null },
  // 01d v1.2.5 D-2 (G-8): the `result_also_to` raise's target and dedupe key (default: the requester, `request_result:<id>`)
  overrides: { target?: AlertTarget; dedupe_key?: string } = {},
): RaiseInput {
  const values: RequestResultValues = {
    request_alert_id: request.alert_id,
    request_kind: request.kind,
    close_reason: outcome.close_reason,
    decision: outcome.decision,
    by_staff_id: outcome.by_staff_id,
    by_name: outcome.by_name ?? null, // ⚠️ 01d v1.3.15 (05 F32): who answered, by name
    link: request.link, // 01d v1.3 §3.10 note: the request's place
  };
  const note = outcome.note ?? null;
  // ⚠️ 01d v1.3.32 (05 v1.0.81 QA21-34): the request's bill and amount, signed-in card only
  const d = request.details ?? {};
  const identifier = typeof d['identifier'] === 'string' && d['identifier'] !== '' ? d['identifier'].slice(0, 40) : null;
  const amount = typeof d['amount'] === 'number' && Number.isSafeInteger(d['amount']) ? d['amount'] : null;
  return {
    kind: 'request_result',
    subject: request.subject,
    target: overrides.target ?? { kind: 'person', staff_id: request.requester_staff_id },
    values,
    display: request.display,
    details: {
      ...(note === null || note === '' ? {} : { reason: note.slice(0, 200) }),
      ...(identifier === null ? {} : { identifier }),
      ...(amount === null ? {} : { amount }),
    },
    dedupe_key: overrides.dedupe_key ?? `request_result:${request.alert_id}`,
  };
}

interface CloseRow {
  alert_id: string;
  kind: string;
  state: 'open' | 'closed';
  subject_stream_type: PosEvent['stream_type'];
  subject_stream_id: string;
  requester_staff_id: string | null;
  display_json: string;
  /** 01d v1.3 §3.13.1: in the same SELECT, for the request_result's `values.link` (no statement added) */
  values_json: string;
  /** ⚠️ 01d v1.3.32 (05 v1.0.81 QA21-34): same SELECT, the request's bill and amount for its result's card */
  details_json: string | null;
  is_request: 0 | 1;
}

/** ⚠️ 01d v1.3.32: a stored request's details, guarded (unreadable → none; never throws). */
function detailsOf(json: string | null): Record<string, unknown> | null {
  if (json === null) return null;
  try {
    const v: unknown = JSON.parse(json);
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** §6.1 close / §4.2 `closeMany`: one alert read for every id and one `raiseMany` for the request_result raises. */
function closeMany(ctx: AlertCtx, items: readonly CloseItem[]): EventDraft[] {
  for (const item of items) {
    if (!(OWNER_CLOSE_REASONS as readonly string[]).includes(item.reason)) {
      throw new Error(`alerts.close: reason '${String(item.reason)}' is not an owner close reason`);
    }
  }
  const tx = ctx.tx;
  const done = closedInTx.get(tx) ?? new Set<string>();
  // a closed alert, one closed earlier in this transaction, or a repeated id → no events (§3.3)
  const wanted: CloseItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (done.has(item.alert_id) || seen.has(item.alert_id)) continue;
    seen.add(item.alert_id);
    wanted.push(item);
  }
  if (wanted.length === 0) return [];

  const rows = cachedPrepare(
    tx.db,
    `SELECT alert_id, kind, state, subject_stream_type, subject_stream_id, requester_staff_id, display_json, values_json,
            details_json, request_json IS NOT NULL AS is_request
     FROM alerts WHERE alert_id IN (SELECT value FROM json_each(?))`,
  ).all(JSON.stringify(wanted.map((i) => i.alert_id))) as CloseRow[];
  const byId = new Map(rows.map((r) => [r.alert_id, r]));

  const env = envelopeOf(ctx);
  const by = env.actor_id;
  // ⚠️ 01d v1.3.15 (05 F32): the closer's name for the request_result (memory, no statement)
  const closerDirectory = (): StaffDirectory => envOf(tx).directory();
  const closes: Array<{ id: string; closed: EventDraft; result: number | null }> = [];
  const results: RaiseInput[] = [];
  for (const item of wanted) {
    const row = byId.get(item.alert_id);
    // gone (retention deletes closed alerts only) or closed already: whoever committed first won (§3.3)
    if (row === undefined || row.state !== 'open') continue;
    const subject = { stream_type: row.subject_stream_type, stream_id: row.subject_stream_id };
    const payload: AlertClosedPayload = { alert_id: row.alert_id, reason: item.reason, by_staff_id: by, note: item.note ?? null };
    const closed = draftOn(subject, env, 'AlertClosed', payload);
    let result: number | null = null;
    if (row.is_request === 1 && row.requester_staff_id !== null && (item.reason === 'obsolete' || item.reason === 'overridden')) {
      result = results.length;
      results.push(
        requestResultInput(
          {
            alert_id: row.alert_id,
            kind: row.kind,
            subject,
            requester_staff_id: row.requester_staff_id,
            display: JSON.parse(row.display_json) as AlertDisplay,
            // 01d v1.3 §3.13.1 (M4): guarded; a throw never aborts the merge / split / bill / clean that closes it
            link: storedRequestLink(row.kind, row.values_json),
            details: detailsOf(row.details_json), // ⚠️ 01d v1.3.32 (05 v1.0.81 QA21-34)
          },
          { close_reason: item.reason, decision: null, by_staff_id: by, by_name: by === null ? null : (closerDirectory().get(by)?.display_name ?? null), note: item.note ?? null },
        ),
      );
    }
    closes.push({ id: row.alert_id, closed, result });
  }
  // through the exported object, so callers (and tests) see the one batched raise
  const raised = results.length === 0 ? [] : alerts.raiseMany(ctx, results);
  const events: EventDraft[] = [];
  for (const c of closes) {
    events.push(c.closed);
    if (c.result !== null) events.push(...(raised[c.result] as RaiseResult).events);
  }
  for (const c of closes) done.add(c.id);
  closedInTx.set(tx, done);
  return events;
}

/** §4.2 `alerts.close`: `[AlertClosed]` (+ request_result for a request closed obsolete / overridden); closed → []. */
function close(ctx: AlertCtx, alertId: string, reason: OwnerCloseReason, note?: string): EventDraft[] {
  return closeMany(ctx, [note === undefined ? { alert_id: alertId, reason } : { alert_id: alertId, reason, note }]);
}

// ------------------------------------------------------------------------------------------------ reads

interface RecordRow {
  alert_id: string;
  kind: string;
  family: AlertRecord['family'];
  subject_stream_type: string;
  subject_stream_id: string;
  dedupe_key: string;
  requester_staff_id: string | null;
  receiver_staff_id: string | null;
  raised_device_id: string;
  values_json: string;
  display_json: string;
  details_json: string | null;
  step: number;
  raised_at: number;
}

/**
 * §4.2 `alerts.listOpen`: open alerts as AlertRecord, oldest first (raised_at, then log order), 1 statement
 * (`alerts_open_kind` when `kind` is given). For requests 01d never auto-closes (§3.3, M8).
 */
function listOpen(db: Database.Database, o: { kind?: string; subject?: { stream_type: string; stream_id: string } }): AlertRecord[] {
  const where = [`state = 'open'`];
  const args: string[] = [];
  if (o.kind !== undefined) {
    where.push('kind = ?');
    args.push(o.kind);
  }
  if (o.subject !== undefined) {
    where.push('subject_stream_type = ? AND subject_stream_id = ?');
    args.push(o.subject.stream_type, o.subject.stream_id);
  }
  const rows = db
    .prepare(
      `SELECT alert_id, kind, family, subject_stream_type, subject_stream_id, dedupe_key, requester_staff_id,
              json_extract(request_json, '$.receiver_staff_id') AS receiver_staff_id, raised_device_id,
              values_json, display_json, details_json, step, raised_at
       FROM alerts WHERE ${where.join(' AND ')} ORDER BY raised_at, raised_seq`,
    )
    .all(...args) as RecordRow[];
  return rows.map((r) => ({
    alert_id: r.alert_id,
    kind: r.kind,
    family: r.family,
    subject: { stream_type: r.subject_stream_type, stream_id: r.subject_stream_id },
    dedupe_key: r.dedupe_key,
    requester_staff_id: r.requester_staff_id,
    receiver_staff_id: r.receiver_staff_id,
    raised_device_id: r.raised_device_id,
    values: JSON.parse(r.values_json) as Record<string, unknown>,
    display: JSON.parse(r.display_json) as AlertDisplay,
    details: r.details_json === null ? null : (JSON.parse(r.details_json) as AlertDetails),
    step: r.step,
    raised_at: r.raised_at,
  }));
}

/** §4.2 `alerts.byDedupeKey`: the open alert's id for (kind, key), or null; 1 statement (`alerts_open_dedupe`). */
function byDedupeKey(db: Database.Database, kind: string, key: string): string | null {
  const hit = db.prepare(`SELECT alert_id FROM alerts WHERE state = 'open' AND kind = ? AND dedupe_key = ?`).get(kind, key) as
    | { alert_id: string }
    | undefined;
  return hit?.alert_id ?? null;
}

/** §4.2 `alerts.tickCtx`: the ctx a registered tick passes to raise / raiseMany / close / closeMany (v1.0 #5). */
function tickCtx(tx: WriterTx, now: number): TickCtx {
  return { tx, now, actor_id: null, device_id: 'hub', session: null, permission: null };
}

/** §4.2: the 01d internal API for other modules. */
export const alerts = { raise, raiseMany, close, closeMany, listOpen, byDedupeKey, tickCtx, recordReceipt };
