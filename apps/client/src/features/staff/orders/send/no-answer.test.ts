import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerWithin, SEND_ANSWER_MS } from './no-answer';

// ⚠️ 02b v1.0.47 DN-B51 (QA13-2): a send never waits on the hub forever
describe('[02b v1.0.47 DN-B51] answerWithin', () => {
  afterEach(() => vi.useRealTimers());
  it('≤ 10 s', () => expect(SEND_ANSWER_MS).toBeLessThanOrEqual(10_000));
  it('a request that never settles reads as no answer (network) after the window', async () => {
    vi.useFakeTimers();
    const out = answerWithin(new Promise<never>(() => undefined), 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(out).resolves.toEqual({ ok: false, error: { kind: 'network' } });
  });
  it('an answer in time is passed through', async () => {
    await expect(answerWithin(Promise.resolve({ ok: true as const, data: 1 }), 1_000)).resolves.toEqual({ ok: true, data: 1 });
  });
});
