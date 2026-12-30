# 05 — Urdu to do

Every §6 string with **no Urdu frame** in this hand-off. Strings drawn in the 7 Urdu frames (OpenBillsUrdu, BillUrdu, BuyerUrdu, ShiftUrdu, PettyUrdu, DayCloseUrdu, AnswerUrdu05) are not listed; their Urdu text is in those frames (copy it into `ur.ts`).

| Key | English |
|---|---|
| `billing.list.open_for` | Open {duration} |
| `fiscal.line.ok` | Fiscal: all sent · last {time} |
| `fiscal.line.stuck` | Fiscal: {n} waiting · oldest {duration} — tell a manager |
| `fiscal.line.rejected` | Fiscal: {n} not accepted — tell a manager |
| `fiscal.line.token_missing` | Fiscal: not set up on this hub — tell the owner |
| `fiscal.line.failing/ `.unknown`` | Fiscal: can't reach the authority / Fiscal: not checked yet |
| `shift.open_prompt` | Open your shift to take money |
| `billing.prices_include_tax` | Prices include tax |
| `billing.mixed_note` | Any cash on this split makes the whole split cash rate |
| `pad.amount/ `pad.tendered` / `pad.change_due` / `pad.reference`` | Amount / Cash given / Change due {amount} / Reference |
| `pad.payment.in/ `.out` / `.tendered_change` / `.has_reference` / `.by`` | In / Back / Given {tendered} · Change {change} / Has reference / by {name} |
| `billing.fiscal.pending/ `.number` / `.rejected` / `.not_required`` | Fiscal number pending / {label} {fiscal_number} / Not accepted by the authority / — |
| `billing.reopen_mode.full/ `.corrections`` | Full edit: add, remove or change items / Corrections only: remove, void or comp; new items go on a new bill |
| `billing.read_only` | Total if paid in cash {cash} · By card {card} |
| `billing.print.failed_plain` | Didn’t print on {printer} |
| `split.title/ `.items` / `.amount` / `.equal` / `.one` / `.add`` | Split the bill / Items / Amount / Equally / One bill / Add split |
| `split.not_placed/ `.to_share` / `.save`` | {n} items not placed / {amount} to share · {left} left / Save split |
| `print.waiting/ `.printed` / `.failed` / `.none` / `.print_to`` | Printing on {printer}… / Printed on {printer} / Didn't print on {printer}: {error} / No bill printer set up / Print to |
| `sheet.ask_approval/ `sheet.pick_reason` / `sheet.write_why`` | Ask for approval / Pick a reason / Write why first |
| `discount.waiting` | Waiting for {name} or a manager · {value} · {reason} |
| `sc.remove/ `.add_back` / `.removed`` | Remove / Add back / Service charge removed |
| `sc.reason.customer_request/ `.service_complaint` / `.staff_meal` / `.other`` | Customer asked / Service complaint / Staff meal / Other |
| `billing.sc.remove/ `.add_back` / `.removed`` | Remove / Add back / Service charge removed |
| `billing.sc.reason.customer_request/ `.service_complaint` / `.staff_meal` / `.other`` | Customer asked / Service complaint / Staff meal / Other |
| `billing.sheet.note` | Note |
| `billing.sheet.write_why` | Write why first |
| `billing.sc.title` | Remove service charge |
| `billing.sc.remove` | Remove |
| `billing.sc.add_back` | Add back |
| `billing.sc.confirm` | Add the {rate} back? |
| `billing.sc.reason.customer_request` | Customer asked |
| `billing.sc.reason.service_complaint` | Service complaint |
| `billing.sc.reason.staff_meal` | Staff meal |
| `billing.sc.reason.other` | Other |
| `reopen.title/ `.what_happens` / `.done`` | Reopen bill / Each paid split gets a credit note. Payments stay. Close again to issue new invoices. / Reopened · credit {credit_ref} {amount} |
| `reopen.reason.wrong_item_billed/ `.wrong_payment_mode` / `.customer_returned_item` / `.price_error` / `.other`` | Wrong item billed / Wrong payment type / Customer returned an item / Price error / Other |
| `comp_remove.title/ `.done`` | Remove comp / Comp removed · {amount} back on the bill |
| `comp_remove.reason.comped_by_mistake/ `.wrong_line` / `.other`` | Comped by mistake / Wrong line / Other |
| `payment_remove.title/ `.done` / `.shift_closed`` | Remove payment / Payment removed / This payment's shift is already counted — it can't be removed. Give the money back from your shift instead. |
| `payment_remove.reason.wrong_mode/ `.wrong_amount` / `.customer_changed` / `.other`` | Wrong payment type / Wrong amount / Customer changed their mind / Other |
| `shift.opened` | Shift open · drawer opened |
| `shift.expected/ `.variance_short` / `.variance_over` / `.variance_exact`` | Expected / Short {amount} / Over {amount} / Exact |
| `shift.variance_pending` | Variance sent for sign-off (pending); the drawer is free |
| `shift.petty_cancelled` | {n} petty cash request was cancelled because the shift closed |
| `shift.other_title` | {name}'s shift |
| `petty.waiting/ `.approved_open_drawer`` | Waiting for a manager · {kind} {amount} · {category} / Approved — open the drawer to take the cash |
| `petty.settle/ `.spent` / `.returned` / `.settled`` | Settle / Spent / Returned / Settled |
| `drawer.open/ `.opened`` | Open drawer / Drawer opened |
| `drawer.reason.change_for_customer/ `.check_cash` / `.other`` | Change for a customer / Check the cash / Other |
| `dayclose.blocked.unbilled/ `_one`` | {count} orders are not billed — bill them or carry them over / 1 order is not billed — bill it or carry it over |
| `dayclose.blocked.voids` | reuse `admin_stock.errors.DAY_CLOSE_BLOCKED`, `_one`, `_more` |
| `carry.reason.table_still_seated/ `.customer_will_pay_later` / `.other`` | Table still seated / Customer will pay later / Other |
| `dayclose.done` | Day closed · Z {z_no} |
| `reports.rounding/ `.brought_forward` / `.carried_forward` / `.net_after_credits`` | Rounding / Brought forward / Carried forward / Net after credits |
| `reports.signoff.pending/ `.approved` / `.disputed`` | Pending sign-off / Approved / Disputed |
| `reports.retry_done/ `.rejected_note`` | {n} waiting — sending now / Not accepted invoices need a fix from support |
| `alerts.closed.day_closed/ `.shift_closed`` | Closed: day closed / Closed: shift closed (beside the existing `.bill_closed`) |
| `billing.bill.split` | Split {n} |
| `billing.tot.service_charge` | Service charge {rate} |
| `billing.done` | Done |
| `billing.shift.pick_receiver` | Pick who takes over |
| `billing.shift.confirm_handover` | Hand over to {name} with {amount} counted? |
| `billing.shift.confirm_handover_yes` | Yes, hand over |
| `billing.shift.someone` | someone |
| `billing.shift.day_not_open` | The day isn't started — ask a manager to start it |
| `billing.shift.float` | Starting cash |
| `billing.shift.skip_what` | The shift closes with no count and no variance. It shows as skipped on the Z report. Only people allowed to skip see this. |
| `billing.shift.skipped` | Shift closed without a count |
| `billing.shift.signed_out` | You were signed out — sign in again |
| `billing.petty.settled` | Advance settled |
| `billing.report.nav` | Reports |
| `billing.report.older` | Load older |
| `billing.report.invoices` | Invoices |
| `billing.report.credit_reason.wrong_item_billed` | Wrong item billed |
| `billing.report.credit_reason.wrong_payment_mode` | Wrong payment type |
| `billing.report.credit_reason.customer_returned_item` | Customer returned an item |
| `billing.report.credit_reason.price_error` | Price error |
| `billing.report.credit_reason.other` | Other |
| `billing.report.printed` | Sent to {printer} |
| `billing.report.not_printed` | No printer is set up for reports — nothing printed |
| `billing.pay_remove.reason.wrong_mode` | Wrong payment type |
| `billing.pay_remove.reason.wrong_amount` | Wrong amount |
| `billing.pay_remove.reason.customer_changed` | Customer changed their mind |
| `billing.pay_remove.reason.other` | Other |
| `billing.comp_remove.reason.comped_by_mistake` | Comped by mistake |
| `billing.comp_remove.reason.wrong_line` | Wrong line |
| `billing.comp_remove.reason.other` | Other |
| `billing.dayclose.blocked_generic` | Something still stops the day from closing. Fix it, then tap Close day again. |
| `billing.dayclose.reason.customer_will_pay_later` | Customer will pay later |
| `billing.dayclose.reason.other` | Other |

## Builder notes

- Task 39 (shift screens): the petty cash and advance rows show no time ("12:10 PM", "2 h ago" in ShiftClose / PettyAdvances). The hub contract §6.16 `petty[]` has no time field, and none is added (owner 2026-11-20).
