# Module 05-DESK · Cash desk · Pulse hand-off

The cashier's **Cash desk** (kiosk first, then tablet and the approver's phone) plus the **Manager tools** it hands off to: every bill in the restaurant gets paid here, shifts open and close here, and the day closes from Manager tools. Same format and the same shell as `docs/design/handoff/02b-tk` (top bar, screen tabs, context slot, person chip, day/shift banners, `tk-` components).

- `PROMPT.md` — paste into Claude Code at the repo root to start the build planning.
- `FEATURES-AUDIT.md` — Phase 1: what exists today (code, spec, 05 design), journeys as built with tap counts, data gaps, pain points, exact hub API names.
- `brief/desk-brief.md` — Phase 2 (20 jobs) and Phase 3 (24 ranked features, product defaults, the pilot set the owner picked: "recommended set").
- `CHANGES.md` — information architecture, rules, per-screen decisions, the state matrix, settings, the hostile review, open items.
- `strings-table.md` — every string key, **en + ur** (generated from `gen/strings.py`).
- `MAPPING.md` — screen → frames → components → data (endpoint) it reads / writes.
- `GAPS.md` — what the design needs that the hub API / specs don't give today, with the spec to change.
- `TAPS.md` — tap counts, today vs this design.
- `slips/` — the thermal slips (receipt, check bill, token, kitchen ticket, printer test) at 80 and 58 mm: golden text renders, PNGs, bug diagnosis, ESC/POS command map, paper table (`slips/README.md`).
- `INDEX.html` — all 81 frames as thumbnails; `frames.json` — the frame list (stem, device, language, state, title).
- `design/` — `*.dc.html` frames (static HTML at device size), `screens/*.png` (one per frame), `pulse-desk.css` (new, `dk-` prefix, no new tokens), `pulse-tk.css` + `ds/` (byte-identical copies from `02b-tk`).
- `gen/` — the Python that builds every frame and screenshot: `python3 gen/build.py [filter]` then `python3 gen/docs.py` (needs Playwright + Chrome).

Frames: **81** — kiosk 1920×1080 **73** (incl. 2 customer-screen frames), review sheet **1**, tablet 1280×800 **2**, phone 390×844 **5**; Urdu RTL **11** (inside the count). Owner rulings of 29 Nov 2026: `CHANGES.md §0` and **round 2 + desk-guard alignment: `CHANGES.md §0b`** (canvas page "Owner round 2"). RiderSettle is drawn but **LATER** (not in the pilot).

Design only: no app code, spec or test was changed. Code read on `lane-02b-tk/qa1-final-flat` @ `291f2ccf` (contains `module-02b-tk` @ `4096a0cd`); specs 05 v1.0.36, 05a v1.0.7, 01d v1.3.8, 03c v1.0.16, 04 v1.0.9, 05c v0.2; round 2 aligned with 05 **v1.0.40** DG-1 – DG-16 (`lane-05/desk-guard` @ `d4136cc2`).

Public-repo check: no real phone number, CNIC, token secret or machine path in any frame. Names, plates, bill and PRA numbers are invented.
