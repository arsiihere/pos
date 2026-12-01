/// <reference types="node" />
import { mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { PORTS, SLIPS, setupState, sleep, wallNow } from './env';
import { renderText, type Doc } from '../../packages/domain/src/print-render';
import { hubSqlite } from './hubdb';

// QA-only slip printers: two fake ESC/POS LAN printers (Counter 9301, Kitchen 9302) the hub prints to like real ones
// (they answer DLE EOT status "online"). Each job's bytes are decoded to the text on the paper and written to
// qa-local/slips/<HHMMSS>-<n>-<type>-<bill>.txt; type and bill come from the job's own print_jobs row (read-only).

const st = setupState();
mkdirSync(SLIPS, { recursive: true });
const ONLINE = 0x12;
let count = 0;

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
  server.listen(port, '0.0.0.0', () => console.log(`${name} printer listening on :${port}`));
}

printer('counter', PORTS.counterPrinter, st.printers.counter);

/**
 * Every bill meant for the USB thermal printer gets a text copy in qa-local/slips/ (the hub's own renderText of the
 * job's Doc), printed on paper or not: written once the hub sends the job (`-USB.txt`), or after 4 s if it hasn't
 * (`-USB-not-printed.txt`: unplugged, out of paper, failed, cancelled). A job the hub moved to another printer (fallback)
 * is skipped: that printer is a fake one here and writes its own slip from the bytes.
 */
async function usbCopies(printer_id: string): Promise<void> {
  const done = new Set<number>();
  for (;;) {
    try {
      const db = hubSqlite();
      try {
        const rows = db
          .prepare(
            `SELECT rowid AS rid, payload, sent_at, sent_printer_id, cancelled_at, created_at FROM print_jobs
              WHERE kind = 'document' AND (printer_id = @p OR sent_printer_id = @p) ORDER BY rowid`,
          )
          .all({ p: printer_id }) as Array<{ rid: number; payload: string; sent_at: number | null; sent_printer_id: string | null; cancelled_at: number | null; created_at: number }>;
        for (const r of rows) {
          if (done.has(r.rid)) continue;
          if (r.sent_printer_id !== null && r.sent_printer_id !== printer_id) {
            done.add(r.rid);
            continue;
          }
          const sent = r.sent_at !== null && r.sent_printer_id === printer_id;
          if (!sent && r.cancelled_at === null && wallNow() - r.created_at < 4_000) continue;
          done.add(r.rid);
          const p = JSON.parse(r.payload) as { doc: Doc; kind_label?: string };
          const text = renderText(p.doc, p.doc.width_cols ?? 48);
          const now = new Date();
          const hhmmss = [now.getHours(), now.getMinutes(), now.getSeconds()].map((x) => String(x).padStart(2, '0')).join('');
          count += 1;
          const file = `${hhmmss}-${String(count).padStart(3, '0')}-${safe(p.kind_label ?? 'document')}-${safe(billFromText(text))}-USB${sent ? '' : '-not-printed'}.txt`;
          writeFileSync(join(SLIPS, file), text.endsWith('\n') ? text : text + '\n');
          console.log(`usb: ${file}`);
        }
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
