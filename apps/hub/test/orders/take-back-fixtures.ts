import type { EngineState } from '@pos/engine';
import type { BranchConfig, DirectoryInput } from '@pos/events';
import { expect } from 'vitest';
import { currentConfigEntry, runBranchConfigHooks, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { billingDirectory, post, signIn, type Reply, type Who } from '../billing/fixtures';
import { append } from '../voids/fixtures';

// 24 v0.3: TakeBack through the real commands (Handover, MarkServed, TakeBack over HTTP), on the billing fixtures.
export const PASS = 'S_PASS';
export const OWN = 'S_OWN';
export const NOBODY = 'S_NOBODY';

/** billingDirectory() and: the Pass (run-pass, mark-served), a waiter of only own tables, somebody without a right to hand over */
export async function takeBackDirectory(): Promise<DirectoryInput> {
  const base = await billingDirectory();
  const grant = (permission: string, scope = 'branch') => ({ permission, grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope });
  const role = (role_id: string, permissions: unknown[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 36_000_000, permissions });
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: base.staff[0]!.pin_hash, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [...base.roles.map((r) => ({ ...r, session_idle_ttl_ms: 36_000_000 })), role('R_PASS', [grant('run-pass')]), role('R_OWN', [grant('mark-served', 'own_tables')]), role('R_NONE', [grant('take-order')])],
    staff: [...base.staff, person(PASS, 'R_PASS'), person(OWN, 'R_OWN'), person(NOBODY, 'R_NONE')],
  } as unknown as DirectoryInput;
}

export const ok = <R extends { status: number; error?: unknown }>(r: R): R => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
export const typesOf = (r: Reply): string[] => r.events.map((e) => e.event_type);

/** who holds the food may change with a take-back, and the log; nothing else in the whole database */
const MAY_CHANGE = new Set([
  ...['order_lines', 'pass_orders', 'pass_ready_lines', 'handover_lines', 'handovers', 'seating_orders', 'seatings', 'ticket_lines', 'pass_bag_ready'],
  ...['events', 'projection_checkpoints', 'audit_entries', 'audit_requests', 'engine_snapshots', 'processed_commands', 'staff_sessions', 'alerts', 'alert_targets', 'alert_seen', 'alert_recipients', 'push_outbox', 'alert_inbox'],
]);

export function kitchen(hub: TestHub) {
  const rows = (sql: string, ...args: unknown[]) => hub.deps.db.prepare(sql).all(...args) as Array<Record<string, unknown>>;
  const one = (sql: string, ...args: unknown[]) => rows(sql, ...args)[0];
  const engine = () => hub.deps.state.get() as EngineState;
  const orderOf = (id: string) => one('SELECT order_id FROM order_lines WHERE order_item_id = ?', id)!['order_id'] as string;
  const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
  const line = (id: string) => one('SELECT * FROM order_lines WHERE order_item_id = ?', id)!;
  const station = (id: string) => engine().lines[id]!.station_id;
  const fire = (...ids: string[]) => {
    for (const id of ids) append(hub, [{ stream_type: 'station', stream_id: station(id), event_type: 'FireDispatched', payload: { station_id: station(id), order_item_ids: [id], load_id: null, due_at: hub.clock.branchNow(), reason: 'pulled' } }], { actor: null });
  };
  const start = (...ids: string[]) => {
    for (const id of ids) append(hub, [on(orderOf(id), 'ItemStarted', { order_item_id: id, started_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
  };
  const done = (...ids: string[]) => {
    for (const id of ids) append(hub, [on(orderOf(id), 'ItemDone', { order_item_id: id, done_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
  };
  /** every table that a take-back must leave alone, as text */
  const rest = (): Map<string, string> => {
    const names = rows(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).map((r) => r['name'] as string);
    return new Map(names.filter((n) => !MAY_CHANGE.has(n)).map((n) => [n, JSON.stringify(rows(`SELECT * FROM "${n}"`).map((r) => JSON.stringify(r)).sort())]));
  };
  /** the money and the counts of the rows themselves */
  const money = () =>
    rows(`SELECT order_item_id, units, comped_units, removed_units, voided_units, returned_units, line_total_minor, refundable_minor, comp_minor, removed_minor, refund_minor, unit_price_minor, served_refunded FROM order_lines ORDER BY 1`);
  return { rows, one, engine, line, on, orderOf, fire, start, done, rest, money, stock: () => JSON.stringify(engine().stock) };
}

/** 24 T-8: the settings of taking back, as a config sync applies them */
export function setTakeBack(hub: TestHub, rules: Partial<Record<'back_who' | 'back_ok' | 'back_paid', unknown>>): void {
  const entry = currentConfigEntry()!;
  const next = { ...entry.config, order_rules: Object.fromEntries(Object.entries(rules).map(([key, base]) => [`handover.${key}`, { base }])) } as BranchConfig;
  hub.deps.writer.run((tx) => {
    tx.append([{ stream_type: 'hub', stream_id: tx.branchId, event_type: 'BranchConfigApplied', schema_version: 1, payload: { config_version: entry.configVersion, snapshot_schema_version: 4, snapshot_hash: entry.snapshotHash, previous_config_version: entry.configVersion }, occurred_at: tx.clock.branchNow(), actor_id: null, device_id: 'hub' }]);
    runBranchConfigHooks(entry.config, next, tx);
    tx.onCommit(() => swapBranchConfig({ ...entry, config: next }));
  });
}

export const takeBack = (hub: TestHub, who: Who, order_id: string, order_item_ids: string[], commandId?: string) => post(hub, who, 'take-back', 'TakeBack', { order_id, order_item_ids }, commandId);
export const serve = (hub: TestHub, who: Who, order_id: string, order_item_ids: string[]) => post(hub, who, 'mark-served', 'MarkServed', { lines: [{ order_id, order_item_ids }] });
export const handOver = (hub: TestHub, who: Who, order_id: string, order_item_ids: string[], receiver: Who, point_id = 'P1') =>
  post(hub, who, 'handover', 'Handover', { order_id, point_id, receiver_staff_id: receiver.staffId, order_item_ids });
export { signIn };
