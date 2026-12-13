/// <reference types="node" />
import { cookOrders, Staff, type HubCtx } from './api';
import { KIT_ID, PORT_OFFSET, PORTS, STATE as STATE_DIR, pinOf, setupState, wallNow, writeJson } from './env';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// QA-only, kit-only (UX audit, 2026-12-14): a RUSH for the Pass / manager-phone redesign audit, on a FRESH kit day (no
// day open). Everything goes through the hub's real commands, each by the person who would do it, signed in with their
// PIN on their own pre-paired device (as scenario.ts). Run by tools/qa/seed-rush.sh (or qa.sh seed-rush / the Kit tab).
//
// What it leaves (desk kit; real time):
//   Pass (:3311, Kashif): 9 cards
//     Token A  paid cash, BBQ + Tandoor, cooking
//     Token B  PAY LATER (token slip printed, unpaid), Karahi, cooking
//     Token C  COUNTER ONLY (Soft drink, Kheer, Mineral water), paid
//     Token D  paid, cooked, Ready → "not collected" (LATE) ~60 s after the seed readied it (ready_window_ms 60 s)
//     Token E  paid, one line REFUNDED (Sana asks, Rehan approves on the audit phone, refunded in cash), the rest cooking
//     T6       a 15-line family round (Handi, Tandoor, BBQ, Karahi, Sides, Drinks, Desserts), cooking
//     T3       dine-in, cooked, READY at the Pass (not handed over)
//     T1       HANDED OVER to Bilal (not served yet) → the card still shows
//     T2       dine-in round cooking; one line has a comp waiting
//   Manager (Imran's phone :3305): 3 requests waiting — comp (T2, Owais), discount (T7, Sana), cash drop (Sana)
//   To verify: 4 wallet payments (Easypaisa ×2, JazzCash, Raast) on tokens already handed over (off the Pass)
//   Money: a petty cash expense (Supplies, Rs 350) and the Token E return (refunded in cash)

const st = setupState();
const ctx: HubCtx = { base: `http://127.0.0.1:${PORTS.hub}`, tenant_id: st.tenant_id, branch_id: st.branch_id };
const dev = (key: string) => ({ token: st.devices[key]!.token, device_id: st.devices[key]!.device_id });
const person = (name: string, device: string) => new Staff(ctx, name, st.staff[name]!, pinOf(name), dev(device)).signIn();
const item = (name: string) => {
  const id = st.items[name];
  if (id === undefined) throw new Error(`no item ${name}`);
  return id;
};
type Lines = Array<[string, number]>;
let n = 0;
const oid = (p: string) => `UX-${p.replace(/\W/g, '')}-${wallNow().toString(36)}-${++n}`;
const lineIds = (order_id: string, lines: Lines) => lines.map(([name, quantity], i) => ({ order_item_id: `${order_id}-L${i}`, item_id: item(name), quantity }));
interface View {
  held?: boolean;
  lines: Array<{ order_item_id: string; line_kind: string; stage: string | null; name?: string }>;
}
interface BillRead {
  splits: Array<{ split_no: number; state: string; balance_minor: number; totals: { cash: { total_minor: number }; digital: { total_minor: number } }; payments: Array<{ payment_id: string; direction: string; amount_minor: number }>; invoice: { invoice_id: string } | null }>;
  totals_by_mode?: Array<{ mode_id: string; total_minor: number }>;
}
const log = (s: string) => console.log(`  · ${s}`);

const SAVED = join(STATE_DIR, 'seed-rush.json');

/**
 * `refund-live <i>` (KIT B ONLY, for the Pass's live refund notice): line i of Token 6 returned while the Pass is open.
 * Sana asks on kit B's Counter 1 (her drawer shift), Sadiq approves on Phone 2 (audit) (an answer never comes from the
 * device that asked), Sana pays the refund.
 */
async function refundLive(i: number): Promise<void> {
  if (KIT_ID !== 'b') throw new Error('refund-live runs on kit B only');
  const saved = JSON.parse(readFileSync(SAVED, 'utf8')) as { tokenA: string };
  const sana = await person('Sana', 'counter1');
  const sadiq = await person('Sadiq', 'phone2Audit');
  const b = await sana.query<BillRead>(`bill?order_id=${encodeURIComponent(saved.tokenA)}`);
  const inv = b.splits.find((s) => s.invoice !== null)!.invoice!.invoice_id;
  const asked = await sana.ok('ReturnFromInvoice', { invoice_id: inv, lines: [{ order_item_id: `${saved.tokenA}-L${i}`, units: 1 }], reason_code: 'cold' });
  const pending = asked['pending'] as { alert_id: string; return_id?: string } | undefined;
  if (pending !== undefined) await sadiq.ok('AnswerRequest', { alert_id: pending.alert_id, decision: 'approve', method: 'pin', pin: pinOf('Sadiq') });
  const return_id = pending?.return_id ?? (asked['return_id'] as string | undefined);
  if (return_id !== undefined) {
    const r = await sana.command('RecordReturnRefund', { return_id });
    if (r.status >= 300) console.warn(`  ! RecordReturnRefund: ${r.status} ${JSON.stringify(r.body.error)}`);
  }
  await sadiq.logout();
  await sana.logout();
  console.log(`refund-live: Token 6 line ${i} returned (approved by Sadiq) and refunded`);
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? 'seed';
  if (mode === 'refund-live') return refundLive(Number(process.argv[3] ?? '0'));
  const owner = await person('Arsalan', 'counter2');
  const day = await owner.command('OpenBusinessDay', {});
  if (day.status >= 300) throw new Error(`seed-rush needs a FRESH kit day (no day open): OpenBusinessDay → ${day.status} ${JSON.stringify(day.body.error)}`);
  const sana = await person('Sana', 'counter1');
  await sana.ok('OpenShift', { float_minor: 5_000_00, as_drawer: true });
  if (mode === 'day') {
    // the quiet Pass: the day open, Sana's shift open, no order yet
    await sana.logout();
    await owner.logout();
    console.log('seed-rush day: the day and Sana\'s shift are open, no orders (the quiet Pass)');
    return;
  }
  // the Pass and the approvals run on the AUDIT devices (Tahir, Rehan): the seed never takes the Chrome tester's Pass or
  // Imran's phone session
  // kit B: the audit people on the audit devices; kit A: Kashif on the Pass, Imran on his phone (the seed runs right after
  // a reset, before a tester signs in, and signs every session out at the end)
  const audit = KIT_ID === 'b';
  const imran = await person(audit ? 'Rehan' : 'Imran', audit ? 'phoneAudit' : 'imranPhone');
  const kashif = await person(audit ? 'Tahir' : 'Kashif', audit ? 'passAudit' : 'passTablet');
  const bilal = await person('Bilal', 'tablet1');
  const owais = await person('Owais', 'tablet2');
  const stations = Object.values(st.stations);
  const view = (order_id: string) => owner.query<View>(`order-view?order_id=${encodeURIComponent(order_id)}`);
  const billOf = (ref: Record<string, string>) => sana.query<BillRead>(`bill?${Object.keys(ref)[0]}=${encodeURIComponent(Object.values(ref)[0]!)}`);
  const approve = (alert_id: string) => imran.ok('AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: pinOf(audit ? 'Rehan' : 'Imran') });

  async function token(label: string, lines: Lines, name: string): Promise<{ order_id: string; token: number | null }> {
    const order_id = oid(label);
    const r = await sana.ok('SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: name }, lines: lineIds(order_id, lines) });
    return { order_id, token: (r['token'] as number | undefined) ?? null };
  }
  /** the whole bill paid at `mode` by Sana and closed (one split) */
  async function pay(order_id: string, mode: string, reference = 'UX0001') {
    const ref = { order_id };
    const b = await billOf(ref);
    const s = b.splits.find((x) => x.state === 'open')!;
    let amount = b.totals_by_mode?.find((t) => t.mode_id === mode)?.total_minor ?? s.balance_minor;
    const add = (a: number) =>
      sana.command('AddPayment', { bill_ref: ref, split_no: s.split_no, mode_id: mode, direction: 'in', amount_minor: a, expected_due_minor: a, ...(mode === 'cash' ? { tendered_minor: a } : { reference }) });
    let r = await add(amount);
    const now = (r.body.error?.details as { due_minor?: number } | undefined)?.due_minor;
    if (r.status === 409 && now !== undefined) r = await add((amount = now));
    if (r.status >= 300) throw new Error(`AddPayment ${order_id}: ${JSON.stringify(r.body.error)}`);
    const after = await billOf(ref);
    const sp = after.splits.find((x) => x.split_no === s.split_no)!;
    await sana.ok('CloseSplit', { bill_ref: ref, split_no: s.split_no, expected_total_minor: mode === 'cash' ? sp.totals.cash.total_minor : sp.totals.digital.total_minor });
  }
  /** cooked by the kitchen, then the Pass's Ready (Kashif) */
  async function readyAtPass(order_id: string) {
    await cookOrders(owner, [order_id], stations);
    const r = await kashif.command('MarkReadyToServe', { order_id, point_id: st.point_id });
    if (r.status >= 300 && r.body.error?.code !== 'ITEM_WRONG_STAGE') throw new Error(`MarkReadyToServe ${order_id} → ${r.status} ${JSON.stringify(r.body.error)}`);
  }
  /** the Pass hands the order's ready lines (or all) to `receiver` */
  async function handOver(order_id: string, receiver: Staff, order_item_ids?: string[]) {
    await kashif.ok('Handover', { order_id, point_id: st.point_id, receiver_staff_id: receiver.staff_id, ...(order_item_ids === undefined ? {} : { order_item_ids }) });
  }
  /** every live item / unit line of the order not yet served (02b part_of units included) */
  async function unserved(order_id: string): Promise<string[]> {
    const v = await view(order_id);
    return v.lines.filter((l) => l.line_kind !== 'deal' && l.line_kind !== 'option_child' && !['served', 'removed', 'voided', 'returned'].includes(l.stage ?? '')).map((l) => l.order_item_id);
  }
  async function dine(table: string, lines: Lines, who: Staff, party = 4, seating?: string): Promise<{ order_id: string; seating_id: string }> {
    let seating_id = seating;
    if (seating_id === undefined) seating_id = (await who.ok('OpenTable', { table_id: st.tables[table]!, party_size: party }))['seating_id'] as string;
    const order_id = oid(table);
    await who.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id: st.tables[table]!, seating_id, lines: lineIds(order_id, lines) });
    return { order_id, seating_id };
  }

  // ---------------------------------------------------------------- off the Pass: 4 wallet payments To verify
  const wallets: Array<[string, Lines, string, string]> = [
    ['Sadia', [['Chicken Boti', 1], ['Naan', 2]], 'easypaisa', 'EP7731002'],
    ['Naveed', [['White Karahi', 1], ['Naan', 3]], 'jazzcash', 'JC4410087'],
    ['Rabia', [['Reshmi Kabab ×6', 1], ['Lassi — Salted', 1]], 'raast', 'RA9902215'],
    ['Faisal', [['Chicken Tikka', 2], ['Soft drink', 1]], 'easypaisa', 'EP7731019'],
  ];
  for (const [name, lines, mode, ref] of wallets) {
    const t = await token(`W-${name}`, lines, name);
    await pay(t.order_id, mode, ref);
    await readyAtPass(t.order_id);
    // the Pass's "Handed to customer" (03b §3.4: one MarkServed with customer_handover) → the card leaves the Pass
    // (a line of quantity n is n unit lines: the ids come from order-view, every unit not yet served)
    await kashif.ok('MarkServed', { lines: [{ order_id: t.order_id, order_item_ids: await unserved(t.order_id) }], customer_handover: true });
    log(`Token ${t.token} (${name}) paid by ${mode} ${ref}, handed to the customer → To verify`);
  }

  // ---------------------------------------------------------------- the Pass cards
  // Token D first: Ready early, so it is "not collected" (late) by the end of the seed (ready window 60 s)
  const tD = await token('TK-D', [['Seekh Kabab ×6', 1], ['Naan', 2]], 'Kamran');
  await pay(tD.order_id, 'cash');
  await readyAtPass(tD.order_id);
  log(`Token ${tD.token} (Kamran) READY, not collected → late after 60 s`);

  const tA = await token('TK-A', [['Malai Boti', 1], ['Chicken Tikka', 1], ['Roghni Naan', 3]], 'Ayesha');
  await pay(tA.order_id, 'cash');
  log(`Token ${tA.token} (Ayesha) paid cash, cooking`);

  const tB = await token('TK-B', [['Mutton Karahi — Half', 1], ['Naan', 4]], 'Hamid');
  await sana.command('PrintTakeawaySlip', { order_id: tB.order_id, reason: 'pay_later' });
  log(`Token ${tB.token} (Hamid) PAY LATER, cooking`);

  const tC = await token('TK-C', [['Soft drink', 2], ['Kheer', 2], ['Mineral water', 1]], 'Usman');
  await pay(tC.order_id, 'cash');
  log(`Token ${tC.token} (Usman) COUNTER ONLY, paid`);

  // Token E: paid; its Malai Boti returned (Sana asks, Rehan approves) and refunded in cash → a refunded line
  const tE = await token('TK-E', [['Malai Boti', 1], ['Chicken Karahi — Half', 1], ['Naan', 3]], 'Hina');
  await pay(tE.order_id, 'cash');
  {
    const inv = (await billOf({ order_id: tE.order_id })).splits.find((s) => s.invoice !== null)!.invoice!.invoice_id;
    const asked = await sana.ok('ReturnFromInvoice', { invoice_id: inv, lines: [{ order_item_id: `${tE.order_id}-L0`, units: 1 }], reason_code: 'quality' });
    const pending = asked['pending'] as { alert_id: string; return_id?: string } | undefined;
    if (pending !== undefined) await approve(pending.alert_id);
    const return_id = pending?.return_id ?? (asked['return_id'] as string | undefined);
    if (return_id !== undefined) {
      const r = await sana.command('RecordReturnRefund', { return_id });
      if (r.status >= 300) console.warn(`  ! RecordReturnRefund: ${r.status} ${JSON.stringify(r.body.error)} (the return is approved; refund it at the desk)`);
    } else console.warn('  ! no return_id in the ReturnFromInvoice result: refund it at the desk (To refund)');
  }
  log(`Token ${tE.token} (Hina) Malai Boti REFUNDED, the rest cooking`);

  // T6: a 15-line family round (Handi, Tandoor, BBQ, Karahi, Sides, Drinks, Desserts)
  await dine('T6', [
    ['Chicken Handi', 1], ['Mix Sabzi', 1], ['Daal Mash', 1], ['Naan', 6], ['Garlic Naan', 2], ['Roghni Naan', 2],
    ['Seekh Kabab ×6', 1], ['Malai Boti', 1], ['Chicken Karahi — Full', 1], ['Raita', 2], ['Salad', 1],
    ['Lassi — Sweet', 3], ['Soft drink', 2], ['Kheer', 2], ['Gulab Jamun ×2', 1],
  ], bilal, 6);
  log('T6 family round, 15 lines, cooking');

  // T3: cooked and Ready at the Pass (not handed over)
  const t3 = await dine('T3', [['Chicken Handi', 1], ['Naan', 3], ['Raita', 1]], owais, 3);
  await readyAtPass(t3.order_id);
  log('T3 READY at the Pass');

  // T1: round 1 handed over to Bilal; round 2 sent, cooking → the card keeps showing
  const t1 = await dine('T1', [['Paye', 1], ['Kulcha', 3], ['Chai', 2]], bilal, 2);
  await readyAtPass(t1.order_id);
  await handOver(t1.order_id, bilal);
  log('T1 HANDED OVER to Bilal, not served yet → the card still shows');

  // T2: a round cooking; Owais asks to comp its Chicken Tikka (waits for a manager)
  const t2 = await dine('T2', [['Chicken Tikka', 1], ['Daal Chana', 1], ['Naan', 4], ['Soft drink', 2]], owais, 4);
  const comp = await owais.ok('CompLine', { order_item_id: `${t2.order_id}-L0`, units: 1, reason_code: 'quality' });
  log(`T2 cooking; comp request ${String(comp['alert_id'] ?? '(raised)')} waiting`);

  // ---------------------------------------------------------------- off the Pass: T7 eaten, bill asked, discount asked
  const t7 = await dine('T7', [['Chicken Karahi — Half', 1], ['Naan', 4], ['Raita', 1]], bilal, 4);
  await readyAtPass(t7.order_id);
  await handOver(t7.order_id, bilal);
  await bilal.ok('MarkServed', { lines: [{ order_id: t7.order_id, order_item_ids: await unserved(t7.order_id) }] }); // eaten: off the Pass
  await bilal.ok('RequestBill', { table_id: st.tables['T7']!, seating_id: t7.seating_id });
  await sana.ok('ApplyDiscount', { bill_ref: { seating_id: t7.seating_id }, kind: 'amount', value: 200_00, reason_code: 'regular_customer' });
  log('T7 bill asked; Rs 200 discount waiting for a manager');

  // ---------------------------------------------------------------- money: petty cash (recorded), cash drop (waits)
  {
    const r = await sana.ok('RecordPettyCash', { kind: 'out', amount_minor: 350_00, category_id: 'supplies', paid_to: 'Corner shop', note: 'Ice and lemons' });
    const pending = r['pending'] as { alert_id: string } | undefined;
    if (pending !== undefined) await approve(pending.alert_id); // over Sana's limit → Imran approves it now, so 3 stay
    log('petty cash Rs 350 (Supplies) recorded');
  }
  const drop = await sana.ok('RecordPettyCash', { kind: 'drop', amount_minor: 2_000_00, bag_no: 'B-7' });
  log(`cash drop Rs 2,000 (bag B-7) waiting (${String((drop['pending'] as { alert_id?: string } | undefined)?.alert_id ?? '?')})`);

  // ---------------------------------------------------------------- check
  const { requests } = await imran.query<{ requests: Array<{ kind?: string; state?: string | null }> }>('requests-to-answer');
  const waiting = requests.filter((r) => (r.state ?? 'open') === 'open');
  log(`approvers' requests: ${waiting.length} request(s) waiting (${waiting.map((r) => r.kind ?? '?').join(', ')})`);
  for (const id of [tA, tB, tC, tD, tE].map((t) => t.order_id)) await view(id); // every token readable

  writeJson(SAVED, { tokenA: tA.order_id, tokenD: tD.order_id, tokenE: tE.order_id, t1: t1.order_id, t2: t2.order_id, t3: t3.order_id, t7: t7.order_id });
  for (const s of [kashif, imran, sana, bilal, owais, owner]) await s.logout();
  console.log(`seed-rush (kit ${KIT_ID.toUpperCase()}): done. Pass http://localhost:${3311 + PORT_OFFSET}/staff/#/pass (Kashif 9999) · Imran's phone http://localhost:${3305 + PORT_OFFSET}/staff/#/manager (Imran 2222); the seed's own Pass / approvals: ${KIT_ID === 'b' ? 'the AUDIT devices (Tahir, Rehan)' : 'Kashif / Imran, signed out again'}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
