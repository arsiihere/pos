import { t } from './index';

// ⚠️ 05 v1.0.55 QA5-18 (R5-18, R4-19, R3-29): ONE helper for a takeaway token's name on every screen — the desk, its
// inbox and rail, the manager's phone (Today so far, To verify, the trail, day close), the request cards, the tablet and
// the kitchen screen: "Token 7" / "ٹوکن 7", never "#7". The hub writes a token "#7" (and an older day's "#7 2026-11-30");
// a table, a family name or a parking plate passes through as it is. Guarded by `test/token-label-guard.test.ts`.

/** "Token 7" for a token number (a number or its digits). */
export function tokenLabel(n: number | string): string {
  return `${t('send.token')} ${String(n).replace(/^#/, '')}`;
}

/** The hub's bill identifier as a person reads it: "#7" → "Token 7", "#7 2026-11-30" → "Token 7 2026-11-30"; any
 *  other identifier as it is; null / "" → null. */
export function billLabel(identifier: string | null | undefined): string | null {
  if (identifier === null || identifier === undefined) return null;
  const s = identifier.trim();
  if (s === '') return null;
  const m = /^#(\d+)(.*)$/.exec(s);
  return m === null ? s : `${tokenLabel(m[1]!)}${m[2]!}`;
}

/** A free text the hub wrote (an alert line, a trail row) with every "#7" inside it named "Token 7". */
export function withTokenLabels(text: string): string {
  return text.replace(/(^|[\s(·,:])#(\d+)\b/g, (_all, pre: string, n: string) => `${pre}${tokenLabel(n)}`);
}
