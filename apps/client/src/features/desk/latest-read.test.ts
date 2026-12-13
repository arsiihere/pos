import { describe, expect, it } from 'vitest';
import { latestRead } from './latest-read';

describe('[05 v1.0.90 IQ25-2] latestRead: the newest-started read wins', () => {
  it('drops an answer that started before the last applied one (slow old read after a fast new read)', () => {
    const l = latestRead();
    const old = l.start();
    const neu = l.start();
    expect(l.fresh(neu)).toBe(true);
    expect(l.fresh(old)).toBe(false);
  });
  it('applies answers that come back in order', () => {
    const l = latestRead();
    const a = l.start();
    expect(l.fresh(a)).toBe(true);
    const b = l.start();
    expect(l.fresh(b)).toBe(true);
  });
  it('applies an older read when no newer one has answered yet', () => {
    const l = latestRead();
    const a = l.start();
    l.start();
    expect(l.fresh(a)).toBe(true);
  });
});
