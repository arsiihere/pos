import { seedName } from '../../../../../i18n/seed-names';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t, type MessageKey } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { shortDate, withShortDate } from '../../../../../i18n/token-label';
import { timeText } from '../../../../alerts/labels';
import { minorOf } from '../../../../desk/format';
import { Ico, Money } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { PERMIT_POLL_MS } from '../intake/use-intake';
import { createMapApi, type TripRow, type TripTrail } from '../map/api';
import { DoorPicture } from './DoorPicture';
import { pictureDue, usePictureDue } from './use-picture-due';
import { amountText, FoundFields, isMuch, MuchSheet, Sheet } from './DoorSheets';
import { amountOf, doorError, doorListApi, listed, needOf, newPayment, type AskReturn, type DoorPayment, type DoorTransport, type ReturnTarget } from './door-list-model';
import type { GiveBack, RiderCash } from './model';
import { numberError, type NumberMode } from './door-settle-model';
import { riderAppOn } from '../shared/rider-app';
import { DoorAnswers } from './DoorReturnWatch';
import { doorAsks, useDoorAsks } from './door-asks';

// 12r v0.10 §3.7a, §6.4 #17 / #19, §6.4a, §6.7a (12r-plan 4.6; frame DoorList): Rider cash → Door payments. Every payment made at the
// door in the last 30 days, the ones that need somebody first: "It came: give the cash back" (the number and the amount she
// found → a manager), "Give Hina Rs 200 back", "Close with a note" (a manager), an order still to settle, money of a rider's
// own, and "A payment nobody recorded". The desk that asked prints the slip when the manager approved, also with this list
// closed; any slip can be printed again from here.

const WHY: Record<string, MessageKey> = { settled: 'dpay.why.cash', paid: 'dpay.why.paid', came_back: 'dpay.why.came_back', cancelled: 'dpay.why.cancelled', removed: 'dpay.why.removed', other_trip: 'dpay.why.other_trip' };

const ownId = (g: GiveBack): string => ('receivable_id' in g.target ? g.target.receivable_id : `${g.target.extra_settlement_id}:${g.order_id}`);
/** what is asked: its order, the payment or what a rider gets back (null = nobody recorded it), and the names on its card */
interface What {
  label: string;
  id: string | null;
  rider: string | null;
  customer: string | null;
}

interface Asking {
  target: ReturnTarget;
  title: string;
  sub: string;
  what: What;
  /** the payment as recorded; null = nobody recorded it */
  payment: DoorPayment | null;
  /** QA R-40: no phone showed a price: the order's own is read */
  order_id?: string;
}

export function DeskDoorPayments(p: { riders: readonly RiderCash[]; onSettle(rider: RiderCash): void; onChanged(): void }) {
  const shell = useShell();
  const api = useMemo(() => doorListApi(shell.api as unknown as DoorTransport), [shell.api]);
  // ⚠️ 12r v0.12 SW-4: with the rider app off this stays only while something in it still needs somebody
  const app = riderAppOn(shell.config.snapshot());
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
  const pages = useRef(1);

  /** the pages she has read, again from the first */
  const load = useCallback(async (): Promise<DoorPayment[] | null> => {
    const all: DoorPayment[] = [];
    let next: string | null = null;
    for (let i = 0; !app || i < pages.current; i++) {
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
    if (!open && app) return;
    void load();
    return shell.live.subscribe((m) => {
      if (m.kind === 'delivery_board_changed' || m.kind === 'reconnect' || m.kind === 'visible') void load();
    });
  }, [open, app, load, shell.live]);

  const modes = shell.config.snapshot()?.billing?.payment_modes ?? [];
  const modeName = (id: string) => seedName(modes.find((x) => x.mode_id === id)?.name ?? id);
  const at = (ms: number) => timeText(ms, shell.clock.utcOffsetMs);

  // ⚠️ v0.12 second round (QA R-25): DoorReturnWatch hears the answers, on any screen; the list shows them while it is open
  const me = shell.me?.staff_id ?? '';
  const view = useDoorAsks();
  const waiting = view.waiting.filter((x) => x.staff_id === me);
  const said = view.said.filter((x) => x.staff_id === me);
  const saidKey = said.map((x) => x.alert_id).join();
  const told = useRef({ open, load, onChanged: p.onChanged, key: '' });
  told.current = { ...told.current, open, load, onChanged: p.onChanged };
  useEffect(() => {
    if (told.current.key === saidKey) return;
    told.current.key = saidKey;
    if (told.current.open) void told.current.load();
    told.current.onChanged();
  }, [saidKey]);
  useEffect(() => (open ? doorAsks.listOpen() : undefined), [open]);
  // another person's request: its answer does not come to this page
  const others = open && (rows ?? []).some((x) => x.asked_alert_id !== null && !waiting.some((w) => w.alert_id === x.asked_alert_id));
  useEffect(() => {
    if (!others) return;
    const timer = setInterval(() => void load(), PERMIT_POLL_MS);
    return () => clearInterval(timer);
  }, [others, load]);

  usePictureDue(open && (rows ?? []).some(pictureDue), () => void load());
  // QA R-79: the payment as it is now, not as it was when the window opened
  const asked = asking === null || asking.payment === null ? asking : { ...asking, payment: rows?.find((x) => x.door_payment_id === asking.payment!.door_payment_id) ?? asking.payment };

  const pricesOf = useCallback(
    (order_id: string) =>
      api
        .prices(order_id)
        .then((r) => (r.ok ? (r.data.data.order_prices ?? {}) : {}))
        .catch(() => ({})),
    [api],
  );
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
      if (mine === null || !mine.ok || mine.data.requests?.some((y) => y.alert_id === x.pending.alert_id && y.state === 'pending') !== true) {
        void load();
        return fill(t('dpay.already'), { d: what.label });
      }
    }
    doorAsks.add({ alert_id: x.pending.alert_id, staff_id: me, label: what.label, waiting_for: [] }, { id: what.id, title: what.customer ?? what.rider, customer: what.customer, minor: body.seen_minor ?? null });
    void load();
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
    doorAsks.forget(alert_id);
    await load();
  };
  const reprint = async (alert_id: string) => {
    if (busy !== null) return;
    setBusy(alert_id);
    const r = await api.slip(alert_id).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(null);
    shell.toasts.show(r.ok ? { text: t(r.data.printed ? 'dpay.slip.printed' : 'dpay.slip.none'), tone: r.data.printed ? 'ok' : 'warn' } : { text: doorError(r.error), tone: 'warn' });
  };

  const whatOf = (x: DoorPayment): Asking['what'] => ({ label: withShortDate(x.token_label), id: x.door_payment_id, rider: x.rider.name, customer: x.customer_name });
  const shown = listed(rows ?? [], search);
  const own = p.riders.flatMap((r) => (r.give_back ?? []).map((g) => ({ r, g })));
  const pendingOf = (id: string) => waiting.find((a) => doorAsks.about(a.alert_id)?.id === id);
  /** its open request: asked here just now, or as the hub's row says */
  const askedOf = (x: DoorPayment): string | null => pendingOf(x.door_payment_id)?.alert_id ?? (said.some((a) => a.alert_id === x.asked_alert_id) ? null : x.asked_alert_id);

  const button = (
    <button type="button" className="dk-row dk-row--quiet" data-door-list-open="" onClick={() => setOpen(true)}>
      <span className="dk-row__m">
        <b>{t('dpay.title')}</b>
        {waiting.length > 0 && <small>{fill(t('dpay.waiting_n'), { n: String(waiting.length) })}</small>}
      </span>
      <span className="dk-row__r">
        <Ico n="fwd" cls="ico flip" />
      </span>
    </button>
  );
  const left = own.length > 0 || waiting.length > 0 || said.length > 0 || (rows ?? []).some((x) => needOf(x) !== 'done');
  if (!open) return app || left ? button : null;
  if (asked !== null)
    return (
      <>
        {button}
        <FoundSheet asking={asked} modes={modes} modeName={modeName} onClose={() => setAsking(null)} onAsk={(body) => ask(body, asked.what)} onPrices={pricesOf} />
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
            setAsking({ target: newPayment(order.order_id, trip.trip_id), title: label, sub: fill(t('dpay.find.sub'), { name: trip.rider.name }), what: { label, id: null, rider: trip.rider.name, customer: rows?.find((x) => x.order_id === order.order_id)?.customer_name ?? null }, payment: null, order_id: order.order_id });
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
          app && (
            <button type="button" className="tk-btn tk-btn--lg" data-door-nobody="" onClick={() => setFinding(true)}>
              <Ico n="search" />
              {t('dpay.nobody')}
            </button>
          )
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
          <DoorAnswers />
          {waiting
            .filter((a) => !shown.some((x) => askedOf(x) === a.alert_id))
            .map((a) => (
              <AskedCard key={a.alert_id} alert_id={a.alert_id} tag={a.label} title={doorAsks.about(a.alert_id)?.title ?? ''} minor={doorAsks.about(a.alert_id)?.minor ?? null} waiting_for={a.waiting_for} onTakeBack={() => void takeBack(a.alert_id)} />
            ))}
          {own
            .filter(({ g }) => pendingOf(ownId(g)) === undefined)
            .map(({ r, g }) => {
              const id = ownId(g);
              const lifted = 'receivable_id' in g.target;
              return (
                <Card key={id} data={{ 'data-door-own': id }} tag={withShortDate(g.token_label)} title={r.name} sub={t(lifted ? 'dpay.own.lifted' : 'dpay.own.extra')} minor={g.amount_minor}>
                  <button type="button" className="tk-btn tk-btn--primary" data-door-act="give" aria-disabled={busy !== null} onClick={() => void askNow(id, { target: g.target }, { label: withShortDate(g.token_label), id, rider: r.name, customer: null })}>
                    <Ico n="cash" />
                    {lifted ? fill(t('dpay.give_to'), { name: r.name, amount: money(g.amount_minor) }) : fill(t('dpay.give'), { amount: money(g.amount_minor) })}
                  </button>
                </Card>
              );
            })}
          {shown.map((x) => {
              const asked = askedOf(x);
              const hers = waiting.find((a) => a.alert_id === asked);
              if (asked !== null) return <AskedCard key={x.door_payment_id} alert_id={asked} tag={x.token_label.replace(/ \d{4}-.*$/, '')} title={x.customer_name ?? x.rider.name} minor={amountOf(x)} waiting_for={hers?.waiting_for ?? []} onTakeBack={hers === undefined ? undefined : () => void takeBack(asked)} />;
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
                      <button type="button" className="tk-btn tk-btn--primary" data-door-act="came" onClick={() => (setErr(null), setAsking({ target: { door_payment_id: x.door_payment_id }, title: withShortDate(x.token_label), sub: fill(t('ds.chk.sub'), { mode: modeName(x.mode_id) }), what: whatOf(x), payment: x, ...(x.source === 'cashier' ? { order_id: x.order_id } : {}) }))}>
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

/** the request waits for a manager; only who asked can take it back */
function AskedCard(p: { alert_id: string; tag: string; title: string; minor: number | null; waiting_for: string[]; onTakeBack: (() => void) | undefined }) {
  return (
    <Card data={{ 'data-door-asked': p.alert_id }} tag={p.tag} title={p.title} sub={p.waiting_for.length > 0 ? fill(t('ds.waiting'), { names: p.waiting_for.join(', ') }) : t('ds.waiting_any')} minor={p.minor}>
      {p.onTakeBack !== undefined && (
        <button type="button" className="tk-btn" data-door-take-back="" onClick={p.onTakeBack}>
          {t('dpay.take_back')}
        </button>
      )}
    </Card>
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
function FoundSheet(p: { asking: Asking; modes: ReadonlyArray<NumberMode & { payment_class: string; is_active: boolean }>; modeName(id: string): string; onClose(): void; onAsk(body: AskReturn): Promise<string | null>; onPrices(order_id: string): Promise<Record<string, number>> }) {
  const x = p.asking.payment;
  const modes = [...new Set([...(x === null ? [] : [x.mode_id]), ...p.modes.filter((m) => m.payment_class !== 'cash' && m.is_active).map((m) => m.mode_id)])];
  const [mode_id, setMode] = useState(modes[0] ?? '');
  const [reference, setReference] = useState(x?.reference ?? '');
  const [amount, setAmount] = useState(x === null ? '' : amountText(x.seen_minor ?? x.shown_minor));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seen_minor = minorOf(Number(amount === '' ? 0 : amount));
  // QA R-40: nobody's phone showed a price: the order's own, in that method
  const [prices, setPrices] = useState<Record<string, number>>({});
  const { order_id } = p.asking;
  const { onPrices } = p;
  useEffect(() => {
    if (order_id === undefined) return;
    let live = true;
    void onPrices(order_id).then((x) => live && setPrices(x));
    return () => {
      live = false;
    };
  }, [order_id, onPrices]);
  const price_minor = order_id === undefined ? (x?.shown_minor ?? null) : (prices[mode_id] ?? prices['cash'] ?? null);
  const [much, setMuch] = useState<'ask' | number | null>(null);
  const wrong = numberError(p.modes.find((m) => m.mode_id === mode_id), reference); // ⚠️ 12r QA R-19
  const ready = !busy && mode_id !== '' && reference.trim() !== '' && wrong === null && seen_minor > 0;
  const go = async (sure = much === seen_minor) => {
    if (!ready) return;
    if (!sure && isMuch(seen_minor, price_minor)) return setMuch('ask'); // QA R-65
    setBusy(true);
    const why = await p.onAsk({ target: p.asking.target, mode_id, reference: reference.trim(), seen_minor });
    setBusy(false);
    if (why === null) p.onClose();
    else setErr(why);
  };
  if (much === 'ask' && price_minor !== null) return <MuchSheet seen_minor={seen_minor} price_minor={price_minor} onFix={() => setMuch(null)} onYes={() => (setMuch(seen_minor), void go(true))} />;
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
        <DoorPicture id={x?.door_payment_id ?? null} has={x?.has_photo === true} due={x?.photo_due} />
        <div className="dl-chk__f">
          <FoundFields modes={modes} mode_id={mode_id} onMode={(x) => (setErr(null), setMode(x))} reference={reference} onReference={(x) => (setErr(null), setReference(x))} amount={amount} onAmount={(x) => (setErr(null), setAmount(x))} modeName={p.modeName} price_minor={price_minor} wrong={wrong} />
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
  // QA R-69: the time is a left-to-right piece of its own: after the Urdu "today" it read "PM 6:42"
  const line = (x: TripRow) => `${x.business_date === null || x.business_date === today ? t('dpay.today') : shortDate(x.business_date)}, \u2066${timeText(x.dispatched_at, shell.clock.utcOffsetMs)}\u2069`;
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
                        {/* QA R-69: in Urdu the time and the number beside it are two things */}
                        <bdi>{line(x)}</bdi> · {fill(t(x.orders === 1 ? 'ds.orders_one' : 'ds.orders_n'), { n: String(x.orders) })}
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

