import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { MIN, NOW, VOID_CARD, row } from '../../../test/alert-rows';
import { Banners } from './Banner';
import { Inbox, inboxSections } from './Inbox';
import { oneNoApprover } from './one-state';
import { createAlertStore } from './store';
import { OpenCard } from './ui';
import { fakeTimers, recordingSink, view } from './test-fakes';

// 05 v1.0.50 QD-12 / QD-13 (DESK QA round 3, docs/reviews/05-desk-qa3.md): the request cards, results and toasts on
// the manager phone and the desk — each test replays QA's steps.

let m: Mounted | undefined;
afterEach(() => m?.unmount());

describe('[05 v1.0.50 QD-12, F32] the "Request approved" toast names the approver', () => {
  it('Sana asks, Imran approves: the request_result frame (by_name Imran) reaches the store, and its banner reads "by Imran"', () => {
    const timers = fakeTimers();
    const store = createAlertStore({ sink: recordingSink(timers), timers, alwaysOn: false });
    // the hub's request_result alert frame names who answered (01d v1.3.15 `by_name`) — QA saw 3/3 without it
    store.onAlert(
      view({
        alert_id: 'RR-1',
        kind: 'request_result',
        family: 'info',
        set: 'recipient',
        outcome: 'approved',
        by_name: 'Imran',
        lock: { kind_label_key: 'alert.request_result.lock', table_code: '12', point_code: null, requester_name: 'Sana' },
      }),
    );
    const row = store.snapshot().rows.find((r) => r.alert_id === 'RR-1')!;
    expect(row.by_name).toBe('Imran');
    m = mount();
    m.render(<Banners banners={[row]} nowMs={0} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    const b = m.container.querySelector('.abn')!;
    expect(b.querySelector('.ac__title b')!.textContent).toBe('Request approved');
    expect(b.querySelector('.ac__who')!.textContent).toBe('by Imran');
  });
});

describe('[05 v1.0.50 QD-13, R3-32] "No one can approve requests right now" shows once in the inbox', () => {
  it('QA opened the phone inbox after seven no_approver alerts: the line shows once (the newest), the other rows stay', () => {
    const noApprover = Array.from({ length: 7 }, (_, i) =>
      row({ alert_id: `NA-${i}`, kind: 'no_approver', family: 'action', set: 'recipient', raised_at: NOW - (10 - i) * MIN, lock: { kind_label_key: 'alert.no_approver.lock', table_code: null, point_code: null, requester_name: null }, card: { kind_label_key: 'alert.no_approver.card', table_code: null, point_code: null, requester_name: null, device_name: null, details: null } }),
    );
    const other = row({ alert_id: 'V-1', card: VOID_CARD });
    m = mount();
    m.render(<Inbox rows={[...noApprover, other]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    const text = m.container.textContent ?? '';
    expect(text.split('No one can approve requests right now').length - 1).toBe(1);
    expect(inboxSections([...noApprover, other]).open.map((r) => r.alert_id)).toEqual(['NA-6', 'V-1']);
  });
});

describe('[05 v1.0.50 QD-13, R3-20] every request card names its bill and its type; the cash difference card its counted / expected', () => {
  const card = (kind: string, over: { table_code?: string | null; requester?: string; details: Record<string, unknown> }) =>
    row({
      alert_id: `R-${kind}`,
      kind,
      family: 'urgent',
      answers: ['approve', 'reject'],
      lock: { kind_label_key: `alert.${kind}.lock`, table_code: over.table_code ?? null, point_code: null, requester_name: over.requester ?? 'Sana' },
      card: { kind_label_key: `alert.${kind}.card`, table_code: over.table_code ?? null, point_code: null, requester_name: over.requester ?? 'Sana', device_name: 'Counter 1', details: over.details },
    });
  const show = (r: ReturnType<typeof row>) => {
    m = mount();
    m.render(<OpenCard row={r} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    const el = m.container.querySelector('.ac')!;
    return { chip: el.querySelector('.tcode')?.textContent ?? null, title: el.querySelector('.ac__title b')!.textContent, det: el.querySelector('.ac__det')?.textContent ?? null };
  };

  it('a void on a takeaway (no table): the card names the bill "Token 6" (QA: void row without table)', () => {
    const c = show(card('void_approval', { details: { identifier: 'Token 6', item: 'Raita', quantity: 2, amount: 30_000, reason: 'customer_changed_mind' } }));
    expect(c.chip).toBe('Token 6');
    expect(c.title).toBe('Void request');
  });


  it('a parking return on LEB 118: the card says what it is ("Return items"), not only "LEB 118"', () => {
    const c = show(card('return_items', { table_code: 'LEB 118', details: { identifier: 'LEB 118', amount: 17_400, reason: 'cold' } }));
    expect(c.chip).toBe('LEB 118');
    expect(c.title).toMatch(/^Return/);
  });

  it('Ali’s cash difference: "Counted Rs 54,500 · Should be Rs 55,050" on the card', () => {
    const c = show(card('shift_variance', { requester: 'Ali', details: { amount: -55_000, counted_minor: 5_450_000, expected_minor: 5_505_000 } }));
    expect(c.title).toContain('Cash difference');
    expect(c.det).toContain('Counted Rs 54,500 · Should be Rs 55,050');
  });
});

// ⚠️ 01d v1.3.42 QA28-5 (QA27 #22): after Start day the hub raised 3–4 no_approver alerts (one per permission); the
// banners stacked them over the menu grid. One rule (one-state.ts `oneNoApprover`) for the banners and the Inbox.
describe('[01d v1.3.42 QA28-5] one "No one can approve requests" banner, never a stack', () => {
  const na = (i: number) =>
    row({ alert_id: `NA-${i}`, kind: 'no_approver', family: 'action', set: 'recipient', raised_at: NOW - (5 - i) * 1000, lock: { kind_label_key: 'alert.no_approver.lock', table_code: null, point_code: null, requester_name: null }, card: { kind_label_key: 'alert.no_approver.card', table_code: null, point_code: null, requester_name: null, device_name: null, details: null } });

  it('four open no_approver rows: the banners show one card (the newest) and count none into "more new"', () => {
    const rows = [na(3), na(2), na(1), na(0)];
    m = mount();
    m.render(<Banners banners={rows} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect([...m.container.querySelectorAll('.abn')].map((e) => e.getAttribute('data-alert'))).toEqual(['NA-3']);
    expect(m.container.querySelector('[data-more-new]')).toBeNull();
    expect((m.container.textContent ?? '').split('No one can approve requests right now').length - 1).toBe(1);
  });

  it('shown = the one rule: the banner and the Inbox keep the same row', () => {
    const rows = [na(0), na(2), na(1)];
    expect(oneNoApprover(rows).map((r) => r.alert_id)).toEqual(['NA-2']);
    expect(inboxSections(rows).open.map((r) => r.alert_id)).toEqual(['NA-2']);
    m = mount();
    m.render(<Banners banners={rows} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect([...m.container.querySelectorAll('.abn')].map((e) => e.getAttribute('data-alert'))).toEqual(['NA-2']);
  });
});
