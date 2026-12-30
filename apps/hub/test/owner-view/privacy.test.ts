// 07 v0.9.2 §7.5 (R8), C-17; test T24a: no SQL in apps/hub/src/owner-view/** names a forbidden table, a forbidden column
// of its table (whole word, table-qualified through the statement's own aliases, so `$.reason_code` is not `reason`), or a
// forbidden payload path (`$.note`, `$.disposition_note`, AlertRaised `$.values` / `$.details`).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '../../src/owner-view');
const FORBIDDEN_TABLES = ['invoice_buyers', 'fiscal_credentials', 'payment_references', 'bill_texts'];
const FORBIDDEN_COLUMNS: Record<string, readonly string[]> = {
  orders: ['phone_key', 'phone', 'car_number', 'customer_name', 'order_note', 'table_key', 'bill_key'],
  bills: ['table_key'],
  order_lines: ['kitchen_note'],
  audit_entries: ['reason', 'table_code', 'detail_json'],
  inventory_receipts: ['supplier'], // ⚠️ 08 v1.4.9 O-1
};
const FORBIDDEN_PATHS = /\$\.(note|disposition_note|values|details|supplier_name_freetext)\b/;
/** ⚠️ 08 v1.4.9 O-1 (owner 2026-12-28): the one file that may read a supplier's name; it sends it without a phone number. */
const SUPPLIER_READER = 'deliveries.ts';
/** ⚠️ 17 v0.4 C-34, C-T14a: the one file that may read whole `audit` payloads (notes and texts of the forms); each text leaves through `withoutPhone` */
const FORMS_READER = 'forms.ts';

/** Every backtick template in a source file (the folder's SQL lives in them). */
const templates = (src: string): string[] => [...src.matchAll(/`([^`]*)`/gs)].map((m) => m[1]!);

/** The findings of one SQL text: forbidden tables, `<alias>.<column>` of a forbidden column, forbidden JSON paths. */
function scan(sql: string): string[] {
  const found: string[] = [];
  for (const t of FORBIDDEN_TABLES) if (new RegExp(`\\b${t}\\b`).test(sql)) found.push(t);
  const aliases = new Map<string, string>();
  for (const m of sql.matchAll(/\b(?:FROM|JOIN)\s+(\w+)(?:\s+(?:AS\s+)?(\w+))?/gi)) {
    const table = m[1]!;
    aliases.set(table, table);
    if (m[2] !== undefined && !/^(ON|WHERE|JOIN|LEFT|INNER|CROSS|USING|ORDER|GROUP|UNION|LIMIT)$/i.test(m[2])) aliases.set(m[2], table);
  }
  for (const m of sql.matchAll(/\b(\w+)\.(\w+)\b/g)) {
    const table = aliases.get(m[1]!);
    if (table !== undefined && FORBIDDEN_COLUMNS[table]?.includes(m[2]!)) found.push(`${table}.${m[2]}`);
  }
  // a payload taken whole hides its paths from the check below: named with the streams it reads
  const whole = [...sql.matchAll(/(?<![\w(])(?:(\w+)\.)?payload\b(?!\s*,\s*'\$)/gi)].some((m) => (m[1] === undefined ? aliases.has('events') : aliases.get(m[1]) === 'events'));
  if (whole) found.push(`events.payload of ${[...new Set([...sql.matchAll(/stream_type\s*(?:=|IN)\s*(\([^)]*\)|'\w+')/gi)].flatMap((m) => [...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]!)))].sort().join('+') || 'any stream'}`);
  if (FORBIDDEN_PATHS.test(sql)) found.push(sql.match(FORBIDDEN_PATHS)![0]);
  return found;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('[07 T24a, §7.5, C-17] static privacy scan of the owner-view SQL', () => {
  it('the scanner flags each forbidden form and passes `$.reason_code`', () => {
    expect(scan('SELECT a.reason FROM audit_entries a')).toEqual(['audit_entries.reason']);
    expect(scan("SELECT json_extract(e.payload, '$.reason_code') FROM audit_entries a JOIN events e ON e.seq = a.seq")).toEqual([]);
    expect(scan('SELECT o.customer_name FROM orders o')).toEqual(['orders.customer_name']);
    expect(scan('SELECT x FROM invoice_buyers')).toEqual(['invoice_buyers']);
    expect(scan("SELECT json_extract(e.payload, '$.note') FROM events e")).toEqual(['$.note']);
    expect(scan("SELECT event_type, payload FROM events WHERE stream_type = 'audit'")).toEqual(['events.payload of audit']);
    expect(scan('SELECT e.payload FROM events e')).toEqual(['events.payload of any stream']);
    expect(scan("SELECT json_extract(e.payload, '$.kind') FROM events e WHERE e.stream_type = 'audit'")).toEqual([]);
    expect(scan('SELECT r.supplier FROM inventory_receipts r')).toEqual(['inventory_receipts.supplier']);
    expect(scan("SELECT json_extract(e.payload, '$.supplier_name_freetext') FROM events e")).toEqual(['$.supplier_name_freetext']);
  });

  it('no file under apps/hub/src/owner-view selects a forbidden table, column or payload path', () => {
    const all = files(ROOT);
    expect(all.length).toBeGreaterThan(0);
    const findings = all.flatMap((f) => templates(readFileSync(f, 'utf8')).flatMap((sql) => scan(sql).map((x) => `${basename(f)}: ${x}`)));
    expect(findings).toEqual([`${SUPPLIER_READER}: inventory_receipts.supplier`, `${FORMS_READER}: events.payload of audit`]);
  });
});
