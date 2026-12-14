import { afterEach, describe, expect, it } from 'vitest';
import type { HubResult } from '../../api/hub-admin';
import { flush, mount, type Mounted } from '../../../test/dom';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import type { PointLine, PointViewBody } from './contracts';
import { passLiveOf } from './live';
import { PassScreen } from './PassScreen';

// ⚠️ 03b v1.0.42 KQ24-2 (QA24-2 MAJOR): T2 Beef Nihari (right column) and T3 Garlic Naan (left column): "Due … · Start
// now?" opened inside the card, cut at its right edge, a sideways scrollbar in the card. Every confirm / popover of a
// card is drawn in the page's overlay layer (`.pu`), outside the card: the dialogs centred on the page, the early-Done
// ask over the Done box.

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
function show(shell: Shell) {
  m = mount();
  // the staff page's root: the overlay layer the card's popovers go to
  m.render(
    <div className="pu staff">
      <ShellContext.Provider value={shell}>
        <PassScreen />
      </ShellContext.Provider>
    </div>,
  );
}
const row = (id: string) => m.container.querySelector<HTMLElement>(`.pl[data-id="${id}"]`)!;
const root = () => m.container.querySelector('.pu.staff')!;

describe('[03b v1.0.42 KQ24-2] a card\'s confirms and popovers are drawn outside the card', () => {
  it('QA24-2: "Due 12:14 AM · Start now?" is a dialog in the page layer, not in the card; Start now starts the line', async () => {
    const notFired = (): HubResult<never> => ({ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { stage: 'added', fired: false, due_at: Date.UTC(2026, 11, 13, 0, 14) } } });
    const s = shellWith({ StartItem: [notFired(), { ok: true, data: { started: ['NIHARI'] } }] });
    show(s.shell);
    m.click(m.button('Start', row('NIHARI')));
    await flush();
    const dlg = m.container.querySelector<HTMLElement>('.dlg.pass-confirm')!;
    expect(dlg.textContent).toContain('Due 12:14 AM · Start now?');
    expect(dlg.closest('article.pc')).toBeNull();
    expect(dlg.closest('.pl__acts')).toBeNull();
    expect(dlg.closest('.scrim')?.parentElement).toBe(root());
    m.click(dlg.querySelector<HTMLButtonElement>('[data-confirm="ok"]')!);
    await flush();
    expect(s.sent.at(-1)).toEqual({ type: 'StartItem', payload: { order_item_id: 'NIHARI', early: true } });
  });

  it('"Not printed yet · Mark done anyway?" (a line\'s Done) is a dialog in the page layer', async () => {
    const s = shellWith({});
    show(s.shell);
    m.click(m.button('Done', row('PAYE')));
    await flush();
    const dlg = m.container.querySelector<HTMLElement>('.dlg.pass-confirm')!;
    expect(dlg.textContent).toContain('Not printed yet');
    expect(dlg.closest('article.pc')).toBeNull();
    expect(dlg.closest('.scrim')?.parentElement).toBe(root());
  });

  it('"Done already? Tap again" is an overlay in the page layer over the Done box; its tap is the confirm', async () => {
    const ask: HubResult<never> = { ok: false, error: { kind: 'api', status: 422, code: 'ITEM_DONE_CONFIRM_REQUIRED', details: { elapsed_ms: 60_000, cook_ms: 300_000 } } };
    const s = shellWith({ DoneItem: [ask, { ok: true, data: { done: ['HALWA'] } }] });
    // printed: no print guard
    s.shell.live.frame({ type: 'catch_up', as_of_seq: 2, state: { point_view: view, kds_printed: { order_item_ids: ['HALWA'], printing: ['HANDI'], printer_only: ['HANDI'] } } });
    show(s.shell);
    m.click(m.button('Done', row('HALWA')));
    await flush();
    const over = m.container.querySelector<HTMLButtonElement>('.pl__ask.btn--confirm')!;
    expect(over).not.toBeNull();
    expect(over.textContent).toContain('Done already? Tap again');
    expect(over.closest('article.pc')).toBeNull();
    expect(over.parentElement).toBe(root());
    // placed over its Done box (fixed in the page layer: ui-kit `.pl__ask`)
    expect(over.hasAttribute('data-placed')).toBe(true);
    // it names its card (the tap gate tells whose button it is)
    expect(over.getAttribute('data-order')).toBe('O1');
    m.click(over);
    await flush();
    expect(s.sent.at(-1)).toEqual({ type: 'DoneItem', payload: { order_item_id: 'HALWA', confirm: true } });
  });
});
