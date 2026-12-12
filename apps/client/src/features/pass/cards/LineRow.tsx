import { Fragment, type ReactNode } from 'react';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { lineTags } from '../../kds/slots';
import { priorityText } from '../../kds/station/parts';
import type { PointLine } from '../contracts';
import { qtyText } from '../../kds/station/qty';

// 03b v1.0.8 §3.4 (P2; frame 03b-C11 in PassCards / Pass): one Pass line — units x item, the slot tags (03c `printed`)
// and the stage chip (waiting / cooking / done / handed over: icon + word + colour), the options and kitchen note
// under it, then the line's own actions (P3: Start / Done on a screenless station). A handed-over line is muted.

const ICON: Record<'waiting' | 'cooking' | 'done' | 'handed_over', ReactNode> = {
  waiting: (
    <>
      <path d="M7 3.5h10" />
      <path d="M7 20.5h10" />
      <path d="M8 3.5c0 5 8 5 8 8.5s-8 3.5-8 8.5" />
      <path d="M16 3.5c0 5-8 5-8 8.5s8 3.5 8 8.5" />
    </>
  ),
  cooking: <path d="M12 21c-4 0-6.5-2.6-6.5-6.2 0-3.6 2.8-5.6 4-8.8 2.2 1.4 2.8 3.6 2.6 5.4 1.2-.4 2-1.6 2.2-3 2 1.8 2.2 4.2 2.2 6.4C16.5 18.4 15 21 12 21z" />,
  done: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  handed_over: (
    <>
      <circle cx="8" cy="8" r="3.5" />
      <path d="M2.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M15 12h6" />
      <path d="M18.5 9l3 3-3 3" />
    </>
  ),
};
const TONE = { waiting: 'c-mute', cooking: 'c-warn', done: 'c-ok', handed_over: 'c-info' } as const;

export function stageOf(line: PointLine): keyof typeof TONE {
  if (line.handed_over) return 'handed_over';
  return line.stage === 'added' ? 'waiting' : line.stage;
}

function tagChip(tag: { key: string; label: string }) {
  return (
    <span key={tag.key} className={tag.key === 'not_printed' ? 'ptag ptag--warn' : 'ptag'} data-tag={tag.key} title={tag.label}>
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 9V3.5h10V9" />
        <rect x="3.5" y="9" width="17" height="8" rx="2" />
        <path d="M7 14.5h10V21H7z" />
      </svg>
      {tag.label}
    </span>
  );
}

export function LineRow({ line, actions, round, of }: { line: PointLine; actions?: ReactNode; round?: string; of?: { done: number; all: number } }) {
  const stage = stageOf(line);
  const tags = lineTags(line);
  // ⚠️ 03b v1.0.26 KQ2-6 (QA2 D2-26): the note is an isolated run (<bdi>) with the quotes outside
  const extra: ReactNode[] = [...line.options, ...(line.kitchen_note === null ? [] : [<Fragment key="note">“<bdi>{line.kitchen_note}</bdi>”</Fragment>])];
  return (
    <div className={[line.handed_over ? 'pl ho' : 'pl', actions !== undefined ? 'pl--acts' : null].filter((c) => c !== null).join(' ')} data-id={line.order_item_id}>
      <span className="pl__t">
        <span className="q">{qtyText(line.units)}</span>
        {line.item_name}
      </span>
      {/* ⚠️ 03b v1.0.40 KQ23-15 (QA21-15): the line's Start / Done / Undo in ONE fixed box beside the name (its ask is an
          overlay), and the chips on their own non-wrapping row under it — a line's height never changes with its stage */}
      {actions !== undefined && <span className="pl__acts">{actions}</span>}
      {/* ⚠️ 03b v1.0.42 KQ24-8 (QA24-8): the chips never shrink into each other — a warning print tag first (whole), then
          the stage chip, the other print tags, the round, priority and "n of m done"; each keeps its whole text (also in
          its title), the row cuts at its end */}
      <span className="row">
        {tags.filter((tag) => tag.key === 'not_printed').map(tagChip)}
        <span className={`stg ${TONE[stage]}`} title={t(`pass.stage.${stage}`)}>
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            {ICON[stage]}
          </svg>
          {t(`pass.stage.${stage}`)}
        </span>
        {tags.filter((tag) => tag.key !== 'not_printed').map(tagChip)}
        {/* ⚠️ 03b v1.0.13 §3.4 (STAB-6, STAB-7): the round tag and the "Priority · n min late" chip */}
        {round !== undefined && (
          <span className="kround" data-round title={round}>
            {round}
          </span>
        )}
        {line.priority != null && (
          <span className="kmk c-warn kmk--prio" title={priorityText(line.priority)}>
            {priorityText(line.priority)}
          </span>
        )}
        {/* ⚠️ 03b v1.0.23 KQ1-1 (D1-1): a split line part done reads "3 of 4 done" */}
        {of !== undefined && (
          <span className="kround" data-of title={fill(t('pass.of_done'), { done: String(of.done), all: String(of.all) })}>
            {fill(t('pass.of_done'), { done: String(of.done), all: String(of.all) })}
          </span>
        )}
      </span>
      {extra.length > 0 && (
        <span className="pl__o">
          {extra.map((x, i) => (
            <Fragment key={i}>
              {i > 0 && ' · '}
              {x}
            </Fragment>
          ))}
        </span>
      )}
      {/* ⚠️ 03b v1.0.16 §3.10, §6.15 (R3-M-1), D7: a line a Pass archive moved here, with the old point's name, on its own
          full-width line under the item (the status row keeps its width) */}
      {line.moved_from !== undefined && (
        <span className="pl__o">
          <span className="kround" data-moved>
            {fill(t('pass.moved_from'), { point: line.moved_from })}
          </span>
        </span>
      )}
    </div>
  );
}
