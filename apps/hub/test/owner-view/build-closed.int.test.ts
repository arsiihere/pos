// 07 v0.9.2 §3.1, §3.2, §7.1 reads 0–2 and 13; R2 (Sales = the Z), R4 (report-first), R6 (own snapshot). T1 (closed
// sessions; two on one date; Σ by_mode = Σ (in − out) with change given) and T25 (snapshot).
import { OwnerDaySchemaV1 } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { hubTime } from '../../src/lib/hub-time';
import { branchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { build, closeDay, closeShift, openDay, openShift, sale, sessionId, STAFF, startOwnerHub, today, zReport } from './fixtures';

let hub: TestHub;
beforeEach(async () => {
  hub = await startOwnerHub();
});
afterEach(async () => {
  await hub.close();
});

type Report = { net_after_credits_minor: number; bills: { count: number; average_minor: number }; payments_by_mode: Array<{ mode_name: string; in_minor: number; out_minor: number }>; takings_by_taker: Array<{ staff_id: string; amount_minor: number; out_minor?: number }>; sales: { service_charge_minor: number; taxes: Array<{ payment_class: string; tax_code: string; tax_profile_id: string; rate_bp: number; label: string; tax_minor: number }> }; credits: { value_minor: number } };

describe('[07 T1, R2, R4] a closed session: Sales = the Z; money from the report', () => {
  it('two sessions on one date: each doc is its own Z (z_no, Sales, bills, by_mode in − out, takings); meta from the bounds', async () => {
    openShift(hub);
    const first = sessionId(hub);
    const date = today(hub).business_date;
    const openedAt = today(hub).opened_at;
    sale(hub, 'B1', 60_000, { change: 4_000 });
    sale(hub, 'B2', 30_000, { taker: STAFF.manager });
    closeShift(hub);
    await closeDay(hub);
    await openDay(hub);
    const second = sessionId(hub);
    expect(today(hub).business_date).toBe(date); // 05 R-85: a date may hold two sessions
    openShift(hub, 'SH2');
    sale(hub, 'B3', 20_000, { shift: 'SH2' });
    closeShift(hub, 'SH2');
    await closeDay(hub);

    for (const [id, z_no] of [[first, 1], [second, 2]] as const) {
      const { doc } = await build(hub, id);
      expect(OwnerDaySchemaV1.parse(doc)).toEqual(doc);
      const z = zReport(hub, z_no) as unknown as Report;
      expect(doc.meta).toMatchObject({ business_day_id: id, business_date: date, closed: true, z_no, branch_id: branchConfig()!.branch_id });
      expect(doc.meta.weekday).toBe(new Date(`${date}T00:00:00Z`).getUTCDay());
      expect(doc.sums.money.sales_minor).toBe(z.net_after_credits_minor);
      expect(doc.sums.money.bills).toBe(z.bills.count);
      expect(doc.sums.money.bills_average_minor).toBe(z.bills.average_minor);
      expect(doc.sums.money.credits_minor).toBe(z.credits.value_minor);
      expect(doc.sums.money.sale_service_charge_minor).toBe(z.sales.service_charge_minor);
      expect(doc.sums.money.sale_tax_minor).toBe(z.sales.taxes.reduce((s, t) => s + t.tax_minor, 0));
      // Q07-40: the Z's tax lines 1:1
      expect(doc.sums.money.taxes).toEqual(z.sales.taxes.map(({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor }) => ({ payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor })));
      expect(doc.sums.money.by_mode).toEqual(z.payments_by_mode.map((m) => ({ mode_name: m.mode_name, net_minor: m.in_minor - m.out_minor })));
      expect(doc.sums.money.takings).toEqual(z.takings_by_taker.map((t) => ({ staff_id: t.staff_id, net_minor: t.amount_minor })));
      expect(doc.live).toBeNull();
      // ⚠️ 07 v0.9.13 FB-O1: money.fiscal comes from the Z's by_fiscal (05 FB-3) — present exactly when the Z has it
      const zf = (z as unknown as { sales: { by_fiscal?: unknown } }).sales.by_fiscal;
      expect('fiscal' in doc.sums.money).toBe(zf !== undefined);
    }
    const a = (await build(hub, first)).doc;
    const b = (await build(hub, second)).doc;
    expect([a.sums.money.sales_minor, b.sums.money.sales_minor]).toEqual([90_000, 20_000]);
    expect(a.meta.opened_at).toBe(openedAt);
    expect(a.meta.closed_at).toBeGreaterThanOrEqual(a.meta.opened_at);
    expect(b.meta.open_seq).toBeGreaterThan(a.meta.open_seq);
    // C-1: in is already net of change; Σ by_mode = Σ (in − out) = the cash taken
    expect(a.sums.money.by_mode.reduce((s, m) => s + m.net_minor, 0)).toBe(90_000);
    expect(a.meta.names.staff[STAFF.cashier]).toEqual(expect.any(String));
  });

  it('an unknown session → null (nothing read past the bounds)', async () => {
    expect(await readOwnerInputs(hub.deps.ownerReadDb, branchConfig()!, '01NOTASESSION0000000000000', { now: 0, utc_offset_ms: 0 })).toBeNull();
  });
});

describe('[07 T1, v0.9.2 §3.2 A3] hours and order type from read 3', () => {
  it('Σ hours + h_over = Sales on each session, a 30-hour session included (its late sale in h_over); order type Σ = Sales', async () => {
    openShift(hub);
    const id = sessionId(hub);
    sale(hub, 'B1', 60_000, { change: 4_000 });
    hub.clock.advance(2 * 3_600_000);
    sale(hub, 'B2', 30_000);
    // the session runs past 36 clock hours of its date: 36 h 30 m after local midnight of the business date (A3), in
    // whatever zone the hub clock is (the gate runs Asia/Karachi)
    const day0 = Date.parse(`${today(hub).business_date}T00:00:00Z`) - hubTime(hub.clock).utc_offset_ms;
    hub.clock.advance(day0 + 36.5 * 3_600_000 - hub.clock.branchNow());
    sale(hub, 'B3', 20_000);
    closeShift(hub);
    await closeDay(hub);
    const { doc } = await build(hub, id);
    const m = doc.sums.money;
    expect(m.sales_minor).toBe(110_000);
    expect(m.hours.reduce((n, b) => n + b.sales_minor, 0) + m.h_over.sales_minor).toBe(m.sales_minor);
    expect(m.h_over).toEqual({ sales_minor: 20_000, bills: 1 });
    expect(m.hours.reduce((n, b) => n + b.bills, 0) + m.h_over.bills).toBe(3);
    expect(m.order_type.dine_in.sales_minor + m.order_type.takeaway.sales_minor + m.order_type.parking.sales_minor).toBe(m.sales_minor);
  });

  it('read 3 is session-scoped: the second session on the date does not see the first one\'s invoices', async () => {
    openShift(hub);
    sale(hub, 'B1', 60_000);
    closeShift(hub);
    await closeDay(hub);
    await openDay(hub);
    const second = sessionId(hub);
    openShift(hub, 'SH2');
    sale(hub, 'B2', 20_000, { shift: 'SH2' });
    closeShift(hub, 'SH2');
    await closeDay(hub);
    const { doc } = await build(hub, second);
    expect(doc.sums.money.hours.reduce((n, b) => n + b.sales_minor, 0)).toBe(20_000);
  });
});

describe('[07 T25, R6] the build reads one snapshot on ownerReadDb', () => {
  it('a commit between two statements does not change the doc; readDb sees it meanwhile and is never in a transaction', async () => {
    openShift(hub);
    sale(hub, 'B1', 60_000);
    closeShift(hub);
    await closeDay(hub);
    const id = sessionId(hub);
    await openDay(hub);
    const before = hub.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;

    const pending = readOwnerInputs(hub.deps.ownerReadDb, branchConfig()!, id, { now: hub.clock.branchNow(), utc_offset_ms: 0 }); // read 0 ran, then it yields
    expect(hub.deps.ownerReadDb.inTransaction).toBe(true);
    openShift(hub, 'SH9'); // a commit while the build waits
    const after = hub.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
    expect(after).toBeGreaterThan(before);
    expect(hub.deps.readDb.prepare('SELECT MAX(seq) FROM events').pluck().get()).toBe(after);
    expect(hub.deps.readDb.prepare("SELECT COUNT(*) FROM shifts WHERE shift_id = 'SH9'").pluck().get()).toBe(1); // the projection too
    expect(hub.deps.readDb.inTransaction).toBe(false);
    const read = await pending;
    expect(read!.built_seq).toBe(before);
    expect(hub.deps.ownerReadDb.inTransaction).toBe(false);
  });
});
