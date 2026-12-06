import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { EventDraft } from '@pos/events';
import { signInOn, tr, type Lang } from '../02b-support';
import { FLOOR, startDine, type DineDemo } from './dine-demo';

// ⚠️ 02a-DINE lane U2: the build shots of the seat + order frames (SeatParty, OrderNew, OrderCart, LeaveGuard,
// OrderRefused) on the demo hub, portrait 800×1280 and landscape 1280×800, English and Urdu; each shot first asserts the
// frame's behaviour (02a v1.1.14 §8 DN-6 – DN-10; 02b v1.0.42 DN-2). Saved under docs/design/handoff/02a-dine/build-shots
// with the frames' names. Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.dine-shots.config.ts --trace off

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design/handoff/02a-dine/build-shots');
mkdirSync(OUT, { recursive: true });

const SIZES = { '800x1280': { width: 800, height: 1280 }, '1280x800': { width: 1280, height: 800 } } as const;
type Size = keyof typeof SIZES;
const portrait = (s: Size) => s === '800x1280';

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
}
const shot = async (page: Page, name: string) => {
  await settle(page);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
};

async function onFloor(page: Page, demo: DineDemo, size: Size, lang: Lang): Promise<void> {
  await page.setViewportSize(SIZES[size]);
  await signInOn(page, demo.tablet, lang, 'Bilal');
  await page.evaluate(() => (window.location.hash = '#/tables?floor=FL_G'));
  await expect(page.locator('main.dn-floor')).toHaveAttribute('aria-busy', 'false');
}
const tapTable = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}(,|$)`) }).filter({ visible: true }).first().click();
const add = async (page: Page, item: string, n = 1) => {
  for (let i = 0; i < n; i += 1) await page.locator(`.mi[aria-label="${item}"]`).click();
};

/** G3 (free, 4 seats): the seat sheet, 6 guests (a warning: bigger than the seats) */
async function seatG3(page: Page, lang: Lang): Promise<void> {
  await tapTable(page, 'G3');
  const seat = page.locator('[data-seat-sheet]');
  await expect(seat).toContainText(tr(lang, 'dn.seat.title', { c: 'G3' }));
  await expect(seat.getByRole('button', { name: tr(lang, 'dn.seat.start_pick') })).toBeDisabled();
  await seat.locator('.dn-guests').getByRole('button', { name: '6', exact: true }).click();
  await expect(seat.locator('.dn-lock')).toBeVisible();
}

for (const size of ['800x1280', '1280x800'] as const)
  for (const lang of ['en', 'ur'] as const) {
    test(`SeatParty + OrderNew + OrderCart + LeaveGuard · ${size} · ${lang}`, async ({ page }) => {
      const demo = await startDine(FLOOR);
      try {
        await onFloor(page, demo, size, lang);
        await shot(page, `Floor-shell__${size}__${lang}`);
        await seatG3(page, lang);
        await shot(page, `SeatParty__${size}__${lang}`);
        // Start order: nothing booked — the tile stays free until the first Send
        await page.locator('[data-seat-sheet]').getByRole('button', { name: tr(lang, 'dn.seat.start', { g: '6' }) }).click();
        await expect(page).toHaveURL(/#\/order\/dine_in\/G3\?free=1&guests=6&floor=FL_G/);
        const ctx = page.locator('.top .tk-ctx');
        await expect(ctx).toContainText(tr(lang, 'dn.ctx.table', { c: 'G3' }));
        await expect(page.locator('.top .tk-back')).toContainText(tr(lang, 'dn.back.floor'));
        await add(page, 'Raita', 2);
        await add(page, 'Naan', 6);
        await add(page, 'Water', 6);
        const send = page.getByRole('button', { name: tr(lang, 'dn.c.send_to', { c: 'G3' }) }).first();
        await expect(send).toBeVisible();
        await shot(page, `OrderNew__${size}__${lang}`);
        if (portrait(size)) {
          await page.locator('.ptabs button').nth(1).click();
          await expect(page.locator('.dn-ask, .tk-serve').first()).toBeVisible();
          await shot(page, `OrderCart__${size}__${lang}`);
          await page.locator('.ptabs button').first().click();
        } else await expect(page.locator('.dn-ask').first()).toContainText(tr(lang, 'dn.c.ask'));
        // Back → the leave guard: Keep it for G3 / Stay here / Throw it away
        await page.locator('.top .tk-back').click();
        const guard = page.locator('.dlg[role="dialog"]');
        await expect(guard).toContainText(tr(lang, 'dn.l.title', { c: 'G3' }));
        await expect(guard.getByRole('button', { name: tr(lang, 'dn.l.hold', { c: 'G3' }) })).toBeVisible();
        await shot(page, `LeaveGuard__${size}__${lang}`);
        await guard.getByRole('button', { name: tr(lang, 'dn.l.stay') }).click();
        // the first Send opens G3 (SubmitOrder { open_table }) and goes back to the floor it came from
        await send.click();
        await page.getByRole('button', { name: tr(lang, 'send.done') }).click();
        await expect(page).toHaveURL(/#\/tables\?floor=FL_G$/);
        const seated = demo.hub.deps.db.prepare(`SELECT s.party_size AS p FROM seating_tables st JOIN seatings s ON s.seating_id = st.seating_id WHERE st.table_id = 'G3'`).get() as { p: number } | undefined;
        expect(seated?.p).toBe(6);
      } finally {
        await demo.close();
      }
    });

    test(`OrderRefused · ${size} · ${lang}`, async ({ page }) => {
      const demo = await startDine(FLOOR);
      try {
        await onFloor(page, demo, size, lang);
        // G5: Bilal's, seated, no order yet — Take order, a cart, then the manager gives G5 to Owais
        await tapTable(page, 'G5');
        await page.locator('section.tv[role="dialog"]').locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first().click(); // ⚠️ 02a v1.1.15 DN-22: the Add slot
        await expect(page).toHaveURL(/#\/order\/dine_in\/seat-G5/);
        await add(page, 'Naan', 4);
        await add(page, 'Water', 2);
        await expect(page.locator('.top .tk-ctx')).toContainText(tr(lang, 'dn.ctx.table', { c: 'G5' }));
        const at = demo.hub.clock.branchNow();
        const env = { stream_type: 'table', stream_id: 'G5', schema_version: 1, occurred_at: at, actor_id: 'S_OWNER', device_id: 'D_SEED' };
        demo.hub.deps.writer.run((tx) =>
          tx.append([
            { ...env, event_type: 'TableHolderChanged', payload: { table_id: 'G5', seating_id: 'seat-G5', from_staff_id: 'S_BILAL', to_staff_id: 'S_OWAIS', reason: 'force_move', by_staff_id: 'S_OWNER' } },
            { ...env, event_type: 'TableLockReleased', payload: { table_id: 'G5', seating_id: 'seat-G5', staff_id: 'S_BILAL', reason: 'holder_changed' } },
          ] as EventDraft[]),
        );
        const refused = page.locator('.dlg[role="dialog"]');
        await expect(refused).toContainText(tr(lang, 'dn.err.moved_t', { c: 'G5', who: 'Owais' }), { timeout: 15_000 });
        await expect(refused).toContainText(tr(lang, 'dn.err.no_grant'));
        await expect(refused.getByRole('button', { name: tr(lang, 'dn.err.keep') })).toBeVisible();
        await shot(page, `OrderRefused__${size}__${lang}`);
      } finally {
        await demo.close();
      }
    });
  }
