import { UNDO_DONE_MS } from '@pos/domain';
import { useRef, useState } from 'react';
import type { HubResult } from '../../../api/hub-admin';
import { t } from '../../../i18n';
import { errorKey, fill } from '../../../i18n/en';
import { DoneEarlyText } from '../../kds/actions/DoneEarly';
import { doneNeedsStart, notStartedOf, type CompletionMode } from '../../kds/actions/actions';
import { NotStartedAsk } from '../../kds/actions/NotStartedAsk';
import { CardAsk } from '../../kds/card-layer';
import type { KdsApi } from '../../kds/contracts';
import { notOnPaper as onPaperRule } from '../../print/register';
import { timeText } from '../../alerts/labels';
import type { PointLine } from '../contracts';
import { PassConfirm } from './PassConfirm';
import { CONFIRM_MS, confirmShown, guardEnd, guarded, useRenderAt } from '../../kds/actions/tap-rule';
import { clockText, type CardMessage } from './ready';

// 03b v1.0.8 §3.2, §3.4 (Q-45; P3; frames 03b-C10–C13 / B13 in PassCards, Pass): Start / Done / Undo for a line of a
// screenless station (`stations[].screenless`; the caller shows this only for those — before HK2 never), on the staff
// session (`run-pass`, the KDS command shapes). Waiting → Start + Done; cooking → Done; done → Undo m:ss for
// UNDO_DONE_MS after this tablet's own Done (hub clock), then nothing.
// Refusals (brief B13 / §3.2): Start on an unfired line → 409 ITEM_WRONG_STAGE { stage: 'added' } → "Not due yet"
// (the Pass cannot tell fired from not, brief Q-12); Done before Start → "Tap Start first"; 422
// ITEM_DONE_CONFIRM_REQUIRED → "Done already? Tap again · m:ss / m:ss" ~~INSIDE the Done button~~ (⚠️ 03b v1.0.26 KQ2-3, QA2
// D2-28: was a new card block under the card) ⚠️ v1.0.42 KQ24-2: over the Done box in the page layer (CardAsk), the
// next Done sends `confirm: true`;
// ITEM_WRONG_STAGE cooking / done (another device was first, #72) → nothing; Undo after the window → "Too late to
// undo". One tap at a time per line (ref guard); the KdsApi re-sends a lost reply with the same command_id.
// 03b v1.0.11 §3.4 (STAB-5, owner Q1 = b): a grouped row (`parts`, a split line's parts in one stage) acts on all its
// parts, one command per part. ⚠️ v1.0.12 (STAB-5 Q5): Done sends the part that started last first (`started_at`, an
// unknown start last); `422 ITEM_DONE_CONFIRM_REQUIRED` stops the row, asks once, and the next Done
// sends every part with `confirm: true`. Undo shows while a part is inside this tablet's own Undo window and undoes
// those parts. The row shows the first refusal.

export interface ScreenlessActionsProps {
  line: PointLine;
  /** v1.0.11 (STAB-5): the lines a grouped row stands for; default the line alone */
  parts?: readonly PointLine[];
  api: KdsApi;
  up: boolean;
  nowMs: number;
  /** hub clock now, at the reply */
  clock: () => number;
  /** order_item_id → hub ms of this tablet's own Done (shared by the screen) */
  doneAt: Map<string, number>;
  /** the card's line; null clears it */
  onMessage(message: CardMessage | null): void;
  /** ⚠️ 03b v1.0.32 KQ17-2: the line's ticket is not on paper at a printing station (default: 03c's printed set) */
  notOnPaper?: (line: PointLine) => boolean;
  /** ⚠️ 03b v1.0.33 KQ18-4: the branch's UTC offset, for "Due 1:38" */
  utcOffsetMs?: number;
  /** ⚠️ 03b v1.0.43 KQ25-7: the line's station completion mode (null = not known), for doneNeedsStart */
  mode?: CompletionMode;
  /** ⚠️ 03b v1.0.45 KR3-1: the pills the row shows (marks.ts rowView decides): start = Start + Done; absent = by the stage */
  show?: 'start' | 'done' | 'undo' | null;
  /**
   * ⚠️ 03b v1.0.46 KR3-18: the line is not fired and its fire time has come (marks.ts dishLate `due_now`): its Start is one
   * tap — the early Start at once, no "Due … · Start now?" (that ask stays for a line not due yet)
   */
  dueNow?: boolean;
  /** ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 17): a counter line's Done pill reads "Ready" (marks.ts rowEnd `ready`) */
  ready?: boolean;
}

/**
 * ⚠️ 03b v1.0.33 KQ18-4 (QA18-4, lead 10 Dec): a line not fired yet (the hub's point view says `fired_at: null`; absent =
 * an older hub, unknown). Its Done never asks "Not printed yet · Mark done anyway?" (nothing is on paper because nothing
 * fired); its Start / Done refusal `{ fired: false, due_at }` becomes "Due 1:38 · Start now?" (confirm) — never an
 * action offered and then refused.
 */
const unfired = (l: PointLine): boolean => l.stage === 'added' && l.fired_at === null;

/** the hub's "not fired yet" refusal of a Start / Done (03b v1.0.33 KQ18-4): its planned fire, or null */
function notFired(answer: Refused): { due_at: number | null } | null {
  if (answer.error.kind !== 'api' || answer.error.code !== 'ITEM_WRONG_STAGE') return null;
  const d = answer.error.details;
  if (d['stage'] !== 'added' || d['fired'] !== false) return null;
  return { due_at: typeof d['due_at'] === 'number' ? d['due_at'] : null };
}

type Refused = Exclude<HubResult<unknown>, { ok: true }>;

function refusal(answer: Refused, action: 'start' | 'done' | 'undo'): CardMessage | null {
  if (answer.error.kind !== 'api') return { text: t('answer.error.offline'), tone: 'danger' };
  const { code, details } = answer.error;
  if (code === 'ITEM_WRONG_STAGE') {
    // a Done refused as not started opens "Not started yet" (KQ25-7, before this); a Start, "Not due yet"
    if (details['stage'] === 'added') return action === 'start' ? { text: t('pass.not_due'), tone: 'warn' } : null;
    if (details['stage'] === 'cooking' || details['stage'] === 'done') return null;
    if (details['stage'] === 'out_of_engine') return { text: t('pass.gone'), tone: 'danger' };
  }
  if (code === 'ITEM_UNDO_WINDOW_CLOSED') return { text: t('pass.undo_closed'), tone: 'danger' };
  if (code === 'PERMISSION_DENIED') return { text: t('pass.read_only'), tone: 'danger' };
  return { text: t(errorKey(code)), tone: 'danger' };
}

const ICON = {
  start: 'M12 21c-4 0-6.5-2.6-6.5-6.2 0-3.6 2.8-5.6 4-8.8 2.2 1.4 2.8 3.6 2.6 5.4 1.2-.4 2-1.6 2.2-3 2 1.8 2.2 4.2 2.2 6.4C16.5 18.4 15 21 12 21z',
  done: 'M5 12.5l4.5 4.5L19 7.5',
  undo: 'M9 14L4 9l5-5',
};

export function ScreenlessActions({ line, parts = [line], api, up, nowMs, clock, doneAt, onMessage, notOnPaper = onPaperRule, utcOffsetMs = 0, mode = null, show, dueNow = false, ready = false }: ScreenlessActionsProps) {
  const busy = useRef(false);
  const doneBtn = useRef<HTMLButtonElement>(null);
  // ⚠️ 03b v1.0.32 KQ17-2 (QA17-3, lead ruling 9 Dec): Done on a line whose ticket is not on paper at a printing station
  // (Tandoor, BBQ, Handi) asks "Not printed yet" first, Cancel the default — a plain mistake never kills the ticket
  const [printAsk, setPrintAsk] = useState(false);
  // ⚠️ 03b v1.0.26 KQ2-3: the confirm's times, shown in the Done button itself; null = no confirm asked
  // ⚠️ 03b v1.0.42 KQ24-7 (QA24-7): `at` = when it appeared; it shows (and is a confirm) for CONFIRM_MS only — the one rule
  const [asked, setConfirm] = useState<{ elapsed_ms: number; cook_ms: number; at: number } | null>(null);
  const confirm = asked !== null && confirmShown(asked.at, clock()) ? asked : null;
  useRenderAt(asked === null ? null : asked.at + CONFIRM_MS, clock);
  // ⚠️ 03b v1.0.33 KQ18-4: "Due 1:38 · Start now?" open (its planned fire), null = closed
  const [dueAsk, setDueAsk] = useState<{ due_at: number | null } | null>(null);
  // ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): Done on a line not started — "Not started yet · Start and mark done / Cancel"
  // (`fired`: false = not fired yet, its Start is the early Start); null = closed
  const [notStarted, setNotStarted] = useState<{ fired: boolean } | null>(null);
  const ids = parts.map((p) => p.order_item_id);
  /** the parts this tablet marked Done whose Undo window is still open */
  const undoable = ids.filter((id) => {
    const at = doneAt.get(id);
    return at !== undefined && nowMs - at <= UNDO_DONE_MS;
  });

  // ⚠️ 03b v1.0.34 KQ19-10 (QA19-10): Undo appears where Done was; a tap on it within UNDO_GUARD_MS (tap-rule.ts, ⚠️ v1.0.42 KQ24-7) of its appearing
  // is the second tap of a double tap on Done — ignored, so a double tap never undoes Done
  // ⚠️ 03b v1.0.42 KQ24-7 (QA24-7): for UNDO_GUARD_MS (2.5 s, the one rule), drawn disabled for exactly that long
  const undoSince = useRef<number | null>(null);
  const undoShown = !line.handed_over && line.stage !== 'added' && line.stage !== 'cooking' && undoable.length > 0;
  if (!undoShown) undoSince.current = null;
  else if (undoSince.current === null) undoSince.current = clock();
  const undoGuarded = guarded(undoSince.current, clock());
  useRenderAt(guardEnd(undoSince.current, clock()), clock);

  const send = (action: 'start' | 'done' | 'undo', id: string, early = false, sure = false) =>
    action === 'start' ? api.startItem(early ? { order_item_id: id, early: true } : { order_item_id: id }) : action === 'done' ? api.doneItem({ order_item_id: id, ...(confirm !== null || sure ? { confirm: true } : {}) }) : api.undoDone({ order_item_id: id });

  /**
   * ⚠️ KQ25-7: "Start and mark done" — each part not started is started (the early Start when not fired), then every
   * part is marked done with the confirm (the cook says it is done). One row of the card's message on the first refusal.
   */
  const startAndDone = async (fired: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      let message: CardMessage | null = null;
      for (const p of parts) {
        if (p.stage !== 'added') continue;
        let st = await send('start', p.order_item_id, !fired || unfired(p));
        // the hub says not fired yet (this screen's view was behind): the early Start, as the cook asked to start it now
        if (!st.ok && notFired(st) !== null) st = await send('start', p.order_item_id, true);
        const elsewhere = !st.ok && st.error.kind === 'api' && st.error.code === 'ITEM_WRONG_STAGE' && st.error.details['stage'] !== 'added';
        if (!st.ok && !elsewhere) {
          message ??= refusal(st, 'start');
        }
      }
      for (const p of parts) {
        const r = await send('done', p.order_item_id, false, true);
        if (r.ok) doneAt.set(p.order_item_id, clock());
        else message ??= refusal(r, 'done');
      }
      setConfirm(null);
      onMessage(message);
    } finally {
      busy.current = false;
    }
  };

  const run = async (action: 'start' | 'done' | 'undo', anyway = false, early = false) => {
    if (busy.current) return;
    // what the Undo showed when tapped (disabled while guarded) is what the tap does
    if (action === 'undo' && undoGuarded) return;
    // ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): Done on a line that needs a Start (doneNeedsStart, the hub's rule) asks "Not started
    // yet · Start and mark done / Cancel" at once — before the print guard (its Start prints its ticket)
    if (action === 'done' && confirm === null && parts.some((p) => doneNeedsStart(p, mode))) {
      setNotStarted({ fired: true });
      onMessage(null);
      return;
    }
    // ⚠️ 03b v1.0.33 KQ18-4: the print guard only on a line that fired (an unfired one is asked "Start now?" instead)
    if (action === 'done' && !anyway && confirm === null && parts.some((p) => notOnPaper(p) && !unfired(p))) {
      setPrintAsk(true);
      return;
    }
    busy.current = true;
    try {
      // ⚠️ 03b v1.0.12 §3.4 (STAB-5 Q5): Done by started_at, latest first (unknown last, then the later part first)
      const byStart = parts
        .map((p, i) => ({ id: p.order_item_id, at: p.started_at ?? Number.NEGATIVE_INFINITY, i }))
        .sort((a, b) => b.at - a.at || b.i - a.i)
        .map((p) => p.id);
      // ⚠️ KQ18-4: Start now? fires and starts the parts not fired yet (a fired one is a plain Start)
      const targets = action === 'done' ? byStart : action === 'undo' ? undoable : ids;
      let message: CardMessage | null = null;
      let failed = false;
      for (const id of targets) {
        const answer = await send(action, id, early);
        if (answer.ok) {
          if (action === 'done') doneAt.set(id, clock());
          if (action === 'undo') doneAt.delete(id);
          continue;
        }
        if (action === 'done' && answer.error.kind === 'api' && answer.error.code === 'ITEM_DONE_CONFIRM_REQUIRED') {
          const e = answer.error.details['elapsed_ms'];
          const c = answer.error.details['cook_ms'];
          setConfirm({ elapsed_ms: typeof e === 'number' ? e : 0, cook_ms: typeof c === 'number' ? c : 0, at: clock() });
          onMessage(null);
          return;
        }
        failed = true;
        // ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): Done on a line not started (fired or not) → "Not started yet · Start and mark
        // done / Cancel" (notStartedOf, the one rule) — never "Start now?" from a Done tap, never a silent no-op
        const ns = action === 'done' && answer.error.kind === 'api' ? notStartedOf(answer.error) : null;
        if (ns !== null) {
          setNotStarted({ fired: ns.fired });
          onMessage(null);
          return;
        }
        // ⚠️ 03b v1.0.33 KQ18-4: a Start not fired yet → "Due 1:38 · Start now?" (no "Not due yet")
        const due = action !== 'start' || early ? null : notFired(answer);
        if (due !== null) {
          setDueAsk(due);
          onMessage(null);
          return;
        }
        message ??= refusal(answer, action);
      }
      // a lost reply keeps the confirm, so the retap re-sends the same command (same id)
      if (action === 'done' && !failed) setConfirm(null);
      onMessage(message);
    } finally {
      busy.current = false;
    }
  };

  // ⚠️ 03b v1.0.45 KR3-1 (design `Final`): ONE pill at the row's end, 38 px tall, icon + word — Start (flame), Done (tick),
  // or Undo m:ss (dashed, the same place); the word is also its accessible name
  const btn = (action: 'start' | 'done' | 'undo', label: string, shown?: string) => (
    <button
      key={action}
      ref={action === 'done' ? doneBtn : undefined}
      type="button"
      className={`btn pl__pill btn--${action}${action === 'undo' && undoGuarded ? ' btn--guard' : ''}`}
      disabled={!up || (action === 'undo' && undoGuarded)}
      aria-label={label}
      onClick={() => void (action === 'start' && dueNow ? run('start', false, true) : run(action))}
    >
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICON[action]} />
        {action === 'undo' && <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />}
      </svg>
      <span aria-hidden="true">
        {action === 'undo' ? t('pass.r3.undo') : label}
        {shown !== undefined && (
          <>
            {' '}
            <span className="num">{shown}</span>
          </>
        )}
      </span>
    </button>
  );

  const ask = printAsk && (
    <PassConfirm
      title={t('pass.unprinted.title')}
      body={t('pass.unprinted.body_done')}
      confirmLabel={t('pass.unprinted.done')}
      tone="plain"
      onCancel={() => setPrintAsk(false)}
      onConfirm={() => {
        setPrintAsk(false);
        void run('done', true);
      }}
    />
  );
  const startAsk = dueAsk !== null && (
    <PassConfirm
      title={dueAsk.due_at === null ? t('pass.due_start.title_now') : fill(t('pass.due_start.title'), { time: timeText(dueAsk.due_at, utcOffsetMs) })}
      body={t('pass.due_start.body')}
      confirmLabel={t('pass.due_start.ok')}
      onCancel={() => setDueAsk(null)}
      onConfirm={() => {
        setDueAsk(null);
        void run('start', false, true);
      }}
    />
  );
  const notStartedAsk = notStarted !== null && (
    <NotStartedAsk
      onCancel={() => setNotStarted(null)}
      onConfirm={() => {
        const f = notStarted.fired;
        setNotStarted(null);
        void startAndDone(f);
      }}
    />
  );
  // ⚠️ 03b v1.0.42 KQ24-2 (QA24-2): "Done already? Tap again · m:ss / m:ss" over the Done box in the page layer (it
  // was text inside the 44 px button, cut by the card); its tap is the confirm, the same as Done's
  const doneAsk = confirm !== null && (
    <CardAsk anchor={doneBtn} order={line.order_id} className="btn pl__ask btn--done btn--confirm" label={t('kds.done')} onTap={() => void run('done')}>
      <DoneEarlyText elapsed_ms={confirm.elapsed_ms} cook_ms={confirm.cook_ms} />
    </CardAsk>
  );
  if (line.handed_over) return null;
  // ⚠️ KR3-1: the pill rowView decided (absent: by the stage — a waiting line Start, a cooking one Done, a done one Undo)
  const which = show !== undefined ? show : line.stage === 'added' ? 'start' : line.stage === 'cooking' ? 'done' : 'undo';
  // ⚠️ 03b v1.0.46 KR3-22 (the design, Final / Taps3: one pill at a time): a waiting line shows Start only, on every
  // station (owner ruling 14 Dec 2026, STAB-3 kept); once it cooks, the flame and Done in Start's place. KQ25-7's "Not
  // started yet" stays for a Done the hub answers "not started" (this screen's view was behind)
  if (which === 'start')
    return (
      <>
        {/* ⚠️ 03b v1.0.46 KR3-19 (QA BUG-17, kept from the takeover panel): a single-tap station never shows a Start the
            hub refuses — its waiting row offers Done only */}
        <span className="pl__ia">{mode === 'single_tap' ? btn('done', t('pass.r3.done')) : btn('start', t('pass.r3.start'))}</span>
        {ask}
        {startAsk}
        {notStartedAsk}
        {doneAsk}
      </>
    );
  if (which === 'done')
    return (
      <>
        <span className="pl__ia">{btn('done', ready === true ? t('pass.ready') : t('pass.r3.done'))}</span>
        {ask}
        {notStartedAsk}
        {doneAsk}
      </>
    );
  if (which === null || undoable.length === 0) return null;
  const latest = Math.max(...undoable.map((id) => doneAt.get(id) ?? 0));
  const left = clockText(UNDO_DONE_MS - (nowMs - latest));
  return <span className="pl__ia">{btn('undo', fill(t('kds.undo'), { time: left }), left)}</span>;
}
