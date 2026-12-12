import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { NOW, requestRow } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { AnswerOutcome, AnswerSender, HubLink } from './answer';
import { AnswerSheet, DONE_MS } from './AnswerSheet';
import { PhoneApprovals } from '../desk/devices/PhoneApprovals';
import { FAKE_PHONE_REQUESTS } from '../desk/testing/devices-fake';

// ⚠️ 01d v1.3.37 QA24-3 (docs/reviews/00-qa24.md): Open on a request card showed Approve / Reject and the dialog went at
// once — the earlier request's sheet, closed before its answer came back, set its "Approved / Rejected" close timer late
// and that timer closed the sheet open by then. The class: a late outcome of one request never closes or resets the
// sheet of another (AnswerSheet; the phone's Requests card, PhoneApprovals). Both answer screens are covered here.

let m: Mounted;
afterEach(() => {
  m?.unmount();
  vi.useRealTimers();
});

const link: HubLink = { isUp: () => true, subscribe: () => () => {} };
const OK: AnswerOutcome = { ok: true, result: { alert_id: 'A', decision: 'reject', answered_at: NOW } as never };

/** a sender whose answers come back when the test says so */
function lateSender() {
  const waiting: Array<(o: AnswerOutcome) => void> = [];
  const sender = {
    canSend: () => true,
    answer: () => new Promise<AnswerOutcome>((resolve) => waiting.push(resolve)),
  } as unknown as AnswerSender;
  return { sender, release: (o: AnswerOutcome = OK) => waiting.shift()?.(o) };
}

describe('[01d v1.3.37 QA24-3] a late answer never closes another request', () => {
  it('AnswerSheet: closed before its answer came back → no close timer, onClose never called (fail first: called at DONE_MS)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { sender, release } = lateSender();
    const onClose = vi.fn();
    m = mount();
    m.render(
      <AnswerSheet
        row={requestRow({ alert_id: 'A', needs_pin: 'never' })}
        canAnswer
        me={{ staffId: 'S-IMRAN', name: 'Imran' }}
        sender={sender}
        link={link}
        nowMs={NOW}
        utcOffsetMs={0}
        sheet={false}
        onClose={onClose}
        onToast={() => undefined}
      />,
    );
    m.click(m.button('Approve'));
    await flush(2);
    m.unmount(); // the person closed it (Escape, a tap outside) before the hub answered
    release();
    await flush(4);
    act(() => void vi.advanceTimersByTime(DONE_MS * 2));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('PhoneApprovals: card C opened while card A’s answer is on its way → C stays on screen (fail first: B), A leaves the list', async () => {
    const { sender, release } = lateSender();
    // three waiting: A on screen, then Imran opens C (the last) — without the fix A's answer put B on screen
    const rows = [...FAKE_PHONE_REQUESTS, { ...FAKE_PHONE_REQUESTS[0]!, alert_id: 'alert-discount-t9', bill: { order_type: 'dine_in' as const, identifier: 'T9', place_name: null } }].map((r) => ({ ...r, needs_pin: false }));
    m = mount();
    m.render(<PhoneApprovals requests={rows} sender={sender} link={link} meName="Imran" utcOffsetMs={0} inboxCount={0} onBack={() => undefined} onInbox={() => undefined} />);
    await flush(2);
    const shown = () => m.container.querySelector('.ph-card[data-alert-id]:not([data-mini])')?.getAttribute('data-alert-id');
    const first = shown();
    expect(first).toBe(rows[0]!.alert_id);
    m.click(m.button('Say no'));
    await flush(1);
    // while A's answer is on its way, Imran opens B (the mini card under it)
    m.click(m.container.querySelector<HTMLElement>(`.dk-u4-mini[data-alert-id="${rows[2]!.alert_id}"]`)!);
    await flush(2);
    expect(shown()).toBe(rows[2]!.alert_id);
    release();
    await flush(4);
    expect(shown(), 'B is still the card on screen').toBe(rows[2]!.alert_id);
    expect(m.container.querySelector(`[data-alert-id="${rows[0]!.alert_id}"]`), 'A left the list').toBeNull();
  });
});
