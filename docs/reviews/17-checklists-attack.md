# Attack on N-1 and T4-1 to T4-7 (opening and closing lists)

Read against branch `purchase-8b`, 2026-12-29. Paper only; no code was run. "Rule" is what `17_Checklists_Spec_v0.1.md` does (row in brackets).

Severity: **BLOCKER** = the story cannot work or a promise is false; **MAJOR** = a wrong record, or a person is stuck; **MINOR** = confusing, or a cost to know about.

## 1. Wrong against the rules or today's code

| # | Sev. | Finding | Rule |
|---|---|---|---|
| A-1 | BLOCKER | **T4-7 "whoever has the screen" does not hold for Manager tools.** T4-3 and T4-4 put the lists there, but that screen gives no rights: a person sees it only with one of four role permissions (`client/features/staff/shell/screens.ts:26,46`), and Close the day needs `close-business-day` (`StaffApp.tsx:1350`). Only `inventory` and `suppliers` give a right by the screen alone (`domain/src/permissions.ts:250-263`, `hub/src/auth/staff-directory.ts:492-501`). So the person standing at the freezer can fill nothing. | Fill right = "sees a screen on which the list is shown". Whether the Inventory screen shows it is **owner question 1** (C-20, C-21). No new permission. |
| A-2 | BLOCKER | **The label "as it was that day" is not enough to know what was missed.** T4-6 keeps the label only in an entry. A line nobody filled has no entry, so after the owner edits the list the hub cannot say what was missing on an old day, which is the main thing the owner wants to see. | The day keeps its own copy of both lists, taken at Start day in `BusinessDayOpened`, as it already does for stock units and draws (`hub/src/commands/open-business-day.ts`). (C-6) |
| A-3 | MAJOR | **T4-6 says "a hub event" but not on which stream; the obvious one, `hub`, is expensive.** Up to 60 events a day on stream `hub` are re-read by every bill close (`inventory/sale-cost/bill-close.ts:56-62`), food cost over 62 days (`inventory/queries/food-cost.ts:63`), order needs over 120 days (`purchase/queries/order-needs.ts:43`) and the owner worker every 60 s (`owner-view/worker.ts:48-50`). | The entry is written on the existing stream type `audit`, one stream per business day; never replayed (foundation §5.8). No projection, no hub migration, statement pins unchanged. (C-9) |
| A-4 | MAJOR | **"The day report keeps the old labels" (T4 tests) cannot show the closing list.** The day report is frozen and printed at the close (`billing/queries/reports.ts:863-960`), and the closing list goes on after it. The X needs `view-reports`, Close the day only `close-business-day`. | The record is read in the owner app, not on the printed report. The lists have their own read, separate from the X. The G0 test moves to the owner's page. (C-24 to C-28) |
| A-5 | MAJOR | **The closed screen tells people to switch the PC off while the closing list is still open.** "Backup done: you may switch off" (`client/i18n/en.ts:6894`; `DayClose.tsx:323-329`). With the PC off nobody can tick gas and locks. | The list card stands **above** the backup line and says it can still be filled now. The backup text stays as it is; entries made after that backup are in the next one. (C-17) |
| A-6 | MAJOR | **"Until the next day opens" can last zero seconds.** Hub admin's "close the old day and start" sends both at once (`admin/stock/StalePrompt.tsx:8`). | Then the closing list stays as it was and shows "Not filled". No stop, no extra question. (C-10) |
| A-7 | MAJOR | **An older cloud refuses the whole owner day if it has a key it does not know**: every level is `.strict()` (`packages/events/src/owner-view/owner-day.ts`). Then the owner's money figures stop too. | Cloud first, then hubs. This is a release rule, tested. (C-26, §9) |
| A-8 | MINOR | T4-4 calls it "the closing list on the day closed screen", but there are two: right after the close, and when Close the day is opened later (`DayClose.tsx:329,363`). | On both. (C-17) |

## 2. The cases asked for

| # | Sev. | Case | Rule |
|---|---|---|---|
| A-9 | MAJOR | **Two tablets tick the same line.** With "latest wins" the second tap takes the first person's name away though nothing changed. | Same value and same note as the latest = nothing is written, the first name and time stay. (C-12) |
| A-10 | MAJOR | **Two tablets, different numbers** (4, then 5). | The latest wins, with its name (T4-7). The earlier one stays in the event log and is not shown. (C-12) |
| A-11 | MAJOR | **Lost answer or double tap.** A tick that works as a switch would take itself back on the second tap. | A tap on an empty line only ever says "done". Taking back is its own button. A second send is A-9. (C-12, C-13) |
| A-12 | MAJOR | **No internet.** | The lists are on the hub from Start day; the internet is not needed to fill them. The owner's phone gets the entries when it is back. (C-6, C-26) |
| A-13 | MAJOR | **Hub off or not reached.** A queued tick that arrives next morning would carry a wrong time, or be refused after everybody left. | No queue. Nothing shows as ticked before the hub said yes. A typed number and note stay on the page and the reason is shown. (C-14) |
| A-14 | BLOCKER | **The owner edits, deletes or reorders a line during the day.** With "line ids from the live list" one tablet shows the old line, one the new one, a filled line disappears, or "min 2" is judged against yesterday's limit. | An edit counts from the **next day that is started**; the owner page says so. During a day the list never changes. Lines need no ids: an entry names the line's number in that day's copy. (C-4, C-6) |
| A-15 | MINOR | **The first list written at noon** shows nothing until tomorrow; the owner may think it is broken. | Said on the page beside Save. (C-4) |
| A-16 | MAJOR | **Two business days on one date.** By date, the second session would start already ticked. | Keyed by `business_day_id`; each session has its own copy and entries, shown with its sheet number on the phone. (C-9, C-25) |
| A-17 | MAJOR | **A closing entry after the next day opened** (page left open overnight). | `409 BUSINESS_DAY_NOT_OPEN`; the page says a new day has started and shows the new day's lists. Opening entries: the same after the close. (C-10) |
| A-18 | MAJOR | **Ticked by mistake, or a wrong number.** | Tick: "Take back", the line is open again and the record says who took it back. Number: type again and save. Allowed while the list can be filled, by anyone who can fill it. (C-13) |
| A-19 | MAJOR | **Number typing.** The repo's quantity field refuses Urdu digits, "1,5" and minus (`inventory/qty.ts:16-27`). A freezer is −18, and a phone's number keypad has no minus key. | Western and Urdu digits, "." and "٫", at most 2 decimals; a "+/−" button beside the field; "1,5" is refused with words, never read as 15. Kept as whole hundredths. (C-15) |
| A-20 | MINOR | **"−18 °C" in a right-to-left line** turns into "18−". | Number and unit stand in one left-to-right island. (C-15) |
| A-21 | MINOR | **min > max.** | Refused in the owner app and by the cloud. min = max is allowed; only one of them is allowed. (C-3) |
| A-22 | MAJOR | **Out of limits and no note.** If the page only shows a red word after the save, the note never comes. | The note field opens before the save; the hub refuses without it. If the number is put right within limits, no note is asked. Exactly min or max is within. (C-16) |
| A-23 | MINOR | **The note could be a single dot.** | Allowed. Judging words is not possible; the owner sees it. |
| A-24 | MINOR | **A list is turned off** in the middle of a day. | No switch. Emptying the list is turning it off, from the next day on. (C-5) |
| A-25 | MAJOR | **"Empty shows nothing" against "nothing" for an unreadable list.** If the read fails and the row vanishes, the closing person thinks all is well. | Read failed = amber "could not be checked". Truly no list = no row. (C-18) |
| A-26 | MINOR | **Required yes/no is never explained** in T4. | Required and not filled = counted as missing, amber. Not required = shown, never counted, never amber. (C-11) |
| A-27 | MINOR | **All lines not required** and none filled. | Row is green: "Nothing required is missing". (C-18) |
| A-28 | MAJOR | **The amber row every night.** Gas and locks are done after the close, so the row is always amber at the close and people learn to ignore it. | The row says the list can still be filled after the close. It never asks for a tick or a reason. (C-18) |
| A-29 | MINOR | **Old hub, new cloud.** The hub drops the unknown snapshot key. | Nothing on the tablets; the phone says "Not known". (C-26) |
| A-30 | MINOR | **New hub, old cloud**, or the hub updated during an open day. | The first is forbidden by the release order (A-7). The second: nothing shown that day; it "was started without a list". (C-6, §9) |
| A-31 | MINOR | **Going back to an older hub build** after a day has entries: it does not know the event. | As for every new event (D46): only with a restore. Said in §9. |
| A-32 | MAJOR | **Who sees what.** Each entry shows a name to everybody who can fill. | Same as today's sheets and counts. No PIN, no phone, no pay data. The owner's page only for the owner of that branch. (C-20, C-27) |
| A-33 | MAJOR | **The owner's phone is late for what is done after the close.** An open day is sent within about a minute; a closed one is rebuilt in turn, about every quarter of an hour (`owner-view/worker.ts`, pick 5), or the next morning if the PC was switched off. | Accepted, no new mechanism. The page shows since when the branch has not reported, and "Not filled yet" while it can still be filled. (C-26) |
| A-34 | MAJOR | **One label, two languages.** The system has no second name for anything the owner types (menu, items, stations). | One label, shown as typed, with its own direction. The hint asks for the language the staff read. No second field. (C-2) |
| A-35 | MINOR | **Where the record is kept, and how long.** | Events: for ever on the branch's hub, in its backups. Phone: the last 14 dates, as Stock shortage. (C-9, C-25) |
| A-36 | MINOR | **A phone number in a note** would go to the cloud. | Digits of 7 and more are cut on the way up, as 08 E6-2 and 14 P-33 do. (C-26) |

## 3. Extra mechanisms refused

Projection table and hub migration; line ids and list versions on the hub; socket frames for each tick; offline queue; on/off switch; example lines; copy to another branch; reminders or push; photos; weekday lines; "blocked until filled"; rows in the Activity log (up to 60 a day would bury the money rows); a second language field; showing earlier values.
