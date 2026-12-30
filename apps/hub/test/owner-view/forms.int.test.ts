// 17 v0.4 C-33, C-34, §3 Sizes, §6; tests C-T13, C-T14, C-T14a (the hub's half): the day's forms in the owner document.
import { FORM_SUBMISSIONS_MAX, foldOwnerDay, type Form, type OwnerDayFormsPart } from '@pos/domain';
import { DayFormsTaken, draftOf, FormFieldAnswered, FormSubmitted, OWNER_DAY_FORMS_BYTES_MAX, OwnerDayFormsSchema, OwnerDaySchemaV1, utf8Bytes, type EventDraft } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { dayForms, fitted } from '../../src/owner-view/forms';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { ownerWorker } from '../../src/owner-view/worker';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { STAFF } from '../billing/fixtures';
import { openSession, pairDevice, type TestHub } from '../helpers/test-hub';
import { closeDay, openShift, sale, sessionId, startOwnerHub } from './fixtures';

const part = (n: number): string => `part000${n}`;
const id = (n: number): string => `01KDP0000000000000000000${String(n).padStart(2, '0')}`;
const CLOSING: Form = {
  form_id: id(1),
  rev: 1,
  name: 'Closing',
  when: 'closing',
  fields: [
    { id: part(1), type: 'tick', label: 'Gas is off', required: true },
    { id: part(2), type: 'number', label: 'Freezer', unit: '°C', max: -1500, required: true },
    { id: part(3), type: 'text', label: 'Anything broken?', required: false },
  ],
};
const ANY: Form = { ...CLOSING, form_id: id(2), name: 'Fridge check', when: 'any' };

let hub: TestHub;
const warn = vi.fn();
beforeEach(async () => {
  warn.mockClear();
  hub = await startOwnerHub();
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub.close();
});
const db = () => hub.deps.db;
const day = () => sessionId(hub);
const write = (draft: Omit<EventDraft, 'occurred_at' | 'device_id'>): void => {
  hub.deps.writer.run((tx) => tx.append([{ ...draft, occurred_at: hub.clock.branchNow(), device_id: 'hub' }]));
};
const of = (actor_id: string) => ({ stream_type: 'audit', stream_id: day(), actor_id, occurred_at: 0, device_id: 'hub' }) as const;
const take = (forms: Form[], left_out?: number) => write(draftOf(DayFormsTaken, { ...of(STAFF.manager), payload: { business_day_id: day(), forms, ...(left_out === undefined ? {} : { left_out }) } }));
const fill = (field: number, value: unknown, note?: string, who: string = STAFF.manager) =>
  write(draftOf(FormFieldAnswered, { ...of(who), payload: { business_day_id: day(), form_id: CLOSING.form_id, field_id: part(field), value, ...(note === undefined ? {} : { note }) } as never }));
const submit = (n: number, answers: unknown, submission_id = id(n), who: string = STAFF.manager) =>
  write(draftOf(FormSubmitted, { ...of(who), payload: { business_day_id: day(), submission_id, form_id: ANY.form_id, rev: 1, answers } as never }));
const read = () => dayForms(db(), day(), { warn } as never);
const text = (t: string) => ({ type: 'text', text: t });

describe('[C-T14] the forms of the day in the document', () => {
  it('no copy and nothing sent: null; a copy: the words of the day, who and when, what is missing and to look at', () => {
    expect(read()).toBeNull();
    take([CLOSING], 1);
    fill(1, { type: 'tick' });
    fill(2, { type: 'number', n: -900 }, 'door was open', STAFF.cashier);
    expect(read()).toMatchObject({
      counts: { missing: 0, look: 1, sent: 0 },
      forms: [CLOSING],
      left_out: 1,
      answers: [{ field_id: part(1), value: { type: 'tick' }, staff_id: STAFF.manager }, { field_id: part(2), note: 'door was open', staff_id: STAFF.cashier }],
      sent: [],
    });
    fill(1, null, undefined, STAFF.cashier);
    const back = read()!.answers[0]!;
    expect(back).toMatchObject({ staff_id: STAFF.manager, changed: { staff_id: STAFF.cashier } });
    expect(back).not.toHaveProperty('value');
    expect(read()!.counts.missing).toBe(1);
  });

  it('what was sent: its latest version; one taken back is there without answers and does not count', () => {
    take([ANY]);
    submit(10, [{ field_id: part(2), value: { type: 'number', n: 0 }, note: 'too warm' }]);
    submit(11, [{ field_id: part(1), value: { type: 'tick' } }]);
    submit(11, null, id(11), STAFF.cashier);
    expect(read()).toMatchObject({ counts: { missing: 0, look: 1, sent: 1 }, sent: [{ submission_id: id(10) }, { submission_id: id(11), answers: null, changed: { staff_id: STAFF.cashier } }] });
  });

  it('[C-34] 7 digits together never leave the hub, in a text or a note; what is left does, and both say so', () => {
    take([CLOSING]);
    fill(3, text('call Aslam 0300 1234567'));
    fill(1, { type: 'tick' }, '0300-1234567');
    submit(10, [{ field_id: part(3), value: text('03001234567') }]);
    const got = read()!;
    expect(got.answers).toMatchObject([{ field_id: part(3), value: { type: 'text', text: 'call Aslam' }, cut: true }, { field_id: part(1), value: { type: 'tick' }, cut: true }]);
    expect(got.answers[1]).not.toHaveProperty('note');
    expect(got.sent[0]!.answers).toEqual([{ field_id: part(3), cut: true }]);
    expect(JSON.stringify(got).replace(/"at":\d+/g, '')).not.toMatch(/1234567/);
    fill(3, text('!!'));
    fill(1, { type: 'tick' }, 'all 3  closed');
    expect(read()!.answers).toMatchObject([{ value: { type: 'text', text: '!!' } }, { note: 'all 3 closed' }]);
    expect(JSON.stringify(read()!.answers)).not.toContain('"cut"');
  });

  it('one that cannot be read: not known, one log line without a text, and the money of the day still goes', async () => {
    take([CLOSING]);
    // the writer refuses such an event; a database that gives one back is the only way to it
    const broken = [{ event_type: 'FormSubmitted', payload: '{"submission_id":"secret words","answers":"Gas"', actor_id: null, recorded_at: 1 }];
    const real = hub.deps.ownerReadDb.prepare.bind(hub.deps.ownerReadDb);
    hub.deps.ownerReadDb.prepare = ((sql: string) => (sql.includes('DayFormsTaken') ? { all: () => broken } : real(sql))) as never;
    expect(dayForms(hub.deps.ownerReadDb, day(), { warn } as never)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret|Gas/);
    openShift(hub);
    sale(hub, 'B1', 60_000);
    const got = await readOwnerInputs(hub.deps.ownerReadDb, branchConfig()!, day(), { now: hub.clock.branchNow(), utc_offset_ms: 0, log: { warn } as never });
    const doc = OwnerDaySchemaV1.parse(JSON.parse(JSON.stringify(foldOwnerDay(got!.inputs))));
    expect(doc).not.toHaveProperty('forms');
    expect(doc.sums.money.sales_minor).toBe(60_000);
  });

  it('[C-33] the worker stores the part with the day, and takes an entry written after the close', async () => {
    let generation = 0;
    hub.deps.ownerSyncClient = { reset: async () => ({ kind: 'ok', generation: (generation += 1) }), push: async () => ({ kind: 'offline' }) };
    take([CLOSING]);
    const of_day = day();
    await closeDay(hub);
    await ownerWorker(hub.app).tick();
    const stored = () => (JSON.parse(db().prepare('SELECT doc_json FROM owner_days WHERE business_day_id = ?').pluck().get(of_day) as string) as { forms: OwnerDayFormsPart }).forms;
    expect(stored().counts.missing).toBe(2);
    fill(1, { type: 'tick' });
    await ownerWorker(hub.app).tick();
    expect(stored().counts.missing).toBe(1);
  });

  it('[C-T13] the sales pages of the hub never read the forms out of the database', async () => {
    take([CLOSING]);
    let generation = 0;
    hub.deps.ownerSyncClient = { reset: async () => ({ kind: 'ok', generation: (generation += 1) }), push: async () => ({ kind: 'offline' }) };
    await ownerWorker(hub.app).tick();
    const seen: string[] = [];
    const prepare = hub.deps.readDb.prepare.bind(hub.deps.readDb);
    hub.deps.readDb.prepare = ((sql: string) => {
      const st = prepare(sql);
      const all = st.all.bind(st);
      st.all = ((...a: unknown[]) => {
        const rows = all(...a);
        seen.push(...(rows as Array<{ doc_json?: string | null }>).flatMap((r) => (typeof r.doc_json === 'string' ? [r.doc_json] : [])));
        return rows;
      }) as typeof st.all;
      return st;
    }) as typeof prepare;
    const device = pairDevice(hub, { type: 'tablet' });
    const session = openSession(hub, { kind: 'admin', staffId: STAFF.manager, deviceId: device.deviceId });
    const date = hub.deps.state.get().business_day!.business_date;
    for (const path of ['owner-home', `owner-sales?from=${date}&to=${date}`, `owner-leaks?from=${date}&to=${date}`]) {
      const before = seen.length;
      const res = await hub.app.inject({ method: 'GET', url: `/admin/queries/${path}`, headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token } });
      expect(res.statusCode, path).toBe(200);
      expect(seen.length, path).toBeGreaterThan(before);
    }
    expect(seen.filter((d) => d.includes('Gas is off'))).toEqual([]);
  });
});

describe('[§3 Sizes] a very big day', () => {
  const big = (n: number, words: number): OwnerDayFormsPart => ({
    counts: { missing: 0, look: 0, sent: n },
    forms: [ANY],
    answers: [],
    sent: Array.from({ length: n }, (_, i) => ({ submission_id: id(i % 90), form_id: ANY.form_id, rev: 1, staff_id: STAFF.manager, at: i, answers: [{ field_id: part(3), value: { type: 'text' as const, text: 'ا'.repeat(words) } }] })),
  });
  const size = (p: OwnerDayFormsPart) => utf8Bytes(JSON.stringify(p));

  it('fits: not touched; too big: the oldest go, with their number, and not one more than needed', () => {
    const small = big(3, 10);
    expect(fitted(small)).toBe(small);
    const all = big(FORM_SUBMISSIONS_MAX, 2_000);
    expect(size(all)).toBeGreaterThan(OWNER_DAY_FORMS_BYTES_MAX);
    const got = fitted(all)!;
    expect(size(got)).toBeLessThanOrEqual(OWNER_DAY_FORMS_BYTES_MAX);
    expect(got.more! + got.sent.length).toBe(FORM_SUBMISSIONS_MAX);
    expect(got.sent[0]!.at).toBe(got.more);
    expect(size({ ...got, more: got.more! - 1, sent: all.sent.slice(got.more! - 1) })).toBeGreaterThan(OWNER_DAY_FORMS_BYTES_MAX);
    expect(got.counts.sent).toBe(FORM_SUBMISSIONS_MAX);
    expect(OwnerDayFormsSchema.safeParse(got).success).toBe(true);
  });

  it('nothing left to leave out and still too big: not known', () => {
    expect(fitted(big(2, 10), 50)).toBeUndefined();
  });
});
