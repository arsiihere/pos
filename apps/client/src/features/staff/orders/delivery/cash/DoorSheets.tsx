import { useState, type ReactNode } from 'react';
import { t, type MessageKey } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { CloseX, Dialog } from '../../../../alerts/ui';
import { minorOf } from '../../../../desk/format';
import { Ico, Money } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { DoorPicture } from './DoorPicture';
import type { RiderCashDelivery } from './model';
import { doorDue, doorModesOf, numberError, toggleExtra, type DoorAsk, type DoorTick, type ExtraChoice, type ExtraNamed, type NumberMode } from './door-settle-model';

// 12r v0.10 §3.7 DP-5, DP-16, §3.8 PH-4 (frames DoorCheck, ExtraFor): the sheets DoorSettle opens in its place: the number and the
// amount she saw in the account, the customer's picture, and "Which order is this Rs 1,740 for?".

export function Sheet(p: { id: string; title: string; sub?: string; onClose(): void; children: ReactNode; foot: ReactNode; back?: string }) {
  const shell = useShell();
  return (
    <Dialog sheet={shell.phone || shell.portrait} labelledBy={p.id} onClose={p.onClose} className="dl-settle-dlg dl-door-dlg">
      <div className="dlg__h">
        <div className="dlg__t">
          <h2 id={p.id}>{p.title}</h2>
          {p.sub !== undefined && <div className="ac__who">{p.sub}</div>}
        </div>
        <CloseX onClose={p.onClose} />
      </div>
      {p.children}
      <div className="dlg__f">
        <button type="button" className="tk-btn tk-btn--lg" data-door-back="" onClick={p.onClose}>
          {p.back ?? t('ds.back')}
        </button>
        {p.foot}
      </div>
    </Dialog>
  );
}

export function PictureSheet(p: { d: RiderCashDelivery; ask: DoorAsk; onClose(): void }) {
  return (
    <Sheet id="ds-pic-t" title={fill(t('ds.pic.t'), { d: carriedTag(p.d.token_label) })} onClose={p.onClose} foot={null}>
      <div className="dl-picbox">
        <DoorPicture id={p.ask.id} has={p.ask.payment?.has_photo === true} due={p.ask.payment?.photo_due} />
      </div>
    </Sheet>
  );
}

/** 12r QA R-26 (17): in a sentence "Rs" and its number stay on one line */
export const wholeAmounts = (text: string): ReactNode => text.split(/(Rs\s[\d,.]+)/).map((x, i) => (i % 2 === 1 ? <span key={i} className="dl-whole">{x}</span> : x));

export const amountText = (minor: number) => String(minor / minorOf(1));

const selectAll = (e: { currentTarget: HTMLInputElement }): void => e.currentTarget.select();
/** 12r QA R-40, R-65: every tap into an amount box selects all of it, also when it has the focus, so typing replaces it */
export const selectsAll = {
  onFocus: selectAll,
  onClick: selectAll,
  // a tap inside a selection drops it when the finger goes up, after the click
  onMouseUp: (e: { preventDefault(): void }): void => e.preventDefault(),
};

/** 12r QA R-65: more than double the price is a slip of the finger until she says it is not */
export const isMuch = (seen_minor: number, price_minor: number | null): price_minor is number => price_minor !== null && price_minor > 0 && seen_minor > 2 * price_minor;
export function MuchSheet(p: { seen_minor: number; price_minor: number; onFix(): void; onYes(): void }) {
  return (
    <Sheet
      id="dp-much-t"
      title={fill(t('dpay.much'), { seen: money(p.seen_minor), price: money(p.price_minor) })}
      onClose={p.onFix}
      back={t('dpay.much.fix')}
      foot={
        <button type="button" className="tk-btn tk-btn--lg" data-door-much-yes="" onClick={p.onYes}>
          {t('dpay.much.yes')}
        </button>
      }
    >
      {null}
    </Sheet>
  );
}

/** 12r QA R-40: more in the account than the order costs is said, never refused (a customer may send too much) */
export function MoreThanOrder(p: { seen_minor: number; price_minor: number | null }) {
  if (p.price_minor === null || p.seen_minor <= p.price_minor) return null;
  return (
    <div className="tk-banner tk-banner--warn" role="alert" data-door-more="">
      {wholeAmounts(fill(t('dpay.more_than'), { amount: money(p.seen_minor - p.price_minor) }))}
    </div>
  );
}

/** what she found in the account: how it was paid, its number and the amount */
export function FoundFields(p: { modes: readonly string[]; mode_id: string; onMode(id: string): void; reference: string; onReference(v: string): void; amount: string; onAmount(v: string): void; modeName(id: string): string; /** what the order costs in that method; null = not known */ price_minor: number | null; /** ⚠️ 12r QA R-19 */ wrong: MessageKey | null }) {
  return (
    <>
      <div className="tk-field">
        <span>{t('ds.chk.paid_by')}</span>
        <div className="dl-ask" role="group" aria-label={t('ds.chk.paid_by')}>
          {p.modes.map((id) => (
            <button key={id} type="button" className="tk-btn" data-door-mode={id} aria-pressed={id === p.mode_id} onClick={() => p.onMode(id)}>
              {p.modeName(id)}
            </button>
          ))}
        </div>
      </div>
      <label className="tk-field">
        <span>{t('ds.chk.number')}</span>
        <input className="tk-input" dir="ltr" maxLength={40} data-door-ref="" value={p.reference} onChange={(e) => p.onReference(e.currentTarget.value)} />
      </label>
      {p.wrong !== null && (
        <div className="tk-banner tk-banner--warn" role="alert" data-door-number="">
          {t(p.wrong)}
        </div>
      )}
      <label className="tk-field">
        <span>{t('ds.chk.amount')}</span>
        <input className="tk-input" dir="ltr" inputMode="decimal" data-door-seen="" value={p.amount} {...selectsAll} onChange={(e) => p.onAmount(/^\d{0,7}(\.\d{0,2})?/.exec(e.currentTarget.value.replace(/[^0-9.]/g, ''))![0])} />
      </label>
      <MoreThanOrder seen_minor={minorOf(Number(p.amount === '' ? 0 : p.amount))} price_minor={p.price_minor} />
    </>
  );
}

export function DoorCheck(p: { rider: string; d: RiderCashDelivery; ask: DoorAsk; cash: readonly string[]; modes: readonly NumberMode[]; modeName(id: string): string; onClose(): void; onChecked(tick: DoorTick): void }) {
  const x = p.ask.payment;
  // DP-5: she may correct the mode; one switched off since his tap can still be ticked (DP-7)
  const modes = [...new Set([...(x === null ? [] : [x.mode_id]), ...doorModesOf(p.d, p.cash)])];
  const [mode_id, setMode] = useState(modes[0] ?? '');
  const [ref, setRef] = useState(x?.reference ?? '');
  const [typed, setTyped] = useState<string | null>(null);
  const due = doorDue(p.d, mode_id);
  // ⚠️ 12r v0.12 DP-5, second round (QA R-27): his amount only while the order still costs that; else she types what she saw
  const start = x !== null && mode_id === x.mode_id && due !== null && x.shown_minor !== due ? null : (due ?? x?.shown_minor ?? null);
  const amount = typed ?? (start === null ? '' : amountText(start));
  const seen_minor = minorOf(Number(amount === '' ? 0 : amount));
  const low = (due ?? 1) - seen_minor;
  const wrong = numberError(p.modes.find((m) => m.mode_id === mode_id), ref);
  const ready = mode_id !== '' && ref.trim() !== '' && wrong === null && low <= 0;
  const mode = p.modeName(mode_id);
  return (
    <Sheet
      id="ds-chk-t"
      title={fill(t('ds.chk.t'), { d: carriedTag(p.d.token_label), mode })}
      sub={fill(t('ds.chk.sub'), { mode })}
      onClose={p.onClose}
      foot={
        <button
          type="button"
          className="tk-btn tk-btn--lg tk-btn--ok"
          data-door-checked=""
          aria-disabled={!ready}
          onClick={() => ready && p.onChecked({ mode_id, reference: ref.trim(), seen_minor, ...(x === null ? {} : { door_payment_id: x.door_payment_id }) })}
        >
          <Ico n="check" />
          {t('ds.chk.go')}
        </button>
      }
    >
      <div className="dl-chk" data-door-check={p.ask.id}>
        <DoorPicture id={x?.door_payment_id ?? null} has={x?.has_photo === true} due={x?.photo_due} />
        <div className="dl-chk__f">
          <FoundFields modes={modes} mode_id={mode_id} onMode={(id) => (setMode(id), setTyped(null))} reference={ref} onReference={setRef} amount={amount} onAmount={setTyped} modeName={p.modeName} price_minor={due} wrong={wrong} />
          {due !== null && low > 0 && amount !== '' && (
            <div className="tk-banner tk-banner--warn" role="alert" data-door-low="">
              {fill(t('ds.chk.low'), { amount: money(low) })}
            </div>
          )}
          {due !== null && <p>{fill(t('ds.chk.should'), { amount: money(due), name: p.rider })}</p>}
        </div>
      </div>
    </Sheet>
  );
}

/** DP-16: the orders the extra is for (more than one can be named), or "I don't know" */
export function ExtraSheet(p: { rider: string; extra_minor: number; given_minor: number; should_minor: number; choices: ExtraChoice[]; said: ExtraNamed | null; modeOf(order_id: string): string; onClose(): void; onSave(said: ExtraNamed): void }) {
  const [pick, setPick] = useState<ExtraNamed | null>(p.said);
  const row = (id: string | null, icon: 'undo' | 'phone' | 'info', title: string, sub: string, minor: number | null) => {
    const on = pick !== null && (id === null ? pick.length === 0 : pick.includes(id));
    return (
      <button key={id ?? ''} type="button" className={on ? 'is-sel' : ''} aria-pressed={on} data-extra={id ?? 'unknown'} onClick={() => setPick(id === null ? [] : toggleExtra(p.choices, pick ?? [], id))}>
        <Ico n={icon} />
        <span>
          <b>{title}</b>
          <small>{sub}</small>
        </span>
        {minor !== null && <Money m={minor} />}
      </button>
    );
  };
  return (
    <Sheet
      id="ds-ex-t"
      title={fill(t('ds.ex.t'), { amount: money(p.extra_minor) })}
      sub={fill(t('ds.ex.sub'), { name: p.rider, given: money(p.given_minor), due: money(p.should_minor) })}
      onClose={p.onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" data-extra-save="" aria-disabled={pick === null} onClick={() => pick !== null && p.onSave(pick)}>
          <Ico n="check" />
          {t('ds.ex.save')}
        </button>
      }
    >
      <div className="dl-extra" data-extra-for="">
        {p.choices.map((c) =>
          row(c.order_id, c.why === 'came_back' ? 'undo' : 'phone', `${carriedTag(c.token_label)}, ${c.area_name}`, c.why === 'came_back' ? t('ds.ex.back') : fill(t('ds.ex.ticked'), { mode: p.modeOf(c.order_id) }), c.amount_minor),
        )}
        {row(null, 'info', t('ds.ex.unknown'), t('ds.ex.unknown_s'), null)}
      </div>
    </Sheet>
  );
}
