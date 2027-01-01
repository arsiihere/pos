import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { t } from '../../../i18n';
import type { Toast } from '../../alerts/AnswerSheet';
import { Ico } from '../../alerts/ui';

// 02a-T01 / 02b-T01 Toasts (W0.6): one toast at a time for the whole staff page, 4 s. Every lane shows its toasts
// through the bus (the 01d answer sheet's toasts too), so two never stack.

export const TOAST_MS = 4_000;
// ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-16): a toast with an action stays at least 8 s (a toast that names its own ms keeps it:
// the bill ask's Undo lives exactly as long as its 5 s hold)
export const TOAST_ACTION_MS = 8_000;
const RESUME_MIN_MS = 1_000;

const lifeOf = (t: Toast): number => t.ms ?? (t.action !== undefined ? TOAST_ACTION_MS : TOAST_MS);

export interface ToastBus {
  show(toast: Toast): void;
  current(): Toast | null;
  clear(): void;
  /** 12r QA R-73: the oldest toast that stays, shown while no other one is */
  kept(): Toast | null;
  /** …tapped away */
  close(): void;
  /** …the orders they wait for (`gone` ones), and: these have been sent after all / are gone */
  waitsFor(): string[];
  left(ids: readonly string[], how: 'gone' | 'sent'): void;
  subscribe(listener: () => void): () => void;
}

export function createToastBus(): ToastBus {
  let current: Toast | null = null;
  let kept: readonly Toast[] = [];
  const listeners = new Set<() => void>();
  const set = (t: Toast | null) => {
    current = t;
    for (const l of [...listeners]) l();
  };
  return {
    show: (t) => {
      if (t.stay !== true) return set({ ...t });
      kept = [...kept, { ...t }];
      set(null);
    },
    kept: () => kept[0] ?? null,
    waitsFor: () => kept.flatMap((t) => (t.about?.until === 'gone' ? t.about.orders.map((o) => o.id) : [])),
    left: (ids, how) => {
      const next = kept.flatMap((t) => {
        if (t.about === undefined || (how === 'gone' && t.about.until === 'sent') || !t.about.orders.some((o) => ids.includes(o.id))) return [t];
        const orders = t.about.orders.filter((o) => !ids.includes(o.id));
        return orders.length === 0 ? [] : [{ ...t, about: { ...t.about, orders } }];
      });
      if (next.length === kept.length && next.every((t, i) => t === kept[i])) return;
      kept = next;
      set(current);
    },
    close: () => {
      kept = kept.slice(1);
      set(current);
    },
    current: () => current,
    clear: () => set(null),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export function ToastView({ bus }: { bus: ToastBus }) {
  const current = useSyncExternalStore(bus.subscribe, bus.current);
  const kept = useSyncExternalStore(bus.subscribe, bus.kept);
  // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-16): a toast never moves under a tap — once a pointer is on it, it is pinned (a newer
  // toast waits until it goes) and its clock stops while the pointer is down on it or over it
  const [pinned, setPinned] = useState<Toast | null>(null);
  const [down, setDown] = useState(false);
  const [over, setOver] = useState(false);
  const toast = pinned ?? current ?? kept;
  const stays = toast?.stay === true;
  const left = useRef<{ toast: Toast | null; ms: number }>({ toast: null, ms: 0 });
  if (left.current.toast !== toast) left.current = { toast, ms: toast === null ? 0 : lifeOf(toast) };
  const held = down || over;
  useEffect(() => {
    if (toast === null || held || toast.stay === true) return;
    const life = left.current;
    const started = Date.now();
    const timer = setTimeout(() => {
      setPinned(null);
      if (bus.current() === toast) bus.clear();
    }, life.ms);
    return () => {
      clearTimeout(timer);
      if (life.toast === toast) life.ms = Math.max(RESUME_MIN_MS, life.ms - (Date.now() - started));
    };
  }, [toast, held, bus]);
  if (toast === null) return null;
  const hold = () => {
    if (pinned === null && !stays) setPinned(toast);
  };
  return (
    <div
      className={`toast toast--${toast.tone ?? 'ok'}${toast.token !== undefined ? ' toast--token' : ''}`}
      role={stays ? 'alert' : 'status'}
      onClick={stays ? bus.close : undefined}
      onPointerDown={() => {
        hold();
        setDown(true);
      }}
      onPointerUp={() => setDown(false)}
      onPointerCancel={() => setDown(false)}
      onPointerEnter={() => {
        hold();
        setOver(true);
      }}
      onPointerLeave={() => {
        setDown(false);
        setOver(false);
      }}
    >
      {toast.token !== undefined ? (
        <b className="toast__tok" dir="ltr">
          {toast.token}
        </b>
      ) : (
        <Ico name={toast.tone === 'warn' ? 'warn' : toast.tone === 'info' ? 'info' : 'checkc'} />
      )}
      <div>
        {toast.token !== undefined && toast.text.startsWith(`${toast.token} · `) ? toast.text.slice(toast.token.length + 3) : toast.text}
        {toast.sub !== undefined && <small>{toast.sub}</small>}
        {toast.about?.until === 'gone' && <small dir="ltr">{toast.about.orders.map((o) => o.token).join(' ')}</small>}
      </div>
      {stays && (
        <button type="button" className="tk-btn toast__act" data-toast-close="" aria-label={t('common.close')}>
          <Ico name="x" />
        </button>
      )}
      {toast.action !== undefined && (
        <button
          type="button"
          className="tk-btn toast__act"
          onClick={() => {
            toast.action!.run();
            setPinned(null);
            setDown(false);
            setOver(false);
            if (bus.current() === toast) bus.clear();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
