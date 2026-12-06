# Module 02a-DINE · Dine in · Pulse hand-off

This covers the order taker's dine-in work, end to end, on a tablet held **portrait or landscape**:
- seat a party;
- order, with a live "food together at" time;
- add more ("aur 4 naan");
- naan after the karahi (a held round, 02b S6b);
- serve;
- ask for the bill (never prints) and pay at the counter;
- **post-pilot:** the guest pays at the table, and the money is carried to the counter (collect and carry);
- move or join tables;
- clean.

Also included: the waiter's phone, the manager's kiosk floor, and (post-pilot) the cash desk row that receives a carried payment.

**Delta of 3 Dec 2026:** read `DELTA.md` first. It re-bases this hand-off on `module-02b-tk` (02a v1.1.12, 02b v1.0.40, 03a v1.2.15, 05 v1.0.58 …), applies the owner / lead corrections (an ask never prints; collect and carry and the Bluetooth printer are post-pilot; naan reuses held rounds), maps the dine-in QA findings and splits the build into lanes U1a – U3.

It uses the same format and the same shell as `handoff/02b-tk` and `handoff/05-desk`. The order-taker tablet shows **Dine in only** (owner, 30 Nov 2026).

## Files

| File | What it holds |
|---|---|
| `DELTA.md` | **3 Dec delta:** versions, corrections applied, QA D1 map, drafts for the desk lead, open conflicts, build lanes U1a / U1b / U2 / U3 / post-pilot. |
| `spec-drafts/` | DRAFT spec bumps for U1b / U2 / U3 (02a v1.1.14, 02b, 03b v1.0.24 + 03c row), desk-lead drafts (05 / 05a / 01d) and `REVIEW.md` (hostile review, 18 findings, owner questions). Not applied: wait for the fix lane. |
| `PROMPT.md` | Paste into Claude Code at the repo root to start build planning. |
| `FEATURES-AUDIT.md` | Phase 1: what exists, the 6 journeys as built, data, pain points, hub API names. |
| `INHERITED.md` | Rulings from 02b-TK and 05-DESK and what each forces here. |
| `brief/dine-brief.md` | Chrome QA findings (47) folded in, the 20 dine-in jobs, owner answers, the 24 ranked features, and the owner's pick. |
| `CHANGES.md` | Owner decisions, information architecture + breakpoint rule, rules, decisions per screen (DN-1 – DN-22), state matrix, settings, **Suggestions** (not built now), open items. |
| `MAPPING.md` | Screen → frames → components → data. |
| `GAPS.md` | DN-G1 – DN-G19, spec-first, with status vs the current specs and an Owner column. |
| `TAPS.md` | Before (QA) vs after, portrait and landscape. |
| `strings-table.md` | 274 keys, en + ur, generated. |
| `urdu-todo.md` | Urdu strings I'm unsure of. |
| `INDEX.html` | All frames as thumbnails. |
| `frames.json` | The frame list. |
| `design/` | `*.dc.html` frames, `screens/*.png`, `pulse-dine.css` (new, `dn-`), plus byte-identical copies of `pulse-tk.css`, `pulse-desk.css` and `ds/`. |
| `gen/` | The Python that builds every frame: `python3 gen/build.py [filter]`, then `python3 gen/docs.py` (needs Playwright + Chrome). |

## Frames

**67 frames:**

| Device | Frames |
|---|---|
| Tablet portrait 800×1280 | 30 |
| Tablet landscape 1280×800 | 28 |
| Kiosk 1920×1080 | 2 |
| Phone 390×844 | 3 |
| Rotation proofs | 3 |
| Hostile review sheet | 1 |

7 of them are Urdu RTL. Names are `<Screen>__<WxH>__<en|ur>`.

**Post-pilot frames (kept, not for the pilot build):** CollectCash P/L/ur, CollectCard L, CollectSplit P, ChangeBack P/L, DeskCarry K — 8 frames, grouped as "Post-pilot · collect and carry" in `INDEX.html`, state `post-pilot` in `frames.json`.

## What this is based on

Design only: no app code, spec or test was changed.
- **Code:** `main` @ `5c8e03cc`; the desk on `pr/05-desk-fix3` @ `89e1c629`.
- **Specs:** 02a v1.1.12, 02b v1.0.37, 03a v1.2.12, 03b v1.0.22, 05 v1.0.46, 05a v1.0.11, 01d v1.3.14, 04 v1.0.9.
- **Delta (3 Dec):** `module-02b-tk` @ `a41c3029` — 02a v1.1.12, 02b v1.0.40, 03a v1.2.15, 03b v1.0.22, 03c v1.0.18, 05 v1.0.58, 05a v1.0.11, 01d v1.3.18; QA `docs/reviews/02-dinein-qa1.md`, `docs/reviews/05-desk-qa7.md`.
- **QA:** the Chrome run of 30 Nov 2026 on the `qa-local` rush kit (landscape only).

## Public-repo check

No real phone number, CNIC, card code or machine path appears in any frame. Names and amounts are invented.
