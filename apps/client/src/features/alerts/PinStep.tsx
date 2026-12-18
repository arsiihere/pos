import { pinDotCount } from '@pos/domain';
import { useEffect, useRef, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { PIN_MIN, type HubLink, type PinPad } from './answer';
import { usePadKeys } from './pad-keys';
import { CloseX, Ico, Msg, type IconName } from './ui';

// 01d D02 (frames Pin, PinReject, PinWrong, PinLocked, PinBusy, PinOffline): 4 dots and a 3 × 4 pad of 104 × 64
// keys; the last key is the layer's only primary (Approve / Reject / Sign in). One error line above the pad.
// Locked out or offline: the keys are off. Digits also come from a keyboard (Enter sends, Backspace deletes).

export interface PinError {
  text: string;
  tone: 'danger' | 'warn';
  icon: IconName;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** where (viewport px) the tap that opened the pad landed: on the Approve / Reject button */
export interface OpenerTap {
  x: number;
  y: number;
}

/** how near the opening tap a ghost tap lands (a finger's width) */
export const GHOST_RADIUS_PX = 24;

/**
 * ⚠️ 01d v1.3.42 QA28-6 (QA27 #38): THE ghost-tap rule of the answer sheet's PIN pad (was v1.3.9 BUG-13: every pointer
 * tap for 400 ms). A double-tap on Approve puts ONE more tap where Approve was: only that tap is dropped — the first
 * pointer tap within `guardMs` of opening, and (when the opening tap's point is known) only within
 * `GHOST_RADIUS_PX` of it. Any other tap is a digit, however soon (QA27 #38: a fast PIN typed as the pad opened lost
 * its first digits). Keyboard digits are never ghosts.
 */
export function ghostTap(tap: { sinceOpenMs: number; tapsBefore: number; x: number; y: number }, guardMs: number, opener: OpenerTap | null): boolean {
  if (guardMs <= 0 || tap.sinceOpenMs >= guardMs || tap.tapsBefore > 0) return false;
  return opener === null || Math.hypot(tap.x - opener.x, tap.y - opener.y) <= GHOST_RADIUS_PX;
}

export function PinKeys({
  length,
  disabled,
  actionLabel,
  onDigit,
  onBack,
  onSubmit,
  error,
  narrow = false,
  guardMs = 0,
  opener = null,
}: {
  length: number;
  disabled: boolean;
  actionLabel: string;
  onDigit: (d: string) => void;
  onBack: () => void;
  onSubmit: () => void;
  error: PinError | null;
  narrow?: boolean;
  /**
   * ⚠️ 01d v1.3.9 §8.1 (owner 2026-11-28 QA-R2, BUG-13): pointer taps (`detail > 0`) this soon after the pad opened
   * are ignored — the second tap of a double-tap on Approve lands on a key. Keyboard digits always count.
   */
  guardMs?: number;
  /** ⚠️ 01d v1.3.42 QA28-6: the tap that opened the pad (null: not known — the first tap in `guardMs` is the ghost) */
  opener?: OpenerTap | null;
}) {
  const openedAt = useRef(performance.now());
  const taps = useRef(0);
  const ghost = (e: MouseEvent<HTMLButtonElement>): boolean => {
    if (e.detail === 0) return false; // a keyboard "click" (Enter / Space on a key)
    const dropped = ghostTap({ sinceOpenMs: performance.now() - openedAt.current, tapsBefore: taps.current, x: e.clientX, y: e.clientY }, guardMs, opener);
    taps.current += 1;
    return dropped;
  };

  // ⚠️ Changed by 05a v1.0.14 (HA-11, QA28 #10): one dot per digit typed (was at least 4, read as "a 4-digit PIN")
  const dots = pinDotCount(length);
  // focus moves into the pad when it opens, so keyboard digits work at once (kiosk)
  const keysRef = useRef<HTMLDivElement>(null);
  // ⚠️ 05 v1.0.91 QA26-6: the keys are heard wherever the focus is in the pad's layer (was the pad's own onKeyDown)
  usePadKeys(keysRef, (key) => {
    if (disabled) return false;
    if (/^\d$/.test(key)) onDigit(key);
    else if (key === 'Backspace') onBack();
    else if (key === 'Enter' && length >= PIN_MIN) onSubmit();
    else return false;
    return true;
  });
  useEffect(() => {
    keysRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, []);
  // BUG-19: while the pad is off (an answer awaited, a lockout) its buttons are disabled and the browser drops the
  // focus to <body>, where the pad's key handler never hears the digits: when the pad is on again and the focus is
  // nowhere (body, or still a disabled button), it moves back into the pad
  useEffect(() => {
    if (disabled) return;
    const at = document.activeElement;
    const lost = at === null || at === document.body || (at instanceof HTMLButtonElement && at.disabled);
    if (lost) keysRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, [disabled]);
  return (
    <>
      <div className={`pin__dots${!disabled && error?.tone === 'danger' && length === 0 ? ' err' : ''}`} aria-label={fill(t('pin.digits'), { n: String(length) })} role="status">
        {Array.from({ length: dots }, (_, i) => (
          <i key={i} className={i < length ? 'f' : ''} />
        ))}
      </div>
      {error !== null && (
        <p className={`pin__err${error.tone === 'warn' ? ' warn' : ''}`} role="alert">
          <Ico name={error.icon} />
          {error.text}
        </p>
      )}
      <div ref={keysRef} className={`pin__keys${disabled ? ' off' : ''}${narrow ? ' pin__keys--96' : ''}`}>
        {DIGITS.map((d) => (
          <button key={d} type="button" className="btn" disabled={disabled} onClick={(e) => !ghost(e) && onDigit(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="btn btn--fn" disabled={disabled} onClick={(e) => !ghost(e) && onBack()}>
          {t('pin.delete')}
        </button>
        <button type="button" className="btn" disabled={disabled} onClick={(e) => !ghost(e) && onDigit('0')}>
          0
        </button>
        <button type="button" className="btn btn--primary" disabled={disabled || length < PIN_MIN} onClick={onSubmit}>
          {actionLabel}
        </button>
      </div>
    </>
  );
}

/** D02 / D03 PIN step in the answer dialog; the digits stay in the pad (answer.ts), never in React state. */
export function PinStep({
  title,
  sub,
  pad,
  link,
  actionLabel,
  onSubmit,
  error,
  locked,
  help,
  topMessage,
  onBack,
  onClose,
  opener = null,
}: {
  title: string;
  sub: ReactNode;
  pad: PinPad;
  link: HubLink;
  actionLabel: string;
  onSubmit: () => void;
  error: PinError | null;
  locked: boolean;
  help: string | null;
  topMessage: string | null;
  onBack: () => void;
  onClose: () => void;
  /** ⚠️ 01d v1.3.42 QA28-6: where the Approve / Reject tap that opened this step landed */
  opener?: OpenerTap | null;
}) {
  const length = useSyncExternalStore(pad.subscribe, () => pad.length());
  const disabledPad = useSyncExternalStore(pad.subscribe, () => pad.disabled());
  const up = useSyncExternalStore(link.subscribe, () => link.isUp());
  const offline = !up;
  return (
    <>
      <div className="dlg__h">
        <button type="button" className="btn" onClick={onBack}>
          <Ico name="back" />
          {t('answer.back')}
        </button>
        <span className="grow" />
        <CloseX onClose={onClose} />
      </div>
      {offline ? <Msg tone="danger" icon="wifioff" text={t('answer.error.offline')} /> : topMessage !== null && <Msg tone="danger" icon="warn" text={topMessage} />}
      <div className="pin">
        <h2 className="pin__t" id="dt">
          {title}
        </h2>
        <p className="pin__s">{sub}</p>
        <PinKeys
          length={length}
          disabled={offline || locked || disabledPad}
          actionLabel={actionLabel}
          onDigit={(d) => pad.press(d)}
          onBack={() => pad.back()}
          onSubmit={onSubmit}
          error={offline ? null : error}
          guardMs={400}
          opener={opener}
        />
        {help !== null && <p className="pin__help">{help}</p>}
      </div>
    </>
  );
}
