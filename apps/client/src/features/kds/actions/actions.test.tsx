import type { LineDetail } from '@pos/domain';
import { act, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { HubResult } from '../../../api/hub-admin';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { fakeTimers, type FakeTimers } from '../../alerts/test-fakes';
import type { KdsApi } from '../contracts';
import { StationView } from '../station/StationView';
import type { KdsRow, KdsView } from '../store';
import { createKdsApi, useKdsActions, type CompletionMode } from './actions';
import { LOAD_NOTICE_MS, loadNotice, type LoadNotice } from './batch';
import { RowActions } from './DoneEarly';
import { CONFIRM_MS, UNDO_GUARD_MS } from './tap-rule';
import { GiveMeMore } from './GiveMeMore';
import { InlineError } from './InlineError';

// 03b v1.0.8 §3.2, §8, #72 (K3; frames 03b-B01–B05, 03b-C07, B08, KdsBatch*): taps on the station view, wired the
// way KdsApp wires them.

function detail(id: string, over: Partial<LineDetail> = {}): LineDetail {
  return {
    order_item_id: id,
    order_id: `O-${id}`,
    station_id: 'ST',
    point_id: 'P1',
    identifier: { kind: 'table', label: `T-${id}` },
    order_type: 'dine_in',
    item_name: 'Paye',
    units: 1,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 360_000,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
    ...over,
  };
}
const row = (id: string, o: Partial<KdsRow> = {}): KdsRow => ({ order_item_id: id, order_id: `O-${id}`, stage: 'added', fired_at: 0, started_at: null, mark: null, done_undone: false, done_at: null, detail: detail(id), ...o });
const view = (rows: KdsRow[]): KdsView => ({
  station: { station_id: 'ST', day_open: true, sound_volume: 70, has_printer: false, lanes: { lanes_on: 1, lane_count: 1 }, now: [], details: [] },
  details: new Map(),
  arrived_at: new Map(),
  rows,
  plan: null,
  archived: null,
});

type Calls = Array<[string, unknown]>;
function fakeApi(replies: Partial<Record<keyof KdsApi, Array<HubResult<unknown>>>>, calls: Calls): KdsApi {
  const next = (name: keyof KdsApi) => async (p: unknown) => {
    calls.push([name, p]);
    const list = replies[name] ?? [];
    return (list.length > 1 ? list.shift() : list[0]) as never;
  };
  return { startItem: next('startItem'), doneItem: next('doneItem'), undoDone: next('undoDone'), giveMeMore: next('giveMeMore'), setLaneState: next('setLaneState') };
}

function Harness({ api, rows, nowMs, mode, timers, up = true }: { api: KdsApi; rows: KdsRow[]; nowMs: number; mode: CompletionMode; timers: FakeTimers; up?: boolean }) {
  const [load, setLoad] = useState<LoadNotice | null>(null);
  const actions = useKdsActions(api, timers, (r) => {
    setLoad(loadNotice(r));
    timers.setTimeout(() => setLoad(null), LOAD_NOTICE_MS);
  });
  return (
    <StationView
      view={view(rows)}
      nowMs={nowMs}
      utcOffsetMs={0}
      up={up}
      banner={load === null ? undefined : <div className="kbn c-info">{load.text}</div>}
      {...(load === null ? {} : { highlight: load.ids })}
      actionsFor={(r) => <RowActions row={r} mode={mode} nowMs={nowMs} clock={() => nowMs} up={up} state={actions.stateOf(r.order_item_id)} onTap={(a, c, f) => void actions.tap(r, a, c, f)} onDismiss={() => actions.dismiss(r.order_item_id)} />}
      messageFor={(r) => <InlineError msg={actions.stateOf(r.order_item_id).msg} />}
      nextFooter={<GiveMeMore api={api} stationId="ST" up={up} timers={timers} />}
    />
  );
}

let m: Mounted;
afterEach(() => m?.unmount());
const card = (id: string) => m.container.querySelector(`[data-id="${id}"]`)!;
const apiErr = (code: string, details: Record<string, unknown> = {}, status = 409): HubResult<never> => ({ ok: false, error: { kind: 'api', status, code, details } });

describe('[03b §3.2] KDS taps', () => {
  it('[03b §3.2] Start / Done one tap; Undo 30 s (UNDO_DONE_MS) then gone', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ startItem: [{ ok: true, data: { started: ['A'] } }], doneItem: [{ ok: true, data: { done: ['A'] } }], undoDone: [{ ok: true, data: { undone: ['A'], ready_undone: [] } }] }, calls);
    m = mount();
    const show = (r: KdsRow, nowMs: number) => m.render(<Harness api={api} rows={[r]} nowMs={nowMs} mode="two_tap" timers={timers} />);
    show(row('A'), 1_000);
    m.click(m.button('Start', card('A')));
    expect(card('A').querySelector('.btn--start')?.classList.contains('busy')).toBe(true);
    await flush();
    expect(calls).toEqual([['startItem', { order_item_id: 'A' }]]);
    show(row('A', { stage: 'cooking', started_at: 1_000 }), 400_000);
    m.click(m.button('Done', card('A')));
    await flush();
    expect(calls[1]).toEqual(['doneItem', { order_item_id: 'A' }]);
    // the ItemDone frame: the row stays greyed in place with Undo and its countdown from the hub's done_at
    show(row('A', { stage: 'done', started_at: 1_000, done_at: 400_000 }), 406_000);
    expect(card('A').classList.contains('s-done')).toBe(true);
    expect(card('A').querySelector('.btn--undo')?.textContent).toBe('Undo 0:24');
    m.click(m.button('Undo', card('A')));
    await flush();
    expect(calls[2]).toEqual(['undoDone', { order_item_id: 'A' }]);
    show(row('A', { stage: 'done', started_at: 1_000, done_at: 400_000 }), 430_000);
    expect(card('A').querySelector('.kl__acts .btn')).toBeNull();
  });

  it('[03b §3.2] 422 ITEM_DONE_CONFIRM_REQUIRED → inline "Done early?" → DoneItem { confirm: true }', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ doneItem: [apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 120_000, cook_ms: 360_000 }, 422), { ok: true, data: { done: ['A'] } }] }, calls);
    m = mount();
    m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 })]} nowMs={120_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Done', card('A')));
    await flush();
    const confirm = card('A').querySelector('.btn--confirm');
    // ⚠️ 03b v1.0.26 KQ2-3 (QA2 D2-28): one line "Done already? Tap again" + the time run "2:00 / 6:00" (was "… 2:00 of 6:00 — tap again")
    expect(confirm?.textContent).toBe('Done already? Tap again2:00 / 6:00');
    expect(m.container.querySelector('[role="dialog"]')).toBeNull();
    m.click(confirm);
    await flush();
    expect(calls).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A', confirm: true }],
    ]);
    // untouched, the confirm goes back after a few seconds
    m.unmount();
    const api2 = fakeApi({ doneItem: [apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 1_000, cook_ms: 360_000 }, 422)] }, []);
    m = mount();
    m.render(<Harness api={api2} rows={[row('B', { stage: 'cooking', started_at: 0 })]} nowMs={1_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Done', card('B')));
    await flush();
    expect(card('B').querySelector('.btn--confirm')).not.toBeNull();
    timers.advance(CONFIRM_MS);
    await flush();
    expect(card('B').querySelector('.btn--confirm')).toBeNull();
    expect(card('B').querySelector('.btn--done')).not.toBeNull();
  });

  it('[03b v1.0.26 KQ2-3] (D2-28) the early-Done confirm is Done\'s own button (same element, same box classes), one non-wrapping line and a small time run; the first tap on it confirms', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ doneItem: [apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 46_000, cook_ms: 1_500_000 }, 422), { ok: true, data: { done: ['A'] } }] }, calls);
    m = mount();
    m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 })]} nowMs={46_000} mode="two_tap" timers={timers} />);
    const done = card('A').querySelector<HTMLButtonElement>('.kl__acts .btn--done')!;
    const boxClasses = (b: Element) => [...b.classList].filter((c) => c !== 'btn--confirm');
    const before = boxClasses(done);
    m.click(done);
    await flush();
    const confirm = card('A').querySelector<HTMLButtonElement>('.btn--confirm')!;
    expect(confirm, 'the same DOM button: no remount, the second tap lands on the same pixels').toBe(done);
    expect(boxClasses(confirm)).toEqual(before);
    expect(card('A').querySelectorAll('.kl__acts .btn')).toHaveLength(1);
    expect(confirm.querySelector('.btn__ask')?.textContent).toBe('Done already? Tap again');
    expect(confirm.querySelector('.btn__time')?.textContent).toBe('0:46 / 25:00');
    // the very first physical tap after the confirm shows: pointerdown + pointerup, no click
    act(() => {
      confirm.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      confirm.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    await flush();
    expect(calls).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A', confirm: true }],
    ]);
  });

  // ⚠️ 03b v1.0.21 §3.2 (owner 2026-11-28 QA-R3, UX), test 143: a second Done tap within 3 s always counts — also while
  // the first tap's answer is on its way: the refused "Done already?" is confirmed at once, never asked
  it('[03b #143] a second Done tap within 3 s, while the first is in flight, is the confirm; one after 3 s is not', async () => {
    for (const [gap, counted] of [[1_000, true], [4_000, false]] as const) {
      const calls: Calls = [];
      const timers = fakeTimers();
      let answer: (v: HubResult<unknown>) => void = () => {};
      const replies: Array<HubResult<unknown> | null> = [null, { ok: true, data: { done: ['A'] } }];
      const api = {
        ...fakeApi({}, calls),
        doneItem: async (p: unknown) => {
          calls.push(['doneItem', p]);
          const r = replies.shift();
          return (r ?? (await new Promise<HubResult<unknown>>((resolve) => (answer = resolve)))) as never;
        },
      } as KdsApi;
      m = mount();
      m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 })]} nowMs={120_000} mode="two_tap" timers={timers} />);
      m.click(m.button('Done', card('A')));
      await flush();
      timers.advance(gap);
      const done = card('A').querySelector<HTMLButtonElement>('.btn--done')!;
      expect(done.disabled).toBe(false);
      m.click(done);
      await act(async () => answer(apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 120_000, cook_ms: 360_000 }, 422)));
      await flush();
      if (counted) {
        expect(calls).toEqual([
          ['doneItem', { order_item_id: 'A' }],
          ['doneItem', { order_item_id: 'A', confirm: true }],
        ]);
        expect(card('A').querySelector('.btn--confirm')).toBeNull();
      } else {
        expect(calls).toEqual([['doneItem', { order_item_id: 'A' }]]);
        expect(card('A').querySelector('.btn--confirm')).not.toBeNull();
      }
      m.unmount();
    }
  });

  // ⚠️ 03b v1.0.22 §3.2 P4-2 (owner 2026-11-29 QA-R4, UX): a quick second physical tap counts — the buttons act on
  // pointerup (no click delay), the confirm has no debounce, a click after the pointerup does not act twice
  it('[03b v1.0.22 P4-2] two quick physical taps: pointerup acts, the second confirms; the trailing clicks send nothing more', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ doneItem: [apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 120_000, cook_ms: 360_000 }, 422), { ok: true, data: { done: ['A'] } }] }, calls);
    m = mount();
    m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 })]} nowMs={120_000} mode="two_tap" timers={timers} />);
    const tapUp = (el: Element | null, click: boolean) =>
      act(() => {
        el!.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
        if (click) el!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      });
    tapUp(card('A').querySelector('.btn--done'), true);
    await flush();
    timers.advance(300);
    // a touch screen's quick second tap may bring no click at all (the browser's double-tap gesture eats it)
    tapUp(card('A').querySelector('.btn--confirm, .btn--done'), false);
    await flush();
    expect(calls).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A', confirm: true }],
    ]);
  });

  // ⚠️ 03b v1.0.33 KQ18-6 (QA18-6, lead 10 Dec): the orange "Tap again" on screen when the finger goes down is the confirm,
  // even if its 5 s line runs out before the finger lifts (QA18: a second tap ~6 s later "did nothing" while it showed)
  it('[03b v1.0.33 KQ18-6] QA18-6: a press on the shown "Tap again" confirms even when its line (CONFIRM_MS) ends before the finger lifts', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ doneItem: [apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 8_000, cook_ms: 1_200_000 }, 422), { ok: true, data: { done: ['A'] } }] }, calls);
    m = mount();
    m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 })]} nowMs={8_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Done', card('A')));
    await flush();
    const btn = card('A').querySelector('.btn--confirm')!;
    expect(btn).not.toBeNull();
    timers.advance(CONFIRM_MS - 100);
    act(() => {
      btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    });
    // the line's CONFIRM_MS (⚠️ v1.0.48 KQ28-4: 30 s) run out while the finger is down: the button goes back to Done (the same element)
    timers.advance(200);
    await flush();
    expect(card('A').querySelector('.btn--confirm')).toBeNull();
    act(() => {
      btn.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    });
    await flush();
    expect(calls).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A', confirm: true }],
    ]);
  });

  it('[03b v1.0.22 P4-2] the load notice shows only when another card changed: a grouped row naming its own parts shows none', async () => {
    const timers = fakeTimers();
    const api = fakeApi({ doneItem: [{ ok: true, data: { done: ['A1', 'A2'] } }] }, []);
    const parts = [row('A1', { stage: 'cooking', started_at: 0 }), row('A2', { stage: 'cooking', started_at: 0 })];
    m = mount();
    m.render(<Harness api={api} rows={[{ ...parts[0]!, parts }]} nowMs={300_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Done', card('A1')));
    await flush();
    expect(m.container.querySelector('.kbn')).toBeNull();
  });

  // ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): ~~"Tap Start first" inline and a hot Start~~ — "Not started yet · Start and mark done /
  // Cancel"; Cancel leaves the row as it was (nothing sent, no line), Start and mark done sends Start then Done (confirm)
  it('[03b v1.0.43 KQ25-7] two_tap Done before Start → "Not started yet · Start and mark done / Cancel"', async () => {
    const calls: Calls = [];
    const api = fakeApi({ doneItem: [apiErr('ITEM_WRONG_STAGE', { stage: 'added', fired: true }), apiErr('ITEM_WRONG_STAGE', { stage: 'added', fired: true }), { ok: true, data: { done: ['A'] } }], startItem: [{ ok: true, data: { started: ['A'] } }] }, calls);
    m = mount();
    // the screen thought the station was single-tap (mode not loaded right): Done on an added line
    m.render(<Harness api={api} rows={[row('A')]} nowMs={1_000} mode="single_tap" timers={fakeTimers()} />);
    m.click(m.button('Done', card('A')));
    await flush();
    const dlg = () => document.querySelector('.dlg.pass-confirm');
    expect(dlg()?.querySelector('h2')?.textContent).toBe('Not started yet');
    expect(dlg()?.querySelector('[data-confirm="ok"]')?.textContent).toBe('Start and mark done');
    expect(card('A').querySelector('.kl__msg')).toBeNull();
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="cancel"]')!);
    await flush();
    expect(dlg()).toBeNull();
    expect(card('A').querySelector('.kl__msg')).toBeNull();
    expect(calls.map((c) => c[0])).toEqual(['doneItem']);
    m.click(m.button('Done', card('A')));
    await flush();
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="ok"]')!);
    await flush();
    expect(dlg()).toBeNull();
    expect(calls).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A' }],
      ['startItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A', confirm: true }],
    ]);
  });

  it('[03b #72] 409 ITEM_WRONG_STAGE { stage: "done" } (the loser) shows no error', async () => {
    const api = fakeApi({ doneItem: [apiErr('ITEM_WRONG_STAGE', { stage: 'done' })], startItem: [apiErr('ITEM_WRONG_STAGE', { stage: 'cooking' })] }, []);
    m = mount();
    m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 }), row('B')]} nowMs={300_000} mode="two_tap" timers={fakeTimers()} />);
    m.click(m.button('Done', card('A')));
    m.click(m.button('Start', card('B')));
    await flush();
    expect(m.container.querySelectorAll('.kl__msg')).toHaveLength(0);
    // other refusals do show their line on the row
    m.unmount();
    const api2 = fakeApi({ doneItem: [apiErr('ITEM_WRONG_STAGE', { stage: 'out_of_engine' })] }, []);
    m = mount();
    m.render(<Harness api={api2} rows={[row('C', { stage: 'cooking', started_at: 0 })]} nowMs={300_000} mode="two_tap" timers={fakeTimers()} />);
    m.click(m.button('Done', card('C')));
    await flush();
    expect(card('C').querySelector('.kl__msg')?.textContent).toBe('This order is no longer in the kitchen');
  });

  it('[03b §3.2] batch rows of one load_id highlight together; Start / Done act on the load', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ startItem: [{ ok: true, data: { started: ['A', 'B', 'C'] } }], doneItem: [{ ok: true, data: { done: ['A', 'B', 'C'] } }] }, calls);
    m = mount();
    const rows = [row('A'), row('B'), row('C'), row('D')];
    m.render(<Harness api={api} rows={rows} nowMs={1_000} mode="two_tap" timers={timers} />);
    // before a tap: no grouping
    expect(m.container.querySelectorAll('.s-hl')).toHaveLength(0);
    m.click(m.button('Start', card('B')));
    await flush();
    expect(calls).toEqual([['startItem', { order_item_id: 'B' }]]); // one command; the hub acts on the load
    expect([...m.container.querySelectorAll('.s-hl')].map((e) => e.getAttribute('data-id'))).toEqual(['A', 'B', 'C']);
    expect(m.container.querySelector('.kbn')?.textContent).toBe('One tap started the whole load (3 lines)');
    timers.advance(LOAD_NOTICE_MS);
    await flush();
    expect(m.container.querySelectorAll('.s-hl')).toHaveLength(0);
    expect(m.container.querySelector('.kbn')).toBeNull();
    m.render(<Harness api={api} rows={rows.map((r) => ({ ...r, stage: 'cooking', started_at: 0 }))} nowMs={300_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Done', card('A')));
    await flush();
    expect(m.container.querySelector('.kbn')?.textContent).toBe('One tap finished the whole load — Undo on any line undoes all');
  });

  it('[03b §3.2] a double tap sends one command (Start, Done, Undo, Give me more), whatever the render timing', async () => {
    const calls: Calls = [];
    const gate: Array<() => void> = [];
    const slow = <T,>(data: T) => () => new Promise<HubResult<T>>((r) => gate.push(() => r({ ok: true, data })));
    const next = (name: keyof KdsApi, reply: () => Promise<HubResult<unknown>>) => async (p: unknown) => {
      calls.push([name, p]);
      return reply() as never;
    };
    const api: KdsApi = {
      startItem: next('startItem', slow({ started: ['A'] })),
      doneItem: next('doneItem', slow({ done: ['B'] })),
      undoDone: next('undoDone', slow({ undone: ['C'], ready_undone: [] })),
      giveMeMore: next('giveMeMore', slow({ pulled: ['X'] })),
      setLaneState: next('setLaneState', slow({ lanes_on: 1, lane_count: 1, capacity: 1 })),
    };
    m = mount();
    m.render(
      <Harness api={api} rows={[row('A'), row('B', { stage: 'cooking', started_at: 0 }), row('C', { stage: 'done', started_at: 0, done_at: 290_000 })]} nowMs={300_000} mode="two_tap" timers={fakeTimers()} />,
    );
    const twice = (el: HTMLElement) => {
      // two clicks in one tick: the second lands before React re-renders the disabled button
      act(() => {
        el.click();
        el.click();
      });
    };
    twice(m.button('Start', card('A')));
    twice(m.button('Done', card('B')));
    twice(m.button('Undo', card('C')));
    twice(m.button('Give me more'));
    await flush();
    expect(calls.map(([name]) => name)).toEqual(['startItem', 'doneItem', 'undoDone', 'giveMeMore']);
    for (const g of gate.splice(0)) g();
    await flush();
    // after the reply, a new tap goes out again
    m.click(m.button('Give me more'));
    await flush();
    expect(calls.filter(([name]) => name === 'giveMeMore')).toHaveLength(2);
  });

  it('[03b §3.2 D32] a re-tap after a lost reply sends the same command_id (the hub replays, no second pull / start)', async () => {
    const bodies: Array<{ command_type: string; command_id: string }> = [];
    let lose = true;
    const fetch = async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(init!.body as string) as { command_type: string; command_id: string });
      if (lose) throw new TypeError('down');
      return new Response(JSON.stringify({ data: { command_id: 'x', event_ids: [], result: { pulled: ['X'], started: ['A'], done: ['B'], undone: ['C'], ready_undone: [] } } }), { status: 200 });
    };
    let n = 0;
    const api = createKdsApi({ fetch, meta: { tenantId: 'T', branchId: 'B', branchName: '', hubNowMs: 0, utcOffsetMs: 0 }, deviceId: 'D', deviceToken: 'DEV', sessionToken: 'SS', nowMs: () => 0, newCommandId: () => `ID${++n}` });
    m = mount();
    m.render(
      <Harness api={api} rows={[row('A'), row('B', { stage: 'cooking', started_at: 0 }), row('C', { stage: 'done', started_at: 0, done_at: 290_000 })]} nowMs={300_000} mode="two_tap" timers={fakeTimers()} />,
    );
    const tapAll = async () => {
      for (const [label, id] of [['Start', 'A'], ['Done', 'B'], ['Undo', 'C']] as const) {
        m.click(m.button(label, card(id)));
        await flush();
      }
      m.click(m.button('Give me more'));
      await flush();
    };
    // ⚠️ 03b v1.0.28 KQ13-4 (QA13-4): every reply lost → Start / Done / Undo asked again once (same id), then "Not saved ·
    // try again" (was: nothing shown)
    await tapAll();
    expect([...m.container.querySelectorAll('.kl__msg')].map((x) => x.textContent)).toEqual(['Not saved · try again', 'Not saved · try again', 'Not saved · try again']);
    lose = false;
    await tapAll(); // the cook taps again: the same ids, the hub replays
    const byType = (type: string) => bodies.filter((b) => b.command_type === type).map((b) => b.command_id);
    for (const type of ['StartItem', 'DoneItem', 'UndoDone', 'GiveMeMore']) {
      const sent = byType(type);
      expect(sent, type).toHaveLength(type === 'GiveMeMore' ? 2 : 3);
      expect(new Set(sent).size, type).toBe(1);
    }
    await tapAll(); // answered: the next intent gets a new id
    expect(new Set(byType('GiveMeMore')).size).toBe(2);
  });

  it('[03b v1.0.28 KQ13-4, QA13-4] a Start the hub never answers never spins: after the answer window it is asked again with the same id; still none → "Not saved · try again", the button live again; the hanging fetch is aborted', async () => {
    const bodies: Array<{ command_id: string }> = [];
    const aborted: boolean[] = [];
    const fetch = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        bodies.push(JSON.parse(init!.body as string) as { command_id: string });
        init!.signal?.addEventListener('abort', () => {
          aborted.push(true);
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const api = createKdsApi({ fetch, meta: { tenantId: 'T', branchId: 'B', branchName: '', hubNowMs: 0, utcOffsetMs: 0 }, deviceId: 'D', deviceToken: 'DEV', sessionToken: 'SS', nowMs: () => 0, answerMs: 20 });
    m = mount();
    m.render(<Harness api={api} rows={[row('A')]} nowMs={300_000} mode="two_tap" timers={fakeTimers()} />);
    m.click(m.button('Start', card('A')));
    await new Promise((r) => setTimeout(r, 80));
    await flush();
    expect(card('A').textContent).toContain('Not saved · try again');
    expect(bodies).toHaveLength(2);
    expect(bodies[0]!.command_id).toBe(bodies[1]!.command_id);
    expect(aborted).toEqual([true, true]);
    expect(m.button('Start', card('A')).hasAttribute('disabled')).toBe(false);
  });

  it('[03b §3.2] Give me more → pulled null → "Nothing to pull"', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ giveMeMore: [{ ok: true, data: { pulled: null } }, { ok: true, data: { pulled: ['X'] } }] }, calls);
    m = mount();
    m.render(<Harness api={api} rows={[]} nowMs={1_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Give me more'));
    await flush();
    expect(calls).toEqual([['giveMeMore', { station_id: 'ST' }]]);
    expect(m.container.querySelector('.kmore .kl__msg')?.textContent).toBe('Nothing to pull right now');
    timers.advance(5_000);
    await flush();
    expect(m.container.querySelector('.kmore .kl__msg')).toBeNull();
    m.click(m.button('Give me more'));
    await flush();
    expect(m.container.querySelector('.kmore .kl__msg')).toBeNull();
    // socket down: disabled
    m.render(<Harness api={api} rows={[]} nowMs={1_000} mode="two_tap" timers={timers} up={false} />);
    expect((m.button('Give me more') as HTMLButtonElement).disabled).toBe(true);
  });

  // ⚠️ 03b v1.0.27 KQ12-2 (QA12-18): "Done already? Tap again" stays at least 3 s after it appears — a re-render, a
  // frame for the row, another row's tap, a lost reply elsewhere or an earlier line's timer on the same row never clears
  // it sooner; it goes at MESSAGE_MS after it appeared
  it('[03b v1.0.27 KQ12-2] the early-Done confirm stays at least 3 s: frames, ticks and other rows\' taps for 2.9 s leave it shown; it goes at CONFIRM_MS', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const askA = apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 60_000, cook_ms: 360_000 }, 422);
    // A: first a refused Done with its own line (its 5 s timer starts), then the confirm; B: a confirm, a lost reply, a line
    const replies: Record<string, Array<HubResult<unknown>>> = {
      A: [apiErr('INTERNAL_ERROR', {}, 500), askA],
      // ⚠️ 03b v1.0.28 KQ13-4: a lost reply is asked again once (same id) — both lost
      B: [apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 1_000, cook_ms: 360_000 }, 422), { ok: false, error: { kind: 'network' } }, { ok: false, error: { kind: 'network' } }, apiErr('PERMISSION_DENIED', {}, 403)],
    };
    const api = {
      ...fakeApi({ startItem: [{ ok: true, data: { started: ['C'] } }] }, calls),
      doneItem: async (p: { order_item_id: string }) => {
        calls.push(['doneItem', p]);
        return replies[p.order_item_id]!.shift()! as never;
      },
    } as KdsApi;
    m = mount();
    const rows = (prio: boolean) => [
      row('A', { stage: 'cooking', started_at: 0, ...(prio ? { priority: { since_ms: 0, minutes_late: 1 } } : {}) }),
      row('B', { stage: 'cooking', started_at: 0 }),
      row('C'),
    ];
    const show = (nowMs: number, prio = false) => m.render(<Harness api={api} rows={rows(prio)} nowMs={nowMs} mode="two_tap" timers={timers} />);
    const step = async (ms: number) => {
      await act(async () => timers.advance(ms));
      await flush();
    };
    show(60_000);
    m.click(m.button('Done', card('A')));
    await flush();
    expect(card('A').querySelector('.kl__msg')).not.toBeNull(); // the earlier line, its own MESSAGE_MS timer running
    await step(2_000);
    m.click(m.button('Done', card('A')));
    await flush();
    const confirm = () => card('A').querySelector('.btn--confirm');
    expect(confirm()).not.toBeNull(); // appears at t = 2 000
    // 2.9 s of a busy screen: display ticks, frames for the row (new row objects, a priority chip), other rows' taps
    show(61_000);
    await step(400);
    m.click(m.button('Done', card('B'))); // B asks too
    await flush();
    show(62_000, true);
    await step(400);
    m.click(card('B').querySelector('.btn--confirm')); // B's confirm: lost reply
    await flush();
    await step(400);
    m.click(m.button('Start', card('C')));
    await flush();
    show(63_000, true);
    await step(400);
    m.click(m.button('Done', card('B'))); // B: a refused Done with a line
    await flush();
    await step(400);
    show(64_000);
    await step(400); // t = 4 400
    expect(confirm()).not.toBeNull();
    await step(500); // t = 4 900: 2.9 s after it appeared
    show(64_900);
    expect(confirm()).not.toBeNull();
    expect(confirm()?.textContent).toBe('Done already? Tap again1:00 / 6:00');
    await step(200); // t = 5 100: past the earlier line's own timer (due at 5 000)
    expect(confirm()).not.toBeNull();
    expect(calls.filter(([, p]) => (p as { order_item_id?: string }).order_item_id === 'A')).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A' }],
    ]);
    await step(CONFIRM_MS - 3_100 - 100); // ⚠️ v1.0.48 KQ28-4: < CONFIRM_MS (30 s) after it appeared at t = 2 000
    expect(confirm()).not.toBeNull();
    await step(100); // CONFIRM_MS after it appeared
    expect(confirm()).toBeNull();
    expect(card('A').querySelector('.btn--done')).not.toBeNull();
  });
});

// ⚠️ 03b v1.0.42 KQ24-7 (QA24-7): Token 3's White Karahi, past the early window — the first Done tap was Done at once;
// the habitual second tap 1.5 s later landed on Undo and undid it (twice). One rule (tap-rule.ts): the Undo in Done's
// place is shown disabled and ignores taps for UNDO_GUARD_MS (2.5 s) after the Done; the ask expires at CONFIRM_MS.
describe('[03b v1.0.42 KQ24-7] the KDS tap rule', () => {
  it('QA24-7: a tap on Undo 1.5 s after the Done does nothing and the Undo shows disabled; at 2.5 s it is live and undoes', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ undoDone: [{ ok: true, data: { undone: ['A'], ready_undone: [] } }] }, calls);
    m = mount();
    const show = (nowMs: number) => m.render(<Harness api={api} rows={[row('A', { stage: 'done', started_at: 0, done_at: 400_000 })]} nowMs={nowMs} mode="two_tap" timers={timers} />);
    show(400_000 + 1_500);
    const undo = () => card('A').querySelector<HTMLButtonElement>('.btn--undo')!;
    expect(undo().disabled).toBe(true); // shown inert = ignored
    m.click(undo());
    await flush();
    expect(calls).toEqual([]);
    show(400_000 + UNDO_GUARD_MS - 1);
    expect(undo().disabled).toBe(true);
    show(400_000 + UNDO_GUARD_MS);
    expect(undo().disabled).toBe(false); // shown live = acts
    m.click(undo());
    await flush();
    expect(calls).toEqual([['undoDone', { order_item_id: 'A' }]]);
  });

  // ⚠️ 03b v1.0.48 KQ28-4 (QA27 #27): "needs a fast second tap, and a slow one does nothing" — a tap 20 s later confirms
  it('[03b v1.0.48 KQ28-4] a slow second tap (20 s after the ask) is its confirm', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const api = fakeApi({ doneItem: [apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 60_000, cook_ms: 360_000 }, 422), { ok: true, data: { done: ['A'] } }] }, calls);
    m = mount();
    m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 })]} nowMs={60_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Done', card('A')));
    await flush();
    await act(async () => timers.advance(20_000));
    const confirm = card('A').querySelector('.btn--confirm');
    expect(confirm, 'the ask still shows 20 s later').not.toBeNull();
    m.click(confirm);
    await flush();
    expect(calls).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A', confirm: true }],
    ]);
  });

  it('the "Done already?" ask goes at CONFIRM_MS (⚠️ 03b v1.0.48 KQ28-4: 30 s); a Done after it is a new Done (no confirm)', async () => {
    const calls: Calls = [];
    const timers = fakeTimers();
    const ask = apiErr('ITEM_DONE_CONFIRM_REQUIRED', { elapsed_ms: 60_000, cook_ms: 360_000 }, 422);
    const api = fakeApi({ doneItem: [ask, ask, ask] }, calls);
    m = mount();
    m.render(<Harness api={api} rows={[row('A', { stage: 'cooking', started_at: 0 })]} nowMs={60_000} mode="two_tap" timers={timers} />);
    m.click(m.button('Done', card('A')));
    await flush();
    expect(card('A').querySelector('.btn--confirm')).not.toBeNull();
    await act(async () => timers.advance(CONFIRM_MS - 1));
    expect(card('A').querySelector('.btn--confirm')).not.toBeNull();
    await act(async () => timers.advance(1));
    expect(card('A').querySelector('.btn--confirm')).toBeNull();
    m.click(m.button('Done', card('A')));
    await flush();
    expect(calls).toEqual([
      ['doneItem', { order_item_id: 'A' }],
      ['doneItem', { order_item_id: 'A' }],
    ]);
  });
});
