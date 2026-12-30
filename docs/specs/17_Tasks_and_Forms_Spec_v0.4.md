# 17 Tasks and forms: module spec

| | |
|---|---|
| Module | 17: story N-1 of 08e, rules T4-1 to T4-7, widened by the owner on 2026-12-29 |
| Version | **v0.4** (2026-12-29), **READY**: the owner approved pictures 78 to 90 and the line in Foundation §4.1 (v1.25) on 2026-12-30 ("Phase 9 OK, Foundation haan"). The review of v0.3 (0 BLOCKER, 6 MAJOR, 12 MINOR) is answered here: §14 says where each finding went, §15 what changed |
| Extends | 00 (two commands), 01a (branch settings, snapshot, Start day), 05 (Close the day, Manager tools), 07 (owner day document, owner app), 08 (a card on the Inventory screen) |
| Tier | T2 |
| Before it | `docs/reviews/17-checklists-attack.md` (A-1 to A-36), `docs/reviews/17-checklists-review-1.md`, the review of v0.3 |
| Owner's words | "I write my own list, so that whoever has the screen ticks it every day." Then: "any restaurant can make any task, any form, like dynamic fields." Starting and closing a day is never stopped. |

## 1. Words

**Form**: a name, a "when" and fields, made by the owner for one branch. **When**: at opening, at closing, any time. **Shared form**: at opening or at closing; one copy a day that several people fill together. **Any-time form**: filled as often as needed; each fill is a **submission**. **Field**: one thing to answer. **Answer**: a value and sometimes a note. **Day**: one business day session (`business_day_id`), never a date. **Missing**: a required field of a shared form without an answer. **To look at**: a number outside its limits, or an option the owner marked "needs a note"; shown amber. **Version**: a submission as sent, then each time it is put right or taken back.

## 2. Rules

### The owner makes the forms

- **C-1 Forms per branch.** None at the start, no examples, no button that adds some. At most 20 forms per branch, in the owner's order, any number of them per "when". Turning a form off = deleting it; there is no switch. No form = nothing on any staff screen.
- **C-2 A form** = name (1 to 40 characters), when, and 1 to 30 fields in the owner's order. "When" is chosen once and does not change after the first save (the cloud refuses it): make a new form instead. Otherwise one form would be shared and any-time on one day.
- **C-3 A field** = label (1 to 80 characters), required yes or no, and one type:

| Type | The owner sets | The answer |
|---|---|---|
| Checkbox (tick) | nothing | done |
| Number | unit (up to 12 characters, may be empty), lowest, highest | whole hundredths |
| Short text | nothing | 1 to 100 characters, one line |
| Options | one or several; 2 to 12 options of 1 to 40 characters; each may be marked "needs a note" | the ids of the chosen options, at least one |
| Date | nothing | a day |
| Time | nothing | hours and minutes |

 Characters are code points after trimming; one shared check for cloud, hub and page. A name, label or option is shown everywhere exactly as typed, with its own reading direction. There is no second language field.
- **C-4 Limits** and typed numbers lie within ±9,999,999.99 (enough for a meter reading). Lowest above highest is refused; equal and one alone are allowed.
- **C-5 Ids.** A field and an option get an id when they are made (8 random characters 0-9 a-z, unique in the form) and keep it through a new label or another place. A changed type is a new field with a new id: the page does that. A form has a ULID and a `rev`, set by the cloud: the version of the save in which it last changed.
- **C-6 One size limit.** All forms of a branch together are at most **64 KB** (UTF-8 JSON), checked by the cloud at Save and by the page before it, with one constant and one function in `@pos/events`. That is about 390 ordinary fields (§3 Sizes).

### Which form counts on which day

- **C-7 At opening and at closing: from the next day that is started.** Start day keeps the day's own copy of these forms; during a day they never change. The copy is the truth for that day: what was asked, in which words, with which limits, and so what was missed.
- **C-8 Any time: at once**, as soon as the branch has the change, normally within a minute or two. A form that is never missed needs no fixed copy in the morning, and an owner who makes a form at noon wants it at noon. The first submission of a `rev` puts that form into the day's record, so an old submission keeps its own words.
- **C-9 The form was changed while somebody was filling it.** A new submission must carry the `rev` the hub has now; else `409 CONFIG_STALE`. A branch without internet does not know the change yet; there the old `rev` is the right one. The page reads the new form, keeps every answer whose field is still there and still fits, and says so. Nothing is sent by itself. Of a deleted form nothing new can be sent; what was sent today stays and can still be put right.
- **C-10 Copying can never stop a day from starting.** After `BusinessDayOpened` the forms are read and checked, each by itself, against the event's own schema. The `try` holds only this reading and checking; the append of the finished copy is outside it, like any other. A form that cannot be read is left out, the others stay, and the copy says how many (`left_out`); also when all are left out. One log line with form ids and issue paths, never a name, a label or a text. A left-out form whose "when" can be read as any time is not counted in the copy; one whose "when" cannot be read is. No opening or closing form in the settings = nothing is written. So "nobody asked" and "could not be read" never look alike: with `left_out` the tablets and the owner's page say that some forms cannot be shown (t-67).
- **C-11** Money, stock, khata and the engine never read any of this.

### Shared forms: at opening, at closing

- **C-12 Field by field.** Each answer is saved by itself, by anybody who can fill. The latest answer of a field counts, with its name and time (only the note changed: C-22). Kept for ever in the hub's event log.
- **C-13 Until when.** At opening: while that day is open. At closing: from Start day until the next day is started. Then `409 BUSINESS_DAY_NOT_OPEN`. Closing the old day and starting a new one at once ends it at once; nothing asks or waits.
- **C-14 Missing** counts required fields without an answer. A field that is not required is shown, never counted.
- **C-15 Same again.** Value and note equal to the latest answer = nothing is written, the first name and time stay. Several options are compared as a set.
- **C-16 Putting right.** An answered field has its own button "Take back"; a second tap on a tick or on the chosen option does nothing. Other values: change and save. Taken back = open again (and missing if required), with "Taken back" and the name in the record. Anyone who can fill can do it, also on another person's answer. "Take back" names the time of the answer on the screen; when a later one is there it is not removed: t-62, and the page shows the later one. Earlier values are not shown.

### Any-time forms: submissions

- **C-17 Send.** The whole form is sent once: every required field answered, at least one answer in all. It gets the sender's name and the hub's time. It is never "missing", never amber on Close the day, and nothing reminds.
- **C-18 When.** From the first day the branch starts, at any hour: a submission belongs to the newest day, open or closed, until the next one is started. Its clock time is always shown; with the date when that is not the day's date.
- **C-19 Double tap and lost answer.** The page makes the `submission_id` when a new fill begins and keeps it until the hub has confirmed. The same id with the same answers writes nothing: on the newest day, when they equal the latest version; on an earlier day, any version. Each Send says how many versions of this submission the page has seen (`seen`, 0 for a new one). When the hub has more, nothing is written: somebody changed it meanwhile. The page reads it again, shows what the hub has, keeps what was typed and says t-62; the next Send replaces it knowingly. So pressing Send again is always safe.
- **C-20 Putting right.** "Put right" opens a sent one with its answers; sending it again under the same id replaces them. "Take back" removes the answers. The record keeps the first name and time and adds "Changed" or "Taken back" with name and time. Until the next day is started, by anyone who can fill. Its form is the one it was sent with. One command does all three.
- **C-21 Caps:** 200 submissions a day in a branch, taken-back ones too; 20 versions of one submission. What was typed stays.

### Answering, both kinds

- **C-22 Notes.** A note (1 to 200 characters) **may** be written with any answer except a short text. It is **needed** when the answer is "to look at": below the lowest, above the highest, or a marked option is chosen; exactly on a limit is inside. Then the note field opens before saving, and the hub refuses without it. Otherwise it is closed behind a small "Add a note", so that a tick stays one tap; a note added to a saved answer is saved as a change of it. When only the note changes, the name and time of the answer stay, and "Changed" with name and time (t-37) is added, as with a submission: who ticked and when is never lost. When a needed note is no longer needed, it stays as typed and can be deleted. Service goes on.
- **C-23 Typing a number.** Western and Urdu/Arabic digits, "." or "٫", at most 2 decimals. A "+/−" button beside the field, since number keypads have no minus; "-" and "−" are both a minus. A comma is refused in words, never guessed. Number and unit stand together, left to right, also in Urdu. Date and time use the device's own picker, as elsewhere in the app; no value is filled in beforehand.
- **C-24 Hub not reached.** Nothing is queued and nothing looks saved before the hub said yes. Buttons are off with the reason; what was typed stays. A new fill of an any-time form is kept on the device per branch, form and person, also when the page is left, until sent or cleared: `submission_id`, `business_day_id`, `rev`, answers. A "Put right" is not kept. Every press is a new command with a new `command_id`; nothing is sent again by itself. **No answer = not known:** the page says so, keeps what was typed and reads again as soon as the hub answers; what the hub has is then shown. If that is this submission with one version, nobody else touched it: equal answers = sent; different ones = the page goes on with `seen: 1`. The internet is not needed for any of this. ⚠️ 2026-12-30, the common round (P9-03): **a tap that saves by itself** (a tick, one option, "Take back") and got no answer. **One option** stays marked with Save under it, as a marked option that waits for its note; it never looks saved. **A tick** stays empty, and a **Take back** (any field type) leaves the answer as it was: nothing was typed, so t-54 stands there without its last sentence. When the hub is back and still has exactly what stood before the tap, t-69 stands under the field until the next tap on it or until its answer changes; when the hub has the tap, or somebody else's answer, that is shown and no line. Never "Not saved" before the hub was read again.
- **C-24a A fill of another day.** Typed on an earlier day and not sent: t-65 stands on top with "Clear" beside it, so that yesterday's number does not go out with today's time unseen. Sending it takes the new day and a new id, but only after the hub has said that the old day does not have it (`submission_known: false`, §5 step 2). When the old day has it with other answers, nothing is sent to the new day: t-41, and "Clear".

### Where it is shown on the tablets

- **C-25 Places.** (a) Manager tools, first page: one card with up to three lines (at opening, at closing, any time), each only when it has forms; after the close the opening line goes. (b) Close the day: one row for the closing forms. (c) Both "day closed" views: the card, above the backup line. (d) The same card on top of the first page of the Inventory screen, with its own read and in all states of that screen: loading, day not started, read failed, stock not set up, day closed with or without its sheet; not over an open form. All open the page `/forms`: the forms under the three headings; a form opens on `/forms/<form_id>`. Back goes to where it was opened.
- **C-26 The row on Close the day** speaks for all closing forms together, with numbers only: how many required fields are not filled, how many answers are to look at. Amber. Nothing to say = no row, as the delivery rows do. Never red, never asks for a tick, never changes the Close button. It has its own read, started beside the others: **the page, the Close button and the close never wait for it.** Until it answers there is no row; an error, or an answer that cannot be drawn, is t-60, amber; forms left out (C-10) are t-67, amber.
- **C-27 Fresh.** Pages and cards read again when seen again, every 60 seconds, after an own save, and when the hub is back. No socket frame of their own. A read never touches an answer being typed.

### Rights

- **C-28 No new permission and no new screen key.** A person may read and fill if this device has Manager tools and they see it, that is hold one of `view-reports`, `close-business-day`, `view-audit-log`, `manage-devices` in this session, **or** hold any right the Inventory screen gives on this device (`INVENTORY_PERMISSIONS`, 08 S1b-1). The hub checks these rights; the set of four moves to `@pos/domain`, so that hub and client cannot drift; the device's screen list stays the client's.
- **C-29** Always a person signed in on a paired device. Hub admin has no page for it.

### The owner reads the record

- **C-30 One page** "Tasks and forms" in the owner app, group Restaurant, one branch at a time: "Your forms" (making) and "Last 14 days" (reading). The menu entry is always there.
- **C-31 A day shows** each shared form as it was that day: every field with its answer, name and time, missing ones first and amber; then each any-time form that was used, its submissions by time with name and answers. "To look at" answers are amber, with the limits or the option and the note. The day's head says how many are missing, how many are to look at and how many were sent; a day is read when it is opened.
- **C-32** The last 14 business dates, newest first. Two days on one date stand apart with their number, as in 16 K-8.
- **C-33 Arrival.** Optional `forms` in the owner day document. The open day comes within about a minute; what is entered after the close within about a quarter of an hour, or when the branch's hub is on again. No new pick in the worker. While a shared form can still be filled an empty field reads "Not filled yet", after that "Not filled".
- **C-34 Long numbers in words.** Notes and short texts go up through `withoutPhone`: seven or more digits without a letter between them are cut, times and readings too. They are whole on the hub. Whenever something was cut the page says so: t-66 beside what is left, t-25 when nothing is left. The form page says so beside Short text and points to Number for a meter reading.
- **C-35** Only the owner's own branches (`assertBranchAllowed`).
- **C-36** The printed day report, the X and the Activity log do not change.

## 3. Data

### The one schema (`@pos/events`, used by cloud, hub, page and owner app)

```ts
Field = { id, label, required } & (
  | { type: 'tick' }
  | { type: 'number', unit?, min?, max? }              // hundredths
  | { type: 'text' }
  | { type: 'choice', many: boolean, options: { id, label, needs_note?: true }[] }
  | { type: 'date' } | { type: 'time' })               // discriminated union on type
Form   = { form_id, rev, name, when: 'opening' | 'closing' | 'any', fields: Field[] }
Value  = { type: 'tick' } | { type: 'number', n } | { type: 'text', text }
       | { type: 'choice', ids } | { type: 'date', date: 'YYYY-MM-DD' } | { type: 'time', time: 'HH:MM' }
Answer = { field_id, value: Value, note? }
```

One option and several options are one type with `many`. Three pure functions in `@pos/domain` hold all rules and are used by page and hub alike: `checkAnswer(field, answer)` (it refuses a note only on a short text), `needsNote(field, value)`, `sameAnswer(a, b)`. A new type later = one more member of `Field` and `Value` and version 2 of the three events (foundation D46: their stored shapes are frozen); no new table or command.

### Cloud, migration `0047_forms.sql` (0046 is `keep_days` of Phase 8C; both had 0043 and 0044 until 02q was on `main`)

```sql
CREATE TABLE branch_forms (
  tenant_id  TEXT NOT NULL,
  branch_id  TEXT NOT NULL,
  forms      JSONB NOT NULL CHECK (jsonb_typeof(forms) = 'array' AND jsonb_array_length(forms) <= 20),
  version    INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id)
);
```

No row = no forms, version 0. The migration also adds `branch_forms` to the entity CHECK of `config_audit`: that list is replaced whole each time, so it is copied from the newest migration that sets it (today `0041_ordering.sql`; look again at the commit). No backfill. One JSON value per branch, because the forms are always read and written whole; nothing looks up a single field, and order, ids and the size limit are checked in one place.

### Snapshot (01a, `packages/events/src/config.ts`)

Optional key `forms: Form[]`, sent always by the new cloud, also when empty. In the snapshot schema it is `z.unknown().optional()`, as `inventory` is: a broken form never refuses a settings snapshot, in the cloud or on the hub. Schema version unchanged. One more fixed statement in the builder (32 → 33 today). An older hub drops the key.

**The forms go no further than the hub.** `GET /queries/branch-config` answers the whole snapshot to every tablet and kitchen screen at every settings change; it leaves `forms` out. Only `GET /queries/forms` gives them, under C-28.

### Hub

**No migration, no projection.** Append pins of the order path are unchanged. Start day appends one more event when there are opening or closing forms. The owner build has one more statement (the day's `audit` stream, copies and answers together): + 1 on what Phase 8C leaves (today 14 closed, 22 open); the test takes the numbers at the commit.

**Sales pages do not carry the forms.** The hub's home and range and the cloud's home, range and branches read whole day documents, up to 31 dates. They leave the key out in SQL: `json_remove(doc_json, '$.forms')` in the two hub statements, `doc - 'forms'` in the outer SELECTs of the three cloud statements, not in the shared view of visible days. No statement more.

### Sizes (worked out with Urdu text, 2 bytes a letter; JSON as it is stored)

| What | Ordinary | At the limits | Real limit |
|---|---|---|---|
| One field | about 170 bytes | 1.8 KB (12 options of 40 letters) | |
| All forms of a branch | 8 forms with 80 fields: 14 KB | **64 KB** (C-6); 600 fields of 12 long options would be over 1 MB, so counts alone are not enough | cloud request body 1 MiB; the snapshot has none, but travels whole at every settings change |
| Settings kept by the hub | + 14 KB at every settings change of the branch, a price too: `config_snapshots` is never cleaned | + 64 KB; the audit row of a save up to 128 KB (before and after) | hub and cloud disk; accepted |
| Copy at Start day | 14 KB a day, 5 MB a year | 64 KB a day, 23 MB a year | hub disk |
| One submission | 5 numbers: 0.5 KB | 30 texts: 8 KB; 30 numbers with notes: 14 KB (26 KB in emoji) | |
| Hub, one day's stream | about 30 KB | 200 submissions: about 2.8 MB (5.2 MB in emoji), one indexed read; more when submissions are put right (at most 20 versions each) or shared answers are changed many times (no cap); accepted | |
| `forms` in the owner day | about 30 KB, 4 to 8 KB zipped | **512 KB** (below) | one push: 1 MiB zipped, 8 MiB unzipped, up to 7 days: 7 × 512 KB = 3.5 MB leaves room |

- **The 512 KB rule.** If the finished part is bigger, the hub leaves out the oldest submissions until it fits and sends their number (`more`); if it still does not fit, the key is left out and logged. The day's money always goes.
- **Internet.** The open day is sent again whenever it changed, at most once a minute. An ordinary day adds about 3 to 5 MB to today's 15 MB. A day with 300 fields and 200 long submissions adds about 80 MB; not worth a second channel now, but it is to be seen in the push size.

## 4. Events

All on stream type **`audit`**, `stream_id` = `business_day_id`, `.strict()`, v1, one fixture each. Their schemas are frozen and their own: a stored day must read for ever, so a later change of `Form` does not touch them.

| Event | Payload |
|---|---|
| `DayFormsTaken` | `{ business_day_id, forms: Form[], left_out?: int ≥ 1 }`: at Start day all opening and closing forms; later one any-time form, before the first submission of its `rev` that day, in the same transaction |
| `FormFieldAnswered` | `{ business_day_id, form_id, field_id, value: Value \| null, note? }`; `null` = taken back |
| `FormSubmitted` | `{ business_day_id, submission_id, form_id, rev, answers: Answer[] \| null }`; the first of an id is the fill, each later one is a further version, `null` = taken back |

Who, device and time are in the envelope. The label "as it was that day" (T4-6) is in `DayFormsTaken` of the same stream, once instead of in every answer.

Not in `BusinessDayOpened` as v0.2 had it: with 64 KB in it, every tablet would get the forms by socket at Start day, and food cost and order needs would read them again for 62 and 120 days. `audit` is not replayed by the engine and is read by the index on the stream. No socket audience, no Activity log action.

## 5. Hub: commands and reads

Both commands: device session, `checked-in-handler` (rows in `HANDLER_CHECKED_COMMANDS`, 00), not queueable, answer `{ changed: boolean }`, never a text. Start day, Close the day and these go through the one writer, so each is before or after the other, never between.

### `AnswerFormField` `{ business_day_id, form_id, field_id, value: Value | null, note?, seen_at? }`, `hashOmit: ['value', 'note']`

1. Right (C-28), else `403 PERMISSION_DENIED`.
2. Not the newest day, or an opening form of a closed day → `409 BUSINESS_DAY_NOT_OPEN`.
3. Form and field in the day's copy, not an any-time form; else `400 VALIDATION_FAILED` path `form_id` or `field_id`.
4. `checkAnswer`: else `400` path `value` or `note`. A note with `null` → `400`.
5. Same as the latest, or `null` on an open field → no event, `{ changed: false }`.
6. `value: null` needs `seen_at`, the time of the latest event of the answer shown (`changed.at`, else `at`); another latest → `409 CONFIG_STALE { entity: 'answer', form_id, field_id }`. A typed value needs none: the latest counts by design (C-12).
7. Append, `{ changed: true }`.

### `SubmitForm` `{ business_day_id, submission_id, form_id, rev, seen, answers: Answer[] | null }`, `hashOmit: ['answers']`

1. Right, else `403`.
2. **Not the newest day:** the named day has this `submission_id` with equal answers in any version → `{ changed: false }` (it was written, the answer was lost); else `409 BUSINESS_DAY_NOT_OPEN { submission_known: boolean }`.
3. **The id is known:** the form is the copy with its own `form_id` and `rev` (others → `400`).
 **New id:** `seen` above 0 → `400` path `seen`; `null` → `{ changed: false }`; the form must be in the settings now with this `rev` and be any-time, else `409 CONFIG_STALE { entity: 'form', form_id, gone }` (`gone: true` = deleted).
4. When `answers` is not `null`: every answer by `checkAnswer`, no field twice, every required one there, at least one; else `400` path `answers.<field_id>`.
5. Same as the latest version → `{ changed: false }`.
6. `seen` is not the number of versions → `409 CONFIG_STALE { entity: 'submission', submission_id }`, nothing written.
7. The caps (C-21), else `400` path `submission_id`: a new id, 200 of the day (`day_full`); a known id, 20 versions (`too_many_versions`).
8. Append (`DayFormsTaken` first when this `rev` is not there yet), `{ changed: true }`.

`CONFIG_STALE` is in the catalogue; the hub used it only for a device's settings until now. The page reads `details.entity`.

### Reads, same right

- `GET /queries/forms`: the newest day: `{ business_day_id, business_date, session_no, state, left_out, forms: [{ form, can_fill, missing, look, answers: [{ field_id, value, note, name, at, changed: { name, at } | null }] } | { form, can_fill, sent, last: { name, at } | null }] }`. Shared forms from the copy; any-time forms from the settings now, plus deleted ones with a submission (`can_fill: false`). No day yet = `data: null`. `left_out` counts what could not be read, in the copy and in the settings.
- `GET /queries/form-submissions?form_id=…` (as built; the hub's reads take no part of the address): the newest day's, newest first: `{ submission_id, form, versions, name, at, changed: { name, at } | null, answers | null }`.

At most 3 statements each, with 1 form and with 20, with 1 submission and with 200.

## 6. Cloud endpoints

| Endpoint | What |
|---|---|
| `GET /v1/admin/branches/:branch_id/forms` | `{ forms, version }` |
| `PUT /v1/admin/branches/:branch_id/forms` | `{ expected_version, forms }`: all forms of the branch, `rev` ignored on the way in. The branch row is locked first. Forms equal to the stored ones answer 200 with their version, whatever `expected_version` says; then `CONFIG_STALE`; a first save that meets a row is `CONFIG_STALE`. A changed or new form gets `rev` = the new version. Row, `config_audit`, branch config version in one transaction |
| `GET /v1/admin/form-days?branch_id=` | the last 14 dates: per day date, number, state and the counts missing, to look at, sent; when the branch last reported. No label, answer or note. ⚠️ 2026-12-30, the common round (P9-16): **the time of t-34 is that of the answers shown, never the branch's last push of anything:** the open day = `open_as_of` (07 Q07-51; without one the document's own `as_of`), a closed day = its document's `as_of`, also when the day is opened; on top of the list = the newest day in it. A closed day that is quiet keeps the time of its last build |
| `GET /v1/admin/form-days/:business_day_id?branch_id=` | one day whole, when it is opened; only a visible day of that branch, else `404 BUSINESS_DAY_NOT_FOUND` |

JWT, tenant guard, `assertBranchAllowed` before any statement, as 15 O-1 and 16 K-9. No Idempotency-Key: the PUT carries its version.

**Owner day (07):** optional `forms: { counts: { missing, look, sent }, forms: Form[], left_out?: int, answers: [{ form_id, field_id, value?, note?, cut?: true, staff_id, at, changed?: { staff_id, at } }], sent: [{ submission_id, form_id, rev, staff_id, at, changed?: { staff_id, at }, answers: (Answer & { cut?: true })[] | null }], more?: int } | null`.

- `cut` = `withoutPhone` changed the text or the note (compared after the same trimming). A text of which nothing is left goes without its `value`, a note without `note`. In `answers`, no `value` and no `cut` = taken back.
- `counts` are made by the hub, so that the list of days reads three numbers and no answers.
- `null` = no copy was written at Start day and nothing was sent. `left_out` with no forms = t-67, never "no form was used". Key missing = not known.
- The hub checks the finished part with the same schema the cloud uses; if it cannot be built or does not pass, the key is left out and logged. Fields are picked by name, never spread.
- The route works out what can still be filled: opening while the day is open, closing while no later day exists; never for a day of an earlier hub. Names come from `meta.names.staff`.

## 7. Errors

No new code.

| Code | When | The person reads |
|---|---|---|
| `400 VALIDATION_FAILED` | an answer, a field, a cap, a size | the text at the field, t-49, t-68, t-23 |
| `403 PERMISSION_DENIED` | no right in this session | the shared text |
| `404 BRANCH_NOT_FOUND` | cloud, as in the neighbour routes | the shared text |
| `404 BUSINESS_DAY_NOT_FOUND` | cloud, one day | the shared text |
| `409 BUSINESS_DAY_NOT_OPEN` | the time is over | t-41; t-42 for a new fill the old day does not have |
| `409 CONFIG_STALE` | cloud: saved elsewhere; hub, by `details.entity`: `form`, `submission`, `answer` | "Changed elsewhere" (01b §8 P1); t-50, or t-51 when `gone`; t-62 |

## 8. Screens and every text

Urdu is a draft, "Urdu to confirm": short, the words kitchen staff say. No text names a role, a restaurant or a dish. Loading, a failed read, "choose one branch", "Save", "Cancel", "Saved", "Changed elsewhere" and the question before leaving unsaved work are the app's own texts.

### 8.1 Owner app

**Your forms:** the forms under three headings, each with its number of fields and two arrow buttons; "New form". A form opens on a page of its own: name, when, fields with two arrow buttons, "Add a field", one Save. A field row is its name, its type line, the two arrows and the chevron, on one line where it fits. A field opens in a sheet (phone) or dialog (wide); there "Delete field" is a plain button above Cancel and Done. **Last 14 days:** the days with their counts; a day opens with everything in it (C-31).

| # | English | Urdu |
|---|---|---|
| t-1 | Tasks and forms | کام اور فارم |
| t-2 | Your forms / Last 14 days | آپ کے فارم / پچھلے 14 دن |
| t-3 | At opening / At closing / Any time | دن کھولتے وقت / دن بند کرتے وقت / کسی بھی وقت |
| t-4 (none) | No forms yet. The staff see nothing until you make one. | ابھی کوئی فارم نہیں۔ آپ بنائیں گے تو عملے کو نظر آئے گا۔ |
| t-5 | New form / Name / When | نیا فارم / نام / کب |
| t-6 (under When) | Once a day, filled together. / As often as needed; each time it is sent with a name. | دن میں ایک بار، سب مل کر بھرتے ہیں۔ / جتنی بار چاہیں، ہر بار نام کے ساتھ۔ |
| t-7 | "When" cannot be changed later. | "کب" بعد میں نہیں بدلے گا۔ |
| t-8 | Add a field / What to ask / Type | سوال جوڑیں / کیا پوچھنا ہے / جواب کیسا ہو |
| t-9 (hint) | Write it in the language your staff read. | اس زبان میں لکھیں جو آپ کا عملہ پڑھتا ہے۔ |
| t-10 | Checkbox / Number / Short text / One option / Several options / Date / Time | ٹک / نمبر / لکھ کر / ایک چنیں / کئی چنیں / تاریخ / وقت |
| t-11 | Required | ضروری |
| t-12 | Unit (optional) / Lowest (optional) / Highest (optional) | یونٹ (چاہیں تو) / کم سے کم (چاہیں تو) / زیادہ سے زیادہ (چاہیں تو) |
| t-13 (hint) | Outside these, a note is needed. | اس سے باہر ہو تو نوٹ لکھنا ہوگا۔ |
| t-14 | Options / Add an option / Needs a note | آپشن / آپشن جوڑیں / نوٹ ضروری |
| t-15 (at Short text) | Numbers of 7 or more digits are not shown here. For a meter reading use Number. | 7 یا زیادہ ہندسوں کا نمبر یہاں نظر نہیں آئے گا۔ میٹر ریڈنگ کے لیے "نمبر" چنیں۔ |
| t-16 (Delete field: in the field sheet) | Move up / Move down / Delete field / Delete form | اوپر / نیچے / سوال ہٹائیں / فارم ہٹائیں |
| t-17 (delete form) | The staff will no longer see it. What was filled stays. | عملے کو اب نظر نہیں آئے گا۔ جو بھرا جا چکا، وہ رہے گا۔ |
| t-18 (beside Save, opening and closing) | A change counts from the next day that is started, if the branch was online before that. | تبدیلی اگلا دن شروع ہونے پر آئے گی، اگر اس سے پہلے برانچ میں انٹرنیٹ چلا ہو۔ |
| t-19 (beside Save, any time) | A change counts at once, when the branch is online. | برانچ میں انٹرنیٹ ہو تو تبدیلی فوراً آ جائے گی۔ |
| t-20 | Write a name. / Write what to ask. / Add at least one field. / Write at least 2 options. | نام لکھیں۔ / لکھیں کیا پوچھنا ہے۔ / کم سے کم ایک سوال جوڑیں۔ / کم سے کم 2 آپشن لکھیں۔ |
| t-21 | The lowest is above the highest. | "کم سے کم" والا نمبر "زیادہ سے زیادہ" سے بڑا ہے۔ |
| t-22 | 20 forms is the most. / 30 fields is the most for one form. / 12 options is the most. | 20 سے زیادہ فارم نہیں بن سکتے۔ / ایک فارم میں 30 سے زیادہ سوال نہیں۔ / 12 سے زیادہ آپشن نہیں۔ |
| t-23 | All forms together are too big. Delete fields or shorten the words. | سارے فارم مل کر بہت بڑے ہو گئے۔ کچھ سوال ہٹائیں یا لفظ کم کریں۔ |
| t-24 | {n} fields / 1 field | {n} سوال / 1 سوال |
| t-25 | Not shown: it held only a long number. | نہیں دکھایا: اس میں صرف لمبا نمبر تھا۔ |
| t-66 | A long number is not shown. | ایک لمبا نمبر نہیں دکھایا۔ |
| t-26 | {n} not filled / 1 not filled / All filled | {n} باقی / 1 باقی / سب بھر گئے |
| t-27 | {n} to look at / 1 to look at | {n} جواب دیکھ لیں / 1 جواب دیکھ لیں |
| t-28 | Not filled yet / Not filled | ابھی نہیں بھرا / نہیں بھرا |
| t-29 | Sent {n} times / Sent once | {n} بار بھیجا / 1 بار بھیجا |
| t-30 | {n} earlier ones are not shown here. | {n} پہلے والے یہاں نظر نہیں آتے۔ |
| t-31 | No form was used this day. | اس دن کوئی فارم نہیں بھرا گیا۔ |
| t-32 | Not known: the branch did not send the forms of this day. | پتا نہیں: برانچ نے اس دن کے فارم نہیں بھیجے۔ |
| t-33 | No day has come from this branch yet. | اس برانچ سے ابھی کوئی دن نہیں آیا۔ |
| t-34 | As the branch last reported, {time} | برانچ کی آخری خبر، {time} |

"All filled" speaks of required fields; an empty one that is not required reads "Not filled" in grey.

### 8.2 Tablet and phone: the pages

One column at 390 and 800, two at 1280. Rows at least 56 px, touch fields 48 px. Fields keep the owner's order, missing ones too. **Shared form:** a tick and "one option" are saved by the tap (a marked option opens its note first); all others have Save. **Any-time form:** on top "Fill it", under it the submissions of the day; the form itself has one Send at the end; required fields without an answer are marked when Send is pressed, and the first comes into view. **Note:** a small "Add a note" on each field except Short text, closed; it opens by itself only when a note is needed.

| # | English | Urdu |
|---|---|---|
| t-35 (answered) | {name} · {time} | {name} · {time} |
| t-36 | Take back / Taken back · {name} · {time} | واپس لیں / واپس لیا · {name} · {time} |
| t-37 | Change / Put right / Changed · {name} · {time} | بدلیں / ٹھیک کریں / بدلا · {name} · {time} |
| t-38 | Fill it / Send / Sent / Clear | بھریں / بھیجیں / بھیج دیا / لکھا ہوا مٹائیں |
| t-39 | Sent on this day / Nothing sent yet | اس دن بھیجے ہوئے / ابھی کچھ نہیں بھیجا |
| t-40 (closing form) | You can fill this until the next day is started. | اگلا دن شروع ہونے تک بھر سکتے ہیں۔ |
| t-41 (shared, or put right) | A new day has started, or the day is closed. This can no longer be changed. | نیا دن شروع ہو گیا یا دن بند ہو گیا۔ اب یہ نہیں بدلے گا۔ |
| t-42 (any time) | A new day has started. What you typed is still here. Send it again. | نیا دن شروع ہو گیا۔ آپ کا لکھا یہیں ہے۔ دوبارہ بھیجیں۔ |
| t-43 | {min} to {max} / not below {min} / not above {max} | {min} سے {max} تک / {min} سے کم نہیں / {max} سے زیادہ نہیں |
| t-44 (number) | Outside the limits. Write what you saw or did. | نمبر حد سے باہر ہے۔ لکھیں کیا دیکھا، کیا کیا۔ |
| t-45 (option) | Write a note: what you saw or did. | نوٹ لکھیں: کیا دیکھا، کیا کیا۔ |
| t-46 | Note / Write a note to save this. | نوٹ / پہلے نوٹ لکھیں۔ |
| t-64 | Add a note | نوٹ لکھیں |
| t-47 | Fill this. / {n} fields are still empty. / 1 field is still empty. | یہ بھریں۔ / {n} جواب باقی ہیں۔ / 1 جواب باقی ہے۔ |
| t-48 | Type a number, like 4 or 4.5 / This number is too big. / This text is too long. | نمبر لکھیں، جیسے 4 یا 4.5 / نمبر بہت بڑا ہے۔ / بہت لمبا لکھا ہے۔ |
| t-49 | No more can be sent for this day. The most is 200. | اس دن کے لیے اور نہیں بھیج سکتے۔ حد 200 ہے۔ |
| t-68 | This was changed too often. It cannot be changed again. | یہ بہت بار بدلا جا چکا ہے۔ اب نہیں بدلے گا۔ |
| t-69 (a tap that is not there) | Not saved. Tap again. | محفوظ نہیں ہوا۔ دوبارہ دبائیں۔ |
| t-50 | This form was just changed. Look at your answers and send again. | یہ فارم ابھی بدلا ہے۔ جواب دیکھ کر دوبارہ بھیجیں۔ |
| t-51 | This form is no longer used. | یہ فارم اب نہیں چلتا۔ |
| t-62 | This was changed meanwhile. Look at it and send again. / This was changed meanwhile. Look at it. (take back) | یہ اس دوران بدل گیا۔ دیکھ کر دوبارہ بھیجیں۔ / یہ اس دوران بدل گیا۔ دیکھ لیں۔ |
| t-65 | Typed on {date}, not sent yet. | {date} کو لکھا تھا، ابھی بھیجا نہیں۔ |
| t-52 (label of the +/− button) | Plus or minus | پلس یا مائنس |
| t-53 (not sent) | The hub is not reached. What you typed is still here. | ہب نہیں مل رہا۔ آپ کا لکھا یہیں ہے۔ |
| t-54 (sent, no answer) | No answer from the hub. It may or may not be saved. What you typed is still here. | ہب سے جواب نہیں آیا۔ پتا نہیں محفوظ ہوا یا نہیں۔ آپ کا لکھا یہیں ہے۔ |
| t-55 (opened by a link) | There is no such form for this day. | اس دن کا ایسا کوئی فارم نہیں۔ |

### 8.3 The card and the row

| # | Where | English | Urdu |
|---|---|---|---|
| t-56 | card, line | {when}: {n} left / {when}: 1 left / {when}: all filled | {when}: {n} باقی / {when}: 1 باقی / {when}: سب بھر گئے |
| t-57 | card, any time | Any time: {n} forms / Any time: 1 form | کسی بھی وقت: {n} فارم / کسی بھی وقت: 1 فارم |
| t-58 | button | Open | کھولیں |
| t-59 | row | Closing forms: {n} not filled. You can still fill them after the close. / Closing forms: 1 not filled. You can still fill it after the close. | دن بند کرنے کے فارم: {n} باقی۔ دن بند کر کے بھی بھر سکتے ہیں۔ / دن بند کرنے کے فارم: 1 باقی۔ دن بند کر کے بھی بھر سکتے ہیں۔ |
| t-61 | row, nothing missing | Closing forms: {n} to look at / Closing forms: 1 to look at | دن بند کرنے کے فارم: {n} جواب دیکھ لیں / دن بند کرنے کے فارم: 1 جواب دیکھ لیں |
| t-61 | row, after t-59 | {n} to look at / 1 to look at | {n} جواب دیکھ لیں / 1 جواب دیکھ لیں |
| t-60 | card, row | The forms could not be checked. | فارم چیک نہیں ہو سکے۔ |
| t-67 | card, row, page, owner's day | Some forms cannot be shown. | کچھ فارم نظر نہیں آ رہے۔ |
| t-63 | card after the close, fields left | At closing: {n} left. Fill them before you switch off. / At closing: 1 left. Fill it before you switch off. | دن بند کرتے وقت: {n} باقی۔ کمپیوٹر بند کرنے سے پہلے بھر لیں۔ |

With both missing and to look at, the row shows both, and "Closing forms:" stands once: t-59, then the short t-61 on the next line. After the close with nothing left the card stays, so that an answer can be put right.

### 8.4 As built, tablet and phone

- The page's right side says "Day 29 Dec · open" or "· closed"; a filled opening or closing form that is empty and can no longer be changed says "Not filled"; a branch with no form for the day says "No forms for this day." on the list page.
- A date and a time are the device's own pickers: before a day is chosen they show the device's own pattern. Save stands beside them (picture 84).
- A closing form that is open on a screen when the next day starts shows only "A new day has started, or the day is closed. This can no longer be changed."; the new day's form is opened from the list, so nobody fills the wrong day.
- A press without an answer: the page reads again every 3 seconds until the hub answers, then shows what the hub has; what was typed stays when it differs.
- The card and the row also say "Some forms cannot be shown." (C-10).

### 8.5 As built, owner app

- "Delete form" stands under Save and asks first. The arrows of the list save at once; the new order goes back when it was not saved. After Save the list opens with "Saved".
- The day answers also carry the branch's zone (`utc_offset_ms`); `session_no` is null for the only day of its date; the list says per day whether a form at opening or closing was there (`shared`), so that "All filled" never stands on a day where nothing was asked.
- "Not filled yet" at opening needs the newest day, still open, of the hub now in use (C-33).
- In a submission only a tick shows its field's name (picture 81). "Sent n times" beside a form is left out when older submissions are not shown, because its number is then not known.
- On a wide screen the newest day with forms opens by itself.
- Half of an emoji (a lone surrogate) is refused like a control character, on the hub too: the cloud could not store it.
- The id of a deleted form used again is a new form with a new `rev`; the cloud keeps no memory of deleted ones.

## 9. Compatibility and release order

1. **Cloud first.** An older cloud refuses an owner day with an unknown key, money and all (A-7). Until the hub is updated the owner page can be used and the days read t-32.
2. **Then the hubs.** Any-time forms work as soon as the settings have arrived, also on a day already open; opening and closing forms from the first day started after that.
3. A new hub never runs against an older cloud: it sends `forms` with every day, also as `null`.
4. An older hub build cannot read the three events: going back needs a restore, as for every new event.
5. A newer cloud with a field type an older hub does not know: that form alone is left out on that hub, logged and said (C-10).
6. Nothing to fill in advance, no setting to change, no order-path statement added.

**Rows in other specs, written 2026-12-30 (00 v1.28, 01a v2.26, 05 v1.0.109, 07 v0.9.16, 08 v1.4.12):** 00 (handler-checked: `AnswerFormField`, `SubmitForm`; the hub's new uses of `CONFIG_STALE` and their `details`), 01a (table, snapshot key, builder 33, Start day's second event, `config_audit`, `branch-config` without `forms`), 05 (row and cards), 07 (`forms` in the owner day, the page, the five sales reads without the key; §7.5, third named exception: notes and short texts of forms leave through `withoutPhone`, read in one file of its own, `owner-view/forms.ts`, named in T24a), 08 (the card), README index. Foundation §4.1: `audit` also holds the three events (stream id = `business_day_id`), not replayed; one line, approved by the owner 2026-12-30: v1.25.

## 10. Tests

| # | Rows | What |
|---|---|---|
| C-T1 | C-1, C-25 | no forms: no card, no row, no link anywhere, no extra event at Start day; forms of one "when" only: only that line |
| C-T2 | C-2 to C-6 | every type and bound: 0/1/40/41, 80/81, 30/31 fields, 20/21 forms, 1/2/12/13 options, min above / equal / alone, unknown keys, two equal ids; "۴٫۵" and "−18" as the owner's limits; "when" changed, and a new form under a deleted one's id; an emoji and an Urdu label come back letter for letter; 64 KB exactly and one byte more; the page's size equals the cloud's |
| C-T3 | §6 | two owners' tabs: `CONFIG_STALE`; two first saves at once; the same save again after a lost answer is 200; `rev` moves only on the form that changed, not when the order changes; another branch refused; one audit row per save |
| C-T4 | C-7 | opening and closing forms edited, reordered, deleted during a day: tablets and record do not change; the next day has the new ones; the old day shows the old words and what was missed |
| C-T5 | C-8, C-9 | an any-time form made during a day can be sent that day, also on a day started by the older build; changed between opening the page and Send: refused, fitting answers kept, sent again with the new one; both kinds of submissions keep their own words; deleted: t-51, nothing new, an old one can be put right; **no internet:** changed in the cloud, the old `rev` is taken, after the next poll the new one |
| C-T6 | C-10, C-11 | no key; one broken form: the others work, the tablets and the owner read t-67, and a new price in the same snapshot is applied; an unknown type; the function that makes the copy throws, and its result fails the schema: the day starts, `left_out` is written, one log line without a label; no form in the settings: `null`, not `left_out`; engine state equal with and without |
| C-T7 | C-12 to C-16 | two devices tick one field: one event, the first name; 4 then 5: the second; double tap; two command ids with one value; same options in another order; take back an own and another person's; after the close, after the next Start day, close and start at once; a day started before midnight, filled after it; two days on one date share nothing; "Take back" on a "4" when another person wrote "5": the 5 stays |
| C-T8 | C-17 to C-21, C-24a | three submissions a day, each with name and time; a required field missing; all empty; double tap and lost answer: one submission. **Sent, answer lost, put right by another, first one sent again: the correction stays**; the same with "taken back"; two put it right at once: the second reads t-62. **Written, answer lost, next day started, Send again: one submission, on the old day.** Not written, next day started: one, on the new day. Written, answer lost, answers changed, next day started: one submission, t-41. Take back a form with required fields; put right on a day with 200. Answer lost, page left and opened again, Send: one. The hub restarted between the write and the answer, and between two versions. A fill typed yesterday shows t-65. The 200th and 201st; the 20th and 21st version |
| C-T9 | C-22, C-23 | "۴٫۵", "4.5", "−18", "-18", "1,5", "4.555", "", "abc", too big; the minus button; right-to-left display; a number outside, on the limit, one-sided; a marked option alone, among several, taken off again; a note with a tick, on an inside number, on a short text (refused), added later to a saved tick, deleted; a note added by another person: the first name and time stay, "Changed" names the other; date and time that do not exist |
| C-T10 | C-26 | missing, to look at, both, unreadable, left out: amber; nothing missing, only fields that are not required, no closing form: no row; an any-time form never counts; the read never answers: the page is complete and the day closes; **the Close button is the same in all of them**, and `CloseBusinessDay` succeeds with nothing filled |
| C-T11 | C-24, C-27 | hub away: nothing looks saved, typed text stays, an any-time draft survives leaving the page and belongs to its person; written but the answer lost: never "Not saved"; a changed note is the one that counts; the other tablet sees it within 60 s; a re-read does not disturb typing |
| C-T12 | C-28, C-29 | each of the four rights alone; none; a listed and an everyone tablet; Inventory screen with and without; the card after the sheet is closed and on a branch without stock; "Never allow" on all inventory rights: no card, `403`; denied on one only: may fill; an admin session |
| C-T13 | §3, §5 | statements with 1 and 20 forms, 1 and 200 submissions; bill close and order path pins unchanged; owner build + 1; no text in a stored answer; `branch-config` has no `forms`, for a tablet and a kitchen screen; none of the five sales reads returns `forms`; `range-read.perf.test.ts` gets 31 days at the cap (`pnpm test:perf`, not the gate) |
| C-T14 | C-31 to C-35, §3 | document with, without and with `null` key against the cloud schema; a part that fails it: the money still arrives; bigger than 512 KB: the oldest submissions left out with their number; seven biggest days in one push are taken; digits of 7 cut in a note and a text, with something left and with nothing left: both say so; the list of days holds no label, answer or note; another branch's day is 404; two days on one date, the first "Not filled", the second still fillable; the older day when the next one started; an earlier hub; branch offline; an entry after the close arrives with the usual refresh |
| C-T14a | C-34, 07 §7.5 | T24a also reports every statement on `events` that selects `payload` whole; the only one allowed for `audit` is in `owner-view/forms.ts`; every note and text of a document has gone through `withoutPhone` |
| C-T15 | §8 | browser, 390x844, 800x1280, 1280x800, English and Urdu: the owner makes one form of each "when" with all seven kinds of field; a day is started, filled, closed with the amber row, closing filled after it, the any-time form sent three times and one put right; the owner reads it. No sideways scroll with an 80-letter label |

## 11. Not built

Stopping a day; example or ready-made forms; photos; signatures; who must do it; schedules, weekdays, times; reminders, alerts, push; conditional fields; formulas and sums; second language for a label; offline queue; earlier values on a screen; Activity log rows; names of fields in the row on Close the day; printing; a history page on the hub; charts; a home row in the owner app.

**Copying a form** is nearly free but not in: the page would read the other branch, add the form with new ids and save. One button, one branch choice and three texts; no change to cloud, hub or data. It can come any time after the trial.

## 12. Decided, for the owner to object to with the pictures

1. **Who fills:** whoever has Manager tools, **and everybody on a tablet with the Inventory screen**. The one who stands at the freezer ticks with their own name. No new permission.
2. **When a change counts:** opening and closing forms from the next day that is started; any-time forms at once.
3. **A checkbox with words:** a tick has a label, and the person can add a note to it ("gas closed" and "cylinder 2 is nearly empty"). Picture 7 shows it.
4. **Long numbers** in notes and short texts are not shown on the phone (they may be a customer's phone number); a Number field is.

## 13. Pictures for the owner's OK

Sizes: P = 390x844, T = 800x1280, L = 1280x800. Each in English and Urdu. Made-up forms. **Approved by the owner 2026-12-30: numbers 78 to 90 in `docs/design/08e/phase-9/`** (row 1 = 78, 2 = 79, and so on to 13 = 90).

| # | Screen | State | Sizes |
|---|---|---|---|
| 1 | Owner app, Your forms | none yet; and with 4 forms under three headings, with arrows | P, L |
| 2 | Owner app, one form | name, when, 6 fields of different types, some required | P, L |
| 3 | Owner app, field sheet | number with limits; options, one with "Needs a note" | P, L |
| 4 | Owner app, Last 14 days | the list of days with their counts; one day opened: a missing field, an amber number with its note, a tick with a note, an any-time form sent three times and one changed | P, L |
| 5 | Manager tools, first page | the card with three lines | P, T, L |
| 6 | Forms page | the forms under three headings | P, T |
| 7 | Closing form | a ticked box with "Add a note" closed, one with a note, a number outside with the note open, one option, several options, short text, date, time; names under the answered ones | P, T, L |
| 8 | Any-time form | being filled, a required field marked after Send | P, T |
| 9 | Any-time form | three sent, with "Put right" and "Take back"; on top a fill typed yesterday (t-65) | P, T |
| 10 | Any-time form | hub not reached, typed answers still there; and "changed meanwhile" (t-62) | P |
| 11 | Close the day | the amber row, Close button active | P, T, L |
| 12 | Day closed | the card above the backup line | P, T, L |
| 13 | Inventory screen | the card on top | P, T |

## 14. The review of v0.3: finding → where

Every claim was looked up in the code first; all hold but the entity list in V-7.

| Finding | Taken | Where |
|---|---|---|
| V-1 Send again undoes a correction | yes, `seen` | C-19, §5 `SubmitForm` 5 and 6, t-62, C-T8 |
| V-2 twice around Start day | yes | C-24, C-24a, §5 `SubmitForm` 2, C-T8 |
| V-3 sales pages read the forms | yes | §3 Hub, §9 row 07, C-T13 |
| V-4 14 whole days to the phone | yes; the counts come from the hub, so that SQL need not work them out | §6, C-31, C-T14 |
| V-5 forms on every tablet with the settings | yes | §3 Snapshot, §9 row 01a, C-T13 |
| V-6 a checkbox with words | yes: a note may be added to any answer except a short text, closed behind "Add a note" | C-22, t-64, §12 point 3, picture 7 |
| V-7 numbers of Phase 8C | yes; only the entity list is not in 0046 (last check) | §3 Cloud (0047), §3 Hub, C-T13 |
| V-8 the `try` around the append | yes | C-10 |
| V-9 a left-out form looks like none | yes, `left_out` | C-10, §4, §5, §6, t-67, C-T6 |
| V-10 sizes | yes | §3 Sizes, C-21 |
| V-11 a new type needs new event versions | yes | §3 The one schema |
| V-12 the silent cut | yes | C-34, §6 `cut`, t-66 |
| V-13 a draft of another day | yes | C-24a, t-65 |
| V-14 texts | yes, and all Urdu gone through once more | §8 |
| V-15 three uses of `CONFIG_STALE` | yes | §5, §7, §9 row 00 |
| V-16 the privacy test | yes | C-T14a |
| V-17 missing tests | yes | C-T2, C-T5, C-T7, C-T8, C-T14 |
| V-18 take back from an old screen | yes, `seen_at` | C-16, §5 `AnswerFormField` 6, C-T7 |
| Cut: 50 of one form | yes | C-21 |
| Cut: `bytes`, `max_bytes` | yes | §6, C-6 |
| Cut: field names in the row | yes | C-26 |
| Cut: green row | yes | C-26 |
| Cut: arrows for forms | **no**, the lead's decision: a restaurant orders its forms | §8.1, t-16 |

The first review's fixes stay: R-1 §3 Snapshot; R-2 C-10; R-3 §6; R-4 §9 row 07 and C-T14a; R-5 §3 Hub; R-6 C-24, t-53, t-54; R-7 C-25 d, C-26; R-8 §6; R-9 C-3, C-4; R-10 §8; R-11 C-25, C-28; R-12 §6 PUT; R-13 §9; R-14 C-23, C-34; R-15 C-T12; R-16 not needed, no stored payload gets a new field.

## 15. Changelog

- **v0.4** (2026-12-29): the review of v0.3. A submission says which version the sender saw, and is never written twice around Start day. A note may go with any answer except a short text. Forms stay out of the settings answer to tablets and out of the sales pages; the owner opens one day at a time. What could not be read is said. One cap a day (200) and 20 versions of a submission. The row on Close the day has numbers only, and none when there is nothing to say. Migration 0044. Shorter Urdu. **Last check** (`review-v4.md`, 7 MINOR) written in: `submission_known`, a note keeps the name of the one who ticked, taking back and the day cap in `SubmitForm`, what `null` means in the owner day, where the entity list is, two wordings, the size row.
- **v0.3** (2026-12-29): two fixed lists became forms each restaurant makes itself: six types, stable ids, at opening, at closing, any time with submissions; one size limit. The day's copy is an event of its own on `audit`. A unit is optional.
- **v0.2** (2026-12-29): the attack and the first review answered.
- **v0.1** (2026-12-29): opening and closing lists.
