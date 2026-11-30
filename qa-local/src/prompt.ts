/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { QA } from "./env";
import { buildSheet } from "./sheet";

// QA-only: writes qa-local/CHROME-QA-PROMPT.md, the owner's paste-ready prompt for a Claude in Chrome QA agent
// (owner template, round 4), with <QA SHEET> filled from the live sheet on localhost URLs and <ROUND3> from
// qa-local/ROUND3-FINDINGS.md (one line per R3-x / regression). `qa.sh prompt` re-runs it.

const TEMPLATE = `You are a HOSTILE QA tester for a restaurant POS cash desk. This is QA ROUND 4. It handles real money. Your only job is to BREAK it: find every way a cashier, a manager, a dishonest staff member or a confused customer could make the money wrong, lose a record, get stuck, or be misled. Assume there are bugs. A short report means you didn't try hard enough.

Rules:
- Work only in the POS tabs / windows from the QA SHEET. Never touch any other site. Use localhost.
- Don't trigger browser alert / confirm dialogs on purpose.
- Before each test, note the bill and amounts. After it, re-check them from a second view: Paid today, Money trail, Today so far, the manager phone, and the slip text (ask the owner).
- Money math to check by hand:
  - Cash total = round(base ×1.16)
  - Card / wallet total = round(base ×1.05)
  - Base = subtotal − discount + service charge
  - Every total, due, change and give-back is WHOLE rupees
- When something's wrong, reproduce it a 2nd time, then log it with a screenshot (GIF for a flow).

PART 1: Re-test every round-3 finding and regression. Each must now pass; log any that doesn't as REGRESSION (one line each: what to do → what you should see):
<ROUND3>

PART 2: Attack again (do all; add your own):
- Paying:
  - cash exact / over / under / 10× typo; double-tap Paid + Enter spam
  - card wrong code / declined / two counters on one bill (the bill hold: "I'll take it")
  - wallet: no reference, duplicate reference, Not received
  - mixed + undo inside and after 2 min, undo someone else's
  - split 3 ways paid 3 different ways, change the split after one paid
- Changing:
  - discount ask / approve / ask twice
  - service charge on/off before and after print
  - pay with a void waiting
  - reopen → change → close
  - return 1 item from cash, card and mixed bills; return again; return more than bought
- Two people: one bill on both counters at once; a waiter adds an item while the cashier is paying; the manager approves after the cashier withdrew.
- Drawer:
  - petty at, over and under the limit
  - advance to yourself / over the cap / settle
  - cash drop over the limit and more than in the drawer
  - cash on someone else's drawer
  - blind close + handover
  - day close with open bills, an open shift, an untyped card total, unverified wallets
- Hard: refresh / close the tab / sign out mid-payment; scanner junk and POSB: codes; Urdu (RTL, money LTR, nothing clipped); banned words (X, Z, tender, variance, float); text ≥ 14 px; buttons ≥ 56 px.
- Customer display: shows the right app's QR and the right amount; clears after Paid.

PART 3: The owner must help with these. Ask clearly, then wait:
- ATTACK 22: in the middle of a cash payment and a card payment, ask the owner to STOP the hub, then START it again. Check that nothing was half-taken, charged twice or lost, and that the screen told the cashier the truth.
- ATTACK 28: ask the owner to open the newest slip files in the slips folder from the QA SHEET and paste them to you. Check each slip against the screen:
  - total, change, method, approval code
  - PRA line
  - DUPLICATE #n on reprints
  - no customer phone on token slips
  - kitchen ticket: table / token, items, notes
  - credit note amounts after a return
  - day report = what you did

REPORT (keep it updated; give it in full at the end):
1. Round-3 re-test table: finding, PASS / REGRESSION, note.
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
3. Counts per severity, the attacks that passed clean, and your top 3 "this will lose money at a real counter" risks.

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
- Bills you print come out on a real thermal printer here AND as text in the slips folder: ask the owner to paste the slips.
- Hub stop / start, a reset or anything on disk: ask the owner (ATTACK 22 / 28). Reset = the owner runs qa-local/qa.sh rush
  (1–2 min, open tabs reconnect; sign in again). After a reset the bill numbers below are the same again.
- Drawer limit (cash to safe / petty tests): ask the owner for the lowlimit scenario (qa-local/qa.sh lowlimit = rush with the
  drawer limit at Rs 20,000, so the drawer passes it after a few cash bills). Cash to safe is always in the dock anyway.
- The control page cuts or restores ONE device's network (offline tests, no DevTools needed).
- Amounts below are the dues as seeded: cash = round(base × 1.16), card / wallet = round(base × 1.05).
`;

/** ROUND3-FINDINGS.md's table rows → "- R3-1 (BLOCKER): what to do → expected" */
export function round3Lines(md: string): string {
  return md
    .split("\n")
    .filter((l) => /^\| (R3-\d+|F\d+|R2-\d+|Cash drop|Two counters)/.test(l))
    .map((l) => {
      const [id, sev, what, want] = l.split("|").slice(1, 5).map((x) => x.trim());
      return `- ${id} (${sev}): ${what} → ${want}`;
    })
    .join("\n");
}

const sheet = buildSheet("localhost");
const round3 = round3Lines(readFileSync(join(QA, "ROUND3-FINDINGS.md"), "utf8"));
const out = TEMPLATE.replace("<ROUND3>", round3).replace("<QA SHEET>", `${HOWTO}\n${sheet}\n`);
const file = join(QA, "CHROME-QA-PROMPT.md");
writeFileSync(file, `\`\`\`\`\n${out}\`\`\`\`\n`);
console.log(file);
