import type { AlertRow } from './store';

// ⚠️ 01d v1.3.42 QA28-5 (QA27 #22): "No one can approve requests" is ONE state of the branch, not a list. The hub raises
// one `no_approver` alert per permission nobody signed in can approve (alerts/tick.ts `flagIntents`; after Start day
// 3–4 at once), so every surface keeps only the newest open one: the banners (one card, never a stack over the menu
// grid) and the Inbox (05 v1.0.50 QD-13, "QA saw it 7×"). One function for both.

export const NO_APPROVER_KIND = 'no_approver';

const newer = (a: AlertRow, b: AlertRow): boolean => a.raised_at > b.raised_at || (a.raised_at === b.raised_at && a.alert_id > b.alert_id);

/** the rows with every `no_approver` row but the newest left out (the others keep their order) */
export function oneNoApprover<R extends AlertRow>(rows: readonly R[]): R[] {
  let keep: R | null = null;
  for (const r of rows) if (r.kind === NO_APPROVER_KIND && (keep === null || newer(r, keep))) keep = r;
  return rows.filter((r) => r.kind !== NO_APPROVER_KIND || r === keep);
}
