import { joined, num, po } from '../purchase/words';
import type { ReceiptWire } from '@pos/events';
import { useCallback, useContext, useEffect, useRef, useState, type RefObject } from 'react';
import type { HubError } from '../../api/hub-admin';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { shortDate } from '../../i18n/token-label';
import { Ico } from '../alerts/ui';
import { money } from '../staff/orders/money';
import { useShell } from '../staff/shell/hooks';
import type { InventoryApi } from './api';
import { EntrySlot, Page, StateLine } from './parts';
import { fillLine, qtyText, readErrorText } from './qty';

// 08 v1.4.8 §8.7 E5-16 (08e S-5): the deliveries and their amounts, to the approved pictures 24 and 28. The hub's list,
// as sent; it stands with no day open.

/** the home's row; `missing` null = not read */
export function DeliveriesRow({ missing, onOpen }: { missing: number | null; onOpen: () => void }) {
  const some = missing !== null && missing > 0;
  return (
    <button type="button" className={`inv-dlrow inv-full${some ? ' is-open' : ''}`} onClick={onOpen}>
      <span>{!some ? t('inventory.dl.title') : missing === 1 ? t('inventory.dl.row_one') : fill(t('inventory.dl.row_many'), { n: String(missing) })}</span>
      <Ico name="chev" />
    </button>
  );
}

const amount = (minor: string): string => money(Number(minor));

function Card({ r, mayPrice, busy, onPrice, onUndo }: { r: ReceiptWire; mayPrice: boolean; busy: boolean; onPrice: () => void; onUndo: () => void }) {
  const open = r.lines.some((l) => l.price_total_minor === null);
  return (
    <section className="inv-card inv-dl" data-receipt={r.event_id}>
      <div>
        <h3 dir="auto">{r.supplier ?? t('inventory.dl.no_supplier')}</h3>
        <small>
          {shortDate(r.business_date)}
          {r.received_by_name !== null && ` · ${fillLine(t('inventory.dl.by'), { name: r.received_by_name })}`}
        </small>
        {(r.purchase?.orders ?? []).length > 0 && <small data-order="">{joined(r.purchase!.orders.map((o) => po('recv.opt', { no: num(o.order_no) })))}</small>}
        {r.purchase?.after != null && <small data-order="after">{po('recv.opt_after', { no: num(r.purchase.after.order_no) })}</small>}
        {r.already_counted && <small>{t('inventory.dl.already')}</small>}
        {r.priced_by_name !== null && <small className="inv-dl__priced">{fillLine(t('inventory.dl.added_by'), { name: r.priced_by_name })}</small>}
      </div>
      <ul>
        {r.lines.map((l) => (
          <li key={l.line_no}>
            <span>
              <b dir="auto">{l.name}</b> <bdi>{qtyText(l.qty_stock_units, l.stock_unit)}</bdi>
            </span>
            {l.price_total_minor !== null ? <bdi className="inv-price">{amount(l.price_total_minor)}</bdi> : <span className="inv-dl__no">{t(r.bill_total_minor === null ? 'inventory.dl.no_amount' : 'inventory.dl.not_confirmed')}</span>}
          </li>
        ))}
        {r.refused.map((x) => (
          <li key={`bad-${x.stock_item_id}`} data-refused="">
            <span className="kh-wrn">
              <b dir="auto">{x.name}</b> {po(x.charged ? 'bad.charged' : 'bad.line', { qty: qtyText(x.qty_stock_units, x.stock_unit) })}
            </span>
          </li>
        ))}
        {r.bill_total_minor !== null && (
          <li className="inv-dl__total">
            <b>{t('inventory.bill.total')}</b>
            <b>
              <bdi className="inv-price">{amount(r.bill_total_minor)}</bdi>
            </b>
          </li>
        )}
      </ul>
      {(r.reversible || mayPrice) && (
        <div className="inv-dl__b">
          {r.reversible && (
            <button type="button" className="inv-sbtn inv-dl__undo" disabled={busy} onClick={onUndo}>
              {t('inventory.undo.confirm')}
            </button>
          )}
          {mayPrice && (
            <button type="button" className="btn inv-dl__add" disabled={busy} onClick={onPrice}>
              {t(open ? 'inventory.dl.add' : 'inventory.dl.change')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

type Got = { k: 'loading' } | { k: 'failed'; error: HubError } | { k: 'ok'; total: number; rows: ReceiptWire[]; next: string | null };
const PAGE = 20;
/** how many pages of 50 are read for a delivery that is asked for by its link */
const FAR = 10;
/** QA P5-02: where the page stood when a form opened over it: its tab, how far it was open, the card */
export interface DlPlace {
  show: 'missing' | 'all';
  rows: number;
  at: string | null;
}
export const DL_START: DlPlace = { show: 'missing', rows: 0, at: null };

export function DeliveriesPage({ api, place, tick, missing, mayPrice, busy, onBack, onPrice, onUndo }: { api: InventoryApi; place: RefObject<DlPlace>; /** a delivery was saved, priced or undone here */ tick: number; missing: number | null; mayPrice: boolean; busy: boolean; onBack: () => void; onPrice: (r: ReceiptWire) => void; onUndo: (r: ReceiptWire) => void }) {
  const live = useShell().live as ReturnType<typeof useShell>['live'] | undefined;
  const [show, setShow] = useState(place.current.show);
  const [got, setGot] = useState<Got>({ k: 'loading' });
  const [more, setMore] = useState(false);
  const no = useRef(0);
  const rows = useRef(place.current.rows);
  if (got.k === 'ok') rows.current = got.rows.length;
  // the way back is to the card one came from; a line on top (saved, no answer) is read first
  const { card } = useContext(EntrySlot);
  const backTo = useRef(card === null ? place.current.at : null);
  useEffect(() => {
    if (got.k !== 'ok' || backTo.current === null) return;
    document.querySelector(`[data-receipt="${backTo.current}"]`)?.scrollIntoView?.({ block: 'center' });
    backTo.current = null;
  }, [got]);
  const leave = (r: ReceiptWire, open: (r: ReceiptWire) => void) => {
    place.current = { show, rows: rows.current, at: r.event_id };
    open(r);
  };
  /** the list from its start, as far as it is open; a read without an answer leaves what is shown */
  const read = useCallback(
    async (tab: 'missing' | 'all') => {
      const mine = (no.current += 1);
      const r = await api.receipts({ show: tab, limit: Math.min(50, Math.max(PAGE, rows.current)) });
      if (mine !== no.current) return;
      if (r.ok) {
        const list = [...r.data.receipts];
        let next = r.data.next_cursor;
        // 14 P-41: the delivery one came for may be an older one
        for (let n = 0; n < FAR && tab === 'all' && next !== null && backTo.current !== null && !list.some((x) => x.event_id === backTo.current); n += 1) {
          const older = await api.receipts({ show: tab, limit: 50, cursor: next });
          if (mine !== no.current) return;
          if (!older.ok) break;
          list.push(...older.data.receipts.filter((x) => !list.some((y) => y.event_id === x.event_id)));
          next = older.data.next_cursor;
        }
        setGot({ k: 'ok', total: r.data.total, rows: list, next });
      }
      else setGot((g) => (g.k === 'ok' ? g : { k: 'failed', error: r.error }));
    },
    [api],
  );
  useEffect(() => {
    const again = () => void read(show);
    again();
    window.addEventListener('focus', again);
    const off = live?.subscribe((m) => m.kind === 'reconnect' && again());
    return () => {
      no.current += 1;
      window.removeEventListener('focus', again);
      off?.();
    };
  }, [read, show, tick, live]);
  const readMore = async (cursor: string) => {
    const mine = (no.current += 1);
    setMore(true);
    const r = await api.receipts({ show, limit: PAGE, cursor });
    setMore(false);
    if (mine !== no.current || !r.ok) return;
    setGot((g) => (g.k === 'ok' ? { ...g, rows: [...g.rows, ...r.data.receipts.filter((x) => !g.rows.some((y) => y.event_id === x.event_id))], next: r.data.next_cursor } : g));
  };
  const total = show === 'missing' && got.k === 'ok' ? got.total : missing;
  return (
    <Page key="deliveries" title={t('inventory.dl.title')} onBack={onBack} busy={busy}>
      <div className="inv-pg inv-pg--one">
        <div className="seg seg--fill inv-seg" role="group" aria-label={t('inventory.dl.title')}>
          {(['missing', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={show === tab}
              onClick={() => {
                if (show === tab) return;
                rows.current = 0;
                setGot({ k: 'loading' });
                setShow(tab);
              }}
            >
              {tab === 'all' ? t('inventory.dl.all') : total === null ? t('inventory.dl.missing') : fill(t('inventory.dl.missing_n'), { n: String(total) })}
            </button>
          ))}
        </div>
        {got.k === 'loading' && (
          <p className="inv-hint" role="status">
            {t('inventory.sheets.loading')}
          </p>
        )}
        {got.k === 'failed' && (
          <>
            <StateLine tone="warn" text={readErrorText(got.error)} />
            <button type="button" className="btn" onClick={() => void read(show)}>
              {t('inventory.retry')}
            </button>
          </>
        )}
        {got.k === 'ok' && got.rows.length === 0 && <p className="inv-hint inv-dl__none">{t(show === 'missing' ? 'inventory.dl.none_missing' : 'inventory.entries.none')}</p>}
        {got.k === 'ok' && got.rows.map((r) => <Card key={r.event_id} r={r} mayPrice={mayPrice} busy={busy} onPrice={() => leave(r, onPrice)} onUndo={() => leave(r, onUndo)} />)}
        {got.k === 'ok' && got.next !== null && (
          <button type="button" className="btn inv-dl__more" disabled={more} onClick={() => void readMore((got as { next: string }).next)}>
            {t('inventory.dl.more')}
          </button>
        )}
      </div>
    </Page>
  );
}
