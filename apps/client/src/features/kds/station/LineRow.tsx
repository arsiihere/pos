import { isAllergyNote } from '@pos/domain';
import { useState, type ReactNode } from 'react';
import { AllergyNote } from '../../../components/AllergyNote';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { timeText } from '../../alerts/labels';
import { lineActions, lineTags, runSlotAction } from '../slots';
import type { KdsRow } from '../store';
import { Identifier } from './Identifier';
import { LineTimer, timerOf, type LateRule } from './LineTimer';
import { isReturn, MarkTag, ON_TOP, returnWhy } from './MarkTag';
import { Placeholder } from './Placeholder';
import { lineQty } from './qty';

// 03b v1.0.8 §3.3, #70, #71, Q-50 (K2; frames 03b-C01–C05, 03b-B04): one Now card = one line, never merged.
// Content: identifier, mark tag (+ the return reason), the slot tags (03c `printed`), "Ready-made" for a from-stock
// line, the timer ring, units x item, "for …" / "(deal)", options, kitchen note, order note, then the actions: the
// stage buttons the caller passes (K3) and the slot line actions with surface 'kds' (03c Reprint, only when the
// station has a printer — the slot decides). A Done row whose Done was undone at an auto_done station carries the
// "Tap Done" cue band (B2-3). While the socket is down every button is disabled (#72).

export interface LineRowProps {
  row: KdsRow;
  nowMs: number;
  utcOffsetMs: number;
  up: boolean;
  compact: boolean;
  stationId: string;
  hasPrinter: boolean;
  /** the stage actions (Start / Done / Undo, K3); rendered before the slot actions */
  actions?: ReactNode;
  /** an inline line under the card (K3 row errors) */
  message?: ReactNode;
  /** K3: changed by a batch tap (`s-hl`) */
  highlight?: boolean;
  /** ⚠️ 03b v1.0.13 §3.3 (STAB-6): the row's station-wide round tag ("this round", "next round", "round n") */
  round?: string;
  /** ⚠️ 03b v1.0.55 KR4-3: how this branch and station count "late" */
  rule?: LateRule;
  /** ⚠️ 03b v1.0.55 KR4-9: the texts of the branch's allergy chips */
  allergyChips?: readonly string[];
}

const TICK_ICON = 'M7 9V3.5h10V9';

export function LineRow({ row, nowMs, utcOffsetMs, up, compact, stationId, hasPrinter, actions, message, highlight, round, rule, allergyChips }: LineRowProps) {
  // ⚠️ 03b v1.0.34 KQ19-23 (QA19-23): the note keeps the row's print tags at the tap and shows only while they are the
  // same — the reprinted ticket's ack ("Printed", or one more print of a printed line) clears it
  const [toast, setToast] = useState<{ text: string; tone: 'mute' | 'danger'; tags: string } | null>(null);
  const d = row.detail;
  if (d === null) return <Placeholder off={!up} compact={compact} />;

  const timer = timerOf(row, d, nowMs, rule);
  const ret = isReturn(row.mark, d);
  const mark = ret ? 'return' : row.mark;
  const classes = ['kl'];
  if (row.stage === 'done') classes.push('s-done');
  else if (timer.kind === 'late') classes.push('s-late');
  else if (timer.kind === 'press') classes.push('s-press');
  else if (row.stage === 'cooking') classes.push('s-cook');
  if (mark !== null && (ON_TOP.has(mark) || mark === 'moved')) classes.push('s-mark');
  const cue = row.done_undone && row.stage !== 'done';
  if (cue) classes.push('s-cue');
  if (!up) classes.push('s-off');
  if (compact) classes.push('kl--c');
  if (highlight === true) classes.push('s-hl');

  const tags = lineTags(d);
  const tagSig = tags.map((tag) => `${tag.key}:${tag.ack ?? ''}`).join();
  const slotActions = lineActions(d, { station_id: stationId, has_printer: hasPrinter, surface: 'kds' });
  const why = ret ? returnWhy(d) : null;
  const sub = d.for_parent !== null ? fill(t('kds.for_parent'), { item: d.for_parent }) : d.deal_name !== null ? fill(t('kds.deal'), { deal: d.deal_name }) : null;

  const hasActs = actions !== undefined || slotActions.length > 0;
  const notes = (
    <>
      {cue && (
        <div className="kl__band c-warn" role="status">
          {t('kds.tap_done')}
        </div>
      )}
      {message}
      {toast !== null && toast.tags === tagSig && <div className={`kl__msg c-${toast.tone}`}>{toast.text}</div>}
      {timer.kind === 'late' && timer.why === 'not_served' && <div className="kl__band c-danger">{t('pass.r4.not_served')}</div>}
      {/* ⚠️ 03b v1.0.55 KR4-4: under the Start, in the reserved strip, so nothing moves; a refusal or a note comes first */}
      {(timer.kind === 'press' || (timer.kind === 'late' && timer.why === 'press_start')) && (
        <div className="kl__band kl__band--press c-warn" role="status">
          {t('pass.r4.press_start')}
        </div>
      )}
    </>
  );
  return (
    <article className={classes.join(' ')} data-id={row.order_item_id}>
      {/* ⚠️ 03b v1.0.40 KQ23-15 (QA21-15): the card has the screen's one height; its content scrolls inside this body and
          the actions and the reserved hint strip stay at its foot (a tag, a chip or a note never moves Start / Done) */}
      <div className="kl__body">
        <div className="kl__top">
          <div className="kl__id">
            <Identifier id={d.identifier} />
            <div className="kl__tags">
              {d.qr === true && <span className="rmd" data-qr="">QR</span>}
              {mark !== null && <MarkTag mark={mark} {...(mark === 'moved' && row.fired_at !== null ? { extra: fill(t('kds.mark.moved_time'), { time: timeText(row.fired_at, utcOffsetMs) }) } : {})} />}
              {/* ⚠️ 03b v1.0.13 §3.3 (STAB-7): the amber chip beside the mark tag; the row keeps its place;
                  v1.0.55 KR4-2: the word alone — a prediction is not minutes late */}
              {row.priority != null && <span className="kmk c-warn kmk--prio">{t('kds.priority_short')}</span>}
              {round !== undefined && (
                <span className="kround" data-round>
                  {round}
                </span>
              )}
              {tags.map((tag) => (
                <span key={tag.key} className={tag.key === "not_printed" ? "ptag ptag--warn" : "ptag"} data-tag={tag.key}>
                  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                    <path d={TICK_ICON} />
                    <rect x="3.5" y="9" width="17" height="8" rx="2" />
                    <path d="M7 14.5h10V21H7z" />
                  </svg>
                  {tag.label}
                </span>
              ))}
              {d.from_stock && <span className="rmd">{t('kds.ready_made')}</span>}
            </div>
            {why !== null && <span className="kl__why">{why}</span>}
          </div>
          <LineTimer st={timer} compact={compact} />
        </div>
        <div className="kl__it">
          <span className="q">{lineQty(d) /* ⚠️ 05 v1.0.94 D7G-1 */}</span>
          <bdi>{d.item_name}</bdi>
        </div>
        {/* ⚠️ 03b v1.0.55 KR4-13: part cooking, part waiting for its place */}
        {row.split !== undefined && (
          <div className="kl__sub" data-split="">
            {fill(t('pass.r4.split'), { cooking: String(row.split.cooking), waiting: String(row.split.waiting) })}
          </div>
        )}
        {sub !== null && <div className="kl__sub">{sub}</div>}
        {/* ⚠️ 03b v1.0.23 KQ1-4 (D1-9): a weighed line waits for its weight before cooking */}
        {d.weight_pending === true && d.wanted_g !== undefined && <div className="kl__sub">{fill(t('kds.about'), { w: `${d.wanted_g / 1000} ${t('quantity.kg')}` })}</div>}
        {d.weight_pending === true && (
          <div className="kl__sub kl__weigh" role="status">
            {t('kds.weigh_first')}
          </div>
        )}
        {d.options.length > 0 && (
          <ul className="kl__opts">
            {d.options.map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        )}
        {/* ⚠️ 03b v1.0.55 KR4-9: an allergy is the one allergy note of every screen; any other note as before */}
        {d.kitchen_note !== null && isAllergyNote(d.kitchen_note, allergyChips) && <AllergyNote note={d.kitchen_note} />}
        {d.kitchen_note !== null && !isAllergyNote(d.kitchen_note, allergyChips) && (
          <div className="kl__note">
            {/* ⚠️ 03b v1.0.26 KQ2-6 (QA2 D2-26): the note as an isolated run, the quotes outside */}
            <span>
              “<bdi>{d.kitchen_note}</bdi>”
            </span>
          </div>
        )}
        {d.order_note !== null && isAllergyNote(d.order_note, allergyChips) && <AllergyNote note={fill(t('kds.order_note'), { note: d.order_note })} />}
        {d.order_note !== null && !isAllergyNote(d.order_note, allergyChips) && (
          <div className="kl__on">
            <span>{fill(t('kds.order_note'), { note: d.order_note })}</span>
          </div>
        )}
        {!hasActs && notes}
      </div>
      {hasActs && (
        <div className="kl__acts">
          {actions}
          {slotActions.map((a) => (
            <button
              key={a.key}
              type="button"
              className="btn"
              disabled={!up}
              onClick={() => {
                const at = tagSig;
                runSlotAction(a).then(
                  (r) => setToast(r.toast === undefined ? null : { text: r.toast, tone: 'mute', tags: at }),
                  () => setToast({ text: t('errors.UNKNOWN'), tone: 'danger', tags: at }),
                );
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {/* ⚠️ 03b v1.0.35 KQ21-15 (QA21-15): the hint ("Tap Done when ready"), a refusal and the reprint note in one reserved
          slot UNDER the buttons — a line that appears never pushes Done down (it moved ~25 px under the finger) */}
      {hasActs && <div className="kl__slot">{notes}</div>}
    </article>
  );
}
