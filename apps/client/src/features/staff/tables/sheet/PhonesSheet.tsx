import { useCallback, useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { useShell } from '../../shell/hooks';
import type { TablePhones } from '../contracts';
import { tableErrorKey } from '../errors';
import { SheetFrame } from './SheetFrame';
import { useReadWhileOpen } from './table-calls';

// 02q §8.2, V-11, V-12: the phones at a table. Removing one is a nudge (it may scan again); the block is the table's own
// switch, which ends with Clean.

export function PhonesSheet({ code, table_id, onClose }: { code: string; table_id: string; onClose(): void }) {
  const { tables, toasts, online } = useShell();
  const [now, setNow] = useState<TablePhones | null>(null);
  const [busy, setBusy] = useState(false);
  const read = useCallback(async () => {
    const r = await tables.tableGuests(table_id);
    if (r.ok) setNow({ party: r.data.party ?? null, paused: r.data.paused ?? false });
    else toasts.show({ text: t(tableErrorKey(r.error)), tone: 'warn' });
  }, [tables, toasts, table_id]);
  useReadWhileOpen(true, read);
  const run = async (go: () => ReturnType<typeof tables.removeGuestPhone> | ReturnType<typeof tables.pauseGuestOrders>) => {
    setBusy(true);
    const r = await go();
    if (!r.ok) toasts.show({ text: t(tableErrorKey(r.error)), tone: 'warn' });
    await read();
    setBusy(false);
  };
  const party = now?.party ?? null;
  const off = !online || busy;
  return (
    <SheetFrame
      frame="Phones"
      code={code}
      title={fill(t('dn.ph.title'), { c: code })}
      sub={party !== null && party.items > 0 ? fill(t('dn.ph.in_cart'), { n: String(party.items) }) : null}
      onClose={onClose}
      foot={
        now === null ? undefined : (
          <button type="button" className={`btn btn--lg btn--block${now.paused ? '' : ' btn--danger'}`} data-pause={now.paused ? 'off' : 'on'} disabled={off} onClick={() => void run(() => tables.pauseGuestOrders({ table_id, paused: !now.paused }))}>
            {fill(t(now.paused ? 'dn.ph.allow' : 'dn.ph.stop'), { c: code })}
          </button>
        )
      }
    >
      {now?.paused === true && <p role="status">{t('dn.ph.stopped')}</p>}
      {now !== null && (party === null || party.phones.length === 0) && <p>{t('dn.ph.none')}</p>}
      {party !== null && party.phones.length > 0 && (
        <>
          <ul className="dn-phones">
            {party.phones.map((p) => (
              <li key={p.member_id}>
                <span className="grow">
                  <b>
                    <bdi>{p.name}</bdi>
                  </b>
                  <small>{t(p.here ? 'dn.ph.here' : 'dn.ph.away')}</small>
                </span>
                <button type="button" className="btn" data-remove={p.member_id} disabled={off} onClick={() => void run(() => tables.removeGuestPhone({ visit_id: party.visit_id, member_id: p.member_id }))}>
                  {t('dn.ph.remove')}
                </button>
              </li>
            ))}
          </ul>
          <p>{t('dn.ph.remove_note')}</p>
        </>
      )}
    </SheetFrame>
  );
}
