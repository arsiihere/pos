# 07 · Owner View — design hand-off

These are the owner's dashboard screens for sales, leakage and cash. The same screens are used in two places:
- the **owner app** (cloud; every allowed branch);
- the **hub admin page** `/admin/owner/` (restaurant Wi-Fi; one branch).

They are designed to spec 07 v0.9.1 plus the owner's v0.9.2 items (A1–A7, 12 Dec), for any restaurant from 1 to 15+ branches.

## Look: direction C (12 Dec)
The owner approved **direction C (Soft cards)** as the look. It is in **`design-c/`** (`design-c/INDEX.html`, 40 frames, PNGs, tokens). C supersedes the look of the v1 Pulse frames in `design/`. The v1 frames stay as the reference for content, states and sources; where a state exists only in v1, the content is binding and the look follows C.

## Start here
1. **`SIGNOFF.md`**: the one-page checklist to approve before plan batch 6.
2. **`design-c/INDEX.html`**: the approved look (C). **`INDEX.html`**: all 59 v1 frames (content and state reference), grouped by screen. Each image links to its live HTML frame.
3. **`CHANGES.md`**: the decisions, the IA, the states table and the hostile review.
4. **`MAPPING.md`**: screen → frames → components → data field → action → client file.
5. **`GAPS.md`**: proposed spec rows. G-1–G-7 = v0.9.2 (owner-approved); G-8+ = new; D-* = deferred.
6. **`TAPS.md`**: tap counts per journey, 9 / 16 → 6 / 13.
7. **`strings-table.md`** (230 keys, en + ur) and **`urdu-todo.md`** (190 new drafts for native review).

**Phase 1–3 records:**
- `FEATURES-AUDIT.md`: screens, journeys, conflicts;
- `INHERITED.md`: inherited rules;
- `WORK.md`: how owners check;
- `IDEAS.md`: ranked ideas.

## Files
- `design/*.dc.html`: frames named `<Screen>__<WxH>__<en|ur>`. The red dashed line marks the device fold. `*Sources` frames show each figure's source field.
- `design/screens/*.png`: one per frame (full height).
- `design/pulse-07-owner.css`: the new `ov-` component layer (tokens only). Goes to `packages/ui-kit/components/`.
- `design/ds/`: a copy of `packages/ui-kit` (tokens, bundle, fonts) as built. `design/frames.css` is frame chrome only.
- `gen/`: the generator (`python3 gen/build.py --png` needs Playwright + Chrome; `python3 gen/docs.py` writes the string tables). Every figure comes from one fixture set with asserted totals.
