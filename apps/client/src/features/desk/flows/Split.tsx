import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { modeDueOf, type BillRef, type SetSplitsPayload, type Totals } from '../../billing/contracts';
import { dt, DtText } from '../i18n';
import { Ico, Kbd, Money, Num, Rs } from '../parts';
import { RowTitle } from '../Rail';
import { methodName } from '../PayCol';
import type { DeskMethod } from '../keymap';
import type { DeskBill, DeskSplit, PaymentModeRow } from '../data/types';
import { SegLocal, Sheet } from './parts';
import { groupBillLines } from '../../billing/parts';
import { t as i18n } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { isWeighed, qtyText } from '../../../i18n/line-qty';

// 05 v1.0.43 DU-15 (frames SplitSheet, SplitItems, SplitPay, SplitUrdu; gen/frames_flows.py `split_*`): Split in one
// tap — Equal (chips 2 – 6) · By items (a person number per line, unpaid units only, DG-10) · By amount; then the
// people in turn, each with their own method and Paid. Amounts on the person cards are the hub's split totals; the
// sheet's preview before "Split into n" shares the hub's bill totals by the v1.0.36 rule (whole rupees, the last
// person takes the remainder) — the hub's SetSplits answer replaces it.
// ⚠️ 05 v1.0.86 QA23-2 (QA21-20 back): with the hub's read (`preview`, GET /queries/split-preview — SetSplits' own
// quote) the people's figures ARE the hub's: the absorber rule is applied when the quote is shown, so "Card Rs 607"
// shown is the Rs 607 charged (T7 read 606 here, then charged 607). While it is read: no figure (never a guess). The
// v1.0.36 division below stays only for a shell with no such read.

export type SplitMode = 'eq' | 'items' | 'amt';

/** the v1.0.36 share of a minor total: whole rupees each, the last takes the remainder (⚠️ 05 v1.0.86 QA23-2: only
 *  without the hub's quote) */
export function shares(total: number, n: number): number[] {
  const each = Math.floor(total / n / 100) * 100;
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? each : total - each * (n - 1)));
}

/** a bill's open totals (cash / digital): the hub's figures of its open split. ⚠️ 05 v1.0.114 BD-6 (08e QA P9-79): "Change
 *  split" opens this sheet on a bill split already: ALL its open people, never person 1's share alone */
function billTotals(b: DeskBill): { cash: Totals; digital: Totals } {
  const open = b.splits.filter((x) => x.state === 'open');
  const s = wholeBill({ ...b, splits: open.length > 0 ? open : b.splits }).splits[0]!;
  return { cash: s.totals.cash, digital: s.totals.digital };
}

/** one row of the items split: a line's unpaid units, in chunks of ceil(units / people) (frame: Naan ×2 three times).
 *  A split line's parts (`part_of`, 05 v1.0.33 STAB-5) are one line here as on the bill column (billing/parts.ts
 *  `groupBillLines`, the bill screen's rule); a chunk names the parts it takes, one unit each (build-shots A-3).
 *  ⚠️ 05 v1.0.91 QA26-1: EVERY live unit is in a row — the hub refuses a plan that leaves one out (§3.8
 *  `units_missing`): a comped line (was skipped: T6's free Reshmi Kabab, 422 and no word), a part-comped line (its paid
 *  units were skipped with it), a deal's parts and an option child (they ride on their line's row, whole). */
export interface ItemRow {
  key: string;
  order_item_id: string;
  name: string;
  units: number;
  amount: number;
  /** the plan lines of this chunk: a part line's ids with units 1, else the line with the chunk's units (+ the
   *  line's deal parts / option children, whole: ⚠️ 05 v1.0.91 QA26-1) */
  parts: Array<{ order_item_id: string; units: number }>;
  /** ⚠️ 05 v1.0.94 D7G-1: a weighed line's weight ("1.25 kg"), shown after its name; absent = a piece line */
  weight?: string;
  /** ⚠️ 05 v1.0.91 QA26-1: a free (Rs 0, comped) line — never picked, placed by `placeOf` */
  free?: true;
  /** ⚠️ 05 v1.0.91 QA26-1: a free row's anchor — the first paid row of the same line (its other units / parts); null = none */
  with?: string | null;
  /** ⚠️ 05 v1.0.91 QA26-1: the names of the deal parts / option children that go with this row */
  riders?: string[];
}

/** a line's units no closed split invoiced and none returned (DG-10 `closed_units`, DB-25 `returned_units`) */
const openOf = (x: DeskBill['lines'][number]): number => x.units - (x.closed_units ?? 0) - (x.returned_units ?? 0);

export function itemRows(b: DeskBill, people: number): ItemRow[] {
  const out: ItemRow[] = [];
  // ⚠️ 05 v1.0.91 QA26-1: a deal part / option child rides on its line when that line still has units to place
  const open = new Set(b.lines.filter((x) => openOf(x) > 0).map((x) => x.order_item_id));
  const riders = new Map<string, Array<DeskBill['lines'][number]>>();
  for (const x of b.lines) {
    const pid = x.parent_order_item_id ?? null;
    if (pid === null || !open.has(pid) || openOf(x) <= 0) continue;
    riders.set(pid, [...(riders.get(pid) ?? []), x]);
  }
  const riding = new Set([...riders.values()].flat().map((x) => x.order_item_id));
  const firstPaid = new Map<string, string>(); // part_of → the key of its first paid row
  for (const { line: l, parts } of groupBillLines(b.lines.filter((x) => !riding.has(x.order_item_id)))) {
    // DG-10: only the units no closed split has invoiced (`lines[].closed_units`, additive; absent = 0)
    const pool = parts.map((x) => ({ order_item_id: x.order_item_id, units: openOf(x) })).filter((x) => x.units > 0);
    const left = pool.reduce((a, x) => a + x.units, 0);
    if (left <= 0) continue;
    const rides = parts.flatMap((x) => riders.get(x.order_item_id) ?? []);
    const extra = rides.map((x) => ({ order_item_id: x.order_item_id, units: openOf(x) }));
    const names = rides.length === 0 ? {} : { riders: [...new Set(rides.map((x) => x.name))] };
    // a free line (Rs 0, comped) and a line with riders move whole: one row (§3.8 deal whole, option with its parent)
    const free = l.base_minor === 0 && l.tags.includes('comp');
    const wt = isWeighed(l) ? qtyText(l) : null; // ⚠️ 05 v1.0.94 D7G-1
    const weight = wt === null ? {} : { weight: wt };
    if (free || rides.length > 0) {
      const key = `${l.order_item_id}#0`;
      const anchor = free ? (l.part_of != null ? (firstPaid.get(l.part_of) ?? null) : null) : null;
      out.push({ key, order_item_id: l.order_item_id, name: l.name, units: left, amount: l.base_minor, parts: [...pool, ...extra], ...(free ? { free: true as const, with: anchor } : {}), ...names, ...weight });
      if (!free && l.part_of != null && !firstPaid.has(l.part_of)) firstPaid.set(l.part_of, key);
      continue;
    }
    const per = Math.max(1, Math.ceil(left / people));
    let given = 0;
    let i = 0;
    while (given < left) {
      const u = Math.min(per, left - given);
      const take: ItemRow['parts'] = [];
      for (let need = u; need > 0; ) {
        const head = pool[0]!;
        const n = Math.min(need, head.units);
        take.push({ order_item_id: head.order_item_id, units: n });
        head.units -= n;
        need -= n;
        if (head.units === 0) pool.shift();
      }
      const key = `${l.order_item_id}#${i++}`;
      if (l.part_of != null && !firstPaid.has(l.part_of)) firstPaid.set(l.part_of, key);
      out.push({ key, order_item_id: l.order_item_id, name: l.name, units: u, amount: Math.round((l.base_minor * u) / l.units), ...weight, parts: take });
      given += u;
    }
  }
  // a free part listed before its paid parts: its anchor is the paid row of the same split line
  for (const r of out) {
    if (r.free !== true || r.with != null) continue;
    const pof = b.lines.find((x) => x.order_item_id === r.order_item_id)?.part_of ?? null;
    r.with = pof === null ? null : (firstPaid.get(pof) ?? null);
  }
  return out;
}

/**
 * ⚠️ 05 v1.0.91 QA26-1: THE person of each row — a picked row its pick (1–people), a free row its anchor's person (the
 * person who has the line's other units) or person 1 when it has none; undefined = not placed yet. The sheet's rows,
 * its "n not placed" count and the plan it sends all read this, so what is shown is what is sent.
 */
export function placeOf(rows: readonly ItemRow[], picked: Readonly<Record<string, number>>, people: number): Map<string, number | undefined> {
  const at = (k: string | undefined): number | undefined => {
    const p = k === undefined ? undefined : picked[k];
    return p === undefined || p > people ? undefined : p;
  };
  return new Map(rows.map((r) => [r.key, r.free === true ? (r.with != null ? at(r.with) : 1) : at(r.key)]));
}

/** ⚠️ 05 v1.0.91 QA26-1: the items plan of the rows as placed (`placeOf`); null while a row is not placed */
export function itemsPlan(rows: readonly ItemRow[], place: ReadonlyMap<string, number | undefined>): Array<{ split_no: number; lines: Array<{ order_item_id: string; units: number }> }> | null {
  if (rows.some((r) => place.get(r.key) === undefined)) return null;
  const by = new Map<number, Map<string, number>>();
  for (const r of rows) {
    const k = place.get(r.key)!;
    const m = by.get(k) ?? new Map<string, number>();
    for (const x of r.parts) m.set(x.order_item_id, (m.get(x.order_item_id) ?? 0) + x.units);
    by.set(k, m);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, m], i) => ({ split_no: i + 1, lines: [...m.entries()].map(([order_item_id, units]) => ({ order_item_id, units })) }));
}

/** ⚠️ 05 v1.0.86 QA23-2: the hub's quote of an equal split of n — each share by cash and by card; null = not read */
export type SplitPreviewFn = (n: number) => Promise<Array<{ cash_minor: number; digital_minor: number }> | null>;

/** ⚠️ 05 v1.0.86 QA23-2: THE people's figures of the Equal sheet — the hub's quote when there is a read (null while it
 *  is out), else the v1.0.36 division */
export function equalFigures(t: { cash: Totals; digital: Totals }, n: number, hub: { n: number; shares: Array<{ cash_minor: number; digital_minor: number }> | null } | null, hasPreview: boolean): { cash: number[]; card: number[] } | null {
  if (!hasPreview) return { cash: shares(t.cash.total_minor, n), card: shares(t.digital.total_minor, n) };
  if (hub === null || hub.n !== n || hub.shares === null || hub.shares.length !== n) return null;
  return { cash: hub.shares.map((x) => x.cash_minor), card: hub.shares.map((x) => x.digital_minor) };
}

export function SplitSheet({ bill, billRef, onCancel, onSplit, busy, preview, err = null }: { bill: DeskBill; billRef?: BillRef; onCancel: () => void; onSplit: (p: SetSplitsPayload) => void; busy: boolean; /** ⚠️ 05 v1.0.86 QA23-2 */ preview?: SplitPreviewFn; /** ⚠️ 05 v1.0.91 QA26-1: the hub's reason for a refused split, shown in the sheet */ err?: ReactNode }) {
  const [mode, setMode] = useState<SplitMode>('eq');
  const [n, setN] = useState(2);
  const [placed, setPlaced] = useState<Record<string, number>>({});
  const [amts, setAmts] = useState<string[]>([]);
  const t = billTotals(bill);
  const [hub, setHub] = useState<{ n: number; shares: Array<{ cash_minor: number; digital_minor: number }> | null } | null>(null);
  // the quote is re-read when the count or the bill's totals change (a round added while the sheet is open)
  const quoteKey = `${n}:${t.cash.total_minor}:${t.digital.total_minor}`;
  useEffect(() => {
    if (preview === undefined) return;
    let live = true;
    setHub(null);
    void preview(n).then((r) => live && setHub({ n, shares: r }));
    return () => {
      live = false;
    };
  }, [quoteKey]); // n and the totals are in the key
  const figs = equalFigures(t, n, hub, preview !== undefined);
  const rows = useMemo(() => itemRows(bill, n), [bill, n]);
  // ⚠️ 05 v1.0.91 QA26-1: one placement rule (`placeOf`) for the rows, the count and the plan
  const place = placeOf(rows, placed, n);
  const unplaced = rows.filter((r) => r.free !== true && place.get(r.key) === undefined).length;
  // ⚠️ 05 v1.0.50 QD-3 (R3-3): a merged seating with no bill row yet (T4 + T5) splits by the ref it was opened with —
  // the sheet sent nothing when the bill had no id
  const ref: BillRef | null = bill.bill_id !== null ? { bill_id: bill.bill_id } : (billRef ?? null);

  const typed = Array.from({ length: n - 1 }, (_, i) => Number((amts[i] ?? '').replace(/\D/g, '') || '0') * 100);
  const last = t.cash.total_minor - typed.reduce((a, x) => a + x, 0);
  const amtOk = typed.every((x) => x > 0) && last > 0;

  const go = () => {
    if (ref === null || busy) return;
    if (mode === 'eq') return onSplit({ bill_ref: ref, mode: 'equal', n });
    if (mode === 'items') {
      const plan = unplaced > 0 ? null : itemsPlan(rows, place);
      if (plan === null) return;
      return onSplit({ bill_ref: ref, mode: 'items', splits: plan });
    }
    if (!amtOk) return;
    return onSplit({ bill_ref: ref, mode: 'amount', splits: [...typed, last].map((share_minor, i) => ({ split_no: i + 1, share_minor })) });
  };

  const chips = (
    <div className="dk-fld">
      <label>{dt('split.people')}</label>
      <div className="dk-chips">
        {[2, 3, 4, 5, 6].map((k) => (
          <button key={k} type="button" className={k === n ? 'is-sel' : ''} dir="ltr" onClick={() => setN(k)}>
            {k}
          </button>
        ))}
      </div>
    </div>
  );

  let body: ReactNode;
  let ready = true;
  let goLabel: ReactNode = (
    <>
      <Ico n="split" />
      <DtText k="split.go" v={{ n: <Num>{n}</Num> }} /> <Kbd k="Enter" />
    </>
  );
  if (mode === 'eq')
    body = (
      <>
        {chips}
        <div className="dk-people">
          {Array.from({ length: n }, (_, i) => (
            <div key={i} className="dk-person" {...(figs === null ? { 'data-split-quoting': '' } : {})}>
              <span className="dk-person__n" dir="ltr">
                {i + 1}
              </span>
              <div>
                <b>
                  <DtText k="split.person" v={{ n: <Num>{i + 1}</Num> }} />
                </b>
                {figs !== null && (
                  <small>
                    {dt('pay.cash')} <Rs m={figs.cash[i]!} /> · {dt('pay.card')} <Rs m={figs.card[i]!} />
                  </small>
                )}
              </div>
              {figs !== null && <Money m={figs.cash[i]!} />}
            </div>
          ))}
        </div>
        <div className="tk-hint">
          <Ico n="info" cls="ico ico--sm" />
          <DtText k="split.sub" v={{ n: <Rs m={t.cash.total_minor} /> }} />
        </div>
      </>
    );
  else if (mode === 'items') {
    ready = unplaced === 0;
    if (!ready) goLabel = dt('split.place_first');
    body = (
      <>
        {chips}
        <div className="tk-hint">
          <Ico n="info" cls="ico ico--sm" />
          {dt('split.drag')}
        </div>
        <div className="dk-lines dk-u2-flat">
          {rows.map((r) => {
            const p = place.get(r.key);
            const name = (
              <span className="n">
                {r.name}
                {r.weight !== undefined ? ` · ${r.weight}` : r.units > 1 ? ` ×${r.units}` : ''}
                {r.riders !== undefined && <small className="dk-u2-riders"> · {r.riders.join(', ')}</small>}
              </span>
            );
            // ⚠️ 05 v1.0.91 QA26-1: a free (comped) line is listed "Free" and placed by itself — with the person who has
            // its other units, else person 1 (never a pick, never a blocker)
            if (r.free === true)
              return (
                <div key={r.key} className="dk-ln dk-u2-split dk-u2-free" data-split-free={r.order_item_id}>
                  {name}
                  <span className="dk-u2-freetag">{dt('bill.tag.comp')}</span>
                  <span className="dk-u2-freewith">
                    {p !== undefined ? fill(i18n('billing.desk.split_free_with'), { n: String(p) }) : fill(i18n('billing.desk.split_free_goes'), { item: rows.find((x) => x.key === r.with)?.name ?? '' })}
                  </span>
                </div>
              );
            return (
              <div key={r.key} className={`dk-ln dk-u2-split${p === undefined ? ' dk-u2-unplaced' : ''}`}>
                {name}
                <Money m={r.amount} />
                <div className="dk-chips dk-u2-gap6">
                  {Array.from({ length: n }, (_, i) => i + 1).map((k) => (
                    <button key={k} type="button" className={`dk-u2-pn${p === k ? ' is-sel' : ''}`} dir="ltr" onClick={() => setPlaced((x) => ({ ...x, [r.key]: k }))}>
                      {k}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {unplaced > 0 && (
          <div className="dk-why">
            <Ico n="warn" />
            <DtText k="split.unplaced" v={{ n: <Num>{unplaced}</Num> }} />
          </div>
        )}
      </>
    );
  } else {
    ready = amtOk;
    body = (
      <>
        {chips}
        <div className="dk-people">
          {Array.from({ length: n }, (_, i) => (
            <div key={i} className="dk-person">
              <span className="dk-person__n" dir="ltr">
                {i + 1}
              </span>
              <div>
                <b>
                  <DtText k="split.person" v={{ n: <Num>{i + 1}</Num> }} />
                </b>
                {i === n - 1 && (
                  <small>
                    <DtText k="split.last" v={{ n: <Rs m={Math.max(0, last)} /> }} />
                  </small>
                )}
              </div>
              {i < n - 1 ? (
                <span className="dk-in">
                  <input className="money" dir="ltr" inputMode="numeric" aria-label={dt('split.person', { n: String(i + 1) })} placeholder="Rs 0" value={amts[i] ?? ''} onChange={(e) => { const v = e.currentTarget.value; setAmts((a) => { const x = [...a]; x[i] = v; return x; }); }} />
                </span>
              ) : (
                <Money m={Math.max(0, last)} />
              )}
            </div>
          ))}
        </div>
        <div className="tk-hint">
          <Ico n="info" cls="ico ico--sm" />
          <DtText k="split.sub" v={{ n: <Rs m={t.cash.total_minor} /> }} />
        </div>
      </>
    );
  }

  return (
    <Sheet
      title={dt('split.title')}
      sub={
        <>
          <RowTitle r={bill} />
          {bill.waiter_name !== null && <> · {bill.waiter_name}</>}
        </>
      }
      width={mode === 'items' ? 900 : 820}
      onClose={onCancel}
      foot={
        <>
          {/* ⚠️ 05 v1.0.91 QA26-1: a refused split says why, in the footer beside the button that was tapped (always in view) */}
          {err !== null && (
            <span className="dk-why dk-why--danger dk-u2-needs" role="alert" data-split-err="">
              <Ico n="warn" />
              {err}
            </span>
          )}
          <button type="button" className="tk-btn tk-btn--lg" onClick={onCancel}>
            {dt('common.cancel')}
          </button>
          <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready && !busy ? {} : { 'aria-disabled': true as const })} onClick={go} data-split-go>
            {goLabel}
          </button>
        </>
      }
    >
      <SegLocal<SplitMode>
        items={[
          ['eq', dt('split.equal')],
          ['items', dt('split.items')],
          ['amt', dt('split.amount')],
        ]}
        sel={mode}
        onSel={setMode}
      />
      {body}
    </Sheet>
  );
}

/** frames_flows.py `split_people`: done (paid · method) · paying now · waiting */
export function SplitPeople({ bill, method, dueNow, modeId = null }: { bill: DeskBill; method: DeskMethod | null; dueNow: number | null; /** ⚠️ 05 v1.0.76 QA17 NIT 38: the picked method's mode */ modeId?: string | null }) {
  const open = bill.splits.find((s) => s.state === 'open');
  return (
    <div className="dk-people">
      {bill.splits.map((s) => {
        const done = s.state === 'closed';
        const now = s === open;
        const paid = s.payments.reduce((a, x) => a + (x.direction === 'in' ? x.amount_minor : -x.amount_minor), 0);
        const how = [...new Set(s.payments.map((x) => methodName({ mode_id: x.mode_id, name: x.mode_name }) /* ⚠️ 05 v1.0.76 QA17-20 */))].join(' + ');
        // ⚠️ 05 v1.0.76 QA17 NIT 38: a person waiting reads the picked method's figure too (one method, as "N people left")
        const waitDue = method === null || modeId === null ? null : modeDueOf(s, modeId, 'in');
        const amount = done ? paid : now && method !== null && dueNow !== null ? dueNow : (waitDue ?? s.dues?.cash_due_minor ?? s.totals.cash.total_minor);
        return (
          <div key={s.split_no} className={`dk-person${done ? ' dk-person--done' : ''}${now ? ' is-sel' : ''}`} data-person={s.split_no}>
            <span className="dk-person__n">{done ? <Ico n="check" /> : <Num>{s.split_no}</Num>}</span>
            <div>
              <b>
                <DtText k="split.person" v={{ n: <Num>{s.split_no}</Num> }} />
              </b>
              <small>{done ? dt('split.paid_by', { n: how }) : now ? dt('split.now') : dt('split.waiting')}</small>
            </div>
            <Money m={amount} />
          </div>
        );
      })}
    </div>
  );
}

/** "2 people left · Rs 4,206" + Change split. ⚠️ 05 v1.0.55 QA5-33 (R5-33): ONE method's figures — every person left
 *  at the cash figure (was the person paying now at the picked method + the others in cash: a card share + a cash
 *  share, "Rs 777" on T9) */
export function SplitLeft({ bill, onChange, leftMinor, method = null }: { bill: DeskBill; dueNow?: number | null; onChange: () => void; /** ⚠️ 05 v1.0.57 P3 (R6-26): the footer's Left (the hub summary's, its method) */ leftMinor?: number; /** ⚠️ 05 v1.0.77 QA17-F4: the picked method, named after the figure */ method?: DeskMethod | null }) {
  const open = bill.splits.filter((s) => s.state === 'open');
  const left = leftMinor ?? open.reduce((a, s) => a + (s.dues?.cash_due_minor ?? s.totals.cash.total_minor), 0);
  // ⚠️ 05 v1.0.77 QA17-F4 (QA17 NIT 38 label): a method picked → "2 people left · Rs 3,998 by card"; none → the cash
  // figure, no method named
  const by = method === null ? null : method === 'qr' ? dt('pay.qr') : dt(method === 'cash' ? 'pay.cash' : 'pay.card').toLowerCase();
  return (
    <div className="row dk-u2-between">
      <span>
        {by === null ? <DtText k="split.left" v={{ n: <Num>{open.length}</Num>, m: <Rs m={left} /> }} /> : <DtText k="split.left_by" v={{ n: <Num>{open.length}</Num>, m: <Rs m={left} />, method: by }} />}
      </span>
      {bill.splits.every((s) => s.state === 'open') && (
        <button type="button" className="tk-btn" onClick={onChange}>
          <Ico n="split" />
          {dt('split.undo')}
        </button>
      )}
    </div>
  );
}

export const isSplit = (b: DeskBill) => b.splits.length > 1;

/** the whole bill's totals while it is split (the bill column shows the whole bill, frame SplitPay): Σ of the hub's
 *  split totals, field by field */
export function wholeBill(b: DeskBill): DeskBill {
  if (!isSplit(b)) return b;
  const sum = (pick: (s: DeskSplit) => Totals): Totals => {
    const list = b.splits.map(pick);
    const first = list[0]!;
    return {
      subtotal_minor: list.reduce((a, x) => a + x.subtotal_minor, 0),
      discount_minor: list.reduce((a, x) => a + x.discount_minor, 0),
      service_charge_minor: list.reduce((a, x) => a + x.service_charge_minor, 0),
      taxes: first.taxes.map((tx, i) => ({ ...tx, base_minor: list.reduce((a, x) => a + (x.taxes[i]?.base_minor ?? 0), 0), tax_minor: list.reduce((a, x) => a + (x.taxes[i]?.tax_minor ?? 0), 0) })),
      rounding_minor: list.reduce((a, x) => a + x.rounding_minor, 0),
      total_minor: list.reduce((a, x) => a + x.total_minor, 0),
    };
  };
  const cash = sum((s) => s.totals.cash);
  const digital = sum((s) => s.totals.digital);
  const whole: DeskSplit = { ...b.splits[0]!, split_no: 1, state: 'open', payments: [], totals: { cash, digital, as_paid: cash }, balance_minor: 0 };
  return { ...b, splits: [whole] };
}

/** the whole bill's total at a mode's class (the "Total by card" row while split) */
export const wholeAt = (b: DeskBill, mode: PaymentModeRow | null): number | null => {
  if (mode === null) return null;
  const w = wholeBill(b).splits[0]!.totals;
  return mode.payment_class === 'cash' ? w.cash.total_minor : w.digital.total_minor;
};
