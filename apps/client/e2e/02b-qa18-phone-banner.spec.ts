import { expect, test, type CDPSession, type Page } from '@playwright/test';
import type { AlertDetails } from '@pos/events';
import { alerts, type RaiseInput } from '../../hub/src/alerts/raise';
import { bootDineHub, floorOf, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';

// ⚠️ 01d v1.3.29 #134 (QA18-1 MAJOR, lead 10 Dec): on Imran's phone (the manager's floor, every phone screen) at most ONE
// banner card shows — the most urgent (urgent > action > info, newest first); the rest count into "{n} more new" (→ Inbox);
// no banner covers a tile, chip or button; the stack never reorders or moves within 1 s of a tap (a new arrival waits in
// "{n} more new"), so Open hits what the finger aimed at.
//
// The QA's three moments, raised on the hub as the real commands / ticks raise them (the same kinds, families, values
// and labels; alerts.raise on the hub's writer, as the printer status loop and the fires tick do):
//   1. an URGENT "Remove comp" (Sana's Undo a free item on T6);
//   2. the ACTION "Kitchen printer · Not printing", then the URGENT "Return · Token 1";
//   3. the ACTION "Running late" (Token 3), then the URGENT "Cash to safe · Rs 5,000" — with a tap on Open while the
//      second one arrives.
// Checked on EVERY animation frame from the first one the stack paints (a recorder in the page, rAF), under load (the
// CPU throttled 4×), on the QA's screen (a phone device in a 1568×711 window) and on a 390×844 phone.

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
const sanaName = PEOPLE.sana.name;
const removeComp = () =>
  raise({
    kind: 'remove_comp',
    subject: { stream_type: 'order', stream_id: id('O_T6') },
    target: { kind: 'answerers' },
    values: { order_id: id('O_T6'), order_item_id: id('OI_T6'), units: 1, reason_code: 'comped_by_mistake', note_id: null, has_note: false },
    details: { amount: 110_00, reason: 'comped_by_mistake', identifier: 'T6' } as AlertDetails,
    display: { kind_label_key: 'alert.remove_comp.lock', table_code: 'T6', point_code: null, requester_name: sanaName, device_name: null },
    dedupe_key: `remove_comp:${id('OI')}`,
    requester_staff_id: PEOPLE.sana.staff_id,
    request: { approver_role_ids: ['R_MGR'] },
  });
const printerOff = () =>
  raise({
    kind: 'printer_problem',
    subject: { stream_type: 'hub', stream_id: g.branch_id },
    target: { kind: 'managers' },
    values: { printer_id: 'PR_KITCHEN', waiting: 1 },
    display: { kind_label_key: 'alert.printer_problem.card' },
    details: { printer_name: 'Kitchen printer', problem: 'offline' } as AlertDetails,
    dedupe_key: `printer_problem:PR_KITCHEN:${id('p')}`,
  });
const returnToken1 = () =>
  raise({
    kind: 'return_items',
    subject: { stream_type: 'bill', stream_id: id('B_TK1') },
    target: { kind: 'answerers' },
    values: { return_id: id('R'), credit_invoice_id: id('CI'), invoice_id: id('I'), bill_id: id('B'), lines: [{ order_item_id: id('OI'), units: 1 }], reason_code: 'cold', has_note: false, note_id: null, credit_minor: 133_00 },
    details: { amount: 133_00, reason: 'cold', identifier: '#1', item: '1 × Chai' } as AlertDetails,
    display: { kind_label_key: 'alert.return_items.lock', table_code: null, point_code: null, requester_name: sanaName, device_name: null },
    dedupe_key: `return_items:${id('I')}`,
    requester_staff_id: PEOPLE.sana.staff_id,
    request: {},
  });
const runningLate = () =>
  raise({
    kind: 'slip_warning',
    subject: { stream_type: 'order', stream_id: id('O_TK3') },
    target: { kind: 'person', staff_id: PEOPLE.imran.staff_id },
    values: { table_key: id('tk3'), order_ids: [id('O_TK3')], escalate_ms: 120_000, table_label: '#3' },
    display: { kind_label_key: 'alert.slip_warning.lock', table_code: null },
    details: { minutes_late: 3, lines: [{ name: 'Malai Boti', quantity: 1, state: 'cooking' }] } as AlertDetails,
    dedupe_key: `slip:${id('tk3')}`,
    request: { receiver_staff_id: PEOPLE.imran.staff_id },
  });
const cashToSafe = () =>
  raise({
    kind: 'petty_cash',
    subject: { stream_type: 'shift', stream_id: id('SH') },
    target: { kind: 'answerers' },
    values: { entry_id: id('PE'), kind: 'drop', shift_id: id('SH'), amount_minor: 5_000_00, category_id: null, has_paid_to: false, advance_staff_id: null, has_note: false, bag_no: 'BAG-101' },
    details: { amount: 5_000_00, reason: 'drop', identifier: 'BAG-101', expected_minor: 9_383_00 } as AlertDetails,
    display: { kind_label_key: 'alert.cash_drop.lock', table_code: null, point_code: null, requester_name: sanaName, device_name: null },
    dedupe_key: `petty:${id('cmd')}`,
    requester_staff_id: PEOPLE.sana.staff_id,
    request: {},
  });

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

/** every painted frame: one card at most, the most urgent one, nothing under it */
function checkFrames(frames: Frame[], where: string, want: { first: string; family: string }): void {
  expect(frames.length, `${where}: the stack painted`).toBeGreaterThan(0);
  const many = frames.filter((f) => f.cards.length > 1);
  expect(many.map((f) => f.cards.map((c) => c.family)).slice(0, 3), `QA18-1 ${where}: more than one banner card on ${many.length} of ${frames.length} frames`).toEqual([]);
  const covered = frames.filter((f) => f.under.length > 0);
  expect(covered.map((f) => f.under).slice(0, 3), `QA18-1 ${where}: a tile / chip / button under the banner on ${covered.length} of ${frames.length} frames (first: frame ${frames.indexOf(covered[0]!)})`).toEqual([]);
  const last = frames.at(-1)!;
  expect(last.cards[0]?.id, `QA18-1 ${where}: the card shown is the most urgent (${want.family})`).toBe(want.first);
}

async function onPhoneFloor(page: Page): Promise<void> {
  await page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floorOf('T1'));
  await expect(page.getByRole('button', { name: /^T1(,|$)/ }).filter({ visible: true }).first()).toBeVisible();
}

async function throttle(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  return cdp;
}

for (const view of [
  { name: 'the QA\'s phone window 1568×711', viewport: { width: 1568, height: 711 } },
  { name: 'a 390×844 phone', viewport: { width: 390, height: 844 } },
]) {
  test(`[QA18-1 MAJOR; 01d v1.3.29 #134] Imran's phone floor (${view.name}): one banner card, the most urgent, "{n} more new"; nothing covered; nothing moves within 1 s of a tap`, async ({ browser }) => {
    const s = await ui.screenOn(browser, g.baseURL, g.imranPhone, { viewport: view.viewport });
    const open: string[] = [];
    try {
      // a phone device in a wide window shows its one name tile first; a phone-sized one opens the PIN pad at once
      await ui.signIn(s.page, PEOPLE.imran.name, PEOPLE.imran.pin, view.viewport.width <= 760);
      await onPhoneFloor(s.page);
      await throttle(s.page);

      // 1. the URGENT Remove comp on T6
      await record(s.page, 'T1');
      const comp = removeComp();
      open.push(comp);
      await expect.poll(async () => (await rec(s.page)).frames.length, { timeout: 20_000 }).toBeGreaterThan(10);
      checkFrames((await rec(s.page)).frames, `${view.name} · step 2 (Remove comp)`, { first: comp, family: 'urgent' });
      closeAlert(comp);
      open.splice(open.indexOf(comp), 1);
      await expect(s.page.locator(`.abns [data-alert="${comp}"]`)).toHaveCount(0, { timeout: 15_000 });

      // 2. the ACTION printer alert, then the URGENT return → the return on top, "1 more new"
      await record(s.page, 'T1');
      const printer = printerOff();
      open.push(printer);
      await expect(s.page.locator(`.abns [data-alert="${printer}"]`)).toBeVisible({ timeout: 15_000 });
      const ret = returnToken1();
      open.push(ret);
      await expect(s.page.locator(`.abns [data-alert="${ret}"]`)).toBeVisible({ timeout: 15_000 });
      await expect.poll(async () => (await rec(s.page)).frames.length, { timeout: 20_000 }).toBeGreaterThan(20);
      checkFrames((await rec(s.page)).frames, `${view.name} · step 3 (printer + Return)`, { first: ret, family: 'urgent' });
      await expect(s.page.locator('.abns [data-more-new]')).toContainText('1 more new', { timeout: 15_000 });

      // 3. the ACTION Running late, then a tap on Open while the URGENT Cash to safe arrives
      await record(s.page, 'T1');
      const late = runningLate();
      open.push(late);
      await expect(s.page.locator('.abns [data-more-new]')).toContainText('2 more new', { timeout: 15_000 });
      const card = s.page.locator('.abns .abn[data-alert]').first();
      const aimed = await card.getAttribute('data-alert');
      const btn = (await card.locator('> .btn').boundingBox())!;
      await s.page.mouse.move(btn.x + btn.width / 2, btn.y + btn.height / 2);
      await s.page.mouse.down();
      const safe = cashToSafe();
      open.push(safe);
      // the finger rests ~0.4 s (a real tap under load); the arrival must not move or swap the card under it
      await new Promise((r) => setTimeout(r, 400));
      await s.page.mouse.up();
      const r = await rec(s.page);
      expect(r.upHit, 'QA18-1: the tap lands on the Open of the card it aimed at').toEqual({ alert: aimed, open: true });
      const tapAt = r.taps.at(-1)!;
      const before = [...r.frames].reverse().find((f) => f.t <= tapAt);
      const within = r.frames.filter((f) => f.t > tapAt && f.t <= tapAt + 1_000);
      expect(within.length, 'QA18-1: frames painted within 1 s of the tap').toBeGreaterThan(3);
      const moved = within.filter((f) => JSON.stringify(f.cards.map((c) => [c.id, c.top, c.left])) !== JSON.stringify(before?.cards.map((c) => [c.id, c.top, c.left])) || JSON.stringify(f.tile) !== JSON.stringify(before?.tile));
      expect(moved.slice(0, 2), `QA18-1: the stack or the floor moved / reordered on ${moved.length} of ${within.length} frames within 1 s of the tap`).toEqual([]);
      checkFrames(r.frames, `${view.name} · step 4 (Running late + Cash to safe)`, { first: aimed!, family: 'urgent' });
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
