import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { BillRoute, StationOutput } from './api';
import { OPTION_KEY, optionOf } from './output-modes';

// 03c v1.0.37 PQ28-1 (QA28 #78): a printer card's "Used by" names everything that prints on it — the stations whose
// output uses it (with their mode) and the bill routes that name it. The card shows this list and nothing else; the
// archive refusal (CONFIG_IN_USE) already counted both.

function inSentence(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * The "Used by" entries of one printer, stations first (in config order), then bill routes; [] → "Used by nothing".
 * `routeName(id)` names a `scope:ref` bill route (a device by its name, a zone or floor by its label).
 */
export function printerUsers(
  printerId: string,
  outputs: readonly StationOutput[],
  billRoutes: readonly BillRoute[],
  routeName: (id: string) => string,
): string[] {
  const stations = outputs
    .filter((o) => !o.archived && o.printer_id === printerId)
    .map((o) => `${o.name ?? o.station_id} (${inSentence(t(OPTION_KEY[optionOf(o)]))})`);
  const routes = billRoutes
    .filter((r) => r.printer_id === printerId)
    .map((r) => {
      if (r.scope === 'report') return t('printers.used_reports');
      if (r.scope === 'default') return t('printers.used_all_bills');
      return fill(t('printers.used_bills_of'), { route: routeName(`${r.scope}:${r.ref_id}`) });
    });
  return [...stations, ...routes];
}
