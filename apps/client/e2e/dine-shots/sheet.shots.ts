import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { EngineState } from '@pos/engine';
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { hubBilling } from '../../../hub/src/billing/defaults';
import { append, appendOrder, fireLines } from '../../../hub/test/kds/fixtures';
import { FX } from '../../../hub/test/orders/fixtures';
import { raiseVoid } from '../../../hub/test/voids/fixtures';
import { signInOn, tr, type Lang } from '../02b-support';
import { FLOOR, startDine, type DineDemo, type Scene, type Seeder } from './dine-demo';

// ⚠️ 02a-DINE lane U3: the build shots of the U3 table-sheet frames (SheetCooking, SheetReady, SheetLate, SheetNaan,
// SheetBill, SheetLocked, SheetApproval, QuickAdd), the waiter phone's Food ready (WaiterReady, WaiterEmpty, 390×844)
// and the order screen's After karahi line (OrderNaanAfter) on the demo hub; each shot first asserts the frame's
// behaviour (02a v1.1.15 §8 DN-22, §3.13 DN-19c; 01d v1.3.25 DN-16; 02b v1.0.42 DN-G7). Saved under
// docs/design/handoff/02a-dine/build-shots with the frames' names. Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.dine-shots.config.ts sheet.shots.ts --trace off

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design/handoff/02a-dine/build-shots');
mkdirSync(OUT, { recursive: true });

const SIZES = { '800x1280': { width: 800, height: 1280 }, '1280x800': { width: 1280, height: 800 } } as const;
type Size = keyof typeof SIZES;
const PHONE = { width: 390, height: 844 };
/** text without the bidi isolates U+2066–U+2069 the app's fill puts around values */
const bare = (x: string) => x.replace(/[\u2066-\u2069]/g, '');

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
}
const shot = async (page: Page, name: string) => {
  await settle(page);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
};

// ------------------------------------------------------------------------------------------- the U3 scene

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
const engine = (s: Seeder) => s.hub.deps.state.get() as EngineState;

/** Real FireDispatched → ItemStarted → (ItemDone) for the lines not yet that far (03b's own events, source tap). */
function cook(s: Seeder, order_id: string, ids: string[], to: 'cooking' | 'done'): void {
  const lines = () => engine(s).lines;
  const unfired = ids.filter((id) => lines()[id]?.fired_at === null);
  for (const station of new Set(unfired.map((id) => lines()[id]!.station_id))) fireLines(s.hub, station, unfired.filter((id) => lines()[id]!.station_id === station));
  const added = ids.filter((id) => lines()[id]?.stage === 'added');
  if (added.length > 0) append(s.hub, added.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: s.hub.clock.branchNow() + 1_000, source: 'tap' })));
  const cooking = to === 'done' ? ids.filter((id) => lines()[id]?.stage === 'cooking') : [];
  if (cooking.length > 0) append(s.hub, cooking.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: s.hub.clock.branchNow() + 1_000, source: 'tap' })));
}

/** ItemServed { source: 'tap' } by `by` (DN-4: the line reads "Served · <name>"). */
const serve = (s: Seeder, order_id: string, ids: string[], by: string) => append(s.hub, [on(order_id, 'ItemServed', { order_item_ids: ids, source: 'tap' })], { actor: by });

/** OrderFoodServed once every food line of the round is served (what MarkServed appends with the last one, 02b). */
const foodServed = (s: Seeder, order_id: string) => append(s.hub, [on(order_id, 'OrderFoodServed', { order_id })], { actor: 'S_BILAL' });

/** A seating opened now (TableOpened, as the floor scenes' seats). */
const seat = (s: Seeder, table: string, holder: string, party: number) =>
  s.event('table', table, 'TableOpened', { table_id: table, seating_id: `seat-${table}`, holder_staff_id: holder, party_size: party }, holder);

type L = [id: string, item: string, qty?: number];
const order = (s: Seeder, table: string, order_id: string, by: string, lines: L[]) =>
  appendOrder(s.hub, { order_type: 'dine_in', seating_id: `seat-${table}`, order_id, placed_by: by, lines: lines.map(([order_item_id, item_id, quantity]) => ({ order_item_id, item_id, ...(quantity === undefined ? {} : { quantity }) })) });

/**
 * The demo menu with (a) a roomier kitchen than the fixture's 4 slots, so each round's promise is its own cook time, not
 * a queue; (b) the frame's two bill totals (SheetBill: Cash 16 %, Card 5 %, the PK built-in document as 05's desk tests
 * build it), every item in that tax class.
 */
function u3Menu(m: BranchConfig): BranchConfig {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  const billing = {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, card],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
  return {
    ...m,
    stations: m.stations.map((st) => ({ ...st, capacity: 40 })),
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })),
    billing,
  };
}

/**
 * The U3 frames' tables (minutes before 9:04 PM), Bilal's unless named:
 * G1 Cooking (SheetCooking, QuickAdd) · G2 Food ready, water served by Owais (SheetReady, WaiterReady) · G4 eaten
 * (SheetBill) · G5 seated, no order (OrderNaanAfter) · G6 a void waiting for Imran (SheetApproval) · G8 ready
 * (WaiterReady) · F1 + F2 karahi cooking, naan held after it (SheetNaan) · F3 Late (SheetLate) · F6 Owais's, Owais
 * ordering on Tablet 2 (SheetLocked).
 */
const SHEET: Scene = {
  floors: FLOOR.floors,
  seats: [],
  u3: true,
  menu: u3Menu,
  seed: async (s) => {
    const { piece: KARAHI, naan: NAAN, optionItem: RAITA, ready: WATER } = FX;
    s.at(62);
    seat(s, 'G4', 'S_BILAL', 6);
    s.at(52);
    order(s, 'G4', 'o-G4-1', 'S_BILAL', [['G4-K', KARAHI], ['G4-N', NAAN, 8], ['G4-W', WATER, 6]]);
    s.at(40);
    cook(s, 'o-G4-1', ['G4-K', 'G4-N', 'G4-W'], 'done');
    serve(s, 'o-G4-1', ['G4-K', 'G4-N', 'G4-W'], 'S_BILAL');
    foodServed(s, 'o-G4-1');
    s.at(35);
    seat(s, 'F3', 'S_BILAL', 5);
    s.at(30);
    seat(s, 'G6', 'S_BILAL', 4);
    s.at(29);
    order(s, 'F3', 'o-F3-1', 'S_BILAL', [['F3-K', KARAHI], ['F3-R', RAITA]]);
    s.at(28);
    order(s, 'G6', 'o-G6-1', 'S_BILAL', [['G6-K', KARAHI], ['G6-N', NAAN, 2], ['G6-R', RAITA]]);
    s.at(25);
    seat(s, 'G1', 'S_BILAL', 4);
    cook(s, 'o-F3-1', ['F3-K'], 'cooking');
    s.at(24);
    seat(s, 'F1', 'S_BILAL', 9);
    s.event('table', 'F1', 'TablesMerged', { into_seating_id: 'seat-F1', into_table_id: 'F1', table_ids: ['F2'], absorbed_seating_id: null, order_ids: [], by_staff_id: 'S_BILAL' }, 'S_BILAL');
    s.at(23);
    order(s, 'G1', 'o-G1-1', 'S_BILAL', [['G1-W', WATER, 4]]);
    s.at(21);
    cook(s, 'o-G1-1', ['G1-W'], 'done');
    serve(s, 'o-G1-1', ['G1-W'], 'S_BILAL');
    cook(s, 'o-F3-1', ['F3-R'], 'done');
    s.at(19);
    seat(s, 'G2', 'S_BILAL', 2);
    seat(s, 'G8', 'S_BILAL', 2);
    s.at(17);
    order(s, 'G2', 'o-G2-1', 'S_BILAL', [['G2-K', KARAHI], ['G2-N', NAAN, 2], ['G2-W', WATER, 2]]);
    order(s, 'G8', 'o-G8-1', 'S_BILAL', [['G8-N', NAAN, 4]]);
    s.at(16);
    seat(s, 'F6', 'S_OWAIS', 3);
    s.at(15);
    cook(s, 'o-G2-1', ['G2-W'], 'done');
    serve(s, 'o-G2-1', ['G2-W'], 'S_OWAIS');
    cook(s, 'o-G6-1', ['G6-K', 'G6-N', 'G6-R'], 'done');
    serve(s, 'o-G6-1', ['G6-K', 'G6-N', 'G6-R'], 'S_BILAL');
    foodServed(s, 'o-G6-1');
    s.at(14);
    order(s, 'F6', 'o-F6-1', 'S_OWAIS', [['F6-K', KARAHI], ['F6-N', NAAN, 4]]);
    s.at(12);
    cook(s, 'o-F6-1', ['F6-K', 'F6-N'], 'cooking');
    // F1 + F2: the karahi round, then the naan chained after it as a held round (DN-G7: the device's second, held
    // SubmitOrder right after the first) — real commands, Bilal on his tablet; then he lets go of the table
    const bilal = s.as('S_BILAL', { name: 'Tablet 1' });
    const f1 = { order_type: 'dine_in', table_id: 'F1', seating_id: 'seat-F1' };
    await s.command(bilal, 'SubmitOrder', { ...f1, order_id: 'o-F1-1', lines: [{ order_item_id: 'F1-K', item_id: KARAHI, quantity: 1 }, { order_item_id: 'F1-R', item_id: RAITA, quantity: 2 }] });
    s.hub.clock.advance(20_000);
    await s.command(bilal, 'SubmitOrder', { ...f1, order_id: 'o-F1-2', hold: true, after_karahi: true, bill_order_id: 'o-F1-1', /* ⚠️ 02b v1.0.45 DN-B38: the naan-after-karahi mark */ lines: [{ order_item_id: 'F1-N', item_id: NAAN, quantity: 8 }] });
    await s.command(bilal, 'ReleaseTableLock', { table_id: 'F1', seating_id: 'seat-F1' });
    s.at(10);
    order(s, 'G1', 'o-G1-2', 'S_BILAL', [['G1-K', KARAHI], ['G1-R', RAITA], ['G1-N', NAAN, 4]]);
    s.at(8);
    cook(s, 'o-G1-2', ['G1-K', 'G1-R'], 'cooking');
    cook(s, 'o-F1-1', ['F1-K'], 'cooking');
    s.at(6);
    cook(s, 'o-F1-1', ['F1-R'], 'done');
    serve(s, 'o-F1-1', ['F1-R'], 'S_BILAL');
    s.at(4);
    seat(s, 'G5', 'S_BILAL', 6);
    s.at(3);
    // G6: Bilal asks to void 1 of the 2 naan; the Manager (Imran) answers on his own phone (04)
    raiseVoid(s.hub, { requester: s.as('S_BILAL'), order_id: 'o-G6-1', order_item_id: 'G6-N', units: 1 });
    // F6: Owais is taking an order on Tablet 2 (a real OpenTable takes the lock)
    await s.command(s.as('S_OWAIS', { name: 'Tablet 2' }), 'OpenTable', { table_id: 'F6', seating_id: 'seat-F6' });
    s.at(1);
    cook(s, 'o-G2-1', ['G2-K', 'G2-N'], 'done');
    cook(s, 'o-G8-1', ['G8-N'], 'done');
  },
};

/** SHEET, then the Pass calls G2 and G8 ready (03b MarkReadyToServe on a Pass tablet): the phone's Food ready rows. */
const PASS: Scene = {
  ...SHEET,
  seed: async (s) => {
    await SHEET.seed!(s);
    const pass = s.as('S_MGR', { point_id: 'P1', name: 'Pass' });
    await s.command(pass, 'MarkReadyToServe', { order_id: 'o-G2-1', point_id: 'P1' });
    await s.command(pass, 'MarkReadyToServe', { order_id: 'o-G8-1', point_id: 'P1' });
  },
};

// ------------------------------------------------------------------------------------------- the sheet

const FLOOR_OF: Record<string, string> = { G: 'FL_G', F: 'FL_F', R: 'FL_R' };
const sheet = (page: Page) => page.locator('section.tv[role="dialog"]');
const slot = (page: Page, id: 'add' | 'serve' | 'bill' | 'more') => sheet(page).locator(`[data-slot="${id}"]`);

/** The sheet of `table` over its floor (the tile's seating), the floor first so no earlier sheet's state carries over. */
async function openSheet(page: Page, table: string): Promise<Locator> {
  const floor = FLOOR_OF[table[0]!]!;
  await page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floor);
  await expect(sheet(page)).toHaveCount(0);
  await page.evaluate(([t, f]) => (window.location.hash = `#/tables/${t}?seating_id=seat-${t}&floor=${f}`), [table, floor] as const);
  const s = sheet(page);
  await expect(s.locator('[data-sheet-foot]')).toBeVisible();
  // #113: four slots, always Add · Serve · Bill · More
  await expect(s.locator('.dn-slots > [data-slot]')).toHaveCount(4);
  expect(await s.locator('.dn-slots > [data-slot]').evaluateAll((els) => els.map((e) => e.getAttribute('data-slot')))).toEqual(['add', 'serve', 'bill', 'more']);
  return s;
}

async function onTablet(page: Page, demo: DineDemo, size: Size, lang: Lang): Promise<void> {
  await page.setViewportSize(SIZES[size]);
  await signInOn(page, demo.tablet, lang, 'Bilal');
  await page.evaluate(() => (window.location.hash = '#/tables?floor=FL_G'));
  await expect(page.locator('main.dn-floor')).toHaveAttribute('aria-busy', 'false');
}

for (const size of ['800x1280', '1280x800'] as const)
  for (const lang of ['en', 'ur'] as const) {
    test(`U3 sheet frames · ${size} · ${lang}`, async ({ page }) => {
      const demo = await startDine(SHEET);
      const name = (frame: string) => `${frame}__${size}__${lang}`;
      try {
        await onTablet(page, demo, size, lang);

        // SheetCooking (G1): one promise "Food together at", nothing ready, the rounds and "Bill so far"
        let s = await openSheet(page, 'G1');
        const prom = s.locator('.dn-prom');
        await expect(prom).toHaveAttribute('data-promise', 'together');
        await expect(prom).toContainText(tr(lang, 'dn.prom.together_k'));
        await expect(s.locator('.dn-prom--late, .dn-prom--ready')).toHaveCount(0);
        await expect(slot(page, 'serve')).toHaveAttribute('aria-disabled', 'true');
        await expect(slot(page, 'serve')).toContainText(tr(lang, 'dn.sl.serve_none'));
        await expect(slot(page, 'add').locator('[data-quick-add-open]')).toHaveText(tr(lang, 'dn.sl.add_sub'));
        await expect(slot(page, 'bill')).toContainText(tr(lang, 'dn.sl.bill_sub'));
        await expect(s.locator('[data-bill-so-far]')).toContainText(tr(lang, 'dn.total'));
        await expect(s.locator('[data-serve-all]')).toHaveCount(0);
        await shot(page, name('SheetCooking'));

        // QuickAdd (G1): the Add slot's sub-line opens it in place of the sheet; this table's items, ×1 · ×2 · ×4
        await slot(page, 'add').locator('[data-quick-add-open]').click();
        const qa = page.locator('[data-quick-add]');
        await expect(qa).toContainText(tr(lang, 'dn.qa.title', { c: 'G1' }));
        await expect(qa).toContainText(tr(lang, 'dn.qa.lead'));
        const naanRow = qa.locator('.dn-qar', { has: page.locator('.dn-qar__n b', { hasText: /^Naan$/ }) });
        // "Rs 30 · 4 on this table" (the money part as the app writes it)
        const tail = bare(tr(lang, 'dn.qa.on_table', { m: '§', n: '4' }).split('§').pop() ?? '');
        expect(bare(await naanRow.locator('small').innerText())).toContain(tail);
        await naanRow.getByRole('button', { name: '×4' }).click();
        await qa.locator('.dn-qar', { has: page.locator('.dn-qar__n b', { hasText: /^Water$/ }) }).getByRole('button', { name: '×2' }).click();
        await expect(naanRow.getByRole('button', { name: '×4' })).toHaveAttribute('aria-pressed', 'true');
        await expect(qa.getByRole('button', { name: tr(lang, 'dn.qa.send', { c: 'G1', nth: tr(lang, 'dn.qa.nth_rd', { n: '3' }) }) })).toBeEnabled();
        await expect(qa.getByRole('button', { name: tr(lang, 'dn.qa.menu') })).toBeVisible();
        await shot(page, name('QuickAdd'));
        await qa.locator('.dn-sh__h button').last().click();
        await expect(qa).toHaveCount(0);

        // SheetReady (G2): food at the pass — one Ready box, "Served all 3 to G2", a served line "Served · Owais"
        s = await openSheet(page, 'G2');
        await expect(s.locator('.dn-prom--ready')).toContainText(tr(lang, 'dn.prom.ready', { n: '3' }));
        await expect(s.locator('[data-serve-all]')).toHaveText(tr(lang, 'dn.sv.all', { n: '3', c: 'G2' }));
        await expect(slot(page, 'serve')).not.toHaveAttribute('aria-disabled', 'true');
        await expect(slot(page, 'serve')).toContainText(tr(lang, 'dn.sl.serve_n', { n: '3' }));
        await expect(s).toContainText(tr(lang, 'stage.served_by', { name: 'Owais' }));
        await shot(page, name('SheetReady'));

        // SheetLate (F3): the late box wins over the ready salad; Tell the table
        s = await openSheet(page, 'F3');
        const late = s.locator('.dn-prom--late');
        await expect(late).toHaveAttribute('data-promise', 'late');
        await expect(late).toContainText(tr(lang, 'dn.prom.late_s'));
        await expect(late.locator('b')).toHaveText(new RegExp(tr(lang, 'dn.prom.late', { n: '§' }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('§', '\\d+')));
        await expect(slot(page, 'serve')).toContainText(tr(lang, 'dn.sl.serve_n', { n: '1' }));
        await shot(page, name('SheetLate'));

        // SheetNaan (F1 + F2): the naan round held after the karahi — "Held · after karahi", Send naan, "Karahi lands"
        s = await openSheet(page, 'F1');
        await expect(s.locator('.dn-prom')).toHaveAttribute('data-promise', 'together');
        await expect(s.locator('.dn-prom')).toContainText(tr(lang, 'dn.prom.karahi_k'));
        await expect(s.locator('.dn-prom')).toContainText(tr(lang, 'dn.prom.karahi_s'));
        await expect(s.locator('[data-held-after]')).toContainText(tr(lang, 'dn.held.after'));
        await expect(s.locator('[data-send-held]')).toContainText(tr(lang, 'dn.held.send_naan'));
        await expect(s.locator('.tcode')).toHaveText('F1 + F2');
        await shot(page, name('SheetNaan'));

        // SheetLocked (F6, Owais's): Owais ordering on another tablet — the lock card, Add greyed with the reason
        s = await openSheet(page, 'F6');
        await expect(s.locator('[data-lock-card]')).toContainText(tr(lang, 'dn.lk.t', { name: 'Owais' }));
        await expect(s.locator('[data-lock-card]')).toContainText(tr(lang, 'dn.lk.s'));
        await expect(slot(page, 'add')).toHaveAttribute('aria-disabled', 'true');
        await expect(slot(page, 'add')).toContainText(tr(lang, 'dn.sl.add_locked', { name: 'Owais' }));
        await expect(slot(page, 'add').locator('[data-quick-add-open]')).toHaveCount(0);
        await shot(page, name('SheetLocked'));

        // SheetApproval (G6): Bilal's void of 1 naan waits for the manager — the approval card, Take back
        s = await openSheet(page, 'G6');
        const ap = s.locator('[data-approval]');
        await expect(ap).toContainText(tr(lang, 'dn.ap.t', { units: '1', item: 'Naan' }));
        await expect(ap).toContainText(tr(lang, 'dn.ap.s', { name: 'Bilal' }));
        await expect(ap.getByRole('button', { name: tr(lang, 'dn.ap.take_back') })).toBeVisible();
        await shot(page, name('SheetApproval'));

        // SheetBill (G4; the redrawn DN-G20 frame): the Bill slot opens cash / card, Pay at the counter, Print check
        // bill; Ask for bill is one tap held 5 s — the "Bill asked for G4 · Undo" toast, shot inside the 5 s
        s = await openSheet(page, 'G4');
        await slot(page, 'bill').click();
        const bill = s.locator('[data-bill-part]');
        await expect(slot(page, 'bill')).toHaveAttribute('aria-expanded', 'true');
        await expect(bill.locator('[data-pay="cash"]')).toContainText(tr(lang, 'dn.bl.cash'));
        await expect(bill.locator('[data-pay="card"]')).toContainText(tr(lang, 'dn.bl.card'));
        await expect(bill).toContainText(tr(lang, 'dn.bl.counter'));
        await expect(bill.locator('[data-print-check]')).toContainText(tr(lang, 'dn.bl.print'));
        await expect(bill.locator('[data-print-check]')).toContainText(tr(lang, 'dn.bl.print_where'));
        await bill.locator('[data-ask-bill]').click();
        const toast = page.locator('.toast, [role="status"]', { hasText: tr(lang, 'dn.bl.asked_toast', { c: 'G4' }) }).first();
        await expect(toast).toBeVisible();
        await expect(page.locator('.toast').getByRole('button', { name: tr(lang, 'dn.bl.undo') })).toBeVisible(); // ⚠️ 02a v1.1.17 DN-33: the Bill slot has its own Undo too
        // ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): "Asking…" for the 5 s Undo hold, then the ask is sent
        await expect(slot(page, 'bill')).toContainText(tr(lang, 'dn.sl.bill_asking'));
        await expect(slot(page, 'bill')).toContainText(tr(lang, 'dn.sl.bill_asked', { n: '0' }), { timeout: 15_000 });
        await expect(s.locator('.dn-prom')).toHaveAttribute('data-promise', 'bill');
        await shot(page, name('SheetBill'));
        // ⚠️ 02a v1.1.17 DN-33: the shot waits out the 5 s hold ("Asking…" first), so the ask is sent exactly once
        const asked = demo.hub.deps.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE event_type = 'BillRequested' AND stream_id = 'G4'`).get() as { n: number };
        expect(asked.n).toBe(1);
      } finally {
        await demo.close();
      }
    });

    // OrderNaanAfter (G5): the order screen, a naan line marked After karahi ("after karahi · you send it")
    test(`OrderNaanAfter · ${size} · ${lang}`, async ({ page }) => {
      const demo = await startDine(SHEET);
      try {
        await onTablet(page, demo, size, lang);
        await openSheet(page, 'G5');
        await slot(page, 'add').locator('.dn-slot__main').click();
        await expect(page).toHaveURL(/#\/order\/dine_in\/seat-G5/);
        // the karahi (its Sides sheet: Add as it is), 2 raita, 6 naan
        await page.locator('.mi[aria-label="Chicken Karahi"]').click();
        await page.locator('.dlg[aria-labelledby="opt-t"] .acts .btn--primary').click();
        await expect(page.locator('.dlg[aria-labelledby="opt-t"]')).toHaveCount(0);
        for (let i = 0; i < 2; i += 1) await page.locator('.mi[aria-label="Raita"]').click();
        for (let i = 0; i < 6; i += 1) await page.locator('.mi[aria-label="Naan"]').click();
        if (size === '800x1280') await page.locator('.ptabs button').nth(1).click();
        // DN-G7: the naan line marked After karahi — "after karahi · you send it", the chip pressed, the cart's note
        const naan = page.locator('li.ln', { has: page.locator('.ln__m b', { hasText: /^Naan$/ }) });
        await expect(naan).toHaveCount(1);
        await naan.locator('.ln__m').click();
        const after = naan.locator('.tk-qchips').getByRole('button', { name: tr(lang, 'dn.c.after_btn') });
        await after.click();
        await expect(after).toHaveAttribute('aria-pressed', 'true');
        await expect(naan.locator('[data-after-karahi]')).toHaveText(tr(lang, 'dn.c.after'));
        await expect(page.locator('li.ln [data-after-karahi]')).toHaveCount(1);
        await shot(page, `OrderNaanAfter__${size}__${lang}`);
      } finally {
        await demo.close();
      }
    });
  }

// ------------------------------------------------------------------------------------------- the waiter phone

for (const lang of ['en', 'ur'] as const) {
  test(`WaiterReady · 390x844 · ${lang}`, async ({ page }) => {
    const demo = await startDine(PASS);
    try {
      await page.setViewportSize(PHONE);
      await signInOn(page, demo.phone('S_BILAL'), lang);
      await page.evaluate(() => (window.location.hash = '#/ready'));
      const rows = page.locator('.dn-wr .dn-nyr');
      await expect(rows).toHaveCount(2);
      await expect(rows.first().locator('.dn-code')).toHaveText('G2');
      await expect(rows.first()).toContainText(tr(lang, 'ph.r1', { n: '3', who: tr(lang, 'ph.yours') }));
      await expect(rows.nth(1).locator('.dn-code')).toHaveText('G8');
      await expect(page.getByRole('button', { name: tr(lang, 'ph.serve', { c: 'G2', n: '3' }) })).toBeEnabled();
      await shot(page, `WaiterReady__390x844__${lang}`);
    } finally {
      await demo.close();
    }
  });
}

test('WaiterEmpty · 390x844 · en', async ({ page }) => {
  const demo = await startDine({ floors: FLOOR.floors, seats: [] });
  try {
    await page.setViewportSize(PHONE);
    await signInOn(page, demo.phone('S_BILAL'), 'en');
    await page.evaluate(() => (window.location.hash = '#/ready'));
    await expect(page.locator('.dn-wr .tk-empty')).toContainText(tr('en', 'ph.empty_t'));
    await expect(page.locator('.dn-wr .tk-empty')).toContainText(tr('en', 'ph.empty_p'));
    await expect(page.locator('.dn-wr .dn-nyr')).toHaveCount(0);
    await shot(page, 'WaiterEmpty__390x844__en');
  } finally {
    await demo.close();
  }
});
