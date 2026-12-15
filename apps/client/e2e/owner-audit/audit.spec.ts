import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { OwnerHomeView, OwnerRuleRow } from '@pos/domain';
import { BRANCHES, DAYS, HOME, LEAKS, NOW, RULES, SALES } from '../../src/features/owner-view/fixtures';

// 07 v0.9.7 §21 (sizes not testable in Chrome QA): every screen and main state of the owner view, on the BUILT owner
// app (several branches: All branches; one branch: its Dashboard) and the hub owner page, at the four sizes of the
// config's projects, in English and Urdu. Every read is answered from the screen-test fixtures (page.route), so the
// audit needs no hub and no cloud. For each page it checks:
//   1. no horizontal overflow (the document and the scrolling content box);
//   2. every section is reachable: the mouse wheel over the content walks to the bottom, every card / hero is seen
//      on the way, and the End key reaches the same bottom (keyboard);
//   3. no text under 14 px (every element that holds text, hidden ones aside);
//   4. (v0.9.8 §22 Q07-75) no two text runs overlap: the boxes of every line of every text node, compared pairwise,
//      never intersect; no text runs past the side of the screen (an RTL overflow does not widen the page), and no
//      text is cut by a box that hides its overflow (Q07-84: the hour axis);
//   5. (v0.9.9 §23 Q07-91) in Urdu, a row's label (its first item) sits at the row's start, on the right, even when
//      it is a Latin name in an LTR isolate.
// It saves one full-page screenshot per page to docs/design/handoff/07-owner-view/build-shots/ (INDEX.html: teardown.ts).

const SHOTS = fileURLToPath(new URL('../../../../docs/design/handoff/07-owner-view/build-shots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });

type Json = Record<string, unknown>;
interface State {
  key: string;
  label: string;
  home: (() => Json) | 'no-data';
  range?: (base: Json) => Json;
  days?: unknown[];
  hash?: string;
  /** every tab saved as a picture (default: Home only) */
  allShots?: boolean;
}

const head = (over: Partial<OwnerHomeView>): Json => ({ ...HOME, ...over }) as unknown as Json;
const many = (n: number): OwnerRuleRow[] => Array.from({ length: n }, (_, i) => ({ ...RULES[i % RULES.length]!, ref: RULES[i % RULES.length]!.ref === null ? null : `${RULES[i % RULES.length]!.ref}-${i}` }));
const since = NOW - 9 * 60_000;
// v0.9.8 §22 Q07-85: the fixtures follow the spec states. A closed or earlier-hub day has nothing open now (no E2 / E7,
// no open bills); a not-live day's figures are as of when it went quiet; a picked second session has no usual.
const closedRules = (): OwnerRuleRow[] => RULES.filter((r) => r.id !== 'E2' && r.id !== 'E7');
const nothingOpen = { open_now: null, open_bills: [] } as const;
const zeroMoney = {
  ...HOME.money!,
  sales_minor: 0,
  bills: 0,
  bills_average_minor: 0,
  sale_tax_minor: 0,
  sale_service_charge_minor: 0,
  order_type: { dine_in: { sales_minor: 0, bills: 0 }, takeaway: { sales_minor: 0, bills: 0 }, parking: { sales_minor: 0, bills: 0 } },
  by_mode: HOME.money!.by_mode.map((x) => ({ ...x, net_minor: 0 })),
  takings: [],
  taxes: [],
};

const STATES: State[] = [
  { key: 'normal', label: 'Normal (live)', home: () => head({}) },
  {
    key: 'busy',
    label: 'Busy (50 rows to look at, long names)',
    home: () => head({ rules: { rows: many(50), total: 64, more: 14 } }),
    range: (v) => ({ ...v, items: Array.from({ length: 40 }, (_, i) => ({ ...SALES.items![i % 3]!, item_id: `I${i}` })) }),
  },
  { key: 'not-live', label: 'Not live (hub offline)', home: () => head({ not_live: 'hub_offline', not_live_since: since, as_of: since }), range: (v) => ({ ...v, not_live: 'hub_offline', not_live_since: since, as_of: since }) },
  { key: 'needs-reset', label: 'Needs a Reset', home: () => head({ not_live: 'needs_reset', not_live_since: since, as_of: since }), range: (v) => ({ ...v, not_live: 'needs_reset', not_live_since: since, as_of: since }) },
  {
    key: 'earlier-hub',
    label: 'Earlier hub, not closed',
    home: () => head({ open: false, earlier_hub: ['BD-11'], not_closed_earlier_hub: ['BD-11'], rules: { rows: closedRules(), total: closedRules().length, more: 0 }, ...nothingOpen }),
    range: (v) => ({ ...v, earlier_hub: ['BD-11'], not_closed_earlier_hub: ['BD-11'] }),
  },
  {
    key: 'day-2',
    label: 'Day 2 (second session of a date)',
    hash: '?day=BD-5b',
    home: () =>
      head({
        scope: 'session',
        open: false,
        dates: ['2026-12-05'],
        sessions: [{ ...HOME.sessions[0]!, business_day_id: 'BD-5b', business_date: '2026-12-05', closed: true, z_no: 337, opened_at: NOW - 6 * 86_400_000 - 4 * 3_600_000, closed_at: NOW - 6 * 86_400_000 }],
        // a Saturday: its own weekday and dates; a picked session alone has no usual (v0.9.4 §8 Q07-26)
        baseline: { weekday: 6, dates: ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28'], n: 4 },
        sales_usual: { at: { kind: 'whole_day' }, usual_minor: null },
        leak_usual_minor: null,
        so_far: { ...HOME.so_far!, now_hour: null },
        // no usual: no E4 (it compares with the usual) either
        rules: { rows: closedRules().filter((r) => r.id !== 'E4'), total: closedRules().length - 1, more: 0 },
        ...nothingOpen,
      }),
  },
  {
    key: 'rs-0',
    label: 'A Rs 0 day (open, no sales yet)',
    allShots: true,
    home: () => head({ money: zeroMoney, leak_total_minor: 0, so_far: { ...HOME.so_far!, hours: HOME.so_far!.hours.map((h) => ({ ...h, sales_minor: 0, bills: 0 })) }, rules: { rows: [], total: 0, more: 0 }, ...nothingOpen }),
    range: (v) => ({ ...v, money: zeroMoney, items: [], categories: [], by_hour: v['by_hour'] === null ? null : { ...(v['by_hour'] as Json), hours: (SALES.by_hour!.hours).map((h) => ({ ...h, sales_minor: 0, bills: 0 })) } }),
  },
  { key: 'no-data', label: 'No data from this branch yet', home: 'no-data', days: [], allShots: true },
];

const TABS = ['home', 'sales', 'leakage'] as const;
const LANGS = ['en', 'ur'] as const;

const NOT_FOUND = { error: { code: 'BUSINESS_DAY_NOT_FOUND', message: 'none', details: { business_day_id: null }, request_id: 'R' } };
const ok = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
const missing = () => ({ status: 404, contentType: 'application/json', body: JSON.stringify(NOT_FOUND) });

/** Every read the pages make, from the fixtures; anything else is a 404. */
async function answer(page: Page, state: State, branches: string[], datesDiffer = false): Promise<void> {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const range = (base: Json) => (state.range === undefined ? base : state.range(base));
    if (p === '/v1/admin/branches')
      return route.fulfill(ok({ branches: branches.map((b, i) => ({ branch_id: b, name: ['Main Boulevard', 'Gulberg', 'DHA Phase 6 — the long name branch'][i] ?? b, status: 'active' })) }));
    if (p.endsWith('owner-view/days') || p.endsWith('/owner-days')) return route.fulfill(ok({ sessions: state.days ?? DAYS }));
    if (p.endsWith('owner-view/home') || p.endsWith('/owner-home')) return route.fulfill(state.home === 'no-data' ? missing() : ok(state.home()));
    if (p.endsWith('owner-view/sales') || p.endsWith('/owner-sales')) return route.fulfill(state.home === 'no-data' ? missing() : ok(range(SALES as unknown as Json)));
    if (p.endsWith('owner-view/leaks') || p.endsWith('/owner-leaks')) return route.fulfill(state.home === 'no-data' ? missing() : ok(range(LEAKS as unknown as Json)));
    if (p.endsWith('owner-view/branches')) {
      const [a, b, c] = BRANCHES.cards;
      // Q07-93 (v0.9.9 §23): a never-synced branch has no date, as the live /branches gives it
      const cards = [a!, { ...b!, open: false, not_live: null, not_live_since: null }, { ...c!, business_date: null, business_day_id: null, last_push_at: null, open: false, sales_minor: null, leak_total_minor: null, rules_n: 0, as_of: null, utc_offset_ms: null, synced: false }];
      // Q07-85: cards on different business dates (v0.9.7 §21 Q07-65): the page date is empty, each card names its own
      if (datesDiffer) return route.fulfill(ok({ ...BRANCHES, business_date: null, cards: cards.map((x, i) => (i === 1 ? { ...x, business_date: '2026-12-10', weekday: 4 } : x)) }));
      return route.fulfill(ok({ ...BRANCHES, cards }));
    }
    if (p.startsWith('/v1/') || p.startsWith('/admin/queries/')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":"ROUTE_NOT_FOUND","message":"audit","details":{},"request_id":"R"}}' });
    return route.continue();
  });
}

async function signIn(page: Page, branches: string[]): Promise<void> {
  await page.addInitScript((ids) => {
    sessionStorage.setItem('owner_access_token', 'A1');
    sessionStorage.setItem('owner_refresh_token', 'R1');
    sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Arif', tenant_id: 'T1', allowed_branch_ids: ids }));
    sessionStorage.setItem('admin_session_token', 'S1');
    sessionStorage.setItem('admin_staff_id', 'ST1');
    sessionStorage.setItem('admin_name', 'Arif');
    sessionStorage.setItem('admin_permissions', JSON.stringify({ 'view-reports': true }));
  }, branches);
}

interface Audit {
  overflow: string | null;
  unseen: string[];
  wheelBottom: boolean;
  keyBottom: boolean;
  small: string[];
}

/** Check 5: in an RTL page each .ov-row's first item ends at the row's right edge (its start). */
async function rowStarts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    if (document.documentElement.dir !== 'rtl') return [];
    const out: string[] = [];
    for (const row of document.querySelectorAll<HTMLElement>('.ov-root .ov-row')) {
      const first = row.firstElementChild as HTMLElement | null;
      if (first === null || first.getClientRects().length === 0) continue;
      // the text's own box: a range over the label's contents (a stretched isolate's box is the whole column)
      const range = document.createRange();
      range.selectNodeContents(first);
      const t = range.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(row).paddingInlineEnd || '0') + parseFloat(getComputedStyle(row).paddingRight || '0');
      if (t.width > 0 && r.right - pad - t.right > 4) out.push(`"${(first.textContent ?? '').trim().slice(0, 24)}" ends ${Math.round(r.right - t.right)} px from the row's start`);
    }
    return out.slice(0, 8);
  });
}

/** Check 7 (Q07-84): in an RTL page, a space after an LTR isolate ("2:31 PM تک") shows as a gap of at least 3 px. */
async function isolateGaps(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    if (document.documentElement.dir !== 'rtl') return [];
    const out: string[] = [];
    for (const iso of document.querySelectorAll<HTMLElement>('.ov-root .ov-ltr')) {
      const next = iso.nextSibling;
      if (next === null || next.nodeType !== Node.TEXT_NODE) continue;
      const text = next.textContent ?? '';
      const m = /^[\s\u00a0\u2069]+/.exec(text);
      if (m === null || m[0].length >= text.length || iso.getClientRects().length === 0) continue;
      const range = document.createRange();
      range.setStart(next, m[0].length);
      range.setEnd(next, m[0].length + 1);
      const g = range.getBoundingClientRect();
      const i = iso.getBoundingClientRect();
      if (Math.abs(g.top - i.top) > i.height) continue; // wrapped to another line
      if (i.left - g.right < 3) out.push(`"${(iso.textContent ?? '').trim()}${text.slice(0, 8)}" gap ${(i.left - g.right).toFixed(1)} px`);
    }
    return out.slice(0, 8);
  });
}

/** Check 4, at the current scroll: the line boxes of every visible text node in the owner view. */
async function textBoxes(page: Page): Promise<{ clash: string[]; offEdge: string[] }> {
  return page.evaluate(() => {
    const runs: Array<{ n: number; t: string; r: DOMRect; top: number; bottom: number }> = [];
    const range = document.createRange();
    const cut: string[] = [];
    let k = 0;
    // the owner view, and the hub page's note under it
    for (const root of document.querySelectorAll('.ov-root, .ov-same')) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode(), k += 1) {
      const text = (n.textContent ?? '').replace(/[\u2068\u2069]/g, '').trim();
      const el = n.parentElement;
      if (text === '' || el === null || el.closest('[aria-hidden="true"], svg, script, style, dialog:not([open])') !== null) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || el.getClientRects().length === 0) continue;
      range.selectNodeContents(n);
      // the line's slot (line-height around the glyph box's middle): Nastaliq glyph boxes are taller than their line
      const lh = cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight);
      for (const r of range.getClientRects()) {
        if (r.width <= 1 || r.height <= 1) continue;
        const mid = (r.top + r.bottom) / 2;
        const half = Math.min(r.height, lh) / 2;
        runs.push({ n: k, t: text.slice(0, 24), r, top: mid - half, bottom: mid + half });
        // Q07-92 (v0.9.9 §23): the text stays inside its card
        const card = el.closest<HTMLElement>('.ov-card, .ov-bcard, .ov-hero');
        if (card !== null) {
          const c = card.getBoundingClientRect();
          if (r.left < c.left - 1 || r.right > c.right + 1) cut.push(`"${text.slice(0, 24)}" past its card <${card.tagName.toLowerCase()} class="${card.className}">`);
        }
        // the nearest box that hides its overflow must hold the line's slot
        for (let box: HTMLElement | null = el; box !== null && box !== root; box = box.parentElement) {
          const o = getComputedStyle(box);
          if (o.overflowX === 'visible' && o.overflowY === 'visible') continue;
          const b = box.getBoundingClientRect();
          if (mid - half < b.top - 1 || mid + half > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1) cut.push(`"${text.slice(0, 24)}" cut by <${box.tagName.toLowerCase()} class="${box.className}">`);
          break;
        }
      }
    }
    }
    const clash: string[] = [];
    // 2 px of slack: glyph boxes of adjoining lines and runs may touch
    for (let i = 0; i < runs.length && clash.length < 8; i += 1)
      for (let j = i + 1; j < runs.length && clash.length < 8; j += 1) {
        const a = runs[i]!;
        const b = runs[j]!;
        if (a.n === b.n) continue; // one text node's own line pieces
        const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 2 && y > 2) clash.push(`"${runs[i]!.t}" × "${runs[j]!.t}"`);
      }
    const w = document.documentElement.clientWidth;
    const offEdge = [...runs.filter(({ r }) => r.left < -1 || r.right > w + 1).map(({ t, r }) => `"${t}" ${Math.round(r.left)}…${Math.round(r.right)} of ${w}`), ...cut].slice(0, 8);
    return { clash, offEdge };
  });
}

/** The three checks, run in the page. */
async function audit(page: Page): Promise<Audit> {
  await page.evaluate(() => document.fonts.ready);
  const box = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.ov-content');
    return el !== null && getComputedStyle(el).overflowY === 'auto' ? '.ov-content' : null;
  });
  const overflow = await page.evaluate((sel) => {
    const w = window.innerWidth;
    if (document.documentElement.scrollWidth > w + 1) return `document ${document.documentElement.scrollWidth} > ${w}`;
    const el = sel === null ? null : document.querySelector<HTMLElement>(sel);
    if (el !== null && el.scrollWidth > el.clientWidth + 1) return `${sel} ${el.scrollWidth} > ${el.clientWidth}`;
    return null;
  }, box);
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
      if (!own || el.closest('[aria-hidden="true"], svg, script, style') !== null) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.getClientRects().length === 0) continue;
      const px = parseFloat(cs.fontSize);
      if (px < 14) out.push(`${px}px "${(el.textContent ?? '').trim().slice(0, 30)}" <${el.tagName.toLowerCase()} class="${el.className}">`);
    }
    return out.slice(0, 10);
  });
  // wheel walk: every section must pass through the viewport, and the walk must end at the bottom
  const sections = '.ov-card, .ov-hero, .ov-bcard, .ov-notlive, .ov-note, .ov-foot';
  const total = await page.locator(sections).count();
  const seen = new Set<number>();
  const vp = page.viewportSize()!;
  // over the content (in Urdu the side nav is on the right)
  const content = await page.locator('.ov-root').first().boundingBox();
  await page.mouse.move(content === null ? vp.width / 2 : content.x + content.width / 2, vp.height / 2);
  const look = () =>
    page.evaluate((sel) => {
      const ids: number[] = [];
      document.querySelectorAll<HTMLElement>(sel).forEach((el, i) => {
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) ids.push(i);
      });
      return ids;
    }, sections);
  const pos = () =>
    page.evaluate((sel) => {
      const el = sel === null ? null : document.querySelector<HTMLElement>(sel);
      return el === null ? { top: window.scrollY, max: document.documentElement.scrollHeight - window.innerHeight } : { top: el.scrollTop, max: el.scrollHeight - el.clientHeight };
    }, box);
  for (let i = 0; i < 80; i += 1) {
    (await look()).forEach((id) => seen.add(id));
    const before = await pos();
    if (before.top >= before.max - 1) break;
    await page.mouse.wheel(0, vp.height * 0.6);
    await page.waitForTimeout(120);
    if ((await pos()).top === before.top) break;
  }
  (await look()).forEach((id) => seen.add(id));
  const end = await pos();
  const wheelBottom = end.top >= end.max - 1;
  const unseen = await page.evaluate(
    ({ sel, seenIds }) => [...document.querySelectorAll<HTMLElement>(sel)].map((el, i) => ({ i, el })).filter(({ i, el }) => !seenIds.includes(i) && el.getBoundingClientRect().height > 0).map(({ el }) => `${el.className} ${el.dataset['card'] ?? ''}`.trim()),
    { sel: sections, seenIds: [...seen] },
  );
  // keyboard: back to the top, then End from the content
  await page.evaluate((sel) => {
    const el = sel === null ? null : document.querySelector<HTMLElement>(sel);
    if (el === null) window.scrollTo(0, 0);
    else el.scrollTop = 0;
  }, box);
  // a click on plain text inside the content (no control) puts the keyboard in the scrolling box, as a person does
  const plain = page.locator('.ov-root :is(.ov-card__p, .ov-hero__s, .ov-line, p)').first();
  const at = (await plain.count()) > 0 ? await plain.boundingBox() : null;
  if (at !== null) await page.mouse.click(at.x + 2, at.y + Math.min(4, at.height / 2));
  await page.keyboard.press('End');
  // a smooth scroll: wait until it settles
  let key = await pos();
  for (let i = 0; i < 20; i += 1) {
    await page.waitForTimeout(100);
    const next = await pos();
    if (next.top === key.top) break;
    key = next;
  }
  const keyBottom = key.top >= key.max - 1;
  void total;
  return { overflow, unseen, wheelBottom, keyBottom, small };
}

function shotName(project: string, where: string, state: string, tab: string, lang: string): string {
  return `${where}-${state}-${tab}-${lang}-${project}.jpg`;
}

async function check(page: Page, name: string, save: boolean): Promise<void> {
  await page.waitForSelector('.ov-root');
  await page.waitForFunction(() => document.querySelector('.ov-loading') === null);
  if (save) {
    // the desktop shell scrolls inside .pos-content: for the picture only, let it grow so the full page shows everything
    const grow = await page.addStyleTag({ content: '.pos-page--fit{height:auto!important;overflow:visible!important}.pos-shell__main>.pos-content{overflow:visible!important}' });
    await page.screenshot({ path: join(SHOTS, name), fullPage: true, type: 'jpeg', quality: 55 });
    await grow.evaluate((el) => el.remove());
  }
  const boxes = await textBoxes(page);
  const a = await audit(page);
  expect.soft(a.overflow, `${name}: horizontal overflow`).toBeNull();
  expect.soft(a.unseen, `${name}: sections the wheel never reached`).toEqual([]);
  expect.soft(a.wheelBottom, `${name}: the wheel reaches the bottom`).toBe(true);
  expect.soft(a.keyBottom, `${name}: End reaches the bottom`).toBe(true);
  expect.soft(a.small, `${name}: text under 14 px`).toEqual([]);
  expect.soft(boxes.clash, `${name}: text boxes overlap`).toEqual([]);
  expect.soft(boxes.offEdge, `${name}: text past the side of the screen or cut by its box`).toEqual([]);
  expect.soft(await rowStarts(page), `${name}: Urdu row labels away from the row's start`).toEqual([]);
  expect.soft(await isolateGaps(page), `${name}: no gap between an LTR value and the Urdu after it`).toEqual([]);
}

for (const lang of LANGS) {
  test(`owner app · All branches · ${lang}`, async ({ page }, info) => {
    const ids = ['B1', 'B2', 'B3'];
    await signIn(page, ids);
    await answer(page, STATES[0]!, ids);
    await page.goto(`/owner/?lang=${lang}#/dashboard`);
    await check(page, shotName(info.project.name, 'owner', 'all-branches', 'cards', lang), true);
  });

  test(`owner app · All branches, cards on different dates · ${lang}`, async ({ page }, info) => {
    const ids = ['B1', 'B2', 'B3'];
    await signIn(page, ids);
    await answer(page, STATES[0]!, ids, true);
    await page.goto(`/owner/?lang=${lang}#/dashboard`);
    await check(page, shotName(info.project.name, 'owner', 'all-branches-dates', 'cards', lang), true);
    // Q07-93: the never-synced card names no date
    await expect(page.locator('[data-branch="B3"] [data-card-date]')).toHaveCount(0);
    await expect(page.locator('[data-branch="B3"] [data-no-day]')).toHaveAttribute('data-no-day', 'not-synced');
  });

  for (const state of STATES) {
    for (const tab of TABS) {
      test(`owner app · ${state.key} · ${tab} · ${lang}`, async ({ page }, info) => {
        await signIn(page, ['B1']);
        await answer(page, state, ['B1']);
        const q = state.hash === undefined ? `?tab=${tab}` : `${state.hash}&tab=${tab}`;
        await page.goto(`/owner/?lang=${lang}#/dashboard${q}`);
        // screenshots: every tab of the normal day, the Rs 0 day and no data; the Home of every other state (all checked)
        await check(page, shotName(info.project.name, 'owner', state.key, tab, lang), state.key === 'normal' || state.allShots === true || tab === 'home');
      });
    }
  }

  test(`hub page · normal · home · ${lang}`, async ({ page }, info) => {
    await signIn(page, ['B1']);
    await answer(page, STATES[0]!, ['B1']);
    await page.goto(`/admin/owner/?lang=${lang}#/?tab=home`);
    await check(page, shotName(info.project.name, 'hub', 'normal', 'home', lang), true);
  });
}
