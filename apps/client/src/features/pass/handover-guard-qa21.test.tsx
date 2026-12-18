import type { LineDetail } from '@pos/domain';
import type { WsServerMessage } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import { GUARD_MS, HANDOVER_GUARD_MS, UNDO_GUARD_MS, guardEnd, guarded } from '../kds/actions/tap-rule';
import type { PointLine, PointOrder, PointViewBody } from './contracts';
import { passLiveOf } from './live';
import { PassScreen } from './PassScreen';

// ⚠️ 03b v1.0.37 KQ21-F1 (QA21 follow-up 1): after Ready to serve, Hand over takes Ready's exact place on a dine-in card.
// ⚠️ 03b v1.0.42 KQ24-7: the one tap rule, shown disabled for exactly as long as the guard.
// ⚠️ 03b v1.0.43 KQ25-6 (QA25-6): Hand over's guard is HANDOVER_GUARD_MS (0.8 s); Undo keeps UNDO_GUARD_MS (2.5 s).
// A tap on it within HANDOVER_GUARD_MS of its appearing there is the second tap of a double tap on Ready — ignored, as
// the Undo that appears in Done's place (KQ19-10); a tap after the guard opens the Hand over sheet.
const HOUR = 3_600_000;
const BASE = Date.UTC(2025, 9, 20, 8);
const t2 = { kind: 'table' as const, label: 'T2' };

function detail(id: string): LineDetail {
  return {
    order_item_id: id, order_id: 'O1', station_id: 'KARAHI', point_id: 'PT', identifier: t2, order_type: 'dine_in', item_name: 'Karahi', units: 1,
    line_kind: 'item', for_parent: null, deal_name: null, options: [], kitchen_note: null, order_note: null, return_of: null, cook_ms: 1, prep_ms: 0,
    from_stock: false, placed_by_name: null,
  };
}
const line = (id: string): PointLine => ({ ...detail(id), stage: 'done', handed_over: false });
const order = (ready: PointOrder['ready']): PointOrder => ({ order_id: 'O1', identifier: t2, placed_at: BASE - 60_000, ready, lines: [line('L1')] });
const view = (orders: PointOrder[]): PointViewBody => ({ point_id: 'PT', stations: [{ station_id: 'KARAHI', name: 'Karahi', lanes: { lanes_on: 1, lane_count: 1 }, dark: false }], takeovers: [], orders });

let now = BASE;
function shellWith() {
  const live = createLiveBus();
  const enqueued: string[] = [];
  const shell = {
    live,
    clock: { nowMs: () => now, utcOffsetMs: 5 * HOUR },
    api: {
      roster: () => new Promise(() => undefined),
      command: () => Promise.resolve({ ok: true, data: {} }),
      query: () => Promise.resolve({ ok: true, data: { receivers: [], orders: [] } }),
    },
    orders: { orderView: () => Promise.resolve({ ok: false, error: { kind: 'network' } }) },
    enqueue: (type: string) => {
      enqueued.push(type);
      return Promise.resolve({ status: 'sent', result: {} });
    },
    permissions: { allowed: () => true },
    toasts: { show: () => undefined },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Pervez' },
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
  } as unknown as Shell;
  const pass = passLiveOf(shell);
  const raw = (f: WsServerMessage) => {
    live.frame(f);
    pass.frame(f);
  };
  return { shell, raw, enqueued };
}

let m: Mounted;
afterEach(() => m?.unmount());
// ⚠️ 03b v1.0.46 KR3-17: Hand over opens the waiter list in the card (was a sheet)
const dialog = () => m.container.querySelector('[data-picker]');
const footer = () => m.container.querySelector<HTMLElement>('article.pc .pc__f')!;

describe('[03b v1.0.37 KQ21-F1] QA21 follow-up 1: a double tap on Ready to serve never starts a hand-over', () => {
  it('[03b v1.0.43 KQ25-6] QA25-6: Hand over in Ready\'s place is disabled and ignores taps for 0.8 s after it appears (a double tap), then opens the sheet; what it shows is what a tap does', async () => {
    expect(HANDOVER_GUARD_MS).toBe(800);
    expect(UNDO_GUARD_MS).toBe(2_500);
    now = BASE;
    const s = shellWith();
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([order(null)]) } });
    m = mount();
    const draw = () =>
      m.render(
        <ShellContext.Provider value={s.shell}>
          <PassScreen />
        </ShellContext.Provider>,
      );
    draw();
    await flush();
    const ready = footer().querySelector<HTMLButtonElement>('.btn--ready')!;
    expect(ready.textContent).toBe('Ready to serve');
    ready.click();
    await flush();
    // the hub marks it ready: Hand over takes the same place (the card's one primary button)
    s.raw({ type: 'catch_up', as_of_seq: 2, state: { point_view: view([order({ at: now, by: null, lines: ['L1'] })]) } });
    await flush();
    expect(footer().querySelector('.btn--ready')).toBeNull();
    const hand = () => footer().querySelector<HTMLButtonElement>('.btn--hand')!;
    expect(hand().textContent).toBe('Hand over');
    expect(hand().disabled).toBe(true); // shown inert = ignored
    // the second tap of the double tap, 300 ms later: ignored
    now += 300;
    draw();
    hand().click();
    await flush();
    expect(dialog()).toBeNull();
    now = BASE + HANDOVER_GUARD_MS - 1;
    draw();
    expect(hand().disabled).toBe(guarded(BASE, now, 'handover'));
    expect(hand().disabled).toBe(true);
    hand().click();
    await flush();
    expect(dialog()).toBeNull();
    // past 0.8 s (QA25-6: a cook who meant Hand over 1 s later was stopped for 2.5 s): shown live, a real tap opens the sheet
    now = BASE + HANDOVER_GUARD_MS;
    draw();
    expect(hand().disabled).toBe(guarded(BASE, now, 'handover'));
    expect(hand().disabled).toBe(false);
    hand().click();
    await flush();
    expect(dialog()).not.toBeNull();
  });

  it('[03b v1.0.43 KQ25-6] one rule: each guard kind ends at its own length (Undo 2.5 s, Hand over 0.8 s)', () => {
    expect(GUARD_MS).toEqual({ undo: 2_500, handover: 800 });
    expect(guarded(0, 799, 'handover')).toBe(true);
    expect(guarded(0, 800, 'handover')).toBe(false);
    expect(guardEnd(0, 100, 'handover')).toBe(800);
    expect(guarded(0, 2_499)).toBe(true);
    expect(guarded(0, 2_499, 'undo')).toBe(true);
    expect(guardEnd(0, 100)).toBe(2_500);
    expect(guarded(null, 0, 'handover')).toBe(false);
  });

  it('a card that opens with Hand over (no Ready just tapped there) opens the sheet at once', async () => {
    now = BASE;
    const s = shellWith();
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([order({ at: BASE - 30_000, by: null, lines: ['L1'] })]) } });
    m = mount();
    m.render(
      <ShellContext.Provider value={s.shell}>
        <PassScreen />
      </ShellContext.Provider>,
    );
    await flush();
    footer().querySelector<HTMLButtonElement>('.btn--hand')!.click();
    await flush();
    expect(dialog()).not.toBeNull();
  });
});
