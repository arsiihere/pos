import type { Form } from '@pos/domain';
import { expect, test, type Page } from '@playwright/test';
import { currentConfigEntry, swapBranchConfig } from '../../hub/src/sync/branch-config-holder';
import { closeSheetDay, currentBusinessDayId, sheetInventory, type SheetKit } from '../../hub/test/inventory/fixtures/sheet';
import { post } from '../../hub/test/billing/fixtures';
import { PIN } from '../../hub/test/helpers/fixtures';
import { pairDevice } from '../../hub/test/helpers/test-hub';
import type { en } from '../src/i18n/en';
import * as on from './08-inventory-shared';
import { SIZES, tr, type Lang } from './08-inventory-shared';
import * as ui from './helpers/dine-ui';

// 17 v0.4 §10, C-T15 (the forms, 08e Phase 9): the tablet's screens of docs/design/08e/phase-9/ (82 – 90) on the file's
// OWN fresh hub: the opening and closing forms filled field by field, the amber row on Close the day, the closing form
// filled after the close, the any-time form sent three times and one put right. An 80-letter name and label nowhere
// scrolls sideways. Run by one project (tablet-landscape), which sets the three sizes itself, in English and Urdu.
// The owner's own pages are in e2e/owner-audit/. `INV_SHOTS=<folder>` saves the pages.

const LONG = 'Walk around the whole kitchen and check that every gas burner and valve is shut!'; // 80 letters
const NAMES = { opening: 'Before we open', closing: 'Kitchen closing', any: 'Freezer check' };
const id = (n: number) => `01KDP00000000000000000000${n}`;
const FORMS: Form[] = [
  { form_id: id(1), rev: 1, name: NAMES.opening, when: 'opening', fields: [{ id: 'lights00', type: 'tick', label: 'Lights on', required: true }] },
  {
    form_id: id(2), rev: 1, name: NAMES.closing, when: 'closing',
    fields: [
      { id: 'gas00000', type: 'tick', label: LONG, required: true },
      { id: 'freezer0', type: 'number', label: 'Freezer temperature', required: true, unit: '°C', min: -2500, max: -1500 },
      { id: 'clean000', type: 'choice', label: 'Kitchen clean?', required: true, many: false, options: [{ id: 'good0000', label: 'Good' }, { id: 'fair0000', label: 'Fair' }, { id: 'bad00000', label: 'Bad', needs_note: true }] },
      { id: 'machines', type: 'choice', label: 'Which machines are off?', required: false, many: true, options: [{ id: 'oven0000', label: 'Oven' }, { id: 'mixer000', label: 'Mixer' }, { id: 'long0000', label: 'The big exhaust fan above the grill side' }] },
      { id: 'low00000', type: 'text', label: 'What is running low?', required: false },
      { id: 'gasday00', type: 'date', label: 'Next gas cylinder comes on', required: false },
      { id: 'door0000', type: 'time', label: 'Back door locked at', required: true },
    ],
  },
  {
    form_id: id(3), rev: 1, name: NAMES.any, when: 'any',
    fields: [
      { id: 'which000', type: 'choice', label: 'Which freezer?', required: true, many: false, options: [{ id: 'big00000', label: 'Big' }, { id: 'small000', label: 'Small' }] },
      { id: 'temp0000', type: 'number', label: 'Temperature', required: true, unit: '°C', min: -2500, max: -1500 },
      { id: 'ice00000', type: 'tick', label: 'Too much ice inside', required: false },
    ],
  },
];
let kit: SheetKit;
let baseURL = '';
let page: Page;

const plain = (s: string): string => s.replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
const textOf = async (sel: string) => plain((await page.locator(sel).allInnerTexts()).join(' '));
const says = (sel: string, text: string) => expect.poll(() => textOf(sel)).toContain(text);
const F = (field: string) => page.locator(`[data-field="${field}"]`);
const press = (field: string, key: keyof typeof en, lang: Lang = 'en') => F(field).getByRole('button', { name: tr(lang, key), exact: true }).click();
const events = (type: string) => (kit.hub.deps.db.prepare('SELECT payload FROM events WHERE event_type = ? ORDER BY seq').pluck().all(type) as string[]).map((x) => JSON.parse(x) as Record<string, unknown>);

/** the real Start day, as the manager */
async function startDay(): Promise<void> {
  const r = await post(kit.hub, kit.manager, 'open-business-day', 'OpenBusinessDay', {});
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  kit.business_day_id = currentBusinessDayId(kit.hub);
}
async function go(hash: string, lang: Lang = 'en'): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${baseURL}/staff/?lang=${lang}`);
  await ui.signInLanded(page, 'Manager', PIN.b);
  await page.evaluate((h) => (window.location.hash = h), hash);
}
async function everywhere(name: string, open: (lang: Lang) => Promise<void>): Promise<void> {
  for (const lang of ['en', 'ur'] as const) {
    await on.sizeTo(page, SIZES.tablet);
    await open(lang);
    for (const [size, v] of Object.entries(SIZES)) {
      await on.sizeTo(page, v);
      await on.layout(page, `${name} ${size} ${lang}`);
      await on.shot(page, `${name}-${size}-${lang}`);
    }
  }
  await on.sizeTo(page, SIZES.tablet);
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 10_000 });
test.setTimeout(150_000);
test.beforeEach(() => {
  test.skip(test.info().project.name !== 'tablet-landscape', 'the tablet-landscape project runs this file');
});
test.beforeAll(async ({ browser }) => {
  if (test.info().project.name !== 'tablet-landscape') return;
  ({ kit, baseURL } = await on.station(sheetInventory()));
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, forms: FORMS } as never });
  await closeSheetDay(kit);
  await startDay(); // C-6: the forms of a day are taken by Start day
  const d = pairDevice(kit.hub, { type: 'tablet', name: 'Store tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['manager', 'inventory'] } });
  page = (await ui.screenOn(browser, baseURL, { token: d.token, device_id: d.deviceId, device_type: 'tablet' }, { viewport: SIZES.tablet })).page;
});
test.afterAll(async () => {
  await page?.context().close();
  swapBranchConfig(null);
  await kit?.hub.close();
});

test('[C-25; 82, 83, 90] the card on both first pages, and the list; Open and the way back', async () => {
  await everywhere('90-inventory', async (lang) => {
    await go('#/inventory', lang);
    await expect(page.locator('[data-forms-card]')).toBeVisible();
  });
  await everywhere('82-manager', async (lang) => {
    await go('#/manager', lang);
    await expect(page.locator('[data-forms-card]')).toBeVisible();
  });
  await go('#/manager');
  await says('[data-forms-card]', 'At closing: 4 left');
  await page.locator('[data-forms-card] button').click();
  await says('[data-when="closing"]', '4 not filled');
  await page.getByRole('button', { name: tr('en', 'shell.manager.title') }).first().click();
  await expect(page.locator('[data-forms-card]')).toBeVisible();
  await everywhere('83-forms', async (lang) => {
    await go('#/forms?from=inventory', lang);
    await expect(page.locator('[data-when="any"]')).toBeVisible();
  });
});

test('[C-12 – C-16, C-22, C-24; 84] the opening form, and the closing form field by field', async () => {
  await go('#/forms?from=inventory');
  await page.locator(`[data-open-form="${id(1)}"]`).click();
  await F('lights00').getByRole('checkbox').click();
  await expect(F('lights00').getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await says('.tf', 'At opening: all filled');

  await go(`#/forms/${id(2)}?from=inventory`);
  await F('gas00000').getByRole('checkbox').click();
  await says('[data-field="gas00000"]', 'Take back');
  await F('clean000').locator('[data-option="bad00000"]').click();
  await says('[data-field="clean000"]', tr('en', 'tf.option_note'));
  await page.locator('[name="note.clean000"]').fill('Floor is wet');
  await press('clean000', 'tf.save');
  await says('[data-field="clean000"]', 'Note: Floor is wet');
  await page.locator('[name="low00000"]').fill('Onions, tissue');
  await press('low00000', 'tf.save');
  await says('[data-field="low00000"]', 'Onions, tissue');
  await page.locator('[name="freezer0"]').fill('9');
  await F('freezer0').getByRole('button', { name: tr('en', 'tf.sign') }).click();
  await says('[data-field="freezer0"]', tr('en', 'tf.outside'));
  await press('freezer0', 'tf.save');
  await says('[data-field="freezer0"]', tr('en', 'tf.err.note'));
  expect(events('FormFieldAnswered').map((e) => e['field_id'])).toEqual(['lights00', 'gas00000', 'clean000', 'low00000']);
  await everywhere('84-closing', async (lang) => {
    await go(`#/forms/${id(2)}?from=inventory`, lang);
    await page.locator('[name="freezer0"]').fill('−9');
  });
});

test('[C-17 – C-20; 85, 86] the any-time form: what is empty is said, three are sent, one is put right', async () => {
  await go(`#/forms/${id(3)}?from=inventory`);
  await page.locator('[name="temp0000"]').fill('-18');
  await page.getByRole('button', { name: tr('en', 'tf.send'), exact: true }).click();
  await says('[data-fill]', tr('en', 'tf.empty_one'));
  for (const [which, temp] of [['big00000', '-18'], ['small000', '-20'], ['big00000', '-17']] as const) {
    await F('which000').locator(`[data-option="${which}"]`).click();
    await page.locator('[name="temp0000"]').fill(temp);
    const n = await page.locator('[data-sent]').count();
    await page.getByRole('button', { name: tr('en', 'tf.send'), exact: true }).click();
    await expect(page.locator('[data-sent]')).toHaveCount(n + 1);
    await expect(page.locator('[name="temp0000"]')).toHaveValue('');
  }
  await page.locator('[data-sent]').last().getByRole('button', { name: tr('en', 'tf.put_right') }).click();
  await F('ice00000').getByRole('checkbox').click();
  await page.getByRole('button', { name: tr('en', 'tf.send'), exact: true }).click();
  await expect.poll(async () => plain(await page.locator('[data-sent]').last().innerText())).toMatch(/Changed .*Big · −18 °C · Too much ice inside/);
  expect(events('FormSubmitted')).toHaveLength(4);
  await everywhere('86-any-time', async (lang) => {
    await go(`#/forms/${id(3)}?from=inventory`, lang);
    await expect(page.locator('[data-sent]')).toHaveCount(3);
  });
});

test('[C-26, C-27; 88, 89] Close the day says what is left and never stops; after the close it can still be filled, until Start day', async () => {
  await everywhere('88-close-the-day', async (lang) => {
    await go('#/day-close', lang);
    await expect(page.locator('[data-check-row="forms"]')).toBeVisible();
  });
  // QA P9-32, picture 88: the whole line is amber, not only its mark
  const amber = await page.locator('[data-check-row="forms"]').evaluate((x) => {
    const probe = document.createElement('i');
    probe.style.setProperty('background', 'var(--warn-tint)');
    x.append(probe);
    const got = [getComputedStyle(x).backgroundColor, getComputedStyle(probe).backgroundColor];
    probe.remove();
    return got;
  });
  expect(amber[0]).toBe(amber[1]);
  // QA P9-23: a line of this page that wraps on a phone: two Urdu lines do not stand on each other
  await go('#/day-close', 'ur');
  await expect(page.locator('[data-check-row="forms"]')).toBeVisible();
  await on.sizeTo(page, SIZES.phone);
  const tight = await page.locator('.dk-check').evaluateAll((rows) => rows.flatMap((row) => [...row.querySelectorAll('b, small')].filter((x) => parseFloat(getComputedStyle(x).lineHeight) < 1.9 * parseFloat(getComputedStyle(x).fontSize)).map((x) => x.textContent)));
  expect(tight).toEqual([]);
  await on.sizeTo(page, SIZES.tablet);
  await go('#/day-close');
  await says('[data-check-row="forms"]', 'Closing forms: 2 not filled. You can still fill them after the close. 1 to look at');
  await closeSheetDay(kit);
  await everywhere('89-day-closed', async (lang) => {
    await go('#/day-close', lang);
    await expect(page.locator('[data-forms-card]')).toBeVisible();
  });
  await go('#/day-close');
  await says('[data-forms-card]', 'At closing: 2 left. Fill them before you switch off.');
  await page.locator('[data-forms-card] button').click();
  await page.locator(`[data-open-form="${id(2)}"]`).click();
  await page.locator('[name="freezer0"]').fill('-18');
  await press('freezer0', 'tf.save');
  await says('[data-field="freezer0"]', '−18 °C');
  await page.locator('[name="door0000"]').fill('23:45');
  await press('door0000', 'tf.save');
  await says('.tf', 'At closing: all filled');
  // QA P9-21: while a Save holds the page its buttons take no tap, and it still scrolls
  const takes = await page.evaluate(() => {
    document.body.dataset['held'] = '';
    const of = (x: Element) => getComputedStyle(x).pointerEvents;
    const got = [of(document.querySelector('.tf button')!), of(document.querySelector('main')!)];
    delete document.body.dataset['held'];
    return got;
  });
  expect(takes).toEqual(['none', 'auto']);
  await startDay();
  await press('low00000', 'tf.take_back');
  await expect(page.getByText(tr('en', 'tf.too_late')).first()).toBeVisible();
  expect(events('FormFieldAnswered').at(-1)).toMatchObject({ field_id: 'door0000' });
});
