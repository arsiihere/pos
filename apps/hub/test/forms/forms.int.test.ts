// 17 v0.4 §4, §5, §10 (C-T1, C-T4 – C-T9, C-T12, C-T13): the day's copy, the two commands and the two reads through the
// real hub. Names are invented.
import type { Form, FormAnswer, FormValue } from '@pos/domain';
import { FormSubmissionsResponse, FormsResponse, type AnyFormWire, type FormsData, type SharedFormWire } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { formsForDay } from '../../src/forms/settings';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, signIn, STAFF, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { withoutInventoryScreen } from '../inventory/fixtures/sheet';
import { sessionId, startOwnerHub } from '../owner-view/fixtures';

const id = (n: number): string => `01KDP0000000000000000000${String(n).padStart(2, '0')}`;
const part = (n: number): string => `part000${n}`;
const [TICK, NUM, TEXT, ONE, GOOD, BAD] = [1, 2, 3, 4, 5, 6].map(part) as [string, string, string, string, string, string];
const fields = (required = true): Form['fields'] => [
  { id: TICK, type: 'tick', label: 'Gas is off', required },
  { id: NUM, type: 'number', label: 'Freezer', unit: '°C', min: -2500, max: -1500, required },
  { id: TEXT, type: 'text', label: 'Anything broken?', required: false },
  { id: ONE, type: 'choice', many: false, label: 'Kitchen', required: false, options: [{ id: GOOD, label: 'Clean' }, { id: BAD, label: 'Dirty', needs_note: true }] },
];
const form = (n: number, when: Form['when'], more: Partial<Form> = {}): Form => ({ form_id: id(n), rev: 1, name: `Form ${n}`, when, fields: fields(), ...more });
const [OPENING, CLOSING, ANY] = [form(1, 'opening'), form(2, 'closing'), form(3, 'any')];

let hub: TestHub;
// each signs in once: a test hub's device tokens repeat after a few pairings
let me: Who;
let other: Who;
let nobody: Who;
let n = 0;
const db = () => hub.deps.db;
function useForms(forms: unknown): void {
  const entry = currentConfigEntry()!;
  const config = { ...entry.config, forms } as never;
  swapBranchConfig({ ...entry, config });
}
const theDay = async (route: string, type: string): Promise<void> => {
  const r = await post(hub, me, route, type, {}, `day-${(n += 1)}`);
  if (r.status !== 200) throw new Error(JSON.stringify(r.error));
};
const closeDay = () => theDay('close-business-day', 'CloseBusinessDay');
const openDay = () => theDay('open-business-day', 'OpenBusinessDay');
const restart = async (): Promise<string> => {
  await closeDay();
  await openDay();
  return sessionId(hub);
};
beforeEach(async () => {
  hub = await startOwnerHub();
  useForms([OPENING, CLOSING, ANY]);
  me = signIn(hub, STAFF.manager);
  other = signIn(hub, 'S_OWNER');
  nobody = signIn(hub, STAFF.cashier);
  withoutInventoryScreen(hub, nobody.deviceId);
  await restart();
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub.close();
});

const send = (route: string, type: string, payload: unknown, who: Who = me, command = `f-${(n += 1)}`): Promise<Reply> => {
  hub.clock.advance(1_000);
  return post(hub, who, route, type, payload as never, command);
};
const get = async (path: string, who: Who = me): Promise<{ status: number; body: { data: never; error?: { code: string } } }> => {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/${path}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  return { status: res.statusCode, body: res.json() as never };
};
const read = async (who?: Who): Promise<FormsData | null> => FormsResponse.parse((await get('forms', who)).body).data;
const shared = async (f: Form = CLOSING): Promise<SharedFormWire> => (await read())!.forms.find((x) => x.form.form_id === f.form_id) as SharedFormWire;
const anyForm = async (f: Form = ANY): Promise<AnyFormWire | undefined> => (await read())!.forms.find((x) => x.form.form_id === f.form_id) as AnyFormWire | undefined;
const sent = async (form_id = ANY.form_id) => FormSubmissionsResponse.parse((await get(`form-submissions?form_id=${form_id}`)).body).data!.submissions;
const events = (type = '%'): Array<Record<string, unknown>> =>
  (db().prepare(`SELECT payload FROM events WHERE stream_type = 'audit' AND event_type IN ('DayFormsTaken', 'FormFieldAnswered', 'FormSubmitted') AND event_type LIKE ? ORDER BY seq`).pluck().all(type) as string[]).map((p) => JSON.parse(p) as Record<string, unknown>);

const tick: FormValue = { type: 'tick' };
const num = (x: number): FormValue => ({ type: 'number', n: x });
const text = (t: string): FormValue => ({ type: 'text', text: t });
const pick = (...ids: string[]): FormValue => ({ type: 'choice', ids });
const answer = (field_id: string, value: FormValue | null, more: Record<string, unknown> = {}, who?: Who, command?: string) =>
  send('answer-form-field', 'AnswerFormField', { business_day_id: sessionId(hub), form_id: CLOSING.form_id, field_id, value, ...more }, who, command);
const FULL: FormAnswer[] = [{ field_id: TICK, value: tick }, { field_id: NUM, value: num(-1800) }];
const submit = (submission: number, seen: number, answers: FormAnswer[] | null = FULL, more: Record<string, unknown> = {}, who?: Who, command?: string) =>
  send('submit-form', 'SubmitForm', { business_day_id: sessionId(hub), submission_id: id(submission), form_id: ANY.form_id, rev: 1, seen, answers, ...more }, who, command);
const changed = async (r: Promise<Reply>): Promise<boolean> => {
  const got = await r;
  expect(got.status, JSON.stringify(got.error)).toBe(200);
  return (got.result as { changed: boolean }).changed;
};
const refused = async (r: Promise<Reply>): Promise<{ code: string; details?: { issues?: Array<{ path: string; message: string }> } & Record<string, unknown> }> => {
  const got = await r;
  expect(got.status).not.toBe(200);
  return got.error as never;
};
const why = async (r: Promise<Reply>) => (await refused(r)).details?.issues?.[0];

describe('[C-T1, C-T4 – C-T6] the copy of the day', () => {
  it('Start day keeps the opening and closing forms, in the order of the settings, and never an any-time form', async () => {
    expect(events('DayFormsTaken')).toEqual([{ business_day_id: sessionId(hub), forms: [OPENING, CLOSING] }]);
    expect(await read()).toMatchObject({ session_no: 2, state: 'open', left_out: 0, forms: [{ kind: 'shared', can_fill: true, missing: 2, look: 0, answers: [] }, { kind: 'shared' }, { kind: 'any', can_fill: true, sent: 0, last: null }] });
  });

  it('edited, reordered and deleted during a day: the tablets keep the old words; the next day has the new ones', async () => {
    await changed(answer(TICK, tick));
    useForms([{ ...CLOSING, rev: 2, name: 'Night', fields: [fields()[1]!] }]);
    expect((await read())!.forms.map((f) => f.form.name)).toEqual(['Form 1', 'Form 2']);
    expect((await shared()).answers).toHaveLength(1);
    await restart();
    expect(await read()).toMatchObject({ forms: [{ form: { name: 'Night' }, missing: 1, answers: [] }] });
  });

  it('no form in the settings: no event and nothing to show; only any-time forms: no event either', async () => {
    const before = events().length;
    for (const forms of [undefined, null, [], [ANY]]) {
      useForms(forms);
      await restart();
    }
    expect(events()).toHaveLength(before);
    expect((await read())!.forms.map((f) => f.kind)).toEqual(['any']);
    useForms([]);
    expect(await read()).toMatchObject({ left_out: 0, forms: [] });
  });

  it('[C-10] one broken form and one of an unknown kind: the others work, the day starts, and both reads say how many', async () => {
    useForms([{ ...OPENING, fields: [] }, CLOSING, { ...form(4, 'closing'), when: 'monthly' }, { ...ANY, rev: 0 }]);
    await restart();
    expect(events('DayFormsTaken').at(-1)).toMatchObject({ forms: [CLOSING], left_out: 2 });
    expect(await read()).toMatchObject({ left_out: 3, forms: [{ form: { form_id: CLOSING.form_id } }] });
    useForms('nonsense');
    await restart();
    expect(events('DayFormsTaken').at(-1)).toMatchObject({ forms: [], left_out: 1 });
  });

  it('[C-10] the copy that throws, or that does not fit its event: written as left out, one log line without a label', () => {
    const warn = vi.fn();
    const day = '01KDP0000000000000000000ZZ';
    const all = [OPENING, CLOSING];
    expect(formsForDay(all, day, { warn } as never, () => { throw new Error('Gas is off'); })).toEqual({ business_day_id: day, forms: [], left_out: 2 });
    expect(formsForDay(all, day, { warn } as never, () => ({ forms: [{ ...OPENING, name: 7 } as never], broken: [] }))).toEqual({ business_day_id: day, forms: [], left_out: 2 });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Gas|Form 1/);
    expect(formsForDay([ANY], day, { warn } as never)).toBeNull();
  });

  it('the settings a tablet or a kitchen screen gets have no forms in them', async () => {
    const got = await get('branch-config');
    const { snapshot } = got.body.data as { snapshot: Record<string, unknown> };
    expect(snapshot).not.toHaveProperty('forms');
    expect(snapshot).toHaveProperty('items');
    expect(currentConfigEntry()!.config).toHaveProperty('forms');
  });
});

describe('[C-T7, C-T9] one field of a shared form', () => {
  it('a tick by two people is one event with the first name; a new value takes the name of the one who wrote it', async () => {
    expect(await changed(answer(TICK, tick))).toBe(true);
    const first = (await shared()).answers[0]!;
    expect(await changed(answer(TICK, tick, {}, other))).toBe(false);
    expect((await shared()).answers).toEqual([first]);
    await changed(answer(NUM, num(-2000)));
    await changed(answer(NUM, num(-1900), {}, other));
    expect(events('FormFieldAnswered')).toHaveLength(3);
    const got = await shared();
    expect(got).toMatchObject({ missing: 0, look: 0 });
    expect(got.answers[1]).toMatchObject({ value: num(-1900), changed: null });
    expect(got.answers[1]!.name).not.toBe(first.name);
  });

  it('a double tap and the same command again write one event', async () => {
    await changed(answer(TICK, tick, {}, me, 'same'));
    expect(await changed(answer(TICK, tick, {}, me, 'same'))).toBe(true);
    expect(await changed(answer(TICK, tick, {}, me, 'other'))).toBe(false);
    expect(events('FormFieldAnswered')).toHaveLength(1);
  });

  it('[C-22, C-23] outside the limits and a marked option need a note; a wrong value is refused by its field', async () => {
    expect(await why(answer(NUM, num(-900)))).toEqual({ path: 'note', message: 'needed' });
    expect(await why(answer(ONE, pick(BAD)))).toEqual({ path: 'note', message: 'needed' });
    expect(await why(answer(NUM, tick))).toMatchObject({ path: 'value' });
    expect(await why(answer(ONE, pick(GOOD, BAD), { note: 'x' }))).toMatchObject({ path: 'value' });
    expect(await why(answer(TEXT, text('fryer'), { note: 'x' }))).toMatchObject({ path: 'note' });
    expect(await why(answer('part0009', tick))).toMatchObject({ path: 'field_id' });
    expect(events('FormFieldAnswered')).toHaveLength(0);
    await changed(answer(NUM, num(-900), { note: '  door was open ' }));
    expect(await shared()).toMatchObject({ look: 1, answers: [{ note: 'door was open' }] });
  });

  it('[C-22] a note added by another person: the first name and time stay, "changed" names the other', async () => {
    await changed(answer(TICK, tick));
    const first = (await shared()).answers[0]!;
    await changed(answer(TICK, tick, { note: 'checked twice' }, other));
    const now = (await shared()).answers[0]!;
    expect(now).toMatchObject({ name: first.name, at: first.at, note: 'checked twice' });
    expect(now.changed!.name).not.toBe(first.name);
    await changed(answer(TICK, tick));
    expect((await shared()).answers[0]!.note).toBeNull();
  });

  it('[C-16] taken back: only what the page showed; the first writer stays readable', async () => {
    expect(await changed(answer(NUM, null))).toBe(false);
    await changed(answer(NUM, num(-2000)));
    const four = (await shared()).answers[0]!;
    await changed(answer(NUM, num(-1900), {}, other));
    expect(await refused(answer(NUM, null, { seen_at: four.at }))).toMatchObject({ code: 'CONFIG_STALE' });
    expect(await refused(answer(NUM, null))).toMatchObject({ code: 'CONFIG_STALE' });
    const five = (await shared()).answers[0]!;
    await changed(answer(NUM, null, { seen_at: five.at }));
    expect(await shared()).toMatchObject({ missing: 2, answers: [{ value: null, name: five.name, at: five.at }] });
    expect(await changed(answer(NUM, null, { seen_at: 1 }))).toBe(false);
  });

  it('[C-12 – C-14] after the close: closing yes, opening no; after the next Start day: nothing', async () => {
    const old = sessionId(hub);
    await closeDay();
    await changed(answer(TICK, tick));
    expect(await refused(answer(TICK, tick, { form_id: OPENING.form_id }))).toMatchObject({ code: 'BUSINESS_DAY_NOT_OPEN' });
    expect(await read()).toMatchObject({ state: 'closed', forms: [{ can_fill: false }, { can_fill: true, missing: 1 }, { can_fill: true }] });
    await openDay();
    expect(await refused(answer(TICK, tick, { business_day_id: old }))).toMatchObject({ code: 'BUSINESS_DAY_NOT_OPEN' });
    expect((await shared()).answers).toEqual([]);
  });

  it('an any-time form is not answered field by field', async () => {
    expect(await why(answer(TICK, tick, { form_id: ANY.form_id }))).toMatchObject({ path: 'form_id' });
  });
});

describe('[C-T5, C-T8] a whole any-time form', () => {
  it('three in a day, each its own; the form is copied to the day once', async () => {
    for (const s of [10, 11, 12]) await changed(submit(s, 0));
    expect(events('DayFormsTaken').slice(1)).toEqual([{ business_day_id: sessionId(hub), forms: [ANY] }]);
    expect(await anyForm()).toMatchObject({ sent: 3 });
    expect((await sent()).map((s) => [s.submission_id, s.versions])).toEqual([[id(12), 1], [id(11), 1], [id(10), 1]]);
  });

  it('a required field missing, nothing in it, a field twice, an unknown one, a value that does not fit', async () => {
    expect(await why(submit(10, 0, [FULL[0]!]))).toEqual({ path: `answers.${NUM}`, message: 'required' });
    useForms([{ ...ANY, fields: fields(false) }]);
    expect(await why(submit(10, 0, []))).toMatchObject({ path: 'answers' });
    expect(await why(submit(10, 0, [FULL[0]!, FULL[0]!]))).toMatchObject({ path: `answers.${TICK}`, message: 'twice' });
    expect(await why(submit(10, 0, [{ field_id: 'part0009', value: tick }]))).toMatchObject({ path: 'answers.part0009' });
    expect(await why(submit(10, 0, [{ field_id: NUM, value: num(0) }]))).toEqual({ path: `answers.${NUM}`, message: 'note' });
    expect(events('FormSubmitted')).toHaveLength(0);
  });

  it('[C-19] sent, the answer lost, put right by another, the first one sent again: the correction stays', async () => {
    await changed(submit(10, 0));
    expect(await changed(submit(10, 0))).toBe(false);
    const right = [FULL[0]!, { field_id: NUM, value: num(-2000) }];
    await changed(submit(10, 1, right, {}, other));
    expect(await refused(submit(10, 0))).toMatchObject({ code: 'CONFIG_STALE' });
    expect(await refused(submit(10, 1, [FULL[0]!, { field_id: NUM, value: num(-2100) }]))).toMatchObject({ code: 'CONFIG_STALE' });
    const [s] = await sent();
    expect(s).toMatchObject({ versions: 2, answers: right });
    expect(s!.changed!.name).not.toBe(s!.name);
  });

  it('[C-20] taken back, also with required fields; the same again is no change; sent again from a lost answer stays back', async () => {
    expect(await changed(submit(10, 0, null))).toBe(false);
    await changed(submit(10, 0));
    await changed(submit(10, 1, null));
    expect(await changed(submit(10, 1, null))).toBe(false);
    expect(await refused(submit(10, 0))).toMatchObject({ code: 'CONFIG_STALE' });
    expect(await anyForm()).toMatchObject({ sent: 0, last: null });
    expect(await sent()).toMatchObject([{ versions: 2, answers: null }]);
  });

  it('[C-9] changed between opening the page and Send: refused, sent again with the new one; each keeps its own words', async () => {
    await changed(submit(10, 0));
    useForms([OPENING, CLOSING, { ...ANY, rev: 2, name: 'New words' }]);
    expect(await refused(submit(11, 0))).toMatchObject({ code: 'CONFIG_STALE', details: { gone: false } });
    await changed(submit(11, 0, FULL, { rev: 2 }));
    expect(await why(submit(10, 1, null, { rev: 2 }))).toMatchObject({ path: 'rev' });
    expect((await sent()).map((s) => s.form.name)).toEqual(['New words', 'Form 3']);
  });

  it('[C-9] deleted: nothing new, but what was sent can be read and put right', async () => {
    await changed(submit(10, 0));
    useForms([]);
    expect(await refused(submit(11, 0))).toMatchObject({ code: 'CONFIG_STALE', details: { gone: true } });
    expect(await anyForm()).toMatchObject({ can_fill: false, sent: 1 });
    await changed(submit(10, 1, null));
    expect(await anyForm()).toMatchObject({ can_fill: false, sent: 0 });
  });

  it('[C-8] on a day started without any form, and after its close', async () => {
    useForms([]);
    await restart();
    useForms([ANY]);
    await changed(submit(10, 0));
    await closeDay();
    await changed(submit(11, 0));
    expect(await sent()).toHaveLength(2);
  });

  it('[C-24a] written, the answer lost, the next day started, sent again: one, on the old day; not written: refused', async () => {
    await changed(submit(10, 0));
    const old = { business_day_id: sessionId(hub) };
    await restart();
    expect(await changed(submit(10, 0, FULL, old))).toBe(false);
    expect(await refused(submit(10, 0, [FULL[0]!, { field_id: NUM, value: num(-2000) }], old))).toMatchObject({ code: 'BUSINESS_DAY_NOT_OPEN', details: { submission_known: true } });
    expect(await refused(submit(11, 0, FULL, old))).toMatchObject({ code: 'BUSINESS_DAY_NOT_OPEN', details: { submission_known: false } });
    expect(events('FormSubmitted')).toHaveLength(1);
    expect(await sent()).toEqual([]);
  });

  it('[C-21] the 20th version is taken, the 21st not; the 200th submission is taken, the 201st not', async () => {
    const v = (i: number): FormAnswer[] => [FULL[0]!, { field_id: NUM, value: num(-1600 - i) }];
    for (let i = 0; i < 20; i += 1) await changed(submit(10, i, v(i)));
    expect(await why(submit(10, 20, v(20)))).toMatchObject({ message: 'too_many_versions' });
    for (let i = 1; i < 200; i += 1) await changed(submit(10, 0, FULL, { submission_id: `01KDQ000000000000000000${String(i).padStart(3, '0')}` }));
    expect(await why(submit(11, 0))).toMatchObject({ message: 'day_full' });
    expect(await why(submit(10, 20, v(20)))).toMatchObject({ message: 'too_many_versions' });
    expect(await changed(submit(10, 20, v(19)))).toBe(false);
  });

  it('a page that has seen versions of a submission nobody sent is refused', async () => {
    expect(await why(submit(10, 2))).toMatchObject({ path: 'seen' });
  });
});

describe('[C-T12, C-T13] who, how many statements, what is kept', () => {
  it('no right: 403 for both commands and both reads', async () => {
    for (const p of ['forms', `form-submissions?form_id=${ANY.form_id}`]) expect(await get(p, nobody)).toMatchObject({ status: 403, body: { error: { code: 'PERMISSION_DENIED' } } });
    expect(await refused(answer(TICK, tick, {}, nobody))).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(await refused(submit(10, 0, FULL, {}, nobody))).toMatchObject({ code: 'PERMISSION_DENIED' });
  });

  it('the reads take 3 statements, however much there is', async () => {
    const counted = statementCounter(hub.deps.readDb);
    const cost = async (path: string): Promise<number> => {
      const before = counted.count;
      await get(path);
      return counted.count - before;
    };
    const few = [await cost('forms'), await cost(`form-submissions?form_id=${ANY.form_id}`)];
    for (let i = 10; i < 20; i += 1) await changed(submit(i, 0));
    await changed(answer(TICK, tick));
    expect([await cost('forms'), await cost(`form-submissions?form_id=${ANY.form_id}`)]).toEqual(few);
    expect(few).toEqual([3, 3]);
  });

  it('the stored answer of a command holds no text a person wrote, and the engine does not see the forms', async () => {
    const before = JSON.stringify(hub.deps.state.get());
    await changed(answer(TEXT, text('secret words')));
    await changed(submit(10, 0, [...FULL, { field_id: TEXT, value: text('secret words') }]));
    await refused(answer(NUM, num(-900), { note: 'secret words'.repeat(40) }));
    const tables = db().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('events') AND name NOT LIKE 'sqlite_%'").pluck().all() as string[];
    const holds = tables.filter((t) => JSON.stringify(db().prepare(`SELECT * FROM "${t}"`).all()).includes('secret words'));
    expect(holds).toEqual([]);
    const { business_day, stock } = hub.deps.state.get();
    expect({ business_day, stock }).toEqual(((s: { business_day: unknown; stock: unknown }) => ({ business_day: s.business_day, stock: s.stock }))(JSON.parse(before) as never));
  });
});
