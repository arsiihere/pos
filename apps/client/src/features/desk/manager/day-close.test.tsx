import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import type { ManagerData } from '../data/manager-types';
import { ShellContext } from '../../staff/shell/hooks';
import { DayClose, type DayCloseProps } from './DayClose';

// 05 v1.0.43 DU-24 (frames DayCloseChecklist, DayCloseReady, DayCloseDone, DayCloseUrdu; CHANGES D-14, D-22, D-25;
// GAPS G-5): every blocker at once with its fix in place, the card total row per card METHOD (⚠️ 05 v1.0.50 S1;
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
/** `app`: ⚠️ 12r v0.12 SW-3, the branch's rider app is on */
async function screen(over: Partial<DayCloseProps> & { with?: ManagerData; app?: boolean } = {}) {
  const { with: d, app = false, ...rest } = over;
  const page = <DayClose data={d ?? data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} meName="Imran" exits={EXITS} {...rest} />;
  m.render(app ? <ShellContext.Provider value={{ config: { subscribe: () => () => {}, snapshot: () => ({ delivery: { rider_app_enabled: true } }) } } as never}>{page}</ShellContext.Provider> : page);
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
      ['ok', 'Requests waiting for a manager', 'None waiting'], // ⚠️ 05 v1.0.57 P6 (R6-8): every waiting request
      ['bad', 'Open shifts', '1 still open — each person counts their drawer'],
      ['bad', 'Cash differences to sign off', '1 waiting'],
      ['bad', 'Orders not paid', '3 still open'],
      ['bad', 'Card totals', 'Type the total of each card method'], // ⚠️ 05 v1.0.50 S1: per card method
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

  // ⚠️ 05 v1.0.50 S1 (replaces the DB-5 machine row and QA-4's two machines): one row per card METHOD; it saves on Enter,
  // on blur (Tab out) and on its Save button; a difference needs its reason; a matching total turns the row green
  const cardRows = () => $$('[data-card-method]');
  const twoMethods = async (): Promise<ManagerData> => {
    const base = await data.dayCheck();
    let card = [
      { mode_id: 'card_hbl', name: 'Card · HBL', pos_total_minor: 284_600, typed_total_minor: null as number | null, difference_minor: null as number | null, flagged: false },
      { mode_id: 'card_meezan', name: 'Card · Meezan', pos_total_minor: 120_000, typed_total_minor: null as number | null, difference_minor: null as number | null, flagged: false },
    ];
    return {
      ...data,
      dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, card } } : base),
      recordCardSettlement: async (p) => {
        data.calls.push({ kind: 'RecordCardSettlement', payload: p });
        card = card.map((c) => (c.mode_id === p.mode_id ? { ...c, typed_total_minor: p.typed_total_minor, difference_minor: p.typed_total_minor - c.pos_total_minor, flagged: p.typed_total_minor !== c.pos_total_minor } : c));
        const row = card.find((c) => c.mode_id === p.mode_id)!;
        return { ok: true, data: { business_date: '2026-11-28', mode_id: p.mode_id, pos_total_minor: row.pos_total_minor, typed_total_minor: p.typed_total_minor, difference_minor: row.difference_minor!, flagged: row.flagged } };
      },
    };
  };

  // ⚠️ 05 v1.0.117 CT-1 (rider QA R-85): green "All card totals entered" while the row below said "Short Rs 1,575"
  it('[05 v1.0.117 CT-1] card money came in after the total was typed: the row is red, names the difference and asks again; the same total can be saved with a reason', async () => {
    const base = await data.dayCheck();
    let row = { mode_id: 'card', name: 'Card', pos_total_minor: 285_500, typed_total_minor: 128_000, difference_minor: -157_500, flagged: true, changed_since_typed: true as boolean | undefined };
    const d: ManagerData = {
      ...data,
      dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, card: [row] } } : base),
      recordCardSettlement: async (p) => {
        data.calls.push({ kind: 'RecordCardSettlement', payload: p });
        row = { ...row, typed_total_minor: p.typed_total_minor, difference_minor: p.typed_total_minor - row.pos_total_minor, changed_since_typed: undefined };
        return { ok: true, data: { business_date: '2026-11-28', mode_id: 'card', pos_total_minor: row.pos_total_minor, typed_total_minor: p.typed_total_minor, difference_minor: row.difference_minor, flagged: true } };
      },
    };
    await screen({ with: d });
    const card = () => cardRows()[0]!;
    expect(checks()[4]).toEqual(['bad', 'Card totals', 'Type the total of each card method']);
    expect(card().querySelector('.tk-chip--danger')!.textContent).toBe('Short Rs 1,575');
    expect(card().querySelector('[data-card-changed]')!.textContent).toBe('The card total has changed since the slip total was typed. Type the total again.');
    expect(card().querySelector('input')!.value).toBe('1280');
    typeInto(card().querySelector<HTMLInputElement>('input[aria-label="Note"]')!, 'second machine');
    m.click(m.button('Save', card()));
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card', typed_total_minor: 128_000, note: 'second machine' } }]);
    expect(checks()[4]).toEqual(['ok', 'Card totals', 'All card totals entered']);
    expect(card().querySelector('[data-card-changed]')).toBeNull();
  });

  it('[05 v1.0.50 S1; DB-28] a card method: POS total, the slip total typed (short / extra live), Enter without a reason asks for it; with it records; the row stays with its total', async () => {
    await screen();
    const card = cardRows()[0]!;
    expect(card.textContent).toContain('Card · POS total Rs 48,200');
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
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card', typed_total_minor: 4_760_000, note: 'tip paid on card' } }]);
    expect(checks()[4]).toEqual(['ok', 'Card totals', 'All card totals entered']);
    expect(cardRows()[0]!.querySelector('input')!.value).toBe('47600');
    expect(cardRows()[0]!.classList.contains('dk-sub--ok')).toBe(false); // a difference is not a match
  });

  it('[05 v1.0.50 S1, R3-10] settlement per method: an untyped method blocks; Tab out of the total saves it; the Save button saves the other; matches turn green', async () => {
    await screen({ with: await twoMethods() });
    expect(cardRows().map((r) => r.querySelector('[data-machine]')!.textContent)).toEqual(['Card · HBL', 'Card · Meezan']);
    expect(checks()[4]).toEqual(['bad', 'Card totals', 'Type the total of each card method']);
    // HBL: typed, then Tab (the input loses focus) — saved on blur
    const hbl = cardRows()[0]!.querySelector('input')!;
    act(() => hbl.focus());
    typeInto(hbl, '2846');
    act(() => hbl.blur());
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card_hbl', typed_total_minor: 284_600 } }]);
    expect(cardRows()[0]!.classList.contains('dk-sub--ok')).toBe(true);
    expect(cardRows()[0]!.querySelector('.tk-chip--ok')!.textContent).toBe('Matches');
    // still one method untyped: the row stays red
    expect(checks()[4]).toEqual(['bad', 'Card totals', 'Type the total of each card method']);
    // Meezan: typed, then Save
    typeInto(cardRows()[1]!.querySelector('input')!, '1200');
    m.click(m.button('Save', cardRows()[1]!));
    await flush(8);
    expect(data.calls[1]).toEqual({ kind: 'RecordCardSettlement', payload: { mode_id: 'card_meezan', typed_total_minor: 120_000 } });
    expect(cardRows()[1]!.classList.contains('dk-sub--ok')).toBe(true);
    expect(checks()[4]).toEqual(['ok', 'Card totals', 'All card totals entered']);
    // a blur with nothing new saves nothing again
    const again = cardRows()[1]!.querySelector('input')!;
    act(() => again.focus());
    act(() => again.blur());
    await flush(4);
    expect(data.calls).toHaveLength(2);
  });

  it('[05 v1.0.50 S1, R3-10] a blur on a total with a difference and no reason waits for the reason (nothing sent, no alert); the note\'s blur then saves', async () => {
    await screen({ with: await twoMethods() });
    const row = cardRows()[1]!;
    const input = row.querySelector('input')!;
    act(() => input.focus());
    typeInto(input, '1190');
    act(() => input.blur());
    await flush(4);
    expect(data.calls).toEqual([]);
    expect(row.querySelector('[role="alert"]')).toBeNull();
    const note = row.querySelector<HTMLInputElement>('input[aria-label="Note"]')!;
    act(() => note.focus());
    typeInto(note, 'slip torn');
    act(() => note.blur());
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card_meezan', typed_total_minor: 119_000, note: 'slip torn' } }]);
  });

  it('[05 v1.0.47 QA-4, F53; 05 v1.0.50 S1] "2845.50" is refused on screen (never stripped to 284550); POS 2,846 typed 2,846 = match', async () => {
    await screen({ with: await twoMethods() });
    const row = cardRows()[0]!;
    expect(row.textContent).toContain('Card · HBL · POS total Rs 2,846');
    const input = row.querySelector('input')!;
    typeInto(input, '2845.50');
    expect(input.value).toBe('2845.50'); // as typed, never stripped
    expect(row.querySelector('[data-whole-rupees]')!.textContent).toBe('Whole rupees only — no paisa');
    expect(row.querySelector('.tk-chip')).toBeNull(); // no "Extra Rs 281,705"
    expect(row.textContent).not.toContain('281,705');
    m.key(input, 'Enter');
    await flush(4);
    expect(data.calls).toEqual([]);
    typeInto(input, '2846');
    expect(row.querySelector('[data-whole-rupees]')).toBeNull();
    m.key(input, 'Enter');
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card_hbl', typed_total_minor: 284_600 } }]);
  });

  // ⚠️ 05 v1.0.74 QA16-17 (MINOR): "Not sent yet: T13 · 3 × Roghni Naan" only appeared after tapping Carry to tomorrow
  it('[05 v1.0.74 QA16-17] a held round is named in the checklist up front (the X\'s held list), before Carry or Close', async () => {
    const base = await data.dayCheck();
    const held = [{ identifier: 'T13', lines: [{ name: 'Roghni Naan', units: 3 }] }];
    await screen({ with: { ...data, dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, unbilled: [{ order_ids: ['o13'], identifier: 'T13', due_minor: 35_800, open_minutes: 40, confirmed: true }], held } } : base) } });
    expect(m.container.querySelector('[data-check-row="unbilled"] + .dk-sub [data-held-list]')!.textContent).toBe('Not sent yet: T13 · 3 × Roghni Naan. Send now or Remove from bill on the Cash desk first.');
    expect(data.calls).toEqual([]);
  });

  it('[05 v1.0.50 S1] the card check off (no card method asked): no Card totals row', async () => {
    const base = await data.dayCheck();
    await screen({ with: { ...data, dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, card: [] } } : base) } });
    expect(checks().map((c) => c[1])).not.toContain('Card totals');
    expect(cardRows()).toEqual([]);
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

  it('[DB-28; 05 v1.0.50 S1] the typed total matching the POS total records with no note field', async () => {
    await screen();
    const card = cardRows()[0]!;
    typeInto(card.querySelector('input')!, '48200');
    expect(card.querySelector('input[aria-label="Note"]')).toBeNull();
    m.key(card.querySelector('input'), 'Enter');
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card', typed_total_minor: 4_820_000 } }]);
  });

  // ⚠️ 05 v1.0.52 QA4-25 (R4-25): red from the start (was: orange until Close was tried); Carry still waits for the hub's list
  it('[G-5; 05 v1.0.52 QA4-25 R4-25] orders not paid from §6.2 alone are RED from the start with the bills; no Carry until the hub names them', async () => {
    data.setScenario('ready');
    const base = await data.dayCheck();
    const open: ManagerData = {
      ...data,
      dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, unbilled: [{ order_ids: [], identifier: 'T3', due_minor: 510_400, open_minutes: 34, confirmed: false }] } } : base),
    };
    await screen({ with: open });
    expect(checks()[3]).toEqual(['bad', 'Orders not paid', '1 still open']);
    expect($('.dk-sub__inline')!.textContent).toContain('T3Rs 5,104');
    expect(m.container.textContent).not.toContain('Carry to tomorrow');
    // ⚠️ 05 v1.0.65 QA10-8 (R10-8): the Close button says "1 to fix" from the start (was: pressable, then flipped)
    expect($('.dk-zone')).toBeNull();
    expect(m.container.textContent).toMatch(/1 to fix/);
  });

  it('[DB-28; 05 v1.0.50 S1] 409 DAY_CLOSE_BLOCKED card_settlement_missing reads the card methods again (their row turns red)', async () => {
    data.setScenario('ready');
    let reads = 0;
    const base = data.dayCheck;
    const hub: ManagerData = {
      ...data,
      dayCheck: async () => {
        reads++;
        const c = await base();
        return reads === 1 || !c.ok ? c : { ok: true, data: { ...c.data, card: c.data.card.map((x) => ({ ...x, typed_total_minor: null, difference_minor: null })) } };
      },
      closeDay: async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'DAY_CLOSE_BLOCKED', details: { reason: 'card_settlement_missing', mode_ids: ['card'], count: 1 } } }),
    };
    await screen({ with: hub });
    typeInto($('.dk-fld input') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(10);
    expect(reads).toBe(2);
    expect(checks()[4]).toEqual(['bad', 'Card totals', 'Type the total of each card method']);
  });

  // ⚠️ 12 v1.6 R3-28 note (owner ruling 2026-12-21 21:20; amends 05 DB-5 / DB-28 / S1): a card method with card refunds
  // today asks for the slip's two lines — "Card sales (slip)" and "Card refunds (slip)", both positive — matched each
  const refundsOnly = async (): Promise<ManagerData> => {
    const base = await data.dayCheck();
    type Row = { mode_id: string; name: string; pos_total_minor: number; typed_total_minor: number | null; difference_minor: number | null; flagged: boolean; pos_sales_minor: number; pos_refunds_minor: number; typed_sales_minor: number | null; typed_refunds_minor: number | null };
    let card: Row[] = [
      { mode_id: 'card', name: 'Card', pos_total_minor: -130_000, typed_total_minor: null, difference_minor: null, flagged: false, pos_sales_minor: 0, pos_refunds_minor: 130_000, typed_sales_minor: null, typed_refunds_minor: null },
    ];
    return {
      ...data,
      dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, card } } : base),
      recordCardSettlement: async (p) => {
        data.calls.push({ kind: 'RecordCardSettlement', payload: p });
        const refunds = p.typed_refunds_minor ?? 0;
        const net = p.typed_total_minor - refunds;
        card = card.map((c) => (c.mode_id === p.mode_id ? { ...c, typed_total_minor: net, difference_minor: net - c.pos_total_minor, flagged: net !== c.pos_total_minor, typed_sales_minor: p.typed_total_minor, typed_refunds_minor: refunds } : c));
        const row = card[0]!;
        return { ok: true, data: { business_date: '2026-12-21', mode_id: p.mode_id, pos_total_minor: row.pos_total_minor, typed_total_minor: net, difference_minor: row.difference_minor!, flagged: row.flagged } };
      },
    };
  };

  it("[12 v1.6 R3-28] QA's DR-0003: card refunds only (POS −Rs 1,300): two lines, Card sales (slip) POS Rs 0 and Card refunds (slip) POS Rs 1,300; typing 1300 turns the row green, Save records sales 0 + refunds 1,300 with no reason", async () => {
    await screen({ with: await refundsOnly() });
    const row = cardRows()[0]!;
    const sales = row.querySelector<HTMLInputElement>('input[aria-label="Card · Card sales (slip)"]')!;
    const refunds = row.querySelector<HTMLInputElement>('input[aria-label="Card · Card refunds (slip)"]')!;
    expect(row.querySelector('[data-card-line="sales"]')!.textContent).toContain('Card sales (slip) · POS total Rs 0');
    expect(row.querySelector('[data-card-line="refunds"]')!.textContent).toContain('Card refunds (slip) · POS total Rs 1,300');
    expect(sales.value).toBe('0'); // POS Rs 0 starts at 0 (QA14-28)
    typeInto(refunds, '1300');
    expect(row.querySelector('.tk-chip--danger, .tk-chip--warn')).toBeNull(); // no false "Extra Rs 2,600"
    expect(row.textContent).not.toContain('2,600');
    const save = m.button('Save', row);
    expect(save.getAttribute('aria-disabled')).not.toBe('true');
    m.click(save);
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card', typed_total_minor: 0, typed_refunds_minor: 130_000 } }]);
    expect(cardRows()[0]!.classList.contains('dk-sub--ok')).toBe(true);
    expect(cardRows()[0]!.querySelector('.tk-chip--ok')!.textContent).toBe('Matches');
    expect(checks()[4]).toEqual(['ok', 'Card totals', 'All card totals entered']);
  });

  it('[12 v1.6 R3-28] a refunds line that differs shows its own difference and needs a reason', async () => {
    await screen({ with: await refundsOnly() });
    const row = cardRows()[0]!;
    const refunds = row.querySelector<HTMLInputElement>('input[aria-label="Card · Card refunds (slip)"]')!;
    typeInto(refunds, '1200');
    expect(row.querySelector('[data-card-line="refunds"] .tk-chip--danger')!.textContent).toBe('Short Rs 100');
    expect(row.querySelector('[data-card-line="sales"] .tk-chip')).toBeNull();
    m.key(refunds, 'Enter');
    await flush(4);
    expect(data.calls).toEqual([]);
    expect(row.querySelector('[role="alert"]')!.textContent).toBe('Write why first');
    typeInto(row.querySelector<HTMLInputElement>('input[aria-label="Note"]')!, 'one refund on tomorrow\'s slip');
    m.key(refunds, 'Enter');
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card', typed_total_minor: 0, typed_refunds_minor: 120_000, note: "one refund on tomorrow's slip" } }]);
  });

  // ⚠️ 12 v1.6 (QA 23:44 on 695a1f9cc, R3-28 minor): the old single-total line stayed above the two slip lines with its
  // own Save ("which Save?") — the method has one header (name + net POS total, no input, no Save) and one Save
  it('[12 v1.6 R3-28 minor] a split method: one header (name + net POS total, no input, no Save), the two slip lines, one Save on the last line', async () => {
    await screen({ with: await refundsOnly() });
    const row = cardRows()[0]!;
    const head = row.firstElementChild as HTMLElement;
    expect(head.dataset['cardLine']).toBeUndefined();
    expect(head.textContent).toBe('Card · Net POS total −Rs 1,300');
    expect(head.querySelector('input, button')).toBeNull();
    expect([...row.children].map((c) => (c as HTMLElement).dataset['cardLine'] ?? 'head')).toEqual(['head', 'sales', 'refunds']);
    expect(row.querySelectorAll('[data-card-save]').length).toBe(1);
    expect(row.querySelector('[data-card-line="refunds"] [data-card-save]')).not.toBeNull();
    expect(row.querySelectorAll('input').length).toBe(2);
  });

});

// ⚠️ 05 v1.0.76 QA17-19 (MAJOR, the desk part): the day closed with Token 7's paid karahi never fired, T2 late, tokens not
// handed over and a karahi still cooking, with no warning. "Kitchen still working": paid food not fired blocks the close
// until it is fired, given back, or carried by the manager with a confirm; the rest is a warning the manager ticks.
describe('[05 v1.0.76 QA17-19] the day-close checklist: Kitchen still working', () => {
  type K = { order_id: string; identifier: string; order_type: string; lines: Array<{ name: string; units: number }>; late_min?: number };
  const kitchen: { unfired_paid: K[]; cooking: K[]; waiting: K[]; late: K[] } = {
    unfired_paid: [{ order_id: 'o7', identifier: '#7', order_type: 'takeaway', lines: [{ name: 'Mutton Karahi Full', units: 2 }] }],
    cooking: [{ order_id: 'o1', identifier: '#1', order_type: 'takeaway', lines: [{ name: 'Chicken Karahi Half', units: 1 }] }],
    waiting: [{ order_id: 'o2', identifier: '#2', order_type: 'takeaway', lines: [{ name: 'Malai Boti', units: 1 }] }],
    late: [{ order_id: 't2', identifier: 'T2', order_type: 'dine_in', lines: [{ name: 'Paye', units: 1 }], late_min: 17 }],
  };
  async function withKitchen(k: typeof kitchen) {
    data.setScenario('ready');
    const base = await data.dayCheck();
    await screen({ with: { ...data, dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, kitchen: k } } : base) } });
  }
  const row = (id: string) => checks()[$$('.dk-check').findIndex((c) => c.dataset['checkRow'] === id)];

  it('Token 7 paid, never fired: a red row naming it, Close off ("2 to fix" with the kitchen tick); the kitchen still working is listed as a warning', async () => {
    await withKitchen(kitchen);
    expect(row('kitchen_unfired')).toEqual(['bad', 'Paid food the kitchen never got', '1 paid · not sent to the kitchen. Fire it on the Pass, give it back with a refund on the Cash desk, or carry it.']);
    expect($('[data-kitchen-unfired]')!.textContent).toContain('Token 7 2 × Mutton Karahi Full');
    expect(row('kitchen')).toEqual(['warn', 'Kitchen still working', '3 still cooking, not handed over or late · tick when you have checked']);
    expect($$('[data-kitchen-item]').map((x) => x.textContent)).toEqual(['T2 Late 17 min · 1 × Paye', 'Token 1 Cooking · 1 × Chicken Karahi Half', 'Token 2 Not handed over · 1 × Malai Boti']);
    expect($('.dk-zone')).toBeNull();
    expect(m.button('Close the day · 2 to fix').getAttribute('aria-disabled')).toBe('true');
  });

  it('[05 v1.0.76 QA17-13] today\'s wallet payment to verify is named on the checklist with the earlier day\'s', async () => {
    data.setScenario('ready');
    const base = await data.dayCheck();
    // ⚠️ 05 v1.0.95 QA28-4a: the row names come from the to-verify read (each with its buttons), the same words
    const row = { payment_id: 'P-9', bill_id: 'B-9', identifier: '#41', mode_id: 'qr_jazzcash', mode_name: 'JazzCash', wallet: 'jazzcash' as const, amount_minor: 86_000, reference: 'x', taken_by_name: 'Ali', recorded_at: NOW, state: 'unverified' as const, by_name: null, at: null };
    const one: ManagerData = {
        ...data,
        dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, verify: { count: 1, amount_minor: 86_000 }, verify_today: [{ mode_name: 'JazzCash', name: 'Ali', amount_minor: 86_000 }] } } : base),
        toVerify: async () => ({ ok: true, data: [row] }),
    };
    await screen({ with: one });
    expect($('[data-verify-today]')!.textContent).toBe('To verify · today · JazzCash · AliRs 860Not receivedMatched');
    m.render(<></>);
    await screen({ app: true, with: one });
    expect($('[data-verify-today]')!.textContent).toBe('To verify · today · JazzCash · AliToken 41Rs 860xNot receivedMatched'); // 12r QA R-60
  });

  it('a late order is listed once (never again under Cooking); a long kitchen (the golden day: 52) shows 8 and "+N more"', async () => {
    const o = (i: number): K => ({ order_id: `c${i}`, identifier: `#${i + 10}`, order_type: 'takeaway', lines: [{ name: 'Naan', units: 1 }] });
    const lateAsCooking: K = { ...kitchen.late[0]!, late_min: 0 };
    await withKitchen({ ...kitchen, cooking: [lateAsCooking, ...kitchen.cooking] });
    expect($$('[data-kitchen-item]').map((x) => x.textContent)).toEqual(['T2 Late 17 min · 1 × Paye', 'Token 1 Cooking · 1 × Chicken Karahi Half', 'Token 2 Not handed over · 1 × Malai Boti']);
    await withKitchen({ ...kitchen, cooking: Array.from({ length: 12 }, (_, i) => o(i)) });
    expect($$('[data-kitchen-item]')).toHaveLength(8);
    expect($('[data-kitchen-more]')!.textContent).toBe('+6 more');
  });

  it('Carry → the confirm names the food → Yes, carry: the row is green ("carried"); ticking the kitchen → the End of day zone; nothing sent to the hub', async () => {
    await withKitchen(kitchen);
    m.click($('[data-kitchen-carry]'));
    await flush(2);
    const dlg = $('[data-kitchen-carry-dlg]')!;
    expect(dlg.querySelector('h2')!.textContent).toBe('Close the day with paid food not made?');
    expect(dlg.querySelector('p')!.textContent).toBe('Token 7 · 2 × Mutton Karahi Full. The customer has paid. Make sure the kitchen makes it after the close.');
    m.click(dlg.querySelector('[data-kitchen-carry-yes]'));
    await flush(2);
    expect(row('kitchen_unfired')).toEqual(['ok', 'Paid food the kitchen never got', 'Carried by the manager · the kitchen still makes it']);
    expect($('.dk-zone')).toBeNull();
    const tick = $('[data-kitchen-tick] input') as HTMLInputElement;
    act(() => tick.click());
    await flush(2);
    expect(row('kitchen')).toEqual(['ok', 'Kitchen still working', 'Checked with the kitchen']);
    expect($('.dk-zone')).not.toBeNull();
    expect(data.calls).toEqual([]);
  });

  it('Cancel on the confirm carries nothing (still red)', async () => {
    await withKitchen(kitchen);
    m.click($('[data-kitchen-carry]'));
    await flush(2);
    m.click(m.button('Cancel'));
    await flush(2);
    expect(row('kitchen_unfired')![0]).toBe('bad');
  });

  it('the kitchen idle: no "paid food" row, the kitchen row green, the zone shows', async () => {
    await withKitchen({ unfired_paid: [], cooking: [], waiting: [], late: [] });
    expect(row('kitchen_unfired')).toBeUndefined();
    expect(row('kitchen')).toEqual(['ok', 'Kitchen still working', 'Nothing cooking, waiting or late']);
    expect($('.dk-zone')).not.toBeNull();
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
    expect($('.tk-empty b')!.textContent).toBe('Day 28 Nov closed · DR-0214'); // ⚠️ 05 v1.0.70 QA12-16: its DR number
    expect($('.tk-empty p')!.textContent).toBe('Day report DR-0214 is printing. Tomorrow starts when someone starts the day.');
    m.click(m.button('Print again'));
    await flush(4);
    expect(data.calls.at(-1)).toEqual({ kind: 'PrintReport', payload: { doc: 'z_report', ref_id: '2026-11-28' } });
    m.click(m.button('Closed days'));
    expect(nav).toHaveBeenLastCalledWith('/days');
  });

  it('[05 v1.0.70 QA12-2 (R11-2)] the day report line ends in the printer\'s answer: "Not printed · Counter printer", then "printed on Counter printer" once it prints (read again, never "is printing" left standing)', async () => {
    data.setScenario('ready');
    let print: { job_id: string; state: 'printing' | 'failed' | 'printed'; printer_name: string } = { job_id: 'JZ', state: 'printing', printer_name: 'Counter printer' };
    let closed = false;
    const hub: ManagerData = { ...data, closeDay: async () => ((closed = true), data.closeDay()), zOf: async () => ({ ok: true, data: closed ? { z_no: 214, print } : null }) };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await screen({ with: hub });
      typeInto($('.dk-fld input') as HTMLInputElement, 'CLOSE');
      m.click(m.button('Close day 28 Nov · print day report'));
      await flush(10);
      expect($('.tk-empty p')!.textContent).toBe('Day report DR-0214 is printing. Tomorrow starts when someone starts the day.');
      print = { ...print, state: 'failed' };
      await act(async () => void (await vi.advanceTimersByTimeAsync(2_100)));
      await flush(4);
      expect($('.tk-empty p')!.textContent).toBe('Day report DR-0214 · Not printed · Counter printer. It prints when the printer is back.');
      print = { ...print, state: 'printed' };
      await act(async () => void (await vi.advanceTimersByTimeAsync(2_100)));
      await flush(4);
      expect($('.tk-empty p')!.textContent).toBe('Day report DR-0214 printed on Counter printer. Tomorrow starts when someone starts the day.');
    } finally {
      vi.useRealTimers();
    }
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

// 05 v1.0.97 B-2 (10 v0.20 row B-2, A19, A22a, §4.2 GET /backup/status; T13 HA17-9): after the close the done screen
// reads the backup state and shows one of the four texts as B-2 words them; "running" is read again until it ends. The
// day close itself never waits for the backup: the done screen is up before the first read answers.
describe('[05 v1.0.97 B-2; 10 row B-2] the day-close result shows the backup state', () => {
  type Status = Awaited<ReturnType<ManagerData['backupStatus']>>;
  const st = (state: 'running' | 'due' | 'done' | 'local_only' | 'failed', reason: string | null = null): Status => ({ ok: true, data: { state, reason, local_at: null, usb_at: null } });
  async function closeWith(answers: () => Status | Promise<Status>, button = 'Close day 28 Nov · print day report') {
    data.setScenario('ready');
    const reads: number[] = [];
    const hub: ManagerData = { ...data, backupStatus: async () => (reads.push(1), answers()) };
    await screen({ with: hub });
    typeInto($('.dk-fld input') as HTMLInputElement, 'CLOSE');
    m.click(m.button(button));
    await flush(10);
    return reads;
  }
  const backup = () => $('[data-backup]');

  it('running → "Backup running — do not switch off the PC", read again every 2 s until done → "Backup done: you may switch off"; then no more reads', async () => {
    let now: Status = st('running');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const reads = await closeWith(() => now);
      expect(backup()!.dataset['backup']).toBe('running');
      expect(backup()!.textContent).toBe('Backup running — do not switch off the PC');
      const first = reads.length;
      await act(async () => void (await vi.advanceTimersByTimeAsync(2_100)));
      await flush(4);
      expect(reads.length).toBe(first + 1);
      expect(backup()!.textContent).toBe('Backup running — do not switch off the PC');
      now = st('done');
      await act(async () => void (await vi.advanceTimersByTimeAsync(2_100)));
      await flush(4);
      expect(backup()!.dataset['backup']).toBe('done');
      expect(backup()!.textContent).toBe('Backup done: you may switch off');
      const settled = reads.length;
      await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
      await flush(4);
      expect(reads.length).toBe(settled);
    } finally {
      vi.useRealTimers();
    }
  });

  it('10 v0.22 BR-23: due → "Backup not made since closing" (a warning, never "you may switch off")', async () => {
    await closeWith(() => st('due'));
    expect(backup()!.dataset['backup']).toBe('due');
    expect(backup()!.className).toContain('tk-banner--warn');
    expect(backup()!.textContent).toBe('Backup not made since closing');
  });

  it('local_only names the USB reason in words: "Backup saved on this PC. USB failed: no USB stick found. You may switch off and tell the manager"', async () => {
    await closeWith(() => st('local_only', 'not_found'));
    expect(backup()!.dataset['backup']).toBe('local_only');
    expect(backup()!.textContent).toBe('Backup saved on this PC. USB failed: no USB stick found. You may switch off and tell the manager');
  });

  it('local_only with a reason the screen has no words for: the code as words, never the raw code', async () => {
    await closeWith(() => st('local_only', 'eio_error'));
    expect(backup()!.textContent).toBe('Backup saved on this PC. USB failed: Eio error. You may switch off and tell the manager');
  });

  it('failed → "Backup failed: do not switch off, call support" (no support number set); with VITE_SUPPORT_PHONE the number is added', async () => {
    await closeWith(() => st('failed', 'disk_full'));
    expect(backup()!.dataset['backup']).toBe('failed');
    expect(backup()!.getAttribute('role')).toBe('alert');
    expect(backup()!.textContent).toBe('Backup failed: do not switch off, call support');
    m.unmount();
    m = mount();
    vi.stubEnv('VITE_SUPPORT_PHONE', '0300 1234567');
    try {
      await closeWith(() => st('failed', 'disk_full'));
      expect(backup()!.textContent).toBe('Backup failed: do not switch off, call support on 0300 1234567');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('the close never waits for the backup: the done screen is up while the first read is still out, with no backup line yet', async () => {
    let answer: (s: Status) => void = () => undefined;
    await closeWith(() => new Promise<Status>((r) => (answer = r)));
    expect($('.tk-empty b')!.textContent).toBe('Day 28 Nov closed · DR-0214');
    expect(backup()).toBeNull();
    answer(st('done'));
    await flush(4);
    expect(backup()!.textContent).toBe('Backup done: you may switch off');
  });

  it('the hub refuses the read (an api answer) → no backup line and no more reads; the done screen stays', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const reads = await closeWith(() => ({ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: {} } }));
      expect(backup()).toBeNull();
      const n = reads.length;
      await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));
      await flush(4);
      expect(reads.length).toBe(n);
      expect($('.tk-empty b')!.textContent).toBe('Day 28 Nov closed · DR-0214');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Urdu: the USB-failed state and its reason in Urdu', async () => {
    setLanguage('ur');
    await closeWith(() => st('local_only', 'not_found'), 'دن 28 Nov بند کریں · رپورٹ پرنٹ');
    expect(backup()!.textContent).toBe('بیک اپ اس کمپیوٹر پر محفوظ ہو گیا۔ USB ناکام: USB اسٹک نہیں ملی۔ آپ کمپیوٹر بند کر سکتے ہیں اور مینیجر کو بتائیں');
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

// ⚠️ 05 v1.0.72 QA14-28 (MINOR): a card method whose POS total is Rs 0 still had to be typed "0", and Save took ~5 s to
// show anything. Such a row starts with 0 typed (Save records it); Save answers at once ("Saving…" while the hub is
// asked) and the row turns green when the hub answers, never waiting for the checklist to be read again.
describe('[05 v1.0.72 QA14-28] the card total: Rs 0 pre-filled, Save answers at once', () => {
  it('POS Rs 0 → the input reads 0; Save → "Saving…" at once; the hub answers → green before the checklist reread ends', async () => {
    const base = await data.dayCheck();
    let card = [{ mode_id: 'card_ubl', name: 'Card · UBL', pos_total_minor: 0, typed_total_minor: null as number | null, difference_minor: null as number | null, flagged: false }];
    let answer: (() => void) | null = null;
    let reread: (() => void) | null = null;
    let reads = 0;
    const slow: ManagerData = {
      ...data,
      dayCheck: async () => {
        reads += 1;
        const snap = card;
        if (reads > 1) await new Promise<void>((r) => (reread = r));
        return base.ok ? { ok: true, data: { ...base.data, card: snap } } : base;
      },
      recordCardSettlement: async (p) => {
        data.calls.push({ kind: 'RecordCardSettlement', payload: p });
        await new Promise<void>((r) => (answer = r));
        card = card.map((c) => ({ ...c, typed_total_minor: p.typed_total_minor, difference_minor: 0 }));
        return { ok: true, data: { business_date: '2026-11-28', mode_id: p.mode_id, pos_total_minor: 0, typed_total_minor: p.typed_total_minor, difference_minor: 0, flagged: false } };
      },
    };
    await screen({ with: slow });
    const row = () => $$('[data-card-method]')[0]!;
    expect(row().querySelector('input')!.value).toBe('0');
    m.click(row().querySelector('[data-card-save]'));
    await flush(2);
    expect(data.calls).toEqual([{ kind: 'RecordCardSettlement', payload: { mode_id: 'card_ubl', typed_total_minor: 0 } }]);
    expect(row().querySelector('[data-card-save]')!.textContent).toBe('Saving…');
    act(() => answer!());
    await flush(4);
    expect(reread).not.toBeNull(); // the checklist is being read again …
    expect(row().classList.contains('dk-sub--ok')).toBe(true); // … and the row already shows the match
    expect(row().querySelector('[data-card-save]')!.textContent).toBe('Save');
    act(() => reread!());
    await flush(4);
    expect(row().classList.contains('dk-sub--ok')).toBe(true);
  });
});

describe('[05 v1.0.91 QA26-7] Card totals: saving the last total never reflows the page', () => {
  it('the last red row (one card method untyped) saved → the zone shows and "Today so far" stays beside (same columns, same Save)', async () => {
    data.setScenario('ready');
    const base = await data.dayCheck();
    let typed: number | null = null;
    const d: ManagerData = {
      ...data,
      dayCheck: async () => (base.ok ? { ok: true, data: { ...base.data, card: [{ mode_id: 'card', name: 'Card', pos_total_minor: 4_820_000, typed_total_minor: typed, difference_minor: typed === null ? null : typed - 4_820_000, flagged: false }] } } : base),
      recordCardSettlement: async (p) => {
        typed = p.typed_total_minor;
        return { ok: true, data: { business_date: '2026-11-28', mode_id: p.mode_id, pos_total_minor: 4_820_000, typed_total_minor: typed, difference_minor: typed - 4_820_000, flagged: false } };
      },
    };
    await screen({ with: d });
    expect(checks().filter((c) => c[0] === 'bad').map((c) => c[1])).toEqual(['Card totals']);
    const before = $$('.dk-side .dk-kv').map((k) => k.textContent);
    expect(before).toHaveLength(4);
    const save = m.button('Save', $('[data-card-method]')!);
    typeInto($('[data-card-method] input') as HTMLInputElement, '48200');
    m.click(save);
    await flush(10);
    expect(checks().filter((c) => c[0] === 'bad')).toEqual([]);
    expect($('.dk-zone h2')!.textContent).toBe('End of day');
    // the page keeps its two columns: the right one never leaves under the saved total (QA26-7: Save jumped ~330 px)
    expect($$('.dk-side .dk-kv').map((k) => k.textContent)).toEqual(before);
    expect($('[data-card-method] [data-card-save]')).toBe(save);
  });
});

// ⚠️ 05 v1.0.95 QA28-4a (QA27 #53): the wallet payments to verify are ticked on Close the day itself (the To verify way)
describe('[05 v1.0.95 QA28-4a] Close the day ticks the wallet payments to verify', () => {
  it.each([false, true])('each unverified payment has Not received / Matched; Matched sends VerifyPayment, the row keeps its place answered and the wallet count drops (rider app %s)', async (app) => {
    data.setScenario('ready');
    await screen({ app });
    const rows = $$('[data-verify-row]');
    expect(checks().find((c) => c[1] === 'Wallet payments to verify')?.[2]).toBe('4 not ticked — they carry to tomorrow');
    expect(rows.map((r) => r.dataset['verifyRow'])).toEqual(['P-1', 'P-2', 'P-3', 'P-6']);
    // 12r QA R-60: with its bill and number, as To verify
    expect(rows[2]!.textContent).toBe(app ? 'To verify · today · Raast · SanaT12Rs 1,154RAAST 88214 5521Not receivedMatched' : 'To verify · today · Raast · SanaRs 1,154Not receivedMatched');
    const matched = [...rows[2]!.querySelectorAll('button')].find((b) => b.textContent === 'Matched')!;
    act(() => matched.click());
    await flush(8);
    expect(data.calls.filter((c) => c.kind === 'VerifyPayment')).toEqual([{ kind: 'VerifyPayment', payload: { payment_id: 'P-3', outcome: 'verified' } }]);
    // the answered row stays listed (shownToVerify, by time), its buttons hidden (QA23-12); the checklist read again
    expect($$('[data-verify-row]').map((r) => r.dataset['verifyRow']).sort()).toEqual(['P-1', 'P-2', 'P-3', 'P-6']);
    expect($('[data-verify-row="P-3"] .dk-ver-acts')!.className).toContain('is-done');
    expect($('[data-verify-row="P-3"] .tk-chip')?.textContent).toBe(app ? 'Matched' : undefined); // R-60: and says which answer it has
    expect($('[data-verify-row="P-1"] .tk-chip')).toBeNull();
    expect(checks().find((c) => c[1] === 'Wallet payments to verify')?.[2]).toBe('3 not ticked — they carry to tomorrow');
  });
  it('[12r QA R-60] a payment made at the door names its rider', async () => {
    data.setScenario('ready');
    const all = await data.toVerify('all');
    const base = all.ok ? all.data.find((r) => r.payment_id === 'P-3')! : null;
    const door = { door_payment_id: 'DP-1', order_id: 'O8', rider_staff_id: 'S_B', rider_name: 'Bilal', seen_minor: 115_400, has_photo: false, charge: null, rider_owes_minor: 115_400, given_back_minor: 0, customer_name: null };
    await screen({ with: { ...data, toVerify: async () => ({ ok: true, data: [{ ...base!, identifier: 'D8', door }] }) } });
    expect($('[data-verify-row="P-3"]')!.textContent).toBe('To verify · today · Raast · SanaD8Rs 1,154RAAST 88214 5521Rider: BilalNot receivedMatched');
  });
  it('Not received asks first (reason), then sends not_received', async () => {
    data.setScenario('ready');
    await screen();
    const not = [...$('[data-verify-row="P-1"]')!.querySelectorAll('button')].find((b) => b.textContent === 'Not received')!;
    act(() => not.click());
    await flush(2);
    expect(data.calls.filter((c) => c.kind === 'VerifyPayment')).toEqual([]);
    expect($('[role="dialog"]')).not.toBeNull();
  });
});

// ⚠️ 05 v1.0.95 QA28-4b (QA27 #56): a refusal's red line never outlives its block
describe('[05 v1.0.95 QA28-4b] the refusal message follows its block', () => {
  it('"opened too recently" shows until opened_at + day_min_gap_hours, then goes by itself; another refusal goes with the next read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      data.setScenario('ready');
      let now = NOW;
      const opened = NOW - 3_600_000; // opened an hour ago, the branch's gap 4 h → closable from NOW + 3 h
      let live: () => void = () => {};
      await screen({
        now: () => now,
        minGapHours: 4,
        live: (cb) => ((live = cb), () => {}),
        with: { ...data, closeDay: async () => ({ ok: true, data: { business_date: '2026-11-28', opened_at: opened, closed_at: null, changed: false, reason: 'opened_recently' } }) },
      });
      const box = $('.dk-zone input') as HTMLInputElement;
      typeInto(box, 'CLOSE');
      await flush(2);
      act(() => ($('.dk-zone button.tk-btn--danger') as HTMLButtonElement).click());
      await flush(4);
      const shown = () => $$('[role="alert"]').map((a) => a.textContent).find((x) => x?.includes('too recently')) ?? null;
      expect(shown()).toContain('The day opened too recently');
      // a live frame (another read) does not clear it: the block is the time
      live();
      await flush(6);
      expect(shown()).toContain('too recently');
      // the gap passes: the line goes by itself
      now = opened + 4 * 3_600_000;
      await act(async () => {
        vi.advanceTimersByTime(3 * 3_600_000 + 100);
      });
      await flush(2);
      expect(shown()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
