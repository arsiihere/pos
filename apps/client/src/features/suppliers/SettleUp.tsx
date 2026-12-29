import type { SupplierLineWire, SupplierStatementResponse } from '@pos/events';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { StateLine, useCanSend } from '../inventory/parts';
import { useSend } from './api';
import { AmountBox, Choice, DateBox, Lock, minorOf } from './forms';
import { day, periodOf, rs } from './format';
import { Balance, StatementTable } from './Statement';

// 14 v0.3 §3.9 (P-35 – P-38, 7B; picture 47): our balance of a day beside the supplier's. The hub's figures; only the
// difference is worked out here, and the hub checks it once more.

export interface Settling {
  up_to: string;
  claimed: string;
  /** what the amount means; null = as our own balance is */
  side: 'owe' | 'advance' | null;
}
type AgreedDay = SupplierStatementResponse['agreed'];

const DAY_MS = 86_400_000;
const move = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** P-35: yesterday, or today when yesterday is agreed already */
export function startSettling(today: string, agreed: AgreedDay): Settling {
  const yesterday = move(today, -1);
  return { up_to: agreed !== null && yesterday <= agreed.up_to ? today : yesterday, claimed: '', side: null };
}

/** the lines to look in; null = this day cannot be agreed */
export function settlePeriod(up_to: string, today: string, agreed: AgreedDay): { from: string; to: string } | null {
  if (up_to === '' || up_to > today || (agreed !== null && up_to <= agreed.up_to)) return null;
  return { from: agreed === null ? periodOf('three', up_to).from : (agreed.added_from ?? move(agreed.up_to, 1)), to: up_to };
}

export function SettleUp({ data: fresh, ready, value, onChange, onOpen, onBill, onReduce, onPaid, onAgreed, onStale }: { data: SupplierStatementResponse; /** `data` is of this period */ ready: boolean; value: Settling; onChange: (v: Settling) => void; onOpen: (l: SupplierLineWire) => void; onBill: (() => void) | null; onReduce: () => void; /** what is missing on our side to say the same; 0 = they say more */ onPaid: (missing: number) => void; onAgreed: (said: string) => void; onStale: () => void }) {
  const send = useSend();
  const canSend = useCanSend(send.lost);
  // P7B-03: until the answer is here the page stands as it was sent: a fresh one may bring this very line already
  const sent = useRef(fresh);
  const waits = send.busy || send.lost;
  const data = waits ? sent.current : fresh;
  const { agreed, today } = data;
  const fits = settlePeriod(value.up_to, today, agreed) !== null;
  const ours = data.after_minor;
  const shown = fits && (ready || waits);
  const side = value.side ?? (shown && ours < 0 ? 'advance' : 'owe');
  const typed = minorOf(value.claimed);
  const theirs = typed === null ? null : side === 'advance' ? 0 - typed : typed;
  const more = theirs === null ? null : theirs - ours;
  /** nothing was entered since "Settle up" was opened, or a form came back to it */
  const back = useRef(true);
  const follow = data.bills.filter((b) => b.state === 'to_follow' && b.date <= value.up_to).length;
  const set = (p: Partial<Settling>) => ((back.current = false), send.say(null), onChange({ ...value, ...p }));
  const agree = async () => {
    sent.current = data;
    const r = await send.run('AgreeSupplierBalance', { supplier_id: data.supplier.supplier_id, up_to: value.up_to, claimed_minor: theirs!, seen_seq: data.seen_seq });
    if (r?.ok === true) return onAgreed(fill(t('kh.agree.done'), { day: day(value.up_to) }));
    if (r !== null && !r.ok && r.error.kind === 'api') onStale();
  };
  const advance = ours < 0 && (theirs ?? 0) <= 0;
  const word = (minor: number) => (advance ? (minor > 0 ? 'kh.agree.adv_less' : 'kh.agree.adv_more') : minor > 0 ? 'kh.agree.more' : 'kh.agree.less');
  return (
    <>
      <section className="kh-card kh-narrow" data-form="settle">
        <Lock send={send}>
          {shown && (ours < 0 || value.side !== null) && <Choice label={t('kh.agree.which')} name="side" value={side} options={(['owe', 'advance'] as const).map((k) => ({ k, text: t(`kh.agree.${k}`) }))} onPick={(k) => set({ side: k })} />}
          <div className="kh-two">
            <DateBox label={t('kh.agree.up_to')} name="up_to" value={value.up_to} max={today} bad={!fits} onChange={(up_to) => set({ up_to })} />
            <AmountBox label={t(side === 'advance' ? 'kh.agree.they_have' : 'kh.agree.they_say')} name="claimed" value={value.claimed} onChange={(claimed) => set({ claimed })} />
          </div>
        </Lock>
        {!fits && <p className="kh-red" role="alert">{agreed !== null && value.up_to !== '' && value.up_to <= agreed.up_to ? (agreed.up_to >= today ? t('kh.agree.already_today') : fill(t('kh.agree.already'), { day: day(agreed.up_to) })) : t('kh.err.date')}</p>}
        {fits && !shown && <p>{t('kh.loading')}</p>}
        {shown && (
          <div className="kh-ours" data-ours={ours}>
            <span>{fill(t('kh.agree.ours'), { day: day(value.up_to) })}</span>
            <Balance minor={ours} strong />
          </div>
        )}
        {shown && follow > 0 && <p className="kh-wrn">{follow === 1 ? t('kh.to_follow_one') : fill(t('kh.to_follow'), { n: String(follow) })}</p>}
        {shown && more !== null && more !== 0 && (
          <>
            <div className="kh-note" role="status" data-difference={more}>
              <p>
                <b>{fill(t(word(more)), { amount: rs(more) })}</b>
              </p>
              <p>{t('kh.agree.look')}</p>
            </div>
            <div className="kh-btns is-fill">
              {onBill !== null && (
                <button type="button" className="btn" onClick={onBill}>
                  {t('kh.add_bill')}
                </button>
              )}
              <button type="button" className="btn" onClick={onReduce}>
                {t('kh.reduce')}
              </button>
              <button type="button" className="btn" onClick={() => onPaid(Math.max(-more, 0))}>
                {t('kh.agree.owner_bank')}
              </button>
            </div>
          </>
        )}
        {shown && more === 0 && (
          <>
            <StateLine tone="ok" text={fill(t('kh.agree.same'), { amount: ours < 0 ? fill(t('kh.advance_of'), { amount: rs(ours) }) : rs(ours) })} />
            <div className="kh-btns is-fill">
              <AgreeButton rest={back.current} disabled={send.busy || !canSend} text={send.lost ? t('kh.try_again') : fill(t('kh.agree.agreed'), { day: day(value.up_to) })} onTap={() => void agree()} />
            </div>
          </>
        )}
        {send.error !== null && <StateLine tone="danger" text={send.error} />}
      </section>
      {shown && (
        <section className="kh-card">
          <StatementTable data={data} onOpen={onOpen} />
        </section>
      )}
    </>
  );
}

const AGREE_REST_MS = 1_500;
/**
 * 08e P7B-01: a form that made both the same leaves this button where its Save stood. For a moment it takes no tap (`rest`)
 * and shows it, so that a second tap on Save agrees nothing.
 */
function AgreeButton({ rest, disabled, text, onTap }: { rest: boolean; disabled: boolean; text: string; onTap: () => void }) {
  const [resting, setResting] = useState(rest);
  useEffect(() => {
    if (!resting) return undefined;
    const timer = setTimeout(() => setResting(false), AGREE_REST_MS);
    return () => clearTimeout(timer);
  }, [resting]);
  return (
    <button type="button" className="btn btn--primary" disabled={disabled || resting} onClick={onTap}>
      {text}
    </button>
  );
}

/** P-37, on the page: what is agreed, and what came behind it */
export function AgreedNote({ agreed }: { agreed: NonNullable<AgreedDay> }) {
  if (agreed.added === 0) return <p className="kh-sub" data-agreed={agreed.up_to}>{fill(t('kh.agree.done'), { day: day(agreed.up_to) })}</p>;
  const amount = agreed.added_minor < 0 ? fill(t('kh.agree.less_amount'), { amount: rs(agreed.added_minor) }) : rs(agreed.added_minor);
  return (
    <div className="kh-note" data-agreed={agreed.up_to} data-added={agreed.added}>
      <p>
        {fill(t('kh.agree.was'), { day: day(agreed.up_to) })} {fill(t(agreed.added === 1 ? 'kh.agree.later_one' : 'kh.agree.later'), { n: String(agreed.added), amount })}
      </p>
    </div>
  );
}
