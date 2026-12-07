# Prompt for Claude Code — 02a-DINE build planning

Paste at the repo root.

---

Read `CLAUDE.md`, then `docs/design/handoff/02a-dine/` in this order:
1. `README.md`
2. `DELTA.md` (3 Dec 2026: versions, corrections, QA map, conflicts, build lanes)
3. `GAPS.md` (status vs the current specs, Owner column)
4. `CHANGES.md`
5. `MAPPING.md`
6. `TAPS.md`
7. `INHERITED.md` and `brief/dine-brief.md` (the 30 Nov record; DELTA / GAPS / CHANGES win where they differ)

Open `INDEX.html` to see the frames. The group "Post-pilot · collect and carry" is **not** part of the pilot build.

This is the dine-in redesign for the order-taker tablet (portrait **and** landscape), the waiter's phone and the kiosk floor. It is design only. Per `CLAUDE.md`, every behaviour change goes **spec-first**.

1. **Wait for the fix lane.** `lane-05/dinein-qa1` (02a v1.1.13, 03a v1.2.16, 03b v1.0.23, 03c v1.0.19; Phase 2 02b v1.0.42, 01d v1.3.20) owns the GAPS rows marked **fix lane**. Don't redo them. Only **U1a** (client-only floor) may start before it merges.
2. **Make the spec bumps from `GAPS.md`** for the rows owned by **02a-dine** (Pilot only; not DN-G6, DN-G7b, DN-G9). Versions after the fix lane's: 02a ≥ v1.1.14, 02b v1.0.42 or the next free, 03b ≥ v1.0.24, 03c ≥ v1.0.20. Rows marked **DRAFT for desk lead** go to the desk lead as the drafts in `DELTA.md` §4 — don't bump 05 / 05a / 01d. Each bump:
   - cites "owner 2026-11-30 DINE" and "owner 2026-12-03 delta";
   - resolves or carries the `DELTA.md` §5 conflicts it touches;
   - gets a test list;
   - goes through a hostile review in a fresh session.

   STOP for owner approval before any code.
3. **Then plan** `docs/plans/02a-dine-plan.md` in the lanes of `DELTA.md` §6: **U1a** floor (client only, now) · **U1b** tile numbers (after the fix lane) · **U2** seat + order screen (after the fix lane) · **U3** table sheet + serve + quick add + naan · **post-pilot** (not planned in detail).
4. **Rules while building:**
   - Same shell, components and pay panel as 02b-TK / 05-DESK.
   - New CSS only in `pulse-dine.css` (`dn-`).
   - Strings from `strings-table.md` (en + ur).
   - "Ask for bill" never prints (R7-4); paper only from "Print check bill".
   - Every tablet screen tested in both Playwright projects, `tablet-portrait` and `tablet-landscape`, plus the 3 rotation cases (mid-cart, open sheet, bill sheet).
5. **Out of scope** — do not build: collect and carry (DN-G6), the Bluetooth printer (DN-G9), auto naan waves (DN-G7b), QR table ordering (on hold), and the Suggestions in `CHANGES.md` §7.
6. **When the build is done,** rerun the dine-in Chrome QA in **portrait** as well as landscape.
