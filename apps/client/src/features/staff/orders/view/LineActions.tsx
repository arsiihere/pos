import { useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HubError } from '../../../../api/hub-admin';
import { t, type MessageKey } from '../../../../i18n';
import { Ico } from '../../../alerts/ui';
import { useShell, type Shell } from '../../shell/hooks';
import type { EnqueueMeta, EnqueueResult } from '../../tables/contracts';
import { tableErrorKey } from '../../tables/errors';
import { CompSheet } from '../actions/CompSheet';
import { MarkServedSheet, type MarkServedSheetProps, type ServedCandidate } from '../actions/MarkServedSheet';
import { pendingCompsOf } from '../actions/pending-comps';
import { RemoveSheet } from '../actions/RemoveSheet';
import { SendBackSheet } from '../actions/SendBackSheet';
import { WeightSheet } from '../actions/WeightSheet';
import { lineWeighable } from '../actions/weighed';
import { VoidSheet } from '../../../voids/VoidSheet';
import { VoidButton } from '../../../voids/ui';
import { useLinePendingVoid } from '../../../voids/pending';
import type { OrderType, SeatingLine } from '../contracts';
import { atStageOne, isReady, isServed, isWeightPending, lineStage, servable } from './stage';
import { PopupLayer } from '../../shell/popup-layer';
import { MaskedAction } from '../../shell/MaskedAction';
import { TakeBackSheet } from '../../../take-back/TakeBackSheet';

// 02b v1.0.11 §8 Table view: the actions of the selected line, from the session's permissions (R5) and the line's
// stage — Mark served (fired lines, §3.7), Remove (stage 1, §3.5), Void past stage 1 (04 §8, features/voids), Enter
// weight (§3.6), Send back (§3.8, E-7), Comp (§3.9; its waiting card is CompWaiting). Shared by the order view (27a1) and the table view's orders part (27a3). The sheet helper, the
// error toasts and the Enqueue answer handling live here too, so every line action shows them the same way.

/** One order as the line actions need it. */
export interface LineOrder {
  order_id: string;
  order_type: OrderType;
  /** what the sheets show in their code box ("57", "LEB 1234", "F4 + F5") */
  ident: string;
  billed: boolean;
  lines: SeatingLine[];
  /** dine-in: every command sends the shown seating (02a rule) */
  seating_id?: string;
  table_id?: string;
}

export interface LineActionsProps {
  line: SeatingLine;
  order: LineOrder;
  /** Mark served offers every servable line of the view (the table view: all its orders); default the order's */
  servedCandidates?: ServedCandidate[];
  /** RemoveItems on a dine-in order needs the lock (02a requireLock): the container says if this person may */
  canTakeOrder?: boolean;
  /** the view reads its orders again */
  onChanged(): void;
  /** E-7 "Send it as a new item" (dine-in; 27a3 binds 26d's startCompItCart); absent → not offered */
  onSendAsNew?: (line: SeatingLine) => void;
  /** ⚠️ 02b-TK L-CLIENT-2 item 4 (02b §8 OR-7): a takeaway / parking order's candidate orders for Mark served */
  unpaid?: MarkServedSheetProps['unpaid'];
}

// ------------------------------------------------------------------------------------------- shared helpers

const ORDER_ERRORS: Record<string, MessageKey> = {
  ITEM_WRONG_STAGE: 'line.err.stage',
  ORDER_BILLED: 'line.err.billed',
  LINE_ALREADY_SETTLED: 'line.err.settled',
  ORDER_NOT_IN_ENGINE: 'return.closed',
  ORDER_NOT_FOUND: 'line.err.gone',
  LINE_NOT_WEIGHED: 'line.err.not_weighed',
  // 02b-TK C2-4 (02b §6.2, 04 §6.1, 05 §3.10 / §6.9; audit #15): the rest of RemoveItems' and VoidItems' refusals
  VOID_PENDING: 'void.err.VOID_PENDING',
  COMP_PENDING: 'void.err.COMP_PENDING',
  LINE_IN_CLOSED_SPLIT: 'line.err.closed_split',
  VOID_NOT_ALLOWED: 'line.err.void_not_allowed',
};

/** The toast key of an 02b line command's error; table / permission codes as 02a's (§9). */
export function orderErrorKey(error: HubError): MessageKey {
  // ⚠️ 12r QA R-12 (12r v0.10 RC-8): a Came back is frozen only while its bag is not answered
  if (error.kind === 'api' && error.code === 'DELIVERY_BILL_FROZEN' && error.details['state'] === 'came_back') return 'errors.bag_not_checked';
  // ⚠️ 02b v1.0.71 LF-2 (QA P1-5)
  if (error.kind === 'api' && error.code === 'ITEM_WRONG_STAGE' && error.details['stage'] === 'weight_pending') return 'ph.weigh_first';
  if (error.kind === 'api' && Object.hasOwn(ORDER_ERRORS, error.code)) return ORDER_ERRORS[error.code]!;
  return tableErrorKey(error);
}

/** Toast the error; a hub answer means the view is stale → read again (TABLE_SEATING_CHANGED: + one table-map read). */
export function showOrderError(shell: Shell, error: HubError, onChanged: () => void): void {
  shell.toasts.show({ text: t(orderErrorKey(error)), tone: 'warn' });
  if (error.kind !== 'api') return;
  if (error.code === 'TABLE_SEATING_CHANGED') void shell.tables.tableMap();
  onChanged();
}

/** Q-3: what a queueable send answered (sent only after a 2xx; queued offline; needs_hub with no queue). */
export function showEnqueued(shell: Shell, result: EnqueueResult, sentKey: MessageKey, onChanged: () => void): boolean {
  switch (result.status) {
    case 'sent':
      // the caller's onDone reads the view again (one read per action)
      shell.toasts.show({ text: t(sentKey) });
      return true;
    case 'queued':
      shell.toasts.show(result.logged === true ? { text: t('queue.in_log'), tone: 'warn' } : { text: t('tables.toast.queued'), tone: 'info' });
      return true;
    case 'needs_hub':
      shell.toasts.show({ text: t('tables.toast.needs_hub'), tone: 'warn' });
      return false;
    case 'refused':
      showOrderError(shell, result.error, onChanged);
      return false;
  }
}

export function enqueueMeta(order: Pick<LineOrder, 'seating_id' | 'table_id'>, label: string): EnqueueMeta {
  return { label, ...(order.table_id === undefined ? {} : { table_id: order.table_id }), ...(order.seating_id === undefined ? {} : { seating_id: order.seating_id }) };
}

export interface SheetProps {
  title: string;
  sub?: string | undefined;
  /** the code box (token, plate, table) */
  ident?: string | undefined;
  wide?: boolean;
  onClose(): void;
  children: ReactNode;
  actions: ReactNode;
}

/** A dialog over the view (`.scrim > .dlg`); a bottom sheet on a phone or a portrait tablet. */
export function Sheet({ title, sub, ident, wide = false, onClose, children, actions }: SheetProps) {
  const shell = useShell();
  const id = useId();
  return (
    <PopupLayer>
      <div className={shell.phone || shell.portrait ? 'scrim scrim--sheet' : 'scrim'}>
        <div className={wide ? 'dlg dlg--w' : 'dlg'} role="dialog" aria-modal="true" aria-labelledby={id}>
          <div className="dlg__h">
            {ident !== undefined && (
              <span className={ident.includes('+') ? 'tcode j' : 'tcode'} dir="ltr">
                {ident}
              </span>
            )}
            <div className="dlg__t">
              <h2 id={id}>{title}</h2>
              {sub !== undefined && <div className="ac__who">{sub}</div>}
            </div>
            <button type="button" className="btn btn--icon dlg__x" aria-label={t('common.close')} onClick={onClose}>
              <Ico name="x" />
            </button>
          </div>
          {/* ⚠️ 02b v1.0.62 DN-B83 (QA25T class rule): the body scrolls between the header and the actions */}
          <div className="dlg__body">{children}</div>
          <div className="acts">{actions}</div>
        </div>
      </div>
    </PopupLayer>
  );
}

/** The servable lines of an order, ready ones pre-ticked (frame MarkServed). */
export function servedCandidatesOf(lines: readonly SeatingLine[]): ServedCandidate[] {
  return lines.filter(servable).map((line) => ({ line, stage: lineStage(line), ready: isReady(line) }));
}

// ---------------------------------------------------------------------------------------------- the actions

type Open = 'served' | 'take_back' | 'remove' | 'weight' | 'send_back' | 'comp' | 'void' | null;

/**
 * 04 §8 (R5): Void is offered to a void-item holder (any grant) on a live item or deal past stage 1 of an open order.
 * Not on an option child or deal part (a void cascades to them). An open comp request does not hide it: the sheet
 * shows `comp_pending` on the approval path (§3.2 rule 6 (c)); on the direct path the void closes the comp.
 */
export function voidOffered(shell: Shell, line: SeatingLine, order: Pick<LineOrder, 'billed'>): boolean {
  const grant = shell.permissions.resolution('void-item').grant;
  return line.live_units > 0 && !order.billed && (line.line_kind === 'item' || line.line_kind === 'deal') && (grant === 'allowed' || grant === 'requires_approval');
}

/** §3.9: a zone-served line is not comped while its zone undo is still open (COMP_NOT_ALLOWED). */
export function inZoneUndo(line: SeatingLine, zoneUndoMs: number | null, nowMs: number): boolean {
  if (!line.zone_served) return false;
  // the hub's check: now − added_at <= zone_undo_ms is still inside the window
  return zoneUndoMs === null || nowMs - line.added_at <= zoneUndoMs;
}

/** §3.9 Comp is offered: the grant (allowed or requires_approval), online, a free unit, no open request on the line. */
export function compOffered(shell: Shell, line: SeatingLine, order: Pick<LineOrder, 'billed'>): boolean {
  const grant = shell.permissions.resolution('apply-comp').grant;
  return (
    (grant === 'allowed' || grant === 'requires_approval') &&
    shell.online &&
    line.live_units - line.comped_units > 0 &&
    (line.line_kind === 'item' || line.line_kind === 'deal') &&
    line.return_of === null &&
    !isWeightPending(line) &&
    !order.billed &&
    pendingCompsOf(shell).forLine(line) === null &&
    !inZoneUndo(line, shell.config.config()?.zone_undo_ms ?? null, shell.clock.nowMs())
  );
}

/**
 * 24 T-1, T-2, T-7, T-8: Take back is offered on a dish that was given out (served, or handed over at the Pass), also on a
 * paid bill, to who may run the Pass or mark served. What depends on the day, the bill or a setting the sheet says.
 */
export function takeBackOffered(shell: Shell, line: SeatingLine, lines: readonly SeatingLine[]): boolean {
  return (
    (shell.permissions.allowed('run-pass') || shell.permissions.allowed('mark-served')) &&
    (isServed(line) || line.handed_over === true) &&
    line.live_units > 0 &&
    (line.line_kind === 'item' || line.line_kind === 'deal_part') &&
    !line.zone_served &&
    line.refunded !== true &&
    line.returned_units === 0 &&
    line.stage !== 'returned' &&
    !lines.some((l) => l.return_of === line.order_item_id && l.live_units > 0)
  );
}

export function LineActions({ line, order, servedCandidates, canTakeOrder, onChanged, onSendAsNew, unpaid }: LineActionsProps) {
  const shell = useShell();
  const comps = pendingCompsOf(shell);
  // an open request closing (answered, withdrawn) brings Comp back
  useSyncExternalStore(comps.subscribe, comps.version);
  const [open, setOpen] = useState<Open>(null);
  // 04 §8 / handoff decision 9: no line actions while a void request locks the line
  const locked = useLinePendingVoid(line.order_item_id) !== null;
  /** 04 §8: the line the Void sheet is for (this line, or one picked in the Remove sheet) */
  const [voidOf, setVoidOf] = useState<SeatingLine>(line);
  const may = (p: Parameters<Shell['permissions']['allowed']>[0]) => shell.permissions.allowed(p);
  const takeOrder = canTakeOrder ?? may('take-order');
  const live = line.live_units > 0;
  const stageOne = atStageOne(line, order.lines);
  // §3.6: only a requires_weighing item (01c V18); ⚠️ 02b v1.0.66 QA28-7: the one rule the counter's token uses too
  const weighable = lineWeighable(line, order, shell.config.snapshot());
  const voidResolution = shell.permissions.resolution('void-item').grant;
  const showVoid = !stageOne && voidOffered(shell, line, order);
  // §3.8 Return: a whole served line, not zone-served, not already remade (then the replacement has it)
  const replacement = order.lines.find((l) => l.return_of === line.order_item_id) ?? null;
  const returned = line.returned_units > 0 || line.stage === 'returned';
  // a Fix leaves a replacement line open until it is served (RETURN_ALREADY_OPEN): no second Send back meanwhile
  const openReturn = order.lines.some((l) => l.return_of === line.order_item_id && l.live_units > 0 && !isServed(l));
  const canReturn =
    may('mark-item-returned') && shell.online && live && isServed(line) && !line.zone_served && !returned && !openReturn && (line.line_kind === 'item' || line.line_kind === 'deal_part');
  // the replacement was removed or voided: the dish is ordered again as a new round (E-7, "Comp it?")
  const againAsNew = onSendAsNew !== undefined && may('take-order') && returned && replacement !== null && replacement.live_units === 0;
  const canComp = compOffered(shell, line, order);
  const close = () => setOpen(null);
  const done = () => {
    setOpen(null);
    onChanged();
  };

  if (locked && open === null) return null;
  return (
    <>
      {may('mark-served') && servable(line) && (
        <button type="button" className="btn btn--tone c-ok" onClick={() => setOpen('served')}>
          <Ico name="check" />
          {t('served.title')}
        </button>
      )}
      {takeBackOffered(shell, line, order.lines) && (
        <button type="button" className="btn" data-take-back="" disabled={!shell.online} onClick={() => setOpen('take_back')}>
          <Ico name="undo" />
          {t(shell.online ? 'tb.take_back' : 'tb.offline')}
        </button>
      )}
      {takeOrder && stageOne && line.line_kind !== 'option_child' && !order.billed && (
        <button type="button" className="btn" onClick={() => setOpen('remove')}>
          <Ico name="x" />
          {t('line.remove')}
        </button>
      )}
      {showVoid && (
        <MaskedAction permissions={shell.permissions} permission="void-item">
          <VoidButton
            approval={voidResolution === 'requires_approval'}
            onClick={() => {
              setVoidOf(line);
              setOpen('void');
            }}
          />
        </MaskedAction>
      )}
      {canReturn && (
        <button type="button" className="btn" onClick={() => setOpen('send_back')}>
          <Ico name="undo" />
          {t('line.send_back')}
        </button>
      )}
      {againAsNew && (
        <button type="button" className="btn" onClick={() => onSendAsNew(line)}>
          <Ico name="repeat" />
          {t('return.new_item')}
        </button>
      )}
      {canComp && (
        <MaskedAction permissions={shell.permissions} permission="apply-comp">
          <button type="button" className="btn" onClick={() => setOpen('comp')}>
            <Ico name="checkc" />
            {t('comp.do')}
          </button>
        </MaskedAction>
      )}
      {may('set-line-weight') && weighable && (
        <button type="button" className="btn" onClick={() => setOpen('weight')}>
          <Ico name="clock" />
          {t('line.weight')}
        </button>
      )}
      {open === 'served' && (
        <MarkServedSheet
          ident={order.ident}
          candidates={servedCandidates ?? servedCandidatesOf(order.lines)}
          meta={(label) => enqueueMeta(order, label)}
          onClose={close}
          onDone={done}
          onChanged={onChanged}
          unpaid={unpaid}
        />
      )}
      {open === 'take_back' && <TakeBackSheet order_id={order.order_id} from={line.order_item_id} ident={order.ident} onClose={close} onDone={done} />}
      {open === 'remove' && (
        <RemoveSheet
          order={order}
          from={line.order_item_id}
          onClose={close}
          onDone={done}
          onChanged={onChanged}
          onVoid={
            voidResolution === 'allowed' || voidResolution === 'requires_approval'
              ? (l) => {
                  setVoidOf(l);
                  setOpen('void');
                }
              : undefined
          }
        />
      )}
      {open === 'void' && <VoidSheet line={voidOf} order={order} onClose={close} onDone={done} onChanged={onChanged} onRemove={takeOrder ? () => setOpen('remove') : undefined} />}
      {open === 'send_back' && (
        <SendBackSheet line={line} order={order} {...(onSendAsNew === undefined ? {} : { onSendAsNew })} onClose={close} onDone={done} onChanged={onChanged} />
      )}
      {open === 'comp' && <CompSheet line={line} order={order} onClose={close} onDone={done} onChanged={onChanged} />}
      {open === 'weight' && <WeightSheet line={line} ident={order.ident} onClose={close} onDone={done} onChanged={onChanged} />}
    </>
  );
}
