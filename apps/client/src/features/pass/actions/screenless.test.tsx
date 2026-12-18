import { UNDO_DONE_MS } from '@pos/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HubResult } from '../../../api/hub-admin';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { ShellContext, type Shell } from '../../staff/shell/hooks';
import { createLiveBus } from '../../staff/shell/live';
import type { PointLine, PointStation, PointViewBody } from '../contracts';
import { passLiveOf } from '../live';
import { pageBuzz } from '../buzz';
import type { WsServerMessage } from '@pos/events';
import { PassScreen, staffKdsApi } from '../PassScreen';
import type { CardMessage } from './ready';
import { ScreenlessActions } from './ScreenlessActions';
import { CONFIRM_MS, UNDO_GUARD_MS } from '../../kds/actions/tap-rule';

// 03b v1.0.8 §3.2, §3.4 (Q-45; P3, frame 03b-C10–C13 / B13 PassCards): a station without a kitchen screen
// (`stations[].screenless`, HK2) is run from the Pass: Start / Done on its waiting lines, Done on its cooking lines,
// Undo for 30 s after this tablet's Done. The Pass does not know whether a line fired: Start on an unfired line →
// 409 ITEM_WRONG_STAGE { stage: 'added' } → "Not due yet" (brief Q-12). Lines of stations with a screen get nothing.

function line(id: string, station_id: string, stage: PointLine['stage']): PointLine {
  return {
    order_item_id: id,
    order_id: 'O1',
    station_id,
    point_id: 'PT',
    identifier: { kind: 'table', label: 'T3' },
    order_type: 'dine_in',
    item_name: id,
    units: 1,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 1,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
    stage,
    handed_over: false,
  };
}
const st = (station_id: string, screenless?: boolean): PointStation => ({
  station_id,
  name: station_id,
  lanes: { lanes_on: 1, lane_count: 1 },
  dark: false,
  ...(screenless === undefined ? {} : { screenless }),
});

function shellWith(view: PointViewBody, answers: Record<string, Array<HubResult<unknown>>>) {
  const live = createLiveBus();
  const sent: Array<{ type: string; payload: unknown; commandId?: string }> = [];
  let now = 1_000_000;
  const shell = {
    live,
    clock: { nowMs: () => now, utcOffsetMs: 0 },
    api: {
      roster: () => new Promise(() => undefined),
      command: (type: string, payload: unknown, opts: { commandId?: string } = {}) => {
        sent.push({ type, payload, ...(opts.commandId === undefined ? {} : { commandId: opts.commandId }) });
        return Promise.resolve(answers[type]?.shift() ?? { ok: false, error: { kind: 'network' } });
      },
      query: () => Promise.resolve({ ok: false, error: { kind: 'network' } }),
    },
    permissions: { allowed: (p: string) => p === 'run-pass' },
    toasts: { show: () => undefined },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Asif' },
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
  } as unknown as Shell;
  // the page creates its Pass live before the socket's first catch-up (W0.6, IR-17b)
  passLiveOf(shell);
  live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: view } });
  return { shell, live, sent, at: (ms: number) => (now = ms) };
}
const wrongStage = (stage: string): HubResult<never> => ({ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { stage } } });

let m: Mounted;
afterEach(() => m?.unmount());

function show(s: ReturnType<typeof shellWith>) {
  m = mount();
  m.render(
    <ShellContext.Provider value={s.shell}>
      <PassScreen />
    </ShellContext.Provider>,
  );
}
/** the same screen drawn again (its state kept): what a render at the new clock shows */
function redraw(s: ReturnType<typeof shellWith>) {
  m.render(
    <ShellContext.Provider value={s.shell}>
      <PassScreen />
    </ShellContext.Provider>,
  );
}
/**
 * ⚠️ 03b v1.0.45 KR3-1: the card offers Done only on a cooking row, so "Done on a line not started" (KQ25-7) is the row's
 * own Done pill met by a line that is back to waiting (a stale row: the KDS undid its Start between the draw and the tap).
 * The row's action component is drawn alone with its Done pill, as the card drew it.
 */
function showDone(s: ReturnType<typeof shellWith>, l: PointLine): { messages: Array<CardMessage | null>; draw: (next: PointLine) => void } {
  const messages: Array<CardMessage | null> = [];
  const doneAt = new Map<string, number>();
  const api = staffKdsApi(s.shell.api);
  m = mount();
  const draw = (next: PointLine) =>
    m.render(
      <ShellContext.Provider value={s.shell}>
        <div className="pl" data-id={next.order_item_id}>
          <ScreenlessActions line={next} api={api} up nowMs={s.shell.clock.nowMs()} clock={() => s.shell.clock.nowMs()} doneAt={doneAt} onMessage={(x) => messages.push(x)} utcOffsetMs={0} show="done" />
        </div>
      </ShellContext.Provider>,
    );
  draw(l);
  return { messages, draw };
}
const salad = () => m.container.querySelector('.pl[data-id="SALAD"]')!;
const actsOf = (id: string) => [...(m.container.querySelector(`.pl[data-id="${id}"] .pl__ia`)?.querySelectorAll('button') ?? [])].map((b) => b.querySelector('.sr')?.textContent ?? b.textContent); // v1.0.17: icon buttons, their words for screen readers

describe('[03b Q-45] screenless lines on the Pass', () => {
  // ⚠️ 03b v1.0.32 KQ17-2 (QA17-3, lead ruling 9 Dec): Done on a line whose ticket is not on paper at a printing station
  // asks "Not printed yet · the cook may not know about this · Mark done anyway?" — Cancel (the default) sends nothing
  it('[03b v1.0.32 KQ17-2] QA17-3: Done on a not-printed line of a printing station asks first; Cancel sends nothing; "Mark done anyway" sends DoneItem; a printed line never asks', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('BBQ', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: null, lines: [line('TIKKA', 'BBQ', 'cooking'), line('SEEKH', 'BBQ', 'cooking')] }],
    };
    const s = shellWith(view, { DoneItem: [{ ok: true, data: { done: ['TIKKA'] } }, { ok: true, data: { done: ['SEEKH'] } }] });
    s.live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: view, kds_printed: { order_item_ids: ['SEEKH'], printing: ['BBQ'], printer_only: ['BBQ'] } } });
    show(s);
    const tikka = () => m.container.querySelector('.pl[data-id="TIKKA"]')!;
    m.click(m.button('Done', tikka()));
    await flush();
    const dlg = () => document.querySelector('.dlg.pass-confirm');
    expect(dlg()?.textContent).toContain('Not printed yet');
    expect(dlg()?.textContent).toContain('The cook may not know about this. Mark done anyway?');
    expect(document.activeElement?.getAttribute('data-confirm')).toBe('cancel'); // Cancel is the default
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="cancel"]')!);
    await flush();
    expect(dlg()).toBeNull();
    expect(s.sent).toEqual([]);
    m.click(m.button('Done', tikka()));
    await flush();
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="ok"]')!);
    await flush();
    expect(s.sent.map((c) => [c.type, c.payload])).toEqual([['DoneItem', { order_item_id: 'TIKKA' }]]);
    // its ticket printed: Done at once
    m.click(m.button('Done', m.container.querySelector('.pl[data-id="SEEKH"]')!));
    await flush();
    expect(dlg()).toBeNull();
    expect(s.sent.map((c) => [c.type, c.payload])).toEqual([['DoneItem', { order_item_id: 'TIKKA' }], ['DoneItem', { order_item_id: 'SEEKH' }]]);
  });

  // ⚠️ 03b v1.0.33 KQ18-4 (QA18-4, lead 10 Dec): T6's 2 × Paye at the Handi (printer only, not fired, "Prints when
  // started") — Done never offers "Not printed yet · Mark done anyway?" (then refused "Tap Start first"); Start / Done
  // answered "not fired" become "Due 1:38 · Start now?", whose confirm sends StartItem { early: true }
  it('[03b v1.0.33 KQ18-4] QA18-4: an unfired line offers "Due 1:38 · Start now?" (never the print guard, never a refused action); Start now fires it', async () => {
    const paye = { ...line('PAYE', 'HANDI', 'added'), fired_at: null };
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('HANDI', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T6' }, placed_at: 0, ready: null, lines: [paye] }],
    };
    const due_at = Date.UTC(2026, 11, 10, 1, 38);
    const notFired = (): HubResult<never> => ({ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'PAYE', stage: 'added', fired: false, due_at } } });
    const s = shellWith(view, { DoneItem: [notFired()], StartItem: [notFired(), { ok: true, data: { started: ['PAYE'] } }] });
    s.live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: view, kds_printed: { order_item_ids: [], printing: ['HANDI'], printer_only: ['HANDI'] } } });
    show(s);
    const row = () => m.container.querySelector('.pl[data-id="PAYE"]')!;
    const dlg = () => document.querySelector('.dlg.pass-confirm');
    // ⚠️ 03b v1.0.45 KR3-1: the waiting row offers its one pill, Start, with the next-round ⏲ beside it (no Done)
    expect(actsOf('PAYE')).toEqual(['Start']);
    expect(row().querySelector('[data-mark="next_round"]')).not.toBeNull();
    // Start: the hub says not fired → "Due 1:38 · Start now?"; its confirm fires it now (early)
    m.click(m.button('Start', row()));
    await flush();
    expect(dlg()?.textContent).toContain('Due 1:38 AM · Start now?');
    expect(dlg()?.textContent).toContain('It fires now: its ticket prints and the cook starts it.');
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="ok"]')!);
    await flush();
    expect(s.sent.map((c) => [c.type, c.payload])).toEqual([
      ['StartItem', { order_item_id: 'PAYE' }],
      ['StartItem', { order_item_id: 'PAYE', early: true }],
    ]);
    expect(m.container.querySelector('.pc__msg')).toBeNull();
  });

  // ⚠️ 03b v1.0.33 KQ18-4 + v1.0.43 KQ25-7, on the row's Done pill (⚠️ v1.0.45 KR3-1: drawn for a cooking row; here the
  // line is back to waiting at the tap): an unfired line's Done never asks "Not printed yet" nor "Start now?" — "Not started
  // yet"; fired and still not started: "Not started yet" too (its Start prints its ticket), never the print guard
  it('[03b v1.0.33 KQ18-4, v1.0.43 KQ25-7] QA18-4: Done on an unfired, then fired, line not started → "Not started yet", never the print guard', async () => {
    const paye = { ...line('PAYE', 'HANDI', 'added'), fired_at: null };
    const view: PointViewBody = { point_id: 'PT', stations: [st('HANDI', true)], takeovers: [], orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T6' }, placed_at: 0, ready: null, lines: [paye] }] };
    const s = shellWith(view, {});
    s.live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: view, kds_printed: { order_item_ids: [], printing: ['HANDI'], printer_only: ['HANDI'] } } });
    const r = showDone(s, paye);
    const dlg = () => document.querySelector('.dlg.pass-confirm');
    m.click(m.button('Done'));
    await flush();
    expect(dlg()?.textContent).not.toContain('Not printed yet');
    expect(dlg()?.textContent).not.toContain('Start now?');
    expect(dlg()?.textContent).toContain('Not started yet');
    expect(r.messages.filter((x) => x !== null)).toEqual([]); // never "Tap Start first" / "Not due yet"
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="cancel"]')!);
    await flush();
    expect(dlg()).toBeNull();
    expect(s.sent).toEqual([]); // the Done asked before sending anything (doneNeedsStart)
    // fired (FireDispatched) and still not started
    s.live.frame({ type: 'event', seq: 2, event: { event_id: 'E2', event_type: 'FireDispatched', schema_version: 1, payload: { station_id: 'HANDI', order_item_ids: ['PAYE'], reason: 'pulled' } } });
    await flush();
    r.draw({ ...paye, fired_at: 1 });
    m.click(m.button('Done'));
    await flush();
    expect(dlg()?.textContent).not.toContain('Not printed yet');
    expect(dlg()?.textContent).toContain('Not started yet');
  });

  // ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): Done on a line not started — fired or not — opens "Not started yet · Start and mark
  // done / Cancel": Cancel sends nothing more and leaves no message; Start and mark done sends StartItem (early when not
  // fired) then DoneItem { confirm: true }. Never "Start now?" from a Done tap, never a silent no-op.
  it('[03b v1.0.43 KQ25-7] QA25-7: Done on a line not started asks "Not started yet · Start and mark done / Cancel"; fired and not fired', async () => {
    const fired = { ...line('DAAL', 'HANDI', 'added'), fired_at: 1 };
    const unfiredLine = { ...line('PAYE', 'HANDI', 'added'), fired_at: null };
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('HANDI', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T6' }, placed_at: 0, ready: null, lines: [fired, unfiredLine] }],
    };
    const notStarted = (id: string, f: boolean): HubResult<never> => ({ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { order_item_id: id, stage: 'added', fired: f, ...(f ? {} : { due_at: 0 }) } } });
    const s = shellWith(view, {
      DoneItem: [{ ok: true, data: { done: ['DAAL'] } }, { ok: true, data: { done: ['PAYE'] } }, notStarted('PAYE', false)],
      StartItem: [{ ok: true, data: { started: ['DAAL'] } }, { ok: true, data: { started: ['PAYE'] } }],
    });
    // printed: no print guard in the way (this test is the not-started rule)
    s.live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: view, kds_printed: { order_item_ids: ['DAAL', 'PAYE'], printing: ['HANDI'], printer_only: ['HANDI'] } } });
    // ⚠️ 03b v1.0.45 KR3-1: on the card a waiting row offers Start only; the Done pill of a row back to waiting
    show(s);
    expect(actsOf('DAAL')).toEqual(['Start']);
    m.unmount();
    const r = showDone(s, fired);
    const row = (id: string) => m.container.querySelector(`.pl[data-id="${id}"]`)!;
    const dlg = () => document.querySelector('.dlg.pass-confirm');
    const sent = () => s.sent.map((c) => [c.type, c.payload]);

    // a fired line: Done → the dialog; Cancel sends nothing more, no message
    m.click(m.button('Done', row('DAAL')));
    await flush();
    expect(dlg()?.querySelector('h2')?.textContent).toBe('Not started yet');
    expect(dlg()?.querySelector('[data-confirm="ok"]')?.textContent).toBe('Start and mark done');
    expect(dlg()?.querySelector('[data-confirm="cancel"]')?.textContent).toBe('Cancel');
    expect(dlg()?.textContent).not.toContain('Start now?');
    expect(document.activeElement?.getAttribute('data-confirm')).toBe('cancel');
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="cancel"]')!);
    await flush();
    expect(dlg()).toBeNull();
    expect(m.container.querySelector('.pc__msg')).toBeNull();
    expect(sent()).toEqual([]); // asked on the screen (doneNeedsStart): nothing sent
    // again: Start and mark done → Start, then Done with its confirm
    m.click(m.button('Done', row('DAAL')));
    await flush();
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="ok"]')!);
    await flush();
    expect(dlg()).toBeNull();
    expect(sent()).toEqual([
      ['StartItem', { order_item_id: 'DAAL' }],
      ['DoneItem', { order_item_id: 'DAAL', confirm: true }],
    ]);
    expect(m.container.querySelector('.pc__msg')).toBeNull();

    expect(r.messages.filter((x) => x !== null)).toEqual([]);
    // a line not fired yet: the same dialog (never "Due … · Start now?"); its Start is the early Start
    m.unmount();
    const r2 = showDone(s, unfiredLine);
    m.click(m.button('Done', row('PAYE')));
    await flush();
    expect(dlg()?.querySelector('h2')?.textContent).toBe('Not started yet');
    m.click(dlg()!.querySelector<HTMLButtonElement>('[data-confirm="ok"]')!);
    await flush();
    expect(sent().slice(2)).toEqual([
      ['StartItem', { order_item_id: 'PAYE', early: true }],
      ['DoneItem', { order_item_id: 'PAYE', confirm: true }],
    ]);
    expect(r2.messages.filter((x) => x !== null)).toEqual([]);
  });

  it('[03b v1.0.43 KQ25-7] one rule: the screen asks exactly when the hub would refuse the Done as not started (doneNeedsStart = DoneItem §3.2)', async () => {
    const { doneNeedsStart } = await import('../../kds/actions/actions');
    const l = (o: Partial<{ stage: string; from_stock: boolean; fired_at: number | null }>) => ({ stage: 'added', from_stock: false, fired_at: 1, ...o });
    expect(doneNeedsStart(l({}), 'two_tap')).toBe(true);
    expect(doneNeedsStart(l({}), null)).toBe(true);
    expect(doneNeedsStart(l({ fired_at: null }), 'auto_done')).toBe(true); // not fired: refused at any station
    expect(doneNeedsStart(l({ from_stock: true }), 'two_tap')).toBe(false); // fired from stock: Done is allowed
    expect(doneNeedsStart(l({ from_stock: true, fired_at: null }), 'two_tap')).toBe(true);
    expect(doneNeedsStart(l({}), 'auto_done')).toBe(false);
    expect(doneNeedsStart(l({ stage: 'cooking' }), 'two_tap')).toBe(false);
  });
  // ⚠️ 03b v1.0.43 KQ25-7: a stale screen (the hub says not started though this screen thought it cooking) gets the same
  // dialog from the hub's refusal (notStartedOf)
  it('[03b v1.0.43 KQ25-7] a Done the hub refuses as not started (a stale screen) opens the same dialog, never a silent no-op', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('HANDI', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T6' }, placed_at: 0, ready: null, lines: [{ ...line('DAAL', 'HANDI', 'cooking'), fired_at: 1 }] }],
    };
    const s = shellWith(view, { DoneItem: [{ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'DAAL', stage: 'added', fired: true } } }] });
    s.live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: view, kds_printed: { order_item_ids: ['DAAL'], printing: ['HANDI'], printer_only: ['HANDI'] } } });
    show(s);
    m.click(m.button('Done', m.container.querySelector('.pl[data-id="DAAL"]')!));
    await flush();
    expect(document.querySelector('.dlg.pass-confirm h2')?.textContent).toBe('Not started yet');
    expect(m.container.querySelector('.pc__msg')).toBeNull();
  });

  // ⚠️ 03b v1.0.33 KQ18-5 (QA18-5): the T6 card kept "Not due yet" from 1:28 until 1:52, after every line had printed,
  // started and been marked done. A card's error / notice clears when its lines' state changes.
  it('[03b v1.0.33 KQ18-5] QA18-5: "Not due yet" clears when the line starts elsewhere; a refusal on an unchanged line stays', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      // ⚠️ 03b v1.0.45 KR3-1: the Pass starts a dish of a station whose screen is offline (dark) — was any station
      stations: [{ ...st('KARAHI'), dark: true }],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T6' }, placed_at: 0, ready: null, lines: [line('KARAHI', 'KARAHI', 'added')] }],
    };
    const s = shellWith(view, { StartItem: [wrongStage('added'), wrongStage('added')] });
    show(s);
    const msg = () => m.container.querySelector('.pc__msg')?.textContent ?? null;
    m.click(m.button('Start', m.container.querySelector<HTMLElement>('.pl[data-id="KARAHI"]')!));
    await flush();
    expect(msg()).toBe('Not due yet');
    // an unrelated frame (no change to the card's lines) keeps it
    s.live.frame({ type: 'event', seq: 2, event: { event_id: 'E2', event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id: 'ELSEWHERE' } } });
    await flush();
    expect(msg()).toBe('Not due yet');
    // the cook starts it on the Karahi KDS → the card's line changed → the old error goes
    s.live.frame({ type: 'event', seq: 3, event: { event_id: 'E3', event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id: 'KARAHI' } } });
    await flush();
    expect(msg()).toBeNull();
  });

  // ⚠️ 03b v1.0.10 (STAB-3, #81): Start / Done on every station's lines, not only screenless ones
  // ⚠️ 03b v1.0.45 KR3-1 (owner ruling 14 Dec 2026) + v1.0.46 KR3-22: one pill at a time on EVERY station — Start on a
  // waiting line (no screen, screen offline, its own working screen), then Done in its place once it cooks
  it('[03b Q-45, #81, ⚠️ v1.0.46 KR3-22] Start (any station) then Done in its place / Undo; "Not due yet" for a line not fired', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('COLD', true), st('TANDOOR', false), st('KARAHI')],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: null, lines: [line('SALAD', 'COLD', 'added'), line('NAAN', 'TANDOOR', 'added'), line('KARAHI', 'KARAHI', 'added')] }],
    };
    const s = shellWith(view, {
      StartItem: [wrongStage('added'), { ok: true, data: { started: ['SALAD'] } }],
      DoneItem: [{ ok: true, data: { done: ['SALAD'] } }],
      UndoDone: [{ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_UNDO_WINDOW_CLOSED', details: {} } }],
    });
    show(s);
    expect(actsOf('SALAD')).toEqual(['Start']);
    expect(actsOf('NAAN')).toEqual(['Start']); // a station with its own screen: Start on the Pass too (STAB-3)
    expect(actsOf('KARAHI')).toEqual(['Start']);
    m.click(m.button('Start', salad()));
    await flush();
    expect(s.sent[0]).toMatchObject({ type: 'StartItem', payload: { order_item_id: 'SALAD' } });
    expect(m.container.querySelector('.pc__msg.c-warn')?.textContent).toBe('Not due yet');

    // fired now: Start → the ItemStarted frame → Done only
    m.click(m.button('Start', salad()));
    await flush();
    s.live.frame({ type: 'event', seq: 2, event: { event_id: 'E2', event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id: 'SALAD' } } });
    await flush();
    expect(actsOf('SALAD')).toEqual(['Done']);
    // ⚠️ 03b v1.0.17 §8: one small icon button (Done) in the line's own row
    expect(m.container.querySelectorAll('.pl[data-id="SALAD"] .pl__ia button')).toHaveLength(1);
    expect(m.container.querySelector('.pc__msg')).toBeNull();

    // Done → frame → Undo with the time left; after the window the hub refuses → "Too late to undo"
    m.click(m.button('Done', salad()));
    await flush();
    s.live.frame({ type: 'event', seq: 3, event: { event_id: 'E3', event_type: 'ItemDone', schema_version: 1, payload: { order_item_id: 'SALAD' } } });
    await flush();
    expect(actsOf('SALAD')).toEqual(['Undo 0:30']);
    // ⚠️ 03b v1.0.34 KQ19-10 (QA19-10), ⚠️ v1.0.42 KQ24-7 (QA24-7): a tap on the Undo that just appeared in Done's place
    // (the second tap of a double tap, or a habitual one 1.5 s later) is ignored for UNDO_GUARD_MS (2.5 s), and the Undo
    // shows disabled for exactly that long — Done stays done
    s.at(1_000_000 + 1_500);
    redraw(s);
    await flush();
    expect((m.button('Undo', salad()) as HTMLButtonElement).disabled).toBe(true);
    m.click(m.button('Undo', salad()));
    await flush();
    expect(s.sent.map((c) => c.type)).toEqual(['StartItem', 'StartItem', 'DoneItem']);
    s.at(1_000_000 + UNDO_GUARD_MS);
    redraw(s);
    await flush();
    expect((m.button('Undo', salad()) as HTMLButtonElement).disabled).toBe(false);
    m.click(m.button('Undo', salad()));
    await flush();
    expect(s.sent.map((c) => c.type)).toEqual(['StartItem', 'StartItem', 'DoneItem', 'UndoDone']);
    expect(m.container.querySelector('.pc__msg.c-danger')?.textContent).toBe('Too late to undo');
    s.at(1_000_000 + UNDO_DONE_MS + 1);
    show(s);
    expect(actsOf('SALAD')).toEqual([]);
  });

  it('[03b §3.2, v1.0.26 KQ2-3] Done early → 422 ITEM_DONE_CONFIRM_REQUIRED → the confirm inside the Done button (no card block), the next Done sends confirm; a lost reply keeps its command_id', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('COLD', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: null, lines: [line('SALAD', 'COLD', 'cooking')] }],
    };
    const s = shellWith(view, {
      DoneItem: [
        { ok: false, error: { kind: 'api', status: 422, code: 'ITEM_DONE_CONFIRM_REQUIRED', details: { elapsed_ms: 60_000, cook_ms: 300_000 } } },
        { ok: false, error: { kind: 'network' } },
        { ok: true, data: { done: ['SALAD'] } },
      ],
    });
    show(s);
    m.click(m.button('Done'));
    await flush();
    // ⚠️ 03b v1.0.26 KQ2-3 (QA2 D2-28): the confirm is ~~inside the Done button~~, not a new card block
    // ⚠️ 03b v1.0.42 KQ24-2 (QA24-2): over the Done box, a button of its own in the page layer (CardAsk)
    expect(m.container.querySelector('.pc__msg')).toBeNull();
    expect(m.container.querySelector('.pl__ask.btn--done.btn--confirm .btn__ask')?.textContent).toBe('Done already? Tap again');
    expect(m.container.querySelector('.pl__ask.btn--done.btn--confirm .btn__time')?.textContent).toBe('1:00 / 5:00');
    m.click(m.button('Done'));
    await flush();
    m.click(m.button('Done'));
    await flush();
    expect(s.sent.map((c) => [c.payload, c.commandId === s.sent[1]!.commandId])).toEqual([
      [{ order_item_id: 'SALAD' }, false],
      [{ order_item_id: 'SALAD', confirm: true }, true],
      [{ order_item_id: 'SALAD', confirm: true }, true],
    ]);
  });

  it('[03b §3.2] a double tap on Done sends once; a 403 (run-pass taken away) shows the read-only line', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('COLD', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: null, lines: [line('SALAD', 'COLD', 'cooking')] }],
    };
    let release: (r: HubResult<unknown>) => void = () => undefined;
    const s = shellWith(view, {});
    const command = s.shell.api.command;
    (s.shell.api as unknown as { command: unknown }).command = (type: string, payload: unknown, opts: { commandId?: string }) => {
      void command(type, payload, opts);
      return new Promise((resolve) => (release = resolve));
    };
    show(s);
    m.click(m.button('Done'));
    m.click(m.button('Done'));
    await flush();
    expect(s.sent).toHaveLength(1);
    release({ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: {} } });
    await flush();
    expect(m.container.querySelector('.pc__msg.c-danger')?.textContent).toBe('You can see the Pass but not run it. Ask a manager.');
  });

  // ⚠️ 03b v1.0.42 KQ24-7 (QA24-7): T2's Nihari "Done already? Tap again" stayed on the Pass from 23:35 to 23:53 and a much
  // later tap became a Done. The ask goes at CONFIRM_MS (5 s), as on the KDS; a Done after it is a new Done (no confirm).
  it('[03b v1.0.42 KQ24-7; v1.0.48 KQ28-4] QA24-7: the Pass "Done already? Tap again" goes at CONFIRM_MS (30 s); a tap after it is a plain Done', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('COLD', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T2' }, placed_at: 0, ready: null, lines: [line('NIHARI', 'COLD', 'cooking')] }],
    };
    const ask = (): HubResult<never> => ({ ok: false, error: { kind: 'api', status: 422, code: 'ITEM_DONE_CONFIRM_REQUIRED', details: { elapsed_ms: 60_000, cook_ms: 300_000 } } });
    const s = shellWith(view, { DoneItem: [ask(), ask()] });
    show(s);
    const shown = () => document.querySelector('.btn--confirm');
    m.click(m.button('Done'));
    await flush();
    expect(shown()).not.toBeNull();
    const nudge = async () => {
      redraw(s);
      await flush();
    };
    s.at(1_000_000 + CONFIRM_MS - 1);
    await nudge();
    expect(shown()).not.toBeNull();
    s.at(1_000_000 + CONFIRM_MS);
    await nudge();
    expect(shown()).toBeNull();
    m.click(m.button('Done'));
    await flush();
    expect(s.sent.map((c) => c.payload)).toEqual([{ order_item_id: 'NIHARI' }, { order_item_id: 'NIHARI' }]);
  });

  // ⚠️ 03b v1.0.48 KQ28-4 (QA27 #27): the Pass line's ask waits for a slow second tap (20 s) as the KDS's
  it('[03b v1.0.48 KQ28-4] the Pass "Done already? Tap again" 20 s later: the tap is its confirm', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [st('COLD', true)],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T2' }, placed_at: 0, ready: null, lines: [line('NIHARI', 'COLD', 'cooking')] }],
    };
    const ask = (): HubResult<never> => ({ ok: false, error: { kind: 'api', status: 422, code: 'ITEM_DONE_CONFIRM_REQUIRED', details: { elapsed_ms: 60_000, cook_ms: 300_000 } } });
    const s = shellWith(view, { DoneItem: [ask(), { ok: true, data: { done: ['NIHARI'] } } as HubResult<never>] });
    show(s);
    m.click(m.button('Done'));
    await flush();
    s.at(1_000_000 + 20_000);
    redraw(s);
    await flush();
    const confirm = document.querySelector('.btn--confirm');
    expect(confirm, 'the ask still shows 20 s later').not.toBeNull();
    m.click(confirm);
    await flush();
    expect(s.sent.map((c) => c.payload)).toEqual([{ order_item_id: 'NIHARI' }, { order_item_id: 'NIHARI', confirm: true }]);
  });
});

// ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 17): a counter ("Ready at once") line is started at its fire (03a v1.2.24 LN-10)
// and the Pass person marks it ready — the card shows ONE pill, "Ready", never Start or Done; the tap is DoneItem (the
// hub asks no "Done already?" for it); then Undo as any Done.
describe('[03b v1.0.48 KQ28-6] a counter line on the Pass', () => {
  it('shows Ready (never Start / Done); Ready sends DoneItem once; Undo follows', async () => {
    const view: PointViewBody = {
      point_id: 'PT',
      stations: [{ ...st('CTR', true), ready_at_once: true }],
      takeovers: [],
      orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: null, lines: [{ ...line('RAITA', 'CTR', 'cooking'), started_at: 999_000 }] }],
    };
    const s = shellWith(view, { DoneItem: [{ ok: true, data: { done: ['RAITA'] } }] });
    show(s);
    expect(actsOf('RAITA')).toEqual(['Ready']);
    m.click(m.button('Ready'));
    await flush();
    expect(s.sent.map((c) => [c.type, c.payload])).toEqual([['DoneItem', { order_item_id: 'RAITA' }]]);
  });
  it('a counter line arriving on the Pass buzzes once (pass_vibrate / pass_sound); the first view does not', async () => {
    const spy = vi.spyOn(pageBuzz, 'late');
    try {
      const ctr = { ...st('CTR', true), ready_at_once: true };
      const view: PointViewBody = { point_id: 'PT', stations: [ctr], takeovers: [], orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: null, lines: [{ ...line('RAITA', 'CTR', 'cooking'), started_at: 999_000 }] }] };
      const s = shellWith(view, {});
      show(s);
      await flush();
      expect(spy, 'the first view: nothing arrived').not.toHaveBeenCalled();
      const kheer = { ...line('KHEER', 'CTR', 'added'), order_id: 'O2', identifier: { kind: 'table' as const, label: 'T4' } };
      // a point_lines detail is the line without its stage / handed_over (the store keeps an arriving line 'added')
      const detail: Record<string, unknown> = { ...kheer };
      delete detail['stage'];
      delete detail['handed_over'];
      passLiveOf(s.shell).frame({ type: 'point_lines', point_id: 'PT', lines: [detail] } as unknown as WsServerMessage);
      redraw(s);
      await flush();
      expect(m.container.querySelector('.pl[data-id="KHEER"]'), 'the new row is drawn').not.toBeNull();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]![0]).toBe(1);
      expect(spy.mock.calls[0]![1]).toEqual({ vibrate: true, sound: false });
    } finally {
      spy.mockRestore();
    }
  });
});
