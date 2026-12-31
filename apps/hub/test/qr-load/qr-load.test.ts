import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BranchConfigSnapshotSchemaV4, DirectorySchema } from '@pos/events';
import { folderProblem, portProblem } from '../../../../tools/qr-load/src/guards';
import { bigsDue, judge, p95, type Half, type PhoneNumbers } from '../../../../tools/qr-load/src/measure';
import { htmlPage, textPage, type Result } from '../../../../tools/qr-load/src/page';
import { rushText } from '../../../../tools/qr-load/src/rush';
import { BIG_CART, CODES, demoDirectory, demoSnapshot, PHONE_TABLES, STAFF_TABLES } from '../../../../tools/qr-load/src/restaurant';

// 02q T-20a, T-20 (plan 13c): the load proof's own counting and refusals. No timing here (CLAUDE.md): the load itself runs by hand.

const half = (submit: number[], close: number[], errors: Record<string, number> = {}): Half => ({
  staff: { SubmitOrder: submit, CloseSplit: close, other: [], errors },
  hub: { longest_pause_ms: 12, rss_mb: 300, hub_cpu_pct: 5, pc_cpu_pct: 9, slow: [], long: [], biggest_cart_ms: [40] },
  before: [],
});
const steady = (ms: number): number[] => Array.from({ length: 30 }, () => ms);
const phones = (o: Partial<PhoneNumbers> = {}): PhoneNumbers => ({
  where: 'this PC', wanted: 200, joined: 200, streams_open_min: 200, streams_lost: 0, scans: 60, videos: 60, big_sends: 10, wanted_bigs: null,
  cart: steady(5), quote: steady(6), send: steady(7), wanted_taps: 3000, wanted_sends: 200, taps: 3000, sends: 200, sent_ok: 199, calls: 5, bills: 5, refused: {}, broken: {}, ...o,
});

describe('[02q T-20] the count', () => {
  it('p95 is the smallest value that 95 of 100 do not pass; nothing measured has none', () => {
    expect(p95(Array.from({ length: 100 }, (_, i) => 100 - i))).toBe(95);
    expect(p95([7])).toBe(7);
    expect(p95([3, 1, 2])).toBe(3);
    expect(p95([])).toBeNull();
  });

  it('passes at 1.2 times or 30 ms more, whichever allows more, for each of the two commands', () => {
    const verdict = (a: [number, number], b: [number, number]) => judge(half(steady(a[0]), steady(a[1])), half(steady(b[0]), steady(b[1])), phones()).verdict;
    // short ones: 30 ms more
    expect(verdict([20, 15], [50, 45])).toBe('PASS');
    expect(verdict([20, 15], [51, 15])).toBe('FAIL');
    expect(verdict([20, 15], [20, 46])).toBe('FAIL');
    // long ones: 1.2 times
    expect(verdict([500, 400], [600, 480])).toBe('PASS');
    expect(verdict([500, 400], [601, 400])).toBe('FAIL');
    expect(verdict([500, 400], [500, 481])).toBe('FAIL');
  });

  it('says both numbers and what was allowed, and how many phones there were', () => {
    const a = half(steady(20), steady(15));
    const many = phones({ wanted: 300, joined: 300, streams_open_min: 300 });
    const pass = judge(a, half(steady(44), steady(16)), many).reasons.join(' ');
    for (const words of ['300 phones', '44 ms', '20 ms', '50 ms', '16 ms', '15 ms', '45 ms']) expect(pass).toContain(words);
    const fail = judge(a, half(steady(80), steady(16)), many).reasons.join(' ');
    for (const words of ['300 phones', '80 ms', '20 ms', '50 ms']) expect(fail).toContain(words);
  });

  it('one refused or broken staff command fails it, in either half', () => {
    const ok = half(steady(10), steady(10));
    const bad = half(steady(10), steady(10), { 'SubmitOrder INTERNAL_ERROR': 1 });
    expect(judge(ok, bad, phones()).verdict).toBe('FAIL');
    expect(judge(bad, ok, phones()).verdict).toBe('FAIL');
  });

  it('is never a pass when the phones did not do their part', () => {
    const h = half(steady(10), steady(10));
    for (const o of [{ joined: 199 }, { streams_open_min: 150 }, { taps: 2000 }, { sent_ok: 100 }, { scans: 40 }, { videos: 10 }, { big_sends: 0 }, { broken: { 'cart no answer': 31 } }]) {
      const j = judge(h, h, phones(o));
      expect(j.verdict, JSON.stringify(o)).toBe('NOT MEASURED');
      expect(j.reasons.length).toBeGreaterThan(0);
    }
    expect(judge(h, h, null).verdict).toBe('NOT MEASURED');
    expect(judge(half([], []), h, phones()).verdict).toBe('NOT MEASURED');
  });

  it('the second run sends the largest cart at the start, in the middle and at the end, and says when one is missing', () => {
    const at = (minutes: number) => bigsDue('three', minutes * 60_000, 20 * 60_000);
    expect([0, 9, 10, 18, 19, 20].map(at)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(bigsDue('each minute', 0, 20 * 60_000)).toBe(Infinity);
    const h = half(steady(10), steady(10));
    expect(judge(h, h, phones({ wanted_bigs: 3, big_sends: 3 })).verdict).toBe('PASS');
    const two = judge(h, h, phones({ wanted_bigs: 3, big_sends: 2 }));
    expect(two.verdict).toBe('NOT MEASURED');
    expect(two.reasons.join(' ')).toContain('2 of 3');
  });

  it('a slow staff command stays a FAIL although the phones fell behind too', () => {
    expect(judge(half(steady(10), steady(10)), half(steady(100), steady(10)), phones({ taps: 100 })).verdict).toBe('FAIL');
  });

  it('the page says the verdict and the numbers, as HTML and as text', () => {
    const a = half(steady(10), steady(10));
    const r = { judged: judge(a, a, phones({ refused: { 'cart <b>': 2 } })), without: a, with: a, phones: phones({ refused: { 'cart <b>': 2 } }), minutes: 20, orders_an_hour: 200, disk_write_p95_ms: 3, sqlite: 'wal, synchronous 2', build: 'abc', system: 'Windows, 4 cores, 8 GB', phones_from: 'this PC' as const };
    expect(textPage([r])).toContain('PASS');
    expect(textPage([r])).not.toContain('short try');
    expect(textPage([{ ...r, minutes: 2 }])).toContain('short try');
    expect(htmlPage([r])).toContain('PASS');
    expect(htmlPage([r])).not.toContain('<b>');
    // both runs are shown, and the verdict is the first one's: the second never makes it easier
    const slow = { ...r, judged: judge(a, half(steady(100), steady(10)), phones()) };
    const mild = { ...r, orders_an_hour: 199 };
    for (const page of [textPage([slow, mild]), htmlPage([slow, mild])]) {
      expect(page).toContain('FAIL: the phones slow the staff down');
      expect(page).not.toContain('PASS: this PC can carry the phones');
      expect(page).toContain('Second run');
      expect(page).toContain('Staff: 199 orders');
    }
    expect(textPage([r, slow])).toContain('PASS: this PC can carry the phones');
    // the second run did not end: the first one's page says so
    expect(textPage([r])).toContain('second run is not here');
  });
});

describe('[02q T-20] pauses of one second or more, at the top of the page', () => {
  const result = (o: { before?: Half['before']; without?: Half['before']; coming?: Half['before']; with?: Half['before'] }): Result => {
    const h = (before: Half['before'] = [], long: Half['before'] = []): Half => {
      const x = half(steady(10), steady(10));
      return { ...x, before, hub: { ...x.hub, long } };
    };
    const a = h(o.before, o.without);
    const b = h(o.coming, o.with);
    return { judged: judge(a, b, phones()), without: a, with: b, phones: phones(), minutes: 20, orders_an_hour: 200, disk_write_p95_ms: 3, sqlite: 'wal', build: 'abc', system: 'Windows', phones_from: 'this PC' };
  };

  it('names each one with its run, its part, its minute and how long it was, before the numbers', () => {
    const first = result({ before: [{ second: 12, ms: 1000 }], without: [{ second: 59, ms: 1449 }, { second: 60, ms: 2000 }, { second: 119, ms: 3260 }], coming: [{ second: 5, ms: 1100 }], with: [{ second: 1199, ms: 12_000 }] });
    const second = result({ with: [{ second: 0, ms: 1700 }] });
    for (const page of [textPage([first, second]), htmlPage([first, second])]) {
      const at = [
        'The hub stood still for one second or more 7 times',
        'Run 1, warming up, minute 1: 1.0 s', 'Run 1, without phones, minute 1: 1.4 s', 'Run 1, without phones, minute 2: 2.0 s, 3.3 s',
        'Run 1, while the phones came in, minute 1: 1.1 s', 'Run 1, with phones, minute 20: 12.0 s', 'Run 2, with phones, minute 1: 1.7 s',
      ].map((words) => page.indexOf(words));
      expect(at).not.toContain(-1);
      expect(at).toEqual([...at].sort((x, y) => x - y));
      expect(at.at(-1)!).toBeLessThan(page.indexOf('Numbers (the largest cart'));
    }
    // it is told, it is not judged
    expect(first.judged.verdict).toBe('PASS');
  });

  it('says so when there was none, and that the second run is not counted when it is not there', () => {
    for (const page of [textPage([result({}), result({})]), htmlPage([result({}), result({})])]) expect(page).toContain('The hub never stood still for one second or more, in both runs.');
    for (const page of [textPage([result({})]), htmlPage([result({})])]) expect(page).toContain('The hub never stood still for one second or more, in the first run.');
    expect(textPage([result({ with: [{ second: 61, ms: 1000 }] })])).toContain('one second or more once, in the first run');
  });
});

describe('[02q T-20] the rush without phones', () => {
  it('says p50, p95 and how often by three minutes and for all, the longest pause and the dishes held', () => {
    const slice = (minute: number, submit: number[], errors: Record<string, number> = {}) => {
      const h = half(submit, [], errors);
      return { minute, staff: h.staff, hub: { ...h.hub, longest_pause_ms: minute, dishes_held: minute * 100 } };
    };
    const t = rushText([slice(3, [10, 20, 30]), slice(6, [50], { 'StartItem ITEM_WRONG_STAGE': 1 })], 'abc', 260);
    expect(t).toContain('| 0-3 | 20 / 30 (3) | - / - (0) | - / - (0) | 3 | 300 | 5.0 |');
    expect(t).toContain('| 3-6 | 50 / 50 (1) |');
    expect(t).toContain('| all | 20 / 50 (4) | - / - (0) | - / - (0) | 6 | 600 | 5.0 |');
    expect(t).toContain('StartItem ITEM_WRONG_STAGE: 1');
  });
});

describe('[02q T-20] what the start refuses', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'qr-load-'));
  it('a folder that holds anything; a new or an empty one is taken', () => {
    const d = dir();
    expect(folderProblem(d)).toBeNull();
    expect(folderProblem(join(d, 'new'))).toBeNull();
    writeFileSync(join(d, 'hub.sqlite'), '');
    expect(folderProblem(d)).toContain('not empty');
    expect(folderProblem(join(d, 'hub.sqlite'))).toContain('not a folder');
  });

  it('a folder inside the folder of a hub', () => {
    const d = dir();
    mkdirSync(join(d, 'PosHub'));
    writeFileSync(join(d, 'PosHub', 'config.json'), '{}');
    expect(folderProblem(join(d, 'PosHub', 'deep', 'er'))).toContain('hub');
  });

  it.each(['127.0.0.1', '0.0.0.0'])('a port that is taken on %s', async (host) => {
    const s = createServer();
    await new Promise<void>((ok) => s.listen(0, host, ok));
    const { port } = s.address() as { port: number };
    expect(await portProblem(port)).toContain(String(port));
    await new Promise((ok) => s.close(ok));
    expect(await portProblem(port)).toBeNull();
  });
});

describe('[02q T-20] the demo restaurant', () => {
  const media = [{ target_id: 'D1', kind: 'photo', sha256: 'a'.repeat(64), content_type: 'image/webp', bytes: 1 }];
  it('is what the hub takes: 4 floors, 88 tables, 150 dishes, a code per table', () => {
    const c = BranchConfigSnapshotSchemaV4.parse(demoSnapshot(media));
    expect(c.floors).toHaveLength(4);
    expect(c.floors.flatMap((f) => f.tables)).toHaveLength(88);
    expect(c.items).toHaveLength(150);
    expect(c.table_qr?.enabled).toBe(true);
    expect(new Set(Object.values(CODES)).size).toBe(88);
    expect(DirectorySchema.safeParse(demoDirectory()).success).toBe(true);
  });

  it('the rush without phones: the same restaurant with more places in the kitchen', () => {
    const c = BranchConfigSnapshotSchemaV4.parse(demoSnapshot(media, true));
    const usual = BranchConfigSnapshotSchemaV4.parse(demoSnapshot(media));
    expect(c.stations.map((s) => s.capacity)).toEqual([100, 100, 60, 100, 60]);
    expect({ ...c, stations: [] }).toEqual({ ...usual, stations: [] });
  });

  it('phones and staff have tables of their own', () => {
    expect(PHONE_TABLES.filter((t) => STAFF_TABLES.includes(t))).toEqual([]);
    expect(PHONE_TABLES.length + STAFF_TABLES.length).toBe(88);
  });

  it("the largest cart is C-3's: 40 lines, 200 units", () => {
    expect(BIG_CART).toHaveLength(40);
    expect(BIG_CART.reduce((n, l) => n + l.quantity, 0)).toBe(200);
    expect(new Set(BIG_CART.map((l) => l.item_id)).size).toBe(40);
  });
});

/** the whole script is read by the type check, though no test starts it */
export type Script = typeof import('../../../../tools/qr-load/src/main');
