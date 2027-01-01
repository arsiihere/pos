import { describe, expect, it } from 'vitest';
import { doorMoney, type DoorMoneyInput, type DoorMoneyResult } from './door-money.js';

// ⚠️ 12r v0.9 §3.7a, §6.4 step 3 (R8, R8b as far as they are pure)
const rs = (rupees: number) => rupees * 100;
const NO_SHORT = { minor: 0, repaid_minor: 0, used_minor: 0, open_minor: 0 };

/** D12: Rs 1,740 in cash, Rs 1,580 by JazzCash; booked as Owais's cash on the same trip; Rs 1,580 seen. */
function d12(over: Partial<DoorMoneyInput> = {}): DoorMoneyInput {
  return {
    seen_minor: rs(1580), already_to_customer_minor: 0, key: 'settled', ticked: null, cover: 'rider_cash', cash_minor: rs(1740), due_minor: rs(1580),
    same_settle_trip: true, cash_back_done: false, short: NO_SHORT, cash_whose: null, ...over,
  };
}
const nothing = (state_after: 'closed' | 'settled'): DoorMoneyResult =>
  ({ ask_whose: false, to: null, cash_minor: 0, short_used_minor: 0, covered_minor: 0, state_after, customer_owed_after_minor: 0 });
const customer = (rupees: number, state_after: 'closed' | 'settled' = 'closed'): DoorMoneyResult => ({ ...nothing(state_after), to: 'customer', cash_minor: rs(rupees) });
const rider = (rupees: number, more: Partial<DoorMoneyResult> = {}): DoorMoneyResult => ({ ...nothing('closed'), to: 'rider', cash_minor: rs(rupees), ...more });
const ASK: DoorMoneyResult = { ...nothing('closed'), ask_whose: true };
const short = (minor: number, open: number, repaid = 0, used = 0) => ({ minor: rs(minor), repaid_minor: rs(repaid), used_minor: rs(used), open_minor: rs(open) });

describe('[12r §3.7a] doorMoney, row by row', () => {
  it('[row 1] ticked, seen = due: nothing is owed', () => {
    expect(doorMoney(d12({ ticked: { due_minor: rs(1580) }, cover: 'other' }))).toEqual(nothing('settled'));
  });

  it('[row 2] ticked, seen > due: the customer gets the difference, once', () => {
    const seen = d12({ ticked: { due_minor: rs(1580) }, cover: 'other', seen_minor: rs(1780) });
    expect(doorMoney(seen)).toEqual(customer(200, 'settled'));
    expect(doorMoney({ ...seen, already_to_customer_minor: rs(200) })).toEqual(nothing('settled'));
  });

  it('[row 4] came back or cancelled: the customer gets what was seen, whatever else is known', () => {
    for (const key of ['came_back', 'cancelled'] as const) {
      expect(doorMoney(d12({ key, cover: 'none' }))).toEqual(customer(1580));
      expect(doorMoney(d12({ key, seen_minor: rs(1570) }))).toEqual(customer(1570));
    }
  });

  it('[row 4] paid at the counter or before dispatch, or nothing was due: the customer gets what was seen', () => {
    expect(doorMoney(d12({ cover: 'other', cash_minor: 0 }))).toEqual(customer(1580));
    expect(doorMoney(d12({ cover: 'none', cash_minor: 0, due_minor: 0 }))).toEqual(customer(1580));
  });

  it('[row 6] booked as his cash: he gets all of it back, not the wallet price', () => {
    expect(doorMoney(d12())).toEqual(rider(1740));
  });

  it('[row 6, 12-Q68] too little was sent: his cash minus only what is missing', () => {
    expect(doorMoney(d12({ seen_minor: rs(1570) }))).toEqual(rider(1730));
  });

  it('[row 6] his unpaid short comes off, and closes what is still open of it', () => {
    const took = (used: number, covered: number) => ({ short_used_minor: rs(used), covered_minor: rs(covered) });
    expect(doorMoney(d12({ short: short(1740, 1740) }))).toEqual(rider(0, took(1740, 1740)));
    expect(doorMoney(d12({ short: short(1740, 0) }))).toEqual(rider(0, took(1740, 0))); // taken as a loss
    expect(doorMoney(d12({ short: short(1740, 0, 1740) }))).toEqual(rider(1740)); // repaid
    expect(doorMoney(d12({ short: short(1740, 740) }))).toEqual(rider(0, took(1740, 740))); // Rs 1,000 written off
    expect(doorMoney(d12({ short: short(100, 100) }))).toEqual(rider(1640, took(100, 100))); // short on D10
    expect(doorMoney(d12({ seen_minor: rs(1280), short: short(300, 300) }))).toEqual(rider(1140, took(300, 300)));
  });

  it('[row 6] two payments of one settle use its short once', () => {
    const first = doorMoney(d12({ short: short(2000, 2000) }));
    expect(first).toEqual(rider(0, { short_used_minor: rs(1740), covered_minor: rs(1740) }));
    expect(doorMoney(d12({ short: short(2000, 260, 0, 1740) }))).toEqual(rider(1480, { short_used_minor: rs(260), covered_minor: rs(260) }));
  });

  it('[row 6] never below 0', () => {
    expect(doorMoney(d12({ cash_minor: rs(100), seen_minor: rs(1000), short: short(50, 50) }))).toEqual(rider(0));
  });

  it('[row 6b] too much was sent: the rider his cash, then the customer Rs 200', () => {
    expect(doorMoney(d12({ seen_minor: rs(1780) }))).toEqual(rider(1740, { state_after: 'settled', customer_owed_after_minor: rs(200) }));
    expect(doorMoney(d12({ seen_minor: rs(1780), cash_back_done: true, ticked: { due_minor: rs(1580) } }))).toEqual(customer(200, 'settled'));
  });

  it('[row 7] already covered, or the cash went back once: he paid twice', () => {
    expect(doorMoney(d12({ cover: 'other' }))).toEqual(customer(1580));
    for (const cover of ['rider_cash', 'desk_cash', 'none'] as const) expect(doorMoney(d12({ cover, cash_back_done: true }))).toEqual(customer(1580));
  });

  it("[row 8] an earlier trip, another settle's cash: the manager answers", () => {
    const row8 = d12({ same_settle_trip: false, short: short(100, 100) });
    expect(doorMoney(row8)).toEqual(ASK);
    expect(doorMoney({ ...row8, cash_whose: 'customer' })).toEqual(customer(1580));
    expect(doorMoney({ ...row8, cash_whose: 'rider' })).toEqual(rider(1640, { short_used_minor: rs(100), covered_minor: rs(100) }));
  });

  it('[row 9] taken off its bill: open, another wallet, or cash', () => {
    expect(doorMoney(d12({ cover: 'none', cash_minor: 0 }))).toEqual(nothing('closed'));
    expect(doorMoney(d12({ cover: 'other', cash_minor: 0 }))).toEqual(customer(1580));
    const cash = d12({ cover: 'desk_cash', seen_minor: rs(1570), short: short(300, 300) });
    expect(doorMoney(cash)).toEqual(ASK);
    expect(doorMoney({ ...cash, cash_whose: 'customer' })).toEqual(customer(1570));
    expect(doorMoney({ ...cash, cash_whose: 'rider' })).toEqual(rider(1730)); // no short: this cash is of no settle
  });

  it('[v0.10] too much was already given back, then the payment left the bill: that part is never paid again', () => {
    const back = d12({ seen_minor: rs(1780), already_to_customer_minor: rs(200), cover: 'desk_cash' });
    expect(doorMoney({ ...back, cash_whose: 'customer' })).toEqual(customer(1580));
    expect(doorMoney({ ...back, cash_whose: 'rider' })).toEqual(rider(1740)); // and nothing more for the customer
    expect(doorMoney({ ...back, cover: 'other' })).toEqual(customer(1580));
    expect(doorMoney({ ...back, cover: 'other', already_to_customer_minor: rs(1780) })).toEqual(nothing('closed'));
  });

  it('[row 10] nobody recorded it: the same rows, as if the tap had come late', () => {
    expect(doorMoney(d12({ key: 'cancelled', cover: 'none', cash_minor: 0 }))).toEqual(customer(1580));
    expect(doorMoney(d12({ key: 'came_back', cover: 'none', cash_minor: 0 }))).toEqual(customer(1580));
    expect(doorMoney(d12())).toEqual(rider(1740));
    expect(doorMoney(d12({ same_settle_trip: false }))).toEqual(ASK);
  });
});

/** mulberry32: fixed seeds, no dependency */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInput(r: () => number): DoorMoneyInput {
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const upTo = (n: number) => Math.floor(r() * (n + 1));
  const due = r() < 0.05 ? 0 : 1 + upTo(rs(3000));
  const seen = Math.max(1, r() < 0.35 ? due : due + upTo(rs(800)) - rs(400));
  const minor = r() < 0.4 ? 0 : upTo(rs(3000));
  // written off or lost counts as unpaid: open ≤ short − repaid, and what was used is no longer open
  const repaid_minor = r() < 0.5 ? 0 : upTo(minor);
  const used_minor = r() < 0.6 ? 0 : upTo(minor - repaid_minor);
  const ticked = r() < 0.15 ? { due_minor: r() < 0.5 ? seen : upTo(seen) } : null;
  return {
    seen_minor: seen,
    already_to_customer_minor: r() < 0.5 ? 0 : upTo(ticked === null ? seen : seen - ticked.due_minor),
    key: pick(['settled', 'settled', 'settled', 'settled', 'came_back', 'cancelled']),
    ticked,
    cover: pick(['rider_cash', 'rider_cash', 'desk_cash', 'none', 'other']),
    cash_minor: r() < 0.7 ? Math.round(due * 1.1) : upTo(rs(3000)),
    due_minor: due,
    same_settle_trip: r() < 0.6,
    cash_back_done: r() < 0.15,
    short: { minor, repaid_minor, used_minor, open_minor: r() < 0.5 ? minor - repaid_minor - used_minor : upTo(minor - repaid_minor - used_minor) },
    cash_whose: pick([null, 'customer', 'rider']),
  };
}

/** Only the first wrong input is reported, with the input: `expect` once per input is too slow for 100,000. */
function firstWrong(seed: number, n: number, wrong: (i: DoorMoneyInput) => string | null): string | null {
  const r = rng(seed);
  for (let k = 0; k < n; k++) {
    const i = randomInput(r);
    const why = wrong(i);
    if (why !== null) return `${why}: ${JSON.stringify(i)} -> ${JSON.stringify(doorMoney(i))}`;
  }
  return null;
}

describe('[12r §3.7a] doorMoney, what always holds', () => {
  it.each([1, 2, 3, 4])('seed %i: nobody gets too much, a short is used once, an answer ends the question', (seed) => {
    expect(firstWrong(seed, 25_000, (i) => {
      const m = doorMoney(i);
      const unpaid = i.short.minor - i.short.repaid_minor - i.short.used_minor;
      const amounts = [m.cash_minor, m.short_used_minor, m.covered_minor, m.customer_owed_after_minor];
      if (amounts.some((x) => !Number.isInteger(x) || x < 0)) return 'negative or not whole paisa';
      if (m.to === 'rider' && m.cash_minor + m.short_used_minor > i.cash_minor) return 'the rider gets more than the cash booked';
      if (m.to === 'rider' && i.cash_back_done) return 'the cash goes back twice';
      if (m.short_used_minor > unpaid) return 'more short used than is unpaid';
      if (m.covered_minor > i.short.open_minor || m.covered_minor > m.short_used_minor) return 'more debt closed than is open or used';
      if ((m.to === 'customer' ? m.cash_minor : 0) + m.customer_owed_after_minor + i.already_to_customer_minor > i.seen_minor) return 'the customer gets more than was seen';
      if (m.to === null && amounts.some((x) => x !== 0)) return 'an amount for nobody';
      if (m.ask_whose && m.to !== null) return 'asks and pays';
      if (m.to === 'customer' && m.cash_minor === 0) return 'a customer return of 0';
      if (i.cash_whose !== null && m.ask_whose) return 'asks again';
      return null;
    })).toBeNull();
  });
});

/**
 * A second implementation, from the text of §3.7a only: first the row is named, then the "Owed" column is read. It
 * shares no code with doorMoney.
 */
function fromTheText(i: DoorMoneyInput): DoorMoneyResult {
  type Row = '1' | '2' | '4' | '6' | '7' | '8' | '9 open' | '9 cash';
  let row: Row;
  if (i.ticked) row = i.seen_minor > i.ticked.due_minor ? '2' : '1';
  else if (i.key === 'came_back' || i.key === 'cancelled') row = '4';
  else if (i.cash_back_done) row = '7'; // "or its cash already went back to a rider"
  else {
    switch (i.cover) {
      case 'other': row = '7'; break;
      case 'none': row = i.due_minor > 0 ? '9 open' : '4'; break; // "or had nothing due"
      case 'desk_cash': row = '9 cash'; break;
      case 'rider_cash': row = i.same_settle_trip ? '6' : '8'; break;
    }
  }
  const out = (to: DoorMoneyResult['to'], cash: number, used: number, covered: number, state: 'closed' | 'settled', later: number, ask = false): DoorMoneyResult =>
    ({ ask_whose: ask, to, cash_minor: cash, short_used_minor: used, covered_minor: covered, state_after: state, customer_owed_after_minor: later });
  if (row === '1' || row === '9 open') return out(null, 0, 0, 0, row === '1' ? 'settled' : 'closed', 0);
  if (row === '2') {
    const left = i.seen_minor - i.ticked!.due_minor - i.already_to_customer_minor;
    return left > 0 ? out('customer', left, 0, 0, 'settled', 0) : out(null, 0, 0, 0, 'settled', 0);
  }
  const seenLeft = i.seen_minor - i.already_to_customer_minor; // v0.10: "minus what the customer already got back"
  const whose = row === '4' || row === '7' ? 'customer' : row === '6' ? 'rider' : i.cash_whose;
  if (whose === null) return out(null, 0, 0, 0, 'closed', 0, true);
  if (whose === 'customer') return out(seenLeft > 0 ? 'customer' : null, seenLeft, 0, 0, 'closed', 0);
  // the rider: "the cash booked − what is missing − his unpaid short of that settle. Never below 0"
  let left = i.cash_minor;
  if (seenLeft < i.due_minor) left -= i.due_minor - seenLeft;
  if (left < 0) left = 0;
  let used = 0;
  if (row !== '9 cash') {
    let neverBrought = i.short.minor;
    neverBrought -= i.short.repaid_minor;
    neverBrought -= i.short.used_minor;
    used = neverBrought > left ? left : neverBrought;
  }
  const covered = used > i.short.open_minor ? i.short.open_minor : used;
  const tooMuch = seenLeft > i.due_minor;
  return out('rider', left - used, used, covered, tooMuch ? 'settled' : 'closed', tooMuch ? seenLeft - i.due_minor : 0);
}

const same = (a: DoorMoneyResult, b: DoorMoneyResult) => a.ask_whose === b.ask_whose && a.to === b.to && a.cash_minor === b.cash_minor && a.short_used_minor === b.short_used_minor
  && a.covered_minor === b.covered_minor && a.state_after === b.state_after && a.customer_owed_after_minor === b.customer_owed_after_minor;

describe('[12r R8b] doorMoney against a second implementation from the text', () => {
  it('120,000 random inputs, every row reached, no difference', () => {
    const reached = new Set<string>();
    expect(firstWrong(2026, 120_000, (i) => {
      const want = fromTheText(i);
      reached.add(i.ticked ? 'ticked' : i.key !== 'settled' ? 'row 4' : `${i.cover} ${i.same_settle_trip} ${i.cash_back_done} ${i.cash_whose}`);
      return same(doorMoney(i), want) ? null : `want ${JSON.stringify(want)}`;
    })).toBeNull();
    expect(reached.size).toBe(2 + 4 * 2 * 2 * 3);
  });
});
