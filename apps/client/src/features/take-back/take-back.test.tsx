import type { GivenOutRow, TakeBackBody, TakeBackRow } from '@pos/domain';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { LineRow } from '../pass/cards/LineRow';
import type { RowView } from '../pass/cards/marks';
import { groupLines } from '../pass/cards/parts';
import type { PointLine } from '../pass/contracts';
import { motionOf } from '../pass/motion';
import type { SeatingLine } from '../staff/orders/contracts';
import { takeBackOffered } from '../staff/orders/view/LineActions';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { GivenOutSheet } from './GivenOutSheet';
import { TakeBackSheet } from './TakeBackSheet';

// 24 v0.3 §2 (pictures 23 to 27): the Pass's list "Given out", the sheet "Take back", the row's line at the Pass.
const MIN = 60_000;
const BASE = Date.UTC(2026, 11, 14, 15, 14); // 8:14 PM in the branch
const at = (minutes: number) => BASE - minutes * MIN;

const row = (id: string, over: Partial<TakeBackRow> = {}): TakeBackRow => ({
  order_id: 'O1', order_item_ids: [id], item_name: 'Karahi', units: 1, sale_unit: 'piece', quantity: 1, identifier: { kind: 'table', label: 'T7' }, paid: false,
  given_at: at(12), given_to: 'Bilal', together: 'H1', to: 'done', since: at(16), ...over,
});
const sheetBody = (rows: TakeBackRow[], over: Partial<TakeBackBody> = {}): TakeBackBody => ({ order_id: 'O1', rows, refusal: null, ok: 'none', ...over });

let m: Mounted;
afterEach(() => m?.unmount());

type Answer = { ok: true; data: unknown } | { ok: false; error: unknown };
function setup(o: { query: (path: string) => unknown; command?: () => Answer; online?: boolean }) {
  const command = vi.fn<(...args: unknown[]) => Promise<Answer>>(async () => (o.command === undefined ? { ok: true, data: { taken_back: ['A'], skipped: [], request_id: null } } : o.command()));
  const toasts = vi.fn();
  const paths: string[] = [];
  const shell = {
    api: { query: (path: string) => (paths.push(path), Promise.resolve({ ok: true, data: o.query(path) })), command },
    clock: { nowMs: () => BASE, utcOffsetMs: 5 * 60 * MIN },
    toasts: { show: toasts },
    online: o.online ?? true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, command, toasts, paths };
}
async function show(s: ReturnType<typeof setup>, node: React.ReactNode) {
  m = mount();
  m.render(<ShellContext.Provider value={s.shell}>{node}</ShellContext.Provider>);
  await flush();
}
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)!;
const tap = async (el: HTMLElement) => {
  act(() => el.click());
  await flush();
};
const where = () => [...document.querySelectorAll('[data-tb-where]')].map((x) => x.textContent);
const send = () => document.querySelector<HTMLButtonElement>('[data-tb-send]')!;
const open = (s: ReturnType<typeof setup>, done = vi.fn()) => show(s, <TakeBackSheet order_id="O1" from="A" onClose={() => undefined} onDone={done} />).then(() => done);

describe('[24 §2] the sheet "Take back"', () => {
  it('the dish tapped is ticked, what was given out with it is offered, other hand-overs are not; one line says where it goes', async () => {
    const s = setup({ query: () => sheetBody([row('N', { item_name: 'Naan', units: 4, order_item_ids: ['N', 'N2'], since: at(20) }), row('A'), row('X', { together: 'H0' })]) });
    const done = await open(s);
    expect(document.querySelector('h2')!.textContent).toBe('Take back · T7');
    expect([...document.querySelectorAll('.ckr')].map((c) => [c.textContent, c.getAttribute('aria-checked')])).toEqual([['1 × Karahi', 'true'], ['4 × Naangiven out together', 'false']]);
    expect(where()).toEqual(['Goes back to the Pass as ready. It stands since 7:58 PM (16 min).']);
    await tap(document.querySelector<HTMLElement>('[data-line="N"]')!);
    expect(where(), 'the one that stands longest').toEqual(['Goes back to the Pass as ready. It stands since 7:54 PM (20 min).']);
    await tap(send());
    expect(s.command.mock.calls[0]!.slice(0, 2)).toEqual(['TakeBack', { order_id: 'O1', order_item_ids: ['A', 'N', 'N2'] }]);
    expect(done).toHaveBeenCalledOnce();
  });

  it('still cooking, and a cola: their own sentence; nothing ticked → nothing to send', async () => {
    await open(setup({ query: () => sheetBody([row('A', { to: 'cooking', since: null }), row('C', { to: 'open', since: null })]) }));
    expect(where()).toEqual(['Goes back to the kitchen: it was not marked done.']);
    await tap(document.querySelector<HTMLElement>('[data-line="C"]')!);
    expect(where()).toHaveLength(2);
    await tap(document.querySelector<HTMLElement>('[data-line="C"]')!);
    await tap(document.querySelector<HTMLElement>('[data-line="A"]')!);
    expect([where(), send().disabled]).toEqual([[], true]);
  });

  it.each([
    ['day_closed', 'The day is closed.'],
    ['billed', 'The bill is paid. Taking back is switched off for paid bills.'],
    ['on_trip', 'It has left with the rider.'],
  ] as const)('not possible (%s): the reason in one sentence, no button', async (refusal, text) => {
    await open(setup({ query: () => sheetBody([], { refusal }) }));
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(text);
    expect(send()).toBeNull();
  });

  it('taken back by somebody else meanwhile', async () => {
    await open(setup({ query: () => sheetBody([]) }));
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('It is not given out any more.');
  });

  it('needs an OK of somebody else: "Ask" sends it, the toast says it waits', async () => {
    const s = setup({ query: () => sheetBody([row('A')], { ok: 'ask' }), command: () => ({ ok: true, data: { taken_back: [], skipped: [], request_id: 'AL1' } }) });
    await open(s);
    expect(document.querySelector('[data-tb-ok="ask"]')).not.toBeNull();
    expect(button('Type your PIN')).toBeUndefined();
    await tap(button('Ask'));
    expect(s.toasts.mock.calls[0]![0]).toMatchObject({ text: 'Asked. It goes back after the yes.' });
  });

  it('the own PIN: sent with it; a wrong one keeps the pad and says so', async () => {
    let wrong = true;
    const s = setup({
      query: () => sheetBody([row('A')], { ok: 'pin' }),
      command: () => (wrong ? { ok: false, error: { kind: 'api', status: 401, code: 'PIN_INVALID', details: {} } } : { ok: true, data: { taken_back: ['A'], skipped: [], request_id: null } }),
    });
    const done = await open(s);
    await tap(button('Type your PIN'));
    const type = async () => {
      for (const d of '1234') act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: d, bubbles: true })));
      await tap(button('Take back'));
    };
    await type();
    expect(s.command.mock.calls[0]![1]).toEqual({ order_id: 'O1', order_item_ids: ['A'], pin: '1234' });
    expect(document.querySelector('.pin__err')!.textContent).toMatch(/PIN/);
    wrong = false;
    await type();
    expect(done).toHaveBeenCalledOnce();
  });

  it('a lost reply: the same command goes again with the same id', async () => {
    const s = setup({ query: () => sheetBody([row('A')]), command: () => ({ ok: false, error: { kind: 'network' } }) });
    const done = await open(s);
    await tap(send());
    await tap(send());
    const ids = s.command.mock.calls.map((c) => (c[2] as { commandId: string }).commandId);
    expect([ids.length, new Set(ids).size]).toEqual([2, 1]);
    expect(done).not.toHaveBeenCalled();
  });

  it('[T-12] no connection: the button is off and says so', async () => {
    await open(setup({ query: () => sheetBody([row('A')]), online: false }));
    expect([send().textContent, send().disabled]).toEqual(['No connection', true]);
  });
});

describe('[24 §2] the Pass: "Given out"', () => {
  const given = (id: string, over: Partial<GivenOutRow> = {}): GivenOutRow => ({ ...row(id), ...over });
  it('dish, table, to whom, time, "paid"; "Show older" asks for the rest; "Take back" opens the sheet, "Not now" comes back', async () => {
    const s = setup({
      query: (path) =>
        path.includes('order_id')
          ? sheetBody([row('A')])
          : path.includes('older')
            ? { rows: [given('A'), given('B')], older: false }
            : { rows: [given('A'), given('P', { identifier: { kind: 'token', token: 31, date: null }, given_to: null, paid: true })], older: true },
    });
    await show(s, <GivenOutSheet onClose={() => undefined} />);
    expect([...document.querySelectorAll('.tkb__t')].map((x) => x.textContent)).toEqual(['1 × KarahiT7 · to Bilal · 8:02 PM', '1 × KarahiToken 31 · 8:02 PM · paid']);
    await tap(button('Take back'));
    expect(document.querySelector('h2')!.textContent).toBe('Take back · T7');
    await tap(button('Not now'));
    await tap(button('Show older'));
    expect(s.paths.at(-1)).toBe('/queries/given-out?older=true');
    expect(document.querySelectorAll('.tkb__r')).toHaveLength(2);
    expect(button('Show older')).toBeUndefined();
  });
});

describe('[24 §2, T-4] the row at the Pass', () => {
  const line = (id: string, over: Partial<PointLine> = {}): PointLine => ({
    order_item_id: id, order_id: 'O1', station_id: 'K', point_id: 'P1', identifier: { kind: 'table', label: 'T7' }, order_type: 'dine_in', item_name: 'Naan', units: 1, line_kind: 'item',
    for_parent: null, deal_name: null, options: [], kitchen_note: null, order_note: null, return_of: null, cook_ms: 1, prep_ms: 0, from_stock: false, placed_by_name: null,
    stage: 'done', handed_over: false, part_of: 'A', ...over,
  });
  const back = { at: BASE, by_name: 'Ali', started_at: null };
  const view: RowView = { icon: 'tick', tone: 'mute', muted: true, struck: false, late: null, say: null, end: { kind: 'stands', minutes: 16, orange: true } };

  it('"Taken back 8:14, Ali" until it is given out again', () => {
    m = mount();
    m.render(<LineRow line={line('A', { taken_back: back })} view={view} utcOffsetMs={5 * 60 * MIN} />);
    expect(document.querySelector('[data-taken-back]')!.textContent).toBe('Taken back 8:14 PM, Ali');
    m.render(<LineRow line={line('A', { taken_back: back, handed_over: true })} view={view} utcOffsetMs={5 * 60 * MIN} />);
    expect(document.querySelector('[data-taken-back]')).toBeNull();
  });

  it('a piece taken back is its own row beside the pieces that never left', () => {
    expect(groupLines([line('A', { taken_back: back }), line('B'), line('C')]).map((r) => r.parts.length)).toEqual([1, 2]);
  });

  it('no buzz and no flash comes with it, also when the card is late through it; the next late dish buzzes as always', () => {
    const mo = motionOf();
    const card = { key: 'O1', ready: false, late: null, lateRows: [] as string[], counterRows: [] as string[], back: [] as string[] };
    mo.step([card], 1_000);
    mo.step([{ ...card, late: 'order', lateRows: ['A'], counterRows: ['A'], back: ['A:900'] }], 2_000);
    expect([mo.takeBecameLate(), mo.takeCounterArrived(), mo.rows().size]).toEqual([0, 0, 0]);
    mo.step([{ ...card, late: 'order', lateRows: ['A', 'B'], back: ['A:900'] }], 3_000);
    expect(mo.takeBecameLate()).toBe(1);
  });
});

describe('[24 §2, T-1, T-7] the waiter: "Take back" among the actions of a dish', () => {
  const dish = (over: Partial<SeatingLine> = {}) =>
    ({ order_item_id: 'A', line_kind: 'item', live_units: 1, returned_units: 0, served_at: 1, stage: 'served', zone_served: false, return_of: null, ...over }) as SeatingLine;
  const who = (...may: string[]) => ({ permissions: { allowed: (p: string) => may.includes(p) } }) as unknown as Shell;
  const offered = (over: Partial<SeatingLine>, more: SeatingLine[] = [], shell = who('mark-served')) => takeBackOffered(shell, dish(over), [dish(over), ...more]);

  it('served, or handed over and not served yet; a part of a deal too', () => {
    expect([offered({}), offered({ served_at: null, stage: 'done', handed_over: true }), offered({ line_kind: 'deal_part' }), offered({}, [], who('run-pass'))]).toEqual([true, true, true, true]);
  });
  it('not what was never given out, the head of a deal, an option, a counter dish, a refunded, sent back, remade or cancelled one; not without the right', () => {
    const not: Array<Partial<SeatingLine>> = [{ served_at: null, stage: 'done' }, { line_kind: 'deal' }, { line_kind: 'option_child' }, { zone_served: true }, { refunded: true }, { returned_units: 1 }, { stage: 'returned' }, { live_units: 0 }];
    expect(not.map((o) => offered(o))).toEqual(not.map(() => false));
    expect(offered({}, [dish({ order_item_id: 'B', return_of: 'A' })])).toBe(false);
    expect(offered({}, [], who('take-order'))).toBe(false);
  });
});
