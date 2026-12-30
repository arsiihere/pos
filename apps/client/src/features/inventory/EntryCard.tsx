import type { InventoryDayResponse } from '@pos/events';
import { Fragment, type ReactNode } from 'react';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { shortDate } from '../../i18n/token-label';
import { timeText } from '../alerts/labels';
import type { FormDay } from './draft';
import { entryDay, isLastNight, isMove, type Advice, type Advised, type Entry, type Refused } from './entry';
import { useShell } from '../staff/shell/hooks';
import { Moneyed, useCanSend } from './parts';
import { entryParts, isolated, itemsText, itemText, qtyText } from './qty';

// 08 v1.4.5 §8.4 S1b-8, S1b-8a, S1b-10, S1b-11: the cards on top of every Inventory page, to the approved pictures
// docs/design/08e/phase-2/.

/** a day read for a card or a line: `gone` = the hub does not know that day */
export type DayRead = { k: 'loading' } | { k: 'failed' } | { k: 'gone' } | { k: 'ok'; view: InventoryDayResponse };

/** the words between two stars are bold */
export function Bold({ text }: { text: string }) {
  return <>{text.split('*').map((x, i) => (i % 2 === 1 ? <b key={i}>{x}</b> : <Fragment key={i}>{x}</Fragment>))}</>;
}

/** what the entry is, never the button's order: Urdu tells them apart (QA P2-08) */
const TITLE: Record<Entry['cmd'], MessageKey> = {
  receive: 'inventory.entry.is_receive',
  transfer: 'inventory.transfer_in',
  waste: 'inventory.waste',
  reverse: 'inventory.entry.is_undo',
  count: 'inventory.count',
  close: 'inventory.entry.is_close',
  price: 'inventory.entry.is_price',
  bill: 'inventory.entry.is_bill',
};

/** "Receive · Chicken 20 kg + 2 more · Bilal · 2:10 PM" */
function Line({ e, offset }: { e: Pick<Entry, 'cmd' | 'items' | 'name' | 'at' | 'day'>; offset: number }) {
  const shown = e.cmd === 'count' ? 2 : 1;
  const rest = e.items.length - shown;
  const what = e.cmd === 'close' ? shortDate(e.day.date) : e.items.slice(0, shown).map((x) => itemText(x.name, e.cmd === 'count' ? '' : x.qty)).join(', ');
  const bad = e.cmd === 'close' ? undefined : e.items[0]?.bad;
  return (
    <p className="inv-un__w">
      {t(TITLE[e.cmd])} · <bdi dir={e.cmd === 'close' ? undefined : 'ltr'}><Moneyed text={what} /></bdi>
      {bad !== undefined && <> <Moneyed text={bad} /></>}
      {rest > 0 && ` ${fill(t('inventory.entry.more'), { n: String(rest) })}`} · <bdi>{e.name}</bdi> · <bdi className="inv-un__at">{timeText(e.at, offset)}</bdi>
    </p>
  );
}

/** the entry's line as one text, for "Saved: …" */
export function lineText(e: Pick<Entry, 'cmd' | 'items' | 'name' | 'day'>): string {
  const what = e.cmd === 'close' ? shortDate(e.day.date) : e.items.map((x) => `${itemText(x.name, x.qty)}${x.bad === undefined ? '' : ` ${x.bad}`}`).join(', ');
  return `${t(TITLE[e.cmd])} · ${what}`;
}

/** S1b-10: the advice on an entry whose day is over; `today` = the open day's date (null: none is open, `lastDay` = the last one's) */
export function adviceText(advice: Advised, cmd: Refused['cmd'], date: string, today: string | null, lastDay: string | null, afterIfNot = false): string {
  const again = (names: readonly string[]) => fill(t(`inventory.entry.again_${names.length === 0 ? '' : 'named_'}${today === null ? 'later' : 'today'}` as MessageKey), { names: names.map(isolated).join(', ') });
  if (advice.k === 'again') return again([]);
  const text = countedAdvice(advice.k, cmd, date, today, lastDay, afterIfNot);
  return advice.others.length === 0 ? text : `${text} ${again(advice.others)}`;
}
function countedAdvice(advice: Advice, cmd: Refused['cmd'], date: string, today: string | null, lastDay: string | null, afterIfNot: boolean): string {
  const last = isLastNight(date, today, lastDay);
  const day = shortDate(date);
  const count = last ? t('inventory.entry.last_count') : fill(t('inventory.entry.day_count'), { date: day });
  if (advice === 'count_first') return fill(t('inventory.entry.count_first'), { night: last ? t('inventory.entry.last_night') : day, count });
  const waste = cmd === 'waste';
  if (advice === 'ask') {
    // S1b-8a: "If not, " asks already (QA P2-13)
    const ask = t(waste ? 'inventory.entry.ask_waste' : 'inventory.entry.ask_receive');
    return afterIfNot ? ask : fill(t('inventory.entry.unsure'), { advice: ask });
  }
  return fill(t(`inventory.entry.${waste ? 'enter_waste' : 'enter_receive'}${today === null ? '_later' : ''}` as MessageKey), { count });
}

const figureOf = (cmd: Refused['cmd'], view: InventoryDayResponse, id: string): string | null => {
  const raw = [...view.a_items, ...view.other_items].find((x) => x.stock_item_id === id);
  if (raw !== undefined) return qtyText(cmd === 'receive' ? raw.received : cmd === 'transfer' ? raw.transfer_in : raw.user_waste_raw, raw.stock_unit);
  const ready = view.cooked_items.find((x) => x.stock_item_id === id);
  return cmd === 'waste' && ready !== undefined ? qtyText(ready.user_waste, ready.stock_unit) : null;
};

export const ENTRY_LABEL: Record<string, MessageKey> = { GoodsReceived: 'inventory.received', StockTransferReceived: 'inventory.transfer_in', WasteRecorded: 'inventory.waste', CountRecorded: 'inventory.count' };

const ENTRY_OF: Partial<Record<Entry['cmd'], string>> = { receive: 'GoodsReceived', transfer: 'StockTransferReceived', waste: 'WasteRecorded', count: 'CountRecorded', bill: 'GoodsReceived' };

/** S1b-8a: what the hub has of that day, for the person to look in */
function Look({ e, view, advice }: { e: Entry; view: InventoryDayResponse; advice: string | null }) {
  const me = useShell().me?.name;
  const names = [...view.a_items, ...view.cooked_items, ...view.other_items].map((x) => x.name);
  const list = [...view.my_entries].reverse().filter((x) => ENTRY_OF[e.cmd] === undefined || x.type === ENTRY_OF[e.cmd]);
  const date = shortDate(entryDay(e).date);
  if (e.cmd === 'close')
    return (
      <>
        <p>{fill(t('inventory.entry.look_sheet'), { date })}</p>
        <p className="inv-un__w">{t(view.sheet !== null ? 'inventory.sheet_closed' : 'inventory.entry.no_sheet')}</p>
      </>
    );
  // ⚠️ 08 v1.4.8 E5-17: an amount is looked for under Deliveries
  if (e.cmd === 'price')
    return (
      <>
        <p>{fill(t('inventory.entry.look_price'), { date })}</p>
        <p>{t('inventory.entry.look_price_what')}</p>
      </>
    );
  const no = advice ?? t(e.cmd === 'count' ? 'inventory.entry.again_count' : 'inventory.entry.again');
  return (
    <>
      <p>{fill(t(`inventory.entry.look_${e.cmd}` as MessageKey), { date })}</p>
      {list.length === 0 ? (
        <p className="inv-un__w">{t('inventory.entries.none')}</p>
      ) : (
        <ul className="inv-un__l">
          {list.map((x) => {
            const p = entryParts(x.summary, names);
            return (
              <li key={x.event_id}>
                <b>
                  <bdi dir="ltr"><Moneyed text={itemsText(p.text, names)} /></bdi>
                </b>
                {e.cmd === 'reverse' && ` · ${t(ENTRY_LABEL[x.type] ?? 'inventory.count')}`} · <bdi>{p.who ?? me}</bdi>
              </li>
            );
          })}
        </ul>
      )}
      <p>{e.cmd === 'reverse' ? t('inventory.entry.look_undo_what') : <Bold text={fill(t('inventory.entry.look_what'), { advice: no.charAt(0).toLowerCase() + no.slice(1) })} />}</p>
    </>
  );
}

/** S1b-8, S1b-8a, S1b-11: "Not confirmed yet" */
export function WaitingCard({
  e,
  day,
  offset,
  old,
  mayLook,
  advice,
  note,
  nudge,
  running,
  onTry,
  onChecked,
}: {
  e: Entry;
  day: DayRead;
  offset: number;
  /** older than 6 days: the hub may have forgotten it */
  old: boolean;
  /** S1b-8a: false = a person who sees only their own entries, and this one is another's */
  mayLook: boolean;
  /** the entry's day is over: S1b-10's line */
  advice: string | null;
  /** why the last try did not end it */
  note: string | null;
  nudge: boolean;
  running: boolean;
  onTry: () => void;
  onChecked: () => void;
}) {
  const canSend = useCanSend(true);
  const look = old || e.tries >= 2;
  const cmd = e.cmd;
  const totals = !look && day.k === 'ok' && isMove(cmd) ? e.items.slice(0, 3).flatMap((x) => { const v = figureOf(cmd, day.view, x.id); return v === null ? [] : [{ ...x, v }]; }) : [];
  return (
    <section className="inv-un" role="status" data-entry={e.command_id}>
      <div>
        <h2>{t(look ? 'inventory.entry.look' : 'inventory.entry.wait')}</h2>
        <Line e={e} offset={offset} />
        {!look && <p>{t(e.cmd === 'count' ? 'inventory.entry.dont_know' : 'inventory.entry.dont')}</p>}
        {totals.map((x) => (
          <p key={x.id} className="inv-un__t">
            {fill(t(`inventory.entry.total_${e.cmd}` as MessageKey), { name: isolated(x.name), date: shortDate(entryDay(e).date) })} <b><bdi>{x.v}</bdi></b>
          </p>
        ))}
        {look && <p>{t('inventory.entry.not_sure')}</p>}
        {look && !mayLook && <p className="inv-un__w">{fill(t('inventory.entry.ask_look'), { name: isolated(e.name) })}</p>}
        {look && mayLook && (day.k === 'ok' ? <Look e={e} view={day.view} advice={advice} /> : day.k !== 'loading' && <p>{t('inventory.entry.no_list')}</p>)}
        {note !== null && <p className="inv-un__n">{note}</p>}
        {nudge && <p className="inv-un__n">{t('inventory.entry.first')}</p>}
      </div>
      <div className="inv-un__b">
        {!old && (
          <button type="button" className="btn btn--primary btn--lg" disabled={running || !canSend} aria-busy={running || undefined} onClick={onTry}>
            {t(running ? (e.cmd === 'count' ? 'inventory.entry.checking' : 'inventory.saving') : e.cmd === 'count' ? 'inventory.entry.check' : 'inventory.entry.try')}
          </button>
        )}
        {look && mayLook && day.k === 'ok' && (
          <button type="button" className={`btn btn--lg${old ? ' btn--primary' : ''}`} disabled={running} onClick={onChecked}>
            {t('inventory.entry.checked')}
          </button>
        )}
      </div>
    </section>
  );
}

/** S1b-10: "It was not saved" and what to do */
export function RefusedCard({ r, advice, today, lastDay, loading, offset, onCount, onBill, onOk }: { r: Refused; advice: Advised; today: FormDay | null; lastDay: string | null; loading: boolean; offset: number; onCount: () => void; /** ⚠️ 08 v1.4.8 E5-20: only the bill can still be saved */ onBill: (() => void) | null; onOk: () => void }) {
  const date = shortDate(r.day.date);
  const bill = !loading && advice.k === 'counted' ? onBill : null;
  return (
    <section className="inv-un is-no" role="alert" data-refused={r.command_id}>
      <div>
        <h2>{t('inventory.entry.not_saved')}</h2>
        <Line e={r} offset={offset} />
        <p>{fill(t(today === null && r.closed ? 'inventory.entry.day_closed' : 'inventory.entry.new_day'), { date })}</p>
        {!loading && (
          <p className="inv-un__w inv-un__a">
            <Bold text={adviceText(bill === null ? advice : { ...advice, others: [] }, r.cmd, r.day.date, today?.date ?? null, lastDay)} />
          </p>
        )}
      </div>
      <div className="inv-un__b">
        {!loading && advice.k === 'count_first' && (
          <button type="button" className="btn btn--primary btn--lg" onClick={onCount}>
            {fill(t('inventory.entry.count_day'), { date })}
          </button>
        )}
        {bill !== null && (
          <button type="button" className="btn btn--lg inv-un__bill" onClick={bill}>
            {isLastNight(r.day.date, today?.date ?? null, lastDay) ? t('inventory.bill_only.button') : fill(t('inventory.bill_only.button_day'), { date })}
          </button>
        )}
        <button type="button" className={`btn btn--lg${advice.k === 'count_first' && !loading ? '' : ' btn--primary'}`} onClick={onOk}>
          {t('inventory.entry.ok')}
        </button>
      </div>
    </section>
  );
}

/** S1b-9: a form of another day: it is not sent */
export function NewDayLine({ day, cmd, advice, today, onToday }: { day: FormDay; cmd: Refused['cmd']; advice: Advised | null; today: FormDay; onToday: () => void }): ReactNode {
  return (
    <div className="inv-warn inv-nd" role="status">
      <span>
        <Bold text={fill(t('inventory.entry.form_new_day'), { date: shortDate(day.date) })} />
        {advice !== null && (
          <b className="inv-nd__a">{adviceText(advice, cmd, day.date, today.date, null).replaceAll('*', '')}</b>
        )}
      </span>
      <button type="button" className="btn inv-nd__go" onClick={onToday}>
        {t('inventory.entry.go_today')}
      </button>
    </div>
  );
}
