# 05-DESK Cash desk — build-planning prompt

Paste everything below the line into Claude Code at the repo root (with this hand-off at `docs/design/handoff/05-desk/`).

---

You are planning the build of the new **Cash desk** from the design hand-off in `docs/design/handoff/05-desk/`. Read, in order: `README.md`, `CHANGES.md`, `MAPPING.md`, `GAPS.md`, `TAPS.md`, then the frames you need (`INDEX.html`, `design/screens/*.png`). Read `CLAUDE.md` first and follow its pipeline: **spec first** for anything in `GAPS.md`, never silently diverge.

1. **Client-only work first** (no spec bump): everything in `MAPPING.md` whose data column names only endpoints that exist today. Reuse the 02b-TK shell and components (`features/staff/shell/**`, `features/staff/orders/takeaway/PayPanel.tsx`); do not fork a second pay panel — the cash desk pay column and the takeaway pay panel become one component.
2. **Spec rows** for every `GAPS.md` item marked *pilot*: propose the bump per spec (05, 05a, 01a, 01b, 04, 01d), each through a hostile review in a fresh session, then STOP for owner review.
3. Write the plan to `docs/plans/05-desk-plan.md`: tasks of ~5, TDD, each citing the frame(s) and the spec §.
4. Keep the rules in `CHANGES.md §2` (one selected / empty / badge style, ≥ 14 px, money LTR, 56–72 px targets, plain words) and the money rules in `CHANGES.md §6` (hostile review) as acceptance criteria.

Do not change code in this task.
