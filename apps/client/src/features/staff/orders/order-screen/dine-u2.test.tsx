import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount } from '../../../../../test/dom';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createContextSlot } from '../../shell/context-slot';
import { createMemoryDraftStore } from '../drafts/memory-drafts';
import type { SubmitOrderPayload } from '../contracts';
import { heldOnDevice } from './held-list';
import { DraftStoreContext, OrderScreen } from './OrderScreen';

// ⚠️ 02a-DINE U2 (02b v1.0.42 §3.12, §8 DN-2; 02a v1.1.14 DN-G2, §8 DN-6 – DN-10): the order screen of a FREE table
// (no ghost seating) and the dine-in order screen. The first Send is SubmitOrder { open_table } straight to the hub
// (never the queue): online only; its command_id and payload are stored before it is sent and resent unchanged
// (D32), so a lost answer never makes a second round or seating. Back goes to the floor (?floor= kept); the leave
// guard covers dine-in ("Keep it for T5"); the Send names the table; the table given away → OrderRefused.

const lockState = vi.hoisted(() => ({ banner: null as unknown, canSend: true, refs: [] as unknown[] }));
vi.mock('../../tables/lock/useTableLock', () => ({
  useTableLock: (ref: unknown) => {
    lockState.refs.push(ref);
    return { banner: lockState.banner, canSend: lockState.canSend, release: async () => {} };
  },
}));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
// the real offline bar (⚠️ 02b v1.0.62 DN-B84: its hint is checked here)
const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: (p: string) => nav.to.push(p) }));

const T = Date.UTC(2025, 9, 20, 15);

function cfg(): BranchConfig {
  const base = aBranchConfig();
  return { ...base, items: [...base.items, { ...base.items.find((i) => i.item_id === 'I2')!, item_id: 'I5', name: 'Paye', price_minor: 65_000 }] };
}

type Answer = { ok: true; data: Record<string, unknown> } | { ok: false; error: Record<string, unknown> };

interface Rig {
  submits: Array<{ payload: SubmitOrderPayload; commandId: string | undefined }>;
  enqueued: unknown[][];
  toasts: string[];
  answers: Answer[];
  tile: { seating_id: string | null; holder: { staff_id: string; name: string } | null; guest?: object };
  /** 02q H-5: the OpenTable calls; `may` = take-order-anywhere */
  opened?: unknown[];
  may?: boolean;
  online: boolean;
  slot: ReturnType<typeof createContextSlot>;
  /** the order ids on the tile's seating (`seating-orders`) */
  seatOrders?: string[];
  /** hostile H-4: the seating-orders read has no answer */
  ordersDown?: boolean;
  /** ⚠️ 02a v1.1.24 DN-75 (QA17-11): T5 joined to T6 (4 seats each), the party */
  joined?: { party: number };
  /** ⚠️ 02b v1.0.62 DN-B84: the table-map read has no answer (the hub is down) */
  mapDown?: boolean;
  /** ⚠️ 02b v1.0.62 DN-B85: the portrait tablet (the phone layout) */
  portrait?: boolean;
}

function shellWith(r: Rig) {
  const config = cfg();
  const enqueue = Object.assign(
    async (...a: unknown[]) => {
      r.enqueued.push(a);
      return { status: 'queued', entry_id: 'Q1' };
    },
    { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} },
  );
  const tile = () => ({ ...(r.tile.guest === undefined ? {} : { guest: r.tile.guest }), table_id: 'T5', seats: 4, seating_id: r.tile.seating_id, primary_table_id: r.joined === undefined ? null : 'T5', name: 'T5', joined_table_names: r.joined === undefined ? [] : ['T6'], holder: r.tile.holder, party_size: r.joined?.party ?? null });
  const tiles = () => (r.joined === undefined ? [tile()] : [tile(), { ...tile(), table_id: 'T6', name: 'T6', joined_table_names: ['T5'] }]);
  return {
    device: { token: 'tok', id: 'DV1', type: 'tablet' },
    live: createLiveBus(),
    config: { config: () => null, snapshot: () => config, refresh: async () => {}, subscribe: () => () => {}, dispose: () => {} },
    orders: {
      etaPreview: async () => ({ ok: false, error: { kind: 'network' } }),
      seatingOrders: async () => (r.ordersDown === true ? { ok: false, error: { kind: 'network' } } : { ok: true, data: { orders: (r.seatOrders ?? []).map((order_id) => ({ order_id })), total_minor: 0 } }),
      submitOrder: async (payload: SubmitOrderPayload, opts?: { commandId?: string }) => {
        r.submits.push({ payload, commandId: opts?.commandId });
        return r.answers.shift() ?? { ok: false, error: { kind: 'network' } };
      },
    },
    tables: { openTable: async (p: { seating_id: string }) => { r.opened?.push(p); return { ok: true, data: { seating_id: p.seating_id } }; }, tableMap: async () => r.mapDown === true ? { ok: false, error: { kind: 'network' } } : ({ ok: true, data: { as_of_seq: 1, floors: [{ floor_id: 'F1', name: 'Ground', zones: [{ zone_id: 'Z1', tables: tiles() }] }] } }) },
    toasts: { show: (x: { text: string }) => void r.toasts.push(x.text) },
    api: { command: async () => ({ ok: true, data: {} }) },
    permissions: { allowed: (p: string) => p !== 'take-order-anywhere' || r.may !== false, requiresApproval: () => false, resolution: () => ({ grant: 'allowed', scope: 'branch' }), scope: () => 'branch' },
    enqueue,
    contextSlot: r.slot,
    clock: { nowMs: () => T, utcOffsetMs: 5 * 3_600_000 },
    me: { staff_id: 'ST1', name: 'Bilal' },
    get online() {
      return r.online;
    },
    phone: false,
    portrait: r.portrait === true,
  } as unknown as Shell;
}

function rig(o: Partial<Rig> = {}): Rig {
  return { submits: [], enqueued: [], toasts: [], answers: [], tile: { seating_id: null, holder: null }, online: true, slot: createContextSlot(), ...o };
}

const mounted: Array<ReturnType<typeof mount>> = [];
async function screen(r: Rig, props: { id?: string; free?: { guests: number } | null; floor?: string } = {}, drafts = createMemoryDraftStore()) {
  const m = mount();
  mounted.push(m);
  const free = props.free === undefined ? { guests: 6 } : props.free;
  m.render(
    <ShellContext.Provider value={shellWith(r)}>
      <DraftStoreContext.Provider value={drafts}>
        <OrderScreen order_type="dine_in" id={props.id ?? 'T5'} {...(free === null ? {} : { free })} floor={props.floor ?? 'F1'} />
      </DraftStoreContext.Provider>
    </ShellContext.Provider>,
  );
  await flush(12);
  return { m, drafts };
}
const addPaye = (m: Awaited<ReturnType<typeof screen>>['m']) => m.click(m.container.querySelector<HTMLElement>('.mi[aria-label="Paye"]'));
const sent = { ok: true as const, data: { order_id: 'X', token: null, groups: [], lines: [], seating_id: 'SEAT_NEW' } };

afterEach(() => {
  for (const m of mounted.splice(0)) m.unmount();
  document.body.innerHTML = '';
  nav.to = [];
  lockState.banner = null;
  lockState.canSend = true;
  lockState.refs = [];
});

describe('[02b v1.0.42 DN-2; 02a v1.1.14 DN-G2] the first Send of a free table opens it (no ghost seating)', () => {
  it('online: SubmitOrder { open_table: { table_id, party_size } } straight to the hub with a command id — no table_id / seating_id, never the queue; "Send to T5"', async () => {
    const r = rig({ answers: [sent] });
    const { m, drafts } = await screen(r);
    addPaye(m);
    m.click(m.button('Send to T5'));
    await flush(12);
    expect(r.enqueued).toEqual([]);
    expect(r.submits).toHaveLength(1);
    const p = r.submits[0]!.payload;
    expect(p.open_table).toEqual({ table_id: 'T5', party_size: 6 });
    expect(p).not.toHaveProperty('table_id');
    expect(p).not.toHaveProperty('seating_id');
    expect(r.submits[0]!.commandId).toMatch(/^[0-9A-Z]{26}$/);
    expect(m.text()).toContain('Sent');
    expect(await drafts.list('DV1', 'ST1')).toEqual([]);
  });

  it('[02b v1.0.48 DN-B54] (QA14-26) no lock before the first Send; once it opened SEAT_NEW the lock hook holds that seating (it releases it when the screen closes, so "<name> ordering" clears)', async () => {
    const r = rig({ answers: [sent] });
    const { m } = await screen(r);
    expect(lockState.refs.at(-1)).toBeNull();
    addPaye(m);
    m.click(m.button('Send to T5'));
    await flush(12);
    expect(lockState.refs.at(-1)).toEqual({ table_id: 'T5', seating_id: 'SEAT_NEW' });
  });

  it('offline: Send stays off with "Needs the hub to seat T5"; nothing is sent or queued (D1-42)', async () => {
    const r = rig({ online: false });
    const { m } = await screen(r);
    addPaye(m);
    expect(m.text()).toContain('Needs the hub to seat T5');
    const send = m.button('Send to T5');
    expect(send.hasAttribute('disabled')).toBe(true);
    m.click(send);
    await flush(6);
    expect(r.submits).toEqual([]);
    expect(r.enqueued).toEqual([]);
  });

  it('a lost answer keeps the ids: the draft stores them before the send, "Send again" resends the same command_id and order (D32: never a second round)', async () => {
    // ⚠️ 02b v1.0.47 DN-B51 (QA13-2): no answer → re-checked at once by the same id; still none → "Not sent · Send again"
    const r = rig({ answers: [{ ok: false, error: { kind: 'network' } }, { ok: false, error: { kind: 'network' } }, sent] });
    const { m, drafts } = await screen(r);
    addPaye(m);
    m.click(m.button('Send to T5'));
    await flush(12);
    expect(r.submits).toHaveLength(2);
    expect(r.submits[1]!.commandId).toBe(r.submits[0]!.commandId);
    expect(m.text()).toContain('Not sent');
    const kept = (await drafts.list('DV1', 'ST1'))[0];
    expect(kept).toMatchObject({ free_table: true, table_id: 'T5', party_size: 6 });
    expect(kept?.inflight?.command_id).toBe(r.submits[0]!.commandId);
    expect(kept).not.toHaveProperty('seating_id');
    m.click(m.button('Send again'));
    await flush(12);
    expect(r.submits).toHaveLength(3);
    expect(r.submits[2]!.commandId).toBe(r.submits[0]!.commandId);
    expect(r.submits[2]!.payload).toEqual(r.submits[0]!.payload);
  });

  // ⚠️ 02b v1.0.48 DN-B53 (QA14-7 MAJOR): a cart kept after "Not sent" is never sent without a tap (was 02b v1.0.47
  // DN-B51: checked with the hub by its ids at once — a send that had never reached the hub went to the kitchen on reopen)
  const keptDraft = async () => {
    const drafts = createMemoryDraftStore();
    const payload = { order_id: 'O1', order_type: 'dine_in', open_table: { table_id: 'T5', party_size: 6 }, lines: [{ order_item_id: 'L1', item_id: 'I5', quantity: 1 }] } as unknown as SubmitOrderPayload;
    await drafts.put({ draft_id: 'D1', device_id: 'DV1', staff_id: 'ST1', order_type: 'dine_in', table_id: 'T5', free_table: true, party_size: 6, cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 1, options: [] }] }, updated_at: T, held: false, inflight: { command_id: 'C1', payload } });
    return { drafts, payload };
  };
  it('[02b v1.0.48 DN-B53, QA14-7] a reload with an in-flight Send restores it and sends nothing: "1 order not sent · Send / Discard"; Send sends the stored ids', async () => {
    const { drafts, payload } = await keptDraft();
    const r = rig({ answers: [sent] });
    const { m } = await screen(r, {}, drafts);
    await flush(12);
    expect(r.submits, 'QA14-7: never sent without a tap').toEqual([]);
    const bar = m.container.querySelector('[data-unsent]');
    expect(bar?.textContent).toContain('1 order not sent');
    m.click(m.button('Send', bar as HTMLElement));
    await flush(12);
    expect(r.submits).toEqual([{ payload, commandId: 'C1' }]);
    expect(m.container.querySelector('#send-t')?.textContent).toBe('Sent');
  });
  it('[02b v1.0.48 DN-B53, QA14-7] Discard drops the kept order: nothing sent, the draft removed, back to the floor', async () => {
    const { drafts } = await keptDraft();
    const r = rig({ answers: [sent] });
    const { m } = await screen(r, {}, drafts);
    await flush(8);
    m.click(m.button('Discard', m.container.querySelector<HTMLElement>('[data-unsent]')!));
    await flush(8);
    expect(r.submits).toEqual([]);
    expect(await drafts.list('DV1', 'ST1')).toEqual([]);
    expect(nav.to.at(-1)).toMatch(/^\/tables/);
  });
  it('[02b v1.0.48 DN-B53, hostile H-4] the read has no answer: "Not sure 1 order was sent" — no Discard, nothing sent; Check again → the hub answers → "1 order not sent"', async () => {
    const { drafts } = await keptDraft();
    const r = rig({ answers: [sent], tile: { seating_id: 'S1', holder: { staff_id: 'ST1', name: 'Bilal' } }, ordersDown: true });
    const { m } = await screen(r, {}, drafts);
    await flush(12);
    const bar = () => m.container.querySelector<HTMLElement>('[data-unsent]')!;
    expect(bar().getAttribute('data-unsent')).toBe('unsure');
    expect(bar().textContent).toContain('Not sure 1 order was sent');
    expect(bar().textContent).not.toContain('Discard');
    expect(r.submits).toEqual([]);
    r.ordersDown = false;
    m.click(m.button('Check again', bar()));
    await flush(12);
    expect(bar().textContent).toContain('1 order not sent');
    expect(bar().textContent).toContain('Discard');
    expect(r.submits).toEqual([]);
  });
  it('[02b v1.0.48 DN-B53, hostile H-4] Discard reads again first: the order reached the hub meanwhile → Sent (its stored answer), nothing dropped', async () => {
    const { drafts } = await keptDraft();
    const r = rig({ answers: [sent] });
    const { m } = await screen(r, {}, drafts);
    await flush(12);
    r.tile = { seating_id: 'S1', holder: { staff_id: 'ST1', name: 'Bilal' } };
    r.seatOrders = ['O1'];
    m.click(m.button('Discard', m.container.querySelector<HTMLElement>('[data-unsent]')!));
    await flush(12);
    expect(r.submits.map((x) => x.commandId)).toEqual(['C1']);
    expect(m.container.querySelector('#send-t')?.textContent).toBe('Sent');
    expect(nav.to.some((x) => /^\/tables/.test(x))).toBe(false);
  });
  it('[02b v1.0.48 DN-B53, QA14-7] the kept order already on the hub (the read shows it on the table\'s seating): Sent, no banner', async () => {
    const { drafts } = await keptDraft();
    const r = rig({ answers: [sent], tile: { seating_id: 'S1', holder: { staff_id: 'ST1', name: 'Bilal' } }, seatOrders: ['O1'] });
    const { m } = await screen(r, {}, drafts);
    await flush(12);
    expect(m.container.querySelector('[data-unsent]')).toBeNull();
    // the same command id: the hub answers its stored 2xx (D32) — nothing new reaches the kitchen
    expect(r.submits.map((x) => x.commandId)).toEqual(['C1']);
    expect(m.container.querySelector('#send-t')?.textContent).toBe('Sent');
  });

  it('someone seated T5 first (409 TABLE_NOT_FREE, not our order): "Ali just seated T5"; nothing sent, the cart kept', async () => {
    const r = rig({ answers: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_NOT_FREE', details: { table_id: 'T5' } } }] });
    const { m, drafts } = await screen(r);
    addPaye(m);
    r.tile = { seating_id: 'S_ALI', holder: { staff_id: 'ST2', name: 'Ali' } };
    m.click(m.button('Send to T5'));
    await flush(14);
    expect(r.toasts).toContain('Ali just seated T5');
    expect(m.text()).toContain('Ali just seated T5');
    expect((await drafts.list('DV1', 'ST1'))[0]?.cart).toMatchObject({ lines: [{ item_id: 'I5' }] });
  });

  describe('[02q H-5; QA P1-21] a guest\'s order opened T5 while the waiter was choosing', () => {
    const start = async (holder: { staff_id: string; name: string | null }, may = true) => {
      const r = rig({ answers: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_NOT_FREE', details: { table_id: 'T5', guest: { seating_id: 'S_G', line_count: 7, name: 'Hamza' } } } }], opened: [], may });
      const x = await screen(r);
      addPaye(x.m);
      r.tile = { seating_id: 'S_G', holder: holder as never, guest: { last_round_at: T, last_round_items: 2, items: 7, name: 'Hamza' } };
      x.m.click(x.m.button('Send to T5'));
      await flush(20);
      return { r, ...x };
    };

    it('nobody\'s table: says so, and "Add to it" takes the table and carries the cart to its order', async () => {
      const { r, m, drafts } = await start({ staff_id: 'unclaimed', name: null }, false);
      expect(m.text()).toContain('Hamza has ordered at T5 from the phone (7 items). Add your order to it?');
      m.click(m.button('Add to it'));
      m.click(m.button('Add to it')); // twice, quickly
      await flush(14);
      expect(r.opened).toEqual([{ table_id: 'T5', seating_id: 'S_G' }]);
      expect(await drafts.list('DV1', 'ST1')).toMatchObject([{ order_type: 'dine_in', seating_id: 'S_G', cart: { lines: [{ item_id: 'I5' }] } }]);
      expect(nav.to.at(-1)).toContain('S_G');
    });

    it('[02q-status Phase 4, lead 5] the table is his own: only the line with the guest\'s name, never "Bilal just seated T5"', async () => {
      const { r, m } = await start({ staff_id: 'ST1', name: 'Bilal' }, false);
      expect(m.text()).toContain('Hamza has ordered at T5 from the phone (7 items). Add your order to it?');
      expect(m.button('Add to it')).toBeTruthy();
      expect(m.text()).not.toContain('just seated');
      expect(r.toasts).toEqual([]);
    });

    it('QA P4-30: after a reload the unsent order waits for Resume: no "Add to it" before that, then it goes along', async () => {
      const drafts = createMemoryDraftStore();
      await drafts.put({ draft_id: 'D_H', device_id: 'DV1', staff_id: 'ST1', order_type: 'dine_in', table_id: 'T5', table_name: 'T5', free_table: true, party_size: 6, cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 1, options: [] }] }, updated_at: T, held: true });
      const r = rig({ opened: [], may: true, tile: { seating_id: 'S_G', holder: { staff_id: 'ST1', name: 'Bilal' }, guest: { last_round_at: T, last_round_items: 1, items: 1, name: 'Zara' } } as never });
      const { m } = await screen(r, {}, drafts);
      await flush(20);
      const bar = m.container.querySelector<HTMLElement>('[data-held-here]')!;
      expect(bar.textContent).toContain('1 order not sent');
      expect(m.text()).toContain('Zara has ordered at T5');
      expect(m.container.querySelector('[data-add-to-guests]')).toBeNull();
      m.click(m.button('Resume', bar));
      await flush(12);
      m.click(m.button('Add to it'));
      await flush(14);
      expect(await drafts.list('DV1', 'ST1')).toMatchObject([{ seating_id: 'S_G', cart: { lines: [{ item_id: 'I5' }] } }]);
    });

    it('with another order taker: who has it, the cart kept, no button', async () => {
      const { r, m, drafts } = await start({ staff_id: 'ST2', name: 'Ali' }, false);
      expect(r.toasts).toEqual([]);
      expect(m.text()).toContain('T5 has ordered from the phone and is with Ali. Tell Ali your 1 item; they are kept here.');
      expect(m.container.querySelector('[data-add-to-guests]')).toBeNull();
      expect(r.opened).toEqual([]);
      expect((await drafts.list('DV1', 'ST1'))[0]?.cart).toMatchObject({ lines: [{ item_id: 'I5' }] });
    });
  });

  it('the free table\'s draft is keyed by table (free_table), never by a seating; a seated screen never picks it up', async () => {
    const r = rig();
    const { m, drafts } = await screen(r);
    addPaye(m);
    await flush(6);
    const d = (await drafts.list('DV1', 'ST1'))[0];
    expect(d).toMatchObject({ order_type: 'dine_in', table_id: 'T5', free_table: true, party_size: 6 });
    expect(d).not.toHaveProperty('seating_id');
  });
});

describe('[02a v1.1.14 §8 DN-7, DN-9] the dine-in order screen: Back, leave guard, Send names the table', () => {
  it('the bar: "Table T5", "Ground · 6 guests · Bilal", the code, and "‹ Floor" to the floor it came from', async () => {
    const r = rig();
    await screen(r);
    // ⚠️ 02a v1.1.21 DN-66 (QA15 NIT): 6 guests at the 4-seat T5 warns in the bar too
    expect(r.slot.get()).toMatchObject({ label: 'Table T5', code: 'T5', sub: 'Ground · ⚠ 6 guests · 4 seats · Bilal', screen: 'dine_in', back_to: { route: '/tables?floor=F1', label: 'Floor' } });
  });

  // ⚠️ 02a v1.1.24 DN-75 (QA17-11 MINOR): joined tables count the joined seats everywhere — T5 + T6 (4 + 4) for 8
  it('[02a v1.1.24 DN-75] T5 joined to T6, 8 guests: the bar never warns "8 guests · 4 seats"', async () => {
    const r = rig({ tile: { seating_id: 'SEAT5', holder: { staff_id: 'ST1', name: 'Bilal' } }, joined: { party: 8 } });
    await screen(r, { id: 'SEAT5', free: null });
    const sub = (r.slot.get() as { sub?: string } | null)?.sub ?? '';
    expect(sub).toContain('8 guests');
    expect(sub).not.toContain('⚠');
    expect(sub).not.toContain('4 seats');
  });

  it('a seated table: Send is "Send to T5"; the cart has ×2 ×4 ×6 ×8 on the open line', async () => {
    const r = rig({ tile: { seating_id: 'SEAT5', holder: { staff_id: 'ST1', name: 'Bilal' } } });
    const { m } = await screen(r, { id: 'SEAT5', free: null });
    addPaye(m);
    expect(m.button('Send to T5')).toBeTruthy();
    m.click(m.container.querySelector<HTMLElement>('.ln__m'));
    expect(m.container.querySelector('.tk-qchips')?.textContent).toMatch(/×2.*×4.*×6.*×8/);
  });

  it('leaving with unsent lines asks "T5’s order isn’t sent" — Keep it for T5 holds the draft and goes to the floor', async () => {
    const r = rig();
    const { m, drafts } = await screen(r);
    addPaye(m);
    await flush(4);
    window.location.hash = '#/tables?floor=F1';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await flush(6);
    expect(m.text()).toContain('T5’s order isn’t sent');
    expect(m.text()).toContain('The table isn’t booked until you send.');
    m.click(m.button('Keep it for T5'));
    await flush(10);
    expect((await drafts.list('DV1', 'ST1')).map((d) => [d.held, d.free_table, d.table_id])).toEqual([[true, true, 'T5']]);
    expect(nav.to).toContain('/tables?floor=F1');
  });
});

describe('[QA D1-18] the dine-in cart shows its order note before Send', () => {
  it('a saved order note shows in the cart; the button reads "Edit note"', async () => {
    const drafts = createMemoryDraftStore();
    await drafts.put({ draft_id: 'D1', device_id: 'DV1', staff_id: 'ST1', order_type: 'dine_in', table_id: 'T5', free_table: true, party_size: 6, cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 1, options: [] }], order_note: 'Guest allergic to peanuts' }, updated_at: T, held: false });
    const { m } = await screen(rig(), {}, drafts);
    expect(m.container.querySelector('[data-note]')?.textContent).toContain('Guest allergic to peanuts');
    expect(m.button('Edit note')).toBeTruthy();
  });
});

describe('[02a v1.1.14 §8 DN-10] OrderRefused: the table was given to someone else while ordering', () => {
  const holder = (can_send: boolean) => ({ kind: 'holder_changed', table: 'T5', holder_name: 'Owais', can_send });

  it('without take-order-anywhere: "T5 was given to Owais", Keep as held, the manager note — no "Send it to Owais"', async () => {
    const r = rig({ tile: { seating_id: 'SEAT5', holder: { staff_id: 'ST9', name: 'Owais' } } });
    const { m, drafts } = await screen(r, { id: 'SEAT5', free: null });
    addPaye(m);
    lockState.banner = holder(false);
    lockState.canSend = false;
    addPaye(m); // a re-render reads the lock
    await flush(4);
    expect(m.text()).toContain('T5 was given to Owais');
    expect(m.text()).toContain('Only a manager can send to someone else’s table.');
    expect(m.text()).not.toContain('Send it to Owais');
    m.click(m.button('Keep as held'));
    await flush(10);
    expect(r.enqueued).toEqual([]);
    expect((await drafts.list('DV1', 'ST1')).map((d) => d.held)).toEqual([true]);
  });

  it('with take-order-anywhere: "Send it to Owais" sends the round', async () => {
    const r = rig({ tile: { seating_id: 'SEAT5', holder: { staff_id: 'ST9', name: 'Owais' } } });
    const { m } = await screen(r, { id: 'SEAT5', free: null });
    addPaye(m);
    lockState.banner = holder(true);
    addPaye(m);
    await flush(4);
    m.click(m.button('Send it to Owais'));
    await flush(10);
    expect(r.enqueued.map((c) => c[0])).toEqual(['SubmitOrder']);
  });

  // ⚠️ 02a v1.1.16 §8 (DN-26, test #130; review H-15, H-18): the cart is a held device draft at once, before any tap
  it('[02a #130] the table given away with a cart → a held device draft for that seating is stored before any tap; a reload lists it on this tablet (not reopened in the cart)', async () => {
    const r = rig({ tile: { seating_id: 'SEAT5', holder: { staff_id: 'ST9', name: 'Owais' } } });
    const { m, drafts } = await screen(r, { id: 'SEAT5', free: null });
    addPaye(m);
    await flush(4);
    expect((await drafts.list('DV1', 'ST1')).map((d) => d.held)).toEqual([false]);
    lockState.banner = holder(false);
    lockState.canSend = false;
    addPaye(m); // a re-render reads the lock (a second Paye: the cart as it is when the table goes)
    await flush(6);
    expect(m.text()).toContain('T5 was given to Owais');
    const [kept] = await drafts.list('DV1', 'ST1');
    expect(kept).toMatchObject({ held: true, order_type: 'dine_in', seating_id: 'SEAT5' });
    expect((kept!.cart as { lines: Array<{ item_id: string; quantity: number }> }).lines).toEqual([expect.objectContaining({ item_id: 'I5', quantity: 2 })]);
    expect(r.enqueued).toEqual([]);
    // a reload: listed on this tablet, never reopened in the seating's cart
    for (const x of mounted.splice(0)) x.unmount();
    expect((await heldOnDevice(drafts, 'DV1', 'ST1')).map((d) => d.seating_id)).toEqual(['SEAT5']);
    const again = await screen(r, { id: 'SEAT5', free: null }, drafts);
    expect(again.m.container.querySelectorAll('.cart li.ln')).toHaveLength(0);
  });
});

// ⚠️ 02b v1.0.62 DN-B84 (QA25T-5 MAJOR): Wi-Fi off with T5 free and a cart: the bar said Send still works while Send
// was off; back online Send stayed off. The bar tells the truth, the cart is kept, Send turns on by itself.
describe('[02b v1.0.62 DN-B84, QA25T-5] a free table offline → back online', () => {
  it('opened offline (no map answer): the free hint, Send off, the cart kept; the hub back → Send on with no tap elsewhere; one Send seats T5 with every line', async () => {
    const r = rig({ online: false, mapDown: true, answers: [sent] });
    const { m, drafts } = await screen(r);
    addPaye(m);
    addPaye(m);
    await flush(4);
    expect(m.container.querySelector('.warnbar small')?.textContent).toBe('Seating a new table needs the hub · rounds on seated tables wait here');
    expect(m.text()).not.toContain('Send still works');
    const off = [...m.container.querySelectorAll('button')].find((b) => /^Send/.test(b.textContent ?? ''));
    expect(off?.hasAttribute('disabled')).toBe(true);
    expect((await drafts.list('DV1', 'ST1'))[0]).toMatchObject({ free_table: true, table_id: 'T5', held: false });
    // the hub is back: the shell re-renders with online
    r.online = true;
    r.mapDown = false;
    m.render(
      <ShellContext.Provider value={shellWith(r)}>
        <DraftStoreContext.Provider value={drafts}>
          <OrderScreen order_type="dine_in" id="T5" free={{ guests: 6 }} floor="F1" />
        </DraftStoreContext.Provider>
      </ShellContext.Provider>,
    );
    await flush(12);
    expect(m.container.querySelector('.warnbar')).toBeNull();
    expect(m.text()).not.toContain('Needs the hub to seat T5');
    const send = m.button('Send to T5');
    expect(send.hasAttribute('disabled')).toBe(false);
    expect(r.submits).toEqual([]); // nothing is sent without a tap
    m.click(send);
    await flush(12);
    expect(r.submits).toHaveLength(1);
    expect(r.submits[0]!.payload.lines.reduce((n, l) => n + (l.quantity ?? 0), 0)).toBe(2);
  });
});

// ⚠️ 02b v1.0.62 DN-B85 (QA25T-10): the portrait cart had no Hold (landscape has one)
describe('[02b v1.0.62 DN-B85, QA25T-10] the portrait cart holds', () => {
  it('portrait, free T5 with Paye: the bar has Hold (off on an empty cart); Hold keeps it as a held draft of T5, nothing sent', async () => {
    const r = rig({ portrait: true });
    const { m, drafts } = await screen(r);
    const hold = () => m.container.querySelector<HTMLButtonElement>('.sbar [data-sbar-hold]');
    expect(hold()).not.toBeNull();
    expect(hold()!.disabled).toBe(true);
    m.click(m.container.querySelector('.ptabs button'));
    await flush(2);
    addPaye(m);
    await flush(2);
    expect(hold()!.disabled).toBe(false);
    m.click(hold());
    await flush(12);
    expect(r.submits).toEqual([]);
    const kept = await drafts.list('DV1', 'ST1');
    expect(kept.filter((d) => d.held)).toHaveLength(1);
    expect(kept.find((d) => d.held)).toMatchObject({ free_table: true, table_id: 'T5' });
  });
});
