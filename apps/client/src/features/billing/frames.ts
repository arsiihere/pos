import { ORDER_FRAMES } from '../staff/orders/table-view/refetch';

// 05 §8 "Cashier screen": the open-bills list is read again on `event` frames of the bill, order and table streams
// (and on reconnect / focus, which the live bus publishes). ⚠️ G-26: the order frames are 02b's view list
// (table-view/refetch.ts, which holds OrdersBilled and OrdersUnbilled); 05's OrdersCarriedOver is left out (the
// order stays open and unbilled, no row changes). Table frames as tables/map/map-store.ts, minus TableLockTouched.

/** §6.29 bill stream (packages/events/src/events/bill/). */
const BILL_FRAMES = [
  'BillOpened',
  'ChargeApplied',
  'ChargeRemoved',
  'ServiceChargeSet', // ⚠️ 05 v1.0.41 DB-6
  'CheckBillPrinted',
  'BillSplitsSet',
  'DiscountApplied',
  'DiscountFrozen',
  'DiscountRemoved',
  'PaymentAdded',
  'PaymentRemoved',
  'BuyerIdWaived',
  'InvoiceIssued',
  'InvoiceCredited',
  'FiscalNumberAssigned',
  'FiscalSubmitRejected',
  'InvoiceFiscalizedLater', // ⚠️ 05 v1.0.101 FB-10: "Send to PRA" changes a closed bill's invoice
  'BillReopened',
  'BillClosedEmpty',
  'ItemsReturned', // ⚠️ 05 v1.0.41 DB-12
  'PaymentVerified', // ⚠️ 05 v1.0.41 DB-4 (a To verify answer changes the bill's payment row)
  'CardPaymentStarted', // ⚠️ 05 v1.0.47 QA-10 (the bill's card_on_machine)
  'CardPaymentCleared', // ⚠️ 05 v1.0.47 QA-10
  'StrayCardChargeRecorded', // ⚠️ 05 v1.0.48 QB-1
  'UnsentLinesPacked', // ⚠️ 05 v1.0.48 QB-13
  'CardMachineReleased', // ⚠️ 05 v1.0.49 QC-3
  'BillTakenOver', // ⚠️ 05 v1.0.50 S2 (the hold moved: the old counter freezes live)
  'HeldLinesRemoved', // ⚠️ 05 v1.0.72 QA14-12 (held lines removed at pay: the bill's amount moved)
] as const;

const TABLE_FRAMES = [
  'TableOpened',
  'TableLocked',
  'TableLockReleased',
  'TableHolderChanged',
  'TableMoved',
  'TablesMerged',
  'SeatingSplit',
  'BillRequested',
  'GuestBillAsked', // 02q B-3: another payment mode
  'TableCleaned',
  'SeatingReopened',
  'BillClosed',
  'TableMarksChanged',
] as const;

export const BILL_LIST_FRAMES: ReadonlySet<string> = new Set<string>([...BILL_FRAMES, ...ORDER_FRAMES, ...TABLE_FRAMES]);

/** 05-2 shift stream (packages/events/src/events/shift/): the shift screen reads again on these (task 40: a petty entry
 *  approved elsewhere, a settle on another device) and on reconnect. */
export const SHIFT_FRAMES: ReadonlySet<string> = new Set([
  'ShiftOpened',
  'ShiftCounted',
  'ShiftClosed',
  'ShiftCountSkipped',
  'HandoverCounted',
  'ShiftVarianceSignedOff',
  'PettyCashAdvanced',
  'PettyCashOut',
  'PettyCashIn',
  'PettyCashSettled',
  'DrawerOpened',
]);


/** ⚠️ 05 v1.0.58 QA6-17 (R6-17): a shift's figures (takings, to verify, Not received, drops) move on bill frames too —
 *  My shift (redrawn and classic) reads again on either set. */
export const SHIFT_LIVE_FRAMES: ReadonlySet<string> = new Set<string>([...SHIFT_FRAMES, ...BILL_LIST_FRAMES]);
