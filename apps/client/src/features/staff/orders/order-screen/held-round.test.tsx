import { setLanguage } from '../../../../i18n';
import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount } from '../../../../../test/dom';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import type { EnqueueResult } from '../../tables/contracts';
import { createMemoryDraftStore } from '../drafts/memory-drafts';
import { DraftStoreContext, OrderScreen } from './OrderScreen';

// ⚠️ 02b v1.0.38 S6b (lead 2026-12-01, QA4 R4-4): Hold on a round for an EXISTING open bill goes to the hub as a held
// round (SubmitOrder { hold: true }, queued like any command) — never a device draft that Paid can't see. QA: Owais
// held Round 2 on T14 (Paye); it never reached the bill. A table with no bill yet keeps the device draft; an old local
// round for a table whose bill is now paid is never attached ("This bill was paid — round not added").

// the lock banner the hook reports (a frame: the hub released the lock on Paid); the stub draws a marker for it
const lk = vi.hoisted(() => ({ banner: null as null | { kind: string; table: string } }));
vi.mock('../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: lk.banner, canSend: true, release: async () => {} }) }));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: ({ state }: { state: { kind: string } | null }) => (state === null ? null : <div data-lock-banner={state.kind} />) }));
vi.mock('../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));
const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: (p: string) => nav.to.push(p) }));

const T = Date.UTC(2025, 9, 20, 15);
const SEAT = 'SEAT_T14';

function cfg(): BranchConfig {
  const base = aBranchConfig();
  return { ...base, items: [...base.items, { ...base.items.find((i) => i.item_id === 'I2')!, item_id: 'I5', name: 'Paye', price_minor: 65_000 }] };
}

function shellWith(o: { answer: EnqueueResult; orders: Array<{ billed: boolean }>; calls: unknown[][]; toasts: string[]; reads: { n: number } }) {
  const config = cfg();
  const enqueue = Object.assign(
    async (...a: unknown[]) => {
      o.calls.push(a);
      return o.answer;
    },
    { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} },
  );
  const tile = { table_id: 'T14', seating_id: SEAT, primary_table_id: null, name: 'T14', joined_table_names: [] };
  return {
    device: { token: 'tok', id: 'DV1', type: 'tablet' },
    live: createLiveBus(),
    config: { config: () => null, snapshot: () => config, refresh: async () => {}, subscribe: () => () => {}, dispose: () => {} },
    orders: {
      etaPreview: async () => ({ ok: false, error: { kind: 'network' } }),
      seatingOrders: async () => (o.reads.n += 1, { ok: true, data: { orders: o.orders.map((x, i) => ({ order_id: `R${i + 1}`, cancelled: false, billed: x.billed, lines: [] })), total_minor: 0 } }),
    },
    tables: { tableMap: async () => ({ ok: true, data: { as_of_seq: 1, floors: [{ floor_id: 'F', zones: [{ zone_id: 'Z1', tables: [tile] }] }] } }) },
    toasts: { show: (x: { text: string }) => void o.toasts.push(x.text) },
    api: { command: async () => ({ ok: true, data: {} }) },
    permissions: { allowed: () => true, requiresApproval: () => false, resolution: () => ({ grant: 'allowed', scope: 'branch' }), scope: () => 'branch' },
    enqueue,
    clock: { nowMs: () => T, utcOffsetMs: 5 * 3_600_000 },
    me: { staff_id: 'ST1', name: 'Owais' },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
}

/** the screens of the running test, unmounted after it: React's scheduled work never outlives the test file's DOM
 *  (CI flake: "ReferenceError: window is not defined" in performWorkOnRootViaSchedulerTask after the file ended) */
const mounted: Array<ReturnType<typeof mount>> = [];
afterEach(() => {
  for (const m of mounted.splice(0)) m.unmount();
});

/**
 * Flake fix (lead 9 Dec, held-round.test.tsx on a loaded runner): wait for a condition, never a fixed number of flushes —
 * a busy machine may need more turns (draft store, seating read) before the screen is ready or the answer is drawn.
 */
async function until(cond: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if (await cond()) return;
    await flush(1);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
  throw new Error(`held-round: never ${what}`);
}

async function screen(o: { answer: EnqueueResult; orders: Array<{ billed: boolean }> }, drafts = createMemoryDraftStore()) {
  const calls: unknown[][] = [];
  const toasts: string[] = [];
  const reads = { n: 0 };
  const m = mount();
  mounted.push(m);
  m.render(
    <ShellContext.Provider value={shellWith({ ...o, calls, toasts, reads })}>
      <DraftStoreContext.Provider value={drafts}>
        <OrderScreen order_type="dine_in" id={SEAT} />
      </DraftStoreContext.Provider>
    </ShellContext.Provider>,
  );
  await flush(12);
  // the screen is ready: the menu drawn and the table's bill read (Send / Hold read it)
  await until(() => m.container.querySelector('.mi[aria-label="Paye"]') !== null && reads.n > 0, 'the screen ready');
  await flush(4);
  return { m, calls, toasts, drafts };
}

describe('[02b v1.0.38 S6b] Hold on a round for an existing open bill', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    nav.to = [];
  });

  it('QA: Owais holds Round 2 (Paye) on T14 → SubmitOrder { hold: true } to the hub — no device draft; offline it is queued: "Held · not sent to hub yet"', async () => {
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [{ billed: false }] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Hold'));
    await until(() => s.toasts.includes('Held · not sent to hub yet'), 'the queued toast');
    expect(s.calls.map((c) => c[0])).toEqual(['SubmitOrder']);
    const payload = s.calls[0]![1] as { hold?: boolean; order_type: string; seating_id: string; lines: unknown[] };
    expect(payload).toMatchObject({ hold: true, order_type: 'dine_in', seating_id: SEAT });
    expect(payload.lines).toHaveLength(1);
    expect(await s.drafts.list('DV1', 'ST1')).toEqual([]);
    expect(s.toasts).toContain('Held · not sent to hub yet');
  });

  it('[02b v1.0.45 DN-B38] a plain Hold is not naan after karahi: no after_karahi on the payload', async () => {
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [{ billed: false }] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Hold'));
    await until(() => s.calls.length > 0, 'the hold sent');
    expect(s.calls[0]![1]).toMatchObject({ hold: true });
    expect(s.calls[0]![1]).not.toHaveProperty('after_karahi');
  });

  it('the hub took it: "Held on the bill — not sent to the kitchen"; back to the table', async () => {
    const s = await screen({ answer: { status: 'sent', result: { order_id: 'R2', token: null, groups: [], lines: [] } }, orders: [{ billed: false }] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Hold'));
    await until(() => s.toasts.includes('Held on the bill — not sent to the kitchen') && nav.to.length > 0, 'the held toast');
    expect(s.toasts).toContain('Held on the bill — not sent to the kitchen');
    expect(nav.to.length).toBeGreaterThan(0);
  });

  it('the bill was paid meanwhile (409 BILL_NOT_OPEN closed): "This bill was paid — round not added"; the cart stays, nothing attached', async () => {
    const s = await screen({ answer: { status: 'refused', error: { kind: 'api', status: 409, code: 'BILL_NOT_OPEN', details: { bill_id: null, state: 'closed' } } } as EnqueueResult, orders: [{ billed: false }] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Hold'));
    await until(() => s.toasts.includes('This bill was paid — round not added'), 'the paid toast');
    expect(s.toasts).toContain('This bill was paid — round not added');
    // the cart stays on the screen (its working copy, never a held round): a normal Send starts a new bill
    expect((await s.drafts.list('DV1', 'ST1')).filter((d) => d.held)).toEqual([]);
    expect(s.m.container.querySelector('.cart')?.textContent ?? s.m.text()).toContain('Paye');
  });

  it('a table with no bill yet: Hold stays a device draft (no hub command)', async () => {
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Hold'));
    await until(async () => (await s.drafts.list('DV1', 'ST1')).length > 0, 'the device draft');
    expect(s.calls).toEqual([]);
    expect((await s.drafts.list('DV1', 'ST1')).map((d) => d.held)).toEqual([true]);
  });

  it('an old local round for T14 whose bill is now paid: "This bill was paid — round not added" with Discard / Start a new bill — never attached', async () => {
    const drafts = createMemoryDraftStore();
    await drafts.put({ draft_id: 'OLD', device_id: 'DV1', staff_id: 'ST1', order_type: 'dine_in', seating_id: SEAT, table_id: 'T14', cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 1, options: [] }] }, updated_at: T - 60_000, held: false });
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [{ billed: true }] }, drafts);
    const notice = s.m.container.querySelector<HTMLElement>('[data-held-paid]');
    expect(notice?.textContent).toContain('This bill was paid — round not added');
    expect(s.calls).toEqual([]);
    s.m.click(s.m.button('Discard', notice!));
    await until(async () => (await drafts.list('DV1', 'ST1')).length === 0, 'the draft discarded');
    expect(await drafts.list('DV1', 'ST1')).toEqual([]);
  });
});

// ⚠️ 02b v1.0.39 S6b-5 / 05 v1.0.54 R5-1 (QA5 BLOCKER): a round is tied to the bill the tablet saw. QA: Owais started a
// round on T4 + T5, the desk paid, Owais tapped Send → "Sent" and a NEW bill (QAS000019 Halwa Puri, QAS000031 Paye).
describe('[02b v1.0.39 S6b-5; 05 v1.0.54 R5-1] the round carries the bill the tablet saw', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    nav.to = [];
    lk.banner = null;
  });
  const paid = { status: 'refused', error: { kind: 'api', status: 409, code: 'BILL_NOT_OPEN', details: { bill_id: null, state: 'closed' } } } as EnqueueResult;

  it('Send on a table with an open bill sends bill_order_id (the open bill on the screen); Hold too', async () => {
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [{ billed: false }] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Hold'));
    await until(() => s.calls.length > 0, 'the hold sent');
    expect(s.calls[0]![1]).toMatchObject({ hold: true, bill_order_id: 'R1' });
    const t = await screen({ answer: { status: 'queued', entry_id: 'Q2' }, orders: [{ billed: false }] });
    t.m.click(t.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    t.m.click(t.m.button('Send'));
    await until(() => t.calls.length > 0, 'the round sent');
    expect(t.calls[0]![0]).toBe('SubmitOrder');
    expect(t.calls[0]![1]).toMatchObject({ bill_order_id: 'R1' });
    expect(t.calls[0]![1]).not.toHaveProperty('hold');
  });

  it('a table with no bill yet: no bill_order_id (the first round opens the bill)', async () => {
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Send'));
    await until(() => s.calls.length > 0, 'the round sent');
    expect(s.calls[0]![1]).not.toHaveProperty('bill_order_id');
  });

  it('QA replay: the desk paid meanwhile → Send refused 409 → "This bill was paid — round not added" + Discard / Start a new bill; never "Sent"; Start a new bill sends WITHOUT bill_order_id', async () => {
    const s = await screen({ answer: paid, orders: [{ billed: false }] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Send'));
    await until(() => s.m.container.querySelector('[data-held-paid]') !== null, 'the paid notice');
    const notice = s.m.container.querySelector<HTMLElement>('[data-held-paid]');
    expect(notice?.textContent).toContain('This bill was paid — round not added');
    expect(s.m.text()).not.toMatch(/\bSent\b/);
    expect(s.m.container.querySelector('.cart')?.textContent ?? s.m.text()).toContain('Paye');
    s.m.click(s.m.button('Start a new bill', notice!));
    await until(() => s.calls.length === 2, 'the new bill sent');
    expect(s.calls).toHaveLength(2);
    expect(s.calls[1]![1]).not.toHaveProperty('bill_order_id');
  });

  // QA5-1 on CI: the hub releases the table lock on Paid; its floating "Your table was released · Keep as draft" covered
  // "Start a new bill" whenever the release frame landed before the tap. The paid notice owns that moment.
  for (const when of ['before the tap', 'between the tap and the hub answer'] as const) {
    it(`the lock released on Paid (${when}): no lock banner over the paid notice; Start a new bill sends the round`, async () => {
      lk.banner = when === 'before the tap' ? { kind: 'released_by', table: 'T14' } : null;
      const s = await screen({ answer: paid, orders: [{ billed: false }] });
      s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
      s.m.click(s.m.button('Send'));
      if (when !== 'before the tap') lk.banner = { kind: 'released_by', table: 'T14' };
      await until(() => s.m.container.querySelector('[data-held-paid]') !== null, 'the paid notice');
      const notice = s.m.container.querySelector<HTMLElement>('[data-held-paid]');
      expect(notice?.textContent).toContain('This bill was paid — round not added');
      expect(s.m.container.querySelector('[data-lock-banner]')).toBeNull();
      s.m.click(s.m.button('Start a new bill', notice!));
      await until(() => s.calls.length === 2, 'the new bill sent');
      expect(s.calls).toHaveLength(2);
      expect(s.calls[1]![1]).not.toHaveProperty('bill_order_id');
    });
  }

  it('Discard after the refusal throws the round away', async () => {
    const s = await screen({ answer: paid, orders: [{ billed: false }] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    s.m.click(s.m.button('Send'));
    await until(() => s.m.container.querySelector('[data-held-paid]') !== null, 'the paid notice');
    s.m.click(s.m.button('Discard', s.m.container.querySelector<HTMLElement>('[data-held-paid]')!));
    await until(async () => (await s.drafts.list('DV1', 'ST1')).length === 0 && nav.to.length > 0, 'the round discarded');
    expect(await s.drafts.list('DV1', 'ST1')).toEqual([]);
    expect(nav.to.length).toBeGreaterThan(0);
  });
});

// ⚠️ 02b v1.0.62 DN-B83 (QA25T-2 MAJOR): sign out, Switch user or the idle lock take the screen away without the leave
// guard — a dine-in cart is held with its table (was takeaway only), so the floor, Held and Open orders show it
describe('[02b v1.0.62 DN-B83, QA25T-2] the screen goes with the person: a dine-in cart is held with its table', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    nav.to = [];
    window.history.replaceState(null, '', '#');
  });

  it('T14 with Paye, the screen unmounts on its own route → one held draft on SEAT_T14 with the Paye line', async () => {
    window.history.replaceState(null, '', `#/order/dine_in/${SEAT}`);
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    await flush(4);
    s.m.unmount();
    await flush(4);
    const kept = await s.drafts.list('DV1', 'ST1');
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ held: true, order_type: 'dine_in', seating_id: SEAT, cart: { lines: [{ quantity: 1 }] } });
  });

  it('[owner ruling R-3; QA R3-11] a language switch (the shell remounts on the same route) holds nothing: the order stays open', async () => {
    window.history.replaceState(null, '', `#/order/dine_in/${SEAT}`);
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    await flush(4);
    setLanguage('ur');
    try {
      s.m.unmount();
      await flush(4);
    } finally {
      setLanguage('en');
    }
    const kept = await s.drafts.list('DV1', 'ST1');
    expect(kept.map((d) => d.held)).toEqual([false]);
    expect(kept[0]).toMatchObject({ cart: { lines: [{ quantity: 1 }] } });
    // the new shell (the other language) opens the same order with its line
    const again = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [] }, s.drafts);
    await flush(4);
    expect(again.m.container.querySelector('.cart')?.textContent).toContain('Paye');
    again.m.unmount();
  });

  it('a navigation away (the route changed: the leave guard asked) holds nothing', async () => {
    window.history.replaceState(null, '', `#/order/dine_in/${SEAT}`);
    const s = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [] });
    s.m.click(s.m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
    await flush(4);
    window.history.replaceState(null, '', '#/tables');
    s.m.unmount();
    await flush(4);
    expect((await s.drafts.list('DV1', 'ST1')).map((d) => d.held)).toEqual([false]);
  });
});

// ⚠️ 02b v1.0.62 DN-B86 (QA25T-18, lead ruling): "Start a new bill" on a paid table keeps the seating's round numbering
// ("Round 2"), but the cart header says it is a new bill
describe('[02b v1.0.62 DN-B86, QA25T-18] a paid seating\'s next round: "New bill · Round n"', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    nav.to = [];
  });
  it('T14 paid (its one round billed): the header reads "New bill · Round 2"; an open bill reads "Order · Round 2"', async () => {
    const paid = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [{ billed: true }] });
    expect(paid.m.container.querySelector('.cart__head h2')?.textContent).toBe('New bill· Round 2');
    paid.m.unmount();
    const open = await screen({ answer: { status: 'queued', entry_id: 'Q1' }, orders: [{ billed: false }] });
    expect(open.m.container.querySelector('.cart__head h2')?.textContent).toBe('Order· Round 2');
  });
});
