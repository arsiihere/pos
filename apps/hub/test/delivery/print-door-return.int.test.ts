// 12r v0.10 §6.4a `PrintDoorReturnSlip` (03c v1.0.43 row P-1; §10.1 test R8's slip): the slip of an approved return. The
// approval's own rows are written here as #17 and its answer leave them (01d alert, `DoorPaymentReturned` on the order's stream).
import { renderDocText, type Doc } from '@pos/domain';
import { DoorPaymentReturned, DoorPaymentReturnedPayload, draftOf } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signInOn } from '../billing/fixtures';
import type { Who } from '../customers/fixtures';
import { pairDevice } from '../helpers/test-hub';
import { meterCommand } from '../inventory/fixtures/meters';
import { ALI, JC, MANAGER, ok, OWAIS, SANA, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
});
afterEach(() => d.stop());

const DAY = 86_400_000;
const db = () => d.db();
const print = (alert_id: string, who: Who = d.counter()) => d.h.call(who, 'PrintDoorReturnSlip', { alert_id });
const jobs = () => db().prepare("SELECT payload FROM print_jobs WHERE json_extract(payload, '$.kind_label') = 'Door return slip' ORDER BY rowid").pluck().all() as string[];
const paper = (i = -1) => renderDocText((JSON.parse(jobs().at(i)!) as { doc: Doc }).doc, 48);
const printer = () => {
  db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, updated_at) VALUES ('PR1', 'Counter', 'lan', '192.168.1.50:9100', 80, 1)").run();
  db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('default', '', 'PR1')").run();
};

/** Sana asked, the manager approved: Owais's own cash goes back for an order whose JazzCash proved real */
function returned(b: Bag, over: Record<string, unknown> = {}, kind = 'door_payment_return'): string {
  const alert_id = ulid();
  const now = d.h.hub.clock.branchNow();
  const door = 'receivable_id' in over ? {} : { door_payment_id: ulid(), mode_id: JC, seen_minor: 167_500, state_after: 'closed' };
  const payload = DoorPaymentReturnedPayload.parse({ ...door, order_id: b.order_id, to: 'rider', rider_staff_id: OWAIS, cash_minor: 184_000, short_used_minor: 0, covered_minor: 0, owed_after_minor: 0, cash_mode_id: 'cash', shift_id: 'SH1', alert_id, business_date: d.h.hub.deps.state.get().business_day!.business_date, ...over });
  const cols = db().prepare("SELECT name FROM pragma_table_info('alerts')").pluck().all() as string[];
  const row = db().prepare('SELECT * FROM alerts LIMIT 1').get() as Record<string, unknown>;
  Object.assign(row, { alert_id, kind, subject_stream_type: 'order', subject_stream_id: b.order_id, requester_staff_id: SANA, state: 'closed', close_reason: 'answered', closed_by_staff_id: MANAGER, closed_at: now, dedupe_key: alert_id, next_due_at: null });
  db().prepare(`INSERT INTO alerts (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row);
  d.h.hub.deps.writer.run((tx) => tx.append([draftOf(DoorPaymentReturned, { stream_type: 'delivery', stream_id: b.order_id, payload, occurred_at: now, actor_id: MANAGER, device_id: 'D_PHONE' })]));
  return alert_id;
}
/** a settled order, its settle with a short: there is an answered alert to copy */
async function settled(): Promise<Bag> {
  await d.shift();
  const b = await d.out();
  ok(await d.done(b));
  await d.settleShort([b.order_id], d.price(b.order_id, 'cash') - 1_000, false);
  return b;
}

describe('[12r §6.4a] PrintDoorReturnSlip', () => {
  it('prints on the caller\'s bill printer: who gets it, the cash, what was found, who asked and approved, a signature line; no contact; no event; ≤ 5 statements', async () => {
    printer();
    const b = await settled();
    const alert_id = returned(b);
    const m = meterCommand(d.h.hub, 'print-door-return-slip');
    const r = ok(await print(alert_id));
    expect([r.result, r.events, m.handler]).toEqual([{ printed: true, token_label: 'D1', to: 'rider', name: 'Owais', cash_minor: 184_000 }, [], 5]); // v0.12, QA R-25: who gets how much, for a desk that was reloaded
    const text = paper();
    for (const words of ['Main', 'DOOR PAYMENT RETURNED', 'D1', 'Paid to: Owais (rider)', 'Found in JazzCash', 'Rs 1,675', 'Asked by Sana, approved by Manager', 'Signature: ____']) expect(text.normalize('NFKC').replace(/▓/g, ' ')).toContain(words);
    for (const words of ['COPY', 'Omar', '0300', 'Flat 504']) expect(text).not.toContain(words);
  });

  it('again, on another counter → COPY; another return of the same order is not a copy; past the print queue\'s 7 days → COPY', async () => {
    printer();
    const b = await settled();
    const [one, two] = [returned(b), returned(b, { to: 'customer', rider_staff_id: undefined, cash_minor: 20_000 })];
    ok(await print(one));
    ok(await print(one, d.counter(ALI)));
    expect(paper()).toContain('** COPY **');
    expect(ok(await print(two)).result).toEqual({ printed: true, token_label: 'D1', to: 'customer', name: null, cash_minor: 20_000 });
    expect(paper()).not.toContain('COPY');
    expect(paper()).toContain('Paid to: Customer');
    db().prepare('DELETE FROM print_jobs').run(); // the retention
    d.h.hub.clock.advance(7 * DAY + 1);
    ok(await print(two, signInOn(d.h.hub, SANA, pairDevice(d.h.hub, { type: 'cashier_kiosk', profile: { access: 'everyone', screens: ['cashier'] } })) as unknown as Who));
    expect(paper()).toContain('** COPY **');
  });

  it('money of a lifted charge has no "Found in" line; no printer → printed false', async () => {
    const b = await settled();
    const alert_id = returned(b, { receivable_id: ulid() });
    expect(ok(await print(alert_id)).result).toEqual({ printed: false, token_label: 'D1', to: 'rider', name: 'Owais', cash_minor: 184_000 });
    expect(jobs()).toEqual([]);
    printer();
    ok(await print(alert_id));
    expect(paper()).not.toMatch(/Found in|COPY/);
  });

  it('Rs 0, a request nobody approved, another kind, an unknown id → 404; without settle-rider-cash → 403; nothing printed', async () => {
    printer();
    const b = await settled();
    const open = db().prepare("SELECT alert_id FROM alerts WHERE kind = 'rider_short'").pluck().get() as string;
    for (const id of [returned(b, { cash_minor: 0 }), open, returned(b, {}, 'rider_short'), 'A-NONE']) {
      expect((await print(id)).error, id).toMatchObject({ code: 'DOOR_PAYMENT_NOT_FOUND', details: { alert_id: id } });
    }
    expect((await print(returned(b), d.h.who('S_C_WAIT'))).error).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(jobs()).toEqual([]);
  });
});
