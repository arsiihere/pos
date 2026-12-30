import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN, NOW, VOID_CARD, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { Inbox, inboxSections, inboxUnseen } from './Inbox';
import { deskStripRows } from './DeskStrip';
import { lockText } from './labels';

// 01d §8.1, §6.7 (S01): the inbox lists the alerts-inbox rows; open action alerts first, then newest; a lead's
// "For <name>" groups; details only on a signed-in card (§3.12).

let m: Mounted;
afterEach(() => m?.unmount());

const handover = row({
  alert_id: 'H1',
  kind: 'table_handover',
  family: 'action',
  raised_at: NOW - 3 * MIN,
  lock: { kind_label_key: 'alert.table_handover.lock', table_code: '7', requester_name: 'Ali' },
});
const voidCard = row({ alert_id: 'V1', card: VOID_CARD, raised_at: NOW - 2 * MIN });
const voidLock = row({ alert_id: 'V2', raised_at: NOW - 10 * MIN, seen_by_me: true });
const test = row({
  alert_id: 'T1',
  kind: 'test_alert',
  family: 'info',
  raised_at: NOW - 30 * MIN,
  lock: { kind_label_key: 'alert.test_alert.lock', requester_name: 'Arif' },
  seen_by_me: true,
});
const closed = row({ alert_id: 'C1', state: 'closed', close_reason: 'answered', decision: 'approve', by_name: 'Sana', raised_at: NOW - 40 * MIN });
const forAli = row({
  alert_id: 'F1',
  kind: 'request_result',
  family: 'info',
  outcome: 'approved',
  for_staff_id: 'S-ALI',
  for_staff_name: 'Ali',
  raised_at: NOW - 5 * MIN,
  lock: { kind_label_key: 'alert.request_result.lock', table_code: '3' },
});

describe('[01d §8.1 S01] Inbox', () => {
  // 03b v1.0.10 §3.5 step 5, §8 (STAB-2, test #83): a ready card lists what is ready; an older card without lines as before
  it('[03b #83] an open ready_to_serve card with details.lines lists the items; without lines only the identifier', () => {
    const card = (lines?: Array<{ name: string; quantity: number; state: string }>) => ({
      kind_label_key: 'alert.ready_to_serve.card',
      table_code: '4',
      point_code: 'Pass',
      details: { identifier: 'T4', ...(lines === undefined ? {} : { lines }) },
    });
    const withLines = row({ alert_id: 'R1', kind: 'ready_to_serve', family: 'action', raised_at: NOW - MIN, card: card([{ name: 'Seekh kebab', quantity: 2, state: 'ready' }, { name: 'Naan', quantity: 4, state: 'ready' }]) as never });
    const old = row({ alert_id: 'R2', kind: 'ready_to_serve', family: 'action', raised_at: NOW - MIN, card: card() as never });
    m = mount();
    m.render(<Inbox rows={[withLines, old]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={vi.fn()} />);
    expect(m.container.querySelector('[data-alert="R1"]')!.textContent).toContain('Seekh kebab ×2 · Naan ×4');
    expect(m.container.querySelector('[data-alert="R2"]')!.textContent).not.toContain('×');
  });

  // QA M-2: Imran may take payment, so his Ready cards follow the bills to pay; the one he hears for Bilal, who has signed out, was hidden too
  it('[01d v1.3.50 FB-3] where the Ready cards follow the bills to pay, one that is heard "for" somebody is listed all the same, and counts', () => {
    const ready = { kind: 'ready_to_serve', family: 'action' as const, target: { type: 'order' as const, order_id: 'O7' } };
    const own = row({ alert_id: 'R1', ...ready });
    const forBilal = row({ alert_id: 'R2', ...ready, for_staff_id: 'S-BILAL', for_staff_name: 'Bilal' });
    for (const pay of [null, new Set<string>()]) {
      expect(inboxSections([own, forBilal], pay).open.map((r) => r.alert_id)).toEqual(['R2']);
      expect(inboxUnseen([own, forBilal], pay)).toBe(1);
      expect(deskStripRows([own, forBilal], pay).map((r) => r.alert_id)).toEqual(['R2']);
    }
  });

  it('open action alerts first, then open requests newest first; everything else under Today, newest first; "For" groups', () => {
    const s = inboxSections([closed, test, voidLock, voidCard, handover, forAli]);
    expect(s.open.map((r) => r.alert_id)).toEqual(['H1', 'V1', 'V2']);
    expect(s.today.map((r) => r.alert_id)).toEqual(['T1', 'C1']);
    expect(s.groups).toEqual([{ name: 'Ali', rows: [forAli] }]);
  });

  it('renders the rows: a card with its details and amount, a lock-only row without, a closed row with its result', () => {
    const onOpen = vi.fn();
    m = mount();
    m.render(<Inbox rows={[closed, test, voidLock, voidCard, handover, forAli]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={onOpen} />);
    const text = m.text();
    expect(text).toContain('Open');
    expect(text).toContain('Today');
    const card = m.container.querySelector('[data-alert="V1"]')!;
    expect(card.textContent).toContain('T12');
    expect(card.textContent).toContain('Chicken Karahi — Full');
    expect(card.textContent).toContain('Rs 2,200');
    expect(card.textContent).toContain('from Hamza · 2:02 PM');
    const lockOnly = m.container.querySelector('[data-alert="V2"]')!;
    expect(lockOnly.textContent).not.toMatch(/2,200|Karahi|changed/);
    // 04 §8: the kind's own lock text (alert.void_approval.lock); the row draws its parts (chip, title, from)
    expect(lockText(voidLock)).toBe('T12 · Void · Hamza');
    expect(lockOnly.textContent).toMatch(/T12.*Void.*from Hamza/);
    // the row's title element is the kind's own word
    expect(lockOnly.querySelector('.ac__title > b')?.textContent).toBe('Void');
    expect(m.container.querySelector('[data-alert="C1"]')!.textContent).toContain('Approved by Sana');
    expect(text).toContain('For Ali · 1 · no device');
    expect(m.container.querySelector('[data-alert="H1"]')!.textContent).toContain('Action');
    // the whole card is the tap target; Enter works too
    m.click(card);
    m.key(m.container.querySelector('[data-alert="H1"]'), 'Enter');
    expect(onOpen.mock.calls.map(([r]) => (r as { alert_id: string }).alert_id)).toEqual(['V1', 'H1']);
  });

  it('a "For" group folds and unfolds; the first is open', () => {
    m = mount();
    m.render(<Inbox rows={[forAli]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    const head = m.button('For Ali');
    expect(head.getAttribute('aria-expanded')).toBe('true');
    m.click(head);
    expect(m.button('For Ali').getAttribute('aria-expanded')).toBe('false');
    expect(m.container.querySelector('[data-alert="F1"]')).toBeNull();
  });

  it('loading shows skeletons, empty shows the empty line, offline keeps the list with the B03 line', () => {
    m = mount();
    m.render(<Inbox rows={[]} loading offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    expect(m.container.querySelectorAll('.sk').length).toBeGreaterThan(0);
    m.render(<Inbox rows={[]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    expect(m.text()).toContain('Nothing needs you right now.');
    m.render(<Inbox rows={[voidCard]} loading={false} offlineAt={NOW - MIN} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    expect(m.text()).toContain('No connection to the hub — try again. The list is from 2:03 PM.');
    expect(m.container.querySelector('[data-alert="V1"]')).not.toBeNull();
  });

  it('Load more asks for the next page', () => {
    const onMore = vi.fn();
    m = mount();
    m.render(<Inbox rows={[test]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} hasMore onMore={onMore} />);
    m.click(m.button('Load more'));
    expect(onMore).toHaveBeenCalledOnce();
  });
});

describe('[05 v1.0.62 QA9-15 (R9-15)] "No one can approve" and "Running late" are listed only while open', () => {
  it('a closed no_approver or slip_warning is not in the history; an open one is', () => {
    const na = (id: string, state: 'open' | 'closed') => row({ alert_id: id, kind: 'no_approver', family: 'info', state, raised_at: NOW - MIN, lock: { kind_label_key: 'alert.no_approver.lock' } });
    const late = (id: string, state: 'open' | 'closed') => row({ alert_id: id, kind: 'slip_warning', family: 'info', state, raised_at: NOW - 2 * MIN, lock: { kind_label_key: 'alert.slip_warning.lock', table_code: '10' } });
    const ids = (s: ReturnType<typeof inboxSections>) => [...s.open, ...s.today, ...s.groups.flatMap((g) => g.rows)].map((r) => r.alert_id);
    expect(ids(inboxSections([na('N1', 'closed'), late('L1', 'closed'), test]))).toEqual(['T1']);
    expect(ids(inboxSections([na('N2', 'open'), late('L2', 'open')])).sort()).toEqual(['L2', 'N2']);
  });
});

// ⚠️ 05 v1.0.72 QA14-17 (MINOR): Imran's phone tagged requests he can approve "Read only" — the inbox drew every request
// missing from the (slow, QA14-5) requests-to-answer read as read-only. Read only now = the hub said this person may
// not answer it (can_answer false); a request the read has not covered (yet) is never tagged.
describe('[05 v1.0.72 QA14-17] "Read only" only when the hub says the person cannot answer', () => {
  it('a request in readOnly → "Read only"; a request not in it (the read not back yet, or can_answer) → no tag', () => {
    const mine = row({ alert_id: 'V1', card: VOID_CARD, raised_at: NOW - 2 * MIN });
    const theirs = row({ alert_id: 'V2', card: VOID_CARD, raised_at: NOW - 3 * MIN });
    m = mount();
    m.render(<Inbox rows={[mine, theirs]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={vi.fn()} readOnly={new Set(['V2'])} />);
    expect(m.container.querySelector('[data-alert="V1"]')!.textContent).not.toContain('Read only');
    expect(m.container.querySelector('[data-alert="V2"]')!.textContent).toContain('Read only');
  });
});

describe('[05 v1.0.76 QA17 NIT 28] a closed request shows when it was answered', () => {
  it('"Approved by Sana" with the answer time (inbox closed_at), never the request time', () => {
    const at = (r: { raised_at: number; closed_at?: number | null }) => {
      m?.unmount();
      m = mount();
      m.render(<Inbox rows={[row({ alert_id: 'C1', state: 'closed', close_reason: 'answered', decision: 'approve', by_name: 'Sana', ...r })]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
      return m.container.querySelector('[data-alert="C1"] .ar__e')!.textContent;
    };
    const raised = at({ raised_at: NOW - 40 * MIN });
    const answered = at({ raised_at: NOW - 40 * MIN, closed_at: NOW - 17 * MIN });
    expect(answered).not.toBe(raised);
    expect(answered).toBe(at({ raised_at: NOW - 17 * MIN }));
  });
});

describe('[05 v1.0.76 QA17 NIT 25] a token\'s request has its bill chip', () => {
  it('"Discount · Token 8" (no table code, the token in the card\'s identifier) shows the Token 8 chip like the other cards', () => {
    const disc = row({
      alert_id: 'D8',
      kind: 'discount',
      lock: { kind_label_key: 'alert.discount.lock', table_code: null, point_code: null, requester_name: 'Sana' },
      card: { kind_label_key: 'alert.discount.card', table_code: null, point_code: null, requester_name: 'Sana', device_name: null, details: { identifier: '#8', amount: 10_000, reason: 'regular' } },
    });
    m = mount();
    m.render(<Inbox rows={[disc]} loading={false} offlineAt={null} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    const r = m.container.querySelector('[data-alert="D8"]')!;
    expect(r.querySelector('.tcode')!.textContent).toBe('Token 8');
    expect(r.querySelector('.ac__title b')!.textContent!.match(/Token 8/g)).toBeNull();
  });
});
