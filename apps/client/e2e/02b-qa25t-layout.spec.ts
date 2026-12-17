import { expect, test, type Locator, type Page } from '@playwright/test';
import type { BranchConfig, ConfigItem } from '@pos/events';
import { openSession } from '../../hub/test/helpers/test-hub';
import { bootDineHub, floorOf, PEOPLE, type DineHub } from './02-dine-fixture';
import { tr, type Lang } from './02a-support';
import * as ui from './helpers/dine-ui';
import { describe as lines, reachable, scanLayout, type LayoutIssue } from './helpers/layout-scan';

// ⚠️ 02b v1.0.62 DN-B83 / 02a v1.1.33 DN-100 (QA25T, lead ruling 12 Dec, "QA25T layout class rule"): the waiter's
// tablet is a TCL 9198S — 600 × 928 CSS px in portrait, 1000 × 528 in landscape, dpr 2 (1 CSS px = 1 dp). No content
// container on a waiter screen clips its content: every list, sheet body, dialog body and chip row scrolls when its
// content is taller / wider. This gate walks every waiter screen at both sizes, in English and Urdu, and fails on
//   (a) an element whose content overflows a box that does not scroll (helpers/layout-scan.ts `overflow`), or a
//       scrolling box that shows less than two rows of a longer content (`short`, QA25T-6's 16 px list),
//   (b) a button whose centre is covered by another element once it is scrolled into view (`covered`),
//   (c) a button under 48 × 48 dp (`small`),
// and pins the items' own behaviour: the line actions open in view above the action bar (QA25T-25), the comp's
// waiting box is in view (QA25T-9), the Comped pill is as wide as its words (QA25T-20), the landscape "Serve · n ready"
// opens Mark served (QA25T-15), the search results keep their height with the keyboard up (QA25T-23), the language
// switch on the portrait Me page and the avatar as a button (QA25T-14).
// Screens: floor, Needs you, the seat sheet, a table sheet with an 11-line round and its line actions, the comp's
// waiting box, the order screen on every category, the item dialog with a required choice, the cart, Held, the inbox,
// Me with Device health (a fake native bridge), Takeaway with a cart, Parking (open orders and a car order).
// To add a screen: one more `look(...)` in `walk`; a new failure kind goes into helpers/layout-scan.ts.

test.describe.configure({ mode: 'default' });
test.setTimeout(300_000);
test.use({ actionTimeout: 10_000 });

const PORTRAIT = { width: 600, height: 928 };
const LANDSCAPE = { width: 1000, height: 528 };
/** the keyboard's height on the TCL in portrait (the WebView resizes: 928 → about 552) */
const KEYBOARD = 376;
/** search results keep at least this much height with the keyboard up (QA25T-23: about 170 dp left) */
const RESULTS_MIN = 260;

/** the kit's longer menu: a required Spice level (QA25T-4) and the kit's nine categories (QA25T-3) */
function kitMenu(m: BranchConfig): BranchConfig {
  const plain = m.items.find((i) => i.item_id.startsWith('DI_RAITA'))!;
  const extra: Array<[string, string, string]> = [
    ['DI_HALWA_PURI', 'Halwa Puri', 'DC_BREAKFAST'],
    ['DI_PAYE', 'Paye', 'DC_BREAKFAST'],
    ['DI_CHAI', 'Chai', 'DC_BREAKFAST'],
    ['DI_CHICKEN_PULAO', 'Chicken Pulao', 'DC_RICE'],
    ['DI_BEEF_NIHARI', 'Beef Nihari', 'DC_SPECIALS'],
  ];
  const items: ConfigItem[] = [...m.items, ...extra.map(([item_id, name, category_id], k) => ({ ...plain, item_id, name, category_id, sort_order: 100 + k }))];
  const categories = [
    { category_id: 'DC_BREAKFAST', name: 'Breakfast', sort_order: -2, availability_windows: [] },
    ...m.categories,
    { category_id: 'DC_RICE', name: 'Rice', sort_order: 20, availability_windows: [] },
    { category_id: 'DC_SPECIALS', name: 'Chef specials', sort_order: 21, availability_windows: [] },
  ];
  return {
    ...m,
    items,
    categories,
    modifier_groups: m.modifier_groups.map((g) => (g.modifier_group_id === 'GM_SPICE' ? { ...g, min_choices: 1 } : g)),
  };
}

/** Device health is the tablet app's (05b): a native bridge answering as a healthy TCL */
const FAKE_NATIVE = () => {
  // only once the page holds its pairing keys (a page with no keys goes to /pair inside the app, 05b §3.5)
  if (window.sessionStorage.getItem('qa25t.native') !== '1') return;
  const health = {
    service_connected: true,
    alert_socket: 'up',
    last_frame_age_ms: 2_000,
    wake_lock: true,
    store_readable: true,
    replaced_by_other: false,
    device_owner: false,
    lock_task_state: 'none',
    post_notifications: true,
    channels: { pos_status_v1: { exists: true, importance: 4, sound: 'pos_status' } },
    fsi_allowed: true,
    battery_exempt: false,
    exact_alarms: true,
    can_install: true,
    native_api: 1,
    version_name: '0.1.48',
    paired: true,
  };
  (window as unknown as { Capacitor: unknown }).Capacitor = {
    Plugins: {
      PosNative: {
        info: async () => ({ native_api: 1, version_code: 48, version_name: '0.1.48', device_owner: false }),
        confirmRevoked: async () => ({ revoked: false }),
        setSession: async () => undefined,
        setDeviceContext: async () => undefined,
        reportShown: async () => undefined,
        health: async () => health,
        openSetting: async () => undefined,
        setWakeLock: async () => undefined,
        checkForUpdate: async () => ({ state: 'none' }),
        addListener: () => ({ remove: () => undefined }),
      },
    },
  };
};

let g: DineHub;
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  test.setTimeout(180_000); // the service is set up through the screens (a failed test restarts the worker: again)
  g = await bootDineHub({ menu: kitMenu });
  // the service: T6 a family round of 11 lines; T1 a karahi (a required Spice) and Raita, a comp asked on the Raita;
  // T2 a round and the bill asked; T3 a round held on the hub; T6's Kheer comped (Imran approves); then 40 min on, so T1 / T6 read Late in Needs you
  const s = await ui.screenOn(browser, g.baseURL, g.tablet1);
  const p = s.page;
  await ui.signIn(p, 'Bilal', PEOPLE.bilal.pin);
  await ui.openTable(p, 'T6', floorOf('T6'));
  await ui.startRound(p, 6);
  for (const n of ['Seekh Kabab ×6', 'Chicken Tikka', 'Malai Boti', 'Naan', 'Roghni Naan', 'Garlic Naan', 'Fresh Lime', 'Mint Margarita', 'Raita', 'Kheer', 'Daal Mash']) await ui.addItem(p, n);
  await ui.send(p);
  await ui.openTable(p, 'T1', floorOf('T1'));
  await ui.startRound(p, 2);
  await ui.addItem(p, 'Chicken Karahi — Half', 1, { options: ['Hot'] });
  await ui.addItem(p, 'Raita');
  await ui.send(p);
  await ui.openTable(p, 'T1', floorOf('T1'));
  const raita = ui.sheet(p).locator('[aria-expanded]', { hasText: 'Raita' }).first();
  await raita.click();
  await raita.getByRole('button', { name: 'Comp', exact: true }).click();
  const comp = p.locator('.dlg').last();
  await comp.locator('.chips .chip').first().click();
  await comp.getByRole('button', { name: 'Ask for approval' }).click();
  await expect(p.getByText('Comp asked').first()).toBeVisible();
  await ui.dismiss(p);
  await ui.openTable(p, 'T2', floorOf('T2'));
  await ui.startRound(p, 2);
  await ui.addItem(p, 'Fresh Lime');
  await ui.send(p);
  await ui.openTable(p, 'T2', floorOf('T2'));
  await ui.askForBill(p);
  await ui.dismiss(p);
  await ui.openTable(p, 'T3', floorOf('T3'));
  await ui.startRound(p, 2);
  await ui.addItem(p, 'Chicken Tikka');
  await ui.send(p);
  await ui.openTable(p, 'T3', floorOf('T3'));
  await ui.startRound(p);
  await ui.addItem(p, 'Kheer');
  await ui.hold(p);
  await s.context.close();
  // QA25T-20: Bilal asks a comp on T6's Kheer and Imran approves it (on his phone: a hub command, as the golden
  // service does) — the round reads a "Comped ×1" pill
  const s2 = await ui.screenOn(browser, g.baseURL, g.tablet1);
  await ui.signIn(s2.page, 'Bilal', PEOPLE.bilal.pin);
  await ui.openTable(s2.page, 'T6', floorOf('T6'));
  const kheer = ui.sheet(s2.page).locator('[aria-expanded]', { hasText: 'Kheer' }).first();
  await kheer.click();
  await kheer.getByRole('button', { name: 'Comp', exact: true }).click();
  const kc = s2.page.locator('.dlg').last();
  await kc.locator('.chips .chip').first().click();
  const asked = s2.page.waitForResponse((r) => r.url().includes('/commands/comp-line'));
  await kc.getByRole('button', { name: 'Ask for approval' }).click();
  const alert_id = ((await (await asked).json()) as { data: { result: { alert_id: string } } }).data.result.alert_id;
  const imran = openSession(g.hub, { kind: 'staff', staffId: PEOPLE.imran.staff_id, deviceId: g.imranPhone.device_id }).token;
  const answered = await fetch(`${g.baseURL}/commands/answer-request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${g.imranPhone.token}`, 'X-Session-Token': imran },
    body: JSON.stringify({
      command_id: `qa25t-${process.pid}-approve`,
      tenant_id: g.tenant_id,
      branch_id: g.branch_id,
      command_type: 'AnswerRequest',
      payload: { alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin },
      // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
      occurred_at: Date.now(),
      actor_id: PEOPLE.imran.staff_id,
      device_id: g.imranPhone.device_id,
    }),
  });
  expect(answered.status, await answered.text()).toBe(200);
  await expect(ui.sheet(s2.page).locator('.bdg', { hasText: /Comped/ }).first()).toBeVisible({ timeout: 15_000 });
  await s2.context.close();
  // ⚠️ 03b v1.0.48 KQ28-1 / 02a v1.1.35 DN-105 (owner ruling 11): T6's Raita and Kheer (the counter's, done at fire) wait
  // on the Pass now, not at the counter — the Pass hands them to Bilal, so T6 has food with the waiter and "Serve · n
  // ready" opens Mark served (QA25T-15) as before (food only at the Pass reads "n at the Pass", DN-101)
  const ps = await ui.screenOn(browser, g.baseURL, g.pass);
  await ui.signIn(ps.page, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect(ui.passCard(ps.page, 'T6').locator('.pl', { hasText: 'Kheer' })).toBeVisible({ timeout: 15_000 });
  // ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 17): the Pass person taps Ready on each counter row first
  for (const dish of ['Raita', 'Kheer']) await ui.passCounterReady(ui.passCard(ps.page, 'T6'), dish);
  await ui.passHandOver(ps.page, 'T6', 'Bilal');
  await ps.context.close();
  g.minutes(40);
});
test.afterAll(async () => {
  await g?.close();
});
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'its own dine hub; the TCL viewports are set per test');
});

interface Found {
  where: string;
  issues: LayoutIssue[];
}

/** a button is in view now (no scroll): its centre is the button */
async function inViewNow(loc: Locator): Promise<string | null> {
  return loc.evaluate((b) => {
    const r = b.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return `off the screen (${Math.round(x)}, ${Math.round(y)})`;
    const hit = document.elementFromPoint(x, y);
    return hit !== null && (hit === b || b.contains(hit)) ? null : `under ${hit?.className ?? 'nothing'}`;
  });
}

async function walk(page: Page, lang: Lang, portrait: boolean, found: Found[], table: string): Promise<string[]> {
  const fails: string[] = [];
  const look = async (where: string) => {
    await page.waitForTimeout(350); // sheets and dialogs slide in
    if (process.env['QA25T_TRACE'] === '1') console.log(`· ${where}`);
    const dump = process.env['QA25T_DUMP'];
    if (dump !== undefined && where === dump.split('|')[0]!)
      console.log(`DUMP ${where}\n` + await page.evaluate((sels) => sels.split(',').map((q) => [...document.querySelectorAll(q)].slice(0, 14).map((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return `  ${q} → ${e.tagName.toLowerCase()}.${[...e.classList].join('.')} y${Math.round(r.top)}-${Math.round(r.bottom)} x${Math.round(r.left)} w${Math.round(r.width)} sh${e.scrollHeight} ch${e.clientHeight} sw${e.scrollWidth} cw${e.clientWidth} ov:${cs.overflowX}/${cs.overflowY} fl:${cs.flex} d:${cs.display}`; }).join('\n')).join('\n'), dump.split('|')[1]!));
    // QA25T_SHOTS=<dir>: a picture of every look (to see a failure, not part of the gate)
    const shots = process.env['QA25T_SHOTS'];
    if (shots !== undefined) await page.screenshot({ path: `${shots}/${lang}-${portrait ? 'p' : 'l'}-${String(found.length).padStart(2, '0')}-${where.replace(/[^a-z0-9]+/gi, '_')}.png` });
    found.push({ where, issues: await scanLayout(page) });
  };
  const hash = (h: string) => page.evaluate((x) => (window.location.hash = x), h);
  const close = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  };

  // ------------------------------------------------------------------------------------------- the floor, Needs you
  await hash(`#/tables?floor=${floorOf('T1')}`);
  await expect(page.getByRole('button', { name: /^T1,/ }).first()).toBeVisible();
  await look('floor');
  const more = page.locator('.dn-nys__more[aria-expanded="false"]');
  if (await more.isVisible()) {
    await more.click();
    await look('needs you (all rows)');
  }
  // QA25T-14: the avatar is a real button (portrait: the phone header; landscape: the person menu)
  const avatar = page.locator('header .ava, .top .ava, .ph-h .ava').first();
  if (await avatar.isVisible()) {
    const isButton = await avatar.evaluate((a) => a.closest('button, [role="button"], a[href]') !== null);
    if (!isButton) fails.push('QA25T-14: the avatar is not a button');
  }

  // ------------------------------------------------------------------------------------------- the seat sheet
  await ui.openTable(page, table, floorOf(table));
  await look('seat sheet');
  await close();

  // ------------------------------------------------------------------------------------------- T6: 11 lines
  await ui.openTable(page, 'T6', floorOf('T6'));
  await look('table sheet · 11 lines');
  // QA25T-20: the "Comped ×1" pill is as wide as its words, never across the line
  const pill = ui.sheet(page).locator('.ol__n .bdg', { hasText: tr(lang, 'stage.badge.comped', { n: '1' }) }).first();
  if (await pill.count() === 0) fails.push('QA25T-20: no Comped pill on T6\'s Kheer');
  else {
    const [w, words, row] = await pill.evaluate((b) => {
      const range = document.createRange();
      range.selectNodeContents(b);
      return [b.getBoundingClientRect().width, range.getBoundingClientRect().width, b.parentElement!.getBoundingClientRect().width];
    });
    if (w > words + 48 && w > row * 0.6) fails.push(`QA25T-20: the Comped pill is ${Math.round(w)} px wide for ${Math.round(words)} px of words (the line's name is ${Math.round(row)} px)`);
  }
  const last = ui.sheet(page).locator('[aria-expanded]', { hasText: 'Daal Mash' }).first();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await page.waitForTimeout(400);
  // QA25T-25: the line's actions open in view, above the action bar, without a scroll by hand
  for (const b of await last.getByRole('button').all()) {
    const why = await inViewNow(b);
    if (why !== null) fails.push(`QA25T-25: line action "${(await b.innerText()).trim()}" of the last line is not in view (${why})`);
  }
  await look('table sheet · line actions on the last line');
  // QA25T-15: "Serve · n ready" opens the Mark served sheet
  const serve = ui.sheet(page).locator('button[data-slot="serve"], [data-slot="serve"] button').first();
  if (await serve.isVisible()) {
    await serve.click();
    const marked = await page.getByRole('checkbox').first().waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false);
    if (!marked) fails.push('QA25T-15: "Serve · n ready" did not open Mark served');
    else await look('mark served');
    await close();
  }
  await close();

  // ------------------------------------------------------------------------------------------- T1: the comp waiting box
  await ui.openTable(page, 'T1', floorOf('T1'));
  await look('table sheet · comp waiting');
  // the sheet names the waiting comp at its top (02a DN-22 "a void / comp waits", as the void's card: QA25T-9), in view
  // (a build without the key fails here as a finding, not a crash, so the walk still reports every other fault)
  const compText = ((): string | null => { try { return tr(lang, 'dn.ap.comp', { units: '1', item: 'Raita' }); } catch { return null; } })();
  const waiting = ui.sheet(page).locator('[data-approval]').filter({ hasText: compText ?? 'dn.ap.comp' });
  if (compText === null || await waiting.count() === 0) fails.push('QA25T-9: no comp waiting card on T1');
  else {
    const why = await waiting.first().evaluate((w) => {
      const r = w.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && (hit === w || w.contains(hit) || hit.contains(w)) ? null : `under ${hit?.className ?? 'nothing'} at y ${Math.round(r.top)}`;
    });
    if (why !== null) fails.push(`QA25T-9: the comp waiting card is not in view (${why})`);
  }
  // (the line's own box, when a comp is asked, opens in view: DN-101's reveal, the line actions' own — QA25T-25 below)
  await close();

  // ------------------------------------------------------------------------------------------- order screen
  await ui.openTable(page, table, floorOf(table));
  const seat = ui.sheet(page).locator('[data-seat-sheet]');
  await seat.locator('.dn-guests').getByRole('button', { name: '2', exact: true }).click();
  await seat.locator('.dn-sh__f .tk-btn--primary').click();
  await expect(page).toHaveURL(/#\/order\/dine_in\//);
  await look('order screen');
  // every category: the portrait chip row or the landscape rail
  const cats = page.locator('.menu .pills button, .menu .pills [role="tab"], nav.cats button, nav.cats [role="tab"]');
  const n = await cats.count();
  if (n < 10) fails.push(`QA25T-3: ${n} category buttons, expected 10`);
  for (let i = 0; i < n; i += 1) {
    const c = cats.nth(i);
    const label = (await c.innerText()).split('\n')[0]!.trim();
    const why = await reachable(c);
    if (why !== null) {
      fails.push(`QA25T-3: category "${label}" cannot be reached (${why})`);
      continue;
    }
    await c.click();
    await look(`order screen · ${label}`);
  }
  // the item dialog with a required choice (Spice level)
  const search = page.locator('input[type="search"], .search input').first();
  await search.fill('Karahi');
  await page.locator('.mi[aria-label="Chicken Karahi — Half"]').first().click();
  const dlg = page.locator('.dlg[role="dialog"]').last();
  await expect(dlg).toBeVisible();
  await look('item dialog · required choice');
  const opts = dlg.locator('.chips button, .opt, [role="checkbox"], [role="radio"]');
  if ((await opts.count()) === 0) fails.push('QA25T-4: no choice buttons in the item dialog');
  else {
    const hot = opts.last();
    const why = await reachable(hot);
    if (why !== null) fails.push(`QA25T-4: a required choice cannot be picked (${why})`);
    // recorded; the walk goes on with the choice picked as a script would (a finger could not)
    if (why !== null) await hot.dispatchEvent('click');
    else await hot.click();
  }
  await dlg.locator('.btn--primary, .tk-btn--primary').last().click();
  await expect(dlg).toHaveCount(0);
  // a long cart: 9 more lines
  for (const name of ['Seekh Kabab ×6', 'Naan', 'Roghni Naan', 'Garlic Naan', 'Fresh Lime', 'Mint Margarita', 'Raita', 'Kheer', 'Daal Mash']) {
    await search.fill(name);
    await page.locator(`.mi[aria-label="${name}"]`).first().click();
    const d = page.locator('.dlg[role="dialog"]');
    if (await d.waitFor({ state: 'visible', timeout: 800 }).then(() => true, () => false)) {
      await d.locator('.btn--primary, .tk-btn--primary').last().click();
      await expect(d).toHaveCount(0);
    }
  }
  // QA25T-23: the keyboard up (the WebView loses KEYBOARD px): the results keep their height
  await search.fill('a');
  await search.focus();
  const vp = page.viewportSize()!;
  if (portrait) {
    await page.setViewportSize({ width: vp.width, height: vp.height - KEYBOARD });
    await page.waitForTimeout(300);
    const h = await page.locator('.menu .items').first().evaluate((el) => el.getBoundingClientRect().height);
    if (h < RESULTS_MIN) fails.push(`QA25T-23: with the keyboard up the search results are ${Math.round(h)} px tall (≥ ${RESULTS_MIN})`);
    await look('order screen · search with the keyboard up');
    await page.setViewportSize(vp);
  }
  await search.fill('');
  await search.blur();
  // the cart (portrait: its own tab)
  if (portrait) await page.locator('.ptabs button').nth(1).click();
  await look('cart · 10 lines');
  await page.getByRole('button', { name: new RegExp(`^(${tr(lang, 'cart.send')}|${tr(lang, 'cart.send_short')}|${tr(lang, 'dn.c.send_to', { c: 'X' }).replace('X', '.+')}$)`) }).first().click();
  await page.getByRole('button', { name: tr(lang, 'send.done') }).first().click({ timeout: 10_000 }).catch(() => undefined);

  // ------------------------------------------------------------------------------------------- held, inbox, me
  await hash('#/held');
  await look('held');
  await hash('#/orders?type=dine_in');
  await look('open orders');
  await hash('#/inbox');
  await look('inbox');
  await hash('#/me');
  await look('me · device health');
  // QA25T-14: the language switch on the Me page in portrait too
  if (portrait) {
    const pick = (name: string) => page.locator('main').getByRole('radio', { name, exact: true });
    if ((await pick('اردو').count()) + (await pick('English').count()) < 2) fails.push('QA25T-14: no language switch (English / اردو) on the portrait Me page');
    else {
      // it switches the page now, and back
      const other = lang === 'en' ? 'ur' : 'en';
      await pick(other === 'ur' ? 'اردو' : 'English').click();
      await expect(page.locator('.pu.staff')).toHaveAttribute('lang', other);
      await pick(lang === 'ur' ? 'اردو' : 'English').click();
      await expect(page.locator('.pu.staff')).toHaveAttribute('lang', lang);
    }
  }

  // ------------------------------------------------------------------------------------------- takeaway, parking
  await hash('#/takeaway');
  await expect(page.locator('.osc--tk, .order--tk-phone, .order').first()).toBeVisible();
  await look('takeaway');
  for (const name of ['Chai', 'Halwa Puri', 'Kheer']) {
    await search.fill(name).catch(() => undefined);
    await page.locator(`.mi[aria-label="${name}"]`).first().click().catch(() => undefined);
  }
  await search.fill('').catch(() => undefined); // the typed search's suggestions close (they sit over the menu on purpose)
  await page.keyboard.press('Escape');
  await look('takeaway · a cart');
  await hash('#/orders');
  await look('parking · open orders');
  return fails;
}

const CASES: Array<{ name: string; vp: { width: number; height: number }; lang: Lang; table: string }> = [
  { name: 'portrait en', vp: PORTRAIT, lang: 'en', table: 'T4' },
  { name: 'portrait ur', vp: PORTRAIT, lang: 'ur', table: 'T5' },
  { name: 'landscape en', vp: LANDSCAPE, lang: 'en', table: 'T7' },
  { name: 'landscape ur', vp: LANDSCAPE, lang: 'ur', table: 'Family 1' },
];

for (const c of CASES) {
  test(`[02b v1.0.62 DN-B83, QA25T] every waiter screen at ${c.vp.width} × ${c.vp.height}, ${c.lang}: no clipped content, no covered or small button`, async ({ browser }) => {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, { viewport: c.vp, lang: c.lang, beforeLoad: (ctx) => ctx.addInitScript(FAKE_NATIVE) });
    const page = s.page;
    try {
      await page.evaluate(() => window.sessionStorage.setItem('qa25t.native', '1'));
      await page.reload();
      await ui.signIn(page, 'Bilal', PEOPLE.bilal.pin);
      const found: Found[] = [];
      const fails = await walk(page, c.lang, c.vp.width < c.vp.height, found, c.table);
      const report = found.filter((f) => f.issues.length > 0).map((f) => lines(`${c.name} · ${f.where}`, f.issues));
      expect([...fails, ...report], `layout failures at ${c.name}:\n${[...fails, ...report].join('\n')}`).toEqual([]);
    } finally {
      await s.context.close();
    }
  });
}

// QA25T-12: the "Day not started" banner at 600 px (three columns squeezed the place into 121 px, 3 lines). The hub's
// day is open for the walk, so the page is told what a closed day's socket says: the catch-up's `business_day` null.
for (const c of CASES) {
  test(`[02b v1.0.62 DN-B83, QA25T-12] the "Day not started" banner at ${c.vp.width} × ${c.vp.height}, ${c.lang}`, async ({ browser }) => {
    const s = await ui.screenOn(browser, g.baseURL, g.tablet1, {
      viewport: c.vp,
      lang: c.lang,
      beforeLoad: (ctx) =>
        ctx.routeWebSocket(/\/ws/, (ws) => {
          const server = ws.connectToServer();
          ws.onMessage((m) => server.send(m));
          server.onMessage((m) => {
            if (typeof m !== 'string') return ws.send(m);
            try {
              const f = JSON.parse(m) as { type?: string; state?: { stock?: { business_day?: unknown } } };
              if (f.type === 'catch_up' && f.state?.stock !== undefined) f.state.stock.business_day = null;
              ws.send(JSON.stringify(f));
            } catch {
              ws.send(m);
            }
          });
        }),
    });
    try {
      await ui.signIn(s.page, 'Bilal', PEOPLE.bilal.pin);
      const banner = s.page.locator('.tk-banner--warn').first();
      await expect(banner).toBeVisible();
      const issues = await scanLayout(s.page);
      // every part of the banner reads on at most two lines and none is squeezed under 160 px
      const parts = await banner.evaluate((b) =>
        Array.from(b.children)
          .filter((e) => e.tagName === 'SPAN' || e.tagName === 'A' || e.tagName === 'BUTTON')
          .map((e) => {
            const r = e.getBoundingClientRect();
            const lh = parseFloat(getComputedStyle(e).lineHeight) || 24;
            return { text: (e.textContent ?? '').trim().slice(0, 30), w: Math.round(r.width), lines: Math.round(r.height / lh) };
          }),
      );
      const squeezed = parts.filter((p) => p.lines > 2 || p.w < 160).map((p) => `QA25T-12: "${p.text}" is ${p.w} px wide on ${p.lines} lines`);
      const all = [...squeezed, ...(issues.length > 0 ? [lines(`${c.name} · day banner`, issues)] : [])];
      expect(all, all.join('\n')).toEqual([]);
    } finally {
      await s.context.close();
    }
  });
}
