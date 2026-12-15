import { useState } from 'react';
import { partEntries } from '../view/parts';
import { newUlid } from '../../../../app/ulid';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import type { RemoveItemsPayload, SeatingLine } from '../contracts';
import { definitiveRefusal } from '../../tables/errors';
import { showOrderError, Sheet, voidOffered, type LineOrder } from '../view/LineActions';
import { VoidButton } from '../../../voids/ui';
import { reasonPayload, reasonReady, RemoveReason, takesLastLine, type RemoveReasonState } from '../../../voids/RemoveReason';
import { lineStage, removeBlock, stageText } from '../view/stage';
import { isWeighed, qtyText } from '../../../../i18n/line-qty';

// 02b v1.0.11 §8 Table view, §3.5, §6.2 (frame 02b-D31 Remove): remove units of one order's lines before the kitchen
// starts (stage 1), free, no approval. A line past stage 1 points to Void (04 §8: the line's own Void sheet, for the
// line the sheet was opened from). RemoveItems is online only (not queueable, §3.12); a dine-in order sends its seating_id.
// One submission = one command_id (D32 / M19): after a lost reply (network, 5xx) the payload is frozen and "Remove"
// sends it again with the SAME command_id, so a removal the hub already committed is answered from its stored
// response, never applied twice; the id is dropped on a 2xx or a definitive refusal (then the ticks start over).

export interface RemoveSheetProps {
  order: LineOrder;
  /** the line the sheet was opened from: ticked, 1 unit (frame) */
  from: string;
  onClose(): void;
  onDone(): void;
  onChanged(): void;
  /** 04 §8: open the Void sheet of a line past stage 1 (absent: no Void offered) */
  onVoid?: ((line: SeatingLine) => void) | undefined;
}

export function RemoveSheet({ order, from, onClose, onDone, onChanged, onVoid }: RemoveSheetProps) {
  const shell = useShell();
  // top-level lines only: a remove cascades to option children and deal parts (§3.4)
  const rows = order.lines.filter((l) => l.parent_order_item_id === null && l.live_units > 0);
  const [units, setUnits] = useState<ReadonlyMap<string, number>>(() => new Map([[from, 1]]));
  const [busy, setBusy] = useState(false);
  /** a sent submission whose answer was lost: retried as it is */
  const [pending, setPending] = useState<{ commandId: string; payload: RemoveItemsPayload } | null>(null);
  const approval = shell.permissions.resolution('void-item').grant === 'requires_approval';
  const set = (id: string, n: number | null) => {
    if (pending !== null) return;
    setUnits((cur) => {
      const next = new Map(cur);
      if (n === null) next.delete(id);
      else next.set(id, n);
      return next;
    });
  };
  const total = pending === null ? [...units.values()].reduce((a, b) => a + b, 0) : pending.payload.lines.reduce((a, l) => a + (l.units ?? 0), 0);
  // ⚠️ 02b v1.0.64 DN-B90: the last live line goes (the order is cancelled) → a reason first
  const [why, setWhy] = useState<RemoveReasonState>({ reason: null, note: '' });
  const asksWhy = pending === null ? takesLastLine(order.lines, units) : pending.payload.reason !== undefined;
  const whyOk = !asksWhy || pending !== null || reasonReady(why);
  const send = async () => {
    if (total === 0 || busy || !whyOk) return;
    const reason = asksWhy ? reasonPayload(why) : null;
    const attempt = pending ?? {
      commandId: newUlid(),
      payload: {
        order_id: order.order_id,
        ...(order.seating_id === undefined ? {} : { seating_id: order.seating_id }),
        // 02b v1.0.21 §8 (STAB-5): n of a grouped row = n of its parts, one unit each
        lines: [...units].flatMap(([order_item_id, n]) => partEntries(order.lines, order_item_id, n)),
        ...(reason === null ? {} : { reason }),
      },
    };
    setPending(attempt);
    setBusy(true);
    const answer = await shell.api.command<{ removed: Array<{ order_item_id: string; units: number }> }>('RemoveItems', attempt.payload, { commandId: attempt.commandId });
    setBusy(false);
    if (answer.ok) {
      setPending(null);
      shell.toasts.show({ text: t('stage.badge.removed') });
      onDone();
      return;
    }
    if (definitiveRefusal(answer.error) === null && answer.error.kind !== 'signed_out') {
      // no answer: keep the id and the payload for the retry
      shell.toasts.show({ text: t('line.err.lost'), tone: 'warn' });
      return;
    }
    setPending(null);
    setUnits(new Map());
    // ⚠️ 02b QA19-7 (lead ruling): its kitchen ticket printed — past stage 1, so a void (04's request path: approval,
    // Money trail, Voids, the cancel slip). The sheet says so and opens the Void sheet for that line.
    const e = answer.error;
    if (e.kind === 'api' && e.code === 'ITEM_WRONG_STAGE' && e.details['stage'] === 'printed') {
      const printed = order.lines.find((l) => l.order_item_id === e.details['order_item_id']);
      shell.toasts.show({ text: t('remove.printed'), tone: 'warn' });
      onChanged();
      if (printed !== undefined && onVoid !== undefined && voidOffered(shell, printed, order)) onVoid(printed);
      return;
    }
    showOrderError(shell, answer.error, onChanged);
  };
  return (
    <Sheet
      title={t('remove.title')}
      sub={t('remove.sub')}
      ident={order.ident}
      wide
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn--tone c-danger" disabled={total === 0 || busy || !whyOk} onClick={() => void send()}>
            <Ico name="x" />
            {fill(t('remove.n'), { n: String(total) })}
          </button>
        </>
      }
    >
      <div className="pick">
        {rows.map((line) => {
          const block = removeBlock(line, order.lines); // ⚠️ 02b v1.0.61 DN-B82 (QA24-6): the hub's own check and its words
          if (block !== null) {
            return (
              <div key={line.order_item_id} className="ckr" aria-disabled="true" data-line={line.order_item_id} data-remove-block={block}>
                <span className="chk" />
                <span>
                  <b>{line.name}</b>
                  <small>{t(block === 'printed' ? 'remove.printed_void' : 'remove.use_void')}</small>
                </span>
                {onVoid !== undefined && voidOffered(shell, line, order) ? (
                  <VoidButton approval={approval} onClick={() => onVoid(line)} />
                ) : (
                  <span />
                )}
              </div>
            );
          }
          const n = units.get(line.order_item_id);
          const on = n !== undefined;
          const stage = lineStage(line);
          const stageWord = stage === null ? '' : stageText(stage, shell.clock.utcOffsetMs);
          // ⚠️ 05 v1.0.94 D7G-1: a weighed line reads its weight ("1.25 kg"), never "1 of 1"
          const sub = on && isWeighed(line)
            ? (qtyText({ ...line, units: line.live_units }) ?? '')
            : on
            ? fill(t('remove.of'), { n: String(n), m: String(line.live_units) })
            : line.line_kind === 'deal'
              ? fill(t('remove.parts_follow'), { stage: t('stage.later') })
              : stageWord;
          return (
            <div
              key={line.order_item_id}
              className="ckr"
              role="checkbox"
              aria-checked={on}
              aria-disabled={pending !== null}
              tabIndex={0}
              data-line={line.order_item_id}
              onClick={() => set(line.order_item_id, on ? null : 1)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  set(line.order_item_id, on ? null : 1);
                }
              }}
            >
              <span className="chk">{on && <Ico name="check" />}</span>
              <span>
                <b>{line.name}</b>
                <small>{sub}</small>
              </span>
              {on && line.live_units > 1 ? (
                <span className="step" onClick={(e) => e.stopPropagation()}>
                  <button type="button" aria-label="-" disabled={n <= 1} onClick={() => set(line.order_item_id, Math.max(1, n - 1))}>
                    −
                  </button>
                  <output className="num">{n}</output>
                  <button type="button" aria-label="+" disabled={n >= line.live_units} onClick={() => set(line.order_item_id, Math.min(line.live_units, n + 1))}>
                    +
                  </button>
                </span>
              ) : (
                <span />
              )}
            </div>
          );
        })}
      </div>
      {asksWhy && <RemoveReason state={why} onChange={setWhy} disabled={pending !== null} />}
    </Sheet>
  );
}
