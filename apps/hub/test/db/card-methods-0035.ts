import type Database from 'better-sqlite3';

// ⚠️ 05 v1.0.50 S1: hub migration 0035_card_method_settlements (the day-close card check per card method). The rewind
// tests of earlier migrations that keep the billing tables go back to a pre-0035 hub with this helper.

export const CARD_METHODS_MIGRATION = '0035_card_method_settlements.sql';

/** Undoes 0035's schema: the table dropped (its rows with it). */
export function undoCardMethods0035(db: Database.Database): void {
  db.exec('DROP TABLE card_method_settlements');
}
