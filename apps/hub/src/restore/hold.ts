import type Database from 'better-sqlite3';
import { setRestoreHeld } from '../billing/restore-hold.js';
import { readRestoreHold, type HeldRestore } from './first-boot.js';

// 10 v0.20 A24d (HA16-8): the hold, read once at boot from stream `hub` (first-boot.ts, two index lookups) and kept in
// memory for the life of the hub process (one hub = one process, as 05's flag): 05's `setRestoreHeld` for
// `nextInvoiceNumber` and the fiscal worker, and the held `HubRestored`'s `backup_at` / `prior` for the banner and
// Confirm (A24e). Confirm clears both after its commit (`clearRestoreHold`). 0 statements after the boot read.

let held: HeldRestore | null = null;

/** boot (after step 4 and A24c's HubRestored): the one read */
export function loadRestoreHold(db: Database.Database, branchId: string): HeldRestore | null {
  held = readRestoreHold(db, branchId);
  setRestoreHeld(held !== null);
  return held;
}

/** the held restore, or null */
export function heldRestore(): HeldRestore | null {
  return held;
}

/** A24e: after RestoreConfirmed commits */
export function clearRestoreHold(): void {
  held = null;
  setRestoreHeld(false);
}
