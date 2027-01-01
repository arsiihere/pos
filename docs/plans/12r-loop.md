# 12r: how QA and the fixer work

Every session on the rider app's QA reads this first. Machine: `docs/runbooks/qa-rider-server.md`. State: the State line of `docs/plans/12r-status.md`. Findings: `docs/plans/12r-findings.md`. The method is that of `08e-loop.md`; where the two differ, this file counts here.

**Owner, 2026-12-30:** QA of the whole app first, then `main`. Nothing goes to `main` before QA is clean, and a merge is not an install. **Order into `main` (owner, 2026-12-30 19:44, final):** inventory 8C and 9, then the rider app; `main` comes into this lane already now, by `rider/main-in`, and once more after 8C and 9 (12r-status.md, "ORDER, FINAL").

## 1. Who does what

| | Where | Does | Never |
|---|---|---|---|
| **Lead** | the cloud chat; it **cannot open the server** | specs, answers in `12r-findings.md`, reads every fix of money, permission or customer data, the APK's release, the one PR to `main` | product code on the lane while QA runs |
| **FIXER RIDER** | the server, `~/pos`, lane `lane-05/rider-app` | the kit, class A and C bugs, the heavy runs, sync and push | merges to `main`, opens a PR, starts CI (one exception: `apk/rider`, §4) |
| **QA RIDER** | the server, `~/qa-rider`, the real Chrome there | tests the screens and the emulator, writes findings, asks the owner class B | code, git, a push |
| **Owner** | his phone | decisions about money and policy; at the end the real phones (§6) | carries messages, types "continue" |

**Everything between the server and the lead goes through the lane on GitHub.** The repo is public: no server address, key or password in it, also not in a finding.

**One writer of code.** `READY FOR QA` in the State line gives the lane to the fixer, `READY FOR MERGE` gives it back. In between the lead pushes only specs, plans and his lines in `12r-findings.md`.

## 2. The signals

| Signal | Who | Where | Means |
|---|---|---|---|
| `READY FOR QA` | lead | State line | the lane is whole; the fixer starts |
| `KIT READY <commit>` | fixer | the board's Messages | QA starts |
| `RESTART READY <commit>` | fixer | Messages | fixes are under test: QA first tests what is **FIXED** |
| `QA CLEAN <commit>` | QA | Messages, one push to the owner | §5 is met |
| `READY FOR MERGE <commit>` | fixer | State line | the lead reviews and merges |

Each session looks by itself: fixer and QA at the board every 3 minutes, the fixer at the lane every 15 minutes, the lead at the lane on its own schedule.

## 3. A finding

Kinds. **A:** the spec or an approved picture says X, the screen does Y → fixer. **B:** the owner decides → QA asks him, writes his exact words. **C:** the kit → fixer, in the kit only. Severity: **blocker** = money or food lost, a phone or person that may do what it must not, a customer's details where they do not belong; **major** = a wrong or stuck screen in a normal shift; **minor** = the rest.

```
OPEN ── fix pushed ──▶ FIXED ── QA sees it right ──▶ CLOSED
  ▲                      │ └─ QA sees it wrong ──▶ REOPENED, the second time FOR THE LEAD
  │                      │
  └─ BACK ── FOR REVIEW ◀┘ money, permission or customer data: FIXED only after the lead's REVIEWED <commit>
LATER: the lead leaves it.   ANSWERED: a B, in the owner's words.
```

- The kit keeps these rules itself: no FIXED without a commit, no CLOSED before FIXED, no way past FOR REVIEW but the lead's line for **that** commit.
- **When in doubt, it is money.** If QA put "no", the fixer sets it: `pos-rider kit set R-07 MONEY`; nobody can take it back.
- While a finding waits for the lead, QA and the fixer go on with everything else.
- The lead's lines (`R-07 REVIEWED abc1234: …`) stand in `12r-findings.md`, which says how.

## 4. The fixer's round

1. `git fetch`; merge `origin/lane-05/rider-app` if it moved. `pos-rider kit sync ~/pos/docs/plans/12r-findings.md`: the lead's answers go into the board, the board into the file.
2. Failing test first, then the fix; 3 to 5 bugs a round, blockers alone and at once.
3. `pnpm -w typecheck && pnpm -w lint`, the related tests, the browser files of the changed screens. **One heavy command at a time** (`flock /tmp/pos-gate.lock`).
4. Commit with `[skip ci]`, sync again, push to `lane-05/rider-app`.
5. `pos-rider kit build <commit>`, `pos-rider kit check`, then `set … FIXED`, `RESTART READY`, sync and push the file.
6. Changed `apps/rider` or the rider's screens? `c=$(git commit-tree HEAD^{tree} -p HEAD -m "build(12r): APK") && git push --force-with-lease origin $c:refs/heads/apk/rider` builds an APK (GitHub starts nothing for a commit whose message says "skip ci", so this one has a message of its own; only this branch may be forced, it holds nothing but builds) (`rider.yml`, the only run a session may start), then `pos-rider emulator apk`.

**Heavy runs belong on this machine,** while QA is waiting or asks for them: `node tools/local/door-evenings.mjs 20000 1` (20,000 random evenings on the real commands), the hub's delivery and billing tests, the `12r-` browser files. A wrong seed is a blocker marked money, with the seed and its story.

## 5. What QA tests, in this order

| Part | What | Where |
|---|---|---|
| A – B | rider phones, who may what; **the delivery of today, unchanged** | Chrome |
| C – H | his own marks, no signal, the bag, delivered after all, two riders and one phone, traces | Chrome |
| I – K | payments at the door, Check later, all ten rows of §3.7a, manager's card, To verify, slips, X / Z | Chrome |
| L – M | archive a customer; where is he, where did he go | Chrome |
| N | one busy evening, 5 riders, 40 orders, the hub off in the middle, day close | Chrome |
| O | the app itself: killed, restarted, no Wi-Fi, updates | emulator |
| P | the list for the owner's real phones | §6 |

A part is done when its findings are written; QA does not wait for the fixes to go on. A **blocker** in A to C stops the parts after it.

**QA CLEAN** = every A of blocker or major is CLOSED, the minor ones CLOSED or LATER, every B ANSWERED, and one last **full** round on one commit, A to O, with no new blocker or major, `ledger` right at its end. Then the lead reviews, tells the owner in one line, and the full CI runs once, on the PR to `main`.

**What only the server can prove:** nothing here proves a real phone. The browser's rider screens run on a stand-in: same screens, same hub, not the app's own queue, Wi-Fi or alarms. The emulator runs the real app but has no real battery, radio, brand cleaner or GPS.

## 6. The owner's real phones (after QA CLEAN, before the restaurant)

One Android 14 or newer, one cheap brand; both on the same Wi-Fi as a test hub. The lead gives him the steps one at a time; results go into `12r-status.md`.

| | Test | Right when |
|---|---|---|
| M1 | locked in the pocket, a trip is sent | it rings and says "Trip saved" within 15 s |
| M2 | mobile data on, staff Wi-Fi without internet | the hub is still reached |
| M3 | app killed on the road | trip and taps still there |
| M4 | camera open, app killed | the picture is kept |
| M5 | 5 hours out, back, PIN | right times on the board |
| M6 | one phone, two riders | no tap under the wrong name |
| M7 | an update | offered only after the trip; installs |
| M8 | a real ride with data on | the board follows within 30 s |
| M9 | the same in flight mode | the whole road after he is back, stops within 1 minute of a stopwatch |
| M10 | GPS off, Battery Saver, phone restarted, brand cleaner, each half way | honest gaps, taps still sent |
| M11 | 1 hour of trip | battery used, written down for both |
| M12 | restaurant internet cut during a trip | works as without internet |

M8 to M12 need "Riders work over mobile data": it stays **off** until the owner has agreed to foundation v1.24.
