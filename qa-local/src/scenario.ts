/// <reference types="node" />
import { cookOrders, Staff, type HubCtx } from './api';
import { PORTS, SCENARIO_FILE, pinOf, setupState, wallNow, writeJson } from './env';

// QA-only scenarios, seeded ONLY through the hub's real commands over HTTP (00 §6.3 envelope), each by the person who
// would do it, signed in with their PIN on their own pre-paired device (as e2e/desk-shots/desk-scene.ts does):
//   fresh    — day not started, no shift
//   ready    — Arsalan starts the day; Sana opens her shift on Counter 1 (drawer) with Rs 5,000
//   rush     — ready + open bills of every kind, waiting requests, wallet payments To verify, paid-today bills
//   dayclose — rush, then the requests answered, wallet payments verified, every bill paid, Card · HBL total typed

const st = setupState();
const ctx: HubCtx = { base: `http://127.0.0.1:${PORTS.hub}`, tenant_id: st.tenant_id, branch_id: st.branch_id };
const dev = (key: string) => ({ token: st.devices[key]!.token, device_id: st.devices[key]!.device_id });
const person = (name: string, device: string) => new Staff(ctx, name, st.staff[name]!, pinOf(name), dev(device)).signIn();
const item = (name: string) => {
  const id = st.items[name];
  if (id === undefined) throw new Error(`no item ${name}`);
  return id;
};

/** [item, quantity, kitchen note?] (QA17: an Urdu kitchen note for the KDS / kitchen slip / receipt check) */
type Lines = Array<[string, number, string?]>;
/** the seeded Urdu kitchen note (less chilli) */
const URDU_NOTE = 'مرچ کم';
interface Bill {
  label: string;
  kind: string;
  order_ids: string[];
  ref: { seating_id: string } | { order_id: string };
  token: number | null;
  state: string;
  note?: string;
}
const bills: Bill[] = [];
let n = 0;
const oid = (p: string) => `QA-${p.replace(/\W/g, '')}-${wallNow().toString(36)}-${++n}`;
const lineIds = (order_id: string, lines: Lines) =>
  lines.map(([name, quantity, note], i) => ({ order_item_id: `${order_id}-L${i}`, item_id: item(name), quantity, ...(note === undefined ? {} : { kitchen_note: note }) }));

interface BillRead {
  bill_id: string | null;
  splits: Array<{
    split_no: number;
    state: string;
    balance_minor: number;
    totals: { cash: { total_minor: number }; digital: { total_minor: number } };
    payments: Array<{ direction: string; amount_minor: number }>;
    invoice: { invoice_id: string; invoice_ref?: string } | null;
  }>;
  totals_by_mode?: Array<{ mode_id: string; total_minor: number }>;
  lines: Array<{ order_item_id: string; units: number; part_of?: string | null; name: string }>;
}

async function main(): Promise<void> {
  const which = process.argv[2] ?? 'fresh';
  const summary: Record<string, unknown> = { scenario: which, bills };
  if (which === 'fresh') return writeJson(SCENARIO_FILE, summary);

  // ---------------------------------------------------------------- ready
  const owner = await person('Arsalan', 'counter2');
  await owner.ok('OpenBusinessDay', {});
  const sana = await person('Sana', 'counter1');
  await sana.ok('OpenShift', { float_minor: 5_000_00, as_drawer: true });
  if (which === 'ready') {
    await sana.logout();
    await owner.logout();
    return writeJson(SCENARIO_FILE, summary);
  }

  // ---------------------------------------------------------------- rush
  const bilal = await person('Bilal', 'tablet1');
  const owais = await person('Owais', 'tablet2');
  const cardMethod: Record<string, number> = {}; // 05 v1.0.50 S1: per card method

  const tableOf = (name: string) => st.tables[name]!;
  async function dineIn(label: string, tables: string[], lines: Lines, who: Staff, party = 4): Promise<Bill> {
    const [first, ...rest] = tables.map(tableOf);
    const opened = await who.ok('OpenTable', { table_id: first!, party_size: party });
    const seating_id = opened['seating_id'] as string;
    for (const t of rest) await who.ok('MergeTables', { into_table_id: first!, into_seating_id: seating_id, table_id: t, table_seating_id: null });
    const order_id = oid(label);
    await who.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id: first!, seating_id, lines: lineIds(order_id, lines) });
    const b: Bill = { label, kind: 'dine-in', order_ids: [order_id], ref: { seating_id }, token: null, state: 'open' };
    bills.push(b);
    return b;
  }
  async function askBill(b: Bill, who: Staff, tables: string[]) {
    await who.ok('RequestBill', { table_id: tableOf(tables[0]!), seating_id: (b.ref as { seating_id: string }).seating_id });
    b.state = 'bill asked';
  }
  async function key(label: string, lines: Lines, o: { name?: string; phone?: string; plate?: string }, who: Staff): Promise<Bill> {
    const order_id = oid(label);
    const extra =
      o.plate !== undefined
        ? { order_type: 'parking', parking: { car_number: o.plate, car_type: 'sedan', ...(o.phone === undefined ? {} : { phone: o.phone }) } }
        : { order_type: 'takeaway', takeaway: { ...(o.name === undefined ? {} : { customer_name: o.name }), ...(o.phone === undefined ? {} : { phone: o.phone }) } };
    const r = await who.ok('SubmitOrder', { order_id, ...extra, lines: lineIds(order_id, lines) });
    const token = (r['token'] as number | undefined) ?? null;
    // the kiosk prints the pay-later token slip after Send (02b-TK; the app calls it, not SubmitOrder)
    await who.command('PrintTakeawaySlip', { order_id, reason: 'pay_later' });
    const b: Bill = { label: o.plate ?? (token === null ? label : `Token ${token}`), kind: o.plate !== undefined ? 'parking' : 'takeaway', order_ids: [order_id], ref: { order_id }, token, state: 'pay later' };
    bills.push(b);
    return b;
  }
  /**
   * the kitchen made every line, then the Pass's Ready (the Owner): a key is then asked (DB-13); a void needs a made
   * line. ⚠️ 03b v1.0.23 KQ1-2: Ready no longer forces a Done, so the lines are cooked first (Start / Done as each one
   * fires, cookOrders); only the order's sent (not held) item lines are readied.
   */
  async function ready(b: Bill) {
    await cookOrders(owner, b.order_ids, Object.values(st.stations));
    for (const order_id of b.order_ids) {
      const view = await owner.query<{ held?: boolean; lines: Array<{ order_item_id: string; line_kind: string; stage: string | null }> }>(`order-view?order_id=${encodeURIComponent(order_id)}`);
      if (view.held === true) continue;
      const ids = view.lines.filter((l) => l.line_kind !== 'deal' && l.line_kind !== 'option_child' && l.stage === 'done').map((l) => l.order_item_id);
      if (ids.length === 0) continue;
      // QA17: no order_item_ids = every line at the Pass. A Counter ("Ready at once", 01a CS-2) line never reaches the
      // Pass, so naming it is ITEM_WRONG_STAGE; an order of Counter lines only has nothing at the Pass (same code)
      const r = await owner.command('MarkReadyToServe', { order_id, point_id: st.point_id });
      if (r.status >= 300 && r.body.error?.code !== 'ITEM_WRONG_STAGE') throw new Error(`MarkReadyToServe ${order_id} → ${r.status} ${JSON.stringify(r.body.error)}`);
      // QA2 R2-24: a dine-in table that is eating has its food served (every unit: 02b part_of groups, D1-1)
      if (b.kind === 'dine-in') await owner.ok('MarkServed', { lines: [{ order_id, order_item_ids: ids }] });
    }
    if (b.kind !== 'dine-in') b.state = 'ready, at counter';
  }
  const billOf = (b: Bill) => {
    const [k, v] = Object.entries(b.ref)[0]!;
    return sana.query<BillRead>(`bill?${k}=${encodeURIComponent(v)}`);
  };
  /** one split paid in full at `mode` (Sana on Counter 1), closed */
  async function pay(b: Bill, mode: string, o: { split_no?: number; reference?: string } = {}) {
    const bill = await billOf(b);
    const s = bill.splits.find((x) => x.state === 'open' && (o.split_no === undefined || x.split_no === o.split_no))!;
    const due = bill.splits.length === 1 ? (bill.totals_by_mode?.find((t) => t.mode_id === mode)?.total_minor ?? s.balance_minor) : mode === 'cash' ? s.totals.cash.total_minor : s.totals.digital.total_minor;
    const paid = s.payments.reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
    const add = (amount: number) =>
      sana.command('AddPayment', {
        bill_ref: b.ref,
        split_no: s.split_no,
        mode_id: mode,
        direction: 'in',
        amount_minor: amount,
        expected_due_minor: amount,
        ...(mode === 'cash' ? { tendered_minor: amount } : { reference: o.reference ?? 'QA1234' }),
      });
    let amount = due - paid;
    let r = await add(amount);
    const now = (r.body.error?.details as { due_minor?: number } | undefined)?.due_minor;
    if (r.status === 409 && now !== undefined) {
      amount = now;
      r = await add(amount);
    }
    if (r.status >= 300) throw new Error(`AddPayment ${b.label}: ${JSON.stringify(r.body.error)}`);
    if (mode === 'card' || mode === 'card_meezan') cardMethod[mode] = (cardMethod[mode] ?? 0) + amount;
    const after = await billOf(b);
    const sp = after.splits.find((x) => x.split_no === s.split_no)!;
    await sana.ok('CloseSplit', { bill_ref: b.ref, split_no: s.split_no, expected_total_minor: mode === 'cash' ? sp.totals.cash.total_minor : sp.totals.digital.total_minor });
  }
  async function payAll(b: Bill, mode: string, o: { reference?: string } = {}) {
    for (;;) {
      const bill = await billOf(b);
      if (!bill.splits.some((x) => x.state === 'open')) break;
      await pay(b, mode, o);
    }
    b.state = `paid (${mode})`;
  }

  // --- 10 paid-today bills (cash, card, wallet; one reprinted), paid first so they read as earlier
  const paidPlan: Array<[string, string[] | null, Lines, string, string?]> = [
    ['T1', ['T1'], [['Chicken Karahi — Half', 1], ['Naan', 4], ['Raita', 1]], 'cash'],
    ['T3', ['T3'], [['Seekh Kabab ×6', 1], ['Roghni Naan', 3], ['Soft drink', 2]], 'card'],
    ['Token-paid-1', null, [['Chicken Tikka', 2], ['Naan', 2]], 'cash'],
    ['T6', ['T6'], [['Mutton Karahi — Half', 1], ['Naan', 4], ['Salad', 1]], 'card_meezan'],
    ['Token-paid-2', null, [['Halwa Puri', 2], ['Chai', 2]], 'easypaisa'],
    ['T8', ['T8'], [['Daal Mash', 1], ['Naan', 3], ['Lassi — Sweet', 2]], 'cash'],
    ['LEC 2210', null, [['Malai Boti', 1], ['Mineral water', 1]], 'card'],
    ['T10', ['T10'], [['Paye', 2], ['Kulcha', 4], ['Chai', 2]], 'jazzcash'],
    ['Token-paid-3', null, [['Kheer', 2], ['Gulab Jamun ×2', 1]], 'cash'],
    ['T13', ['T13'], [['Chicken Karahi — Full', 1], ['Naan', 6], ['Soft drink', 4]], 'cash'],
  ];
  const paidToday: Bill[] = [];
  const walkIn = ['Faisal', 'Hina', 'Tariq']; // the paid-today tokens' customer names (real-looking, generic)
  for (const [label, tables, lines0, mode] of paidPlan) {
    const lines = lines0.filter(([, q]) => q > 0);
    const b = tables !== null ? await dineIn(label, tables, lines, bilal) : label.startsWith('L') ? await key(label, lines, { plate: label }, sana) : await key(label, lines, { name: walkIn.shift() ?? 'Faisal' }, sana);
    // 05-desk QA1 F24: a paid-today bill's food was made (its slips done), so 03a never sends "running late" for it
    await ready(b);
    await payAll(b, mode, { reference: mode.startsWith('card') ? `C${String(paidToday.length).padStart(5, '0')}` : `W${paidToday.length}00001` });
    b.state = `paid today (${mode})`;
    paidToday.push(b);
  }
  // the paid-today wallet payments already checked by Nadia (manager, Counter 2): only 3 stay in To verify
  {
    const nadia = await person('Nadia', 'counter2');
    for (const b of paidToday.filter((x) => /easypaisa|jazzcash|raast/.test(x.state))) {
      const bill = await billOf(b);
      for (const s of bill.splits) for (const pay of s.payments as unknown as Array<{ payment_id: string }>) await nadia.ok('VerifyPayment', { payment_id: pay.payment_id, outcome: 'verified' });
      b.note = 'wallet payment verified by Nadia';
    }
    await nadia.logout();
  }
  // one reprint (T13's receipt)
  const t13 = await billOf(paidToday[9]!);
  const invoice = t13.splits[0]?.invoice?.invoice_id;
  if (invoice !== undefined) {
    await sana.ok('PrintBillDocument', { doc: 'receipt', ref_id: invoice });
    paidToday[9]!.note = 'receipt reprinted';
  }

  // --- 3 wallet payments waiting in To verify (Easypaisa, JazzCash, Raast)
  const verify: Array<[string, Lines, string]> = [
    ['Token-verify-1', [['Chicken Boti', 1], ['Naan', 2]], 'easypaisa'],
    ['Token-verify-2', [['White Karahi', 1], ['Naan', 3]], 'jazzcash'],
    ['Token-verify-3', [['Reshmi Kabab ×6', 1], ['Lassi — Salted', 1]], 'raast'],
  ];
  const toVerify: Bill[] = [];
  const walletNames = ['Sadia', 'Naveed', 'Rabia']; // real-looking first names, no placeholders
  for (const [label, lines, mode] of verify) {
    const b = await key(label, lines, { name: walletNames[toVerify.length]! }, sana);
    await ready(b); // F24: made before paid
    await payAll(b, mode, { reference: `TX${toVerify.length + 1}000${toVerify.length + 7}` });
    b.state = `paid by ${mode} — To verify`;
    toVerify.push(b);
  }

  // --- open bills (the desk's list)
  const open: Bill[] = [];
  const asked = async (label: string, tables: string[], lines: Lines, who: Staff, party = 4) => {
    const b = await dineIn(label, tables, lines, who, party);
    // QA2 R2-24 / R2-34: a table that asked for its bill has eaten — its food was made (no late slips, no lines
    // still to be sent to the kitchen after it is paid)
    await ready(b);
    await askBill(b, who, tables);
    open.push(b);
    return b;
  };
  await asked('T2', ['T2'], [['Chicken Karahi — Full', 1], ['Naan', 6], ['Raita', 2], ['Soft drink', 3]], bilal);
  await asked('T7', ['T7'], [['Chicken Karahi — Full', 1], ['Seekh Kabab ×6', 1], ['Naan', 6], ['Raita', 2], ['Paye', 1], ['Soft drink', 4]], bilal);
  const t9 = await asked('T9', ['T9'], [['Chai', 2], ['Halwa Puri', 1]], owais);
  t9.note = 'Chai Rs 110: cash total lands on .64 → rounds';
  const merged = await asked('T4 + T5', ['T4', 'T5'], [['Paye', 1], ['Seekh Kabab ×6', 1], ['Naan', 7], ['Raita', 2], ['Soft drink', 1]], owais, 8);
  merged.note = 'merged tables';
  // a part-paid split: T11 split by items, split 1 paid in cash
  const t11 = await asked('T11', ['T11'], [['Seekh Kabab ×6', 1], ['Naan', 4], ['Daal Chana', 1], ['Raita', 1]], bilal);
  {
    const view = await billOf(t11);
    const byName = (name: string) => view.lines.filter((l) => l.name === name).map((l) => ({ order_item_id: l.order_item_id, units: l.units }));
    await sana.ok('SetSplits', { bill_ref: t11.ref, mode: 'items', splits: [{ split_no: 1, lines: [...byName('Seekh Kabab ×6'), ...byName('Naan')] }, { split_no: 2, lines: [...byName('Daal Chana'), ...byName('Raita')] }] });
    await pay(t11, 'cash', { split_no: 1 });
    t11.state = 'part paid (split 1 of 2 paid in cash)';
  }
  // a void waiting for a manager (T12: Sana voids 1 Seekh once the kitchen made it)
  const t12 = await asked('T12', ['T12'], [['Seekh Kabab ×6', 2], ['Naan', 4], ['Soft drink', 2]], owais); // made in asked()
  {
    const view = await billOf(t12);
    const seekh = view.lines.find((l) => l.name === 'Seekh Kabab ×6')!;
    await sana.ok('VoidItems', { order_id: t12.order_ids[0]!, reason_code: 'customer_changed_mind', lines: [{ order_item_id: seekh.order_item_id, units: 1, disposition: 'wastage' }] });
    t12.state = 'bill asked — void waiting for a manager';
  }
  // a discount waiting for a manager (Family 2: Rs 500 off, regular customer)
  const fam2 = await asked('Family 2', ['Family 2'], [['Mutton Karahi — Full', 1], ['Chicken Karahi — Full', 1], ['Roghni Naan', 10], ['Lassi — Sweet', 6], ['Kheer', 4]], bilal, 10);
  await sana.ok('ApplyDiscount', { bill_ref: fam2.ref, kind: 'amount', value: 500_00, reason_code: 'regular_customer' });
  fam2.state = 'bill asked — discount waiting for a manager';
  // more dine-in, bill not asked yet
  const seated = await dineIn('T14', ['T14'], [['Chicken Handi', 1], ['Mix Sabzi', 1], ['Garlic Naan', 4]], owais);
  await ready(seated); // QA2 R2-24: eating = served
  seated.state = 'eating (no bill asked)';
  // S6b (02b v1.0.38): Owais holds a second round (2 × Paye) on T14's open bill — on the bill as held lines, not sent
  // to the kitchen until Send to kitchen (desk / tablet) or Paid
  {
    const order_id = oid('T14-held');
    const seating_id = (seated.ref as { seating_id: string }).seating_id;
    await owais.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableOf('T14'), seating_id, hold: true, lines: lineIds(order_id, [['Paye', 2]]) });
    seated.order_ids.push(order_id);
    seated.state = 'eating (no bill asked) — held round: 2 × Paye from Owais, not sent to the kitchen';
  }
  open.push(seated);
  const fam1 = await dineIn('Family 1', ['Family 1'], [['Chicken Karahi — Half', 2], ['Naan', 8], ['Salad', 2]], bilal, 8);
  await ready(fam1); // QA2 R2-24: eating = served
  fam1.state = 'eating (no bill asked)';
  open.push(fam1);
  // QA17: Family 1's second round, still COOKING, with an Urdu kitchen note ("مرچ کم" = less chilli) on a Chicken Karahi
  // (every table is in use, so a round on a seated table): check it on the Kitchen screen (:3306, the Karahi KDS), the
  // Karahi kitchen slip (no Urdu on paper: "NOTE IN URDU — SEE SCREEN") and Family 1's receipt once paid
  {
    const order_id = oid('Family1-urdu');
    const seating_id = (fam1.ref as { seating_id: string }).seating_id;
    await bilal.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableOf('Family 1'), seating_id, lines: lineIds(order_id, [['Chicken Karahi — Half', 1, URDU_NOTE], ['Naan', 2]]) });
    fam1.order_ids.push(order_id);
    fam1.state = `eating — round 2 COOKING: Chicken Karahi — Half with the Urdu kitchen note "${URDU_NOTE}" (Kitchen screen :3306) + 2 Naan`;
  }
  // takeaway, pay at counter (made ready → at the desk), one still cooking
  for (const [name, lines] of [
    ['Kamran', [['Seekh Kabab ×6', 1], ['Naan', 4]]],
    ['Ayesha', [['Chicken Tikka', 2], ['Soft drink', 2]]],
    ['Usman', [['Daal Mash', 1], ['Naan', 2], ['Lassi — Salted', 1]]],
  ] as Array<[string, Lines]>) {
    const b = await key(`TK-${name}`, lines.filter(([, q]) => q > 0), { name, phone: '0300 1234567' }, sana);
    await ready(b);
    open.push(b);
  }
  const cooking = await key('TK-cooking', [['Mutton Karahi — Half', 1], ['Naan', 3]], { name: 'Hamid' }, sana);
  cooking.state = 'pay later, still cooking';
  open.push(cooking);
  // parking (car hop): two at the counter, one cooking
  for (const plate of ['LEA 4471', 'LEB 118']) {
    const b = await key(plate, [['Chicken Tikka', 1], ['Soft drink', 2], ['Naan', 2]], { plate }, sana);
    await ready(b);
    open.push(b);
  }
  const park3 = await key('LED 909', [['Malai Boti', 1], ['Kashmiri Chai', 2]], { plate: 'LED 909' }, sana);
  park3.state = 'pay later, still cooking';
  open.push(park3);
  // T7's check bill printed
  await sana.ok('PrintCheckBill', { bill_ref: bills.find((b) => b.label === 'T7')!.ref });
  bills.find((b) => b.label === 'T7')!.note = 'check bill printed';

  if (which === 'dayclose') {
    // Imran answers the void and the discount on his phone, verifies the wallet payments; every open bill paid
    const imran = await person('Imran', 'imranPhone');
    const { requests } = await imran.query<{ requests: Array<{ alert_id: string; state?: string | null; can_answer: boolean; answers?: string[] }> }>('requests-to-answer');
    for (const r of requests.filter((x) => x.can_answer && (x.state ?? 'open') === 'open')) {
      await imran.ok('AnswerRequest', { alert_id: r.alert_id, decision: (r.answers ?? []).includes('accept') ? 'accept' : 'approve', method: 'pin', pin: pinOf('Imran') });
    }
    for (const b of toVerify) {
      const bill = await billOf(b);
      const pid = (bill.splits[0]!.payments[0] as unknown as { payment_id: string }).payment_id;
      await imran.ok('VerifyPayment', { payment_id: pid, outcome: 'verified' }).catch((e: unknown) => console.warn(`verify ${b.label}: ${(e as Error).message}`));
      b.state = b.state.replace('To verify', 'verified');
    }
    await imran.logout();
    // the open tickets are all made, then paid (cash / both card methods)
    let i = 0;
    for (const b of open) {
      await ready(b).catch((e: unknown) => console.warn(`ready ${b.label}: ${(e as Error).message}`));
      const mode = i % 3 === 1 ? (i % 2 === 0 ? 'card' : 'card_meezan') : 'cash';
      await payAll(b, mode, { reference: `D${String(i).padStart(5, '0')}` });
      i += 1;
    }
    // Card · HBL settled by Nadia (manager; its batch total as the bank's machine printed it); Card · Meezan left untyped
    const nadia = await person('Nadia', 'counter2');
    await nadia.ok('RecordCardSettlement', { mode_id: 'card', typed_total_minor: cardMethod['card'] ?? 0 });
    await nadia.logout();
    summary['card_settled'] = { card_hbl: cardMethod['card'] ?? 0, card_meezan_untyped: cardMethod['card_meezan'] ?? 0 };
  }
  // the sheet's numbers: each bill's invoice number(s) and Rs amounts, read back from the hub's own bill view
  for (const b of bills) {
    const v = await billOf(b);
    const mode = (m: string) => v.totals_by_mode?.find((t) => t.mode_id === m)?.total_minor ?? null;
    const paid = v.splits.flatMap((s) => s.payments).reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
    Object.assign(b, { invoices: v.splits.map((s) => s.invoice?.invoice_ref).filter((x): x is string => x != null), open_cash_minor: mode('cash'), open_card_minor: mode('card'), paid_minor: paid });
  }
  for (const s of [sana, bilal, owais, owner]) await s.logout();
  writeJson(SCENARIO_FILE, summary);
  console.log(`scenario ${which}: ${bills.length} bills seeded`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
