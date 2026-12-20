import { CHECK_IDS } from './host-checks.js';

// 10 §8, A30: the hub-check lines both pages draw (admin home, /setup), from `/health.host_checks`. Every label is a
// literal EN key (the pages look up only EN keys); `detail` is the hub's own text.
export function hostChecksClient(): string {
  const labels = CHECK_IDS.map((id) => `${id}: t('admin.host.check.${id}')`).join(', ');
  return `function hostCheckLines(rows) {
  const LEVEL = { green: ['accent', t('admin.host.level_green')], amber: ['warn', t('admin.host.level_amber')], red: ['danger', t('admin.host.level_red')] };
  const LABEL = { ${labels} };
  return rows.map((row) => {
    const level = LEVEL[row.level] || LEVEL.amber;
    const line = node('p', '');
    line.appendChild(chip(level[0], null, level[1]));
    line.appendChild(document.createTextNode(' ' + (LABEL[row.id] || row.id) + ' · '));
    line.appendChild(node('small', '', row.detail));
    return line;
  });
}`;
}
