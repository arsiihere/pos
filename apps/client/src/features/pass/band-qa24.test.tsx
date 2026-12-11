import { afterEach, describe, expect, it } from 'vitest';
import type { HubResult } from '../../api/hub-admin';
import { flush, mount, type Mounted } from '../../../test/dom';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import type { PointLine, PointViewBody } from './contracts';
import { passLiveOf } from './live';
import { PassScreen } from './PassScreen';

// ⚠️ 03b v1.0.42 KQ24-15 (QA24-15): T3's round 1 band read "0 of 2 ready · 11:56 PM · Kashif" — its 7 dishes handed
// over, the 2 Naans (not in the Ready) not done. The band shows only a Ready with a dish of it still at the Pass
// (openReady, the one rule the card's state reads too).

function line(id: string, stage: PointLine['stage'], over: Partial<PointLine> = {}): PointLine {
  return {
    order_item_id: id, order_id: 'O1', station_id: 'HANDI', point_id: 'PT', identifier: { kind: 'table', label: 'T2' }, order_type: 'dine_in',
    item_name: id, units: 1, line_kind: 'item', for_parent: null, deal_name: null, options: [], kitchen_note: null, order_note: null,
    return_of: null, cook_ms: 1, prep_ms: 0, from_stock: false, placed_by_name: null, stage, handed_over: false, ...over,
  };
}
const view: PointViewBody = {
  point_id: 'PT',
  stations: [{ station_id: 'HANDI', name: 'Handi', lanes: { lanes_on: 1, lane_count: 1 }, dark: false, screenless: true }],
  takeovers: [],
  orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T2' }, placed_at: 0, ready: null, lines: [line('NIHARI', 'added', { fired_at: null }), line('PAYE', 'cooking'), line('HALWA', 'cooking')] }],
};
function shellWith(answers: Record<string, Array<HubResult<unknown>>>) {
  const live = createLiveBus();
  const sent: Array<{ type: string; payload: unknown }> = [];
  const shell = {
    live,
    clock: { nowMs: () => 1_000_000, utcOffsetMs: 0 },
    api: {
      roster: () => new Promise(() => undefined),
      command: (type: string, payload: unknown) => {
        sent.push({ type, payload });
        return Promise.resolve(answers[type]?.shift() ?? { ok: false, error: { kind: 'network' } });
      },
      query: () => Promise.resolve({ ok: false, error: { kind: 'network' } }),
    },
    permissions: { allowed: (p: string) => p === 'run-pass' },
    toasts: { show: () => undefined },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Kashif' },
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
  } as unknown as Shell;
  passLiveOf(shell);
  live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: view, kds_printed: { order_item_ids: [], printing: ['HANDI'], printer_only: ['HANDI'] } } });
  return { shell, sent };
}

let m: Mounted;
afterEach(() => m?.unmount());

describe('[03b v1.0.42 KQ24-15] a round band never shows a hand-over time for dishes not ready', () => {
  it('QA24-15: the Ready\'s dishes all handed over, 2 Naans cooking → no band, no "0 of 2 ready"; the card reads its lines', () => {
    const served = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7'].map((id) => line(id, 'done', { handed_over: true }));
    const t3: PointViewBody = {
      ...view,
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: { at: 1_000_000 - 60_000, by: 'S1', lines: served.map((l) => l.order_item_id) }, lines: [...served, line('N1', 'cooking'), line('N2', 'added')] }],
    };
    const s = shellWith({});
    s.shell.live.frame({ type: 'catch_up', as_of_seq: 2, state: { point_view: t3 } });
    m = mount();
    m.render(
      <ShellContext.Provider value={s.shell}>
        <PassScreen />
      </ShellContext.Provider>,
    );
    const card = m.container.querySelector<HTMLElement>('article.pc')!;
    expect(card).not.toBeNull();
    expect(card.querySelector('.pc__rdy')).toBeNull();
    // no "… ready · <time>" anywhere (the card's own done count "0 of 2 ready", KQ16-1, has no time and stays)
    expect(card.textContent).not.toMatch(/ready · \d/);
    // the band's rule is the card's: one Naan in a new Ready → "1 of 2 ready" (a dish of it is here)
    s.shell.live.frame({ type: 'catch_up', as_of_seq: 3, state: { point_view: { ...t3, orders: [{ ...t3.orders[0]!, ready: { at: 1_000_000, by: 'S1', lines: ['N1'] }, lines: [...served, line('N1', 'done'), line('N2', 'added')] }] } } });
    m.render(
      <ShellContext.Provider value={s.shell}>
        <PassScreen />
      </ShellContext.Provider>,
    );
    expect(m.container.querySelector('.pc__rdy')?.textContent).toMatch(/^1 of 2 ready/);
  });
});
