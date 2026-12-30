import type { SupplierLineWire } from '@pos/events';
import type { ReactNode } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { day, figure, happened, named, rs } from './format';
import { unitWord } from '../../i18n/units';
import './styles';

// 14 v0.3 §3.10 (K-11; pictures 36, 37): a supplier's statement, one row per line, and one line opened. The balance is
// the hub's, row by row; nothing is summed here. The device and the owner app show the same.

/** P-40: an advance has its own word and colour, never a minus */
export function Balance({ minor, strong = false }: { minor: number; strong?: boolean }) {
  if (minor < 0) return <span className="kh-grn kh-nw">{fill(t('kh.advance_of'), { amount: rs(minor) })}</span>;
  return strong ? <b className="kh-nw">{rs(minor)}</b> : <span className="kh-nw">{rs(minor)}</span>;
}

/** the amount a line is about: what it moved, or the balance both sides agreed (it moves nothing, P-36) */
export function Moved({ line }: { line: SupplierLineWire }) {
  return line.kind === 'agreed' && line.amount_minor !== null ? <Balance minor={line.amount_minor} /> : <>{rs(line.debt_minor)}</>;
}

export interface StatementData {
  from: string;
  before_minor: number;
  rows: readonly SupplierLineWire[];
}

function notes(r: SupplierLineWire): string[] {
  const out: string[] = [];
  if (r.amount_written !== null) out.push(fill(t('kh.amount_written_on'), { day: day(r.amount_written.written_on) }));
  if (r.written_on !== null) out.push(fill(t('kh.written_on'), { day: day(r.written_on) }));
  if (r.added_after) out.push(t('kh.agree.added_after'));
  if (r.undone) out.push(t('kh.undone'));
  return out;
}

export function StatementTable({ data, onOpen }: { data: StatementData; onOpen: (line: SupplierLineWire) => void }) {
  return (
    <div className="kh-stmbox">
      <table className="kh-stm">
        <thead>
          <tr>
            <th>{t('kh.col.date')}</th>
            <th>{t('kh.col.what')}</th>
            <th className="n">{t('kh.col.up')}</th>
            <th className="n">{t('kh.col.down')}</th>
            <th className="n">{t('kh.col.balance')}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="is-head" data-before={data.before_minor}>
            <td className="kh-nw">{day(data.from)}</td>
            <td>{fill(t('kh.before'), { day: day(data.from) })}</td>
            <td className="n is-empty" />
            <td className="n is-empty" />
            <td className="n">
              <Balance minor={data.before_minor} strong />
            </td>
          </tr>
          {data.rows.map((r) => (
            <tr key={r.line_id} className={r.undone ? 'is-gone' : undefined} data-line={r.line_id}>
              <td className="kh-nw">{day(r.date)}</td>
              <td>
                <button type="button" className="kh-stm__o" onClick={() => onOpen(r)}>
                  <span className="kh-stm__t">{happened(r)}</span>
                </button>
                {notes(r).map((n) => (
                  <small key={n}>{n}</small>
                ))}
              </td>
              <Side minor={r.debt_minor > 0 ? r.debt_minor : null} label={t('kh.col.up')} />
              <Side minor={r.debt_minor < 0 ? r.debt_minor : null} label={t('kh.col.down')} />
              <td className="n">
                <Balance minor={r.balance_minor} strong />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Side({ minor, label }: { minor: number | null; label: string }) {
  if (minor === null) return <td className="n is-empty" />;
  return (
    <td className="n">
      <span className="kh-lbl">{label} </span>
      <span className="kh-stm__a kh-nw">{figure(minor)}</span>
    </td>
  );
}

export const qty = (i: { qty_num: number; qty_den: number; unit_name: string }): string =>
  `\u2068${(i.qty_num / i.qty_den).toLocaleString('en-US', { maximumFractionDigits: 3 })}\u00a0${unitWord(i.unit_name).replace(' ', '\u00a0')}\u2069`;

/** P-6: the undo of an entry, or the entry an undo takes back. An undo has the date of what it undoes, so both stand in the period. */
export function pairOf(rows: readonly SupplierLineWire[], line: SupplierLineWire): SupplierLineWire | undefined {
  const all = rows.filter((r) => (line.undone ? r.undoes?.entry_id === line.entry_id : line.undoes !== null && r.entry_id === line.undoes.entry_id));
  return all.find((r) => r.bill_id === line.bill_id) ?? all[0];
}

/** P-41: who, when, the goods or the words, the reason, the bills it paid, its undo; `children`: what this person may do. */
export function LineDetail({ line, pair, at, children }: { line: SupplierLineWire; /** `pairOf` it */ pair: SupplierLineWire | undefined; /** the time of day */ at: (ms: number) => string; children?: ReactNode }) {
  const wrote = line.written_on ?? line.date;
  const by = (name: string | null, on: string, ms: number | null) => [...(name === null ? [] : [named(name)]), day(on), ...(ms === null ? [] : [named(at(ms))])].join(t('kh.comma'));
  /** the bill was one amount and is another; a bill paid from petty cash has no debt to tell the first one by (P-7b) */
  const changed = line.kind === 'reduced' || (line.kind === 'amount_changed' && line.debt_minor !== 0);
  const facts: [string, ReactNode][] = [[t('kh.by'), by(line.by_name, wrote, line.recorded_at)]];
  if (line.amount_written !== null) facts.push([t('kh.amount_by'), by(line.amount_written.by_name, line.amount_written.written_on, null)]);
  if (line.items.length > 0 && !changed) facts.push([t('kh.goods'), line.items.map((i, n) => <div key={n}>{named(i.name)} {qty(i)}</div>)]);
  if (line.petty != null) {
    const { bill_minor, person_name, category_name, date, words } = line.petty;
    if (bill_minor !== null && line.bill_date !== null) facts.push([t('kh.bill'), fill(t('kh.paid_bill'), { day: day(line.bill_date), amount: rs(bill_minor) })]);
    if (line.joined_minor != null) facts.push([t('pj.joined'), rs(line.joined_minor)]);
    facts.push([t('billing.petty.title'), [named(person_name ?? category_name ?? t('billing.petty.title')), day(date), ...(words === null ? [] : [named(words)])].join(t('kh.comma'))]);
  } else if (line.settle === 'petty_cash') facts.push([t('kh.bill'), line.amount_minor === null ? t('kh.petty_to_follow') : fill(t('kh.petty_amount'), { amount: rs(line.amount_minor) })]);
  if (line.what !== null) facts.push([t('kh.what_for'), named(line.what)]);
  if (changed && line.bill_date !== null && line.amount_minor !== null)
    facts.push([t('kh.bill'), fill(t(line.items.length > 0 ? 'kh.delivery_from_to' : 'kh.bill_from_to'), { day: day(line.bill_date), goods: [...new Set(line.items.map((i) => i.name))].map(named).join(t('kh.comma')), from: rs(line.amount_minor - line.debt_minor), to: rs(line.amount_minor) })]);
  if (line.paid.length > 0) facts.push([t('kh.paid_bills'), line.paid.map((p) => <div key={p.bill_id}>{fill(t('kh.paid_bill'), { day: day(p.date), amount: rs(p.amount_minor) })}</div>)]);
  if (line.reference !== null) facts.push([t('kh.reference'), named(line.reference)]);
  if (line.note !== null) facts.push([t('kh.reason'), named(line.note)]);
  if (line.approved) facts.push([t('kh.approval'), t('kh.approved')]);
  if (line.kind === 'reduced' && line.reason === 'sent_back') facts.push([t('kh.stock'), t('kh.stock_not_changed')]);
  if (line.moved_to != null) facts.push([t('kh.supplier'), fill(t('kh.now_with'), { name: named(line.moved_to) })]);
  if (line.undone) facts.push([t('kh.undo_state'), t('kh.undone')]);
  if (line.undone && pair !== undefined) {
    facts.push([t('kh.undone_by'), by(pair.by_name, pair.written_on ?? pair.date, pair.recorded_at)]);
    if (pair.note !== null) facts.push([t('kh.undone_why'), named(pair.note)]);
  }
  const down = line.debt_minor < 0;
  return (
    <section className="kh-card kh-narrow" data-line-detail={line.line_id}>
      <div className={`kh-big${down ? ' kh-grn' : ''}`}>
        <Moved line={line} />
      </div>
      <p className="kh-sub">{line.kind === 'agreed' ? `${t('kh.agree.agreed_amount')}${t('kh.comma')}${day(line.date)}` : fill(t(line.debt_minor === 0 ? 'kh.no_change_on' : down ? 'kh.down_on' : 'kh.up_on'), { day: day(line.date) })}</p>
      <table className="kh-facts">
        <tbody>
          {facts.map(([k, v]) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {children}
    </section>
  );
}
