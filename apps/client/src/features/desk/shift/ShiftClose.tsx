import { shiftCashLines } from '@pos/domain';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { HubError } from '../../../api/hub-admin';
import { t } from '../../../i18n';
import { fill, type MessageKey } from '../../../i18n/en';
import type { CountShiftResult, HandoverCountResult } from '../../billing/contracts';
import { billingErrorKey } from '../../billing/errors';
import { Chip, Ico, Kbd, Money, Num, Rs, Tm, off } from '../parts';
import { DtText, TText, dt, type DeskKey } from '../i18n';
import { clockText, COUNT_NOTES, minorOf, money } from '../format';
import type { DeskShift } from '../data/types';
import { DIFF_REASONS, type DiffReason, type ShiftData, type ShiftNotes } from '../data/manager-types';
import '../manager/styles';
import { noteNeeded, noteReady } from '../reason-note';
import { NoteGrid, useNoteCount } from '../note-count';

// 05 v1.0.43 DU-20 (frames ShiftClose, ShiftCloseConfirm, ShiftCloseResult, ShiftHandover, ShiftCloseUrdu; gen/
// frames_flows.py `count_grid`, `shift_side`, frames_r2.py `shift_close_confirm`): My shift on the kiosk / tablet.
// The blind count by notes (05 v1.0.41 DB-10: Rs 5,000 … Rs 10 counts and the coins as an amount; the Σ is the count,
// B23: no expected figure before it), Count done asks "Close your shift with Rs X counted?" (05 v1.0.40 DG-13), then
// CountShift reveals the Cash difference (D-13): a reason is needed when the hub sends it for sign-off (above
// `variance_threshold_minor`), sent with the note (G-13). Hand over (DG-7) counts the same way for the next cashier
// and asks "Hand over to {name} with Rs X counted?". Close without counting (§6.18) stays for skip-blind-count holders.

const NOTE_KEY = { 5000: 'n5000', 1000: 'n1000', 500: 'n500', 100: 'n100', 50: 'n50', 20: 'n20', 10: 'n10' } as const;
const REASON_KEY: Record<DiffReason, DeskKey> = {
  change: 'shift.r.change',
  petty: 'shift.r.petty',
  card_as_cash: 'shift.r.card_as_cash',
  unknown: 'shift.r.unknown',
  count_again: 'shift.r.count_again',
};
// ⚠️ 12 v1.6 §8 (GAPS-cash reuse plan): the note pad is the shared `NoteGrid` / `useNoteCount` (desk/note-count.tsx)

export interface ShiftCloseProps {
  data: ShiftData;
  /** ⚠️ 05 v1.0.58 QA6-17: the hub's bill and shift frames (the route subscribes); absent = only the 15 s re-read */
  subscribeLive?: (onChange: () => void) => () => void;
  online: boolean;
  utcOffsetMs: number;
  /** 05 §3.11 `variance_threshold_minor` (the "needed above" line) */
  thresholdMinor: number;
  /** skip-blind-count granted */
  canSkip: boolean;
  /** the signed-in person: never offered as the next cashier */
  meName: string | null;
  /** the shift is closed (counted, handed over or skipped) and the screen is done */
  onDone: (how: 'counted' | 'handed' | 'skipped') => void;
  /** no own open shift (404 SHIFT_NOT_FOUND) */
  onNone?: () => void;
  /**
   * ⚠️ 05 v1.0.50 QD-9 (R3-9, F10): the branch's payment modes with their kind — "Card" is the card-kind modes only,
   * each wallet its own line. Absent: a mode is a card by its id or name.
   */
  modes?: ReadonlyArray<{ mode_id: string; kind: string }>;
}

type Result = { kind: 'counted'; r: CountShiftResult } | { kind: 'handed'; r: HandoverCountResult; to: string };

function notesOf(counts: readonly number[], coins: number): ShiftNotes {
  const n = Object.fromEntries(COUNT_NOTES.map((v, i) => [NOTE_KEY[v], counts[i] ?? 0])) as Omit<ShiftNotes, 'coins_minor'>;
  return { ...n, coins_minor: minorOf(coins) };
}

/** ⚠️ 05 v1.0.61 QA8-3 (R8-3): THE rule on the counter — a picked reason, and "Don't know" only with a typed note (the
 *  hub refuses it without one: 400 { field: note }) */
export const DIFF_NOTE_NEEDED_BY: readonly DiffReason[] = ['unknown'];
// ⚠️ 05 v1.0.88 QA24-12: the desk's one rule of a reason's note (reason-note.tsx), "Don't know" being this sheet's
export function reasonReady(reason: DiffReason | null, note: string): boolean {
  return noteReady(reason, note, DIFF_NOTE_NEEDED_BY);
}

export function ShiftClose(p: ShiftCloseProps) {
  const { data } = p;
  const [shift, setShift] = useState<DeskShift | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<'count' | 'handover'>('count');
  const nc = useNoteCount();
  const { counts, coins } = nc;
  const [dialog, setDialog] = useState<'confirm' | 'skip' | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [people, setPeople] = useState<Array<{ staff_id: string; display_name: string }> | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [skipNote, setSkipNote] = useState('');

  // ⚠️ 05 v1.0.67 SM-4 (system map B7.2): once this screen closed the shift, nothing reads "my shift" again — its
  // ShiftClosed frame answered 404 and swapped the result (the shift report) for "Open your shift"
  const closedHere = useRef(false);
  const load = useCallback(async () => {
    if (closedHere.current) return;
    const r = await data.shift();
    if (closedHere.current) return;
    if (r.ok) {
      setShift(r.data);
      setFailed(false);
    } else if (r.error.kind === 'api' && r.error.code === 'SHIFT_NOT_FOUND') p.onNone?.();
    else setFailed(true);
  }, [data, p.onNone]);
  useEffect(() => void load(), [load]);
  // ⚠️ 05 v1.0.58 QA6-17 (R6-17): My shift follows the hub live — a wallet payment verified or marked Not received on the
  // manager's phone, a payment, a drop, a petty entry: the shift is read again on its frames (and every 15 s, a frame
  // lost while the socket was down), never only after a reload. The counts typed so far stay.
  const subscribeLive = p.subscribeLive;
  useEffect(() => subscribeLive?.(() => void load()), [subscribeLive, load]);
  useEffect(() => {
    const id = setInterval(() => void load(), 15_000);
    return () => clearInterval(id);
  }, [load]);
  useEffect(() => {
    if (mode !== 'handover' || people !== null) return;
    void data.roster().then((r) => setPeople(r.ok ? r.data : []));
  }, [mode, people, data]);

  const counted = nc.total_minor;
  // ⚠️ 05 v1.0.52 QA4-23 (R4-23): the hub's list of who can take the drawer (take-payment + manage-own-shift) — order
  // takers (Bilal, Owais) are never offered; an older hub: the roster as before
  const receivers = (shift?.handover_to ?? people ?? []).filter((x) => x.display_name !== p.meName && x.display_name !== shift?.staff_name);
  const toName = receivers.find((x) => x.staff_id === to)?.display_name ?? null;
  const ready = shift !== null && p.online && !busy && (mode === 'count' || to !== null);

  // keys: digits type into the picked row, Backspace, ↑ ↓, Enter = Count done; Esc closes a dialog / the handover
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e) => {
    const target = e.target as HTMLElement | null;
    if (target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (result !== null) return;
    if (dialog !== null) {
      if (e.key === 'Escape') setDialog(null);
      return;
    }
    if (/^\d$/.test(e.key)) nc.digit(Number(e.key));
    else if (e.key === 'Backspace') nc.backspace();
    else if (e.key === 'ArrowDown') nc.down();
    else if (e.key === 'ArrowUp') nc.up();
    else if (e.key === 'Enter') {
      if (ready) countDone();
    } else if (e.key === 'Escape' && mode === 'handover') setMode('count');
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  // ⚠️ 05 v1.0.55 QA5-44 (R5-44): blind close = count → show the difference → confirm close. "Count done — show the
  // difference" re-reads the shift (its expected cash now) and shows counted · should be · difference; the shift
  // closes only on "Yes, close shift" (CountShift). Before the count no expected figure shows (B23).
  const [diff, setDiff] = useState<{ expected_minor: number; variance_minor: number; not_received_minor: number } | null>(null);
  // ⚠️ 05 v1.0.59 QA7-3 (R7-3, R6-9): ANY difference needs a reason BEFORE the close — picked in this dialog; "Yes, close
  // shift" stays off until one is picked (the post-close reason step is gone)
  const [diffReason, setDiffReason] = useState<DiffReason | null>(null);
  const [diffNote, setDiffNote] = useState('');
  const needReason = diff !== null && diff.variance_minor !== 0;
  // ⚠️ 05 v1.0.61 QA8-3 (R8-3): "Don't know" is a reason only with a typed note — count and hand-over alike
  const reasonOk = !needReason || reasonReady(diffReason, diffNote);
  const countDone = () => {
    setDiff(null);
    setDiffReason(null);
    setDiffNote('');
    // ⚠️ 05 v1.0.59 QA7-3: a hand-over reads the difference too (its reason is asked before it closes)
    if (shift !== null)
      void data.countPreview?.({ shift_id: shift.shift_id, counted_minor: counted }).then((r) => r.ok && setDiff({ expected_minor: r.data.expected_minor, variance_minor: r.data.variance_minor, not_received_minor: r.data.not_received_minor ?? 0 }));
    setDialog('confirm');
  };
  const send = async () => {
    if (shift === null || busy || !p.online) return;
    setBusy(true);
    setErr(null);
    const notes = notesOf(counts, coins);
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3, R6-9): a difference closes only with its reason (the hub refuses without one)
    if (!reasonOk) return setBusy(false);
    const why: { reason_code?: DiffReason; note?: string } = needReason && diffReason !== null ? { reason_code: diffReason, ...(diffNote.trim() === '' ? {} : { note: diffNote.trim() }) } : {};
    if (mode === 'handover') {
      if (to === null) return setBusy(false);
      closedHere.current = true; // SM-4: its ShiftClosed frame may come before this answer
      const r = await data.handoverCount({ shift_id: shift.shift_id, counted_minor: counted, notes, to_staff_id: to, ...why });
      setBusy(false);
      setDialog(null);
      if (!r.ok) return (closedHere.current = false), setErr(errText(r.error));
      setResult({ kind: 'handed', r: r.data, to: toName ?? '' });
    } else {
      closedHere.current = true; // SM-4: its ShiftClosed frame may come before this answer
      const r = await data.countShift({ shift_id: shift.shift_id, counted_minor: counted, notes, ...why });
      setBusy(false);
      setDialog(null);
      if (!r.ok) return (closedHere.current = false), setErr(errText(r.error));
      setResult({ kind: 'counted', r: r.data });
    }
  };
  const skip = async () => {
    if (shift === null || busy || !p.online) return;
    setBusy(true);
    const note = skipNote.trim();
    const r = await data.skipCount({ shift_id: shift.shift_id, ...(note === '' ? {} : { note }) });
    setBusy(false);
    setDialog(null);
    if (!r.ok) return setErr(errText(r.error));
    p.onDone('skipped');
  };

  if (shift === null)
    return (
      <div className="dk-root dk-root--kiosk">
        <main className="dk-page">
          <div className="dk-main">
            {failed && (
              <div className="tk-banner tk-banner--warn dk-x-r14" role="alert">
                <Ico n="warn" />
                <span>{dt('desk.failed')}</span>
                <button type="button" className="tk-btn dk-x-offdo" onClick={() => void load()}>
                  {dt('desk.retry')}
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    );

  if (result !== null) return <ShiftResult {...p} shift={shift} result={result} counted={counted} />;

  const grid = <NoteGrid nc={nc} coinsLabel={dt('shift.coins')} />;
  const sum = (
    <div className="dk-sum">
      <span>{dt('shift.counted')}</span>
      <Money m={counted} />
    </div>
  );
  const errLine = err !== null && (
    <div className="tk-banner tk-banner--warn dk-x-r14" role="alert">
      <Ico n="warn" />
      <span>{err}</span>
    </div>
  );
  const main =
    mode === 'handover' ? (
      <>
        <div className="dk-h">
          <div>
            <h1>{dt('shift.handover_t')}</h1>
            <p>{dt('shift.handover_p')}</p>
          </div>
        </div>
        <div className="dk-fld">
          <label>{dt('shift.handover_to')}</label>
          <div className="dk-reasons">
            {receivers.map((x) => (
              <button key={x.staff_id} type="button" className={x.staff_id === to ? 'is-sel' : ''} onClick={() => setTo(x.staff_id)}>
                {x.display_name}
              </button>
            ))}
          </div>
        </div>
        {grid}
        {sum}
        {errLine}
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--primary" {...off(!ready)} onClick={() => ready && countDone()}>
          <Ico n="switch" />
          {toName === null ? t('billing.shift.pick_receiver') : dt('shift.handover_btn', { n: toName })}
        </button>
      </>
    ) : (
      <>
        <div className="dk-h">
          <div>
            <h1>{dt('shift.close_t')}</h1>
            <p>{dt('shift.close_p')}</p>
          </div>
          {p.canSkip && (
            <button type="button" className="tk-btn tk-btn--lg dk-u3-auto" onClick={() => setDialog('skip')}>
              {t('billing.shift.skip')}
            </button>
          )}
          {shift.is_drawer && (
            <button type="button" className="tk-btn tk-btn--lg" onClick={() => setMode('handover')}>
              <Ico n="user" />
              {dt('shift.handover')}
            </button>
          )}
        </div>
        {grid}
        {sum}
        {errLine}
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--primary" {...off(!ready)} onClick={() => ready && countDone()}>
          {dt('shift.count_done')} <Kbd k="Enter" />
        </button>
      </>
    );
  const side = (
    <>
      <ShiftSide shift={shift} cash={null} {...(p.modes === undefined ? {} : { modes: p.modes })} />
      {mode === 'count' && (
        <div className="dk-card">
          <h2>
            <Ico n="info" />
            {dt('shift.mine')}
          </h2>
          <p>
            {/* ⚠️ 05 v1.0.48 QB-11 (R2-28): the drawer by the hub's name, never a hard-coded "Counter 1" */}
            {shift.drawer_name ? (
              <TText k="billing.desk.shift_since" v={{ t: <Tm>{clockText(shift.opened_at, p.utcOffsetMs)}</Tm>, drawer: shift.drawer_name, n: <Rs m={shift.float_minor} /> }} />
            ) : (
              <TText k="billing.desk.shift_since_anon" v={{ t: <Tm>{clockText(shift.opened_at, p.utcOffsetMs)}</Tm>, n: <Rs m={shift.float_minor} /> }} />
            )}
          </p>
        </div>
      )}
    </>
  );
  return (
    <div className="dk-root dk-root--kiosk" data-shift-state="open">
      <main className="dk-page">
        <div className="dk-main">{main}</div>
        <div className="dk-side">{side}</div>
      </main>
      {dialog !== null && <div className="tk-scrim" onClick={() => setDialog(null)} />}
      {dialog === 'confirm' && (
        <div className="tk-dlg dk-u3-dlg680" role="dialog">
          <h2>{mode === 'handover' ? fill(t('billing.shift.confirm_handover'), { name: toName ?? '', amount: money(counted) }) : dt('shiftok.title', { n: money(counted) })}</h2>
          {mode === 'count' && diff !== null && (
            <div className="dk-diff" data-diff-before-close="">
              <div>
                <small>{dt('shift.counted')}</small>
                <Money m={counted} />
              </div>
              <div>
                <small>{dt('shift.expected')}</small>
                <Money m={diff.expected_minor} />
              </div>
              <div className={diff.variance_minor < 0 ? 'is-short' : undefined}>
                <small>
                  {dt('shift.diff')}
                  {diff.variance_minor !== 0 && ` · ${dt(diff.variance_minor < 0 ? 'shift.short' : 'shift.over')}`}
                </small>
                <Money m={diff.variance_minor} />
              </div>
            </div>
          )}
          {/* ⚠️ 05 v1.0.54 R5-39 in the preview: the wallet not received is its own line, never in the difference */}
          {mode === 'count' && diff !== null && diff.not_received_minor > 0 && (
            <div className="dk-kv" data-preview-not-received>
              {t('desk.s5.wallet_not_received')}
              <Money m={-diff.not_received_minor} />
            </div>
          )}
          {needReason && (
            <>
              <div className="dk-fld">
                <label>
                  <TText k={diff.variance_minor > 0 ? 'billing.shift.why_extra_n' : 'billing.shift.why_short_n'} v={{ n: <Rs m={Math.abs(diff.variance_minor)} /> }} />
                </label>
                <div className="dk-reasons dk-reasons--3">
                  {DIFF_REASONS.map((k) => (
                    <button key={k} type="button" data-diff-reason={k} className={k === diffReason ? 'is-sel' : ''} aria-pressed={k === diffReason} onClick={() => setDiffReason(k)}>
                      {k === 'count_again' ? t('billing.desk.r_miscounted') : dt(REASON_KEY[k])}
                    </button>
                  ))}
                </div>
              </div>
              <div className="dk-fld">
                {/* ⚠️ 05 v1.0.62 QA9-13 (R9-13): after "Don't know" the note is required — and says so (reasonReady) */}
                <label data-diff-note-label>{noteNeeded(diffReason, DIFF_NOTE_NEEDED_BY) ? t('billing.shift.note_required') : dt('common.note')}</label>
                <div className="dk-in">
                  <input className="dk-u3-note" dir="auto" maxLength={200} value={diffNote} onChange={(e) => setDiffNote(e.currentTarget.value)} />
                </div>
              </div>
            </>
          )}
          <p>{dt('shiftok.p')}</p>
          <div className="tk-dlg__acts">
            <button
              type="button"
              className="tk-btn tk-btn--lg"
              onClick={() => {
                // ⚠️ 05 v1.0.47 QA-29 (F46): "Count again" is a real recount — the rows start from zero
                setDialog(null);
                nc.reset();
              }}
            >
              {dt('shiftok.no')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...off(busy || !p.online || (data.countPreview !== undefined && diff === null) || !reasonOk)} onClick={() => void send()}>
              <Ico n="lock" />
              {mode === 'handover' ? t('billing.shift.confirm_handover_yes') : dt('shiftok.yes')}
            </button>
          </div>
        </div>
      )}
      {dialog === 'skip' && (
        <div className="tk-dlg dk-u3-dlg680" role="dialog">
          <h2>{t('billing.shift.skip')}</h2>
          <p>{t('billing.shift.skip_what')}</p>
          <div className="dk-fld">
            <label>{dt('common.note')}</label>
            <div className="dk-in">
              <input className="dk-u3-note" dir="auto" maxLength={200} value={skipNote} onChange={(e) => setSkipNote(e.currentTarget.value)} />
            </div>
          </div>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg" onClick={() => setDialog(null)}>
              {dt('common.cancel')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...off(busy || !p.online)} onClick={() => void skip()}>
              {t('billing.shift.skip')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** gen/frames_flows.py `shift_side`: this shift's card, wallet payments to verify (DB-4); cash hidden until counted (B23) */
export function ShiftSide({ shift, cash }: { shift: DeskShift; cash: number | null }) {
  // ⚠️ 05 v1.0.50 QD-4 (R3-9, F10): "Card" = the card methods only (digital AND kind card); wallets are their own line
  // (an older hub without `mode_kind`: every digital row, as before)
  const net = (keep: (x: DeskShift['takings'][number]) => boolean) => shift.takings.filter(keep).reduce((a, x) => a + (x.in_minor ?? 0) - (x.out_minor ?? 0), 0);
  const card = net((x) => x.payment_class === 'digital' && (x.mode_kind === undefined || x.mode_kind === 'card'));
  const hasWallet = shift.takings.some((x) => x.mode_kind === 'static_qr');
  const wallets = net((x) => x.payment_class === 'digital' && x.mode_kind === 'static_qr');
  const petty = shift.petty.filter((x) => x.kind === 'out').reduce((a, x) => a + x.amount_minor, 0);
  const pettyIn = shift.petty.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount_minor, 0);
  const rows: Array<[ReactNode, ReactNode]> = [
    [dt('shift.card'), <Money m={card} />],
    ...(hasWallet ? ([[t('billing.shift.wallets'), <Money m={wallets} />]] as Array<[string, ReactNode]>) : []),
    [dt('shift.cash'), cash === null ? <span className="muted dk-u3-hidden">{dt('desk.take.cash_hidden')}</span> : <Money m={cash} />],
    [dt('shift.petty'), <Money m={-petty} />],
    // ⚠️ 05 v1.0.76 QA17 NIT 34: the cash put in too ("+1,000" was missing)
    ...(pettyIn > 0 ? ([[t('desk.sm4.petty_in'), <Money m={pettyIn} />]] as Array<[string, ReactNode]>) : []),
    [dt('shift.advances'), <Money m={shift.open_advances_minor} />],
    // ⚠️ 05 v1.0.50 R3-Q4 (MUST RUN 6): the cash taken to the safe this shift
    [
      <>
        {t('billing.shift.cash_to_safe')}
        {/* ⚠️ 05 v1.0.58 QA6 NIT: the number of drops only when there were some (never "Cash to safe · 0") */}
        {shift.cash_to_safe.count > 0 && (
          <>
            {' · '}
            <Num>{shift.cash_to_safe.count}</Num>
          </>
        )}
      </>,
      <Money m={shift.cash_to_safe.amount_minor} />,
    ],
    [
      dt('ver.shift'),
      <Chip tone="warn" icon="qr">
        <DtText k="ver.total" v={{ n: <Num>{shift.unverified.count}</Num>, m: <Rs m={shift.unverified.amount_minor} /> }} />
      </Chip>,
    ],
    // ⚠️ 05 v1.0.50 S5 / v1.0.54 R5-39: wallet money marked Not received — its own shortage line (never in the cash or its difference)
    ...(shift.not_received_minor > 0
      ? ([[<span data-not-received-line>{t('desk.s5.wallet_not_received')}</span>, <Money m={-shift.not_received_minor} />]] as Array<[ReactNode, ReactNode]>)
      : []),
  ];
  return (
    <div className="dk-card">
      <h2>
        <Ico n="cash" />
        {dt('shift.takings')}
      </h2>
      {rows.map(([a, b], i) => (
        <div key={i} className="dk-kv">
          {a}
          {b}
        </div>
      ))}
    </div>
  );
}

/** frame ShiftCloseResult: counted · should be · the difference; the reason when the hub sends it for sign-off */
function ShiftResult(p: ShiftCloseProps & { shift: DeskShift; result: Result; counted: number }) {
  const r = p.result.r;
  const counted = p.result.kind === 'handed' ? p.result.r.counted_minor : p.counted;
  const v = r.variance_minor;
  const signOff = r.sign_off !== null;
  // ⚠️ 05 v1.0.59 QA7-3: the reason was given before the close (in the confirm dialog) — nothing more to ask here
  const finish = () => p.onDone(p.result.kind);
  // ⚠️ 05 v1.0.67 SM-4 (system map B7.2): the shift report — on screen and printed once at the close ("Print again")
  const [slip, setSlip] = useState<'printing' | 'printed' | 'not_printed' | null>(null);
  const printed = useRef(false);
  const printSlip = useCallback(async () => {
    if (p.data.printShiftReport === undefined) return;
    setSlip('printing');
    const res = await p.data.printShiftReport(p.shift.shift_id);
    setSlip(res.ok && res.data.printed ? 'printed' : 'not_printed');
  }, [p.data, p.shift.shift_id]);
  useEffect(() => {
    if (printed.current) return;
    printed.current = true;
    void printSlip();
  }, [printSlip]);
  // ⚠️ 05 v1.0.71 QA13-11: the shift as the hub reads it AFTER the count (the view loaded for counting was blind, B23:
  // its cash rows null, so "Cash back" read 0); until it answers, the loaded view
  const [after, setAfter] = useState<DeskShift | null>(null);
  useEffect(() => {
    let live = true;
    void p.data.shift(p.shift.shift_id).then((res) => live && res.ok && setAfter(res.data));
    return () => void (live = false);
  }, [p.data, p.shift.shift_id]);
  const sh = after ?? p.shift;
  const pettyIn = sh.petty.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount_minor, 0);
  const pettyOut = sh.petty.filter((x) => x.kind !== 'in').reduce((a, x) => a + x.amount_minor, 0);
  // ⚠️ 05 v1.0.71 QA13-11: THE rule of the slip too (@pos/domain shiftCashLines): Cash taken = tendered − change, once;
  // Cash back (returns); Net cash; an advance's returned cash on its own line. Before the after-count read answers, the
  // net is the count's remainder (expected − opening − petty − safe), the figure the screen always showed.
  const lines =
    after === null
      ? { cash_taken_minor: r.expected_minor - sh.float_minor - pettyIn + pettyOut + sh.cash_to_safe.amount_minor, cash_back_minor: 0, net_cash_minor: r.expected_minor - sh.float_minor - pettyIn + pettyOut + sh.cash_to_safe.amount_minor, advances_returned_minor: 0 }
      : shiftCashLines({ takings: after.takings, float_minor: after.float_minor, petty_in_minor: pettyIn, petty_out_minor: pettyOut, cash_to_safe_minor: after.cash_to_safe.amount_minor, expected_minor: r.expected_minor, ...(after.rider === undefined ? {} : { rider: after.rider }) }); // ⚠️ 05 v1.0.102 DZ-5 (12 v1.6 QA R3-13)
  const rider = after?.rider;
  return (
    <div className="dk-root dk-root--kiosk">
      <main className="dk-page">
        <div className="dk-main">
          <div className="dk-h">
            <div>
              <h1>{dt('shift.diff')}</h1>
              {/* ⚠️ 05 v1.0.50 QD-13 (R3-36): only a difference sent for sign-off says a manager signs it off (never at 0) */}
              {signOff && <p>{dt('shift.signoff')}</p>}
            </div>
          </div>
          <div className="dk-diff">
            <div>
              <small>{dt('shift.counted')}</small>
              <Money m={counted} />
            </div>
            <div>
              <small>{dt('shift.expected')}</small>
              <Money m={r.expected_minor} />
            </div>
            <div className={v < 0 ? 'is-short' : undefined}>
              <small>
                {dt('shift.diff')}
                {v !== 0 && ` · ${dt(v < 0 ? 'shift.short' : 'shift.over')}`}
              </small>
              <Money m={v} />
            </div>
          </div>
          <div className="dk-card" data-shift-report>
            <h2>
              <Ico n="cash" />
              {t('desk.sm4.title')}
            </h2>
            <div className="dk-kv">
              {p.shift.staff_name ?? ''}
              <span>
                {clockText(p.shift.opened_at, p.utcOffsetMs)}
              </span>
            </div>
            {(
              [
                ['desk.sm4.opening', p.shift.float_minor],
                // ⚠️ 05 v1.0.71 QA13-11: always the three lines, as the slip
                ['desk.sm4.cash_taken', lines.cash_taken_minor],
                ['desk.sm4.cash_back', -lines.cash_back_minor],
                ['desk.sm4.net_cash', lines.net_cash_minor],
                // ⚠️ 05 v1.0.76 QA17-4: every line the paper prints, so the screen adds up to Expected
                ...(pettyIn !== 0 ? ([['desk.sm4.petty_in', pettyIn]] as const) : []),
                ...(pettyOut !== 0 ? ([['desk.sm4.petty_out', -pettyOut]] as const) : []),
                ...(sh.cash_to_safe.amount_minor !== 0 ? ([['desk.sm4.to_safe', -sh.cash_to_safe.amount_minor]] as const) : []),
                // ⚠️ 05 v1.0.102 DZ-5 (12 v1.6 QA R3-13 (1)): rider money as its own lines, never "Advances returned"
                // ⚠️ 05 v1.0.103 DZ-8 (owner D-13, QA R3-19 (1)(2)): gross — Change money out / back, Rider short / extra (an
                // older hub's view: DZ-5's net "Rider cash back"); the same sum, so Expected is unchanged
                ...(rider !== undefined && rider.floats_out_minor !== 0 ? ([['desk.sm4.rider_out', -rider.floats_out_minor]] as const) : []),
                ...(rider === undefined ? [] : rider.floats_back_minor === undefined ? (rider.cash_back_minor !== 0 ? ([['desk.sm4.rider_back', rider.cash_back_minor]] as const) : []) : ([['desk.sm4.rider_floats_back', rider.floats_back_minor], ['desk.sm4.rider_short', -(rider.short_minor ?? 0)], ['desk.sm4.rider_extra', rider.extra_minor ?? 0]] as const).filter(([, v]) => v !== 0)),
                ...(rider !== undefined && rider.short_repaid_minor !== 0 ? ([['desk.sm4.rider_repaid', rider.short_repaid_minor]] as const) : []),
                ...(lines.advances_returned_minor !== 0 ? ([['desk.sm4.advances_returned', lines.advances_returned_minor]] as const) : []),
                ['desk.sm4.expected', r.expected_minor],
                ['desk.sm4.counted', counted],
                ['desk.sm4.diff', v],
              ] as const
            ).map(([k, m]) => (
              <div key={k} className="dk-kv">
                {k === 'desk.sm4.to_safe' ? fill(t(k), { n: String(sh.cash_to_safe.count) }) : t(k)}
                <Money m={m} />
              </div>
            ))}
            {/* ⚠️ 05 v1.0.103 DZ-8 (owner D-13) + owner D-16: memo lines, never in Expected — what the riders handed in (= for
                bills + change money back − short + extra), the shift's rider shorts lost, the delivery charges (05 DZ-7) */}
            {memoLines(rider, after?.delivery_charge_minor).map(([k, m]) => (
              <div key={k} className="dk-kv muted" data-memo>
                {t(k)}
                <Money m={m} />
              </div>
            ))}
            {/* ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the shift's returns, with who approved them (a memo: the cash
                part is already in Cash back) */}
            {after?.returns !== undefined && after.returns.count > 0 && (
              <>
                <div className="dk-kv muted" data-memo data-returns>
                  {fill(t('billing.report.returns'), { count: String(after.returns.count) })}
                  <Money m={after.returns.amount_minor} />
                </div>
                {after.returns.approvers.length > 0 && (
                  <div className="dk-kv muted" data-memo data-returns-by>
                    {fill(t('billing.report.returns_approved'), { names: after.returns.approvers.map((a) => a.name ?? '—').join(', ') })}
                  </div>
                )}
              </>
            )}
            {p.data.printShiftReport !== undefined && (
              <div className="dk-kv" data-shift-slip={slip ?? ''}>
                <span className="muted">{slip === 'printed' ? t('desk.sm4.printed') : slip === 'not_printed' ? t('desk.sm4.not_printed') : t('desk.sm4.printing')}</span>
                <button type="button" className="tk-btn" {...off(!p.online || slip === 'printing')} onClick={() => p.online && slip !== 'printing' && void printSlip()}>
                  {t('desk.sm4.print_again')}
                </button>
              </div>
            )}
          </div>
          {/* ⚠️ 05 v1.0.54 R5-39: the wallet not received is its own shortage line — never in "Should be" or the cash difference */}
          {(r.not_received_minor ?? p.shift.not_received_minor) > 0 && (
            <div className="dk-kv" data-wallet-not-received>
              {t('desk.s5.wallet_not_received')}
              <Money m={-(r.not_received_minor ?? p.shift.not_received_minor)} />
            </div>
          )}
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--primary" onClick={finish}>
            {signOff && <Ico n="shield" />}
            {signOff ? dt('shift.close_btn') : dt('common.close')}
          </button>
        </div>
        <div className="dk-side">
          <ShiftSide shift={p.shift} cash={r.expected_minor} {...(p.modes === undefined ? {} : { modes: p.modes })} />
        </div>
      </main>
    </div>
  );
}

function errText(e: HubError): string {
  if (e.kind === 'signed_out') return t('billing.shift.signed_out');
  if (e.kind !== 'api') return t('tables.toast.needs_hub');
  if (e.code === 'BUSINESS_DAY_NOT_OPEN') return t('billing.shift.day_not_open');
  if (e.code === 'PERMISSION_DENIED' && e.details['reason'] === 'skip_not_granted') return t('errors.PERMISSION_DENIED.skip_not_granted');
  return t(billingErrorKey(e.code, e.details));
}

/** ⚠️ 05 v1.0.103 DZ-8 (owner D-13) + owner D-16: the close screen's memo lines (the paper's, after Difference). */
function memoLines(rider: DeskShift['rider'], delivery_charge_minor: number | undefined): Array<readonly [MessageKey, number]> {
  const lines: Array<readonly [MessageKey, number]> =
    rider?.handed_in_minor === undefined
      ? []
      : [
          ['desk.sm4.riders_handed_in', rider.handed_in_minor],
          ['desk.sm4.rider_for_bills', rider.handed_in_minor - rider.cash_back_minor],
          ['desk.sm4.rider_written_off', rider.written_off_minor ?? 0],
        ];
  return [...lines, ['billing.report.delivery_charges', delivery_charge_minor ?? 0] as const].filter(([, v]) => v !== 0);
}
