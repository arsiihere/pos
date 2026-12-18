import { existsSync, rmSync } from 'node:fs';
import { tryReadJson, writeJsonAtomic } from './ipc';
import { renderText, type Doc } from '@pos/domain';
import { draftOf, ShiftClosed, ShiftCountSkipped, SnapshotBillingSchema, type BranchConfig, type ConfigItem } from '@pos/events';
import { hubBilling } from '../../hub/src/billing/defaults';
import { branchConfig } from '../../hub/src/sync/branch-config-holder';
import { configPoller } from '../../hub/src/sync/config-poller';
import type { StubConfigCloud } from '../../hub/test/helpers/stub-config-cloud';
import type { EngineState } from '@pos/engine';
import { append, fireLines, pairPassTablet } from '../../hub/test/kds/fixtures';
import { appendDeviceProfile, pairDevice, type TestHub } from '../../hub/test/helpers/test-hub';
import { openSeating } from '../../hub/test/orders/fixtures';

// L-E2E-T1 (Tier 1 dry-run checklist, owner sheet "Takeaway Tier 1 — Restaurant Dry Run Checklist"): the fixture of the
// t1-*.spec.ts journeys on top of the e2e hub. Every (viewport, language) run of a journey gets its own Pass point with a
// screenless station and two items of its own — a main (10 min) and a drink (1 min) — so its cards never meet another
// run's, and a second point of its own for the order-type routing row (#20). One manager phone (listed: the Manager)
// answers the unpaid hand-over requests. A request driver (the 03b config driver's way: a request file next to
// POS_E2E_HUB, since the specs run in another process) lets a journey read the hub's document print jobs, read and move
// the hub's clock, and apply a config that sets Pass points' order types.

export const T1_PROJECTS = ['kiosk', 'tablet-landscape'] as const;
const T1_LANGS = ['en', 'ur'] as const;
/** the journeys that need a point of their own */
// ⚠️ QA-R4 (02b v1.0.34 QR4-T9, 03b v1.0.22 P4-T2): + 'idle', the Pass idle hold's point
export const T1_FLOWS = ['bag', 'route', 'amber', 'unpaid', 'close', 'idle'] as const;
export type T1Flow = (typeof T1_FLOWS)[number];

export const t1Key = (flow: T1Flow, project: string, lang: string): string => `${flow}-${project}-${lang}`;
export const t1Point = (key: string): string => `PT1-${key}`;
/** the row-#20 second point (dine-in once the run sets it) */
export const t1OtherPoint = (key: string): string => `PT1-${key}-b`;
export const t1Station = (key: string): string => `ST1-${key}`;
export const T1_COOK_MS = { main: 10 * 60_000, drink: 60_000 } as const;
/** the run's two items: a main and a drink, at the run's station */
export const t1Items = (key: string) => ({
  main: { item_id: `IT1M-${key}`, name: `Paye ${key}` },
  drink: { item_id: `IT1D-${key}`, name: `Lassi ${key}` },
});

export function menuWithT1(menu: BranchConfig): BranchConfig {
  const s1 = menu.stations.find((s) => s.station_id === 'S1')!;
  const base = menu.items.find((i) => i.item_id === 'I_NAAN')!;
  const points: BranchConfig['points'] = [];
  const stations: BranchConfig['stations'] = [];
  const items: ConfigItem[] = [];
  for (const flow of T1_FLOWS)
    for (const project of T1_PROJECTS)
      for (const lang of T1_LANGS) {
        const key = t1Key(flow, project, lang);
        const point = t1Point(key);
        points.push({ point_id: point, name: `Pass ${key}`, sort_order: 20, is_archived: false });
        if (flow === 'route') points.push({ point_id: t1OtherPoint(key), name: `Pass ${key} B`, sort_order: 21, is_archived: false });
        // pullable as global-setup's Kheer (capacity, max_early_ms): the fixed clock has no fires tick, so a journey pulls its
        // lines onto Now (02b-support `kitchenPull`, the cook's GiveMeMore) before the Pass cooks them
        stations.push({ ...s1, station_id: t1Station(key), name: `Grill ${key}`, completion_mode: 'two_tap' as const, capacity: 20, point_id: point, carry_times: [{ point_id: point, carry_ms: 0 }] });
        const it = t1Items(key);
        items.push({ ...base, item_id: it.main.item_id, name: it.main.name, station_id: t1Station(key), sort_order: 300, cook_time_ms: T1_COOK_MS.main, max_early_ms: 3_600_000 });
        items.push({ ...base, item_id: it.drink.item_id, name: it.drink.name, station_id: t1Station(key), sort_order: 301, cook_time_ms: T1_COOK_MS.drink, max_early_ms: 3_600_000 });
      }
  // row #26 (03a PK-1, DC-1): per day-close run, a stock-tracked item whose line is a HELD line of a pickup order (serve
  // mode immediate), at the run's station (so the run's Pass tablet shows it)
  const karahi = menu.items.find((i) => i.item_id === 'I_KARAHI')!;
  for (const project of T1_PROJECTS)
    for (const lang of T1_LANGS) {
      const key = t1Key('close', project, lang);
      const held = t1Held(key);
      items.push({ ...karahi, item_id: held.item_id, name: held.name, serve_mode: 'immediate', station_id: t1Station(key), sort_order: 310 });
    }
  // row #6: a card mode on the counter that asks for the machine's reference (05 §6.9 reference_required)
  const pk = hubBilling({ currency_code: menu.currency_code, tax_classes: menu.tax_classes, billing: menu.billing });
  const billing = SnapshotBillingSchema.parse({
    ...pk.settings,
    jurisdiction: pk.jurisdiction,
    tax_profiles: pk.tax_profiles.map((p) => ({ tax_class_id: p.tax_profile_id, taxes: p.taxes })),
    // ⚠️ 05 v1.0.41 DB-2 (5) / DB-24: every mode carries a tax rate (here the built-in class rate, so no number moves)
    payment_modes: [...pk.settings.payment_modes.filter((m) => m.mode_id !== T1_CARD.mode_id), { mode_id: T1_CARD.mode_id, name: T1_CARD.name, kind: 'card', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 1, authority_codes: [] }].map((m) => ({ tax_rate_bp: pk.tax_profiles[0]?.taxes[0]?.rates[0]?.rate_bp ?? 0, ...m })),
  });
  // row #20: a small floor of its own (the 02a / dl table pool is fully taken), one table per (viewport, language)
  const floor = {
    floor_id: 'FL-T1',
    name: 'T1',
    sort_order: 90,
    zones: [],
    // ⚠️ 05 v1.0.54 QA5 (05-desk-qa5-money e2e): one table per viewport for the round-after-Paid replay (R5-1)
    tables: [...T1_PROJECTS.flatMap((project) => T1_LANGS.map((lang) => t1Table(project, lang))), ...T1_PROJECTS.flatMap((p) => [qa5Table(p, 'send'), qa5Table(p, 'hold'), qa5Table(p, 'check'), qa7Table(p, 'paid'), qa7Table(p, 'stale'), qa7Table(p, 'sheet'), qa7Table(p, 'j4'), qa7Table(p, 'j5'), qa7Table(p, 'age'), qa7Table(p, 'm4'), qa7Table(p, 'm5'), netTable(p)])].map((table_id, i) => ({ table_id, name: table_id, seats: 4, sort_order: i, zone_id: null })),
  };
  return { ...menu, billing, floors: [...menu.floors, floor] as BranchConfig['floors'], points: [...menu.points, ...points], stations: [...menu.stations, ...stations], items: [...menu.items, ...items] };
}

export const T1_CARD = { mode_id: 'card', name: 'Card' } as const;
/** row #26: the run's stock-tracked immediate item (K1 draws) whose pickup line the engine holds (03a PK-1) */
export const t1Held = (key: string) => ({ item_id: `IT1H-${key}`, name: `Karahi ${key}` });
/** ⚠️ 05 v1.0.54 QA5: the R5-1 replay's table of a viewport, on the T1 floor */
// ⚠️ 05 v1.0.56 L6: + 'check' (the R5-14 replay's own table: a seating whose second bill must not read "printed")
export const qa5Table = (project: string, how: 'send' | 'hold' | 'check'): string => `QA5-${project === 'kiosk' ? 'K' : 'L'}-${how.toUpperCase()}`;

/** ⚠️ 05 v1.0.60 / 02b v1.0.41 QA7: the R7-7 / R7-13 replays' tables of a viewport (QA: T2, T11 on Tablet 1); 'sheet'
 * the R7-15 / R7-20 table panel replay's; 'j4' + 'j5' the R7-23 joined pair (QA: T4 + T5 on Tablet 2); 'age' the R7-26 new bill's; 'm4' + 'm5' the R7-27 phone card's joined pair */
export const qa7Table = (project: string, how: 'paid' | 'stale' | 'sheet' | 'j4' | 'j5' | 'age' | 'm4' | 'm5'): string => `QA7-${project === 'kiosk' ? 'K' : 'L'}-${how.toUpperCase()}`;

/** ⚠️ 00 v1.16 §8.7 CR-6 (QA14-3): the reconnect replay's table of a viewport (05-net-flows e) */
export const netTable = (project: string): string => `NET-${project === 'kiosk' ? 'K' : 'L'}`;

/** row #20's dine-in table of a (viewport, language) run, on the T1 floor */
export const t1Table = (project: string, lang: string): string => `T1-${project === 'kiosk' ? 'K' : 'L'}-${lang.toUpperCase()}`;

export interface DevicesT1 {
  /** `pass:<key>` the run point's Pass tablet; `passB:<key>` the route run's second point; `managerPhone` */
  [name: string]: { token: string; device_id: string };
}

export function seedT1(hub: TestHub): DevicesT1 {
  const devices: DevicesT1 = {};
  for (const flow of T1_FLOWS)
    for (const project of T1_PROJECTS)
      for (const lang of T1_LANGS) {
        const key = t1Key(flow, project, lang);
        const pair = (point_id: string, name: string) => {
          const t = pairPassTablet(hub, { pointId: point_id, name });
          appendDeviceProfile(hub, t.deviceId, { access: 'everyone', screens: ['pass'], point_id });
          return { token: t.token, device_id: t.deviceId };
        };
        devices[`pass:${key}`] = pair(t1Point(key), `Pass tablet ${key}`);
        if (flow === 'route') devices[`passB:${key}`] = pair(t1OtherPoint(key), `Pass tablet ${key} B`);
      }
  // the Manager's own phone: `listed` [the Manager], the manager screen (Requests) — 05a §5.3, OR-7 answers
  const phone = pairDevice(hub, { type: 'phone', ownerStaffId: 'S_MGR', name: 'Manager phone', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['takeaway', 'manager'] } });
  devices['managerPhone'] = { token: phone.token, device_id: phone.deviceId };
  return devices;
}

export type T1Request =
  /** the document print jobs inserted after `after` (a `jobsMark` watermark), in insertion order */
  | { kind: 'jobs'; after: number }
  /** the print jobs' insertion watermark (MAX(rowid)): the fixed hub clock stamps every job with the same time, so a
   *  journey marks the queue before it prints and reads only what came after */
  | { kind: 'jobsMark' }
  | { kind: 'now' }
  | { kind: 'advance'; ms: number }
  /** the events of an order's stream and the stock events naming one of its lines (row #26 DC-1 read-back) */
  | { kind: 'orderEvents'; order_id: string }
  /** an open seating on `table_id` held by `holder` (the 02b fixture's TableOpened), for a dine-in set-up */
  | { kind: 'seat'; table_id: string; seating_id: string; holder: string }
  /** the station's unfired live lines get a real FireDispatched (the fixed clock has no fires tick); `except` stay held;
   *  `only` fires just these lines (on their own stations when `station` is left out) */
  | { kind: 'fire'; station?: string; except?: string[]; only?: string[] }
  /**
   * QA round 4 A-2 (owner 2026-11-29 QA-R4): the station's leftover Now — every fired line still waiting or cooking —
   * started and done at the hub's time (ItemStarted / ItemDone, no clock move), so lines an earlier spec or the other
   * viewport project left on the station never fill it before a pull (`kitchenPull`, Give me more)
   */
  | { kind: 'clearStation'; station: string; keepNewest?: number }
  /** ⚠️ QA-R4 (03b v1.0.22 P4-T2): the device's open staff session gets this idle time (the e2e roles have 60 min) */
  | { kind: 'sessionIdle'; device_id: string; ms: number }
  /** ⚠️ QA-R4: the device's newest staff session — ended or not, and why */
  | { kind: 'sessionOf'; device_id: string }
  /** the engine's view of a line (a failed pull explains itself) */
  | { kind: 'lineInfo'; order_item_id: string }
  | { kind: 'orderTypes'; points: Record<string, Array<'dine_in' | 'takeaway' | 'parking'> | null> }
  /** ⚠️ 02b-TK L-CLIENT-5 (03a PK-1, PK-5): the engine's current plan of an order (t1-support `hubPlan`) */
  | { kind: 'plan'; order_id: string }
  /** ⚠️ 05 v1.0.40 DG-6 (D-3): an earlier spec's person still holds this kiosk's drawer — their open drawer shifts are
   *  closed without a count (ShiftCountSkipped + ShiftClosed, as `CloseShift { skip_count }` writes), so the signed-in
   *  person opens their own drawer shift (cash on another person's drawer is refused `drawer_of_other`) */
  | { kind: 'freeDrawer'; name: string }
  /** ⚠️ 05 v1.0.40 (05-desk-guard e2e): a person starts with no open shift — every open shift of theirs closed as above */
  | { kind: 'closeShifts'; staff_id: string }
  /** ⚠️ 05 v1.0.44 DB-38 (05-desk-build-fix2 e2e): the e2e QR mode (`E2E_QR`, a `static_qr` mode with an uploaded QR
   *  image) added (`on`) or taken out of the branch config's billing modes through the hub's own config poll */
  | { kind: 'qrMode'; on: boolean };

/** ⚠️ 05 v1.0.44 DB-38: the e2e QR mode — a real 4×4 PNG, so the display's image has a natural size. */
export const E2E_QR = {
  mode_id: 'qr-e2e',
  name: 'Easypaisa e2e',
  sha256: 'faecb482512c7f6f2cf2ec5222d97529be9f483c0a825853ad271db3477c9b1e',
  content_type: 'image/png',
  data_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAE0lEQVR4nGNgYGD4//8/nCSGAwBKBhfpVd3lZgAAAABJRU5ErkJggg==',
} as const;

interface JobRow {
  job_id: string;
  printer_id: string;
  order_id: string | null;
  payload: string;
  created_at: number;
}

export function startT1Driver(hub: TestHub, base: string): () => void {
  const request = `${base}.t1-req.json`;
  let busy = false;
  const applyConfig = async (change: (cur: BranchConfig) => Partial<BranchConfig>): Promise<unknown> => {
    const cloud = hub.deps.configClient as StubConfigCloud;
    const provisioned = hub.deps.config.provisioned!;
    const confirmed = provisioned.confirmed_at;
    provisioned.confirmed_at = confirmed ?? hub.clock.branchNow();
    try {
      const cur = branchConfig()!;
      const next: BranchConfig = { ...cur, config_version: cur.config_version + 1, ...change(cur) };
      cloud.respondWithSnapshot(next as unknown as Record<string, unknown>);
      const poller = configPoller(hub.app);
      const result = await poller.pollOnce();
      return { outcome: result.outcome, problem: poller.lastProblem() };
    } finally {
      cloud.next = { kind: 'offline' };
      if (confirmed === undefined) delete provisioned.confirmed_at;
      else provisioned.confirmed_at = confirmed;
    }
  };
  const run = async (req: T1Request & { id: string }): Promise<unknown> => {
    switch (req.kind) {
      case 'now':
        return { now: hub.clock.branchNow() };
      case 'advance':
        hub.clock.advance(req.ms);
        return { now: hub.clock.branchNow() };
      case 'orderEvents': {
        const rows = hub.deps.db
          .prepare(
            `SELECT seq, stream_type, event_type, payload FROM events
              WHERE stream_id = @o OR (stream_type = 'stock' AND payload LIKE '%' || @o || '%') ORDER BY seq`,
          )
          .all({ o: req.order_id }) as Array<{ seq: number; stream_type: string; event_type: string; payload: string }>;
        return { events: rows.map((r) => ({ seq: r.seq, stream_type: r.stream_type, event_type: r.event_type, payload: JSON.parse(r.payload) as unknown })) };
      }
      case 'seat':
        openSeating(hub, { table_id: req.table_id, seating_id: req.seating_id, holder_staff_id: req.holder });
        return { ok: true };
      case 'fire': {
        const state = hub.deps.state.get() as EngineState;
        const lines = Object.values(state.lines).filter(
          (l) =>
            (req.station === undefined || l.station_id === req.station) &&
            l.stage === 'added' &&
            l.fired_at === null &&
            !(req.except ?? []).includes(l.order_item_id) &&
            (req.only === undefined || req.only.includes(l.order_item_id)),
        );
        for (const station of new Set(lines.map((l) => l.station_id))) fireLines(hub, station, lines.filter((l) => l.station_id === station).map((l) => l.order_item_id));
        return { fired: lines.map((l) => l.order_item_id) };
      }
      case 'clearStation': {
        // every live line on the station — fired or still planned (a planned one holds a booking the pull must not
        // cross, and the pinned clock never fires it) — except the lines of the `keepNewest` newest orders (the test's
        // own order, placed just before its pull)
        const state = hub.deps.state.get() as EngineState;
        const orders = Object.keys(state.orders);
        const keep = new Set(orders.slice(orders.length - (req.keepNewest ?? 0)));
        const left = Object.values(state.lines).filter((l) => l.station_id === req.station && (l.stage === 'added' || l.stage === 'cooking') && !keep.has(l.order_id));
        const unfired = left.filter((l) => l.fired_at === null).map((l) => l.order_item_id);
        if (unfired.length > 0) fireLines(hub, req.station, unfired);
        const at = hub.clock.branchNow();
        for (const l of left) {
          const drafts = [];
          if (l.stage === 'added') drafts.push({ stream_type: 'order' as const, stream_id: l.order_id, event_type: 'ItemStarted', payload: { order_item_id: l.order_item_id, started_at: at, source: 'tap' } });
          drafts.push({ stream_type: 'order' as const, stream_id: l.order_id, event_type: 'ItemDone', payload: { order_item_id: l.order_item_id, done_at: at, source: 'tap' } });
          append(hub, drafts, { advanceMs: 0, actor: null, device: 'hub' });
        }
        return { cleared: left.map((l) => l.order_item_id) };
      }
      case 'sessionIdle': {
        const n = hub.deps.db.prepare(`UPDATE staff_sessions SET idle_ttl_ms = ? WHERE device_id = ? AND ended_at IS NULL AND kind = 'staff'`).run(req.ms, req.device_id).changes;
        return { changed: n };
      }
      case 'sessionOf': {
        const row = hub.deps.db.prepare(`SELECT ended_at, end_reason FROM staff_sessions WHERE device_id = ? AND kind = 'staff' ORDER BY started_at DESC LIMIT 1`).get(req.device_id) as { ended_at: number | null; end_reason: string | null } | undefined;
        return row ?? { ended_at: null, end_reason: 'none' };
      }
      case 'lineInfo': {
        const state = hub.deps.state.get() as EngineState;
        const l = state.lines[req.order_item_id];
        if (l === undefined) return { missing: true, now: hub.clock.branchNow() };
        const o = state.orders[l.order_id];
        return { now: hub.clock.branchNow(), stage: l.stage, fired_at: l.fired_at, fire_ms: l.fire_ms, deadline_ms: l.deadline_ms, max_early_ms: l.max_early_ms, booked: l.booked, awaiting: o?.awaiting ?? null, station: l.station_id };
      }
      case 'jobsMark':
        return { mark: (hub.deps.db.prepare('SELECT COALESCE(MAX(rowid), 0) FROM print_jobs').pluck().get() as number) };
      case 'jobs': {
        const rows = hub.deps.db
          .prepare(`SELECT job_id, printer_id, order_id, payload, created_at FROM print_jobs WHERE kind = 'document' AND rowid > ? ORDER BY rowid`)
          .all(req.after) as JobRow[];
        return {
          jobs: rows.map((r) => {
            const p = JSON.parse(r.payload) as { doc: Doc; kind_label?: string };
            return { job_id: r.job_id, printer_id: r.printer_id, order_id: r.order_id, created_at: r.created_at, kind_label: p.kind_label ?? null, text: renderText(p.doc, p.doc.width_cols ?? 48) };
          }),
        };
      }
      case 'orderTypes':
        return applyConfig((cur) => ({
          points: cur.points.map((p) => {
            if (!(p.point_id in req.points)) return p;
            const types = req.points[p.point_id];
            const copy = { ...p };
            if (types === null || types === undefined) delete copy.order_types;
            else copy.order_types = types;
            return copy;
          }),
        }));
      case 'qrMode':
        // ⚠️ 05 v1.0.44 DB-38: a `static_qr` mode with its uploaded QR image (DB-1), as the owner's billing page saves it
        return applyConfig((cur) => {
          const billing = cur.billing!;
          const others = billing.payment_modes.filter((m) => m.mode_id !== E2E_QR.mode_id);
          const qr = { mode_id: E2E_QR.mode_id, name: E2E_QR.name, kind: 'static_qr', wallet: 'easypaisa', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 9, authority_codes: [], tax_rate_bp: 500, qr_image: { sha256: E2E_QR.sha256, content_type: E2E_QR.content_type, data_base64: E2E_QR.data_base64 } };
          return { billing: { ...billing, payment_modes: req.on ? [...others, qr as unknown as (typeof others)[number]] : others } };
        });
      case 'freeDrawer':
      case 'closeShifts': {
        const rows = (
          req.kind === 'freeDrawer'
            ? hub.deps.db
                .prepare(
                  `SELECT sh.shift_id, sh.staff_id FROM shifts sh JOIN staff s ON s.staff_id = sh.staff_id
                    WHERE sh.state = 'open' AND sh.drawer_device_id IS NOT NULL AND s.display_name = ?`,
                )
                .all(req.name)
            : hub.deps.db.prepare(`SELECT shift_id, staff_id FROM shifts WHERE state = 'open' AND staff_id = ?`).all(req.staff_id)
        ) as Array<{ shift_id: string; staff_id: string }>;
        const at = hub.clock.branchNow();
        hub.deps.writer.run((tx) =>
          tx.append(
            rows.flatMap((r) => {
              const env = { stream_type: 'shift' as const, stream_id: r.shift_id, occurred_at: at, actor_id: r.staff_id, device_id: 'hub' };
              return [
                draftOf(ShiftCountSkipped, { ...env, payload: { shift_id: r.shift_id } }),
                draftOf(ShiftClosed, { ...env, payload: { shift_id: r.shift_id, closed_by: r.staff_id, has_note: false, note_id: null, alert_id: null, approver_staff_id: null } }),
              ];
            }),
          ),
        );
        return { closed: rows.map((r) => r.shift_id) };
      }
      case 'plan': {
        const state = hub.deps.state.get() as EngineState;
        const order = state.orders[req.order_id];
        if (order === undefined) return { error: `order ${req.order_id} is not in the engine` };
        return {
          pickup_at_ms: order.pickup_at_ms,
          boosted: order.boosted,
          promise_ms: order.promise_ms,
          lines: order.line_ids.flatMap((id) => {
            const l = state.lines[id];
            if (l === undefined) return [];
            // a line's planned land: its booking's end (the station profile) + carry; before a booking fire + prep + cook + carry
            const end = l.booked?.end ?? (l.fire_ms === null ? null : l.fire_ms + l.prep_ms + l.cook_ms);
            return [{ order_item_id: id, stage: l.stage, land_ms: end === null ? null : end + l.carry_ms }];
          }),
        };
      }
    }
  };
  const timer = setInterval(() => {
    if (busy || !existsSync(request)) return;
    // QA-R4 A-1: a request file not yet whole waits for the next tick
    const req = tryReadJson<T1Request & { id: string }>(request);
    if (req === undefined) return;
    rmSync(request, { force: true });
    busy = true;
    void run(req)
      .catch((error: unknown) => ({ error: String(error) }))
      .then((res) => writeJsonAtomic(`${base}.t1-${req.id}.json`, res))
      .finally(() => (busy = false));
  }, 100);
  return () => {
    clearInterval(timer);
    rmSync(request, { force: true });
  };
}
