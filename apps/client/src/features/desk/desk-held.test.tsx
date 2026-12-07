import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.53 S6b (02b v1.0.38; lead 2026-12-01, QA4 R4-4): Counter 2 sees T14 with the held Paye — on the bill (in
// the total), marked "Held"; the desk can Send it to the kitchen; a paid bill never shows a held line.

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const PKT = 5 * 3_600_000;
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

describe('[05 v1.0.53 S6b] a held round on the desk', () => {
  it('QA: T14 (here T7) with a held Paye Rs 650 — the line reads "Held", it is on the bill, a banner offers "Send to kitchen" → SendHeldOrder, the tag goes', async () => {
    const data = createFixtureDesk({ now: NOW });
    const b = data.internals().find({ seating_id: 'seat-T7' })!;
    b.lines.push([1, 'Held Paye', 650, 'held']); // T7's own lines already have a Paye: a name of its own
    m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={PKT} drawerName="Counter 2" />);
    await flush(8);
    m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(8);
    const paye = $$('.dk-ln').find((l) => l.textContent?.includes('Held Paye'))!;
    expect(paye.querySelector('.tk-chip')?.textContent).toBe('Held');
    expect(paye.textContent).toContain('Rs 650');
    expect($('[data-held-banner]')!.textContent).toContain('Held on the bill — not sent to the kitchen');
    m.click($('[data-send-held]'));
    await flush(10);
    expect(data.sent().filter((x) => x.type === 'SendHeldOrder').map((x) => x.payload)).toEqual([{ order_id: 'bill-seat-T7-held' }]);
    expect($('[data-held-banner]')).toBeNull();
    expect($$('.dk-ln').find((l) => l.textContent?.includes('Held Paye'))!.querySelector('.tk-chip')).toBeNull();
  });
});
