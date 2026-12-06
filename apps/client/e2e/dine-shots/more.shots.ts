import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import type { EngineState } from '@pos/engine';
import { append, appendOrder, fireLines } from '../../../hub/test/kds/fixtures';
import { FX } from '../../../hub/test/orders/fixtures';
import { signInOn, tr, type Lang } from '../02b-support';
import { FLOOR, startDine, type DineDemo, type Scene, type Seeder } from './dine-demo';

// ⚠️ 02a-DINE lane U4: the build shots of the U4 frames — More as its own sheet (SheetMore), the Move and Join pickers
// (MovePick, JoinPick), Give the table to… (GiveTable), the hub's TABLE_HAS_UNSERVED refusal (CleanWarn) and the offline
// sheet (SheetOffline) — on the demo hub, 800×1280 and 1280×800, English and Urdu (02a v1.1.16 §8 DN-23 – DN-29). Each
// shot first asserts the frame's behaviour and its words (tr()). Saved under docs/design/handoff/02a-dine/build-shots
// with the frames' names. Run after the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.dine-shots.config.ts more.shots.ts --trace off

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design/handoff/02a-dine/build-shots');
mkdirSync(OUT, { recursive: true });

const SIZES = { '800x1280': { width: 800, height: 1280 }, '1280x800': { width: 1280, height: 800 } } as const;
type Size = keyof typeof SIZES;

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
}
const shot = async (page: Page, name: string) => {
  await settle(page);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
};
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** tr() with one value left open: a RegExp matching any number there ("working · § tables") */
const trNum = (lang: Lang, key: Parameters<typeof tr>[1], open: string, values: Record<string, string> = {}) =>
  new RegExp(esc(tr(lang, key, { ...values, [open]: '§' })).replace('§', '[^ ]+'));

// ------------------------------------------------------------------------------------------- the U4 scene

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
const serve = (s: Seeder, order_id: string, ids: string[], by: string) => append(s.hub, [on(order_id, 'ItemServed', { order_item_ids: ids, source: 'tap' })], { actor: by });
const foodServed = (s: Seeder, order_id: string, by: string) => append(s.hub, [on(order_id, 'OrderFoodServed', { order_id })], { actor: by });
const seat = (s: Seeder, table: string, holder: string, party: number) =>
  s.event('table', table, 'TableOpened', { table_id: table, seating_id: `seat-${table}`, holder_staff_id: holder, party_size: party }, holder);
type L = [id: string, item: string, qty?: number];
const order = (s: Seeder, table: string, order_id: string, by: string, lines: L[]) =>
  appendOrder(s.hub, { order_type: 'dine_in', seating_id: `seat-${table}`, order_id, placed_by: by, lines: lines.map(([order_item_id, item_id, quantity]) => ({ order_item_id, item_id, ...(quantity === undefined ? {} : { quantity }) })) });
/** every line id of an order as the hub split it (a slot-station quantity is one line per unit, 02b STAB-5) */
const linesOf = (s: Seeder, order_id: string) => Object.values(engine(s).lines).filter((l) => l.order_id === order_id).map((l) => l.order_item_id);

/**
 * The U4 frames' tables (minutes before 9:04 PM), Bilal's unless named:
 * G1 4 guests, karahi cooking (SheetOffline) · G4 6 guests, eaten, bill asked (MovePick, GiveTable) · G5 3 guests seated
 * 4 min, no order (SheetMore) · G7 Owais's, paid with the karahi and 4 naan still in the kitchen (CleanWarn) · F1 eating
 * (JoinPick; F2 free next to it) · F6 Owais's, eating (JoinPick: another holder's party, greyed). Owais is signed in on his
 * own tablet (Give: "working"); Sana is not.
 */
const U4: Scene = {
  floors: FLOOR.floors,
  seats: [],
  u3: true,
  // a roomier kitchen than the fixture's 4 slots, so each round's promise is its own cook time
  menu: (m) => ({ ...m, stations: m.stations.map((st) => ({ ...st, capacity: 40 })) }),
  seed: async (s) => {
    const { piece: KARAHI, naan: NAAN, ready: WATER } = FX;
    s.at(62);
    seat(s, 'G4', 'S_BILAL', 6);
    s.at(52);
    order(s, 'G4', 'o-G4-1', 'S_BILAL', [['G4-K', KARAHI], ['G4-N', NAAN, 6], ['G4-W', WATER, 6]]);
    s.at(42);
    seat(s, 'F1', 'S_BILAL', 4);
    s.at(40);
    cook(s, 'o-G4-1', linesOf(s, 'o-G4-1'), 'done');
    serve(s, 'o-G4-1', linesOf(s, 'o-G4-1'), 'S_BILAL');
    foodServed(s, 'o-G4-1', 'S_BILAL');
    s.at(38);
    order(s, 'F1', 'o-F1-1', 'S_BILAL', [['F1-K', KARAHI], ['F1-W', WATER, 4]]);
    s.at(30);
    seat(s, 'G7', 'S_OWAIS', 2);
    s.at(26);
    order(s, 'G7', 'o-G7-1', 'S_OWAIS', [['G7-K', KARAHI], ['G7-N', NAAN, 4]]);
    s.at(25);
    seat(s, 'G1', 'S_BILAL', 4);
    s.at(23);
    order(s, 'G1', 'o-G1-1', 'S_BILAL', [['G1-K', KARAHI], ['G1-W', WATER, 4]]);
    cook(s, 'o-F1-1', linesOf(s, 'o-F1-1'), 'done');
    serve(s, 'o-F1-1', linesOf(s, 'o-F1-1'), 'S_BILAL');
    foodServed(s, 'o-F1-1', 'S_BILAL');
    s.at(20);
    seat(s, 'F6', 'S_OWAIS', 7);
    s.at(16);
    order(s, 'F6', 'o-F6-1', 'S_OWAIS', [['F6-K', KARAHI], ['F6-W', WATER, 7]]);
    s.at(14);
    cook(s, 'o-G1-1', ['G1-W'], 'done');
    serve(s, 'o-G1-1', ['G1-W'], 'S_BILAL');
    s.at(12);
    cook(s, 'o-F6-1', linesOf(s, 'o-F6-1'), 'done');
    serve(s, 'o-F6-1', linesOf(s, 'o-F6-1'), 'S_OWAIS');
    foodServed(s, 'o-F6-1', 'S_OWAIS');
    s.at(10);
    cook(s, 'o-G1-1', ['G1-K'], 'cooking');
    // G7: the karahi on the fire, the naan fired; the party pays at the counter and leaves (the bill closed)
    cook(s, 'o-G7-1', linesOf(s, 'o-G7-1'), 'cooking');
    s.at(6);
    s.event('table', 'G4', 'BillRequested', { seating_id: 'seat-G4', table_id: 'G4', by_staff_id: 'S_BILAL' }, 'S_BILAL');
    s.at(5);
    s.event('table', 'G7', 'BillClosed', { seating_id: 'seat-G7' }, 'S_OWAIS');
    s.at(4);
    seat(s, 'G5', 'S_BILAL', 3);
    // Owais signed in on his own tablet: a live session (Give lists him as working)
    s.as('S_OWAIS', { name: 'Tablet 2' });
  },
};

// ------------------------------------------------------------------------------------------- the sheets

const FLOOR_OF: Record<string, string> = { G: 'FL_G', F: 'FL_F', R: 'FL_R' };
const sheet = (page: Page) => page.locator('section.tv[role="dialog"]');
const frame = (page: Page, name: string) => page.locator(`section[role="dialog"][data-frame="${name}"]`);
const title = (f: Locator) => f.locator('.dn-sh__t b');
const primary = (f: Locator) => f.locator('.dn-sh__f button');
const slot = (page: Page, id: 'add' | 'serve' | 'bill' | 'more') => sheet(page).locator(`[data-slot="${id}"]`);
const moreRow = (f: Locator, id: string) => f.locator(`.tk-mi[data-more="${id}"]`);
/** a picker's table button by its code */
const pickT = (f: Locator, code: string) => f.locator('.dn-pickt button', { has: f.page().locator('b', { hasText: new RegExp(`^${esc(code)}$`) }) });

/** The sheet of `table` over its floor, the floor first so no earlier sheet's state carries over. */
async function openSheet(page: Page, table: string, u3 = true): Promise<Locator> {
  const floor = FLOOR_OF[table[0]!]!;
  await page.evaluate((f) => (window.location.hash = `#/tables?floor=${f}`), floor);
  await expect(sheet(page)).toHaveCount(0);
  await page.evaluate(([t, f]) => (window.location.hash = `#/tables/${t}?seating_id=seat-${t}&floor=${f}`), [table, floor] as const);
  const s = sheet(page);
  if (u3) {
    await expect(s.locator('[data-sheet-foot]')).toBeVisible();
    await expect(s.locator('.dn-slots > [data-slot]')).toHaveCount(4);
  } else await expect(s.locator('.tv__hd')).toBeVisible();
  return s;
}

/** the table's More sheet (the More slot) */
async function openMore(page: Page, table: string): Promise<Locator> {
  await openSheet(page, table);
  await slot(page, 'more').click();
  const more = frame(page, 'SheetMore');
  await expect(more).toBeVisible();
  return more;
}

for (const size of ['800x1280', '1280x800'] as const)
  for (const lang of ['en', 'ur'] as const) {
    test(`U4 frames · ${size} · ${lang}`, async ({ page, context }) => {
      const demo: DineDemo = await startDine(U4);
      const name = (f: string) => `${f}__${size}__${lang}`;
      // the page's live socket is held so the hub can "go away" for SheetOffline (a closed socket, a refused network)
      const sockets: WebSocketRoute[] = [];
      await page.routeWebSocket(/\/ws$/, (ws) => {
        ws.connectToServer();
        sockets.push(ws);
      });
      try {
        await page.setViewportSize(SIZES[size as Size]);
        await signInOn(page, demo.tablet, lang, 'Bilal');
        await page.evaluate(() => (window.location.hash = '#/tables?floor=FL_G'));
        await expect(page.locator('main.dn-floor')).toHaveAttribute('aria-busy', 'false');

        // SheetMore (G5, seated 4 min, no order; DN-23 #124, #125): "More for G5", the seating's line; the rows in their
        // fixed order; Split greyed "needs an order to split", Guests left live; no Cancel (nothing to cancel)
        let f = await openMore(page, 'G5');
        await expect(title(f)).toHaveText(tr(lang, 'dn.mo.title', { c: 'G5' }));
        await expect(f.locator('.dn-sh__t small')).toContainText(tr(lang, 'dn.mo.no_order'));
        await expect(f.locator('.dn-sh__t small')).toContainText(tr(lang, 'dn.mo.seated', { m: '4' }));
        expect(await f.locator('.tk-mi[data-more]').evaluateAll((els) => els.map((e) => e.getAttribute('data-more')))).toEqual(['move', 'join', 'split', 'give', 'call', 'guests_left']);
        for (const [id, key, sub] of [
          ['move', 'dn.mo.move', 'dn.mo.move_s'],
          ['join', 'dn.mo.join', 'dn.mo.join_s'],
          ['split', 'dn.mo.split', 'dn.mo.split_s'],
          ['give', 'dn.mo.give', 'dn.mo.give_s'],
          ['call', 'dn.mo.call', 'dn.mo.call_s'],
          ['guests_left', 'dn.mo.release', 'dn.mo.release_s'],
        ] as const) {
          await expect(moreRow(f, id).locator('b')).toHaveText(tr(lang, key));
          await expect(moreRow(f, id).locator('small')).toHaveText(tr(lang, sub));
        }
        await expect(moreRow(f, 'split')).toHaveAttribute('aria-disabled', 'true');
        for (const id of ['move', 'join', 'give', 'call', 'guests_left']) await expect(moreRow(f, id)).not.toHaveAttribute('aria-disabled', 'true');
        await shot(page, name('SheetMore'));
        // a greyed row says why and opens nothing
        await moreRow(f, 'split').click({ force: true }); // aria-disabled: Playwright would wait for it to be enabled
        await expect(page.locator('.toast', { hasText: tr(lang, 'dn.mo.split_s') })).toBeVisible();
        await expect(f).toBeVisible();
        // the toast goes on its own (it would sit over the next shots)
        await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
        // close → the table sheet
        await f.locator('.dn-sh__h button').last().click();
        await expect(f).toHaveCount(0);
        await expect(sheet(page).locator('[data-sheet-foot]')).toBeVisible();

        // MovePick (G4, 6 guests; DN-24 #127): "Move G4 to…", the lead names the party; free tables by floor; fewer seats
        // than the party "too small" and still pickable; one primary, disabled until a pick, "Move to F5"
        f = await openMore(page, 'G4');
        await expect(moreRow(f, 'cancel').locator('b')).toHaveText(tr(lang, 'dn.mo.cancel'));
        await expect(moreRow(f, 'guests_left')).toHaveAttribute('aria-disabled', 'true');
        await moreRow(f, 'move').click();
        f = frame(page, 'MovePick');
        await expect(title(f)).toHaveText(tr(lang, 'dn.mv.title', { c: 'G4' }));
        await expect(f.locator('.dn-sh__t small')).toHaveText(tr(lang, 'dn.mv.sub'));
        await expect(f.locator('.dn-pick__lead')).toHaveText(tr(lang, 'dn.mv.lead', { g: '6' }));
        // ⚠️ 02a v1.1.17 DN-39 (QA2 D2-24): Move targets are on G4's floor only (was: every floor)
        await expect(f.locator('.dn-pick__f')).toHaveText(['Ground']);
        await expect(pickT(f, 'F5')).toHaveCount(0);
        await expect(pickT(f, 'G4')).toHaveCount(0);
        await expect(pickT(f, 'G3')).toHaveClass(/is-small/);
        await expect(pickT(f, 'G3').locator('small').first()).toHaveText(`${tr(lang, 'dn.mv.seats', { n: '4' })} · ${tr(lang, 'dn.mv.small')}`);
        await expect(primary(f)).toBeDisabled();
        await pickT(f, 'G3').click(); // ⚠️ DN-39: no Ground table seats 6 — the smaller G3, still pickable
        await expect(pickT(f, 'G3')).toHaveAttribute('aria-pressed', 'true');
        await expect(primary(f)).toBeEnabled();
        await expect(primary(f)).toHaveText(tr(lang, 'dn.mv.go', { t: 'G3' }));
        await shot(page, name('MovePick'));
        await f.locator('.dn-sh__h button').last().click();
        await expect(f).toHaveCount(0);

        // JoinPick (F1; DN-25 #128): "Join to F1"; Family Hall only, "Tables on other floors can't be joined."; Owais's
        // F6 greyed; F2 picked: "4 seats · 8 seats together", "Join F1 + F2 · 8 seats"
        f = await openMore(page, 'F1');
        await moreRow(f, 'join').click();
        f = frame(page, 'JoinPick');
        await expect(title(f)).toHaveText(tr(lang, 'dn.jn.title', { c: 'F1' }));
        await expect(f.locator('.dn-pick__lead')).toHaveText(tr(lang, 'dn.jn.lead', { c: 'F1' }));
        await expect(f.locator('.dn-pick__f')).toHaveText(['Family Hall']);
        await expect(f.locator('.tk-hint')).toHaveText(tr(lang, 'dn.jn.other_floor'));
        await expect(f.locator('.dn-pickt button b', { hasText: /^[GR]\d/ })).toHaveCount(0);
        // ⚠️ 02a v1.1.17 DN-38 (QA2 D2-23): a waiter sees only free tables and parties they hold — Owais's F6 is not listed
        await expect(pickT(f, 'F6')).toHaveCount(0);
        await expect(primary(f)).toBeDisabled();
        await pickT(f, 'F2').click();
        await expect(pickT(f, 'F2').locator('small').first()).toHaveText(`${tr(lang, 'dn.mv.seats', { n: '4' })} · ${tr(lang, 'dn.jn.total', { n: '8' })}`);
        await expect(primary(f)).toHaveText(tr(lang, 'dn.jn.go', { c: 'F1', t: 'F2', n: '8' }));
        await shot(page, name('JoinPick'));
        await f.locator('.dn-sh__h button').last().click();
        await expect(f).toHaveCount(0);

        // GiveTable (G4, Bilal the holder; DN-26 #129): "Give G4 to…", "your table", "Who takes G4 from Bilal?"; Owais
        // working (signed in), Sana not signed in (greyed); the Why chips; the cart note; "Give G4 to Owais"
        f = await openMore(page, 'G4');
        await moreRow(f, 'give').click();
        f = frame(page, 'GiveTable');
        await expect(title(f)).toHaveText(tr(lang, 'dn.gv.title', { c: 'G4' }));
        await expect(f.locator('.dn-sh__t small')).toHaveText(tr(lang, 'dn.gv.sub_mine'));
        await expect(f.locator('.dn-pick__lead').first()).toHaveText(tr(lang, 'dn.gv.lead', { c: 'G4', name: 'Bilal' }));
        const owais = f.locator('[role=radio].tk-mi', { hasText: 'Owais' });
        const sana = f.locator('[role=radio].tk-mi', { hasText: 'Sana' });
        await expect(owais.locator('small')).toHaveText(trNum(lang, 'dn.gv.working', 'n'));
        await expect(sana).toHaveAttribute('aria-disabled', 'true');
        await expect(sana.locator('small')).toHaveText(tr(lang, 'dn.gv.off'));
        await expect(f.locator('.tk-pick button')).toHaveText([tr(lang, 'tables.reason.shift_ended'), tr(lang, 'dn.gv.r2'), tr(lang, 'tables.reason.guest_asked')]);
        await expect(f.locator('.tk-hint')).toHaveText(tr(lang, 'dn.gv.cart', { name: 'Bilal' }));
        await expect(primary(f)).toBeDisabled();
        await owais.click();
        await expect(owais).toHaveAttribute('aria-checked', 'true');
        await f.locator('.tk-pick button').first().click();
        await expect(f.locator('.tk-pick button').first()).toHaveAttribute('aria-pressed', 'true');
        await expect(primary(f)).toBeEnabled();
        await expect(primary(f)).toHaveText(tr(lang, 'dn.gv.go', { c: 'G4', name: 'Owais' }));
        await shot(page, name('GiveTable'));
        await f.locator('.dn-sh__h button').last().click();
        await expect(f).toHaveCount(0);

        // CleanWarn (G7, Owais's, paid with food in the kitchen; DN-27 #131): Mark clean → the hub refuses
        // 409 TABLE_HAS_UNSERVED → "Clean G7?", Owais, "5 items still in the kitchen" with the refusal's names; OK
        // closes and sends nothing more
        await openSheet(page, 'G7', false);
        await sheet(page).getByRole('button', { name: tr(lang, 'sheet.mark_clean') }).first().click();
        const confirm = page.locator('.dlg[role="dialog"]');
        await expect(confirm).toBeVisible();
        const refused = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/clean-table'));
        await confirm.getByRole('button', { name: tr(lang, 'sheet.mark_clean') }).click();
        const answer = await refused;
        expect(answer.status()).toBe(409);
        const err = ((await answer.json()) as { error: { code: string; details: { count: number } } }).error;
        expect(err.code).toBe('TABLE_HAS_UNSERVED');
        expect(err.details.count).toBe(5);
        f = frame(page, 'CleanWarn');
        await expect(title(f)).toHaveText(tr(lang, 'dn.cw.title', { c: 'G7' }));
        await expect(f.locator('.dn-sh__t small')).toHaveText('Owais');
        await expect(f.locator('[role=alert] b')).toHaveText(tr(lang, 'dn.cw.t', { n: '5' }));
        await expect(f.locator('[role=alert] small')).toContainText('Chicken Karahi');
        await expect(f.locator('[role=alert] small')).toContainText('Naan');
        await expect(f.locator('[role=alert] small')).toContainText(tr(lang, 'dn.cw.s'));
        await expect(f.locator('.tk-hint')).toHaveText(tr(lang, 'dn.cw.mgr'));
        await expect(f.locator('.dn-cw__ask')).toHaveText(tr(lang, 'dn.cw.ask', { c: 'G7' }));
        await expect(primary(f)).toHaveText(tr(lang, 'tables.ok'));
        await shot(page, name('CleanWarn'));
        await primary(f).click();
        await expect(f).toHaveCount(0);
        const g7 = demo.hub.deps.db.prepare(`SELECT state FROM seatings WHERE seating_id = 'seat-G7'`).get() as { state: string };
        expect(g7.state).toBe('NEEDS_CLEANING');

        // SheetOffline (G1; DN-29 #133, #126): the hub goes away with G1's sheet open — "as of", the red box; Ask for bill
        // is queued (Bill "queued"); a quick-add round waits "Waiting to send"; More's rows "Needs the hub" but Guests left
        // Bilal is on G1's order screen (holding the lock) when the hub goes away: he adds 2 water and sends — the round is
        // queued on this tablet; back on G1's sheet it reads "Waiting to send" with its time and person
        await openSheet(page, 'G1');
        await slot(page, 'add').locator('.dn-slot__main').click();
        await expect(page).toHaveURL(/#\/order\/dine_in\/seat-G1/);
        await expect(page.locator('.mi[aria-label="Water"]')).toBeVisible();
        await context.setOffline(true);
        for (const ws of sockets) await ws.close({ code: 1006 });
        for (let i = 0; i < 2; i += 1) await page.locator('.mi[aria-label="Water"]').click();
        if (size === '800x1280') await page.locator('.ptabs button').nth(1).click();
        await page.getByRole('button', { name: tr(lang, 'dn.c.send_to', { c: 'G1' }) }).click();
        await page.waitForTimeout(800);
        await openSheet(page, 'G1');
        const s = sheet(page);
        await expect(s.locator('[data-as-of]')).toHaveText(trNum(lang, 'dn.of.chip', 't'));
        await expect(s.locator('[data-offline-box] b')).toHaveText(new RegExp(esc(tr(lang, 'dn.of.t', { c: 'G1', t: '§' })).replace('§', '.+')));
        await expect(s.locator('[data-offline-box] small')).toHaveText(tr(lang, 'dn.of.s', { c: 'G1' }));
        const queued = s.locator('[data-queued]');
        await expect(queued).toBeVisible();
        await expect(queued.locator('.rnd__h > b')).toHaveText(tr(lang, 'tables.flag.waiting_to_send'));
        await expect(queued.locator('.rnd__h .m')).toContainText('Bilal');
        // More offline: every row greyed "Needs the hub" except Guests left (here greyed for its own reason: an order)
        await slot(page, 'more').click();
        f = frame(page, 'SheetMore');
        for (const id of ['move', 'join', 'split', 'give', 'call']) {
          await expect(moreRow(f, id)).toHaveAttribute('aria-disabled', 'true');
          await expect(moreRow(f, id).locator('small')).toHaveText(tr(lang, 'tables.toast.needs_hub'));
        }
        await expect(moreRow(f, 'guests_left').locator('small')).toHaveText(tr(lang, 'dn.mo.release_s'));
        await f.locator('.dn-sh__h button').last().click();
        await expect(f).toHaveCount(0);
        // Ask for bill: the 5 s hold, then RequestBill into the queue → the Bill slot reads "queued"
        await slot(page, 'bill').click();
        await s.locator('[data-ask-bill]').click();
        await expect(slot(page, 'bill')).toContainText(tr(lang, 'dn.sl.bill_queued'), { timeout: 15_000 });
        await slot(page, 'bill').click();
        await expect(slot(page, 'bill')).toHaveAttribute('aria-expanded', 'false');
        await expect(slot(page, 'bill')).toContainText(tr(lang, 'dn.sl.bill_queued'));
        await expect(s.locator('[data-as-of]')).toBeVisible();
        await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
        await shot(page, name('SheetOffline'));
        // nothing reached the hub
        const sent = demo.hub.deps.db.prepare(`SELECT COUNT(*) AS n FROM events WHERE event_type = 'BillRequested' AND stream_id = 'G1'`).get() as { n: number };
        expect(sent.n).toBe(0);
      } finally {
        await context.setOffline(false);
        await demo.close();
      }
    });
  }
