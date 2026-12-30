import { writeFileSync } from 'node:fs';
import { tableQrOf } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { startGuestDoor } from '../../src/guest';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { dump, normalDay } from './normal-day';

// 02q §5.3, §6.1; the owner, 30 Dec 2026: "The branch switch for QR ordering is OFF by default, and with it off nothing
// changes for dine-in, takeaway, the cash desk and the kitchen. Show me the test that proves it."

let hub: TestHub | undefined;
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined;
});

describe('[02q §5.3, §6.1] QR ordering is off until the owner switches it on', () => {
  it('off by default, twice: the branch has no table QR settings, and the hub opens no door for guests', async () => {
    const day = await normalDay();
    hub = day.hub;
    expect(branchConfig()!.table_qr).toBeUndefined();
    expect(tableQrOf(branchConfig()!).enabled).toBe(false);
    expect(await startGuestDoor(hub.app, hub.deps)).toBeNull();
  });

  it('a whole day of dine-in, takeaway, parking, the desk and the kitchen leaves nothing of QR behind: no visit, no phone, no guest on an order, no call', async () => {
    const day = await normalDay();
    hub = day.hub;
    const d = dump(day);
    if (process.env['DAY_DUMP'] !== undefined) writeFileSync(process.env['DAY_DUMP'], JSON.stringify(d, null, 1));
    expect(d['events']!.length).toBeGreaterThan(40);
    expect(d['bills']?.length ?? 0, Object.keys(d).join()).toBeGreaterThan(0);
    // `qr_bills` alone is kept always: which party of a table a bill is of (V-8b), a list of ids that no staff screen reads
    for (const t of Object.keys(d).filter((x) => /^(qr_|table_qr)/.test(x) && x !== 'qr_bills')) expect(d[t], t).toEqual([]);
    const said = Object.entries(d).flatMap(([t, rows]) => (t === 'migration_checksums' ? [] : rows)).join('\n');
    expect(said).not.toMatch(/guest_member_id|guest_units|wanted_g|suggested_from|guest_call|guest_order|visit_id|"unclaimed|table_qr/i);
  });
});
