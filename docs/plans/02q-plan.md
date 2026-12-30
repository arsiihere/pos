# 02q Table QR ordering: build plan (spec v1.1)

Status: **in build since 28 Dec 2026 (D-51)**. PRs, merges and installs only on his word.

**Spec:** `docs/specs/02q_Table_QR_Spec_v1.2.md`. **Stories:** `docs/stories/02q-stories.md` v0.9. **Pictures:** `docs/design/02q/round3/` (guest), `docs/design/02q/` (tablet, kitchen).

## Rules

- TDD: failing test first; one task, one commit, spec section in the message. Fresh review after each batch; tasks marked **R** (race or money) get a second one.
- **Phases, roles, branch, CI and merging: `docs/plans/02q-loop.md`.** The batches below are the tasks; the loop says which phase takes which.
- `lane-05/inventory-08e` is another lead's. Files both need: `packages/events/src/config.ts`, the snapshot builder, `packages/domain/src/errors.ts`, `apps/client/src/i18n/en.ts` and `ur.ts`, the owner app's `App.tsx` and `Shell.tsx`, `packages/events/src/owner-view/owner-day.ts`: small additions, never a reorder. Hub and cloud migrations are numbered separately, each with the next free number at merge time (08e holds cloud `0039`).
- QR is off by default; with it off, the golden day gives the same texts and events as today. This is checked at the end of every batch.
- A behaviour the spec does not cover: stop, spec first.

## Phase 2, state (lead)

Built on `qr/02q-phase-2` (owner, 29 Dec 2026: go on while Phase 1 is in QA), merged into `qr/02q-table-ordering` when Phase 1 is clean. The fixer never writes on this branch.

| Task | State |
|---|---|
| 6. Migration 0054, codes, scan, "Are you together?", names | done, except V-9b (the timeout: with task 12, it needs to know who has the page open) and V-4's question on the tablet |
| 7. Parties, bills, folds, repair (taken from Phase 3: a paid or cleaned table must end its visit before QA scans) | done. T-3b runs the real commands with random staff and guests; it found that a table with an old bill open for corrections let a new party's bill reach the old phones: spec row B-3. 700 seeds clean, 13 kept |
| 8. Shared cart, and the snapshot key `table_qr` as the hub reads it (§5.3; the cloud half is task 14) | done: T-4, C-1 – C-3, V-1b |
| 11. Guest door: own listener, limits, checks by state | done: T-16, T-17, T-24 for the routes of this phase |
| 12. Stream, menu, what is sold out, the timeout V-9b | done, built with 11 (one service); open: item time (Phase 4), V-4's question |
| 17. The page: scan, name, "Are you together?", plain menu, live cart, reconnect, English and Urdu | done; seen in a real browser with two phones (Chromium only, not yet a real phone). Dishes that need a choice, and deals, say "Ask the order taker" until task 18. For task 18: the Urdu fonts are 317 KB, over the 200 KB budget of the first load |
| 12b. V-4's question on the tablet ("Same guests?") | done; "just pressed Send" comes with Send (Phase 3). An order kept as unsent and opened again later forgets the answer: the phones scan once more |

The prompts of the fixer and of QA for Phase 2 stand on this branch and begin to count when it is merged into `qr/02q-table-ordering`. The owner's ten minutes with a real Android and iPhone (task 4): `tools/phone-test/run.sh`, one command on his Linux laptop; it opens a page with two cards and eight steps.

Left from the review of Phase 2 for task 9 (quote): the cart marks a dish "Sold out" only when none is left, not when fewer are left than the line asks for (C-5); the quote reserves the real quantities and marks the line then.

H-5 (`TABLE_NOT_FREE.details.guest`: a waiter with a draft for a table a guest has just opened reads what happened and can send his round there; QA P1-21) belongs to task 21.

The migration is 0054: 08e's 0053_suppliers came to `main` first (29 Dec 2026). A hub that has run it as 0053 (the QA server) needs a reset.

## Phase 3, state (lead)

Built on `qr/02q-phase-3` (Phase 2 as given to QA, with `qr/02q-later` in it), merged into `qr/02q-table-ordering` when Phase 2 is clean.

| Task | State |
|---|---|
| 9. **R** Quote | done: T-9 (24 random runs of menu, tax, charge, rounding, a changed config, a removed charge), one share of a split already paid; refusals with how many are left (closes C-5) |
| 10. **R** Send, 5 s undo, `submitGuestRound` | done: T-5, T-6, T-7, T-15 |
| 10b. Alerts `guest_order` and `guest_call { not_sent }` | done. With 13: Paid and Clean close an open `guest_call` (until then it ends by itself after 15 min). With 13 and 13b: audience and audit words of `GuestBillAsked`, `GuestOrdersPaused`, `TableQrCodeSet` (no socket gets them today) |
| 19. Cart, popup, undo on the page | done; seen in Chromium with two phones, English and Urdu at 320 px: popup, Undo from the other phone, "Order received". Not yet on a real phone |
| 21. Tablet, with H-5 (closes QA P1-21) | done: tile, Needs you, rounds with the name, "They have just pressed Send", "Add to it". With 13b: the Guests row (phones, remove, stop), and "2 phones choosing" on the tile, which needs a frame of its own (scans send no event). Seen in tests only, not yet on a screen |
| 22. Kitchen and Pass: "QR", "ABOUT 1 KG" | done: kitchen screen, Pass, ticket ("QR" on the line with the guests). The weight sheet says what was asked and stays empty (spec B-6). A note as a picture: after the trial (D-48). Not yet printed on the real printer |
| Fresh review of tasks 9 and 10, two of them | done, 29 Dec: 8 major, 16 minor, no blocker. All major ones and 12 minor ones fixed, each with a test. Left on purpose: a `send_id` known to another table reads "sent" (both ids cannot be guessed); "Order received" can come late after a lost line (S-3); the reason word when the timer is ahead of a fold; a discount already on the bill (M-2) |

The prompts of the fixer and of QA for Phase 3 stand on this branch and begin to count when it is merged into `qr/02q-table-ordering`.

### Phase 4, state (branch `qr/02q-phase-4`)

| Task | State |
|---|---|
| 13. Calls, ask-bill, bill | done on the hub (T-12 – T-14) and on the page ("Our table"; seen in Chromium, two phones, English and Urdu at 320 px); a paid bill stays readable on the phone (K-4) |
| 13a. Desk | done: "Wants to pay: Card" on the row. "Is sending an order" on the row and over the bill, then what came, "2 phones choosing" on the tile (frame `guests`, B-11); the receipt's name (X-9); the owner's day line (X-10a: cloud first, then the hub) |
| Tablet | done: calls in "Needs you" with Done, words in both languages. Done also in the table's sheet, where the banner, the inbox and a phone lead (B-11) |
| 13b. | done: remove a phone, stop and allow a table ("Phones at this table"), "Wrong QR order", three audit actions, the 30-day clean-up (T-25, T-26). A new card code has its command since Phase 2; its button comes with the cards page (task 16) |
| 20. Status on the phone | done on the hub and on the page (B-10). A browser look at every word with a real kitchen tap: QA's kit |

### Phase 5, state (branch `qr/02q-phase-5`)

| Task | State |
|---|---|
| 18. Menu, dish page, prices, template A | done: bands, small cards, sizes, options, deals, notes, photos by hand (B-13); seen in Chromium, English and Urdu, 390 and 320 px, with invented pictures. |
| 14. Settings, `serves` | done: cloud 0041, `table-qr` routes, the snapshot key, owner app → Table QR (what works today; the rest of the document is kept as stored), “For how many people” on the item form, card, sizes and “each when n share” |
| 16. Table cards, button for a new code | done: hub admin → Table cards (shown where `guest` is in the hub's config); printed to PDF and looked at, not yet on paper |
| 23. Journey e2e | done: `02q-journey.spec.ts`: two phones (one in Urdu), tablet, kitchen screens, bill, Paid; the Wi-Fi cut during Send. In the lane's CI set (`tools/ci/e2e-shard.mjs`) |

Both prompts for Phase 5 stand on this branch; they begin to count when the lead merges it into `qr/02q-table-ordering`, after Phase 4 is DONE. Not yet seen: the cards on paper, real phones, real photos.

### Phase 6, state (branch `qr/02q-phase-6`)

| Task | State |
|---|---|
| `order` shortcuts (B-2) | done: over the menu, with the price; the owner chooses the dish and how many |
| Item time (P-2) | done: `guest/item-time.ts`, sent with the availability at most every 30 s; the owner's switch |
| 22. A note as a picture | done: 03c v1.0.43 NP-1, 80 and 58 mm; not yet on real paper |
| 15. Photos | done: B-17, cloud 0042, the photo on the dish's and the deal's form, the hub's fetch. **The cloud before the hub** |
| 17a, 18. Design C | done: `template: plain`, styles only (`gq--plain`), as the approved picture; seen in Chromium with invented pictures, English and Urdu, 390 and 320 px: `docs/design/02q/round4`. The owner chooses it on his page Table QR; he has not seen the built pages yet |

### Phase 7, state (branch `qr/02q-phase-7`)

| Task | State |
|---|---|
| 25. Companions, one suggestion at a time, "shown" | done: B-30, hub 0055 `qr_suggestion_shown`. **The cloud before the hub** |
| 26a. Dishes of the day | done: B-31 |
| 26b. Videos | done: B-32, cloud 0043; not yet seen on a real phone (the test browser here plays no H.264) |
| 28. Sums by name | done: B-33 |
| 27. Most ordered today, after the meal | done: B-31, both designs seen in Chromium, English 390 px and Urdu 320 px |

### Phase 8, state (branch `qr/02q-phase-8`)

| Task | State |
|---|---|
| 29. The bill as a PDF | done: B-34 |
| 30. The owner's report: what the phones offered (X-10) | done: B-35. **The cloud before the hub** |

## The first floor trial (D-48)

⚠️ **Changed by the owner, 29 Dec 2026: "Nahi sary phases puray karky phr trial hoga".** The trial comes after all eight phases, not after Phase 5. What this section left for after the trial (15, 17a and template C, item time, `order` shortcuts, notes as a picture, slice B) is built before it. T-20a (load) and T-21 (isolation) still come before any guest scans; T-20a may run as soon as the pilot PC is free for an hour.

The trial comes before slice A is complete: batches 1 – 4, then 14, 16, 17 – 20 with template A, 21, 22 (the "QR" mark and "ABOUT 1 KG"), 23 and 24. The 10 – 15 photos are put on the hub by hand. **After the trial:** 15 (photo upload), 17a and template C, item time, `order` shortcuts, notes as a picture (until then an Urdu note prints "SEE SCREEN", as today). T-20a and T-21 must pass before any guest scans.

## Slice A: usable alone

| Batch | Task | Where | Needs | Proof |
|---|---|---|---|---|
| **1 Ground** | 1. Spec bumps X-1 – X-9, X-7a | `docs/specs/` | – | review |
| | 2. Reserved ids, `guestLineStatus`, codes, events | `packages/domain`, `packages/events` | 1 | T-11 |
| | 3. **R** `submitRound` taken out of `SubmitOrder` | `apps/hub/src/orders/commands/submit-order.ts` | 2 | T-18: staff suite unchanged |
| | 4. Spike: listener on the hub's private IPv4, SSE and Urdu page on a real Android and iPhone; thrown away after | – | – | a note in `docs/plans/` |
| **2 Visit** | 5. **R** Unclaimed holder, `ClaimTable`, `claimIfUnclaimed` | `apps/hub/src/tables` | 3 | claim parts of T-8, T-10 |
| | 6. Migration; scan, join, names | `apps/hub/src/guest`, `apps/hub/src/db/migrations` | 5 | T-1, T-25 (names) |
| | 7. **R** Parties, bills, folds, repair. **First the property test** from `docs/reviews/02q_visit_model.py`, red, then the code | `apps/hub/src/guest` | 6 | T-3b, T-3a; fold parts of T-2, T-3 |
| **3 Order** | 8. Shared cart | `guest/cart.ts` | 6 | T-4 |
| | 9. **R** Quote | `guest/quote.ts` | 3, 8 | T-9 |
| | 10. **R** Send, 5 s undo, `submitGuestRound` | `guest/pending.ts`, `guest/submit.ts` | 7, 9 | T-5, T-6, T-7, T-15; send parts of T-2, T-3, T-8, T-10 |
| **4 Door** | 11. Guest listener, limits, checks by state | `apps/hub/src/guest` | 10 | T-16, T-17, T-24 |
| | 12. Stream, menu, availability, item time | same | 11 | T-22 (hub rows) |
| | 13. Calls, ask-bill, bill | same, `apps/hub/src/billing` | 11 | T-12, T-13, T-14 |
| | 13a. Desk lines, bill commands claim, receipt name, "QR" line in the owner's day (X-10a) | `apps/hub/src/billing`, desk screens | 10 | T-27, T-10 |
| | 13b. X-8: `wrong_qr_order`, audit words; 30-day clean-up; remove phone, pause a table (V-12), new code | `packages/domain/src/voids.ts`, `apps/hub/src/guest` | 11 | T-25, T-26 |
| | 13c. **Load proof on the pilot PC**, script only. Fails → stop, spec first | owner's site | 12 | T-20a |
| **5 Owner** | 14. `table_qr` settings, `serves` | `apps/cloud/src`, `apps/client/owner` | 2 | §5.3 round trip |
| | 15. Photos, hub fetch | `apps/cloud/src`, `apps/hub/src/sync` | 14 | §5.4 limits |
| | 16. Table cards (menu QR + Wi-Fi QR) | `apps/client/src`, hub admin | 6, 14 | print by eye |
| **6 Phone** | 17. Page shell, scan, name, stream, reconnect | `apps/client/guest` | 12 | component tests |
| | 17a. Pictures of template C's cart, popup, undo, after-meal, bill, and C in Urdu | `docs/design/02q` | – | owner looks |
| | 18. Menu, dish page, prices, templates A and C | same | 17 | T-22, T-23 |
| | 19. Cart, popup, undo | same | 17 | component tests |
| | 20. Status, calls, bill | same | 13, 17 | T-23 |
| **7 Staff** | 21. Tablet: tile, "I'll take it", Needs you, QR rounds, clash message | `apps/client/src/features/staff` | 5, 13 | e2e |
| | 22. Kitchen and Pass: "QR", "ABOUT 1 KG", note as a picture | `apps/client/kds`, `apps/hub/src/print` | 10 | ticket by eye |
| **8 Close** | 23. Whole journey, both languages, Wi-Fi cut | `apps/client/e2e/02q-*.spec.ts` | all | T-19 |
| | 24. Pilot PC and router: 200 phones; isolation | owner's site | 23 | T-20, T-21 |

Batches 5 and 7 can run beside 3 and 4 once their needs are in.

## Where the owner looks

| After | He tries | Decides |
|---|---|---|
| Batch 4 + task 17 | Two phones on one table, a plain page: add, send, undo, kitchen gets it | Is the flow right |
| Batch 6 | The real design in both languages with real photos | Look and words |
| The trial | One floor, staff briefed, a week with times hidden | Turn times on; go to slice B |

## Slice B

25. Companions and one suggestion at a time (G-1, G-2). 26. Today's special and video (P-4, G-3). 27. "Most ordered today" and the after-meal screen (PR-4, PR-6). 28. Per-name sums. 29. PDF with "COPY". 30. Owner report: QR sales, what suggestions brought (X-10).

If time is short, cut from the end of this list: 29, then 26.

## Needed from the owner

| What | By |
|---|---|
| The pilot PC for an hour, restaurant closed | task 13c |
| Photos of 10 – 15 best dishes | batch 6 |
| One router and one access point for the test | task 24 |
| Accountant's word on the "COPY" PDF | task 29 |

## Not proven yet

Speed on the pilot PC (T-20a, T-20) and guest Wi-Fi isolation (T-21) are known only on the real hardware. Task 4 checks the phone side first, because the whole module rests on it.
