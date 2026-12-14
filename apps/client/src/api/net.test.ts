import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLatest, createReadHealth, pollEvery, withTimeout } from './net';

// ⚠️ 00 v1.16 §8.7 (QA14 NET): the shared request primitives.

afterEach(() => vi.useRealTimers());

/** a fetch that answers only when told to, and fails when its signal aborts (as the browser's does) */
function pendingFetch() {
  const calls: Array<{ url: string; signal: AbortSignal | undefined; answer: (r: Response) => void }> = [];
  const fetch = (url: string, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init?.signal ?? undefined;
      calls.push({ url, signal, answer: resolve });
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  return { fetch, calls };
}

describe('[00 v1.16 CR-1] withTimeout', () => {
  it('aborts a request with no answer after 10 s', async () => {
    vi.useFakeTimers();
    const f = pendingFetch();
    const timed = withTimeout(f.fetch);
    const answer = timed('/queries/shift').then(
      () => 'answered',
      (e: unknown) => (e as Error).name,
    );
    await vi.advanceTimersByTimeAsync(9_999);
    expect(f.calls[0]!.signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls[0]!.signal!.aborted).toBe(true);
    expect(await answer).toBe('AbortError');
  });

  it('passes the caller signal on: the caller aborts first', async () => {
    const f = pendingFetch();
    const own = new AbortController();
    const answer = withTimeout(f.fetch)('/q', { signal: own.signal }).catch((e: unknown) => (e as Error).name);
    own.abort();
    expect(await answer).toBe('AbortError');
  });
});

describe('[00 v1.16 CR-6] read health', () => {
  it('is ok until a read gets no answer, then ok again on the next answer; listeners hear each change once', () => {
    const h = createReadHealth();
    const heard: boolean[] = [];
    h.subscribe(() => heard.push(h.ok()));
    expect(h.ok()).toBe(true);
    h.report(true);
    h.report(false);
    h.report(false);
    expect(h.ok()).toBe(false);
    h.report(true);
    expect(h.ok()).toBe(true);
    expect(heard).toEqual([false, true]);
  });
});

describe('[00 v1.16 CR-5] createLatest', () => {
  it('a newer ticket aborts the older one, and only the newest is current', () => {
    const latest = createLatest();
    const a = latest.next();
    const b = latest.next();
    expect(a.signal.aborted).toBe(true);
    expect(a.current()).toBe(false);
    expect(b.current()).toBe(true);
    latest.abort();
    expect(b.current()).toBe(false);
    expect(b.signal.aborted).toBe(true);
  });
});

describe('[00 v1.16 CR-10] pollEvery', () => {
  it('skips a tick while the last poll is still in flight, slows to once a minute while hidden, reads at once on visible', async () => {
    vi.useFakeTimers();
    let hidden = false;
    let inFlight: (() => void) | null = null;
    let polls = 0;
    const visible = new Set<() => void>();
    const stop = pollEvery(
      () =>
        new Promise<void>((resolve) => {
          polls += 1;
          inFlight = resolve;
        }),
      10_000,
      { isHidden: () => hidden, onVisible: (fn) => (visible.add(fn), () => visible.delete(fn)) },
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(polls).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000); // still in flight: skipped
    expect(polls).toBe(1);
    inFlight!();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(polls).toBe(2);
    inFlight!();
    hidden = true;
    await vi.advanceTimersByTimeAsync(50_000);
    expect(polls).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000); // a minute since the last poll
    expect(polls).toBe(3);
    inFlight!();
    await vi.advanceTimersByTimeAsync(0);
    hidden = false;
    for (const fn of visible) fn();
    await vi.advanceTimersByTimeAsync(0);
    expect(polls).toBe(4);
    stop();
    inFlight!();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(polls).toBe(4);
  });

  it('[IQ26-1] turning visible while a poll from the hidden time is in flight reads once more when it ends', async () => {
    vi.useFakeTimers();
    let hidden = true;
    const ends: (() => void)[] = [];
    const visible = new Set<() => void>();
    const stop = pollEvery(() => new Promise<void>((resolve) => void ends.push(resolve)), 10_000, {
      isHidden: () => hidden,
      onVisible: (fn) => (visible.add(fn), () => visible.delete(fn)),
      hiddenMs: 10_000,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ends).toHaveLength(1);
    hidden = false;
    for (const fn of visible) fn();
    await vi.advanceTimersByTimeAsync(0);
    // never the hidden-time poll's answer for the read asked on visible: one more read once it ends
    expect(ends).toHaveLength(1);
    ends[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(2);
    ends[1]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(ends).toHaveLength(2);
    stop();
  });
});
