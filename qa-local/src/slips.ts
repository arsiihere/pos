/// <reference types="node" />
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { hubNowMs, PORTS, PRINTERS_OFF_FILE, SLIPS, setupState, sleep } from './env';
import { renderText, type Doc } from '../../packages/domain/src/print-render';
import { hubSqlite } from './hubdb';

// QA-only slip printers: two fake ESC/POS LAN printers (Counter 9301, Kitchen 9302) the hub prints to like real ones
// (they answer DLE EOT status "online"). Each job's bytes are decoded to the text on the paper and written to
// qa-local/slips/<HHMMSS>-<n>-<type>-<bill>.txt; type and bill come from the job's own print_jobs row (read-only).
// `qa.sh printer off | on` (QA9 kit fix): a fake printer named in qa-local/.state/printers-off stops listening (the hub's
// connect is refused, like a LAN printer switched off) until it is named no more. This process can be restarted at any
// time (`qa.sh restart`): it carries on from the slips folder (numbering, the jobs already written), never rewrites one.

const st = setupState();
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
async function nextJob(printer_id: string): Promise<{ type: string; bill: string } | null> {
  for (let t = 0; t < 10; t += 1) {
    try {
      const db = hubSqlite();
      try {
        const row = db
          .prepare(
            `SELECT j.rowid AS rid, j.kind, j.payload, j.order_id, j.station_id, o.table_key, o.token, o.car_number
               FROM print_jobs j LEFT JOIN orders o ON o.order_id = j.order_id
              WHERE j.sent_printer_id = ? AND j.sent_at IS NOT NULL AND j.rowid > ? ORDER BY j.sent_at, j.rowid LIMIT 1`,
          )
          .get(printer_id, lastRow[printer_id] ?? 0) as { rid: number; kind: string; payload: string; station_id: string | null; token: number | null; car_number: string | null; table_key: string | null } | undefined;
        if (row !== undefined) {
          lastRow = { ...lastRow, [printer_id]: row.rid };
          const label = (JSON.parse(row.payload) as { kind_label?: string }).kind_label;
          const station = Object.entries(st.stations).find(([, id]) => id === row.station_id)?.[0];
          const type = row.kind === 'document' ? (label ?? 'document') : `${row.kind}-ticket${station === undefined ? '' : `-${station}`}`;
          const bill = row.token !== null ? `token-${row.token}` : row.car_number !== null ? row.car_number : '';
          return { type, bill };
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
  const id = /^\s*((?:TABLE|TOKEN|Token|CAR)\s+[A-Za-z0-9#+ ]+?|[A-Z]{3} \d{2,4})(?=\s{2,}|\s*$)/m.exec(text)?.[1]?.trim() ?? '';
  const no = /\b(?:Bill|Credit note|Invoice)\s+(QA[A-Z]?\d+)/.exec(text)?.[1] ?? '';
  return [id, no].filter((x) => x !== '').join(' ');
}

function printer(name: string, port: number, printer_id: string) {
  const server = net.createServer((socket) => {
    let pending = Buffer.alloc(0);
    let timer: NodeJS.Timeout | null = null;
    const done = async () => {
      const job = pending;
      pending = Buffer.alloc(0);
      if (job.length < 4) return;
      const text = decode(job);
      if (text.trim() === '') return;
      const meta = await nextJob(printer_id);
      const now = new Date();
      const hhmmss = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      count += 1;
      const file = `${hhmmss}-${String(count).padStart(3, '0')}-${safe(meta?.type ?? name)}-${safe(billFromText(text) || (meta?.bill ?? ''))}.txt`;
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
  initLastRow(printer_id);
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

printer('counter', PORTS.counterPrinter, st.printers.counter);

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
          const file = `${hhmmss}-${String(count).padStart(3, '0')}-${safe(p.kind_label ?? 'document')}-${safe(billFromText(text))}-USB${printed ? '' : '-not-printed'}.txt`;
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
if (st.printers.usb != null) void usbCopies(st.printers.usb);
printer('kitchen', PORTS.kitchenPrinter, st.printers.kitchen);
