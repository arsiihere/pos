import { useState } from 'react';
import type { HubError, HubResult } from '../../../../../api/hub-admin';
import { t } from '../../../../../i18n';
import { errorKey, fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { Ico } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { deliveryDetailApi } from '../detail/api';
import { CAME_BACK_REASONS, type CameBackReason } from '../detail/model';
import type { RiderCameBack } from './model';
import '../../../../../../../../packages/ui-kit/components/staff-12r-counter.css';

// 12r v0.10 §3.6 RC-8, RC-9 (frames RiderBag, RiderNoBag): an order of the rider that came back, on his sheet and in his
// settle. Marked by himself, its bag is looked for once: Here (#18, `dispatch-delivery`), or No bag: it was delivered after
// all (#3 `after_came_back`, the same trip), or it is lost (#18 with a note, `close-shift-for-others` only: a request kind
// for it does not exist, so another person signs in here). A checked one asks nothing; Change still corrects it.

const reasonOf = (x: string | null): string | null => (x !== null && (CAME_BACK_REASONS as readonly string[]).includes(x) ? t(`dd.reason.${x as CameBackReason}`) : x);

export function CameBackRow(p: { rider: string; c: RiderCameBack; noBag: boolean; onNoBag(on: boolean): void; locked?: boolean; onChanged(): void }) {
  const shell = useShell();
  const [lost, setLost] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<HubError | null>(null);
  const { c } = p;
  const api = deliveryDetailApi(shell.api);
  const mayAnswer = shell.permissions.allowed('dispatch-delivery');
  const mayLose = shell.permissions.allowed('close-shift-for-others');
  const waiting = c.bag === 'waiting';
  const d = carriedTag(c.token_label);
  const ref = { order_id: c.order_id, trip_id: c.trip_id };
  const off = busy || p.locked === true || !mayAnswer;
  const reason = reasonOf(c.reason);

  const close = () => {
    setLost(false);
    setNote('');
    setErr(null);
    p.onNoBag(false);
  };
  const send = async (go: () => Promise<HubResult<unknown>>) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const res = await go().catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(false);
    if (res.ok) close();
    else setErr(res.error as HubError);
    p.onChanged(); // also after a refusal: it changed on another device
  };
  const here = (
    <button type="button" className={`tk-btn tk-btn--lg${waiting && !p.noBag ? ' tk-btn--ok' : ''}`} data-bag="here" disabled={off} onClick={() => void send(() => api.confirmBag({ ...ref, here: true }))}>
      <Ico n="bag" />
      {t('ds.bag.yes')}
    </button>
  );

  return (
    <div className="dk-row dl-bagrow" data-rd-back={c.order_id} data-bag-row={c.order_id} data-bag-state={c.bag ?? ''}>
      <span className="dk-id" dir="ltr">
        {d}
      </span>
      <span className="dk-row__m">
        <b>{c.area_name}</b>
        <small>
          {t('dc.came_back')}
          {reason !== null && ` · ${reason}`}
        </small>
        {waiting && <small>{fill(t('ds.bag.by'), { name: p.rider })}</small>}
        {c.bag === 'missing' && <small>{t('ds.bag.is_lost')}</small>}
      </span>
      {!waiting && p.locked !== true && (
        <span className="dk-row__r">
          <button type="button" className="tk-btn" data-bag="change" aria-expanded={p.noBag} onClick={() => (p.noBag ? close() : p.onNoBag(true))}>
            {t('ds.fix')}
          </button>
        </span>
      )}
      {(waiting || p.noBag) && (
        <div className="dl-bagq" role="group" aria-label={d}>
          <b>{fill(t(waiting && !p.noBag ? 'ds.bag.q' : waiting ? 'ds.bag.q_none' : 'ds.bag.q_change'), { d })}</b>
          {!p.noBag ? (
            <span className="dl-ask">
              {here}
              <button type="button" className="tk-btn tk-btn--lg" data-bag="none" disabled={busy || p.locked === true} onClick={() => p.onNoBag(true)}>
                <Ico n="x" />
                {t('ds.bag.no')}
              </button>
            </span>
          ) : lost ? (
            mayLose ? (
              <>
                <span className="tk-field">
                  <label>{t('ds.bag.note')}</label>
                  <input dir="auto" maxLength={200} data-bag-note="" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
                </span>
                <span className="dl-ask">
                  <button type="button" className="tk-btn tk-btn--lg" data-bag="back" onClick={() => setLost(false)}>
                    {t('ds.back')}
                  </button>
                  <button
                    type="button"
                    className="tk-btn tk-btn--lg tk-btn--primary"
                    data-bag="lost_go"
                    aria-disabled={busy || note.trim() === ''}
                    onClick={() => note.trim() !== '' && void send(() => api.confirmBag({ ...ref, here: false, note: note.trim() }))}
                  >
                    {t('ds.bag.lost_go')}
                  </button>
                </span>
              </>
            ) : (
              <>
                <small role="status">{t('ds.bag.manager')}</small>
                <span className="dl-ask">
                  <button type="button" className="tk-btn tk-btn--lg" data-bag="back" onClick={() => setLost(false)}>
                    {t('ds.back')}
                  </button>
                </span>
              </>
            )
          ) : (
            <>
              <span className="dl-ask">
                {c.bag === 'missing' && here}
                <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-bag="after_all" disabled={off} onClick={() => void send(() => api.delivered({ ...ref, after_came_back: true }))}>
                  <Ico n="check" />
                  {t('dd.after_all')}
                </button>
                {waiting && (
                  <button type="button" className="tk-btn tk-btn--lg" data-bag="lost" disabled={busy || p.locked === true} onClick={() => setLost(true)}>
                    <Ico n="shield" />
                    {t(mayLose ? 'ds.bag.lost_mgr' : 'ds.bag.lost')}
                  </button>
                )}
                {waiting && (
                  <button type="button" className="tk-btn tk-btn--lg" data-bag="back" onClick={close}>
                    {t('ds.back')}
                  </button>
                )}
              </span>
              <small>{fill(t('dd.after_all.help'), { name: p.rider })}</small>
            </>
          )}
          {!mayAnswer && <small role="status">{t('ds.bag.no_right')}</small>}
          {err !== null && (
            <div className="tk-banner tk-banner--warn" role="alert">
              {/* ⚠️ RC-9 (QA R-53): not another device: a request for it waits */}
              {t(err.kind !== 'api' ? 'errors.UNKNOWN' : err.code === 'DELIVERY_STATE_CHANGED' && err.details['reason'] === 'request_open' ? 'errors.DELIVERY_STATE_CHANGED.request_open' : errorKey(err.code))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
