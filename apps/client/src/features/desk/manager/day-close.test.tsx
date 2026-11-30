import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import type { ManagerData } from '../data/manager-types';
import { DayClose, type DayCloseProps } from './DayClose';

// 05 v1.0.43 DU-24 (frames DayCloseChecklist, DayCloseReady, DayCloseDone, DayCloseUrdu; CHANGES D-14, D-22, D-25;
// GAPS G-5): every blocker at once with its fix in place, the card settlement row per machine (05 v1.0.41 DB-5 /
// DB-28, a blocker), wallet payments to verify and PRA as warnings; Close the day only when all are green, then type
// CLOSE. A guard the check did not show (the hub's 409 DAY_CLOSE_BLOCKED, its guard order) turns its row red.

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 10, 28, 9, 4);
const EXITS = { closeShift: true, ownShift: true, bill: true, requests: true, reports: true };
let m: Mounted;
let data: ManagerFixture;
let nav: ReturnType<typeof vi.fn<(path: string) => void>>;
let toast: ReturnType<typeof vi.fn<(t: { text: string; tone: 'ok' | 'warn' }) => void>>;
beforeEach(() => {
  m = mount();
  nav = vi.fn<(path: string) => void>();
  toast = vi.fn<(t: { text: string; tone: 'ok' | 'warn' }) => void>();
  data = createManagerFixture();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
async function screen(over: Partial<DayCloseProps> & { with?: ManagerData } = {}) {
  const { with: d, ...rest } = over;
  m.render(<DayClose data={d ?? data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} meName="Imran" exits={EXITS} {...rest} />);
  await flush(8);
}
function typeInto(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const checks = () => $$('.dk-check').map((c) => [c.className.replace('dk-check dk-check--', ''), c.querySelector('b')!.textContent, c.querySelector('small')?.textContent ?? null]);

describe('[05 v1.0.43 DU-24; D-14] every blocker at once (frame DayCloseChecklist)', () => {
  it('the seven rows in order with their state; Close the day off with the count; today so far beside', async () => {
    await screen();
    expect($('.dk-h h1')!.textContent).toBe('Close the day · 28 Nov');
    expect($('.dk-h p')!.textContent).toBe('Everything below must be green. Fix each one here — the day closes only when all are done.');
    expect(checks()).toEqual([
      ['ok', 'Void requests', 'None waiting'],
      ['bad', 'Open shifts', '1 still open — each person counts their drawer'],
      ['bad', 'Cash differences to sign off', '1 waiting'],
      ['bad', 'Orders not paid', '3 still open'],
      ['bad', 'Card machine settlement', 'Type the machine’s settlement total'],
      ['warn', 'Wallet payments to verify', '4 not ticked — they carry to tomorrow'],
      ['warn', 'PRA invoices', '3 still sending — they go after the close too'],
    ]);
    const close = m.button('Close the day · 4 to fix');
    expect(close.getAttribute('aria-disabled')).toBe('true');
    m.click(close);
    await flush(2);
    expect(data.calls).toEqual([]);
    expect($$('.dk-side .dk-kv').map((k) => k.textContent)).toEqual(['Sales after returnsRs 284,650', 'Bills paid132', 'CardRs 48,200', 'Still openRs 7,694']);
  });

  it('each fix in place: Close this shift (another person’s → that shift), Answer → Requests', async () => {
    await screen();
    const subs = $$('.dk-sub');
    expect(subs[0]!.textContent).toBe('Sana · Shift since 12:45 PM · drawerClose this shift');
    m.click(m.button('Close this shift'));
    expect(nav).toHaveBeenLastCalledWith('/shift?shift_id=SH-SANA');
    expect(subs[1]!.textContent).toBe('Ali · Short Rs 550 · Wrong change givenAnswer');
    m.click(m.button('Answer'));
    expect(nav).toHaveBeenLastCalledWith('/requests');
  });

  it('my own open shift opens as My shift', async () => {
    await screen({ meName: 'Sana' });
    m.click(m.button('Close this shift'));
    expect(nav).toHaveBeenLastCalledWith('/shift');
  });

  it('orders not paid: the bills with due and open time; Carry to tomorrow → reason → CarryOverOrders; the row turns green', async () => {
    await screen();
    expect($('.dk-sub__inline')!.textContent).toContain('T3Rs 5,104');
    m.click(m.button('Carry to tomorrow'));
    expect($('.tk-dlg h2')!.textContent).toBe('Carry 3 orders to tomorrow');
    const go = $$('.tk-dlg__acts button')[1]!;
    expect(go.getAttribute('aria-disabled')).toBe('true');
    m.click(m.button('Still eating'));
    m.click($$('.tk-dlg__acts button')[1]!);
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'CarryOverOrders', payload: { order_ids: ['O-T3', 'O-T12', 'O-66'], reason_code: 'table_still_seated' } }]);
    expect(checks()[3]).toEqual(['ok', 'Orders not paid', 'All paid or carried to tomorrow']);
    expect(m.button('Close the day · 3 to fix')).toBeTruthy();
  });

  it('[DB-5 / DB-28] card machine: POS total, the machine total typed (short / extra live), Enter records it; the row turns green', async () => {
    await screen();
    const card = $$('.dk-sub').find((s) => s.textContent!.includes('POS card total'))!;
    expect(card.textContent).toContain('POS card total Rs 48,200'); // the frame's space
    typeInto(card.querySelector('input')!, '47600');
    expect(card.querySelector('.tk-chip--danger')!.textContent).toBe('Short Rs 600');
    // DB-28: a difference needs its reason — Enter without one sends nothing and asks for it
    m.key(card.querySelector('input'), 'Enter');
    await flush(4);
    expect(data.calls).toEqual([]);
    expect(card.querySelector('[role="alert"]')!.textContent).toBe('Write why first');
    typeInto(card.querySelector<HTMLInputElement>('input[aria-label="Note"]')!, 'tip paid on card');
    m.key(card.querySelector('input'), 'Enter');
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { machine_id: 'card', machine_total_minor: 4_760_000, note: 'tip paid on card' } }]);
    expect(checks()[4]).toEqual(['ok', 'Card machine settlement', 'Card machine settlement']);
  });

  it('[05 v1.0.47 QA-4, F40 F53] two machines: each row names its machine; POS 2,846 typed 2,846 = match; "2845.50" is refused on screen (never stripped to 284550)', async () => {
    const base = await data.dayCheck();
    const two: ManagerData = {
      ...data,
      dayCheck: async () =>
        base.ok
          ? {
              ok: true,
              data: {
                ...base.data,
                card: [
                  { machine_id: 'CM1', name: 'Card machine', machine_name: 'Counter 1 machine', pos_total_minor: 284_600, machine_total_minor: null, difference_minor: null, flagged: false },
                  { machine_id: 'CM2', name: 'Card machine', machine_name: 'Counter 2 machine', pos_total_minor: 284_600, machine_total_minor: null, difference_minor: null, flagged: false },
                ],
              },
            }
          : base,
    };
    await screen({ with: two });
    const rows = $$('.dk-sub').filter((s) => s.textContent!.includes('POS card total'));
    expect(rows.map((r) => r.querySelector('[data-machine]')!.textContent)).toEqual(['Counter 1 machine', 'Counter 2 machine']);
    expect(rows[0]!.textContent).toContain('Counter 1 machine · POS card total Rs 2,846');
    const input = rows[0]!.querySelector('input')!;
    typeInto(input, '2845.50');
    expect(input.value).toBe('2845.50'); // as typed, never stripped
    expect(rows[0]!.querySelector('[data-whole-rupees]')!.textContent).toBe('Whole rupees only — no paisa');
    expect(rows[0]!.querySelector('.tk-chip')).toBeNull(); // no "Extra Rs 281,705"
    expect(rows[0]!.textContent).not.toContain('281,705');
    m.key(input, 'Enter');
    await flush(4);
    expect(data.calls).toEqual([]);
    typeInto(input, '2846');
    expect(rows[0]!.querySelector('[data-whole-rupees]')).toBeNull();
    expect(rows[0]!.querySelector('.tk-chip--danger, .tk-chip--warn')).toBeNull(); // matches: no Short / Extra — ⚠️ 05 v1.0.50 QD-10: "Matches" instead
    expect(rows[0]!.querySelector('[data-match]')!.textContent).toBe('Matches');
    m.key(input, 'Enter');
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { machine_id: 'CM1', machine_total_minor: 284_600 } }]);
  });

  it('[05 v1.0.47 QA-3, F39] two open shifts (Ali, Sana) from the hub: blocked with their names, never "All counted"', async () => {
    const base = await data.dayCheck();
    const open: ManagerData = {
      ...data,
      dayCheck: async () =>
        base.ok
          ? { ok: true, data: { ...base.data, shifts: [{ shift_id: null, staff_name: 'Ali', opened_at: null, is_drawer: false }, { shift_id: null, staff_name: 'Sana', opened_at: null, is_drawer: false }] } }
          : base,
    };
    await screen({ with: open, meName: 'Imran' });
    expect(checks()[1]).toEqual(['bad', 'Open shifts', '2 still open — each person counts their drawer']);
    const sub = $$('.dk-sub').find((s) => s.textContent!.includes('Ali'))!;
    expect([...sub.querySelectorAll(':scope > div')].map((d) => d.textContent)).toEqual(['Ali', 'Sana']);
    expect(m.text()).not.toContain('All counted');
  });

  it('[05 v1.0.47 QA-3, F39] the hub’s open_shifts rows name the drawer; another person’s shift opens by its id', async () => {
    const base = await data.dayCheck();
    const open: ManagerData = {
      ...data,
      dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, shifts: [{ shift_id: 'SH-ALI', staff_name: 'Ali', opened_at: null, is_drawer: true, drawer_name: 'Counter 2' }] } } : base),
    };
    await screen({ with: open, meName: 'Imran' });
    const sub = $$('.dk-sub').find((s) => s.textContent!.includes('Ali'))!;
    expect(sub.querySelector(':scope > div')!.textContent).toBe('Ali · Counter 2Close this shift');
    m.click(m.button('Close this shift', sub));
    expect(nav).toHaveBeenLastCalledWith('/shift?shift_id=SH-ALI');
  });

  it('[05 v1.0.47 QA-13, F42] a day whose invoices PRA does not need: "Not needed", never "All sent" or "sending"', async () => {
    data.setScenario('ready');
    const base = await data.dayCheck();
    await screen({ with: { ...data, dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, fiscal_pending: 0, fiscal_not_needed: true } } : base) } });
    expect(checks()[6]).toEqual(['ok', 'PRA invoices', 'Not needed']);
    expect(m.text()).not.toMatch(/All sent|sending/);
  });

  it('[DB-28] the machine total matching the POS total records with no note field', async () => {
    await screen();
    const card = $$('.dk-sub').find((s) => s.textContent!.includes('POS card total'))!;
    typeInto(card.querySelector('input')!, '48200');
    expect(card.querySelector('input[aria-label="Note"]')).toBeNull();
    m.key(card.querySelector('input'), 'Enter');
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { machine_id: 'card', machine_total_minor: 4_820_000 } }]);
  });

  it('[G-5] orders not paid from §6.2 alone (not the hub’s list) warn with the bills and no Carry; the hub decides at Close', async () => {
    data.setScenario('ready');
    const base = await data.dayCheck();
    const open: ManagerData = {
      ...data,
      dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, unbilled: [{ order_ids: [], identifier: 'T3', due_minor: 510_400, open_minutes: 34, confirmed: false }] } } : base),
    };
    await screen({ with: open });
    expect(checks()[3]).toEqual(['warn', 'Orders not paid', '1 still open']);
    expect($('.dk-sub__inline')!.textContent).toContain('T3Rs 5,104');
    expect(m.container.textContent).not.toContain('Carry to tomorrow');
    expect($('.dk-zone h2')!.textContent).toBe('End of day');
  });

  it('[DB-28] 409 DAY_CLOSE_BLOCKED card_settlement_missing reads the machines again (their row turns red)', async () => {
    data.setScenario('ready');
    let reads = 0;
    const base = data.dayCheck;
    const hub: ManagerData = {
      ...data,
      dayCheck: async () => {
        reads++;
        const c = await base();
        return reads === 1 || !c.ok ? c : { ok: true, data: { ...c.data, card: c.data.card.map((x) => ({ ...x, machine_total_minor: null, difference_minor: null })) } };
      },
      closeDay: async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'DAY_CLOSE_BLOCKED', details: { reason: 'card_settlement_missing', machine_ids: ['card'], count: 1 } } }),
    };
    await screen({ with: hub });
    typeInto($('.dk-fld input') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(10);
    expect(reads).toBe(2);
    expect(checks()[4]).toEqual(['bad', 'Card machine settlement', 'Type the machine’s settlement total']);
  });
});

describe('[05 v1.0.43 DU-24; D-14] all green → type CLOSE (frames DayCloseReady, DayCloseDone)', () => {
  it('the End of day zone; the button only after CLOSE; CloseBusinessDay; Day closed with its report no.; print again', async () => {
    data.setScenario('ready');
    await screen();
    expect($('.dk-zone h2')!.textContent).toBe('End of day');
    expect($('.dk-fld label')!.textContent).toBe('Type CLOSE to confirm');
    const go = () => m.button('Close day 28 Nov · print day report');
    expect(go().getAttribute('aria-disabled')).toBe('true');
    typeInto($('.dk-fld input') as HTMLInputElement, 'close');
    expect(($('.dk-fld input') as HTMLInputElement).value).toBe('CLOSE');
    expect(go().getAttribute('aria-disabled')).toBeNull();
    m.click(go());
    await flush(10);
    expect(data.calls).toEqual([{ kind: 'CloseBusinessDay', payload: {} }]);
    expect($('.tk-empty b')!.textContent).toBe('Day 28 Nov closed');
    expect($('.tk-empty p')!.textContent).toBe('Day report no. 214 is printing. Tomorrow starts when someone starts the day.');
    m.click(m.button('Print again'));
    await flush(4);
    expect(data.calls.at(-1)).toEqual({ kind: 'PrintReport', payload: { doc: 'z_report', ref_id: '2026-11-28' } });
    m.click(m.button('Closed days'));
    expect(nav).toHaveBeenLastCalledWith('/days');
  });

  it('a guard the check did not show (409 DAY_CLOSE_BLOCKED unbilled_orders): its row turns red with the bills; CLOSE typed again', async () => {
    data.setScenario('ready');
    const hub: ManagerData = {
      ...data,
      closeDay: async () => ({
        ok: false,
        error: { kind: 'api', status: 409, code: 'DAY_CLOSE_BLOCKED', details: { reason: 'unbilled_orders', count: 1, orders: [{ order_id: 'O-9', order_ids: ['O-9'], identifier: 'T9', due_minor: 288_000, placed_at: NOW - 3_600_000, open_minutes: 60 }] } },
      }),
    };
    await screen({ with: hub });
    typeInto($('.dk-fld input') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(8);
    expect(checks()[3]).toEqual(['bad', 'Orders not paid', '1 still open']);
    expect($('.dk-sub__inline')!.textContent).toContain('T9Rs 2,880');
    expect(m.button('Close the day · 1 to fix').getAttribute('aria-disabled')).toBe('true');
  });

  it('nothing to close (not_open): says so', async () => {
    data.setScenario('ready');
    const hub: ManagerData = { ...data, closeDay: async () => ({ ok: true, data: { business_date: null, opened_at: null, closed_at: null, changed: false, reason: 'not_open' } }) };
    await screen({ with: hub });
    typeInto($('.dk-fld input') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(8);
    expect(m.text()).toContain('No day is open to close.');
  });

  it('offline: Close the day off, nothing sent (B12)', async () => {
    data.setScenario('ready');
    await screen({ online: false });
    typeInto($('.dk-fld input') as HTMLInputElement, 'CLOSE');
    const go = m.button('Close day 28 Nov · print day report');
    expect(go.getAttribute('aria-disabled')).toBe('true');
    m.click(go);
    await flush(4);
    expect(data.calls).toEqual([]);
  });
});

describe('[05 v1.0.43 DU-29] Urdu RTL (frame DayCloseUrdu)', () => {
  it('the drawn texts from the Urdu table', async () => {
    setLanguage('ur');
    await screen();
    expect($('.dk-h h1')!.textContent).toBe('دن بند کریں · 28 Nov');
    expect($$('.dk-check b')[1]!.textContent).toBe('کھلی شفٹیں');
    expect(m.button('دن بند کریں · 4 ٹھیک کرنا باقی')).toBeTruthy();
  });
});
