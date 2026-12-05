/// <reference types="node" />
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { hubNowMs, KIT, PORTS, PRINTERS_OFF_FILE, SLIPS, setupState, sleep } from './env';
import { renderText, type Doc } from '../../packages/domain/src/print-render';
import { hubSqlite } from './hubdb';
import { NOT_PRINTED_WHEN } from '../../apps/hub/src/print/not-printed';

// QA-only slip printers: two fake ESC/POS LAN printers (Counter 9301, Kitchen 9302) the hub prints to like real ones
// (they answer DLE EOT status "online"). Each job's bytes are decoded to the text on the paper and written to
// qa-local/slips/<HHMMSS>-<n>-<type>-<bill>.txt; type and bill come from the job's own print_jobs row (read-only).
// `qa.sh printer off | on` (QA9 kit fix): a fake printer named in qa-local/.state/printers-off stops listening (the hub's
// connect is refused, like a LAN printer switched off) until it is named no more. This process can be restarted at any
// time (`qa.sh restart`): it carries on from the slips folder (numbering, the jobs already written), never rewrites one.
// Blank kit (`qa.sh blank`): nothing is registered in the hub by the kit; the tester adds the printers in hub admin. A
// fake printer's id is then the hub printer whose LAN address ends in its port (read-only, every second), a station's
// name comes from the hub's applied config (else `station`), and a USB printer the tester adds gets its text copies.

const BLANK = KIT === 'blank';
const st = BLANK ? null : setupState();

/** blank kit: the active hub printer at this LAN port (the latest saved), or the active USB printer (port null) */
function hubPrinterAt(port: number | null): string | null {
  try {
    const db = hubSqlite();
    try {
      const row = (
        port === null
          ? db.prepare(`SELECT printer_id FROM printers WHERE archived_at IS NULL AND connection = 'usb' ORDER BY updated_at DESC LIMIT 1`).get()
          : db.prepare(`SELECT printer_id FROM printers WHERE archived_at IS NULL AND connection = 'lan' AND address LIKE ? ORDER BY updated_at DESC LIMIT 1`).get(`%:${port}`)
      ) as { printer_id: string } | undefined;
      return row?.printer_id ?? null;
    } finally {
      db.close();
    }
  } catch {
    return null; // not provisioned yet: no hub data
  }
}
/** blank kit: a station's name from the hub's applied branch config */
function hubStationName(station_id: string | null): string {
  if (station_id === null) return 'station';
  try {
    const db = hubSqlite();
    try {
      const row = db.prepare(`SELECT s.body FROM branch_config c JOIN config_snapshots s ON s.snapshot_hash = c.snapshot_hash`).get() as { body: string } | undefined;
      const stations = row === undefined ? [] : ((JSON.parse(row.body) as { stations?: Array<{ station_id: string; name: string }> }).stations ?? []);
      return stations.find((x) => x.station_id === station_id)?.name ?? 'station';
    } finally {
      db.close();
    }
  } catch {
    return 'station';
  }
}
mkdirSync(SLIPS, { recursive: true });
const ONLINE = 0x12;
/** carries on the numbering after a restart of this process (one file per slip in the folder) */
let count = readdirSync(SLIPS).filter((f) => f.endsWith('.txt')).length;

/** the fake printers QA switched off (`qa.sh printer off`): `counter`, `kitchen` */
function offNow(): Set<string> {
  try {
    return new Set(readFileSync(PRINTERS_OFF_FILE, 'utf8').split(/\s+/).filter((x) => x !== ''));
  } catch {
    return new Set();
  }
}

/** ESC/POS (the hub's escpos.ts command set) → text lines; QR payloads and drawer kicks shown in brackets */
function decode(buf: Buffer): string {
  const out: string[] = [];
  let line = '';
  let i = 0;
  const flush = () => {
    out.push(line);
    line = '';
  };
  while (i < buf.length) {
    const b = buf[i]!;
    if (b === 0x1b) {
      const c = buf[i + 1];
      if (c === 0x40) i += 2;
      else if (c === 0x70) {
        if (line !== '') flush();
        out.push('[cash drawer kick]');
        i += 5;
      } else i += 3; // ESC t / R / 3 / a / E n
    } else if (b === 0x1d) {
      const c = buf[i + 1];
      if (c === 0x56) i += 4; // cut
      else if (c === 0x28 && buf[i + 2] === 0x6b) {
        const len = buf[i + 3]! + buf[i + 4]! * 256;
        if (buf[i + 5] === 0x31 && buf[i + 6] === 0x50) {
          if (line !== '') flush();
          out.push(`[QR: ${buf.subarray(i + 8, i + 5 + len).toString('utf8')}]`);
        }
        i += 5 + len;
      } else i += 3; // GS ! n, GS B n
    } else if (b === 0x1c) i += buf[i + 1] === 0x70 ? 4 : 2;
    else if (b === 0x10) i += 3;
    else if (b === 0x0a) {
      flush();
      i += 1;
    } else {
      line += b < 0x80 ? String.fromCharCode(b) : '?';
      i += 1;
    }
  }
  if (line !== '') flush();
  return out.join('\n').replace(/\n+$/, '') + '\n';
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9+]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'na';
/** R10-14: `<type>-<table / token / plate / bill no.>`; no order part → just the type (never "-na"), and a part the
 *  type already holds (a day report's DR-0001) is not repeated */
const slipName = (type: string, bill: string): string => {
  const t = safe(type);
  const b = bill.trim() === '' ? '' : safe(bill);
  return b === '' || t.endsWith(`-${b}`) ? t : `${t}-${b}`;
};

type JobRow = { job_id: string; kind: string; payload: string; station_id: string | null; token: number | null; car_number: string | null; table_key?: string | null };
/** a job's slip type (Receipt, kitchen-ticket-Tandoor) and its order (token-11, LEA 4471) for the file name */
function jobName(row: JobRow): { type: string; bill: string } {
  const label = (JSON.parse(row.payload) as { kind_label?: string }).kind_label;
  const station = st === null ? hubStationName(row.station_id) : Object.entries(st.stations).find(([, id]) => id === row.station_id)?.[0];
  const type = row.kind === 'document' ? (label ?? 'document') : `${row.kind}-ticket${station === undefined ? '' : `-${station}`}`;
  const bill = row.token !== null ? `token-${row.token}` : row.car_number !== null ? row.car_number : row.table_key?.startsWith('dine_in:') === true ? 'table' : '';
  return { type, bill };
}
const hhmmssNow = (): string => {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map((x) => String(x).padStart(2, '0')).join('');
};

/**
 * QA9 kit fix (03c v1.0.21 PQ9-1, R9-17): a job for a fake LAN printer that the hub counts as NOT PRINTED (its own rule,
 * `NOT_PRINTED_WHEN`: unacked, uncancelled, and its send failed / its printer's last send failed / a printer problem is
 * open) gets a `-not-printed.txt` slip at once, so a switched-off printer (`qa.sh printer off`) leaves a trace like the
 * screens' "Not printed". A kitchen job's text is built only when it is sent, so this slip says what is waiting; when
 * the printer takes the job later (`qa.sh printer on`) the same file is renamed `-printed-late.txt` and gets the paper's
 * text (same time and number: the order stays). Kept in slips/.lan-state.json (a reset clears the folder with it).
 */
type LanMark = { file: string; state: 'not-printed' | 'late' };
const LAN_STATE = join(SLIPS, '.lan-state.json');
let lanMarks: Record<string, LanMark> = {};
try {
  if (existsSync(LAN_STATE)) lanMarks = JSON.parse(readFileSync(LAN_STATE, 'utf8')) as Record<string, LanMark>;
} catch {
  lanMarks = {};
}
const keepLan = () => writeFileSync(LAN_STATE, JSON.stringify(lanMarks));
async function lanNotPrinted(name: string, idNow: () => string | null): Promise<void> {
  for (;;) {
    const printer_id = idNow();
    if (printer_id === null) {
      await sleep(1_000); // blank kit: not added in hub admin yet
      continue;
    }
    try {
      const db = hubSqlite();
      try {
        const rows = db
          .prepare(
            `SELECT j.job_id, j.kind, j.payload, j.station_id, j.attempts, j.last_error, o.token, o.car_number, o.table_key
               FROM print_jobs j
               LEFT JOIN orders o ON o.order_id = j.order_id
               LEFT JOIN station_outputs so ON so.station_id = j.station_id
               LEFT JOIN printer_runtime pr ON pr.printer_id = COALESCE(j.sent_printer_id, j.printer_id, so.printer_id)
              WHERE COALESCE(j.sent_printer_id, j.printer_id, so.printer_id) = @p
                AND j.acked_at IS NULL AND j.cancelled_at IS NULL AND ${NOT_PRINTED_WHEN('j', 'pr')}
              ORDER BY j.rowid`,
          )
          .all({ p: printer_id }) as Array<JobRow & { attempts: number; last_error: string | null }>;
        let changed = false;
        for (const r of rows) {
          if (lanMarks[r.job_id] !== undefined) continue;
          const { type, bill: fromOrder } = jobName(r);
          // a bill / slip: its own identifier line and number from the text it will print (TABLE 7 QAS000021)
          const doc = (JSON.parse(r.payload) as { doc?: Doc }).doc;
          const bill = (doc === undefined ? '' : billFromText(renderText(doc, doc.width_cols ?? 48))) || fromOrder;
          count += 1;
          const file = `${hhmmssNow()}-${String(count).padStart(3, '0')}-${slipName(type, bill)}-not-printed.txt`;
          const why = r.last_error ?? 'the printer has a problem';
          writeFileSync(
            join(SLIPS, file),
            `NOT PRINTED on the ${name} printer (${why}; ${r.attempts} tries)\n${type} ${bill}\nThe hub keeps it waiting; it prints when the printer is back (this file is then renamed -printed-late).\n`,
          );
          lanMarks[r.job_id] = { file, state: 'not-printed' };
          changed = true;
          console.log(`${name}: ${file}`);
        }
        if (changed) keepLan();
      } finally {
        db.close();
      }
    } catch (e) {
      console.warn(`${name} not-printed: ${(e as Error).message}`);
    }
    await sleep(1_000);
  }
}

let lastRow: Record<string, number> = {};
/** after a restart of this process: start after the last job this printer already acknowledged (it was written then) */
function initLastRow(printer_id: string): void {
  try {
    const db = hubSqlite();
    try {
      const r = db.prepare('SELECT MAX(rowid) AS rid FROM print_jobs WHERE sent_printer_id = ? AND acked_at IS NOT NULL').get(printer_id) as { rid: number | null } | undefined;
      lastRow = { ...lastRow, [printer_id]: r?.rid ?? 0 };
    } finally {
      db.close();
    }
  } catch {
    // no hub data yet: from the first job
  }
}
/** the next job the hub sent to this printer (FIFO per printer) */
async function nextJob(printer_id: string): Promise<{ job_id: string; type: string; bill: string } | null> {
  for (let t = 0; t < 10; t += 1) {
    try {
      const db = hubSqlite();
      try {
        const row = db
          .prepare(
            `SELECT j.rowid AS rid, j.job_id, j.kind, j.payload, j.order_id, j.station_id, o.table_key, o.token, o.car_number
               FROM print_jobs j LEFT JOIN orders o ON o.order_id = j.order_id
              WHERE j.sent_printer_id = ? AND j.sent_at IS NOT NULL AND j.rowid > ? ORDER BY j.sent_at, j.rowid LIMIT 1`,
          )
          .get(printer_id, lastRow[printer_id] ?? 0) as (JobRow & { rid: number }) | undefined;
        if (row !== undefined) {
          lastRow = { ...lastRow, [printer_id]: row.rid };
          return { job_id: row.job_id, ...jobName(row) };
        }
      } finally {
        db.close();
      }
    } catch {
      // the orders table name differs or the db is busy: name from the text instead
      return null;
    }
    await sleep(200);
  }
  return null;
}

/** the slip's own identifier line (TABLE 4 + 5, TOKEN 12, LEA 4471) and its bill number, if printed */
function billFromText(text: string): string {
  // the identifier is in the slip's header (a day report's "Token 10 carried over" further down is not one)
  const header = text.split('\n').slice(0, 10).join('\n');
  const id = /^\s*((?:TABLE|TOKEN|Token|CAR)\s+[A-Za-z0-9#+ ]+?|(?:PARKING\s+)?[A-Z]{3} \d{2,4})(?=\s{2,}|\s*$)/m.exec(header)?.[1]?.trim() ?? '';
  // R10-14: any invoice prefix (the desk kit's QA…, a blank-kit tenant's own, e.g. QBS000004)
  const no = /\b(?:Bill|Credit note|Invoice)\s+([A-Z]{1,5}\d{3,})\b/.exec(text)?.[1] ?? '';
  // a day / shift report: its own number from its title line (DAY REPORT DR-0001)
  const report = /^\s*(?:DAY|SHIFT) REPORT\s+([A-Z]{1,4}-?\d+)/m.exec(header)?.[1] ?? '';
  // (a report lists bills further down: those numbers are not its own)
  return (report !== '' ? [id, report] : [id, no]).filter((x) => x !== '').join(' ');
}

/** the hub printer id of a fake printer: the set-up's (desk / dine-in), or in the blank kit the one at its port in the hub
 *  (looked up every second; a new one starts after the last job it already printed, as after a restart) */
function idSource(fixed: string | null, port: number): () => string | null {
  if (fixed !== null) {
    initLastRow(fixed);
    return () => fixed;
  }
  let id: string | null = null;
  const look = () => {
    const now = hubPrinterAt(port);
    if (now !== null && now !== id) {
      initLastRow(now);
      id = now;
      console.log(`printer :${port} is ${now} in the hub`);
    }
  };
  look();
  setInterval(look, 1_000);
  return () => id;
}

function printer(name: string, port: number, fixedId: string | null) {
  const idNow = idSource(fixedId, port);
  const server = net.createServer((socket) => {
    let pending = Buffer.alloc(0);
    let timer: NodeJS.Timeout | null = null;
    const done = async () => {
      const job = pending;
      pending = Buffer.alloc(0);
      if (job.length < 4) return;
      const text = decode(job);
      if (text.trim() === '') return;
      const pid = idNow();
      const meta = pid === null ? null : await nextJob(pid);
      const mark = meta === null ? undefined : lanMarks[meta.job_id];
      if (meta !== null && mark?.state === 'not-printed') {
        // printed when the printer was back: the same slip, now with the paper's text
        // same time and number; the name's order part from the paper (TABLE 14) when the slip says it
        const head = /^\d{6}-\d{3}-/.exec(mark.file)?.[0] ?? '';
        const late = `${head}${slipName(meta.type, billFromText(text) || meta.bill)}-printed-late.txt`;
        writeFileSync(join(SLIPS, late), text);
        try {
          if (late !== mark.file) unlinkSync(join(SLIPS, mark.file));
        } catch {
          // removed by hand
        }
        lanMarks[meta.job_id] = { file: late, state: 'late' };
        keepLan();
        console.log(`${name}: ${late} (printed when the printer was back)`);
        return;
      }
      const hhmmss = hhmmssNow();
      count += 1;
      const file = `${hhmmss}-${String(count).padStart(3, '0')}-${slipName(meta?.type ?? name, billFromText(text) || (meta?.bill ?? ''))}.txt`;
      writeFileSync(join(SLIPS, file), text);
      console.log(`${name}: ${file}`);
    };
    socket.on('data', (data) => {
      for (let i = 0; i + 1 < data.length; i += 1) if (data[i] === 0x10 && data[i + 1] === 0x04) socket.write(Buffer.from([ONLINE]));
      // a job ends at its cut (GS V 66 0) — or after a quiet moment
      pending = Buffer.concat([pending, data]);
      if (timer !== null) clearTimeout(timer);
      const cut = pending.indexOf(Buffer.from([0x1d, 0x56, 66, 0]));
      if (cut !== -1) {
        const rest = pending.subarray(cut + 4);
        pending = pending.subarray(0, cut + 4);
        void done().then(() => {
          pending = Buffer.concat([pending, rest]);
        });
      } else timer = setTimeout(() => void done(), 800);
    });
    socket.on('error', () => undefined);
  });
  void lanNotPrinted(name, idNow);
  const sockets = new Set<net.Socket>();
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  server.on('error', (e) => console.warn(`${name} printer: ${e.message}`));
  let listening = false;
  const apply = () => {
    const off = offNow().has(name);
    if (!off && !listening) {
      listening = true;
      server.listen(port, '0.0.0.0', () => console.log(`${name} printer ON, listening on :${port}`));
    } else if (off && listening) {
      listening = false;
      server.close();
      for (const s of sockets) s.destroy();
      console.log(`${name} printer OFF (qa.sh printer off): the hub's connect to :${port} is refused`);
    }
  };
  apply();
  setInterval(apply, 500);
}

printer('counter', PORTS.counterPrinter, st === null ? null : st.printers.counter);

/**
 * Every bill meant for the USB thermal printer gets a text copy in qa-local/slips/ (the hub's own renderText of the
 * job's Doc), printed on paper or not (QA9 kit fix, R9-1):
 * - `-USB.txt` ONLY when the printer acknowledged the job (`acked_at`, on the USB printer) — never when sending starts
 *   (`sent_at` is set at the START of a send, also for a send that then fails, and again on every retry);
 * - `-USB-not-printed.txt` when the hub cancelled it, or it is still unacknowledged 10 s after the hub created it
 *   (03c PQ9-1: every job ends printed or "Not printed" within 10 s). The 10 s are counted on the HUB's clock (its
 *   `pos-hub-now-ms`), never this process's own: while the hub can't be asked, nothing is decided. With no printer
 *   connected every slip ends here;
 * - a not-printed copy whose job the printer acknowledges later (`qa.sh printer on`, plugged back in) is renamed
 *   `-USB-printed-late.txt` (same time and number: the order stays).
 * A job the hub moved to another printer (fallback) is skipped: that printer is a fake one here and writes its own slip.
 * What was written is kept in slips/.usb-state.json, so a restart of this process never writes a job twice.
 */
type UsbMark = { file: string; state: 'printed' | 'not-printed' | 'late' | 'skipped' };
const USB_STATE = join(SLIPS, '.usb-state.json');
const NOT_PRINTED_AFTER_MS = 10_000;
async function usbCopies(printer_id: string): Promise<void> {
  let marks: Record<string, UsbMark> = {};
  try {
    if (existsSync(USB_STATE)) marks = JSON.parse(readFileSync(USB_STATE, 'utf8')) as Record<string, UsbMark>;
  } catch {
    marks = {};
  }
  const keep = () => writeFileSync(USB_STATE, JSON.stringify(marks));
  for (;;) {
    try {
      const hubNow = await hubNowMs();
      const db = hubSqlite();
      try {
        const rows = db
          .prepare(
            `SELECT job_id, payload, sent_printer_id, acked_at, cancelled_at, created_at FROM print_jobs
              WHERE kind = 'document' AND (printer_id = @p OR sent_printer_id = @p) ORDER BY rowid`,
          )
          .all({ p: printer_id }) as Array<{ job_id: string; payload: string; sent_printer_id: string | null; acked_at: number | null; cancelled_at: number | null; created_at: number }>;
        let changed = false;
        for (const r of rows) {
          const mark = marks[r.job_id];
          const printed = r.acked_at !== null && r.sent_printer_id === printer_id;
          if (mark?.state === 'not-printed' && printed) {
            // printed when the printer came back: same slip, now printed
            const late = mark.file.replace(/-USB-not-printed\.txt$/, '-USB-printed-late.txt');
            try {
              renameSync(join(SLIPS, mark.file), join(SLIPS, late));
            } catch {
              // the file was removed by hand: just note it
            }
            marks[r.job_id] = { file: late, state: 'late' };
            changed = true;
            console.log(`usb: ${late} (printed when the printer was back)`);
            continue;
          }
          if (mark !== undefined) continue;
          if (r.sent_printer_id !== null && r.sent_printer_id !== printer_id) {
            marks[r.job_id] = { file: '', state: 'skipped' };
            changed = true;
            continue;
          }
          if (!printed && r.cancelled_at === null) {
            // not acknowledged yet: wait, on the hub's clock (hub not answering → no decision)
            if (hubNow === null || hubNow - r.created_at < NOT_PRINTED_AFTER_MS) continue;
          }
          const p = JSON.parse(r.payload) as { doc: Doc; kind_label?: string };
          const text = renderText(p.doc, p.doc.width_cols ?? 48);
          const now = new Date();
          const hhmmss = [now.getHours(), now.getMinutes(), now.getSeconds()].map((x) => String(x).padStart(2, '0')).join('');
          count += 1;
          const file = `${hhmmss}-${String(count).padStart(3, '0')}-${slipName(p.kind_label ?? 'document', billFromText(text))}-USB${printed ? '' : '-not-printed'}.txt`;
          writeFileSync(join(SLIPS, file), text.endsWith('\n') ? text : text + '\n');
          marks[r.job_id] = { file, state: printed ? 'printed' : 'not-printed' };
          changed = true;
          console.log(`usb: ${file}`);
        }
        if (changed) keep();
      } finally {
        db.close();
      }
    } catch (e) {
      console.warn(`usb copies: ${(e as Error).message}`);
    }
    await sleep(1_000);
  }
}
if (st !== null && st.printers.usb != null) void usbCopies(st.printers.usb);
if (st === null) {
  // blank kit: never added by the kit; text copies start once the tester adds a USB printer in hub admin
  const waitUsb = setInterval(() => {
    const id = hubPrinterAt(null);
    if (id === null) return;
    clearInterval(waitUsb);
    console.log(`USB printer ${id} added in the hub: text copies on`);
    void usbCopies(id);
  }, 2_000);
}
printer('kitchen', PORTS.kitchenPrinter, st === null ? null : st.printers.kitchen);
