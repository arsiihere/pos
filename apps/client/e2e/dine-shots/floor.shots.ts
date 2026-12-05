import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { signInOn, tr, type Lang } from '../02b-support';
import { EMPTY, RUSH, startDine, type DineDemo, type Scene } from './dine-demo';
import { TILES } from './floor-scene';

// ⚠️ 02a-DINE lane U1a: the build shots of the Floor frames (INDEX.html "Floor · 11"), one file per frame, same names.
// ⚠️ U1b (02a v1.1.14 §6.17 DN-3; DN-G18): Floor, FloorOffline and FloorKiosk on the TILES scene (real orders, so the
// tile numbers come from the hub); the kiosk signs in the manager (Imran) for "Floor now".

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design/handoff/02a-dine/build-shots');
mkdirSync(OUT, { recursive: true });

const P = { width: 800, height: 1280 };
const L = { width: 1280, height: 800 };
const K = { width: 1920, height: 1080 };

interface Shot {
  name: string;
  scene: Scene;
  size: { width: number; height: number };
  lang: Lang;
  kiosk?: boolean;
  offline?: boolean;
  rush?: boolean;
}

const SHOTS: Shot[] = [
  { name: 'Floor__800x1280__en', scene: TILES, size: P, lang: 'en' },
  { name: 'Floor__1280x800__en', scene: TILES, size: L, lang: 'en' },
  { name: 'FloorRush__800x1280__en', scene: RUSH, size: P, lang: 'en', rush: true },
  { name: 'FloorRush__1280x800__en', scene: RUSH, size: L, lang: 'en', rush: true },
  { name: 'FloorEmpty__800x1280__en', scene: EMPTY, size: P, lang: 'en' },
  { name: 'FloorEmpty__1280x800__en', scene: EMPTY, size: L, lang: 'en' },
  { name: 'FloorOffline__800x1280__en', scene: TILES, size: P, lang: 'en', offline: true },
  { name: 'FloorOffline__1280x800__en', scene: TILES, size: L, lang: 'en', offline: true },
  { name: 'Floor__800x1280__ur', scene: TILES, size: P, lang: 'ur' },
  { name: 'Floor__1280x800__ur', scene: TILES, size: L, lang: 'ur' },
  { name: 'FloorKiosk__1920x1080__en', scene: TILES, size: K, lang: 'en', kiosk: true },
  { name: 'FloorKiosk__1920x1080__ur', scene: TILES, size: K, lang: 'ur', kiosk: true },
];

async function settle(page: Page): Promise<void> {
  await expect(page.locator('main.dn-floor')).toHaveAttribute('aria-busy', 'false');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

/**
 * ⚠️ U1b: what the TILES frames show, asserted before the shot — one state word + one number per tile from the hub's
 * fields (02a v1.1.14 §6.17 DN-3), one tile per merged party (DN-G15), floor headings (DN-G17), and Needs you /
 * "Floor now" rows (DN-G18). Language-free selectors (data-table, data-kind, the tile classes).
 */
async function checkTiles(page: Page, kiosk: boolean): Promise<void> {
  const tile = (table: string) => page.locator(`main.dn-floor [data-table="${table}"]`);
  // DN-G15: F1 + F2 is one wide tile, primary first
  await expect(tile('F1')).toHaveCount(1);
  await expect(tile('F2')).toHaveCount(0);
  await expect(tile('F1')).toContainText('F1 + F2');
  await expect(tile('F1')).toHaveClass(/dn-t--wide/);
  // DN-G3: the naan held after the karahi → the amber flag; G2 Ready (ready_lines); F3 late (late_min); G1 the next
  // food time (next_promise_ms, a clock time); a held round never makes F1 + F2 late
  await expect(tile('F1').locator('.dn-t__flag')).toHaveCount(1);
  await expect(tile('F1')).not.toHaveClass(/dn-t--late/);
  await expect(tile('G2')).toHaveClass(/dn-t--ready/);
  await expect(tile('G2')).toContainText('2');
  // late = the projected land past the promise (owner ruling 03a v1.2.17): late with its minutes, whatever the count
  await expect(tile('F3')).toHaveClass(/dn-t--late/);
  await expect(tile('F3').locator('.dn-t__n .num')).toHaveText(/^\d+$/);
  await expect(tile('G1')).toContainText(/\d{1,2}:\d{2}/);
  // DN-G17: a heading per floor, by its name; never "No zone"
  const heads = await page.locator('main.dn-floor .dn-zone__h > b').allTextContents();
  expect(heads.slice(0, 2)).toEqual(['Ground', 'Family Hall']);
  expect(heads.join(' ')).not.toMatch(/no zone/i);
  const rows = (kind: string) => page.locator(`.dn-nyr[data-kind="${kind}"]`);
  if (kiosk) {
    // DN-G18 "Floor now" (the manager on the kiosk): every late, ready and bill on the floor, plus the approval
    await expect(rows('ready')).toHaveCount(1);
    await expect(rows('late')).toHaveCount(2);
    await expect(rows('bill')).toHaveCount(3);
    await expect(rows('approval')).toHaveCount(1);
  } else {
    // Bilal's Needs you: his own tables only, no approvals
    await expect(rows('ready')).toHaveCount(1);
    await expect(rows('late')).toHaveCount(1);
    await expect(rows('approval')).toHaveCount(0);
  }
}

for (const shot of SHOTS) {
  test(shot.name, async ({ page }) => {
    let demo: DineDemo | null = await startDine(shot.scene);
    try {
      await page.setViewportSize(shot.size);
      await signInOn(page, shot.kiosk === true ? demo.kiosk : demo.tablet, shot.lang, shot.kiosk === true ? 'Imran' : 'Bilal', shot.kiosk === true ? '0123' : '1234');
      if (shot.kiosk === true) await page.evaluate(() => (window.location.hash = '#/tables'));
      await settle(page);
      // a taker's one-screen tablet opens on Mine (owner ruling 1); the rush frame is Everyone with dense tiles
      if (shot.rush === true) {
        await page.getByRole('button', { name: tr(shot.lang, 'dn.f.everyone'), exact: true }).first().click();
        await page.locator('.dn-icb[aria-pressed]').click();
      }
      if (shot.scene === TILES && shot.offline !== true) await checkTiles(page, shot.kiosk === true);
      if (shot.offline === true) {
        await demo.close();
        demo = null;
        await expect(page.locator('.dn-banner')).toBeVisible({ timeout: 30_000 });
      }
      await settle(page);
      await page.screenshot({ path: join(OUT, `${shot.name}.png`) });
      if (process.env['POS_DINE_TARGETS'] === '1') {
        const small = await page.locator('main.dn-floor button').evaluateAll((els) =>
          els
            .map((e) => ({ r: e.getBoundingClientRect(), c: e.className, t: (e.textContent ?? '').trim().slice(0, 20) }))
            .filter((x) => x.r.width > 0 && (x.r.height < 56 || x.r.width < 56))
            .map((x) => `${x.c}|${x.t}|${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
        );
        console.log(`TARGETS ${shot.name}: ${[...new Set(small)].join(' ; ')}`);
      }
    } finally {
      await demo?.close();
    }
  });
}
