import { expect, test, type Page } from '@playwright/test';
import { hubBilling } from '../../hub/src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { answer, post, STAFF, type Who } from '../../hub/test/billing/fixtures';
import { sheetInventory, SX, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 15 v0.3 §9, T-20 (the petty cash half): petty cash joined to deliveries on the screens of docs/design/08e/phase-8/
// (60, 61), on the file's OWN fresh hub: the two lists, the join, the supplier's page, the join opened and undone. The
// drawer never moves. Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// `INV_SHOTS=<folder>` also saves every page.

const RS = 100;
const SUPPLIERS = [{ supplier_id: 'KT', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true }];
const NAMES: Record<string, string> = { [SX.beef]: 'Tomatoes', [SX.rice]: 'Garlic', [SX.paye]: 'Chicken' };
let kit: SheetKit;
let baseURL = '';
let page: Page;
let n = 0;

const plain = (s: string): string => s.replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const button = (key: keyof typeof en, lang: Lang = 'en', values: Record<string, string> = {}) => page.getByRole('button', { name: tr(lang, key, values), exact: true });
const box = (name: string) => page.locator(`[name="${name}"]`);
const says = (sel: string, text: string) => expect.poll(async () => plain((await page.locator(sel).allInnerTexts()).join(' ')).replace(/\s+/g, ' ')).toContain(text);
const db = () => kit.hub.deps.db;
const drawer = () => db().prepare(`SELECT expected_cash_minor FROM shifts WHERE staff_id = 'S_MGR' AND state = 'open'`).pluck().get() as number;
async function send(route: string, type: string, payload: object, who: Who = kit.manager): Promise<Record<string, unknown>> {
  kit.hub.clock.advance(1_000);
  const r = await post(kit.hub, who, route, type, payload as never, `pj-${(n += 1)}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result as never;
}
async function came(item: string, kg: number, rupees: number, more: object = {}): Promise<string> {
  await send('receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: item, unit_name: 'kg', qty_num: kg, confirm_large: true, confirm_large_price: true, price_total_minor: String(rupees * RS) }], ...more }, kit.storeKeeper);
  return db().prepare('SELECT bill_id FROM supplier_bills ORDER BY seq DESC LIMIT 1').pluck().get() as string;
}
async function open(lang: Lang = 'en'): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Manager', PIN.b);
  await page.evaluate(() => (window.location.hash = '#/suppliers'));
  await expect(page.locator('[data-petty-open]')).toBeVisible();
}
const lists = async (lang: Lang = 'en') => {
  await open(lang);
  await page.locator('[data-petty-open]').click();
  await expect(page.locator('[data-petty="deliveries"]')).toBeVisible();
};
const joinForm = async (entry: string, lang: Lang = 'en') => {
  await lists(lang);
  await page.locator(`[data-entry="${entry}"] button`).click();
  await expect(page.locator('[data-form="join"]')).toBeVisible();
};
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
let money: string;
let [advance, ice, tomatoes, garlic, chicken] = ['', '', '', '', ''];

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(150_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
  ({ kit, baseURL } = await on.station({ ...inv, prices: [], items: inv.items.map((x) => ({ ...x, must_weigh_on_receipt: false, track_piece_count: false, ...(NAMES[x['stock_item_id'] as string] === undefined ? {} : { name: NAMES[x['stock_item_id'] as string] }) })) }));
  for (let i = 0; i < 4; i += 1) await send('record-petty-cash', 'RecordPettyCash', { kind: 'in', amount_minor: 5_000 * RS, category_id: 'other' });
  const entry = currentConfigEntry()!;
  const { settings, jurisdiction, tax_profiles } = hubBilling(entry.config);
  const petty_categories = settings.petty_categories.map((c) => (c.category_id === 'supplies' ? { ...c, name: 'Ice', for_goods: true } : c));
  const billing = { ...settings, petty_categories, petty_cash_limit_minor: 10_000 * RS, jurisdiction, tax_profiles: tax_profiles.map((t) => ({ tax_class_id: t.tax_profile_id, name: t.tax_profile_id, taxes: t.taxes })) };
  swapBranchConfig({ ...entry, config: { ...entry.config, billing: billing as never, suppliers: SUPPLIERS as never } });
  // given 3,000, spent 2,600; ice for 600; the goods they bought, and one delivery on account
  const approved = async (r: Record<string, unknown>) => expect((await answer(kit.hub, kit.owner, (r['pending'] as { alert_id: string }).alert_id, 'approve')).status).toBe(200);
  const given = await send('record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: 3_000 * RS, category_id: 'supplies', advance_staff_id: STAFF.orderTaker });
  await approved(given);
  advance = given['entry_id'] as string;
  await approved(await send('settle-petty-advance', 'SettlePettyAdvance', { entry_id: advance, spent_minor: 2_600 * RS, returned_minor: 400 * RS }));
  ice = (await send('record-petty-cash', 'RecordPettyCash', { kind: 'out', amount_minor: 600 * RS, category_id: 'supplies' }))['entry_id'] as string;
  tomatoes = await came(SX.beef, 5, 1_000);
  garlic = await came(SX.rice, 4, 1_600);
  chicken = await came(SX.paye, 20, 10_000, { supplier_id: 'KT', settle: 'later' });
  money = JSON.stringify([drawer(), db().prepare('SELECT * FROM petty_cash ORDER BY entry_id').all()]);
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Khata tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['cashier', 'inventory', 'suppliers'] } });
  page = (await ui.screenOn(browser, baseURL, { token: d.token, device_id: d.deviceId, device_type: 'tablet' }, { viewport: SIZES.tablet })).page;
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[T-20; O-32, O-35] part of the ice was for a supplier\'s delivery: its bill, and what is left of the ice', async () => {
  await joinForm(ice);
  await page.locator('[data-form="join"]').getByRole('button', { name: tr('en', 'pj.others', { n: '\u20661\u2069' }) }).click();
  await box(`part.${chicken}`).check();
  await box(`amount.${chicken}`).fill('500');
  await says('[data-left]', 'Rs 100 is left.');
  await everywhere0('61-part');
  await page.locator('[data-form="join"] .btn--primary').click();
  await says('.inv', 'Joined.');
  await says(`[data-entry="${ice}"]`, 'Rs 100 of 600 left');
  await everywhere('60-list', lists);
});
/** the open form itself at the three sizes, in the language it stands in */
async function everywhere0(name: string): Promise<void> {
  for (const [size, v] of Object.entries(SIZES)) {
    await on.sizeTo(page, v);
    await on.layout(page, `${name} ${size}`);
    await on.shot(page, `${name}-${size}-en`);
  }
  await on.sizeTo(page, SIZES.tablet);
}

test('[T-20; O-31] the advance bought two deliveries: nothing left, both lists are shorter, no money moved', async () => {
  await everywhere('61-join', async (lang) => {
    await joinForm(advance, lang);
    await box(`part.${tomatoes}`).check();
    await box(`part.${garlic}`).check();
    await says('[data-left]', plain(tr(lang, 'pj.nothing_left')));
  });
  await joinForm(advance);
  await box(`part.${tomatoes}`).check();
  await expect(box(`amount.${tomatoes}`)).toHaveValue('1,000');
  await box(`part.${garlic}`).check();
  await page.locator('[data-form="join"] .btn--primary').click();
  await says('.inv', 'Joined.');
  await says('[data-petty="entries"] h2', '(1)');
  await says('[data-petty="deliveries"] h2', '(0)');
  expect(JSON.stringify([drawer(), db().prepare('SELECT * FROM petty_cash ORDER BY entry_id').all()])).toBe(money);
});

test('[T-20; O-33] the supplier\'s page has the line; the join is undone there and stays in the record', async () => {
  const line = async (lang: Lang = 'en') => {
    await open(lang);
    await page.locator('[data-supplier="KT"]').click();
    await page.locator('[data-line] .kh-stm__o').last().click();
    await expect(button('pj.undo', lang)).toBeVisible();
  };
  await everywhere('61-supplier', async (lang) => {
    await open(lang);
    await page.locator('[data-supplier="KT"]').click();
    await says('[data-balance]', 'Rs 9,500');
  });
  await everywhere('61-line', line);
  await line();
  await button('pj.undo').click();
  await box('note').fill('wrong delivery');
  await everywhere0('61-undo');
  await button('pj.undo').last().click();
  await says('[data-balance]', 'Rs 10,000');
  await everywhere('61-opened', async (lang) => {
    await lists(lang);
    await page.locator('[data-petty="joins"] summary').click();
    await page.locator('[data-join].is-off button').click();
    await says('[data-undone]', 'wrong delivery');
  });
  await lists();
  await says(`[data-entry="${ice}"]`, 'Rs 600');
  expect(JSON.stringify([drawer(), db().prepare('SELECT * FROM petty_cash ORDER BY entry_id').all()])).toBe(money);
});

test('[QA P8B-42; O-31] "already paid", and somebody else joined it meanwhile: who did it stands in view, the page does not jump', async () => {
  // all of it paid, so the hub asks; more deliveries than one screen holds, the newest is the first of them
  let newest = '';
  for (let i = 0; i < 25; i += 1) newest = await came(SX.rice, 1, 100 + i, { supplier_id: 'KT', settle: 'later' });
  const paid = await send('pay-supplier-from-counter', 'PaySupplierFromCounter', { supplier_id: 'KT', amount_minor: (10_000 + 25 * 100 + 300) * RS, seen_seq: db().prepare(`SELECT MAX(seq) FROM supplier_lines WHERE supplier_id = 'KT'`).pluck().get() });
  expect((await answer(kit.hub, kit.owner, (paid['pending'] as { alert_id: string }).alert_id, 'approve')).status).toBe(200);
  await joinForm(ice);
  await box(`part.${newest}`).check();
  await page.locator('[data-form="join"] .kh-ft .btn--primary').click();
  await says('.dlg', 'is already paid');
  await send('join-petty-cash', 'JoinPettyCash', { join_id: '01JZZZZZZZZZZZZZZZZZZZZZZA', entry_id: ice, seen_left_minor: 600 * RS, parts: [{ bill_id: newest, amount_minor: 100 * RS }], rest_other: false, confirm_advance: true });
  await page.locator('.dlg .btn--primary').click();
  await expect(page.locator('.dlg')).toHaveCount(0);
  await says('[data-form="join"] [role="alert"]', 'joined this at');
  await expect(page.locator('[data-form="join"] [role="alert"]')).toBeInViewport();
});
