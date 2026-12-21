// ⚠️ 05 v1.0.101 FB-8 + v1.0.103 FB-12 (owner 2026-12-20, 05-Q4): the "Final with {AUTHORITY}" / "Final bill" buttons
// of desk PayCol, takeaway PayPanel, BillScreen and RiderSettle (12 FB-D1), from fiscal-status' `final_choice`.
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { FinalChoiceView } from './contracts';

export type FinalOrderType = keyof FinalChoiceView['by_order_type'];

export interface FinalButton {
  /** what the close sends: true = Final with {AUTHORITY}, false = Final bill, undefined = no field (not available) */
  fiscalize: boolean | undefined;
  label: string;
  primary: boolean;
  /** 05-Q4: greyed with this line (a payment with no authority code); null = enabled */
  disabled_reason: string | null;
}

/**
 * The buttons, primary first. Not available (or an older hub): one "Final bill" with no `fiscalize`. Available: the
 * order type's default is the primary; the "Final bill" override only for a holder of close-bill-system-only (allowed
 * or ask a manager); "Final with {AUTHORITY}" greyed while `mode_ids` (the split's live payments and the chosen method)
 * hold a mode with no authority code.
 */
export function finalButtons(fc: FinalChoiceView | null | undefined, order_type: FinalOrderType, mode_ids: readonly string[]): FinalButton[] {
  if (fc === null || fc === undefined || !fc.available || fc.authority === null) return [{ fiscalize: undefined, label: t('billing.final.bill'), primary: true, disabled_reason: null }];
  const authority = fc.authority;
  const noCode = mode_ids.some((m) => fc.no_code_mode_ids.includes(m));
  const pra = (primary: boolean): FinalButton => ({ fiscalize: true, label: fill(t('billing.final.with'), { authority }), primary, disabled_reason: noCode ? fill(t('billing.final.no_code'), { authority }) : null });
  const bill = (primary: boolean): FinalButton => ({ fiscalize: false, label: t('billing.final.bill'), primary, disabled_reason: null });
  if (fc.by_order_type[order_type]) return fc.override === 'not_granted' ? [pra(true)] : [pra(true), bill(false)];
  return [bill(true), pra(false)];
}

/** ⚠️ 05 FB-8 (owner D-12 2026-12-21; QA R3-16): no tax adapter — the one plain close, whose button says "Final bill"
 *  (the old words small under it) on every close: the bill screen, the takeaway pay panel, the desk, the rider settle. */
export function plainFinal(buttons: readonly FinalButton[]): boolean {
  return buttons.length === 1 && buttons[0]!.fiscalize === undefined;
}

/** The payload part of a close / settle for a button (no key at all when not available). */
export function fiscalizeField(b: Pick<FinalButton, 'fiscalize'> | null | undefined): { fiscalize?: boolean } {
  return b === null || b === undefined || b.fiscalize === undefined ? {} : { fiscalize: b.fiscalize };
}

/**
 * The button a close sends: the one picked (`picked`, a `fiscalize` value) while it is enabled, else the primary, else
 * the first enabled one; null when every button is greyed (05-Q4: a payment with no code and no "Final bill" for this
 * person) — the close does not go.
 */
export function pickFinal(buttons: readonly FinalButton[], picked: boolean | null | undefined): FinalButton | null {
  const on = buttons.filter((b) => b.disabled_reason === null);
  return on.find((b) => picked !== null && picked !== undefined && b.fiscalize === picked) ?? on.find((b) => b.primary) ?? on[0] ?? null;
}

/**
 * ⚠️ 05 v1.0.103 FB-13 (1): a `{ pending }` answer to a close / settle that sent "Final bill" over a "Final with
 * {AUTHORITY}" default, from a person whose grant is "ask a manager" and who holds no permit yet, is the
 * `close_system_only` request (the hub checks it before any other request). Its approve is re-sent as
 * `approval_alert_id`.
 */
export function asksFinalPermit(fc: FinalChoiceView | null | undefined, order_type: FinalOrderType, sent: Pick<FinalButton, 'fiscalize'> | null | undefined, hasPermit: boolean): boolean {
  if (hasPermit || fc === null || fc === undefined || !fc.available) return false;
  return sent?.fiscalize === false && fc.override === 'requires_approval' && fc.by_order_type[order_type] === true;
}
