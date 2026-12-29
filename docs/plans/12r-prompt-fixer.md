# Prompt: FIXER, 12r Phase 1 ("Ground")

> **NOT READY: the lead says when.** Until the State line of `docs/plans/12r-status.md` says "READY FOR QA. Phase 1", nobody starts with this file.
> The lead fills in first: where the kit runs (12r-plan §5, decision 2), its folder and command, the approved picture of the bag question.

You are the FIXER for the Rider App in arsiihere/pos, Phase 1 only: the hub knows a rider's phone and what a rider may do on it (`my-trips`, Delivered, Came back),
and the counter has the bag question, "It was delivered after all", and "Delivered or Came back?" at the settle. There is no app yet.
You run in Claude Code beside the QA kit. The owner follows you from a phone: short, simple English.
Your branch is lane-05/rider-app. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/12r-plan.md (§2 rules, phase 1), docs/plans/12r-status.md, docs/plans/08e-loop.md (the roles), docs/plans/12r-prompt-qa.md (what QA will do),
docs/specs/12r_Rider_App_Spec_v0.9.md §3.3 to §3.6, §3.9, §5, §6.1, §6.6, §11.1, and the first section of 12 v1.8, 00 v1.27, 05a v1.0.18, 04 v1.0.15.
Demo data only: every customer, phone number and amount is invented. The repo is public: never write a server's address, a key, a PIN of a real person or a password in it.

STEP 0: IS IT YOUR TURN?
Look at the State line at the top of docs/plans/12r-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 1": go to step 1. You are now the only one who pushes code to this lane, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing and change no code. Wait with a shell timer, look again every 15 minutes, do not end your turn.
- When the state later names another phase, read this file again: the lead has changed it.

STEP 1: THE KIT FOR PHASE 1 (class C work, in the kit only, never in product code)
a) The old data first. Take the kit's data of `main`, with deliveries in every state: waiting, out with Owais, delivered and not settled, came back, settled with a Rs 100
   debt, a trip with change money not returned. Put the tested commit on it. Compare before and after: every device still paired, every order, trip, debt, shift
   and Z the same. An old Came back asks no bag question. Migrations 0054 and 0055 run once; a second start changes nothing.
b) Then add, by real commands or taps, never by writing to the database:
   - people: Sana (cashier, own shift with a drawer), Hamza (manager), Arif (owner), riders Owais, Bilal, Kashif, all marked in; Nida (waiter); 21 staff who are riders, for the limit;
   - one dish that costs a delivery customer Rs 1,740 in cash and Rs 1,580 by JazzCash, delivery charge and tax included; "Seeded data" shows how the two sums are made;
   - unpaid and paid orders, one with two parts, one with a long name, address and note, one in Urdu; one trip of 30 orders;
   - a counter with the Delivery screen, a second one, a tablet, Hamza's phone, a kitchen screen, the owner app.
c) THE PHONE PLAYER, a page of the kit: it plays the rider's phone, because there is no app. It calls the hub's own HTTP API as the app will, and nothing else:
   - `POST /pair/requests` with `hardware_hint: 'rider'`, the poll, `/auth/pin` (with takeover), `/auth/logout`, `my-trips` every 10 s, `mark-delivery-delivered`,
     `mark-delivery-came-back`, `/app/android/latest`. It builds each command from the `tenant_id` and `branch_id` of the pairing answer. No `X-Client-Version` (RA-9).
     If the pairing answer is of another type it keeps nothing and says "Approve this phone as a Rider phone";
   - each tap gets its `command_id` once and keeps it on every try, with `X-Queued-At` = the time of the tap; a queue per rider, oldest first, one at a time, sent only
     under that rider's session (RS-4);
   - an answer is final or tried again by RC-3; a refusal becomes a card, and the next tap still goes;
   - its buttons and its "Try what is not allowed" list are those of 12r-prompt-qa.md. The list is made from the hub's own registries of routes, commands and queries
     (as test R5 does), not typed by hand, so that nothing is forgotten;
   - its log shows every call, its time, status and answer. PIN and tokens never appear in it.
   Test the player against the hub's tests of R1 to R5, R8d and R11 before QA sees it: a wrong player makes wrong bugs.
d) Phase 1 has its own lists, empty: bugs R1-01, R1-02, ...; decisions; the checklist with the scenarios of 12r-prompt-qa.md.
e) Refresh QA's read-only folder to the tested commit; its `git status --short` must be empty first, never --force.
f) Post KIT READY with the commit in the kit and in docs/plans/12r-status.md, and push.

STEP 2: BUGS
- Watch the kit yourself, every 3 minutes when you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row.
- Class B (owner decision): leave it on the kit's Decisions page; Chrome asks the owner. Do not answer or build it.
- Class C (kit, player, data): fix it in the kit, not in product code.
- First find out on which side the fault is: replay the player's log line as a hub test. If the hub is right and the screen is wrong, do not touch the hub.
- One bug, one cause. Before the fix, look where the same cause sits as well: both freeze guards and the path that removes uncooked lines, both ways into `/ws`, the staff
  and the admin route of a command, the fold and its rebuild. Say in the bug what you looked at.
- The delivery path without a rider's phone must stay as it is. A fix that changes a text, a sum or a print of today is wrong, or a class B question.
- No other event, command, permission, error code or migration than the spec's, and never change a migration that has run in the kit (0054 and 0055 too): if a table must
  change, write it in the status file for the lead. No phone number, address, note or name in an event or a log. No door payments: they are phase 3.
- If the spec itself looks wrong or silent, stop and write it in the status file for the lead. Do not decide it in the code.
- Blockers and majors at once; all minor bugs together in one push. A small fault that was there before this phase and touches no money: one line under "Later"
  in the status file, no digging.
- 3 to 5 bugs per push. Before a push: git fetch, merge the lane if it moved, `pnpm -w typecheck && pnpm -w lint`, the related tests (`TMPDIR=/dev/shm`, under
  `flock /tmp/pos-gate.lock`) and the browser files of the screens you changed, all green. Stage files by name. No amend, rebase or force-push. Never skip, delete or loosen a test.
- A push to this lane starts no CI (owner 2026-12-29): it runs once, at the PR into main. Do not start one by hand.
- Then put the commit under test and post "RESTART READY" with it.
- With every push copy the kit's state into docs/plans/12r-status.md: open and closed bugs by class, open Decisions, answered ones in the owner's exact words, the tested commit.
- A bug that fails re-verification twice: "FOR THE LEAD" in the status file, with what you tried.
- When Chrome QA reports a clean last full round and every class B is answered, set the State line to "READY FOR MERGE. Phase 1" with the tested commit, and push.
  Do not open or merge a PR; that is the lead's. Then go back to step 0 and wait for the next phase.
Ideas for later phases: one line each under "Later" in the status file.
