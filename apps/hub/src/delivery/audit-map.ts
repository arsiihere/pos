import { registerRequestAction } from '@pos/domain';

// ⚠️ 12 v1.3 row AU-1 (04 v1.0.12), §11 task 1d: delivery's audit table, registered at this module's load (imported by
// delivery/index.ts, which server.ts and boot import statically) before the `audit` projection is built and sealed.
// The request pairs now; each event's map (delivery_came_back, delivery_address_changed, delivery_marked_by_desk,
// rider_settled, rider_short_booked, rider_short_repaid, rider_short_written_off, delivery_charge_set) lands with the
// task that adds the event (tasks 8, 10), in this file. Detail ≤ 2 KB: ids, codes and counts only, never text.

// blacklisted_cod: its own pair (02b's hand_over_unpaid pattern); rider_short is money: 05's money_request pair
registerRequestAction('blacklisted_cod', { requested: 'blacklisted_cod_requested', answered: 'blacklisted_cod_answered' });
registerRequestAction('rider_short', { requested: 'money_request_raised', answered: 'money_request_answered' });
