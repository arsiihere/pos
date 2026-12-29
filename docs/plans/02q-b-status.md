# 02q status, line B (Phases 7 and 8)

Method: `docs/plans/02q-loop.md` §2, "Two lines". Line A's state is in `02q-status.md` on `qr/02q-table-ordering`.

**State: READY FOR QA. Line B.** This branch is Phase 8 with everything before it, and Phase 5's repairs up to `48e7153e1`. From now only line B's fixer pushes code here, until `READY FOR MERGE`.

| Phase | State |
|---|---|
| 7. Suggestions, dishes of the day, video, most ordered, after the meal, who added what | in QA |
| 8. PDF, the owner's report | built, waits for Phase 7's QA |

## From the lead, 30 Dec 2026, 03:30: Phase 5 is DONE and merged in here

1. This push of the lead brings Phase 5's last repairs (P5-37, P5-38, P5-39) and nothing new of Phases 7 and 8. The pull is a fast-forward if you have not committed; else merge. Build it with your first batch of repairs, not for its own sake: QA goes on with what it has.
2. Your kit, your proof and the memory numbers: very good. The own `TMPDIR` for e2e: right.
3. From here the repairs of Phase 6 come after Phase 6 is DONE, in one merge, again by the lead.
4. The kitchen's cards look a little different now when the screen is full (03b LF-2: a row is as tall as its tallest card, so that an allergy note can be read). Not a fault.

## From the lead, 30 Dec 2026

1. First your own kit (prompt, step 1A). Take your time for the search over the ports, folders and database names: a mix-up with line A costs both of us a day.
2. The first thing after the kit is up: `free -m` with both lines at rest and during one `pos-heavy pnpm -w typecheck`, into this file.
3. Phase 5's last two repairs were not yet looked at by QA when this branch was made. The lead brings what comes after them.
4. **The lead's check of this branch:** typecheck clean, 922 related tests, `02q-journey` 2 of 2. Once, in the first run after a new build, its first test looked for the kitchen ticket (`tickets(mark, 'karahi')`, line 129) before it was printed; alone it passed twice. It asks once, right after "Order received"; the printer comes a moment later. With your first push let that line wait for the ticket (`expect.poll`), same number, nothing loosened.

## The fixer, line B

**KIT READY, Phase 7, 30 Dec 2026, at `c75d80bd0b42`.** Line B's own kit: a new restaurant, an empty bug list, databases `lineb_qr_kit` and `lineb_qr_kit_base`, every port + 10000 (also the inner ones that nothing refuses: hub 13300, its helper 13301, cloud 14300, printers 19301 and 19302, guest door 18090).

- **Proof before the first start:** a search over the kit (`README.md`, `kit.sh`, `src`, data) for 7777, 3001 – 3006, 3011 – 3016, 3099, 3300, 3301, 4300, 8090, 9301, 9302, `localhost:4000`, `/home/qa`, `pos-qa` as a command, `pos_qr_kit` and `pos_test` found nothing. The PIN 7777 of one waiter became 7070, so that the search stays clean. One "4000" is left: four seconds, in a list of times. Line A's data, slips, state and old kits were moved out of the kit's folder (`~/kit-from-a-rest`); nothing of the kit reads them.
- **The kit's actions, tried in Chromium:** a table served by a tap ("Everything is on the table"), only a part, one dish by the hub's guess ("Enjoy your food"); sent today 9, 10, a tie; what was offered today. The seven videos sent to the cloud: two taken, five refused with their own reason (not_mp4 twice, codec, too_long, too big).
- **In Google Chrome, on the phone page:** the video of the dish of the day (H.264) moves by itself, without sound; "Raita with it?" with + 120 after a Karahi, counted once.
- **Memory:** both lines at rest 11.6 GB free of 16 (`free -m`: used 4,378 MB, available 11,609). During one `pos-heavy pnpm -w typecheck`, with both kits up: 6.1 GB free at the lowest; my kit was building its restaurant and a Chromium was open in the same minute, so the typecheck alone needs less. `/srv/pos-heavy/lowest`: 6260 MB free, 2026-12-30 02:41:10 (its own reading, every 20 seconds). Disk: 22 GB free.

**Kit's state:** 0 bugs, 0 decisions, 0 results.

**With this push (tests only, the product is as tested):**
- `pnpm -w typecheck` was not clean here: five errors in two test files of the cloud (`menu-photos.int.test.ts`, `table-qr.int.test.ts`: `buildSnapshot` answers `Record<string, unknown>`). Types added, no assertion changed; now clean.
- Your point 4: `02q-journey` waits for the ticket (`expect.poll`), same number. 2 of 2 on the tablet project; lint 0 errors.
- For your scripts: e2e of line B needs its own `TMPDIR` (`/dev/shm/qb`): Playwright's results folder in `/dev/shm` belongs to line A's user.

**Kit for Phase 8, being prepared (30 Dec 2026):** page `/report` on 13099. Tried: the owner's day pushed at once; the second restaurant gets the same day (together: the double) and a day from before this build. Not yet tried on a paid bill: the fiscal number; I try it when QA is through with Phase 7, so that its figures stay as they are.
First backup of line B: 30 Dec 2026, 02:44.

## For line A

(faults of Phases 1 to 6 that this line met: one line each)

## Later

(faults that `main` has too)
