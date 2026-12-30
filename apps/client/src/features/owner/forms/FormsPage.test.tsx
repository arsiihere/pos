import type { Form, FormField } from '@pos/domain';
import type { FormDayData, FormDaysData } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchOwnerRoute, type OwnerRoute } from '../../../app/router';
import { setLanguage } from '../../../i18n';
import { en } from '../../../i18n/en';
import { ur } from '../../../i18n/ur';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { changedFields } from './model';
import { button, click, fail, fakeApi, flush, mount, ok, setValue, type Mounted } from '../test-api';
import { FormsPage, type FormsRoute } from './FormsPage';

// 17 v0.4 C-2 to C-9, C-30 to C-34, §8.1 (t-1 to t-34, t-66, t-67); the owner app's half of C-T2, C-T3, C-T14. Pictures 78 to 81.
let m: Mounted;
beforeEach(() => {
  sessionStorage.setItem('owner_access_token', 'A1');
  window.location.hash = '#/forms';
  m = mount();
});
afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
  vi.unstubAllGlobals();
});
const phone = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));

const ID = (n: number) => `01K00000000000000000000${String(n).padStart(3, '0')}`;
const tick = (id: string, label: string, required = true): FormField => ({ id, label, required, type: 'tick' });
const temp: FormField = { id: 'temp0000', label: 'Temperature', required: true, type: 'number', unit: '°C', min: -2500, max: -1500 };
const clean: FormField = { id: 'clean000', label: 'Clean?', required: true, type: 'choice', many: false, options: [{ id: 'good0000', label: 'Good' }, { id: 'bad00000', label: 'Bad', needs_note: true }] };
const form = (n: number, name: string, when: Form['when'], fields: FormField[] = [tick('soap0000', 'Soap')], rev = 1): Form => ({ form_id: ID(n), rev, name, when, fields });
const FOUR = [form(1, 'Morning', 'opening', [tick('soap0000', 'Soap'), temp, clean]), form(2, 'Night', 'closing'), form(3, 'Check', 'any'), form(4, 'Doors', 'closing')];

const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[\u2060\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const texts = (selector: string) => [...m.container.querySelectorAll(selector)].map(words);
const routeOf = (path: string) => matchOwnerRoute(path) as FormsRoute;
const input = (name: string, at = 0) => m.container.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)[at];
const chosen: string[] = [];
async function show(path: string, answer: Parameters<typeof fakeApi>[0], branches = ['B1', 'B2']) {
  chosen.length = 0;
  const { api, calls } = fakeApi(answer);
  const at = (to: string) =>
    m.render(
      <BranchNames.Provider value={new Map([['B1', 'One'], ['B2', 'Two']])}>
        <GuardProvider>
          <FormsPage route={routeOf(to)} api={api} branchId="B1" branchIds={branches} onBranch={(b) => void chosen.push(b)} />
        </GuardProvider>
      </BranchNames.Provider>,
    );
  await at(path);
  await flush();
  return { calls, at, puts: () => calls.filter((c) => c.method === 'PUT') };
}
const stored = (forms: Form[], version = 7) => ok({ forms, version });
/** answers a PUT as the cloud does: with what came, one version later */
const cloud = (forms: Form[]) => (c: { method: string; body: unknown }) => (c.method === 'PUT' ? stored((c.body as { forms: Form[] }).forms.map((f) => ({ ...f, rev: 8 })), 8) : stored(forms));

describe('17 v0.4 C-30 the pages', () => {
  it('has five addresses', () => {
    const names = (['/forms', '/forms/new', `/forms/${ID(1)}`, '/forms/days', '/forms/days/D1'] as const).map((p) => (matchOwnerRoute(p) as OwnerRoute).name);
    expect(names).toEqual(['forms', 'form_new', 'form_edit', 'form_days', 'form_day']);
  });
  it('the Urdu is Urdu, and no text names what a restaurant would write itself', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('tfo.')) as (keyof typeof en)[];
    for (const k of keys) {
      expect(ur[k], k).toMatch(/[\u0600-\u06ff]/);
      const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      expect(holes(ur[k]!), k).toEqual(holes(en[k]));
    }
  });
});

describe('17 v0.4 §8.1 "Your forms", picture 78', () => {
  it('no form yet: says so, with New form', async () => {
    const { calls } = await show('/forms', () => stored([], 0));
    expect(calls.map((c) => c.url)).toEqual(['/v1/admin/branches/B1/forms']);
    expect(words(m.container.querySelector('.tfo-card'))).toBe('No forms yet. The staff see nothing until you make one.+ New form');
    expect(m.container.querySelector('.tfo-new')?.getAttribute('href')).toBe('#/forms/new');
  });

  it('under three headings with their number of fields; an arrow moves among the same "when" and saves the whole list', async () => {
    const { puts } = await show('/forms', cloud(FOUR));
    expect(texts('.tfo-card h2')).toEqual(['At opening', 'At closing', 'Any time']);
    expect(texts('.tfo-name')).toEqual(['Morning3 fields', 'Night1 field', 'Doors1 field', 'Check1 field']);
    const arrow = (label: string) => m.container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    expect(['Move up: Morning', 'Move down: Morning', 'Move up: Night', 'Move down: Doors', 'Move down: Check'].map((l) => arrow(l).disabled)).toEqual([true, true, true, true, true]);
    await click(arrow('Move down: Night'));
    await flush();
    const body = puts()[0]!.body as { expected_version: number; forms: Form[] };
    expect([body.expected_version, body.forms.map((f) => f.name)]).toEqual([7, ['Morning', 'Doors', 'Check', 'Night']]);
    expect(texts('.tfo-name')).toEqual(['Morning3 fields', 'Doors1 field', 'Night1 field', 'Check1 field']);
  });

  it('a move that was not saved goes back; changed elsewhere asks to read again', async () => {
    let stale = true;
    await show('/forms', (c) => (c.method === 'PUT' && stale ? fail(409, 'CONFIG_STALE', { entity: 'branch_forms' }) : stored(FOUR)));
    await click(m.container.querySelector<HTMLButtonElement>('[aria-label="Move down: Night"]')!);
    await flush();
    expect(texts('.tfo-name')).toEqual(['Morning3 fields', 'Night1 field', 'Doors1 field', 'Check1 field']);
    expect(words(m.container.querySelector('[data-stale]'))).toContain('Changed elsewhere');
    stale = false;
    await click(button(m.container, 'Reload'));
    expect(m.container.querySelector('[data-stale]')).toBeNull();
  });

  it('20 forms is the most', async () => {
    await show('/forms', () => stored(Array.from({ length: 20 }, (_, i) => form(i, `F${i}`, 'any'))));
    expect(m.container.querySelector('.tfo-new')).toBeNull();
    expect(words(m.container)).toContain('20 forms is the most.');
  });

  it('one branch: its name stands in the bar; several: a select', async () => {
    await show('/forms', () => stored([]), ['B1']);
    expect(texts('.tfo-branch')).toEqual(['One']);
    await show('/forms', () => stored([]));
    expect(m.container.querySelector('select[name="branch"]')).not.toBeNull();
  });
});

describe('17 v0.4 C-2 to C-9 one form, pictures 79 and 80', () => {
  it('a new form: nothing goes out until it has a name and a field; then the whole list goes, and the list is shown', async () => {
    const { puts, at } = await show('/forms/new', cloud(FOUR));
    await click(button(m.container, 'Save'));
    expect(texts('.tfo-wrong')).toEqual(['Write a name.', 'Add at least one field.']);
    setValue(input('name'), '  Before\twe open ');
    await click(m.container.querySelector<HTMLElement>('input[value="any"]')!);
    expect(words(m.container)).toContain('A change counts at once, when the branch is online.');
    await click(button(m.container, '+ Add a field'));
    await click(button(m.container, 'Done'));
    expect(texts('.tfo-wrong')).toEqual(['Write what to ask.']);
    setValue(input('label'), 'Soap filled');
    expect(m.container.querySelector('.tfo-type[aria-pressed="true"]')?.textContent).toBe('Checkbox');
    delete document.body.dataset['held'];
    await click(button(m.container, 'Done'));
    expect(document.body.dataset['held']).toBe(''); // QA P9-21: "Save" may lie under "Done"
    delete document.body.dataset['held'];
    expect(texts('.tfo-name')).toEqual(['Soap filledCheckbox · Required']);
    expect(puts()).toEqual([]);
    await click(button(m.container, 'Save'));
    const { forms } = puts()[0]!.body as { forms: Form[] };
    expect(forms).toHaveLength(5);
    expect(forms[4]).toEqual({ form_id: expect.stringMatching(/^[0-9A-Z]{26}$/), name: 'Before we open', when: 'any', fields: [{ id: expect.stringMatching(/^[0-9a-z]{8}$/), type: 'tick', label: 'Soap filled', required: true }] });
    expect(window.location.hash).toBe('#/forms');
    expect(document.body.dataset['held']).toBe('');
    await at('/forms');
    expect(texts('.pos-banner--ok')).toEqual(['Saved']);
    // QA P9-33: it belongs to that save, not to the next form that is only looked at
    await at(`/forms/${ID(2)}`);
    await at('/forms');
    expect(texts('.pos-banner--ok')).toEqual([]);
  });

  it('[P9-09] a new form while there are 20 already: 20 is the most, and nothing goes out; one that is there can still be saved', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => form(i, `F${i}`, 'any'));
    const { puts } = await show('/forms/new', cloud(twenty));
    setValue(input('name'), 'One more');
    await click(button(m.container, '+ Add a field'));
    setValue(input('label'), 'Soap filled');
    await click(button(m.container, 'Done'));
    await click(button(m.container, 'Save'));
    expect(texts('.tfo-wrong')).toEqual(['20 forms is the most.']);
    expect(puts()).toEqual([]);
    expect(texts('.tfo-name')).toEqual(['Soap filledCheckbox · Required']);
  });

  it('a form that is there: "When" is fixed, the type lines, a field keeps its id through a new label', async () => {
    const { puts } = await show(`/forms/${ID(1)}`, cloud(FOUR));
    expect(m.container.querySelector('h1')?.textContent).toBe('Morning');
    expect(m.container.querySelector<HTMLFieldSetElement>('.tfo-whens')!.disabled).toBe(true);
    expect(words(m.container)).toContain('A change counts from the next day that is started, if the branch was online before that.');
    expect(texts('.tfo-name')).toEqual(['SoapCheckbox · Required', 'TemperatureNumber · −25 to −15 °C · Required', 'Clean?One option · Required']);
    await click(m.container.querySelector<HTMLElement>('[data-field="temp0000"]')!);
    expect([input('unit')!.value, input('min')!.value, input('max')!.value]).toEqual(['°C', '−25', '−15']);
    setValue(input('label'), 'Freezer');
    setValue(input('min'), '-10');
    await click(button(m.container, 'Done'));
    expect(texts('.tfo-wrong')).toEqual(['The lowest is above the highest.']);
    setValue(input('min'), '−۲۰٫۵');
    setValue(input('max'), '1,5');
    await click(button(m.container, 'Done'));
    expect(texts('.tfo-wrong')).toEqual(['Type a number, like 4 or 4.5']);
    setValue(input('max'), '');
    setValue(input('unit'), '');
    await click(button(m.container, 'Done'));
    await click(m.container.querySelector<HTMLElement>('[aria-label="Move up: Freezer"]')!);
    await click(button(m.container, 'Save'));
    const { forms } = puts()[0]!.body as { forms: Form[] };
    expect(forms.map((f) => f.name)).toEqual(['Morning', 'Night', 'Check', 'Doors']);
    expect(forms[0]!.fields.slice(0, 2)).toEqual([{ id: 'temp0000', label: 'Freezer', required: true, type: 'number', min: -2050 }, tick('soap0000', 'Soap')]);
  });

  it('[P9-12] nothing changed: no question on leaving; a changed, an added, a taken out and a moved field are counted, not the whole form', async () => {
    const leave = async () => {
      await click(m.container.querySelector<HTMLElement>('a[href="#/forms"]')!);
      const asked = document.querySelector('.pos-dialog');
      const said = asked === null ? null : words(asked);
      if (asked !== null) await click(button(m.container, 'Keep editing'));
      return said;
    };
    const field = (id: string) => click(m.container.querySelector<HTMLElement>(`[data-field="${id}"]`)!);
    const move = (label: string) => click(m.container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!);
    await show(`/forms/${ID(1)}`, cloud(FOUR));
    for (const id of ['clean000', 'temp0000']) {
      await field(id);
      await click(button(m.container, 'Done'));
    }
    await move('Move down: Soap');
    await move('Move up: Soap');
    expect(await leave()).toBeNull();
    await field('clean000');
    setValue(input('label'), 'Clean now?');
    await click(button(m.container, 'Done'));
    expect(await leave()).toContain('You changed 1 field.');
    expect(changedFields(FOUR[0]!.fields, [...FOUR[0]!.fields].reverse())).toBe(2);
    expect(changedFields(FOUR[0]!.fields, FOUR[0]!.fields.slice(1))).toBe(1);
    expect(changedFields(FOUR[0]!.fields.slice(1), FOUR[0]!.fields)).toBe(1);
  });

  it('[C-5] another type is a new field with a new id; back to the first type it is the same one', async () => {
    const { puts } = await show(`/forms/${ID(1)}`, cloud(FOUR));
    const type = async (name: string) => {
      await click(m.container.querySelector<HTMLElement>('.tfo-row .tfo-name[data-field]:not([data-field="temp0000"]):not([data-field="clean000"])')!);
      for (const n of name.split('>')) await click(button(m.container, n));
      await click(button(m.container, 'Done'));
    };
    await type('Date>Checkbox');
    await type('Short text');
    await click(button(m.container, 'Save'));
    const f = (puts()[0]!.body as { forms: Form[] }).forms[0]!.fields[0]!;
    expect(f).toMatchObject({ type: 'text', label: 'Soap' });
    expect(f.id).not.toBe('soap0000');
    expect(f.id).toMatch(/^[0-9a-z]{8}$/);
  });

  it('[P9-06] an option that is too long says it at itself, the others do not', async () => {
    await show(`/forms/${ID(1)}`, cloud(FOUR));
    await click(m.container.querySelector<HTMLElement>('[data-field="clean000"]')!);
    setValue(input('option', 1), 'x'.repeat(41));
    await click(button(m.container, 'Done'));
    expect(texts('.tfo-wrong')).toEqual(['Use up to 40 letters.']);
    expect([input('option', 0), input('option', 1)].map((x) => x!.getAttribute('aria-invalid'))).toEqual(['false', 'true']);
    expect(input('option', 1)!.closest('.tfo-option')!.textContent).toContain('Use up to 40 letters.');
    setValue(input('option', 1), 'Bad');
    expect(texts('.tfo-wrong')).toEqual([]);
  });
  it('options: at least 2, at most 12, an empty row does not count, "Needs a note", ids stay', async () => {
    const { puts } = await show(`/forms/${ID(1)}`, cloud(FOUR));
    await click(m.container.querySelector<HTMLElement>('[data-field="clean000"]')!);
    expect(input('needs_note', 1)!.checked).toBe(true);
    await click(m.container.querySelector<HTMLElement>('[aria-label="Delete option: Good"]')!);
    await click(button(m.container, '+ Add an option'));
    await click(button(m.container, 'Done'));
    expect(texts('.tfo-wrong')).toEqual(['Write at least 2 options.']);
    for (let i = 0; i < 10; i++) await click(button(m.container, '+ Add an option'));
    expect(words(m.container)).toContain('12 options is the most.');
    setValue(input('option', 1), 'Fair');
    await click(input('needs_note', 1)!);
    await click(button(m.container, 'Done'));
    await click(button(m.container, 'Save'));
    expect((puts()[0]!.body as { forms: Form[] }).forms[0]!.fields[2]).toMatchObject({ id: 'clean000', options: [{ id: 'bad00000', label: 'Bad', needs_note: true }, { label: 'Fair', needs_note: true }] });
  });

  it('a short text says what is not shown; what is too long says how long it may be', async () => {
    await show('/forms/new', cloud([]));
    await click(button(m.container, '+ Add a field'));
    await click(button(m.container, 'Short text'));
    expect(words(m.container)).toContain('Numbers of 7 or more digits are not shown here. For a meter reading use Number.');
    setValue(input('label'), '😀'.repeat(80));
    await click(button(m.container, 'Done'));
    expect(m.container.querySelector('.tfo-sheet')).toBeNull();
    setValue(input('name'), 'n'.repeat(41));
    await click(button(m.container, 'Save'));
    expect(texts('.tfo-wrong')).toEqual(['Use up to 40 letters.']);
  });

  it('[C-6] all forms together too big: said before anything goes out', async () => {
    const big = Array.from({ length: 7 }, (_, i) => form(i + 1, `F${i}`, 'any', Array.from({ length: 30 }, (_x, j) => ({ ...temp, id: `f${i}${String(j).padStart(6, '0')}`, label: '\u0626'.repeat(80) }))));
    const lots = [...big, ...big.map((f, i) => ({ ...f, form_id: ID(i + 100) }))];
    const { puts } = await show(`/forms/${ID(1)}`, cloud(lots));
    await click(button(m.container, 'Save'));
    expect(texts('.tfo-wrong')).toEqual(['All forms together are too big. Delete fields or shorten the words.']);
    expect(puts()).toEqual([]);
  });

  it('30 fields is the most; a field is deleted in its sheet; Cancel changes nothing', async () => {
    await show(`/forms/${ID(1)}`, cloud([form(1, 'Morning', 'opening', Array.from({ length: 30 }, (_, i) => tick(`f${String(i).padStart(7, '0')}`, `L${i}`)))]));
    expect(words(m.container)).toContain('30 fields is the most for one form.');
    await click(m.container.querySelector<HTMLElement>('[data-field="f0000003"]')!);
    setValue(input('label'), 'Other');
    await click(button(m.container, 'Cancel'));
    expect(texts('.tfo-name strong')[3]).toBe('L3');
    await click(m.container.querySelector<HTMLElement>('[data-field="f0000003"]')!);
    await click(button(m.container, 'Delete field'));
    expect(texts('.tfo-name strong').slice(2, 4)).toEqual(['L2', 'L4']);
    expect(texts('.tfo-card h2')).toEqual(['29 fields']);
  });

  it('delete a form: asked first, then the rest goes', async () => {
    const { puts } = await show(`/forms/${ID(2)}`, cloud(FOUR));
    await click(button(m.container, 'Delete form'));
    const dialog = m.container.querySelector('[role="dialog"]')!;
    expect(words(dialog)).toContain('The staff will no longer see it. What was filled stays.');
    await click(button(dialog, 'Delete form'));
    expect((puts()[0]!.body as { forms: Form[] }).forms.map((f) => f.name)).toEqual(['Morning', 'Check', 'Doors']);
  });

  it('changed elsewhere: what was typed stays until Reload; another form changed: it stays after it too', async () => {
    let forms = FOUR;
    let version = 7;
    const { puts } = await show(`/forms/${ID(1)}`, (c) => (c.method === 'PUT' && (c.body as { expected_version: number }).expected_version !== version ? fail(409, 'CONFIG_STALE') : c.method === 'PUT' ? cloud(forms)(c) : stored(forms, version)));
    [forms, version] = [FOUR.map((f) => (f.form_id === ID(2) ? { ...f, name: 'Late', rev: 9 } : f)), 9];
    setValue(input('name'), 'Mine');
    await click(button(m.container, 'Save'));
    expect(input('name')!.value).toBe('Mine');
    expect(button(m.container, 'Save').disabled).toBe(true);
    await click(button(m.container, 'Reload'));
    expect(input('name')!.value).toBe('Mine');
    [forms, version] = [forms.map((f) => (f.form_id === ID(1) ? { ...f, name: 'Theirs', rev: 10 } : f)), 10];
    await click(button(m.container, 'Save'));
    await click(button(m.container, 'Reload'));
    expect(input('name')!.value).toBe('Theirs');
    setValue(input('name'), 'Both');
    await click(button(m.container, 'Save'));
    expect(puts().at(-1)!.body).toMatchObject({ expected_version: 10, forms: [{ name: 'Both' }, { name: 'Late' }, { name: 'Check' }, { name: 'Doors' }] });
  });

  it('leaving with a change asks first; a form that is gone says so', async () => {
    const { at } = await show(`/forms/${ID(1)}`, cloud(FOUR));
    setValue(input('name'), 'Mine');
    await click(m.container.querySelector<HTMLElement>('header a')!);
    expect(words(m.container.querySelector('[role="dialog"]'))).toContain('Mine');
    await at('/forms/GONE');
    expect(m.container.querySelector('.pos-banner--warn')).not.toBeNull();
  });
});

const AT = Date.UTC(2026, 11, 28, 18, 40); // 11:40 PM in the branch
const list = (days: Partial<FormDaysData['days'][number]>[]): FormDaysData => ({
  as_of: AT,
  utc_offset_ms: 18_000_000,
  days: days.map((d, i) => ({ business_day_id: `D${i + 1}`, business_date: `2026-12-${28 - i}`, session_no: null, state: 'closed', forms: 'known', counts: { missing: 0, look: 0, sent: 0 }, shared: true, left_out: 0, ...d })),
});
const night = form(2, 'Night', 'closing', [tick('soap0000', 'Soap'), temp, tick('door0000', 'Door'), { ...clean, required: false }, { id: 'text0000', label: 'Low?', required: false, type: 'text' }, { id: 'date0000', label: 'Next', required: false, type: 'date' }]);
const check = form(3, 'Check', 'any', [{ ...clean }, { ...temp, required: false }, tick('ice00000', 'Ice', false), { id: 'time0000', label: 'At', required: false, type: 'time' }], 4);
const DAY: FormDayData = {
  business_day_id: 'D1', business_date: '2026-12-28', session_no: null, state: 'closed', as_of: AT, utc_offset_ms: 18_000_000,
  can_fill: { opening: false, closing: false },
  names: { S1: 'Hamza', S2: 'Sana' },
  forms: {
    counts: { missing: 1, look: 1, sent: 2 },
    forms: [night, check],
    answers: [
      { form_id: ID(2), field_id: 'soap0000', value: { type: 'tick' }, note: 'Two left', staff_id: 'S1', at: AT, changed: { staff_id: 'S2', at: AT + 3_600_000 } },
      { form_id: ID(2), field_id: 'temp0000', value: { type: 'number', n: -900 }, note: 'Call', cut: true, staff_id: 'S1', at: AT },
      { form_id: ID(2), field_id: 'door0000', staff_id: 'S1', at: AT, changed: { staff_id: 'S2', at: AT } },
      { form_id: ID(2), field_id: 'text0000', cut: true, staff_id: null, at: AT },
    ],
    sent: [
      { submission_id: 'X1', form_id: ID(3), rev: 4, staff_id: 'S1', at: AT, answers: [{ field_id: 'clean000', value: { type: 'choice', ids: ['bad00000'] }, note: 'Cleaned' }, { field_id: 'temp0000', value: { type: 'number', n: 450 } }, { field_id: 'ice00000', value: { type: 'tick' } }, { field_id: 'time0000', value: { type: 'time', time: '14:05' } }] },
      { submission_id: 'X2', form_id: ID(3), rev: 4, staff_id: 'S2', at: AT, changed: { staff_id: 'S1', at: AT }, answers: [{ field_id: 'clean000', value: { type: 'choice', ids: ['good0000'] } }] },
      { submission_id: 'X3', form_id: ID(3), rev: 4, staff_id: 'S2', at: AT, changed: { staff_id: 'S2', at: AT }, answers: null },
    ],
  },
};

describe('17 v0.4 C-31 to C-34 "Last 14 days", picture 81', () => {
  it('[QA P9-20] a tablet upright has no room for two columns: the list alone, and a day on a page of its own', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: Number(/max-width: (\d+)px/.exec(query)?.[1]) >= 800, addEventListener() {}, removeEventListener() {} }));
    const { calls } = await show('/forms/days', (c) => (c.url.includes('form-days/') ? ok(DAY) : ok(days)));
    expect([m.container.querySelector('[data-open-day]'), calls.some((x) => x.url.includes('form-days/'))]).toEqual([null, false]);
    await show('/forms/days/D1', (c) => (c.url.includes('form-days/') ? ok(DAY) : ok(days)));
    expect([m.container.querySelectorAll('[data-day]').length, m.container.querySelector('[data-open-day]') !== null]).toEqual([0, true]);
  });
  const days = list([{ counts: { missing: 8, look: 0, sent: 1 }, state: 'open' }, { counts: { missing: 1, look: 1, sent: 3 }, session_no: 2 }, { counts: { missing: 0, look: 2, sent: 0 } }, { shared: false, counts: { missing: 0, look: 0, sent: 2 }, left_out: 1 }, { forms: 'none', counts: null }, { forms: 'unknown', counts: null }]);

  it('each day with its counts; "All filled" only when there was something to fill; a day without anything does not open', async () => {
    phone();
    const { calls } = await show('/forms/days', () => ok(days));
    expect(calls.map((c) => c.url)).toEqual(['/v1/admin/form-days?branch_id=B1']);
    expect(texts('[data-day]')).toEqual([
      'Monday 28 Dec8 not filledSent once',
      'Sunday 27 Dec (2)1 not filled1 to look atSent 3 times',
      'Saturday 26 Dec✓ All filled2 to look at',
      'Friday 25 DecSent 2 timesSome forms cannot be shown.',
      'Thursday 24 DecNo form was used this day.',
      'Wednesday 23 DecNot known: the branch did not send the forms of this day.',
    ]);
    expect([...m.container.querySelectorAll('[data-day] a')].map((a) => a.getAttribute('href'))).toEqual(['D1', 'D2', 'D3', 'D4'].map((d) => `#/forms/days/${d}`));
  });

  it('[P9-11] another branch while a day is open: the day of before is let go, so the newest day of that branch opens', async () => {
    window.location.hash = '#/forms/days/D3';
    await show('/forms/days/D3', (c) => (c.url.includes('form-days/') ? ok(DAY) : ok(days)));
    setValue(m.container.querySelector<HTMLSelectElement>('select[name="branch"]')!, 'B2');
    expect(chosen).toEqual(['B2']);
    expect(window.location.hash).toBe('#/forms/days');
  });

  it('when the branch last reported, with the date when that was not today; no day yet', async () => {
    phone();
    await show('/forms/days', () => ok(list([])));
    expect(words(m.container.querySelector('.tfo-card'))).toMatch(/^As the branch last reported, (28 Dec, )?11:40 PMNo day has come from this branch yet\.$/);
  });

  it('wide: the newest day that has something stands open beside the list; a refused read says so', async () => {
    const { calls, at } = await show('/forms/days', (c) => (c.url.includes('form-days/') ? ok(DAY) : ok(days)));
    expect(calls.map((c) => c.url)).toEqual(['/v1/admin/form-days?branch_id=B1', '/v1/admin/form-days/D1?branch_id=B1']);
    expect(words(m.container.querySelector('.is-open strong'))).toBe('Monday 28 Dec');
    expect(words(m.container.querySelector('[data-open-day] h2'))).toBe('Monday 28 Dec');
    window.location.hash = '#/forms/days/D3';
    await at('/forms/days/D3');
    expect(calls.at(-1)!.url).toBe('/v1/admin/form-days/D3?branch_id=B1');
    expect(words(m.container.querySelector('.is-open strong'))).toBe('Saturday 26 Dec');
    await show('/forms/days', () => fail(403, 'PERMISSION_DENIED'));
    expect(m.container.querySelector('.pos-banner--danger')).not.toBeNull();
  });

  const open = async (day: FormDayData) => {
    phone();
    await show('/forms/days/D1', (c) => (c.url.includes('form-days/') ? ok(day) : ok(days)));
  };
  it('one day: missing first and amber, the others in the owner’s order, "to look at" with its limits, note, name and time', async () => {
    await open(DAY);
    expect(m.container.querySelector('h1')?.textContent?.replace(/[\u2068\u2069]/g, '').replace(/\s/g, ' ')).toBe('Monday 28 Dec');
    expect(texts('.tfo-head')).toEqual(['At closingNight', 'Any timeCheckSent 2 times']);
    expect(texts('[data-answer]')).toEqual([
      'DoorNot filledRequiredTaken back · Sana · 11:40 PM',
      'Soap✓“Two left”Hamza · 11:40 PMChanged · Sana · 29 Dec, 12:40 AM',
      'Temperature−9 °C“Call”A long number is not shown.−25 to −15 °C · Hamza · 11:40 PM',
      'Clean?Not filled',
      'Low?Not shown: it held only a long number.11:40 PM',
      'NextNot filled',
    ]);
    expect([...m.container.querySelectorAll('.tfo-value.tfo-warn')].map(words)).toEqual(['Not filled', '−9 °C']);
  });
  it('what was sent: by time, a tick with its name, changed and taken back, amber with the note', async () => {
    await open(DAY);
    expect(texts('[data-sent]')).toEqual(['Hamza · 11:40 PMBad “Cleaned” · 4.5 °C (−25 to −15 °C) · Ice ✓ · 2:05 PM', 'Sana · 11:40 PMChanged · Hamza · 11:40 PMGood', 'Sana · 11:40 PMTaken back · Sana · 11:40 PM']);
    expect([...m.container.querySelectorAll('[data-sent] .tfo-warn')].map(words)).toEqual(['Bad', '4.5 °C']);
  });
  it('still to fill reads "Not filled yet"; older ones left out and forms that could not be read are said', async () => {
    await open({ ...DAY, can_fill: { opening: true, closing: true }, forms: { ...DAY.forms!, more: 12, left_out: 1 } });
    expect(texts('.tfo-value').filter((x) => x.startsWith('Not'))).toEqual(['Not filled yet', 'Not filled yet', 'Not filled yet']);
    expect(words(m.container)).toContain('12 earlier ones are not shown here.');
    expect(words(m.container)).toContain('Some forms cannot be shown.');
    expect(texts('.tfo-head')[1]).toBe('Any timeCheck');
  });
  it('no form that day, and not known, are two things', async () => {
    await open({ ...DAY, forms: null });
    expect(words(m.container.querySelector('[data-open-day]'))).toBe('No form was used this day.');
    const unknown: FormDayData = { ...DAY };
    delete unknown.forms;
    await show('/forms/days/D2', (c) => (c.url.includes('form-days/') ? ok(unknown) : ok(days)));
    expect(words(m.container.querySelector('[data-open-day]'))).toBe('Not known: the branch did not send the forms of this day.');
  });
  it('in Urdu', async () => {
    setLanguage('ur');
    await open(DAY);
    expect(texts('.tfo-chip')).toEqual(['1 باقی', '1 جواب دیکھ لیں', '2 بار بھیجا']);
    expect(texts('[data-answer]')[2]).toContain('−25 سے −15 °C تک · Hamza · 11:40 PM');
  });
});
