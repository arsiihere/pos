import { createContext, Fragment, useCallback, useContext, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { t, type MessageKey } from '../../i18n';
import { CloseX, Dialog, Ico, Msg } from '../alerts/ui';
import { BACK_LAYER } from '../native/back-key';
import { PopupLayer } from '../staff/shell/popup-layer';
import { useShell } from '../staff/shell/hooks';
import { fillLine, summaryBits, WASTE_REASONS, type WasteReason } from './qty';
import './styles';

// 08 v1.4.4 §8.3 (08e S-1a; the approved pictures docs/design/08e/): the Inventory screen's parts in the Pulse staff
// kit (S1a-1), used by the screen and its Close section.

/**
 * S1a-9: may a send button work now? `lost` = its own last send got no answer: that lost reply is what turned
 * `readsOk` off, so its retry (the same command) stays possible while the shell is online.
 */
export function useCanSend(lost = false): boolean {
  const shell = useShell();
  return shell.online && (shell.readsOk !== false || lost);
}

/** S1a-9: why the send buttons are off. `onRetry`: the day of a form had no answer (08 v1.4.5 S1b-9) */
export function HubAway({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="msg c-warn inv__away" role="status">
      <Ico name="wifioff" />
      <span>{t('inventory.away')}</span>
      {onRetry !== undefined && (
        <button type="button" className="inv-sbtn" onClick={onRetry}>
          {t('inventory.retry')}
        </button>
      )}
    </div>
  );
}

/** ⚠️ 08 v1.4.5 S1b-8: the card every page shows on top, and `waiting`: an entry without an answer turns every send button off */
export const EntrySlot = createContext<{ waiting: boolean; card: ReactNode }>({ waiting: false, card: null });

/** S1b-8: why a send button is off while an entry waits */
export function EntryFirst() {
  return useContext(EntrySlot).waiting ? <p className="inv-hint inv__first">{t('inventory.entry.first')}</p> : null;
}

/** E3-16: a line with a price in it; the price goes to the next line whole, never in two (QA P3-02) */
export function Priced({ text, price }: { text: string; price: string }) {
  const [before, after = ''] = text.split('{price}');
  return (
    <>
      {before}
      <bdi className="inv-price">{price}</bdi>
      {after}
    </>
  );
}

/** S1a-8: the state of the last send, in words. */
/**
 * a line with money or weights in it: each stays whole, "Rs" and unit with their number (QA P5-05, P5-13). An amount
 * stands in its own direction; with a unit it keeps the line's order.
 */
export function Moneyed({ text }: { text: string }) {
  return (
    <>
      {text.split(/(Rs [\d,.]*\d(?: ?\/ ?[^\s.,،۔]+)?|\d[\d,.]* (?:kg|g|L|ml|pieces|piece|عدد|کلو|گرام|لیٹر|ملی لیٹر)(?![A-Za-zآ-ے]))/).map((x, i) => {
        if (i % 2 === 0) return x;
        return x.includes('/') || !x.startsWith('Rs ') ? <span key={i} className="inv-price">{x}</span> : <bdi key={i} className="inv-price">{x}</bdi>;
      })}
    </>
  );
}

export function StateLine({ tone, text, className }: { tone: 'ok' | 'danger' | 'warn'; text: string; className?: string }) {
  return (
    <div className={`msg c-${tone} inv__msg${className === undefined ? '' : ` ${className}`}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Ico name={tone === 'ok' ? 'checkc' : 'warn'} />
      <span>
        <Moneyed text={text} />
      </span>
    </div>
  );
}

/** the blue note beside a page: "Prepared: …" with its first words bold */
export function Info({ text }: { text: string }) {
  const at = text.indexOf(':');
  return (
    <p className="inv-info">
      {at > 0 && <b>{text.slice(0, at + 1)}</b>}
      {text.slice(at > 0 ? at + 1 : 0)}
    </p>
  );
}

/**
 * S1a-3: a page of the tab under its maroon head. With `onBack` it is a page of its own: the back button, Escape and
 * Android Back (05b TB-1) all go back, never while a send runs (S1a-4).
 */
export function Page({ title, onBack, backLabel = t('inventory.title'), busy = false, right, className = '', children }: { title: string; onBack?: (() => void) | undefined; backLabel?: string; busy?: boolean; right?: ReactNode; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const back = useRef<() => void>(() => {});
  back.current = () => {
    if (!busy) onBack?.();
  };
  const layer = onBack !== undefined;
  const { card } = useContext(EntrySlot);
  // every page starts at its top, Inventory after a form too (S1a-3, QA P1-19)
  useEffect(() => {
    // braces: Chrome's scrollIntoView returns a promise, which React would take for the effect's cleanup
    ref.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  useEffect(() => {
    if (!layer) return;
    // a page opened by a tap has its title said
    head.current?.focus({ preventScroll: true });
    // the capture phase: a dialog or menu over this page is still in the document when its own Escape closes it
    const onKey = (e: KeyboardEvent) => {
      const layers = document.querySelectorAll(BACK_LAYER);
      if (e.key === 'Escape' && layers.length === 1 && layers[0] === ref.current) back.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [layer]);
  return (
    <main className={`inv ${className}`.trim()} ref={ref} {...(layer ? { 'data-back-layer': '' } : {})}>
      <header className="inv-bar">
        {layer && (
          <button type="button" className="inv-bar__back" disabled={busy} onClick={() => back.current()}>
            <Ico name="back" />
            {backLabel}
          </button>
        )}
        <h1 ref={head} tabIndex={-1}>
          {title}
        </h1>
        {right !== undefined && <div className="inv-bar__r">{right}</div>}
      </header>
      {card !== null && <div className="inv-slot">{card}</div>}
      {children}
    </main>
  );
}

/** an entry's items: each name and each amount in its own direction, the line in the page's (S1a-14, QA P1-09) */
export function Summary({ text, names }: { text: string; names: readonly string[] }) {
  return <>{summaryBits(text, names).map((b, i) => (i % 4 === 1 || i % 4 === 3 ? <bdi key={i} className={i % 4 === 3 ? 'inv-price' : undefined}>{b}</bdi> : <Moneyed key={i} text={b} />))}</>;
}

/**
 * S1a-4 (QA P1-17): Cancel and Save stay in view over the page's end, so the browser's own scroll to a focused box can
 * leave it under them. On a focus, a key or a new window size (the keyboard) the page moves until the box in use, and a
 * search with its results, stand above that bar; never on the person's own scroll.
 */
export function useClearOfBar(): [RefObject<HTMLDivElement | null>, () => void] {
  const page = useRef<HTMLDivElement>(null);
  const clear = useCallback(() => {
    requestAnimationFrame(() => {
      const root = page.current;
      const el = document.activeElement;
      if (root === null || el === null || !root.contains(el)) return;
      const bar = [...root.querySelectorAll('.inv-ft, .inv__savebar')].find((b) => !b.contains(el) && b.parentElement!.contains(el));
      if (bar === undefined) return;
      const over = (el.closest('.inv-pick') ?? el).getBoundingClientRect().bottom + 12 - bar.getBoundingClientRect().top;
      // a long list of results ends under the bar rather than push its own search out at the top
      const room = el.getBoundingClientRect().top - root.getBoundingClientRect().top - 12;
      if (over > 0) root.scrollTop += Math.min(over, Math.max(room, 0));
    });
  }, []);
  useEffect(() => {
    window.addEventListener('resize', clear);
    return () => window.removeEventListener('resize', clear);
  }, [clear]);
  return [page, clear];
}

/**
 * A tap on the bar's buttons leaves the focus in the typed box: when the box loses it, the phone's tabs come back
 * (02b DN-B85), the bar jumps up between the press and the release, and a tab gets the tap.
 */
export const keepFocus = (e: MouseEvent): void => e.preventDefault();

/** S1a-4: the form's fields are off while its send runs */
export function Fields({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <fieldset className="inv-fs" disabled={busy}>
      {children}
    </fieldset>
  );
}

/** S1a-4: the staff dialog of Undo, the leftover prompt and "sure?"; its buttons always in view. */
export function FormDialog({
  title,
  onClose,
  error,
  cancel,
  onCancel = onClose,
  cancelOff = false,
  submit,
  busy = false,
  lost = false,
  children,
}: {
  title: string;
  /** Escape, Android Back and the X: what was typed is kept */
  onClose: () => void;
  error: string | null;
  cancel: string;
  /** the second button: what was typed is dropped */
  onCancel?: () => void;
  /** ⚠️ 08 v1.4.8 E5-15: it sends too */
  cancelOff?: boolean;
  submit: ReactNode;
  /** a send runs: nothing closes the dialog */
  busy?: boolean;
  lost?: boolean;
  children: ReactNode;
}) {
  const shell = useShell();
  const canSend = useCanSend(lost);
  const id = useId();
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <PopupLayer>
      <Dialog sheet={shell.phone || shell.portrait} labelledBy={id} onClose={close} className="dlg--w inv-dlg">
        <div className="dlg__h">
          <div className="dlg__t">
            <h2 id={id}>
              <Moneyed text={title} />
            </h2>
          </div>
          <CloseX onClose={close} />
        </div>
        <div className="dlg__body inv-dlg__b">
          <Fields busy={busy}>{children}</Fields>
        </div>
        <div className="inv-dlg__f">
          {error !== null && <StateLine tone="danger" text={error} />}
          {!canSend && <HubAway />}
          <EntryFirst />
          <div className="acts">
            <button type="button" className="btn" disabled={busy || cancelOff} onClick={onCancel}>
              {cancel}
            </button>
            {submit}
          </div>
        </div>
      </Dialog>
    </PopupLayer>
  );
}

/** S1a-8: a send button: off while any send runs or the hub is away; the pressed one says "Saving…". */
export function SendButton({ label, busy, running, lost = false, disabled = false, onClick, className = '' }: { label: string; busy: boolean; running: boolean; lost?: boolean; disabled?: boolean; onClick: () => void; className?: string }) {
  const canSend = useCanSend(lost);
  const { waiting } = useContext(EntrySlot);
  return (
    <button type="button" className={`btn btn--primary ${className}`.trim()} disabled={busy || waiting || !canSend || disabled} aria-busy={running || undefined} onClick={onClick}>
      {running ? t('inventory.saving') : label}
    </button>
  );
}

/** a yes / no choice: a box to tick with its words, one target */
export function Toggle({ checked, label, onChange, className = '' }: { checked: boolean; label: string; onChange: (v: boolean) => void; className?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className={`inv-tog ${className}`.trim()} onClick={() => onChange(!checked)}>
      <span className="inv-tog__b" aria-hidden="true">
        {checked && <Ico name="check" />}
      </span>
      {label}
    </button>
  );
}

export function Field({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`inv-fld ${className}`.trim()}>
      <span className="inv-fld__l">{label}</span>
      {children}
    </label>
  );
}

export function ReasonChips({ value, raw, bad = false, onPick }: { value: WasteReason | null; /** ⚠️ 14 v0.3 I-3: only goods as they came go back to a supplier */ raw: boolean; /** none picked at Save (S1a-8) */ bad?: boolean; onPick: (r: WasteReason) => void }) {
  return (
    <div className="inv-fld">
      <span className="inv-fld__l">{t('inventory.f.reason')}</span>
      <div className={`inv-chips${bad ? ' is-bad' : ''}`} role="group" aria-label={t('inventory.f.reason')}>
        {WASTE_REASONS.filter((r) => raw || r !== 'sent_back').map((r) => (
          <button key={r} type="button" aria-pressed={value === r} onClick={() => onPick(r)}>
            {t(`inventory.reason.${r}` as MessageKey)}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface PickItem {
  stock_item_id: string;
  name: string;
  code: string | null;
  /** ⚠️ 08 v1.4.6 E3-16: not counted daily: under its own heading, after the others; its last delivery's price */
  other?: { price: string | null };
}

/** S1a-5: search over any number of items (the list opens on the field); the picked one shows its name with "Change". */
export function ItemPicker({ i, items, value, search, bad = false, onSearch, onPick }: { i: number; items: readonly PickItem[]; value: string; search: string; bad?: boolean; onSearch: (q: string) => void; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const changed = useRef(false);
  const picked = items.find((x) => x.stock_item_id === value);
  useEffect(() => {
    if (picked !== undefined || !changed.current) return;
    changed.current = false;
    input.current?.focus();
  }, [picked]);
  if (picked !== undefined) {
    return (
      <div className="inv-fld inv-pick is-on" data-picker={i}>
        <span className="inv-fld__l">{t('inventory.f.item')}</span>
        <div className="inv-pick__on">
          <b dir="auto">{picked.name}</b>
          <button
            type="button"
            onClick={() => {
              changed.current = true;
              onPick('');
            }}
          >
            {t('inventory.pick.change')}
          </button>
        </div>
      </div>
    );
  }
  const needle = search.trim().toLowerCase();
  const found = items.filter((x) => needle === '' || x.name.toLowerCase().includes(needle) || (x.code ?? '').toLowerCase().includes(needle));
  return (
    <div
      className="inv-fld inv-pick"
      data-picker={i}
      onBlur={(e) => {
        if (e.relatedTarget !== null && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label className="inv-pick__s">
        <span className="inv-fld__l">{t('inventory.f.item')}</span>
        <span className="inv-pick__in">
          <Ico name="search" />
          <input ref={input} name={`search.${i}`} aria-invalid={bad || undefined} type="text" autoComplete="off" placeholder={t('inventory.pick.search')} value={search} onFocus={() => setOpen(true)} onChange={(e) => onSearch(e.target.value)} />
        </span>
      </label>
      {!open && needle === '' ? null : found.length === 0 ? (
        <p className="inv-hint" role="status">
          {t('inventory.pick.none')}
        </p>
      ) : (
        <ul className="inv-pick__l">
          {found.map((x, n) => (
            <Fragment key={x.stock_item_id}>
              {x.other !== undefined && found[n - 1]?.other === undefined && <li className="inv-pick__g">{t('inventory.pick.others')}</li>}
              <li>
                <button
                  type="button"
                  data-pick={x.stock_item_id}
                  onClick={() => {
                    setOpen(false);
                    onPick(x.stock_item_id);
                  }}
                >
                  <b dir="auto">{x.name}</b>
                  {x.other?.price != null ? <small><Priced text={t('inventory.pick.last')} price={x.other.price} /></small> : x.code !== null && x.code !== x.name && <small dir="ltr">{x.code}</small>}
                </button>
              </li>
            </Fragment>
          ))}
        </ul>
      )}
    </div>
  );
}

/** S19 "Large quantity — sure?" in the staff dialog; it names the item (S1a-15 D-2). */
export function LargeDialog({ name, qty, max, disabled = false, onCancel, onConfirm }: { name: string; qty: string; max: string; disabled?: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <FormDialog title={t('inventory.large.title')} onClose={onCancel} error={null} cancel={t('common.cancel')} submit={<SendButton label={t('inventory.large.confirm')} busy={false} running={false} disabled={disabled} onClick={onConfirm} />}>
      <Msg tone="warn" icon="warn" text={fillLine(t('inventory.large.body'), { name, qty, max })} />
    </FormDialog>
  );
}

/** ⚠️ 08 v1.4.8 E5-14, E5-15, E5-17: a question whose careful answer comes first; the other one sends what stands */
export function AskDialog({ title, text, yes, back, disabled = false, onYes, onBack }: { title: string; text?: string; yes: string; back: string; disabled?: boolean; onYes: () => void; onBack: () => void }) {
  const canSend = useCanSend();
  const { waiting } = useContext(EntrySlot);
  return (
    <FormDialog
      title={title}
      onClose={onBack}
      error={null}
      cancel={yes}
      onCancel={onYes}
      cancelOff={disabled || waiting || !canSend}
      submit={
        <button type="button" className="btn btn--primary" onClick={onBack}>
          {back}
        </button>
      }
    >
      {text !== undefined && <p className="inv-dlg__p"><Moneyed text={text} /></p>}
    </FormDialog>
  );
}
