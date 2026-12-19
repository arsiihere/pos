// ⚠️ 13 v1.1 §5, §6.0, §10 tests 11 and 35, §11 task 3: the `customers` projection. Events are written through the
// hub's real writer (the commands come in task 5); folds are checked row by row; a reset + catch-up reproduces every
// projection table exactly and leaves the hub-state `customer_texts` and `customer_backfill` untouched.
import type { PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, type TestHub } from '../helpers/test-hub';

let hub: TestHub | undefined;
afterEach(async () => {
  await hub?.close();
  hub = undefined;
});

const db = () => hub!.deps.db;
const branchId = () => hub!.deps.config.provisioned!.branch_id;
const TABLES = ['customers', 'customer_phones', 'customer_addresses', 'customer_blacklist', 'customer_orders'] as const;

type Draft = { event_type: string; payload: Record<string, unknown>; customer_id?: string };

function write(drafts: Draft[], actor = 'S_MGR'): PosEvent[] {
  hub!.clock.advance(1_000);
  const now = hub!.clock.branchNow();
  return hub!.deps.writer.run((tx) =>
    tx.append(
      drafts.map((d) => ({
        stream_type: 'customer' as const,
        stream_id: String(d.customer_id ?? d.payload.customer_id),
        event_type: d.event_type,
        schema_version: 1,
        payload: d.payload as PosEvent['payload'],
        occurred_at: now,
        actor_id: actor,
        device_id: 'D_DESK',
      })),
    ),
  ).appended;
}

const snapshot = () =>
  Object.fromEntries(TABLES.map((t) => [t, db().prepare(`SELECT * FROM ${t} ORDER BY 1`).all()])) as Record<(typeof TABLES)[number], Array<Record<string, unknown>>>;

function rebuild(): Record<string, number> {
  db().prepare(`DELETE FROM projection_checkpoints WHERE projection = 'customers'`).run();
  return hub!.deps.projections.catchUp(db(), branchId()).replayed;
}

const C1 = 'C1';
const C2 = 'C2';

/** A mixed log: create (manual + order), names, phones (add / primary / remove), addresses (add / replace / used /
 *  evicted / removed), blacklist (two entries, one lift), order links. */
function history(): void {
  write([{ event_type: 'CustomerCreated', payload: { customer_id: C1, name: null, phone: '03001234567', source: 'order', order_id: 'O1' } }, { event_type: 'OrderCustomerLinked', payload: { customer_id: C1, order_id: 'O1' } }]);
  write([{ event_type: 'CustomerNameSet', payload: { customer_id: C1, name: 'Rashid', source: 'order' } }]);
  write([{ event_type: 'CustomerPhoneAdded', payload: { customer_id: C1, phone: '+923211234567'.replace(/\D/g, '') } }, { event_type: 'CustomerPrimaryPhoneSet', payload: { customer_id: C1, phone: '923211234567' } }]);
  write([{ event_type: 'CustomerAddressSaved', payload: { customer_id: C1, address_id: 'A1', label: 'home', area_id: 'AR1', area_name: 'Lake City', has_landmark: true, mode: 'add' } }]);
  write([{ event_type: 'CustomerAddressSaved', payload: { customer_id: C1, address_id: 'A2', label: 'office', area_id: null, area_name: null, has_landmark: false, mode: 'add' } }]);
  write([{ event_type: 'CustomerAddressSaved', payload: { customer_id: C1, address_id: 'A1', label: 'other', area_id: 'AR1', area_name: 'Lake City', has_landmark: false, mode: 'replace' } }]);
  write([{ event_type: 'CustomerAddressUsed', payload: { customer_id: C1, address_id: 'A2', order_id: 'O2' } }, { event_type: 'OrderCustomerLinked', payload: { customer_id: C1, order_id: 'O2' } }]);
  write([{ event_type: 'CustomerBlacklisted', payload: { customer_id: C1, entry_id: 'E1', reason: 'refused', has_note: false, order_id: 'O1' } }]);
  write([{ event_type: 'CustomerBlacklisted', payload: { customer_id: C1, entry_id: 'E2', reason: 'other', has_note: true, order_id: null } }]);
  write([{ event_type: 'CustomerBlacklistLifted', payload: { customer_id: C1, lift_id: 'L1', entry_ids: ['E1'], has_note: true } }]);
  write([{ event_type: 'CustomerPhoneRemoved', payload: { customer_id: C1, phone: '03001234567' } }]);
  write([{ event_type: 'CustomerCreated', payload: { customer_id: C2, name: 'Sana', phone: '03331234567', source: 'manual', order_id: null } }]);
  write([{ event_type: 'CustomerAddressSaved', payload: { customer_id: C2, address_id: 'A3', label: 'home', area_id: null, area_name: null, has_landmark: false, mode: 'add' } }]);
  write([{ event_type: 'CustomerAddressRemoved', payload: { customer_id: C2, address_id: 'A3', reason: 'removed' } }]);
}

describe('[13 v1.1 §5] the customers projection', () => {
  it('folds each event as §5 says: phone keys from phoneKey, primary, replace in place, used moves last_used_at, blacklist_open counts open entries', async () => {
    hub = await createTestHub();
    history();
    const s = snapshot();
    expect(s.customers).toHaveLength(2);
    const c1 = s.customers.find((c) => c.customer_id === C1)!;
    expect(c1).toMatchObject({ name: 'Rashid', primary_phone_key: '923211234567', blacklist_open: 1, archived_at: null });
    // the removed 0300 key is gone, the 0321 key stays (stored as typed digits, keyed by phoneKey)
    expect(s.customer_phones.map((p) => [p.phone_key, p.customer_id, p.phone])).toEqual([
      ['923211234567', C1, '923211234567'],
      ['923331234567', C2, '03331234567'],
    ]);
    const a1 = s.customer_addresses.find((a) => a.address_id === 'A1')!;
    const a2 = s.customer_addresses.find((a) => a.address_id === 'A2')!;
    expect(a1).toMatchObject({ label: 'other', has_landmark: 0, area_name: 'Lake City' });
    expect(Number(a2.last_used_at)).toBeGreaterThan(Number(a1.last_used_at)); // used after the replace
    expect(s.customer_addresses.map((a) => a.address_id)).toEqual(['A1', 'A2']); // A3 removed
    expect(s.customer_blacklist.map((b) => [b.entry_id, b.lift_id, b.lifted_by, b.by_staff_id])).toEqual([
      ['E1', 'L1', 'S_MGR', 'S_MGR'],
      ['E2', null, null, 'S_MGR'],
    ]);
    expect(s.customer_orders.map((o) => [o.order_id, o.customer_id])).toEqual([['O1', C1], ['O2', C1]]);
    // projection rows hold no free text (§5): no address text, landmark or note column anywhere
    for (const t of TABLES) for (const row of s[t]) for (const k of Object.keys(row)) expect(k).not.toMatch(/^(?!has_).*(text|landmark|note)$/); // has_landmark / has_note are flags
  });

  it('[13 #11] reset + replay of the mixed log gives identical projection tables; customer_texts and customer_backfill are untouched', async () => {
    hub = await createTestHub();
    history();
    db().prepare(`INSERT INTO customer_texts (subject_id, field, text) VALUES ('A1', 'address_text', 'House 1, Street 2')`).run();
    db().prepare('UPDATE customer_backfill SET cursor_ms = 42').run();
    const live = snapshot();
    // damage every table, then reset + catch-up
    for (const t of TABLES) db().prepare(`DELETE FROM ${t}`).run();
    db().prepare(`INSERT INTO customers (customer_id, created_at) VALUES ('GHOST', 1)`).run();
    const replayed = rebuild();
    expect(replayed.customers).toBeGreaterThan(0);
    expect(snapshot()).toEqual(live);
    expect(db().prepare('SELECT subject_id, field, text FROM customer_texts').all()).toEqual([{ subject_id: 'A1', field: 'address_text', text: 'House 1, Street 2' }]);
    expect(db().prepare('SELECT cursor_ms FROM customer_backfill').all()).toEqual([{ cursor_ms: 42 }]);
  });

  it('[13 #35] drafts in the wrong order inside one batch fold without a 500 (no FKs; C2-M8)', async () => {
    hub = await createTestHub();
    // link, address and blacklist before the customer exists, all in one append
    write([
      { event_type: 'OrderCustomerLinked', payload: { customer_id: 'C9', order_id: 'O9' } },
      { event_type: 'CustomerAddressSaved', payload: { customer_id: 'C9', address_id: 'A9', label: 'home', area_id: null, area_name: null, has_landmark: false, mode: 'add' } },
      { event_type: 'CustomerBlacklisted', payload: { customer_id: 'C9', entry_id: 'E9', reason: 'fake_order', has_note: false, order_id: 'O9' } },
      { event_type: 'CustomerCreated', payload: { customer_id: 'C9', name: 'Late', phone: '03451234567', source: 'order', order_id: 'O9' } },
    ]);
    const s = snapshot();
    expect(s.customers).toEqual([expect.objectContaining({ customer_id: 'C9', blacklist_open: 1, primary_phone_key: '923451234567' })]);
    expect(s.customer_orders).toHaveLength(1);
    expect(s.customer_addresses).toHaveLength(1);
  });

  it('[13 §5, 00 H-2] the projection is registered after `orders` (last, so 03b / 03c keep their place), with its checkpoint row', async () => {
    hub = await createTestHub();
    write([{ event_type: 'CustomerCreated', payload: { customer_id: C1, name: null, phone: '03001234567', source: 'manual', order_id: null } }]);
    const names = (db().prepare('SELECT projection FROM projection_checkpoints WHERE branch_id = ? ORDER BY rowid').pluck().all(branchId()) as string[]);
    expect(names).toContain('customers');
    expect(names.indexOf('customers')).toBeGreaterThan(names.indexOf('orders'));
    // ⚠️ 12 v1.3 §5: 12's `delivery` is registered after customers
    expect(names.slice(-2)).toEqual(['customers', 'delivery']);
  });
});

describe('[13 v1.1 §3.8, row AU-1] customer audit rows', () => {
  it('blacklist, lift, phone removed, manual name, address replace and removed / evicted are audited with ids only; routine events are not', async () => {
    hub = await createTestHub();
    history();
    write([{ event_type: 'CustomerAddressRemoved', payload: { customer_id: C1, address_id: 'A2', reason: 'evicted' } }]);
    write([{ event_type: 'CustomerNameSet', payload: { customer_id: C2, name: 'Sana B', source: 'manual' } }]);
    const rows = db()
      .prepare("SELECT action, subject_type, subject_id, reason, order_id, detail_json AS detail FROM audit_entries WHERE action LIKE 'customer_%' ORDER BY seq")
      .all() as Array<{ action: string; subject_type: string; subject_id: string; reason: string | null; order_id: string | null; detail: string }>;
    const detail = (r: (typeof rows)[number]) => { const d = JSON.parse(r.detail) as Record<string, unknown>; delete d.envelope_actor_id; return d; };
    expect(rows.map((r) => [r.action, r.subject_type, r.subject_id, r.reason, r.order_id, detail(r)])).toEqual([
      ['customer_address_changed', 'customer', C1, null, null, { address_id: 'A1' }],
      ['customer_blacklisted', 'customer', C1, 'refused', 'O1', { entry_id: 'E1', order_id: 'O1' }],
      ['customer_blacklisted', 'customer', C1, 'other', null, { entry_id: 'E2', order_id: null }],
      ['customer_blacklist_lifted', 'customer', C1, null, null, { entry_ids: ['E1'] }],
      ['customer_phone_removed', 'customer', C1, null, null, {}],
      ['customer_address_removed', 'customer', C2, 'removed', null, { address_id: 'A3' }],
      ['customer_address_removed', 'customer', C1, 'evicted', null, { address_id: 'A2' }],
      ['customer_name_changed', 'customer', C2, null, null, {}],
    ]);
    // ids only: no phone, name, address or note anywhere in an audit row
    const all = JSON.stringify(rows);
    for (const secret of ['0300', '0321', 'Rashid', 'Sana', 'Lake City']) expect(all).not.toContain(secret);
  });
});
