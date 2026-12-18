import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import { ShellContext, type Shell } from '../../shell/hooks';
import { TOUCH_EVERY_MS } from './touch';
import { useTableOrdering } from './useTableOrdering';

// ⚠️ 02a v1.1.25 DN-78 (QA17-7): the free table's "ordering" presence the order screen takes before its first send —
// on at open and at the lock's Touch period, off on leaving (or the first send's seating); dropped offline.

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  vi.useRealTimers();
});
beforeEach(() => vi.useFakeTimers());

function Probe({ table_id }: { table_id: string | null }) {
  useTableOrdering(table_id);
  return null;
}

function shellOf(online: boolean) {
  const marks: Array<{ table_id: string; on: boolean }> = [];
  const shell = {
    online,
    tables: {
      markTableOrdering: async (p: { table_id: string; on: boolean }) => {
        marks.push(p);
        return { ok: true as const, data: { ordering: p.on } };
      },
    },
  } as unknown as Shell;
  return { shell, marks };
}

function show(shell: Shell, table_id: string | null) {
  return (
    <ShellContext.Provider value={shell}>
      <Probe table_id={table_id} />
    </ShellContext.Provider>
  );
}

describe('[02a v1.1.25 DN-78 · QA17-7] useTableOrdering', () => {
  it('on at open, again each Touch period (the lock heartbeat), off on leaving', async () => {
    const { shell, marks } = shellOf(true);
    m = mount();
    m.render(show(shell, 'TB-T1'));
    await flush();
    expect(marks).toEqual([{ table_id: 'TB-T1', on: true }]);
    vi.advanceTimersByTime(TOUCH_EVERY_MS);
    expect(marks).toEqual([
      { table_id: 'TB-T1', on: true },
      { table_id: 'TB-T1', on: true },
    ]);
    m.unmount();
    m = null;
    expect(marks.at(-1)).toEqual({ table_id: 'TB-T1', on: false });
    vi.advanceTimersByTime(TOUCH_EVERY_MS * 3);
    expect(marks).toHaveLength(3);
  });

  it('the first send seats the table (table_id → null): off, and nothing more', async () => {
    const { shell, marks } = shellOf(true);
    m = mount();
    m.render(show(shell, 'TB-T1'));
    await flush();
    m.render(show(shell, null));
    expect(marks).toEqual([
      { table_id: 'TB-T1', on: true },
      { table_id: 'TB-T1', on: false },
    ]);
    vi.advanceTimersByTime(TOUCH_EVERY_MS * 2);
    expect(marks).toHaveLength(2);
  });

  it('offline: nothing is sent (never queued)', async () => {
    const { shell, marks } = shellOf(false);
    m = mount();
    m.render(show(shell, 'TB-T1'));
    await flush();
    vi.advanceTimersByTime(TOUCH_EVERY_MS * 2);
    expect(marks).toEqual([]);
  });
});
