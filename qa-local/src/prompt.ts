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
- Waiters (Bilal, Owais) are the only people listed on Tablet 1 / Tablet 2. A cashier pays on Counter 1 / Counter 2.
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
writeFileSync(file, `\`\`\`\`\nQA SHEET:\n${READ_FIRST}\n${HOWTO}\n${buildSheet("localhost")}\n\`\`\`\`\n`);
console.log(file);
