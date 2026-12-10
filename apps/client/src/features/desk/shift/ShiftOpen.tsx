import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { HubError } from '../../../api/hub-admin';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { billingErrorKey, refusalName } from '../../billing/errors';
import type { DeskData } from '../data/types';
import { majorOf, minorOf } from '../format';
import { dt } from '../i18n';
import { OpenShiftCard } from '../PayCol';

// ⚠️ 05 v1.0.80 QA19-28 (NIT): ONE "Open my shift" design. The banner's Open your shift (and My shift with no shift
// open) showed an older full page (ShiftScreen's form) while the Cash desk shows its side panel (OpenShiftCard, DU-13).
// On the counter's wide screens `#/shift` with no open shift now shows that same card, with the same rules: the drawer's
// last counted cash offered first, Enter opens, another person's shift on this drawer says whose (DRAWER_IN_USE) — and
// goes back where it came from once the shift is open (02b v1.0.30 QK-9). The phone / portrait keep their own layout.

const errText = (e: HubError): ReactNode => {
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, { direction: 'in' });
    if (key !== 'errors.UNKNOWN') return `${dt('pay.err.title')} · ${fill(t(key), { name: refusalName(e.details) })}`;
  }
  return `${dt('pay.err.title')} · ${dt('pay.err.retry')}`;
};

type Chip = 'empty' | 5000 | 10000 | 'last' | null;

export function ShiftOpen(p: { data: Pick<DeskData, 'shift' | 'openShift'>; onOpened: () => void }) {
  const [amount, setAmount] = useState(500_000);
  const [chip, setChip] = useState<Chip>(5000);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<ReactNode | null>(null);
  const [none, setNone] = useState<{ device_name: string | null; last: number | null; held_by: string | null }>({ device_name: null, last: null, held_by: null });
  useEffect(() => {
    let live = true;
    void p.data.shift().then((r) => {
      if (!live || r.ok || r.error.kind !== 'api' || r.error.code !== 'SHIFT_NOT_FOUND') return;
      const dn = r.error.details['device_name'];
      const last = r.error.details['last_counted_minor'];
      const held = r.error.details['drawer_held_by'] as { staff_name?: unknown } | null | undefined;
      setNone({
        device_name: typeof dn === 'string' && dn !== '' ? dn : null,
        last: typeof last === 'number' && last >= 0 ? last : null,
        held_by: held != null && typeof held === 'object' ? (typeof held.staff_name === 'string' ? held.staff_name : '') : null,
      });
      if (typeof last === 'number' && last >= 0) {
        setAmount(last);
        setChip('last');
      }
    });
    return () => void (live = false);
  }, [p.data]);
  const { data, onOpened } = p;
  const open = useCallback(async () => {
    setSending(true);
    setErr(null);
    const r = await data.openShift({ float_minor: amount, as_drawer: true });
    setSending(false);
    if (r.ok) return onOpened();
    const e = r.error;
    if (e.kind === 'api' && e.code === 'DRAWER_IN_USE') {
      const who = e.details['staff_name'];
      setErr(typeof who === 'string' && who !== '' ? fill(t('billing.desk.shift_already_open'), { name: who }) : t('billing.desk.shift_already_open_anon'));
    } else setErr(errText(e));
  }, [data, amount, onOpened]);
  const pad = (k: string) => {
    setChip(null);
    setAmount((a) => (k === '⌫' ? minorOf(Math.floor(majorOf(a) / 10)) : minorOf(Number(`${majorOf(a)}${k === '00' ? '00' : k}`.slice(0, 7)))));
  };
  // the card's button shows "Enter": Enter opens the shift (as on the Cash desk, QA16-20); digits type the amount
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el !== null && el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null) return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      if (e.key === 'Enter') {
        const go = document.querySelector<HTMLButtonElement>('[data-open-shift-go]');
        if (go !== null && el !== go) {
          e.preventDefault();
          go.click();
        }
      } else if (/^\d$/.test(e.key)) pad(e.key);
      else if (e.key === 'Backspace') pad('⌫');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="dk-root dk-root--kiosk dk-shiftopen" data-shift-state="none">
      <main className="dk-body">
        <OpenShiftCard
          amount={amount}
          chip={chip}
          drawerName={none.device_name}
          sending={sending}
          last={none.last}
          err={err}
          held={none.held_by === null ? null : none.held_by !== '' ? fill(t('billing.desk.shift_already_open'), { name: none.held_by }) : t('billing.desk.shift_already_open_anon')}
          onChip={(c) => {
            setChip(c);
            setAmount(c === 'empty' ? 0 : c === 'last' ? (none.last ?? 0) : minorOf(c));
          }}
          onPad={pad}
          onOpen={() => void open()}
        />
      </main>
    </div>
  );
}
