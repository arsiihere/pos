# Open questions — everything still left (2026-10-26)

One list of every question that is not closed yet, gathered from:
- `docs/design/open-questions/00-hub-platform.md` (00 Q…)
- `docs/design/open-questions/01a-setup.md` (01a Q…)
- `docs/specs/00_Hub_Platform_Access_Spec_v1.4.md` §12.3 (MQ…)
- `docs/specs/01_Restaurant_Setup_Spec_v1.2.md` §12.6 (owner questions; v1.2 answered q5, q10, q13)

The source files stay the place to answer: edit the question's **Decision** line there and set **Status** to `answered`. This page is only the overview.

---

## 1. Needs your answer before it is built

| # | Question | Suggested answer | Waits on | Blocks |
|---|---|---|---|---|
| 01a Q9 | Use the design's wording for labels the spec quotes (e.g. "Counted in" instead of "Stock unit", "Cook more" instead of "Cook fresh")? | Yes. Needs a one-line editorial spec bump (01a v1.1.1), then string changes only. | You | Nothing; labels stay as the spec's words until then |
| 01a Q10 | Item counts the API cannot give (per category, per tax rate, menu total, floor/station counts per branch, station filter)? | Leave them out for the pilot; add a small summary to §6.11 only if the owner misses them. | You | Nothing |
| 01a Q11 | Show only people with the stock job on the stock sign-in? | Keep as built (everyone listed) until 01b assigns jobs; then add the permission to the roster answer. | You | 01b |
| 01a Q12 / 00 Q14 | Who translates and checks the Urdu? | A native speaker fills `docs/design/handoff/01a/urdu-todo.md` (447 keys) and `docs/design/handoff/00/urdu-todo.md`, then reads every screen in Urdu once. | A translator | Pilot in Urdu |
| 00 Q5 | Pair waiter tablets as a third shared screen type, `waiter_tablet`? | Yes. Needs a spec enum change first; until then the approve page has two types. | Spec approval | Waiter tablets (02) |
| 00 Q13 | Should `HOST_NOT_ALLOWED` tell the installer which address to use? | Add `details.advertised_host`, but only after a security look, since it is a frozen foundation code. | Security review | Nothing; the page shows a general message |

## 2. Open developer questions in spec 00 (§12.3)

| # | Question | Blocks |
|---|---|---|
| MQ5 | Default role session lengths: confirm with the owner. | Pilot comfort |
| MQ6 | What happens to a device's unsent commands after its session ends (M19)? | 02 spec |
| MQ7 | Capacitor LAN transport: check `androidScheme: 'http'` plus cleartext to private addresses against current docs. | 02 client build |
| MQ8 | Is the backup key available for a USB restore on a replacement hub (M21)? | 06 spec |
| MQ9 | Vitest 5: stay on 4.x or record an upgrade. | Nothing now |
| MQ10 | iPhone checks on a real phone (saved URL keeps `?t=`, standalone flag, storage past 7 days, flow inside 10 min). | Phone client work |
| MQ11 | Owner sign-off on the LAN plaintext risk and the phone Wi-Fi requirement (M54, README R16). | Installation |

## 3. Built with the suggested answer; owner has not confirmed

These work today. Change one only if the owner disagrees.

| # | What was built |
|---|---|
| 01a Q1 | Bulk add tables ("T1 to T12, 4 seats") in the page, one request per table, no API change. |
| 01a Q2 | Confirm before archiving items, categories, stations, tax rates, floors; tables and batch recipes archive at once with an 8 s Undo; "Discard your changes?" on leaving a changed form. |
| 01a Q3 | "Signed in as … · Sign out" on the stock page. |
| 01a Q4 | Typed stock counts survive an idle sign-out on the same tablet, for the same person and the same open day. |
| 01a Q5 | "All N are still right" confirms last night's carried counts in one tap. |
| 01a Q6.3 (spec q3) | Sold out vs cook more is chosen per item ("When it runs out"). Owner still to say which items are which. |
| 01a Q6.12 (spec q12) | An item switched On by hand outside its hours stays off: hours win (S47). |
| 01a Q7 | The Menu tab needs no branch picked. |
| 01a Q8 | The branch picker remembers its choice; with one branch it is skipped. |
| 00 Q1 | Module 00 owns the hub admin home `/admin` and its side menu. |
| 00 Q2 | `/setup` after set-up shows a styled "already set up" page with status 404. |
| 00 Q3 | Lockouts list query `GET /admin/queries/lockouts`. |
| 00 Q6 | The guest Wi-Fi message works without a network name; the optional `staff_wifi_name` field comes with 01b branch settings. |
| 00 Q7 | Setup page offers the hub's addresses as a pick-list, with a typed fallback. |
| 00 Q8 | Kitchen screen shows "Not seen" after 2 minutes. |
| 00 Q9 | Devices list shows why and by whom a device was removed. |

## 4. Decided, but built in a later module

| # | Where |
|---|---|
| 00 Q4 | "Add a hub / Replace a hub" in the owner app: module 06. |
| 00 Q10 | Kitchen screen "stopped" state with a Start button: module 03b. |

## 5. From the 02a plan (owner, 2026-11-09) — later work, not in 02a

| # | Item | Decided | Where it goes |
|---|---|---|---|
| 02a SG-1 | **One owner per zone.** A table that is inside a zone is never assigned to a person on its own; the zone's order taker owns all its tables. A table with no zone may be assigned directly. To give one table to someone else, make a one-table zone. | Yes (owner). 02a already reads it this way. | 01b bump: cloud refuses a table assignment for a zoned table (`422 CONFIG_REFERENCE_INVALID`, new reason), owner app disables those checkboxes; 01d one-line text ("zone order taker" = the table's assignee). Next platform batch. |
| 02a SG-4 | **Archive only an empty table.** The cloud cannot see who is seated, so it cannot refuse; the owner app shows a warning on Archive ("Archive only an empty table; bill and clean it first"). The hub keeps a safety net (02a): a seated table that was archived shows in an "Archived tables" group until it is cleaned. | Yes (owner, warning; safety net in 02a). | 01a: owner-app warning text. |
| 02a-N1 | **On-site table management.** A manager at the restaurant should be able to add or archive a table (and similar small setup) from the hub, without phoning the owner; the owner can override anything. | Wanted (owner). Not designed. | New story → small spec after 02a. Open points: which permission (manager only?), hub → cloud sync (today config flows cloud → hub only), conflict rule (owner / cloud wins), offline edits, which setup items qualify. |
| 02a-N2 | **Owner-app hint: take-over needs a wider scope.** Staff with assigned zones or tables need `take-order` scope `my_floors` or `branch`; `own_tables` (only the seatings you hold, T8) cannot take over someone else's table. | Yes (owner, 2026-11-10; 02a AD-22). | 01b owner app, next platform batch. |
| 02a-N3 | **05 must register the `BillClosed` audience** (staff sockets + cashier kiosks) so NEEDS_CLEANING reaches the map live; 02a registers none (§6.19 does not list it). | Yes (owner, 2026-11-10; 02a AD-25). | 05 Billing spec / build. |
| 02b AD-31 | **03b G0: should a remake (`ReturnToKitchen`) bypass a station pause?** Today a return to a paused station with no allowed alternate is refused with `409 STATION_PAUSED` (02b AD-31), so a sent-back dish gets no ticket until the station is unpaused. | Open (owner, 2026-11-11: refuse for now). | 03b G0 / spec. |
| 02b G-7 perf | **03a `fires_alerts` perf flake.** `pnpm test:perf` on the dev laptop fails one case at random. p50 is flat across `2fa2db0` / `main` / `module-02b` (about 9.5 ms work, about 15 ms slips), and the baseline `2fa2db0` already fails the slips case (p99 36 ms). With 31 samples p99 is the largest sample, so one GC or fsync spike fails it. Not a 02a / 02b regression. 02b's own perf passes (submit p99 28 ms, preview 6.6, seating-orders 3.0). | Owner, 2026-11-11: raise the sample count (e.g. 200+) so p99 is not the max; bound unchanged; the authoritative run stays on the pilot box (03a task 28). | Next platform batch (03a perf tests). |
| 02b AD-5 | **A bill close writes both events.** When 05 closes a bill it writes 02b's `OrdersBilled { order_ids, bill_id }` (sets `billed_at` on every order of the bill, 02b §6.19, §3.3) **and** 02a's `BillClosed { seating_id }` (table state NEEDS_CLEANING). One does not replace the other. | Yes (owner, 2026-11-11, AD-5 accepted as read). | 05 Billing spec / build. |

## 6. From the 02b build (owner, 2026-11-11) — next platform batch

| # | Item | Decided | Where it goes |
|---|---|---|---|
| 02b AD-26 | **Hub HTTP `maxHeaderSize` = 64 KB.** 02b §6.14's eta-preview draft is GET-encoded and can exceed Node's 16 KB default, which gives `431` before the hub's own 400. Built in 02b as a 00 platform knob. | Yes (owner, 2026-11-11). | The next 00 / platform-batch spec text (00 server setup). |

## 7. From the 03b build (owner, 2026-11-11) — after the pilot

| # | Item | Decided | Where it goes |
|---|---|---|---|
| 03b-N1 | **Kitchen timing set on the hub, synced both ways.** Ready window, KDS offline and served estimate (03b §4.5 A-1, B-2) are per-branch owner settings: the owner app edits them, the cloud delivers them to the hub (F §3.3, one-way), the hub keeps the last delivered value and falls back to its defaults (60 s / 30 s / 3 min). Wanted later: a manager changes them on the hub too (also offline) and the owner app shows the change. | Keep one-way for the pilot (owner, 2026-11-11); look again after the pilot. | Same design as 02a-N1 (hub → cloud config sync, conflict rule, offline edits, permission) — one foundation bump for both. |
| 03b-N2 | **Strikethrough reprint** when a line is Done after its ticket already printed (story E3-PRT edge, Z1 GAP G5). | Deferred after the pilot (owner 2026-11-12). | 03c spec row + a print task. |
| 03b-N3 | **After pilot: show dismissed vs undismissed `ticket_not_built` skips in `print-config`** (a `dismissed_at` column on `print_fold_skips`, set by `DismissPrintSkip`; today the dismiss is satisfied by the existing `alerted_at`, 03c v1.0.6 §6.12). | Deferred after the pilot (owner 2026-11-12, Q-P22a, PR #84 review). | 03c spec row + a print task (migration + `print-config` warning field). |
| 03c-F1 | **Multi-language kitchen slips (owner wish 2026-11-12)**: slip language as a setting (e.g. English, Roman-Urdu ASCII; Urdu script would need raster printing). Not built; needs its own 03c design. | Slips print English for now (owner 2026-11-12 20:42, 04 Q-17). | A later 03c design + bump (03c v1.0.8 §12.7 F-1). |

## 8. From the 04 spec (owner, 2026-11-12) — Voids + Audit known gaps

Full list with reasons: `docs/specs/04_Voids_Audit_Spec_v1.0.3.md` §12.6.

| # | Item | Decided | Where it goes |
|---|---|---|---|
| 04-G1 | **No override of a stuck pending void** — no approver reachable → that bill and the day close stay blocked. | Not in the pilot (owner Q9). | After the pilot: 01a setting + 04 bump. |
| 04-G2 | **Kitchen sees nothing while a void is pending.** | Not in the pilot (owner Q8). | 03b slot + frame if the pilot asks. |
| 04-G3 | **Remote / cloud audit view** (owner away from the restaurant). | Moved to 06 (owner K-8). | 06 G0 decides milestone A. |
| 04-G4 | Rejection reason not captured. | Not built. | 01d bump if wanted. |
| 04-G5 | Owner-editable void reasons. | Fixed codes for now (owner Q4). | 01a setting when asked. |
| 04-G6 | Approver cannot change the disposition at approve (withdraw and re-ask instead). | Owner OQ-D. | Later 04 bump. |
| 04-G8 | Wastage / staff-meal / moved-to-stock reports. | Data recorded; no report. | 05 Z report, 07, 08. |
| 04-Q12 | **Default void approver (Manager) not checked for `approve-void`** — if the owner removes it, those voids cannot be approved and the bill / day close stay blocked until withdrawn. | Accepted gap (owner 2026-11-12 15:05, "Dono rec"). | Later bump: roles API guard or warning. |
| 04-Q13 | Station-less non-deal line rules (V1 (c), V1 (d), T-3) are defensive only; no real hub writes one. | Accepted gap (owner 2026-11-12 15:05, "Dono rec"). | "No kitchen" item: 01a / 01c after the pilot. |
| 04-R1 | **Cross-module bumps approved but not applied** (F, 00, 01a, 01b, 01d, 02b, 03a). | Task 0 takes next free numbers, STOPs on conflict. | 04 build task 0. |
| 04-R4 | **05 must honour 04's four contracts** (refund_minor only, bill close refused while pending, keep the day-close guard, voided pending-weight lines). | §4.3 To 05. | 05 G0 / review. |

## 9. From the 02a / 02b client gap sweep (owner, 2026-11-12) — deferred

| # | Item | Decided | Where it goes |
|---|---|---|---|
| 02a Q-14 | **Handover result facts from 01d:** `request_alert_id`, `request_kind` on the `request_result` view and the receiver's name on `my-requests` rows. Until then the sender's device remembers its own sends; after a reload "Waiting for an answer". | Deferred (owner 2026-11-12, Rec (a)). | A later 01d bump. |
| 02a Q-15 | **`floor_ids` on `/queries/session`**, so buttons follow `my_floors` scope. Until then buttons by grant; `403 outside_scope` → "This table is outside your floors". | Deferred (owner 2026-11-12, Rec (a)). | A later 00 bump. |
| 02b Q-7 | **`option_id` in `order_lines.options_json`** (migration 0017, like 0016) for an exact "Send it as a new item". Until then the options sheet is preselected by option name. | Deferred unless name match fails (owner 2026-11-12, Rec (a)). | 02b bump + hub migration. |
| 02-F1 | **Fold with module-04 (same spec bases, same files).** Both branches bump 02b (v1.0.11 here, v1.0.10 on module-04; tests here #45–#50, module-04 #41–#44), 00 (v1.9.1 / v1.10 on v1.9), 01a (v2.4.4 / v2.5 on v2.4.3), 01b (v1.8.1 / v1.9 on v1.8; module-04's Cashier row has no `mark-served`), their README rows, and edit `apps/hub/src/orders/exports.ts` (H2 vs 04 `readOrder`) and `apps/hub/src/orders/commands/comp-line.ts` (H6 vs 04 `applyComp` line guard); cloud migrations 0013 (04), 0014 (H9), 0015 (H10). | Whichever reaches `main` second folds the other's changes into its spec files, README rows and the two code files; trial merge as soon as either is ready (owner 2026-11-12, Q-26 extended by the #103 review M1). | Integrator of the second branch (02 client / 02 hub gaps or 04). **Folded by 04 Z3 (2026-11-17, `merge/04-to-main`):** 02b v1.0.14, 00 v1.10.1, 01a v2.5.1, 01b v1.9.1, README rows, `exports.ts` (`readOrder` carries `options`), `comp-line.ts` (auto-merged: pending `value_minor` + line guard); cloud 0013 is 04's, 0014 / 0015 not on `main` yet. |

## 10. From the 03b / 03c client gap sweep (owner, 2026-11-13) — fold, open text, accepted limits

| # | Item | Decided | Where it goes |
|---|---|---|---|
| 03-F1 | **Fold with module-04 (same spec bases).** This batch bumps 03c to **v1.0.9** on `main`'s v1.0.7 (module-04 holds **v1.0.8**, MOVED TO STOCK slip, test 4b; ours test 55) and 00 to **v1.9.2** on v1.9.1 (module-04's v1.10 is on v1.9); README rows 00 / 03c; `apps/hub/src/server.ts` (04's `registerVoids` / `registerAudit` lines vs HK4 / HK5's client-dist block). Also `module-02-hub-gaps` (H1 `kds-audiences.int.test.ts`, H8 `pair-page.ts`) before HK4. | Owner 2026-11-13 (Rec (a)); the second to `main` folds the other, trial merge first. | `module-03b-hub-gaps` → `main` PR; module-04 → `main` PR. **Folded by 04 Z3 (2026-11-17):** 03c v1.0.10, 00 v1.10.1, README rows; `server.ts` auto-merged. |
| 03-Q1 (= owner ruling **Q-62**) | **01a contract vs Q-44:** the 01a v2.4.4 **§4.5 audience table** (row `BusinessDayOpened`, `BusinessDayClosed`: `station` socket = no) and test 73 ("not to station sockets") contradict Q-44, which adds station sockets (03b v1.0.8 §6.17, a second, additive registration in 03b's file). | **RULED (a)** (owner 2026-11-13 06:53 PKT): no 01a bump now; 03b v1.0.8 §6.17 records it; HK1b adds the station audience and edits the `[01a §10 #73]` assertion; the 01a markers (§4.5 row, test 73) go into the next 01a bump (module-04's v2.5 fold). **Done in 01a v2.5.1 (04 Z3, 2026-11-17).** | Next 01a bump; HK1b. |
| 03-L1 | `DeviceRoleSet` (new point / lane label) takes effect at the device's next sign-in or reconnect (Q-44). | Accepted (owner 2026-11-13). | Revisit if the pilot rebinds tablets mid-shift. |
| 03-L2 | Live Ready / placed times are the hub clock at frame receipt and names come from the sender's device or `staff-roster` (Q-55); the "screen is back" toast shows only when rows remain (Q-56); the printer card has no waiting count (Q-57). | Accepted (owner 2026-11-13). | A hub frame field (`recorded_at` / `actor_id`, end `reason`, `details.waiting`) only if the pilot needs it. |

**Process rulings that govern these builds** (recorded here; given by the owner in the integrator chat):

| Q | Ruling | Date | Where given |
|---|---|---|---|
| Q-39 | NORMAL UI task implementers run on Sonnet; reviewers stay Opus; HIGH tasks keep Opus implementers | 2026-11-12 | owner in integrator chat |
| Q-40 | 02a / 02b lanes don't wait for shell → `main`; `module-02a-client` / `module-02b-client` are brought to the `module-02-client-shell` tip once W0 is done (shell → `main` by the owner, merge commit); amends Q-30 | 2026-11-12 | owner in integrator chat |
| Q-41 | A lane may batch 2–3 consecutive small tasks into one PR (one commit per task kept), one review per PR; HIGH tasks stay their own PR | 2026-11-12 | owner in integrator chat |
| Q-59 | 02a / 02b lanes start as soon as their contracts + shell are on `module-02-client-shell` (W0.6), not after shell → `main`; the module branches are brought to the shell tip by PR right away; amends Q-40 | 2026-11-13 06:13 PKT | owner in integrator chat |
| Q-60 | Fix rounds only for BLOCKER / MAJOR; MINOR findings go to a cleanup list (`02-client-cleanup.md`; for 03b `03b-client-cleanup.md` / `03b-hub-cleanup.md`) and are fixed in close tasks (Z); money MINORs still fixed before merge | 2026-11-13 06:13 PKT | owner in integrator chat |
| Q-61 | The 03b hub-gaps lanes run in parallel with the 02 lanes as soon as the 03b spec PR is merged (owner merges promptly) | 2026-11-13 06:13 PKT | owner in integrator chat |
| Q-62 | = 03-Q1 above: **(a)** — no 01a bump now; 03b v1.0.8 §6.17 records the station-socket audience for `BusinessDayOpened` / `BusinessDayClosed`; HK1b edits 01a test 73's assertion; 01a markers in the next 01a bump | 2026-11-13 06:53 PKT | owner in integrator chat |
| Q-63 | **01c V20 frozen `sale_unit` × live `price_minor`:** an order freezes a stock item's sale unit but prices it at the live price, so changing an item's sale unit mid-day charges wrong. **(a)** no code change now; **pilot rule: don't change an item's sale unit while the day is open** (`docs/plans/02-client-manual-checks.md`); fix in the next 01c bump; the client follows the hub (frozen unit) | 2026-11-13 10:45 PKT | owner in integrator chat |
| Q-64 | **Deal part plain options** (01c V9 vs the handoff Deal frame): **(a)** follow 01c V9 — each deal part gets an "Options" button reusing the options sheet at the child position; no spec bump (the spec already says so; the handoff differs); built as task 26c2 (lane O, HIGH money, PR #180) | 2026-11-13 10:58 PKT | owner in integrator chat |

## 11. From the notification deep links spec (owner, 2026-11-18) — 01d v1.3 §3.13

Full text: `docs/specs/01d_Notifications_Requests_Spec_v1.3.md` §3.13, §12.4, §12.8. Story: `docs/stories/deeplinks-refined.md`.

| # | Item | Decided | Where it goes |
|---|---|---|---|
| DL-Q0a | **Kinds with no staff-app screen** (`station_overload`, `kds_offline`, `printer_problem`, `no_approver`). | **Ruled (a)** (owner 2026-11-18): today's tap, no deep link. | 01d v1.3 §3.13.1, §12.8 |
| DL-Q0b | **Which notifications.** | **Ruled (a)** (owner 2026-11-18): existing ones only; "food ready" is DL-F1. | 01d v1.3 §3.13, §12.8 |
| DL-F1 | **"Food ready" to waiters.** Tell the table's waiters when their food is ready, with a deep link to the line or order. This is a new alert kind, not a deep link on an existing one. | Not now (owner DL Q-0b (a), 2026-11-18): deep links cover existing notifications only. | A later spec: a new 03b kind that can use `link` (`order_line` / `order`); how it closes is for that spec. |
| DL-Q1 | **Tap on a request the viewer can answer** (void, comp, handover receiver). | **Ruled (a)** (owner 2026-11-18 09:18): open the place and glow it, then `AnswerSheet` on top; `slip_warning` answers in its LateCard. | 01d v1.3 §3.13.2 rule 4, §12.8 |
| DL-Q2 | **"Line served" as not open.** | **Ruled (a)** (owner 2026-11-18 09:18): only `ready_to_serve` treats a served order as not open; elsewhere served lines and rounds stay reachable, unfold and glow. | 01d v1.3 §3.13.1, §3.13.3, §12.8 |
| DL-Q3 | **What a notice tap shows** (all six notice kinds: `pin_use_failed`, `answered_on_requester_device`, `request_result` rejected / approved / closed, the `:also` result, `approval_receipt`). | **Ruled (a)** (owner 2026-11-18 10:05 PKT, "Theak ha jaise tm kaho"): glow the place, then the notice card with all its facts on top; not open or uncheckable → the card over the current screen. | 01d v1.3 §3.13.2 rule 5, §12.8 |
| DL-S1 | **Seen on every tap** (also a "no longer open" tap). | **Ruled** (integrator 2026-11-18, confirmed by the owner 2026-11-18 10:05). | 01d v1.3 §3.13.2 rule 3, §12.8 |
| DL-K1 | **Kiosk "Back" chip** after a deep-link navigation (the kiosk has no browser back). | **Ruled: accepted** (owner 2026-11-18 10:05). | 01d v1.3 §3.13.2 rule 6, §12.8 |
| DL-QA | **What counts as "a dialog is open"** for a banner's Open (01d §3.13.2 rule 6, M5). | **Ruled (a)** (owner 2026-11-18 13:39): a popup over the current screen (PIN step, confirm dialogs, `AnswerSheet`, `NoticeSheet`, and the like); the route screens `TableSheet` and `OrderView` (`aria-modal="true"`) are not dialogs, carry `data-route-sheet`, and a banner's Open deep-links from them. | 01d v1.3.2 §3.13.2 rule 6, §3.13.7, §12.8; tests 86, 99 |
| DL-QB | **Table lock when a deep link leaves `OrderScreen`.** | **Ruled (a)** (owner 2026-11-18 13:39): 02a's existing release on unmount — the lock is released (`ReleaseTableLock`), the draft is kept, the lock is taken again on return; the draft is not listed in `#/held`. | 01d v1.3.2 §3.13.2 rule 6, §12.8 (02a v1.1.7 §8, §6.3, §3.3); test 86 |
| DL-QK | **Banners and the kiosk Back chip over route sheets; what closing a deep-linked route sheet does** (the t1 e2e found the `TableSheet` backdrop covering the banners' Open buttons). | **Ruled (c)** (owner 2026-11-18 20:06): (1) alert banners, with their Open button, and the kiosk Back chip always sit above the route sheets `TableSheet` / `OrderView` (`data-route-sheet`); a route sheet's backdrop never blocks them; real popups (PIN, confirm dialogs, `AnswerSheet`, `NoticeSheet`) still sit above banners; rule 6 unchanged. (2) Closing a route sheet that a deep-link tap opened returns to the route where the tap started (where the Back chip leads), on every device; a normally opened sheet closes as today; the kiosk Back chip goes on that return; a start route that can no longer be shown → today's close. Coordinator ruling (2026-11-18): the close and the Back chip behave the same; from a dine-in `OrderScreen` start both go to that table's sheet `#/tables/<table_id>` ("Add items" takes the lock again), never to a dine-in `OrderScreen` without the lock; a takeaway `OrderScreen` start is returned to directly. | 01d v1.3.3 §3.13.2 rule 6, §3.13.6a, §3.13.7, §12.8; tests 100–105 |

---

## 12 Delivery / 13 Customers — waiting on people (added 2026-12-01)

| # | Question | Who | Due | Blocks |
|---|---|---|---|---|
| 12-Q20 | `lane-05/desk-qa3-fix` was never merged (its fixes landed in `859246ea`), so the old condition is void. New question: at which 05 version does the cash-desk lead declare 05 stable (desk QA closed), and on what date? After 31 Jan 2027 the pilot starts with delivery off. | Cash-desk lead | **Was due 8 Dec 2026 — chase now** | 12 BL-1 – BL-6 (all delivery money); the gate default flip |
| 12-Q20 note | **Answered 2026-12-19 by the owner:** billing is complete; 05 declared stable at v1.0.96 (`main`); the 12 billing gate is ON (12 v1.4 header). |
| 12-Q37 note | **Closed 2026-12-19 by the owner:** every rider short is approved by a manager, any amount; no threshold setting (12 v1.4 S-6). |
| 12-Q35 note | **Closed 2026-12-19 by the owner:** no limit on deliveries per trip ("jitnay marzi"); the `max_orders_per_trip` setting is removed (12 v1.4); a trip's payload stays ≤ 30 orders, as `SettleRider`. | — | — | — |
| 12-Q38 note | **Closed 2026-12-20 by the owner:** the delivery routing warnings (03b K-1 `routing_gaps`) show only at a branch whose delivery is enabled (12 v1.4 K-1, 03b v1.0.49). | — | — | — |
| 12-Q39 note | **Closed 2026-12-20 by the owner:** `SetDeliveryCharge` on a SETTLED or CANCELLED delivery → `DELIVERY_CHARGE_LOCKED` (12 v1.4 #6). | — | — | — |
| 12-Q40 | **Design round (delivery canvas, `docs/design/handoff/12/`) — owner answers 2026-12-20.** Developer's call (owner "your call"), taken as recommended: (1) a caller with an open delivery: warning with rider name and door time; add-to only while WAITING, else a new order; (2) tender "they give Rs X" at intake, printed on the rider slip as the change to bring, and the float hint; (3) area aliases on the owner page; (4) "longer than usual" when the kitchen estimate is over 25 min or rush is on; (6) an Urdu address is refused at intake (printers cannot print it); (8) "who is in today" with in-since, and back-by = out + 2 × area travel + 5 min; (10) area pause by a manager, new orders to a paused area refused; (15, not answered — developer's call) delivery rush has its own branch setting, default 10 open. **Owner:** (7) the delivery card shows the D-number, the address and the phone to everyone on the Delivery screen (callers ask by name, number or area) — supersedes 13 V-1 masking on that screen; (9) rider cash shows on the Delivery screen to whoever uses it; (11) rider slip reprint any time before and after dispatch, no permission, every reprint audited; (13) kitchen / Pass shows Paid, Not paid, Cash at the door; (14) charge presets come from the charge rules; (16) every short goes to a manager (12-Q37), the SettleShort frames are corrected; (17) bank transfer is a door mode like the wallets; (18) rider slip adds customer name, delivery charge line, promised time, "bag n of m"; (20) Insight lives in the owner view, late = 10 min past the promise; (21) blacklist reason "wrong address" added; (22) Write off on the rider-debt screen (manager). **Owner, second pass:** (5) the hub being down is the restaurant's problem, not the product's: no offline delivery flow is built; 12 v1.4 stays (a queued delivery → `not_queueable`), the OrderOffline frame is dropped; (12) a cashier may switch an unpaid prepaid delivery to COD (a blacklisted customer still needs the cash-once permit), audited; (15) developer's call accepted. **Later (owner TODO):** (19) settling a rider on a tablet; settle stays on the counter for now. | owner | — | 12 v1.5, 13, 03c, 02b, 07 |
| 12-Q41 | Came-back sheet tick "Ask a manager to blacklist this number" (CameBackWhy; G-B15): should it **send a request** to `blacklist-customer` holders (a no-block alert kind, 01d), or stay **text only** as 13-Q12 has it? 12 v1.5 keeps text only until answered. | owner | before 11b's came-back sheet | 12 v1.5 §8; 13 B-1; 01d |
| 12-Q41 note | **Closed 2026-12-20 by the owner ("your call" → developer's call):** the tick sends a real manager request, kind `blacklist_request` (12 v1.5 DR-16; test 80). | — | — | — |
| 12-Q42 | **Insight in the owner view** (owner 12-Q40 (20)): 07 is cloud-side and receives no delivery facts today. Which path: (a) a per-day delivery summary in the hub→cloud day sync (orders, trips, late, came-back reasons, shorts by rider, by area), or (b) a hub page in Manager tools after all? Needs the sync contract (00 / 07) before any row. | owner + lead | before an Insight row | 12 v1.5 §4.3a; 07; 00 sync |
| 12-Q42 note | **Closed 2026-12-20 by the owner:** Insight is deferred, **owner: required, later**; the sync path is designed then (12 v1.5 §12.3). | — | — | — |
| 12-Q43 | **Riders "in today"**: no staff attendance exists, so 12 v1.5 DR-2 takes "in since" = the rider's first dispatch of the day and lists the others as "not out today". Does the owner want a manual **In / Out** roster on the board (a new command and event)? | owner | after the pilot is fine | 12 v1.5 DR-2 |
| 12-Q43 note | **Closed 2026-12-20 by the owner:** a real rider attendance list — `SetRiderAttendance` mark in / out at the counter (12 v1.5 DR-15; test 79). Follow-up 12-Q45. | — | — | — |
| 12-Q44 | Rider slip frame (Slips) also prints the **order note** ("NOTE: Call at the gate"); the owner ruled name, charge line, promised time and bag n of m (12-Q40 (18)) but not the note. Print the note too? | owner | before 03c DR-9 goldens | 12 v1.5 DR-9; 03c v1.0.40 |
| 12-Q44 note | **Closed 2026-12-20 by the owner:** yes, the rider slip prints the order note (12 v1.5 DR-9, 03c v1.0.40; test 81). | — | — | — |
| 12-Q45 | **Rider attendance rules (12 v1.5 DR-15):** (a) must a rider be marked **in** before DispatchTrip can send him (today R-1 does not check attendance)? (b) may a rider with an open trip (OUT keys) be marked **out**? 12 v1.5 checks neither until answered. | owner | before task 11b's Riders list | 12 v1.5 DR-15, R-1 |
| 12-Q45 note | **Closed 2026-12-20 by the owner ("your call" → developer's call):** (a) a rider must be marked in to be dispatched (`RIDER_NOT_IN`); (b) a rider with an OUT / DELIVERED key or an open float cannot be marked out (`RIDER_ON_TRIP`); a CAME_BACK key does not block (12 v1.5 R-1, DR-15; tests 79b, 79c). | — | — | — |
| 12-Q46 | **ReprintRiderSlip's permission (12 v1.5 #13, DR-6):** the spec says `take-order` **or** `dispatch-delivery`. A command declares one permission; "either of two" needs the command on 00 H-3's `HANDLER_CHECKED_COMMANDS` list (a foundation bump, as 12 v1.3 row H-1 did). Built with `take-order` only (Owner, Manager, Cashier, Order taker hold it). Bump the foundation for the `or`, or keep `take-order`? | owner | before a custom dispatch-only role exists | 00 H-3, 12 v1.5 #13 |
| 12-Q46 note | **Closed 2026-12-20 by the owner** ("koi b ho nikal sky print", "koi b print kar sky"): ReprintRiderSlip may be run by anyone signed in, no permission; every reprint audited. Built as `permission: 'any-staff'` (00 Hub Platform & Access v1.24 row H-A1, `ANY_STAFF_COMMANDS`). | — | — | — |
| 12-Q47 | **DR-12 "totals" (developer, 2026-12-20):** 12 v1.5 DR-12 says "lines and totals" but 02b §6.18b, which DR-12 builds unchanged, returns no prices (the cart reprices from config, D25). Built as 02b: no totals. Should the "Ordered before" card show each past order's amount (e.g. a `total_minor` per visit, a 02b bump), or only items? | owner | — | 02b §6.18b, 12 DR-12 |
| 12-Q47 note | **Closed 2026-12-20 by the owner:** the "Ordered before" / past-order cards show **no amount** — items only, as built (02b §6.18b unchanged; Repeat prices the lines from today's menu). | — | — | — |
| 12-Q48 | **DR-16 note (developer, 2026-12-20):** 12 v1.5 DR-16 says an approved blacklist request copies the came-back note onto the new 13 entry. 01d §3.5 runs a request's `apply` on a read-only view (enforced), so `customer_texts` cannot be written there: built with the entry's `has_note: false` and the note kept on the delivery (`delivery_texts`, shown with the delivery). Options: (a) keep it so; (b) 01d gains a post-answer write hook for hub-state texts (01d bump); (c) the entry's note is read from the delivery's came-back note (13 read change). | owner | — | 12 DR-16, 13 v1.2 DR-16, 01d §3.5 |
| 12-Q49 | **Waiter / rider reach a delivery to reprint its slip (QA 2026-12-20 bug 17):** 12-Q46 says anyone signed in may reprint (ReprintRiderSlip `any-staff`, 00 HPA v1.24), but a waiter or a rider has no Delivery screen (12 S-1: the screen needs `take-order` or `dispatch-delivery`), so they cannot open a delivery. Options: (a) **recommended** — a small "Find a delivery → Print slip again" entry in the staff menu for every signed-in person: type the D-number, see only D-number, area and state (no phone, no address, no money — those stay with the Delivery screen, 12 DR-2), press Print slip again (#13); (b) give waiter / rider the Delivery screen read-only (shows phone, address and rider cash to them, against DR-2's "contact only on a Delivery-screen device"); (c) keep it as it is: the waiter or rider asks the cashier, and narrow 12-Q46's wording to "anyone who can open the delivery". Nothing built until answered. | owner | before the pilot | 12-Q46, 12 S-1, DR-2, DR-6 |
| 12-Q50 | **An Urdu order note on a delivery (QA 2026-12-20 bug 4):** QA expected the order note ("Order note", the cart note printed on the kitchen ticket) to be refused in Urdu like the address. It is accepted by design: 03c v1.0.24 PQ2-1 prints the note's printable part plus the bold line `NOTE IN URDU - SEE SCREEN`, and the kitchen reads the screen (KDS / Pass). The rider slip does **not** print this note — it prints the delivery's own rider note (`delivery.note`), which is refused in Urdu (DR-10, step-8 F-m7) and now stops at its field (QA bug 5). Options: (a) **recommended** — keep it (the kitchen has a screen); (b) refuse Urdu in the order note for delivery orders only (a DR-10 widening, client + hub). | owner | — | 12 DR-10, DR-9, 03c PQ2-1 |
| 12-Q51 | **The cash-once permit card (blacklisted_cod) shows no order or total (QA 2026-12-20 round 2 bug 36):** its details are fixed by 12 D-1 (masked name, open entries as `quantity`, newest reason code), so the manager sees "Quantity ×1, Other" and no amount. The request can be raised before the order exists (new order at intake), so there is not always a D-number. Options: (a) **recommended** — add `amount` (the cart total at the ask, ≤ the order) and, when the order exists, the D-label in the display's `table_code` (12 spec row + `AlertRaised` details are already `AlertDetailsBase`, so `amount` needs no event version; client card label "open entries" instead of "Quantity"); (b) keep it. The void / comp request cards now name the D-number (bug 36 fix, 12 ID-1). | owner | before the pilot | 12 D-1, DR-7, 01d |
| 12-Q49 note | **DECIDED 2026-12-20 23:48 by the owner** ("delivery screen jisky pass ho wohi nikal saky skta ha obviously"): only whoever has the Delivery screen may print a slip again — the person holds `take-order` or `dispatch-delivery` (12 S-1, Q1). Replaces 12-Q46. Built: 00 HPA v1.25 H-B1 (withdraws `'any-staff'`), H-B2 (`ReprintRiderSlip` handler-checked); 12 v1.6 #13 QA marker. No staff-menu entry (option (a) not taken). | — | — | — |
| 12-Q50 note | **DECIDED 2026-12-20 23:48 by the owner** ("okay theak ha"): keep it — an Urdu order note is accepted; the kitchen ticket prints `NOTE IN URDU - SEE SCREEN` (03c PQ2-1). The rider note stays refused in Urdu. Nothing to build. | — | — | — |
| 12-Q51 note | **DECIDED 2026-12-20 23:48 by the owner** ("theak ha"): option (a) — the cash-once permit card shows the amount, and the D-number once the order exists. Built: 12 v1.6 #7 QA marker (`order_id`, `amount`; identifier "D12 · <masked name>" — not `table_code`, which the card reads as a table), 01d v1.3.45 D-1 marker; answer card labels "Open entries" / "Order total". | — | — | — |
| 12-Q52 | **A language choice on the staff sign-in screen (QA 2026-12-20 bug 25):** the sign-in screen keeps the last person's language; QA asked for a switch before sign-in. No spec row allows one. **DECIDED 2026-12-20 23:48 by the owner** ("nahi jaisa ha waisa hi rehnay do"): no change — no switch on sign-in. (Written as 12-Q50 on lane qa-ui; renumbered 12-Q52 at merge, one entry.) | — | — | 05a, 12 bug 25 |
| 05-Q1 | **Final bill sent later (05 v1.0.101):** may a "Final bill" (system only) invoice be sent to the authority later (e.g. a "Send to PRA" action on a closed invoice)? **Recommended: not now.** The B20 adapter submits at close only, and a later submit changes the invoice's fiscal state after its receipt was printed. If wanted, a later 05 row "SubmitLater" (permission, audit, reprint with the number). | owner | before FB build step 3 | 05 FB-1, FB-2, B20 |
| 05-Q1 note | **Closed 2026-12-20 by the owner: yes** — a Final bill can be sent to the authority later (05 FB-10 `FiscalizeLater`, permission `fiscalize-invoice-later`). | — | — | — |
| 05-Q2 | **Approval for an override:** should "Final bill" over a Final-with-PRA default be requestable by a cashier with a manager's approval (a `requires_approval` grant and a request kind), or allowed-only? **Recommended: allowed-only** (owner and manager close it themselves). The till hides the button from others. | owner | — | 05 FB-1, FB-5, 01b FB-P1 |
| 05-Q2 note | **Closed 2026-12-20 by the owner: approvable** — the owner sets allowed or "ask a manager" per role (05 FB-5, request kind `close_system_only`). | — | — | — |
| 05-Q3 | **Returns and reopen:** a credit (reopen, return) copies the original's choice (FB-2), so a return of a system-only invoice is system only and a return of a sent one is sent as a credit. A reopened bill's **new** close chooses again. **Recommended: as written.** | owner | — | 05 FB-2, FB-t4 |
| 05-Q3 note | **Closed 2026-12-20 by the owner: as written** — a PRA bill is never edited; any change is a new authority entry (credit + new invoice). | — | — | — |
| 05-Q4 | **Payments at a fiscal branch:** today `AddPayment` refuses a mode with no authority code on a branch whose adapter is on (H7-4), before the close's choice is known. Keep it (the cashier must use an authority-coded mode even for a Final bill), or move the check to a Final-with-PRA close only? **Recommended: keep it for now.** Every pilot mode has a code, and moving it touches `payments.ts` and the desk's pay flow. | owner | — | 05 FB-1, H7-4, H8-3 |
| 05-Q4 note | **Closed 2026-12-20 by the owner** — take the payment; at close "Final with PRA" is greyed and only "Final bill" closes that bill (05 FB-1, FB-11). | — | — | — |
| 05-Q5 | **Default per order type:** `fiscalize_by_order_type` becomes the default button (FB-1). Should the owner instead pick one branch-wide default? **Recommended: keep per order type.** No data change, and the existing setting keeps its meaning for a close without the field. | owner | — | 05 FB-1, BL-5 |
| 05-Q5 note | **Closed 2026-12-20 by the owner** — the owner sets the default button per order type on the owner Billing page (05 FB-1). | — | — | — |
| 12-Q21 | Does the branch's tax authority (PRA for Lake City) accept a COD delivery's invoice issued at settle, hours after the customer got the food? If not, 12 OQ-11's "Rider to collect" close at dispatch is specified. | Owner → PRA / tax adviser | before the gate date | 12 §3.10, BL-5 |
| 12-Q3 note | **Closed 2026-12-08 by owner 12-Q31:** every delivery return refunds in cash (05 v1.0.50 S8). | — | — | — |
| 13-Q2 note | Address text is hub-only (`customer_texts`); when cloud sync (06) comes, addresses need their own encrypted copy to reach other branches. | 06 spec | when 06 starts | 06 |

## 12/13 lanes — lead answers 2026-12-18 (origin/main @ c56c4516)

| # | Answer | Effect |
|---|---|---|
| 12-Q20 | 05 **not** declared stable (v1.0.96); gate stays off; cut-off 31 Jan 2027 | 12 tasks 1–8 and 13 tasks 1–9 start now; 12 tasks 9–10 wait |
| Hands-off | 10 Hub Appliance lanes touch billing (`lane-10/invoice-floors`, 05 v1.0.97, hub 0046); invoice numbering files hands-off; check `git log origin/lane-10/*` before touching a billing file | plan notes |
| Design | handoff (195 frames) is with the owner, not in the repo; 94 frames PROPOSED | client task 11 waits; PROPOSED frames need spec rows first |
| Numbers | next free: 05 v1.0.98, 02b v1.0.68, 01d v1.3.43, 03b v1.0.49, 03c v1.0.39, 05a v1.0.15, 01a v2.21, 01b v1.20, 04 v1.0.12, Foundation v1.22, 00 HPA v1.23, 03a v1.2.26, 02a v1.1.37, 07 v0.9.13; hub 0047, cloud 0034 | 12 v1.3, 13 v1.0 headers |
| Tax | owner to confirm the real rates (QA27 said 16 % / 5 %, owner later said 8 %); do not touch tax rules | no tax change in 12 / 13 |
| Pilot date | owner to confirm; plan on 28 Feb 2027 | plans use P = pilot slice, no date pressure |
| Base | `origin/module-02b-tk` (37 docs commits behind `main`; wait for "tk synced") | lanes merge `origin/module-02b-tk` before every push |

