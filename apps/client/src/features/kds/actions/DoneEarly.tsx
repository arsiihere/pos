import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { KdsRow } from '../store';
import { clockText } from '../station/LineTimer';
import { buttonFor, undoLeft, type CompletionMode, type RowAction, type RowState } from './actions';
import { NotStartedAsk } from './NotStartedAsk';
import { guardEnd, guarded, useRenderAt } from './tap-rule';

// 03b §3.2 (K3; frames 03b-B01, 03b-B02, 03b-B03, KdsKarahi): the row's stage button — Start, then Done, then
// "Undo m:ss" for UNDO_DONE_MS. `422 ITEM_DONE_CONFIRM_REQUIRED` turns Done into the inline confirm "Done already?
// Tap again · 2:00 / 6:00" in the same button (no modal, ⚠️ v1.0.26 KQ2-3); its tap sends DoneItem { confirm: true }. After "Tap Start first" the Start
// button shows (highlighted) whatever the mode said. A sent tap shows busy on that button only.

const ICON = {
  start: 'M8 5.5v13l10-6.5z',
  done: 'M5 12.5l4.5 4.5L19 7.5',
  undo: 'M9 14.5L4 9.5l5-5M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11',
};

/**
 * ⚠️ 03b v1.0.22 §3.2 P4-2 (owner 2026-11-29 QA-R4, UX): a row button acts on `pointerup` — a touch screen's quick
 * second tap may bring no click (the double-tap gesture eats it) — and on a click with no pointer (keyboard, `detail`
 * 0); a pointer's own trailing click does not act again.
 */
/**
 * ⚠️ 03b v1.0.33 KQ18-6 (QA18-6, lead 10 Dec): the tap acts on what the button SHOWED when the finger went down — a
 * "Done already? Tap again" on screen at the press is a confirm even if its 5 s line runs out before the finger lifts (a
 * throttled tab paints it late). The window the confirm is shown in is the window a tap on it is accepted in.
 */
const shownAtDown = new WeakMap<Element, boolean>();
export function tapHandlers(act: (confirmShown: boolean) => void): { onPointerDown: (e: React.PointerEvent) => void; onPointerUp: (e: React.PointerEvent) => void; onClick: (e: React.MouseEvent) => void } {
  return {
    onPointerDown: (e) => {
      shownAtDown.set(e.currentTarget, e.currentTarget.classList.contains('btn--confirm'));
    },
    onPointerUp: (e) => {
      if (e.button !== 0 || (e.currentTarget as HTMLButtonElement).disabled) return;
      const shown = shownAtDown.get(e.currentTarget) ?? e.currentTarget.classList.contains('btn--confirm');
      shownAtDown.delete(e.currentTarget);
      act(shown);
    },
    onClick: (e) => {
      if (e.detail === 0) act(e.currentTarget.classList.contains('btn--confirm'));
    },
  };
}

function Icon({ d }: { d: string }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/**
 * ⚠️ 03b v1.0.26 KQ2-3 (QA2 D2-28): the early-Done confirm's content, shown INSIDE the Done button (the same element:
 * same width and height, no reflow, the second tap lands on the same pixels): one line "Done already? Tap again" and
 * the time "0:46 / 25:00" as a small second run that never wraps the box. Was a separate button whose long text
 * ("Done already? 0:46 of 25:00 — tap again") wrapped and grew the row.
 */
export function DoneEarlyText({ elapsed_ms, cook_ms }: { elapsed_ms: number; cook_ms: number }) {
  return (
    <span className="btn__2r">
      <span className="btn__ask">{t('kds.done_again')}</span>
      <span className="btn__time num">{fill(t('kds.done_early_time'), { elapsed: clockText(elapsed_ms), cook: clockText(cook_ms) })}</span>
    </span>
  );
}

export function RowActions({
  onDismiss,
  row,
  mode,
  nowMs,
  up,
  state,
  onTap,
  clock,
}: {
  row: KdsRow;
  mode: CompletionMode;
  nowMs: number;
  up: boolean;
  state: RowState;
  onTap: (action: RowAction, confirm?: boolean, fired?: boolean) => void;
  /** ⚠️ 03b v1.0.43 KQ25-7: Cancel on "Not started yet" (the row as it was) */
  onDismiss?: () => void;
  /** ⚠️ 03b v1.0.42 KQ24-7: the screen's clock (the hub's, as `done_at`), for the Undo guard to the millisecond */
  clock: () => number;
}) {
  // ⚠️ 03b v1.0.42 KQ24-7 (QA24-7): the Undo in Done's place ignores taps for UNDO_GUARD_MS after the Done (`done_at`) and
  // is drawn disabled for exactly that long (redrawn when it ends): a habitual second tap never undoes a Done
  const undoGuarded = row.stage === 'done' && guarded(row.done_at, clock());
  useRenderAt(row.stage === 'done' ? guardEnd(row.done_at, clock()) : null, clock);
  const disabled = !up || state.busy !== null;
  if (state.msg?.kind === 'confirm' && row.stage !== 'done') {
    // ⚠️ 03b v1.0.26 KQ2-3: the same <button> element as Done below (React keeps the node), Done's box + the warn tone
    return (
      <button type="button" className="btn btn--done btn--confirm" disabled={disabled} {...tapHandlers(() => onTap('done', true))}>
        <Icon d={ICON.done} />
        <DoneEarlyText elapsed_ms={state.msg.elapsed_ms} cook_ms={state.msg.cook_ms} />
      </button>
    );
  }
  // ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): a Done the hub refused as not started asks "Not started yet · Start and mark done /
  // Cancel" (~~the Done turned into a hot Start with "Tap Start first"~~); the button stays what it was under the dialog
  const notStarted = state.msg?.kind === 'not_started' && row.stage === 'added' ? state.msg : null;
  const ask = notStarted !== null && (
    <NotStartedAsk
      onCancel={() => onDismiss?.()}
      onConfirm={() => onTap('start_done', false, notStarted.fired)}
    />
  );
  const which = buttonFor(row, mode, nowMs);
  if (which === null) return ask === false ? null : ask;
  const busy = state.busy === which ? ' busy' : '';
  if (which === 'undo') {
    return (
      <>
        <button type="button" className={`btn btn--undo${busy}${undoGuarded ? ' btn--guard' : ''}`} disabled={disabled || undoGuarded} aria-busy={busy !== ''} {...tapHandlers(() => onTap('undo'))}>
          <Icon d={ICON.undo} />
          {t('kds.undo').split('{time}')[0]}
          <span className="num">{clockText(undoLeft(row, nowMs))}</span>
        </button>
        {ask}
      </>
    );
  }
  // ⚠️ 03b v1.0.21 §3.2 (QA-R3): a busy Done stays live, so a quick second tap is heard (it confirms a "Done already?")
  return (
    <>
    <button
      type="button"
      className={`btn btn--${which}${busy}`}
      disabled={which === 'done' && state.busy === 'done' ? !up : disabled}
      aria-busy={busy !== ''}
      // ⚠️ 03b v1.0.33 KQ18-6: a Done pressed while it still showed "Tap again" is that confirm
      {...tapHandlers((shown) => (which === 'done' && shown ? onTap('done', true) : onTap(which)))}
    >
      <Icon d={ICON[which]} />
      {t(which === 'start' ? 'kds.start' : 'kds.done')}
    </button>
    {ask}
    </>
  );
}
