import { DomainError, type DeviceType, type Permission, type ScreenKey } from '@pos/domain';
import type { AlertRaisedPayloadV12, AlertTarget } from '@pos/events';
import { deviceProfile, isDineOnlyTablet } from '../auth/device-profile.js';
import type { StaffDirectory } from '../auth/staff-directory.js';
import { counterScreenOfOrder } from '../kds/order-screens.js';
import type { WriterTx } from '../engine-host/writer.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import type { WsHub } from '../ws/server.js';
import { kindOf, type AlertKind, type RecipientSet, type StepDef } from './kinds.js';
import { cachedPrepare } from './statements.js';

// 01d §3.4: who a step reaches. A target is resolved at each step from the batch reads (§3.5 "Reads per
// tick") and the in-memory directory, never frozen at raise. §3.4.1 presence filter (BF-8), §3.3 rules 5–6
// (answerers, holders_informed, mayAnswer). Routes of a person (§3.4.3) are routes.ts (task 17).
// No role name is read anywhere (R5): only permissions, and roles by id.

/**
 * §3.2 `request`, as stored (`alerts.request_json` = the AlertRaised payload's request part). ⚠️ Changed by 05
 * (row D-1; G-16): the v5 part, whose `right_mode` may be `holders` (`base_permission` = the holders permission); 01d v1.3.7 §5.4: v6; 01d v1.3.13 DN-4: v7; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10 (+ beneficiary_staff_id).
 */
export type AlertRequestPart = NonNullable<AlertRaisedPayloadV12['request']>;

/** The `alerts` row fields that resolution needs, parsed (task 18 reads it; the tick selects it). */
export interface AlertRow {
  alert_id: string;
  kind: string;
  requester_staff_id: string | null;
  target: AlertTarget;
  values: Record<string, unknown>;
  request: AlertRequestPart | null;
  step: number;
  raised_at: number;
}

/** §3.4.2: where a table-team recipient came from, captured before the presence filter. */
export interface TableTeamOrigin {
  table_id: string;
  owner_staff_id: string;
}

/**
 * A resolved recipient before routes (§3.4): a person or a device, with its set. `table_team` marks a
 * table's owner (§3.4.2 fallback, routes.ts). An owner dropped by the presence filter is kept as a marker
 * `{ staff_id: null, device_id: null, table_team }`: not a recipient, only the fallback's origin;
 * `routeRecipients` never writes it as a row.
 */
export interface Recipient {
  staff_id: string | null;
  device_id: string | null;
  set: RecipientSet;
  table_team?: TableTeamOrigin;
}

/** A stored recipient row (AttemptSent / EscalationStepped `recipients[]`, `alert_recipients`). */
export interface RecipientRow {
  staff_id: string | null;
  device_id: string | null;
  for_staff_id: string | null;
  set: RecipientSet;
}

/** §4.2 resolver result per target key. */
export interface ResolvedTarget {
  staff_ids: string[];
  device_ids: string[];
  /** 01d D-1 (d): `table_team` only, the table's holder (the absent-owner marker and the zone fallback key on it). */
  owner_staff_id?: string;
}

export interface SessionRead {
  session_id: string;
  staff_id: string;
  device_id: string;
  last_activity_at: number;
}

export interface BindingRead {
  device_id: string;
  staff_id: string;
  session_id: string | null;
  since: number;
}

export interface DeviceRead {
  device_id: string;
  device_type: DeviceType;
  /**
   * 01d v1.2.3 D-5: the point a device is bound to (`devices.point_id`); `always_on` reaches point-bound non-kds
   * devices (05a row D-4; was tablets only).
   * Read (5) always selects it; optional only so hand-built reads for one binding (alert-sockets.ts) stay valid
   * (absent = not bound).
   */
  point_id?: string | null;
}

/** §3.5 "Reads per tick": the fixed reads (3)–(9), read once per tick / raise. */
export interface BatchReads {
  /** (3) active staff sessions with their device ids */
  sessions: SessionRead[];
  /** (4) device_bindings, whole table */
  bindings: BindingRead[];
  /** (5) devices not revoked */
  devices: DeviceRead[];
  /** (6) presence_today: staff_id → present (absent = a row with present = 0, BF-8) */
  presence: Map<string, boolean>;
  /** (9) last session activity of the bound staff: staff_id → ms */
  activity: Map<string, number>;
  /** (7) the previous step's recipients, by alert_id */
  prevRecipients: Map<string, RecipientRow[]>;
  /** (8) resolver results by targetKey (incl. `zone_order_taker:<table_id>` for §3.4.2 fallbacks) */
  resolved: Map<string, ResolvedTarget>;
  /**
   * (10) registered route results by staff_id (§3.8), from routes.ts `askRoutes(tx, routeAsk(…))` after
   * resolveStep. Optional only so hand-built reads without routes stay valid; `routeRecipients` throws when
   * a route is registered and this is missing.
   */
  routes?: Map<string, Array<{ route: string; ref: string }>>;
}

/** The fixed reads (3), (4), (5), (6), (9), cached per transaction (§3.5 "Several raises"). */
type FixedReads = Pick<BatchReads, 'sessions' | 'bindings' | 'devices' | 'presence' | 'activity'>;

/** Per-transaction state shared by batchReads and raise: the fixed reads and raise's returned dedupe keys. */
export interface AlertTxCache {
  fixed: FixedReads | null;
  /** `kind \0 dedupe_key` → the alert raise returned drafts for in this transaction (§4.2) */
  keys: Map<string, { alert_id: string; requester_staff_id: string | null }>;
}

/**
 * BF-6: an append of one of these drops the cached fixed reads (the projections changed what they read).
 * `DevicePaired` / `BusinessDayClosed` (devices, bindings, presence) are a controller-ruled superset.
 */
// 05a §3.8 (D-1), §5.1: `DeviceProfileSet` changes device_bindings and devices.point_id.
const STALE_ON: ReadonlySet<string> = new Set(['SessionStarted', 'SessionEnded', 'DeviceRevoked', 'PresenceSet', 'DevicePaired', 'DeviceProfileSet', 'BusinessDayClosed']);
/** A close of an alert in the transaction frees its key (a later raise with the key is a new alert). */
const CLOSES: ReadonlySet<string> = new Set(['AlertClosed', 'RequestAnswered', 'RequestWithdrawn']);
const txCaches = new WeakMap<WriterTx, AlertTxCache>();

/**
 * The per-transaction map keyed by `tx` (§3.5, §4.2). Created on first use; `tx.append` is wrapped once per
 * transaction so the appended events invalidate it (BF-6).
 */
export function alertTxCache(tx: WriterTx): AlertTxCache {
  let cache = txCaches.get(tx);
  if (cache !== undefined) return cache;
  const created: AlertTxCache = { fixed: null, keys: new Map() };
  const append = tx.append.bind(tx);
  tx.append = (drafts) => {
    const events = append(drafts);
    for (const event of events) {
      if (STALE_ON.has(event.event_type)) created.fixed = null;
      if (CLOSES.has(event.event_type)) {
        const closed = (event.payload as { alert_id?: unknown }).alert_id;
        for (const [key, value] of created.keys) if (value.alert_id === closed) created.keys.delete(key);
      }
    }
    return events;
  };
  txCaches.set(tx, created);
  cache = created;
  return cache;
}

/**
 * §3.4.3 (c): the sessions whose `last_activity_at` counts as a person's last session activity — `kind = 'staff'`
 * sessions at this branch (alias `s`, named parameter `@branch_id`). Shared by read (9) and alert-sockets.ts
 * (alerts_open, binding_route), so routing and the tablet header read the same activity.
 */
export const ACTIVITY_SESSIONS = "s.branch_id = @branch_id AND s.kind = 'staff'";

function readFixed(tx: WriterTx): FixedReads {
  const cache = alertTxCache(tx);
  if (cache.fixed !== null) return cache.fixed;
  // (3) active staff sessions with their device ids
  const sessions = cachedPrepare(
    tx.db,
    `SELECT session_id, staff_id, device_id, last_activity_at FROM staff_sessions
     WHERE branch_id = ? AND ended_at IS NULL AND kind = 'staff' ORDER BY session_id`,
  ).all(tx.branchId) as SessionRead[];
  // (4) device_bindings, whole table
  const bindings = cachedPrepare(tx.db, 'SELECT device_id, staff_id, session_id, since FROM device_bindings ORDER BY device_id').all() as BindingRead[];
  // (5) devices not revoked
  const devices = cachedPrepare(tx.db, 'SELECT device_id, device_type, point_id FROM devices WHERE branch_id = ? AND revoked_at IS NULL ORDER BY device_id').all(
    tx.branchId,
  ) as DeviceRead[];
  // (6) presence_today
  const presence = cachedPrepare(tx.db, 'SELECT staff_id, present FROM presence_today').all() as Array<{ staff_id: string; present: number }>;
  // (9) last session activity (active or ended) of every bound staff id: staff sessions of this branch only
  // (§3.4.3 (c); an admin session's activity never keeps a binding a route), index staff_sessions_staff_activity
  const activity = cachedPrepare(
    tx.db,
    `SELECT staff_id, MAX(last_activity_at) AS last FROM staff_sessions s
     WHERE ${ACTIVITY_SESSIONS} AND staff_id IN (SELECT staff_id FROM device_bindings) GROUP BY staff_id`,
  ).all({ branch_id: tx.branchId }) as Array<{ staff_id: string; last: number }>;
  cache.fixed = {
    sessions,
    bindings,
    devices,
    presence: new Map(presence.map((row) => [row.staff_id, row.present === 1])),
    activity: new Map(activity.map((row) => [row.staff_id, row.last])),
  };
  return cache.fixed;
}

/**
 * §3.5 / §4.2: the reads of a tick or raise. (3)–(6), (9) are cached per transaction (BF-6); (7) when
 * `previousStep`; (8) one call per resolver kind over the targets of the steps to resolve (`o.steps`:
 * alert_id → step indexes; default the alert's next step), plus, for `lead_fallback` kinds, the zone order
 * taker of each `table_team` table when that resolver is registered (§3.4.2). Read (10) (`routes`) needs the
 * resolved recipients, so the caller fills it with `askRoutes(tx, routeAsk(…))` (routes.ts).
 */
export function batchReads(
  tx: WriterTx,
  alerts: AlertRow[],
  o: { previousStep: boolean; steps?: ReadonlyMap<string, readonly number[]> },
): BatchReads {
  const fixed = readFixed(tx);
  const prevRecipients = new Map<string, RecipientRow[]>();
  const sent = alerts.filter((a) => a.step >= 0);
  if (o.previousStep && sent.length > 0) {
    // (7) the previous step's recipients of these alerts
    const rows = cachedPrepare(
      tx.db,
      `SELECT r.alert_id, r.staff_id, r.device_id, r.for_staff_id, r.recipient_set AS "set"
       FROM json_each(?) j JOIN alert_recipients r
         ON r.alert_id = json_extract(j.value, '$[0]') AND r.step = json_extract(j.value, '$[1]')
       ORDER BY r.rowid`,
    ).all(JSON.stringify(sent.map((a) => [a.alert_id, a.step]))) as Array<RecipientRow & { alert_id: string }>;
    for (const { alert_id, ...row } of rows) {
      const list = prevRecipients.get(alert_id) ?? [];
      list.push(row);
      prevRecipients.set(alert_id, list);
    }
  }
  const targets: AlertTarget[] = [];
  const zone = resolvers.has('zone_order_taker'); // §3.4.2 zone read only when that resolver is registered
  for (const alert of alerts) {
    const kind = kindOf(alert.kind);
    if (kind === undefined) continue;
    for (const index of o.steps?.get(alert.alert_id) ?? [alert.step + 1]) {
      const step = kind.steps[index];
      if (step === undefined) continue;
      for (const { target } of stepTargets(step, alert)) {
        if (target.kind === 'screen_devices') continue; // memory over read (5) and the profile map, no resolver
        targets.push(target);
        if (kind.lead_fallback && zone && target.kind === 'table_team') targets.push({ kind: 'zone_order_taker', table_id: target.table_id });
      }
    }
  }
  // (8) one call per resolver kind
  const resolved = resolveTargets(tx, targets);
  return { ...fixed, prevRecipients, resolved };
}

// ------------------------------------------------------------------------------------------- resolvers

export type ResolverKind = 'table_team' | 'point' | 'zone_order_taker';
type ResolverTarget<K extends ResolverKind> = Extract<AlertTarget, { kind: K }>;
export type TargetResolver<K extends ResolverKind = ResolverKind> = (
  tx: WriterTx,
  targets: Array<ResolverTarget<K>>,
) => Map<string, ResolvedTarget>;

const RESOLVER_KINDS: ReadonlySet<string> = new Set<ResolverKind>(['table_team', 'point', 'zone_order_taker']);
const resolvers = new Map<ResolverKind, TargetResolver>();

/** §4.2: batch-shaped, one call per tick (or raise) with every target of its kind, one SQL statement per call. */
export function registerTargetResolver<K extends ResolverKind>(kind: K, fn: TargetResolver<K>): void {
  if (resolvers.has(kind)) throw new Error(`registerTargetResolver('${kind}'): already registered`);
  resolvers.set(kind, fn as unknown as TargetResolver);
}

/** Tests only (fakes' `resetFakes`). Production never unregisters. */
export function unregisterTargetResolver(kind: ResolverKind): void {
  resolvers.delete(kind);
}

/** Whether a later module registered the resolver (e.g. `SendTestAlert`'s `points_not_available`, §6.5). */
export function hasTargetResolver(kind: ResolverKind): boolean {
  return resolvers.has(kind);
}

/**
 * The key a resolver result is stored under. `table_team` is keyed by table and depth (a missing depth is
 * `direct`, D-1 (a)); the resolver returns the full recipient set for that depth (D-1).
 */
export function targetKey(target: ResolverTarget<ResolverKind>): string {
  switch (target.kind) {
    case 'table_team':
      return `table_team:${target.table_id}:${target.depth ?? 'direct'}`;
    case 'zone_order_taker':
      return `zone_order_taker:${target.table_id}`;
    case 'point':
      return `point:${target.point_id}`;
  }
}

function isResolverTarget(target: AlertTarget): target is ResolverTarget<ResolverKind> {
  return RESOLVER_KINDS.has(target.kind);
}

function unavailable(kind: string): DomainError {
  return new DomainError('VALIDATION_FAILED', { issue: 'target_unavailable', target_kind: kind });
}

/**
 * §3.5 read (8): one call per registered resolver kind among `targets`, with every distinct target of that
 * kind (in first-seen order). A resolver kind that is not registered → `VALIDATION_FAILED target_unavailable`.
 */
export function resolveTargets(tx: WriterTx, targets: readonly AlertTarget[]): Map<string, ResolvedTarget> {
  const byKind = new Map<ResolverKind, Map<string, ResolverTarget<ResolverKind>>>();
  for (const target of targets) {
    if (!isResolverTarget(target)) continue;
    if (!resolvers.has(target.kind)) throw unavailable(target.kind);
    let list = byKind.get(target.kind);
    if (list === undefined) {
      list = new Map();
      byKind.set(target.kind, list);
    }
    const key = targetKey(target);
    if (!list.has(key)) list.set(key, target);
  }
  const out = new Map<string, ResolvedTarget>();
  for (const [kind, list] of byKind) {
    const fn = resolvers.get(kind) as TargetResolver;
    for (const [key, value] of fn(tx, [...list.values()])) out.set(key, value);
  }
  return out;
}

// ------------------------------------------------------------------------------------------ step targets

/**
 * 01d v1.3.7 §3.4 (03b v1.0.16 D-7): the concrete `screen_devices` target of a step: the gated screen, read from the
 * alert's stored values (fixed at raise); `null` (the value absent) reaches nobody.
 */
export interface ScreenDevicesTarget {
  kind: 'screen_devices';
  screen: ScreenKey | null;
}

/** A concrete step target: a §3.4 target, or the step-only `screen_devices` target. */
export type StepTargetValue = AlertTarget | ScreenDevicesTarget;

/** §3.4 / §3.5: the concrete targets of a step for an alert (`raised_target`, step kinds, `from_value`, `screen_devices`). */
export function stepTargets(step: StepDef, alert: Pick<AlertRow, 'target' | 'values'>): Array<{ target: StepTargetValue; set: RecipientSet }> {
  return step.to.map(({ target, set }) => {
    if (target === 'raised_target') return { target: alert.target, set };
    if (target.kind === 'screen_devices') {
      // the gate is optional by the startup check: absent (or not a string) → nobody, never an error
      const value = alert.values[target.screen_from_value];
      return { target: { kind: 'screen_devices', screen: typeof value === 'string' ? (value as ScreenKey) : null }, set };
    }
    if (!('from_value' in target)) return { target, set };
    const value = alert.values[target.from_value];
    if (typeof value !== 'string' || value === '') {
      throw new Error(`step target from_value '${target.from_value}' is not a non-empty string in the alert's values`);
    }
    if (!('depth' in target) && target.kind === 'point') return { target: { kind: 'point', point_id: value }, set };
    if (!('depth' in target) && target.kind === 'zone_order_taker') return { target: { kind: 'zone_order_taker', table_id: value }, set };
    const depth = 'depth' in target ? target.depth : undefined;
    return { target: depth === undefined ? { kind: 'table_team', table_id: value } : { kind: 'table_team', table_id: value, depth }, set };
  });
}

const SET_RANK: Record<RecipientSet, number> = { answerer: 2, informed: 1, recipient: 0 };

/**
 * §3.4: the recipients of one step. A person (or device) reached by two entries is listed once with the
 * stronger set (`answerer` > `informed` > `recipient`, §3.5); the requester is left out of every answerer
 * entry (§3.3 rule 5). Resolver targets read `reads.resolved` (filled by `resolveTargets` in batchReads).
 * `ws` is part of the §4.2 signature; presence uses read (3), not the socket list (§3.5 "signed in anywhere").
 */
export function resolveStep(step: StepDef, alert: AlertRow, reads: BatchReads, directory: StaffDirectory, ws: WsHub): Recipient[] {
  void ws;
  const out: Recipient[] = [];
  const people = new Map<string, Recipient>();
  const devices = new Map<string, Recipient>();
  const add = (index: Map<string, Recipient>, id: string, recipient: Recipient): void => {
    const seen = index.get(id);
    if (seen === undefined) {
      index.set(id, recipient);
      out.push(recipient);
    } else if (SET_RANK[recipient.set] > SET_RANK[seen.set]) seen.set = recipient.set;
  };
  const markers = new Set<string>();
  // 01d D-3: `skip_requester` leaves the requester out of every set (answerer entries always skip him, §3.3 rule 5)
  const skipRequester = kindOf(alert.kind)?.skip_requester === true;
  const namedToSelf = alert.request?.right_mode === 'named' && alert.request.receiver_staff_id === alert.requester_staff_id;
  const kindDef = kindOf(alert.kind);
  const beneficiary = alert.request?.beneficiary_staff_id;
  for (const { target, set } of stepTargets(step, alert)) {
    const found = resolveTarget(target, alert, reads, directory);
    // ⚠️ 03b v1.0.16 §6.21 (run 3 verify): a device the kind excludes for this alert gets no row (a local copy: `found`
    // may be a resolver result shared by other alerts of the batch)
    const deviceIds = found.device_ids.filter((id) => deviceAllowed(kindDef, alert.values, id));
    for (const staffId of found.staff_ids) {
      // ⚠️ 01d v1.3.9 §3.4 (QA-R2): a person the kind excludes for this alert gets no row
      if (!staffAllowed(kindDef, alert.values, staffId, directory)) continue;
      // ⚠️ Changed by 05a (row D-2), 05a §3.9 rule 1 (a): a `named` request whose receiver is its requester (the
      // downgraded raise, "Confirm on your phone") keeps the requester as its one answerer
      if ((set === 'answerer' || skipRequester) && staffId === alert.requester_staff_id && !namedToSelf) continue;
      // ⚠️ 01d v1.3.15 DN-8: nor the request's beneficiary (left out of every answerer entry, like the requester)
      if (set === 'answerer' && beneficiary !== undefined && staffId === beneficiary) continue;
      add(people, staffId, { staff_id: staffId, device_id: null, set });
    }
    for (const deviceId of deviceIds) add(devices, deviceId, { staff_id: null, device_id: deviceId, set });
    // §3.4.2 / D-1 (c): keep the table holder's origin (`owner_staff_id`), read before the presence filter.
    if (target.kind !== 'table_team') continue;
    const owner = resolved(target, reads).owner_staff_id;
    if (owner === undefined) continue;
    const origin: TableTeamOrigin = { table_id: target.table_id, owner_staff_id: owner };
    const recipient = people.get(owner);
    if (recipient !== undefined) recipient.table_team ??= origin;
    else if (!isPresent(reads, owner) && !(skipRequester && owner === alert.requester_staff_id) && !markers.has(`${origin.table_id}\u0000${owner}`)) {
      markers.add(`${origin.table_id}\u0000${owner}`);
      out.push({ staff_id: null, device_id: null, set, table_team: origin });
    }
  }
  return out;
}

function resolveTarget(target: StepTargetValue, alert: AlertRow, reads: BatchReads, directory: StaffDirectory): ResolvedTarget {
  const present = (ids: string[]): string[] => ids.filter((id) => isPresent(reads, id));
  const staff = (staff_ids: string[]): ResolvedTarget => ({ staff_ids, device_ids: [] });
  switch (target.kind) {
    case 'person':
      return staff([target.staff_id]);
    case 'device':
      return { staff_ids: [], device_ids: [target.device_id] };
    case 'permission':
      return staff(present(permissionHolders(directory, target.permission, target.range_of ?? null)));
    case 'team':
      return staff(present(walkTeam(directory, target.lead_staff_id, target.depth, { includeNoPin: true })));
    case 'answerers':
    case 'holders_informed': {
      const request = alert.request;
      if (request === null) return staff([]);
      const wanted = target.kind === 'answerers';
      const ids = directory.list().flatMap(({ staff_id }) => {
        const verdict = mayAnswer(directory, request, alert.requester_staff_id, staff_id);
        return (wanted ? verdict.ok : !verdict.ok && verdict.reason === 'out_of_range') ? [staff_id] : [];
      });
      return staff(present(ids));
    }
    case 'managers':
      return staff(present(managers(directory)));
    case 'requester_lead': {
      const lead = alert.requester_staff_id === null ? null : directory.leadOf(alert.requester_staff_id);
      return staff(lead === null ? [] : [lead]);
    }
    case 'always_on': {
      // §3.4 (v1.2.3 D-5, 03b B1-2): kiosks, KDS screens and the unrevoked tablets bound to a point, all from read (5).
      // 05a D-4: any unrevoked non-kds device bound to a point, not only a tablet.
      // ⚠️ Changed by v1.2.4 (owner 2026-11-12, 03b P18-1, D-6): such a device only when its point is active (not archived)
      // in branchConfig().points; filtered in memory after read (5), no statement added. No config yet → no point.
      const active = activePointIds();
      // ⚠️ Changed by 01d v1.3.18 DN-11 (lead 2026-12-02 R6-16): an approval request (its repeat and branch steps) and
      // `no_approver` reach the always-on COUNTERS only — never a kitchen screen (kds) nor a Pass / kitchen tablet
      const countersOnly = alert.request !== null || alert.kind === 'no_approver';
      return { staff_ids: [], device_ids: reads.devices.filter((d) => isAlwaysOn(d, active) && (!countersOnly || d.device_type === 'cashier_kiosk')).map((d) => d.device_id) };
    }
    case 'table_team': {
      // D-1 (b): the resolver's staff_ids are the full set for both depths; no teamOf here, presence filter only
      const found = resolved(target, reads);
      return { staff_ids: present([...new Set(found.staff_ids)]), device_ids: found.device_ids };
    }
    case 'point':
    case 'zone_order_taker':
      return resolved(target, reads);
    case 'screen_devices': {
      // 01d v1.3.7 §3.4: every unrevoked device (read (5)) whose current 05a profile screens include the gated screen
      // (memory; a `needs_review` profile counts, m-11); devices only, never presence-filtered; 0 statements added.
      const screen = target.screen;
      if (screen === null) return { staff_ids: [], device_ids: [] };
      return { staff_ids: [], device_ids: reads.devices.filter((d) => showsScreen(d.device_id, screen)).map((d) => d.device_id) };
    }
  }
}

/** 01d v1.3.7 §3.4 / §3.5: the device's current 05a profile shows `screen` (memory, 0 statements; no profile → false). */
export function showsScreen(deviceId: string, screen: string): boolean {
  return deviceProfile(deviceId)?.screens.includes(screen as ScreenKey) === true;
}

function activePointIds(): ReadonlySet<string> {
  return new Set((branchConfig()?.points ?? []).filter((p) => !p.is_archived).map((p) => p.point_id));
}

function isAlwaysOn(d: DeviceRead, activePoints: ReadonlySet<string>): boolean {
  if (d.device_type === 'cashier_kiosk' || d.device_type === 'kds') return true;
  // 05a D-4: any unrevoked non-kds device with point_id set to an active point (was `tablet` only)
  const point = d.point_id ?? null;
  return point !== null && activePoints.has(point);
}

function resolved(target: ResolverTarget<ResolverKind>, reads: BatchReads): ResolvedTarget {
  if (!resolvers.has(target.kind)) throw unavailable(target.kind);
  return reads.resolved.get(targetKey(target)) ?? { staff_ids: [], device_ids: [] };
}

/** §3.4 `managers`: branch-scope holders of `force-release-table-lock` (G1-11d, Q1). Not presence-filtered. */
export function managers(directory: StaffDirectory): string[] {
  return directory.list().flatMap(({ staff_id }) => {
    const r = directory.resolve(staff_id, 'force-release-table-lock');
    return r.grant === 'allowed' && r.scope === 'branch' ? [staff_id] : [];
  });
}

/** §3.4 `permission`: every `allowed` holder; with `range_of`, filtered by scope like §3.3 rule 6. */
function permissionHolders(directory: StaffDirectory, permission: Permission, rangeOf: string | null): string[] {
  return directory.list().flatMap(({ staff_id }) => {
    const r = directory.resolve(staff_id, permission);
    if (r.grant !== 'allowed') return [];
    if (rangeOf === null || covers(directory, r.scope, staff_id, rangeOf)) return [staff_id];
    return [];
  });
}

/** §3.3 rule 6 range: `branch` covers all; `my_team` covers anyone below the holder in the team tree. */
function covers(directory: StaffDirectory, scope: string, holderId: string, subjectId: string): boolean {
  if (scope === 'branch') return true;
  if (scope === 'my_team') return walkTeam(directory, holderId, 'all', { includeNoPin: false }).includes(subjectId);
  return false;
}

// ------------------------------------------------------------------------------------------- team walk

/**
 * §3.4 `team` / §3.3 rule 6 `my_team`: the lead's reports, direct or the whole subtree (01b §3.5 leaves the
 * walk to 01d). Breadth-first; a visited set (the lead included) makes it cycle-safe, and the depth is
 * bounded by the active staff count (plus `no_pin_staff` when included).
 */
export function walkTeam(directory: StaffDirectory, leadId: string, depth: 'direct' | 'all', o: { includeNoPin: boolean }): string[] {
  const direct = directory.teamOf(leadId, { includeNoPin: o.includeNoPin }).filter((id) => id !== leadId);
  if (depth === 'direct') return direct;
  const maxDepth = directory.list().length + (o.includeNoPin ? directory.noPinStaff().length : 0);
  const visited = new Set<string>([leadId]);
  const out: string[] = [];
  let level = direct;
  for (let d = 0; d < maxDepth && level.length > 0; d += 1) {
    const next: string[] = [];
    for (const id of level) {
      if (visited.has(id)) continue;
      visited.add(id);
      out.push(id);
      next.push(...directory.teamOf(id, { includeNoPin: o.includeNoPin }));
    }
    level = next;
  }
  return out;
}

// ------------------------------------------------------------------------------------------ answer right

export type MayAnswer = { ok: true } | { ok: false; reason: 'self' | 'own_request' | 'not_approver' | 'out_of_range' | 'not_receiver' };

/**
 * §3.3 rules 5–6, read now (A5): not self (05a D-2: except a `named` request whose receiver is its requester); in
 * the hub directory with a PIN (`no_pin_staff` never answers);
 * `approval`: holds a role in `resolve(requester, base_permission).approver_role_ids` read now, and, with a
 * `range_permission`, holds it `allowed` with a scope covering the requester; `named`: is the receiver.
 * ⚠️ Changed by 05 (row D-1), 01d v1.3.4 §3.3 rule 6: `holders`: holds `base_permission` (the right's permission)
 * `allowed` read now (else not_approver) with a scope covering the requester (else out_of_range); the requester's
 * own grant plays no part. The `answerers` / `holders_informed` targets read this same verdict (§3.4).
 */
export function mayAnswer(directory: StaffDirectory, request: AlertRequestPart, requesterId: string | null, staffId: string): MayAnswer {
  // ⚠️ Changed by 05a (row D-2), 01d v1.3.5 §3.3 rule 5 (05a §3.9 rule 1 (a)): skipped only for a `named` request
  // whose receiver is its requester (the downgraded raise, "Confirm on your phone"); every other request keeps it.
  const namedSelf = request.right_mode === 'named' && requesterId !== null && request.receiver_staff_id === requesterId;
  if (requesterId !== null && staffId === requesterId && !namedSelf) return { ok: false, reason: 'self' };
  // ⚠️ 01d v1.3.15 DN-8 (05 v1.0.47 R-Q5, F30): rule 5 extends to the request's beneficiary (the person the money goes
  // to); never an answerer, whatever their right
  if (request.beneficiary_staff_id !== undefined && staffId === request.beneficiary_staff_id) return { ok: false, reason: 'own_request' };
  const answerer = directory.get(staffId);
  if (request.right_mode === 'named') {
    return answerer !== undefined && staffId === request.receiver_staff_id ? { ok: true } : { ok: false, reason: 'not_receiver' };
  }
  if (request.right_mode === 'holders') {
    if (answerer === undefined || request.base_permission === null) return { ok: false, reason: 'not_approver' };
    const held = directory.resolve(staffId, request.base_permission);
    if (held.grant !== 'allowed') return { ok: false, reason: 'not_approver' };
    if (held.scope === 'branch') return { ok: true };
    return requesterId !== null && covers(directory, held.scope, staffId, requesterId) ? { ok: true } : { ok: false, reason: 'out_of_range' };
  }
  if (answerer === undefined || request.base_permission === null || requesterId === null) return { ok: false, reason: 'not_approver' };
  const base = directory.resolve(requesterId, request.base_permission);
  const approverRoles = base.grant === 'requires_approval' ? base.approver_role_ids : [];
  if (!answerer.role_ids.some((roleId) => approverRoles.includes(roleId))) return { ok: false, reason: 'not_approver' };
  if (request.range_permission === null) return { ok: true };
  const range = directory.resolve(staffId, request.range_permission);
  if (range.grant !== 'allowed') return { ok: false, reason: 'not_approver' };
  return covers(directory, range.scope, staffId, requesterId) ? { ok: true } : { ok: false, reason: 'out_of_range' };
}

/**
 * ⚠️ 01d v1.3.41 QA26-5: THE rule of a request on a DEVICE row (the reminder / escalation steps' always-on counters,
 * §3.4 `always_on`, DN-11): a socket of that device gets the request only when the person signed in on it may answer it
 * now (`mayAnswer`: never its requester or beneficiary, never a person without the right); a device with nobody signed
 * in gets nothing. A non-request alert is unchanged (every socket of the device). Read by the live frames (`planStep`)
 * and the catch-up, so a reconnect lists exactly what the live socket showed. Memory; no statement.
 */
export function deviceRowReaches(directory: StaffDirectory, request: AlertRequestPart | null, requesterId: string | null, staffId: string | null): boolean {
  if (request === null) return true;
  return staffId !== null && mayAnswer(directory, request, requesterId, staffId).ok;
}

/**
 * ⚠️ 01d v1.3.41 QA26-5: who a request waits for — the people who may answer it now (`mayAnswer`) with a staff screen
 * signed in (`reaches`: on a listed device for a money kind, §3.4.3), by display name, sorted, each once: the people the
 * answer step's cards reach. The requester's counter and the table sheet show it ("waiting for Imran"). Memory over the
 * hub's socket list; no statement.
 */
export function waitingFor(
  directory: StaffDirectory,
  request: AlertRequestPart,
  requesterId: string | null,
  sessions: ReadonlyArray<{ kind: string; staffId: string | null; deviceId: string }>,
  reaches: (deviceId: string) => boolean,
): string[] {
  const names = new Set<string>();
  for (const s of sessions) {
    if (s.kind !== 'staff' || s.staffId === null || !reaches(s.deviceId)) continue;
    if (!mayAnswer(directory, request, requesterId, s.staffId).ok) continue;
    const name = directory.get(s.staffId)?.display_name;
    if (name !== undefined) names.add(name);
  }
  return [...names].sort();
}

// -------------------------------------------------------------------------------------------- presence

/**
 * §3.4.1 / BF-8: absent = a `presence_today` row with `present = 0`, nothing else; a person not ticked is
 * present (so nobody ticked → everyone present); a person signed in anywhere (read (3)) is present.
 */
export function isPresent(reads: BatchReads, staffId: string): boolean {
  if (reads.presence.get(staffId) !== false) return true;
  return reads.sessions.some((session) => session.staff_id === staffId);
}

// ------------------------------------------------------------------------------------ listed devices only

/**
 * ⚠️ Changed by 05a (rows D-2, D-3): 01d v1.3.5 §3.4.3 "Listed devices only, for money requests and `device_waiting`"
 * (05a §3.9 rule 3, M-5; §3.10). A request of a money kind (`needs_pin: 'always'`) or `device_waiting`: its person
 * routes 1 (screen) and 2 (alert connection) to a device that is not `listed` are dropped at resolve (routes.ts),
 * and the step frames skip such sessions (ws-frames.ts). Device targets keep their lock-only line.
 */
export function listedDevicesOnly(kind: Pick<AlertKind, 'kind' | 'request'>): boolean {
  return kind.request?.needs_pin === 'always' || kind.kind === 'device_waiting';
}

/**
 * ⚠️ 03b v1.0.16 §6.21 (run 3 verify): the one guard around a kind's `excludesDevice` (alerts/kinds.ts): may this alert
 * reach `deviceId`? Memory only; a throw counts as allowed (the hook never stops delivery elsewhere).
 */
export function deviceAllowed(kind: Pick<AlertKind, 'excludesDevice'> | undefined, values: Record<string, unknown>, deviceId: string): boolean {
  if (pickupOnDineOnly(values, deviceId)) return false;
  if (kind?.excludesDevice === undefined) return true;
  try {
    return !kind.excludesDevice(values, deviceId);
  } catch {
    return true;
  }
}

/**
 * ⚠️ 01d v1.3.38 DN-18 (QA25T-13; owner 2026-11-30 DINE O-1, 05a OT-1 / OT-2): an alert about a takeaway / parking
 * order — its `counter_screen`, or an `order_id` / `order_ids` whose order is one (`counterScreenOfOrder`) — never
 * reaches an order-taker tablet (a `tablet` showing only Dine in), on any kind, step, route or read. Memory only.
 */
export function pickupOnDineOnly(values: Record<string, unknown>, deviceId: string): boolean {
  if (!isDineOnlyTablet(deviceId)) return false;
  // ⚠️ 12 v1.4 K-1: a delivery bag's counter alert too
  if (values.counter_screen === 'takeaway' || values.counter_screen === 'parking' || values.counter_screen === 'delivery') return true;
  const ids: unknown[] = typeof values.order_id === 'string' ? [values.order_id] : Array.isArray(values.order_ids) ? values.order_ids : [];
  return ids.some((id) => typeof id === 'string' && counterScreenOfOrder(id) !== null);
}

/**
 * ⚠️ 01d v1.3.9 §3.4 (owner 2026-11-28 QA-R2): the one guard around a kind's `excludesStaff`: may this alert reach
 * `staffId`? Memory only; a throw counts as allowed.
 */
export function staffAllowed(
  kind: Pick<AlertKind, 'excludesStaff'> | undefined,
  values: Record<string, unknown>,
  staffId: string,
  directory: StaffDirectory,
): boolean {
  if (kind?.excludesStaff === undefined) return true;
  try {
    return !kind.excludesStaff(values, staffId, directory);
  } catch {
    return true;
  }
}

/** The stored `values_json` of an alert row as a record ({} when unreadable). */
export function valuesOf(valuesJson: string): Record<string, unknown> {
  try {
    const v = JSON.parse(valuesJson) as unknown;
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * 05a §3.9 rule 3: a device whose profile is `access = 'listed'` (the in-memory `deviceProfile` map, no statement).
 * A device with no profile counts as `everyone` (05a R-1, fail-closed).
 */
export function isListedDevice(deviceId: string): boolean {
  return deviceProfile(deviceId)?.access === 'listed';
}
