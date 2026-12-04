import { createContext, useContext, type ReactNode } from 'react';
import { dt, TText, type DeskKey } from '../i18n';
import { Ico, Num } from '../parts';
import './styles';

// 05 v1.0.43 DU-15 – DU-19 (lane U2): the flows' shared pieces — gen/core.py `scrim`, `sheet`, `dlg`, `toast`,
// `reasons`, frames_flows.py `seg_local` and the waiting card (`dk-wait`) — the same classes and DOM as the frames.

export type SheetWidth = 780 | 820 | 880 | 900 | 980;

export function Sheet({ title, sub, width = 880, onClose, foot, children }: { title: ReactNode; sub: ReactNode; width?: SheetWidth; onClose: () => void; foot: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="tk-scrim" onClick={onClose} />
      <div className={`tk-sheet${width === 880 ? '' : ` dk-sheet--${width}`}`} role="dialog" aria-modal="true">
        <div className="tk-sheet__h">
          <div className="grow">
            <h2>{title}</h2>
            <small>{sub}</small>
          </div>
          <button type="button" className="tk-btn" onClick={onClose}>
            <Ico n="x" />
            {dt('common.close')}
          </button>
        </div>
        <div className="tk-sheet__b">{children}</div>
        <div className="tk-sheet__f">{foot}</div>
      </div>
    </>
  );
}

export function Dlg({ title, p, width, onClose, acts, children }: { title: ReactNode; p: ReactNode; width?: 680; onClose: () => void; acts: ReactNode; children?: ReactNode }) {
  return (
    <>
      <div className="tk-scrim" onClick={onClose} />
      <div className={`tk-dlg${width ? ` dk-dlg--${width}` : ''}`} role="dialog" aria-modal="true">
        <h2>{title}</h2>
        <p>{p}</p>
        {children}
        {acts !== null && <div className="tk-dlg__acts">{acts}</div>}
      </div>
    </>
  );
}

/** frames_flows.py `seg_local`: a segment without counts */
export function SegLocal<K extends string>({ items, sel, onSel }: { items: Array<[K, ReactNode]>; sel: K; onSel: (k: K) => void }) {
  return (
    <div className="dk-seg">
      {items.map(([k, lab]) => (
        <button key={k} type="button" className={k === sel ? 'is-sel' : ''} onClick={() => onSel(k)}>
          {lab}
        </button>
      ))}
    </div>
  );
}

/** core.py `reasons`: reason chips in a grid (cols 3 by default) */
export function Reasons<K extends string>({ items, sel, cols = 3, onSel }: { items: Array<[K, ReactNode]>; sel: K | null; cols?: 2 | 3 | 5; onSel: (k: K) => void }) {
  return (
    <div className={`dk-reasons${cols === 3 ? '' : ` dk-reasons--${cols}`}`}>
      {items.map(([k, lab]) => (
        <button key={k} type="button" className={k === sel ? 'is-sel' : ''} onClick={() => onSel(k)}>
          {lab}
        </button>
      ))}
    </div>
  );
}

/** ⚠️ 05 v1.0.61 QA8-4 (R8-4): how this desk's waiting request ended, when it ended without a yes — the desk's ONE
 *  request poll (`checkWait`) sets it, and every sheet's waiting card and foot read it: "Rejected by Imran" stays on
 *  the sheet that asked (never a silent reset to the ask) */
export type WaitEnd = { state: 'rejected' | 'withdrawn' | 'closed'; by: string | null } | null;
export const WaitEndCtx = createContext<WaitEnd>(null);

/** the waiting card of a request a manager answers on their phone: "Sent to a manager · 1 min" + Take back; once it
 *  ended without a yes, "Rejected by Imran" (QA8-4) */
export function Waiting({ min, onWithdraw, sentTo, anyManager }: { min: number; onWithdraw?: () => void; sentTo?: string[]; /** ⚠️ 05 v1.0.59 QA7-5 (R7-5): "Sent to a manager" — no names (Cash to safe) */ anyManager?: boolean }) {
  const end = useContext(WaitEndCtx);
  if (end !== null)
    return (
      <div className="dk-wait dk-wait--end" role="alert" data-wait-end={end.state}>
        <span className="dk-wait__ring">
          <Ico n="x" />
        </span>
        <div>
          <b className="danger">{end.state === 'rejected' ? end.by !== null ? <TText k="desk.wait.rejected_by" v={{ name: <bdi>{end.by}</bdi> }} /> : <TText k="desk.wait.rejected" /> : <TText k={end.state === 'withdrawn' ? 'desk.wait.withdrawn' : 'desk.wait.closed'} />}</b>
          <small>
            <TText k="desk.wait.nothing_changed" />
          </small>
        </div>
      </div>
    );
  return (
    <div className="dk-wait">
      <span className="dk-wait__ring num">{`${min}′`}</span>
      <div>
        <b>
          {/* ⚠️ 05 v1.0.48 QB-7 (R2-8): who the hub sent it to (never the recipient of an advance); ⚠️ 05 v1.0.61 QA8-5
              (R8-5): with no names, "Sent to a manager" (never a hard-coded "Imran") */}
          {anyManager !== true && sentTo !== undefined && sentTo.length > 0 ? <TText k="desk.sent_to" v={{ names: <bdi>{sentTo.join(', ')}</bdi>, n: <Num>{min}</Num> }} /> : <TText k="desk.sent_manager" v={{ n: <Num>{min}</Num> }} />}
        </b>
        <small>{dt('disc.needs')}</small>
      </div>
      {onWithdraw && (
        <button type="button" className="tk-btn" onClick={onWithdraw}>
          {dt('disc.withdraw')}
        </button>
      )}
    </div>
  );
}

/** the wait card before asking: an icon ring and one line (FixCardCode, CashDropSheet, PettyAdvance) */
export function AskCard({ icon, title, sub }: { icon: 'phone' | 'shield'; title: DeskKey; sub?: DeskKey }) {
  return (
    <div className="dk-wait">
      <span className="dk-wait__ring">
        <Ico n={icon} />
      </span>
      <div>
        <b>{dt(title)}</b>
        {sub && <small>{dt(sub)}</small>}
      </div>
    </div>
  );
}

/** the footer of a sheet whose request waits: Close + "Waiting for manager" (off) */
export function WaitingFoot({ onClose }: { onClose: () => void }) {
  // QA8-4: an ended request leaves only Close
  if (useContext(WaitEndCtx) !== null)
    return (
      <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
        {dt('common.close')}
      </button>
    );
  return (
    <>
      <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
        {dt('common.close')}
      </button>
      <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" aria-disabled="true">
        <Ico n="clock" />
        {dt('desk.badge.waiting')}
      </button>
    </>
  );
}

/** the shield chip on an action that asks a manager */
export const Shield = () => (
  <span className="tk-chip tk-chip--warn dk-x-mini">
    <Ico n="shield" />
  </span>
);

/** a typed amount in rupees (digits only) → minor; '' → null */
export const minorOfText = (s: string): number | null => {
  const d = s.replace(/[^\d]/g, '');
  return d === '' ? null : Number(d) * 100;
};
