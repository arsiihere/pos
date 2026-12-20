import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

const NOW = Date.UTC(2026, 10, 28, 9, 4);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

// ⚠️ 12 v1.6 (QA) bug 11, desk path (05 DB-13): QA's Cash desk showed Cash and Card greyed "—" with only "Can't close
// yet" on the row and no reason — the hub's row said why (`block_reasons` `mode_tax_not_set`: the branch's cash mode
// has no tax rate), the pay column never did. It now names the setup gap.
describe('[12 v1.6 (QA) bug 11] a bill the setup keeps from closing says why in the pay column', () => {
  it('mode_tax_not_set → "Cash tax rate not set — ask the owner"; fiscal_not_ready → "Tax office link not ready — ask the owner"', async () => {
    for (const [reason, text] of [
      ['mode_tax_not_set', 'Cash tax rate not set — ask the owner'],
      ['fiscal_not_ready', 'Tax office link not ready — ask the owner'],
    ] as const) {
      const base = createFixtureDesk({ now: NOW });
      const data = {
        ...base,
        async openBills() {
          const r = await base.openBills();
          return r.ok ? { ok: true as const, data: { ...r.data, bills: r.data.bills.map((b) => (b.identifier === 'T7' ? { ...b, block_reasons: [reason] } : b)) } } : r;
        },
      };
      m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
      await flush(8);
      const t7 = [...m.container.querySelectorAll<HTMLElement>('.dk-row')].find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!;
      m.click(t7);
      await flush(6);
      expect(m.container.querySelector('.dk-pay')!.textContent, reason).toContain(text);
      m.unmount();
      m = mount();
    }
  });
});
