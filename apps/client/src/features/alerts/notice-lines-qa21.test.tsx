import { afterEach, describe, expect, it } from 'vitest';
import { NOW, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { NoticeSheet } from './AnswerSheet';

// ⚠️ 03a v1.2.22 / 01d v1.3.32 (QA21-8, MINOR): "Handi: 4 lines not started · 11 min" › Answer showed only "When" and
// Close. The station notice carries its lines; the sheet lists each table and item with its count.

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

describe('[QA21-8] the station notice’s Answer names its tables and items', () => {
  it('lists "T5 · Garlic Naan ×2", "T7 · Halwa Puri ×1" … after the time', () => {
    const notice = row({
      alert_id: 'N-ST',
      kind: 'station_not_started',
      family: 'action',
      lock: { kind_label_key: 'alert.station_not_started.lock', table_code: null, point_code: null, requester_name: null },
      card: {
        kind_label_key: 'alert.station_not_started.card',
        table_code: null,
        point_code: null,
        requester_name: null,
        device_name: null,
        details: {
          station_name: 'Handi',
          quantity: 4,
          minutes_late: 11,
          lines: [
            { name: 'T5 · Garlic Naan', quantity: 2, state: 'added' },
            { name: 'T7 · Halwa Puri', quantity: 1, state: 'added' },
            { name: '#4 · Paye', quantity: 1, state: 'added' },
          ],
        },
      },
      raised_at: NOW,
    });
    m = mount();
    m.render(<NoticeSheet row={notice} utcOffsetMs={0} sheet onClose={() => undefined} />);
    const facts = [...m.container.querySelectorAll('.fact')].map((f) => f.textContent);
    expect(facts).toEqual(['When2:04 PM', 'T5 · Garlic Naan×2', 'T7 · Halwa Puri×1', 'Token 4 · Paye×1']);
  });
});
