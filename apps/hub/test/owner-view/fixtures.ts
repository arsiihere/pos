// 07 v0.9.2 batch 2 test days: money appended as billing events through the hub's real writer and projections (as
// billing/report-07-patch.int.test.ts), the day closed and opened through the real commands. PKR minor units.
import type { EventDraft, PosEvent } from '@pos/events';
import { aBillOpened, anInvoiceIssued, aPaymentAdded, aShiftClosed, aShiftOpened } from '@pos/events/testing';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { hubTime } from '../../src/lib/hub-time';
import { post, signIn, STAFF, startBilling } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { append as appendRaw } from '../voids/fixtures';
import { foldOwnerDay, type OwnerDay } from '@pos/domain';

export { STAFF };
export type Draft = Omit<EventDraft, 'occurred_at' | 'actor_id' | 'device_id' | 'schema_version'>;
export const on = (e: PosEvent, stream_id: string, payload: Record<string, unknown>): Draft => ({ stream_type: e.stream_type, stream_id, event_type: e.event_type, payload: { ...e.payload, ...payload } });

/** A billing hub with the day open and no minimum gap between days (two sessions may share a date, 05 R-85). */
export async function startOwnerHub(): Promise<TestHub> {
  const hub = await startBilling();
  const config = branchConfig()!;
  swapBranchConfig({ config: { ...config, day_min_gap_hours: 0 }, snapshotHash: 'h'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
  return hub;
}

export const put = (hub: TestHub, drafts: Draft[], actor: string = STAFF.cashier): PosEvent[] => appendRaw(hub, drafts, { actor });
export const today = (hub: TestHub) => hub.deps.state.get().business_day!;

export function plainTotals(total: number, discount = 0) {
  return {
    lines: [{ ...(anInvoiceIssued().payload['lines'] as Array<Record<string, unknown>>)[0], base_minor: total + discount, unit_price_minor: total + discount, taxes: [] }],
    service_charge: null,
    subtotal_minor: total + discount,
    discount_minor: discount,
    service_charge_minor: 0,
    taxes: [],
    rounding_minor: 0,
    total_minor: total,
  };
}

let invoiceNo = 0;
/** A paid, invoiced bill: one cash payment of `total` (change given when `change` > 0), taken on `shift`. */
export function sale(hub: TestHub, bill_id: string, total: number, o: { change?: number; shift?: string; taker?: string } = {}): void {
  invoiceNo += 1;
  const change = o.change ?? 0;
  const taker = o.taker ?? STAFF.cashier;
  put(hub, [on(aBillOpened(), bill_id, { bill_id, seating_id: `SEAT_${bill_id}` })]);
  put(hub, [on(aPaymentAdded(), bill_id, { payment_id: `P_${bill_id}`, bill_id, split_no: 1, mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: total, tendered_minor: change > 0 ? total + change : null, change_minor: change > 0 ? change : null, taken_by_staff_id: taker, shift_id: o.shift ?? 'SH1' })]);
  put(hub, [on(anInvoiceIssued(), bill_id, { invoice_id: `INV_${bill_id}`, number: invoiceNo, invoice_ref: `AC1-S${String(invoiceNo).padStart(6, '0')}`, bill_id, split_no: 1, business_date: today(hub).business_date, issued_at: hub.clock.branchNow(), ...plainTotals(total), payment_ids: [`P_${bill_id}`] })]);
}

export function openShift(hub: TestHub, shift_id = 'SH1', staff_id: string = STAFF.cashier): void {
  put(hub, [on(aShiftOpened(), shift_id, { shift_id, staff_id, drawer_device_id: null, float_minor: 0, business_date: today(hub).business_date })]);
}
export function closeShift(hub: TestHub, shift_id = 'SH1'): void {
  put(hub, [on(aShiftClosed(), shift_id, { shift_id, closed_by: STAFF.cashier })]);
}

/** The current session's business_day_id: its BusinessDayOpened event id. */
export function sessionId(hub: TestHub): string {
  return hub.deps.db.prepare("SELECT event_id FROM events WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1").pluck().get() as string;
}

export async function closeDay(hub: TestHub): Promise<void> {
  const res = await post(hub, signIn(hub, STAFF.manager), 'close-business-day', 'CloseBusinessDay', {});
  if (res.status !== 200) throw new Error(`close day: ${JSON.stringify(res.error)}`);
}
export async function openDay(hub: TestHub): Promise<void> {
  const res = await post(hub, signIn(hub, STAFF.manager), 'open-business-day', 'OpenBusinessDay', {});
  if (res.status !== 200) throw new Error(`open day: ${JSON.stringify(res.error)}`);
}

/** The owner build of one session on `ownerReadDb`, folded. */
export async function build(hub: TestHub, business_day_id: string): Promise<{ doc: OwnerDay; built_seq: number }> {
  const read = await readOwnerInputs(hub.deps.ownerReadDb, branchConfig()!, business_day_id, { now: hub.clock.branchNow(), utc_offset_ms: hubTime(hub.clock).utc_offset_ms });
  if (read === null) throw new Error(`no session ${business_day_id}`);
  return { doc: foldOwnerDay(read.inputs), built_seq: read.built_seq };
}

export function zReport(hub: TestHub, z_no: number): Record<string, unknown> {
  return JSON.parse(hub.deps.db.prepare('SELECT report_json FROM z_reports WHERE z_no = ?').pluck().get(z_no) as string) as Record<string, unknown>;
}
