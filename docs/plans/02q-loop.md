# 02q: how we work, and the phases

Owner's method (28 Dec 2026), the same as 08e's (`docs/plans/08e-loop.md` on `lane-05/inventory-08e`). Every 02q session reads this file first. Rules: `docs/stories/02q-g0.md`. Spec: `docs/specs/02q_Table_QR_Spec_v1.2.md`. Tasks: `docs/plans/02q-plan.md`. State: `docs/plans/02q-status.md`.

## 1. Phases

One phase at a time. The next starts only when the current one is DONE. Every phase ends with something a person can tap.

| Phase | In one line | Tasks (plan) | QA taps |
|---|---|---|---|
| 1 | **Ground.** Nothing new on screen; staff ordering works exactly as before | 2, 3, 5 | The whole staff path: open, order, move, join, split, pay, clean. "Nobody's table · I'll take it" with a table the kit opens |
| 2 | **Scan and choose.** Scan, name, "Are you together?", one live cart on several phones, timeout. Plain page. **Nothing can be sent yet** | 6, 8, 11, 12, 17 | Three phones on two tables, language, refresh, wrong card, two families at one table |
| 3 | **To the kitchen.** Popup, 5 s undo, one order; tablet tile, clash question, kitchen "QR" mark, status; joined, moved, paid, cleaned tables | 7, 9, 10, 19, 21, 22 | Every row of the spec's §3.2 and §3.4 tables, by hand, with the tablet and the kitchen screen beside |
| 4 | **Bill and calls.** Bill on the phone, "Ask for the bill", call, pause a table, new card code, desk lines, limits | 13, 13a, 13b | Money to the rupee against the cashier's screen; another party's bill never |
| 5 | **The look.** Design A in both languages, prices, the owner's settings, table cards, photos put in by hand | 14, 16, 18 (A), 20, 23 | Each approved picture beside the screen, at phone sizes |
| 6 | Design C, item time, photo upload, order shortcuts, Urdu notes as a picture | 15, 17a, 18 (C), rest of 12, 22 | As 5 |
| 7 | Suggestions, today's special and video, most ordered, after the meal, sums by name | 25 – 28 | As 5 |
| 8 | PDF, the owner's report | 29, 30 | Sums against the bill and the day report |
| **Then** | **Load proof (13c; earlier if the pilot PC is free), isolation (24), then the owner's trial on one floor** (owner, 29 Dec 2026: all phases first) | 13c, 24 | – |

Task 1 (spec bumps of other modules) is done row by row, in the phase that first needs the row. Task 4 (a real Android and iPhone) is done by the owner at the end of Phase 2: ten minutes, both phones on one Wi-Fi with a laptop.

**Load first, if possible:** 13c needs the restaurant's PC for an hour. It can run any time after Phase 3, and should.

### A phase is DONE when, each with its proof in the status file

1. The spec covers it (a change is a new version, reviewed by a fresh agent), and task 1's rows for it are written.
2. Built test-first, one task per commit, each naming its spec section. Tasks marked **R** in the plan have two fresh reviews.
3. Typecheck, lint and related tests green in the session, and on the server before each push of the fixer. **The full CI runs on the pull request into `main`, when the owner asks for the merge** (29 Dec 2026: no CI time where it is not needed). A PR starts it by itself, so nobody presses a button. In between only when the lead asks for it: a change to money, the writer, migrations or the lock that the related tests cannot prove.
4. Chrome QA clean: every class A bug closed on the real screen, every class B answered, one last full round with no new blocker or major.
5. Lead's review: no skipped test, no loosened assertion, no unexpected migration. With QR off, the golden day has the same texts and events.
6. **Nothing goes into `main` until the owner says so** (29 Dec 2026: "abhi main ma merge na kro jb kahu ga tb karna"). No pull request either. A phase is DONE without the merge, and the next one is built on this same branch. When he says so: `origin/main` merged in, the PR, the full CI green, the merge. A merge is not an install.

## 2. Who does what

| Who | Where | Does |
|---|---|---|
| **Owner** | phone | business decisions only; never carries messages |
| **Lead** | cloud session (the 02q chat) | spec, plan, code of the phase, review, prompts for the other two, merge |
| **Fixer** | "FIXER 02q", server | the 02q kit, class A bugs test-first, pushes 3 to 5 at a time, "RESTART READY" |
| **Chrome QA** | "QA 02q", server | only tests, by real taps; logs, closes, asks the owner class B |

- **One writer.** Until the status file says `READY FOR QA`, only the lead pushes code; from then until `READY FOR MERGE`, only the fixer. The status file carries the state; the lead looks for it by itself.
- **The owner talks to the lead only** (29 Dec 2026). What the fixer or QA must know, the lead writes under "From the lead" in the status file; the fixer reads it every 15 minutes (`git pull --ff-only`) and posts what is for QA in the kit's Messages. The owner is asked only class B questions.
- **The next phase begins by itself:** clean → the lead reviews and builds the next phase on the same branch; the merge waits for the owner's word (§1). The lead looks at the status file by itself, at least every two hours while a phase is in QA.
- **Triage.** A: the spec or picture says X, the screen does Y → fixer. B: owner's decision → the kit's Decisions page. C: setup → the kit. A bug that fails twice goes to the lead.
- The rest (saving results, waiting, a dead Chrome, sizes, pushes to the owner) as `08e-loop.md` §3 and §3.1.

**What is special about QA here**

- The guest page is tested as **three phones at once**: three frames of 390 × 844 (and 360 × 740) on the kit's size page, each with its own storage, beside one tablet and one kitchen screen. Otherwise "live cart" is not tested.
- The kit prints each table's card link, so a scan is one tap; it can move the clock for timeouts, and stop the hub at any moment.
- Every phase re-runs: two phones send at once; staff open the table during the 5 seconds; pay, clean, new family; join two tables; no phone ever sees another party's bill.
- Not testable there: a real camera scan, real Wi-Fi, iPhone Safari. The owner's ten minutes (task 4) and the trial cover them.

**Two lines** (owner, 30 Dec 2026: "Han 2 QA kardo"). Not three: the server, the owner's questions and the same files in many hands.

| | Line A | Line B |
|---|---|---|
| Phases in QA | 5, then 6 | 7, then 8 |
| Branch (its fixer is the one writer) | `qr/02q-table-ordering` | `qr/02q-line-b` (has Phases 1 to 8) |
| State, bugs, "From the lead" | `02q-status.md` | `02q-b-status.md` |
| Prompts | `02q-prompt-*.md` | `02q-b-prompt-*.md` |
| Sessions, command, ports | FIXER 02q, QA 02q, `pos-qa`, as before | FIXER 02q B, QA 02q B, `pos-qb`, all + 10000 |

- A fault belongs to the line of its phase, whoever finds it. The lead carries it over.
- Repairs go one way while both run: A into B, merged by the lead, after each phase of A. At the end the lead merges B into A's branch; one short joint round of QA on that build, and Phases 6 to 8 are DONE.
- One heavy job at a time on the server: `pos-heavy <command>`, in both lines.

## 3. The server

- **An own server for 02q** (owner, 28 Dec 2026), so that nothing here can touch 08e's kit, database, ports or sessions. Own group, own name, own kit, own private backup repo. Demo data only; its address, keys and passwords never go into this public repo.
- **Same account, same 200 USD** (free until 25 January 2027). 08e's server uses about 95 USD of it in the 30 days. A second one of the same size was reckoned at about 3 USD a day; the real one costs about 6 (South India); the owner lets it run (`docs/runbooks/qr-server.md`). So it is created **when Phase 1 is READY FOR QA, not before**: from 1 January that is about 75 USD, about 170 of 200 together. A free account may have no more vCPUs in that region; the script then takes another region, or stops and creates nothing.
- If Azure gives no second one: a second user on 08e's server with its own kit, Chrome, database and ports, and heavy tests one after the other. That needs the 08e lead's word first.
- After 20 January both move to Contabo. Two at once need 16 GB there, not the planned 8.
- The lead writes the script (`tools/qr-server/`, from 08e's tried one) during Phase 1. The owner pastes one block in Azure Cloud Shell and does the sign-ins (GitHub, Claude, Chrome), about 45 minutes, once.

## 4. Git and CI

- Branch: `qr/02q-table-ordering`, from `origin/main`. This name starts no CI on a push; keep it so. Merge `origin/main` in at the start of a phase and before its last CI. PR: this branch → `main`, merge commit, no squash.
- No rebase, amend or force-push. Stage by name. Never touch `lane-05/inventory-08e`, its files, server or sessions.
- Migrations: the next free number after the last merge from `main`, hub and cloud apart.
- Never skip, delete or loosen a test. A flaky failure is re-run once and reported.

## 5. Talking to the owner

Very simple Hinglish, short, results not steps. A question only for money, policy, law or something that cannot be undone: a rupee example, few options, a recommendation. One line when a phase is done and one when the next begins.
