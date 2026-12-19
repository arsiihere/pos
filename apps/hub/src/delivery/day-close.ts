// ⚠️ 12 v1.4 (03c v1.0.39 row P-1 (c)); §11 task 8: at day close, every rider slip not yet printed (its `document` job
// not acked and not cancelled) is cancelled (`last_error = 'day_closed'`), so a printer that comes back tomorrow never
// prints yesterday's slips. Inside CloseBusinessDay's transaction (a 01a day-close appender, hub state only, no event).
// 1 statement.
import { registerDayCloseAppender, type DayCloseAppender } from '../commands/close-business-day.js';
import { RIDER_SLIP_KIND_LABEL } from './commands/dispatch-trip.js';

const PURGE = `UPDATE print_jobs SET cancelled_at = ?, last_error = 'day_closed'
 WHERE kind = 'document' AND acked_at IS NULL AND cancelled_at IS NULL AND json_extract(payload, '$.kind_label') = ?`;

export const purgeRiderSlips: DayCloseAppender = (ctx) => {
  ctx.tx.db.prepare(PURGE).run(ctx.clock.branchNow(), RIDER_SLIP_KIND_LABEL);
  return [];
};

/** Once per server (a repeat registration is ignored). */
export function registerDeliveryDayClose(): void {
  registerDayCloseAppender(purgeRiderSlips);
}
