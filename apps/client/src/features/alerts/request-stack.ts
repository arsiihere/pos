import { MANAGER_REQUEST_KINDS } from './labels';
import type { AlertRow } from './store';

/**
 * ⚠️ 01d v1.3.38 QA25-3: the requests this device keeps a card for — every OPEN manager request (`MANAGER_REQUEST_KINDS`,
 * the domain's one list: a notice that carries answers, Running late, is not one) the signed-in person can act on
 * here (`canAct`: the shell's one answer rule, `answerableRow` — the row carries their answers, or the hub's
 * requests-to-answer row says `can_answer`), newest first. Read from the rows the device holds, never from the banner
 * list (which hides an action card after 6 s): a request keeps its place in the stack until it is answered, withdrawn
 * or closed. The Banner draws them as ONE stack card — the newest on top, "+{n} waiting" — so a newer request never
 * replaces an older one and answering the top shows the next.
 */
export function requestStack(rows: readonly AlertRow[], canAct: (row: AlertRow) => boolean): AlertRow[] {
  return rows
    .filter((r) => r.state === 'open' && MANAGER_REQUEST_KINDS.has(r.kind) && canAct(r))
    .sort((a, b) => b.raised_at - a.raised_at || (a.alert_id < b.alert_id ? 1 : a.alert_id > b.alert_id ? -1 : 0));
}
