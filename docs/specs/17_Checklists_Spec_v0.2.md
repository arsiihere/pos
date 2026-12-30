# 17 Opening and closing lists: module spec

| | |
|---|---|
| Module | 17: story N-1 of 08e, rules T4-1 to T4-7 |
| Version | **v0.2** (2026-12-29): the attack (36 findings) and the review (`docs/reviews/17-checklists-review-1.md`: 7 MAJOR, 9 MINOR) are answered here. Waits for the owner's OK of the pictures (§13) |
| Extends | 00 (one command), 01a (branch settings, snapshot, the day's opening), 05 (Close the day, Manager tools), 07 (owner day document, owner app), 08 (a card on the Inventory screen) |
| Tier | T2 |
| Attack | `docs/reviews/17-checklists-attack.md` (A-1 to A-36) |
| Owner's words | "I write my own list (gas off, freezer temperature), so that whoever has the screen ticks it every day." Starting and closing a day is never stopped. |

## 1. Words

**List**: the opening list or the closing list of one branch. **Line**: one thing to do, a tick or a number. **Day**: one business day session (`business_day_id`), never a date. **Entry**: what a person put on a line. **Missing**: a required line with nothing on it.

## 2. Rules

### The owner writes the lists

- **C-1 Two lists per branch**, each 0 to 30 lines in the owner's order. Both start empty. No example lines, no button that adds some.
- **C-2 A line** = label (1 to 80 characters), type tick or number, required yes or no. A number also has a unit (1 to 12 characters, "°C" and "%" too) and may have a lowest and a highest value. One label, shown everywhere exactly as typed, with its own reading direction. There is no second language field. Characters are code points after trimming; one shared check for cloud, hub and page.
- **C-3 Limits** are whole hundredths from −9,999,999 to 9,999,999 (±99,999.99). Lowest above highest is refused; equal is allowed; one alone is allowed. A tick has no unit and no limits. **The typed number has the same bounds.**
- **C-4 When a change counts:** from the next day that is started. The page says so beside Save. During a day its list never changes.
- **C-5 Off = empty.** There is no switch. The owner deletes the lines and saves.

### The day keeps its own copy

- **C-6** `OpenBusinessDay` copies both lists from the settings the hub has at that moment into `BusinessDayOpened` (optional field `checklists`). Both empty, or no key from the cloud = no field, and that day shows nothing. The copy is the truth for that day: what was asked, in which words, with which limits.
- **C-7** Copying can never stop a day from starting. The copy is made in one `try` and checked with the event field's own schema before the append; anything thrown or refused = the field is left out, one log line, the day starts. Each list is read by itself: a broken one is left out, the other stays.
- **C-8** The engine does not read the field. Money, stock and khata are untouched.

### Filling

- **C-9 An entry** is the event `ChecklistEntryRecorded` v1, for one line number of that day's copy. Kept for ever in the hub's event log. The latest entry of a line is its state.
- **C-10 Until when.** Opening list: while that day is open. Closing list: from Start day until the next day is started. After that `409 BUSINESS_DAY_NOT_OPEN`. Closing the old day and starting a new one at once ends the closing list at once; nothing asks or waits.
- **C-11 Missing** counts required lines without an entry. A line that is not required is shown, never counted.
- **C-12 Same again.** Value and note equal to the latest entry = nothing is written, the first name and time stay. Another value = the new one counts, with its name. Earlier values are not shown.
- **C-13 Putting right.** A ticked line has its own button "Take back"; a second tap on the tick does nothing. A number is typed again and saved. Taken back = open again (and missing if required), with "Taken back" and the name in the record. Whoever can fill can do it, also on another person's line.
- **C-14 Hub not reached.** Nothing is queued and nothing looks saved before the hub said yes. Buttons are off with the reason; what was typed stays on the page. Every press is a new command with a new `command_id`; nothing is sent again by itself (safe by C-12). **No answer = not known:** the page says so, keeps what was typed and reads the list again as soon as the hub answers; the entry the hub has is then shown.
- **C-15 Typing a number.** Western and Urdu/Arabic digits, "." or "٫", at most 2 decimals. A "+/−" button beside the field, since number keypads have no minus; "-" and "−" are both a minus. A comma is refused in words, never guessed. Number and unit are shown together, left to right, also in Urdu.
- **C-16 Outside the limits.** Below the lowest or above the highest: a note (1 to 200 characters) is needed. The note field opens before saving; the hub refuses without it. Exactly on a limit is inside. An inside number takes no note. Service goes on.

### Where it is shown on the tablets

- **C-17 Places.** (a) Manager tools, first page: one card with a line for each list that has lines; no day open: only the closing list of the last day. (b) Close the day: one row for the closing list. (c) Both "day closed" views: a card, above the backup line. (d) The same card on top of the first page of the Inventory screen, with its own read and in all states of that screen: loading, day not started, read failed, stock not set up, day closed with or without its sheet; not over an open form. All open the same page (route `/checklists`), one list on it; Back goes to where it was opened.
- **C-18 The row on Close the day** is amber when lines are missing or an entry is outside the limits, else green. It is never red, never asks for a tick, never changes the Close button. No list = no row. The row has its own read, started beside the others: **the page, the Close button and the close never wait for it.** Until it answers there is no row; an error or an answer that cannot be drawn is t-45, amber.
- **C-19 Fresh.** The page and the cards read again when seen again, every 60 seconds, after an own save, and when the hub is back. No socket frame of their own.

### Rights

- **C-20 No new permission and no new screen key.** A person may read and fill the lists if this device has Manager tools and they see it, that is hold one of `view-reports`, `close-business-day`, `view-audit-log`, `manage-devices` in this session. The hub checks the same four; the set moves from the client to `@pos/domain`, so that the two cannot drift; the device's screen list stays the client's.
- **C-21** Or any right the Inventory screen gives on this device (`INVENTORY_PERMISSIONS`, 08 S1b-1).
- **C-22** Every entry is made by a person signed in on a paired device. Hub admin has no page for it.

### The owner reads the record

- **C-23 One page** "Opening and closing lists" in the owner app, group Restaurant, one branch at a time: "Your lists" (writing) and "Last 14 days" (reading). The menu entry is always there.
- **C-24 A day shows** both lists as they were that day: each line with its value, name and time; missing lines first and amber; numbers outside the limits amber with the limits and the note. The day's head says how many are missing.
- **C-25** The last 14 business dates, newest first. Two days on one date stand apart with their number, as in 16 K-8.
- **C-26 Arrival.** Optional `checklists` in the owner day document. The open day comes within about a minute. What is entered after the close comes within about a quarter of an hour, or when the branch's hub is on again. No new pick in the worker. The note goes through `withoutPhone`: seven or more digits without a letter between them are cut, times and readings too; the note is whole on the hub. When nothing is left the entry goes without `note` and the page reads t-55. While a list can still be filled it reads "Not filled yet", after that "Not filled".
- **C-27** Only the owner's own branches (`assertBranchAllowed`).
- **C-28** The printed day report, the X and the Activity log do not change.

## 3. Data

### Cloud, migration `0043_checklists.sql` (the next free number; if Phase 8C takes it first, the next one)

```sql
CREATE TABLE branch_checklists (
  tenant_id  TEXT NOT NULL,
  branch_id  TEXT NOT NULL,
  list       TEXT NOT NULL CHECK (list IN ('opening','closing')),
  lines      JSONB NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) <= 30),
  version    INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, list),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id)
);
```

No row = empty list, version 0. The migration also adds `branch_checklists` to the entity CHECK of `config_audit`. No backfill.

One JSON value per list, because a list is always read and written whole; nothing looks up a single line.

### A line (one Zod schema `ChecklistLine` in `@pos/events`, used by cloud, snapshot, event and owner app)

`{ label, type: 'tick' | 'number', required: boolean, unit?: string, min?: int, max?: int }`; `unit` required for a number and forbidden for a tick; `min`, `max` in hundredths.

### Snapshot (01a, `packages/events/src/config.ts`)

Optional key `checklists: { opening: ChecklistLine[], closing: ChecklistLine[] }`, sent always by the new cloud, also when both are empty. In the snapshot schema the key is `z.unknown().optional()`, as `inventory` is: a broken list never refuses a settings snapshot, in the cloud or on the hub. Schema version unchanged. The builder has one more fixed statement: 32 → 33. An older hub drops the key.

### Hub

**No migration, no projection.** Append pins are unchanged. The owner build has one more statement: closed 14 → 15, open 22 → 23 (the day's `audit` entries by stream; the lists come with read 1). Start day: + 0.

## 4. Events

| Event | Stream | Payload |
|---|---|---|
| `BusinessDayOpened` v2 (01a, 08) | `hub` | new optional field `checklists: { opening, closing }`. No new version: the payload schema is not strict, so an older build ignores it. Exception to D46 for an added optional field, as recorded in the 08e shared standards. The field has its own frozen schema: a stored day must read for ever, so a later change of `ChecklistLine` does not touch it |
| `ChecklistEntryRecorded` v1, `.strict()`, one fixture | `audit`, `stream_id` = `business_day_id` | `{ business_day_id, list: 'opening' \| 'closing', line_no: 1–30, label, value: true \| int \| null, note?: 1–200 }` |

`value`: `true` for a tick, whole hundredths for a number, `null` = taken back. Who, device and time are in the envelope. `label` is copied so that the entry can be read alone (T4-6); the day's copy decides.

Stream `audit`, not `hub`: the `hub` stream is read whole at every bill close, by food cost and by the owner worker (A-3). `audit` is never replayed by the engine and is read by the index on the stream. The event has no socket audience and no Activity log action.

## 5. Hub: command and read

### `RecordChecklistEntry`

Device session; `checked-in-handler` (row in `HANDLER_CHECKED_COMMANDS`, 00); not queueable; `hashOmit: ['note']`.
Payload `{ business_day_id, list, line_no, value, note? }`. Answer `{ changed: boolean }`, never the note.

In one writer transaction, in this order:

1. Right (C-20, C-21), else `403 PERMISSION_DENIED`.
2. The newest day; another day's id, or an opening list of a closed day → `409 BUSINESS_DAY_NOT_OPEN`.
3. The line in that day's copy; none → `400 VALIDATION_FAILED` path `line_no`.
4. The value fits the type, else `400` path `value`. A number outside the limits without a note → `400` path `note`. A note on a tick, on an inside number or on `null` → `400` path `note`.
5. Equal to the line's latest entry (value and note), or `null` on an open line → no event, `{ changed: false }`.
6. Append, `{ changed: true }`.

Start day, Close the day and an entry go through the one writer, so an entry is before or after them, never between.

### `GET /queries/checklists`

Same right. The newest day: `{ business_day_id, business_date, session_no, state: 'open' | 'closed', opening: List | null, closing: List | null }`; `List = { can_fill, missing, outside, lines: [{ …ChecklistLine, line_no, entry: { value, note, name, at } | null }] }`. `null` = no list that day. No day yet = `data: null`. At most 3 statements, with 1 line and with 60.

## 6. Cloud endpoints

| Endpoint | What |
|---|---|
| `GET /v1/admin/branches/:branch_id/checklists` | `{ opening: { lines, version }, closing: { lines, version } }` |
| `PUT /v1/admin/branches/:branch_id/checklists/:list` | `{ expected_version, lines }`: the whole list. No change → no write. Else row, `config_audit`, branch config version, in one transaction. The branch row is locked first. A list equal to the stored one answers 200 with its version, whatever `expected_version` says; then `CONFIG_STALE`; a first save that meets a row is `CONFIG_STALE` |
| `GET /v1/admin/checklist-days?branch_id=` | the last 14 dates: only `checklists`, state, date and names out of the owner day; fixed statements; when the branch last reported |

JWT, tenant guard, `assertBranchAllowed` before any statement, as 15 O-1 and 16 K-9. The PUT needs no Idempotency-Key: it carries its version.

**Owner day (07):** optional `checklists: { opening: Line[] | null, closing: Line[] | null } | null`; `Line = { …ChecklistLine, entry?: { value, note?, staff_id, at } }`. `null` = the day was started without a list; key missing = older hub, "not known". The hub checks the finished part with the same schema the cloud uses; if it cannot be built or does not pass, the key is left out and logged, and the day's money still goes. Fields are picked by name, never spread. The route works out what can still be filled: the opening list while the day is open, the closing list while no later day exists; never for a day of an earlier hub. Names come from the document's `meta.names.staff`.

## 7. Errors

No new code.

| Code | When | The person reads |
|---|---|---|
| `400 VALIDATION_FAILED` | value, note, line, limits, too many lines | the text at the field (§8) |
| `403 PERMISSION_DENIED` | no right in this session | the shared text |
| `404 BRANCH_NOT_FOUND` | cloud, as in the neighbour routes | the shared text |
| `409 BUSINESS_DAY_NOT_OPEN` | the list's time is over | t-28 |
| `409 CONFIG_STALE` | the owner saved it elsewhere | "Changed elsewhere" (01b §8 P1) |

## 8. Screens and every text

Urdu is a draft, "Urdu to confirm". No text names a role, a restaurant or a dish. The owner's own label is always shown as typed.

### 8.1 Owner app: "Opening and closing lists"

Branch choice on top, then two parts. **Your lists:** Opening list, Closing list, each with its lines, "Add a line", and one Save per list. A line opens in a form (sheet on the phone, dialog on wide screens). Order by two arrow buttons. Leaving with unsaved changes asks with the app's own question. **Last 14 days:** §2 C-24.

| # | English | Urdu |
|---|---|---|
| t-1 | Opening and closing lists | اوپننگ اور کلوزنگ لسٹ |
| t-2 | Your lists | آپ کی لسٹیں |
| t-3 | Opening list | اوپننگ لسٹ |
| t-4 | Closing list | کلوزنگ لسٹ |
| t-5 (empty list) | No lines yet. An empty list is not shown to the staff. | ابھی کوئی لائن نہیں۔ خالی لسٹ عملے کو نظر نہیں آتی۔ |
| t-6 | Add a line | لائن شامل کریں |
| t-7 | What to check | کیا چیک کرنا ہے |
| t-8 (hint) | Write it in the language your staff read. | اس زبان میں لکھیں جو آپ کا عملہ پڑھتا ہے۔ |
| t-9 | Tick / Number | ٹک / نمبر |
| t-10 | Required | لازمی |
| t-11 | Unit | یونٹ |
| t-12 | Lowest (optional) / Highest (optional) | کم سے کم (لازمی نہیں) / زیادہ سے زیادہ (لازمی نہیں) |
| t-13 (hint) | Outside these, a note is needed. | اس سے باہر ہو تو نوٹ لکھنا ہوگا۔ |
| t-14 | Move up / Move down / Delete line | اوپر کریں / نیچے کریں / لائن ہٹائیں |
| t-15 (beside Save) | A change counts from the next day that is started. | تبدیلی اگلا دن شروع ہونے پر لاگو ہوگی۔ |
| t-16 | The lowest is above the highest. | کم سے کم نمبر زیادہ سے زیادہ سے بڑا ہے۔ |
| t-17 | 30 lines is the most for one list. | ایک لسٹ میں زیادہ سے زیادہ 30 لائنیں۔ |
| t-18 | Last 14 days | پچھلے 14 دن |
| t-19 | {n} not filled / 1 not filled / All filled | {n} نہیں بھریں / 1 نہیں بھری / سب بھری ہیں |
| t-20 | Not filled yet | ابھی نہیں بھری |
| t-21 | Not filled | نہیں بھری |
| t-22 | This day was started without a list. | یہ دن لسٹ کے بغیر شروع ہوا۔ |
| t-23 | Not known: the branch did not send the lists of this day. | پتا نہیں: برانچ نے اس دن کی لسٹیں نہیں بھیجیں۔ |
| t-24 | No day has come from this branch yet. | اس برانچ سے ابھی کوئی دن نہیں آیا۔ |
| t-25 | As the branch last reported, {time} | برانچ کی آخری خبر کے مطابق، {time} |
| t-50 | Write what to check. | لکھیں کیا چیک کرنا ہے۔ |
| t-51 | Write a unit, like kg. | یونٹ لکھیں، جیسے kg۔ |
| t-55 | Note not shown: it held only a phone number. | نوٹ نہیں دکھایا: اس میں صرف فون نمبر تھا۔ |

Loading, a failed read, "choose one branch" and "no day is open" use the app's own existing texts on both apps.

"All filled" speaks of required lines; an empty line that is not required reads "Not filled" in grey. "Save", "Cancel", "Saved", "Not saved. Try again." and "Changed elsewhere" are the app's own texts.

### 8.2 Tablet and phone: the list page

One column at 390 and 800, two at 1280. Title, the day's date (with its number when there are two), then the lines. Rows at least 56 px high, tick field 48 px. Missing lines keep their place: the owner's order is the order of the walk through the kitchen.

| # | English | Urdu |
|---|---|---|
| t-26 (under a filled line) | {name} · {time} | {name} · {time} |
| t-27 | Take back / Taken back · {name} · {time} | واپس لیں / واپس لیا · {name} · {time} |
| t-28 | A new day has started, or the day is closed. This list can no longer be filled. | نیا دن شروع ہو گیا یا دن بند ہو گیا۔ یہ لسٹ اب نہیں بھر سکتے۔ |
| t-29 | Required | لازمی |
| t-30 (limits) | {min} to {max} / not below {min} / not above {max} | {min} سے {max} تک / {min} سے کم نہیں / {max} سے زیادہ نہیں |
| t-31 | Outside the limits. Write what you saw or did. | حد سے باہر ہے۔ لکھیں کیا دیکھا یا کیا کیا۔ |
| t-32 | Note | نوٹ |
| t-33 | Write a note to save this number. | یہ نمبر محفوظ کرنے کے لیے نوٹ لکھیں۔ |
| t-34 | Type a number, like 4 or 4.5 | نمبر لکھیں، جیسے 4 یا 4.5 |
| t-35 (label of the +/− button) | Plus or minus | پلس یا مائنس |
| t-36 (not sent) | The hub is not reached. What you typed is still here. | ہب سے رابطہ نہیں۔ جو لکھا ہے وہ یہیں ہے۔ |
| t-47 (sent, no answer) | No answer from the hub. It may or may not be saved. What you typed is still here. | ہب سے جواب نہیں آیا۔ ہو سکتا ہے محفوظ ہو گیا ہو، ہو سکتا ہے نہیں۔ جو لکھا ہے وہ یہیں ہے۔ |
| t-48 (no such list) | There is no list for this day. | اس دن کی کوئی لسٹ نہیں۔ |
| t-49 (value or limit) | This number is too big. | یہ نمبر بہت بڑا ہے۔ |
| t-37 | Change | بدلیں |
| t-38 | You can fill this until the next day is started. | اگلا دن شروع ہونے تک یہ بھر سکتے ہیں۔ |

### 8.3 The card and the row

| # | Where | English | Urdu |
|---|---|---|---|
| t-39 | card | {n} left / 1 left / All filled | {n} باقی / 1 باقی / سب بھری ہیں |
| t-40 | button | Open list | لسٹ کھولیں |
| t-41 | row, amber | {n} lines not filled: {names}. You can still fill them after the close. | {n} لائنیں نہیں بھریں: {names}۔ دن بند کرنے کے بعد بھی بھر سکتے ہیں۔ |
| t-42 | row, amber, one | 1 line not filled: {names}. You can still fill it after the close. | 1 لائن نہیں بھری: {names}۔ دن بند کرنے کے بعد بھی بھر سکتے ہیں۔ |
| t-43 | row, outside | Outside the limits: {names} | حد سے باہر: {names} |
| t-44 | row, green | Nothing required is missing | کوئی لازمی لائن باقی نہیں |
| t-45 | card, row | The list could not be checked. | لسٹ چیک نہیں ہو سکی۔ |
| t-46 | card after the close, lines left | Closing list: {n} left. Fill it before the computer is switched off. | کلوزنگ لسٹ: {n} باقی۔ کمپیوٹر بند کرنے سے پہلے بھر لیں۔ |

`{names}`: the first three, then "+N", as the count's row. With both missing and outside, the row shows t-41 and t-43. After the close with nothing left the card reads "All filled" and stays, so that a line can be put right.

## 9. Compatibility and release order

1. **Cloud first.** An older cloud refuses an owner day with an unknown key, money and all (A-7). Until the hub is updated, the owner page can be used, and the days read t-23.
2. **Then the hubs.** The lists start with the first day that is started after the update and after the settings have arrived.
3. A new hub never runs against an older cloud: the hub sends `checklists` with every day, also as `null`, so the reason in 1 holds even while no list is written.
4. An older hub build cannot read `ChecklistEntryRecorded`: going back needs a restore, as for every new event.
5. Nothing to fill in advance, no setting to change, no order-path statement added.

**Rows to write in other specs:** 00 (§ handler-checked commands: `RecordChecklistEntry`), 01a (table, snapshot key, builder 33, `BusinessDayOpened.checklists`, `config_audit`), 05 (row and cards), 07 (`checklists` in the owner day, the page), 07 §7.5 (third named exception: the note of a list entry leaves through `withoutPhone`, read in one file of its own, `owner-view/checklists.ts`, named in T24a), 08 (the card), README index. Foundation §4.1: `audit` also holds `ChecklistEntryRecorded` (stream id = `business_day_id`), not replayed; one line, with the owner's approval, at the next foundation bump.

## 10. Tests

| # | Rows | What |
|---|---|---|
| C-T1 | C-1, C-5, C-17 | both lists empty: no card, no row, no page link anywhere; the snapshot and the day are as before; only one list has lines: only that one shows |
| C-T2 | C-2, C-3 | label 0, 1, 80, 81; 30 and 31 lines; min above, equal to, without max; a tick with a unit; negative limits; an Urdu and a mixed label come back letter for letter |
| C-T3 | §6 | two owners' tabs: the second save gets `CONFIG_STALE`; the same list again writes nothing; another branch's person is refused; two first saves at once; the same save again after a lost answer is 200; one audit row per save |
| C-T4 | C-4, C-6 | edited, reordered, deleted and emptied during a day: the tablets and the record do not change; the next day has the new list; the old day still shows the old words and what was missed |
| C-T5 | C-6, C-7 | no key; broken value in the settings: the day still starts, no list, one log line; a broken list and a new price in one snapshot: the price is applied; the function that makes the copy throws: the day starts without the field; the engine state is equal with and without the field |
| C-T6 | C-9, C-12 | two devices tick one line: one event, the first name; 4 then 5: the second, with its name; the same command sent twice; double tap; two command ids with one value |
| C-T7 | C-10 | opening after the close; closing before the close, after it, after the next Start day; close and start at once; two days on one date do not share entries |
| C-T8 | C-13 | take back an own and another person's tick; take back an open line writes nothing; tick again after it; a number put right from outside to inside drops the note |
| C-T9 | C-15 | "۴٫۵", "4.5", "−18", "1,5", "4.555", "", "abc"; the minus button; right-to-left display |
| C-T10 | C-16 | outside without a note is refused on the page and by the hub; on the limit; one-sided limits; a note on an inside number |
| C-T11 | C-11, C-18 | the row: missing, outside, both, green, only lines that are not required, unreadable, no list; the read never answers: the page is complete and the day closes; **the Close button is the same in all seven**, and `CloseBusinessDay` succeeds with nothing filled |
| C-T12 | C-14, C-19 | hub away: nothing looks saved, typed text stays, saves after it is back; written but the answer lost: never "Not saved", the entry appears after the next read; the note changed and saved again: the new note counts; the other tablet sees the entry within 60 s |
| C-T13 | C-20 to C-22 | each of the four permissions alone; none; a listed and an everyone tablet; Inventory screen with and without; the card after the sheet is closed and on a branch without stock; "Never allow" on all inventory rights: no card, `403`; an admin session |
| C-T14 | §5 | statement count with 1 and 60 lines; bill close and order path pins unchanged; owner build 15 / 23; the note is in no stored answer |
| C-T15 | C-24 to C-27 | document with, without and with `null` key against the cloud schema; an old document; an entry after the close arrives with the usual refresh; a digit run of 7 cut; a note of digits only, and a part that fails the schema: the money still arrives; the older day when the next one started; an earlier hub; two days on one date; branch offline; more than 14 dates |
| C-T16 | §8 | browser, 390x844, 800x1280, 1280x800, English and Urdu: owner writes, day starts, opening filled, closed with the amber row, closing filled after the close, owner reads it. No sideways scroll with an 80-letter label |

## 11. Not built

Stopping a day; example or ready-made lines; copying to another branch; on/off switch; second language for a label; times, weekdays or persons for a line; reminders, alerts, push; photos; offline queue; earlier values on a screen; rows in the Activity log; printing; a history page on the hub; charts of temperatures; a home row in the owner app.

## 12. Decided, for the owner to object to with the pictures

1. **Who fills the lists:** whoever has Manager tools, **and everybody on a tablet with the Inventory screen**. T4-7 says "whoever has the screen", and the one who stands at the freezer then ticks with their own name. No new permission.
2. A change in a list counts from the next day that is started, not at once.

## 13. Pictures for the owner's OK

Sizes: P = 390x844, T = 800x1280, L = 1280x800. Each in English and Urdu. Numbers from 67 on; the lead gives the final ones.

| # | Screen | State | Sizes |
|---|---|---|---|
| 1 | Owner app, Your lists | both empty | P, L |
| 2 | Owner app, Your lists | opening with 5 lines, closing with 3 (made-up lines) | P, L |
| 3 | Owner app, line form | a number with unit and limits, with the "lowest above highest" text | P, L |
| 4 | Owner app, Last 14 days | a day all filled, a day with missing lines, one number outside with its note, a day without a list | P, L |
| 5 | Manager tools, first page | the card, day open: opening 2 left, closing 3 left | P, T, L |
| 6 | List page, opening | ticked, open, a number, a number outside with the note field open | P, T, L |
| 7 | List page | hub not reached, typed number still there | P |
| 8 | Close the day | the amber row, Close button active | P, T, L |
| 9 | Day closed | the closing card above the backup line | P, T, L |
| 10 | Inventory screen | the card on top | T, P |
