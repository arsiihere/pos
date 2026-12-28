# Prompt: brutal review of 02q, run 4 (separate chat, D-46)

Repo `arsiihere/pos`, branch `qr/02q-table-ordering`. You wrote none of this. Three reviews came before you and each found a blocker, twice in the fix of the review before. Assume the last fixes are wrong until you have shown they are right. Do not invent findings: a false one costs as much as a missed one.

**Read:** `CLAUDE.md`; `docs/stories/02q-g0.md` (D-1 – D-46 are closed); `docs/stories/02q-stories.md`; `docs/specs/02q_Table_QR_Spec_v0.8.md`; `docs/plans/02q-plan.md`. Older reviews (`docs/reviews/02q*`) only after your own findings are written.

**1. The new rules, first and hardest.** `git diff --no-index docs/specs/02q_Table_QR_Spec_v0.6.md docs/specs/02q_Table_QR_Spec_v0.8.md`: V-1, V-4, V-6, V-8, V-8a, V-8b, V-9a, V-9b, V-12, C-2, C-3, S-1a, §6.1, §7.1, PR-4.

**2. Prove the visit rules by running them, not by reading.** Write a throwaway model outside the repo (any language): tables, seatings, bills, visits, phones. Actions: scan with and without token, staff open (same / other / no answer), staff order, guest send, undo, timer ends, pay, reopen (both modes), clean, move, merge, split, remove phone, pause, idle, day close, hub restart. Run all orders of actions to depth 6 on two tables and three phones, and long random runs. After every step check:
   - no phone sees a bill, round or name of another party;
   - no phone can send onto another party's bill;
   - no send is lost silently or made twice;
   - a paid phone always reaches its own bill for 2 hours;
   - at most one live visit per seating, one waiting or browsing visit per table;
   - no state from which a seated party can never order again without staff cleaning the table.
   Where the spec does not say what happens, that is a finding. Give the shortest sequence for each failure. Commit the model's result, not the model.

**3. Hub code.** For each existing function or hook the spec leans on, open it and confirm it does what the spec says (file:line): the writer's hooks, `billAccess`, `requireLock`, `openSeatingForSubmit`, `expandParts`, `reopen-bill.ts`, the merge and split commands, `computeBill` with one share paid, `processed_commands`.

**4. The people.** Play each for a full Friday night and write only what goes wrong: Ali with a weak phone; a grandmother who reads Urdu only; an order taker with 12 tables; the cashier; the cook; a bored boy; a competitor on the guest Wi-Fi; the owner next morning reading his numbers.

**5. The build.** Can each task be done and proven from the spec alone? Name the three most likely to go wrong and why. Is slice A too big? What could be cut so that the first real floor trial comes sooner, and what would be lost?

**Limits:** no product code, no server, no PR, no merge, no rebase, amend or force-push. Do not touch `lane-05/inventory-08e`.

**Output:** only `docs/reviews/02q_v0.8_hostile_run4.md`, committed by name and pushed to `qr/02q-table-ordering`. Verdict; findings K-1, K-2 … by BLOCKER, MAJOR, MINOR with section, evidence, shortest failing sequence or example in rupees, and a fix of one or two sentences; what the model ran (depth, number of states, invariants) and its failures; whether H-1 – H-22 are closed; what you did not check. Use BLOCKER only for wrong money, another party's data, lost or doubled food, or a stopped cashier. End with one line: "Start batch 1: yes / no".

**In chat to the owner:** very simple Hinglish, at most 6 short lines, no codes or numbers like K-1: is it safe to start, what was the worst problem in one everyday sentence, and any question that is his with an example and your opinion.
