import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import todo from '../../../../../docs/design/handoff/01d/urdu-todo.md?raw';
import { TODO_05 } from '../billing/urdu-todo-05';
import {
  ALERT_KINDS_01D,
  alertText,
  answerErrorText,
  badgeText,
  bindText,
  closedText,
  detailsText,
  familyText,
  fromDayText,
  handoverDetailsText,
  inPersonTitle,
  lockText,
  reasonText,
  setDiscountReasonLabels,
  stepTag,
  tableLabel,
  timeText,
  titleText,
  waitingText,
} from './labels';
import { view } from './test-fakes';
import { tableOf } from './ui';
import { text03b, title03b } from './labels-03b';

afterEach(() => setLanguage('en'));

const PKT = 5 * 3_600_000;
// 2026-11-02 09:02 UTC = 2:02 PM in the hub zone (+5 h)
const AT = Date.UTC(2026, 10, 2, 9, 2);

const voidCard = {
  kind_label_key: 'alert.void_approval.card',
  table_code: '12',
  point_code: null,
  requester_name: 'Hamza',
  details: { item: 'Chicken Karahi — Full', quantity: 1, amount: 220_000, reason: 'Customer changed mind' },
};

describe('[01d §3.12] labels', () => {
  it('[01d §3.12] every 01d kind has card and lock texts in EN; every 01d key is in UR or in the 01d Urdu to-do list', () => {
    expect([...ALERT_KINDS_01D].sort()).toEqual(
      ['answered_on_requester_device', 'approval_receipt', 'no_approver', 'pin_use_failed', 'request_result', 'test_alert'],
    );
    for (const kind of ALERT_KINDS_01D) {
      expect(`alert.${kind}.card` in en, kind).toBe(true);
      expect(`alert.${kind}.lock` in en, kind).toBe(true);
    }
    const ours = Object.keys(en).filter((k) => /^(alert|alerts|requests|answer|notice|bind|lock|test|receipts)\./.test(k));
    expect(ours.length).toBeGreaterThan(60);
    // 05 task 43a: the 05 kinds' labels (alert.discount.*, …) are listed in the 05 hand-off's Urdu to-do
    for (const key of ours) expect(key in ur || todo.includes(`\`${key}\``) || TODO_05.has(key), key).toBe(true);
    for (const key of ['errors.ALERT_NOT_FOUND', 'errors.REQUEST_NOT_PENDING', 'errors.REQUEST_PIN_REQUIRED']) {
      expect(key in en, key).toBe(true);
      expect(key in ur || todo.includes(`\`${key}\``), key).toBe(true);
    }
  });

  it('[01d §3.12] the card text fills the display parameters; the lock text never shows details', () => {
    const v = view({ alert_id: 'A1', kind: 'test_alert', family: 'info', lock: { kind_label_key: 'alert.test_alert.lock', requester_name: 'Imran' } });
    expect(alertText(v)).toBe('Test alert · from Imran');
    expect(lockText(view({ alert_id: 'A2', card: voidCard }))).toBe('T12 · Void · Hamza'); // 04 §8: alert.void_approval.lock
    expect(lockText(view({ alert_id: 'A2', card: voidCard }))).not.toMatch(/2,200|Karahi|changed/);
  });

  it('[01d §3.12] a row with no card (lock only, AD-162/163) uses the lock text', () => {
    const v = view({
      alert_id: 'P1',
      kind: 'pin_use_failed',
      family: 'info',
      lock: { kind_label_key: 'alert.pin_use_failed.lock', device_name: 'Tablet 3' },
    });
    expect(alertText(v)).toBe('Your PIN was used on Tablet 3');
    const withCard = { ...v, card: { kind_label_key: 'alert.pin_use_failed.card', device_name: 'Tablet 3', details: null } };
    expect(alertText(withCard)).toBe('Your PIN was entered on Tablet 3 and the answer failed');
  });

  it('[01d §3.12] an empty parameter drops its part of the line; never a kind key or a permission key', () => {
    const noTable = view({
      alert_id: 'R1',
      kind: 'request_result',
      family: 'info',
      outcome: 'approved',
      lock: { kind_label_key: 'alert.request_result.lock', table_code: null },
    });
    expect(alertText(noTable)).toBe('Request approved');
    const noApprover = view({ alert_id: 'N1', kind: 'no_approver', family: 'info', lock: { kind_label_key: 'alert.no_approver.lock' } });
    expect(alertText(noApprover)).toBe('No one can approve requests'); // a manager's lock-only row
    expect(alertText({ ...noApprover, card: { kind_label_key: 'alert.no_approver.card', details: null } })).toBe(
      'No one can approve requests right now',
    );
    // a kind this client has no text for (void_approval has its own since 04 §8)
    const unknown = view({ alert_id: 'U1', kind: 'future_request', lock: { kind_label_key: 'alert.future_request.lock', table_code: '12', requester_name: 'Hamza' } });
    expect(alertText(unknown)).toBe('T12 · Request · Hamza');
    for (const text of [alertText(noTable), alertText(noApprover), alertText(unknown)]) {
      expect(text).not.toMatch(/alert\.|approve-|manage-|\{/);
    }
  });

  it('[05 v1.0.62 QA9-8 (R9-8)] a request_result names the request and who answered: "Cash to safe · Rejected by Imran" (title and text, before and after a reload)', () => {
    // the hub's row: the result kind's own lock key, the request's in `request_label_key` (01d v1.3.24)
    const drop = { ...view({ alert_id: 'R', kind: 'request_result', family: 'info', outcome: 'rejected', lock: { kind_label_key: 'alert.request_result.lock', table_code: null, requester_name: 'Ali' } }), request_label_key: 'alert.cash_drop.lock' };
    const named = { ...drop, by_name: 'Imran' };
    expect(titleText(named)).toBe('Cash to safe · Rejected by Imran');
    expect(alertText(named)).toBe('Cash to safe · Rejected by Imran');
    // no name known: the kind and the outcome, never a bare "Request rejected"
    expect(titleText(drop)).toBe('Cash to safe · Rejected');
    const petty = { ...view({ alert_id: 'P', kind: 'request_result', family: 'info', outcome: 'approved', lock: { kind_label_key: 'alert.request_result.lock', table_code: null } }), by_name: 'Imran', request_label_key: 'alert.petty_cash.lock' };
    expect(titleText(petty)).toBe('Petty cash · Approved by Imran');
  });

  it('[05 v1.0.81 QA21-34] a bill request\'s result names the request, the bill and (signed in) the amount — never a bare "Request approved"', () => {
    const lock = { kind_label_key: 'alert.request_result.lock', table_code: null, requester_name: 'Sana' };
    const base = { ...view({ alert_id: 'R', kind: 'request_result', family: 'info', outcome: 'approved', lock }), by_name: 'Imran', request_label_key: 'alert.discount.lock' };
    // the counter's inbox row: the result's card carries the request's bill and amount (01d v1.3.32)
    const card = { ...base, card: { kind_label_key: 'alert.request_result.card', table_code: null, details: { identifier: '#4', amount: 50_000 } } };
    expect(titleText(card)).toBe('Discount · Token 4 · Rs 500 · Approved by Imran');
    expect(alertText(card)).toBe('Discount · Token 4 · Rs 500 · Approved by Imran');
    // [QA P9-41] a card cuts the end of its line: in Urdu, where the verb stands last, the answer comes first
    setLanguage('ur');
    expect(alertText(card).replace(/[\u2066-\u2069]/g, '')).toMatch(/^Imran نے منظور کیا · /);
    expect(alertText({ ...card, outcome: 'rejected' }).replace(/[\u2066-\u2069]/g, '')).toMatch(/^Imran نے رد کیا · /);
    setLanguage('en');
    // lock-only (no card): the request and the bill by its table, never an amount
    const t12 = { ...base, lock: { ...lock, table_code: '12' }, request_label_key: 'alert.return_items.lock' };
    expect(lockText(t12)).toBe('Return items · T12 · Approved by Imran');
    for (const x of [card, t12]) expect(alertText(x)).not.toMatch(/^Request approved/);
  });

  it('[01d §3.12] request_result: one text per outcome (AD-82)', () => {
    const r = (outcome: 'approved' | 'rejected' | 'withdrawn' | 'obsolete' | 'overridden') =>
      alertText(view({ alert_id: 'R', kind: 'request_result', family: 'info', outcome, lock: { kind_label_key: 'alert.request_result.lock', table_code: '12' } }));
    expect([r('approved'), r('rejected'), r('withdrawn'), r('obsolete'), r('overridden')]).toEqual([
      'Request approved · T12',
      'Request rejected · T12',
      'You withdrew the request · T12',
      'Request closed · T12',
      'Request overridden · T12',
    ]);
  });

  it('[01d §3.12] details line: item × quantity · amount · reason (card only)', () => {
    expect(detailsText(voidCard.details)).toBe('Chicken Karahi — Full ×1 · Rs 2,200 · “Customer changed mind”');
    expect(detailsText({ amount: 65_000 })).toBe('Rs 650');
    expect(detailsText(null)).toBeNull();
    expect(detailsText({})).toBeNull();
  });

  it('[03a §3.8, AD-37 (3)] a slip card reads "≈ N min late" in EN and UR', () => {
    expect(detailsText({ minutes_late: 3, lines: [{ name: 'Mutton Karahi', quantity: 1, state: 'added' }] })).toBe('≈ 3 min late');
    expect(detailsText({ minutes_late: 8, lines: [] })).toBe('≈ 8 min late');
    setLanguage('ur');
    expect(detailsText({ minutes_late: 3, lines: [] })).toBe('≈ 3 منٹ دیر');
  });

  it('[01d §3.12] family words, step tags, badge', () => {
    expect([familyText('urgent'), familyText('action'), familyText('info'), familyText('info', true)]).toEqual([
      'Urgent',
      'Action',
      'Info',
      'Receipt',
    ]);
    expect(stepTag({ step: 0, escalation: false })).toBeNull();
    expect(stepTag({ step: 1, escalation: false })).toBe('Reminder');
    expect(stepTag({ step: 2, escalation: true })).toBe('Escalated');
    // ⚠️ 01d v1.3.12 DN-2 (B23): the escalation step written at once (no one else could answer, G1-9d) is not
    // "Escalated" until the escalation time (approval_branch_ms, 2 min) has passed since the raise
    expect(stepTag({ step: 2, escalation: true, raised_at: 1_000 }, 1_000)).toBeNull();
    expect(stepTag({ step: 2, escalation: true, raised_at: 1_000 }, 120_999)).toBeNull();
    expect(stepTag({ step: 2, escalation: true, raised_at: 1_000 }, 121_000)).toBe('Escalated');
    expect([badgeText(0), badgeText(3), badgeText(99), badgeText(100)]).toEqual([null, '3', '99', '99+']);
  });
});

describe('[01d #61 client] earlier business day label (BF-4)', () => {
  it('[01d #61 client] from_business_day → "from 1 Nov"; none → nothing', () => {
    expect(fromDayText('2026-11-01')).toBe('from 1 Nov');
    expect(fromDayText(null)).toBeNull();
    setLanguage('ur');
    expect(fromDayText('2026-11-01')).toBe('1 نومبر سے');
  });
});

describe('[01d §8.1] times, header and errors', () => {
  it('[01d §8.1] times are 12-hour in the hub zone (AD-167)', () => {
    expect(timeText(AT, PKT)).toBe('2:02 PM');
    expect(timeText(Date.UTC(2026, 10, 2, 19, 5), PKT)).toBe('12:05 AM');
    expect(timeText(Date.UTC(2026, 10, 2, 7, 0), PKT)).toBe('12:00 PM');
    expect(timeText(Date.UTC(2026, 10, 2, 4, 9), PKT)).toBe('9:09 AM');
    expect(waitingText(AT, AT + 2 * 60_000 + 59_000)).toBe('waiting 2 min');
  });

  it('[01d §8.1] tablet header: "Alerts: <name> — pauses at <time>", "Alerts paused", "Alerts: none"', () => {
    expect(bindText({ name: 'Ali', until: AT }, AT - 1, PKT)).toBe('Alerts: Ali — pauses at 2:02 PM');
    expect(bindText({ name: 'Ali', until: AT }, AT, PKT)).toBe('Alerts paused');
    expect(bindText(null, AT, PKT)).toBe('Alerts: none');
  });

  it('[01d §8.1] closed rows: approved / rejected by name and time, withdrawn, bill closed, expired', () => {
    expect(closedText({ close_reason: 'answered', decision: 'approve', by_name: 'Imran', at: AT }, PKT)).toBe('Approved by Imran 2:02 PM');
    expect(closedText({ close_reason: 'answered', decision: 'decline', by_name: 'Imran', at: AT }, PKT)).toBe('Rejected by Imran 2:02 PM');
    expect(closedText({ close_reason: 'withdrawn' }, PKT)).toBe('Withdrawn');
    expect(closedText({ close_reason: 'obsolete' }, PKT)).toBe('Closed');
    expect(closedText({ close_reason: 'answered', decision: 'approve', by_name: null }, PKT)).toBe('Approved');
    expect(closedText({ close_reason: 'answered', decision: 'accept', by_name: 'Sana' }, PKT)).toBe('Approved by Sana');
    expect(closedText({ close_reason: 'expired' }, PKT)).toBe('Expired');
    expect(closedText({ close_reason: 'done' }, PKT)).toBe('Closed');
  });

  it('[UX; 02b §3.7a Close, §6.19] an unpaid hand-over request closed by its owner says why (manager card, requester result), never bare "Closed"', () => {
    // the manager's card: the alert_closed frame has no note → the kind's own line
    expect(closedText({ close_reason: 'obsolete', kind: 'hand_over_unpaid' }, PKT)).toBe('No longer needed — the bill or the order changed');
    // with the closer's note (where the place has it)
    expect(closedText({ close_reason: 'obsolete', kind: 'hand_over_unpaid', note: 'due_changed' }, PKT)).toBe('Bill went up — ask again');
    expect(closedText({ close_reason: 'obsolete', kind: 'hand_over_unpaid', note: 'bill_closed' }, PKT)).toBe('Bill paid');
    // answered / withdrawn keep their words
    expect(closedText({ close_reason: 'withdrawn', kind: 'hand_over_unpaid' }, PKT)).toBe('Withdrawn');
    // the requester's request_result: its details.reason is the note
    const card = { kind_label_key: 'alert.hand_over_unpaid.card' };
    expect(reasonText('due_changed', card)).toBe('Bill went up — ask again');
    expect(reasonText('handed_over', card)).toBe('Already handed over');
    expect(reasonText('order_cancelled', card)).toBe('Order cancelled');
    expect(reasonText('day_closed', card)).toBe('Day closed');
    expect(reasonText('something_else', card)).toBe('something_else');
    setLanguage('ur');
    expect(reasonText('due_changed', card)).toBe('بل بڑھ گیا — دوبارہ پوچھیں');
    expect(closedText({ close_reason: 'obsolete', kind: 'hand_over_unpaid' }, PKT)).toBe('اب ضرورت نہیں — بل یا آرڈر بدل گیا');
  });

  it('[01d v1.3.12 DN-2, 05 v1.0.40 DG-14, #64n] B22: a discount card reads its reason as the branch\'s label, never the code; the token shows', () => {
    const card = { kind_label_key: 'alert.discount.card' };
    expect(reasonText('regular_customer', card)).toBe('Regular customer');
    setDiscountReasonLabels([{ code: 'regular_customer', label: 'Purana gahak' }, { code: 'family', label: 'Family' }]);
    expect(reasonText('family', card)).toBe('Family');
    expect(reasonText('regular_customer', card)).toBe('Purana gahak');
    expect(reasonText('unknown_code', card)).toBe('unknown_code');
    setDiscountReasonLabels(null);
    expect(detailsText({ amount: 25_000, reason: 'regular_customer', identifier: '#9' }, card)).toBe('Rs 250 · “Regular customer”');
  });

  it('[01d §8.1] the §8.1 and brief §6 error texts', () => {
    const e = answerErrorText;
    expect(e('REQUEST_NOT_PENDING', { close_reason: 'answered', decision: 'approve', answered_by_name: 'Sana' })).toBe('Already approved by Sana.');
    expect(e('REQUEST_NOT_PENDING', { close_reason: 'answered', decision: 'reject', answered_by_name: 'Sana' })).toBe('Already rejected by Sana.');
    expect(e('REQUEST_NOT_PENDING', { close_reason: 'withdrawn' }, { requester_name: 'Hamza' })).toBe('Withdrawn by Hamza.');
    expect(e('REQUEST_NOT_PENDING', { close_reason: 'obsolete' })).toBe('This request is already closed.');
    expect(e('PERMISSION_DENIED', { reason: 'out_of_range' })).toBe('Not your team — a manager can approve.');
    expect(e('PERMISSION_DENIED', { reason: 'in_person_elsewhere' })).toBe("In person only on the requester's device.");
    expect(e('PERMISSION_DENIED', { reason: 'self' })).toBe("You can't approve your own request.");
    // 05a §8 Errors
    expect(e('PERMISSION_DENIED', { reason: 'listed_device_only' })).toBe('Do this on your own phone');
    expect(e('DEVICE_ACCESS_DENIED', { device_id: 'D1' })).toBe('This device is not set up for you');
    expect(e('DEVICE_NOT_OWNED', {})).toBe('This device is not set up for you');
    expect(e('DEVICE_ACCESS_SELF', { device_id: 'D1' })).toBe('You would lose access on this device');
    expect(e('PERMISSION_DENIED', { reason: 'not_approver' })).toBe("You can't approve this.");
    expect(e('PIN_INVALID', {})).toBe('Wrong PIN.');
    expect(e('PIN_LOCKED_OUT', { retry_after_ms: 90_000 })).toBe('Too many tries — wait 2 min.');
    expect(e('DEVICE_LOCKED_OUT', { retry_after_ms: 1 })).toBe('Too many tries — wait 1 min.');
    expect(e('ALERT_NOT_FOUND', {})).toBe('This request is no longer there.');
    expect(e('STAFF_NOT_FOUND', {})).toBe("That person can't approve here.");
    expect(e('SERVICE_UNAVAILABLE', {})).toBe('Busy — try again.');
    expect(e('VALIDATION_FAILED', {})).toBe('Something went wrong. Try again.');
    expect(e('NETWORK', {})).toBe('No connection to the hub — try again.');
    expect(e('SOMETHING_ELSE', {})).toBe('Something went wrong. Try again.');
  });
});

describe('[01d review fix round 1] labels', () => {
  it('[01d §8.1] familyText reads "Receipt" for the silent kind even without the silent field (lock / alert mode)', () => {
    expect(familyText('info', { kind: 'approval_receipt' })).toBe('Receipt');
    expect(familyText('info', { kind: 'test_alert' })).toBe('Info');
  });

  it('[01d §3.12] notice.in_person_title is filled from a label, never from a kind key', () => {
    const lock = { kind_label_key: 'alert.answered_on_requester_device.lock', table_code: '12', point_code: null, requester_name: 'Hamza' };
    const text = inPersonTitle({ kind: 'void_approval', lock });
    expect(text).toBe('You approved the Void request on T12 at Hamza’s tablet'); // 04 §8: the kind's card label
    expect(text).not.toMatch(/void_approval|alert\./);
    expect(text).not.toContain('_');
  });
});

describe('[01d v1.2.1 P-1] table chip', () => {
  it('[01d v1.2.1 P-1] the table chip shows T{code} for an all-digit table_code and the name as-is otherwise', () => {
    expect(tableLabel('12')).toBe('T12');
    expect(tableLabel('7')).toBe('T7');
    expect(tableLabel('Patio 3')).toBe('Patio 3');
    expect(tableLabel('12A')).toBe('12A');
    expect(tableLabel('')).toBeNull();
    expect(tableLabel(null)).toBeNull();
    const lock = { kind_label_key: 'alert.void_approval.lock', table_code: 'Patio 3', point_code: null, requester_name: 'Hamza' };
    expect(tableOf({ lock })).toBe('Patio 3');
    expect(tableOf({ lock: { ...lock, table_code: '12' } })).toBe('T12');
    const text = alertText(view({ alert_id: 'P1', kind: 'void_approval', lock }));
    expect(text).toContain('Patio 3');
    expect(text).not.toContain('TPatio');
  });
});

describe('[02a §8, 02b §3.9] 02 kinds (23b)', () => {
  const handoverLock = { kind_label_key: 'alert.table_handover.lock', table_code: 'F4 + F5', point_code: null, requester_name: 'Ali' };

  it('[02a Q-25] alert.table_handover.lock fills {requester}', () => {
    expect(lockText(view({ alert_id: 'H1', kind: 'table_handover', family: 'action', lock: handoverLock }))).toBe('F4 + F5 · Table handover · Ali');
  });

  it('[02a §6.15] a handover card reads "3 orders · Rs 14,250"; no live order → nothing', () => {
    expect(handoverDetailsText({ quantity: 3, amount: 1_425_000 })).toBe('3 orders · Rs 14,250');
    expect(handoverDetailsText({})).toBeNull();
    expect(handoverDetailsText(null)).toBeNull();
  });

  it('[02a §8 Table sheet] TABLE_HANDOVER_STALE → "Bill paid, waiting for cleaning"', () => {
    // ⚠️ 12r QA R-31 (§3.7a): the approval of "Remove payment" after its cash went back: the reason, as the cashier reads it
    expect(answerErrorText('DELIVERY_STATE_CHANGED', { reason: 'cash_given_back' })).toContain('already given back to the rider');
    // QA R-55
    expect(answerErrorText('DELIVERY_BILL_FROZEN', { state: 'came_back' })).toBe('Say first if the bag is here.');
    expect(answerErrorText('DELIVERY_STATE_CHANGED', {})).not.toContain('given back');
    expect(answerErrorText('TABLE_HANDOVER_STALE', {})).toContain('Bill paid, waiting for cleaning');
  });

  it('[02b Q-25] a comp without a table reads "Comp · Takeaway order"; with a table the 01d text', () => {
    const takeaway = view({
      alert_id: 'C1',
      kind: 'comp',
      lock: { kind_label_key: 'alert.comp.lock', table_code: null, point_code: null, requester_name: 'Bilal' },
      card: { kind_label_key: 'alert.comp.card', table_code: null, point_code: null, requester_name: 'Bilal', device_name: null, details: null },
    });
    expect(titleText(takeaway)).toBe('Comp · Takeaway order');
    expect(alertText(takeaway)).toBe('Comp · Takeaway order');
    const dineIn = view({ alert_id: 'C2', kind: 'comp', lock: { kind_label_key: 'alert.comp.lock', table_code: 'F4', point_code: null, requester_name: 'Bilal' } });
    expect(lockText(dineIn)).toBe('F4 · Comp · Bilal');
  });

  // ⚠️ 02b v1.0.66 QA28-2 (QA27 #39): the card names a takeaway / parking order from the hub's details.identifier
  it('[02b v1.0.66 QA28-2] a takeaway comp card reads "Comp · Token 14", a parking one "Comp · PARKING LEB 1234 SEDAN"', () => {
    const card = (identifier: string) =>
      view({
        alert_id: identifier,
        kind: 'comp',
        lock: { kind_label_key: 'alert.comp.lock', table_code: null, point_code: null, requester_name: 'Bilal' },
        card: { kind_label_key: 'alert.comp.card', table_code: null, point_code: null, requester_name: 'Bilal', device_name: null, details: { item: 'Naan', identifier } },
      });
    expect(titleText(card('#14'))).toBe('Comp · Token 14');
    expect(alertText(card('#14'))).toBe('Comp · Token 14');
    expect(titleText(card('PARKING LEB 1234 SEDAN'))).toBe('Comp · PARKING LEB 1234 SEDAN');
  });
});

// 03b W0.6 (Q-58, Q-66): labels.ts consults lane A's labels-03b.ts for the 03b / 03c kinds; other kinds are unchanged.
describe('[03b W0.6] labels hook', () => {
  it('[03b W0.6] labels.ts consults labels-03b.ts kinds; an 01d / 02 card is unchanged', () => {
    const ready = {
      kind: 'ready_to_serve',
      family: 'action' as const,
      lock: { kind_label_key: 'alert.ready_to_serve.lock', table_code: '4', point_code: 'Pass' },
      card: { kind_label_key: 'alert.ready_to_serve.card', table_code: '4', point_code: 'Pass', requester_name: null, device_name: null, details: { identifier: '#12' } },
    };
    expect(alertText(ready)).toBe(text03b(ready, 'card'));
    expect(alertText(ready)).toBe('Ready to serve · #12 · Pass');
    expect(lockText(ready)).toBe(text03b(ready, 'lock'));
    expect(lockText(ready)).toBe('Ready to serve · T4 · Pass');
    expect(titleText(ready)).toBe(title03b(ready));
    // the closed line: the 03b text for its kind and reason, else the 01d default
    expect(closedText({ close_reason: 'undone', kind: 'ready_to_serve' }, 0)).toBe('Pass took it back');
    expect(closedText({ close_reason: 'done', kind: 'printer_problem', problem: 'ticket_not_built' }, 0)).toBe('Dismissed');
    expect(closedText({ close_reason: 'expired', kind: 'ready_to_serve' }, 0)).toBe('Expired');
    expect(closedText({ close_reason: 'done', kind: 'void_approval' }, 0)).toBe('Closed');
    expect(closedText({ close_reason: 'done' }, 0)).toBe('Closed');
    // an 01d kind reads as before
    const test = { kind: 'test_alert', family: 'info' as const, lock: { kind_label_key: 'alert.test_alert.lock', requester_name: 'Arif' } };
    expect(alertText(test)).toBe(en['alert.test_alert.lock'].replace('{requester}', 'Arif'));
  });
});

describe('[04 §8, §9] answer errors of a void request', () => {
  it('[04 §9] VOID_NOT_ALLOWED: served meanwhile with the hint, else the §8 reason text', () => {
    expect(answerErrorText('VOID_NOT_ALLOWED', { reason: 'not_movable_stage', hint: 'withdraw_and_reask' })).toContain('Served meanwhile — ask the requester');
    expect(answerErrorText('VOID_NOT_ALLOWED', { reason: 'not_movable_stage' })).toBe('Not cooking or cooked');
    expect(answerErrorText('VOID_NOT_ALLOWED', { reason: 'stock_not_tracked' })).toBe('Stock not tracked for this item');
    expect(answerErrorText('VOID_NOT_ALLOWED', { reason: 'day_closed' })).toBe('Business day closed');
  });
});

// 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §6.12a (R3-m-4), §3.7a; 01d v1.3.7 To 02b): the manager's request card
describe('[02b-TK L-CLIENT-2 item 4; 02b §6.12a] hand_over_unpaid labels', () => {
  const row = (card: boolean) =>
    view({
      alert_id: 'AL1',
      kind: 'hand_over_unpaid',
      answers: ['approve', 'reject'],
      lock: { kind_label_key: 'alert.hand_over_unpaid.lock', table_code: null, point_code: null, requester_name: 'Ali' },
      ...(card ? { card: { kind_label_key: 'alert.hand_over_unpaid.card', table_code: null, point_code: null, requester_name: 'Ali', details: { identifier: '#48', amount: 119_000 } } } : {}),
    });
  it('signed-in card "Hand over unpaid {identifier}" with the amount; the lock is label-only; EN and UR', () => {
    expect(alertText(row(true))).toBe('Hand over unpaid Token 48');
    expect(titleText(row(true))).toBe('Hand over unpaid Token 48');
    expect(detailsText(row(true).card!.details)).toBe('Rs 1,190');
    expect(lockText(row(true))).toBe('Unpaid hand-over request');
    expect(alertText(row(false))).toBe('Unpaid hand-over request');
    expect(inPersonTitle(row(false))).toContain('Unpaid hand-over');
    setLanguage('ur');
    expect(alertText(row(true))).toBe('ٹوکن 48 بغیر ادائیگی حوالے کریں');
    expect(lockText(row(true))).toBe('بغیر ادائیگی حوالگی کی درخواست');
  });
  it('the identifier is PARKING for a parking order', () => {
    const r = row(true);
    expect(alertText({ ...r, card: { ...r.card!, details: { identifier: 'PARKING', amount: 40_000 } } })).toBe('Hand over unpaid PARKING');
  });
});


describe('[24 T-10] take_back_request', () => {
  const row = (table_code: string | null, identifier: string) =>
    view({
      alert_id: 'AL1',
      kind: 'take_back_request',
      answers: ['approve', 'reject'],
      lock: { kind_label_key: 'alert.take_back_request.lock', table_code, point_code: null, requester_name: 'Ali' },
      card: { kind_label_key: 'alert.take_back_request.card', table_code, point_code: null, requester_name: 'Ali', details: { item: '1 Karahi, 2 Naan', identifier } },
    });
  it('the card names the dishes and the order, the lock screen no dish; English and Urdu', () => {
    expect(titleText(row('T7', 'T7')), 'the table is its chip').toBe('Take back 1 Karahi, 2 Naan');
    expect(alertText(row('T7', 'T7'))).toBe('Take back 1 Karahi, 2 Naan · T7');
    expect(titleText(row(null, '#48'))).toBe('Take back 1 Karahi, 2 Naan · Token 48');
    expect(lockText(row('T7', 'T7'))).toBe('T7 · Take back · Ali');
    expect(lockText(row(null, '#48'))).toBe('Take back · Ali');
    setLanguage('ur');
    expect(titleText(row('T7', 'T7'))).toContain('واپس لیں');
  });
  it('the dishes stand in the title only', () => {
    const r = row('T7', 'T7');
    expect(detailsText(r.card!.details, r.card)).toBeNull();
  });
  it('why it ended by itself', () => {
    expect(closedText({ close_reason: 'obsolete', kind: 'take_back_request', note: 'left' }, PKT)).toBe('It has left with the rider.');
    expect(closedText({ close_reason: 'obsolete', kind: 'take_back_request' }, PKT)).toBe('No longer needed');
    expect(reasonText('not_given_out', { kind_label_key: 'alert.take_back_request.card' })).toBe('Nothing of it is given out any more');
  });
});

// ⚠️ 02b v1.0.27 §6.12a, 01d v1.3.8 (owner 2026-11-28 Q10): the manager's card names an addition-only bill "(addition)",
// and a closed request row carries the alert_closed frame's note into the line that says why.
describe('[01d v1.3.8 owner 2026-11-28 Q10] hand_over_unpaid manager card', () => {
  const unpaidView = (disposition?: string) =>
    view({
      alert_id: 'AH1',
      kind: 'hand_over_unpaid',
      lock: { kind_label_key: 'alert.hand_over_unpaid.lock', table_code: null, point_code: null, requester_name: 'Ali' },
      card: { kind_label_key: 'alert.hand_over_unpaid.card', table_code: null, point_code: null, requester_name: 'Ali', details: { identifier: '#14', amount: 4_000, ...(disposition === undefined ? {} : { disposition }) } },
    });
  it('"Hand over unpaid #14 (addition)" for an addition-only bill; plain "#14" otherwise', () => {
    expect(titleText(unpaidView('alert.hand_over_unpaid.addition'))).toBe('Hand over unpaid Token 14 (addition)');
    expect(titleText(unpaidView())).toBe('Hand over unpaid Token 14');
  });
});

describe('[05 v1.0.47 QA-28, QA-29] the advance card and the cash difference amount (F31, F45)', () => {
  it('[F31] an advance reads "Advance · Ali · Rs 1,000" (card), its reason "Advance"; the lock text names no one', () => {
    const d = { table_code: null, point_code: null, requester_name: 'Sana' };
    const v = view({ alert_id: 'AP1', kind: 'petty_cash', lock: { ...d, kind_label_key: 'alert.petty_cash.lock' }, card: { ...d, device_name: null, kind_label_key: 'alert.petty_cash.card', details: { amount: 100_000, reason: 'advance', identifier: 'Ali' } } });
    expect(alertText(v)).toBe('Advance · Ali · Rs 1,000 · Out of the drawer') // ⚠️ 05 v1.0.59 QA7-11 (R7-11): the direction;
    expect(titleText(v)).toBe('Advance · Ali · Rs 1,000 · Out of the drawer') // ⚠️ 05 v1.0.59 QA7-11 (R7-11): the direction;
    expect(lockText(v)).toBe('Petty cash · Sana');
    expect(reasonText('advance', { kind_label_key: 'alert.petty_cash.card' })).toBe('Advance');
    setLanguage('ur');
    expect(alertText(v)).toContain('ایڈوانس');
  });

  it('[F45] a cash difference card reads "Short Rs 468" / "Extra Rs 120" (05 v1.0.61 QA8-3), never "Rs -468"; other cards keep "Rs n"', () => {
    const card = { kind_label_key: 'alert.shift_variance.card' };
    expect(detailsText({ amount: -46_800 }, card)).toBe('Short Rs 468');
    expect(detailsText({ amount: 12_000 }, card)).toBe('Extra Rs 120');
    expect(detailsText({ amount: -46_800 }, card)).not.toContain('-');
    expect(detailsText({ amount: 46_800 }, { kind_label_key: 'alert.void_approval.card' })).toBe('Rs 468');
  });
});

describe('[05 v1.0.41 DB-31, DB-9] the drop petty request card', () => {
  it('reads its reason `drop` as "Cash to safe" (EN and UR), never the code; other petty reasons as stored', () => {
    const card = { kind_label_key: 'alert.petty_cash.card' };
    expect(reasonText('drop', card)).toBe('Cash to safe');
    expect(reasonText('drop', { kind_label_key: 'alert.petty_cash.lock' })).toBe('Cash to safe');
    expect(detailsText({ amount: 5_000_000, reason: 'drop' }, card)).toBe('Rs 50,000 · “Cash to safe”');
    expect(reasonText('01HCATEGORY', card)).toBe('01HCATEGORY');
    setLanguage('ur');
    expect(reasonText('drop', card)).toBe('سیف میں نقد');
  });
});

// ⚠️ 05 v1.0.48 QB-11 (R2-30): the request card draws the table chip and then the title — the title does not name the
// table's bill a second time ("T12 · Remove service charge · T12" read as doubled)
describe('[05 v1.0.48 QB-11, R2-30] no doubled identifier on a request card', () => {
  const sc = (table_code: string | null, identifier: string) =>
    view({
      alert_id: 'SC1',
      kind: 'remove_service_charge',
      answers: ['approve', 'reject'],
      lock: { kind_label_key: 'alert.remove_service_charge.lock', table_code, point_code: null, requester_name: 'Sana' },
      card: { kind_label_key: 'alert.remove_service_charge.card', table_code, point_code: null, requester_name: 'Sana', details: { identifier, amount: 50_500, reason: 'customer_request' } },
    });
  it('T12: the chip says T12, the title "Remove service charge" (the identifier = the chip is not repeated); a numeric code too', () => {
    expect(tableOf(sc('T12', 'T12'))).toBe('T12');
    expect(titleText(sc('T12', 'T12'))).toBe('Remove service charge');
    expect(titleText(sc('12', '12'))).toBe('Remove service charge');
    expect(titleText(sc('12', 'T12'))).toBe('Remove service charge');
  });
  it('a token (no table chip) or a bill named apart from its table keeps its identifier; the full text (phone, banner) keeps it', () => {
    expect(titleText(sc(null, '#53'))).toBe('Remove service charge · Token 53');
    expect(titleText(sc('T4', 'T4 · QAS000011'))).toBe('Remove service charge · T4 · QAS000011');
    expect(alertText(sc('T12', 'T12'))).toBe('Remove service charge · T12');
  });
});

import { itemQty } from './labels';
describe('[05 v1.0.58 QA6 NIT] never "×6 ×1"', () => {
  it('a name with its own ×n takes the count first', () => {
    expect(itemQty('Seekh Kabab ×6', 1)).toBe('1 × Seekh Kabab ×6');
    expect(itemQty('Naan', 2)).toBe('Naan ×2');
    expect(itemQty('Naan', undefined)).toBe('Naan');
  });
});

describe('[05 v1.0.61 QA8-1 R8-1] an answer the hub could not apply says so — never "Something went wrong"', () => {
  it('INTERNAL_ERROR: the request is still waiting; nothing changed', () => {
    expect(answerErrorText('INTERNAL_ERROR', {})).toBe("Couldn't apply this answer — the hub hit an error. The request is still waiting; nothing changed.");
    expect(answerErrorText('INTERNAL_ERROR', {})).not.toMatch(/Something went wrong/);
  });
});

describe('[05 v1.0.61 QA8-NIT] a drop the drawer cannot give, told to the approver', () => {
  it('"More than this drawer can drop." — never "ask a manager" (the approver is the manager)', () => {
    expect(answerErrorText('DROP_OVER_DRAWER', {})).toBe('More than this drawer can drop.');
    // 12r QA R-40: cash back for a door payment is no drop
    expect(answerErrorText('DROP_OVER_DRAWER', {}, { kind: 'door_payment_return' })).toBe('That is more than the cash in this drawer.');
  });
});

describe('[12 v1.6 (QA) R3-06, R3-09 (3)] delivery request cards say the reason in words', () => {
  it('a blacklist ask and a cash-once ask read the came-back reason; a rider short reads its reason', () => {
    expect(reasonText('wrong_address', { kind_label_key: 'alert.blacklist_request.card' })).toBe('Wrong address');
    expect(reasonText('customer_not_found', { kind_label_key: 'alert.blacklisted_cod.card' })).toBe('Customer not found');
    expect(reasonText('change_given', { kind_label_key: 'alert.rider_short.card' })).not.toBe('change_given');
    expect(reasonText('made_up', { kind_label_key: 'alert.blacklist_request.card' })).toBe('made_up'); // an unknown code as it is
  });
});

describe('02q §6.5: a guest’s call', () => {
  const row = (key: string) => ({ kind: 'guest_call', family: 'action', lock: { kind_label_key: `alert.guest_call.${key}`, table_code: 'T7' }, card: { kind_label_key: 'alert.guest_call.card', table_code: 'T7', details: { reason: 'Water' } } }) as never;
  it('the card says which one; an order that did not go keeps its words', () => {
    expect(['lock_shortcut', 'lock_bill', 'lock_dirty', 'lock'].map((k) => titleText(row(k)))).toEqual(['Guest is calling', 'Guest wants the bill', 'Clean it, guests are sitting', 'QR order did not go']);
  });
});
