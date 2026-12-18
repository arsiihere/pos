import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HubError } from '../../api/hub-admin';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { answerErrorText } from '../alerts/labels';
import { PinKeys, type PinError } from '../alerts/PinStep';
import { CloseX, Dialog, Ico, initial } from '../alerts/ui';
import type { RosterPerson, SignedIn, StaffApi } from './api';
import type { ShellHooks } from './shell/hooks';

// 01d S00 (frames SignIn, SignInPaused, LockKiosk, LockPhone): the admin-stock staff PIN flow (name tiles → PIN;
// AdminLogin), on the device route (00 `GET /queries/staff-roster`, `POST /auth/pin`) and in the Pulse tiles
// (.who). People without a PIN are never on the roster (01b B3). The roster retries while the hub is away.
// The PIN stays in this component until the answer, then it is dropped, also on an error.
// 02b-TK A2 item 1 (frame PersonMenu "Switch user"; 00 HPA v1.12.4 §6.9 M20): with `onBack` this is the person menu's
// Switch user over a signed-in page — the same tiles and PIN, sent with takeover: true at once (the holder chose to
// hand the counter over: no second "is logged in" question), and a Back to the person who is still signed in.

export const ROSTER_RETRY_MS = 5_000;

// 02a §8 Login (Q-13): the hub does not know this device any more; the shell wipes the pairing (PairAgain).
const UNPAIRED_CODES = new Set(['DEVICE_TOKEN_INVALID', 'DEVICE_REVOKED']);

/** 02b §8 Queue (W0.6): without a queue there is nothing to drain and no line. */
const NO_HOOKS: ShellHooks = { beforeSignIn: async () => {}, queueLine: () => null, subscribe: () => () => {} };

function errorOf(error: HubError): PinError {
  if (error.kind === 'network') return { text: t('answer.error.offline'), tone: 'danger', icon: 'wifioff' };
  if (error.kind === 'signed_out') return { text: t('answer.error.failed'), tone: 'danger', icon: 'warn' };
  if (error.code === 'DEVICE_SESSION_ACTIVE') {
    const name = typeof error.details['display_name'] === 'string' ? error.details['display_name'] : '';
    return { text: fill(t('alerts.signin.active'), { name }), tone: 'warn', icon: 'user' };
  }
  if (error.code === 'SERVICE_UNAVAILABLE') return { text: t('answer.error.busy'), tone: 'warn', icon: 'sync' };
  const locked = error.code === 'PIN_LOCKED_OUT' || error.code === 'DEVICE_LOCKED_OUT';
  return { text: answerErrorText(error.code, error.details), tone: 'danger', icon: locked ? 'lock' : 'warn' };
}

/** BUG-19: "Too many wrong PINs. Try again in 14:59." — the time left, m:ss, counted down each second. */
function lockedError(until: number, device: boolean): PinError {
  const left = Math.max(0, Math.ceil((until - Date.now()) / 1_000));
  const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  return { text: fill(t(device ? 'signin.device_locked_for' : 'signin.locked_for'), { t: time }), tone: 'danger', icon: 'lock' };
}

/** 02a §8 Login (frame SignInOffline): the hub is away; the names stay and the roster is read again. */
function OfflineLine() {
  return (
    <div className="warnbar" role="status">
      <Ico name="wifioff" />
      {t('alerts.signin.offline')}
    </div>
  );
}

/** 02b §8 Queue (frame SignIn): the queue line under the grid. */
function QueueLine({ text }: { text: string | null }) {
  if (text === null) return null;
  return (
    <div className="warnbar" role="status">
      <Ico name="info" />
      {text}
    </div>
  );
}

export function SignIn({
  api,
  phone,
  lockPanel,
  hooks = NO_HOOKS,
  onUnpaired,
  onSignedIn,
  onBack,
  hubNowMs,
  switchSub,
}: {
  api: Pick<StaffApi, 'roster' | 'signIn'>;
  phone: boolean;
  /** F01: lock text above the tiles (kiosk and phone, signed out) */
  lockPanel: ReactNode;
  /** 02b §8 Queue: the queue drains before POST /auth/pin and shows its line here (25c) */
  hooks?: ShellHooks;
  /** 02a §8 Login: staff-roster answered 401 DEVICE_TOKEN_INVALID / 403 DEVICE_REVOKED */
  onUnpaired?: () => void;
  onSignedIn: (who: SignedIn) => void;
  /** 02b-TK TK-SH02: Switch user — the PIN takes the session over; Back returns to the signed-in person */
  onBack?: () => void;
  /** ⚠️ 02b v1.0.33 QR3-5: the hub's clock (S47), to turn the roster's `locked_until` into a countdown */
  hubNowMs?: () => number;
  /** ⚠️ 05 v1.0.76 QA17-17: Switch user's sub-line on this device ("Hand the tablet to someone else") */
  switchSub?: string;
}) {
  const switching = onBack !== undefined;
  const queueLine = useSyncExternalStore(hooks.subscribe, hooks.queueLine);
  const [staff, setStaff] = useState<RosterPerson[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [selected, setSelected] = useState<RosterPerson | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PinError | null>(null);
  const [takeover, setTakeover] = useState(false);
  // BUG-19 (00 HPA §3.5 steps 2–3): a lockout's end on the wall clock (429 `retry_after_ms`); a device lockout holds for
  // every name, a person's lockout only for them
  const [lock, setLock] = useState<{ until: number; device: boolean } | null>(null);
  const locked = lock !== null;
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    const answer = await api.roster();
    if (!answer.ok) {
      if (answer.error.kind === 'api' && UNPAIRED_CODES.has(answer.error.code)) {
        onUnpaired?.();
        return;
      }
      setOffline(answer.error.kind === 'network');
      if (answer.error.kind !== 'network') setStaff([]);
      return;
    }
    setOffline(false);
    setStaff(answer.data.staff);
  }, [api, onUnpaired]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (lock === null) return;
    const step = () => {
      if (Date.now() < lock.until) return setTick((n) => n + 1);
      setLock(null);
      setError(null);
      void load(); // the names' lock marks are read again
    };
    const timer = setInterval(step, 1_000);
    return () => clearInterval(timer);
  }, [lock, load]);
  useEffect(() => {
    if (!offline) return;
    const timer = setInterval(() => void load(), ROSTER_RETRY_MS);
    return () => clearInterval(timer);
  }, [offline, load]);

  // the phone signs in its owner only (00 DEVICE_NOT_OWNED); the roster already holds just them
  const single = phone && staff !== null && staff.length === 1 ? staff[0]! : null;
  const who = selected ?? single;

  const pick = (person: RosterPerson) => {
    setSelected(person);
    setPin('');
    setError(null);
    setTakeover(false);
    setLock((l) => (l?.device === true ? l : null));
  };

  const submit = async () => {
    if (who === null || pin.length < 4 || busy) return;
    const typed = pin;
    setPin('');
    setBusy(true);
    setError(null);
    // 02b §3.12: the queue is drained before a new login (a failed drain does not block it)
    await hooks.beforeSignIn().catch(() => {});
    const answer = await api.signIn(who.staff_id, typed, takeover || switching);
    setBusy(false);
    if (answer.ok) {
      onSignedIn(answer.data);
      return;
    }
    // 02a §8 Login: the hub went away while the names were on screen — they stay, the roster is read again
    if (answer.error.kind === 'network') setOffline(true);
    const e = errorOf(answer.error);
    setError(e);
    if (answer.error.kind === 'api' && answer.error.code === 'DEVICE_SESSION_ACTIVE') setTakeover(true);
    // ⚠️ 02b v1.0.33 QR3-5 (owner 2026-11-28 QA-R3): the wrong PIN that used the last try locks the person on the hub
    // (PIN_INVALID, attempts_remaining 0): the roster is read again and its lock end shows as the countdown at once
    if (answer.error.kind === 'api' && answer.error.code === 'PIN_INVALID' && answer.error.details['attempts_remaining'] === 0 && hubNowMs !== undefined) {
      const roster = await api.roster();
      if (roster.ok) {
        setStaff(roster.data.staff);
        const until = roster.data.staff.find((s) => s.staff_id === who.staff_id)?.locked_until ?? null;
        if (until !== null && until > hubNowMs()) setLock({ until: Date.now() + (until - hubNowMs()), device: false });
      }
    }
    if (answer.error.kind === 'api' && (answer.error.code === 'PIN_LOCKED_OUT' || answer.error.code === 'DEVICE_LOCKED_OUT')) {
      const ms = answer.error.details['retry_after_ms'];
      setLock({ until: Date.now() + (typeof ms === 'number' && ms > 0 ? ms : 60_000), device: answer.error.code === 'DEVICE_LOCKED_OUT' });
    }
  };

  // closing the PIN dialog drops what was typed (the PIN is never kept)
  const closePin = () => {
    setSelected(null);
    setPin('');
    setError(null);
    setTakeover(false);
    setLock((l) => (l?.device === true ? l : null));
  };

  // 02a §8 Login (frame SignInOffline): the names stay; the pad says it needs the hub and is off until the roster is back
  const NEEDS_HUB: PinError = { text: t('signin.pin_needs_hub'), tone: 'warn', icon: 'wifioff' };
  const keys = (
    <PinKeys
      length={pin.length}
      disabled={busy || locked || offline}
      actionLabel={t('alerts.signin.submit')}
      onDigit={(d) => {
        setError((e) => (e?.tone === 'warn' ? e : null));
        setPin((p) => (p.length < 6 ? p + d : p));
      }}
      onBack={() => setPin((p) => p.slice(0, -1))}
      onSubmit={() => void submit()}
      error={offline ? NEEDS_HUB : lock !== null ? lockedError(lock.until, lock.device) : error}
      narrow={phone}
    />
  );

  if (offline && staff === null) {
    return (
      <main className="body body--signin">
        {lockPanel}
        <QueueLine text={queueLine} />
        <div className="msg c-danger" role="alert">
          <Ico name="wifioff" />
          <span>{t('alerts.signin.offline')}</span>
        </div>
        <button type="button" className="btn btn--lg" onClick={() => void load()}>
          <Ico name="sync" />
          {t('alerts.signin.retry')}
        </button>
      </main>
    );
  }

  if (single !== null) {
    return (
      <main className="ph-body">
        {lockPanel}
        {offline && <OfflineLine />}
        <div className="card col signin__phone">{keys}</div>
        <QueueLine text={queueLine} />
      </main>
    );
  }

  return (
    <main className="body body--signin">
      {lockPanel}
      {offline && <OfflineLine />}
      {switching && (
        <div className="signin__switch">
          <button type="button" className="btn" onClick={onBack}>
            <Ico name="back" />
            {t('shell.back')}
          </button>
          <b>{t('shell.me.switch')}</b>
          <span className="muted">{switchSub ?? t('shell.me.switch_sub')}</span>
        </div>
      )}
      <div>
        <h1 className="signin__h1">{t('alerts.signin.who')}</h1>
        <p className="muted signin__p">{t('alerts.signin.pick')}</p>
      </div>
      {staff === null ? (
        <div className="who who--big who--tiles" aria-busy="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="sk sk--tile" />
          ))}
        </div>
      ) : staff.length === 0 ? (
        <p className="ro">{t('alerts.signin.none')}</p>
      ) : (
        <div className="who who--big who--tiles">
          {staff.map((s) => {
            const isLocked = s.locked_until != null;
            return (
              <button
                key={s.staff_id}
                type="button"
                className={`who__t${isLocked ? ' locked' : ''}`}
                aria-pressed={selected?.staff_id === s.staff_id}
                disabled={isLocked}
                onClick={() => pick(s)}
              >
                <span className="av">{initial(s.display_name)}</span>
                <span>
                  <b>{s.display_name}</b>
                  {isLocked && (
                    <small>
                      <Ico name="lock" className="ico--14" /> {t('staff.locked')}
                    </small>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <QueueLine text={queueLine} />
      {selected !== null && (
        <Dialog sheet={phone} labelledBy="dt" onClose={closePin}>
          <div className="dlg__h">
            <button type="button" className="btn" onClick={closePin}>
              <Ico name="back" />
              {t('answer.back')}
            </button>
            <span className="grow" />
            <CloseX onClose={closePin} />
          </div>
          <div className="pin">
            <h2 className="pin__t" id="dt">
              {fill(t('alerts.signin.pin_for'), { name: selected.display_name })}
            </h2>
            {keys}
            <p className="pin__help">{t('answer.pin_not_kept')}</p>
          </div>
        </Dialog>
      )}
    </main>
  );
}
