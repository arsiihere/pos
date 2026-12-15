import { describe, expect, it, vi } from 'vitest';
import { createFifoMutex } from '../../src/owner-view/mutex.js';

// 07 v0.9.3 §6.2, §7.2 (N-3): one FIFO mutex shared by the worker's push and the reset route — a queue, not a shared
// promise: waiters get it in arrival order, each runs on its own, and a waiter past its bound leaves the queue.
describe('07 owner sync FIFO mutex (§6.2, N-3)', () => {
  it('runs holders one at a time, in arrival order', async () => {
    const m = createFifoMutex();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const first = m.run(1_000, () => new Promise<void>((r) => { order.push('a:start'); releaseFirst = () => { order.push('a:end'); r(); }; }));
    const second = m.run(1_000, async () => { order.push('b'); });
    const third = m.run(1_000, async () => { order.push('c'); });
    await Promise.resolve();
    expect(order).toEqual(['a:start']);
    releaseFirst();
    await Promise.all([first, second, third]);
    expect(order).toEqual(['a:start', 'a:end', 'b', 'c']);
  });

  it('a waiter past its bound gets { timed_out } and never runs; the queue goes on', async () => {
    vi.useFakeTimers();
    try {
      const m = createFifoMutex();
      let release!: () => void;
      const held = m.run(60_000, () => new Promise<void>((r) => (release = r)));
      const ran: string[] = [];
      const late = m.run(25_000, async () => { ran.push('late'); });
      const next = m.run(60_000, async () => { ran.push('next'); return 7; });
      await vi.advanceTimersByTimeAsync(25_000);
      await expect(late).resolves.toEqual({ timed_out: true });
      release();
      await held;
      await expect(next).resolves.toEqual({ timed_out: false, value: 7 });
      expect(ran).toEqual(['next']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a holder that throws releases the mutex and the error reaches its caller', async () => {
    const m = createFifoMutex();
    await expect(m.run(1_000, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(m.run(1_000, async () => 1)).resolves.toEqual({ timed_out: false, value: 1 });
  });
});
