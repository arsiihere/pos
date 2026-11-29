import type { AnswerOutcome, AnswerSender, HubLink } from '../../alerts/answer';

// 05 v1.0.42 DU-25 (lane U4; CHANGES D-16, DG-14): what the approver's own phone draws for a 01d request — the bill,
// before → after, the reason label, % of the bill, who asked from which device, that person's discounts today. The
// 01d request row gives the kind, the amount, the reason, the identifier, the requester and the device name; the rest
// (01d v1.3.13 DN-4 `total` / `percent_bp`, GAPS G-4 requester's discounts today, the shift view's counted / expected)
// comes from the PHASE 1 FIXTURE (data/devices-fixture.ts) and is null on today's hub (data/devices-hybrid.ts).

export type PhoneBill = { order_type: 'dine_in' | 'takeaway' | 'parking'; identifier: string; place_name: string | null } | { label: string };

export interface PhoneRequest {
  alert_id: string;
  /** 01d kind: `discount`, `shift_variance`, … (any other kind draws the generic card) */
  kind: string;
  raised_at: number;
  /** the 01d card's own title (any kind other than discount / shift_variance) */
  title: string;
  /** the bill the request is about: its type and identifier (drawn "Table 7", "Token 55"), or the row's own label */
  bill: PhoneBill | null;
  /** details.amount: the discount / the cash difference (minor) */
  amount_minor: number | null;
  /** 01d v1.3.13 DN-4 / 05 DB-7 `details.total`: the bill total before the discount */
  total_minor: number | null;
  /** the bill total after the discount at the current class (the frame's "→ Rs 5,961"; no DB row carries it yet) */
  after_minor: number | null;
  /** 01d v1.3.13 DN-4 / 05 DB-7 `details.percent_bp` */
  percent_bp: number | null;
  /** the reason's label (settings / 01d reason label) */
  reason: string | null;
  requester_name: string | null;
  /** GAPS G-4: the device the request was raised on */
  requester_device: string | null;
  /** GAPS G-4: that person's discounts today (minor) */
  requester_today_minor: number | null;
  /** shift_variance: the count and what the drawer should hold (shift view, after the count) */
  counted_minor: number | null;
  expected_minor: number | null;
  /** shift_variance: the cashier's note */
  note: string | null;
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
