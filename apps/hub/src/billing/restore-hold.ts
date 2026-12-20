// ⚠️ 05 v1.0.97 row B-1 (10 v0.19 A24d): the restore hold as billing reads it — one in-memory flag per hub process
// (one hub = one process, as the fiscal worker's state). 10 A24d derives it once at boot from stream `hub` (a
// `HubRestored` with `hold: true` and no later `RestoreConfirmed`) and clears it with `RestoreConfirmed` (A24e); that
// reading is 10's restore task, which sets the flag here. Default: not held. While held, `nextInvoiceNumber` throws
// 409 RESTORE_HOLD for both series and the fiscal worker skips its passes. 0 statements.

let held = false;

export function setRestoreHeld(on: boolean): void {
  held = on;
}

export function isRestoreHeld(): boolean {
  return held;
}
