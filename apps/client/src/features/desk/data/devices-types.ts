import type { AnswerOutcome, AnswerSender, HubLink } from '../../alerts/answer';
import type { DoorReturnNow } from '@pos/events';
import type { BillingApi } from '../../billing/api';

// 05 v1.0.43 DU-25 (lane U4; CHANGES D-16, DG-14): what the approver's own phone draws for a 01d request — the bill,
// before → after, the reason label, % of the bill, who asked from which device, that person's discounts today. The
// 01d request row gives the kind, the amount, the reason, the identifier, the requester, the device name and (05 v1.0.41
// DB-7, 01d v1.3.13 DN-4) the bill `total` / `percent_bp`; what no hub row carries (the total after the discount, GAPS
// G-4 the requester's discounts today, a variance's counted / expected / note) is null (data/devices-live.ts) and the
// line is not drawn.

export type PhoneBill = { order_type: 'dine_in' | 'takeaway' | 'parking'; identifier: string; place_name: string | null } | { label: string };

export interface PhoneRequest {
  /** ⚠️ 12r v0.10 (01d v1.3.52): a door payment's return */
  door_return?: DoorReturnNow;
  alert_id: string;
  /** 01d kind: `discount`, `shift_variance`, … (any other kind draws the generic card) */
  kind: string;
  raised_at: number;
  /** the 01d card's own title (any kind other than discount / shift_variance) */
  title: string;
  /** ⚠️ 05 v1.0.48 QB-11 (R2-30): the kind chip's text (01d `alert.<kind>.name`), so the card names its bill once; absent: the title */
  chip?: string;
  /** the bill the request is about: its type and identifier (drawn "Table 7", "Token 55"), or the row's own label */
  bill: PhoneBill | null;
  /** ⚠️ 05 v1.0.47 QA-14 (F44): what the request is about, as the hub words it (`details.item`, "1 × Soft drink") */
  item: string | null;
  /** details.amount: the discount / the cash difference (minor) */
  amount_minor: number | null;
  /** 01d v1.3.13 DN-4 / 05 DB-7 `details.total`: the bill total before the discount */
  total_minor: number | null;
  /** ⚠️ 05 v1.0.59 QA7-11 (R7-11): the bill's cash total after this discount — the hub's (request-note `discount`); null
   *  until read (the line is hidden, never a client sum). With it, `total_minor` is the bill as it is NOW. */
  after_minor: number | null;
  /** ⚠️ 05 v1.0.59 QA7-11 (R7-11): "Replaces the Rs 500 discount" when the bill has one (requests-to-answer `money.replaces`) */
  replaces?: string | null;
  /** 01d v1.3.13 DN-4 / 05 DB-7 `details.percent_bp` */
  percent_bp: number | null;
  /** ⚠️ 05 v1.0.61 QA8-24: the pre-tax subtotal the percent is of (request-note `discount.base_minor`); absent until read */
  percent_base_minor?: number | null;
  /** the reason's label (settings / 01d reason label) */
  reason: string | null;
  requester_name: string | null;
  /** the device the request was raised on (01d display `device_name`) */
  requester_device: string | null;
  /** GAPS G-4: that person's discounts today (minor) */
  requester_today_minor: number | null;
  /** shift_variance: the count and what the drawer should hold (no shift id on the 01d row: null today) */
  counted_minor: number | null;
  expected_minor: number | null;
  /** shift_variance: the cashier's note (the request's values only: null today) */
  note: string | null;
  /** ⚠️ 05 v1.0.58 QA6-12 (R6-12): a payment removal — the payment's method ("Cash", "Card · HBL") and who took it, when */
  payment_of?: { method: string; name: string | null; at: number; given_back?: boolean } | null;
  /** ⚠️ 05 v1.0.61 QA8-16 (R8-16): a return — the methods its bill was paid by, full names ("Card · HBL") */
  paid_by?: string | null;
  /** 01d `needs_pin: 'always'` (money kinds answer with the approver's PIN) */
  needs_pin: boolean;
  /** the two answers (01d `answers`): approve / reject, or accept / decline */
  yes: 'approve' | 'accept';
  no: 'reject' | 'decline';
}

/** the phone's answer path: today's 01d AnswerRequest sender and the hub socket (alerts/answer.ts), unchanged */
export interface PhoneAnswering {
  sender: AnswerSender;
  link: HubLink;
}

export type { AnswerOutcome };

/** 05 v1.0.41 DB-4: the phone's To verify — desk-build's billing api (billing/api.ts), the two calls it uses */
export type PhoneVerifyApi = Pick<BillingApi, 'toVerify' | 'verifyPayment'> & Partial<Pick<BillingApi, 'doorPayments'>>;
