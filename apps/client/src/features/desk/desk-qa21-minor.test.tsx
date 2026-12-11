import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk, type FixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.81 QA21 minors / NITs (docs/reviews/00-qa21.md, lead ruling 11 Dec, lane D desk): one test per item.
// Each failed before its fix.

const NOW = Date.UTC(2026, 11, 10, 9, 4);
const PKT = 5 * 3_600_000;

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(tweak: (d: FixtureDesk) => void = () => undefined): Promise<FixtureDesk> {
  const data = createFixtureDesk({ now: NOW });
  tweak(data);
  m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={PKT} drawerName="Counter 1" />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);

describe('[05 v1.0.81 QA21-35] "Bills · my shift" counts bills, not receipts', () => {
  it('a bill split in 2 is 1 bill on the strip (paid_bills_count), as the day report counts it', async () => {
    await desk((d) => {
      const shift = d.shift.bind(d);
      d.shift = async () => {
        const r = await shift();
        return r.ok ? { ok: true, data: { ...r.data, bills_count: 2, paid_bills_count: 1 } } : r;
      };
    });
    expect($('.dk-take')!.textContent).toContain('Bills · my shift1');
    expect($('.dk-take')!.textContent).not.toContain('Bills · my shift2');
  });
});
