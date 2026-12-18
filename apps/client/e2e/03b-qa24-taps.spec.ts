import { expect, test, type Locator, type Page } from '@playwright/test';
import { notPrintedLinesFailed } from '../../hub/src/ws/print-catch-up';
import { bootDineHub, PEOPLE, type DineHub } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { passPlaces } from './helpers/pass-layout';
import { aim, Api, dineOrder, paidToken, tapAfter, type Target } from './03b-qa23-support';

// ⚠️ 03b v1.0.42 KQ24-1, KQ24-2, KQ24-7, KQ24-8, KQ24-9, KQ24-10 (QA24, lead rulings): the tap-table gate, round 24. On the
// Pass at 1280 × 800, every tap is a real mouse tap at a point recorded BEFORE the action and probed at +0, +2.5 s, +5 s:
// (a) "Due … · Start now?" on a card in the left and right columns, top and bottom rows: the dialog and its Start now
//     wholly on the screen and not inside the card; tapped, the line starts (QA24-2: it opened inside the card, clipped);
// (b) a 9-line card: its 9th line, reached in the card's own scroll, starts and is marked done (QA24-1: the "+n more
//     lines" fold hid it);
// (c) a window-height change mid-test (the browser bar, an on-screen keyboard): the cards keep their height and place,
//     the taps aimed before it hit (QA24-10);
// (d) a 15 s pause before a tap: nothing moves by itself (QA24-9, the 8 s auto-compaction moved cards under a finger);
// (e) the kitchen printer down: "Not printed · Kitchen printer" wholly inside its card, no two chips of a line
//     intersect (QA24-8).
// Fail-first (run on f5f6bf54's client): (a) fails at its first corner — the dialog is inside the card and its Start now
// is hit by nothing. (b) and (d) test the fold and the 8 s compaction this round removed (their unit tests failed first).
// To add a step: a `row(...)` with its action and the targets aimed before it; it must hit 100 %.

test.describe.configure({ mode: 'default' });
test.setTimeout(300_000);
test.use({ actionTimeout: 8_000 });

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the screen sets its own window');
});

let g: DineHub;
test.afterEach(async () => {
  await g?.close();
});

const misses: string[] = [];
async function row(page: Page, label: string, action: () => Promise<void>, targets: Target[], probes?: readonly number[]): Promise<void> {
  try {
    await action();
  } catch (e) {
    const why = `${label}: could not run (${String(e).split('\n')[0]})`;
    console.log(`MISS ${why}`);
    misses.push(why);
    await page.keyboard.press('Escape');
    return;
  }
  if (process.env['QA24_SHOTS'] !== undefined) await page.screenshot({ path: `${process.env['QA24_SHOTS']}/${label.replace(/[^\w]+/g, '-')}.png` });
  for (const tg of targets) {
    const m = await tapAfter(page, tg, probes);
    if (m.length > 0) console.log(`MISS ${label}: ${m.join('; ')}`);
    else console.log(`HIT ${label} · ${tg.name}`);
    misses.push(...m.map((x) => `${label}: ${x}`));
  }
}

/** a tap that opened a line's "Due … · Start now?" / "Not printed yet" (as it should): Cancel, the screen as it was */
async function cancelAsk(page: Page): Promise<void> {
  const cancel = page.locator('.dlg.pass-confirm [data-confirm="cancel"]');
  if (await cancel.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false)) await cancel.click();
  await expect(page.locator('.dlg.pass-confirm')).toHaveCount(0);
}

/** the whole box of `l` is inside the window */
async function onScreen(page: Page, l: Locator): Promise<boolean> {
  const b = await l.boundingBox();
  const v = page.viewportSize()!;
  return b !== null && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height;
}

test('[03b v1.0.42 KQ24-1, -2, -7, -8, -9, -10] the Pass at 1280 × 800: Start now? in every corner, a 9-line card, a height change, a 15 s pause, the printer down — 100 % hit', async ({ browser, request }) => {
  g = await bootDineHub();
  misses.length = 0;
  const bilal = new Api(g, 'bilal', g.tablet1);
  const imran = new Api(g, 'imran', g.imranPhone);
  const sana = new Api(g, 'sana', g.counter1);
  // the Handi (no screen, kitchen printer only, room for 4): a paid takeaway of 4 Chicken Handi fills it first, so no
  // dine-in line fires by itself — each Start asks "Due … · Start now?". The Pass shows Dine-in only. T1 is the 9-line card.
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  const filler = await paidToken(request, sana, ['Chicken Handi', 'Chicken Handi', 'Chicken Handi', 'Chicken Handi']);
  const firedAt = (id: string) => (g.state().lines[id] as unknown as { fired_at: number | null } | undefined)?.fired_at ?? null;
  await expect.poll(() => filler.ids.filter((x) => firedAt(x) === null).length, { timeout: 15_000 }).toBe(0);
  const nine = await dineOrder(request, bilal, 'T1', ['Chicken Handi', 'Daal Mash', 'Chicken Handi', 'Daal Mash', 'Chicken Handi', 'Daal Mash', 'Chicken Handi', 'Daal Mash', 'Daal Mash']);
  const tables = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'];
  const orders: Array<{ order_id: string; ids: string[] }> = [];
  for (const t of tables) orders.push(await dineOrder(request, bilal, t, ['Chicken Handi', 'Daal Mash']));
  const db = g.hub.deps.db;
  /** (e) the kitchen printer down: every kitchen ticket sent so far failed (a live frame: the Pass is open) */
  const printerDown = async () => {
    await expect.poll(() => db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE kind = 'kitchen'`).pluck().get(), { timeout: 15_000 }).toBeGreaterThan(0);
    for (const j of db.prepare(`SELECT job_id, kind, printer_id, station_id, ticket_id FROM print_jobs WHERE kind = 'kitchen' AND acked_at IS NULL`).all() as Array<{ job_id: string; printer_id: string | null }>) {
      db.prepare('UPDATE print_jobs SET attempts = attempts + 1 WHERE job_id = ?').run(j.job_id);
      notPrintedLinesFailed(db)({ ...j, printer_id: j.printer_id ?? 'PR_KITCHEN' } as never, g.now());
    }
  };

  const s = await ui.screenOn(browser, g.baseURL, g.pass, { viewport: { width: 1280, height: 800 } });
  const page = s.page;
  await ui.signIn(page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await page.getByRole('button', { name: /^Dine-in/ }).click();
  await expect(page.locator('article.pc')).toHaveCount(9, { timeout: 20_000 });
  expect([nine, ...orders].flatMap((o) => o.ids).filter((x) => firedAt(x) !== null), 'no dine-in line fired by itself').toEqual([]);
  await page.waitForTimeout(1_500);
  const card = (o: { order_id: string }) => page.locator(`article.pc[data-order="${o.order_id}"]`);
  const lineOf = (o: { ids: string[] }, i: number) => page.locator(`.pl[data-id="${o.ids[i]}"]`);

  // (a) the corners of the grid: left and right column, top and bottom row (by the cards' drawn boxes)
  const boxes = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.pcards > .pslot > article.pc')].map((c) => ({ id: c.getAttribute('data-order')!, x: Math.round(c.parentElement!.offsetLeft), y: Math.round(c.parentElement!.offsetTop) }))); // ⚠️ KR3-16: the card's place (.pslot) in the grid
  const xs = boxes.map((b) => b.x);
  const ys = boxes.map((b) => b.y);
  const at = (x: number, y: number) => boxes.find((b) => b.x === x && b.y === y)?.id;
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...boxes.filter((b) => b.x === right).map((b) => b.y));
  const corners = [
    ['left column, top row', at(left, top)],
    ['right column, top row', at(right, top)],
    // ⚠️ 03b v1.0.46 KR3-16: columns end at different heights (cards as tall as their dishes): each column's own last card
    ['left column, bottom row', at(left, Math.max(...boxes.filter((b) => b.x === left).map((b) => b.y)))],
    ['right column, bottom row', at(right, bottom)],
  ] as const;
  expect(new Set(corners.map((c) => c[1])).size, `four corner cards: ${JSON.stringify(boxes)}`).toBe(4);
  const all = [nine, ...orders];
  for (const [where, id] of corners) {
    const o = all.find((x) => x.order_id === id)!;
    // a line of the card not fired yet (the hub's plan: a Daal fires 10 min after its Handi, as the station has room)
    const i = o.ids.findIndex((x) => firedAt(x) === null);
    if (i < 0) {
      misses.push(`Start now? ${where}: every line of ${id} fired already (the test's plan)`);
      continue;
    }
    const daal = lineOf(o, i);
    const start = daal.locator('.btn--start');
    await start.scrollIntoViewIfNeeded();
    await start.click();
    const dlg = page.locator('.dlg.pass-confirm');
    const ok = dlg.locator('[data-confirm="ok"]');
    const opened = await dlg.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false);
    if (!opened) {
      misses.push(`Start now? ${where}: no dialog`);
      continue;
    }
    await expect.soft(dlg, `QA24-2 ${where}: the ask names the due time`).toContainText('Start now?');
    expect.soft(await onScreen(page, dlg), `QA24-2 ${where}: the dialog wholly on the screen`).toBe(true);
    expect.soft(await onScreen(page, ok), `QA24-2 ${where}: "Start now" wholly on the screen`).toBe(true);
    expect.soft(await dlg.evaluate((d) => d.closest('article.pc') === null), `QA24-2 ${where}: the dialog is not inside the card`).toBe(true);
    // the tap gate: Start now, aimed as it opened, probed and tapped where it was
    await row(page, `A ${where}: Start now?`, async () => undefined, [await aim(page, `Start now (${where})`, ok, false)]);
    await expect.soft(daal, `QA24-2 ${where}: tapped, the line starts`).toHaveAttribute('data-state', 'flame', { timeout: 10_000 }); // ⚠️ 03b v1.0.45 KR3-1: the flame (was the "cooking" chip)
  }
  await expect(page.locator('.dlg.pass-confirm')).toHaveCount(0);

  // the lines started now have their tickets: the printer does not answer
  await printerDown();
  await page.waitForTimeout(1_000);

  // (e) QA24-8 ⚠️ 03b v1.0.45 KR3-1 / KR3-2: the print warning is the orange printer-with-slash in the row's end slot
  // ("Not printed · Kitchen printer" its title), beside the pill, wholly inside its card; no two parts of a row intersect
  const chips = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('article.pc .pl')].map((l) => {
      const c = l.closest('article.pc')!.getBoundingClientRect();
      const r = [...l.querySelectorAll<HTMLElement>(':scope > *, .pl__end > *')].filter((x) => !x.classList.contains('pl__end') && !x.classList.contains('pl__o')).map((x) => ({ b: x.getBoundingClientRect() }));
      const overlap = r.some((a, i) => r.some((b, j) => j > i && a.b.width > 0 && b.b.width > 0 && a.b.left < b.b.right - 0.5 && b.b.left < a.b.right - 0.5 && a.b.top < b.b.bottom - 0.5 && b.b.top < a.b.bottom - 0.5));
      const warn = l.querySelector<HTMLElement>('[data-mark="not_printed"]');
      const wb = warn?.getBoundingClientRect();
      return { id: l.getAttribute('data-id'), overlap, title: warn?.getAttribute('title') ?? null, warnInside: wb === undefined ? null : wb.left >= c.left - 0.5 && wb.right <= c.right + 0.5 };
    }),
  );
  expect.soft(chips.filter((c) => c.overlap), 'QA24-8: no two parts of a row intersect').toEqual([]);
  const warned = chips.filter((c) => c.title === 'Not printed · Kitchen printer');
  expect.soft(warned.length, 'QA24-8: the printer is down — rows carry the printer-with-slash titled "Not printed · Kitchen printer"').toBeGreaterThan(0);
  expect.soft(warned.filter((c) => c.warnInside !== true), 'QA24-8: the mark is wholly inside its card').toEqual([]);

  // (b) QA24-1: the 9-line card's 9th line is in the card's own scroll; it starts, then (a fired line) Done
  const ninth = lineOf(nine, 8);
  await expect(card(nine).locator('.pl')).toHaveCount(9);
  await expect(card(nine).locator('.pc__more')).toHaveCount(0);
  // its Start (not fired: "Due … · Start now?" opens, then Start now — both aimed where they are, probed, tapped)
  await row(page, 'B T1 9th line Start', async () => undefined, [await aim(page, 'T1 9th Start', ninth.locator('.btn--start'))]);
  const due = page.locator('.dlg.pass-confirm [data-confirm="ok"]');
  if (await due.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) {
    expect.soft(await onScreen(page, due), 'QA24-2: the 9th line\'s Start now wholly on the screen').toBe(true);
    await row(page, 'B T1 9th line Start now', async () => undefined, [await aim(page, 'T1 9th Start now', due, false)]);
  }
  await expect.soft(ninth, 'QA24-1: the 9th line started').toHaveAttribute('data-state', 'flame', { timeout: 10_000 }); // ⚠️ v1.0.45 KR3-1
  // its Done: before its time the hub asks "Done already? Tap again" — the overlay over the Done box; the tap there confirms
  await row(page, 'B T1 9th line Done', async () => undefined, [await aim(page, 'T1 9th Done', ninth.locator('.btn--done'))]);
  // the printer is down: "Not printed yet · Mark done anyway?" (KQ17-2) first, in the page layer
  const anyway = page.locator('.dlg.pass-confirm [data-confirm="ok"]');
  if (await anyway.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) {
    expect.soft(await onScreen(page, anyway), 'QA24-2: "Mark done anyway" wholly on the screen').toBe(true);
    await row(page, 'B T1 9th line Mark done anyway', async () => undefined, [await aim(page, 'T1 9th Mark done anyway', anyway, false)]);
  }
  const ask = page.locator('.pl__ask.btn--confirm');
  if (await ask.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false)) {
    expect.soft(await onScreen(page, ask), 'QA24-2: the early-Done ask wholly on the screen').toBe(true);
    expect.soft(await ask.evaluate((b) => b.closest('article.pc') === null), 'QA24-2: the early-Done ask is not inside the card').toBe(true);
    const confirm = await aim(page, 'T1 9th Done again', ask, false);
    // the ask lives CONFIRM_MS (5 s, tap-rule.ts, KQ24-7): probed at +0 and +2.5 s, then tapped
    await row(page, 'B T1 9th line Done again', async () => undefined, [confirm], [0, 2_500]);
  }
  await expect.soft(ninth, 'QA24-1: the 9th line is done').toHaveAttribute('data-state', 'tick', { timeout: 10_000 }); // ⚠️ v1.0.45 KR3-1

  // (c) QA24-10: the window loses 46 px of height (the browser bar), then gets it back; the taps aimed before hit
  // ⚠️ 03b v1.0.46 KR3-16: ~~the one card height~~ — every card's place and size in the grid (layout (c) takes no height
  // from the window: a height-only change moves nothing)
  const hBefore = await passPlaces(page);
  const firstRow = (i: number) => lineOf(orders[i]!, 0).locator('.btn--start, .btn--done').first();
  await card(orders[0]!).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('.pscroll')?.scrollTo(0, 0));
  const c1 = await aim(page, 'top card Handi', firstRow(0), false);
  await row(page, 'C window 800 → 754 px high', () => page.setViewportSize({ width: 1280, height: 754 }), [c1]);
  await cancelAsk(page);
  expect.soft(await passPlaces(page), 'QA24-10: a height-only change keeps every card\'s place and size').toEqual(hBefore);
  // ⚠️ 03b v1.0.46 KR3-22: one pill at a time — a waiting Daal shows Start (no Done beside it)
  const c2 = await aim(page, 'top card Daal', lineOf(orders[0]!, 1).locator('.btn--start, .btn--done, .btn--undo').first(), false);
  await row(page, 'C window 754 → 800 px high', () => page.setViewportSize({ width: 1280, height: 800 }), [c2]);
  await cancelAsk(page);
  expect.soft(await passPlaces(page), 'QA24-10: back to 800, every card where it was').toEqual(hBefore);

  // (d) QA24-9: a card leaves its slot empty, then 15 s pass before the next tap — nothing moves by itself
  const gone = orders[1]!;
  const later = orders[2]!;
  const d1 = await aim(page, 'a card after the gap', lineOf(later, 0).locator('.btn--start, .btn--done').first());
  await row(
    page,
    'D a card done and served (its slot stays empty), 15 s pause',
    async () => {
      for (const id of gone.ids) {
        if ((await lineOf(gone, gone.ids.indexOf(id)).getAttribute('data-state')) === 'ring') /* ⚠️ v1.0.45 KR3-1: the ring = waiting */ await imran.command(request, 'StartItem', { order_item_id: id, early: true });
        await imran.command(request, 'DoneItem', { order_item_id: id, confirm: true });
      }
      await bilal.command(request, 'MarkServed', { lines: [{ order_id: gone.order_id, order_item_ids: gone.ids }] });
      await expect(card(gone)).toHaveCount(0, { timeout: 20_000 });
      await page.waitForTimeout(15_000);
    },
    [d1],
  );
  await cancelAsk(page);

  expect(misses, `every tap hit (${misses.length} missed)`).toEqual([]);
  await s.context.close();
});
