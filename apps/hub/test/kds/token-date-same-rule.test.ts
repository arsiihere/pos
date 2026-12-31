import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { carriedSql, labelDate, tokenDate } from '../../src/kds/token-date';

// ⚠️ 03b v1.0.54 TR-1 and 05 v1.0.114 TR-1 are one rule in two forms: `tokenDate` reads the engine's state, `carriedSql`
// with `labelDate` the money side's day row. The same cases go through both and must answer the same.
const OPENED = 1_000_000;
const DAY = '2026-12-20';
const CASES: ReadonlyArray<{ name: string; day: { business_date: string; opened_at: number } | null; date: string; placed: number | null; want: string | null }> = [
  { name: 'today, begun after the day began', day: { business_date: DAY, opened_at: OPENED }, date: DAY, placed: OPENED + 1, want: null },
  { name: 'today, exactly when the day began', day: { business_date: DAY, opened_at: OPENED }, date: DAY, placed: OPENED, want: null },
  { name: 'the same date, before this day began (carried)', day: { business_date: DAY, opened_at: OPENED }, date: DAY, placed: OPENED - 1, want: DAY },
  { name: 'the same date, no time known', day: { business_date: DAY, opened_at: OPENED }, date: DAY, placed: null, want: null },
  { name: 'another date', day: { business_date: DAY, opened_at: OPENED }, date: '2026-12-19', placed: OPENED - 1, want: '2026-12-19' },
  { name: 'another date, no time known', day: { business_date: DAY, opened_at: OPENED }, date: '2026-12-19', placed: null, want: '2026-12-19' },
  { name: 'no day open', day: null, date: DAY, placed: OPENED - 1, want: DAY },
  { name: 'no day open, no time known', day: null, date: DAY, placed: null, want: DAY },
];

const db = new Database(':memory:');
db.exec(`CREATE TABLE orders (order_id TEXT, bill_key TEXT, order_type TEXT, business_date TEXT, placed_at INTEGER);
         CREATE TABLE billing_day (k INTEGER, business_date TEXT, opened_at INTEGER);`);
afterAll(() => void db.close());

describe('[03b v1.0.54 TR-1; 05 v1.0.114 TR-1] one rule: the kitchen form and the money form', () => {
  for (const c of CASES)
    for (const order_type of ['takeaway', 'delivery', 'dine_in'])
      it(`${c.name} (${order_type})`, () => {
        db.exec('DELETE FROM orders; DELETE FROM billing_day');
        db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?)').run('O1', `${order_type}:O1`, order_type, c.date, c.placed);
        if (c.day !== null) db.prepare('INSERT INTO billing_day VALUES (1, ?, ?)').run(c.day.business_date, c.day.opened_at);
        const row = db.prepare(`SELECT o.business_date, ${carriedSql('o')} AS carried FROM orders o`).get() as { business_date: string; carried: number };
        const state = { business_day: c.day } as unknown as Parameters<typeof tokenDate>[0];
        expect(tokenDate(state, { business_date: c.date, root_placed_at: c.placed }), 'tokenDate').toBe(c.want);
        expect(labelDate(row, c.day?.business_date ?? null), 'carriedSql + labelDate').toBe(c.want);
      });
});
