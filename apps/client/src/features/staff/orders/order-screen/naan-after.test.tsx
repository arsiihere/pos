import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount } from '../../../../../test/dom';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import type { EnqueueResult } from '../../tables/contracts';
import type { SubmitOrderPayload } from '../contracts';
import { createMemoryDraftStore } from '../drafts/memory-drafts';
import { putBackDependsRefused } from '../send/depends-refused';
import { groupCart, splitAfterKarahi, toEtaDraft, toggleAfterKarahi, type Cart } from './cart';
import { DraftStoreContext, OrderScreen } from './OrderScreen';

// ⚠️ 02b v1.0.42 DN-G7 (§3.12, §8; owner rulings 3 Dec C-5, C-6; frame OrderNaanAfter): naan after the karahi. A dine-in
// line marked "After karahi" moves to the cart's "After karahi · hot" group; Send sends the round without it first, then —
// chained on the device, only once the first is accepted — the After-karahi lines as a held round (SubmitOrder
// { hold: true }, S6b). First refused → nothing of the second goes, its lines stay in the After-karahi group. Second
// refused → the karahi round stays sent, its lines come back "not sent · <reason>" with Discard / Hold again / Send now.

vi.mock('../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: null, canSend: true, release: async () => {} }) }));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
vi.mock('../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));
const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: (p: string) => nav.to.push(p) }));

const T = Date.UTC(2025, 9, 20, 15);
const SEAT = 'SEAT_G5';

function cfg(): BranchConfig {
  const base = aBranchConfig();
  const plain = base.items.find((i) => i.item_id === 'I2')!;
  return { ...base, items: [...base.items, { ...plain, item_id: 'I5', name: 'Paye', price_minor: 65_000 }, { ...plain, item_id: 'I6', name: 'Roghni naan', price_minor: 8_000 }] };
}

type Answer = EnqueueResult | Promise<EnqueueResult>;

interface Rig {
  calls: unknown[][];
  answers: Answer[];
  toasts: string[];
  orders: Array<{ billed: boolean }>;
  submits: SubmitOrderPayload[];
  submitAnswers: unknown[];
}

function shellWith(r: Rig, tile: { seating_id: string | null; name: string; table_id: string }) {
  const config = cfg();
  const enqueue = Object.assign(
    async (...a: unknown[]) => {
      r.calls.push(a);
      return (await (r.answers.shift() ?? { status: 'queued', entry_id: `Q${r.calls.length}` })) as EnqueueResult;
    },
    { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} },
  );
  const t = { ...tile, seats: 6, primary_table_id: null, joined_table_names: [], holder: null, party_size: null };
  return {
    device: { token: 'tok', id: 'DV1', type: 'tablet' },
    live: createLiveBus(),
    config: { config: () => null, snapshot: () => config, refresh: async () => {}, subscribe: () => () => {}, dispose: () => {} },
    orders: {
      etaPreview: async () => ({ ok: false, error: { kind: 'network' } }),
      seatingOrders: async () => ({ ok: true, data: { orders: r.orders.map((x, i) => ({ order_id: `R${i + 1}`, cancelled: false, billed: x.billed, lines: [] })), total_minor: 0 } }),
      submitOrder: async (payload: SubmitOrderPayload) => {
        r.submits.push(payload);
        return r.submitAnswers.shift() ?? { ok: false, error: { kind: 'network' } };
      },
    },
    tables: { tableMap: async () => ({ ok: true, data: { as_of_seq: 1, floors: [{ floor_id: 'F1', name: 'Ground', zones: [{ zone_id: 'Z1', tables: [t] }] }] } }) },
    toasts: { show: (x: { text: string }) => void r.toasts.push(x.text) },
    api: { command: async () => ({ ok: true, data: {} }) },
    permissions: { allowed: () => true, requiresApproval: () => false, resolution: () => ({ grant: 'allowed', scope: 'branch' }), scope: () => 'branch' },
    enqueue,
    clock: { nowMs: () => T, utcOffsetMs: 5 * 3_600_000 },
    me: { staff_id: 'ST1', name: 'Bilal' },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
}

const mounted: Array<ReturnType<typeof mount>> = [];
async function screen(o: Partial<Rig> = {}, drafts = createMemoryDraftStore(), free = false) {
  const r: Rig = { calls: [], answers: [], toasts: [], orders: [], submits: [], submitAnswers: [], ...o };
  const m = mount();
  mounted.push(m);
  m.render(
    <ShellContext.Provider value={shellWith(r, { seating_id: free ? null : SEAT, name: 'G5', table_id: 'G5' })}>
      <DraftStoreContext.Provider value={drafts}>
        {free ? <OrderScreen order_type="dine_in" id="G5" free={{ guests: 6 }} floor="F1" /> : <OrderScreen order_type="dine_in" id={SEAT} />}
      </DraftStoreContext.Provider>
    </ShellContext.Provider>,
  );
  await flush(12);
  return { m, r, drafts };
}

type M = Awaited<ReturnType<typeof screen>>['m'];
const tile = (m: M, name: string) => m.click(m.container.querySelector<HTMLElement>(`.mi[aria-label="${name}"]`));
const lineOf = (m: M, name: string) => [...m.container.querySelectorAll<HTMLElement>('.cart li.ln')].find((li) => li.querySelector('b')?.textContent === name);
/** opens the naan line and taps its "After karahi" chip */
function markAfter(m: M, name = 'Roghni naan') {
  m.click(lineOf(m, name)!.querySelector<HTMLElement>('.ln__m'));
  m.click(m.button('After karahi', lineOf(m, name)!));
}
const payloadOf = (c: unknown[] | undefined) => c![1] as SubmitOrderPayload;
const itemsOf = (p: SubmitOrderPayload) => p.lines.map((l) => l.item_id);
const sentAnswer = (order_id: string, seating_id = SEAT): EnqueueResult => ({ status: 'sent', result: { order_id, token: null, groups: [], lines: [], seating_id } });
const refused = (code: string, details: Record<string, unknown> = {}): EnqueueResult => ({ status: 'refused', error: { kind: 'api', status: 409, code, details } }) as EnqueueResult;

afterEach(() => {
  for (const m of mounted.splice(0)) m.unmount();
  document.body.innerHTML = '';
  nav.to = [];
});

describe('[02b v1.0.42 DN-G7] the After karahi mark on a cart line', () => {
  const cart: Cart = { lines: [{ key: 'K', item_id: 'I5', quantity: 1, options: [] }, { key: 'N', item_id: 'I6', quantity: 6, options: [] }] };

  it('toggleAfterKarahi marks and unmarks one line; unmarking clears a "not sent" mark', () => {
    const marked = toggleAfterKarahi(cart, 'N');
    expect(marked.lines.map((l) => l.after_karahi === true)).toEqual([false, true]);
    const ns = { ...marked, lines: marked.lines.map((l) => (l.key === 'N' ? { ...l, not_sent: { code: 'ITEM_SOLD_OUT' } } : l)) };
    const back = toggleAfterKarahi(ns, 'N');
    expect(back.lines[1]).toEqual(cart.lines[1]);
  });

  it('splitAfterKarahi: the round without the After-karahi lines, and those lines', () => {
    const { now, after } = splitAfterKarahi(toggleAfterKarahi({ ...cart, order_note: 'x' }, 'N'));
    expect(now).toEqual({ lines: [cart.lines[0]], order_note: 'x' });
    expect(after.map((l) => l.key)).toEqual(['N']);
  });

  it('groupCart puts the After-karahi lines in their own group, last; the preview draft never carries them', () => {
    const c = toggleAfterKarahi(cart, 'N');
    const groups = groupCart(c, null);
    expect(groups.map((g) => [g.kind, g.lines.map((l) => l.line.key)])).toEqual([
      ['pending', ['K']],
      ['after', ['N']],
    ]);
    const draft = toEtaDraft(splitAfterKarahi(c).now, { order_type: 'dine_in', table_id: 'G5', seating_id: SEAT });
    expect(draft.lines.map((l) => l.key)).toEqual(['K']);
  });
});

describe('[02b v1.0.42 DN-G7; frame OrderNaanAfter] marking a line on the order screen', () => {
  it('the open line has ×2 ×4 ×6 ×8 and "After karahi"; tapping it moves the line to "After karahi · hot" with "after karahi · you send it" and the naan note; again → back', async () => {
    const { m, drafts } = await screen();
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    const line = lineOf(m, 'Roghni naan')!;
    expect(line.textContent).toContain('after karahi · you send it');
    expect(line.querySelector('[aria-pressed="true"]')?.textContent).toContain('After karahi');
    const heads = [...m.container.querySelectorAll('.cart li.grp')].map((g) => g.textContent);
    expect(heads.at(-1)).toContain('After karahi · hot');
    expect(m.container.querySelector('[data-naan-note]')?.textContent).toBe('Naan: you tap Send naan when the karahi is ready');
    // the device draft keeps the mark (a reload keeps it)
    await flush(4);
    const [d] = await drafts.list('DV1', 'ST1');
    expect((d!.cart as Cart).lines.find((l) => l.item_id === 'I6')?.after_karahi).toBe(true);
    m.click(m.button('After karahi', lineOf(m, 'Roghni naan')!));
    expect(lineOf(m, 'Roghni naan')!.textContent).not.toContain('after karahi · you send it');
    expect(m.container.querySelector('[data-naan-note]')).toBeNull();
  });

  it('a stored draft with a marked line opens with it in the After karahi group', async () => {
    const drafts = createMemoryDraftStore();
    await drafts.put({ draft_id: 'D1', device_id: 'DV1', staff_id: 'ST1', order_type: 'dine_in', seating_id: SEAT, table_id: 'G5', cart: { lines: [{ key: 'N', item_id: 'I6', quantity: 6, options: [], after_karahi: true }] }, updated_at: T - 1_000, held: false });
    const { m } = await screen({}, drafts);
    expect(lineOf(m, 'Roghni naan')!.textContent).toContain('after karahi · you send it');
  });
});

describe('[02b v1.0.42 DN-G7 §3.12; DN-B7 – DN-B10] Send with After-karahi lines = two chained commands', () => {
  it('no After-karahi lines → one SubmitOrder exactly as before (no hold)', async () => {
    const { m, r } = await screen({ answers: [sentAnswer('A1')] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    m.click(m.button('Send to G5'));
    await flush(12);
    expect(r.calls).toHaveLength(1);
    expect(payloadOf(r.calls[0])).not.toHaveProperty('hold');
    expect(itemsOf(payloadOf(r.calls[0]))).toEqual(['I5', 'I6']);
  });

  it('DN-B7: the round first (no hold), then — only after its 2xx — SubmitOrder { hold: true } with the naan only: table_id, the first’s seating_id, bill_order_id = the first’s order_id', async () => {
    let accept!: (a: EnqueueResult) => void;
    const first = new Promise<EnqueueResult>((res) => (accept = res));
    const { m, r, drafts } = await screen({ answers: [first, sentAnswer('A2')] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(12);
    expect(r.calls).toHaveLength(1);
    const p1 = payloadOf(r.calls[0]);
    expect(p1).not.toHaveProperty('hold');
    expect(itemsOf(p1)).toEqual(['I5']);
    accept(sentAnswer(p1.order_id));
    await flush(12);
    expect(r.calls.map((c) => c[0])).toEqual(['SubmitOrder', 'SubmitOrder']);
    const p2 = payloadOf(r.calls[1]);
    expect(p2).toMatchObject({ order_type: 'dine_in', table_id: 'G5', seating_id: SEAT, bill_order_id: p1.order_id, hold: true });
    expect(p2.order_id).not.toBe(p1.order_id);
    expect(itemsOf(p2)).toEqual(['I6']);
    expect(m.text()).toContain('Sent');
    await flush(4);
    expect(await drafts.list('DV1', 'ST1')).toEqual([]);
  });

  it('[02b v1.0.45 DN-B38] the chained naan round is SubmitOrder { hold: true, after_karahi: true }; the round itself never carries it', async () => {
    const { m, r } = await screen({ answers: [sentAnswer('A1'), sentAnswer('A2')] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(2);
    expect(payloadOf(r.calls[0])).not.toHaveProperty('after_karahi');
    expect(payloadOf(r.calls[1])).toMatchObject({ hold: true, after_karahi: true });
  });

  it('an open bill on the table: the held round carries the first’s bill_order_id (the bill the tablet saw)', async () => {
    const { m, r } = await screen({ orders: [{ billed: false }], answers: [sentAnswer('A1'), sentAnswer('A2')] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(payloadOf(r.calls[0])).toMatchObject({ bill_order_id: 'R1' });
    expect(payloadOf(r.calls[1])).toMatchObject({ bill_order_id: 'R1', hold: true });
  });

  it('DN-B8: ORDER_ITEM_ID_IN_USE for our own first (the queue answers sent, no result) counts as accepted → the second is sent', async () => {
    const { m, r } = await screen({ answers: [{ status: 'sent', result: undefined }, sentAnswer('A2')] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(2);
    expect(payloadOf(r.calls[1])).toMatchObject({ seating_id: SEAT, hold: true });
  });

  it('DN-B10 offline: the first queued → the held round is queued right behind it, in order', async () => {
    const { m, r } = await screen({ answers: [{ status: 'queued', entry_id: 'Q1' }, { status: 'queued', entry_id: 'Q2' }] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(2);
    expect(payloadOf(r.calls[0])).not.toHaveProperty('hold');
    expect(payloadOf(r.calls[1])).toMatchObject({ hold: true, bill_order_id: payloadOf(r.calls[0]).order_id });
    // ⚠️ 02b v1.0.44 DN-B34: (1) answered `queued` → (2) carries depends_on = (1)'s entry id
    expect(r.calls[1]![2]).toMatchObject({ depends_on: 'Q1' });
    expect(r.calls[0]![2]).not.toHaveProperty('depends_on');
  });

  it('[02b v1.0.44 DN-B34] the first accepted (sent) → the held round has no depends_on', async () => {
    const { m, r } = await screen({ answers: [sentAnswer('A1'), sentAnswer('A2')] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(2);
    expect(r.calls[1]![2]).not.toHaveProperty('depends_on');
  });

  it('[02b v1.0.44 DN-B34] a depends_refused naan round while this seating’s screen is open → its cart takes the lines "not sent · the karahi round was not sent"; the draft keeps them', async () => {
    const { m, drafts } = await screen();
    tile(m, 'Paye');
    const naan = { order_id: 'O2', order_type: 'dine_in', table_id: 'G5', seating_id: SEAT, bill_order_id: 'O1', hold: true, lines: [{ order_item_id: 'LN', item_id: 'I6', quantity: 4 }] };
    await putBackDependsRefused({ drafts, entry: { entry_id: 'E2', command_type: 'SubmitOrder', payload: naan, queued_at: 1, staff_id: 'ST1', device_id: 'DV1', label: 'x', state: 'queued' }, nowMs: T });
    await flush(8);
    expect(lineOf(m, 'Roghni naan')!.querySelector('[data-not-sent]')?.textContent).toBe('not sent · the karahi round was not sent');
    expect(lineOf(m, 'Paye')).toBeDefined();
    const [d] = await drafts.list('DV1', 'ST1');
    expect((d!.cart as Cart).lines.map((l) => [l.item_id, l.not_sent?.code])).toEqual([
      ['I5', undefined],
      ['I6', 'depends_refused'],
    ]);
  });

  it('DN-B8: the first refused → nothing of the second is sent; the naan stays in the After karahi group with its chip; the next Send re-chains it', async () => {
    const { m, r } = await screen({ answers: [refused('ITEM_SOLD_OUT', { item_id: 'I5', available: 0 }), sentAnswer('A3'), sentAnswer('A4')] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(1);
    expect(lineOf(m, 'Roghni naan')!.textContent).toContain('after karahi · you send it');
    expect(lineOf(m, 'Paye')).toBeDefined();
    // Send again: the round, then the naan chained behind it
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(3);
    expect(payloadOf(r.calls[2])).toMatchObject({ hold: true });
    expect(itemsOf(payloadOf(r.calls[2]))).toEqual(['I6']);
  });

  it('DN-B9: the second refused → the karahi round is sent and gone from the cart; the naan comes back "not sent · <reason>" with Discard / Hold again / Send now; nothing resent by itself', async () => {
    const { m, r, drafts } = await screen({ answers: [sentAnswer('A1'), refused('ITEM_SOLD_OUT', { item_id: 'I6', available: 0 })] });
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(2);
    expect(m.text()).toContain('Sent');
    await flush(4);
    const [d] = await drafts.list('DV1', 'ST1');
    const kept = (d!.cart as Cart).lines;
    expect(kept.map((l) => l.item_id)).toEqual(['I6']);
    expect(kept[0]).toMatchObject({ after_karahi: true, not_sent: { code: 'ITEM_SOLD_OUT', item_id: 'I6', bill_order_id: payloadOf(r.calls[0]).order_id } });
    // the screen shows it (the sent dialog closed: Done; this test keeps the screen to read the cart)
    expect(lineOf(m, 'Paye')).toBeUndefined();
    const naan = lineOf(m, 'Roghni naan')!;
    expect(naan.querySelector('[data-not-sent]')?.textContent).toBe('not sent · Roghni naan sold out');
    const bar = m.container.querySelector<HTMLElement>('[data-naan-not-sent]')!;
    for (const b of ['Discard', 'Hold again', 'Send now']) expect(m.button(b, bar)).toBeDefined();
    await flush(10);
    expect(r.calls).toHaveLength(2);
  });

  const notSentDraft = async (code = 'ITEM_SOLD_OUT') => {
    const drafts = createMemoryDraftStore();
    await drafts.put({
      draft_id: 'D1',
      device_id: 'DV1',
      staff_id: 'ST1',
      order_type: 'dine_in',
      seating_id: SEAT,
      table_id: 'G5',
      cart: { lines: [{ key: 'N', item_id: 'I6', quantity: 6, options: [], after_karahi: true, not_sent: { code, item_id: 'I6', bill_order_id: 'A1' } }] },
      updated_at: T - 1_000,
      held: false,
    });
    return drafts;
  };
  const bar = (m: M) => m.container.querySelector<HTMLElement>('[data-naan-not-sent]')!;

  it('back on the screen: Hold again sends SubmitOrder { hold: true } with those lines on the open bill; held → gone from the cart', async () => {
    const { m, r } = await screen({ orders: [{ billed: false }], answers: [sentAnswer('H1')] }, await notSentDraft('TABLE_SEATING_CHANGED'));
    expect(lineOf(m, 'Roghni naan')!.querySelector('[data-not-sent]')?.textContent).toBe('not sent · the table changed');
    m.click(m.button('Hold again', bar(m)));
    await flush(12);
    expect(r.calls).toHaveLength(1);
    expect(payloadOf(r.calls[0])).toMatchObject({ hold: true, bill_order_id: 'R1', seating_id: SEAT, table_id: 'G5' });
    expect(itemsOf(payloadOf(r.calls[0]))).toEqual(['I6']);
    expect(lineOf(m, 'Roghni naan')).toBeUndefined();
  });

  it('Hold again refused → still "not sent" with the new reason; a paid bill (BILL_NOT_OPEN) offers no Hold again', async () => {
    const { m, r } = await screen({ orders: [{ billed: false }], answers: [refused('BILL_NOT_OPEN', { bill_id: null, state: 'closed' })] }, await notSentDraft());
    m.click(m.button('Hold again', bar(m)));
    await flush(12);
    expect(r.calls).toHaveLength(1);
    expect(lineOf(m, 'Roghni naan')!.querySelector('[data-not-sent]')?.textContent).toBe('not sent · the bill is not open');
    expect(bar(m).textContent).not.toContain('Hold again');
  });

  it('Discard drops the not-sent lines', async () => {
    const drafts = await notSentDraft();
    const { m, r } = await screen({}, drafts);
    m.click(m.button('Discard', bar(m)));
    await flush(6);
    expect(lineOf(m, 'Roghni naan')).toBeUndefined();
    expect(r.calls).toEqual([]);
    expect(await drafts.list('DV1', 'ST1')).toEqual([]);
  });

  it('Send now asks "Naan goes to the kitchen now" first, then sends a plain round (no hold)', async () => {
    const { m, r } = await screen({ answers: [sentAnswer('S1')] }, await notSentDraft());
    m.click(m.button('Send now', bar(m)));
    await flush(4);
    expect(r.calls).toEqual([]);
    expect(bar(m).textContent).toContain('Naan goes to the kitchen now');
    m.click(m.button('Send now', bar(m)));
    await flush(16);
    expect(r.calls).toHaveLength(1);
    expect(payloadOf(r.calls[0])).not.toHaveProperty('hold');
    expect(itemsOf(payloadOf(r.calls[0]))).toEqual(['I6']);
  });
});

// ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-32): the Sent dialog lists the held lines ("1 Roghni naan held · after karahi")
describe('[02b v1.0.45 DN-B48] the Sent dialog names what was held', () => {
  it('[02b v1.0.45 DN-B48] seated: the naan round held → "1 Roghni naan held · after karahi"; refused → not listed', async () => {
    const ok = await screen({ answers: [sentAnswer('A1'), sentAnswer('A2')] });
    tile(ok.m, 'Paye');
    tile(ok.m, 'Roghni naan');
    markAfter(ok.m);
    ok.m.click(ok.m.button('Send to G5'));
    await flush(16);
    expect(ok.m.container.querySelector('[data-held-lines]')?.textContent).toBe('1 Roghni naan held · after karahi');
    ok.m.unmount();
    const no = await screen({ answers: [sentAnswer('A1'), refused('ITEM_SOLD_OUT', { item_id: 'I6', available: 0 })] });
    tile(no.m, 'Paye');
    tile(no.m, 'Roghni naan');
    markAfter(no.m);
    no.m.click(no.m.button('Send to G5'));
    await flush(16);
    expect(no.m.text()).toContain('Sent');
    expect(no.m.container.querySelector('[data-held-lines]')).toBeNull();
    no.m.unmount();
  });

  it('[02b v1.0.45 DN-B48] a FREE table: once the naan round is held, the Sent dialog lists it', async () => {
    const { m } = await screen({ submitAnswers: [{ ok: true, data: { order_id: 'X', token: null, groups: [], lines: [], seating_id: 'SEAT_NEW' } }], answers: [sentAnswer('A2', 'SEAT_NEW')] }, createMemoryDraftStore(), true);
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(m.container.querySelector('[data-held-lines]')?.textContent).toBe('1 Roghni naan held · after karahi');
    m.unmount();
  });
});

describe('[02b v1.0.42 DN-G7 with DN-2] a FREE table: the first Send opens it, then the held naan round on the new seating', () => {
  it('SubmitOrder { open_table } without the naan; on its 2xx the held round goes to the queue with the new seating_id, table_id and bill_order_id = the first’s order_id', async () => {
    const { m, r } = await screen({ submitAnswers: [{ ok: true, data: { order_id: 'X', token: null, groups: [], lines: [], seating_id: 'SEAT_NEW' } }], answers: [sentAnswer('A2', 'SEAT_NEW')] }, createMemoryDraftStore(), true);
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.submits).toHaveLength(1);
    expect(itemsOf(r.submits[0]!)).toEqual(['I5']);
    expect(r.calls).toHaveLength(1);
    expect(payloadOf(r.calls[0])).toMatchObject({ order_type: 'dine_in', table_id: 'G5', seating_id: 'SEAT_NEW', bill_order_id: r.submits[0]!.order_id, hold: true });
    expect(itemsOf(payloadOf(r.calls[0]))).toEqual(['I6']);
  });

  it('the held round refused → its lines are kept as the new seating’s draft, "not sent"', async () => {
    const drafts = createMemoryDraftStore();
    const { m, r } = await screen({ submitAnswers: [{ ok: true, data: { order_id: 'X', token: null, groups: [], lines: [], seating_id: 'SEAT_NEW' } }], answers: [refused('ITEM_SOLD_OUT', { item_id: 'I6' })] }, drafts, true);
    tile(m, 'Paye');
    tile(m, 'Roghni naan');
    markAfter(m);
    m.click(m.button('Send to G5'));
    await flush(16);
    expect(r.calls).toHaveLength(1);
    const list = await drafts.list('DV1', 'ST1');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ seating_id: 'SEAT_NEW', table_id: 'G5', held: false });
    expect((list[0]!.cart as Cart).lines).toMatchObject([{ item_id: 'I6', after_karahi: true, not_sent: { code: 'ITEM_SOLD_OUT' } }]);
  });
});
