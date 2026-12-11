import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, type ReactElement } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import type { DeskBill } from './data/types';
import { DiscountSheet } from './flows/Discount';
import { ReopenSheet, ReturnSheet } from './flows/Paid';
import { RemoveReasonDialog } from './flows/Payments';
import { DrawerDialog } from './flows/Petty';
import { CarryDialog } from './manager/DayClose';
import { NotReceivedDialog } from './manager/parts';
import { noteNeeded, noteReady } from './reason-note';
import { createFixtureDesk } from './testing/desk-fake';
import { createFlowsFixture } from './testing/flows-fake';

// ⚠️ 05 v1.0.88 QA24 desk rows (docs/reviews/00-qa24.md "Lead rulings" 12 Dec): QA23-8 (the counter), QA24-12, -14, -16.

const NOW = Date.UTC(2026, 10, 28, 9, 4);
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
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const nothing = () => undefined;

async function t7(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('no T7');
  return r.data;
}

// ------------------------------------------------------------------------------------------------ QA24-12

/** the sheet's reason button whose text is `text` */
const reason = (text: string | RegExp) => $$('button').find((b) => (typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? '')));
const setValue = (el: HTMLInputElement | null, value: string) => {
  if (el === null) throw new Error('no input');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const typeNote = (text: string) => setValue($('[data-note-field] input') as HTMLInputElement | null, text);
const labelOf = () => $('[data-note-label]')?.textContent ?? null;
const off = (el: HTMLElement | null | undefined) => el?.getAttribute('aria-disabled') === 'true';

/**
 * One sheet's check: "Other" → "Note (required)" + why, the ask button off until a note is typed, on after; another
 * reason → no required field and the button on.
 */
async function otherNeedsANote(o: { render: () => ReactElement; ask: () => HTMLElement | null | undefined; other: string | RegExp; plain: string | RegExp; before?: () => void; plainShowsField?: boolean; why?: string }) {
  m.render(o.render());
  await flush(4);
  o.before?.();
  await flush(2);
  m.click(reason(o.plain));
  await flush(2);
  if (o.plainShowsField === true) expect(labelOf()).toBe('Note (optional)');
  else expect(labelOf() === null || labelOf() === 'Note (optional)').toBe(true);
  expect($('[data-note-why]')).toBeNull();
  expect(off(o.ask()), 'another reason: the button is on without a note').toBe(false);
  m.click(reason(o.other));
  await flush(2);
  expect(labelOf()).toBe('Note (required)');
  expect($('[data-note-why]')!.textContent).toBe(o.why ?? 'Other needs a few words: say what happened.');
  expect(off(o.ask()), '"Other" with no note: the button is off').toBe(true);
  typeNote('Guest changed mind');
  await flush(2);
  expect(off(o.ask()), '"Other" with a note: the button is on').toBe(false);
}

describe('[05 v1.0.88 QA24-12] "Other" needs a note: the field says "Note (required)" and the button agrees, on every sheet', () => {
  it('the one rule: Other needs a note; a picked reason with no need is ready; no reason is never ready', () => {
    expect(noteNeeded('other')).toBe(true);
    expect(noteNeeded('quality')).toBe(false);
    expect(noteNeeded(null)).toBe(false);
    expect(noteNeeded('unknown', ['unknown'])).toBe(true);
    expect(noteReady('other', '  ')).toBe(false);
    expect(noteReady('other', 'x')).toBe(true);
    expect(noteReady('quality', '')).toBe(true);
    expect(noteReady(null, 'x')).toBe(false);
  });

  it('Return (QA24-12 as found: "Note (optional)" while "Ask a manager" stayed off)', async () => {
    const bill = await t7();
    await otherNeedsANote({
      render: () => <ReturnSheet bill={{ ...bill, state: 'closed' }} invoiceRef="QAS000006" paidMethod="cash" waitingMin={null} busy={false} err={null} onClose={nothing} onAsk={nothing} onWithdraw={nothing} />,
      before: () => m.click($$('button[aria-label="+"]')[0]),
      ask: () => $('[data-ret-ask]'),
      other: 'Other',
      plain: /Cold/,
    });
  });

  it('Reopen (the note field always shows: optional, then required on Other)', async () => {
    const bill = await t7();
    await otherNeedsANote({
      render: () => <ReopenSheet bill={bill} invoiceRef="QAS000006" waitingMin={null} busy={false} err={null} onClose={nothing} onAsk={nothing} onWithdraw={nothing} />,
      ask: () => $$('button').find((b) => /Ask/.test(b.textContent ?? '')),
      other: 'Other',
      plain: /Wrong item/,
      plainShowsField: true,
    });
  });

  it('Remove a payment', async () => {
    const pay = { payment_id: 'P1', mode_id: 'cash', mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor: 50_000, tendered_minor: null, change_minor: 0, reference: null, taken_by_name: 'Ali', has_reference: false } as never;
    const picked: unknown[] = [];
    m.render(<RemoveReasonDialog payment={pay} own={false} busy={false} onClose={nothing} onPick={(r, n) => picked.push([r, n])} />);
    await flush(4);
    m.click($('[data-rm-reason="other"]'));
    await flush(2);
    expect(labelOf()).toBe('Note (required)');
    expect($('[data-note-why]')!.textContent).toBe('Other needs a few words: say what happened.');
    expect(off($('[data-rm-other-go]'))).toBe(true);
    typeNote('Took it twice');
    await flush(2);
    expect(off($('[data-rm-other-go]'))).toBe(false);
  });

  it('Discount', async () => {
    const bill = await t7();
    await otherNeedsANote({
      render: () => <DiscountSheet bill={bill} reasons={[{ code: 'regular_customer', label: 'Regular customer' }, { code: 'other', label: 'Other' }]} busy={false} err={null} onCancel={nothing} onAsk={nothing} />,
      before: () => setValue($('.dk-in input') as HTMLInputElement | null, '100'),
      ask: () => $$('.tk-sheet button, button').find((b) => /Ask a manager|Give/.test(b.textContent ?? '')),
      other: 'Other',
      plain: 'Regular customer',
    });
  });

  it('Open the drawer (was: no note at all, and the hub refused "Other")', async () => {
    const opened: unknown[] = [];
    await otherNeedsANote({
      render: () => <DrawerDialog busy={false} err={null} onClose={nothing} onOpen={(r, note) => opened.push([r, note])} />,
      ask: () => $$('button').find((b) => /Open/.test(b.textContent ?? '') && b.closest('.tk-dlg__acts') !== null),
      other: 'Other',
      plain: /Change/,
    });
    m.click($$('button').find((b) => /Open/.test(b.textContent ?? '') && b.closest('.tk-dlg__acts') !== null));
    await flush(2);
    expect(opened).toEqual([['other', 'Guest changed mind']]);
  });

  it('Not received (was: the note looked optional, and the hub refused "Other" without one)', async () => {
    await otherNeedsANote({
      render: () => <NotReceivedDialog wallet="Easypaisa" amount_minor={264_600} online onCancel={nothing} onConfirm={async () => undefined} />,
      ask: () => $$('.tk-dlg__acts button')[1],
      other: 'Other',
      plain: /Not in the account|not in/i,
      plainShowsField: true,
    });
  });

  it('Carry over', async () => {
    await otherNeedsANote({
      render: () => <CarryDialog n={2} online onClose={nothing} onCarry={async () => null} />,
      ask: () => $$('.tk-dlg__acts button')[1],
      other: 'Other',
      plain: /customer|Customer|staff|Staff/,
    });
  });

  it('Remove a free item and Remove the service charge (the desk\'s own dialogs)', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'none' });
    const t = [...data.internals().bills.values()].find((b) => data.internals().rowOf(b).identifier === 'T7')!;
    t.lines[3] = [2, 'Raita', 240, 'comp'];
    data.setServiceOn('bill-seat-T7', true);
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(6);
    clock += 700;
    m.click(m.button('More', $('.dk-acts')!));
    await flush(4);
    m.click($('[data-more-comp]'));
    await flush(4);
    const compGo = () => [...$('[data-comp-undo] .tk-dlg__acts')!.querySelectorAll<HTMLElement>('button')].at(-1);
    m.click([...$('[data-comp-undo]')!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Other'));
    await flush(2);
    expect(labelOf()).toBe('Note (required)');
    expect(off(compGo())).toBe(true);
    typeNote('Owner said so');
    await flush(2);
    expect(off(compGo())).toBe(false);
    m.click([...$('[data-comp-undo] .tk-dlg__acts')!.querySelectorAll<HTMLElement>('button')][0]);
    await flush(4);

    m.click(m.button('More', $('.dk-acts')!));
    await flush(4);
    m.click($('[data-svc-remove]'));
    await flush(4);
    const svcGo = () => [...$('[data-svc-reason] .tk-dlg__acts')!.querySelectorAll<HTMLElement>('button')].at(-1);
    m.click([...$('[data-svc-reason]')!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Other'));
    await flush(2);
    expect(labelOf()).toBe('Note (required)');
    expect(off(svcGo())).toBe(true);
    typeNote('Owner said so');
    await flush(2);
    expect(off(svcGo())).toBe(false);
  });
});
