# 08e hostile review: findings, verdicts, changes

| | |
|---|---|
| Reviewed | `docs/stories/08e-stories.md`, `docs/stories/08e-g0.md`, against `main` @ `f700545` |
| Date, branch | 2026-12-26, `review/08e-hostile` (local, not pushed) |
| Inputs | Neither document was in the repo on any of its 1,104 branches. Both were rebuilt from the chat that wrote them (the stories from the live doc export, the G0 from its full text plus its two later edits) and committed first, "as received". `14-suppliers-khata-g1-decisions.md` is also missing; its text was read from the chat that wrote it and is **not** added here. |
| **Verdict** | First review: S-1 ready, T0 to T4 not yet, with F-44, F-45, F-46 open. **The second review (section 11) attacked those fixes and the whole set; its verdict (11f) replaces this one.** |
| Method | Round 1: code reading, 8 throwaway hub scenarios, existing tests. Round 2: one fresh agent per finding, told to disprove it. Round 3: fixes, then fresh agents attack the fixes. All throwaway tests are deleted; no product code changed. |

Tests run on untouched code, all green: hub inventory 345, domain inventory 49, hub petty cash / comp / ready stock 78, client inventory / stock / recipes / day check 333.

## 1. Findings in the documents as received (BLOCKER 0, MAJOR 14, MINOR 13)

Severity is the one after verification. "Money" test output is from real commands on the hub test kit, chicken at Rs 700/kg.

| ID | Sev. | Section | Claim in the document | Evidence | Failure with numbers | Smallest fix |
|---|---|---|---|---|---|---|
| F-01 | MAJOR | T0-8, S-2 | Losing the link "during the day" is the only dangerous case | Run: opening 40,000, closing 30,000, variance +10,000 g, Rs 7,000, flag `over`, reasons `[]`. `close-daily-sheet.ts:188`, `sheet.ts` takes the previous closing whole | 30 kg chicken + 10 kg marinated at night; its recipe is archived overnight; nothing sold. Next sheet: **false Rs 7,000 shortage, shown as certain** | T0-12 |
| F-02 | MAJOR | T0-1 … T0-8 | A newly linked item is simply "included from the next day" | Run: variance 0, flag `ok`, reasons `[]` | Recipe published overnight, 10 kg raw chicken stolen the same day: the 10 kg marinated enters the closing only. **Rs 7,000 theft hidden**; with no theft, a false `under` | T0-12 |
| F-03 | MAJOR | missing story | Below 95 % coverage everything is unreliable; above it, implied fine | Run: `coverage_bp` 9988, +5,000 g, Rs 3,500, `over`, `[]`. `usage.ts:460`, `sheet.ts:322` | One cheap dish without a recipe used 5 kg: false shortage, the sheet does not name the dish (the Food cost page does) | S-9, T0-13 |
| F-04 | MAJOR | missing story | — | Run: `coverage_bp` 10000, same false Rs 3,500. `usage.ts:504` skips lines with revenue 0 | An owner or staff meal without a recipe: false shortage at "100 % coverage" | S-9, T0-13 |
| F-05 | MAJOR | T1-2, T1-3 | N = the frozen set without a count | Run: counting an item unticked after the freeze answers 422 while it stays in the frozen set. `CloseDailySheet` subtracts it, T1-2 did not | Oil unticked at 6 pm: "1 item not counted" for ever; with `block`, the day cannot close | N minus `noLongerTracked`; `block` deferred |
| F-07 | MAJOR | T0-9 | "accepted, today's cost set" | Run (domain fold): Rs 105/kg | Flour 100 kg a week, 18 weeks at Rs 100, then 2 at Rs 150, never counted: "today's cost" Rs 105, no warning, frozen into waste | Unticked: menu cost, plus "Last delivery" |
| F-08 | MAJOR | T2-7 | Update writes a branch market rate; "show the expiry" | Run: day 2 Rs 800; every-branch price Rs 900 on day 5 → still Rs 800; day 31 → Rs 700. `prices.ts:44`. API default validity is 24 h (`admin/inventory.ts:143`) | Food cost silently Rs 100/kg too low after 30 days, or deaf to the owner's new price | T2-7, T2-8 rewritten |
| F-09 | MAJOR | T2-4, T2-8, S-8 | "Choose the smallest channel"; "notify the owner" | `worker.ts:30` rebuilds 14 dates only. Also minor: `owner-day.ts:29` is strict, so an older cloud refuses the whole day's document until it is updated; no push code exists | Atta bill 30 days late: the prompt never reaches the owner | T2-8: latest priced line per item, in the newest document |
| F-10 | MAJOR | T3-7 | `petty_cash` is the closest approval pattern; add the kind to the manager lists | `billing/kinds/index.ts:33,95`: right = holders of `close-shift-for-others`; the approve needs an open shift. `MANAGER_REQUEST_KINDS` blocks the day close. The key is not in the v12 frozen list | A price request waiting at 2 am stops the day from closing | Allowed-only; pattern for later = `fiscalize_later` |
| F-11 | MAJOR | T3, S-5, N-3 | Bill amount later, per receipt line | Supplier file G1-K8, K-13 and shape (a) give the same delivery an amount on the bill | Rs 49,800 on the receipt and Rs 48,900 on the khata: two truths. Vegetables, one bill of Rs 22,900 for ten items, fits neither | T3-11; owner question 3 |
| F-12 | MAJOR | T2-11, S-7, build order | Second tap when far from the set price, at receiving | Run: Rs 7,000/kg accepted for an item with no set price. T3 had no check and was built before T2 | Average goes from Rs 700 to Rs 2,800/kg (verifier's run) and values every shortage | Fall back to the last priced receipt; same check in `PriceReceipt`; ship with T3 |
| F-13 | MAJOR | T3 | Silent on later corrections | Run: receive 152 kg for Rs 49,800, correct to 150 kg without a price → `price_total_minor: null`. The undo form opens blank (`InventoryScreen.tsx:36,689`) | The amount is lost; a sheet closed before someone notices keeps the wrong cost | T3-9 |
| F-14 | MAJOR | T5 Tests, S-1 | A browser test at three sizes proves the screen | `tools/ci/e2e-shard.mjs:20` has no `08-`; CI runs only kiosk and tablet-landscape | An unstyled screen merges with a green CI, again | T5 Tests |
| F-19 | MAJOR | T3-5 | Closed sheets never change; "the screen says so in one line" | Run: 10 kg at Rs 700, then 90 kg without an amount (really Rs 1,400), 10 kg missing → Rs 7,000, source `mwa`, `over`, `[]` | True value Rs 13,300; the sheet stays wrong with no mark | T3-10 |
| F-06 | MINOR | T0-5 | A missing count-only count refuses the sheet | `close-daily-sheet.ts:201`; an estimate or an untick gets out | Forgotten chutney (Rs 200) stops the chicken sheet | T0-5 changed |
| F-15 | MINOR | stories | No story for goods going out | No outbound move kind; 08 spec §12.4 defers it on purpose | 5 kg lent to branch 2: false Rs 3,500. **MAJOR on the day branch 2 goes live** | N-11 |
| F-16 | MINOR | B-5 | Receiving is built | Refused with a clear message when no day is open (S14, by design); the typed draft is lost | 6:30 am delivery typed twice | B-5 wording, T5-11 |
| F-17 | MINOR | stories | No story for goods returned to a supplier | No code; reversal only until the sheet closes, then waste | Bad chicken returned next day shows as waste in Leakage | N-12 |
| F-18 | MINOR | B-17, N-3 | "Limit" | `petty-cash.ts:157,396`: sum of the shift's unapproved cash out | Limit Rs 10,000: 9,500 passes, then even Rs 800 asks | B-17 wording; owner question 4 |
| F-20 | MINOR | naming | 08e | The supplier file says it may be "folded into 08 as 08e" | Two different 08e specs | 08e is this one; suppliers stay 14 |
| F-21 | MINOR | S-1 | "Counted fresh each morning" is a wrong label on this screen | It is in the owner app (`StockItemList.tsx:156`) and means `carries_over = false` | Someone "fixes" the wrong screen | T5-12 |
| F-22 | MINOR | T2-3 `auto` | The system updates a price by itself | `0018_inventory_config.sql:41,45`: `recorded_by` must be an owner user | The audit would name a person who did nothing | `auto` cut |
| F-23 | MINOR | T5-5 | "offline" is a state | Inventory commands are not queueable (`receive-goods.ts` header) | Staff think a receipt is saved | T5-5 |
| F-24 | MINOR | Shared standards | "Never change a stored v1 payload" | T0-8 itself adds a field to one; R29 allows optional additions | The spec writer is stuck between two rules | Wording |
| F-25 | MINOR | T4 | Checklists record who and when | No event, no home for the lists, no rule for two days on one date | — | T4-6 |
| F-26 | MINOR, later raised to MAJOR as F-30 | T0-9 residue | — | Same fold as F-07 | An item ticked after months unticked keeps its lifetime average until new deliveries blend in (Rs 105, then Rs 135 after 100 kg on 50 kg left) | Changing the average formula itself broke 5 approved tests and overrides owner rule OQ-1 (S7), so not that; see F-30 |
| F-27 | MINOR | R1, T2-4 | Works for any restaurant | `en.ts:977,1790`: "Rs" is fixed text, while the snapshot has `currency_code` | A cafe in Dubai reads "Rs" | Not in 08e; needs its own app-wide task before the first non-PKR customer |

## 2. Verification (one fresh agent each, asked to disprove)

| ID | Raised as | Verdict | Reason, and what the verifier corrected |
|---|---|---|---|
| F-01 | BLOCKER | CONFIRMED as MAJOR | Reproduced. Exists today, T0 does not introduce it; needs prepared stock on hand and an overnight change |
| F-02 | BLOCKER | CONFIRMED as MAJOR | Reproduced, with a control. Corrected: ticking the *ingredient* is safe (new item = baseline); publishing the recipe or ticking the prepared item is not |
| F-03 | MAJOR | CONFIRMED, low end | Reproduced. Corrected: the Food cost page does list the dish |
| F-04 | MAJOR | CONFIRMED | Reproduced for comp, and for voids as wastage and staff meal |
| F-05 | MAJOR | CONFIRMED | Code read; the "not configured" half is only a wording gap |
| F-06 | MAJOR | REJECTED as MAJOR | "Estimated" and untick are honest ways out → MINOR |
| F-07 | MAJOR | CONFIRMED, low end | Reproduced. Ingredients only; packets always use menu cost |
| F-08 | MAJOR | CONFIRMED | Code and its own test |
| F-09 | MAJOR | CONFIRMED for the 14-day part | The strict schema is a delay, not a loss, and cloud-first is already in a runbook; both MINOR |
| F-10 | MAJOR | CONFIRMED, borderline | v13 is needed only if the right names the new permission |
| F-11 | MAJOR | CONFIRMED, low end | Bites when the supplier module is built, but the event shape is fixed earlier |
| F-12 | MAJOR | CONFIRMED | (a) MAJOR, reproduced; (b) alone MINOR |
| F-13 | MAJOR | CONFIRMED, low end | Reproduced |
| F-14 | MAJOR | CONFIRMED, low end | No new projects needed: set sizes inside the spec, as `05-desk-qc2-layout.spec.ts:40` does |
| F-15 | MAJOR | REJECTED as MAJOR | A recorded deferral with one pilot branch → MINOR |
| F-16 | MAJOR | REJECTED as MAJOR | Deliberate, visible rule → MINOR |
| F-18 | MAJOR | REJECTED as MAJOR | Fails safe; a money rule to ask about → MINOR |
| F-19 | MAJOR | CONFIRMED | Reproduced; quantity and flag are right, only rupees are wrong |

## 2b. Re-attacks on the fixes

Three rounds by fresh agents on the changed rules only. These findings were checked by re-running or reading by the reviewer, **not** by one more agent each.

| ID | Round | Sev. | What was wrong with the fix | Failure | Now |
|---|---|---|---|---|---|
| F-28 | 1 | **BLOCKER** | T0-12 ignored a prepared item whose count is 0 | Recipe published overnight, last night's 10 kg all wasted or sold, 10 kg raw stolen: `ok`, Rs 7,000 hidden | Counts do not matter. Prototyped: `baseline` |
| F-29 | 1 | MAJOR | T0-12 compared item ids only | Recipe swapped to another ingredient, or a missing yield filled in: false ±Rs 7,000 | Compares which A-items each one reaches. Prototyped |
| F-30 | 1 | MAJOR | The lifetime average came back when the item is ticked | Flour at Rs 105 instead of Rs 150: a Rs 600 shortage reads Rs 420 and passes as `ok` | Restart on tick, then F-45 |
| F-31 | 1 | MAJOR | "No recipe" missed a dish whose prepared part has none | A comped burger whose patty has no recipe: false `over`, no dish named | T0-13 by usage, at any level |
| F-32 | 1 | MAJOR | T3-9 could not match lines | Beef Rs 14,000 corrected to chicken: amount gone; a stale form puts back the old amount | `from_line_no` and the amount seen |
| F-33 | 1 | MAJOR | T3-10 looked at one day | Monday's unpriced delivery not mentioned on Tuesday | Any day |
| F-34 | 1 | MAJOR | "Keep" silenced a later, bigger gap | Keep at Rs 850 against 800; the rate ends, price 700, still silent | Keep tied to the price compared |
| F-35 | 1 | MAJOR | T5-11 carried a draft over the day | 90 kg received twice, 180 kg | Forms closed with no open day; nothing carried |
| F-36 | 1 | MAJOR | The T5 test would close the hub other specs share | Every later spec in the shard fails | Own hub |
| F-37 | 1 | MAJOR | Closing list refused after the day closes | Day closed 1:30, gas checked 2:00: refused | Until the next day opens |
| F-39 | 2 | MAJOR | A later priced receipt cleared the T3-10 note | 90 kg unpriced, then 1 kg priced: theft of Rs 14,000 reads Rs 7,070, no note | Only an amount or a reversal clears it |
| F-40, F-41 | 2 | MAJOR ×2 | The restart came after the first count, and left on-hand | Waste at noon frozen at Rs 105; next receipt blended with 1,000 kg that is not there | Menu cost until then; on-hand restarts too |
| F-42 | 2 | MAJOR | The opening can come from an incomplete closing | Yield missing both days, 10 kg prepared stolen: `ok`, Rs 7,000 hidden | Previous row `cooked_partial` / `cooked_excluded` → `baseline`. Prototyped, inventory suite green |
| F-43 | 2 | MAJOR | A new enum value inside v1 | Against foundation D46 | No new value |
| **F-44** | 3 | MAJOR, **open** | T5-11 let an unanswered receipt be retried "for its own day" | The command has no day: Monday's 20 kg, already counted, lands on Tuesday: false Rs 14,000 | Fix written: retry only until the next day opens. **Not attacked** |
| **F-45** | 3 | MAJOR, **open** | The restart also hit items ticked from the start | Monday receipt at Rs 800, first count Tuesday: cost lost, menu Rs 700 used | Fix written: only after a day set without the item. **Not attacked, not prototyped** |
| **F-46** | 3 | MAJOR, **open** | Older hole, in today's code: the opening ignores what happened after last night's count | 5 kg sold after the count: next day false `over` Rs 3,500. 10 kg received after it and confirmed: next day a 10 kg theft reads `ok` | Fix written in T0-12. **Not attacked, not prototyped** |

F-38 was never used. Minor points from these rounds (17) are folded into the rules: who sees the price buttons, a stale N on the desk, units that changed, wording of the ready-stock label, no `no_longer_linked` value, packets left out of T3-10, and similar.

## 2d. Author's check of the three open findings (26 December, scratch hub, chicken at Rs 700/kg)

| ID | Run | Result | Now |
|---|---|---|---|
| F-44 | A receipt (20 kg) and a waste (5 kg) resent after the next day opens | Receipt: false `over` Rs 14,000. Waste, with 5 kg stolen: `ok`, theft hidden | CONFIRMED, wider than written: transfer and waste too. The screen refreshes with the old day's id, so it could not know. T5-11 says how to check |
| F-45 | The rule modelled on `foldItemCost`, five cases | Rs 800 kept for a new branch; flour Rs 105 → menu cost → Rs 150 | Holds. Projection not built |
| F-46 | 5 kg sold after all counts, honest next day | Today: false `over` Rs 3,182. Subtracting: `ok` | CONFIRMED |
| **F-47** (new, MAJOR) | The F-46 fix as written: raw counted, 5 kg sold, prepared counted, 5 kg stolen next day | `ok`, Rs 3,182 **hidden**; today's code shows it as `over` | Fix replaced in T0-12: exact or `baseline`. Run: honest day `ok`, this theft `baseline`, a 10 kg theft `over` by exactly 10 kg, staff meal after the count `ok` |

With the new rule on, 338 of the 345 inventory tests pass. The 7 others pin the exact sheet shape, "`theoreticalUsage` called once" and its statement count (the prototype called it twice; the rule asks for one call), and `sold + comp` as the after-count amount. No fresh agent has attacked F-47's fix; the T0 spec review must.

## 2c. What changed in the documents

- **G0:** build order (T2-11 with T3; cloud first). Changed: T0-5, T0-8, T0-9, T1-1 to T1-4, T1-7, T2-3 to T2-5, T2-7 to T2-11, T3-7, T4-2, T4-4, T4-6, T5-5, their tests, Shared standards. New: T0-12, T0-13, T3-9, T3-10, T3-11, T5-11, T5-12. No ID was reused or renumbered.
- **Stories:** S-1 to S-8, B-5, B-7, B-12, B-17, N-1, N-3 corrected. New: S-9, N-11, N-12. S-7 moved to step 4.
- History: `git log -p` on this branch, first commit = as received.

## 3. The two weak spots, traced

**T2-7 and T2-8 (branch price, its channel).** receipt line (`inventory_moves`, hub) → owner-day document (`worker.ts`, 60 s) → cloud `owner_days` → owner app → `POST …/prices` (owner user only) → snapshot → hub. Smallest design: the hub sends the latest priced line per item; the cloud compares with the price now; nothing but "Keep" is stored. That gives expiry, reversal, replacement and offline for free, and needs no price migration. Rejected: branch manual prices (relax a CHECK, and a branch price would then beat every later common price for ever); a new prompt event and table (state that must be closed by hand in five cases).

**T3-7 (approval).** Smallest design: allowed-only, like the five existing inventory permissions. If wanted later: a `price_receipt` request kind on the `fiscalize_later` pattern, subject = the receipt, `AlertRaised` v13, not in `MANAGER_REQUEST_KINDS`, re-checked at approval (reversed → 409).

## 4. Over-engineering (2 branches)

| Item | Prevents | Likely? | Verdict |
|---|---|---|---|
| `inventory_count_at_close` off / warn | A forgotten count, two days of variance lost | Weekly | KEEP |
| … `block` | The same, harder | Can lock a branch when the counter is ill or the tablet is broken | DEFER (question 2) |
| Permission `price-receipt` | A store keeper changing amounts | Plausible | KEEP |
| … with approval flow | The same | Low; Owner and Manager hold it | DEFER (question 1) |
| Event `ReceiptPriced` | Lost late bills | Daily | KEEP |
| `receipt_price_action` ask / auto / show | — | — | CUT |
| `receipt_price_alert_bp` | Old prices in food cost | Weekly | KEEP, 0 = off |
| Stored prompts, auto-close rules | — | — | SIMPLIFY to a comparison |
| 50 % second tap | A typed zero too many | Monthly, costly | KEEP, constant, no setting |
| Linked list in the day set and the sheet | F-01, F-02 and T0-8 | Often while recipes are being written | KEEP |
| Checklists: two lists, tick and number, min / max | Gas left on, warm freezer | Real | KEEP |
| `closing_checklist_mode` | — | Low | CUT to a warning; `block` DEFER |
| "Start with an example" button | An empty page | Low, and breaks R1 | CUT |
| Permission `fill-checklist` | Wrong person ticks | Low | KEEP (R2: one permission per action) |

## 5. Build order: is each step usable alone?

| Step | Alone? | If we stop after it |
|---|---|---|
| 1 S-1 / T5 | Yes | Staff can use what is built. F-01 … F-04, F-19 and F-46 remain, so **do not accuse anyone from the sheet yet** |
| 2 S-2, S-3, S-9 / T0 | Yes | Sheet safe to read. Late amounts still need a reversal before the sheet |
| 3 S-4 / T1 | Yes | — |
| 4 S-5, S-7 / T3 + T2-11 | Yes, only because T2-11 moved here | Food cost still on the owner's old price |
| 5 S-6 / T2 | Needs the cloud first, then hubs | — |
| 6 N-1 / T4 | Yes | — |

Batch entry (N-2) stays at step 7. Until then a cook who uses 12 kg for a 10 kg batch looks like a 2 kg theft; both documents already say so.

## 6. One item end to end: broken links

| Link | State | Story |
|---|---|---|
| Receive | Only ticked items, only on an open day | S-3, T5-11 |
| Price | Late amount, typing check, lost on correction | S-5, S-7, T3-9 |
| Price → food cost | No link | S-6 |
| Recipe → sale | Dishes without a recipe are not named | S-9 (new) |
| Batch | Not recorded | N-2 |
| Waste | Works | — |
| Out to a branch / back to a supplier | Nothing | N-11, N-12 (new) |
| Count → day close | No reminder | S-4 |
| Day close → sheet | Overnight recipe change | S-2 (T0-12) |
| Sheet → owner app | Nothing sent | S-8 |

## 7. Tried, and survived

- Every file and line reference in the stories: all exist and point at the right thing, except the supplier file (not in the repo, as the document says).
- B-1 … B-17: B-5, B-6, B-8 … B-16 and the petty cash and comp halves of B-17 have green tests in the suites above. B-1, B-2 (cloud side) and B-4 were checked by reading only.
- S-1 … S-8 "today" claims: true, with S-1's label in the owner app (F-21).
- Double submit, two devices counting, two people closing: one SQLite writer and `command_id` replay.
- Old hub, new cloud: unknown snapshot keys are stripped, unknown permissions skipped (`apply-directory.ts:113`).
- Old events without the linked field: rule stated, and the previous sheet already stores its list.
- "Day reopened": no such command exists. A second day on the same date gets its own id; T1-7 and T4-6 now key by id.
- T5-1 (do not load `bundle.css`), T5-9 (only the "day not started" links exist in the staff app): true.
- R1 on item kinds: a pizza dough ball (piece), a cafe syrup (ml) and a juice bar's fruit (g) all fit ingredient / prepared with the current units.
- Rebuild against live for T3-4: the correction path already stores and folds at the receipt's place.

## 8. Unproven suspicions

- One 3 % / Rs 500 limit per branch may flag a juice bar every day (fruit yield moves far more than chicken). No data.
- A recipe whose batch quantity is edited overnight moves the opening by the difference (10 kg → 9.1 kg would read as about Rs 640). The 08 spec accepts it (m-9); not run.
- The Inventory screen with 200 items on the real tablet.

## 9. Not checked

- No real tablet, no phone, no browser run; the unstyled screen was confirmed from class names and the staff entry's CSS list only.
- Cloud tests (Postgres), the full suite and `test:perf` were not run.
- The author's own scenario table in the G0 was re-run only where a finding needed it.
- The rebuilt documents could differ from the owner's saved files by small formatting.

## 10. Owner questions

1. Late bill amount: does a manager's approval have to exist, or is "who may do it" enough? Built now: who may do it.
2. May a missing count or checklist line **stop** the day from closing? Built now: warning only.
3. One bill total for many items (vegetables Rs 22,900): split it by item, or total only? Needed before the T3 spec.
4. Counter limit: per payment, or per shift as today? Needed before the supplier spec.

None blocks S-1.

**Answered by the owner on 26 December** (G0, "Owner rulings"): 1 no approval, the screen gives the right; 2 warning only; 3 bill total, checked against the lines (T3-12); 4 per supplier and business day. New ruling **R4: the screen gives the right**, no role (T5-13). It cuts `price-receipt` and `fill-checklist`. **T3 can now go to its spec.** T5-13, T3-12 and T2-12 were written after the reviews and no fresh agent has attacked them; T5-13's hub part was run on a prototype.

## 11. Second hostile review (26 December, `lane-08e/inventory`, code @ `f700545`)

A fresh reviewer attacked the fixes for F-44 to F-47 first, then the whole set. Method: today's code and a prototype of the rules **as written** on the hub test kit, client tests with a fake hub, then one fresh agent per finding told to disprove it. Throwaway tests deleted, no product code changed. Chicken at Rs 700/kg, one dish = 5 kg.

### 11a. Findings

| ID | Sev. | Rule | Failure (run) | Verifier | Now |
|---|---|---|---|---|---|
| F-48 | MAJOR | T0-12 | Last night's count ticked Estimated, 10 kg too high: next day false `over` Rs 7,000, no reason. Too low: a 10 kg theft reads `ok` | CONFIRMED. Corrected the fix: `baseline` would hide a real theft for ever; keep the figures | Doubt, figures kept |
| F-49 | MAJOR | T0-12 | Last night counted this morning, after 20 kg was received: last night's 20 kg theft reads `ok`, today a false `over` Rs 14,000. After 5 kg was sold: false `over` Rs 3,500, then `under` | CONFIRMED. A delivery on the shelf, entered after the count, does the same, so "something in between" is not a safe test | Any count entered after the next day opened = `estimated` |
| F-50 | MAJOR, low end | T0-12, T0-13 | A dish with a missing yield, or no recipe, sold after the count: "exact" was 0; next day false `over` Rs 3,500, and the dish is named only on the day before | CONFIRMED. Also options and parts without a recipe; not lines voided before preparation | Open range; named next day too |
| F-51 | MAJOR | T0-12 | 5 kg stolen, then a 5 kg staff meal (voided) after the count: same day `ok`, no reason. The old fix also removed it from the next day, so it never showed | CONFIRMED | Reason from the wider amount |
| F-52 | MAJOR | T0-12 | **The F-47 fix hid a theft that today's code shows.** Dish served before the count, entered after it; next day 5 kg stolen: `ok`; today's code `over` Rs 3,500 | CONFIRMED. The first repair ("check that the day agrees, else `baseline`") gave an endless `baseline`: a 30 kg theft (Rs 21,000) on day 3 had no figure. Dropped | The opening is a range |
| F-53 | MAJOR, low end | T0-13 | 10 kg chicken marinated, no recipe for it, nothing sold: `over` Rs 7,000, no reason, nothing named. Exists today | CONFIRMED. Also when only a sub-item has no recipe | Prepared items on the list |
| F-54 | MINOR (raised as MAJOR) | T0-8, T0-12 | Recipe first published, counted and swapped on one day: false `over` Rs 7,000 | CONFIRMED as MINOR. Also a swap to a ticked item, and a publish after the freeze | Reach stored on each count |
| F-55 | MINOR (raised as MAJOR) | T0-9 | The restart point dropped the first price of **every new item**: 2 kg short reads Rs 1,000 at the old menu price, not Rs 1,400; with no menu price, no value | CONFIRMED as MINOR. `max_seen` comes back at the first count, so that part was overstated. Found the second copy of the fold | Restart after the last set without the item |
| F-56 | MAJOR | T5-11 | The check covered resends only. The page keeps showing Monday; a first send goes to Tuesday: false Rs 14,000; answer lost and retyped: Rs 28,000 | CONFIRMED. Not "left on overnight" (the idle lock signs out), but a day that changes while signed in, or last night's view | Check before every send, against the day open when the form opened |
| F-57 | MAJOR | T5-11 | The `command_id` is kept by content and Cancel does not clear it. A second real 20 kg delivery says "Saved" and does not exist: a 20 kg theft reads `ok`, Rs 14,000 | CONFIRMED | Id per form; visible "Not confirmed" row |
| F-58 | MINOR (raised as MAJOR) | T5-11, T0 | The rule read literally blocked the Close section's leftover; allowed and forbade a retry while the day is closed; "check that day's entries" had no way there; the hub guard "belongs to T0" but T0 had none | CONFIRMED as MINOR, all four | T5-11 rewritten, T0-14 new |
| F-59 | MAJOR, low end | T2-11 | A correction can change Rs 700/kg to Rs 7,000/kg with no question: a 5 kg shortage reads Rs 35,000, not Rs 3,500 | CONFIRMED. Also an item change alone; and "last receipt" must not be the one being corrected | T2-11 covers corrections |

What held: F-47's own case, a 10 kg theft after a late sale (`over`, 10 kg), F-01, F-02, F-28, F-42, comped and voided dishes in the amount, a corrected receipt before the sheet, a missed day (`baseline`), and live = rebuild for the restart.

### 11b. Whole set

- Every CONFIRMED finding F-01 to F-47 has a rule. **Without a listed test before, added now:** F-16, F-23, F-35 (T5-11), F-44 for transfer, F-45's own case (a new branch). No test is possible yet for F-11 (the supplier module does not exist; its spec must carry it) and F-27 (own task). F-20 to F-22, F-24 and F-43 are wording or cuts.
- T4-7 did not say whether the permission can need approval: allowed-only, as no approval flow exists.
- R1 to R3: no rule names a dish, item or restaurant; no rule forces a workflow. Counting before "Start day" is advice; the other order is allowed and only marked.
- T0-12 no longer needs `theoreticalUsage` twice, which 08 Dp-5 forbids.

### 11c. Round 2: four fresh agents on the changed rules and the whole set

| ID | Sev. | Rule | What was wrong with the round 1 text | Now |
|---|---|---|---|---|
| F-60 | MAJOR | T5-11 | The id was kept, not what was sent. 20 kg confirmed as large, answer lost, restart, "Try again" goes without the confirm: `400 command_id already used`, read as "not saved", typed again: false Rs 14,000 (run) | The exact payload is stored with the attempt |
| F-61 | MAJOR | T5-11 | "Counts included" gave an old count a retry: 10 kg lost, 30 kg saved, 10 kg sent again and wins: false Rs 14,000 (run) | Counts keep nothing |
| F-62 | MAJOR | T5-11 | The "Not confirmed" row was per person: the next person on the tablet sees nothing and enters the delivery again: Rs 14,000 | Rows per tablet; asked on the same kind and item |
| F-63 | MAJOR | T0-12 | The older F-42 rule (`baseline` after an incomplete closing) hides everything while the cause lasts: a marinade with one spice mix without a recipe, 30 kg stolen on each of two days: no figure. Today's code shows Rs 21,000 (run) | A doubt that keeps the figures |
| F-64 | MAJOR, low end | T0-12 | The kept time of a leftover recount was said only for late counts. Used for the earliest count too, or an honest day reads `under` Rs 3,500 and the next `over` Rs 3,500 (run; also today) | One definition of a count's time |
| F-65 | MAJOR, low end | T0-9 | A branch that receives for weeks before its first count gets the lifetime average again (F-30): a Rs 600 shortage reads Rs 420, `ok` (run) | At the first day set ever, start at the last priced receipt |
| F-66 | MINOR ×9 | several | Low opening below 0; "latest receipt" ambiguous after a correction; T3-4 and T3-5 without T0-9's starting point; `price-receipt` missing from the inventory permissions and not asked in a correction; `confirm_large_price` missing from T3-1; T0-14 against an older hub; no reminder before "Start day"; closing list with no screen after the day closes; missing tests (F-05, F-42, T1-6, T1-7) | Fixed in the rules named |

The calculation fixes (F-63, F-64, the zero floor) were run on the prototype: 25 cases as expected, 340 of 345 existing tests, the other 5 are the same statement-count pins.

### 11d. Round 3: one fresh agent each on F-60 to F-65 and on their fixes

F-60 to F-65: **all CONFIRMED** (F-60, F-64, F-65 at the low end). New holes in the round 2 text:

| ID | Sev. | Rule | Failure | Now |
|---|---|---|---|---|
| F-67 | MAJOR | T5-11 | The new read before the send left room for a double tap: 2 sends, 2 ids, 20 kg twice, false Rs 14,000 (run) | Locked at the tap |
| F-68 | MAJOR | T5-11 | "Sending a count twice does no harm" is false: a stored 30 kg count, answer lost, 5 kg waste, the count saved again under a new id: the "after the count" warning is gone and the next day reads `over` Rs 3,500 (run) | Read first, else count again |
| F-69 | MAJOR | T5-11 | "Definite refusal" was not defined: the client's own "reload" refusal never reaches the hub, yet ended the entry; the next send doubles it | Defined |
| F-70 | MAJOR | T5-11 | The next person says "same", but only the sender may try again; if the sender comes back after the other typed it in, 40 kg are booked (run) | One unconfirmed entry per tablet, anyone may settle it |
| F-71 | MAJOR | T5-11 | "Enter it today only if it was not in last night's count" is backwards for waste: 5 kg stolen next day reads `ok` (run) | Two texts |
| F-72 | MINOR (raised as MAJOR, low end) | T0-12 | One prepared item counted at 4 pm: 20 kg stolen next day is no longer a certain `over` but "−10 to 20 kg" (run) | High end shown first; accepted |
| F-73 | MAJOR, low end | T0-9 | Starting at the last receipt alone: a 1 kg top-up at Rs 1,000 prices 100 kg bought at Rs 700; and one early trial count switches F-65's fix off (run) | The last 7 days before the count |
| — | MINOR ×10 | several | Reach of an earlier count the same day; a corrected leftover waste; "up to" where there is no maximum; T3-3 against "latest"; T3-5's text; the mark of a late amount through two corrections; T1-7's read; missing tests; S-4 | Fixed in the rules named |

T5-11 had grown by patches in three rounds, so it was **replaced by a smaller rule**, not patched again: while an entry is unconfirmed, the tablet sends nothing else.

### 11e. Last attack (the third and final re-attack)

F-67 to F-71 and F-73: **CONFIRMED**. F-72: CONFIRMED as MINOR. New, in the round 3 text, each found by a run, a fuzz or a model:

| ID | Sev. | Rule | Failure | Now, and how it was checked |
|---|---|---|---|---|
| F-74 | MAJOR | T5-11 | The check before a count is tried again cannot see sales: count lost, 5 kg sold, sent again: `under`, then `over` Rs 3,500 (run) | Never sent again. In the model |
| F-75 | MAJOR, low end | T5-11 | A tablet paired again gets a new device id: a stored Undo answers "already used" for ever and the screen is stuck (run) | That answer = saved (`route.ts` `decide`, read again by the reviewer). In the model |
| F-76 | MAJOR | T5-11 | "Not in the list?" shown to a store keeper, who sees only their own entries: the 20 kg is there, they enter it again, Rs 14,000 (run) | Line only for the sender or a `close-daily-sheet` holder. In the model |
| F-77 | MAJOR until T0-12 is built | T5-11 | Last night not counted yet: "not in last night's count" is always true; then it is counted with the delivery in: `under`, then `over` Rs 14,000 (run) | "Count last night first". **Text only, not in the model** |
| F-78 | MAJOR, low end | T0-9 | The 7 days ended at the count, so a 9-day closure or a first count 10 days later let a 1 kg top-up price 100 kg again: 0.6 kg short reads `over` Rs 600 (run); "7 days" had no clock | 7 business dates ending at the last priced receipt. Prototyped, 0 mismatches, all earlier numbers hold |
| — | MINOR ×9 | T0-9, T0-12, T3-5, T5-11, tests | Which count is "earliest"; an equal recount without waste; a high end below 0; two starting points; missing tests (T0-10, T1-5, T2-10, T3-2, T3-6, T3-8, F-72); typed on a second tablet | Fixed in the text; the second tablet is a known gap |

With F-74 to F-76 in, the T5-11 model found no lost, doubled, wrong-day or stuck entry in 300,000 random orders, except the known gap. **The round limit is reached: the text of this last step was not attacked by another fresh agent.** The spec reviews must start there.

### 11f. Verdict

| Part | For its spec | Why |
|---|---|---|
| **S-1 (T5)** | **READY** | Buildable without a command change. Start the spec review at F-77 and the leftover pair |
| **T0** | **READY** | T0-9 and T0-12 prototyped. T0-13 and T0-14 are not |
| **T1** | **READY** | `block` waits for owner question 2; `warn` does not |
| **T2** | **READY** | T2-11 ships with T3; cloud first |
| **T3** | **NOT READY** at this review; ready since the owner's answers, section 10 | Owner question 3 (one bill total for many items) decides the shape of `ReceiptPriced`. The rest is ready |
| **T4** | **READY** | — |

READY means a spec can be written from it, not that it can be built. Until T0 is live the sheet still shows false shortages and hides real ones (F-01 to F-04, F-19, F-46, F-48 to F-51 and F-53 exist in today's code): **do not accuse anyone from it.**

Second review, F-48 to F-78: 0 BLOCKER, 26 MAJOR (8 of them low end), 5 MINOR with an ID, and small ones without. About half were holes in this review's own earlier text (F-60 to F-78). F-52 came from the first review: its fix turned a theft that today's code shows into `ok`.

### 11g. Not checked in the second review

- No tablet, phone or browser; T5-11 only as a model and with a fake hub, not in a real build; two browser tabs; Undo with a replacement and the leftover pair against part A.
- T0-13, T0-14, and everything new in T1 to T4: read against the code, not run. `PriceReceipt` was simulated in a scratch projection only.
- Cloud tests, the full suite, browser tests, `test:perf`: not run. Hub inventory: 345 pass on untouched code; 340 on the T0-12 / T0-9 prototype, the 5 others are statement-count pins.
- The time the sheet close takes with the two new reads, and a refold of a real, large hub database at the upgrade.
- `14-suppliers-khata-g1-decisions.md` is still not in the repo.

No new owner question. The four in section 10 stand; question 3 is now the only one that holds something up.
