import { useMemo, useState, useSyncExternalStore } from 'react';
import { t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { CloseX, Dialog, Ico } from '../../../../alerts/ui';
import { useShell } from '../../../shell/hooks';
import { useHubNow } from '../../takeaway/QueueRail';
import { deliveryOffered } from '../shared/intake-model';
import { buildBoard, sendRiders, type BoardModel } from './board-model';
import { DeliveryBoard, useDeliveryBoard } from './DeliveryBoard';
import './styles';

// ⚠️ 12 v1.5 §8 Takeaway strip (G-C28; §11 task 11b; frames TakeawayStrip, StripSend; test 77): Delivery · n ready ·
// n late · In: the free riders · Send bags. Send bags opens the board's send part (Ready to go and the riders, the
// load check, the 5 s Undo) in a sheet, so the takeaway cart stays open. Q1 is read only where this device offers
// delivery (05a `delivery` screen and `take-order`).

/** The strip's line: Ready to go (came back + ready by area), every late open key, the riders free to send. */
export function stripSummary(b: BoardModel): { ready: number; late: number; free: string[] } {
  return { ready: b.readyCount, late: b.counts.late, free: sendRiders(b).map((l) => l.name) };
}

function StripBody() {
  const shell = useShell();
  const { data } = useDeliveryBoard();
  const nowMs = useHubNow(true);
  const [open, setOpen] = useState(false);
  const model = useMemo(() => (data === null ? null : buildBoard(data, { nowMs, travelMs: new Map() })), [data, nowMs]);
  if (model === null) return null;
  const s = stripSummary(model);
  return (
    <div className="dl-strip" data-dl-strip="">
      <b>
        <Ico name="bag" /> {t('dl.strip.title')}
      </b>
      <span className="num num--line">{fill(t('dl.strip.ready'), { n: String(s.ready) })}</span>
      {s.late > 0 && <span className="num num--line dl-late">{fill(t('dl.strip.late'), { n: String(s.late) })}</span>}
      <span>
        {t('dl.strip.in')} <bdi>{s.free.length === 0 ? t('dl.strip.nobody') : s.free.join(', ')}</bdi>
      </span>
      <button type="button" className="tk-btn tk-btn--ok" disabled={s.ready === 0} onClick={() => setOpen(true)}>
        {t('dl.strip.send')}
      </button>
      {open && (
        <Dialog sheet={shell.phone || shell.portrait} labelledBy="dl-strip-t" onClose={() => setOpen(false)} className="dlg--w dl-strip-sheet">
          <div className="tk-sheet__h">
            <h2 id="dl-strip-t">{t('dl.strip.send')}</h2>
            <CloseX onClose={() => setOpen(false)} />
          </div>
          <DeliveryBoard part="send" />
        </Dialog>
      )}
    </div>
  );
}

const NO_SUBSCRIBE = () => () => {};
const NO_SNAPSHOT = () => null;

export function DeliveryStrip() {
  const shell = useShell();
  // a shell without config (older harnesses, a device not yet configured) offers no delivery
  const snapshot = useSyncExternalStore(shell.config?.subscribe ?? NO_SUBSCRIBE, shell.config?.snapshot ?? NO_SNAPSHOT);
  if (!deliveryOffered(snapshot?.delivery, shell.screens, shell.permissions?.allowed('take-order') === true)) return null;
  return <StripBody />;
}
