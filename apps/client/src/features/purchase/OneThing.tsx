import type { OrderNeedsOpenLine, OrderNeedsResponse } from '@pos/events';
import { useRef, useState } from 'react';
import { newUlid } from '../../app/ulid';
import { t } from '../../i18n';
import { Ico } from '../alerts/ui';
import { Field, Page, StateLine } from '../inventory/parts';
import { useStoredDraft } from '../inventory/use-stored-draft';
import { useShell } from '../staff/shell/hooks';
import { useSupplierRead, whyNot } from '../suppliers/api';
import { NewSupplier } from '../suppliers/SuppliersScreen';
import { usePurchaseReads } from './api';
import { boxText, EMPTY_ORDER, itemStates, type Card, type CardLine } from './model';
import { PaperBox, SendBox } from './SendBox';
import { amount, at, boxUnit, day, joined, named, num, perUnit, po, rs } from './words';

// 15 v0.4 O-48, O-49 (S-16, pictures 76, 77): one item, one supplier, one page. It is an order like any other, with one
// line. Its draft is its own; the big order's draft beside it is not read and not changed.

const KEY = 'pos.order.one';
interface OneDraft {
  /** the day it was begun on */
  today: string;
  item: string;
  /** null = what the sum says stands */
  text: string | null;
  keep: boolean;
  /** null = the item's own first supplier */
  supplier_id: string | null;
  order_id: string;
  order_line_id: string;
  due_date: string;
  as_of_seq: number;
  /** sent, and no answer yet: only the same order can go again (P-28) */
  locked: { how: NonNullable<Card['locked']>; supplier_id: string; line: CardLine } | null;
}
function load(key: string): OneDraft | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as OneDraft | null;
  } catch {
    return null;
  }
}
function save(key: string, d: OneDraft | null): void {
  try {
    if (d === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(d));
  } catch {
    // no storage: it holds while the page is open
  }
}

export function OneThing({ onBack }: { onBack: () => void }) {
  const shell = useShell();
  const reads = usePurchaseReads();
  const [draft, setDraft] = useStoredDraft<OneDraft | null>(`${KEY}.${shell.meta.branchId}.${shell.me?.staff_id ?? ''}`, null, load, save);
  const [picked, setPicked] = useState(false);
  const [sent, setSent] = useState<{ order_id: string; order_no: number; waits: boolean; by: 'print' | 'copy' | 'phone'; name: string } | null>(null);
  const [search, setSearch] = useState('');
  // an order with no answer yet comes first, also when the page is opened again
  const onItem = sent === null && draft !== null && (picked || draft.locked !== null);
  // the page of the item stands as it was read; what arose since is asked at sending (O-49)
  const [read, again] = useSupplierRead(() => reads.needs(null), 'one', onItem || sent !== null);
  const last = useRef<OrderNeedsResponse | null>(null);
  if (read.k === 'ready') last.current = read.data;
  const data = read.k === 'ready' ? read.data : read.k === 'loading' ? last.current : null;

  // the link names the list, so it opens the list, for the next thing
  const toList = () => (setSent(null), setPicked(false), setSearch(''), void again());
  if (sent !== null)
    return (
      <Page key="one-sent" title={sent.name} backLabel={po('one.title')} onBack={toList}>
        <div className="kh og-pg">
          <section className="kh-card kh-narrow" data-one="sent">
            <StateLine tone={sent.waits ? 'warn' : 'ok'} text={po(sent.waits ? 'now_waits' : 'on_way', { no: num(sent.order_no) })} />
            {!sent.waits && sent.by !== 'phone' && <PaperBox order_id={sent.order_id} first={sent.by} />}
            <div className="kh-btns is-fill">
              <button type="button" className="btn btn--primary" onClick={onBack}>
                {po('finish')}
              </button>
            </div>
          </section>
        </div>
      </Page>
    );
  if (data === null)
    return (
      <Page key="one" title={po('one.title')} onBack={onBack}>
        <div className="kh og-pg">
          {read.k === 'error' ? <StateLine tone="danger" text={whyNot(read.error)} /> : <p className="kh-sub" role="status">{po('loading')}</p>}
          {read.k === 'error' && (
            <div className="kh-btns">
              <button type="button" className="btn" onClick={() => void again()}>
                {po('look')}
              </button>
            </div>
          )}
        </div>
      </Page>
    );
  if (onItem && (draft.locked !== null || data.items.some((i) => i.stock_item_id === draft.item)))
    return (
      <OneItem
        data={data}
        draft={draft}
        edit={(v) => setDraft((d) => (d === null ? d : { ...d, ...v }))}
        again={again}
        onBack={() => (setPicked(false), void again())}
        onSent={(s) => (setSent(s), setDraft(() => null))}
      />
    );

  const needle = search.trim().toLowerCase();
  const states = itemStates(data, EMPTY_ORDER).filter((s) => needle === '' || s.item.name.toLowerCase().includes(needle) || (s.item.code ?? '').toLowerCase().includes(needle));
  const asked = (s: (typeof states)[number]): number => ((s.proposed ?? 0) > 0 ? (s.qty ?? 0) : 0);
  const list = [...states.filter((s) => asked(s) > 0), ...states.filter((s) => asked(s) === 0)];
  const pick = (item: string) => {
    // what was typed for this item today is still there
    setDraft((d) =>
      d !== null && d.item === item && d.today === data.today
        ? { ...d, due_date: data.today }
        : { today: data.today, item, text: null, keep: false, supplier_id: null, order_id: newUlid(), order_line_id: newUlid(), due_date: data.today, as_of_seq: data.as_of_seq, locked: null },
    );
    setPicked(true);
  };
  return (
    <Page key="one" title={po('one.title')} onBack={onBack}>
      <div className="kh og-pg">
        <section className="kh-card kh-narrow">
          <h2>{po('one.which')}</h2>
          <input className="kh-in" name="one.search" type="text" autoComplete="off" aria-label={t('inventory.pick.search')} placeholder={po('one.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          {list.length === 0 ? (
            <p className="kh-sub" role="status">
              {t('inventory.pick.none')}
            </p>
          ) : (
            <ul className="og-ones">
              {list.map((s) => (
                <li key={s.item.stock_item_id}>
                  <button type="button" data-one={s.item.stock_item_id} onClick={() => pick(s.item.stock_item_id)}>
                    <span>
                      <b dir="auto">{s.item.name}</b>
                      {asked(s) > 0 && <small>{po('one.to_order', { qty: amount(asked(s), s.item.stock_unit) })}</small>}
                    </span>
                    <Ico name="chev" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Page>
  );
}

function OneItem({ data, draft, edit, again, onBack, onSent }: {
  data: OrderNeedsResponse;
  draft: OneDraft;
  edit: (v: Partial<OneDraft>) => void;
  again: () => Promise<void>;
  onBack: () => void;
  onSent: (s: { order_id: string; order_no: number; waits: boolean; by: 'print' | 'copy' | 'phone'; name: string }) => void;
}) {
  const { clock } = useShell();
  const [pick, setPick] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  // "Work it out again": the question of before goes with the numbers of before
  const [round, setRound] = useState(0);
  const { locked } = draft;

  const item = data.items.find((i) => i.stock_item_id === draft.item);
  const active = data.suppliers.filter((s) => s.active);
  const known = (id: string): boolean => names[id] !== undefined || active.some((s) => s.supplier_id === id);
  const first = item?.suppliers.find((x) => known(x.supplier_id))?.supplier_id ?? null;
  const supplier_id = locked?.supplier_id ?? (draft.supplier_id !== null && known(draft.supplier_id) ? draft.supplier_id : first);
  const proposed = item === undefined ? null : (itemStates(data, EMPTY_ORDER).find((s) => s.item === item)?.proposed ?? null);
  const own = draft.text !== null;
  const text = draft.text ?? (item !== undefined && (proposed ?? 0) > 0 ? boxText(proposed!, item.stock_unit) : '');
  const state = item === undefined ? undefined : itemStates(data, { ...EMPTY_ORDER, lines: { [draft.item]: [{ supplier_id, text, keep: draft.keep }] } }).find((s) => s.item === item);
  const l = state?.lines[0];
  const line: CardLine | null =
    locked?.line ??
    (item === undefined || l === undefined
      ? null
      : { order_line_id: draft.order_line_id, stock_item_id: item.stock_item_id, name: item.name, stock_unit: item.stock_unit, qty: l.qty, proposed_qty: proposed, rate_minor: l.rate_minor, pack_qty: l.pack_qty });
  if (line === null) return null;
  const unit = line.stock_unit;
  const wrong = locked === null && l?.typed === null;
  const held = locked !== null;
  const name = supplier_id === null ? '' : (data.suppliers.find((s) => s.supplier_id === supplier_id)?.name ?? names[supplier_id] ?? '');
  const choose = (id: string) => (edit({ supplier_id: id }), setPick(false));
  const ago = (o: OrderNeedsOpenLine): string => {
    const min = Math.max(0, Math.floor((data.now - o.at) / 60_000));
    if (min < 60) return min === 0 ? po('one.now') : min === 1 ? po('one.minute') : po('one.minutes', { n: num(min) });
    const date = (ms: number): string => new Date(ms + clock.utcOffsetMs).toISOString().slice(0, 10);
    return date(o.at) === date(data.now) ? at(o.at, clock.utcOffsetMs) : day(date(o.at));
  };
  const already = data.open_lines.filter((o) => o.stock_item_id === draft.item && o.order_id !== draft.order_id);
  return (
    <Page key="one-item" title={line.name} backLabel={po('one.title')} busy={held} onBack={onBack}>
      <div className="kh og-pg">
        <section className="kh-card kh-narrow" data-one="item">
          {already.length > 0 && (
            <div className="kh-note">
              {already.map((o) => (
                <p key={o.order_line_id} data-already={o.order_no}>
                  <b>{po('one.already', { qty: amount(o.qty, o.stock_unit), name: o.by_name === null ? po('somebody') : named(o.by_name), ago: ago(o), no: num(o.order_no) })}</b>
                  {(o.waits || o.due_date < data.today) && <span className="kh-wrn"> {joined([...(o.waits ? [po('waiting')] : []), ...(o.due_date < data.today ? [po('late')] : [])])}</span>}
                </p>
              ))}
            </div>
          )}
          <Field label={po('one.how_much')}>
            <span className={`og-box og-one-qty${wrong ? ' is-bad' : ''}`}>
              <input
                name="one.qty"
                inputMode="decimal"
                autoComplete="off"
                disabled={held}
                aria-invalid={wrong || undefined}
                value={held || !own ? (line.qty > 0 ? boxText(line.qty, unit) : '') : text}
                onChange={(e) => edit({ text: e.target.value, keep: false })}
              />
              <span>{boxUnit(unit)}</span>
            </span>
          </Field>
          {!held && wrong && <StateLine tone="danger" text={po('bad_number')} />}
          {!held && !wrong && line.qty === 0 && <p className="kh-wrn">{po('one.write')}</p>}
          {!held && own && l !== undefined && l.packs !== null && l.pack_qty !== null && l.typed !== null && (
            <>
              <p className="kh-wrn">{po('packs', { pack: amount(l.pack_qty, unit), qty: amount(l.packs, unit) })}</p>
              <div className="kh-btns">
                <button type="button" className="btn" onClick={() => edit({ text: boxText(l.packs!, unit), keep: false })}>
                  {po('make_it', { qty: amount(l.packs, unit) })}
                </button>
                <button type="button" className="btn" aria-pressed={l.keep} onClick={() => edit({ keep: true })}>
                  {po('keep', { qty: amount(l.typed, unit) })}
                </button>
              </div>
            </>
          )}
          <div className="kh-row og-one-from" data-from={supplier_id ?? ''}>
            {supplier_id === null ? (
              <b>{po('pick_supplier')}</b>
            ) : (
              <span>
                <span className="kh-sub">{po('one.from')}</span>
                <br />
                <b>
                  <bdi>{name}</bdi>
                </b>{' '}
                <span className="kh-sub">{line.rate_minor === null ? po('no_rate') : po('rate_typed', { rate: rs(line.rate_minor), unit: perUnit(unit) })}</span>
              </span>
            )}
            <button type="button" className="btn" disabled={held} aria-expanded={pick} onClick={() => setPick(!pick)}>
              {po(supplier_id === null ? 'one.choose' : 'change')}
            </button>
          </div>
          {pick && !held && (
            <Field label={po('pick_supplier')}>
              <select className="kh-in" name="one.supplier" value="" onChange={(e) => (e.target.value === '+' ? setFresh(true) : e.target.value !== '' && choose(e.target.value))}>
                <option value="">{po('pick_supplier')}</option>
                {active.filter((x) => x.supplier_id !== supplier_id).map((x) => (
                  <option key={x.supplier_id} value={x.supplier_id}>
                    {x.name}
                  </option>
                ))}
                <option value="+">+ {po('new_supplier')}</option>
              </select>
            </Field>
          )}
          <SendBox
            key={round}
            order={{ order_id: draft.order_id, supplier_id: supplier_id ?? '', due_date: draft.due_date, lines: [line], as_of_seq: held ? draft.as_of_seq : data.as_of_seq }}
            today={data.today}
            one
            closed={!held && (supplier_id === null || wrong || line.qty === 0)}
            locked={locked?.how ?? null}
            onDue={(due_date) => edit({ due_date })}
            onLock={(how) => edit(how === null ? { locked: null } : { locked: { how, supplier_id: supplier_id!, line }, as_of_seq: data.as_of_seq })}
            onSent={(r, by) => onSent({ order_id: draft.order_id, order_no: r.order_no, waits: r.waits, by, name: line.name })}
            onAgain={() => void again().then(() => setRound((n) => n + 1))}
          />
        </section>
      </div>
      {fresh && (
        <NewSupplier
          onClose={() => setFresh(false)}
          onDone={(x) => {
            setFresh(false);
            setNames((n) => ({ ...n, [x.supplier_id]: x.name }));
            choose(x.supplier_id);
          }}
        />
      )}
    </Page>
  );
}
