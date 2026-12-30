# 12r findings: what QA found, and the lead's answers

The lead cannot open the server; this file is the only way between the sessions. **The repo is public: no server address, key, password, real name or real number here.**

- **Fixer:** `pos-rider kit sync ~/pos/docs/plans/12r-findings.md` before every push and whenever the board has changed. It first reads the lead's lines below into the kit's board, then writes everything under the mark. Nobody writes there by hand.
- **Lead:** adds lines under "From the lead", never changes one that stands there (each line counts once), pushes with `[skip ci]`. The forms:

```
- R-07 REVIEWED abc1234: read, right. QA may test it again
- R-07 BACK: what is wrong with the fix, or how it is meant
- R-07 LATER: why it is left
- R-07 NOTE: anything else about it
- R-09 OWNER: "the owner's exact words"
- ALL NOTE: for everybody
```

A finding marked **money** (money, permission, customer data) stands on **FOR REVIEW** after its fix until a REVIEWED line names that same commit. Another fix needs another line.

## From the lead

- ALL NOTE: fixer, first `pos-rider kit build` and `pos-rider kit check` on the lane's head, then the wide test set once (`packages apps/hub/test/{delivery,billing,alerts,audit,voids,print,db,customers,auth,ws,rider-relay,map}`, the client's delivery, desk, rider and customers folders), then every `12-*`, `12r-*`, `05-*` and `02-golden-*` browser file. The lead's machine ran out of memory: 05-desk-qa17, -qa5-desk, -qa5-hold, -qa6-screens, 12r-map and 12r-rider each failed once under load and are not judged; settle them on this machine first.
- ALL NOTE: then start `node tools/local/door-evenings.mjs 20000 1` in the background, two to four hours; every wrong evening is a finding marked money.
- ALL NOTE: the lead's browser regression is done, on `121e2957a`: BEFORE the M-2 fix and the later merges (the settle with door payments, money back). No 12r bug in it. 12r-rider and 12r-map are green in 3 of 3 quiet runs. Green too: 05-golden-day, 12-delivery-*, 12r-counter, smoke, 02-golden-service c to f, 20 05-desk files. Repeat the 12-, 12r- and golden-day files on the lane's head.
- ALL NOTE: 02-golden-service-a (at least one Chromium crash) and -b (`:307` "Hand over" timed out, `:269` no card) were red once under load and are NOT judged: run them first. g and h have not run.
- ALL NOTE: 05-desk-qa5-hold "goes offline" is red on `main` too (0 of 3), 05-desk-qa6-screens "loses its network" is as flaky there (5 of 9): the test hub's clock stands still. Not ours; do not change them on this lane. 05-desk-qa17 and -qa5-desk look like a slow machine only: judge them here.
- ALL NOTE: known on `main`, not ours, do not fix here: on a counter screen 1280 wide the board's "Ready to go" column is 20 px (the outer two take 360 + 900). It goes to the delivery lead.

<!-- kit: everything below is written by kit.sh sync -->

Kit at 2026-12-30 06:27, commit under test c4c51a935. open: A 0 (0 blocker, 0 major), B 0, C 0; 0 in all; 0 results; last message: KIT READY c4c51a935

### Open

None.

### Done

None.


### Last messages

- 2026-12-30 06:27 c4c51a935 FIXER, for QA: new page Paper on the board (localhost:7800/paper): every slip, bill, receipt, X and Z the hub prints, newest first. One printer, 80 mm, for all devices. kit check has 13 lines now. Evening 7 is played by Usman: Junaid and Waqas are NOT settled, for you; D1 and D2 of Owais are from the kit's own check.
- 2026-12-30 06:27 c4c51a935 KIT READY c4c51a935
- 2026-12-30 06:27 c4c51a935 LEAD: fixer, first `pos-rider kit build` and `pos-rider kit check` on the lane's head, then the wide test set once (`packages apps/hub/test/{delivery,billing,alerts,audit,voids,print,db,customers,auth,ws,rider-relay,map}`, the client's delivery, desk, rider and customers folders), then every `12-*`, `12r-*`, `05-*` and `02-golden-*` browser file. The lead's machine ran out of memory: 05-desk-qa17, -qa5-desk, -qa5-hold, -qa6-screens, 12r-map and 12r-rider each failed once under load and are not judged; settle them on this machine first.
- 2026-12-30 06:27 c4c51a935 LEAD: then start `node tools/local/door-evenings.mjs 20000 1` in the background, two to four hours; every wrong evening is a finding marked money.
- 2026-12-30 06:27 c4c51a935 LEAD: the lead's browser regression is done, on `121e2957a`: BEFORE the M-2 fix and the later merges (the settle with door payments, money back). No 12r bug in it. 12r-rider and 12r-map are green in 3 of 3 quiet runs. Green too: 05-golden-day, 12-delivery-*, 12r-counter, smoke, 02-golden-service c to f, 20 05-desk files. Repeat the 12-, 12r- and golden-day files on the lane's head.
- 2026-12-30 06:27 c4c51a935 LEAD: 02-golden-service-a (at least one Chromium crash) and -b (`:307` "Hand over" timed out, `:269` no card) were red once under load and are NOT judged: run them first. g and h have not run.
- 2026-12-30 06:27 c4c51a935 LEAD: 05-desk-qa5-hold "goes offline" is red on `main` too (0 of 3), 05-desk-qa6-screens "loses its network" is as flaky there (5 of 9): the test hub's clock stands still. Not ours; do not change them on this lane. 05-desk-qa17 and -qa5-desk look like a slow machine only: judge them here.
- 2026-12-30 06:27 c4c51a935 LEAD: known on `main`, not ours, do not fix here: on a counter screen 1280 wide the board's "Ready to go" column is 20 px (the outer two take 360 + 900). It goes to the delivery lead.
- 2026-12-30 06:27 c4c51a935 KIT READY c4c51a935

### Results

0 saved. The last ones:

None.

