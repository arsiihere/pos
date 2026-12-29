import { expect, test, type Locator, type Page } from '@playwright/test';
import { hubBilling } from '../../hub/src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { answer, post } from '../../hub/test/billing/fixtures';
import { sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 14 v0.3 §9, T-18: the khata on the screens of docs/design/08e/phase-7/, on the file's OWN fresh hub: a delivery with
// each way of paying, a payment under and over the limit, the statement, its paper and its text, and the Cash desk.
// Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// `INV_SHOTS=<folder>` also saves every page.

const RS = 100;
const SUPPLIERS = [
  { supplier_id: 'KT', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true },
  { supplier_id: 'AV', name: 'Ali Vegetables', cadence: 'daily', late_after_days: 2, active: true },
];
let kit: SheetKit;
let baseURL = '';
let page: Page;
let n = 0;

const plain = (s: string): string => s.replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
const box = (name: string) => page.locator(`[name="${name}"]`);
const row = (id: string) => page.locator(`[data-supplier="${id}"]`);
/** what the page says, without the marks that keep figures in place */
const says = (sel: string, text: string) => expect.poll(async () => plain((await page.locator(sel).allInnerTexts()).join(' ')).replace(/\s+/g, ' ')).toContain(text);
const drawer = () => kit.hub.deps.db.prepare(`SELECT expected_cash_minor FROM shifts WHERE staff_id = 'S_MGR' AND state = 'open'`).pluck().get() as number;
/** scrolled to as a person does (a script also scrolls what a finger cannot), it is what a finger there touches */
const reach = async (sel: string) => {
  const el = page.locator(sel).last();
  const size = page.viewportSize()!;
  await page.mouse.move(size.width / 4, size.height / 2);
  const touched = () =>
    el.evaluate((x) => {
      const b = x.getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return b.left >= -1 && b.right <= window.innerWidth + 1 && b.bottom <= window.innerHeight + 1 && top !== null && (x.contains(top) || top.contains(x));
    });
  for (let i = 0; i < 30 && !(await touched()); i += 1) {
    await page.mouse.wheel(0, 150);
    await page.waitForTimeout(60);
  }
  expect(await touched(), sel).toBe(true);
};

async function open(hash: string, lang: Lang = 'en'): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Manager', PIN.b);
  await page.evaluate((h) => (window.location.hash = h), hash);
}
async function openSupplier(id: string, lang: Lang = 'en'): Promise<void> {
  await open('#/suppliers', lang);
  await row(id).click();
  await expect(page.locator('[data-balance]')).toBeVisible();
}
/** the page at the three sizes in both languages, measured as the inventory pages are */
async function everywhere(name: string, go: (lang: Lang) => Promise<void>): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await go(lang);
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, v);
      await on.layout(page, `${name} ${size} ${lang}`);
      await on.shot(page, `${name}-${size}-${lang}`);
    }
  }
  await on.sizeTo(page, SIZES.tablet);
}
async function receive(supplier: string, qty: string, price: string, settle?: string, isNew = false): Promise<void> {
  await open('#/inventory');
  await button('inventory.action.receive').click();
  await box('supplier').fill(supplier);
  await page.locator('[data-supplier-pick] li button', { hasText: supplier }).click();
  if (isNew) {
    await page.locator('.dlg .btn--primary').click(); // "New supplier: …" is added at once (P-19)
    await expect(page.locator('.dlg')).toHaveCount(0); // a person cannot type behind it; a script can
    await expect(page.locator('[data-supplier-pick].is-on')).toContainText(supplier);
  }
  await box('search.0').fill('Flour');
  await page.locator('[data-picker="0"] [data-pick]', { hasText: 'Flour' }).click();
  await box('qty.0').fill(qty);
  await box('price.0').fill(price);
  if (settle !== undefined) await page.locator(`[name="settle"][value="${settle}"]`).check();
  if (settle === 'owner') await box('paid-note').fill('cash at the shop');
  await button('inventory.save').click();
  await expect(page.locator('.inv__count')).toBeVisible();
}
const asked = () => kit.hub.deps.db.prepare(`SELECT alert_id FROM alerts WHERE kind = 'petty_cash' AND state = 'open'`).pluck().get() as string;

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(150_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
  ({ kit, baseURL } = await on.station({ ...inv, prices: [], items: inv.items.map((x) => ({ ...x, must_weigh_on_receipt: false, track_piece_count: false, ...(x['stock_item_id'] === SX.beef ? { name: 'Flour' } : {}) })) }));
  // below the limit, so nobody is asked
  for (let i = 0; i < 8; i += 1) {
    const cash = await post(kit.hub, kit.manager, 'record-petty-cash', 'RecordPettyCash', { kind: 'in', amount_minor: 5_000 * RS, category_id: 'other' }, `kh-cash-${i}`);
    expect(cash.result, JSON.stringify(cash.error)).not.toHaveProperty('pending');
  }
  expect(drawer()).toBe(40_000 * RS);
  const entry = currentConfigEntry()!;
  const { settings, jurisdiction, tax_profiles } = hubBilling(entry.config);
  const billing = { ...settings, petty_cash_limit_minor: 10_000 * RS, jurisdiction, tax_profiles: tax_profiles.map((t) => ({ tax_class_id: t.tax_profile_id, name: t.tax_profile_id, taxes: t.taxes })) };
  swapBranchConfig({ ...entry, config: { ...entry.config, billing: billing as never, suppliers: SUPPLIERS as never } });
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Khata tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['cashier', 'inventory', 'suppliers', 'manager'] } });
  page = (await ui.screenOn(browser, baseURL, { token: d.token, device_id: d.deviceId, device_type: 'tablet' }, { viewport: SIZES.tablet })).page;
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[T-18; P-10] a delivery with each way of paying: the debt, the drawer and the mark for the Cash desk', async () => {
  const before = drawer();
  await receive('Karim Traders', '100', '22,000');
  await receive('Ali Vegetables', '10', '2,200', 'owner');
  expect(drawer(), 'the owner paid: the drawer does not move').toBe(before);
  await receive('Ali Vegetables', '20', '4,400', 'counter');
  await expect.poll(drawer, 'paid with the same tap: the payment follows the delivery').toBe(before - 4_400 * RS);
  await receive('New Gas Shop', '5', '1,100', 'later', true);
  await open('#/suppliers');
  await says('[data-supplier="KT"]', 'Rs 22,000');
  await says('.inv', 'New Gas Shop');
  await everywhere('35-list', (lang) => open('#/suppliers', lang).then(() => expect(row('KT')).toBeVisible()));
});

test('[T-18; P-22, P-24, P-25] under the limit it is paid; over it, it asks, and pays only when approved', async () => {
  const before = drawer();
  const pay = async (amount: string) => {
    await page.locator('[data-balance]').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).click();
    await page.locator('[data-form="pay"] input[name="source"][value="counter"]').check();
    await page.locator('[data-form="pay"] input[name="amount"]').first().fill(amount);
  };
  await openSupplier('KT');
  await pay('6,000');
  await page.locator('[data-form="pay"]').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).last().click();
  await says('.inv', 'Paid Rs 6,000 to Karim Traders.');
  expect(drawer()).toBe(before - 6_000 * RS);
  await says('[data-balance]', 'Rs 16,000');
  await pay('5,000');
  await expect(page.locator('[data-form="pay"]')).toContainText(tr('en', 'kh.pay.will_ask'));
  await button('kh.pay.ask').click();
  await expect(page.locator('[data-waiting]')).toBeVisible();
  expect(drawer(), 'nothing is paid before the answer').toBe(before - 6_000 * RS);
  const got = await answer(kit.hub, kit.owner, asked(), 'approve');
  expect(got.status, JSON.stringify(got.error)).toBe(200);
  await openSupplier('KT');
  await says('[data-balance]', 'Rs 11,000');
  await expect(page.locator('[data-waiting]')).toHaveCount(0);
  expect(drawer()).toBe(before - 11_000 * RS);
});

/** px left between the words of a button and its edge, the smaller side (below 0 = the words run over it) */
const wordRoom = (all: Locator) =>
  all.evaluateAll((els) =>
    els.map((x) => {
      const words = document.createRange();
      words.selectNodeContents([...x.childNodes].filter((n) => !(n instanceof HTMLInputElement)).at(-1)!);
      const [a, b] = [words.getBoundingClientRect(), x.getBoundingClientRect()];
      return Math.min(a.left - b.left, b.right - a.right);
    }),
  );

test('[T-18; P-22, 08e P7-23] on a phone the words Counter, Owner and Bank stand inside their buttons', async () => {
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await openSupplier('KT', lang);
    await on.sizeTo(page, SIZES.phone);
    await page.locator('[data-balance]').getByRole('button', { name: tr(lang, 'kh.pay'), exact: true }).click();
    const options = page.locator('[data-form="pay"] label:has(input[name="source"])');
    await expect(options).toHaveCount(3);
    const room = await wordRoom(options);
    for (const px of room) expect(px, `${lang}: ${room.join(', ')}`).toBeGreaterThanOrEqual(6);
    await page.locator('[data-form="pay"] input[name="source"][value="bank"]').check();
    await expect(box('reference')).toBeVisible();
  }
  await on.sizeTo(page, SIZES.tablet);
});

test('[T-18; P-6, 08e P7-29] an opened line on a phone: its buttons stand two in a row, the words inside them (picture 37)', async () => {
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await openSupplier('KT', lang);
    await on.sizeTo(page, SIZES.phone);
    await page.locator('.kh-stm tr:not(.is-gone) .kh-stm__o').filter({ hasText: 'Flour' }).first().click();
    const buttons = page.locator('.kh-btns.is-fill .btn');
    await expect(buttons.filter({ hasText: tr(lang, 'kh.move') })).toBeVisible();
    const room = await wordRoom(buttons);
    expect(room.length, 'the buttons of a delivery').toBeGreaterThanOrEqual(3);
    for (const px of room) expect(px, `${lang}: ${room.join(', ')}`).toBeGreaterThanOrEqual(6);
    const wide = await buttons.evaluateAll((els) => els.map((x) => x.getBoundingClientRect().width));
    for (const px of wide) expect(px, `${lang}: ${wide.join(', ')}`).toBeGreaterThanOrEqual(140);
    await on.shot(page, `37-line-phone-${lang}`);
  }
  await on.sizeTo(page, SIZES.tablet);
});

test('[P-47, D-10] on a phone an old date is asked about with its year, in both languages; "Change the date" keeps the form', async () => {
  const lines = () => kit.hub.deps.db.prepare(`SELECT COUNT(*) FROM supplier_lines`).pluck().get() as number;
  const before = lines();
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await openSupplier('KT', lang);
    await on.sizeTo(page, SIZES.phone);
    await button('kh.add_bill', lang).click();
    await box('what').fill('Gas');
    await box('amount').fill('900');
    await box('date').fill('2006-12-29');
    await button('kh.save', lang).click();
    await says('.dlg', lang === 'en' ? '29 December 2006, sure?' : '29 دسمبر 2006، پکا؟');
    await on.layout(page, `47-old-date phone ${lang}`);
    await on.shot(page, `47-old-date-phone-${lang}`);
    await button('kh.old.change', lang).click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(box('date')).toBeFocused();
    await expect(box('amount')).toHaveValue('900');
  }
  expect(lines(), 'nothing is written before a yes').toBe(before);
  await on.sizeTo(page, SIZES.tablet);
});

test('[T-18; P-26 – P-29] the statement adds up, line by line, at every size; its text and its paper', async () => {
  await everywhere('36-statement', (lang) => openSupplier('KT', lang));
  await openSupplier('KT');
  for (const figure of ['22,000', '16,000', '11,000']) await says('.inv', figure);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await button('kh.copy').click();
  const text = plain(await box('statement').inputValue());
  expect(text).toContain('Karim Traders');
  expect(text).toContain('11,000');
  await page.locator('input[name="copy_lang"][value="ur"]').check();
  await expect(box('statement')).toHaveAttribute('dir', 'rtl');
  await everywhere('44-copy', async (lang) => {
    await openSupplier('KT', lang);
    await button('kh.copy', lang).click();
    await expect(box('statement')).toBeVisible();
  });
  await openSupplier('KT');
  await button('kh.print').click();
  await expect(page.locator('.kh-paper')).toContainText(tr('en', 'billing.report.not_printed')); // this hub has no printer; the paper itself is commands.int.test.ts's [P-42]
});

test('[T-18; P-21, P-30] the Cash desk pays what is marked, and takes its own payment back', async () => {
  const receipt = kit.hub.deps.db.prepare(`SELECT bill_id FROM supplier_lines WHERE supplier_id = 'KT' AND bill_id IS NOT NULL LIMIT 1`).pluck().get() as string;
  const mark = await post(kit.hub, kit.manager, 'mark-supplier-bill', 'MarkSupplierBill', { bill_id: receipt, to_pay: true }, `kh-${(n += 1)}`);
  expect(mark.status, JSON.stringify(mark.error)).toBe(200);
  const before = drawer();
  const desk = page.locator('[data-desk-suppliers]');
  await everywhere('41-desk', async (lang) => {
    await open('#/bills', lang);
    await expect(desk.locator('[data-supplier="KT"]')).toBeVisible();
  });
  // P7-26: on a phone too it can be reached and tapped
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await open('#/bills', lang);
    await expect(desk.locator('[data-supplier="KT"]')).toBeAttached();
    await on.sizeTo(page, SIZES.phone);
    await reach('[data-desk-suppliers] [data-supplier="KT"] .btn');
  }
  await on.sizeTo(page, SIZES.tablet);
  await open('#/bills');
  await says('[data-desk-suppliers] [data-supplier="KT"]', 'Rs 11,000');
  await desk.locator('[data-supplier="KT"]').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).click();
  await page.locator('.dlg input[name="amount"]').first().fill('1,000');
  await page.locator('.dlg').getByRole('button', { name: tr('en', 'kh.pay'), exact: true }).click();
  await says('[data-desk-suppliers]', 'Paid Rs 1,000 to Karim Traders.');
  expect(drawer()).toBe(before - 1_000 * RS);
  await page.getByRole('button', { name: new RegExp(`^${tr('en', 'billing.desk.paid_my_shift')}`) }).click();
  await desk.locator('[data-entry]').filter({ hasText: '1,000' }).getByRole('button', { name: tr('en', 'kh.undo.go'), exact: true }).click();
  await page.locator('.dlg [name="note"]').fill('wrong amount');
  await page.locator('.dlg').getByRole('button', { name: tr('en', 'kh.undo.go'), exact: true }).click();
  await says('[data-desk-suppliers]', 'The entry is undone.');
  expect(drawer()).toBe(before);
});

test('[T-17; P-35 – P-38] "Settle up": the difference in words, put right there, agreed; a later entry is marked', async () => {
  const today = kit.business_date;
  const settle = async (lang: Lang = 'en') => {
    await openSupplier('KT', lang);
    await button('kh.agree', lang).click();
    await box('up_to').fill(today);
    await box('claimed').fill('13,200');
    await expect(page.locator('[data-difference]')).toBeVisible();
  };
  await everywhere('47-settle', settle);
  await settle();
  await expect(page.locator('[data-ours]')).toHaveAttribute('data-ours', String(11_000 * RS));
  await says('[data-difference]', 'They say Rs 2,200 more.');
  await button('kh.add_bill').click();
  await box('what').fill('Gas cylinder');
  await box('amount').fill('2,200');
  await button('kh.save').click();
  await says('[data-form="settle"]', 'Both say Rs 13,200.');
  await page.locator('[data-form="settle"] .btn--primary').click();
  await expect(page.locator('[data-agreed]')).toHaveAttribute('data-agreed', today);
  await button('kh.add_bill').click();
  await box('what').fill('Charcoal');
  await box('amount').fill('900');
  await button('kh.save').click();
  await says('[data-agreed]', '1 entry was added after that: Rs 900.');
  await everywhere('47-agreed', (lang) => openSupplier('KT', lang));
  await openSupplier('KT');
  // P-39, D-11: the amount that was agreed, not the balance after the bill that came behind it
  await expect(page.locator('[data-line]').filter({ hasText: 'Agreed up to' }).getByRole('button')).toHaveText(/: \u2066?Rs\u00a013,200/);
  await page.locator('[data-line]').filter({ hasText: 'Agreed up to' }).getByRole('button').click();
  await button('kh.undo').click();
  await box('note').fill('they counted again');
  await page.locator('.kh-ft .btn--primary').click();
  await expect(page.locator('[data-agreed]')).toHaveCount(0);
  await says('[data-balance]', 'Rs 14,100');
});

test("[T-18; P-46, 08e P7-25] Today so far in Urdu: no letter of the suppliers' rows is crossed by a line or by the next words", async () => {
  await open('#/reports', 'ur');
  const rows = page.locator('[data-today-suppliers] [data-supplier-day]');
  await expect(rows.first()).toBeVisible();
  for (const v of Object.values(SIZES)) {
    await on.sizeTo(page, v);
    const near = await rows.evaluateAll((all) =>
      all.flatMap((r) => {
        const pen = document.createElement('canvas').getContext('2d')!;
        const lines: { top: number; bottom: number }[] = [];
        const walk = document.createTreeWalker(r.firstElementChild!, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
          const s = getComputedStyle(n.parentElement!);
          pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
          const ink = pen.measureText(n.textContent!);
          const range = document.createRange();
          range.selectNodeContents(n);
          const b = range.getBoundingClientRect();
          const base = (b.top + b.bottom) / 2 + (ink.fontBoundingBoxAscent - ink.fontBoundingBoxDescent) / 2;
          lines.push({ top: base - ink.actualBoundingBoxAscent, bottom: base + ink.actualBoundingBoxDescent });
        }
        const out = lines.slice(1).flatMap((x, i) => (x.top < lines[i]!.bottom - 1 ? [`${r.textContent}: its two lines touch`] : []));
        const end = r.getBoundingClientRect().bottom - lines.at(-1)!.bottom;
        return end < 2 ? [...out, `${r.textContent}: ${end.toFixed(1)} px over the line`] : out;
      }),
    );
    expect(near, `${v.width}`).toEqual([]);
  }
  await on.sizeTo(page, SIZES.tablet);
});

test('[T-18; P-46, 08e P7-16, P7-18] My shift with many petty cash lines: each line and the whole shift report can be reached', async () => {
  await on.sizeTo(page, { width: 800, height: 1280 });
  await open('#/shift');
  await expect(page.locator('.b5-tk').last()).toBeVisible();
  for (let i = 0; i < 6; i += 1) {
    const paid = await post(kit.hub, kit.manager, 'record-petty-cash', 'RecordPettyCash', { kind: 'out', amount_minor: 100 * RS, category_id: 'other' }, `kh-out-${i}`);
    expect(paid.status, JSON.stringify(paid.error)).toBe(200);
  }
  await open('#/shift');
  await expect(page.locator('.b5-tk').nth(12)).toBeAttached();
  await reach('.b5-tk');
  await reach('.b5-countbox .btn');
  await on.sizeTo(page, SIZES.tablet);
  await open('#/shift');
  const coins = page.locator('.dk-cnt').filter({ has: page.locator('.dk-u3-coins') });
  await coins.click();
  await page.keyboard.type(String(drawer() / RS));
  await page.keyboard.press('Enter');
  const dlg = page.locator('.tk-dlg[role="dialog"]');
  await dlg.locator('.tk-dlg__acts .tk-btn--primary').click();
  await expect(page.locator('[data-shift-report]')).toBeVisible();
  await reach('[data-shift-slip]');
  await reach('.dk-main > .tk-btn--primary');
});

/** Nastaliq letters reach far over and under their line: every two lines of `.kh` that stand one above the other, by the ink of their letters */
const touching = () =>
  page.locator('.kh').first().evaluate((kh) => {
    const pen = document.createElement('canvas').getContext('2d')!;
    const lines: { text: string; left: number; right: number; mid: number; top: number; bottom: number }[] = [];
    const walk = document.createTreeWalker(kh, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const text = n.textContent!.trim();
      if (text === '' || n.parentElement!.closest('option, textarea') !== null) continue;
      const s = getComputedStyle(n.parentElement!);
      pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const ink = pen.measureText(text);
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const b of range.getClientRects()) {
        if (b.width < 2) continue;
        const base = (b.top + b.bottom) / 2 + (ink.fontBoundingBoxAscent - ink.fontBoundingBoxDescent) / 2;
        lines.push({ text: text.slice(0, 40), left: b.left, right: b.right, mid: (b.top + b.bottom) / 2, top: base - ink.actualBoundingBoxAscent, bottom: base + ink.actualBoundingBoxDescent });
      }
    }
    return lines.flatMap((a) =>
      lines.flatMap((b) => (b.mid - a.mid > 8 && a.left < b.right - 1 && b.left < a.right - 1 && b.top < a.bottom - 1 ? [`"${a.text}" / "${b.text}": ${(a.bottom - b.top).toFixed(1)} px`] : [])),
    );
  });

test("[T-18; P-20, 08e P7-32] in Urdu no line of the suppliers' pages runs into the one above it (pictures 35 - 37)", async () => {
  const today = kit.business_date;
  const old = new Date(Date.parse(today) - 5 * 86_400_000).toISOString().slice(0, 10);
  const bill = await post(kit.hub, kit.manager, 'add-supplier-bill', 'AddSupplierBill', { supplier_id: 'AV', date: old, amount_minor: 4_100 * RS, what: 'Mint' }, `kh-${(n += 1)}`);
  expect(bill.status, JSON.stringify(bill.error)).toBe(200);
  const goods = { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 3, confirm_large: true }], supplier_id: 'AV', settle: 'later' };
  const came = await post(kit.hub, kit.storeKeeper, 'receive-goods', 'ReceiveGoods', goods, `kh-${(n += 1)}`);
  expect(came.status, JSON.stringify(came.error)).toBe(200);
  const near: string[] = [];
  const look = async (name: string, go: () => Promise<void>) => {
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, SIZES.tablet);
      await go();
      await on.sizeTo(page, v);
      near.push(...(await touching()).map((x) => `${name} ${size}: ${x}`));
      await on.shot(page, `${name}-${size}-ur`);
    }
  };
  await look('p32-list', async () => {
    await open('#/suppliers', 'ur');
    await expect(row('AV').locator('.kh-sup__s > span')).toHaveCount(2);
  });
  await look('p32-page', () => openSupplier('AV', 'ur'));
  await look('p32-line', async () => {
    await openSupplier('AV', 'ur');
    await page.locator('.kh-stm__o').last().click();
    await expect(page.locator('[data-line-detail]')).toBeVisible();
  });
  await on.sizeTo(page, SIZES.tablet);
  expect(near).toEqual([]);
});
