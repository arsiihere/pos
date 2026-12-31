import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillPrint } from '../billing/contracts';
import { followCheckBill } from './check-bill';
import { DOC_CHECK_MS } from './follow';

// ⚠️ 08e QA P9-44: with the printer off the follow reads the job every 2 s, and each read showed "Not printed" again:
// the 4 s toast began anew each time and lay over the tabs and Send for up to half an hour.
describe('[05 v1.0.71 QA13-7; QA P9-44] the check bill follow says each state once', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('"Not printed" shows once however long the printer is off, then "printed" once', async () => {
    const job = (state: string, printer_name = 'Counter printer') => [{ job_id: 'J1', doc_kind: 'check', state, printer_name, last_error: null }] as unknown as BillPrint[];
    let now = job('waiting');
    const said: string[] = [];
    const stop = followCheckBill(
      { live: { subscribe: () => () => undefined }, toasts: { show: (x) => said.push(`${x.tone} ${x.text}`) } },
      { printed: true, job_id: 'J1', printer_name: 'Counter printer' },
      async () => now,
    );
    await vi.advanceTimersByTimeAsync(DOC_CHECK_MS * 3);
    now = job('failed');
    await vi.advanceTimersByTimeAsync(DOC_CHECK_MS * 10);
    expect(said).toHaveLength(2);
    expect(said[1]).toContain('Counter printer');
    // moved to another printer that is off as well: that is new
    now = job('failed', 'Bar printer');
    await vi.advanceTimersByTimeAsync(DOC_CHECK_MS * 5);
    expect(said).toHaveLength(3);
    expect(said[2]).toContain('Bar printer');
    now = job('printed', 'Bar printer');
    await vi.advanceTimersByTimeAsync(DOC_CHECK_MS * 5);
    expect(said).toHaveLength(4);
    expect(said[3]).toMatch(/^ok /);
    stop();
  });
});
