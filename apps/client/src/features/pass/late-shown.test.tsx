import { LATE_RULE_DEFAULTS, type LineDetail } from '@pos/domain';
import type { WsServerMessage } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import { bagState, bagsOf } from './bags';
import { lineTags } from '../kds/slots';
import { cardLate, dishLate, rowView } from './cards/marks';
import type { PointLine, PointOrder, PointStation, PointViewBody } from './contracts';
import { passLiveOf } from './live';
import { PassScreen } from './PassScreen';

// ⚠️ 03b v1.0.45 KR3-5, KR3-1 (the "same class" rule): what the Pass SHOWS for a card's late state and a row's state is
// exactly what the one rule says (marks.ts cardLate / rowView) — the card's edge / ground class, its data-late, the head ⏱
// (b, with its minutes) and the foot ⏱ (c, with its minutes); every row's state icon and end. Each card is checked
// against the rule computed here from the same view, independently of the screen's own call.

const MIN = 60_000;
const HOUR = 60 * MIN;
const BASE = Date.UTC(2026, 11, 14, 14);

function line(id: string, order_id: string, stage: PointLine['stage'], over: Partial<PointLine> = {}, d: Partial<LineDetail> = {}): PointLine {
  return {
    order_item_id: id, order_id, station_id: 'K', point_id: 'PT', identifier: { kind: 'table', label: 'T1' }, order_type: 'dine_in', item_name: id,
    units: 1, line_kind: 'item', for_parent: null, deal_name: null, options: [], kitchen_note: null, order_note: null, return_of: null,
    cook_ms: 10 * MIN, prep_ms: 0, from_stock: false, placed_by_name: null, ...d, stage, handed_over: false, fired_at: BASE - 30 * MIN, ...over,
  };
}
const tok = (n: number) => ({ kind: 'token' as const, token: n, date: null });
const STATIONS: PointStation[] = [
  { station_id: 'K', name: 'Karahi', lanes: { lanes_on: 1, lane_count: 1 }, dark: true },
  { station_id: 'H', name: 'Handi', lanes: { lanes_on: 1, lane_count: 1 }, dark: false, screenless: true },
  { station_id: 'B', name: 'BBQ', lanes: { lanes_on: 1, lane_count: 1 }, dark: false },
];
const orders: PointOrder[] = [
  // b · dine-in cooking 7 min past its own time (started 17 min ago, cooks 10), its second dish never started: 20 min
  { order_id: 'D-LATE', identifier: { kind: 'table', label: 'T6' }, placed_at: BASE - 20 * MIN, ready: null, lines: [line('D1', 'D-LATE', 'cooking', { started_at: BASE - 17 * MIN }), line('D2', 'D-LATE', 'added', { station_id: 'H' }), line('D3', 'D-LATE', 'done', { station_id: 'B' })] },
  // on time: cooking, 3 min left
  { order_id: 'D-OK', identifier: { kind: 'table', label: 'T2' }, placed_at: BASE - 8 * MIN, ready: null, lines: [line('E1', 'D-OK', 'cooking', { started_at: BASE - 7 * MIN, station_id: 'B' })] },
  // c · dine-in marked ready 9 min ago, the window 1 min
  { order_id: 'D-WAIT', identifier: { kind: 'table', label: 'T3' }, placed_at: BASE - 30 * MIN, ready: { at: BASE - 9 * MIN, by: null, lines: ['F1'] }, lines: [line('F1', 'D-WAIT', 'done', { station_id: 'B' })] },
  // c · takeaway bag ready 9 min ago (the hub's pair)
  { order_id: 'T-WAIT', identifier: tok(5), placed_at: BASE - 25 * MIN, ready: null, bag_ready_since: BASE - 9 * MIN, bag_ready_window_ms: 5 * MIN, lines: [line('G1', 'T-WAIT', 'done', { identifier: tok(5), order_type: 'takeaway', station_id: 'B' }, { order_type: 'takeaway' })] },
  // a takeaway bag still cooking, a line not fired (no ready-by: never late by b)
  { order_id: 'T-NEXT', identifier: tok(8), placed_at: BASE - 40 * MIN, ready: null, lines: [line('H1', 'T-NEXT', 'added', { identifier: tok(8), order_type: 'takeaway', station_id: 'H', fired_at: null }), line('H2', 'T-NEXT', 'cooking', { identifier: tok(8), order_type: 'takeaway', station_id: 'B', started_at: BASE - 30 * MIN })] },
];

let m: Mounted;
afterEach(() => m?.unmount());

// ⚠️ 23 v0.2 E-11a: the percent is the dish's own and comes with its line
const withPct = (pct: number | undefined): PointOrder[] =>
  pct === undefined ? orders : orders.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l, late: { ...LATE_RULE_DEFAULTS, orange_pct: pct } })) }));

function render(o: { plans?: Array<{ id: string; fire_ms: number }>; latePct?: number } = {}): Shell {
  const live = createLiveBus();
  const shell = {
    live,
    clock: { nowMs: () => BASE, utcOffsetMs: 5 * HOUR },
    api: { roster: () => new Promise(() => undefined), command: () => new Promise(() => undefined), query: () => Promise.resolve({ ok: true, data: { orders: [] } }) },
    permissions: { allowed: (p: string) => p === 'run-pass' },
    toasts: { show: () => undefined },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Kashif' },
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
  } as unknown as Shell;
  const pass = passLiveOf(shell);
  const view: PointViewBody = { point_id: 'PT', stations: STATIONS, takeovers: [], orders: withPct(o.latePct) };
  // ⚠️ KR3-18: the stations' plans (every staff socket gets them): a line's fire time
  const station_plan = o.plans === undefined ? [] : [{ station_id: 'H', as_of_seq: 1, lines: o.plans.map((x) => ({ order_item_id: x.id, order_id: 'T-NEXT', fire_ms: x.fire_ms, deadline_ms: x.fire_ms + 10 * MIN, mark: null, frozen: false })) }];
  const f = { type: 'catch_up', as_of_seq: 1, state: { point_view: view, station_plan } } as WsServerMessage;
  live.frame(f);
  pass.frame(f);
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <PassScreen />
    </ShellContext.Provider>,
  );
  return shell;
}

describe('[03b v1.0.45 KR3-5] the Pass shows exactly what cardLate says', () => {
  it('every card: its class, data-late, head ⏱ (b) and foot ⏱ (c) equal the rule', async () => {
    render();
    await flush();
    const bags = bagsOf(orders);
    const seen = new Set<string>();
    for (const bag of bags) {
      const el = m.container.querySelector<HTMLElement>(`article.pc[data-order="${bag.card.order_id}"]`)!;
      expect(el, bag.card.order_id).not.toBeNull();
      const rule = cardLate(bag.orders, { nowMs: BASE, state: bagState(bag, BASE).state, promiseMs: null, readyWindowMs: MIN });
      seen.add(rule?.kind ?? 'none');
      expect(el.getAttribute('data-late'), bag.card.order_id).toBe(rule?.kind ?? 'none');
      expect(el.classList.contains('pc--lateb'), bag.card.order_id).toBe(rule?.kind === 'order');
      expect(el.classList.contains('pc--late'), bag.card.order_id).toBe(rule?.kind === 'waiting');
      const head = el.querySelector('.pc__h [data-late-mark="order"]')?.getAttribute('data-minutes') ?? null;
      const foot = el.querySelector('.pc__f [data-late-mark="waiting"]')?.textContent?.trim() ?? null;
      expect(head, bag.card.order_id).toBe(rule?.kind === 'order' ? String(rule.minutes) : null);
      expect(foot, bag.card.order_id).toBe(rule?.kind === 'waiting' ? `${rule.minutes} min` : null);
      // no card late mark anywhere else on the card (⚠️ v1.0.46 KR3-18: a dish's own ⏱ is the row's, tested below)
      expect(el.querySelectorAll('[data-late-mark]:not([data-late-mark="dish"])').length, bag.card.order_id).toBe(rule === null ? 0 : 1);
    }
    // the fixture covers every late state
    expect([...seen].sort()).toEqual(['none', 'order', 'waiting']);
    expect(m.container.querySelector('[data-order="D-LATE"] [data-late-mark="order"]')?.textContent).toBe('D2 · 20 min late');
    expect(m.container.querySelector('[data-order="T-WAIT"] [data-late-mark="waiting"]')?.textContent).toBe('9 min');
  });

  it('[KR3-1] every row: its state icon and its end equal rowView', async () => {
    render();
    await flush();
    const ready = new Map(bagsOf(orders).map((b) => [b.card.order_id, bagState(b, BASE).state]));
    for (const o of orders) {
      const st = ready.get(o.order_id);
      for (const l of o.lines) {
        const el = m.container.querySelector<HTMLElement>(`.pl[data-id="${l.order_item_id}"]`)!;
        const station = STATIONS.find((s) => s.station_id === l.station_id) ?? null;
        const v = rowView(l, { station, cardReady: st === 'ready' || st === 'sent', canRun: true, tags: lineTags(l), ownDoneAt: null, nowMs: BASE });
        expect(el.getAttribute('data-state'), l.order_item_id).toBe(v.icon);
        expect(el.getAttribute('data-end'), l.order_item_id).toBe(v.end.kind);
        expect(el.querySelector('.pl__si')!.className, l.order_item_id).toContain(`c-${v.tone}`);
      }
    }
    // the offline Karahi's cooking dish: Done; the no-screen Handi's waiting dish: Start; its unfired one: Start + ⏲
    expect(m.container.querySelector('.pl[data-id="D1"] .btn--done')).not.toBeNull();
    expect(m.container.querySelector('.pl[data-id="D2"] .btn--start')).not.toBeNull();
    expect(m.container.querySelector('.pl[data-id="H1"] .btn--start')).not.toBeNull();
    expect(m.container.querySelector('.pl[data-id="H1"] [data-mark="next_round"]')).not.toBeNull();
    // the offline station's heading: red with ⚠
    expect(m.container.querySelector('[data-order="D-LATE"] .pc__g--off[data-station="K"] .pi--warn')).not.toBeNull();
  });

  it('[⚠️ v1.0.46 KR3-18] every row: its dish late state (soft orange + ⏱ minutes, ⏲ time, orange "due now") equals dishLate', async () => {
    const plans = [{ id: 'H1', fire_ms: BASE - 1 * MIN }];
    for (const latePct of [150, 200]) {
      render({ plans, latePct });
      await flush();
      const fire = new Map(plans.map((x) => [x.id, x.fire_ms]));
      const seen = new Set<string>();
      for (const o of withPct(latePct))
        for (const l of o.lines) {
          const el = m.container.querySelector<HTMLElement>(`.pl[data-id="${l.order_item_id}"]`)!;
          const rule = dishLate(l, { nowMs: BASE, dueAt: fire.get(l.order_item_id) ?? null });
          seen.add(rule?.kind ?? 'none');
          expect(el.getAttribute('data-dish-late') ?? 'none', `${latePct} ${l.order_item_id}`).toBe(rule?.kind ?? 'none');
          const soft = rule?.kind === 'dish' || rule?.kind === 'due_now';
          expect(el.classList.contains('pl--late'), `${latePct} ${l.order_item_id}`).toBe(soft);
          const mins = el.querySelector('[data-late-mark="dish"]')?.getAttribute('data-minutes') ?? null;
          expect(mins, `${latePct} ${l.order_item_id}`).toBe(rule?.kind === 'dish' && rule.now.minutes !== null ? String(rule.now.minutes) : null);
          expect(el.querySelector('[data-mark="due_now"]') !== null, `${latePct} ${l.order_item_id}`).toBe(rule?.kind === 'due_now');
        }
      // 150 %: D1 (17 of 10 min) and H2 (30 of 10) cook too long, H1 is due; 200 %: D1 is not late any more
      expect([...seen].sort(), String(latePct)).toEqual(['dish', 'due_now', 'none']);
      expect(m.container.querySelector('.pl[data-id="D1"]')!.classList.contains('pl--late'), String(latePct)).toBe(latePct === 150);
      m.unmount();
    }
  });

  it('[KR3-18] a next-round dish shows ⏲ and its time until it is due', async () => {
    render({ plans: [{ id: 'H1', fire_ms: BASE + 8 * MIN }] });
    await flush();
    const el = m.container.querySelector<HTMLElement>('.pl[data-id="H1"]')!;
    expect(el.getAttribute('data-dish-late')).toBe('next');
    expect(el.classList.contains('pl--late')).toBe(false);
    expect(el.querySelector('[data-mark="next_round"]')?.textContent).toContain('7:08');
  });
});
