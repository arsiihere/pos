import { describe, expect, it } from 'vitest';
import { createFlowsFixture } from './flows-fake';

// lane U2: the PHASE 1 flows fixture answers as 05 v1.0.41 / v1.0.40 say the hub will (DB-7, DB-9, DB-11, DB-12,
// DB-18, DB-19, DG-1 – DG-5; §3.8 split shares), on the frames' data.

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const T7 = { seating_id: 'seat-T7' };

describe('[05 v1.0.43 DU-15] split (§3.8 / v1.0.36 shares)', () => {
  it('equal 3 on T7: cash 2,208 each; card 1,998 + 1,998 + 2,000 (the last takes the remainder)', async () => {
    const fx = createFlowsFixture({ now: NOW });
    const r = await fx.setSplits({ bill_ref: T7, mode: 'equal', n: 3 });
    expect(r.ok).toBe(true);
    const b = await fx.bill(T7);
    if (!b.ok) throw new Error('bill');
    expect(b.data.splits.map((s) => s.totals.cash.total_minor)).toEqual([220_800, 220_800, 220_800]);
    expect(b.data.splits.map((s) => s.totals.digital.total_minor)).toEqual([199_800, 199_800, 200_000]);
    expect(b.data.totals_by_mode.find((m) => m.mode_id === 'card')!.total_minor).toBe(199_800);
  });
});

describe('[05 v1.0.43 DU-16] discount (OA-7, DB-7)', () => {
  it('every discount is a request; the approval applies it and marks the row Approved', async () => {
    const fx = createFlowsFixture({ now: NOW });
    const r = await fx.applyDiscount({ bill_ref: T7, kind: 'percent', value: 1000, reason_code: 'regular' });
    expect(r.ok && 'pending' in r.data).toBe(true);
    let rows = await fx.openBills();
    expect(rows.ok && rows.data.bills.find((x) => x.identifier === 'T7')!.has_open_request).toBe(true);
    fx.approve();
    rows = await fx.openBills();
    const t7 = rows.ok ? rows.data.bills.find((x) => x.identifier === 'T7')! : null;
    expect(t7!.approved).toBe(true);
    expect(t7!.due_minor).toBe(596_100);
  });
});

describe('[05 v1.0.43 DU-4] paid today (DB-11)', () => {
  it('newest first; search by invoice no., amount, name', async () => {
    const fx = createFlowsFixture({ now: NOW, flows: 'paid_today' });
    const all = await fx.billsToday({ state: 'paid' });
    expect(all.ok && all.data.data.map((r) => r.invoices[0]!.invoice_ref)).toEqual(['AC1-S000419', 'AC1-S000418', 'AC1-S000417', 'AC1-S000416', 'AC1-S000415', 'AC1-S000414', 'AC1-S000413']);
    const q = await fx.billsToday({ q: '419', state: 'paid' });
    expect(q.ok && q.data.data.map((r) => r.identifier)).toEqual(['T7']);
  });
});

describe('[05 v1.0.43 DU-17] return (DB-12)', () => {
  it('one approval; 1 Paye off T7 → credit Rs 1,682, refunded once', async () => {
    const fx = createFlowsFixture({ now: NOW, flows: 'paid_today' });
    const b = await fx.bill(T7);
    if (!b.ok) throw new Error('bill');
    const paye = b.data.lines.find((l) => l.name === 'Paye')!;
    const r = await fx.returnFromInvoice({ invoice_id: b.data.splits[0]!.invoice!.invoice_id, lines: [{ order_item_id: paye.order_item_id, units: 1 }], reason_code: 'cold' });
    expect(r.ok).toBe(true);
    fx.approve();
    const after = await fx.bill(T7);
    if (!after.ok) throw new Error('bill');
    expect(after.data.returns[0]!.credit_minor).toBe(168_200);
    expect(after.data.lines.find((l) => l.name === 'Paye')!.returned_units).toBe(1);
    const x = await fx.recordReturnRefund({ return_id: after.data.returns[0]!.return_id });
    expect(x.ok).toBe(true);
    const again = await fx.recordReturnRefund({ return_id: after.data.returns[0]!.return_id });
    expect(!again.ok && again.error.kind === 'api' && again.error.code).toBe('RETURN_REFUNDED');
  });
});

describe('[05 v1.0.43 DU-19] advances (DG-1, DG-2, DG-4, DB-18)', () => {
  it('never to yourself; the cap counts every entry; every advance asks', async () => {
    const fx = createFlowsFixture({ now: NOW });
    const self = await fx.recordPettyCash({ kind: 'advance', amount_minor: 10_000, advance_staff_id: 'staff-sana' });
    expect(!self.ok && self.error.kind === 'api' && self.error.code).toBe('PETTY_ADVANCE_SELF');
    const a = await fx.advancesToday('staff-ali');
    expect(a.ok && [a.data.used_minor, a.data.left_minor]).toEqual([100_000, 400_000]);
    const over = await fx.recordPettyCash({ kind: 'advance', amount_minor: 450_000, advance_staff_id: 'staff-ali' });
    expect(!over.ok && over.error.kind === 'api' && over.error.code).toBe('PETTY_ADVANCE_CAP');
    const asked = await fx.recordPettyCash({ kind: 'advance', amount_minor: 200_000, advance_staff_id: 'staff-ali' });
    expect(asked.ok && asked.data.pending !== undefined).toBe(true);
  });
});

describe('[05 v1.0.43 DU-18] payments on a bill (DG-5, DB-19)', () => {
  // ⚠️ 05 v1.0.50 S3 (was: own cash within 2 min undoes at once): no timer — the holder's own part payment goes at once,
  // anyone else's asks a manager
  it('[05 v1.0.50 S3] own part payment removed at once (no 2-minute window); another person\'s card asks a manager', async () => {
    const fx = createFlowsFixture({ now: NOW, flows: 'mixed' });
    const b = await fx.bill(T7);
    if (!b.ok) throw new Error('bill');
    const [card, cash] = b.data.splits[0]!.payments;
    expect([card!.taken_by_name, cash!.taken_by_name]).toEqual(['Ali', 'Sana']);
    expect('undo_until' in cash!).toBe(false);
    expect(b.data.totals_by_mode.filter((m) => m.mode_id === 'cash' || m.mode_id === 'card').map((m) => m.total_minor)).toEqual([231_000, 209_100]);
    const undo = await fx.removePayment({ payment_id: cash!.payment_id, reason_code: 'wrong_amount' }); // ⚠️ 05 v1.0.52 QA4-3: "other" needs a note, as the hub's Zod
    const noNote = await fx.removePayment({ payment_id: cash!.payment_id, reason_code: 'other' });
    expect(!noNote.ok && noNote.error.kind === 'api' && noNote.error.code).toBe('VALIDATION_FAILED');
    expect(undo.ok && undo.data.pending).toBeUndefined();
    const fix = await fx.removePayment({ payment_id: card!.payment_id, reason_code: 'wrong_amount' });
    expect(fix.ok && fix.data.pending !== undefined).toBe(true);
  });
});
