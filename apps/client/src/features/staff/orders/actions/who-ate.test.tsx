import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import { setLanguage } from '../../../../i18n';
import type { Resolution } from '../../api';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { OrdersApi, SeatingLine } from '../contracts';
import { LineActions, type LineOrder } from '../view/LineActions';
import { LineRow } from '../view/LineRow';
import { CompWaiting } from './CompWaiting';

// 08 v1.4 Part C C9, C11, C11a; 02b O-2 (08c §4.5): the staff comp dialog's "Who ate?" picker. The chip's category
// is resolved on the client with `resolveCompCategory` over the applied snapshot's chips + kinds. Owner meal → a
// required picker of the ACTIVE meal people (snapshot `meal_people`); staff meal → an optional picker of every
// staff member, with and without a PIN; any other chip → no picker, no field. The approval card is unchanged.

const OFFSET = 5 * 3_600_000;
const NOW = Date.UTC(2026, 11, 8, 15, 15);

function sline(order_item_id: string): SeatingLine {
  return {
    order_item_id,
    order_id: 'O1',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: 'KARAHI',
    deal_id: null,
    name: 'Chicken Karahi',
    sale_unit: 'piece',
    quantity: 1,
    units: 1,
    live_units: 1,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 220_000,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 220_000,
    billed_minor: 220_000,
    return_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: NOW - 30 * 60_000,
    served_at: NOW - 5 * 60_000,
    served_source: 'tap',
    is_food: true,
    kitchen_note: null,
    stage: 'served',
    fired: true,
  };
}

const PERMS: Record<string, Resolution> = {
  'mark-item-returned': { grant: 'allowed', scope: 'branch' },
  'take-order': { grant: 'allowed', scope: 'branch' },
  'apply-comp': { grant: 'requires_approval', approver_role_ids: ['R-MGR'], scope: 'branch' },
};

const ok = <T,>(data: T) => ({ ok: true as const, data });

const CHIPS = ['Owner food', 'Staff food', 'Guest'];
const KINDS = ['owner_meal', 'staff_meal', 'guest_comp'];
const MEAL_PEOPLE = [
  { meal_person_id: 'MP-1', name: 'Bilal (owner)', active: true },
  { meal_person_id: 'MP-2', name: 'Old partner', active: false },
  { meal_person_id: 'MP-3', name: 'Sana', active: true },
];

function makeShell(o: { meal_people?: unknown[] | undefined; noMealPeopleKey?: boolean; compAnswer?: () => unknown; rosterAnswer?: () => unknown } = {}) {
  const live = createLiveBus();
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- typed for mock.calls
  const command = vi.fn(async (..._args: [type: string, payload: unknown, opts?: { commandId?: string }]) => (o.compAnswer ?? (() => ok({ alert_id: 'A1', pending: true as const, value_minor: 220_000 })))());
  const refresh = vi.fn(async () => {});
  const query = vi.fn(async () => ok({ requests: [] }));
  // 00 staff-roster: `staff` = people with a PIN (01b B3); 08c G-3 (a): + `no_pin_staff` (ids and names only)
  const roster = vi.fn(async () =>
    o.rosterAnswer !== undefined ? o.rosterAnswer() : ok({
      staff: [{ staff_id: 'ST-ZARA', display_name: 'Zara', locked_until: null }, { staff_id: 'ST-ALI', display_name: 'Ali', locked_until: null }],
      active_session: null,
      no_pin_staff: [{ staff_id: 'ST-NOPIN', name: 'Karim (dishwasher)' }, { staff_id: 'ST-ALI', name: 'Ali' }],
    }),
  );
  const calls = (type: string) => command.mock.calls.filter((c) => c[0] === type).map((c) => c[1] as Record<string, unknown>);
  const snapshot = { items: [{ item_id: 'KARAHI', price_minor: 220_000 }], ...(o.noMealPeopleKey === true ? {} : { meal_people: o.meal_people ?? MEAL_PEOPLE }) };
  const shell = {
    device: { token: 'D', id: 'DEV', type: 'tablet' },
    live,
    orders: {} as unknown as OrdersApi,
    api: { command, query, roster },
    tables: { tableMap: vi.fn(async () => ok({ as_of_seq: 1, floors: [] })) },
    permissions: createPermissions(PERMS),
    toasts: createToastBus(),
    enqueue: Object.assign(vi.fn(), { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} }),
    clock: { nowMs: () => NOW, utcOffsetMs: OFFSET },
    config: { refresh, snapshot: () => snapshot, config: () => ({ comp_reason_chips: CHIPS, comp_reason_chip_kinds: KINDS, zone_undo_ms: 300_000 }) },
    me: { staff_id: 'ST-ALI', name: 'Ali' },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, calls, roster, refresh };
}

const order = (lines: SeatingLine[]): LineOrder => ({ order_id: 'O1', order_type: 'dine_in', ident: 'F4', billed: false, lines, seating_id: 'S4', table_id: 'F4' });

function View({ o }: { o: LineOrder }) {
  const [sel, setSel] = useState<string | null>(null);
  return (
    <div className="rnd">
      {o.lines.map((l) => (
        <LineRow key={l.order_item_id} line={l} mode="stages" utcOffsetMs={OFFSET} selected={sel === l.order_item_id} onSelect={setSel} below={<CompWaiting line={l} onChanged={() => {}} />}>
          <LineActions line={l} order={o} onChanged={() => {}} />
        </LineRow>
      ))}
    </div>
  );
}

let current: Mounted | null = null;
afterEach(() => {
  current?.unmount();
  current = null;
  setLanguage('en');
});

/** Opens the comp dialog of line K and picks `chip`; returns the dialog helpers. */
async function openWith(shell: Shell, chip: string) {
  const m = mount();
  current = m;
  m.render(
    <ShellContext.Provider value={shell}>
      <View o={order([sline('K')])} />
    </ShellContext.Provider>,
  );
  m.click(m.container.querySelector('.ol[data-line="K"]'));
  m.click(m.button('Comp', m.container.querySelector('.ol.sel .ol__ctrl')!));
  const dlg = m.container.querySelector('.dlg')!;
  m.click(m.button(chip, dlg));
  await flush();
  const picker = () => dlg.querySelector('[data-who-ate]');
  const people = () => [...(picker()?.querySelectorAll('.chip') ?? [])].map((c) => c.textContent);
  const send = () => [...dlg.querySelectorAll('.acts .btn')].at(-1) as HTMLButtonElement;
  const search = (text: string) => {
    const input = picker()!.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    act(() => void input.dispatchEvent(new Event('input', { bubbles: true })));
  };
  return { m, dlg, picker, people, send, search };
}

describe('[08c #34] staff comp dialog "Who ate?" (C11, C11a; 02b O-2)', () => {
  it('[08c #34] owner-meal chip: required picker of active meal people; Send disabled until chosen; payload carries consumed_by + kind meal_person', async () => {
    const s = makeShell();
    const d = await openWith(s.shell, 'Owner food');
    expect(d.picker()?.textContent).toContain('Who ate?');
    expect(d.picker()?.textContent).toContain('required');
    // archived (active: false) people are not listed
    expect(d.people()).toEqual(['Bilal (owner)', 'Sana']);
    expect(d.send().disabled).toBe(true);
    d.search('san');
    expect(d.people()).toEqual(['Sana']);
    d.m.click(d.m.button('Sana', d.picker()!));
    expect(d.send().disabled).toBe(false);
    d.m.click(d.send());
    await flush();
    expect(s.calls('CompLine')).toEqual([{ order_item_id: 'K', units: 1, reason_code: 'Owner food', consumed_by: 'MP-3', consumed_by_kind: 'meal_person' }]);
    // never asks the staff lists for an owner meal
    expect(s.roster).not.toHaveBeenCalled();
  });

  it('[08c #34] owner-meal chip with no active meal person: a short hint, Send stays disabled', async () => {
    for (const shell of [makeShell({ meal_people: [{ meal_person_id: 'MP-2', name: 'Old partner', active: false }] }).shell, makeShell({ noMealPeopleKey: true }).shell]) {
      const d = await openWith(shell, 'Owner food');
      expect(d.people()).toEqual([]);
      expect(d.picker()?.textContent).toContain('No meal people yet — the owner adds them in the owner app');
      expect(d.send().disabled).toBe(true);
      current?.unmount();
      current = null;
    }
  });

  it('[08c #34] staff-meal chip: optional picker of PIN and no-PIN staff; Send allowed without a choice (no fields)', async () => {
    const s = makeShell();
    const d = await openWith(s.shell, 'Staff food');
    expect(d.picker()?.textContent).toContain('Who ate?');
    expect(d.picker()?.textContent).toContain('optional');
    // PIN staff (roster `staff`) and no-PIN staff (roster `no_pin_staff`), one row per person, sorted by name
    expect(d.people()).toEqual(['Ali', 'Karim (dishwasher)', 'Zara']);
    expect(d.send().disabled).toBe(false);
    d.m.click(d.send());
    await flush();
    expect(s.calls('CompLine')).toEqual([{ order_item_id: 'K', units: 1, reason_code: 'Staff food' }]);
  });

  it('[08c #34] staff-meal chip: a chosen person (no PIN) is sent with kind staff', async () => {
    const s = makeShell();
    const d = await openWith(s.shell, 'Staff food');
    d.search('kar');
    expect(d.people()).toEqual(['Karim (dishwasher)']);
    d.m.click(d.m.button('Karim (dishwasher)', d.picker()!));
    d.m.click(d.send());
    await flush();
    expect(s.calls('CompLine')).toEqual([{ order_item_id: 'K', units: 1, reason_code: 'Staff food', consumed_by: 'ST-NOPIN', consumed_by_kind: 'staff' }]);
  });

  it('[08c #34] guest chip: no picker, no fields; a person chosen for another chip is not sent', async () => {
    const s = makeShell();
    const d = await openWith(s.shell, 'Staff food');
    d.m.click(d.m.button('Zara', d.picker()!));
    d.m.click(d.m.button('Guest', d.dlg));
    await flush();
    expect(d.picker()).toBeNull();
    d.m.click(d.send());
    await flush();
    expect(s.calls('CompLine')).toEqual([{ order_item_id: 'K', units: 1, reason_code: 'Guest' }]);
  });

  it('[08c #34] the approval card is unchanged by who ate', async () => {
    const s = makeShell();
    const d = await openWith(s.shell, 'Owner food');
    d.m.click(d.m.button('Bilal (owner)', d.picker()!));
    d.m.click(d.send());
    await flush();
    const card = d.m.container.querySelector('.wcard')!;
    // the same card as before 08c: amount, item × units, the chip label — no name of who ate
    expect(card.textContent).toContain('Waiting for approval — Rs 2,200 comp');
    expect(card.textContent).toContain('Chicken Karahi ×1 · Owner food · amount as asked');
    expect(card.textContent).not.toContain('Bilal');
  });

  const refusal = (status: number, code: string, details: Record<string, unknown>) => () => ({ ok: false, error: { kind: 'api', status, code, details } });

  it('[08c #34] 404 MEAL_PERSON_NOT_FOUND: "pick again", the choice cleared, the snapshot read again, the dialog stays', async () => {
    const s = makeShell({ compAnswer: refusal(404, 'MEAL_PERSON_NOT_FOUND', { meal_person_id: 'MP-3' }) });
    const d = await openWith(s.shell, 'Owner food');
    d.m.click(d.m.button('Sana', d.picker()!));
    d.m.click(d.send());
    await flush();
    expect(s.shell.toasts.current()?.text).toBe('That person is no longer on the list — pick who ate again');
    expect(s.refresh).toHaveBeenCalledTimes(1);
    expect(d.m.container.querySelector('.dlg')).not.toBeNull();
    expect(d.send().disabled).toBe(true);
  });

  it('[08c #34] 404 STAFF_NOT_FOUND: "pick again", the staff list read again; Send allowed without a choice', async () => {
    const s = makeShell({ compAnswer: refusal(404, 'STAFF_NOT_FOUND', { staff_id: 'ST-NOPIN' }) });
    const d = await openWith(s.shell, 'Staff food');
    d.m.click(d.m.button('Karim (dishwasher)', d.picker()!));
    d.m.click(d.send());
    await flush();
    expect(s.shell.toasts.current()?.text).toBe('That person is no longer on the list — pick who ate again');
    expect(s.roster).toHaveBeenCalledTimes(2);
    expect(d.picker()?.querySelector('[aria-pressed="true"]')).toBeNull();
    expect(d.send().disabled).toBe(false);
  });

  it('[08c #34] 400 VALIDATION_FAILED path consumed_by (the chip changed kind): "pick again", the snapshot read again', async () => {
    const s = makeShell({ compAnswer: refusal(400, 'VALIDATION_FAILED', { issues: [{ path: 'consumed_by', message: "a guest_comp comp takes no consumed_by" }] }) });
    const d = await openWith(s.shell, 'Staff food');
    d.m.click(d.m.button('Zara', d.picker()!));
    d.m.click(d.send());
    await flush();
    expect(s.shell.toasts.current()?.text).toBe('This reason changed — check and send again');
    expect(s.refresh).toHaveBeenCalledTimes(1);
    expect(d.m.container.querySelector('.dlg')).not.toBeNull();
  });

  it('[08c #34] staff-meal chip with an empty or failed roster: no "Who ate?" block; Send allowed, no fields', async () => {
    for (const rosterAnswer of [() => ok({ staff: [], active_session: null, no_pin_staff: [] }), () => ({ ok: false, error: { kind: 'network' } })]) {
      const s = makeShell({ rosterAnswer });
      const d = await openWith(s.shell, 'Staff food');
      expect(d.picker()).toBeNull();
      expect(d.send().disabled).toBe(false);
      d.m.click(d.send());
      await flush();
      expect(s.calls('CompLine')).toEqual([{ order_item_id: 'K', units: 1, reason_code: 'Staff food' }]);
      current?.unmount();
      current = null;
    }
  });
});
