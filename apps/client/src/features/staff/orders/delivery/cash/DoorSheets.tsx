import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { CloseX, Dialog } from '../../../../alerts/ui';
import { minorOf } from '../../../../desk/format';
import { Ico, Money } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { PicIco } from './DoorRow';
import type { RiderCashDelivery } from './model';
import { doorDue, doorModesOf, type DoorAsk, type DoorTick, type ExtraChoice } from './settle-model';

// 12r v0.10 §3.7 DP-5, DP-16, §3.8 PH-4 (frames DoorCheck, ExtraFor): the sheets RiderSettle opens in its place: the number and the
// amount she saw in the account, the customer's picture, and "Which order is this Rs 1,740 for?".

function Sheet(p: { id: string; title: string; sub?: string; onClose(): void; children: ReactNode; foot: ReactNode }) {
  const shell = useShell();
  return (
    <Dialog sheet={shell.phone || shell.portrait} labelledBy={p.id} onClose={p.onClose} className="dl-settle-dlg">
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
          {t('ds.back')}
        </button>
        {p.foot}
      </div>
    </Dialog>
  );
}

/** the picture the rider sent; read with the session, shown from a blob URL */
export function DoorPicture({ id, has }: { id: string | null; has: boolean }) {
  const { api } = useShell();
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (id === null || !has) return;
    let gone = false;
    let made: string | null = null;
    void api.doorPhoto(id).then((blob) => {
      if (gone) return;
      made = blob === null ? null : URL.createObjectURL(blob);
      setSrc(made);
    });
    return () => {
      gone = true;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [api, id, has]);
  if (typeof src === 'string') return <img className="dl-pic" data-door-picture="" src={src} alt={t('ds.door.see')} onError={() => setSrc(null)} />;
  return (
    <div className="dl-pic dl-pic--none" data-door-picture-none="">
      <PicIco />
      {t(!has || id === null ? 'ds.pic.none' : src === null ? 'ds.pic.gone' : 'ds.pic.loading')}
    </div>
  );
}

export function PictureSheet(p: { d: RiderCashDelivery; ask: DoorAsk; onClose(): void }) {
  return (
    <Sheet id="ds-pic-t" title={fill(t('ds.pic.t'), { d: carriedTag(p.d.token_label) })} onClose={p.onClose} foot={null}>
      <div className="dl-picbox">
        <DoorPicture id={p.ask.id} has={p.ask.payment?.has_photo === true} />
      </div>
    </Sheet>
  );
}

const text = (minor: number) => String(minor / minorOf(1));

export function DoorCheck(p: { rider: string; d: RiderCashDelivery; ask: DoorAsk; cash: readonly string[]; modeName(id: string): string; onClose(): void; onChecked(tick: DoorTick): void }) {
  const x = p.ask.payment;
  // DP-5: she may correct the mode; one switched off since his tap can still be ticked (DP-7)
  const modes = [...new Set([...(x === null ? [] : [x.mode_id]), ...doorModesOf(p.d, p.cash)])];
  const [mode_id, setMode] = useState(modes[0] ?? '');
  const [ref, setRef] = useState(x?.reference ?? '');
  const [typed, setTyped] = useState<string | null>(null);
  const due = doorDue(p.d, mode_id);
  // prefilled with the phone's amount; another mode has its own price
  const start = x !== null && mode_id === x.mode_id ? x.shown_minor : due;
  const amount = typed ?? (start === null ? '' : text(start));
  const seen_minor = minorOf(Number(amount === '' ? 0 : amount));
  const low = (due ?? 1) - seen_minor;
  const ready = mode_id !== '' && ref.trim() !== '' && low <= 0;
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
        <DoorPicture id={x?.door_payment_id ?? null} has={x?.has_photo === true} />
        <div className="dl-chk__f">
          <div className="tk-field">
            <span>{t('ds.chk.paid_by')}</span>
            <div className="dl-ask" role="group" aria-label={t('ds.chk.paid_by')}>
              {modes.map((id) => (
                <button key={id} type="button" className="tk-btn" data-door-mode={id} aria-pressed={id === mode_id} onClick={() => (setMode(id), setTyped(null))}>
                  {p.modeName(id)}
                </button>
              ))}
            </div>
          </div>
          <label className="tk-field">
            <span>{t('ds.chk.number')}</span>
            <input className="tk-input" dir="ltr" maxLength={40} data-door-ref="" value={ref} onChange={(e) => setRef(e.currentTarget.value)} />
          </label>
          <label className="tk-field">
            <span>{t('ds.chk.amount')}</span>
            <input className="tk-input" dir="ltr" inputMode="decimal" data-door-seen="" value={amount} onChange={(e) => setTyped(/^\d{0,7}(\.\d{0,2})?/.exec(e.currentTarget.value.replace(/[^0-9.]/g, ''))![0])} />
          </label>
          {due !== null && low > 0 && (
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

export function ExtraSheet(p: { rider: string; extra_minor: number; given_minor: number; should_minor: number; choices: ExtraChoice[]; modeOf(order_id: string): string; onClose(): void; onSave(order_id: string | null): void }) {
  const [pick, setPick] = useState<string | null | undefined>(undefined);
  const row = (id: string | null, icon: 'undo' | 'phone' | 'info', title: string, sub: string, minor: number | null) => (
    <button key={id ?? ''} type="button" className={pick === id ? 'is-sel' : ''} aria-pressed={pick === id} data-extra={id ?? 'unknown'} onClick={() => setPick(id)}>
      <Ico n={icon} />
      <span>
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      {minor !== null && <Money m={minor} />}
    </button>
  );
  return (
    <Sheet
      id="ds-ex-t"
      title={fill(t('ds.ex.t'), { amount: money(p.extra_minor) })}
      sub={fill(t('ds.ex.sub'), { name: p.rider, given: money(p.given_minor), due: money(p.should_minor) })}
      onClose={p.onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" data-extra-save="" aria-disabled={pick === undefined} onClick={() => pick !== undefined && p.onSave(pick)}>
          <Ico n="check" />
          {t('ds.ex.save')}
        </button>
      }
    >
      <div className="dk-reasons dl-extra" data-extra-for="">
        {p.choices.map((c) =>
          row(c.order_id, c.why === 'came_back' ? 'undo' : 'phone', `${carriedTag(c.token_label)}, ${c.area_name}`, c.why === 'came_back' ? t('ds.ex.back') : fill(t('ds.ex.ticked'), { mode: p.modeOf(c.order_id) }), c.amount_minor),
        )}
        {row(null, 'info', t('ds.ex.unknown'), t('ds.ex.unknown_s'), null)}
      </div>
    </Sheet>
  );
}
