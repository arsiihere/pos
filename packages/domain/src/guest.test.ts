import { describe, expect, it } from 'vitest';
import { GUEST_ACTOR_ID, guestLineStatus, isRealStaffId, UNCLAIMED_HOLDER, type GuestLineFacts } from './guest';

const line = (f: Partial<GuestLineFacts> = {}): GuestLineFacts => ({
  live_units: 1,
  held: false,
  is_counter: false,
  printer_only: false,
  started: null,
  done: null,
  at_pass: false,
  served: null,
  ...f,
});

describe('reserved ids [02q §4.2; Foundation X-1]', () => {
  it('neither reserved id is a real staff id, nor is null or an empty string', () => {
    expect(GUEST_ACTOR_ID).toBe('guest');
    expect(UNCLAIMED_HOLDER).toBe('unclaimed');
    for (const id of [GUEST_ACTOR_ID, UNCLAIMED_HOLDER, null, undefined, '']) expect(isRealStaffId(id), String(id)).toBe(false);
    expect(isRealStaffId('01JABCDEFGHJKMNPQRSTVWXYZ0')).toBe(true);
  });
});

describe('guestLineStatus [02q §3.6, T-11]', () => {
  const cases: Array<[string, Partial<GuestLineFacts>, string]> = [
    ['nothing yet', {}, 'queued'],
    ['a held staff round', { held: true }, 'held'],
    ['all units removed', { live_units: 0, started: 'tap' }, 'removed'],
    ['removed while held', { live_units: 0, held: true }, 'removed'],
    ['started by a tap', { started: 'tap' }, 'cooking'],
    ['start inferred by the system', { started: 'inferred' }, 'queued'],
    ['done by a tap', { started: 'tap', done: 'tap' }, 'ready'],
    ['ready at the Pass', { started: 'inferred', done: 'inferred', at_pass: true }, 'ready'],
    ['done inferred, never started by a tap', { started: 'inferred', done: 'inferred' }, 'in_kitchen'],
    ['done inferred after a real start', { started: 'tap', done: 'inferred' }, 'in_kitchen'],
    ['served by a tap', { started: 'tap', done: 'tap', served: 'tap' }, 'served'],
    ['served estimated', { started: 'inferred', done: 'inferred', served: 'estimated' }, 'in_kitchen'],
    ['served estimated after a real done', { done: 'tap', served: 'estimated' }, 'in_kitchen'],
    ['served from a zone', { served: 'zone' }, 'counter'],
    ['counter station, not served', { is_counter: true, started: 'inferred' }, 'counter'],
    ['counter station, served by a tap', { is_counter: true, served: 'tap' }, 'served'],
    ['printer-only station', { printer_only: true }, 'in_kitchen'],
    ['printer-only station, ready at the Pass', { printer_only: true, at_pass: true }, 'ready'],
    ['printer-only station, served by a tap', { printer_only: true, served: 'tap' }, 'served'],
  ];
  it.each(cases)('%s → %s', (_name, facts, expected) => {
    expect(guestLineStatus(line(facts))).toBe(expected);
  });

  it('[R5-1] no mix of inferred steps ever reads as cooking, ready or served', () => {
    for (const started of [null, 'inferred'] as const)
      for (const done of [null, 'inferred'] as const)
        for (const served of [null, 'estimated'] as const)
          for (const printer_only of [false, true])
            expect(['queued', 'in_kitchen']).toContain(guestLineStatus(line({ started, done, served, printer_only })));
  });
});
