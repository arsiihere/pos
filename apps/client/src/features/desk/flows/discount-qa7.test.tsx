import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { DeskScreen, type DeskScreenProps } from '../DeskScreen';
import type { FixtureScenario } from '../testing/desk-fake';
import { createFlowsFixture, type FlowsFixtureDesk, type FlowsScenario } from '../testing/flows-fake';

// (helpers as desk-flows.test.tsx) lane U2 — 05 v1.0.43 DU-4, DU-15 – DU-19, DU-27 – DU-29: every state the flows frames draw (CHANGES §4 rows Split,
// Discount + approval, Paid today / reopen / give back, Mixed / card code, Petty / drawer, Return, Advances), on the
// PHASE 1 flows fixture (frames' data: 2:04 PM, Sana on the drawer, T7 Bilal Rs 6,624 / 5,996), English and Urdu.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(o: { scenario?: FixtureScenario; flows?: FlowsScenario; now?: number } = {}, over: Partial<DeskScreenProps> = {}): Promise<FlowsFixtureDesk> {
  if (o.now !== undefined) clock = o.now;
  const data = createFlowsFixture({ scenario: o.scenario ?? 'normal', now: clock, flows: o.flows ?? 'none' });
  m.render(
    <DeskScreen
      data={data}
      flows={data}
      online
      dayOpen
      now={() => clock}
      utcOffsetMs={PKT}
      drawerName="Counter 1"
      subscribeLive={() => () => undefined}
      {...over}
    />,
  );
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => $(sel)?.textContent ?? '';
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
const btn = (label: string, within = '') => {
  const b = $$(`${within} button`).find((x) => (x.textContent ?? '').includes(label));
  if (b === undefined) throw new Error(`no button "${label}"`);
  return b;
};
const tap = async (label: string, within = '') => {
  m.click(btn(label, within));
  await flush(8);
};
const type = async (el: HTMLInputElement | null, value: string) => {
  if (el === null) throw new Error('no input');
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(4);
};

// ⚠️ 05 v1.0.76 QA17-18 (MINOR, lead ruling): the Percent field takes the first typing — Zain tapped Percent and typed 10,
// it stayed 0 % (the tap left the focus on the Percent button; only a click in the number made it take keys)
describe('[05 v1.0.76 QA17-18] the discount number takes the first typing after Amount / Percent', () => {
  it('Percent tapped (the tap focuses the button) → the number field has the focus again', async () => {
    await desk();
    await open('T7');
    await tap('Discount', '.tk-sheet, .dk-acts');
    const pct = btn('Percent', '.tk-sheet .dk-seg');
    pct.focus();
    m.click(pct);
    await flush(8);
    expect(document.activeElement).toBe($('.tk-sheet .dk-in input'));
    const amt = btn('Amount', '.tk-sheet .dk-seg');
    amt.focus();
    m.click(amt);
    await flush(8);
    expect(document.activeElement).toBe($('.tk-sheet .dk-in input'));
  });
});

describe('[05 v1.0.59 QA7-17 (R7-17)] a discount with reason "Other" needs a note; a refusal is in discount words', () => {
  const pick = async (reason: string) => {
    await tap('Discount', '.dk-acts');
    await tap('Percent', '.tk-sheet .dk-seg');
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, '10');
    await tap(reason, '.tk-sheet .dk-reasons');
  };

  it('"Other" shows a note box and "Add a note"; Ask stays off until a note is typed; the note is sent', async () => {
    const fx = await desk();
    const sent: unknown[] = [];
    const real = fx.applyDiscount.bind(fx);
    fx.applyDiscount = async (p) => (sent.push(p), real(p));
    await open('T7');
    await pick('Other');
    expect($('[data-disc-note]')).not.toBeNull();
    expect(txt('.tk-sheet__f')).toContain('Add a note');
    expect($('[data-disc-ask]')!.getAttribute('aria-disabled')).toBe('true');
    m.click($('[data-disc-ask]'));
    await flush(6);
    expect(sent).toHaveLength(0);
    await type($('[data-disc-note]') as HTMLInputElement, 'Birthday');
    expect(txt('.tk-sheet__f')).not.toContain('Add a note');
    expect($('[data-disc-ask]')!.getAttribute('aria-disabled')).toBeNull();
    m.click($('[data-disc-ask]'));
    await flush(12);
    expect(sent).toEqual([expect.objectContaining({ reason_code: 'other', note: 'Birthday' })]);
  });

  it('another reason needs no note (no box)', async () => {
    await desk();
    await open('T7');
    await pick('Regular customer');
    expect($('[data-disc-note]')).toBeNull();
    expect($('[data-disc-ask]')!.getAttribute('aria-disabled')).toBeNull();
  });

  it('a refused discount reads "Discount not asked · why" — never "Not paid"', async () => {
    const fx = await desk();
    fx.applyDiscount = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'DISCOUNT_PENDING', details: {} } });
    await open('T7');
    await pick('Regular customer');
    m.click($('[data-disc-ask]'));
    await flush(12);
    const why = txt('.tk-sheet .dk-why--danger');
    expect(why.startsWith('Discount not asked · ')).toBe(true);
    expect(why).not.toContain('Not paid');
  });
});

// ⚠️ 05 v1.0.72 QA14-18 (MINOR): at 25 % the refusal "The most you can give is Rs 130" sat above the visible part of the
// dialog while the footer still said "Your role can give this discount". The refusal is the footer's line now (always
// in view), in place of "can give".
describe('[05 v1.0.72 QA14-18] the over-cap refusal is in the visible footer; it never says "can give"', () => {
  it('Give at 25 % → DISCOUNT_TOO_LARGE: the footer reads "The most you can give is Rs 130", not "Your role can give"', async () => {
    const fx = await desk({}, { discountRight: 'give' });
    fx.applyDiscount = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'DISCOUNT_TOO_LARGE', details: { max_minor: 13_000 } } });
    await open('T7');
    await tap('Discount', '.dk-acts');
    await tap('Percent', '.tk-sheet .dk-seg');
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, '25');
    await tap('Regular customer', '.tk-sheet .dk-reasons');
    expect(txt('.tk-sheet__f')).toContain('Your role can give this discount');
    m.click($('[data-disc-ask]'));
    await flush(12);
    const foot = txt('.tk-sheet__f');
    expect(foot).toContain('The most you can give is Rs 130');
    expect(foot).not.toContain('can give this discount');
    expect($$('.tk-sheet .dk-why--danger')).toHaveLength(1);
  });
});

// ⚠️ 05 v1.0.73 QA15-15 (MINOR): 25 % (Rs 700) could be typed with no warning and "New total" stayed blank — the cap was
// only checked on submit. The hub's preview refuses over the cap with max_minor: the sheet says "The most you can give
// is Rs N" as you type, Ask stays off, and New total shows the total at that most (never blank).
describe('[05 v1.0.73 QA15-15] the cap is checked as you type; New total is shown', () => {
  it('over the cap: "The most you can give is Rs 560" before any Ask, Ask off, New total = the typed amount refused', async () => {
    const fx = await desk();
    const asked: Array<{ kind: string; value: number }> = [];
    (fx as unknown as { discountPreview: unknown }).discountPreview = async (_ref: unknown, d: { kind: 'amount' | 'percent'; value: number }) => {
      asked.push(d);
      if (d.kind === 'percent' && d.value > 2_000) return { ok: false, error: { kind: 'api', status: 422, code: 'DISCOUNT_TOO_LARGE', details: { max_minor: 56_000 } } };
      return { ok: true, data: { total_minor: d.kind === 'amount' && d.value === 56_000 ? 600_000 : 610_000 } };
    };
    await open('T7');
    await tap('Discount', '.dk-acts');
    await tap('Percent', '.tk-sheet .dk-seg');
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, '25');
    await flush(8);
    expect(txt('.tk-sheet__f')).toContain('The most you can give is Rs 560');
    expect($('[data-disc-cap]')).not.toBeNull();
    await tap('Regular customer', '.tk-sheet .dk-reasons');
    expect($('[data-disc-ask]')!.getAttribute('aria-disabled')).toBe('true');
    // ⚠️ 05 v1.0.74 QA16-11: New total names the typed amount as refused — never the total at the cap
    expect(txt('.tk-sheet .dk-kv--b')).toContain('25% off · refused');
    expect(txt('.tk-sheet .dk-kv--b')).not.toContain('Rs 6,000');
    // under the cap: no warning, the hub's new total, Ask on
    await type($('.tk-sheet .dk-in input') as HTMLInputElement, '10');
    await flush(8);
    expect($('[data-disc-cap]')).toBeNull();
    expect(txt('.tk-sheet .dk-kv--b')).toContain('Rs 6,100');
    expect($('[data-disc-ask]')!.getAttribute('aria-disabled')).toBeNull();
  });
});
