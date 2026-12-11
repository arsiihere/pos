/// <reference types="node" />
import { existsSync } from 'node:fs';
import { buildInfo } from './kit';
import { DEVICES, deviceOrigin, OWNER, PEOPLE, PORTS, ROLE_NAME, readJson, SCENARIO_FILE, setupState, SLIPS } from './env';

// QA-only: the live QA sheet (this machine's LAN address and the scenario's bills) printed after a scenario starts.
type SheetBill = { label: string; kind: string; state: string; note?: string; invoices?: string[]; paid_minor?: number; open_cash_minor?: number | null; open_card_minor?: number | null };
const MODE: Record<string, string> = { cash: 'cash', card: 'Card · HBL', card_meezan: 'Card · Meezan', easypaisa: 'Easypaisa', jazzcash: 'JazzCash', raast: 'Bank / Raast' };
const modeNames = (s: string) => s.replace(/\b(card_meezan|card|easypaisa|jazzcash|raast)\b/g, (m) => MODE[m] ?? m);
const rs = (m: number | null | undefined) => (m == null ? '' : `Rs ${(m / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`);

/** the sheet's text; `host` = the address in its URLs (the LAN address for phones, localhost for the Chrome prompt) */
export function buildSheet(host?: string): string {
  const st = setupState();
  const ip = host ?? st.lan_ip;
  const out: string[] = [];
  const p = (s = '') => out.push(s);
  const scen = existsSync(SCENARIO_FILE) ? readJson<{ scenario: string; bills: SheetBill[]; card_settled?: unknown }>(SCENARIO_FILE) : null;

  p(`QA SHEET — QA Desi Restaurant (DEMO DATA, DEMO PINS ONLY)   scenario: ${scen?.scenario ?? '?'}`);
  p(`Reset / scenarios: qa-local/qa.sh fresh | ready | rush | lowlimit | dayclose    stop: qa-local/qa.sh stop`);
  p(`No reset: qa-local/qa.sh restart (stop + start the hub, same data)  ·  qa-local/qa.sh drawerlimit 20000 (back: drawerlimit 100000)`);
  p(`Build: ${buildInfo()}`);
  p(`Printers: Counter ${st.printer_host ?? st.lan_ip}:${PORTS.counterPrinter} · Kitchen ${st.printer_host ?? st.lan_ip}:${PORTS.kitchenPrinter} (fixed: a Wi-Fi change doesn't move them) · Kit tab "unreachable / back" makes a printer Not printed on purpose`);
  p(`Hub clock: qa-local/qa.sh clock HH:MM | +30m | +1h | show (forward only, restarts the hub, data kept; real time again on the next reset)`);
  p();
  p('DEVICES (open each URL once; it installs that pre-paired device in that origin, then opens the app)');
  for (const d of DEVICES) p(`  ${d.name.padEnd(15)} ${deviceOrigin(ip, d)}/qa/device   — ${d.note}`);
  p(`  ${'Customer display'.padEnd(15)} ${deviceOrigin(ip, DEVICES[0]!)}/staff/#/customer-display   — 2nd window of the Counter 1 origin`);
  p(`  ${'Owner app'.padEnd(15)} http://${ip}:${PORTS.cloud}/owner/   — ${OWNER.email} / ${OWNER.password}`);
  p(`  ${'Hub admin'.padEnd(15)} ${deviceOrigin(ip, DEVICES[1]!)}/admin   — on Counter 2 (listed), Arsalan or Nadia`);
  p(`  ${'Control'.padEnd(15)} http://localhost:${PORTS.control}/   — cut / restore one device's network (this laptop only)`);
  p(`  ${'Kit tab'.padEnd(15)} http://localhost:${PORTS.control}/kit   — kit buttons (health, slips, rush …), slips, questions to the kit operator`);
  p();
  p('PEOPLE (name — role — PIN)');
  p(`  ${OWNER.name.padEnd(8)} Owner        ${OWNER.pin}`);
  for (const x of PEOPLE) p(`  ${x.name.padEnd(8)} ${ROLE_NAME[x.role].padEnd(14)} ${x.pin}`);
  p();
  p(st.printers.usb != null ? 'PRINTER: bills you print now come out on the USB thermal printer (the scenario\'s seeded history went to text only)' : 'PRINTER: no USB thermal printer at set-up: bills go to text only');
  p(`SLIPS: ${SLIPS}/  (one .txt per printed slip: <time>-<n>-<type>-<bill>.txt)`);
  p(`  all slips in one file, oldest first: qa-local/dump-slips.sh  →  ${SLIPS.replace(/\/slips$/, '')}/slips-all.txt`);
  p('SETTINGS: tax by method: Cash 16% · Card · HBL 5% · Card · Meezan 5% · Easypaisa / JazzCash / Bank-Raast 5% (each wallet its own QR)');
  p('          card codes: 6 letters / digits · cash rounded to Rs 1 · service charge ON (5%, every bill; a manager removes it per bill)');
  p('          check card totals at day close ON · petty limit Rs 5,000 · advance cap Rs 5,000/person/day');
  p('          largest discount 20 % of the bill (max_discount_pct; the same cap on every path, own PIN or manager)');
  p('          Counter station is "Ready at once" (is_counter): Chai / Kashmiri Chai are done the moment they are sent');
  p('          drawer limit Rs 100,000 (mid-round, no reset: qa.sh drawerlimit 20000 — the hub has it within ~1 min; or the lowlimit scenario)');
  if (scen !== null && scen.bills.length > 0) {
    p();
    p('BILLS');
    for (const b of scen.bills) {
      const money = [b.invoices?.join(', ') ?? '', b.paid_minor ? `paid ${rs(b.paid_minor)}` : '', b.open_cash_minor != null && b.open_cash_minor > 0 ? `due cash ${rs(b.open_cash_minor)} / card ${rs(b.open_card_minor)}` : '']
        .filter((x) => x !== '')
        .join(' · ');
      p(`  ${b.label.padEnd(16)} ${b.kind.padEnd(9)} ${modeNames(b.state)}${b.note === undefined ? '' : ` — ${b.note}`}${money === '' ? '' : `   [${money}]`}`);
    }
    if (scen.card_settled !== undefined) p(`  card totals typed: ${JSON.stringify(scen.card_settled)}`);
  }
  return out.join('\n');
}
if (process.argv[1]?.endsWith('sheet.ts') === true) console.log(buildSheet(process.argv[2]));
