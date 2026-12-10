import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN, NOW, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { INBOX_HOLD_MS, Inbox } from './Inbox';

// ⚠️ 01d v1.3.31 (QA19-6): new notices pushed in at the top of the Pass Inbox, so a tap on Token 3's Answer opened T4's.
// For 1 s after a tap the open list keeps its order; a new card goes after the held ones, then the list re-sorts.

let m: Mounted;
afterEach(() => {
  m?.unmount();
  vi.useRealTimers();
});

const notice = (id: string, at: number, table: string) =>
  row({ alert_id: id, kind: 'line_not_started', family: 'action', raised_at: at, lock: { kind_label_key: 'alert.line_not_started.lock', table_code: table, point_code: null, requester_name: null } });

const order = () => [...m.container.querySelectorAll('[data-alert]')].map((e) => e.getAttribute('data-alert'));

describe('[01d v1.3.31 QA19-6] the Inbox list holds still under the finger', () => {
  it('a notice that arrives within 1 s of a tap goes after the held cards; after 1 s the list takes its order again', () => {
    vi.useFakeTimers();
    const a = notice('A', NOW - 3 * MIN, 'T3');
    const b = notice('B', NOW - 2 * MIN, 'T5');
    const draw = (rows: ReturnType<typeof notice>[]) =>
      m.render(<Inbox rows={rows} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => undefined} />);
    m = mount();
    draw([a, b]);
    const before = order();
    act(() => {
      m.container.querySelector('main')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    const c = notice('C', NOW, 'T4');
    draw([a, b, c]);
    expect(order().slice(0, before.length)).toEqual(before);
    expect(order()).toContain('C');
    act(() => {
      vi.advanceTimersByTime(INBOX_HOLD_MS + 10);
    });
    draw([a, b, c]);
    const free = order();
    m.unmount();
    m = mount();
    draw([a, b, c]);
    expect(free).toEqual(order());
  });
});
