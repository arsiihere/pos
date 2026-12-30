# 17 Opening and closing lists v0.1: hostile review, round 1

Code read: `purchase-8b` in `/home/user/pos`. Option B of question 1 taken as given. Nothing was run; every proof is from reading.

**Verdict: NOT READY. 0 BLOCKER, 7 MAJOR, 9 MINOR.** The design holds: no projection, the day's own copy, stream `audit`. The MAJORs are edges where a list can still hurt something else (the settings, the start of a day, the day's money in the cloud) and where a screen says something untrue.

## MAJOR

### R-1. One bad list blocks every setting of the branch (C-7, §3 Snapshot)
- **Proof:** the hub parses the whole snapshot with one schema; one failure is `schema_invalid` and nothing is applied, prices and menu included (`apps/hub/src/sync/config-poller.ts`, `checkConfig`). The cloud builder runs the same `.parse` (`apps/cloud/src/modules/config-sync/builder.ts:117`), so one bad row stops the snapshot for the branch. §3 gives the key the type `ChecklistLine[]`. C-7 protects only the copying at Start day, and C-T5 ("broken value in the settings: the day still starts") would pass while the branch gets no new prices. A later line type from a newer cloud would do this to every older hub that knows the key.
- **Fix, §3 Snapshot:** "`checklists: z.unknown().optional()` in the snapshot, as `inventory` (`config.ts`, 08b M-5). The hub reads each list by itself with `ChecklistLine` at Start day; one that does not parse is left out and logged, the other one stays. A broken list never refuses a settings snapshot, in the cloud or on the hub." **C-T5:** + "a broken list and a new price in one snapshot: the price is applied".

### R-2. The copy can still stop the day from starting (C-6, C-7, §4)
- **Proof:** `appendEvents` runs `parseEvent` on the whole payload (`apps/hub/src/engine-host/append-events.ts`) inside `OpenBusinessDay`'s own append (`apps/hub/src/commands/open-business-day.ts:49`). If the copied value fails the event's schema, the append throws and the day does not open. "Cannot be read" in C-7 does not cover "read, but refused by the event".
- **Fix, C-7:** "The copy is made in one `try`, and checked with the event field's own schema before the append. Anything thrown or refused = the field is left out, one log line, the day starts." **§4:** "The schema of the field is its own frozen one: a stored day must read for ever, so it is never made stricter; a later change of `ChecklistLine` does not touch it." **C-T5:** + "the function that makes the copy throws: `BusinessDayOpened` is written without the field".

### R-3. One odd entry keeps the day's money from the owner (C-26, §6)
- **Proof:** the cloud checks the document whole with `OwnerDaySchemaV1`, `.strict()` at every level, and answers `DOC_INVALID` for all of it (`apps/cloud/src/modules/owner-view/ingest.ts:93`). "If it cannot be built, the key is left out" covers a throw, not a built part the cloud refuses. A real case: a note that is only a phone number becomes `null` in `withoutPhone` (`packages/domain/src/inventory/delivery-price.ts`), and `note?` takes no null. Extra keys spread from `...ChecklistLine` do the same.
- **Fix, §6 Owner day:** "The hub checks the finished part with the same schema the cloud uses; if it does not pass, the key is left out and logged. Fields are picked by name, never spread. The note goes through `withoutPhone`; when nothing is left, the entry goes without `note`, and the page shows the number as outside with 'Note not shown: it held only a phone number'." **C-T15:** + "a note of digits only; a part that fails the schema: the money still arrives". (The text needs a t-number and an Urdu draft.)

### R-4. Sending the note breaks 07 §7.5, and its test would not notice (C-26, §9)
- **Proof:** 07 v0.9.15 §7.5: "Never selected by `apps/hub/src/owner-view/**` and never placed in a doc: every event `note`". T24a (`apps/hub/test/owner-view/privacy.test.ts`) looks only for the text `$.note` in SQL. A statement that selects `payload` and reads `.note` in code passes the test and still breaks the rule. The two exceptions so far (08 v1.4.9 O-1, 14 P-32 to P-34) were each written into 07. §9 lists for 07 only "`checklists` in the owner day, the page".
- **Fix, §9 (07):** "+ §7.5: third named exception: the note of a list entry leaves through `withoutPhone`; read in one file of its own, `owner-view/checklists.ts`, named in T24a." T24a gets that file name and still finds nothing else.

### R-5. "Statement pins are unchanged" is false (§3 Hub, C-T14)
- **Proof:** `apps/hub/test/owner-view/build-open.int.test.ts:148` pins the owner build at closed 14, open 22. §6 adds the entries, and nothing the build reads today has them (`apps/hub/src/owner-view/inputs.ts`). The G0 shared standards ask that such changes be declared.
- **Fix, §3 Hub:** "Append pins are unchanged. The owner build has one more statement: closed 14 → 15, open 22 → 23 (the day's `audit` entries by stream; the day's lists come with read 1, which already reads that `BusinessDayOpened` row). Start day: + 0. `GET /queries/checklists`: at most 3." **C-T14:** + those two numbers. The header of `owner-view/worker.ts` names the pins too.

### R-6. A lost answer reads "Not saved", which can be untrue (C-14, t-36, §5)
- **Proof:** when the hub wrote the entry and only the answer was lost, t-36 says "Not saved." and the owner reads the number with that person's name. The repo already has the honest form ("nobody knows whether it was written", `apps/client/src/features/suppliers/forms.tsx`, `Lock`; `line.err.lost`). The spec also does not say which `command_id` the next press carries. With `hashOmit: ['note']`, a corrected note under the same id gets the first stored answer (`sendReplay`, `apps/hub/src/commands/route.ts`): the page says saved and the hub keeps the old note.
- **Fix, C-14:** "Every press is a new command with a new `command_id`; nothing is sent again by itself. That is safe because of C-12. No answer = not known: the page says so, keeps what was typed, and reads the list again as soon as the hub answers; the entry the hub has is then shown." Two texts in place of t-36: not sent (hub known to be away): "The hub is not reached. What you typed is still here." / "ہب سے رابطہ نہیں۔ جو لکھا ہے وہ یہیں ہے۔"; sent without an answer: "No answer from the hub. It may or may not be saved. What you typed is still here." / "ہب سے جواب نہیں آیا۔ ہو سکتا ہے محفوظ ہو گیا ہو، ہو سکتا ہے نہیں۔ جو لکھا ہے وہ یہیں ہے۔" **C-T12:** + "written, answer lost: never 'Not saved', the entry appears after the next read; the note changed and saved again: the new note counts".

### R-7. The card and the row have no rule for their read, and the Inventory card can disappear at the wrong moment (C-17 d, C-18)
- **Proof (Inventory):** `InventoryScreen.tsx` returns early for loading and for every read error (about lines 1349 to 1390). "No day" is one of those: `inventory-day` answers `404 BUSINESS_DAY_NOT_FOUND` once the last closed day has its sheet (`DAY_ROW`, `apps/hub/src/inventory/queries/inventory-day.ts`), and `409` when stock is not set up. So after the sheet is closed, exactly when gas and locks are checked, a card "on top" of the ready view is gone. Under option B that is the only way in for these people.
- **Proof (Close the day):** `dayCheck()` waits for all its reads together (`apps/client/src/features/desk/data/manager-live.ts:422`). A lists read put there would hold the whole page, Close button included, while it hangs. The spec does not say where the read goes.
- **Fix, C-17 (d):** "The card has its own read and stands on the first page of the Inventory screen in all its states: loading, day not started, read failed, stock not set up, day closed with or without its sheet. Not over an open form." **C-18:** "The row has its own read, started beside the checklist's. The page, the Close button and the close never wait for it: until it answers there is no row; an error or an answer that cannot be drawn is t-45, amber." **C-T11:** + "the read never answers: the page is complete and the day closes". **C-T13:** + "the card after the sheet is closed, and on a branch without stock".

## MINOR

### R-8. `closing_open` can be wrong and is not needed (§6 Owner day, C-26)
- **Proof:** when the next day starts, the older document is rebuilt only in its turn, one per tick over 14 dates (`OWNER_PICK_SQL`, pick 5), so the owner reads "Not filled yet" for a list nobody can fill. After a hub is replaced the old hub's last document never changes: "Not filled yet" for ever. 16 already solves this from the rows (`stateOf`, `apps/cloud/src/modules/stock-shortage/routes.ts`: a later day, `earlier_hub`).
- **Fix:** delete `closing_open`. "The route works it out: the opening list can be filled while the day is open, the closing list while no later day exists; never for a day of an earlier hub." **C-T15:** + both cases.

### R-9. Limits are set for the limits, not for the value; "letters" is not defined (C-2, C-3, C-16, §4)
- **Proof:** C-3 bounds only lowest and highest; `value: int` has no bound, and no text says the number is too big. "1 to 12 letters" excludes "°C" and "%". Zod's `max` counts code units, so cloud, hub and field can disagree.
- **Fix, C-3:** "The typed number has the same bounds." **C-2, C-16:** "characters (code points, after trimming; one shared check)" in place of "letters".

### R-10. States and texts are missing (§8)
- **Owner page:** loading, reading failed, several branches chosen, label empty, unit empty, a limit that is not a number or is too big. **List page:** loading, reading failed, no day yet, opened by a link when that day has no such list. t-28 answers only a refused save. None has a text or a "shared text" note, though §8 promises "every text".
- **Fix:** add the rows, each a t-number with Urdu or the name of the existing text. At least: "Write what to check." / "لکھیں کیا چیک کرنا ہے۔"; "Write a unit, like kg." / "یونٹ لکھیں، جیسے kg۔"; "This number is too big." / "یہ نمبر بہت بڑا ہے۔"; "There is no list for this day." / "اس دن کی کوئی لسٹ نہیں۔"

### R-11. C-20 describes the client wrongly, and the page has no gate (C-20, C-21, C-17)
- **Proof:** Manager tools show only if the device's profile has that screen **and** the person holds one of the four (`StaffApp.tsx`, `has('manager')`; `screens.ts`, `screenHeld`). Every guarded route stands in `gated` and `screenOfPath`; the spec names no route.
- **Fix, C-20:** "… if this device has Manager tools and they see it. The hub checks the four rights; the device's screen list stays the client's." + "The page is the route `/checklists`, open to whoever sees Manager tools or Inventory; Back goes to where it was opened."

### R-12. Two cases of the PUT are open (§6)
- **Proof:** (a) both owners read version 0 (no row) and save: the second INSERT hits the primary key, a 500 and not `CONFIG_STALE`. (b) The save arrived and the answer was lost: the next press has the old version and reads "Changed elsewhere", although it is the person's own save.
- **Fix, §6:** "The branch row is locked first, as in the neighbour routes. A list equal to the stored one answers 200 with its version, whatever `expected_version` says; then `CONFIG_STALE`; a first save that meets a row is `CONFIG_STALE`." **C-T3:** + both.

### R-13. "Foundation: none" (§9)
- **Proof:** foundation §4.1 names the stream ids of each new use, and F-9 speaks of `audit` as receipts. Until now `audit` holds only `AlertDelivered`, `AlertSeen` and `RequestPinFailed`. The choice itself is sound: the engine replays only `order`, `station`, `stock`, `hub` (`replay.ts`, `STREAMS`); `events_stream` serves the read; the one other reader asks by `alert_id` (`alert-receipts.ts`); an event type nobody registered reaches no socket (`ws/audience.ts`).
- **Fix, §9:** "Foundation §4.1: `audit` also holds `ChecklistEntryRecorded` (stream id = `business_day_id`), not replayed. One line, with the owner's approval, at the next foundation bump (README R34)."

### R-14. Minus sign and phone-number cut (C-15, C-26)
- **Proof:** C-T9 tests "−18" (U+2212), but C-15 names only the button; an outside keyboard types "-". `withoutPhone` cuts seven digits with no letter between them, spaces and dots included, so "10:30 -12, 11:00 -14" loses its readings.
- **Fix, C-15:** "'-' and '−' are both a minus." **C-26:** "Seven or more digits without a letter between them are cut, times and readings too; the note is whole on the hub."

### R-15. Tests do not cover the explicit denial (C-T13)
- **Proof:** the definition of done of 08e asks for a person with an explicit denial; 08 S1b-1 keeps "Never allow" above what the screen gives.
- **Fix, C-T13:** + "a person with 'Never allow' on all six inventory rights, on a tablet with the Inventory screen: no card, `403`; denied on one only: may fill".

### R-16. T4-6 is quoted, one departure is not said (§4)
- **Proof:** foundation D46 wants a new version for an added field; the G0 shared standards let a spec use the repo's exception if it is recorded as one. §4 calls it "the repo's rule".
- **Fix, §4:** "Exception to D46 for an added optional field, as recorded in the 08e shared standards."

## Checked and sound
- An older hub drops the key but stores the snapshot raw (`config_snapshots.body` = `canonicalJson(part.raw)`), so an update does not wait for a new settings version.
- `BusinessDayOpened` v2 is not strict; the engine picks its fields by name (`apply-event.ts:1581`). C-8 holds.
- Cloud migration 0043 is free (newest 0042); the builder has 32 statements today, so 33 is right.
- Close and Start go through the one writer; `business_day_id` refuses a stale tablet; two days on one date do not share a stream.
- `CONFIG_STALE`, `BRANCH_NOT_FOUND`, `BUSINESS_DAY_NOT_OPEN` exist with the statuses used.
- "About a quarter of an hour" fits pick 5 (14 dates, one per 60 s tick); two days on one date make it longer.
- The document's names hold every person (`staff_names`), those who left included.
- No text names a role, a person or a restaurant. The Urdu is plain.
