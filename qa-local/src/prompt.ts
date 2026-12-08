/// <reference types="node" />
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { QA, readJson, SCENARIO_FILE } from "./env";
import { buildSheet } from "./sheet";

// QA-only: writes qa-local/QA-SHEET.md, the QA SHEET (how to use the kit + the live sheet on localhost URLs) for a
// Claude in Chrome QA agent. Only the sheet: the owner writes the round prompts (owner 2026-12-04). `qa.sh prompt`
// re-runs it.

const scenario = existsSync(SCENARIO_FILE) ? readJson<{ scenario: string }>(SCENARIO_FILE).scenario : "?";
const DAY =
  scenario === "fresh"
    ? "- The day is NOT started and nobody has a shift (scenario fresh): a manager starts the day, a cashier opens a shift with a float."
    : "- The day is OPEN (Arsalan). Sana's shift is open on Counter 1 (its drawer) with a Rs 5,000 float. Nobody else has a shift.";

const READ_FIRST = `READ FIRST, before you test or log anything: qa-local/DESK-KNOWN.md and qa-local/DINEIN-KNOWN.md. They list the
by-design rules and the known / post-pilot items. Anything in them is NOT a new finding: log it only if the app behaves
differently from what is written there.
`;

// QA12 could not run these (the prompt didn't describe them): plain steps, from docs/reviews/05-desk-qa11.md (fixed in
// 05 v1.0.68 / 03c v1.0.23). Each says what to do and what must happen.
const RETEST = `RE-TESTS FROM QA11 (QA12 could not run them). Do each one; log PASS / FAIL with the bill numbers.
R11-3  Done screen: a tap stops the jump.
  1. Have at least 2 open bills on the counter. Pay one by card (Card · HBL, code 48K291).
  2. The done screen shows and counts down to jump to the next bill. Tap the BILL AREA (the left side, not the right panel).
  3. Must: the jump stops and the done screen stays. Repeat with a typed key instead of a tap: it stops too.
R11-4 / R11-5  After-close "Not received" (Money trail + day report).
  1. Day 1: pay a bill by Easypaisa (reference TXDEMO11). Do NOT verify it: it stays "To verify".
  2. Close the day (it is carried). Then, on Imran's phone, mark that wallet payment "Not received" and TYPE A NOTE.
  3. Must (Money trail): the row reads "After close · <reason> · <your note>" (the note kept).
  4. Must (the day report on the phone): "Wallet not received (1) marked by Imran"; never "asked Sana, approved Imran".
R11-7  A PAID kitchen ticket's READY BY = the time it fired.
  1. Tablet: a table with a held line (e.g. Naan held), the rest sent. Ask for bill, pay it at the counter.
  2. Paying fires the held line: a kitchen ticket marked PAID prints.
  3. Must: that ticket's READY BY = the time on the ticket (when it fired), not a later time. Check it in the slips dump.
R11-8  Between days: no "Bills didn't load"; carried wallets say where they came from.
  1. Leave a wallet payment To verify, close the day, start the next day (same date).
  2. On Imran's phone open Manager tools. Must: no "Bills didn't load" (if it shows, Try again must clear it).
  3. Must: the carried wallet payment says "To verify · from DR-000n" (the DR number, since both days share a date).
R11-9  A check bill that prints late shows the current amount.
  1. A dine-in table with food. Ask the owner to PULL THE USB PRINTER'S CABLE (check bills print there).
  2. Print the check bill: it shows Not printed. Then add an item on the tablet (the bill changes).
  3. Ask the owner to plug the cable back in. The check bill prints late.
  4. Must: either the paper shows the CURRENT amount, or the desk AND the tablet tile say "Old amount — print again".
     Printing it again clears that. The tablet chip must never just say "Check bill printed" for an old amount.
`;

const HOWTO = `HOW TO USE (demo data only: every login, PIN, code and reference here is a demo value)
- Each port is its own device (its own browser origin). Open its /qa/device URL ONCE, in its own tab or window: it installs that
  device's pre-paired token, then opens the app. After that the plain /staff/ (or /kds/) URL on the same port works. If a tab
  ever shows a pairing screen, open its /qa/device URL again.
- Sign in: tap your name on the roster, type the 4-digit PIN, then Sign in. A listed device shows only its own people.
- Imran's phone: a separate window about 390×844. Approvals and To verify are answered there (never a PIN on the counter).
- Card approval codes: any demo 6 characters (48K291). Wallet references: demo (TXDEMO01, TXDEMO02…). Card methods:
  "Card · HBL", "Card · Meezan" (no card machines in the app).
${DAY}
- Bills you print go to the slips folder as text (and to a real thermal printer when one is plugged in at set-up). For the slips, ask the owner to
  run qa-local/dump-slips.sh (it writes every slip, oldest first, into qa-local/slips-all.txt) and paste that file.
- Waiters (Bilal, Owais) are listed on Tablet 1 / Tablet 2; Zain (Senior cashier: Give a discount Allowed, own PIN) is listed on Tablet 1 too, for the senior-role tablet test. A cashier pays on Counter 1 / Counter 2.
- The Pass: the Pass tablet (port 3311), Kashif (role Pass, PIN 9999) marks food Ready there; Imran and Arsalan can too.
- Card methods: "Card · HBL" and "Card · Meezan" (no card machines in the app). Service charge: ON for every bill (5 %); only a
  manager takes it off one bill.
- Hub stop / start, a reset or anything on disk: ask the owner. Reset = the owner runs qa-local/qa.sh ${scenario === "?" ? "rush" : scenario}
  (1–2 min, open tabs reconnect; sign in again). After a reset the bill numbers below are the same again.
- Drawer limit (cash to safe / petty tests): ask the owner to run qa-local/qa.sh drawerlimit 20000 — it changes ONLY the drawer
  limit on the running data (no reset, nothing else changed) and the hub has it within about a minute (drawerlimit 100000 puts
  it back). Cash to safe is always in the dock anyway.
- Restart without losing anything (e.g. after a power cut): ask the owner to run qa-local/qa.sh restart. It restarts everything
  the kit runs (hub, device forwarder, slip printers), same data; open tabs reconnect. The owner can paste qa-local/qa.sh health:
  hub, forwarder, printers, LAN address and the hub's clock against the laptop's.
- Printer unplugged / back: ask the owner to run qa-local/qa.sh printer off, then qa-local/qa.sh printer on (no reset). While off,
  bills and kitchen tickets must show "Not printed"; after on, they print. A bill's text copy is "printed" ONLY when the printer
  acknowledged it (-USB.txt; -USB-printed-late.txt when it printed after coming back); otherwise -USB-not-printed.txt.
  A kitchen ticket (or counter slip) the hub could not print gets a -not-printed.txt file at once; when it prints after
  "on", that file becomes -printed-late.txt with the paper's text.
- The control page cuts or restores ONE device's network (offline tests, no DevTools needed).
- Amounts below are the dues as seeded: cash = round(base × 1.16), card / wallet = round(base × 1.05).
`;

const file = join(QA, "QA-SHEET.md");
writeFileSync(file, `\`\`\`\`\nQA SHEET:\n${READ_FIRST}\n${HOWTO}\n${RETEST}\n${buildSheet("localhost")}\n\`\`\`\`\n`);
console.log(file);
