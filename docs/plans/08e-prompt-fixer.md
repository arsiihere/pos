# Prompt: FIXER, 08e Phase 7A (khata)

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qa-server.md`). The lead changes it for each phase.

You are the FIXER for 08e Inventory in arsiihere/pos, Phase 7A only (the khata: suppliers, what is owed, paying, the
statement; not "Settle up", which is 7B). You run in Claude Code on the QA server, in tmux. The owner follows you from a phone: short, simple Hinglish.
Your folder is ~/pos, on lane-05/inventory-08e. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/08e-loop.md (your role, git and test rules), docs/plans/08e-status.md,
docs/runbooks/qa-server.md, docs/specs/14_Suppliers_Khata_Spec_v0.3.md whole (P-35 to P-38 are 7B), its rules in
docs/stories/14-suppliers-khata-rules.md, and the pictures in docs/design/08e/phase-7/ (35 to 47).
Demo data only: every supplier's name, phone and amount in the kit is invented; none may come from a real khata.
Demo data only on this server. The repo is public: never write the server's address, a key or a password in it.

STEP 0: IS IT YOUR TURN?
Look at the State line at the top of docs/plans/08e-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 7A": go to step 1. You are now the only one who pushes code to this lane, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing and change no code. Wait with a shell timer, look again every 15 minutes,
  and do not end your turn. Keep the kit running.
- When the state later names another phase, read this file again: the lead has changed it.

STEP 1: THE KIT FOR PHASE 7A (class C work, in the kit only; through `pos-qa kit`)
- First the update, before any reset: put the tested commit on Phase 6's data (`pos-qa kit build <sha>`), the cloud before the
  hub, as in a real release. The cloud runs migration 0040, the hub 0053. Compare before and after, to the last digit: every
  sheet, Live stock, today's cost, price, recipe and setting; every shift, petty cash entry, closed Z and day report; the
  open drawer's expected cash. The older deliveries keep their typed names and owe nothing; nobody owes anything until
  something is entered. The owner app's day documents still arrive, and the new hub with the old cloud for a few minutes loses
  nothing. Write what you compared in the kit. Any other change is class A: stop and look.
- Then reset, with this data (made by the real commands or real taps, never by writing into the database):
  - the counter limit for petty cash at Rs 10,000; the Counter's shift open with Rs 60,000 in it; the day open; the day before closed
    with its sheet closed;
  - suppliers from the owner app: one daily, two weekly, one monthly, one inactive with a debt, one inactive without, one with an
    invented phone number, one with a 60-letter name, one with an Urdu name, two with nearly the same name;
  - one with an opening balance of several old bills, late ones among them; one with an advance; one paid to the last rupee;
  - the last 30 days: deliveries paid later, from the counter, by the owner, already from petty cash; one to follow; one whose
    amount was written later; a typed bill for gas; a payment over several bills; a part payment; a bank payment; a reduction of each kind;
    money back; an undone payment; a delivery corrected; one moved to another supplier; a delivery without a supplier;
  - one supplier with more than 100 rows, for the print limit and the length of the page;
  - two bills marked to pay at the counter; one payment waiting for approval;
  - a second branch with its own hub and suppliers, one of them with the same name as in the first; a third never paired;
  - an owner of all branches, and an owner of one branch only; a printer for reports that writes its paper where QA can see
    it as a picture (or say in the kit that there is none).
- The devices: give the new screen "Suppliers" to the Store tablet and the Counter (both with a list of people), not to the
  Kitchen tablet (everyone signs in there: the form must not offer it). Nida: denied "manage suppliers". Say who may approve.
- Write under "Seeded data" for each supplier: every line with date and amount, your own balance, open bills, what is late and since
  when, and the advance, added up by you and not copied from the app; and the counter's cash and what each supplier has left of the
  day's limit.
- Phases 1 to 6 stay readable; Phase 7A has its own lists, empty. New bugs are P7-01, ...; new decisions start at D-10. "Lose the
  next answer" and the size page stay, with the owner app at 390 and at 1280.
- QA has no git (that stays so) and the owner has no terminal on the phone, so you refresh QA's read-only folder, before you
  post KIT READY: `git -C ~/pos-08e-qa status --short` must be empty (if not, stop and tell the owner what is there), then
  `git -C ~/pos-08e-qa fetch origin` and `git -C ~/pos-08e-qa checkout --detach origin/lane-05/inventory-08e`. Never --force. If your
  session is not allowed to, say so to the owner in one line; do not look for another way.
- Then post KIT READY with the commit in the kit and in the status file, and push.

STEP 2: BUGS
- Watch the kit yourself, every 3 minutes when you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row.
- Class B (owner decision): leave it on the kit's Decisions page; Chrome asks the owner. Do not answer or build it.
- Class C (setup): fix it in the kit, not in product code.
- The approved design does not change. A wish for another design is class B, not a bug.
- No other event, command, permission, error code or migration than the spec's, and never change hub migration 0053
  or cloud migration 0040 without the lead. The balance is the sum of the lines: never store it. No phone number, bank reference
  or real name in an event, a log or the repo. If the spec itself looks wrong, stop and write it in the status file
  for the lead.
- 3 to 5 bugs per push. Before a push: git fetch, merge the lane if it moved, merge origin/module-02b-tk,
  pnpm -w typecheck, pnpm -w lint and the related tests as CLAUDE.md says. No amend, rebase or force-push.
  Never skip, delete or loosen a test.
- A push to this lane starts no CI (owner 2026-12-28): it runs at the merge PR. So before the push run `pnpm -w typecheck && pnpm -w lint`, the related tests and the browser files of the screens you changed, all green. Then put the commit under test (`pos-qa kit build <sha>`), post "RESTART READY" with the commit.
- With every push copy the kit's state into docs/plans/08e-status.md: open and closed bugs by class, open Decisions,
  answered ones in the owner's exact words, the tested commit.
- A bug that fails re-verification twice: write it in the status file as "FOR THE LEAD", with what you tried.
- When Chrome QA reports a clean last full round and every class B is answered, set the State line of the status file to
  "READY FOR MERGE. Phase 7A" with the tested commit, and push. Do not open or merge a PR; that is the lead's.
  Then go back to step 0 and wait for the next phase.
Ideas for later phases: one line each under "Later" in the status file.
- Once a day look at `pos-qa check`. If the last backup is older than 26 hours, run `pos-qa backup` and tell the owner if it fails.
