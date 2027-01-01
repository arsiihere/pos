import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { HubResult } from '../../api/hub-admin';
import { setLanguage } from '../../i18n';
import { lost, ok, refused, setValue, shellFor } from '../inventory/test-fixtures';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { CustomersScreen } from './CustomersScreen';

// 13 v1.3 §8, 12r v0.10 §6.8 (12r-plan 5.1): Manager tools → Customers: search, and the archive with its confirm.

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
  document.querySelectorAll('.dlg, .scrim').forEach((x) => x.remove());
});

const OMAR = { customer_id: 'C1', name: 'Omar', primary_phone: '03001234567', blacklisted: false, orders_count: 3 };
const BAD = { customer_id: 'C2', name: null, primary_phone: '03009999999', blacklisted: true, orders_count: 1 };
const paged = (items: unknown[], next_cursor: string | null = null) => ok({ data: { items }, next_cursor });

async function open(pages: Array<HubResult<unknown>>, answers: Array<HubResult<unknown>> = []) {
  const asked: string[] = [];
  const sent: Array<{ name: string; payload: unknown; id: string }> = [];
  const onBack = vi.fn();
  const api = {
    page: async (path: string) => (asked.push(path), pages.shift() ?? paged([])),
    command: async (name: string, payload: unknown, o: { commandId: string }) => (sent.push({ name, payload, id: o.commandId }), answers.shift() ?? ok({ changed: true })),
  };
  m.render(
    <ShellContext.Provider value={{ ...shellFor(), api } as unknown as Shell}>
      <CustomersScreen onBack={onBack} />
    </ShellContext.Provider>,
  );
  await flush();
  return { asked, sent, onBack };
}
const body = () => document.body.textContent ?? '';
const button = (text: string): HTMLButtonElement => {
  const b = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((x) => x.textContent === text).at(-1);
  if (b === undefined) throw new Error(`no button "${text}"`);
  return b;
};
const tap = async (text: string) => {
  await act(async () => button(text).click());
  await flush();
};
const find = async (q: string) => {
  setValue(document.querySelector('[name="q"]'), q);
  await tap('Search');
};

describe('[13 v1.3 §8] Manager tools → Customers', () => {
  it('searches by name or number; too little typed asks for more; the next page goes on with what was asked', async () => {
    const h = await open([paged([OMAR], 'CUR'), paged([BAD])]);
    await find('O');
    expect(h.asked).toEqual([]);
    expect(body()).toContain('Type at least 2 letters');
    await find(' Om ');
    expect(h.asked).toEqual(['/queries/customer-search?q=Om']);
    setValue(document.querySelector('[name="q"]'), 'other');
    await tap('Show more');
    expect(h.asked[1]).toBe('/queries/customer-search?q=Om&cursor=CUR');
    const rows = [...document.querySelectorAll('[data-customer]')].map((x) => x.textContent);
    expect(rows[0]).toContain('Omar03001234567 · 3 orders');
    expect(rows[1]).toContain('No name03009999999 · 1 orderBlacklisted');
  });

  it('the confirm names what is erased, what stays and that it cannot be undone; it waits for a reason; then the row is gone', async () => {
    const h = await open([paged([OMAR])]);
    await find('Omar');
    await tap('Archive…');
    for (const words of ['Archive Omar?', 'the address on each delivery', 'pictures of payments at the door', 'the name and number on old orders and in the hub’s log', 'up to 30 days', 'This cannot be undone.']) expect(body()).toContain(words);
    expect(button('Archive for good').disabled).toBe(true);
    await tap('The customer asked');
    await tap('Archive for good');
    expect(h.sent).toEqual([{ name: 'ArchiveCustomer', payload: { customer_id: 'C1', reason: 'privacy_request' }, id: expect.any(String) }]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-customer]')).toBeNull();
    expect(body()).toContain('The customer is archived.');
  });

  it('a refusal says what to finish first and the dialog stays; no answer → the same command again; Cancel sends nothing', async () => {
    const h = await open([paged([OMAR])], [refused(409, 'CUSTOMER_HAS_OPEN_DELIVERY'), lost, ok({ changed: true })]);
    await find('Omar');
    await tap('Archive…');
    await tap('Cancel');
    expect(h.sent).toEqual([]);
    await tap('Archive…');
    await tap('Saved twice');
    await tap('Archive for good');
    expect(body()).toContain('is not finished. Finish it first.');
    await tap('Archive for good');
    await tap('Archive for good');
    expect(h.sent[1]!.id).not.toBe(h.sent[0]!.id);
    expect(h.sent[2]!.id).toBe(h.sent[1]!.id);
    expect(body()).toContain('The customer is archived.');
  });

  it('[12r QA R-59] a blacklisted customer: taken off with a note that is required; no answer → the same command again; then Archive works', async () => {
    const h = await open([paged([OMAR, BAD])], [refused(403, 'PERMISSION_DENIED'), lost, ok({ changed: true, lifted: 2 }), ok({ changed: true })]);
    await find('Om');
    expect([...document.querySelectorAll('[data-customer]')].map((x) => [...x.querySelectorAll('button')].map((b) => b.textContent))).toEqual([['Archive…'], ['Take off the blacklist', 'Archive…']]);
    await tap('Take off the blacklist');
    expect(body()).toContain('Take No name off the blacklist?');
    expect(button('Take off the blacklist').disabled).toBe(true);
    setValue(document.querySelector('[name="lift-note"]'), '   ');
    expect(button('Take off the blacklist').disabled).toBe(true);
    setValue(document.querySelector('[name="lift-note"]'), ' wrong number ');
    for (let i = 0; i < 3; i++) await act(async () => document.querySelector<HTMLButtonElement>('[role="dialog"] .btn--primary')!.click()).then(() => flush());
    const lifts = h.sent as Array<{ name: string; payload: { lift_id: string }; id: string }>;
    expect(lifts.map((x) => x.name)).toEqual(['LiftCustomerBlacklist', 'LiftCustomerBlacklist', 'LiftCustomerBlacklist']);
    expect(lifts[0]!.payload).toEqual({ customer_id: 'C2', lift_id: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/), note: 'wrong number' });
    expect(lifts[1]!.id).not.toBe(lifts[0]!.id);
    expect([lifts[2]!.id, lifts[2]!.payload.lift_id]).toEqual([lifts[1]!.id, lifts[1]!.payload.lift_id]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-customer="C2"]')!.textContent).not.toContain('Blacklisted');
    expect(body()).toContain('No name is off the blacklist.');
    await tap('Archive…');
    await tap('Saved twice');
    await tap('Archive for good');
    expect(h.sent.at(-1)).toMatchObject({ name: 'ArchiveCustomer', payload: { customer_id: 'C2' } });
  });

  it('in Urdu every word is there', async () => {
    setLanguage('ur');
    await open([]);
    expect(body()).toContain('کسٹمرز');
    expect(body()).not.toMatch(/cust\./);
  });
});
