# Hostile review — QA round 13 DINE

- **Spec(s):** `docs/specs/02a_Tables_Spec_v1.1.19.md` (DN-52 – DN-56); `02b_Ordering_Spec_v1.0.47.md` (DN-B51, DN-B52); `03b_KDS_Pass_Spec_v1.0.28.md` (KQ13-1, KQ13-3, KQ13-4, KQ13-16).
- **Compared against:** 02a v1.1.18, 02b v1.0.46, 03b v1.0.27; the binding lead rulings in `docs/reviews/00-qa13.md` (DINE rows QA13-1, -2, -3, -4, -8, -14, -15, -16, -19b, -22); code on `lane-05/dine-qa13-fix` at `3b99fef6`.
- **Date:** 2026-12-08
- **Reviewer:** fresh-context hostile review (read only; no tests run by the reviewer)

**Verdict: FIX THEN APPROVE — 0 BLOCKER, 1 MAJOR, 7 MINOR, 4 NIT.** No path found that mints a second `command_id` for the same cart: no double order.

## Findings and dispositions

| # | Sev | Row | Finding | Disposition |
|---|---|---|---|---|
| H-1 | MAJOR | DN-B51 | `queue.ts` `retarget`: the drain's table-map read (`primaryTables`) had no timeout; over a stalled link an older adopted dine-in round blocks the drain, so the screen's re-check never ends ("Checking…" with no exit, Send again never shown). | **Fixed:** the read waits ≤ `SEND_ANSWER_MS`, then no re-target. |
| H-2 | MINOR | DN-B51 | A definitive refusal on the re-check drain puts the entry in the queue log; the dialog showed plain "Not sent yet" + Send again, which can never send a logged entry. | **Fixed:** `recheckQueued` answers `sent` / `logged` / `queued`; logged → "In the log" (no Send again). |
| H-3 | MINOR | DN-B51 | Free table: `seatingOf` / `ordersOf` (the TABLE_NOT_FREE own-order check) had no timeout while "Checking…" shows. | **Fixed:** both wrapped in `answerWithin`. |
| H-4 | NIT | DN-B51 | The queue's re-check is a replay (`X-Queued-At`): a first send that never reached the hub commits as sent after reconnect and does not take the lock. | Accepted: the existing queued-round rule (02b §3.12 / DN-29), unchanged. |
| H-5 | MINOR | DN-52 | `counterReady` + `readyTileMarks` can count a counter line twice when an open Pass Ready already holds it (a Ready made before this build, or a station switched to Ready at once with lines on the Pass). | Accepted as transient: such a Ready closes at the hand-over / serve; new dine-in counter lines never reach the Pass (KQ13-1). |
| H-6 | MINOR | KQ13-3 | The receiver still gets a `served_card` for food the hand-over already served; it closes at the next settle tick. | Accepted: unchanged hand-over contract (the card is the receipt of the hand-over); it settles at once on the tick. Lead may rule otherwise. |
| H-7 | NIT | KQ13-3 | `handover()` docstring said "Statements 5 dine-in". | **Fixed:** "+ 1 for a dine-in order whose seating is closed". |
| H-8 | MINOR | KQ13-4 | The ruling says "re-reads the line"; KQ13-4 re-asks the hub by the same command id (its stored answer is the line's truth for that tap) and relies on the live stream / catch-up for the row. | Accepted with the wording in KQ13-4; the KDS has no per-line HTTP read and the same-id re-check is idempotent. Flag to the lead. |
| H-9 | MINOR | KQ13-4 | A grouped row kept trying its other parts after one part was not saved (busy up to N × 16 s). | **Fixed:** the loop stops at the first "Not saved". |
| H-10 | NIT | KQ13-4 | If the first fetch resolves just after the window, its answer clears the kept id and the retry gets a new one: a spurious `ITEM_WRONG_STAGE`, never a double action. | Accepted (stage-guarded commands). |
| H-11 | MINOR | DN-53 | With "coming" and online, one tap cleans with no confirm when the food was served meanwhile. | Accepted: the ruling asks for one warning, never a generic confirm first. |
| H-12 | NIT | DN-55 | If `askForBill` starts no ask, the guard kept the button dead until remount. | **Fixed:** the guard resets when no ask started. |

Checked with no fault: same-id reuse on both send paths; `sending.current` stops the post-reload auto-check from racing a tap; the hub re-checks `processed_commands` inside the writer transaction and the payload hash ignores the replay header; every `pointOfLine` reader handles null; takeaway / parking keep their point; `ItemServed` payload valid; QA13-15, QA13-19b correct; no contract, error code, migration or amount change.
