import { currencyExponent } from '@pos/domain';
import { defaultBillingSettings } from '@pos/events';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { navigate } from '../../../app/router';
import { t } from '../../../i18n';
import type { BillingTransport } from '../../billing/api';
import { activeModes } from '../../billing/BillScreen';
import { ShiftScreen } from '../../billing/ShiftScreen';
import { useShell } from '../../staff/shell/hooks';
import { dt } from '../i18n';
import { shiftSubOf } from '../shell-ctx';
import { liveShift } from '../data/manager-live';
import type { ShiftData } from '../data/manager-types';
import { ShiftClose } from './ShiftClose';
import { ShiftOpen } from './ShiftOpen';
import { liveDesk } from '../data/live';
import { SHIFT_LIVE_FRAMES } from '../../billing/frames';

// 05 v1.0.43 DU-20 / 02b v1.0.37 SH-3: My shift (`#/shift`) inside the staff shell. The own open shift on the kiosk or
// tablet is counted on the redrawn screens (ShiftClose …); everything the frames do not redraw keeps today's
// ShiftScreen (CHANGES §8 "Shifts reuses today's ShiftScreen with shift_id"): another person's shift (`shift_id`), the
// phone / portrait layout, and the Petty cash / Settle sheets there. ⚠️ 05 v1.0.80 QA19-28: no open shift shows the
// Cash desk's own open card (ShiftOpen), the one "Open my shift" design. The context slot reads "My shift · Shift since {t} · drawer".

function thresholdOf(snapshot: unknown): number | null {
  const v = (snapshot as { billing?: { variance_threshold_minor?: unknown } } | null)?.billing?.variance_threshold_minor;
  return typeof v === 'number' ? v : null;
}

export function ShiftRoute({ shiftId, back }: { shiftId?: string; back?: string }) {
  const shell = useShell();
  // ⚠️ 05 v1.0.80 QA19-28: no open shift → the Cash desk's open card (ShiftOpen), never the older full page
  const [none, setNone] = useState(false);
  const [opened, setOpened] = useState(0);
  const code = useSyncExternalStore(shell.config.subscribe, () => (shell.config.snapshot() as { currency_code?: string } | null)?.currency_code ?? 'PKR');
  const setThreshold = useSyncExternalStore(shell.config.subscribe, () => thresholdOf(shell.config.snapshot()));
  const threshold = setThreshold ?? defaultBillingSettings({ currency_code: code, currency_exponent: currencyExponent(code) ?? 2 }).variance_threshold_minor;
  // 05 v1.0.43 DU-20 over desk-build's api (data/manager-live.ts): the shift view, DB-10 notes count, handover, skip
  const data: ShiftData = useMemo(
    () =>
      liveShift({
        transport: shell.api as unknown as BillingTransport,
        now: () => shell.clock.nowMs(), // ⚠️ 05 v1.0.86 QA23-4
        roster: async () => {
          const r = await shell.api.roster();
          return r.ok ? { ok: true, data: r.data.staff } : r;
        },
      }),
    [shell.api, shell.clock],
  );
  const offset = shell.clock.utcOffsetMs;
  // ⚠️ 05 v1.0.50 QD-9: the modes' kinds (Card = card-kind only, wallets their own lines)
  const modes = useSyncExternalStore(shell.config.subscribe, () => activeModes(shell.config.snapshot()));
  const redrawn = shiftId === undefined && !shell.phone && !shell.portrait;
  const desk = useMemo(() => liveDesk({ transport: shell.api as unknown as BillingTransport, now: () => shell.clock.nowMs() }), [shell.api, shell.clock]);

  // SH-3: the context slot reads my shift
  const [sub, setSub] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void data.shift().then((r) => live && setSub((prev) => shiftSubOf(prev, r, offset)));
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
  const onNone = useCallback(() => setNone(true), []);
  // the shift is open: back where the banner's Open your shift came from (QK-9), else My shift counts it here
  const onOpened = useCallback(() => {
    if (back !== undefined) return navigate(back);
    setNone(false);
    setOpened((n) => n + 1);
  }, [back]);
  // ⚠️ 05 v1.0.58 QA6-17 (R6-17): the shift's figures follow the hub's bill and shift frames (and a reconnect)
  const subscribeLive = useMemo(
    () => (onChange: () => void) =>
      shell.live.subscribe((m) => {
        if (m.kind === 'reconnect' || (m.kind === 'event' && SHIFT_LIVE_FRAMES.has(m.event.event_type))) onChange();
      }),
    [shell.live],
  );

  // the counter kiosk's drawer card (a tablet has no drawer, QA17-17: it keeps its own form)
  if (redrawn && none && shell.device.type === 'cashier_kiosk') return <ShiftOpen data={desk} onOpened={onOpened} />;
  if (redrawn && none) return <ShiftScreen {...(back === undefined ? {} : { back })} />;
  if (!redrawn) return <ShiftScreen {...(shiftId === undefined ? {} : { shiftId })} {...(back === undefined ? {} : { back })} />;
  return (
    <ShiftClose
      key={opened}
      data={data}
      subscribeLive={subscribeLive}
      online={shell.online}
      utcOffsetMs={offset}
      thresholdMinor={threshold}
      canSkip={shell.permissions.allowed('skip-blind-count')}
      meName={shell.me?.name ?? null}
      onDone={onDone}
      onNone={onNone}
      modes={modes}
    />
  );
}
