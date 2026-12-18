import { PaymentsList, RemoveReasonDialog } from './flows/Payments';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, OUTAGE_CLOSE_MS, type DeskScreenProps } from './DeskScreen';
import type { FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsFixtureDesk, type FlowsScenario } from './testing/flows-fake';
import { NotReceivedDialog } from './manager/parts';
import { methodName } from './PayCol';
import { burstOver } from './testing/live-burst';

// ⚠️ 05 v1.0.52 QA4 (docs/reviews/05-desk-qa4.md; lead triage binding): the desk side of QA round 4 on the flows
// fixture, each test replaying QA's steps (and Rs amounts where the fixture carries them). Each failed before its fix.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
let live: (() => void) | null = null;
beforeEach(() => {
  m = mount();
  clock = NOW;
  live = null;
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
      subscribeLive={(cb) => {
        live = cb;
        return () => undefined;
      }}
      {...over}
    />,
  );
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => $(sel)?.textContent ?? '';
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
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
void live;

describe('[05 v1.0.52 QA4-2 R4-2] cash to safe above the drawer', () => {
  it('QA: the drawer should hold Rs 20,550; a Rs 50,000 drop is refused, saying why with no figure (never "Not paid"); Rs 20,000 goes to a manager', async () => {
    const fx = await desk({ scenario: 'drawer_20550' });
    m.click($('[data-tool="drop"]'));
    await flush(8);
    // ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling, reverses R5-22): fixed quick amounts; the drawer is never shown (blind count)
    expect($$('.tk-sheet .dk-chips button').map((b) => b.textContent)).toEqual(['Rs 5,000', 'Rs 10,000', 'Rs 20,000']);
    expect(txt('.tk-sheet')).not.toContain('20,550');
    await type($$('.tk-sheet .dk-in input')[0] as HTMLInputElement, '50,000');
    await type($$('.tk-sheet .dk-in input')[1] as HTMLInputElement, 'BAG-1');
    await tap('Rs 50,000', '.tk-sheet__f');
    expect(txt('.tk-sheet .dk-why--danger')).toBe('More than this drawer can drop — ask a manager.' /* ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling): no figure */);
    expect(txt('.tk-sheet')).not.toContain('nothing was taken');
    expect(fx.openRequests()).toEqual([]);
    await tap('Rs 20,000', '.tk-sheet .dk-chips');
    await tap('Rs 20,000', '.tk-sheet__f');
    expect(fx.openRequests().map((r) => r.kind)).toEqual(['petty_cash']);
  });
});

describe('[05 v1.0.52 QA4-3 R4-3, S3] the holder removes its own part payment', () => {
  it('QA: own cash part on an open bill → Remove → its reason → the hub accepts it, the bill goes back to that amount due; never "Check the fields"', async () => {
    await desk({ flows: 'mixed' });
    await open('T7');
    await press('/');
    expect(txt('.dk-due .money')).toBe('Rs 2,310');
    await tap('Remove', '.dk-pay .dk-person--done'); // ⚠️ 05 v1.0.56 L4: one tap, no reason asked
    expect(txt('.dk-pay')).not.toContain('nothing was taken');
    expect(txt('.dk-pay')).not.toContain('Check the fields');
    expect($$('.dk-pay .dk-person--done').length).toBe(1);
    expect(txt('.dk-due .money')).toBe('Rs 3,624'); // the fixture's due with only Ali's card part left
  });

  it('a refused removal reads "Payment not removed · …", never "Not paid — nothing was taken"', async () => {
    const fx = await desk({ flows: 'mixed' });
    await open('T7');
    await press('/');
    fx.removePayment = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'SHIFT_NOT_OPEN', details: { reason: 'payment_shift_closed' } } });
    await tap('Remove', '.dk-pay .dk-person--done'); // ⚠️ 05 v1.0.56 L4: one tap, no reason asked
    expect(txt('.dk-pay')).not.toContain('nothing was taken');
    expect(txt('.dk-pay')).toContain('Payment not removed');
  });
});

describe('[05 v1.0.56 L4, S3 restored] one\'s own part payment: ONE tap, no reason asked', () => {
  it('QA Family 2: Sana\'s own cash part → Remove → removed at once; no reason dialog; RemovePayment carries no reason_code', async () => {
    const fx = await desk({ flows: 'mixed' });
    await open('T7');
    await press('/');
    const sent: Array<Record<string, unknown>> = [];
    const real = fx.removePayment.bind(fx);
    fx.removePayment = async (x) => (sent.push(x as never), real(x));
    await tap('Remove', '.dk-pay .dk-person--done');
    expect(document.querySelector('[data-rm-reasons]')).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toHaveProperty('reason_code');
    expect(document.querySelectorAll('.dk-pay .dk-person--done').length).toBe(1);
  });
});

describe('[05 v1.0.54 QA5-7 R5-7, QA5-26 R5-26] removing a payment asks why; someone else\'s asks a manager for real', () => {
  it('QA (T4 + T5, Rs 1,000 someone else took): their cash part offers "Ask a manager to change it" (never Remove); the dialog asks the reason before anything is sent', async () => {
    const asked: string[] = [];
    m.render(
      <PaymentsList
        payments={[{ payment_id: 'P-ALI', mode_id: 'cash', mode_name: 'Cash', direction: 'in', amount_minor: 100_000, reference: null, taken_by_name: 'Ali', taken_by_staff_id: 'S-ALI', recorded_at: null } as never]}
        meId="S-SANA"
        ownRemovable
        clock={() => ''}
        onUndo={() => asked.push('undo')}
        onFix={() => asked.push('fix')}
        onAsk={() => asked.push('ask')}
      />,
    );
    await flush(2);
    m.click(m.button('Ask a manager to change it'));
    expect(asked).toEqual(['ask']);
    m.unmount();
    m = mount();
    const picked: string[] = [];
    m.render(<RemoveReasonDialog payment={{ payment_id: 'P-ALI', amount_minor: 100_000 } as never} own={false} busy={false} onClose={() => undefined} onPick={(r) => picked.push(r)} />);
    await flush(2);
    expect($('.tk-dlg h2')!.textContent).toBe('Ask a manager to change it');
    expect($$('[data-rm-reason]').map((b) => b.textContent)).toEqual(['Wrong amount', 'Wrong payment type', 'Customer changed their mind', 'Other']);
    m.click($('[data-rm-reason="wrong_mode"]'));
    expect(picked).toEqual(['wrong_mode']);
  });

  it('"Other" needs a note; the note goes with the ask (the approver reads it, R5-45)', async () => {
    // ⚠️ 05 v1.0.56 L4: one's own payment asks nothing — the reason dialog is the ask about someone else's
    const picked: Array<[string, string | undefined]> = [];
    m.render(<RemoveReasonDialog payment={{ payment_id: 'P-ALI', amount_minor: 100_000 } as never} own={false} busy={false} onClose={() => undefined} onPick={(r, n) => picked.push([r, n])} />);
    await flush(2);
    m.click($('[data-rm-reason="other"]'));
    await flush(2);
    expect(picked).toEqual([]);
    expect($('[data-rm-other-go]')!.getAttribute('aria-disabled')).toBe('true');
    const input = $('.tk-dlg .dk-in input') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'typed 1000 for 100');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(2);
    m.click($('[data-rm-other-go]'));
    await flush(2);
    expect(picked).toEqual([['other', 'typed 1000 for 100']]);
  });
});

describe('[05 v1.0.52 QA4-1 R4-1, S2] no counter is left on a ready-to-pay screen', () => {
  // ⚠️ 05 v1.0.76 QA17-1: no longer at 60 s — 3 min untouched asks "Still taking payment?", no answer in 30 s lets go
  it('[⚠️ 05 v1.0.76 QA17-1] 3 min with no key or tap and no answer to the ask in 30 s: its pay screen closes and StopPaying ends the hold', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    try {
      const fx = await desk();
      await open('T7');
      await press('/');
      expect($('.tk-notes')).not.toBeNull();
      // lane-05 flaky-01: 212 s untouched in 6 s steps (a heartbeat each step, two steps under the 10 s outage line; the
      // desk reads its hold by wall clock, QA18-2 / QA18-3) — ~36 renders of the desk, not 212 (CPU-bound under load)
      const step = 6_000;
      expect(step + 3_000).toBeLessThan(OUTAGE_CLOSE_MS);
      for (let t = 0; t < 212_000; t += step) {
        const d = Math.min(step, 212_000 - t);
        clock += d;
        await act(async () => void vi.advanceTimersByTime(d));
      }
      await flush(8);
      expect($('.tk-notes')).toBeNull();
      expect($('.dk-method.is-sel')).toBeNull();
      expect(fx.sent().filter((x) => x.type === 'StopPaying').map((x) => x.payload)).toEqual([{ bill_id: 'bill-seat-T7' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the desk re-rendered with a new data object (the route rebuilds it on a session / config refresh) keeps its hold: no StopPaying while it stays on the cash screen', async () => {
    const fx = await desk();
    await open('T7');
    await press('/');
    for (let i = 0; i < 3; i += 1) {
      m.render(<DeskScreen data={{ ...fx }} flows={fx} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={() => () => undefined} />);
      await flush(8);
    }
    expect(fx.sent().filter((x) => x.type === 'StopPaying')).toEqual([]);
    expect($('.tk-notes')).not.toBeNull();
  });

  // ⚠️ 05 v1.0.55 QA5-5 (R5-5): the take-over state ends with the hold (was: "STAYS frozen")
  it('taken over → frozen live; when the new holder lets go the take-over state ends — un-frozen, never back on the cash screen', async () => {
    const fx = await desk();
    await open('T7');
    await press('/');
    fx.setHold('bill-seat-T7', { device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: clock, last_seen: clock });
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('[data-hold="taken"]')).not.toBeNull();
    fx.setHold('bill-seat-T7', null);
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('[data-hold]')).toBeNull();
    expect($('.dk-bill[data-frozen]')).toBeNull();
    expect($('.tk-notes')).toBeNull();
    expect($('.dk-pay .dk-method')).not.toBeNull();
  });

  it('[R4-24] the holder missed its heartbeat: "Counter 2 (Ali) is taking payment · 0:45 · offline"', async () => {
    const fx = await desk();
    fx.setHold('bill-seat-T7', { device_id: 'dev-counter2', device_name: 'Counter 2', staff_name: 'Ali', since: clock - 45_000, last_seen: clock - 9_000 }); // ⚠️ QA8-11: past 8 s (offline), inside the 10 s TTL
    await open('T7');
    expect(txt('[data-hold="other"]')).toContain('Counter 2 (Ali) is taking payment · 0:45 · offline');
  });
});

const HBL = { mode_id: 'card_hbl', name: 'HBL', kind: 'card' as const, payment_class: 'digital' as const, wallet: null, reference_required: true, reference_pattern: '^[A-Z0-9]{6}$', tax_rate_bp: 500, tax_set: true, qr: null };
const MEEZAN = { mode_id: 'card_meezan', name: 'Card · Meezan', kind: 'card' as const, payment_class: 'digital' as const, wallet: null, reference_required: true, reference_pattern: '^[0-9]{8}$', tax_rate_bp: 500, tax_set: true, qr: null };
async function cardDesk(): Promise<FlowsFixtureDesk> {
  const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none', cardMethods: [HBL, MEEZAN] });
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={() => () => undefined} />);
  await flush(8);
  return data;
}

describe('[05 v1.0.52 QA4-6 / QA4-14 R4-6, R4-14] the full card method name; no bank carried over', () => {
  it('QA: Meezan on T9, then T7 → no card method pre-selected (Paid waits for the bank); HBL → the done screen says "Card · HBL · code QA1234"', async () => {
    const data = await cardDesk();
    await open('T9');
    await press('*');
    m.click($$('[data-card-methods] button').find((b) => b.textContent === 'Card · Meezan')!);
    await flush(4);
    expect($('[data-card-methods] button.is-sel')!.textContent).toBe('Card · Meezan');
    await press('Escape');
    await open('T7');
    await press('*');
    expect($$('[data-card-methods] button').map((b) => b.textContent)).toEqual(['Card', 'Card · HBL', 'Card · Meezan']);
    expect($('[data-card-methods] button.is-sel')).toBeNull();
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(6);
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toEqual([]);
    expect(txt('.dk-pay')).toContain('Pick the card');
    m.click($$('[data-card-methods] button').find((b) => b.textContent === 'Card · HBL')!);
    await flush(4);
    await press('Enter');
    await flush(12);
    expect(data.sent().filter((x) => x.type === 'AddPayment').map((x) => (x.payload as { mode_id: string }).mode_id)).toEqual(['card_hbl']);
    expect(txt('.dk-done')).toContain('Card · HBL · code QA1234');
  });
});

describe('[05 v1.0.52 QA4-7 R4-7, S5] the Not-received confirm says what really happens', () => {
  it('QA: Rs 1,080 JazzCash taken on Sana\'s shift → "The bill stays paid. Rs 1,080 becomes a shortage on Sana\'s shift." — never "goes back to To pay"', async () => {
    m.render(<NotReceivedDialog wallet="JazzCash" amount_minor={108_000} taker="Sana" online onCancel={() => undefined} onConfirm={async () => undefined} />);
    await flush(2);
    expect(txt('[data-not-received] p')).toBe("The bill stays paid. Rs 1,080 becomes a shortage on Sana's shift.");
    expect(txt('[data-not-received]')).not.toContain('To pay');
  });
  it('Urdu', async () => {
    setLanguage('ur');
    m.render(<NotReceivedDialog wallet="JazzCash" amount_minor={108_000} taker="Sana" online onCancel={() => undefined} onConfirm={async () => undefined} />);
    await flush(2);
    expect(txt('[data-not-received] p')).toContain('بل ادا شدہ رہے گا');
  });
});

describe('[05 v1.0.52 QA4-11 R4-11, F5] nothing floats over the pay panel', () => {
  it('QA: "A manager approves…" after Remove on another\'s part shows IN the strip line at the top of the rail, never over the method buttons', async () => {
    const fx = await desk({ flows: 'mixed' });
    await open('T7');
    await press('/');
    fx.removePayment = async (x) => ({ ok: true, data: { payment_id: x.payment_id, pending: { alert_id: 'A-1' } } });
    await tap('Remove', '.dk-pay .dk-person--done'); // ⚠️ 05 v1.0.56 L4: one tap, no reason asked
    const toasts = [...document.querySelectorAll<HTMLElement>('.tk-toast')];
    expect(toasts.length).toBe(1);
    expect(toasts[0]!.closest('[data-alert-strip]')).not.toBeNull();
    expect(toasts[0]!.closest('.dk-pay')).toBeNull();
  });
});

describe('[05 v1.0.52 QA4-6] methodName in both languages', () => {
  it('"Card" / "HBL" / "Card · Meezan" → "Card", "Card · HBL", "Card · Meezan"; Urdu reads کارڈ', () => {
    expect([{ mode_id: 'card', name: 'Card' }, { mode_id: 'card_hbl', name: 'HBL', kind: 'card' }, { mode_id: 'card_meezan', name: 'Card · Meezan', kind: 'card' }].map(methodName)).toEqual(['Card', 'Card · HBL', 'Card · Meezan']);
    setLanguage('ur');
    expect(methodName({ mode_id: 'card', name: 'Card' })).toBe('کارڈ');
    expect(methodName({ mode_id: 'card_hbl', name: 'HBL', kind: 'card' })).toBe('کارڈ · HBL');
  });
});

describe('[05 v1.0.52 QA4-21 R4-21, QD-2] petty cash: the limit is per shift and the sheet says so', () => {
  it('QA: Rs 5,000 already taken out at once (limit Rs 5,000); a second Rs 5,000 reads "Ask a manager · Rs 5,000", never "recorded at once" / "open drawer"', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    const shift0 = data.shift.bind(data);
    data.shift = async () => {
      const r = await shift0();
      return r.ok ? { ...r, data: { ...r.data, limits: { ...r.data.limits, petty_used_minor: 500_000 } } } : r;
    };
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={() => () => undefined} />);
    await flush(8);
    await tap('Petty cash', '.dk-dock');
    await type($$('.tk-sheet .dk-in input')[0] as HTMLInputElement, '5,000');
    expect(txt('.tk-sheet')).not.toContain('is recorded at once');
    expect(txt('.tk-sheet__f')).toContain('Ask a manager · Rs 5,000');
    expect(txt('.tk-sheet__f')).not.toContain('open drawer');
  });
});

describe('[05 v1.0.52 QA4-16 R4-16, R3-30] the done screen: 3 s from Paid, Esc always stops it', () => {
  const paidT7 = async () => {
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]!);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect($('.dk-done')).not.toBeNull();
  };
  const tick = async (ms: number) => {
    for (let i = 0; i < ms / 500; i += 1) {
      clock += 500;
      await act(async () => void vi.advanceTimersByTime(500));
    }
    await flush(4);
  };

  it('a re-render of the done screen (a live frame at 2.5 s) never restarts the 3 s: the next bill opens at 3 s; the countdown never sits at "0 s"', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    try {
      await desk();
      await paidT7();
      await tick(2_500);
      expect(txt('.dk-done')).not.toContain(' 0 s');
      act(() => live?.());
      await flush(6);
      await tick(1_000);
      expect($('.dk-done')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Esc at 2.5 s: the screen stays ("Staying on this bill"), even past the 3 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    try {
      await desk();
      await paidT7();
      await tick(2_500);
      await press('Escape');
      await tick(5_000);
      expect($('.dk-done')).not.toBeNull();
      expect(txt('.dk-done')).toContain('Staying on this bill');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('[05 v1.0.52 QA4-20 R4-20, R3-3] Enter confirms a split', () => {
  it('QA: T4 + T5 → Split → tap "3" (the button keeps the focus, as in Chrome) → Enter → split into 3', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, projected: ['T4+T5'] });
    data.internals().find({ seating_id: 'seat-T4T5' })!.payments = [];
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T4+T5');
    await press('S');
    const three = btn('3', '.tk-sheet .dk-chips');
    m.click(three);
    three.focus();
    await flush(4);
    expect(document.activeElement).toBe(three);
    act(() => void three.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    await flush(10);
    expect($('.tk-sheet')).toBeNull();
    expect($$('.dk-pay .dk-person').length).toBe(3);
  });
});

describe('[05 v1.0.52 QA4-18 R4-18, F48] the rail\'s "to verify" follows the hub live', () => {
  it('QA: 4 to verify (Rs 5,520); Not received on the phone (a live frame) → 3 (Rs 4,440) without a reload', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    let unverified = { count: 4, amount_minor: 552_000 };
    const shift0 = data.shift.bind(data);
    data.shift = async () => {
      const r = await shift0();
      return r.ok ? { ...r, data: { ...r.data, unverified } } : r;
    };
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" subscribeLive={(cb) => ((live = cb), () => undefined)} />);
    await flush(8);
    expect(txt('[data-unverified]')).toContain('Rs 5,520');
    unverified = { count: 3, amount_minor: 444_000 };
    act(() => live?.());
    await flush(8);
    expect(txt('[data-unverified]')).toContain('Rs 4,440');
  });
});

describe('[05 v1.0.52 F23] the service-charge request names its bill', () => {
  it('QA: "— · Remove service charge" (a lock line with no table) → "Table 7 · Remove service charge · Sana" in my waiting requests', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    data.setServiceOn('bill-seat-T7', true);
    const mine0 = data.myRequests!.bind(data);
    data.myRequests = async () => {
      const r = await mine0();
      // the hub's my-requests row is lock-only: no table code → "— · Remove service charge · Sana"
      const sent = data.sent().some((x) => x.type === 'RemoveServiceCharge');
      return r.ok && sent ? { ...r, data: [...r.data, { alert_id: 'alert-sc-bill-seat-T7', kind: 'remove_service_charge', raised_at: clock, text: '— · Remove service charge · Sana' }] } : r;
    };
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    m.click(m.button('More', $('.dk-acts')!));
    await flush(4);
    m.click($('[data-svc-remove]')!);
    await flush(4);
    m.click(m.button('Service complaint', $('[data-svc-reason]')!));
    await flush(2);
    m.click(m.button('Remove', $('[data-svc-reason] .tk-dlg__acts')!));
    await flush(10);
    expect(txt('[data-mine]')).not.toContain('—');
    expect(txt('[data-mine]')).toMatch(/T7 · Remove service charge|Table 7 · Remove service charge/);
  });
});

describe('[05 v1.0.52 QA4-26 R4-26] a duplicate-reference error goes with its wallet', () => {
  it('QA: Easypaisa refused as a duplicate → switch to JazzCash → the red line is gone', async () => {
    const fx = await desk();
    await open('T7');
    await press('-');
    fx.addPayment = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'PAYMENT_REFERENCE_DUPLICATE', details: { mode_id: 'easypaisa', identifier: 'T9' } } });
    for (const k of 'TX10007') await press(k);
    await press('Enter');
    await flush(8);
    expect(txt('.dk-pay')).toContain('nothing was taken');
    m.click(btn('JazzCash', '.dk-pay'));
    await flush(6);
    expect(txt('.dk-pay')).not.toContain('nothing was taken');
  });
});
