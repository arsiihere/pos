import type { BranchConfig, DirectoryInput } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { compLineCommand, CompValues } from '../../src/orders/commands/comp-line';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { registerLineGuard, resetLineGuard } from '../../src/orders/line-guard';
import { aDirectory, PIN } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { appendOrder, FX, fixtureMenu, openDay, type FixtureLine } from './fixtures';

// 08 v1.4 Part C §6.3, C9, C11, C11a; 02b v1.0.50 row O-1 (§3.9, §6.8, §6.19): CompLine "who ate" and the comp
// category stamped on every LineComped of one comp (cascade included); the approval path re-resolves at apply. Test #26.

let hub: TestHub;
let counter: ReturnType<typeof statementCounter>;
let lastStatements = -1;

afterEach(async () => {
  resetLineGuard();
  swapBranchConfig(null);
  await hub.close();
});

const CHIPS = ['Late', 'Wrong item', 'Quality', 'Guest', 'Staff meal', 'Owner meal'];
const KINDS = ['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp', 'staff_meal', 'owner_meal'];
const MEAL_PEOPLE = [
  { meal_person_id: 'MP_ABBU', name: 'Abbu', active: true },
  { meal_person_id: 'MP_OLD', name: 'Old partner', active: false },
];

function menu(kinds: string[] = KINDS): BranchConfig {
  const base = fixtureMenu();
  return {
    ...base,
    engine_settings: { ...base.engine_settings, comp_reason_chips: CHIPS, comp_reason_chip_kinds: kinds },
    meal_people: MEAL_PEOPLE,
  };
}

/** Re-applies the categories in memory (as a config apply's swap; the chips, people and the rest unchanged). */
function recategorise(kinds: string[]): void {
  const entry = currentConfigEntry()!;
  const config = entry.config;
  swapBranchConfig({ ...entry, config: { ...config, engine_settings: { ...config.engine_settings, comp_reason_chip_kinds: kinds } } });
}

async function directory(): Promise<DirectoryInput> {
  const base = await aDirectory();
  const pin = base.staff[0]!.pin_hash;
  const allowed = { permission: 'apply-comp', grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [] as string[], scope: 'branch' as const };
  const ask = { permission: 'apply-comp', grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: 'branch' as const };
  const role = (role_id: string, p: typeof allowed | typeof ask) => ({ role_id, name: role_id, session_idle_ttl_ms: 36_000_000, permissions: [p] });
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  return {
    ...base,
    roles: [...base.roles, role('R_COMP', allowed), role('R_ASK', ask)],
    staff: [...base.staff, person('S_ALI', 'R_COMP'), person('S_OMAR', 'R_ASK')],
    // 01b v1.4 B-3: a cook without a PIN (C11: a staff meal may name them)
    no_pin_staff: [{ staff_id: 'S_COOK', display_name: 'Cook Rafiq', lead_staff_id: null }],
  };
}

async function start(config: BranchConfig = menu()): Promise<void> {
  hub = await createTestHub();
  resetLineGuard();
  await seedDirectory(hub, await directory());
  openDay(hub, { stock: { [FX.stock]: 10_000 }, menu: config });
  commandRegistry(hub.app).register(
    defineCommand({
      ...compLineCommand,
      commandType: 'TestCompLineCounted',
      handle(ctx, payload, cmd) {
        const before = counter.count;
        try {
          return compLineCommand.handle(ctx, payload, cmd);
        } finally {
          lastStatements = counter.count - before;
        }
      },
    }),
  );
  counter = statementCounter(hub.deps.db);
  lastStatements = -1;
}

interface Who {
  staffId: string;
  deviceId: string;
  token: string;
  sessionToken: string;
}
function signIn(staffId: string): Who {
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'staff', staffId, deviceId: device.deviceId });
  return { staffId, deviceId: device.deviceId, token: device.token, sessionToken: session.token };
}

interface Reply {
  status: number;
  result: Record<string, unknown> | undefined;
  events: Array<{ event_type: string; payload: Record<string, unknown> }>;
  error?: { code: string; details: Record<string, unknown> };
}

let seq = 0;
async function post(who: Who, path: string, command_type: string, payload: Record<string, unknown>): Promise<Reply> {
  seq += 1;
  const res = await hub.app.inject({
    method: 'POST',
    url: `/commands/${path}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
    payload: { command_id: `who-${seq}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type, payload, occurred_at: hub.clock.branchNow(), actor_id: who.staffId, device_id: who.deviceId },
  });
  const body = res.json() as { data?: { event_ids: string[]; result: Record<string, unknown> }; error?: { code: string; details: Record<string, unknown> } };
  const events =
    body.data === undefined
      ? []
      : (
          hub.deps.db
            .prepare(`SELECT event_type, payload FROM events WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY seq`)
            .all(JSON.stringify(body.data.event_ids)) as Array<{ event_type: string; payload: string }>
        ).map((e) => ({ event_type: e.event_type, payload: JSON.parse(e.payload) as Record<string, unknown> }));
  const error = body.error === undefined ? undefined : { code: body.error.code, details: body.error.details };
  return { status: res.statusCode, result: body.data?.result, events, error };
}

type Comp = { order_item_id: string; units: number; reason_code: string; note?: string; consumed_by?: string; consumed_by_kind?: string };
const compLine = (who: Who, p: Comp, counted = false) => (counted ? post(who, 'test-comp-line-counted', 'TestCompLineCounted', p) : post(who, 'comp-line', 'CompLine', p));
const answer = (who: Who, alert_id: string) => post(who, 'answer-request', 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PIN.b });
const comped = (r: Reply) => r.events.filter((e) => e.event_type === 'LineComped').map((e) => e.payload);
const who = (p: Record<string, unknown>) => [p.order_item_id, p.comp_category, p.consumed_by, p.consumed_by_kind];

const takeaway = (lines: FixtureLine[]) => appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_ALI', lines }).order_id;
const NAANS: FixtureLine = { order_item_id: 'N1', item_id: FX.naan, quantity: 3, item: { price_minor: 3_334, line_total_minor: 10_001 } };
const deal = (id: string): FixtureLine[] => [
  { order_item_id: id, deal_id: FX.deal, quantity: 1 },
  { order_item_id: `${id}a`, deal_id: FX.deal, deal_part_id: FX.dealParts[0], item_id: FX.piece, parent_order_item_id: id },
  { order_item_id: `${id}b`, deal_id: FX.deal, deal_part_id: FX.dealParts[1], item_id: FX.naan, parent_order_item_id: id },
];
const karahiWithRaita: FixtureLine[] = [
  { order_item_id: 'K1', item_id: FX.piece, quantity: 2 },
  { order_item_id: 'K1r', option_id: FX.option, parent_order_item_id: 'K1', quantity: 1 },
];
const issuePaths = (r: Reply) => (r.error?.details.issues as Array<{ path: string }> | undefined)?.map((i) => i.path);

describe('[08c #26] CompLine who ate + comp category (08 C§6.3, C9, C11, C11a; 02b O-1)', () => {
  it('[08c #26] staff-meal chip + a no-PIN staff id → every LineComped (deal parts, option children) carries staff_meal / S_COOK / staff; 2 statements as before', async () => {
    await start();
    const ali = signIn('S_ALI');
    takeaway([...deal('D1'), ...karahiWithRaita]);
    const d = await compLine(ali, { order_item_id: 'D1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_COOK', consumed_by_kind: 'staff' }, true);
    expect(d.status).toBe(200);
    expect(comped(d).map(who)).toEqual([
      ['D1', 'staff_meal', 'S_COOK', 'staff'],
      ['D1a', 'staff_meal', 'S_COOK', 'staff'],
      ['D1b', 'staff_meal', 'S_COOK', 'staff'],
    ]);
    expect(lastStatements).toBe(2); // 02b §6.8 pinned count unchanged: C11 reads the directory and snapshot in memory (O-1 (2))
    const k = await compLine(ali, { order_item_id: 'K1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_ALI', consumed_by_kind: 'staff' });
    expect(comped(k).map(who)).toEqual([
      ['K1', 'staff_meal', 'S_ALI', 'staff'], // a PIN staff member too
      ['K1r', 'staff_meal', 'S_ALI', 'staff'],
    ]);
  });

  it('[08c #26] staff meal without a person is fine (optional) → consumed_by / kind null; unknown staff → 404 STAFF_NOT_FOUND', async () => {
    await start();
    const ali = signIn('S_ALI');
    takeaway([NAANS]);
    const none = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'staff meal' });
    expect(comped(none).map(who)).toEqual([['N1', 'staff_meal', null, null]]);
    const unknown = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_NOBODY', consumed_by_kind: 'staff' });
    expect(unknown.status).toBe(404);
    expect(unknown.error).toEqual({ code: 'STAFF_NOT_FOUND', details: { staff_id: 'S_NOBODY' } });
  });

  it('[08c #26] owner meal: no person → 400 path consumed_by; an active meal person → meal_person; archived or unknown → 404 MEAL_PERSON_NOT_FOUND; a wrong kind → 400', async () => {
    await start();
    const ali = signIn('S_ALI');
    takeaway([NAANS]);
    const missing = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'Owner meal' });
    expect(missing.status).toBe(400);
    expect(missing.error!.code).toBe('VALIDATION_FAILED');
    expect(issuePaths(missing)).toEqual(['consumed_by']);

    const wrongKind = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'Owner meal', consumed_by: 'MP_ABBU', consumed_by_kind: 'staff' });
    expect(wrongKind.status).toBe(400);
    expect(issuePaths(wrongKind)).toEqual(['consumed_by']);

    for (const id of ['MP_OLD', 'MP_GHOST']) {
      const r = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'Owner meal', consumed_by: id, consumed_by_kind: 'meal_person' });
      expect(r.status).toBe(404);
      expect(r.error).toEqual({ code: 'MEAL_PERSON_NOT_FOUND', details: { meal_person_id: id } });
    }

    const ok = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'Owner meal', consumed_by: 'MP_ABBU', consumed_by_kind: 'meal_person' });
    expect(ok.status).toBe(200);
    expect(comped(ok).map(who)).toEqual([['N1', 'owner_meal', 'MP_ABBU', 'meal_person']]);
  });

  it('[08c #26] a staff id with kind meal_person (staff meal) → 400 path consumed_by; kind without id / id without kind → 400', async () => {
    await start();
    const ali = signIn('S_ALI');
    takeaway([NAANS]);
    const cases: Comp[] = [
      { order_item_id: 'N1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_COOK', consumed_by_kind: 'meal_person' },
      { order_item_id: 'N1', units: 1, reason_code: 'Staff meal', consumed_by_kind: 'staff' },
      { order_item_id: 'N1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_COOK' },
    ];
    for (const c of cases) {
      const r = await compLine(ali, c);
      expect(r.status).toBe(400);
      expect(r.error!.code).toBe('VALIDATION_FAILED');
      expect(issuePaths(r)).toEqual(['consumed_by']);
    }
  });

  it("[08c #26] guest chip + consumed_by → 400 { issues: [{ path: 'consumed_by' }] }; 'other' + consumed_by → 400 too; nothing appended", async () => {
    await start();
    const ali = signIn('S_ALI');
    takeaway([NAANS]);
    const guest = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'Guest', consumed_by: 'S_COOK', consumed_by_kind: 'staff' });
    expect(guest.status).toBe(400);
    expect(guest.error!.details).toMatchObject({ issues: [{ path: 'consumed_by' }] });
    const other = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'other', note: 'x', consumed_by: 'MP_ABBU', consumed_by_kind: 'meal_person' });
    expect(issuePaths(other)).toEqual(['consumed_by']);
    expect(hub.deps.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE event_type = 'LineComped'`).get()).toEqual({ n: 0 });
  });

  it("[08c #26] C9 / C10: the default chip 'Late' stamps guest_comp (trim(lower()) match); an unknown label and 'other' stamp 'other'; consumed_by / kind null", async () => {
    await start();
    const ali = signIn('S_ALI');
    takeaway([NAANS]);
    const late = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: ' LATE ' });
    expect(comped(late)[0]).toMatchObject({ reason_code: ' LATE ', comp_category: 'guest_comp', consumed_by: null, consumed_by_kind: null });
    const unknown = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'Birthday' });
    expect(comped(unknown)[0]).toMatchObject({ comp_category: 'other' });
    const other = await compLine(ali, { order_item_id: 'N1', units: 1, reason_code: 'other', note: 'regular' });
    expect(comped(other)[0]).toMatchObject({ comp_category: 'other', consumed_by: null, consumed_by_kind: null });
  });

  it('[08c #26] approval: values.consumed_by / kind kept and the approved LineComped carries them', async () => {
    await start();
    const omar = signIn('S_OMAR');
    const mgr = signIn('S_MGR');
    takeaway([NAANS]);
    const req = await compLine(omar, { order_item_id: 'N1', units: 1, reason_code: 'Owner meal', consumed_by: 'MP_ABBU', consumed_by_kind: 'meal_person' });
    expect(req.result).toMatchObject({ pending: true });
    const raised = req.events.find((e) => e.event_type === 'AlertRaised')!.payload;
    expect(raised.values).toMatchObject({ consumed_by: 'MP_ABBU', consumed_by_kind: 'meal_person' });
    const a = await answer(mgr, req.result!.alert_id as string);
    expect(a.status).toBe(200);
    expect(comped(a).map(who)).toEqual([['N1', 'owner_meal', 'MP_ABBU', 'meal_person']]);
    expect(hub.logs()).not.toContain('sale_cost.consumer_dropped');
  });

  it("[08c #26] chip re-categorised to 'other' between raise and apply → comp_category 'other', consumed_by / kind null, approval succeeds, sale_cost.consumer_dropped (ids only)", async () => {
    await start();
    const omar = signIn('S_OMAR');
    const mgr = signIn('S_MGR');
    takeaway([...deal('D1')]);
    const req = await compLine(omar, { order_item_id: 'D1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_COOK', consumed_by_kind: 'staff' });
    const alert_id = req.result!.alert_id as string;
    recategorise(KINDS.map((k) => (k === 'staff_meal' ? 'other' : k)));
    const a = await answer(mgr, alert_id);
    expect(a.status).toBe(200);
    expect(comped(a).map(who)).toEqual([
      ['D1', 'other', null, null],
      ['D1a', 'other', null, null],
      ['D1b', 'other', null, null],
    ]);
    const lines = hub.logs().split('\n').filter((l) => l.includes('sale_cost.consumer_dropped'));
    expect(lines).toHaveLength(1); // once, at the write (not at AnswerRequest's read-only pre-read)
    const line = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(line).toMatchObject({ level: 40, alert_id, comp_category: 'other', consumed_by: 'S_COOK', consumed_by_kind: 'staff' });
    expect(lines[0]).not.toContain('Cook Rafiq'); // C11a / §7: ids only, never a name
  });

  it('[08c #26] a re-categorised request refused by the line guard (409 VOID_PENDING) logs no sale_cost.consumer_dropped', async () => {
    await start();
    const omar = signIn('S_OMAR');
    const mgr = signIn('S_MGR');
    takeaway([...deal('D1')]);
    const req = await compLine(omar, { order_item_id: 'D1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_COOK', consumed_by_kind: 'staff' });
    recategorise(KINDS.map((k) => (k === 'staff_meal' ? 'other' : k)));
    // 04 row Q-3: a pending void locks a deal part
    registerLineGuard((_db, _order_id, touched) => {
      const hit = touched.find((t) => t.order_item_id === 'D1a');
      return hit === undefined ? null : { code: 'VOID_PENDING', details: { alert_id: 'A_VOID', order_item_id: 'D1a' } };
    });
    const a = await answer(mgr, req.result!.alert_id as string);
    expect(a.status).toBe(409);
    expect(a.error!.code).toBe('VOID_PENDING');
    expect(hub.logs()).not.toContain('sale_cost.consumer_dropped');
  });

  it('[08c #26] an owner meal that lost its person is still applied (staff meal re-categorised to owner meal → null eater)', async () => {
    await start();
    const omar = signIn('S_OMAR');
    const mgr = signIn('S_MGR');
    takeaway([NAANS]);
    const req = await compLine(omar, { order_item_id: 'N1', units: 1, reason_code: 'Staff meal', consumed_by: 'S_COOK', consumed_by_kind: 'staff' });
    recategorise(KINDS.map((k) => (k === 'staff_meal' ? 'owner_meal' : k)));
    const a = await answer(mgr, req.result!.alert_id as string);
    expect(a.status).toBe(200);
    expect(comped(a).map(who)).toEqual([['N1', 'owner_meal', null, null]]);
  });

  it('[08c #26] a stored request without consumed_by parses (null) and is approved with null eater', async () => {
    expect(CompValues.parse({ order_id: 'O1', order_item_id: 'N1', units: 1, reason_code: 'Late', note: null })).toEqual({
      order_id: 'O1',
      order_item_id: 'N1',
      units: 1,
      reason_code: 'Late',
      note: null,
      consumed_by: null,
      consumed_by_kind: null,
    });
    await start();
    const omar = signIn('S_OMAR');
    const mgr = signIn('S_MGR');
    takeaway([NAANS]);
    const req = await compLine(omar, { order_item_id: 'N1', units: 1, reason_code: 'Late' });
    const alert_id = req.result!.alert_id as string;
    // a request raised before the upgrade: its stored values carry neither field
    hub.deps.db
      .prepare(`UPDATE alerts SET values_json = json_remove(values_json, '$.consumed_by', '$.consumed_by_kind') WHERE alert_id = ?`)
      .run(alert_id);
    expect(JSON.parse((hub.deps.db.prepare('SELECT values_json FROM alerts WHERE alert_id = ?').get(alert_id) as { values_json: string }).values_json)).not.toHaveProperty('consumed_by');
    const a = await answer(mgr, alert_id);
    expect(a.status).toBe(200);
    expect(comped(a).map(who)).toEqual([['N1', 'guest_comp', null, null]]);
  });
});
