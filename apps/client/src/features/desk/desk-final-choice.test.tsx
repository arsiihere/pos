// ⚠️ 05 v1.0.101 FB-t7 / v1.0.103 FB-12 (desk): the "Final with PRA" / "Final bill" choice above Paid sends `fiscalize`
// on the close; an older hub (no `final_choice`) shows no choice and sends no field.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { FinalChoiceView, FiscalStatusView } from '../billing/contracts';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const PKT = 5 * 3_600_000;
let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
  try {
    localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700;
};
const fiscal = (final_choice?: FinalChoiceView): FiscalStatusView => ({
  jurisdiction_id: 'pk-pb',
  adapter_key: 'pra',
  environment: 'production',
  adapter_health: 'ok',
  last_success_at: NOW - 60_000,
  pending_count: 0,
  oldest_pending_age_ms: null,
  rejected_count: 0,
  catch_up_window_ms: null,
  stuck: false,
  token_missing: [],
  tokens: [],
  ...(final_choice === undefined ? {} : { final_choice }),
});
const FC: FinalChoiceView = { available: true, authority: 'PRA', by_order_type: { dine_in: true, takeaway: true, parking: true, delivery: true }, override: 'allowed', no_code_mode_ids: [] };

async function payCash(fc: FinalChoiceView | undefined, tap?: 'bill' | 'authority') {
  const data = createFixtureDesk({ now: NOW });
  data.fiscalStatus = async () => ({ ok: true, data: fiscal(fc) });
  const sent: Array<Record<string, unknown>> = [];
  const close = data.closeSplit.bind(data);
  data.closeSplit = async (x) => (sent.push(x as Record<string, unknown>), close(x));
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
  await flush(8);
  await open('T7');
  await press('/');
  m.click($$('.tk-notes button')[0]);
  await flush(4);
  if (tap !== undefined) {
    m.click($(`[data-final="${tap}"]`));
    await flush(2);
  }
  return { sent, data };
}

describe('[05 FB-t7 desk] Final with PRA / Final bill above Paid', () => {
  it('the default (Final with PRA) is picked; Paid sends fiscalize: true', async () => {
    const { sent } = await payCash(FC);
    expect($('[data-final="authority"]')!.getAttribute('aria-checked')).toBe('true');
    expect($('[data-final="bill"]')!.getAttribute('aria-checked')).toBe('false');
    m.click($('.dk-paid'));
    await flush(12);
    expect(sent.at(-1)).toMatchObject({ fiscalize: true });
  });

  it('tapping Final bill sends fiscalize: false', async () => {
    const { sent } = await payCash(FC, 'bill');
    m.click($('.dk-paid'));
    await flush(12);
    expect(sent.at(-1)).toMatchObject({ fiscalize: false });
  });

  it('05-Q4: cash has no PRA code → Final with PRA greyed with its reason, Final bill picked', async () => {
    const { sent } = await payCash({ ...FC, no_code_mode_ids: ['cash'] });
    const pra = $('[data-final="authority"]')!;
    expect(pra.getAttribute('aria-disabled')).toBe('true');
    expect(pra.textContent).toContain('This payment has no PRA code');
    expect($('[data-final="bill"]')!.getAttribute('aria-checked')).toBe('true');
    m.click($('.dk-paid'));
    await flush(12);
    expect(sent.at(-1)).toMatchObject({ fiscalize: false });
  });

  it('an older hub (no final_choice): no choice shown, the close carries no fiscalize', async () => {
    const { sent } = await payCash(undefined);
    expect($('[data-final-choice]')).toBeNull();
    m.click($('.dk-paid'));
    await flush(12);
    expect(sent.length).toBeGreaterThan(0);
    expect('fiscalize' in sent.at(-1)!).toBe(false);
  });
});
