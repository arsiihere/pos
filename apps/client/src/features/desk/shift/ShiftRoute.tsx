import { currencyExponent } from '@pos/domain';
import { defaultBillingSettings } from '@pos/events';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { navigate } from '../../../app/router';
import { t } from '../../../i18n';
import { activeModes } from '../../billing/BillScreen';
import type { BillingTransport } from '../../billing/api';
import { ShiftScreen } from '../../billing/ShiftScreen';
import { useShell } from '../../staff/shell/hooks';
import { clockText } from '../format';
import { dt } from '../i18n';
import { createShiftFixture } from '../data/manager-fixture';
import { hybridShift } from '../data/manager-hybrid';
import type { ShiftData } from '../data/manager-types';
import { ShiftClose } from './ShiftClose';
import { u3Fixture } from '../manager/fixture-switch';

// 05 v1.0.43 DU-20 / 02b v1.0.37 SH-3: My shift (`#/shift`) inside the staff shell. The own open shift on the kiosk or
// tablet is counted on the redrawn screens (ShiftClose …); everything the frames do not redraw keeps today's
// ShiftScreen (CHANGES §8 "Shifts reuses today's ShiftScreen with shift_id"): another person's shift (`shift_id`), no
// open shift (the open form — the desk itself opens one, DU-13), the phone / portrait layout, and the Petty cash /
// Settle sheets there. The context slot reads "My shift · Shift since {t} · drawer".

function thresholdOf(snapshot: unknown): number | null {
  const v = (snapshot as { billing?: { variance_threshold_minor?: unknown } } | null)?.billing?.variance_threshold_minor;
  return typeof v === 'number' ? v : null;
}

export function ShiftRoute({ shiftId, back }: { shiftId?: string; back?: string }) {
  const shell = useShell();
  const fx = u3Fixture();
  const [classic, setClassic] = useState(false);
  const code = useSyncExternalStore(shell.config.subscribe, () => (shell.config.snapshot() as { currency_code?: string } | null)?.currency_code ?? 'PKR');
  const setThreshold = useSyncExternalStore(shell.config.subscribe, () => thresholdOf(shell.config.snapshot()));
  const threshold = setThreshold ?? defaultBillingSettings({ currency_code: code, currency_exponent: currencyExponent(code) ?? 2 }).variance_threshold_minor;
  const data: ShiftData = useMemo(
    () =>
      fx !== undefined
        ? createShiftFixture()
        : hybridShift({
            transport: shell.api as unknown as BillingTransport,
            modes: () => activeModes(shell.config.snapshot()).map((m) => ({ name: m.name, kind: m.kind })),
            roster: async () => {
              const r = await shell.api.roster();
              return r.ok ? { ok: true, data: r.data.staff } : r;
            },
          }),
    [fx, shell.api, shell.config],
  );
  const offset = fx !== undefined ? 5 * 3_600_000 : shell.clock.utcOffsetMs;
  const redrawn = shiftId === undefined && !shell.phone && !shell.portrait && !classic;

  // SH-3: the context slot reads my shift
  const [sub, setSub] = useState(dt('shell.ctx.no_shift'));
  useEffect(() => {
    let live = true;
    void data.shift().then((r) => live && setSub(r.ok ? dt('shell.ctx.shift', { t: clockText(r.data.opened_at, offset) }) : dt('shell.ctx.no_shift')));
    return () => void (live = false);
  }, [data, offset]);
  useEffect(() => {
    const slot = shell.contextSlot;
    if (slot === undefined || !redrawn) return;
    slot.set({ label: dt('shift.mine'), token: null, name: null, sub, screen: 'cashier' });
    return () => slot.set(null);
  }, [shell.contextSlot, sub, redrawn]);

  const onDone = useCallback(
    (how: 'counted' | 'handed' | 'skipped') => {
      if (how === 'skipped') shell.toasts.show({ text: t('billing.shift.skipped'), tone: 'ok' });
      navigate(back ?? '/bills');
    },
    [shell.toasts, back],
  );
  const onNone = useCallback(() => setClassic(true), []);

  if (!redrawn) return <ShiftScreen {...(shiftId === undefined ? {} : { shiftId })} {...(back === undefined ? {} : { back })} />;
  return (
    <ShiftClose
      data={data}
      online={fx !== undefined ? fx.scenario !== 'offline' : shell.online}
      utcOffsetMs={offset}
      thresholdMinor={threshold}
      canSkip={shell.permissions.allowed('skip-blind-count')}
      meName={shell.me?.name ?? null}
      onDone={onDone}
      onNone={onNone}
    />
  );
}
