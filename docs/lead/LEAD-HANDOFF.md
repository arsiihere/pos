# Lead handoff — restaurant POS (arsiihere/pos) — updated 10 Dec 2026, 22:45 PKT

Read this whole file before answering the owner. It replaces a very long chat.

## 1. Who you are, who the owner is
- You are the **reviewer / lead and the ONLY merger** into `module-02b-tk` (and `module-02b-tk` → `main` as checkpoints). Lanes (separate Claude Code sessions) write code on `lane-05/<name>` branches; you verify, flatten, open a PR, wait for CI, merge **only with the owner's clear "yes / kardo"** for that merge (the auto-mode classifier blocks merges without it).
- Owner: **Arslan** (engineer, builds this POS for his father's restaurant **Arif Chatkhara**, Lahore; pilot target **28 Feb 2027**; later sold as a product to many restaurants). Talk in **Hinglish, direct and honest**, explain with restaurant examples, give **copy-paste prompts** for lanes / the laptop kit session / Claude-in-Chrome QA. Never decide product questions silently: give a recommendation, let him rule. He often asks "ye kia msla ha" → explain plainly with a story.

## 2. Merge flow (exact)
```
git fetch origin
# lane contains module?  git merge-base --is-ancestor origin/module-02b-tk origin/lane-05/X
# check: no .github / migration surprises / PNGs / settings.json changes unless intended
T=$(git rev-parse origin/lane-05/X^{tree})            # if lane contains module tip
# or T=$(git merge-tree --write-tree origin/module-02b-tk origin/lane-05/X)  # if module moved
C=$(git commit-tree $T -p origin/module-02b-tk -F msg)   # end message with the Co-Authored-By / Claude-Session lines
git push origin $C:refs/heads/pr/X
gh api repos/arsiihere/pos/pulls -f title=... -f head=pr/X -f base=module-02b-tk -f body=...
# wait for 20 checks:  gh api repos/arsiihere/pos/commits/$C/check-runs?per_page=100
gh api -X PUT repos/arsiihere/pos/pulls/N/merge -f merge_method=rebase   # main: merge_method=merge
```
- Re-run CI = push an empty child commit (`git commit-tree $C^{tree} -p $C`) to the same pr branch (you can't re-run jobs: 403).
- Two lanes touching the same file can merge "cleanly" but break (duplicate import happened once): after a merge-tree of two lanes, grep for duplicate imports / i18n keys; CI catches the rest.
- When two lanes are ready together, stack them in one PR (two commits) and close the older PR.
- Never: bypass hooks, change CI unless the owner asks, edit a merged migration (new additive migration = next free number), run `pnpm test:perf` in the cloud, commit secrets.

## 3. State now
- `module-02b-tk` = **6ac25bd0** (QA19 fixes merged as #696: desk, orders, Pass, engine; golden chunks g (engine) + h (orders)). Before that 7b6a2586 (contains: QA17 + QA18 fixes, CI golden split, 08c food cost, 08d inventory part 1, 08 v1.4.3 docs, 08 cross-spec rows, QA18 kitchen timing 03a v1.2.20).
- `main` = **8d38d7ae** (old checkpoint; next checkpoint after a clean QA round).
- Next free migrations: **hub 0044, cloud 0030**.
- Spec newest versions on module: 00 Foundation v1.18, 00 HPA v1.18, 01 Setup v2.16, 01b v1.18, 01c v1.7, 01d v1.3.31, 02a v1.1.28, 02b v1.0.55, 03a v1.2.21, 03b v1.0.34, 03c v1.0.31, 04 v1.0.9, 05 v1.0.80, 05a v1.0.13, 05b v1.0.1, 05c v0.2, 08 v1.4.3. Rule for lanes: **next free number on top of the module's newest at their final merge**; whoever merges second renumbers.
- CLAUDE.md conventions: statement pins = pre-08c + 3; use `SCREEN_KEYS.length` (7, `inventory` is 7th), never hardcode.
- CI: gate.yml (PRs / pushes) + lane-e2e.yml (lane pushes); kiosk 6 + tablet 5 e2e shards, golden service in chunks a–f (fresh hub each), golden day one file (`05-golden-day.spec.ts`; start `-b` past ~5 min), ≤ 18 jobs; ~7–12 min when not queued. Lanes: "rerun only failing specs locally (TZ=Asia/Karachi), fix all, push once".

## 4. In flight (check each before acting)
| Item | Where | Status |
|---|---|---|
| QA19 fixes ×4 | lanes `orders-qa19-fix`, `desk-qa19-fix`, `pass-qa19-fix`, `engine-qa19-fix` | prompts given; owner may or may not have started them. Rulings: `docs/reviews/00-qa19.md` on `lane-05/qa19-report` (owner later made **QA19-33 MAJOR**, not BLOCKER; BLOCKERs = QA19-1 day-start stale order panels, QA19-2 phone Close-the-day won't scroll) |
| QA20 back-office QA + UX (hub admin, owner app, manager tools, 08c, 08d, access / permissions) | Chrome on the laptop | **report has arrived — the owner will paste it in the new chat**. Owner suspects: (1) a permission only works if the matching screen is attached, and hub admin isn't a screen, so people can't get back into the hub; (2) Manager holds every power and can't be split; side menu items disappear when switching tabs. Expect an access-model design + UX fix lanes. |
| Smart kitchen priority spec **03d** | `lane-05/priority-spec` (03d v1.0 at 5a46a007) | a rulings message (OQ-1 no plugin system: per-branch platform-admin setting; OQ-16 gates incl. a new carry-able rush 5c; OQ-18 yes; OQ-19 off by default; OQ-20 shadow mode spec; OQ-21 never break a promise → reserve 2 min) was given to send; **OQ-17 open: how the pilot Tandoor works** (naan one by one = 12-slot station, or batches) — ask the owner. Then: prototype (step 0) → build → kitchen QA round → shadow week. |
| Priority BEFORE sim | `lane-05/engine-priority` (tests + docs/reviews/03a-priority-sim.md) | **don't merge** (pins today's numbers; becomes the before/after harness for the build lane) |
| Plugins spec | `lane-05/plugins-spec` | **stopped by owner**: build everything first, split into paid plugins later |
| Laptop QA kit | `lane-05/qa-local-setup` (97b31217) | Kit tab http://localhost:3399/kit (allowlisted buttons, slips viewer, "Ask the kit operator" inbox → terminal session answers with `qa.sh inbox` / `qa.sh answer`) |

## 4c. Update 11 Dec 19:56 (read this before 3–4b)

**Merged into module-02b-tk:** #697 QA21 four lanes (desk / manager / dine / pass; specs 05 v1.0.81–82, 01d v1.3.32–33, 03a v1.2.22–23, 02b v1.0.56–57, 03b v1.0.35–36, 03c v1.0.32–33, 02a v1.1.29) and #698 QA21 follow-up (05 v1.0.83, 01d v1.3.34, 03b v1.0.37, 04 v1.0.10). **module-02b-tk = 84fb8322.** main still the old checkpoint. Next free migrations: hub 0044, cloud 0030 (re-check).
- QA21 report + lead rulings: `lane-05/qa21-report:docs/reviews/00-qa21.md` (1 BLOCKER QA21-1 split-bill returns, 5 MAJOR; all fixed). Urdu strings for native review: `docs/reviews/urdu-review-qa21.md`.
- Merge lessons: four lanes all took the same "next" spec numbers; renumber in merge order (merge-file union of the changelog hunk). Two lanes changed `not-started-tick.ts` `tableCodeOf` (QA21-7 seats vs QA21-8 lines): textual merge was clean but didn't compile; check overlapping files after every multi-lane merge. A new Urdu string can break e2e regexes built with `tr()` (fill isolates Latin-letter values only).
- The shared e2e hub never runs the print worker, so receipts there stay "Not printed" (QA21-5 behaviour is right). `05-desk-qa17:126` is still flaky (shared-hub state); desk specs also leak state into each other when run together locally (separate work, not pilot-blocking).

**QA22 is running now** on the laptop: kit `lane-05/qa-local-setup` @ 187ac47c serving app 84fb8322 (bundles staff index-3COe_1XB.js, KDS index-BrdU-jWx.js), fresh data. New kit buttons: printer unreachable / back, hub clock set / +30 min / +1 h. Printers on fixed 172.17.0.1:9301 / :9302 (Docker bridge). The tester prompt covers QA21 -1 to -35, the follow-up fixes, a day across midnight plus two business days on one calendar date, ledger vs day reports, kitchen timing. Next: rule on QA22, then lanes, then the hardware day.

**Smart priority (do NOT build defaults on old numbers):**
- Step 0.6 picked R3 = quality, reserve 2, ε 1. Spec 03d v1.1 on `lane-05/priority-spec` @ 5c565948c (P-1(a)/(b), 5c worst quote ≤ 44, S5, S4 row).
- Step 0.7 prompt sent to `priority-build`: reserve 1 vs 2 vs an "adaptive reserve" formula (r = e^(−s/μ), S = σ((g − w·r)/5)), then the full build steps.
- **Red-team (`lane-05/formula-redteam`, report ~05:00 11 Dec, not yet reviewed by the lead):** the formula is worse than fixed reserve everywhere (risk estimate 13–37 % vs 85–95 % real) → verdict leaning drop. More important: the step-0.6 harness let a pan with an overdue dish be reused at once. With real pans, quality R3 is later than OFF (15.0 % vs 10.4 % late), balanced 9.5 %. Reserve 2 makes pushed orders late 16 % on 5c. And a lateness cliff: a late dish re-placed behind five later orders → 48 min late (check whether OFF has it too).
- Next: get the red-team report, make priority-build adopt the real-pan harness, re-measure every policy, fix the cliff, re-pick defaults, and only then bump 03d again. The owner's weighted multi-factor formula idea is parked until the simple one stops failing.

**Owner readiness answer (11 Dec):** not live yet. Order: QA22 clean → a hardware day at the restaurant (mini PC, fixed-IP printers, tablets, phone, router restart, UPS, backup/restore) → one slow weekday lunch running in parallel with the old system → 2–3 full days → a weekend → Friday rush last.

## 4b. Update 22:45
- **QA19 fixes merged (#696).** Next: **QA21** = retest QA19 (report `docs/reviews/00-qa19.md` on `lane-05/qa19-report`) + regression, same kit / Chrome prompt shape as QA19 (Kit tab, inbox).
- QA19 leftovers for a later lane: Activity rows for QA19-33 (needs a new hub event) and QA19-7 (item + amount on ItemRemoved or a 04 lookup); 04 spec "Changed by 02b v1.0.55" marker (voids/plan.ts V1); merged-table payment rows still show the main table (QA19-30 partial); phone "Tandoor: n not started" can't name orders (not-started-tick has no order detail); 05 R5-13 vs 01d QA19-20 phone urgent card (record in 05); 4 `dl-deeplinks` tests red on base (not in the lane set); run `pnpm test:perf` on the laptop for stations-live (now runs pass 1 per station, budget ≤ 5 ms); golden day steps 17–18 fail locally in a cloud container on base (clock?), green in CI.
- **03d spec final** at `lane-05/priority-spec` 5d610a1a (gate table §3.12, "What the customer is told" §3.10c). Open: **OQ-17 Tandoor** (owner asking: naan one by one vs batches); **OQ-25 customer display** (lead recommends (a) a "Ready" strip below the bill being paid; needed only before the display build step). **Next: `lane-05/priority-build` STEP 0** (prototype in the engine behind `smart_priority`, 5c added to BEFORE, BEFORE/AFTER table vs the gates, Tandoor both ways, reserve 1 → 2 min if 5a breaks). The prompt was given to the owner.
- QA20 (back office / access / 08 / UX) report: the owner will paste it in the new chat.

## 5. Owner rulings to remember (newest first)
- **Pilot = kitchen engine.** It goes to pilot only when Smart kitchen priority is "perfect": three gates — simulation gates + property tests; a kitchen QA round on the laptop; a **shadow week** at the restaurant (engine runs on real orders, only shows what it would do).
- **Smart kitchen priority model** (03d): scheduled vs queued lines; backfill may push a booking past its target by up to its partner's **hold time**, may use the promise padding but always keeps ≥ 1 min (promise never broken); no early fire while the partner can't start; same-order same-station dishes in parallel; freed slot → least slack first, then per-station order-type weight (Higher/Normal/Lower) only while all promises stay safe; hold-time presets naan 3 · BBQ/tikka 5 · fish 5 · karahi/handi 8 · daal/nihari/paye 10 · chai/drinks 2 (min). The sim rush is ~1.5–1.7× over capacity, so "average quote ≤ 30" was impossible; gates were revised (OQ-16).
- **Record the truth, never invent data**: Start not tapped = not started (no inferred Start on two_tap stations; the Pass taps for screenless Tandoor/BBQ/Handi). Make problems visible instead: "not started" after 2 min to the station's KDS + Pass point; manager notice per station after the cook time; "cooking long". KDS taps record the device, not a person (per-cook attribution = future "who's on this station").
- Kitchen timing (03a v1.2.20): a fire never passes the promise; Done/served re-plans the station (fires only move earlier); early fill per free slot for queued lines (`isQueued`).
- **QA19-7**: removing a line after its ticket printed (or Start) = a void with manager approval, in Money trail / reports with item + amount; before print free, with an Activity row.
- QA19-33 (offline round refused because the bill was paid meanwhile): never drop it; card "bill was paid · 1 × item not sent · Start a new bill / Discard", tile "1 order not sent", Held until decided.
- Paying never fires food except the pay prompt's "Send now"; one kitchen ticket per round per station; a done line at a printer-only station prints "DONE AT PASS · CHECK BEFORE MAKING".
- 08: CloseDailySheet budget ≤ 500 ms on the pilot box; laptop Z2 passed (154/172 ms) → **ON at pilot**; Z3 check on the pilot box.
- Rust engine port: **not now**; record engine decision time p95 during the pilot and decide with data.
- Faster CI: done by splitting golden files (no test skipped). Self-hosted runner later if needed.
- Earlier cumulative rulings live in `docs/reviews/00-qa12.md … 00-qa19.md` (each on `lane-05/qaN-report`) and in the specs' "Changed by" markers.

## 6. Pilot checklist (not done yet)
QA19 fixes → QA21 (retest) · QA20 findings → access model (hub admin areas as permissions, split manager powers, stable side menu) + UX lanes · Smart kitchen priority (spec → prototype → build → kitchen QA → shadow week) · real hardware (mini PC, thermal printer, tablet APK, Wi-Fi, UPS) · Stress Day (5 counters) · backup / restore · PRA (tax) decision · owner app sales / day view · **repo is public** (decide private) · next `main` checkpoint after a clean round.

## 7. QA laptop (owner's, /home/arslan/pos)
Ports: counters 3301/3302, tablets 3303/3304, Imran phone 3305, KDS 3306, Pass 3311, Control 3399 (/kit), owner app 4300/owner, hub 3300. Demo PINs: Arsalan Owner 1111, Imran Mgr 2222, Nadia Mgr 3333, Sana 4444, Ali 5555, Zain Senior cashier 6666, Bilal 7777, Owais 8888, Kashif Pass 9999. Owner app owner@qa-desi.test / qa-desi-demo-1. Printer roll is out: slips are text in qa-local/slips/ (Kit tab shows them). Only one tester at a time.

## 8. Flake method
Every red that isn't the PR's fault: re-run once via empty commit, then give it to a lane to root-cause (reproduce under load with tracing, ≥ 30 runs; test race → fix without loosening; app bug → stop and report). ~2 of 10 flakes so far hid real bugs (banner covering tiles, seat sheet).
