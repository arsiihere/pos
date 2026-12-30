import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t, type MessageKey } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { shortDate, withShortDate } from '../../../../../i18n/token-label';
import { timeText } from '../../../../alerts/labels';
import { minorOf } from '../../../../desk/format';
import { Ico, Money } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { createMapApi, type TripRow, type TripTrail } from '../map/api';
import { DoorPicture } from './DoorPicture';
import { amountText, FoundFields, Sheet } from './DoorSheets';
import { amountOf, doorError, doorListApi, gaveBack, listed, needOf, newPayment, type AskReturn, type DoorPayment, type DoorTransport, type ReturnTarget } from './door-list-model';
import type { GiveBack, RiderCash } from './model';
import { numberError, type NumberMode } from './settle-model';
import { useAsked, type Asked } from './use-asked';

// 12r v0.10 §3.7a, §6.4 #17 / #19, §6.4a, §6.7a (12r-plan 4.6; frame DoorList): Rider cash → Door payments. Every payment made at the
// door in the last 30 days, the ones that need somebody first: "It came: give the cash back" (the number and the amount she
// found → a manager), "Give Hina Rs 200 back", "Close with a note" (a manager), an order still to settle, money of a rider's
// own, and "A payment nobody recorded". The desk that asked prints the slip when the manager approved, also with this list
// closed; any slip can be printed again from here.

const WHY: Record<string, MessageKey> = { settled: 'dpay.why.cash', paid: 'dpay.why.paid', came_back: 'dpay.why.came_back', cancelled: 'dpay.why.cancelled', removed: 'dpay.why.removed', other_trip: 'dpay.why.other_trip' };

/** what was asked: enough to name it while it waits, and to say afterwards who gets how much */
interface What {
  label: string;
  /** the payment, or what a rider gets back; null = nobody recorded it */
  id: string | null;
  before: DoorPayment['returned'];
  rider: string | null;
  customer: string | null;
  /** the rider the cash goes to, as the hub names him: row 8's is not the one who recorded the payment; null = not known here */
  payee: string | null;
  /** known at the ask; null = the manager says whose it was */
  gets: { to: 'customer' | 'rider'; minor: number } | null;
  /** both answers pay the same (extra cash) */
  same_minor: number | null;
}
const ownId = (g: GiveBack): string => ('receivable_id' in g.target ? g.target.receivable_id : `${g.target.extra_settlement_id}:${g.order_id}`);
type Answer = { alert_id: string; id: string | null; label: string; tone: 'ok' | 'warn'; text: string; slip: 'printed' | 'none' | null };

interface Asking {
  target: ReturnTarget;
  title: string;
  sub: string;
  what: Omit<What, 'gets' | 'same_minor' | 'payee'>;
  /** the payment as recorded; null = nobody recorded it */
  payment: DoorPayment | null;
}

export function DeskDoorPayments(p: { riders: readonly RiderCash[]; onSettle(rider: RiderCash): void; onChanged(): void }) {
  const shell = useShell();
  const api = useMemo(() => doorListApi(shell.api as unknown as DoorTransport), [shell.api]);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<DoorPayment[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [asking, setAsking] = useState<Asking | null>(null);
  const [noting, setNoting] = useState<DoorPayment | null>(null);
  const [finding, setFinding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const pages = useRef(1);

  /** the pages she has read, again from the first */
  const load = useCallback(async (): Promise<DoorPayment[] | null> => {
    const all: DoorPayment[] = [];
    let next: string | null = null;
    for (let i = 0; i < pages.current; i++) {
      const r: Awaited<ReturnType<typeof api.page>> | null = await api.page(next).catch(() => null);
      if (r === null || !r.ok) {
        setFailed(true);
        return null;
      }
      all.push(...r.data.data.payments);
      next = r.data.next_cursor;
      if (next === null) break;
    }
    setFailed(false);
    setRows(all);
    setCursor(next);
    return all;
  }, [api]);
  useEffect(() => {
    if (!open) return;
    void load();
    return shell.live.subscribe((m) => {
      if (m.kind === 'delivery_board_changed' || m.kind === 'reconnect' || m.kind === 'visible') void load();
    });
  }, [open, load, shell.live]);

  const modes = shell.config.snapshot()?.billing?.payment_modes ?? [];
  const modeName = (id: string) => modes.find((x) => x.mode_id === id)?.name ?? id;
  const at = (ms: number) => timeText(ms, shell.clock.utcOffsetMs);

  const answered = async (a: Asked<What>, state: 'approved' | 'rejected' | 'closed') => {
    const w = a.of;
    let answer: Answer;
    if (state !== 'approved') answer = { alert_id: a.alert_id, id: w.id, label: w.label, tone: 'warn', text: fill(t(state === 'rejected' ? 'dpay.rejected' : 'dpay.gone'), { d: w.label }), slip: null };
    else {
      const slip = await api.slip(a.alert_id).catch(() => null);
      const now = await load();
      const got = w.gets ?? gaveBack(now?.find((x) => x.returned?.alert_id === a.alert_id), w.before);
      const who = got === null ? null : got.to === 'rider' ? (w.payee ?? t('dpay.the_rider')) : (w.customer ?? t('dpay.customer'));
      // Rs 0 has no slip (§6.4a): his debt is closed and nothing is handed over
      const text =
        got !== null && got.minor > 0
          ? fill(t('dpay.approved'), { d: w.label, name: who!, amount: money(got.minor) })
          : w.same_minor !== null
            ? fill(t('dpay.approved_slip'), { d: w.label, amount: money(w.same_minor) })
            : fill(t('dpay.approved_none'), { d: w.label });
      answer = { alert_id: a.alert_id, id: w.id, label: w.label, tone: 'ok', text, slip: slip !== null && slip.ok ? (slip.data.printed ? 'printed' : 'none') : got !== null && got.minor > 0 ? 'none' : null };
    }
    setAnswers((x) => [answer, ...x.filter((y) => y.alert_id !== answer.alert_id)]);
    shell.toasts.show({ text: answer.text, tone: answer.tone });
    p.onChanged();
  };
  const { asked, add, drop } = useAsked<What>((a, state) => void answered(a, state));

  /** #17: true = asked (or nothing was owed), false = the text says why not */
  const ask = async (body: AskReturn, what: Asking['what']): Promise<string | null> => {
    const r = await api.ask(body).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    if (!r.ok) return doorError(r.error, what.label);
    if (!('pending' in r.data)) {
      shell.toasts.show({ text: t('dpay.nothing_owed'), tone: 'ok' });
      void load();
      return null;
    }
    const x = r.data;
    // ⚠️ 12r QA R-32: that open request may be another person's: its answer goes to them, not to this desk
    if (x.already_asked === true) {
      const mine = await shell.api.query<{ requests?: Array<{ alert_id: string; state: string }> }>('/queries/my-requests').catch(() => null);
      if (mine === null || !mine.ok || mine.data.requests?.some((y) => y.alert_id === x.pending.alert_id && y.state === 'pending') !== true) return fill(t('dpay.already'), { d: what.label });
    }
    const gets = x.to == null || x.cash_minor === undefined ? null : { to: x.to, minor: x.cash_minor };
    add({ alert_id: x.pending.alert_id, waiting_for: [], of: { ...what, gets, payee: x.rider_name ?? null, same_minor: x.ask_whose === true && x.customer_minor === x.rider_minor ? (x.customer_minor ?? null) : null } });
    // ⚠️ 12r QA R-23: the no to the ask before this one is over; a yes stays, its cash is out
    setAnswers((all) => all.filter((y) => y.tone === 'ok' || y.id !== what.id || y.label !== what.label));
    if (x.card_code_used_before === true) shell.toasts.show({ text: fill(t('ds.done_card'), { d: what.label }), tone: 'warn' });
    return null;
  };
  const askNow = async (id: string, body: AskReturn, what: Asking['what']) => {
    if (busy !== null) return;
    setBusy(id);
    setErr(await ask(body, what));
    setBusy(null);
  };
  const takeBack = async (alert_id: string) => {
    const r = await api.withdraw(alert_id).catch(() => null);
    if (r === null || !r.ok) return setErr(t('ds.take_back_failed'));
    drop(alert_id);
  };
  const reprint = async (alert_id: string) => {
    if (busy !== null) return;
    setBusy(alert_id);
    const r = await api.slip(alert_id).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(null);
    shell.toasts.show(r.ok ? { text: t(r.data.printed ? 'dpay.slip.printed' : 'dpay.slip.none'), tone: r.data.printed ? 'ok' : 'warn' } : { text: doorError(r.error), tone: 'warn' });
  };

  const whatOf = (x: DoorPayment): Asking['what'] => ({ label: withShortDate(x.token_label), id: x.door_payment_id, before: x.returned, rider: x.rider.name, customer: x.customer_name });
  const shown = listed(rows ?? [], search);
  const own = p.riders.flatMap((r) => (r.give_back ?? []).map((g) => ({ r, g })));
  const pendingOf = (id: string) => asked.find((a) => a.of.id === id);

  const button = (
    <button type="button" className="dk-row dk-row--quiet" data-door-list-open="" onClick={() => setOpen(true)}>
      <span className="dk-row__m">
        <b>{t('dpay.title')}</b>
        {asked.length > 0 && <small>{fill(t('dpay.waiting_n'), { n: String(asked.length) })}</small>}
      </span>
      <span className="dk-row__r">
        <Ico n="fwd" cls="ico flip" />
      </span>
    </button>
  );
  if (!open) return button;
  if (asking !== null)
    return (
      <>
        {button}
        <FoundSheet asking={asking} modes={modes} modeName={modeName} onClose={() => setAsking(null)} onAsk={(body) => ask(body, asking.what)} />
      </>
    );
  if (noting !== null)
    return (
      <>
        {button}
        <NoteSheet label={withShortDate(noting.token_label)} onClose={() => setNoting(null)} onSave={async (note) => {
          const r = await api.close(noting.door_payment_id, note).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
          if (!r.ok) return doorError(r.error);
          setNoting(null);
          void load();
          p.onChanged();
          return null;
        }} />
      </>
    );
  if (finding)
    return (
      <>
        {button}
        <FindOrder
          onClose={() => setFinding(false)}
          onPick={(trip, order) => {
            const label = withShortDate(order.token_label);
            setFinding(false);
            setAsking({ target: newPayment(order.order_id, trip.trip_id), title: label, sub: fill(t('dpay.find.sub'), { name: trip.rider.name }), what: { label, id: null, before: null, rider: trip.rider.name, customer: null }, payment: null });
          }}
        />
      </>
    );

  return (
    <>
      {button}
      <Sheet
        id="dp-t"
        title={t('dpay.title')}
        sub={t('dpay.sub')}
        onClose={() => setOpen(false)}
        back={t('ds.close')}
        foot={
          <button type="button" className="tk-btn tk-btn--lg" data-door-nobody="" onClick={() => setFinding(true)}>
            <Ico n="search" />
            {t('dpay.nobody')}
          </button>
        }
      >
        <div className="dl-dp" data-door-list="">
          <label className="tk-input dl-dp__q">
            <Ico n="search" />
            <input dir="auto" data-door-search="" aria-label={t('dpay.search')} placeholder={t('dpay.search')} value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
          </label>
          {err !== null && (
            <div className="tk-banner tk-banner--warn" role="alert">
              {err}
            </div>
          )}
          {answers.map((a) => (
            <div key={a.alert_id} className={`tk-banner tk-banner--${a.tone}`} role="status" data-door-answer={a.alert_id}>
              <b>{a.text}</b>
              {a.slip !== null && <span>{t(a.slip === 'printed' ? 'dpay.slip.printed' : 'dpay.slip.none')}</span>}
            </div>
          ))}
          {asked.map((a) => (
            <Card key={a.alert_id} data={{ 'data-door-asked': a.alert_id }} tag={a.of.label} title={a.of.customer ?? a.of.rider ?? ''} sub={a.waiting_for.length > 0 ? fill(t('ds.waiting'), { names: a.waiting_for.join(', ') }) : t('ds.waiting_any')} minor={a.of.gets?.minor ?? a.of.same_minor}>
              <button type="button" className="tk-btn" data-door-take-back="" onClick={() => void takeBack(a.alert_id)}>
                {t('dpay.take_back')}
              </button>
            </Card>
          ))}
          {own
            .filter(({ g }) => pendingOf(ownId(g)) === undefined)
            .map(({ r, g }) => {
              const id = ownId(g);
              const lifted = 'receivable_id' in g.target;
              return (
                <Card key={id} data={{ 'data-door-own': id }} tag={withShortDate(g.token_label)} title={r.name} sub={t(lifted ? 'dpay.own.lifted' : 'dpay.own.extra')} minor={g.amount_minor}>
                  <button type="button" className="tk-btn tk-btn--primary" data-door-act="give" aria-disabled={busy !== null} onClick={() => void askNow(id, { target: g.target }, { label: withShortDate(g.token_label), id, before: null, rider: r.name, customer: null })}>
                    <Ico n="cash" />
                    {lifted ? fill(t('dpay.give_to'), { name: r.name, amount: money(g.amount_minor) }) : fill(t('dpay.give'), { amount: money(g.amount_minor) })}
                  </button>
                </Card>
              );
            })}
          {shown
            .filter((x) => pendingOf(x.door_payment_id) === undefined)
            .map((x) => {
              const need = needOf(x);
              const settler = need === 'settle' ? p.riders.find((r) => r.deliveries.some((d) => d.order_id === x.order_id)) : undefined;
              const day = / \d{4}-/.test(x.token_label) ? shortDate(x.business_date) : t('dpay.today');
              const where = `${modeName(x.mode_id)}, ${day}`;
              const gave = x.returned !== null && x.returned.to_rider_minor + x.returned.to_customer_minor > 0;
              const sub =
                need === 'settle'
                  ? fill(t('dpay.later'), { mode: modeName(x.mode_id), t: at(x.recorded_at) })
                  : need === 'owed'
                    ? `${where}. ${x.seen_minor === null ? t('dpay.too_much') : fill(t('dpay.too_much_of'), { seen: money(x.seen_minor) })}`
                    : need === 'return'
                      ? `${where}. ${t(x.state === 'not_counted' ? 'dpay.why.not_counted' : (WHY[x.reason ?? ''] ?? 'dpay.why.open'))}`
                      : `${where}. ${gave ? fill(t(x.returned!.to_rider_minor > 0 ? 'dpay.gave_rider' : 'dpay.gave_customer'), { amount: money(x.returned!.to_rider_minor + x.returned!.to_customer_minor), day: at(x.returned!.at) }) : t(x.state === 'closed' ? 'dpay.closed' : 'dpay.checked')}`;
              return (
                <Card key={x.door_payment_id} data={{ 'data-door-row': x.door_payment_id, 'data-need': need }} tag={x.token_label.replace(/ \d{4}-.*$/, '')} title={x.customer_name ?? x.rider.name} sub={sub} number={x.reference} minor={amountOf(x)} quiet={need === 'done'}>
                  {need === 'return' && (
                    <>
                      <button type="button" className="tk-btn tk-btn--primary" data-door-act="came" onClick={() => (setErr(null), setAsking({ target: { door_payment_id: x.door_payment_id }, title: withShortDate(x.token_label), sub: fill(t('ds.chk.sub'), { mode: modeName(x.mode_id) }), what: whatOf(x), payment: x }))}>
                        <Ico n="cash" />
                        {t('dpay.came')}
                      </button>
                      {shell.permissions.allowed('close-shift-for-others') && (
                        <button type="button" className="tk-btn" data-door-act="note" onClick={() => setNoting(x)}>
                          {t('dpay.note')}
                        </button>
                      )}
                    </>
                  )}
                  {need === 'owed' && (
                    <button type="button" className="tk-btn tk-btn--primary" data-door-act="give" aria-disabled={busy !== null} onClick={() => void askNow(x.door_payment_id, { target: { door_payment_id: x.door_payment_id } }, whatOf(x))}>
                      <Ico n="cash" />
                      {fill(t('dpay.give_to'), { name: x.owed_to === 'rider' ? x.rider.name : (x.customer_name ?? t('dpay.customer')), amount: money(x.owed_minor) })}
                    </button>
                  )}
                  {settler !== undefined && (
                    <button type="button" className="tk-btn" data-door-act="settle" onClick={() => (setOpen(false), p.onSettle(settler))}>
                      {fill(t('ds.title'), { name: settler.name })}
                    </button>
                  )}
                  {gave && (
                    <button type="button" className="tk-btn" data-door-act="slip" aria-disabled={busy !== null} onClick={() => void reprint(x.returned!.alert_id)}>
                      <Ico n="print" />
                      {t('dpay.slip.again')}
                    </button>
                  )}
                </Card>
              );
            })}
          {failed && (
            <button type="button" className="tk-btn" data-door-retry="" onClick={() => void load()}>
              {t('dpay.failed')}
            </button>
          )}
          {!failed && rows !== null && shown.length === 0 && own.length === 0 && <small>{t(search === '' ? 'dpay.empty' : 'dpay.no_match')}</small>}
          {cursor !== null && (
            <button type="button" className="tk-btn" data-door-more="" onClick={() => ((pages.current += 1), void load())}>
              {t('dpay.more')}
            </button>
          )}
        </div>
      </Sheet>
    </>
  );
}

function Card(p: { tag: string; title: string; sub: string; number?: string | null; minor: number | null; quiet?: boolean; data: Record<string, string>; children: React.ReactNode }) {
  return (
    <div className={`dl-dpc${p.quiet === true ? ' is-quiet' : ''}`} {...p.data}>
      <div className="dl-dpc__h">
        <b className="dl-dpc__d" dir="ltr">
          {p.tag}
        </b>
        <span>
          <b>
            <bdi>{p.title}</bdi>
          </b>
          <small>{p.sub}</small>
          {p.number != null && (
            <small dir="ltr" className="dl-dpc__n">
              {p.number}
            </small>
          )}
        </span>
        {p.minor !== null && <Money m={p.minor} />}
      </div>
      <div className="dl-ask">{p.children}</div>
    </div>
  );
}

/** the number and the amount she found in the account → a manager */
function FoundSheet(p: { asking: Asking; modes: ReadonlyArray<NumberMode & { payment_class: string; is_active: boolean }>; modeName(id: string): string; onClose(): void; onAsk(body: AskReturn): Promise<string | null> }) {
  const x = p.asking.payment;
  const modes = [...new Set([...(x === null ? [] : [x.mode_id]), ...p.modes.filter((m) => m.payment_class !== 'cash' && m.is_active).map((m) => m.mode_id)])];
  const [mode_id, setMode] = useState(modes[0] ?? '');
  const [reference, setReference] = useState(x?.reference ?? '');
  const [amount, setAmount] = useState(x === null ? '' : amountText(x.seen_minor ?? x.shown_minor));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seen_minor = minorOf(Number(amount === '' ? 0 : amount));
  const wrong = numberError(p.modes.find((m) => m.mode_id === mode_id), reference); // ⚠️ 12r QA R-19
  const ready = !busy && mode_id !== '' && reference.trim() !== '' && wrong === null && seen_minor > 0;
  const go = async () => {
    if (!ready) return;
    setBusy(true);
    const why = await p.onAsk({ target: p.asking.target, mode_id, reference: reference.trim(), seen_minor });
    setBusy(false);
    if (why === null) p.onClose();
    else setErr(why);
  };
  return (
    <Sheet
      id="dp-found-t"
      title={fill(t('dpay.found.t'), { d: p.asking.title })}
      sub={p.asking.sub}
      onClose={p.onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" data-door-ask="" aria-disabled={!ready} onClick={() => void go()}>
          {t('ds.ask')}
        </button>
      }
    >
      <div className="dl-chk" data-door-found="">
        <DoorPicture id={x?.door_payment_id ?? null} has={x?.has_photo === true} />
        <div className="dl-chk__f">
          <FoundFields modes={modes} mode_id={mode_id} onMode={(x) => (setErr(null), setMode(x))} reference={reference} onReference={(x) => (setErr(null), setReference(x))} amount={amount} onAmount={(x) => (setErr(null), setAmount(x))} modeName={p.modeName} wrong={wrong} />
          {err !== null && (
            <div className="tk-banner tk-banner--warn" role="alert">
              {err}
            </div>
          )}
          <p>{t('dpay.found.how')}</p>
        </div>
      </div>
    </Sheet>
  );
}

function NoteSheet(p: { label: string; onClose(): void; onSave(note: string): Promise<string | null> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ready = note.trim() !== '' && !busy;
  const go = async () => {
    if (!ready) return;
    setBusy(true);
    setErr(await p.onSave(note.trim()));
    setBusy(false);
  };
  return (
    <Sheet
      id="dp-note-t"
      title={fill(t('dpay.note.t'), { d: p.label })}
      sub={t('dpay.note.sub')}
      onClose={p.onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" data-door-note-save="" aria-disabled={!ready} onClick={() => void go()}>
          {t('dpay.note')}
        </button>
      }
    >
      <div className="dl-chk">
        <div className="dl-chk__f">
          <label className="tk-field">
            <span>{t('dpay.note.why')}</span>
            <input className="tk-input" dir="auto" maxLength={200} data-door-note="" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
          </label>
          {err !== null && (
            <div className="tk-banner tk-banner--warn" role="alert">
              {err}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** row 10: the trip, then its order (the 30 days of rider-trips) */
function FindOrder(p: { onClose(): void; onPick(trip: TripRow, order: TripTrail['orders'][number]): void }) {
  const shell = useShell();
  const api = useMemo(() => createMapApi(shell.api as unknown as Parameters<typeof createMapApi>[0]), [shell.api]);
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [today, setToday] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [trip, setTrip] = useState<TripRow | null>(null);
  const [orders, setOrders] = useState<TripTrail['orders'] | null>(null);
  const [rider, setRider] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const more = useCallback(
    async (from: string | null) => {
      const r = await api.trips(from).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
      if (!r.ok) return setErr(doorError(r.error));
      setErr(null);
      setToday(r.data.data.today);
      setTrips((x) => (from === null ? r.data.data.trips : [...x, ...r.data.data.trips]));
      setCursor(r.data.next_cursor);
    },
    [api],
  );
  useEffect(() => void more(null), [more]);
  const open = async (x: TripRow) => {
    setTrip(x);
    setOrders(null);
    const r = await api.trail(x.trip_id).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    if (!r.ok) return setErr(doorError(r.error));
    setErr(null);
    setOrders(r.data.orders);
  };
  const names = [...new Map(trips.map((x) => [x.rider.staff_id, x.rider.name]))];
  const line = (x: TripRow) => `${x.business_date === null || x.business_date === today ? t('dpay.today') : shortDate(x.business_date)}, ${timeText(x.dispatched_at, shell.clock.utcOffsetMs)}`;
  return (
    <Sheet id="dp-find-t" title={t('dpay.nobody')} sub={trip === null ? t('dpay.find.trip') : fill(t('dpay.find.order'), { name: trip.rider.name, t: line(trip) })} onClose={trip === null ? p.onClose : () => setTrip(null)} foot={null}>
      <div className="dl-dp" data-door-find="">
        {err !== null && (
          <div className="tk-banner tk-banner--warn" role="alert">
            {err}
          </div>
        )}
        {trip === null ? (
          <>
            {names.length > 1 && (
              <div className="dl-ask" role="group" aria-label={t('dpay.find.rider')}>
                {names.map(([id, name]) => (
                  <button key={id} type="button" className="tk-btn" data-find-rider={id} aria-pressed={rider === id} onClick={() => setRider(rider === id ? '' : id)}>
                    {name}
                  </button>
                ))}
              </div>
            )}
            <div className="dl-extra">
              {trips
                .filter((x) => rider === '' || x.rider.staff_id === rider)
                .map((x) => (
                  <button key={x.trip_id} type="button" data-find-trip={x.trip_id} onClick={() => void open(x)}>
                    <Ico n="bike" />
                    <span>
                      <b>{x.rider.name}</b>
                      <small>
                        {line(x)} · {fill(t(x.orders === 1 ? 'ds.orders_one' : 'ds.orders_n'), { n: String(x.orders) })}
                      </small>
                    </span>
                  </button>
                ))}
            </div>
            {cursor !== null && (
              <button type="button" className="tk-btn" onClick={() => void more(cursor)}>
                {t('dpay.more')}
              </button>
            )}
          </>
        ) : (
          <div className="dl-extra">
            {(orders ?? []).map((o) => {
              // on the road, or not settled yet: the settle asks for its payment
              const off = o.state === 'out' || o.state === 'delivered';
              return (
                <button key={o.order_id} type="button" data-find-order={o.order_id} aria-disabled={off} onClick={() => !off && p.onPick(trip, o)}>
                  <Ico n="bag" />
                  <span>
                    <b>{withShortDate(o.token_label)}</b>
                    {off && <small>{t('dpay.err.not_settled')}</small>}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}

