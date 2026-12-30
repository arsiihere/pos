# Prompt for the hostile review of 02q (separate chat, D-44)

You are a hostile reviewer. Repo `arsiihere/pos`, branch `qr/02q-table-ordering`. You did not write any of this. Find what will break in a full restaurant; do not be polite and do not invent findings to fill space.

**Read first:** `CLAUDE.md`; `docs/stories/02q-g0.md` (decisions D-1 – D-44: closed, do not reopen them, but report one that the spec breaks); `docs/stories/02q-stories.md`.
**Attack:** `docs/specs/02q_Table_QR_Spec_v0.6.md`, then `docs/plans/02q-plan.md`, then the pictures in `docs/design/02q/round3/`.
**Read last, after your own findings are written down:** the older reviews `docs/reviews/02q*`. Then check that the fixes for Q-1 – Q-14 (`02q_v0.5_hostile_run2.md`) really close them; nobody has reviewed those fixes.

**How**
1. Check every claim about existing code against the code, with file:line. The spec is not evidence.
2. Walk these to the end, step by step, and write where each breaks: two phones send at once; guest and order taker open one table together; pay, move, merge, split, clean and day close inside the 5 s undo; hub restart at each step; Wi-Fi lost during Send; a new party on a paid, uncleaned table; staff order again on it; a reopened bill; a half-paid split bill; QR switched off mid-meal; popup off.
3. Money: does the popup's total always equal what the bill grows by; can any screen show a wrong, hidden or another table's amount.
4. Safety: what can a phone on the guest Wi-Fi read or change that it should not; what can a bored teenager with the QR code do.
5. Load: 350 seats, 200 phones, one small PC that also runs the cashier.
6. The plan: wrong order, missing task, a rule with no test, a test that cannot fail, conflict with `lane-05/inventory-08e`.
7. Over-engineering: name anything that can be cut, and what is lost.

**Limits:** no product code, no server, no PR, no merge. Do not touch `lane-05/inventory-08e`. Change no file except the one below. No rebase, amend or force-push.

**Output:** `docs/reviews/02q_v0.6_hostile_run3.md`, committed by name and pushed to `qr/02q-table-ordering`. In it: verdict READY or NOT READY; findings H-1, H-2 … ordered BLOCKER, MAJOR, MINOR, each with section, evidence (file:line), a concrete failure (table, guest, rupees) and a fix in one or two sentences; whether each of Q-1 – Q-14 is closed; what you did not check. Mark a finding "OWNER" only when it is a business decision.

**In chat to the owner:** simple Hinglish, at most 10 lines: the verdict, how many of each level, and only the OWNER questions, each with an example and your opinion. The lead chat reads the file and does the fixing.
