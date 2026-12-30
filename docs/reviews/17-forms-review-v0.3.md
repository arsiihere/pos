# 17 Tasks and forms v0.3 (draft): hostile review

Code read: `/home/user/pos-s8` at `afe914da1` (Phase 8C in progress there). Nothing was run except the byte sums in §3 Sizes. Every proof is from reading.

**Verdict: NOT READY, close. 0 BLOCKER, 6 MAJOR, 12 MINOR.** The design holds: audit stream, own copy event, any-time forms by `rev`, one size limit. The MAJORs are the resend of a submission, three places where the forms travel further than the spec says, and one reading of the owner's words.

## MAJOR

### V-1. Pressing Send again can undo another person's correction (C-19, C-20, §5 `SubmitForm` steps 3 and 5)
- **Proof:** step 5 compares only with the *latest* version. Ali sends, the answer is lost. Sara puts it right on another tablet (or takes it back). Ali presses Send again: same id, his old answers, not equal to the latest, so step 6 appends them. Sara's correction is gone, or a taken-back submission is alive again. C-19 promises "pressing Send again is always safe". Every press has a new `command_id` (C-24), so the hub's own replay (`apps/hub/src/commands/route.ts`, `decide`) does not catch it. Two tablets that put the same submission right at once lose one correction in the same silent way.
- **Fix, payload:** `SubmitForm { business_day_id, submission_id, form_id, rev, seen, answers }`; `seen` = how many versions of this submission the page has seen, 0 for a new fill. The submissions read returns `versions`.
- **Fix, step 5:** "Equal to the latest → `{ changed: false }`. Else, when `seen` is not the number of versions the hub has: `409 CONFIG_STALE { entity: 'submission', submission_id }`, nothing is written." An unknown id with `seen` > 0 → `400`.
- **Fix, C-19:** "The same id with the same answers writes nothing. When somebody changed it meanwhile, the page reads it again, shows what the hub has, keeps what was typed, and asks." One text: "This was changed meanwhile. Look at it and send again." / "یہ اس دوران بدل گیا ہے۔ دیکھ کر دوبارہ بھیجیں۔"
- **C-T8:** + sent, answer lost, put right by another, first one sent again: the correction stays; the same with "taken back"; two put it right at once.

### V-2. A lost answer around Start day gives the same submission twice (C-18, C-19, C-24, t-42)
- **Proof:** the id is looked up only "that day" (step 3), and step 2 refuses first when the day is not the newest. Sent at 23:58, written, answer lost; the next day is started; Send again → `409`, t-42 says "Send it again", the page sends it to the new day, where the id is unknown: a second record, on a day it does not belong to. Also not said: C-24 keeps the *answers* on the device, not the `submission_id`. Leaving the page after a lost answer and coming back makes a new id, so a duplicate on the same day too.
- **Fix, step 2:** "Not the newest day: when the named day's stream holds this `submission_id` with equal answers in any version → `{ changed: false }`; else `409 BUSINESS_DAY_NOT_OPEN`." It is one indexed read (`events_stream`, `0001_event_store.sql:18`).
- **Fix, C-24:** "What is kept on the device: `submission_id`, `business_day_id`, `rev`, answers. Only a new fill is kept, not a 'put right'." After the `409` the page takes the new day and a new id.
- **C-T8:** + written, answer lost, next day started, Send again: one submission, on the old day. **C-T11:** + answer lost, page left and opened again, Send: one submission; the hub restarted between the write and the answer.

### V-3. Every owner sales page will read all the forms too (§3 Sizes, §6 Owner day)
- **Proof:** the readers take the whole document. Hub: `OWNER_HOME_SQL` and `OWNER_RANGE_SQL` select `doc_json`, then `JSON.parse` (`apps/hub/src/owner-view/queries.ts`, `parseDoc`), up to 31 dates and the earlier same weekdays, on the one thread that also takes the orders. Cloud: the same with `v.doc` in home, range and branches (`apps/cloud/src/modules/owner-view/reads.ts:200-206`, `OWNER_RANGE_SQL`, `:297-299`). At the ordinary 30 KB a 31-day range reads about 1 MB more; at 512 KB it is over 15 MB. §3 counts the push only.
- **Fix, §3 Hub and Cloud:** "The sales readers leave the key out in SQL: `json_remove(doc_json, '$.forms')` in the two hub statements, `doc - 'forms'` in the outer SELECTs of the three cloud statements (not inside `visibleOwnerDaysSql`, whose CTE is materialised for all days). No statement more." **C-T13:** + none of them returns `forms`. Add one case to `range-read.perf.test.ts` with 31 days at the cap.

### V-4. "Last 14 days" sends 14 whole days to the phone, unzipped (§6 `form-days`)
- **Proof:** one GET returns `forms` of 14 dates: about 420 KB in the ordinary case, 7 MB at 512 KB each, more with two days on a date. Cloud answers are not zipped except config-sync ("`encode gzip` left out: … other responses are small", `docs/design/deploy/cloud-deploy-design.md:448`).
- **Fix, §6:** two reads. `GET /v1/admin/form-days?branch_id=`: per day the date, number, state and the counts (missing, to look at, sent). `GET /v1/admin/form-days/:business_day_id?branch_id=`: one day whole, when it is opened. Same guards; the second only finds visible rows of that branch, else `404 BUSINESS_DAY_NOT_FOUND`. The first does not return a label, an answer or a note.

### V-5. Every tablet and kitchen screen gets all forms with the settings (§3 Snapshot, §4 last paragraph, C-28)
- **Proof:** `GET /queries/branch-config` answers the whole parsed snapshot to every device session, stations included (`apps/hub/src/queries/branch-config.ts`: `allowStation: true`, `snapshot: entry.config`); staff app and KDS fetch it again on every `BranchConfigApplied` (`features/staff/shell/config.ts`, `features/kds/config.ts`). `z.unknown().optional()` keeps the key in `entry.config`. So up to 64 KB more on every slow tablet at every price change, and the forms reach people without the right of C-28. §4 left `BusinessDayOpened` for exactly this reason.
- **Fix, §3 Snapshot:** "`branch-config` leaves `forms` out of its answer; only `GET /queries/forms` gives them, under C-28." **C-T13:** + the answer of `branch-config` has no `forms`.

### V-6. "Checkbox with a text" may not be there (C-3, C-22)
- **Proof:** the owner asked for "checkbox with a text". The draft reads it as a tick with a label. The other reading, a tick where the person can also write something ("gas closed: cylinder 2 is nearly empty"), is impossible: C-22 says "Any other answer takes no note" and the hub refuses it.
- **Fix, C-22:** "A note (1 to 200 characters) may be written with any answer except a short text. It is *needed* when the answer is 'to look at'." Both readings are then met, and one refusal and its test ("a note where none belongs") go away. `checkAnswer` refuses a note only on `null` and on type `text`. UI: a small "Add a note" / "نوٹ لکھیں" link on the row, closed by default. Tick is still saved by the tap.
- Put it into §12 for the owner, with picture 7.

## MINOR

### V-7. Numbers taken by Phase 8C (§3, C-T13, §9)
0043 is taken: write `0044_forms.sql`. The entity CHECK of `config_audit` is a full list replaced each time (`0041_ordering.sql:40`): copy the list of 0043, plus `branch_forms`, or 0043's own entity is refused again. The owner build pins 14 / 22 are today's (`build-open.int.test.ts:148`); 8C adds its `buying` (3 statements) and `stock` reads. Write "+ 1 on what 8C leaves; the numbers at the commit", not 15 / 23. The same for the builder ("32 → 33" is right today).

### V-8. "One `try`" must end before the append (C-10)
Inside a transaction, an append that throws half-way and is caught leaves event rows that commit while the engine's list of appended events lacks them (`engine-host/writer.ts`, `append`: insert, projections, then `appended.push`). Fix: "The `try` holds only the reading and the check against the event's schema; the append itself is outside it." The log line carries form ids and issue paths, never a name, label or text.

### V-9. A left-out form looks like "nobody asked" (C-10, §6 Owner day, §9.5)
When the copy fails or a form is broken, tablets show nothing and the owner reads `forms: null` = "No form was used this day". That is untrue. Fix: `DayFormsTaken` gets `left_out?: int` (≥ 1) and is also written with `forms: []` when all are broken; the owner day carries it; page and card then show t-60 / "Not known". `null` only when nothing was in the settings.

### V-10. The size rows (§3 Sizes)
- Recomputed: one field with 12 options of 40 Urdu letters = 1.77 KB (not 1.5); 600 of them 1.06 MB, just over the 1 MiB body. 64 KB, "about 390 fields", submissions of 8 / 14 KB and 2.8 MB for 200 are right for Urdu; with emoji 14 / 26 KB and 5.2 MB. Shared forms at the most: 340 KB plus copies, so 512 KB holds.
- Missing: `config_snapshots` is insert-only (`0004_restaurant_config.sql:7-9`) and keeps the whole body at every settings change: 14 KB (at most 64 KB) more per price change, for ever, on the hub and in its backup. The save's audit row holds before and after: up to 128 KB. Add the row.
- "Putting right does not count" (C-21) leaves the day's stream without an upper end. Fix: "at most 20 versions of one submission".

### V-11. A new field type later does need new events (§3 "The one schema", §4)
"No new … event" contradicts §4: the event schemas are frozen, `.strict()` and their own. Foundation §4.1 (D46): a changed shape is a new version with an upcaster and fixture. Fix: "a new type = one more member, and v2 of the three events; no new table or command".

### V-12. The cut in a text is silent when something is left (C-34, §6, t-25)
"Called 0300 1234567, gas off" arrives as "Called , gas off" and looks like what the person wrote. `cut` is sent only when nothing is left. Fix: `cut: true` whenever `withoutPhone` changed the text (compare after the same trimming); with text left, the page adds "A long number is not shown." / "ایک لمبا نمبر نہیں دکھایا گیا۔"

### V-13. A draft of another day (C-24)
An any-time draft has no end. Yesterday's "−18" is still in the form today and goes out with today's time. The order page drops this case (`features/purchase/OrderGoods.tsx`, `ofToday`). Fix: a draft with another `business_day_id` shows on top "Typed on {date}, not sent yet." / "{date} کو لکھا تھا، ابھی بھیجا نہیں۔" with Clear beside it.

### V-14. Texts that are wrong or unclear
- t-27, t-61 "دیکھنے والے" means "viewers". Write "{n} جواب دیکھ لیں / 1 جواب دیکھ لیں" and "یہ دیکھ لیں: {names}".
- t-38 "صاف کریں" for Clear reads as "clean it" in a form about cleaning. Write "لکھا ہوا مٹائیں".
- t-39 "Sent today" is untrue in the morning before Start day, or in a day over midnight. "Sent on this day" / "اس دن بھیجے ہوئے".
- t-18 lacks the condition of t-19: + "if the branch was online before that" / "بشرطیکہ برانچ اس سے پہلے آن لائن ہوئی ہو". The hub uses the last settings it has.

### V-15. `CONFIG_STALE` is used for three things (§7)
The page must tell "form changed" (t-50), "form deleted" (t-51) and V-1. Give each its `details`: `{ entity: 'form', form_id, gone: boolean }`, `{ entity: 'submission', submission_id }`. The code is in the catalogue (`packages/domain/src/errors.ts:92`); the hub has not sent it before: say so in the 00 row.

### V-16. The privacy test sees nothing of this read (§9 row 07, §10)
T24a scans SQL text for `$.note` and the like (`apps/hub/test/owner-view/privacy.test.ts`). A statement that selects `payload` and reads `.note` in code passes, so naming the file proves nothing. No row of §10 mentions T24a. Fix, C-T14: "T24a also reports every statement on `events` that selects `payload` whole; the only finding allowed for `audit` is `owner-view/forms.ts`; every text of a document goes through `withoutPhone`."

### V-17. Tests missing
C-T5: no internet: a form changed in the cloud is not known, the old `rev` is accepted, and both are told apart after the next poll. C-T7: day started before midnight, filled after it. C-T8: hub restarted between two versions of a submission. C-T2: PUT with a changed `when` under a deleted form's id. C-T9: Urdu digits in the owner's limits ("۴٫۵"). C-T14: two days on one date, the first still "Not filled" and the second fillable.

### V-18. Take back from an old screen (C-16)
Pages read every 60 s. Ali's "4" is on the screen, Sara wrote "5"; "Take back" removes the 5 nobody on this tablet saw. Fix: `AnswerFormField` with `null` carries `at` of the answer shown; another latest → the V-1 answer. Typed values need nothing: the latest counts by design.

## YAGNI: what to cut

| Cut | Why, and what stays |
|---|---|
| The cap "50 of one form" (C-21) | One cap of 200 a day protects the same things. One text, one test less |
| `max_bytes` and `bytes` in the GET (§6) | A constant and a function in `@pos/events`; the page counts itself |
| `{names}` in the row on Close the day (t-59, t-61) | Labels of 80 letters from several forms in one row. The count and the form's name are enough; the page shows the rest |
| Green row t-62 when nothing is missing | Optional: a row only when there is something to say, as the delivery rows do (`day-check.ts`, `deliveryRows`) |
| Arrow buttons for the *forms* | Order of making is enough; keep the arrows for fields |

Keep, though they look cuttable: `rev`, the day's copy, the draft on the device (V-2 needs it), leaving out the oldest submissions, "needs a note" on an option.

## Checked and sound

- `BusinessDayOpened` goes to every socket and is read again for 120 days (`ws/restaurant-audiences.ts:12`, `order-needs.ts:43`): the own event is right. No other reader of `audit` meets it: `alert-receipts.ts:51` asks by `alert_id`.
- Nothing bad in `forms` stops the hub or the branch's settings: `z.unknown().optional()` as `inventory` (`config.ts:584`), each form parsed by itself.
- An older hub stores the snapshot raw (`config-poller.ts:234`), so any-time forms work right after its update.
- One writer: Start, Close, a settings change and a submission never mix. The new `rev` counts from the commit.
- Push limits: 7 documents, 1 MiB zipped, 8 MiB unzipped (`push.ts:10-12`); the hub packs to 512 KB and one document always goes. 7 × 512 KB fits.
- The four Manager rights are client-only today (`screens.ts:26`); `INVENTORY_PERMISSIONS` is in `@pos/domain`, with the screen's grant. C-28 is right.
- 14 / 22 and 32 are today's pins. `field_id` fits `ID_KEY_PATTERN`.
- No path blocks opening or closing a day; no path to money, stock or khata.
- The fixes R-1 to R-16 are kept (R-4 needs V-16; R-5 needs V-7).
- The owner's list is covered: tick, one option, several, number, text, date, time, required per field, opening / closing / any time; open only V-6.
