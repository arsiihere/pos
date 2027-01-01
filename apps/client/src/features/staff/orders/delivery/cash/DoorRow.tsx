import { t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { Chip, Ico } from '../../../../desk/parts';
import { money } from '../../money';
import { PicIco } from './DoorPicture';
import type { RiderCashDelivery } from './model';
import { asksCash, asksOf, doorAnswer, isEarlier, tickOf, type DoorAsk, type SettleTaps } from './door-settle-model';
import '../../../../../../../../packages/ui-kit/components/staff-12r-counter.css';

// 12r v0.10 §3.7 DP-5, DP-14 (frame SettleDoor): the payments the customer made at the door, under their order in DoorSettle:
// It is there (→ the check sheet) / Not there (his cash) / Check later (the order stays open); of an earlier trip whose rider
// said nothing: "Did Bilal take cash for D12?". What cannot be ticked, or is not the one ticked, says that it stays.

export function DoorPayments(p: {
  rider: string;
  d: RiderCashDelivery;
  taps: SettleTaps;
  modeName(id: string): string;
  locked: boolean;
  onPicture(ask: DoorAsk): void;
  onThere(ask: DoorAsk): void;
  onNotThere(ask: DoorAsk): void;
  /** ⚠️ 12r QA R-20: she found it, and he took cash for this order too */
  onHasCash(ask: DoorAsk): void;
  onLater(): void;
  /** take her answer back */
  onAgain(): void;
  onNoCash(): void;
}) {
  const { d, taps } = p;
  const asks = asksOf(d);
  const answer = doorAnswer(d, taps);
  const tick = tickOf(d, taps);
  const stuck = d.paid ? [] : d.door_payments.filter((x) => !asks.some((a) => a.id === x.door_payment_id));
  if (asks.length === 0 && stuck.length === 0) return null;
  const token = carriedTag(d.token_label);
  const line = (a: DoorAsk): string => {
    const x = a.payment;
    if (x === null) return [fill(t('ds.door.said'), { name: p.rider, what: t('ds.door.said_paid') }), t('ds.door.unrecorded')].join(t('ds.door.join'));
    const mode = p.modeName(x.mode_id);
    // PH-2 (QA R-58): "no picture" is not true while his phone still has to send it
    const due = x.photo_due === true && !x.has_photo;
    const known = x.reference !== null ? fill(t('ds.door.line'), { mode, ref: x.reference }) : due ? mode : fill(t(x.has_photo ? 'ds.door.only_picture' : 'ds.door.none'), { mode });
    const number = due ? [known, t('ds.pic.due')].join(t('ds.door.join')) : known;
    const said = d.rider_said === 'already_paid' ? t('ds.door.said_paid') : isEarlier(d, x) ? null : mode;
    return [number, ...(isEarlier(d, x) ? [t('ds.door.earlier')] : []), ...(said === null ? [] : [fill(t('ds.door.said'), { name: p.rider, what: said })])].join(t('ds.door.join'));
  };
  const both = asks.filter((a) => taps.passed.includes(a.id) && taps.has_cash.includes(a.id));
  const passed = asks.filter((a) => taps.passed.includes(a.id) && !both.includes(a));
  return (
    <div className="dl-door" data-door={answer}>
      {asks.map((a) => {
        const x = a.payment;
        const mine = tick !== null && tick.door_payment_id === (x?.door_payment_id ?? undefined);
        if (tick !== null && !mine) return <small key={a.id} data-door-stays={a.id}>{fill(t('ds.door.stays'), { mode: p.modeName(x!.mode_id), amount: money(x!.shown_minor) })}</small>;
        const open = answer === 'open' && !taps.passed.includes(a.id);
        return (
          <div key={a.id} className="dl-door__p" data-door-payment={a.id}>
            {!(answer === 'not_there' || taps.passed.includes(a.id)) && (
              <small>
                {line(a)}
                {asks.length > 1 && x !== null && <bdi dir="ltr"> {money(x.shown_minor)}</bdi>}
              </small>
            )}
            {open && !p.locked && (
              <div className="dl-ask" role="group" aria-label={token}>
                {x?.has_photo === true && (
                  <button type="button" className="tk-btn" data-door-act="picture" onClick={() => p.onPicture(a)}>
                    <PicIco />
                    {t('ds.door.see')}
                  </button>
                )}
                <button type="button" className="tk-btn tk-btn--ok" data-door-act="there" onClick={() => p.onThere(a)}>
                  <Ico n="check" />
                  {t('ds.door.there')}
                </button>
                <button type="button" className="tk-btn" data-door-act="not_there" onClick={() => p.onNotThere(a)}>
                  {t('ds.door.not_there')}
                </button>
                <button type="button" className="tk-btn" data-door-act="later" onClick={p.onLater}>
                  <Ico n="clock" />
                  {t('ds.door.later')}
                </button>
              </div>
            )}
          </div>
        );
      })}
      {passed.length > 0 && tick === null && answer !== 'later' && (
        <small data-door-not-there="">
          {passed.length === 1 && passed[0]!.payment !== null ? fill(t('ds.door.not_line'), { mode: p.modeName(passed[0]!.payment.mode_id), name: p.rider }) : fill(t('ds.door.not_line_any'), { name: p.rider })}
        </small>
      )}
      {tick === null &&
        answer !== 'later' &&
        both.map((a) => (
          <small key={a.id} data-door-stays={a.id}>
            {fill(t('ds.door.stays_has'), { name: p.rider, mode: p.modeName(a.payment!.mode_id), amount: money(a.payment!.shown_minor) })}
          </small>
        ))}
      {stuck.map((x) => (
        <small key={x.door_payment_id} data-door-stays={x.door_payment_id}>
          {fill(t('ds.door.stays_cash'), { name: p.rider, mode: p.modeName(x.mode_id), amount: money(x.shown_minor) })}
        </small>
      ))}
      {asksCash(d, taps) && (
        <div className="dl-ask" role="group" aria-label={fill(t('ds.door.cash_q'), { name: p.rider, d: token })} data-door-cash="">
          <b>{fill(t('ds.door.cash_q'), { name: p.rider, d: token })}</b>
          <button type="button" className="tk-btn" data-door-cash-no="" disabled={p.locked} onClick={p.onNoCash}>
            {t('ds.door.cash_no')}
          </button>
          <button type="button" className="tk-btn" data-door-cash-yes="" disabled={p.locked} onClick={() => p.onHasCash(asks.find((a) => a.id === tick!.door_payment_id)!)}>
            {t('ds.door.cash_yes')}
          </button>
        </div>
      )}
      {(answer === 'ticked' || answer === 'later' || passed.length + both.length > 0) && (
        <div className="dl-door__done">
          {tick !== null && <Chip tone="ok" icon="check">{fill(t('ds.door.checked'), { ref: tick.reference, amount: money(tick.seen_minor ?? 0) })}</Chip>}
          {answer === 'later' && <Chip tone="info" icon="clock">{t('ds.door.later_line')}</Chip>}
          {!p.locked && (
            <button type="button" className="tk-btn" data-door-again="" onClick={p.onAgain}>
              {t('ds.door.again')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
