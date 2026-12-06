import { useCallback, useEffect, useRef, useState } from 'react';
import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { HubError } from '../../../../api/hub-admin';
import { Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import type { HandoverCandidate, SeatingRef } from '../contracts';
import { SheetFrame } from '../sheet/SheetFrame';
import type { ReasonToken } from '../sheet/reasons';

// 02a §3.8, §6.7, §6.8, §6.18; ⚠️ 02a v1.1.16 §8 Give the table to… (DN-26, frame GiveTable; review H-5, H-14): one sheet
// for both commands. The holder sends `RequestTableHandover { to_staff_id, note? }` (the waiting card follows); a
// `force-release-table-lock` holder on another's table sends `ForceMoveTable { to_staff_id, reason }`. "Give G4 to…",
// sub "your table" / "Bilal's table · you are the manager"; "Who takes G4 from Bilal?" — the §6.18 candidates (working
// first: "working · 5 tables"; not working greyed "not signed in"; a manager takes a table himself with Take over, never
// through Give). Why chips (Shift ended · Too many tables · Guest asked): required for Force move (`reason`); optional
// for Hand over, sent as `note` (not stored, not shown). An empty list: "Nobody else can take G4 now." with Give
// disabled. The note "An unsent cart on Bilal's tablet stays there as held — it is never lost." One primary "Give G4 to
// Owais". `409 HANDOVER_TARGET_UNAVAILABLE` → a message at the top and the list read again.

/** the Why chips: their stable tokens (Q-18) and the frame's words */
const WHY: ReadonlyArray<{ token: ReasonToken; key: MessageKey }> = [
  { token: 'shift_ended', key: 'tables.reason.shift_ended' },
  { token: 'rebalance', key: 'dn.gv.r2' },
  { token: 'guest_asked', key: 'tables.reason.guest_asked' },
];

/** working first, keeping the hub's order inside each group */
export function workingFirst(list: HandoverCandidate[]): HandoverCandidate[] {
  return [...list.filter((c) => c.working), ...list.filter((c) => !c.working)];
}

/** Reads `handover-candidates` for the table; `reload()` reads again (a gone target, Try again). */
export function useCandidates(table_id: string): { list: HandoverCandidate[] | null; failed: boolean; reload: () => Promise<void> } {
  const { tables } = useShell();
  const [list, setList] = useState<HandoverCandidate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    setFailed(false);
    const answer = await tables.handoverCandidates(table_id);
    if (answer.ok) setList(workingFirst(answer.data.staff));
    else setFailed(true);
  }, [tables, table_id]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { list, failed, reload };
}

/** The list's place while it is not there: loading, or a failed read with Try again (never "Loading…" forever). */
export function CandidatesPending({ failed, onRetry }: { failed: boolean; onRetry(): void }) {
  if (!failed) return <p className="dlg__line">{t('common.loading')}</p>;
  return (
    <div className="msg c-danger" role="alert">
      <span>{t('tables.err.unknown')}</span>
      <button type="button" className="btn" onClick={onRetry}>
        {t('tables.retry')}
      </button>
    </div>
  );
}

export interface GiveTableProps {
  code: string;
  seating: SeatingRef;
  /** `hand`: I hold the table (RequestTableHandover); `force`: a manager on another's table (ForceMoveTable) */
  mode: 'hand' | 'force';
  /** the table's holder ("Bilal") */
  holderName: string;
  /** 02a-D25 MoveOtherOwner: the assignee to preset (Q-25) */
  preset?: string | null;
  onClose(): void;
  /** Hand over sent: the waiting card's request */
  onSent(to: { staff_id: string; name: string; alert_id: string }): void;
  /** Force move done */
  onMoved(): void;
  onFailed(error: HubError): void;
}

export function GiveTable({ code, seating, mode, holderName, preset = null, onClose, onSent, onMoved, onFailed }: GiveTableProps) {
  const { tables } = useShell();
  const { list, failed, reload } = useCandidates(seating.table_id);
  const [picked, setPicked] = useState<string | null>(preset);
  const [why, setWhy] = useState<ReasonToken | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** one send at a time (a ref: two taps before the re-render cannot both send) */
  const inflight = useRef(false);
  const chosen = list?.find((c) => c.staff_id === picked && c.working) ?? null;
  const force = mode === 'force';
  const canGive = chosen !== null && !busy && (!force || why !== null);

  async function give(): Promise<void> {
    if (chosen === null || inflight.current || (force && why === null)) return;
    inflight.current = true;
    setBusy(true);
    const answer = force
      ? await tables.forceMoveTable({ ...seating, to_staff_id: chosen.staff_id, reason: why as ReasonToken })
      : await tables.requestTableHandover({ ...seating, to_staff_id: chosen.staff_id, ...(why === null ? {} : { note: why }) });
    inflight.current = false;
    setBusy(false);
    if (answer.ok) {
      if (force) onMoved();
      else onSent({ staff_id: chosen.staff_id, name: chosen.name, alert_id: (answer.data as { alert_id: string }).alert_id });
      return;
    }
    const e = answer.error;
    if (e.kind === 'api' && e.code === 'HANDOVER_TARGET_UNAVAILABLE') {
      setGone(chosen.name);
      setPicked(null);
      await reload();
      return;
    }
    onFailed(e);
  }

  return (
    <SheetFrame
      frame="GiveTable"
      code={code}
      title={fill(t('dn.gv.title'), { c: code })}
      sub={force ? fill(t('dn.gv.sub'), { name: holderName }) : t('dn.gv.sub_mine')}
      onClose={onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--primary tk-btn--xl tk-btn--block" disabled={!canGive} onClick={() => void give()}>
          <Ico name="user" />
          {fill(t('dn.gv.go'), { c: code, name: chosen?.name ?? '…' })}
        </button>
      }
    >
      {gone !== null && (
        <div className="msg c-danger" role="alert">
          <span>{fill(t('handover.gone'), { name: gone })}</span>
        </div>
      )}
      <p className="muted dn-pick__lead">{fill(t('dn.gv.lead'), { c: code, name: holderName })}</p>
      {list === null ? (
        <CandidatesPending failed={failed} onRetry={() => void reload()} />
      ) : list.length === 0 ? (
        <p className="dn-pick__none">{fill(t('dn.gv.none'), { c: code })}</p>
      ) : (
        <div className="dn-give" role="radiogroup">
          {list.map((c) => {
            const sel = chosen?.staff_id === c.staff_id;
            return (
              <button
                key={c.staff_id}
                type="button"
                className={`tk-mi${sel ? ' is-sel' : ''}`}
                role="radio"
                aria-checked={sel}
                aria-disabled={c.working ? undefined : 'true'}
                onClick={() => {
                  if (c.working) setPicked(c.staff_id);
                }}
              >
                <span className="tk-av">{(c.name || '?').slice(0, 1).toUpperCase()}</span>
                <span className="grow">
                  <b>{c.name}</b>
                  <small>{c.working ? fill(t('dn.gv.working'), { n: String(c.tables_held) }) : t('dn.gv.off')}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <p className="muted dn-pick__lead">
        <b>{t('dn.gv.why')}</b>
      </p>
      <div className="tk-pick" role="group" aria-label={t('dn.gv.why')}>
        {WHY.map((w) => (
          <button key={w.token} type="button" className={why === w.token ? 'is-sel' : ''} aria-pressed={why === w.token} onClick={() => setWhy(force || why !== w.token ? w.token : null)}>
            {t(w.key)}
          </button>
        ))}
      </div>
      <div className="tk-hint">{fill(t('dn.gv.cart'), { name: holderName })}</div>
    </SheetFrame>
  );
}
