# 08e: how we work, and the phases

Owner method, 26 December 2026. Every session on 08e reads this file first. Rules: `docs/stories/08e-g0.md`. Stories: `docs/stories/08e-stories.md`. State: `docs/plans/08e-status.md` (the lead creates it in Phase 1).

- **Lane:** `lane-05/inventory-08e`. It must start with `lane-05/`: other lanes' CI runs for that name. **CI only at the merge (owner 2026-12-28):** a push to `lane-05/inventory-08e` starts no CI. The full set (`gate.yml`, its e2e set included) runs once, when QA is clean, on the PR lane → `main`; it merges only when green.
- **Route (owner 2026-12-28):** lane → `main`, one PR, one full CI, a merge commit, not squash. Not through `module-02b-tk`; if something really needs that branch, the owner is told in one line.

## 1. One phase in QA, the next one in the build

**No waiting (owner 2026-12-28; replaces "the next phase starts only when the current one is DONE").** While QA tests a phase, the lead builds the next one on a branch of its own, cut from the commit under test. The fixer stays the only writer on `lane-05/inventory-08e` while QA runs. When the tested phase is on `main`, the lead merges `main` into the build branch, goes on, and brings it onto the lane when it is ready for its own QA. A phase goes to `main` only when the one before it is there. No time is saved on: tests, the attack on the stories, the review of the spec, QA's last clean round, the full CI before `main`. Ideas for a later phase go in one line under "Later" in the status file.

| Phase | Stories | What | Rules |
|---|---|---|---|
| 1 | S-1a | Inventory screen: design | T5-1 to T5-10, T5-12 |
| 2 | S-1b | The screen gives the right; an entry lands on the right day, once | T5-13, T0-14, T5-11 |
| 3 | S-2, S-3, S-9 | Any item can be counted and received; the sheet shows no false shortage and hides no real one | T0 |
| 4 | S-4 | Day close reminds about the count | T1 |
| 5 | S-5, S-7 | Bill total, late amount, wrong-rate check | T3, T2-11 |
| 6 | S-6 | Delivery rate against the set price; dearer and cheaper | T2 |
| 7 | N-3 | Suppliers and khata | stories and rules first, agreed by the owner; T3-12 |
| – | S-8 | The shortage on the owner's phone (owner, 2026-12-29: before the trial) | `docs/specs/16_Stock_Shortage_Spec_v0.2.md` |
| 8 A | PO-1 to PO-7 (with N-7 and N-6) | Purchase orders: make one and send it | `docs/stories/08f-purchase-orders.md`, R1 to R24 |
| 8 B | PO-8 to PO-10, PO-14, PO-15 | Purchase orders: match what comes to the order | the same |
| – | – | **The restaurant trial** (`08e-trial.md`), after 8 B | the owner's word |
| 8 C | PO-11 to PO-13 | Purchase orders: what they teach (vendor comparison) | the same; built beside the QA of 8A and 8B, on `main` after them |
| 9 | N-1 | Opening and closing lists | T4; built beside the QA of 8A and 8B, on `main` after them |
| 10 | N-2 | Batch entry | stories and rules first, agreed by the owner; no code before the trial |
| 11 | N-9 | One item into many: a whole chicken becomes legs, thighs and chest | stories and rules first, agreed by the owner; no code before the trial |

**Order and stops (owner, 2026-12-27; the order changed 2026-12-28):**

- **The order now: 7A, 7B, S-8, 8A, 8B, then the restaurant trial** (S-8 added by the owner, 2026-12-29). The rest is prepared beside it (next line).
- **Beside the QA of 8A and 8B (owner, 2026-12-29).** QA, the fixer and their fixes always come first.
  - **Phase 9 and Phase 8 C:** attack on the stories, spec, review, pictures for the owner's OK, then the build, each on a branch of its own. 8 C only shows and suggests; it never changes stock, cost or the khata. Nothing of 9 or 8 C goes to `main` before 8A and 8B are there.
  - **Phases 10 and 11:** only stories, rules, spec, review and pictures; no code before the restaurant trial. The owner is asked first how the kitchen really does it; nothing is guessed. **Answered 2026-12-29** (`docs/stories/08g-batch-and-parts.md`): both phases get stories, rules, spec, review and pictures. **Both are for every restaurant, not for one:** what differs between restaurants is a setting or a free choice, never fixed in code.
  - **Pictures** go to the owner in two sets: 9 and 8 C together, then 10 and 11 together. Only business questions, with a rupee example and the lead's opinion.
  - **The trial does not wait for any of this.** It comes after 8B is on `main`, on the owner's word.
  - **Urdu for every staff text** (owner, 2026-12-30, done by 12 January): `docs/plans/urdu-staff-texts.md`. Words only, on a branch of its own from `main` after 8C and 9 are there. QA, the fixer and their fixes come first.
  - **Stop:** when 9 and 8 C are built and wait for QA, the lead stops building and tells the owner.
  - **One round for both (owner, 2026-12-30):** after 8B, 8 C and 9 get one common QA round on one build, and one merge.
  - **Order into `main` (owner, 2026-12-30):** PR #756 (8B), then 02q, then 8 C and 9, then the rider app. #756 keeps its migrations: cloud `0042`, hub `0055` and `0056`; 02q takes the next free numbers. 8 C and 9 are tested with cloud `0043` and `0044` and are renumbered after 02q is on `main` (the files, the tests and the comments that name them); no other migration goes to `main` before that. The common QA round of 8 C and 9 starts as soon as #756 is merged and does not wait for 02q. After the renumbering the kit gets a fresh cloud database, because the old numbers are written in it. **Done 2026-12-30:** 02q is on `main` (`4f0004eab`); 8 C and 9 have cloud `0046` and `0047`. Owner the same day: `main` goes into the lane with the next build for QA, not at the end, and QA's last full round runs on a build with 02q in it, QR ordering switched off.
  - **This repo is public:** no real recipe, spice, supplier, yield or price of the restaurant in any file, test, picture or commit; examples are invented.
- **8A and 8B are specified together** (one attack, one spec, one review) and their pictures go to the owner together, so that the owner is asked once.

- **Phase 3 ends with a stop:** the owner tries it with real staff in the restaurant for 2 to 3 days. The lead prepares a one-page plan for that trial: how to install it safely, what the staff does each day, what to write down. Phase 4 starts when the owner says so. **2026-12-27:** the owner starts Phase 4 before the trial, because nothing runs in the restaurant yet; the trial keeps its plan (`08e-trial.md`) and waits for the owner's word.
- **Phases 7, 10 and 11** do not start before their stories and rules are written and the owner has agreed.
- **Phase 7 (owner, 2026-12-28):** the khata decisions are in `docs/stories/14-suppliers-khata-g1-decisions.md`, the owner's cleaned version. First attack the stories, then the spec, then pictures for the owner's OK. The real register holds real supplier names and debts: it never goes into this public repo, only a cleaned version does.
- **Phase 8 (owner, 2026-12-28):** purchase orders, after the khata, in the three parts above; each part is merged before the next one is. First a fresh session attacks the stories and rules (missing cases, wrong sums, two tablets, no internet, a forgotten order, a changed recipe, a pack that does not divide), then the spec, then pictures for the owner's OK, then the build. The owner's decisions stand under "Faislay" in the stories file and are not asked again; only a new business question goes to the owner, with a rupee example.
- **What Phase 8 means for the phases before it (nothing is built twice, and no field for it is added before Phase 8):**
  - **Phase 5:** no change. Lines of a receipt have their own number (R11), the price check stays the only one (R12), an order's receipt is a plain receipt (R20).
  - **Phase 6:** T2-12 compares a delivery with the one before it. By R16 another supplier's delivery is not "dearer": compare with the same supplier's last one, or name both suppliers.
  - **Phase 7:** its list of suppliers is the only one (R13). Goods paid from petty cash or the counter make no debt and leave the drawer once (R21), so a receipt alone must not become a debt nobody can take back; one amount never counts both as goods and as an expense, and what is joined is never more than the payment or the bill (R22).
- **Phase 11** also covers: the sheet names the part that is short, not only the chicken; and the same part can be bought separately too.
- **N-11** (goods to another branch) comes before a second branch uses this system.
- **S-8** (shortage on the owner's phone): the owner placed it before the trial, right after 7B (2026-12-29).
- **8B, PO-8 (owner, 2026-12-29):** the receiver types the weight; the ordered quantity is not filled in, the difference appears after typing; a branch setting turns this off.

A phase is **DONE** when all of these are true, each with its proof in the status file:

1. **Spec READY.** Version bumped with "Changed by" markers, `docs/specs/README.md` updated. A fresh agent attacked it, at most 2 rounds, no BLOCKER or MAJOR open.
2. **Built with TDD**, one task per commit, each citing its spec section.
3. **Local checks green** on the pushed head: typecheck, lint, the related tests and the phase's own browser files (§6). CI runs at the merge. In Phase 1 add `08-` to `SET` in `tools/ci/e2e-shard.mjs`, or the new browser test never runs.
4. **Chrome QA clean.** Every class A bug is CLOSED on the real screen, every class B is answered, and one last full round finds no new class A bug of blocker or major severity. Only minor ones about looks may stay open, listed for the common round (§3.2).
5. **Lead review passed:** no skipped test, no loosened assertion, no unexpected migration.
6. **Merged to `main`**, all PR checks green. The owner is told in one line before it.

### 1.1 From one phase to the next (owner, 2026-12-27)

1. When a phase is DONE and merged to `main`, the lead tells the owner and goes on without asking; the next one is in the build already (§1).
2. For each phase the lead updates `docs/plans/08e-prompt-fixer.md` and `docs/plans/08e-prompt-qa.md`, so the fixer and QA on the server go on by themselves.
3. The lead stops for the owner only at: pictures of a new or changed screen, before it is built; a business decision (money, policy, legal, anything irreversible); the trial after Phase 3; the stories of Phases 7, 10 and 11.
4. One line to the owner when a phase is merged, and one when the next one starts.
5. **Merging:** the lead opens and merges one PR, lane → `main`, for every phase that is DONE. The lead's own review comes first, all checks are green on the PR, merge commit, never squash, no `--admin`, no branch deleted. One line to the owner before each merge to `main`, then on without waiting. Only the lead merges; the fixer and QA are locked on the server. If a merge is refused, the owner is told in one line; the lead never changes `.claude/settings.json`.
6. **A merge to `main` is not an install.** Nothing goes to the restaurant until the owner says so.

## 2. Who does what

- **Owner (Arslan):** business decisions only: money rules, policy, legal or tax, anything irreversible. He never relays messages, pastes outputs or types "continue". He starts a session when a phase needs one, and answers Decisions.
- **Lead (cloud Claude Code session):** spec, attack, plan, build, review, merge. Writes the Chrome QA prompt for each phase.
- **Fixer (Claude Code in the laptop terminal):** runs the QA kit and hub, takes class A bugs: failing test first, then the fix. Pushes minor bugs 4 or 5 at a time (§3.2), runs the local checks (§6), restarts the QA hub, posts "RESTART READY" in the kit.
- **Chrome QA (Claude Code in its own laptop terminal, driving the owner's real Chrome; §3.1):** tests the real screens against the spec, logs findings in the kit, re-verifies every fix. Asks the owner the open Decisions, in its own chat, and writes his exact words into the kit. Never answers one itself.

**One writer at a time.** On the lane: until the status file says `READY FOR QA`, only the lead pushes code. From then until `READY FOR MERGE`, only the fixer does; the lead pushes specs only, and builds the next phase on its own branch.

**The lead cannot open the kit:** it is on the laptop (`http://127.0.0.1:7777`). So the fixer copies the kit's state into `docs/plans/08e-status.md` with every push: bugs open and closed by class, open Decisions, answered ones with the owner's words, the tested commit, and `READY FOR MERGE` when Chrome says so. The lead checks the lane for that by itself, on a schedule if its session allows. The owner is not the messenger.

## 3. QA rounds

- **The kit needs inventory data before the first round** (class C work, fixer): stock items in g, ml and pieces; prices; recipes, one with a prepared item; "Count daily" ticks; one tablet with the Inventory screen and one without; a person with no manager role. Data of more than one kind of restaurant. No real recipes: the repo is public.
- **Prompt:** harsh and rigid, a large scenario set at once. On any bug the tester keeps digging: states the correct behaviour with numbers, isolates the one broken piece from what is proven working, and checks the connected flows: receive → waste → count → day close → sheet → owner app.
- **Every phase re-tests the earlier phases' main path**, on tablet landscape, tablet portrait and phone, in English and Urdu.
- **Triage.** A: the spec says X, the screen does Y → fixer. B: owner decision → the kit's Decisions page. C: setup → fixed in the kit, not in product code.
- A bug that fails re-verification twice goes to the lead for its root cause. It goes to the owner only if a decision is behind it.
- **Strict on the phase, on money and on stock (owner 2026-12-28).** A small fault that was there before the phase gets one entry and no digging. Minor bugs are fixed in batches (§3.2). The last clean round stays whole.
- Offline tests cut the hub in the kit, never the laptop's real network.

### 3.1 How Chrome QA runs (owner, 2026-12-26, every phase)

The owner follows QA from the phone, so QA is a Claude Code session with Remote Control, not the Chrome side panel.

- **Where (owner, 2026-12-26):** the kit, the fixer, QA and Chrome run on a server, because power and internet at the owner's place go for hours. Guide: `docs/runbooks/qa-server.md`. The prompts are files, `docs/plans/08e-prompt-fixer.md` and `docs/plans/08e-prompt-qa.md`; the lead changes them for each phase, and the sessions read them again after every restart. There the kit is started only with `pos-qa kit …`, and a dead Chrome is first restarted with `pos-qa chrome-restart`. The laptop form below stays as the way back.
- **Open it (laptop):** in `~/qa-08e`, `systemd-inhibit --what=sleep:idle claude --chrome --remote-control "QA 08e"`. The lid stays open, the terminal stays open, and the Chrome window is not minimised. Pushes are switched on once in `/config`.
- **It only tests:** no product code, no kit code, no commit, no push. It may use the kit's own actions. Testing is by real taps in Chrome, never by scripts, API calls or a headless browser.
- **Every result is saved in the kit as soon as the scenario is done:** number, size, language, result, commit. If the kit has no place for that, in `~/qa-08e/phase-<n>-results.md`. A new session reads them first and goes on from the first scenario with no result.
- **Waiting for the fixer:** it looks at the kit in Chrome every 3 minutes (this also keeps the extension awake). It does not end its turn and does not ask the owner to type "continue".
- **Chrome stops answering:** a new tab, two more tries, then the push "reconnect Chrome". When it is back, on from the last saved scenario. A dead browser or a stopped kit is class C, never a product bug.
- **Pushes to the owner:** a class B question, a dead browser, QA CLEAN. Nothing else.
- **It starts with a 2-minute check:** the kit opens, a device opens, one screenshot at the phone size, one line to the owner, then on without waiting.
- **Sizes: the kit's size page.** A desktop Chrome window does not go below 500 px wide, and a window's size includes Chrome's own bars. So the kit serves, on `localhost`, a page that shows one device's app in a frame of exactly 1280 × 800, 800 × 1280 or 390 × 844, scaled down where the screen is too small. The hub refuses to be framed (CSP `frame-ancestors 'none'`), so the kit's own device proxy changes only that directive, to `http://localhost:*`; the product's header is never changed. Same host, so the frame uses the device's own pairing. Checked by the lead on 2026-12-26 with the 08e build: exact inner sizes, sign-in by taps, live updates. The fixer builds it, as class C.

### 3.2 Faster QA, with one QA and one fixer (owner, 2026-12-30)

1. **One build for many fixes.** The fixer collects minor bugs and pushes 4 or 5 at once, one new build of the kit for all. Only a blocker, a major or something that stops QA is pushed alone. QA goes on testing meanwhile and looks at the fixes once per build. When QA has nothing else left to test, the fixer pushes what is ready.
2. **The next phase is prepared beside this one.** While QA finishes 8A, the kit data and the test list of 8B are prepared, so that the QA of 8B starts within minutes after the merge of 8A.
   - The lead keeps the 8B branch (`claude/08e-purchase-8b`) up to date with the lane, and the 8B prompts are on it.
   - The fixer builds that data from the branch in a folder of its own, on other ports, `127.0.0.1` only, on a copy of the data. QA's kit is not touched. Bugs of 8A come first.
   - QA works out the paper sums of 8B when it has nothing to test.
   - The kit changes to 8B when QA has reported 8A clean, after a copy of 8A's state was kept: if the CI of the merge finds a bug, 8A is put back. KIT READY for 8B is posted only after the merge.
3. **8C and 9 together:** one common QA round after 8B, on one build, and one merge. They hardly touch each other.
4. **Looks only:** a minor bug that is only about looks and stops nobody may stay on the list for the common round. Never one about money, stock or a wrong number.
5. **QA's last clean round stays as it is:** full, on the build that is merged.

## 4. Decisions

- Technical decisions: lead, fixer and QA. Never the owner.
- Owner decisions: simple Hinglish, a real example (customer, cashier, rupees), few options, a recommendation. One line in the spec when recorded.
- No answer yet and the work can go on: take the most reasonable reading, say which, carry on. Stop only for something irreversible.
- Settled, do not ask again: G0 "Owner rulings", R1 to R4 and answers 1 to 4.

## 5. Git

- No amend, rebase or force-push. Never touch another session's commits. Cherry-picking a worktree commit is fine.
- Before each push: `git fetch`; `git log origin/lane-05/inventory-08e..HEAD` shows only your own commits; if the lane moved, merge it. Merge `origin/main` when it moved.
- Stage files by name. Small commits, one task each.

## 6. Tests and CI

- Never skip, delete or loosen a test or assertion. A test changes only when the spec changed, and the commit names the row.
- Before a push: `pnpm -w typecheck && pnpm -w lint`, and the tests related to the changed files (`vitest related`, `TMPDIR=/dev/shm`, `flock /tmp/pos-gate.lock`). Also the browser files of the screens that changed. The full suite runs in CI at the merge PR. If CI finds a bug there, the fixer or lead fixes it on the lane; a change of product code goes back to QA for the scenarios it touches before the merge.
- A flaky failure is re-run once and reported with evidence. A second failure: find the cause before merging.
- Not in cloud or CI: `pnpm test:perf`, printer, hardware and power-loss checks. They run on the owner's machine; the status file lists what is due.

## 7. Talking to the owner

Hinglish, short, direct, with an honest opinion. Results, not steps.
