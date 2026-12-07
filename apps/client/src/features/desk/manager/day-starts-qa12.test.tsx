// ⚠️ 05 v1.0.70 QA12-16: after Start day the phone leaves "Day … closed · printing" — the day close is keyed on the
// day starts this screen saw (closed → open), never on every change
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { useDayStarts } from './ManagerRoute';

let seen: number[] = [];
let started = 0;
function Probe({ day }: { day: string }) {
  seen.push(useDayStarts(day, () => void started++));
  return null;
}

describe('[05 v1.0.70 QA12-16] a day started leaves the closed screen', () => {
  let m: Mounted | null = null;
  afterEach(() => {
    m?.unmount();
    m = null;
    seen = [];
    started = 0;
  });
  it('open → closed keeps the key (the done screen stays); closed → open bumps it once', async () => {
    m = mount();
    m.render(<Probe day="open" />);
    m.render(<Probe day="closed" />);
    await flush(2);
    expect(seen.at(-1)).toBe(0);
    m.render(<Probe day="open" />);
    await flush(2);
    expect(seen.at(-1)).toBe(1);
    expect(started).toBe(1);
  });
});
