import { expect, test } from '@playwright/test';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { AREAS, d, deliveryFile, deliveryTab, ids, LANGS, menuTile, newDelivery, Person, screen, trl } from './12-delivery-shared';

// ⚠️ 08e QA P9-78, P9-76: Delivery, New order, Pay first: the pay panel started in the narrow order column and ran out of the
// page at 1280, so "To pay" read "Rs 1" for Rs 1,040, and the change, the cross and Final bill were outside. It stands whole
// on the page, as in Takeaway, at every size, for bills of four, five and six figures; above the buyer details' amount the
// form stands over it with its Skip (BD-1). English and Urdu.
// A new step: one more size in SIZES or one more bill in BILLS. A blacklisted caller pays first, so the plan needs no tap.

deliveryFile('kiosk');
const SIZES = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
  { width: 800, height: 1280 },
  { width: 390, height: 844 },
] as const;
/** the Naan's price; the bill is that and Rs 100 for the way */
const BILLS = [
  { naan: 94_000, bill: '1,040' },
  { naan: 1_224_500, bill: '12,345' },
  { naan: 12_335_600, bill: '123,456' },
] as const;
let caller = 0;

for (const lang of LANGS)
  for (const size of SIZES)
    test(`[12 v1.8 §8; 05 v1.0.114 BD-1; QA P9-76, P9-78] Pay first at ${size.width} (${lang}): the panel whole, the buyer form over it, the change in full`, async ({ browser, request }) => {
      const manager = new Person('manager', d.managerKiosk).open();
      const base = currentConfigEntry()!;
      if (caller === 0) {
        const cashier = new Person('cashier', d.counter).open();
        expect((await cashier.command(request, 'OpenShift', { float_minor: 0, as_drawer: true })).status).toBe(200);
      }
      for (const b of BILLS) {
        const { jurisdiction } = base.config.billing!;
        const rules = jurisdiction.rules.map((r) => ({ ...r, buyer_id: { threshold_minor: 65_000, accepted_types: [{ type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' }] } }));
        swapBranchConfig({ ...base, config: { ...base.config, billing: { ...base.config.billing!, jurisdiction: { ...jurisdiction, rules } }, items: base.config.items.map((x) => (x.name === 'Naan' ? { ...x, price_minor: b.naan } : x)) } });
        caller += 1;
        const customer_id = ids.next();
        const phone = `03004446${String(caller).padStart(3, '0')}`;
        expect((await manager.command(request, 'CreateCustomer', { customer_id, phone, name: 'Sara Khan' })).status).toBe(200);
        expect((await manager.command(request, 'BlacklistCustomer', { customer_id, entry_id: ids.next(), reason: 'refused' })).status).toBe(200);
        expect((await manager.command(request, 'AddCustomerAddress', { customer_id, address_id: ids.next(), area_id: AREAS.lake.area_id, address_text: 'Plot 4, Block C', label: 'home' })).status).toBe(200);
        const s = await screen(browser, d.counter, 'cashier', size, lang);
        const page = s.page;
        try {
          if (size.width > 1000) await newDelivery(page, lang);
          else {
            // held upright and on a phone the menu and the cart are two tabs
            await deliveryTab(page, lang);
            await page.getByRole('button', { name: trl(lang, 'dl.board.new_order') }).first().click();
            await expect(menuTile(page, 'Naan')).toBeVisible({ timeout: 15_000 });
          }
          await menuTile(page, 'Naan').click();
          if (size.width <= 1000) await page.getByRole('button', { name: new RegExp(`^${trl(lang, 'order.tab.cart')}`) }).first().click();
          await page.locator('input[name="delivery_phone"]').fill(phone);
          await expect(page.locator('[data-pay-first]')).toBeVisible();
          await page.locator('label.tk-opt', { hasText: 'Plot 4' }).getByRole('radio').check();
          // ⚠️ 08e QA P9-82: the bar under a new delivery on a phone: "Rs 89" stood there for Rs 890
          if (size.width <= 1000) {
            const bar = await page.locator('.sbar').evaluate((el) => {
              const box = el.getBoundingClientRect();
              return [...el.querySelectorAll('.sbar__t b')].map((x) => {
                const r = document.createRange();
                r.selectNodeContents(x);
                const t = r.getBoundingClientRect();
                const outside = (p: Element): boolean => {
                  const b = p.getBoundingClientRect();
                  return (getComputedStyle(p).overflowX !== 'visible' && (t.left < b.left - 1 || t.right > b.right + 1)) || (p !== el && p.parentElement !== null && outside(p.parentElement));
                };
                const covered = [t.left + 2, t.right - 2].some((px) => { const h = document.elementFromPoint(px, t.top + t.height / 2); return h === null || !(x.contains(h) || h.contains(x)); });
                return { text: x.textContent, cut: outside(x) || covered || t.left < box.left || t.right > box.right };
              });
            });
            await page.screenshot({ path: test.info().outputPath(`dl-bar-${lang}-${size.width}-${b.naan}.png`) });
            expect(bar.map((x) => x.text), 'the whole amount, the way with it').toEqual([`Rs ${b.bill}`]);
            expect(bar.filter((x) => x.cut), `the bar ${b.bill}`).toEqual([]);
          }
          if (size.width > 1000) await page.keyboard.press('F8');
          else await page.locator('.sbar .btn--primary').click();
          const pay = page.locator('.tk-paypanel');
          await expect(pay.locator('[data-buyer="needed"]')).toContainText('650', { timeout: 15_000 });
          const whole = async (what: string) => {
            await page.screenshot({ path: test.info().outputPath(`dl-pay-${what}-${lang}-${size.width}-${b.naan}.png`) });
            const out = await pay.evaluate((el) => {
              const cut = (x: Element) => {
                const r = x.getBoundingClientRect();
                if (r.width === 0) return false;
                const hits = [r.left + 3, r.left + r.width / 2, r.right - 3].map((px) => document.elementFromPoint(px, r.top + r.height / 2));
                return r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || hits.some((h) => h === null || !el.contains(h));
              };
              return [...el.querySelectorAll('button, .money, .tk-tendered__v')].filter(cut).map((x) => (x.getAttribute('aria-label') ?? x.textContent ?? '').slice(0, 40));
            });
            expect(out, `${what} ${b.bill}: outside the page, or covered`).toEqual([]);
          };
          await expect(pay).toContainText(b.bill);
          await whole('due');
          await pay.locator('.tk-notes button').first().click();
          await pay.locator('.tk-final button').first().click();
          await page.locator('.b5-dlg').getByRole('button', { name: trl(lang, 'billing.buyer.refuses') }).click();
          await expect(pay.locator('[data-buyer="waived"]')).toBeVisible();
          expect(await pay.textContent()).not.toContain('{');
          await pay.locator('.tk-notes button').last().click();
          await whole('change');
        } finally {
          await s.context.close();
        }
      }
      swapBranchConfig(base);
    });
