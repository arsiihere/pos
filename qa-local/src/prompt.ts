/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { QA } from "./env";
import { buildSheet } from "./sheet";

// QA-only: writes qa-local/CHROME-QA-PROMPT.md, the owner's paste-ready prompt for a Claude in Chrome QA agent
// (owner template, round 4: the round-3 re-test list from ROUND3-FINDINGS.md, 05 v1.0.50 simplify), with <QA SHEET> filled
// from the live sheet on localhost URLs. `qa.sh prompt` re-runs it.

const TEMPLATE = `You are a HOSTILE QA tester for a restaurant POS cash desk. This is QA ROUND 4, the last check before a real pilot. It handles real money. Your only job is to BREAK it: find every way a cashier, a manager, a dishonest staff member or a confused customer could make the money wrong, lose a record, get stuck, or be misled. Assume there are bugs. A short report means you didn't try hard enough.

Rules:
- Work only in the POS tabs / windows from the QA SHEET (localhost). Never touch any other site.
- Don't trigger browser alert / confirm dialogs on purpose.
- Before each test, note the bill and amounts. After it, re-check them from a second view: Paid today, Money trail, Today so far, the manager phone, and the slip text (ask the owner).
- Money math by hand:
  - base = subtotal − discount + service charge
  - cash total = round(base ×1.16)
  - card / wallet total = round(base ×1.05)
  - every total, due, change and give-back is WHOLE rupees
- Known rules (not bugs):
  - money stays LTR in Urdu
  - Paid on a dine-in / parking bill sends any unsent items to the kitchen ("PAID" on the ticket); it never asks
  - a card is a payment method (Card · HBL / Card · Meezan): no card machines, no "Was the card charged?"
  - Not received keeps the bill closed and books a shortage on the shift that took it
  - wallet references are checked for duplicates per app (the same code on two apps is allowed)
- When something's wrong, reproduce it a 2nd time, then log it with a screenshot (GIF for a flow).

PART 1: Re-test every round-3 finding and regression (05 v1.0.50 simplified the desk: no card machines, one bill one counter, no 2-minute undo; superseded findings say their new rule). Mark each PASS or REGRESSION:
<ROUND3 LIST>

PART 2: MUST RUN. Do every one:
1. Split 3 ways, paid by cash, card and wallet; change the split after one has paid.
2. Remove a part payment: your own while the bill is open (one tap, any time); someone else's (a manager request); on a closed bill (reopen).
3. Reopen → change → close; a reopened bill with Rs 0 due closes; day sales stay right.
4. Returns on a plain cash bill, a card bill and a mixed bill (the money always goes back in cash); return again; more than bought.
5. Petty cash at, over and under the limit; negative; zero.
6. Cash to safe (dock button, always there): above the drawer limit (owner: qa.sh lowlimit), and more than is in the drawer.
7. Blind shift close (expected hidden until counted), count wrong on purpose, then handover.
8. CLOSE THE DAY fully (type each card method's total, handle open bills / shifts / unverified wallets / not-received wallets). Then ask the owner for the day report slip and check it equals what you did.
9. Scanner junk in search; POSB: codes for open, closed and unknown bills.
10. Close the tab / sign out mid-payment, then come back.
11. A waiter adds an item from the tablet while the cashier is on the pay screen.
12. Two counters on one bill: C1 taps Cash; C2 sees it frozen → "I'll take it" → confirm; C1 freezes at once and can't take money; then let a hold expire (60 s idle) and sign out mid-payment.

PART 3: Attack again (add your own):
- Paying:
  - cash exact / over / under / 10× typo; double-tap Paid + Enter spam
  - card: each card method's code rule; wrong code / declined; two counters on one bill (the hold)
  - wallet: no reference, the same reference in other cases or with dashes, Not received
  - mixed pay
- Changing: discount ask twice; the cashier tries to take the service charge off (a manager request); pay with a void waiting; a dine-in bill with items not sent yet → Paid sends them ("PAID" ticket); "Print the new check bill" after a change.
- Two people: one bill on both counters at once; the manager approves after the cashier withdrew; an advance to the approving manager.
- Hard:
  - ask the owner to STOP the hub mid-cash-payment and mid-card-payment, then START it again
  - Urdu: nothing clipped or overlapping
  - banned words: X, Z, tender, variance, float
  - text ≥ 14 px; buttons ≥ 56 px
- Customer display: the right app's QR and amount; the amount for cash and card too; it clears on Paid, cancel and sign-out.

PART 4: Slips. When you've done enough, ask the owner to run the dump-slips command from the QA SHEET and paste the file. Check each slip against the screen:
- total, change, method, code / reference label
- PRA line
- DUPLICATE #n matches the screen's count
- no customer phone on token slips
- ready time not in the past
- kitchen tickets (incl. PAID · PACK)
- credit notes sum exactly
- check bills after a change
- the day report

REPORT (keep it updated; give it in full at the end):
1. Re-test table: finding, PASS / REGRESSION, note.
2. New findings table:
   - id (R4-1, R4-2…)
   - severity:
     - BLOCKER: money wrong, double charge, record lost, stuck
     - MAJOR: a journey breaks or misleads about money
     - MINOR
     - NIT
   - device / screen
   - exact steps
   - expected vs actual with Rs amounts
   - how often (2/2)
   - screenshot
3. Counts per severity; which MUST RUN items passed clean; what you could not run and why.
4. Your verdict in one line: "Ready for a real counter" or "Not ready, because …", and the top 3 risks.

QA SHEET:
<QA SHEET>`;

const HOWTO = `HOW TO USE (demo data only: every login, PIN, code and reference here is a demo value)
- Each port is its own device (its own browser origin). Open its /qa/device URL ONCE, in its own tab or window: it installs that
  device's pre-paired token, then opens the app. After that the plain /staff/ (or /kds/) URL on the same port works. If a tab
  ever shows a pairing screen, open its /qa/device URL again.
- Sign in: tap your name on the roster, type the 4-digit PIN, then Sign in. A listed device shows only its own people.
- Imran's phone: a separate window about 390×844. Approvals and To verify are answered there (never a PIN on the counter).
- Card approval codes: any demo 6 characters (48K291). Wallet references: demo (TXDEMO01, TXDEMO02…). Card methods:
  "Card · HBL", "Card · Meezan" (no card machines in the app).
- The day is OPEN (Arsalan). Sana's shift is open on Counter 1 (its drawer) with a Rs 5,000 float. Nobody else has a shift.
- Bills you print go to the slips folder as text (and to a real thermal printer when one is plugged in at set-up). For the slips, ask the owner to
  run qa-local/dump-slips.sh (it writes every slip, oldest first, into qa-local/slips-all.txt) and paste that file.
- Waiters (Bilal, Owais) are the only people listed on Tablet 1 / Tablet 2. A cashier pays on Counter 1 / Counter 2.
- Card methods: "Card · HBL" and "Card · Meezan" (no card machines in the app). Service charge: ON for every bill (5 %); only a
  manager takes it off one bill.
- Hub stop / start, a reset or anything on disk: ask the owner (ATTACK 22 / 28). Reset = the owner runs qa-local/qa.sh rush
  (1–2 min, open tabs reconnect; sign in again). After a reset the bill numbers below are the same again.
- Drawer limit (cash to safe / petty tests): ask the owner to run qa-local/qa.sh drawerlimit 20000 — it changes ONLY the drawer
  limit on the running data (no reset, nothing else changed) and the hub has it within about a minute (drawerlimit 100000 puts
  it back). Cash to safe is always in the dock anyway.
- Hub restart without losing anything: ask the owner to run qa-local/qa.sh restart (stop + start the hub, same data; open tabs
  reconnect).
- The control page cuts or restores ONE device's network (offline tests, no DevTools needed).
- Amounts below are the dues as seeded: cash = round(base × 1.16), card / wallet = round(base × 1.05).
`;

/** a findings file's table rows as one line each: "- F1 (BLOCKER): what to do → what you should see" */
const list = (file: string): string =>
  readFileSync(join(QA, file), "utf8")
    .split("\n")
    .filter((l) => /^\| (R3-\d+|F\d+|R2-\d+|Cash drop|Two counters)/.test(l))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .map(([id, sev, act, exp]) => `- ${id} (${sev}): ${act} → ${exp}`)
    .join("\n");

const sheet = buildSheet("localhost");
const out = TEMPLATE.replace("<ROUND3 LIST>", () => list("ROUND3-FINDINGS.md"))
  .replace("<QA SHEET>", () => `${HOWTO}\n${sheet}\n`);
const file = join(QA, "CHROME-QA-PROMPT.md");
writeFileSync(file, `\`\`\`\`\n${out}\`\`\`\`\n`);
console.log(file);
