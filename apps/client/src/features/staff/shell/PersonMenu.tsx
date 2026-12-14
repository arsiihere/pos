import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t, type Language } from '../../../i18n';
import { Ico, initial, type IconName } from '../../alerts/ui';
import { LanguagePick } from './LanguagePick';

// 02b-TK A2 item 1 (frame PersonMenu; MAPPING TK-SH02; CHANGES §3 "Shell — proposed"): the person chip opens a menu —
// Switch user (00 HPA §6.9 M20 takeover: the shell's name tiles + PIN), Lock screen (the idle-lock screen now), My
// shift (#/shift, manage-own-shift), Sign out (POST /auth/logout; the unsent takeaway is held first, 02b-TK C1-5).
// The chip never signs out on one tap. Escape or a tap outside closes the menu; an item closes it, then acts.

export interface PersonMenuActions {
  onSwitch?: () => void;
  onLock?: () => void;
  /** My shift's sub-line ("Opened 7:02 AM · float Rs 5,000" / "No shift open …"), or null */
  shiftSub?: string | null;
  /** ⚠️ 05 v1.0.76 QA17-17: Switch user's sub-line on this device ("Hand the tablet to someone else"); absent = the counter's */
  switchSub?: string;
  /** ⚠️ 02b v1.0.30 QK-3 (BUG-16): Language — English / اردو (kept on the device) */
  language?: { current: Language; onPick(lang: Language): void };
  /** ⚠️ 03b v1.0.45 KR3-7: on the Pass the tablet's alerts line ("Alerts: … — pauses at …") lives here, not in the top bar */
  alerts?: ReactNode;
}

export interface PersonMenuProps extends PersonMenuActions {
  name: string;
  /** the header's second line ("Lake City · Cashier kiosk") */
  where: string;
  /** manage-own-shift: My shift is offered */
  shift: boolean;
  onShift: () => void;
  onSignOut: () => void;
}

function Item({ icon, label, sub, danger, onPick }: { icon: IconName; label: string; sub: string | null; danger?: boolean; onPick: () => void }) {
  return (
    <button type="button" role="menuitem" className={danger === true ? 'tk-mi tk-mi--danger' : 'tk-mi'} onClick={onPick}>
      <Ico name={icon} />
      <span>
        {label}
        {sub !== null && (
          <small>
            <bdi>{sub}</bdi>
          </small>
        )}
      </span>
    </button>
  );
}

export function PersonMenu(p: PersonMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const pop = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    pop.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: Event) => {
      if (root.current !== null && e.target instanceof Node && root.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  const pick = (act: (() => void) | undefined) => () => {
    setOpen(false);
    act?.();
  };
  return (
    <div className="tk-mewrap" ref={root}>
      <button type="button" className="me" aria-haspopup="menu" aria-expanded={open} aria-label={p.name} onClick={() => setOpen((o) => !o)}>
        <span className="av av--sm av--me" aria-hidden="true">{initial(p.name)}</span>
        {/* ⚠️ 02b v1.0.62 DN-B84 (QA25T-11): the name hides on a narrow header (the avatar stays; the menu names the person) */}
        <span className="me__n">{p.name}</span>
        <Ico name="down" className="ico--sm" />
      </button>
      {open && (
        <div className="tk-pop" role="menu" aria-label={p.name} ref={pop} data-back-layer="">
          {/* ⚠️ L-CLIENT-6b item 8 (frame PersonMenu): the header with the saffron avatar */}
          <div className="tk-pop__h">
            <span className="av av--me" aria-hidden="true">
              {initial(p.name)}
            </span>
            <span>
              <b>
                <bdi>{p.name}</bdi>
              </b>
              <span className="muted">{p.where}</span>
            </span>
          </div>
          {p.alerts !== undefined && p.alerts !== null && <div className="tk-pop__alerts">{p.alerts}</div>}
          {p.onSwitch !== undefined && <Item icon="user" label={t('shell.me.switch')} sub={p.switchSub ?? t('shell.me.switch_sub')} onPick={pick(p.onSwitch)} />}
          {p.onLock !== undefined && <Item icon="lock" label={t('shell.me.lock')} sub={t('shell.me.lock_sub')} onPick={pick(p.onLock)} />}
          {p.shift && <Item icon="cash" label={t('shell.me.shift')} sub={p.shiftSub ?? null} onPick={pick(p.onShift)} />}
          {p.language !== undefined && (
            <div className="tk-mi tk-mi--lang" role="group" aria-label={t('shell.me.language')}>
              <span>{t('shell.me.language')}</span>
              <LanguagePick className="tk-mi__seg" inMenu current={p.language.current} onPick={(l) => pick(() => p.language!.onPick(l))()} />
            </div>
          )}
          <Item icon="signout" label={t('shell.me.signout')} sub={t('shell.me.signout_sub')} danger onPick={pick(p.onSignOut)} />
        </div>
      )}
    </div>
  );
}
