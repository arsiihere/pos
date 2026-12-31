import { language, t } from './index';
import { fill } from './en';

// ⚠️ 05 v1.0.55 QA5-18 (R5-18, R4-19, R3-29): ONE helper for a takeaway token's name on every screen — the desk, its
// inbox and rail, the manager's phone (Today so far, To verify, the trail, day close), the request cards, the tablet and
// the kitchen screen: "Token 7" / "ٹوکن 7", never "#7". The hub writes a token "#7" (and an older day's "#7 2026-11-30");
// a table, a family name or a parking plate passes through as it is. Guarded by `test/token-label-guard.test.ts`.

/** "Token 7" for a token number (a number or its digits). */
export function tokenLabel(n: number | string): string {
  return `${t('send.token')} ${String(n).replace(/^#/, '')}`;
}

/** ⚠️ 12 v1.3 (row ID-1): a delivery order's code, "D12" in every language (its own per-type token count). */
export function deliveryLabel(n: number | string): string {
  return `D${String(n).replace(/^D/, '')}`;
}

/** ⚠️ 05 v1.0.84 QA22-10: a business date "2026-12-11" as a person reads it, "11 Dec" (Urdu "11 دسمبر"). */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number) as [number, number, number];
  return fill(t('audit.date_short'), { d: String(d), month: t('alerts.months').split(',')[m - 1] ?? '' });
}

/** An identifier's earlier-day date " 2026-11-30" (the hub's "#7 2026-11-30", a plate's "PARKING LEA-123 2026-11-30"). */
const ISO_DAY = / (\d{4}-\d{2}-\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** the kitchen's form of a carried token or delivery: "#12 10 Nov", "D12 10 Nov" */
const KITCHEN_DAY = new RegExp(`^(#\\d+|D\\d+) (\\d{1,2}) (${MONTHS.join('|')})(?= · |$)`);

/** ⚠️ 05 v1.0.84 QA22-10: an identifier's earlier-day date as a person reads it — "#7 2026-11-30" → "#7 · 30 Nov" (the
 *  screens that show the hub's identifier as it is: the bill, its sheets, open bills, the day close, the counter rail). */
export function withShortDate(identifier: string): string {
  // ⚠️ 08e QA P9-64: the kitchen's own form "#2 7 Mar" (03b §3.1, Ready to serve): the two numbers must not read as one
  const short = KITCHEN_DAY.exec(identifier);
  if (short !== null) return `${short[1]!} · ${fill(t('audit.date_short'), { d: short[2]!, month: t('alerts.months').split(',')[MONTHS.indexOf(short[3]!)] ?? '' })}${identifier.slice(short[0].length)}`;
  return identifier.replace(ISO_DAY, (_all, iso: string) => ` · ${shortDate(iso)}`);
}

/** ⚠️ 08e QA P9-72: `withShortDate` with the English month, whatever the screen's language: a cashier types "2 · 8 Mar" on an Urdu desk too */
export function withEnglishDate(identifier: string): string {
  return identifier.replace(ISO_DAY, (_all, iso: string) => ` · ${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''}`);
}

/** The hub's bill identifier as a person reads it: "#7" → "Token 7", "#7 2026-11-30" → "Token 7 · 30 Nov" (⚠️ 05 v1.0.84
 *  QA22-10: never a raw ISO date); any other identifier as it is, its earlier-day date as "· 30 Nov"; null / "" → null. */
export function billLabel(identifier: string | null | undefined): string | null {
  if (identifier === null || identifier === undefined) return null;
  const raw = identifier.trim();
  if (raw === '') return null;
  const s = withShortDate(raw);
  const m = /^#(\d+)(.*)$/.exec(s);
  // QA P9-50 (Urdu round): the hub's "DELIVERY D2" in Urdu words; English shows it as it is
  if (m === null && language() === 'ur' && /^DELIVERY\s+/.test(s)) return s.replace(/^DELIVERY\s+/, `${t('order.delivery')} `);
  return m === null ? s : `${tokenLabel(m[1]!)}${m[2]!}`;
}

/** A free text the hub wrote (an alert line, a trail row) with every "#7" inside it named "Token 7" (⚠️ 05 v1.0.84
 *  QA22-10: and an earlier day's "#7 2026-11-30" named "Token 7 · 30 Nov"). */
export function withTokenLabels(text: string): string {
  return text.replace(/(^|[\s(·,:])#(\d+)\b( (\d{4}-\d{2}-\d{2})\b)?/g, (_all, pre: string, n: string, _d: string | undefined, iso: string | undefined) =>
    `${pre}${tokenLabel(n)}${iso === undefined ? '' : ` · ${shortDate(iso)}`}`,
  );
}

/** ⚠️ 12 v1.6 (QA, owner D-28, R3-15): a delivery's tag — the hub's `token_label` carries an earlier business day's
 *  date only when the key was carried ("D1 2026-12-21"), and then the tag says so: "D1 · Carried · 21 Dec", whatever
 *  the date (several business days can share one date). Today's "D1" as it is. */
export function carriedTag(tokenLabel: string): string {
  return tokenLabel.replace(ISO_DAY, (_all, iso: string) => ` · ${t('dl.carried')} · ${shortDate(iso)}`);
}

/** ⚠️ 12 v1.6 (QA R3-26 minor, owner D-28): the tag in two parts for a big-number display — "D1" and, for a carried
 *  key, "Carried · 21 Dec" (shown small under it); `carried` null for today's key. */
export function carriedParts(tokenLabel: string): { token: string; carried: string | null } {
  const m = ISO_DAY.exec(tokenLabel);
  if (m === null) return { token: tokenLabel, carried: null };
  return { token: tokenLabel.slice(0, m.index), carried: `${t('dl.carried')} · ${shortDate(m[1]!)}` };
}
