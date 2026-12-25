import { useId, useState, type ReactNode } from 'react';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { CloseX, Dialog, Ico, Msg } from '../alerts/ui';
import { PopupLayer } from '../staff/shell/popup-layer';
import { useShell } from '../staff/shell/hooks';
import { WASTE_REASONS, type WasteReason } from './qty';
import './styles';

// 08 v1.4.4 §8.3 (08e S-1a): the Inventory screen's parts in the Pulse staff kit (S1a-1), used by the screen and its
// Close section.

/** S1a-9: the hub answers this screen's sends (the shell's own signals, the header's "Live" pill). */
export function useHubReachable(): boolean {
  const shell = useShell();
  return shell.online && shell.readsOk !== false;
}

/** S1a-9: why every send button is off. */
export function HubAway() {
  return (
    <div className="msg c-warn inv__away" role="status">
      <Ico name="wifioff" />
      <span>{t('inventory.away')}</span>
    </div>
  );
}

/** S1a-8: the state of the last send, in words. */
export function StateLine({ tone, text, className }: { tone: 'ok' | 'danger' | 'warn'; text: string; className?: string }) {
  return (
    <div className={`msg c-${tone} inv__msg${className === undefined ? '' : ` ${className}`}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Ico name={tone === 'ok' ? 'checkc' : 'warn'} />
      <span>{text}</span>
    </div>
  );
}

/** S1a-4: one dialog for every form of the screen: header, a body that scrolls, the two buttons always in view. */
export function FormDialog({
  title,
  onClose,
  error,
  cancel,
  onCancel = onClose,
  submit,
  children,
}: {
  title: string;
  /** Escape, Android Back and the X */
  onClose: () => void;
  error: string | null;
  cancel: string;
  /** the second button, when it is not a plain close */
  onCancel?: () => void;
  submit: ReactNode;
  children: ReactNode;
}) {
  const shell = useShell();
  const reachable = useHubReachable();
  const id = useId();
  return (
    <PopupLayer>
      <Dialog sheet={shell.phone || shell.portrait} labelledBy={id} onClose={onClose} className="dlg--w inv-dlg">
        <div className="dlg__h">
          <div className="dlg__t">
            <h2 id={id}>{title}</h2>
          </div>
          <CloseX onClose={onClose} />
        </div>
        <div className="dlg__body inv-dlg__b">{children}</div>
        {error !== null && <StateLine tone="danger" text={error} />}
        {!reachable && <HubAway />}
        <div className="acts">
          <button type="button" className="btn" onClick={onCancel}>
            {cancel}
          </button>
          {submit}
        </div>
      </Dialog>
    </PopupLayer>
  );
}

/** S1a-8: a send button: off while any send runs or the hub is away; the pressed one says "Saving…". */
export function SendButton({ label, busy, running, disabled = false, onClick, className = '' }: { label: string; busy: boolean; running: boolean; disabled?: boolean; onClick: () => void; className?: string }) {
  const reachable = useHubReachable();
  return (
    <button type="button" className={`btn btn--primary ${className}`.trim()} disabled={busy || !reachable || disabled} aria-busy={running || undefined} onClick={onClick}>
      {running ? t('inventory.saving') : label}
    </button>
  );
}

/** a yes / no choice as one pressed-state button (≥ 56 px) */
export function Toggle({ checked, label, onChange, className = '' }: { checked: boolean; label: string; onChange: (v: boolean) => void; className?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className={`chip inv-tog ${className}`.trim()} aria-label={label} onClick={() => onChange(!checked)}>
      <span className="inv-tog__b" aria-hidden="true">
        {checked && <Ico name="check" />}
      </span>
      {label}
    </button>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="fld inv-fld">
      <span className="fld__l">{label}</span>
      {children}
    </label>
  );
}

export function ReasonChips({ value, onPick }: { value: WasteReason | null; onPick: (r: WasteReason) => void }) {
  return (
    <div className="chips" role="group" aria-label={t('inventory.f.reason')}>
      {WASTE_REASONS.map((r) => (
        <button key={r} type="button" className="chip" aria-pressed={value === r} onClick={() => onPick(r)}>
          {t(`inventory.reason.${r}` as MessageKey)}
        </button>
      ))}
    </div>
  );
}

export interface PickItem {
  stock_item_id: string;
  name: string;
  code: string | null;
}

/** S1a-5: search over any number of items; the picked one shows its name with "Change". */
export function ItemPicker({ i, items, value, onPick }: { i: number; items: readonly PickItem[]; value: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const picked = items.find((x) => x.stock_item_id === value);
  if (picked !== undefined) {
    return (
      <div className="fld inv-fld inv-pick" data-picker={i}>
        <span className="fld__l">{t('inventory.f.item')}</span>
        <div className="inv-pick__on">
          <b dir="auto">{picked.name}</b>
          <button type="button" className="btn inv-pick__c" onClick={() => onPick('')}>
            {t('inventory.pick.change')}
          </button>
        </div>
      </div>
    );
  }
  const needle = q.trim().toLowerCase();
  const found = items.filter((x) => needle === '' || x.name.toLowerCase().includes(needle) || (x.code ?? '').toLowerCase().includes(needle));
  return (
    <div className="fld inv-fld inv-pick" data-picker={i}>
      <label className="inv-pick__s">
        <span className="fld__l">{t('inventory.f.item')}</span>
        <span className="inv-pick__in">
          <Ico name="search" />
          <input name={`search.${i}`} type="text" autoComplete="off" placeholder={t('inventory.pick.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
      </label>
      {found.length === 0 ? (
        <p className="inv-hint" role="status">
          {t('inventory.pick.none')}
        </p>
      ) : (
        <ul className="inv-pick__l">
          {found.map((x) => (
            <li key={x.stock_item_id}>
              <button
                type="button"
                data-pick={x.stock_item_id}
                onClick={() => {
                  setQ('');
                  onPick(x.stock_item_id);
                }}
              >
                <b dir="auto">{x.name}</b>
                {x.code !== null && x.code !== x.name && <small dir="ltr">{x.code}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** S19 "Large quantity — sure?" in the staff dialog. */
export function LargeDialog({ qty, max, onCancel, onConfirm }: { qty: string; max: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <FormDialog
      title={t('inventory.large.title')}
      onClose={onCancel}
      error={null}
      cancel={t('common.cancel')}
      submit={<SendButton label={t('inventory.large.confirm')} busy={false} running={false} onClick={onConfirm} />}
    >
      <Msg tone="warn" icon="warn" text={fill(t('inventory.large.body'), { qty, max })} />
    </FormDialog>
  );
}
