#!/usr/bin/env node
// QA-only, kit-only (UX audit, 2026-12-14): exact-size screenshots of the Pass, KDS, waiter tablet and manager phone
// for docs/reviews/ux-contract-pass-manager.md. Headless Chromium (Playwright) at the real device sizes with touch and
// device scale emulated; each device opens its own kit origin (localhost:33xx/qa/device installs its pre-paired token).
// Run AFTER tools/qa/seed-rush.sh (the Kit tab's "Seed rush (UX audit)"). Writes qa-local/ux-audit/<screen>_<WxH>_<lang>_<state>.png
// and qa-local/ux-audit/shots.json (file → caption). Some phases CHANGE the kit data (a hand-over, Tidy, a return,
// requests answered at the end): run it on a seeded rush, not during someone's round. DEMO DATA only.
//
//   node tools/qa/ux-shots.cjs [phase…]     phases: quiet | pass | kds | waiter | pass-live | phone   (default: all but quiet)
const path = require('node:path');
const fs = require('node:fs');
const ROOT = path.resolve(__dirname, '../..');
const { chromium } = require(path.join(ROOT, 'apps/client/node_modules/@playwright/test'));
const OUT = path.join(ROOT, 'qa-local/ux-audit');
fs.mkdirSync(OUT, { recursive: true });
const SHOTS = path.join(OUT, 'shots.json');
const shots = fs.existsSync(SHOTS) ? JSON.parse(fs.readFileSync(SHOTS, 'utf8')) : {};
const save = () => fs.writeFileSync(SHOTS, JSON.stringify(shots, null, 1));

const SIZES = {
  tclL: { w: 1000, h: 528, dpr: 2, mobile: true },
  tclP: { w: 600, h: 928, dpr: 2, mobile: true },
  p1280: { w: 1280, h: 800, dpr: 1, mobile: false },
  p1920: { w: 1920, h: 1080, dpr: 1, mobile: false },
  phone: { w: 390, h: 844, dpr: 3, mobile: true },
  k1366: { w: 1366, h: 768, dpr: 1, mobile: false },
};
// AUDIT devices and people only (qa-local/src/env.ts 'audit'): never a Chrome tester's device (one session per device)
const PIN = { Tahir: '1357', Rehan: '2468', Junaid: '8642' };
// ⚠️ TWO KITS (owner 2026-12-14): the audit runs ONLY on kit B (every port + 100): never a kit A device
const PORT = { pass: 3421, imran: 3422, kds: 3423, tablet1: 3424, desk: 3425 };
const LANGS = ['en', 'ur'];
const log = (s) => console.log(s);

let browser;
async function device(port, sizeKey, lang) {
  const s = SIZES[sizeKey];
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.dpr, isMobile: s.mobile, hasTouch: s.mobile, locale: lang === 'ur' ? 'ur-PK' : 'en-PK', timezoneId: 'Asia/Karachi' });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${port}/qa/device`);
  await page.waitForURL(/\/(staff|kds)\//, { timeout: 20_000 });
  return { ctx, page, s, sizeKey, lang };
}
async function staff(d, hash) {
  await d.page.goto(`http://localhost:${d.page.url().split(':')[2].split('/')[0]}/staff/?lang=${d.lang}${hash ?? ''}`);
  await d.page.waitForTimeout(1500);
}
async function signIn(d, name) {
  const who = d.page.locator('.who__t', { hasText: name });
  // a phone with an owner opens straight on the PIN pad (no name list)
  if (await who.count()) await who.first().click();
  else if (!(await d.page.locator('.pin__keys').count())) return; // already signed in
  const enter = async () => {
    for (const digit of PIN[name]) await d.page.locator('.pin__keys .btn', { hasText: new RegExp(`^${digit}$`) }).click();
    await d.page.locator('.pin__keys .btn--primary').click();
  };
  await enter();
  const taken = d.page.locator('.pin__err');
  await Promise.race([d.page.locator('.pin__keys').first().waitFor({ state: 'detached', timeout: 15_000 }), taken.waitFor({ state: 'visible', timeout: 15_000 })]).catch(() => undefined);
  if (await taken.isVisible().catch(() => false)) await enter();
  await d.page.waitForTimeout(1500);
}
async function shot(d, screen, state, caption, o = {}) {
  const file = `${screen}_${d.s.w}x${d.s.h}_${d.lang}_${state}.png`;
  await d.page.waitForTimeout(o.wait ?? 600);
  if (o.el) await d.page.locator(o.el).first().screenshot({ path: path.join(OUT, file) });
  else await d.page.screenshot({ path: path.join(OUT, file), fullPage: o.full === true });
  shots[file] = caption;
  save();
  log(`  ${file}`);
  return file;
}
const each = async (sizes, fn) => {
  for (const sizeKey of sizes) for (const lang of LANGS) await fn(sizeKey, lang);
};
const PASS_SIZES = ['p1280', 'p1920', 'tclL', 'tclP'];
/** a Pass card by what it shows (token / table label in its header) */
const ORDER_OF = {}; // label → data-order, learned on the first English Pass (Urdu translates "Token")
const passCard = (page, label) =>
  ORDER_OF[label] !== undefined ? page.locator(`article.pc[data-order="${ORDER_OF[label]}"]`) : page.locator('article.pc').filter({ has: page.locator('.pc__id, .pc__h, header', { hasText: label }) }).first();
async function learnCards(page) {
  for (const label of ['Token 5', 'Token 6', 'Token 7', 'Token 8', 'Token 9', 'T1', 'T2', 'T3', 'T6']) {
    if (ORDER_OF[label] !== undefined) continue;
    const c = passCard(page, label);
    if (await c.count()) ORDER_OF[label] = await c.getAttribute('data-order');
  }
}

// ------------------------------------------------------------------------------------------------ phases
async function quiet() {
  await each(PASS_SIZES, async (sk, lang) => {
    const d = await device(PORT.pass, sk, lang);
    await staff(d, '#/pass');
    await signIn(d, 'Tahir');
    await shot(d, 'pass', sk.startsWith('tcl') ? (sk === 'tclP' ? 'quiet-portrait' : 'quiet') : 'quiet', 'Pass, day open, no orders yet');
    await d.ctx.close();
  });
}
async function pass() {
  await each(PASS_SIZES, async (sk, lang) => {
    const d = await device(PORT.pass, sk, lang);
    await staff(d, '#/pass');
    await signIn(d, 'Tahir');
    await d.page.locator('article.pc').first().waitFor({ timeout: 15_000 });
    if (lang === 'en') await learnCards(d.page);
    await shot(d, 'pass', 'rush', 'Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out');
    const fam = passCard(d.page, 'T6');
    if (await fam.count()) {
      await fam.scrollIntoViewIfNeeded();
      await shot(d, 'pass', 'rush-family-scrolled', 'Pass scrolled to the T6 family card (15 lines)');
      await fam.evaluate((el) => {
        const b = el.querySelector('.pc__b, .pc__lines, .pc__body');
        if (b) b.scrollTop = b.scrollHeight;
      });
      await shot(d, 'pass', 'card-family', 'T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls)', { el: `article.pc[data-order="${await fam.getAttribute('data-order')}"]` });
    }
    for (const [label, state, caption] of [
      ['Token 5', 'card-late', 'Token 5: Ready, not collected (late, amber)'],
      ['T3', 'card-ready', 'T3: Ready at the Pass'],
      ['T1', 'card-handed-round', 'T1: round 1 handed over, round 2 cooking (card still shows)'],
      ['Token 7', 'card-paylater', 'Token 7: pay-later token (unpaid)'],
      ['Token 8', 'card-counter-only', 'Token 8: counter-only token'],
      ['Token 9', 'card-refunded', 'Token 9: one line refunded'],
      ['T2', 'card-comp-waiting', 'T2: cooking, a comp request waiting'],
      ['Token 6', 'card-cooking', 'Token 6: paid, cooking'],
    ]) {
      const c = passCard(d.page, label);
      if (!(await c.count())) {
        log(`  (no card ${label} at ${sk} ${lang})`);
        continue;
      }
      await c.scrollIntoViewIfNeeded();
      await shot(d, 'pass', state, caption, { el: `article.pc[data-order="${await c.getAttribute('data-order')}"]`, wait: 200 });
    }
    await d.page.evaluate(() => document.querySelector('.pscroll')?.scrollTo(0, 0));
    await d.ctx.close();
  });
}
async function kds() {
  await each(['p1280', 'tclL'], async (sk, lang) => {
    const d = await device(PORT.kds, sk, lang);
    await d.page.goto(`http://localhost:${PORT.kds}/kds/?lang=${lang}`);
    await d.page.waitForTimeout(3000);
    await shot(d, 'kds', 'rush', 'Kitchen screen (Karahi station) during the rush');
    await d.ctx.close();
  });
}
async function waiter() {
  await each(['tclL', 'tclP'], async (sk, lang) => {
    const d = await device(PORT.tablet1, sk, lang);
    await staff(d, '#/tables');
    await signIn(d, 'Junaid');
    await staff(d, '#/tables');
    await shot(d, 'waiter', 'tables', 'Waiter (Junaid, Tablet audit): the floor map in the rush');
    const t6 = d.page.locator('button, a, [role=button]', { hasText: /^T6\b/ }).first();
    if (await t6.count()) {
      await t6.click().catch(() => undefined);
      await shot(d, 'waiter', 't6-sheet', 'Waiter: T6 (15-line family table) opened from the map');
    }
    await d.ctx.close();
  });
}
/** live Pass states, once per language at 1280 × 800: the hand-over sheet, the toast, a hand-over hole, after Tidy (CHANGES the data: reseed after) */
async function passLive() {
  for (const lang of LANGS) {
    const d = await device(PORT.pass, 'p1280', lang);
    await staff(d, '#/pass');
    await signIn(d, 'Tahir');
    await d.page.locator('article.pc').first().waitFor({ timeout: 15_000 });
    if (lang === 'en') await learnCards(d.page);
    // hand over one card at the Pass (Token 5 in en, T3 in ur): its sheet, then the toast, then the hole and Tidy
    const label = lang === 'en' ? 'Token 5' : 'T3';
    const c = passCard(d.page, label);
    if (await c.count()) {
      const hand = c.locator('button.btn--hand, button.btn--customer, button.btn--ready').first();
      if (await hand.count()) {
        await hand.click();
        await shot(d, 'pass', 'handover-sheet', `Hand over tapped on ${label}: what opens`, { wait: 900 });
        const who = d.page.locator('.sheet button, .dlg button, [role=dialog] button').filter({ hasText: lang === 'en' ? /Arsalan|Bilal|Sana|Customer|Hand/ : /./ });
        const pick = d.page.locator('[role=dialog] .btn--primary, .sheet .btn--primary, .dlg .btn--primary').first();
        if (await pick.count()) await pick.click().catch(() => undefined);
        else if (await who.count()) await who.first().click().catch(() => undefined);
        await shot(d, 'pass', 'toast', `Right after the hand-over of ${label}: the toast / Undo`, { wait: 700 });
        await d.page.waitForTimeout(6000);
        await shot(d, 'pass', 'hole-before-tidy', `${label} gone: its slot stays empty until Tidy (Tidy shows the count)`, { wait: 200 });
        const tidy = d.page.locator('button.pdock__tidy');
        await tidy.waitFor();
        if (!(await tidy.isDisabled())) {
          await tidy.click();
          await shot(d, 'pass', 'after-tidy', 'After Tidy: the cards laid out again', { wait: 900 });
        } else log('  (Tidy not enabled)');
      } else log(`  (no hand-over button on ${label})`);
    }
    await d.ctx.close();
  }
}
async function phone() {
  for (const lang of LANGS) {
    const d = await device(PORT.imran, 'phone', lang);
    await staff(d);
    await signIn(d, 'Rehan');
    await shot(d, 'phone', 'landing', 'the manager phone (Rehan, audit) right after sign-in (the request stack)');
    await shot(d, 'phone', 'landing-full', 'the manager phone (Rehan, audit) right after sign-in, whole page', { full: true, wait: 100 });
    await staff(d, '#/requests');
    await shot(d, 'phone', 'requests', 'Requests: the three waiting (comp, discount, cash drop)', { full: true });
    const cards = d.page.locator('main article, main .rq, main li').filter({ hasText: /Rs|روپے/ });
    const n = Math.min(await cards.count(), 6);
    for (let i = 0; i < n; i++) await shot(d, 'phone', `request-${i + 1}`, `Request card ${i + 1} on Requests`, { el: `main article:nth-of-type(${i + 1}), main .rq:nth-of-type(${i + 1})`, wait: 100 }).catch(() => undefined);
    // open the first request (its answer sheet)
    const open = d.page.locator('main button', { hasText: lang === 'en' ? /Approve|Answer|Open|Review/ : /./ }).first();
    if (await open.count()) {
      await open.click().catch(() => undefined);
      await shot(d, 'phone', 'request-answer', 'A request opened: the answer step (not answered)', { wait: 900 });
      await d.page.keyboard.press('Escape').catch(() => undefined);
    }
    await staff(d, '#/manager');
    await shot(d, 'phone', 'manager', 'Manager tools home', { full: true });
    for (const [hash, state, caption] of [
      ['#/approve', 'approve', 'Phone approvals (#/approve, PhoneApprovals): the waiting requests, oldest first'],
      ['#/reports', 'today-so-far', 'Today so far (#/reports, TodaySoFar)'],
      ['#/to-verify', 'to-verify', 'To verify: 4 wallet payments'],
      ['#/trail', 'money-trail', 'Money trail (petty cash, cash drop asked, return, payments)'],
      ['#/day-close', 'close-day', 'Close the day (blocked: the day is busy)'],
      ['#/days', 'closed-days', 'Closed days'],
      ['#/tables', 'floor', 'The floor on the phone (cards stack)'],
      ['#/inbox', 'inbox', 'Inbox on the phone'],
    ]) {
      await staff(d, hash);
      await shot(d, 'phone', state, caption, { full: true });
    }
    await d.ctx.close();
  }
}

/** the cashier desk (the good reference): Rehan on the audit kiosk, Windows kiosk sizes */
async function desk() {
  await each(['p1920', 'k1366', 'p1280'], async (sk, lang) => {
    const d = await device(PORT.desk, sk, lang);
    await staff(d);
    await signIn(d, 'Rehan');
    await shot(d, 'desk', 'landing', 'Cashier desk (audit kiosk, Rehan) right after sign-in');
    for (const [hash, state, caption] of [
      ['#/bills', 'bills', 'Cashier desk: open bills (To pay)'],
      ['#/takeaway', 'takeaway', 'Cashier desk: takeaway order screen'],
      ['#/tables', 'tables', 'Cashier desk: the floor'],
    ]) {
      await staff(d, hash);
      await shot(d, 'desk', state, caption);
    }
    await staff(d, '#/bills');
    const row = d.page.locator('main button, main [role=button], main a').filter({ hasText: /T7/ }).first();
    if (await row.count()) {
      await row.click().catch(() => undefined);
      await shot(d, 'desk', 'bill-t7', 'Cashier desk: T7 bill open (bill asked, discount waiting)', { wait: 1500 });
    }
    await d.ctx.close();
  });
}

(async () => {
  const want = process.argv.slice(2);
  const phases = { quiet, pass, kds, waiter, 'pass-live': passLive, phone, desk };
  const run = want.length ? want : ['pass', 'kds', 'waiter', 'pass-live', 'phone'];
  browser = await chromium.launch();
  try {
    for (const p of run) {
      log(`== ${p}`);
      await phases[p]();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
