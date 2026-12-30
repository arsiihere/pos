# 17 Tasks and forms v0.4: last check

**Verdict: READY once the rows below are written in; no further review round is needed. 0 BLOCKER, 0 MAJOR, 7 MINOR.** By reading only.

All 18 findings of v0.3 are closed in substance. V-2 and V-9 have one edge left each (1 and 4). Four of the five cuts are taken; keeping the arrows for forms is the lead's decision and costs little. Nothing in v0.4 is more than the owner asked for.

## What remains

### 1. One way to a double submission is left (§5 `SubmitForm` step 2, C-24a)
Sent and written, answer lost, the person corrects a number, then the next day starts. Send: the old day knows the id, but with other answers, so it answers the same `409` as for an id it never had. The page takes that as "the old day does not have it" and sends a second one with a new id.
- **§5 step 2, end:** "else `409 BUSINESS_DAY_NOT_OPEN { submission_known: boolean }`."
- **C-24a, end:** "When the old day has it with other answers, nothing is sent to the new day: t-41, and Clear."
- **C-T8:** + "written, answer lost, answers changed, next day started: one submission, t-41".

### 2. A later note takes the tick away from the one who ticked (C-22, C-12)
"A note added to a saved answer is saved as a change of it", and the latest answer shows its own name and time. Ali ticks "gas closed" at 23:10, Sara adds a note at 23:40: tablets and owner then read "Sara · 23:40" on the tick. The story asks who ticked and when.
- **C-22:** "When only the note changes, the name and time of the answer stay; 'Changed · name · time' (t-37) is added, as with a submission."
- **§5 `GET /queries/forms`, answers:** + `changed: { name, at } | null`. **§6 Owner day, `answers`:** + `changed?: { staff_id, at }`.
- **§5 `AnswerFormField` 6:** "`seen_at` = the time of the latest event of the answer: `changed.at`, else `at`."
- **C-T9:** + "a note added by another person: the first name and time stay".

### 3. The steps of `SubmitForm` do not say what happens with `null`, or what the day cap counts (§5, steps 4 and 7)
Step 4 asks for every required answer, so a "Take back" (`answers: null`) of a form with a required field would be refused with `400`. Step 7, read as written, refuses "Put right" on a day that has 200.
- **Step 4:** begin with "When `answers` is not `null`:".
- **Step 7:** "a new id: 200 of the day, else `day_full`; a known id: 20 versions, else `too_many_versions`".
- **C-T8:** + "take back a form with required fields; put right on a day with 200".

### 4. `null` in the owner day and t-31 (§6)
"`null` = nothing was in the settings and nothing was sent" cannot be worked out: the owner build reads events, and an any-time form nobody used leaves none. Then the Urdu of t-31, "there was no form", is untrue.
- **§6:** "`null` = no copy was written at Start day and nothing was sent."
- **t-31 Urdu:** "اس دن کوئی فارم نہیں بھرا گیا۔"
- **C-10:** + "A left-out form whose 'when' can be read as any time is not counted in the copy; one whose 'when' cannot be read is."

### 5. The entity list is not in 0043 (§3 Cloud)
`0043_keep_days.sql` only adds a column (my V-7 was wrong here). "Copied from 0043, not from 0041" sends the builder to a file without a list.
- **Fix:** "copied from the newest migration that sets it (today `0041_ordering.sql`; look again at the commit)".

### 6. Two wordings
- **t-9 Urdu** now reads "write that language". Back to: "اس زبان میں لکھیں جو آپ کا عملہ پڑھتا ہے۔"
- **C-19:** "The same id with the same answers writes nothing" holds for the latest version on the newest day, for any version on an older day. Add "as the latest version; on an earlier day, as any version".

### 7. The size line of §3 for the shared stream
"More only when many are put right many times" speaks of submissions only. Shared answers have no cap on changes either. Say "accepted" there, as for the settings; no new cap.
