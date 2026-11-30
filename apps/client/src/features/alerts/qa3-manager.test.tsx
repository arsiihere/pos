import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { Banners } from './Banner';
import { createAlertStore } from './store';
import { fakeTimers, recordingSink, view } from './test-fakes';

// 05 v1.0.50 QD-12 / QD-13 (DESK QA round 3, docs/reviews/05-desk-qa3.md): the request cards, results and toasts on
// the manager phone and the desk — each test replays QA's steps.

let m: Mounted | undefined;
afterEach(() => m?.unmount());

describe('[05 v1.0.50 QD-12, F32] the "Request approved" toast names the approver', () => {
  it('Sana asks, Imran approves: the request_result frame (by_name Imran) reaches the store, and its banner reads "by Imran"', () => {
    const timers = fakeTimers();
    const store = createAlertStore({ sink: recordingSink(timers), timers, alwaysOn: false });
    // the hub's request_result alert frame names who answered (01d v1.3.15 `by_name`) — QA saw 3/3 without it
    store.onAlert(
      view({
        alert_id: 'RR-1',
        kind: 'request_result',
        family: 'info',
        set: 'recipient',
        outcome: 'approved',
        by_name: 'Imran',
        lock: { kind_label_key: 'alert.request_result.lock', table_code: '12', point_code: null, requester_name: 'Sana' },
      }),
    );
    const row = store.snapshot().rows.find((r) => r.alert_id === 'RR-1')!;
    expect(row.by_name).toBe('Imran');
    m = mount();
    m.render(<Banners banners={[row]} nowMs={0} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    const b = m.container.querySelector('.abn')!;
    expect(b.querySelector('.ac__title b')!.textContent).toBe('Request approved');
    expect(b.querySelector('.ac__who')!.textContent).toBe('by Imran');
  });
});
