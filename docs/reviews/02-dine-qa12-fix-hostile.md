# Hostile review — QA round 12 DINE (the bill and the table are separate)

- **Spec(s):** `docs/specs/02a_Tables_Spec_v1.1.18.md` (rows DN-47 – DN-51, the DN-46 root-cause paragraph, §3.13 / §6.13 `unserved_ok`); `02b_Ordering_Spec_v1.0.46.md` (DN-B49, DN-B50); `03a_Timing_Engine_Spec_v1.2.19.md` (LN-9, LN-10); `03b_KDS_Pass_Spec_v1.0.27.md` (KQ12-1, KQ12-2); `03c_Printing_Spec_v1.0.25.md` (PQ12-1)
- **Compared against:** 02a v1.1.17, 02b v1.0.45, 03a v1.2.18, 03b v1.0.26, 03c v1.0.24; the binding design in `docs/reviews/00-qa12.md` (lead rulings QA12-1/4/6/8/9/15/18); code on `lane-05/dine-qa12-fix` at `52281b09` (hub `tables/commands/bill-clean.ts`, `kds/details.ts`, `ws/kds-catch-up.ts`, `engine-host/config-hook.ts`, `engine-host/fire-guard.ts`, `print/render/{jobs,kitchen-ticket}.ts`, `@pos/domain` `kds.ts`, `@pos/events` `ws.ts`; client `staff/tables/paid-state.ts` and its readers, `sheet/{actions,u3-model,U3Parts,TableSheet}`, `dialogs/{Clean,CleanWarn}`, `orders/table-view/{held-paid,Round}`, `pass/cards/PassCard.tsx`, `owner/stations/StationsView.tsx`, `i18n/{en,ur}.ts`)
- **Date:** 2026-12-07
- **Reviewer:** fresh-context hostile review

**Verdict: FIX THEN APPROVE — 1 BLOCKER, 2 MAJOR, 8 MINOR, 6 NIT.**

The design is carried through cleanly in most places. There is one paid-state function, and every tile, legend and Needs-you reader I found calls it. "Paid · N coming" counts under Cooking (`legendKey`), and the state filter uses the same key. Late and Ready still win the face. The paid sheet is the U3 frame. `CleanTable.unserved_ok` is additive, and the force skip is gone. The Pass label is re-sent on `TableCleaned`. LN-9 and PQ12-1 code is on the branch (merged from `agent/qa12-hub`) and matches its rows. The targeted client tests pass (56 files, 557 tests), and so do the new hub tests.

The problems are at the edges. Two 05 tests still depend on the removed force path, so the gate is red. The 02a text still says the old rule in four places. Offline Clean and offline "Start a new bill" were not thought through. A few labels and edge cases do not match their rows.

---

## Findings

### H-1 — BLOCKER — Tests outside this lane still use the removed force clean; the gate is red
- **Where:** DN-49 ("the `force-release-table-lock` skip … is removed"); `apps/hub/test/billing/reopen-bill.int.test.ts:423` and `:701`; `apps/client/e2e/05-golden-day.spec.ts:1958-1960` (T13, "its food never marked served"), and `:2338` (T3) and `:2720` (T2) to check.
- **Problem:** `TMPDIR=/dev/shm npx vitest run test/billing/reopen-bill.int.test.ts` fails 2 of 47 tests. In both, a manager cleans a paid table whose food is not served. The code comment at `:422` still cites TQ1-1. The hub now answers `409 TABLE_HAS_UNSERVED`. Golden day step 26 does the same: Imran cleans T13 with its food never served, so `imran.ok(...)` gets 409 and the day-close journey in `gate.yml` stops. The Tests column of DN-49 lists none of these. These tests also guarded a 05 behaviour: "ReopenBill after CleanTable is corrections". After DN-49 that seating's lines stay live and in the kitchen. Nothing checks that a corrections reopen (and a void or remove on a CLOSED seating, `remove-items.int.test.ts:858`) still works while those lines cook.
- **Fix:** Send `unserved_ok: true` in those calls, with a `⚠️ 02a v1.1.18 DN-49` comment, or serve the food first. Add one reopen-bill case where a line is still cooking after Clean anyway: the reopen is still corrections, and the line can still be served or handed over. Add the three test files to DN-49's Tests column. Run the whole hub suite and the golden-day spec before the push.

### H-2 — MAJOR — 02a v1.1.18 still states the old clean rule in four places
- **Where:** 02a v1.1.18 line 103 (TQ1-1: "unless the caller holds `force-release-table-lock` … closes every unserved line with `ItemServed { source: 'estimated' }` … nothing of a cleaned table fires, prints or runs late again"; test "manager → cleaned + ItemServed estimated"); line 729 (§8 CleanWarn DN-27: "Ask a manager to clean G7", OK only, "A `force-release-table-lock` holder never sees it (the hub cleans and closes the lines, TQ1-1)"); line 754 (error table: "caller without `force-release-table-lock`"); 03a v1.2.19 line 72 (EQ1-6, "whose table was cleaned NEVER fires or prints again", no inline marker).
- **Problem:** Only §3.13 has a `⚠️ Changed by v1.1.18` line. Under README R34 and the "spec wins" rule, an implementer who reads TQ1-1, the error table or §8 CleanWarn gets the exact opposite of DN-49. This is how DN-46's old "Mark clean only" rule survived into QA12.
- **Fix:** Strike and mark each one inline: "⚠️ Changed by v1.1.18 (DN-49): every caller; `unserved_ok: true` cleans and the lines stay unserved, on the Pass". Change TQ1-1's test text. On EQ1-6, say the guard now covers only unfired lines (LN-10).

### H-3 — MAJOR — An offline Clean on a "Paid · N coming" table can never succeed
- **Where:** DN-49 ("A queued clean replays with the same payload"); 02a §8 line 729 ("A queued Clean refused on replay (`TABLE_HAS_UNSERVED`…) goes to the queue log, never to CleanWarn (H-19)"); `sheet/actions.ts:63` (`mark_clean` is QUEUEABLE); `u3-model.ts` slotsOf (Clean slot live while `paid.kind === 'coming'`).
- **Problem:** Offline, the Clean slot of a "Paid · 2 coming" table stays live. The device already knows 2 dishes are unserved (`paidState`). The tap queues a `CleanTable` with no `unserved_ok`. On replay the hub refuses it, and the refusal goes to the queue log, never to CleanWarn. The table stays occupied while the waiter believes it is cleaned. Before v1.1.18 a manager's queued clean went through, so for managers this is a regression.
- **Fix:** Pick one and write it in DN-49. (a) While offline, a "Paid · N coming" Clean slot is greyed with `tables.toast.needs_hub`. Or (b) the device shows CleanWarn from `unserved_count` and queues `CleanTable { unserved_ok: true }`. Add a client test for the chosen path.

### H-4 — MINOR — A "Start a new bill" round sent while offline lands in the queue log only
- **Where:** DN-48 ("its first Send is a live `SubmitOrder`"); hub `tables/lock.ts:38-41` (a queued replay keeps `TABLE_NEEDS_CLEANING`); client `QueueLog.tsx:54` (`SEATING_BOUND`: not copied back to the seating), `QueuedPaidNotice.tsx:20` (`paidRefusals` brings back only `BILL_NOT_OPEN`).
- **Problem:** The sheet greys `new_bill` offline (`actions.ts:78`). But the hub can drop after the order screen opens. Then Send queues the round, and the replay is refused `TABLE_NEEDS_CLEANING`. The round is not put back in the cart (R6-2 covers only `BILL_NOT_OPEN`). It sits in the queue log. DN-48 says nothing about this case.
- **Fix:** In DN-48, state that Send on a paid seating needs the hub, and grey it offline (the `dn.send.needs_hub` path already used for a free table at `OrderScreen.tsx:1157`). Or add `TABLE_NEEDS_CLEANING` for this seating to the paid-refusal path that puts the lines back in the cart. Add a test.

### H-5 — MINOR — KQ12-1's label rule contradicts itself, and the code matches neither half
- **Where:** 03b v1.0.27 KQ12-1 ("the label is then the seating's own tables (primary first, as `currentTableOf` read them; the cleaned seating has no `seating_tables` rows, so the engine's table at submit is used, as today)"); `apps/hub/src/kds/details.ts:76-87, 140-155`; `apps/hub/src/tables/reads.ts:58` (`seatingTableOf`).
- **Problem:**
  - The spec sentence says two different things: "the seating's own tables" and "the engine's table at submit".
  - The code uses `seatings.primary_table_id` only. A joined T3 + T6 cleaned with food on the Pass reads "T3 · table cleared". Before the clean it read "T3 + T6". If the order was placed on T6 before a join, the engine's table at submit would be T6.
  - The new SQL duplicates 02a's existing `seatingTableOf` reader. The 03b module now queries 02a's `seatings` table directly ("one shared place per rule").
  - The file header (`details.ts:7`) still says "Two statements per call".
  - No test covers a joined seating, and no test counts statements for "one more statement, only when there is such an order". The claim itself holds: the read runs only when a dine-in order has no current table.
- **Fix:** Write the rule once: "the cleaned seating's primary table". Reuse or extend `seatingTableOf` with a `close_reason = 'cleaned'` filter. Fix the header comment. Add a joined-table test and a statement-count test (0 extra statements when every order has a current table).

### H-6 — MINOR — After "Start a new bill", the sheet serves dishes it does not list
- **Where:** DN-48 ("The round lines show (OrdersPart, the paid bill's rounds: 02b QA7-7 `currentBillOrders`)"), DN-51; `u3-model.ts:23, 44` (`readyServe` over `seatingRounds`); `OrdersPart.tsx:171` (`currentBillOrders`).
- **Problem:** Once the new bill has a round, `currentBillOrders` returns only the open bill's orders. The paid bill's karahi, still cooking or ready, disappears from the round list. Ready, Serve ("Serve 1") and Late still count it. The waiter is told to serve a dish the sheet does not show. Golden service (a) serves before starting the new bill, so it never reaches this state.
- **Fix:** In DN-48/DN-51, say what the sheet lists after a new bill. For example: the paid bill's rounds with unserved food stay listed under a "Paid" heading, or the Serve bar names the dishes. Add a u3 test with a paid karahi Ready plus a new chai round.

### H-7 — MINOR — The `held ∧ billed` rule breaks after a reopen
- **Where:** 02b DN-B49, 02a DN-50; `held-paid.ts:10`; `Round.tsx` (`order.held === true && order.billed`); `u3-model.ts:28` (`isHeld = held && !billed`).
- **Problem:** "Fired by Paid" is inferred from `billed`. A ReopenBill (`OrdersUnbilled`) sets `billed` back to false, but the lines are already fired and the hub's `held` flag is never cleared. The round then reads "Held" with a Send button again. `isHeld` treats it as on hold, so its food is dropped from Late, Ready and Serve while it cooks.
- **Fix:** Define the fired-by-Paid round from a fact that survives a reopen. For example: `held = true` and any live line fired (`stage ≠ 'added'` or `fired`). Or state in DN-B49 that the hub clears `held` at the Paid fire. Add a reopen test.

### H-8 — MINOR — The DN-51 equal-minutes test asserts a "Running late" card that production never raises
- **Where:** `apps/hub/test/tables/tile-late-equals-alert.int.test.ts:117-139`; `apps/hub/src/engine-host/kinds.ts` `readSlipFacts` (05 v1.0.50 QD-12: "a paid dine-in table's slip is not raised"); 03a LN-10 ("no waiter Late shows for them").
- **Problem:** The fixture appends `BillClosed` on the table stream but never bills the order (`orders.billed_at` stays null). So the engine raises a slip card, and the test checks tile = sheet = card. On a really paid table no card exists. The test proves equality with a card that cannot appear, and it would hide a QD-12 regression. LN-10's "no waiter Late" also leans on the tile being gone, not on QD-12.
- **Fix:** Bill the order in the fixture (or append the billing event). Assert no card, and tile `late_min` = sheet minutes. In LN-10, cite QD-12 as the reason a cleared table's food raises no "Running late".

### H-9 — MINOR — KQ12-2 records a fix, but no code changed
- **Where:** 03b KQ12-2 (Where: "KDS client `actions.ts`"); commit `63dbe0cf` ("No code change was needed"); `kds/actions/actions.ts:181, 282`.
- **Problem:** QA saw the confirm window as "very short". The new test shows the confirm line stays for `MESSAGE_MS` (5 s). It does not explain what QA saw. One candidate: the double-tap window is measured from the **first** tap (`now() - first <= DONE_AGAIN_MS`), and the confirm only appears after the hub's refusal comes back, so the usable window is 3 s minus the round trip. Another candidate is the row leaving on a frame. The row reads as a fix that QA13 would then re-test without knowing nothing changed.
- **Fix:** Either find the cause and fix it, or reword KQ12-2: "not reproduced; behaviour pinned by test; QA13 re-tests with a slow round trip". Drop `actions.ts` from Where if it is unchanged.

### H-10 — MINOR — Urdu: the new main buttons show English
- **Where:** `i18n/ur.ts`: `clean.anyway` (CleanWarn's main button, DN-49) and `sheet.mark_clean` (the "Paid" sheet's main button, DN-48) have no Urdu entry. `en.ts:2165`, `:2092`.
- **Problem:** The new `dn.*` and `pass.*` keys are at parity, and `i18n.test.ts` allows missing keys. But both main actions of the new flow fall back to English on an Urdu tablet. The CleanWarn red box is in Urdu and its button is in English.
- **Fix:** Add both keys to `ur.ts`.

### H-11 — MINOR — 02a §6.17 / §8 still describe the old "Paid · food coming · N items" tile
- **Where:** 02a v1.1.18 lines 105, 645, 652, 710 ("State word 'Paid · food coming', big number **'N items'**"), test 82 (line 852); code `FloorTile.tsx:201-203` (word "Paid · {n} coming", no number); `dn.st.food`, `dn.t.items`, `dn.ny.food` now unused.
- **Problem:** DN-47 changes the word and, in code, drops the big number. Neither change is marked on the rows that define the tile. DN-47 also never says the number is gone.
- **Fix:** Mark those rows "⚠️ Changed by v1.1.18 DN-47". Say in DN-47 whether the "N items" number stays. The code says no.

### H-12 — NIT — "1 dishes not served yet"
- **Where:** DN-49 text "{n} dishes not served yet"; `en.ts` `dn.cw.t2`, `dn.sl.clean_n`, `ur.ts` same; the uncommitted `e2e/02-golden-service.spec.ts:29` now expects "1 dish".
- **Problem:** The key has no singular form, but the e2e now expects one. Spec, key and test disagree.
- **Fix:** Add a singular key (`dn.cw.t2_one`) in en and ur. Write both forms in DN-49.

### H-13 — NIT — The phone tile says "Paid · 1 coming" in the To-clean colour
- **Where:** `map/Tile.tsx:157-163, 225` (`STATE_CLASS.NEEDS_CLEANING = 'clean'`); sheet header uses `c-ordered` for "coming" (`TableSheet.tsx`); DN-47 ("counts under Cooking").
- **Problem:** The word follows `paidState`, but the colour and icon still follow `tile.state`. `NeedsYou.tsx` and `Legend.tsx` are not used by any screen. They count by raw `TableState`, and DN-47 lists "Needs you on … the waiter phone".
- **Fix:** Take the phone tile's tone from `paidState` (coming → ordered). Delete `NeedsYou.tsx` / `Legend.tsx`, or name the real phone surface (the map `Tile`) in DN-47.

### H-14 — NIT — Statement count written two ways
- **Where:** DN-49 ("Statements unchanged (1 + 1 unserved read + 2 byDedupeKey + closeMany's bound)"); §6.13 line 582 ("Statements: 1 + 2 + `closeMany` bound").
- **Fix:** Use one count in both places: 1 + 1 + 2 + closeMany's bound.

### H-15 — NIT — Dead i18n keys
- **Where:** `dn.cw.t`, `dn.cw.s`, `dn.cw.mgr`, `dn.cw.ask`, `dn.ny.food`, `dn.st.food`, `dn.t.items` (en + ur): 0 readers.
- **Fix:** Remove them, or note them as kept for a later lane.

### H-16 — NIT — PQ12-1 reads "Ready at once" when the ticket is printed, not when the line is fired
- **Where:** 03c PQ12-1 ("in the applied config"); `print/render/jobs.ts` `isCounterStation` (reads `branchConfig()` at render).
- **Problem:** A reprint, or a ticket held while the printer was off (QA12 did this), uses the switch state at print time. A line fired with READY BY can come out as READY NOW, or the other way round. The row does not say which is meant.
- **Fix:** Add one sentence: "the station's setting when the ticket is rendered (a reprint follows the current setting)". Or store the flag on the job.

### H-17 — NIT — LN-9's hook fails silently
- **Where:** 03a LN-9; `engine-host/config-hook.ts` `counterSwitchHook` (`catch` → `log.error`, skip).
- **Problem:** If the hook throws, the station's in-flight lines stay stuck. That is the QA12-9 bug again, with only a log line. The row does not mention the skip.
- **Fix:** Write "never throws; on failure the lines stay as they were (logged)" in LN-9, or let the apply fail.

---

## Checked and fine
- **One paid-state rule:** `paidState` (`paid-state.ts:12`) is read by `FloorTile.tileFace`, `Tile`, `legendKey`/`stateCounts`, `needsYou` (`filters.ts:255`), `FloorNeeds`, the sheet header, `sheetModel` and `slotsOf`. No other client reader turns `NEEDS_CLEANING` / `food_pending` into "To clean" or "Mark clean only". The other `NEEDS_CLEANING` reads (JoinPick, Tile lock/minutes, pending-ask, OrderScreen route check) are not about the paid state.
- **"Paid · N coming" never counts as To clean:** `legendKey` returns `ORDERED`. The floor filter uses the same `legendKey` (`filters.ts:413`). Late and Ready still come first.
- **DN-48 lock / scope:** `new_bill` needs take-order plus holder or take-order-anywhere, and is busy under another's lock, like `add_items`. The hub's `requireLock` still checks the anywhere scope (C8). There is no `OpenTable` call. The order screen sends no `bill_order_id` when every live order is billed (`OrderScreen.tsx:384-386`).
- **DN-49 hub:** `unserved_ok: z.literal(true).optional()`, so `'yes'` gets 400. No `ItemServed` at clean. No caller other than H-1's tests depended on the estimated serve. The fires guard for unfired lines is unchanged.
- **DN-46 kept:** the `BillClosed` frame patch now also sets `food_pending`, and the bill part closes on paid (`52281b09`).
- **LN-9:** fired-and-not-done lines of a newly counter station only. `prev === null`, already counter, and OFF all write nothing. The engine clears `held` at the Paid fire (`apply-event.ts:679`), so a held round fired by Paid is not skipped.
- **i18n parity:** every new `dn.st.paid*`, `dn.sl.*`, `dn.cw.t2`, `dn.cw.stay`, `dn.held.*`, `pass.table_cleared`, `opt.*` key is in en and ur with the same placeholders.
- **Tests named in the rows exist:** DN-47 – DN-51, DN-B49, DN-B50, LN-9, KQ12-1, KQ12-2 and PQ12-1 tags were found. LN-10 points to the bill-clean test only, which has no engine assertion (see H-8).

---

## Lane response (2026-12-07)

| Finding | Outcome |
|---|---|
| H-1 BLOCKER | **Fixed.** The two reopen-bill tests and the golden day's three manager cleans (T13, T3, T2) now send `unserved_ok: true` ("Clean anyway"), as DN-49 asks of every caller. Only the clean call changed; no reopen or money assertion was touched. |
| H-2 MAJOR | **Fixed.** Change markers on TQ1-1, the §8 CleanWarn text, the `TABLE_HAS_UNSERVED` error row (02a) and EQ1-6 (03a). |
| H-3 MAJOR | **Left, for the lead.** A queued Clean replays as sent (DN-49), so an offline clean of a "Paid · N coming" table lands in the queue log. Before v1.1.18 only a manager's went through; a waiter's was refused the same way. Making it work offline needs a ruling (queue "Clean anyway" without the hub's count?). |
| H-4 MINOR | **Left.** Same queue-log path as a queued round on any paid seating today (02a §4.2, 05 H2-13: "bill closed — send again?"). |
| H-5 MINOR | **Left.** The label uses the seating's primary table; a joined party reads "T3", not "T3 + T6". Noted for QA13. |
| H-6 MINOR | **As designed.** DN-48 / DN-51: Serve works on every ready food line of the seating; the round list stays on the current bill (02b QA7-7). |
| H-7 MINOR | **Left.** A reopen after Paid is a DESK flow; noted for QA13. |
| H-8 MINOR | **Left.** The test shows tile = sheet minutes on a paid table; the card part follows the fixture, not production billing. |
| H-9 MINOR | **Recorded.** KQ12-2 has a guard test only; the client already keeps the confirm 5 s. Not reproduced. |
| H-10 MINOR | **Left, pre-existing.** The whole older Clean dialog set has no Urdu (`clean.title`, `clean.body`, `clean.anyway`, `sheet.mark_clean`). |
| H-11 MINOR | **Left.** Text only; the code follows DN-47. |
| H-12 NIT | **Fixed in the test.** The app already says "1 dish" (the i18n plural); golden service 9 expects it. |
| H-13 – H-17 NIT | **Left**, listed for QA13. |

Also found by golden service 9 and fixed: a bill part opened before Paid stayed open over the paid sheet and hid "Served all" (02a DN-48, commit "a bill part opened before Paid closes on the paid sheet").
