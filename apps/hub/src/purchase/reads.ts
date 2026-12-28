import type Database from 'better-sqlite3';

/** 15 v0.3 O-14: the last number given + 1; orders "made afterwards" (8B) take theirs from the same row. 1 statement. */
export const nextOrderNo = (db: Database.Database): number =>
  ((db.prepare('SELECT last_no FROM purchase_number WHERE one = 1').pluck().get() as number | undefined) ?? 0) + 1;
