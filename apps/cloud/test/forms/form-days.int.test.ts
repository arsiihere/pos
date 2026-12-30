import type { Form, OwnerDayFormsPart } from '@pos/domain';
import type { FormDayData, FormDaysData, OwnerPushResponse } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { body, ownerDoc, push, pushDoc } from '../owner-view/helpers';
import { doc, setSync, store } from '../owner-view/reads-helpers';

// 17 v0.4 §3, §6 (C-31 to C-35; C-T6, C-T13, C-T14 in the cloud): what the staff filled, the last 14 dates and one day.
const T = 1_761_000_000_000;
const SECRET = 'nobody else may read this';
const FORM: Form = { form_id: 'F1', rev: 1, name: `${SECRET} name`, when: 'closing', fields: [{ id: 'a1', type: 'text', label: `${SECRET} label`, required: true }] };
const part = (more: Partial<OwnerDayFormsPart> = {}): OwnerDayFormsPart => ({
  counts: { missing: 1, look: 2, sent: 3 },
  forms: [FORM],
  answers: [{ form_id: 'F1', field_id: 'a1', value: { type: 'text', text: `${SECRET} text` }, note: `${SECRET} note`, staff_id: 'ST1', at: 9 }],
  sent: [],
  ...more,
});

describe('[17 v0.4 §6] the days of the forms', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let f: RestaurantFixture;
  let here: string;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    f = await restaurantFixture(cloud);
    here = f.branches[0];
  });

  /** `forms` undefined = a hub that does not know the key, or could not build it */
  const day = (id: string, date: string, forms: OwnerDayFormsPart | null | undefined, o: { open?: boolean; seq?: number; branch?: string; generation?: number } = {}) =>
    store(cloud, f.tenantId, doc(o.branch ?? here, { id, date, closed: o.open !== true, ...(o.seq === undefined ? {} : { seq: o.seq }) }, (d) => {
      if (forms !== undefined) d.forms = forms;
      d.meta.names.staff = { ST1: 'Ada' };
    }), o.generation);
  const ask = (path: string, token?: string) => cloud.app.inject({ method: 'GET', url: `/v1/admin/${path}`, headers: owner(f, token).headers });
  const list = async (): Promise<FormDaysData> => {
    const r = await ask(`form-days?branch_id=${here}`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data;
  };
  const one = async (id: string): Promise<FormDayData> => {
    const r = await ask(`form-days/${id}?branch_id=${here}`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data;
  };

  it('[C-T14, C-T6] with the key, without it, with null, and with forms left out', async () => {
    await day('OLD', '2026-12-23', undefined);
    await day('NONE', '2026-12-24', null);
    await day('LEFT', '2026-12-25', part({ counts: { missing: 0, look: 0, sent: 0 }, forms: [], answers: [], left_out: 2 }));
    await day('ANY', '2026-12-26', part({ forms: [{ ...FORM, when: 'any' }], answers: [] }));
    await day('OPEN', '2026-12-27', part(), { open: true });
    await setSync(cloud, f.tenantId, here, { last_push_at: T, last_hub_time: 99, open_business_day_id: 'OPEN', open_as_of: 77 });
    const data = await list();
    expect([data.as_of, counter.count]).toEqual([77, 2]);
    expect(data.days.map((d) => [d.business_day_id, d.state, d.forms, d.counts?.missing ?? null, d.shared, d.left_out])).toEqual([
      ['OPEN', 'open', 'known', 1, true, 0], ['ANY', 'closed', 'known', 1, false, 0], ['LEFT', 'closed', 'known', 0, false, 2], ['NONE', 'closed', 'none', null, false, 0], ['OLD', 'closed', 'unknown', null, false, 0],
    ]);
    expect('forms' in (await one('OLD'))).toBe(false);
    expect((await one('NONE')).forms).toBeNull();
    expect((await one('OPEN'))).toMatchObject({ as_of: 77, state: 'open', forms: part(), names: { ST1: 'Ada' } });
    expect(counter.count).toBe(2);
  });

  it('[P9-16, §6] the time is that of the answers shown, never the last push of anything', async () => {
    const at = (id: string, as_of: number) => cloud.pool.query('UPDATE owner_days SET as_of = $3 WHERE tenant_id = $1 AND business_day_id = $2', [f.tenantId, id, as_of]);
    const times = async (...ids: string[]) => [(await list()).as_of, ...(await Promise.all(ids.map(async (id) => (await one(id)).as_of)))];
    await day('D1', '2026-12-26', part());
    await at('D1', 1_246);
    // a key handed back at 1,247, after the close: the branch pushed other things at 1,249, that answer is not up yet
    await setSync(cloud, f.tenantId, here, { last_push_at: T, last_hub_time: 1_249, open_business_day_id: null, open_as_of: null });
    expect(await times('D1')).toEqual([1_246, 1_246]);
    // the hub has built the day again
    await at('D1', 1_301);
    expect(await times('D1')).toEqual([1_301, 1_301]);
    // the next day is open: it has its own time, the closed one keeps its
    await day('D2', '2026-12-27', part(), { open: true, seq: 20 });
    await at('D2', 1_400);
    await setSync(cloud, f.tenantId, here, { last_push_at: T, last_hub_time: 1_460, open_business_day_id: 'D2', open_as_of: 1_459 });
    expect(await times('D2', 'D1')).toEqual([1_459, 1_459, 1_301]);
    await setSync(cloud, f.tenantId, here, { last_push_at: T, last_hub_time: 1_470, open_business_day_id: 'D2', open_as_of: null });
    expect(await times('D2')).toEqual([1_400, 1_400]);
  });

  it('[C-T14] the list of days holds no label, answer or note', async () => {
    await day('D', '2026-12-27', part());
    expect((await ask(`form-days?branch_id=${here}`)).body).not.toContain(SECRET);
    expect((await ask(`form-days/D?branch_id=${here}`)).body).toContain(SECRET);
  });

  it('[C-32, C-33, C-T14] the last 14 dates; two days on one date: the first is over, the second can still be filled', async () => {
    expect(await list()).toEqual({ as_of: null, utc_offset_ms: null, days: [] });
    for (let n = 1; n <= 16; n += 1) await day(`D${n}`, `2026-12-${String(n).padStart(2, '0')}`, part(), { seq: n * 10 });
    await day('D16b', '2026-12-16', part(), { seq: 165 });
    const { days } = await list();
    expect([days.length, new Set(days.map((d) => d.business_date)).size, counter.count]).toEqual([15, 14, 2]);
    expect(days.slice(0, 3).map((d) => [d.business_day_id, d.session_no])).toEqual([['D16b', 2], ['D16', 1], ['D15', null]]);
    expect([await one('D16'), await one('D16b')].map((d) => [d.session_no, d.can_fill])).toEqual([[1, { opening: false, closing: false }], [2, { opening: false, closing: true }]]);
  });

  it('[C-13, C-33] opening only while the day is open; nothing on a day of a hub that was replaced', async () => {
    await day('D', '2026-12-27', part(), { open: true });
    expect((await one('D')).can_fill).toEqual({ opening: true, closing: true });
    await setSync(cloud, f.tenantId, here, { generation: 2, last_push_at: T, last_hub_time: T });
    expect((await one('D')).can_fill).toEqual({ opening: false, closing: false });
  });

  it("[C-35, C-T14] another branch's day is not found, nor a day that does not exist", async () => {
    await day('THERE', '2026-12-27', part(), { branch: f.branches[1] });
    const code = async (path: string, token?: string) => {
      const r = await ask(path, token);
      return [r.statusCode, r.json().error.code];
    };
    expect(await code(`form-days/THERE?branch_id=${here}`)).toEqual([404, 'BUSINESS_DAY_NOT_FOUND']);
    expect(await code(`form-days/NO?branch_id=${here}`)).toEqual([404, 'BUSINESS_DAY_NOT_FOUND']);
    await cloud.pool.query('UPDATE owner_users SET allowed_branch_ids = $2 WHERE user_id = $1', [f.userId, [here]]);
    const token = f.tokenFor([here]);
    expect(await code(`form-days?branch_id=${f.branches[1]}`, token)).toEqual([404, 'BRANCH_NOT_FOUND']);
    expect(await code(`form-days/THERE?branch_id=${f.branches[1]}`, token)).toEqual([404, 'BRANCH_NOT_FOUND']);
  });

  it('[C-T13] the sales pages do not carry the forms: home, range (both) and branches', async () => {
    for (const [id, date] of [['P', '2026-12-04'], ['Y', '2026-12-10'], ['D', '2026-12-11']] as const) await day(id, date, part());
    const seen: unknown[] = [];
    const real = cloud.pool.query.bind(cloud.pool) as (...a: unknown[]) => Promise<{ rows: { doc?: object | null }[] }>;
    (cloud.pool as unknown as { query: unknown }).query = async (...a: unknown[]) => {
      const r = await real(...a);
      if (Array.isArray(r?.rows)) seen.push(...r.rows.flatMap((x) => (x.doc == null ? [] : [x.doc])));
      return r;
    };
    try {
      const range = `branch_id=${here}&from=2026-12-04&to=2026-12-11`;
      for (const path of [`home?branch_id=${here}`, `sales?${range}`, `leaks?${range}`, 'branches']) {
        const n = seen.length;
        const r = await ask(`owner-view/${path}`);
        expect([path, r.statusCode, r.body.includes(SECRET), seen.length - n >= 2]).toEqual([path, 200, false, true]);
      }
    } finally {
      (cloud.pool as unknown as { query: unknown }).query = real;
    }
    expect(seen.filter((d) => 'forms' in (d as object))).toEqual([]);
    expect(seen.every((d) => 'sums' in (d as object))).toBe(true);
  });

  it('[C-T14] the hub sends days with, with null and without the key, and what is entered later replaces it; seven biggest days fit one push', async () => {
    const send = async (docs: ReturnType<typeof ownerDoc>[], built = 100): Promise<OwnerPushResponse['data']> => {
      const r = await push(cloud, f.branchKey, body(1, docs.map((d) => pushDoc(d, built))));
      expect(r.statusCode, r.body).toBe(200);
      return r.json().data;
    };
    const at = (id: string, forms?: OwnerDayFormsPart | null) => ownerDoc(here, id, (d) => { if (forms !== undefined) d.forms = forms; else delete d.forms; });
    expect((await send([at('A', part()), at('B', null), at('C')])).results.map((r) => r.result)).toEqual(['stored', 'stored', 'stored']);
    expect((await send([at('A', part({ counts: { missing: 0, look: 0, sent: 0 } }))], 101)).results[0]!.result).toBe('stored');
    expect((await one('A')).forms?.counts.missing).toBe(0);
    const answers = Array.from({ length: 30 }, (_, i) => ({ field_id: `f${i}`, value: { type: 'text' as const, text: 'ک'.repeat(40) } }));
    const big = part({ sent: Array.from({ length: 125 }, (_, i) => ({ submission_id: `S${i}`, form_id: 'F1', rev: 1, staff_id: 'ST1', at: i, answers })) });
    expect(Buffer.byteLength(JSON.stringify(big))).toBeGreaterThan(480 * 1024);
    const seven = Array.from({ length: 7 }, (_, i) => at(`BIG${i}`, big));
    expect((await send(seven)).results.map((r) => r.result)).toEqual(Array(7).fill('stored'));
  });
});
