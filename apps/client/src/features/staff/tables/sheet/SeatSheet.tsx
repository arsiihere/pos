import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { navigate } from '../../../../app/router';
import { CloseX, Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import { freeOrderHref, tableHref } from '../../shell/routes';
import type { ChoosingGuests, MapTile, TableMapBody } from '../contracts';
import { tableErrorKey } from '../errors';
import { floorHref, withFloor } from '../map/filters';
import { DnIco } from '../map/FloorTile';
import { biggerFreeTable, floorOfTable, GUEST_CHOICES, partyWarning } from './seat';

// ⚠️ 02b v1.0.42 §8 DN-2 / 02a v1.1.14 §3.2 (owner 2026-11-30 DINE, DN-G2; frame SeatParty P/L): a free table asks the
// party size and opens the order screen WITHOUT a command — nothing is booked until the first Send (which carries
// `open_table`) or "Seat now, order later" (`OpenTable { party_size }`). A party bigger than the seats is a warning on
// this sheet only (owner answer 3 Dec Q-2), with a free table of the same floor that fits.

export interface SeatSheetProps {
  /** 02q V-12 (K-12): a table nobody sits at can be stopped too; absent = no phones in this branch */
  onPhones?: (() => void) | undefined;
  /** 02q B-1: what the guests who choose here asked for */
  calls?: ReactNode;
  tile: MapTile;
  map: TableMapBody | null;
  /** the floor the route carries (`&floor=`), kept on every way out */
  floor: string | null;
  onClose(): void;
}

export function SeatSheet({ tile, map, floor, onClose, onPhones, calls }: SeatSheetProps) {
  const shell = useShell();
  const [guests, setGuests] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // ⚠️ 02a v1.1.29 DN-89 (QA21-24): Start order / Seat now with no guests picked say what is missing (were disabled, silent)
  const [pickFirst, setPickFirst] = useState(false);
  // 02q V-4: phones already choosing here — the same guests, or others? Not answered (or no hub) = others: their visit ends
  const [choosing, setChoosing] = useState<ChoosingGuests | null>(null);
  const [same, setSame] = useState<boolean | null>(null);
  const [answerFirst, setAnswerFirst] = useState(false);
  const { tables } = shell;
  useEffect(() => {
    let gone = false;
    void tables.tableGuests(tile.table_id).then((r) => {
      if (!gone && r.ok) setChoosing(r.data.choosing);
    });
    return () => {
      gone = true;
    };
  }, [tables, tile.table_id]);
  const guest_visit = choosing !== null && same === true ? choosing.visit_id : undefined;
  const ready = (): boolean => {
    const answered = choosing === null || same !== null;
    setPickFirst(guests === null);
    setAnswerFirst(!answered);
    return guests !== null && answered;
  };
  const pick = (n: number) => {
    setGuests(n);
    setPickFirst(false);
  };
  const where = floorOfTable(map, tile.table_id);
  const warn = partyWarning(tile, guests);
  const other = warn === null ? null : biggerFreeTable(map, tile.table_id, warn.guests);
  const seatsText = tile.seats === null ? '' : String(tile.seats);

  const start = () => {
    if (!ready() || guests === null) return;
    navigate(freeOrderHref(tile.table_id, guests, floor, guest_visit));
  };
  const seatNow = async () => {
    if (!ready() || guests === null || busy) return;
    setBusy(true);
    const r = await shell.tables.openTable({ table_id: tile.table_id, party_size: guests, ...(guest_visit === undefined ? {} : { guest_visit }) });
    setBusy(false);
    if (!r.ok) {
      shell.toasts.show({ text: fill(t(tableErrorKey(r.error)), { name: '', table: tile.name }), tone: 'warn' });
      return;
    }
    // ⚠️ 02a v1.1.22 DN-71 (QA16-14): seated, nobody ordering — give back the lock OpenTable took, so the tile never says
    // "<name> ordering" until that waiter opens the order screen
    void shell.tables.releaseTableLock({ table_id: tile.table_id, seating_id: r.data.seating_id });
    navigate(floorHref(floor));
  };
  const useOther = () => {
    if (other === null) return;
    navigate(withFloor(tableHref(other.table_id, null), floor));
  };

  return (
    <div className="dn-seat" data-seat-sheet="">
      <div className="dn-sh__h">
        <span className="dn-code">{tile.name}</span>
        <div className="dn-sh__t">
          <b>{fill(t('dn.seat.title'), { c: tile.name })}</b>
          <small>{fill(t('dn.seat.sub'), { floor: where?.name ?? '', n: seatsText })}</small>
        </div>
        <CloseX onClose={onClose} />
      </div>
      <div className="dn-sh__b">
        {calls}
        {choosing !== null && (
          <>
            <div className="dn-seat__q" id="dn-seat-same" data-seat-guests="">
              {fill(t(choosing.phones === 1 ? 'dn.seat.choosing_one' : 'dn.seat.choosing'), { n: String(choosing.phones), who: choosing.name, i: String(choosing.items) })}
              {choosing.sending === true && <b> {t('dn.seat.just_sent')}</b>}
            </div>
            <div className="dn-seat__alt" role="group" aria-labelledby="dn-seat-same">
              {([true, false] as const).map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  className={`tk-btn tk-btn--lg${same === v ? ' tk-btn--primary' : ''}`}
                  aria-pressed={same === v}
                  onClick={() => {
                    setSame(v);
                    setAnswerFirst(false);
                  }}
                >
                  {t(v ? 'dn.seat.same' : 'dn.seat.other')}
                </button>
              ))}
            </div>
            {answerFirst && (
              <p className="dn-seat__need" role="alert" data-seat-answer-first="">
                <Ico name="warn" />
                {t('dn.seat.answer_first')}
              </p>
            )}
          </>
        )}
        <div className="dn-seat__q" id="dn-seat-q">
          {t('dn.seat.q')}
        </div>
        <div className="dn-guests" role="group" aria-labelledby="dn-seat-q" dir="ltr">
          {GUEST_CHOICES.map((n) => (
            <button key={n} type="button" className={guests === n ? 'is-sel' : ''} aria-pressed={guests === n} onClick={() => pick(n)}>
              {n}
            </button>
          ))}
        </div>
        {pickFirst && (
          <p className="dn-seat__need" role="alert" data-seat-pick-first="">
            <Ico name="warn" />
            {t('dn.seat.pick_first')}
          </p>
        )}
        {warn !== null && (
          <div className="dn-lock" role="status">
            <Ico name="warn" />
            <div>
              <b>
                {other === null
                  ? fill(t('dn.seat.big_none'), { g: String(warn.guests), n: String(warn.seats) })
                  : fill(t('dn.seat.big'), { g: String(warn.guests), n: String(warn.seats), t: other.name })}
              </b>
              <span>{t('dn.seat.big_sub')}</span>
            </div>
          </div>
        )}
        {onPhones !== undefined && (
          <button type="button" className="tk-btn" data-seat-phones="" onClick={onPhones}>
            <Ico name="team" />
            {t('dn.mo.phones')}
          </button>
        )}
        <p className="dn-seat__note">
          <Ico name="info" />
          <span>{t('dn.seat.note')}</span>
        </p>
      </div>
      <div className="dn-sh__f">
        <button type="button" className="tk-btn tk-btn--primary tk-btn--xl" aria-disabled={guests === null || undefined} onClick={start}>
          <DnIco name="free" />
          {guests === null ? t('dn.seat.start_pick') : fill(t('dn.seat.start'), { g: String(guests) })}
        </button>
        <div className="dn-seat__alt">
          <button type="button" className="tk-btn tk-btn--lg" aria-disabled={guests === null || undefined} disabled={busy || !shell.online} onClick={() => void seatNow()}>
            <DnIco name="seated" />
            {t('dn.seat.only')}
          </button>
          {other !== null && (
            <button type="button" className="tk-btn tk-btn--lg" onClick={useOther}>
              <Ico name="repeat" />
              {fill(t('dn.seat.use'), { t: other.name })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
