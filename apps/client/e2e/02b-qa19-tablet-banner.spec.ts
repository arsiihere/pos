import { expect, test, type Page } from '@playwright/test';
import type { AlertDetails } from '@pos/events';
import { alerts, type RaiseInput } from '../../hub/src/alerts/raise';
import { bootDineHub, floorOf, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 01d v1.3.31 (QA19-11, lead ruling): tablets get the QA18-1 banner rule. Two cards stacked over the floor chips and
// the first tiles on both tablets (5:22 Urdu, 5:38 English); a takeaway "Bag ready" card sat over the waiter's own table.
// On Bilal's tablet, on the floor and with a table's sheet open, in the QA's window (1568×711) and a 1280×800 tablet,
// English and Urdu: at most ONE card (the most urgent; the rest in "{n} more new"), never over a floor chip, a tile, a
// sheet's button or any other control, on every painted frame.

test.describe.configure({ mode: 'default' });
test.setTimeout(240_000);

let g: DineHub;
test.beforeAll(async () => {
  if (test.info().project.name !== 'tablet-landscape') return;
  g = await bootDineHub();
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the viewports are set per test');
});

let seq = 0;
const id = (p: string) => `${p}_${process.pid}_${(seq += 1)}`;
function raise(input: RaiseInput): string {
  let alert_id = '';
  g.hub.deps.writer.run((tx) => {
    const r = alerts.raise(alerts.tickCtx(tx, g.now()), input);
    if (r.events.length > 0) tx.append(r.events);
    alert_id = r.alert_id;
  });
  return alert_id;
}
function closeAlert(alert_id: string): void {
  g.hub.deps.writer.run((tx) => {
    const drafts = alerts.closeMany(alerts.tickCtx(tx, g.now()), [{ alert_id, reason: 'done' }]);
    if (drafts.length > 0) tx.append(drafts);
  });
}
/** an ACTION "Running late" for Bilal (his table T2) */
const runningLate = () =>
  raise({
    kind: 'slip_warning',
    subject: { stream_type: 'order', stream_id: id('O_T2') },
    target: { kind: 'person', staff_id: PEOPLE.bilal.staff_id },
    values: { table_key: id('t2'), order_ids: [id('O_T2')], escalate_ms: 120_000, table_label: 'T2' },
    display: { kind_label_key: 'alert.slip_warning.lock', table_code: 'T2' },
    details: { minutes_late: 3, lines: [{ name: 'Malai Boti', quantity: 1, state: 'cooking' }] } as AlertDetails,
    dedupe_key: `slip:${id('t2')}`,
    request: { receiver_staff_id: PEOPLE.bilal.staff_id },
  });
/** an ACTION "Food ready" for Bilal's table (as the Pass's Ready to serve raises it) */
const foodReady = (table: string) => {
  const order_id = id(`O_${table}`);
  return raise({
    kind: 'ready_to_serve',
    subject: { stream_type: 'order', stream_id: order_id },
    target: { kind: 'person', staff_id: PEOPLE.bilal.staff_id },
    values: { order_id, point_id: 'GP_PASS', table_id: `DT_${table}`, window_ms: 600_000, table_label: table },
    display: { table_code: table, point_code: 'Pass', kind_label_key: 'alert.ready_to_serve' },
    details: { identifier: table, lines: [{ name: 'Chicken Tikka', quantity: 2, state: 'ready' }] } as AlertDetails,
    dedupe_key: `rts:${order_id}`,
  });
};

// ------------------------------------------------------------------------------------------------ the frame recorder

interface Frame {
  t: number;
  cards: Array<{ id: string; family: string; top: number; left: number; h: number }>;
  more: string | null;
  under: string[];
  /** a reference tile's box (the floor never moves under the finger either) */
  tile: { top: number; left: number } | null;
}
interface Rec {
  frames: Frame[];
  taps: number[];
  upHit: { alert: string | null; open: boolean } | null;
  stop: boolean;
}

async function record(page: Page, tileName: string): Promise<void> {
  await page.evaluate((tileName) => {
    const w = window as unknown as { __rec: Rec };
    w.__rec = { frames: [], taps: [], upHit: null, stop: false };
    // eslint-disable-next-line no-restricted-syntax -- the page's own frame clock (the frames are stamped with it)
    document.addEventListener('pointerdown', () => w.__rec.taps.push(performance.now()), true);
    document.addEventListener(
      'pointerup',
      (e) => {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const card = el?.closest('[data-alert]') ?? null;
        w.__rec.upHit = { alert: card?.getAttribute('data-alert') ?? null, open: el?.closest('.abn > .btn') != null };
      },
      true,
    );
    const clipOf = (el: Element): DOMRect | null => {
      let r = el.getBoundingClientRect();
      let top = Math.max(r.top, 0);
      let bottom = Math.min(r.bottom, window.innerHeight);
      let left = Math.max(r.left, 0);
      let right = Math.min(r.right, window.innerWidth);
      for (let p = el.parentElement; p !== null; p = p.parentElement) {
        const o = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(o.overflow + o.overflowX + o.overflowY)) {
          r = p.getBoundingClientRect();
          top = Math.max(top, r.top);
          bottom = Math.min(bottom, r.bottom);
          left = Math.max(left, r.left);
          right = Math.min(right, r.right);
        }
      }
      return bottom > top && right > left ? new DOMRect(left, top, right - left, bottom - top) : null;
    };
    const tick = () => {
      const rec = w.__rec;
      if (rec.stop) return;
      const stackEl = document.querySelector('.abns');
      const cardEls = stackEl === null ? [] : [...stackEl.querySelectorAll<HTMLElement>('.abn[data-alert]')];
      if (stackEl !== null && cardEls.length > 0) {
        // every card (and the "more" bar) the stack paints, each box checked on its own
        const boxes = [...stackEl.children].map((c) => c.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
        const under = [...document.querySelectorAll('button, [role="button"], a[href], input, select, textarea')]
          .filter((el) => !stackEl.contains(el) && el.closest('[aria-hidden="true"], [inert]') === null)
          .filter((el) => getComputedStyle(el).visibility !== 'hidden')
          .map((el) => ({ el, r: clipOf(el) }))
          .filter((x): x is { el: Element; r: DOMRect } => x.r !== null)
          .filter(({ r }) => boxes.some((s) => r.left < s.right - 1 && r.right > s.left + 1 && r.top < s.bottom - 1 && r.bottom > s.top + 1))
          .map(({ el }) => el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 40));
        const tileEl = [...document.querySelectorAll('[role="button"], button')].find((el) => new RegExp(`^${tileName}(,|$)`).test(el.getAttribute('aria-label') ?? '')) ?? null;
        const tb = tileEl?.getBoundingClientRect() ?? null;
        rec.frames.push({
          // eslint-disable-next-line no-restricted-syntax -- the page's own frame clock (taps are stamped with it)
          t: performance.now(),
          cards: cardEls.map((c) => {
            const b = c.getBoundingClientRect();
            return { id: c.getAttribute('data-alert') ?? '', family: c.getAttribute('data-family') ?? '', top: Math.round(b.top), left: Math.round(b.left), h: Math.round(b.height) };
          }),
          more: stackEl.querySelector('[data-more-new]')?.textContent?.trim() ?? null,
          under,
          tile: tb === null ? null : { top: Math.round(tb.top), left: Math.round(tb.left) },
        });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, tileName);
}
const rec = (page: Page) => page.evaluate(() => (window as unknown as { __rec: Rec }).__rec);

/** every painted frame: one card at most, nothing under it */
function checkFrames(frames: Frame[], where: string): void {
  expect(frames.length, `${where}: the stack painted`).toBeGreaterThan(0);
  const many = frames.filter((f) => f.cards.length > 1);
  expect(many.map((f) => f.cards.map((c) => c.id)).slice(0, 3), `QA19-11 ${where}: more than one banner card on ${many.length} of ${frames.length} frames`).toEqual([]);
  const covered = frames.filter((f) => f.under.length > 0);
  expect(covered.map((f) => f.under).slice(0, 3), `QA19-11 ${where}: a chip / tile / button under the banner on ${covered.length} of ${frames.length} frames`).toEqual([]);
}

for (const view of [
  { name: 'the QA window 1568×711', viewport: { width: 1568, height: 711 } },
  { name: 'a 1280×800 tablet', viewport: { width: 1280, height: 800 } },
]) {
  for (const lang of ['en', 'ur'] as const) {
    test(`[QA19-11; 01d v1.3.31] Bilal's tablet (${view.name}, ${lang}): one card, never over floor chips, tiles or an open sheet`, async ({ browser }) => {
      const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: view.viewport });
      const open: string[] = [];
      try {
        await ui.signIn(s.page, PEOPLE.bilal.name, PEOPLE.bilal.pin);
        if (lang === 'ur') {
          await s.page.goto(`${g.baseURL}/staff/?lang=ur`);
          await ui.signIn(s.page, PEOPLE.bilal.name, PEOPLE.bilal.pin).catch(() => undefined);
        }
        await s.page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floorOf('T1'));
        await expect(s.page.getByRole('button', { name: /^T1(,|$)/ }).filter({ visible: true }).first()).toBeVisible();
        // the floor: two cards arrive
        await record(s.page, 'T1');
        open.push(foodReady('T5'));
        open.push(runningLate());
        await expect(s.page.locator('.abns .abn[data-alert]').first()).toBeVisible({ timeout: 15_000 });
        // (a moment for a second card to arrive: before QA19-11 the tablet showed two)
        await expect(s.page.locator('.abns .abn[data-alert]')).toHaveCount(2, { timeout: 3_000 }).catch(() => undefined);
        await expect.poll(async () => (await rec(s.page)).frames.length, { timeout: 20_000 }).toBeGreaterThan(20);
        checkFrames((await rec(s.page)).frames, `${view.name} ${lang} · floor`);
        await expect(s.page.locator('.abns [data-more-new]')).toBeVisible({ timeout: 15_000 });
        // a table's sheet open: a new card arrives
        await s.page.evaluate(() => {
          (window as unknown as { __rec: { stop: boolean } }).__rec.stop = true;
        });
        await ui.openTable(s.page, 'T1', floorOf('T1'));
        const fresh = foodReady('T6');
        open.push(fresh);
        // nothing floats over the sheet or beside it (over the floor's chips and tiles) …
        await s.page.waitForTimeout(1_500);
        await expect(s.page.locator('.abns .abn[data-alert]')).toHaveCount(0);
        // … it shows once the sheet closes, on the floor, alone and over nothing
        await s.page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floorOf('T1'));
        await expect(ui.sheet(s.page)).toHaveCount(0);
        await record(s.page, 'T1');
        await expect(s.page.locator(`.abns [data-alert="${fresh}"]`)).toBeVisible({ timeout: 5_000 });
        await expect.poll(async () => (await rec(s.page)).frames.length, { timeout: 20_000 }).toBeGreaterThan(20);
        checkFrames((await rec(s.page)).frames, `${view.name} ${lang} · after the sheet`);
      } finally {
        for (const a of open) {
          try {
            closeAlert(a);
          } catch {
            /* already closed */
          }
        }
        await s.context.close();
      }
    });
  }
}

// ⚠️ 01d v1.3.31 (QA19-20): an urgent request reached Imran's phone while he was on "To verify" — only the badges changed.
// On a phone an urgent request shows its card on every screen, the Manager tools pages too.
for (const view of [
  { name: 'the QA window 1568×711', viewport: { width: 1568, height: 711 } },
  { name: 'a 390×844 phone', viewport: { width: 390, height: 844 } },
]) {
  test(`[QA19-20; 01d v1.3.31] Imran's phone on To verify (${view.name}): an urgent request shows its card`, async ({ browser }) => {
    const s = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: view.viewport });
    const open: string[] = [];
    try {
      await ui.signIn(s.page, PEOPLE.imran.name, PEOPLE.imran.pin, view.viewport.width <= 760);
      for (const path of ['/to-verify', '/day-close']) {
        await s.page.evaluate((p) => (window.location.hash = `#${p}`), path);
        await s.page.waitForTimeout(500);
        const ask = raise({
          kind: 'petty_cash',
          subject: { stream_type: 'shift', stream_id: id('SH') },
          target: { kind: 'answerers' },
          values: { entry_id: id('PE'), kind: 'drop', shift_id: id('SH'), amount_minor: 914_00, category_id: null, has_paid_to: false, advance_staff_id: null, has_note: false, bag_no: 'BAG-9' },
          details: { amount: 914_00, reason: 'drop', identifier: 'BAG-9', expected_minor: 914_00 } as AlertDetails,
          display: { kind_label_key: 'alert.cash_drop.lock', table_code: null, point_code: null, requester_name: PEOPLE.sana.name, device_name: null },
          dedupe_key: `petty:${id('cmd')}`,
          requester_staff_id: PEOPLE.sana.staff_id,
          request: {},
        });
        open.push(ask);
        await expect(s.page.locator(`.abns [data-alert="${ask}"]`), `${path}: the urgent card`).toBeVisible({ timeout: 15_000 });
        closeAlert(ask);
        await expect(s.page.locator(`.abns [data-alert="${ask}"]`)).toHaveCount(0, { timeout: 15_000 });
      }
    } finally {
      for (const a of open) {
        try {
          closeAlert(a);
        } catch {
          /* already closed */
        }
      }
      await s.context.close();
    }
  });
}
