import { BLOCKING_REQUEST_KINDS } from '@pos/domain';

/**
 * ⚠️ 05 v1.0.61 QA8-6 (R8-6, 01d v1.3.22 DN-13): THE SQL filter "a request a manager answers" over `alerts.kind`, from
 * the domain's one list — the day-close guard (`requests_open`) and the X report's `waiting` list (the phone's day-close
 * checklist) both read it, so a Running late notice (`slip_warning`) or a take-back (24 T-10, it ends by itself) never shows as, or blocks as, a waiting request.
 */
export const MANAGER_REQUEST_FILTER = `kind IN (${BLOCKING_REQUEST_KINDS.map((k) => `'${k}'`).join(', ')})`;
