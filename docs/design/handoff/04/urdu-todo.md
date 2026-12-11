# Urdu to-do (module 04)

One section per lane (`## VU1`, `## VU2`); whoever merges second rebases and keeps both sections.

## VU2

Audit log (04-S03, 04-C04–C06, 04-D09).

Keys in `apps/client/src/i18n/en.ts` added by lane VU2 with no entry in `ur.ts`; they show in English on an Urdu page until translated (01a S49 fallback). `ur.ts` holds what the Urdu frames show (`AuditUrdu`, and `VoidSheetUrdu` for the void reason words). `apps/client/src/features/audit/strings.test.ts` checks that every `audit.*` key is either in `ur.ts` or listed here (not both).

Needs native review as well: the `audit.*` entries of `ur.ts` (from AuditUrdu; the date formats `audit.date`, `audit.date_short`, `audit.date_long` are only the order "day month", month names from `alerts.months`, integrator O12).

120 keys.

| Key | English | Note |
|---|---|---|
| `audit.f.yesterday` | Yesterday · {date} |  |
| `audit.f.range` | {from} – {to} | en dash between two dates |
| `audit.f.n_actions` | {n} actions |  |
| `audit.f.preset.voids` | Voids |  |
| `audit.col.what` | What |  |
| `audit.col.outcome_amount` | Outcome · amount |  |
| `audit.weekdays` | Sun,Mon,Tue,Wed,Thu,Fri,Sat | comma list, Sun first; not shown on Urdu pages (ur `audit.date` has no weekday, frame AuditUrdu) |
| `audit.day.today` | Today · {date} |  |
| `audit.action.comp_answered` | Comp answered |  |
| `audit.action.request_answered` | Request answered |  |
| `audit.action.request_withdrawn` | Request withdrawn |  |
| `audit.action.request_pin_failed` | PIN failed on a request |  |
| `audit.action.comp_requested` | Comp asked |  |
| `audit.action.line_comped` | Item comped |  |
| `audit.action.item_returned` | Item returned |  |
| `audit.action.line_weight_set` | Weight entered |  |
| `audit.action.order_boosted` | Order boosted |  |
| `audit.action.order_cancelled` | Order cancelled |  |
| `audit.action.day_opened` | Day opened |  |
| `audit.action.day_closed` | Day closed |  |
| `audit.action.table_lock_force_released` | Table lock released by force |  |
| `audit.action.table_holder_changed` | Table holder changed |  |
| `audit.action.pin_locked_out` | PIN locked |  |
| `audit.action.device_pin_locked_out` | Screen PIN locked |  |
| `audit.action.pin_lockout_cleared` | PIN lock cleared |  |
| `audit.action.device_paired` | Screen paired |  |
| `audit.action.device_revoked` | Screen removed |  |
| `audit.action.pairing_token_generated` | Pairing code made |  |
| `audit.action.device_profile_set` | Screen settings changed | 05a A-1: a device's name, screens, access or point changed |
| `audit.action.station_paused` | Station paused |  |
| `audit.action.station_capacity_set` | Station capacity changed |  |
| `audit.action.item_availability_set` | Item turned on or off |  |
| `audit.action.request_closed` | Request closed |  |
| `audit.action.stock_set` | Stock counted |  |
| `audit.action.stock_added` | Stock added |  |
| `audit.action.zone_stock_set` | Zone stock counted |  |
| `audit.action.zone_stock_added` | Zone stock added |  |
| `audit.action.stock_transferred_out` | Stock sent out |  |
| `audit.out.staff_meal` | Staff meal |  |
| `audit.out.other` | Other |  |
| `audit.out.accepted` | Accepted |  |
| `audit.out.rejected` | Rejected |  |
| `audit.out.declined` | Declined |  |
| `audit.out.withdrawn` | Withdrawn |  |
| `audit.out.pin_invalid` | Wrong PIN |  |
| `audit.out.answer_failed` | Not answered |  |
| `audit.out.done` | Done |  |
| `audit.out.obsolete` | No longer needed |  |
| `audit.out.overridden` | Overridden |  |
| `audit.out.undone` | Undone |  |
| `audit.out.expired` | Expired |  |
| `audit.out.remake` | Remake |  |
| `audit.out.fix` | Fix |  |
| `audit.out.manual` | Removed here |  |
| `audit.out.owner_removed` | Removed by owner |  |
| `audit.out.paused` | Paused |  |
| `audit.out.resumed` | Resumed |  |
| `audit.out.available` | On |  |
| `audit.out.unavailable` | Off |  |
| `audit.reason.with_note` | {reason}: {note} | reason, colon, the staff note as typed |
| `audit.reason.take_over` | Taken over |  |
| `audit.reason.handover` | Handed over |  |
| `audit.reason.force_move` | Moved by force |  |
| `audit.method.on_requester_device` | On requester's device |  |
| `audit.method.in_person.inline` | in person | inside a sentence (§8 lower case); the tag is `audit.method.in_person` |
| `audit.method.on_requester_device.inline` | on requester's device |  |
| `audit.approver_line` | Approver {name} | {name} is bold |
| `audit.approver_line.method` | Approver {name} · {method} | {name} is bold; {method} = `audit.method.*.inline` |
| `audit.loading_more` | Loading more… |  |
| `audit.more_failed` | Couldn't load more |  |
| `audit.end` | That's everything |  |
| `audit.empty.title` | Nothing for these filters |  |
| `audit.empty.body` | No {actions} by {name} on {date}. Try another day or Everyone. |  |
| `audit.empty.body_all` | No {actions} on {date}. Try another day. |  |
| `audit.empty.entries` | entries |  |
| `audit.empty.voids` | voids |  |
| `audit.empty.n_actions` | entries of {n} actions |  |
| `audit.empty.clear` | Clear filters |  |
| `audit.err.title` | The hub can't be reached |  |
| `audit.err.body` | Check the Wi-Fi. Your filters are kept. |  |
| `audit.err.refused` | The hub refused this search. Your filters are kept. |  |
| `audit.err.retry` | Try again |  |
| `audit.range.today` | Today |  |
| `audit.range.yesterday` | Yesterday |  |
| `audit.range.last7` | Last 7 days |  |
| `audit.range.month` | This month |  |
| `audit.staff.find` | Find a name |  |
| `audit.staff.left` | left |  |
| `audit.staff.hint` | Matches what they did and what they approved. "left" = no longer on the staff list. |  |
| `audit.staff.failed` | Couldn't load the names |  |
| `audit.actions.group.voids_comps` | Voids and comps |  |
| `audit.actions.group.requests` | Requests |  |
| `audit.actions.group.orders_tables` | Orders and tables |  |
| `audit.actions.group.day_stock` | Day and stock |  |
| `audit.actions.group.kitchen` | Kitchen and menu |  |
| `audit.actions.group.screens_pins` | Screens and PINs |  |
| `audit.actions.all` | All |  |
| `audit.actions.clear` | Clear |  |
| `audit.actions.show` | Show {n} actions |  |
| `audit.actions.show_one` | Show 1 action |  |
| `audit.actions.show_all` | Show all actions |  |
| `audit.range.from` | From |  |
| `audit.range.to` | To (whole day) |  |
| `audit.range.limit` | Up to 31 days. Days later than that can't be picked. |  |
| `audit.range.cancel` | Cancel |  |
| `audit.range.show` | Show {n} days |  |
| `audit.range.show_one` | Show 1 day |  |
| `audit.range.prev` | Previous month |  |
| `audit.range.next` | Next month |  |
| `audit.range.weekheads` | M,T,W,T,F,S,S |  |
| `audit.export.running` | Exporting… |  |
| `audit.export.rows` | Exporting… {n} rows |  |
| `audit.export.stop` | Stop |  |
| `audit.export.saved` | Saved {file} |  |
| `audit.export.stopped` | Export stopped |  |
| `audit.export.failed` | Export stopped — the hub can't be reached |  |
| `audit.export.refused` | Export stopped — the hub refused the search |  |
| `audit.csv.table` | Table |  |
| `audit.csv.item` | Item |  |
| `audit.csv.units` | Units |  |
| `audit.csv.method` | Method |  |

## VU1 (voids)

Keys in `apps/client/src/i18n/en.ts` added by lane VU1 (handoff 04 CHANGES §2.1–§2.8) with no entry in `ur.ts`. They show in English on an Urdu page until translated (01a S49 fallback). The Urdu that frames `VoidSheetUrdu`, `VoidPendingUrdu` and `AnswerVoidUrdu` show is in `ur.ts`. `apps/client/test/voids-i18n.test.ts` checks that every VU1 key is either in `ur.ts` or listed here.

11 keys. ⚠️ QA21-23 (02a v1.1.29 DN-88): the void sheets' keys left this list with draft Urdu in `ur.ts` (native review pending).

| Key | English | Note |
|---|---|---|
| `void.err.VOID_PENDING` | A void is already waiting on this item |  |
| `void.err.COMP_PENDING` | A comp is waiting on this item — decide it first |  |
| `void.err.COMP_PENDING.hint` | Ask a manager to answer the comp, or withdraw it from the line. |  |
| `void.err.ITEM_WRONG_STAGE` | Not started — use Remove |  |
| `void.err.ITEM_WRONG_STAGE.hint` | Removing is free and needs no approval. |  |
| `void.err.ORDER_BILLED` | Bill closed — refunds are at the counter |  |
| `void.err.VALIDATION_FAILED` | This line changed — check the units and try again. |  |
| `void.answer.served_meanwhile` | Served meanwhile — ask the requester to withdraw and ask again as wastage; if they are not here, reject it and void it yourself (or anyone allowed to void) |  |
| `void.answer.pin_both` | Approve and Reject ask for your PIN. |  |
| `admin_stock.errors.DAY_CLOSE_BLOCKED_variance_pending` | {count} variance sign-offs are still pending — answer them first | 05 R-76 / G-77 day-close reason on /admin/stock (05 key under 04's prefix) |
| `admin_stock.errors.DAY_CLOSE_BLOCKED_variance_pending_one` | 1 variance sign-off is still pending — answer it first | 05 R-76 / G-77 (singular) |

Needs native review as well (in `ur.ts`, no frame shows them):

- `line.void` (ووئڈ, was منسوخ… for the 02b placeholder).
- `alert.void_approval.lock` ({table} · ووئڈ · {requester}, the 02b comp lock pattern; 01d's labels test needs every `alert.*` key in `ur.ts` or the 01d to-do list).
- `admin_stock.errors.DAY_CLOSE_BLOCKED_one` (the singular of the 01a plural, 04 v1.0.4 §8).
- `admin_stock.errors.DAY_CLOSE_BLOCKED` and `_one`: the 01a Urdu says آئٹم ہٹانے کی درخواستیں ("requests to remove an item") where the 04 frames say ووئڈ (void). One word for both, after native review.

## 05 P0.15

Audit actions, groups and the `walk_out` void reason (05 rows V-2, V-3; owner ruling R-28, 2026-11-19).

Keys in `apps/client/src/i18n/en.ts` added by 05 task P0.15 with no entry in `ur.ts`; they show in English on an Urdu page until translated (01a S49 fallback). `strings.test.ts` checks that every `audit.*` key is either in `ur.ts` or listed here (not both).

36 keys.

| Key | English | Note |
|---|---|---|
| `audit.action.fiscal_token_changed` | Fiscal token changed |  |
| `audit.action.bill_opened` | Bill opened |  |
| `audit.action.check_bill_printed` | Check bill printed |  |
| `audit.action.bill_requested` | Bill asked for |  |
| `audit.action.splits_set` | Bill split set |  |
| `audit.action.discount_requested` | Discount asked |  |
| `audit.action.discount_answered` | Discount answered |  |
| `audit.action.discount_applied` | Discount applied |  |
| `audit.action.discount_removed` | Discount removed |  |
| `audit.action.service_charge_applied` | Service charge applied |  |
| `audit.action.service_charge_removed` | Service charge removed |  |
| `audit.action.payment_added` | Payment added |  |
| `audit.action.payment_removed` | Payment removed |  |
| `audit.action.buyer_id_waived` | Buyer ID waived |  |
| `audit.action.invoice_issued` | Invoice issued |  |
| `audit.action.bill_reopened` | Bill reopened |  |
| `audit.action.invoice_credited` | Invoice credited |  |
| `audit.action.fiscal_rejected` | Fiscal rejected |  |
| `audit.action.comp_removed` | Comp removed |  |
| `audit.action.bill_closed_empty` | Empty bill closed |  |
| `audit.action.money_request_raised` | Money request asked |  |
| `audit.action.money_request_answered` | Money request answered |  |
| `audit.action.shift_opened` | Shift opened |  |
| `audit.action.shift_counted` | Shift counted |  |
| `audit.action.shift_count_skipped` | Shift count skipped |  |
| `audit.action.handover_counted` | Handover counted |  |
| `audit.action.shift_closed` | Shift closed |  |
| `audit.action.shift_variance_signed_off` | Shift variance signed off |  |
| `audit.action.petty_cash` | Petty cash |  |
| `audit.action.drawer_opened` | Drawer opened |  |
| `audit.action.orders_carried_over` | Orders carried over |  |
| `audit.action.z_report_issued` | Z report issued |  |
| `audit.actions.group.bills_payments` | Bills and payments |  |
| `audit.actions.group.shifts_cash` | Shifts and cash |  |
| `audit.reason.walk_out` | Walked out without paying | reason shown on an audit row |

## 02b-TK (04 v1.0.9)

Audit actions of the takeaway pilot (04 v1.0.9 §3.6: 05 V-4, 02b TK-16). Keys in `apps/client/src/i18n/en.ts` with no entry in `ur.ts`; they show in English on an Urdu page until translated (01a S49 fallback).

4 keys.

| Key | English | Note |
|---|---|---|
| `audit.action.cart_check_bill_printed` | Cart check bill printed | check bill printed from a cart before Send |
| `audit.action.unpaid_handover_requested` | Unpaid hand-over asked | counter asked a manager to hand over an unpaid order |
| `audit.action.unpaid_handover_answered` | Unpaid hand-over answered |  |
| `audit.action.unpaid_handover_approved` | Unpaid hand-over approved |  |
