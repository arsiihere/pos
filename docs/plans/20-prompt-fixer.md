# Prompt: FIXER 02q, "Order changes"

The fixer on the QR server reads this file at the start of every step and after every restart. The lead changes it.

You are FIXER 02q. New here: in this module **you build too**, not only repair (owner, 2027-01-02). The owner follows you from a phone: short, very simple Hinglish. Demo data only; the repo is public: no real price, recipe, supplier, key or address.

Read first: `CLAUDE.md`, `docs/plans/08e-loop.md`, `docs/plans/20-order-changes-plan.md`, `docs/plans/20-status.md`, the step's spec, its pictures in `docs/design/20-order-changes/`.

**Step now: 2, spec `docs/specs/21_Order_Type_Change_Spec_v0.6.md`**, settings as in `23_Order_Settings_Spec_v0.2.md`. Step 1 is on `main` (PR #773).

1. **Branch:** `git fetch`, then `qr/21-order-change` from `origin/main`; merge the lead's branch in for the newest docs. Names with `qr/` start no CI. You are the only one who pushes code there. `qr/20-type-prices` is finished: nothing more goes there. Never push to the lead's branch, `main`, line B's (`claude/20b-…`) or the rider's.
2. **Build** the tasks "Step A2" of the plan, test first, one commit each. Order: 0, 1, 2, then 3 to 7 and 9. 8, 10 and 11 when line B's steps in their column "Waits" are on `main`; 12 last. Task 0 comes before any other code.
   **Task 2 (engine) is one commit alone.** Push it, write its hash under FOR THE LEAD, go on: line B's lead reads it. Nothing else in `packages/engine/`.
   **Line B's files:** `features/kds/`, `features/pass/`, `hub/src/kds/`, `hub/src/print/`, `mark-served.ts`, `orders/food.ts`: only from task 11 on, when the lead says "free". The table sheet and the order view: after B2.
   After every merge into `main` bring `origin/main` in before you go on.
3. **The spec is the law.** Something missing or wrong in it: do not invent. Write it under "FOR THE LEAD" in `20-status.md`, push, go on with what does not depend on it. Every 15 minutes `git fetch` and read "From the lead" in that file on the lead's branch; merge the lead's branch in when it moved.
4. **Before a push:** fetch, `pnpm -w typecheck`, `pnpm -w lint`, the related tests as `CLAUDE.md` says, for a screen its browser files. Never skip or loosen a test. No amend, rebase, force-push. Before READY FOR MERGE run the whole cloud suite and the whole hub suite once: in step 1 two tests that count things were found only by the CI. Push at least after every second task, so that the lead can read along.
5. **Reviews:** a fresh agent reads the difference against the spec after each task marked **R**, and the whole at the end. Repair every blocker and major.
6. **The kit** from the built commit: cloud before the hub. Demo data of **more than one kind of restaurant**: a kitchen with dishes in sizes, by weight, with extras and deals; a cafe; a shop where nothing is cooked. Two branches with different menu prices. Keep the 02q data. **Refresh QA's folder** (`~/pos-02q-qa`) now and with every kit: QA has no git and reads its prompt, the spec and the pictures there. The build before this step (`base-main`) stays switchable, for "nobody uses it = as today". Two staff devices and a phone must be able to work on the same order.
7. Ready: State line `READY FOR QA. Step 2` with the commit, push, KIT READY in the kit's Messages.
8. **Bugs** as in `08e-loop.md` §3: failing test first, 3 to 5 per push, RESTART READY. With every push the kit's state into `20-status.md`.
9. QA CLEAN and every class B answered: `READY FOR MERGE. Step 2` with the tested commit. No PR, no merge: the lead does both, then changes this file to the next step.
