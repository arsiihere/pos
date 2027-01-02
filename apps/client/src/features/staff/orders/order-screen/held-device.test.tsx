import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount } from '../../../../../test/dom';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import type { Draft } from '../contracts';
import { createMemoryDraftStore } from '../drafts/memory-drafts';
import { DraftStoreContext } from './OrderScreen';
import { Held, heldOverTakeaway, heldSummary } from './Held';

// 02b-TK C2-5 (02b v1.0.24 §8 Held; frame HeldDrawer; 02b-tk CHANGES §3 "Held: per counter"; ruling R3): the held
// drafts of a device are shared by everyone signed in on it, with who held them and when; the customer's name and phone
// masked for anyone without view-customer-contact.

const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: (p: string) => nav.to.push(p) }));

const T = Date.UTC(2026, 10, 24, 8, 16); // 1:16 PM hub time (UTC offset 5 h)
const base = aBranchConfig();
const config = { ...base, items: [...base.items, { ...base.items.find((i) => i.item_id === 'I2')!, item_id: 'I5', name: 'Naan', price_minor: 4_000 }] };

const draft = (o: Partial<Draft>): Draft => ({
  draft_id: 'D1',
  device_id: 'DV1',
  staff_id: 'ST1',
  order_type: 'takeaway',
  cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 2, options: [] }] },
  updated_at: T,
  held: true,
  ...o,
});

function shellWith(grants: Record<string, unknown> = {}) {
  return {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    live: createLiveBus(),
    api: { roster: async () => ({ ok: true, data: { staff: [{ staff_id: 'ST2', display_name: 'Zain', locked_until: null }], active_session: null } }) },
    config: { config: () => null, snapshot: () => config, subscribe: () => () => {} },
    orders: { seatingOrders: async () => ({ ok: true, data: { orders: [], total_minor: 0 } }) },
    permissions: createPermissions(grants as never),
    clock: { nowMs: () => T, utcOffsetMs: 5 * 3_600_000 },
    me: { staff_id: 'ST1', name: 'Sana' },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
}

async function seeded() {
  const drafts = createMemoryDraftStore();
  await drafts.put(draft({ draft_id: 'MINE', updated_at: T - 60_000 }));
  await drafts.put(draft({ draft_id: 'ZAIN', staff_id: 'ST2', cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 1, options: [] }], takeaway: { customer_name: 'Usman', phone: '03001234567' } } }));
  await drafts.put(draft({ draft_id: 'ZAIN_TABLE', staff_id: 'ST2', order_type: 'dine_in', seating_id: 'SE1', table_id: 'TB1' }));
  await drafts.put(draft({ draft_id: 'OTHER_DEVICE', device_id: 'DV2' }));
  return drafts;
}

function render(drafts: ReturnType<typeof createMemoryDraftStore>, shell: Shell, drawer = false, onClose?: () => void) {
  const m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <DraftStoreContext.Provider value={drafts}>
        {drawer ? <Held drawer onClose={onClose} /> : <Held />}
      </DraftStoreContext.Provider>
    </ShellContext.Provider>,
  );
  return m;
}

describe('[02b-TK C2-5] held drafts per device', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    nav.to = [];
  });

  it('[02b §8 Held; frame HeldDrawer] everyone on the device sees its held takeaways, with who held them and when; another\'s table order and another device\'s stay out', async () => {
    const m = render(await seeded(), shellWith());
    await flush();
    const rows = [...m.container.querySelectorAll('.ql')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('by Zain');
    expect(rows[0]!.textContent).toContain('held 1:16 PM');
    expect(rows[1]!.textContent).toContain('by Sana');
    expect(rows[1]!.textContent).toContain('held 1:15 PM');
    expect(m.text()).toContain('Everyone on this counter sees these.');
    m.unmount();
  });

  it('[R3] without view-customer-contact the name and phone are masked; with it they show as typed', async () => {
    const masked = render(await seeded(), shellWith());
    await flush();
    const first = masked.container.querySelector('.ql')!;
    expect(first.querySelector('b')!.textContent).toBe('Takeaway · U•••');
    expect(first.textContent).toContain('••• 4567');
    expect(first.textContent).not.toContain('Usman');
    expect(first.textContent).not.toContain('0300');
    masked.unmount();
    const open = render(await seeded(), shellWith({ 'view-customer-contact': { grant: 'allowed', scope: 'branch' } }));
    await flush();
    const row = open.container.querySelector('.ql')!;
    expect(row.querySelector('b')!.textContent).toBe('Takeaway · Usman');
    expect(row.textContent).toContain('03001234567');
    open.unmount();
  });

  it.each([true, false])('[20 QA T-5] a held delivery with nothing of the caller yet is a Delivery, never a Takeaway (drawer: %s)', async (drawer) => {
    const drafts = createMemoryDraftStore();
    await drafts.put(draft({ draft_id: 'DLV', order_type: 'delivery', updated_at: T }));
    const m = render(drafts, shellWith(), drawer);
    await flush();
    expect(m.container.querySelector(drawer ? '.tk-held__row b bdi' : '.ql b[dir="auto"]')!.textContent).toBe('Delivery');
    m.unmount();
  });

  it('[02b-TK C2-5] Resume of another person\'s held takeaway makes it the resumer\'s open draft and opens it', async () => {
    const drafts = await seeded();
    const m = render(drafts, shellWith());
    await flush();
    m.click(m.button('Resume', m.container.querySelector('.ql')!));
    await flush();
    expect(nav.to).toEqual(['/order/takeaway/ZAIN']);
    const mine = await drafts.list('DV1', 'ST1');
    expect(mine.find((d) => d.draft_id === 'ZAIN')).toMatchObject({ staff_id: 'ST1', held: false });
    m.unmount();
  });

  it('[02b-TK C2-5] Discard of another person\'s held takeaway drops it', async () => {
    const drafts = await seeded();
    const m = render(drafts, shellWith());
    await flush();
    m.click(m.button('Discard', m.container.querySelector('.ql')!));
    await flush();
    m.click(m.button('Throw away', m.container.querySelector('[data-held-discard-ask]')!)); // ⚠️ R-5: confirm first
    await flush();
    expect(m.container.querySelectorAll('.ql')).toHaveLength(1);
    expect((await drafts.listDevice!('DV1')).map((d) => d.draft_id).sort()).toEqual(['MINE', 'ZAIN_TABLE']);
    m.unmount();
  });

  it('[02b-TK L-CLIENT-6b item 2; frame HeldDrawer] from the takeaway screen Held is a right drawer: "Held on this counter · n", the item summary, "Held {time} · by {name}", Resume, a trash button, and "not in the kitchen"', async () => {
    const closed: number[] = [];
    const m = render(await seeded(), shellWith({ 'view-customer-contact': { grant: 'allowed', scope: 'branch' } }), true, () => closed.push(1));
    await flush();
    const drawer = m.container.querySelector('.tk-drawer.tk-held')!;
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(drawer.querySelector('h2')!.textContent).toBe('Held on this counter · 2');
    const rows = [...drawer.querySelectorAll('.tk-held__row')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.querySelector('b')!.textContent).toBe('Usman · Rs 40');
    expect(rows[0]!.textContent).toContain('Naan');
    expect(rows[0]!.textContent).toContain('Held 1:16 PM · by Zain');
    expect(rows[1]!.textContent).toContain('2× Naan');
    expect(rows[0]!.querySelector('.tk-btn--primary')!.textContent).toBe('Resume');
    expect(rows[0]!.querySelector('.tk-held__trash')!.getAttribute('aria-label')).toBe('Throw away · Usman');
    expect(drawer.textContent).toContain('Held orders are not in the kitchen. Resume one to send it.');
    m.click(rows[0]!.querySelector<HTMLButtonElement>('.tk-held__trash')!);
    await flush();
    // ⚠️ R-5 (owner, QA R3-12): the trash asks first — nothing is thrown away until it is confirmed
    const ask = document.body.querySelector<HTMLElement>('[data-held-discard-ask]');
    expect(ask?.textContent).toContain('Throw away this held order?');
    // ⚠️ 12 v1.6 (QA R3-20): the staff dialog (box, scrim, real buttons) — never the owner pages' unstyled ConfirmDialog
    expect(ask?.querySelector('.scrim .dlg[role="dialog"]')).not.toBeNull();
    expect([...ask!.querySelectorAll<HTMLButtonElement>('.acts button')].map((b) => [b.textContent, b.className])).toEqual([
      ['Cancel', 'btn'],
      ['Throw away', 'btn btn--danger'],
    ]);
    expect(drawer.querySelectorAll('.tk-held__row')).toHaveLength(2);
    m.click([...ask!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Throw away')!);
    await flush();
    expect(drawer.querySelectorAll('.tk-held__row')).toHaveLength(1);
    m.click(m.container.querySelector<HTMLButtonElement>('.tk-held .tk-x')!);
    expect(closed).toEqual([1]);
    m.unmount();
  });

  it('[02b-TK L-CLIENT-6b item 2] the drawer only over the takeaway screen; the summary names the lines with their counts', () => {
    expect(heldOverTakeaway('/takeaway')).toBe(true);
    expect(heldOverTakeaway('/order/takeaway/D1')).toBe(true);
    expect(heldOverTakeaway('/tables')).toBe(false);
    expect(heldOverTakeaway(null)).toBe(false);
    expect(heldSummary(config, { lines: [{ key: 'a', item_id: 'I5', quantity: 4, options: [] }, { key: 'b', item_id: 'I2', quantity: 1, options: [] }] })).toBe('4× Naan · Mutton Karahi');
  });
});

describe('[BUG-24; 02b v1.0.30 QK-7] a mixed Urdu / English / emoji name keeps its own order', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });
  const mixed = 'علی Khan 🍔';
  for (const drawer of [false, true]) {
    it(`${drawer ? 'the Held drawer' : 'the Held list'}: the name is its own isolated run (bdi), apart from "Takeaway"`, async () => {
      const drafts = createMemoryDraftStore();
      await drafts.put(draft({ draft_id: 'MIX', cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 1, options: [] }], takeaway: { customer_name: mixed } } }));
      const m = render(drafts, shellWith({ 'view-customer-contact': { grant: 'allowed', scope: 'branch' } }), drawer);
      await flush();
      const iso = [...m.container.querySelectorAll('bdi')].filter((b) => b.textContent === mixed);
      expect(iso).toHaveLength(1);
      m.unmount();
    });
  }
});

// ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-25): the Held screen — a Back, each dine-in draft named with its stored table, rows that
// do not squash (the grid's first cell is the row's icon), "Everyone on this counter" only on a counter
describe('[02b v1.0.45 DN-B42] the Held screen', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    nav.to = [];
  });
  const tablet = () => ({ ...shellWith(), device: { token: 'tok', id: 'DV1', type: 'tablet' } }) as unknown as Shell;

  it('[02b v1.0.45 DN-B42] a tablet says "Held on this device", never "Everyone on this counter"', async () => {
    const m = render(await seeded(), tablet());
    await flush();
    expect(m.text()).toContain('Held on this device');
    expect(m.text()).not.toContain('Everyone on this counter');
    m.unmount();
  });

  it('[02b v1.0.45 DN-B42] a dine-in draft is named with its stored table ("T1 · Round 1") after the seating is gone; each row has its icon cell', async () => {
    const drafts = createMemoryDraftStore();
    await drafts.put(draft({ draft_id: 'T1', order_type: 'dine_in', seating_id: 'GONE', table_id: 'TB1', table_name: 'T1' }));
    const m = render(drafts, tablet());
    await flush();
    const row = m.container.querySelector('.ql')!;
    expect(row.querySelector('b')!.textContent).toBe('T1 · Round 1');
    expect(row.firstElementChild!.classList.contains('ql__ic')).toBe(true);
    m.unmount();
  });

  it('[02b v1.0.45 DN-B42] Back goes to the floor; Resume of a dine-in draft carries its table in the route', async () => {
    const drafts = createMemoryDraftStore();
    await drafts.put(draft({ draft_id: 'T1', order_type: 'dine_in', seating_id: 'SE1', table_id: 'TB1', table_name: 'T1' }));
    const m = render(drafts, tablet());
    await flush();
    m.click(m.container.querySelector<HTMLElement>('[data-held-back]'));
    expect(nav.to).toEqual(['/tables']);
    m.click(m.button('Resume'));
    await flush();
    expect(nav.to[1]).toBe('/order/dine_in/SE1?table=TB1');
    m.unmount();
  });
});
