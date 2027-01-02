import type { GivenOutBody, GivenOutRow } from '@pos/domain';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { itemText } from '../../i18n/line-qty';
import { timeText } from '../alerts/labels';
import { identifierText } from '../kds/station/Identifier';
import { Sheet } from '../staff/orders/view/LineActions';
import { useShell } from '../staff/shell/hooks';
import { TakeBackSheet } from './TakeBackSheet';

// 24 v0.3 §2 (picture 23): the Pass's sheet "Given out": what was given out in the last hour, newest first, then all of
// it with "Show older". "Take back" opens the sheet of that order; "Not now" there comes back here.

export function GivenOutSheet({ onClose }: { onClose(): void }) {
  const shell = useShell();
  const [body, setBody] = useState<GivenOutBody | null>(null);
  const [all, setAll] = useState(false);
  const [failed, setFailed] = useState(false);
  const [back, setBack] = useState<GivenOutRow | null>(null);
  const asked = useRef(0);

  useEffect(() => {
    const mine = (asked.current += 1);
    void shell.api.query<GivenOutBody>(`/queries/given-out${all ? '?older=true' : ''}`).then((answer) => {
      if (mine !== asked.current) return;
      setFailed(!answer.ok);
      if (answer.ok) setBody(answer.data);
    });
    return () => {
      asked.current += 1;
    };
    // read when it opens, when it comes back from "Not now", and when the connection is there again
  }, [all, back === null, shell.online]);

  if (back !== null) return <TakeBackSheet order_id={back.order_id} from={back.order_item_ids[0]!} ident={identifierText(back.identifier)} onClose={() => setBack(null)} onDone={onClose} />;
  const up = shell.online;
  return (
    <Sheet
      title={t('tb.given_out')}
      wide
      onClose={onClose}
      actions={
        <button type="button" className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <div className="tkb" data-given-out="" aria-busy={body === null}>
        {(failed || !up) && <p className="msg c-warn">{t('tb.offline')}</p>}
        {body !== null && body.rows.length === 0 && <p className="muted">{t(all || !body.older ? 'tb.empty' : 'tb.empty_hour')}</p>}
        {body?.rows.map((r) => (
          <div key={`${r.together}:${r.order_item_ids[0]}`} className="tkb__r" data-line={r.order_item_ids[0]}>
            <span className="tkb__t">
              <b>{itemText(r.item_name, r)}</b>
              <small>
                <b dir="auto">{identifierText(r.identifier)}</b>
                {r.given_to !== null && <> · {fill(t('tb.to'), { name: r.given_to })}</>} · <b className="num">{timeText(r.given_at, shell.clock.utcOffsetMs)}</b>
                {r.paid && <> · {t('tb.paid')}</>}
              </small>
            </span>
            <button type="button" className="btn" disabled={!up} onClick={() => setBack(r)}>
              {t('tb.take_back')}
            </button>
          </div>
        ))}
        {body?.older === true && !all && (
          <button type="button" className="btn tkb__older" disabled={!up} onClick={() => setAll(true)}>
            {t('tb.older')}
          </button>
        )}
      </div>
    </Sheet>
  );
}
