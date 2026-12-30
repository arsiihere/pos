import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// 17 v0.4 §8.1 (C-T13's owner half; pictures 78 to 81): "Tasks and forms" at this config's four sizes, English and Urdu:
// nothing cut, nothing wider than the screen, no text under 14 px, every tap target 44 px high. `FORMS_SHOTS=<folder>`
// also saves the pictures.

/** 28 Dec 2026, 16:02 in the branch (UTC+5) */
const NOW = Date.UTC(2026, 11, 28, 11, 2);
const words = {
  en: { form: 'Before we open', night: 'Kitchen closing', doors: 'Doors and lights', check: 'Freezer check', soap: 'Hand soap filled', temp: 'Freezer temperature', clean: 'Kitchen clean?', off: 'Which machines are off?', low: 'What is running low?', first: 'First person came at', door: 'Back door locked at', which: 'Which freezer?', options: ['Good', 'Fair', 'Bad'], machines: ['Oven', 'Mixer'], big: 'Big', note: 'Door was open. Closed it.', text: 'Onions, tissue', next: 'Next gas cylinder comes on', a: 'Hamza', b: 'Sana' },
  ur: { form: 'کھولنے سے پہلے', night: 'کچن بند کرنا', doors: 'دروازے اور لائٹیں', check: 'فریزر چیک', soap: 'ہاتھ دھونے کا صابن بھرا', temp: 'فریزر کا ٹمپریچر', clean: 'کچن صاف ہے؟', off: 'کون سی مشینیں بند ہیں؟', low: 'کیا ختم ہونے والا ہے؟', first: 'پہلا بندہ کب آیا؟', door: 'پچھلا دروازہ کب بند کیا؟', which: 'کون سا فریزر؟', options: ['اچھا', 'ٹھیک', 'خراب'], machines: ['اوون', 'مکسر'], big: 'بڑا', note: 'دروازہ کھلا تھا۔ بند کر دیا۔', text: 'پیاز، ٹشو', next: 'اگلا سلنڈر کس دن آئے گا؟', a: 'حمزہ', b: 'ثنا' },
};
type Lang = keyof typeof words;
/** a name and a label with no place to break: 40 and 80 characters */
const LONG = { name: 'W'.repeat(40), label: 'M'.repeat(80) };

function data(lang: Lang) {
  const w = words[lang];
  const f = (n: number, type: string, label: string, more: object = {}) => ({ id: `f${String(n).padStart(7, '0')}`, type, label, required: true, ...more });
  const opt = (n: number, label: string, more: object = {}) => ({ id: `o${String(n).padStart(7, '0')}`, label, ...more });
  const temp = (n: number) => f(n, 'number', w.temp, { unit: '°C', min: -2500, max: -1500 });
  const clean = f(3, 'choice', w.clean, { many: false, options: w.options.map((o, i) => opt(i, o, i === 2 ? { needs_note: true } : {})) });
  const off = f(4, 'choice', w.off, { many: true, required: false, options: w.machines.map((o, i) => opt(i + 5, o)) });
  const form = (n: number, name: string, when: string, fields: object[]) => ({ form_id: `01K0000000000000000000000${n}`, rev: 1, name, when, fields });
  const night = form(2, w.night, 'closing', [f(1, 'tick', w.soap), temp(2), clean, off, f(5, 'text', w.low, { required: false }), f(6, 'time', w.door), f(7, 'date', w.next, { required: false }), f(8, 'tick', LONG.label, { required: false })]);
  const check = form(4, w.check, 'any', [f(1, 'choice', w.which, { many: false, options: [opt(1, w.big), opt(2, w.big)] }), temp(2), f(3, 'text', w.low, { required: false })]);
  const forms = [form(1, w.form, 'opening', [f(1, 'tick', w.soap), temp(2), clean, off, f(5, 'text', w.low, { required: false }), f(6, 'time', w.first)]), night, form(3, w.doors, 'closing', [f(1, 'tick', w.soap)]), check, form(5, LONG.name, 'any', [f(1, 'tick', LONG.label)])];
  const at = (h: number, m: number) => Date.UTC(2026, 11, 27, h - 5, m);
  const says = (n: number, value: object, more: object = {}) => ({ form_id: night.form_id, field_id: `f${String(n).padStart(7, '0')}`, value, staff_id: 'S1', at: at(23, 40 + n), ...more });
  const sent = (n: number, more: object = {}) => ({ submission_id: `X${n}`, form_id: check.form_id, rev: 1, staff_id: 'S1', at: at(13 + n, 10), answers: [{ field_id: 'f0000001', value: { type: 'choice', ids: ['o0000001'] } }, { field_id: 'f0000002', value: { type: 'number', n: -1700 - n * 100 } }], ...more });
  const day = {
    business_day_id: 'D2', business_date: '2026-12-27', session_no: null, state: 'closed', as_of: NOW, utc_offset_ms: 18_000_000, can_fill: { opening: false, closing: true }, names: { S1: w.a, S2: w.b },
    forms: {
      counts: { missing: 1, look: 1, sent: 3 }, forms: [night, check],
      answers: [says(1, { type: 'tick' }, { note: w.note, changed: { staff_id: 'S2', at: at(24, 5) } }), says(2, { type: 'number', n: -900 }, { note: w.note, cut: true }), says(3, { type: 'choice', ids: ['o0000000'] }), says(4, { type: 'choice', ids: ['o0000005', 'o0000006'] }), says(5, { type: 'text', text: w.text })],
      sent: [sent(1), sent(2, { changed: { staff_id: 'S2', at: at(16, 5) }, answers: [...sent(2).answers, { field_id: 'f0000003', value: { type: 'text', text: w.text } }] }), sent(3)],
    },
  };
  const row = (n: number, counts: object | null, more: object = {}) => ({ business_day_id: `D${n}`, business_date: `2026-12-${29 - n}`, session_no: null, state: 'closed', forms: 'known', counts, shared: true, left_out: 0, ...more });
  const days = [row(1, { missing: 8, look: 0, sent: 1 }, { state: 'open' }), row(2, { missing: 1, look: 1, sent: 3 }), row(3, { missing: 0, look: 0, sent: 2 }), row(4, { missing: 0, look: 2, sent: 0 }, { left_out: 1 }), row(5, null, { forms: 'none' }), row(6, null, { forms: 'unknown' })];
  return { forms, day, days: { as_of: NOW, utc_offset_ms: 18_000_000, days } };
}

async function open(page: Page, lang: Lang, hash: string, none = false) {
  const puts: { forms: { name: string }[] }[] = [];
  const { forms, day, days } = data(lang);
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => {
    sessionStorage.setItem('owner_access_token', 'A1');
    sessionStorage.setItem('owner_refresh_token', 'R1');
    sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1'] }));
  });
  await page.route('**/v1/**', (route) => {
    const request = route.request();
    const p = new URL(request.url()).pathname;
    const put = request.method() === 'PUT' ? request.postDataJSON() : null;
    if (put !== null) puts.push(put);
    const answer =
      p === '/v1/admin/branches' ? { branches: [{ branch_id: 'B1', name: lang === 'en' ? 'Branch 1' : 'برانچ 1', status: 'active' }] }
      : p.endsWith('/B1/forms') ? { forms: put !== null ? put.forms.map((f: object) => ({ ...f, rev: 2 })) : none ? [] : forms, version: put === null ? 1 : 2 }
      : p === '/v1/admin/form-days' ? days
      : p.startsWith('/v1/admin/form-days/') ? { ...day, business_day_id: p.split('/').at(-1) }
      : null;
    return route.fulfill({ status: answer === null ? 404 : 200, contentType: 'application/json', body: JSON.stringify(answer === null ? { error: { code: 'ROUTE_NOT_FOUND', message: 'audit', details: {}, request_id: 'R' } } : { data: answer }) });
  });
  await page.goto(`/owner/?lang=${lang}${hash}`);
  return puts;
}

/** what is wrong with the look of the page */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page ${document.documentElement.scrollWidth} px wide`);
    for (const box of document.querySelectorAll<HTMLElement>('.pos-content, .tfo-sheet')) if (box.scrollWidth > box.clientWidth + 1) out.push('content scrolls sideways');
    for (const el of document.querySelectorAll<HTMLElement>('.tfo *, .pos-appbar *')) {
      const says = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
      const r = el.getBoundingClientRect();
      const what = (el.textContent ?? '').slice(0, 40);
      if (says && parseFloat(getComputedStyle(el).fontSize) < 14) out.push(`small: ${what}`);
      if (r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1)) out.push(`outside: ${what}`);
      if (el.matches('button, a') && r.height < 44) out.push(`tap ${r.height}: ${what}`);
      const card = el.closest('.tfo-card')?.getBoundingClientRect();
      if (card !== undefined && r.width > 0 && (r.left < card.left - 1 || r.right > card.right + 1)) out.push(`outside its card: ${what}`);
    }
    return out;
  });

for (const lang of ['en', 'ur'] as const) {
  const w = words[lang];
  const pick = (en: string, ur: string) => (lang === 'en' ? en : ur);
  const press = (page: Page, en: string, ur: string) => page.getByRole('button', { name: pick(en, ur), exact: true }).click();
  const shot = async (page: Page, project: string, name: string) => {
    const dir = process.env['FORMS_SHOTS'];
    if (dir === undefined) return;
    mkdirSync(dir, { recursive: true });
    // the shell scrolls inside the window: a window as high as the page shows all of it
    const size = page.viewportSize()!;
    const height = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.pos-content, .tfo-sheet')].map((el) => el.scrollHeight + 160)));
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
    await page.screenshot({ path: `${dir}/${name}-${project}-${lang}.png` });
    await page.setViewportSize(size);
  };

  test(`picture 78 no form yet · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/forms', true);
    await expect(page.locator('.tfo-none')).toBeVisible();
    expect(await faults(page)).toEqual([]);
    await shot(page, info.project.name, '78-none');
  });

  test(`picture 78 your forms · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/forms');
    await expect(page.locator('.tfo-row')).toHaveCount(5);
    expect(await faults(page)).toEqual([]);
    await shot(page, info.project.name, '78');
  });

  test(`pictures 79 and 80 one form and its fields · ${lang}`, async ({ page }, info) => {
    const puts = await open(page, lang, '#/forms');
    await page.locator('.tfo-row', { hasText: w.form }).locator('a').click();
    await expect(page.locator('h1')).toHaveText(w.form);
    await expect(page.locator('.tfo-row')).toHaveCount(6);
    expect(await faults(page)).toEqual([]);
    await shot(page, info.project.name, '79');
    await page.locator('.tfo-row', { hasText: w.temp }).locator('button').first().click();
    await expect(page.locator('input[name="label"]')).toBeFocused();
    expect(await faults(page)).toEqual([]);
    await shot(page, info.project.name, '80-number');
    await page.keyboard.press('Escape');
    await page.locator('.tfo-row', { hasText: w.clean }).locator('button').first().click();
    await expect(page.locator('input[name="option"]')).toHaveCount(3);
    expect(await faults(page)).toEqual([]);
    await shot(page, info.project.name, '80-options');
    // a new option with no text is refused in view, then left out
    await page.locator('input[name="label"]').fill('');
    await press(page, 'Done', 'ہو گیا');
    await expect(page.locator('.tfo-wrong')).toBeInViewport();
    await page.locator('input[name="label"]').fill(LONG.label);
    await press(page, 'Done', 'ہو گیا');
    expect(await faults(page)).toEqual([]);
    await press(page, 'Save', 'محفوظ کریں');
    await expect(page.locator('.pos-banner--ok')).toBeInViewport();
    expect(puts[0]!.forms.map((f) => f.name)).toEqual([w.form, w.night, w.doors, w.check, LONG.name]);
  });

  test(`picture 79 a new form · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/forms/new');
    await press(page, 'Save', 'محفوظ کریں');
    await expect(page.locator('.tfo-wrong').first()).toBeInViewport();
    expect(await faults(page)).toEqual([]);
    await shot(page, info.project.name, '79-new');
  });

  test(`picture 81 the last 14 days · ${lang}`, async ({ page }, info) => {
    await open(page, lang, '#/forms/days');
    await expect(page.locator('[data-day]')).toHaveCount(6);
    expect(await faults(page)).toEqual([]);
    if (info.project.name === 'phone-390') await shot(page, info.project.name, '81-days');
    await page.locator('[data-day="D2"] a').click();
    await expect(page.locator('[data-answer]')).toHaveCount(8);
    await expect(page.locator('[data-sent]')).toHaveCount(3);
    expect(await faults(page)).toEqual([]);
    await shot(page, info.project.name, '81-day');
  });
}
