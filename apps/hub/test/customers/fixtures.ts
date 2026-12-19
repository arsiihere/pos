// ⚠️ 13 v1.1 §10: shared setup for the customer command and query tests. Roles:
//   R_C_MGR  — edit-customer, blacklist-customer, take-order, view-customer-contact (branch): contact visible
//   R_C_CASH — edit-customer, take-order, view-customer-contact (own_tables): contact masked for commands (V-1 / A-6)
//   R_C_WAIT — take-order only
//   R_C_NONE — reprint-ticket only (none of 13's permissions)
import { defineCommand, type CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import type { DirectoryInput } from '@pos/events';
import { expect } from 'vitest';
import { aDirectory } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

export type Scope = 'branch' | 'my_floors' | 'own_tables';
export const grant = (permission: string, scope: Scope = 'branch') => ({ permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope });

export async function customersDirectory(): Promise<DirectoryInput> {
  const base = await aDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    roles: [
      ...base.roles,
      role('R_C_MGR', [grant('edit-customer'), grant('blacklist-customer'), grant('take-order'), grant('view-customer-contact')]),
      role('R_C_CASH', [grant('edit-customer'), grant('take-order'), grant('view-customer-contact', 'own_tables')]),
      role('R_C_WAIT', [grant('take-order')]),
      role('R_C_NONE', [grant('reprint-ticket')]),
    ],
    staff: [...base.staff, person('S_C_MGR', 'R_C_MGR'), person('S_C_CASH', 'R_C_CASH'), person('S_C_WAIT', 'R_C_WAIT'), person('S_C_NONE', 'R_C_NONE')],
  };
}

export interface Who {
  staffId: string;
  deviceId: string;
  token: string;
  sessionToken: string;
  sessionId: string;
}

export interface Reply {
  status: number;
  replay: boolean;
  result?: Record<string, unknown>;
  error?: { code: string; details: Record<string, unknown> };
  events: Array<{ event_type: string; stream_type: string; stream_id: string; payload: Record<string, unknown> }>;
}

export interface CustomersHub {
  hub: TestHub;
  who(staffId: string): Who;
  /** (a cashier kiosk paired without a profile is `listed` by default) a `listed` cashier kiosk for this staff member (05a R-1; `blacklist-customer` is listed-only) */
  listed(staffId: string): Who;
  /** a cashier kiosk whose profile is `everyone` (05a R-1: listed-only permissions refused there) */
  everyone(staffId: string): Who;
  call(who: Who, type: string, payload: Record<string, unknown>, o?: { commandId?: string }): Promise<Reply>;
  /** GET /queries/<resource> as `who` */
  query(who: Who, resource: string, params: Record<string, string | number>): Promise<{ status: number; body: { data?: unknown; meta?: { next_cursor?: string | null }; error?: { code: string; details: Record<string, unknown> } }; raw: string }>;
  counter: ReturnType<typeof statementCounter>;
}

let seq = 0;
const kebab = (t: string) => t.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

export async function startCustomers(): Promise<CustomersHub> {
  const hub = await createTestHub();
  await seedDirectory(hub, await customersDirectory());
  const sessions = new Map<string, Who>();
  const who = (staffId: string): Who => {
    const known = sessions.get(staffId);
    if (known !== undefined) return known;
    const device = pairDevice(hub, { type: 'cashier_kiosk' });
    const session = openSession(hub, { kind: 'staff', staffId, deviceId: device.deviceId });
    const w = { staffId, deviceId: device.deviceId, token: device.token, sessionToken: session.token, sessionId: session.sessionId };
    sessions.set(staffId, w);
    return w;
  };
  const listed = (staffId: string): Who => {
    const key = `listed:${staffId}`;
    const known = sessions.get(key);
    if (known !== undefined) return known;
    const device = pairDevice(hub, { type: 'cashier_kiosk', profile: { access: 'listed', staff_ids: [staffId], screens: ['manager'] } });
    const session = openSession(hub, { kind: 'staff', staffId, deviceId: device.deviceId });
    const w = { staffId, deviceId: device.deviceId, token: device.token, sessionToken: session.token, sessionId: session.sessionId };
    sessions.set(key, w);
    return w;
  };
  const call: CustomersHub['call'] = async (w, type, payload, o = {}) => {
    seq += 1;
    const res = await hub.app.inject({
      method: 'POST',
      url: `/commands/${kebab(type)}`,
      headers: { authorization: `Bearer ${w.token}`, 'x-session-token': w.sessionToken },
      payload: {
        command_id: o.commandId ?? `cmd-${seq}`,
        tenant_id: 'tenant-a',
        branch_id: 'branch-1',
        command_type: type,
        payload,
        occurred_at: hub.clock.branchNow(),
        actor_id: w.staffId,
        device_id: w.deviceId,
      },
    });
    const body = res.json() as { data?: { event_ids: string[]; result: Record<string, unknown> }; error?: Reply['error'] };
    const events =
      body.data === undefined
        ? []
        : (hub.deps.db
            .prepare(`SELECT event_type, stream_type, stream_id, payload FROM events WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY seq`)
            .all(JSON.stringify(body.data.event_ids)) as Array<{ event_type: string; stream_type: string; stream_id: string; payload: string }>).map((e) => ({ ...e, payload: JSON.parse(e.payload) as Record<string, unknown> }));
    return { status: res.statusCode, replay: res.headers['idempotent-replay'] === 'true', result: body.data?.result, error: body.error, events };
  };
  const everyone = (staffId: string): Who => {
    const key = `everyone:${staffId}`;
    const known = sessions.get(key);
    if (known !== undefined) return known;
    const device = pairDevice(hub, { type: 'cashier_kiosk', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } });
    const session = openSession(hub, { kind: 'staff', staffId, deviceId: device.deviceId });
    const w = { staffId, deviceId: device.deviceId, token: device.token, sessionToken: session.token, sessionId: session.sessionId };
    sessions.set(key, w);
    return w;
  };
  const query: CustomersHub['query'] = async (w, resource, params) => {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]): [string, string] => [k, String(v)])).toString();
    const res = await hub.app.inject({ method: 'GET', url: `/queries/${resource}?${qs}`, headers: { authorization: `Bearer ${w.token}`, 'x-session-token': w.sessionToken } });
    return { status: res.statusCode, body: res.json(), raw: res.body };
  };
  return { hub, who, listed, everyone, call, query, counter: statementCounter(hub.deps.db) };
}

export const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

/** A fresh ULID-shaped id per call (Crockford base32, 26 chars). */
let idSeq = 0;
export function ulid(): string {
  idSeq += 1;
  return `01J${String(idSeq).padStart(23, '0')}`;
}

/**
 * §6.1 handler-statement convention: register each real handler again as `Test<Type>`, counting the statements of its
 * own `handle` only (the SG-3 pattern). Returns a getter for the last count.
 */
export function countHandlers(h: CustomersHub, defs: readonly CommandDef[]): () => number {
  let last = -1;
  const registry = commandRegistry(h.hub.app);
  for (const def of defs) {
    registry.register(
      defineCommand({
        ...def,
        commandType: `Test${def.commandType}`,
        handle(ctx, payload, cmd) {
          h.counter.reset();
          try {
            return def.handle(ctx, payload, cmd);
          } finally {
            last = h.counter.count;
          }
        },
      }),
    );
  }
  return () => last;
}
