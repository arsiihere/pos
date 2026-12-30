import { AnswerFormFieldPayload, FormsResponse, FormSubmissionsResponse, SubmitFormPayload } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { setValue } from '../inventory/test-fixtures';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { ClosingFormsRow, FormsCard } from './FormsCard';
import { FormsPage } from './FormsPage';
import { answer, anyTime, CLOSED_SO_FAR, CLOSING, day, fakeForms, fill, FREEZER, formsShell, i, LOST, no, OPENING, pm, SENT, shared, sub, type FakeForms } from './test-fixtures';

// 17 v0.4 §8.2, §8.3 (C-T7 to C-T12 on the page), to the pictures 82 – 90.

let m: Mounted;
let hub: FakeForms;
beforeEach(() => {
  m = mount();
  localStorage.clear();
  window.location.hash = '#/forms';
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
  vi.useRealTimers();
});
const plain = (s: string | null | undefined): string => (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const $ = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);
const say = (sel = 'body'): string => plain($(sel)?.textContent);
const buttons = (text: string, within = 'body') => [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].filter((x) => plain(x.textContent).trim() === text);
const click = async (el: Element | null | undefined): Promise<void> => {
  if (el == null) throw new Error(`nothing to tap in: ${say().slice(0, 500)}`);
  await act(async () => (el as HTMLElement).click());
  await flush(8);
};
const tap = (text: string, within?: string) => click(buttons(text, within)[0]);
const F = (id: string) => `[data-field="${i(id)}"]`;
const type = (id: string, v: string) => setValue($(`[name="${i(id)}"]`), v);
const note = (id: string, v: string) => setValue($(`[name="note.${i(id)}"]`), v);
const pick = (id: string, o: string) => click($(`${F(id)} [data-option="${i(o)}"]`));
const last = () => hub.sent.at(-1)!.payload;
const check = () => {
  for (const s of hub.sent) (s.name === 'SubmitForm' ? SubmitFormPayload : AnswerFormFieldPayload).parse(s.payload);
};

async function show(route: string, over: Partial<FakeForms> = {}, shell: Partial<Shell> = {}) {
  hub = fakeForms(over);
  FormsResponse.parse({ data: hub.day });
  FormSubmissionsResponse.parse({ data: { business_day_id: 'D', submissions: hub.subs } });
  await render(route, shell);
}
async function render(route: string, shell: Partial<Shell> = {}) {
  const s = formsShell(hub, shell);
  m.render(
    <ShellContext.Provider value={s}>
      <FormsPage route={route} home="inventory" />
    </ShellContext.Provider>,
  );
  await flush(8);
}
const closing = (over: Partial<FakeForms> = {}, shell: Partial<Shell> = {}) => show(`/forms/${CLOSING.form_id}?from=inventory`, over, shell);
const any = (over: Partial<FakeForms> = {}, shell: Partial<Shell> = {}) => show(`/forms/${FREEZER.form_id}?from=inventory`, over, shell);
const DRAFT = () => JSON.parse(localStorage.getItem(`pos.form:B1:${FREEZER.form_id}:S-BILAL`) ?? 'null') as { submission_id: string; seen: number; business_day_id: string } | null;
/** the read of every minute */
const reread = async () => {
  await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
  await flush(4);
};

describe('the list (picture 83)', () => {
  it('three headings; what is left, filled and sent; Open and back', async () => {
    await show('/forms?from=inventory');
    expect(say('h1')).toBe('Tasks and forms');
    expect(say('header')).toContain('Day 29 Dec · open');
    expect(say('[data-when="opening"]')).toContain('Before we open✓ All filled');
    expect(say('[data-when="closing"]')).toContain('Kitchen closing3 not filled');
    expect(say('[data-when="any"]')).toContain('Freezer checkSent 3 times');
    await click($(`[data-open-form="${FREEZER.form_id}"]`));
    expect(window.location.hash).toBe(`#/forms/${FREEZER.form_id}?from=inventory`);
    await show('/forms?from=manager');
    await tap('Manager tools');
    expect(window.location.hash).toBe('#/manager');
  });
  it('[P9-11] the second business day on one date says so, as in the owner app', async () => {
    await show('/forms?from=inventory', { day: day({ session_no: 2 }) });
    expect(say('header')).toContain('Day 29 Dec (2) · open');
  });
  it('no form, forms that cannot be read, a failed read, a form that is not there', async () => {
    await show('/forms', { day: day({ forms: [] }) });
    expect(say()).toContain('No forms for this day.');
    await show('/forms', { day: null });
    expect(say()).toContain('No forms for this day.');
    m.unmount();
    m = mount();
    await show('/forms', { day: day({ forms: [], left_out: 1 }) });
    expect(say()).toContain('Some forms cannot be shown.');
    expect(say()).not.toContain('No forms for this day.');
    m.unmount();
    m = mount();
    await show('/forms', { failRead: LOST });
    expect(say()).toContain('The forms could not be checked.');
    m.unmount();
    m = mount();
    await show('/forms/01J0000000000000000000000X');
    expect(say()).toContain('There is no such form for this day.');
  });
});

describe('a closing form, field by field (picture 84)', () => {
  it('a tick and one option are saved by the tap; who and when; a second tap does nothing', async () => {
    await closing({ day: day({ forms: [shared(CLOSING, [])] }) });
    expect(say()).toContain('At closing: 5 left');
    expect(say()).toContain('You can fill this until the next day is started.');
    hub.day = day({ forms: [shared(CLOSING, [answer(i('gas'), { type: 'tick' }, 'Bilal', pm(11, 31))])] });
    await click($(`${F('gas')} [role="checkbox"]`));
    expect(hub.sent).toEqual([{ name: 'AnswerFormField', payload: { business_day_id: 'D29', form_id: CLOSING.form_id, field_id: i('gas'), value: { type: 'tick' } } }]);
    expect(say(F('gas'))).toContain('Bilal · 11:31 PM');
    await click($(`${F('gas')} [role="checkbox"]`));
    expect(hub.sent).toHaveLength(1);
    await pick('clean', 'good');
    expect(last()).toMatchObject({ field_id: i('clean'), value: { type: 'choice', ids: [i('good')] } });
    check();
  });
  it('a marked option opens its note first; without one nothing is sent', async () => {
    await closing({ day: day({ forms: [shared(CLOSING, [])] }) });
    await pick('clean', 'bad');
    expect(hub.sent).toHaveLength(0);
    expect(say(F('clean'))).toContain('Write a note: what you saw or did.');
    await tap('Save', F('clean'));
    expect(say(F('clean'))).toContain('Write a note to save this.');
    note('clean', ' Floor is wet ');
    await tap('Save', F('clean'));
    expect(last()).toMatchObject({ value: { type: 'choice', ids: [i('bad')] }, note: 'Floor is wet' });
    check();
  });
  it('a number: both signs of digits and minus, the +/− button, the limits, a comma refused', async () => {
    await closing({ day: day({ forms: [shared(CLOSING, [])] }) });
    expect(say(F('freezer'))).toContain('−25 to −15 °C');
    expect(buttons('Save', F('freezer'))[0]!.disabled).toBe(true);
    type('freezer', '1,5');
    await tap('Save', F('freezer'));
    expect(say(F('freezer'))).toContain('Type a number, like 4 or 4.5');
    type('freezer', '123456789');
    await tap('Save', F('freezer'));
    expect(say(F('freezer'))).toContain('This number is too big.');
    type('freezer', '۱۸٫۵');
    await click($(`${F('freezer')} [aria-label="Plus or minus"]`));
    expect(say(F('freezer'))).not.toContain('Outside the limits');
    await tap('Save', F('freezer'));
    expect(last()).toMatchObject({ value: { type: 'number', n: -1850 } });
    type('freezer', '-9');
    expect(say(F('freezer'))).toContain('Outside the limits. Write what you saw or did.');
    await tap('Save', F('freezer'));
    expect(hub.sent).toHaveLength(1);
    note('freezer', 'Door was open.');
    await tap('Save', F('freezer'));
    expect(last()).toMatchObject({ value: { type: 'number', n: -900 }, note: 'Door was open.' });
    check();
  });
  it('several options, a text, a date and a time have Save', async () => {
    await closing({ day: day({ forms: [shared(CLOSING, [])] }) });
    await pick('off', 'oven');
    await pick('off', 'fan');
    await pick('off', 'oven');
    expect(hub.sent).toHaveLength(0);
    await tap('Save', F('off'));
    expect(last()).toMatchObject({ value: { type: 'choice', ids: [i('fan')] } });
    type('low', 'x'.repeat(101));
    await tap('Save', F('low'));
    expect(say(F('low'))).toContain('This text is too long.');
    expect(buttons('+ Add a note', F('low'))).toHaveLength(0);
    type('low', 'Onions');
    await tap('Save', F('low'));
    expect(last()).toMatchObject({ value: { type: 'text', text: 'Onions' } });
    type('gasday', '2026-12-31');
    await tap('Save', F('gasday'));
    expect(last()).toMatchObject({ value: { type: 'date', date: '2026-12-31' } });
    type('door', '23:45');
    await tap('Save', F('door'));
    expect(last()).toMatchObject({ value: { type: 'time', time: '23:45' } });
    check();
  });
  it('Take back names the time of the answer; a later one stays and is shown', async () => {
    await closing();
    expect(say(F('low'))).toContain('Onions, tissueSana · 11:40 PM');
    hub.answers = [no('CONFIG_STALE', { entity: 'answer' })];
    await tap('Take back', F('low'));
    expect(last()).toEqual({ business_day_id: 'D29', form_id: CLOSING.form_id, field_id: i('low'), value: null, seen_at: pm(11, 40) });
    expect(say(F('low'))).toContain('This was changed meanwhile. Look at it.');
    hub.day = day({ forms: [shared(CLOSING, [...CLOSED_SO_FAR.slice(0, 3), answer(i('low'), null, 'Sana', pm(11, 40), { changed: { name: 'Bilal', at: pm(11, 50) } })])] });
    await tap('Take back', F('low'));
    expect(say(F('low'))).toContain('Taken back · Bilal · 11:50 PM');
    expect($(`[name="${i('low')}"]`)).not.toBeNull();
    check();
  });
  it('a note is added to a saved tick, changed and taken off; the answer stays', async () => {
    await closing();
    await tap('+ Add a note', F('gas'));
    note('gas', 'Cylinder 2 is nearly empty.');
    await tap('Save', F('gas'));
    expect(last()).toMatchObject({ value: { type: 'tick' }, note: 'Cylinder 2 is nearly empty.' });
    expect(say(F('soap'))).toContain('Note: Only one bottle left.');
    await tap('Change', F('soap'));
    note('soap', '');
    await tap('Save', F('soap'));
    expect(last()).toEqual({ business_day_id: 'D29', form_id: CLOSING.form_id, field_id: i('soap'), value: { type: 'tick' } });
    check();
  });
  it('no answer: never "not saved", what was typed stays, and the hub’s answer is shown when it is back', async () => {
    vi.useFakeTimers();
    await closing();
    type('freezer', '−18');
    hub.answers = [() => ((hub.failRead = LOST), LOST)];
    await tap('Save', F('freezer'));
    expect(say(F('freezer'))).toContain('No answer from the hub. It may or may not be saved. What you typed is still here.');
    expect(($(`[name="${i('freezer')}"]`) as HTMLInputElement).value).toBe('−18');
    delete hub.failRead;
    hub.day = day({ forms: [shared(CLOSING, [...CLOSED_SO_FAR, answer(i('freezer'), { type: 'number', n: -1800 }, 'Bilal', pm(11, 45))])] });
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
    await flush(4);
    expect(say(F('freezer'))).toContain('−18 °CBilal · 11:45 PM');
    expect(say(F('freezer'))).not.toContain('No answer');
  });
  it('no answer and not written: the words go, what was typed can be saved again', async () => {
    await closing();
    type('freezer', '−18');
    hub.answers = [LOST];
    await tap('Save', F('freezer'));
    expect(say(F('freezer'))).not.toContain('No answer');
    await tap('Save', F('freezer'));
    expect(hub.sent.map((s) => s.payload['value'])).toEqual([{ type: 'number', n: -1800 }, { type: 'number', n: -1800 }]);
  });
  it('[P9-03] one option, the request lost: it stays marked with Save under it, nobody’s name, and Save sends it', async () => {
    await closing({ day: day({ forms: [shared(CLOSING, [])] }) });
    hub.answers = [LOST];
    await click($(`${F('clean')} [data-option="${i('fair')}"]`));
    const marked = () => $(`${F('clean')} [data-option="${i('fair')}"]`)!.getAttribute('aria-checked');
    expect(say(F('clean'))).not.toContain('No answer');
    expect(marked()).toBe('true');
    expect(say(F('clean'))).not.toContain('Bilal');
    await tap('Save', F('clean'));
    expect(hub.sent.map((s) => s.payload['value'])).toEqual([{ type: 'choice', ids: [i('fair')] }, { type: 'choice', ids: [i('fair')] }]);
  });
  describe('[P9-03] a tick or a "Take back" whose press had no answer (t-69)', () => {
    const NOT = 'Not saved. Tap again.';
    const AWAY = 'No answer from the hub. It may or may not be saved.';
    const lostNow = () => (hub.answers = [() => ((hub.failRead = LOST), LOST)]);
    const back = async (answers = hub.day!.forms.flatMap((f) => (f.kind === 'shared' && f.form.form_id === CLOSING.form_id ? f.answers : []))) => {
      delete hub.failRead;
      hub.day = day({ forms: [shared(CLOSING, answers)] });
      await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
      await flush(4);
    };
    const box = () => $(`${F('gas')} [role="checkbox"]`)!;
    const start = async (answers = CLOSED_SO_FAR) => {
      vi.useFakeTimers();
      await closing({ day: day({ forms: [shared(CLOSING, answers)] }) });
      lostNow();
    };
    it('a tick that is not there stays empty; the line comes only after the hub was read, and goes at the next tap', async () => {
      await start([]);
      await click(box());
      expect(say(F('gas'))).toContain(AWAY);
      expect(say(F('gas'))).not.toContain('What you typed');
      expect(say(F('gas'))).not.toContain(NOT);
      await back();
      expect(say(F('gas'))).toContain(NOT);
      expect(say(F('gas'))).not.toContain(AWAY);
      expect(box().getAttribute('aria-checked')).toBe('false');
      await reread();
      expect(say(F('gas'))).toContain(NOT);
      await click(box());
      expect(say(F('gas'))).not.toContain(NOT);
      expect(hub.sent).toHaveLength(2);
    });
    it('written and only the answer lost, or another person ticked meanwhile: that is shown, no line', async () => {
      for (const name of ['Bilal', 'Hamza']) {
        await start([]);
        await click(box());
        await back([answer(i('gas'), { type: 'tick' }, name, pm(11, 50))]);
        expect(say(F('gas'))).toContain(`${name} · 11:50 PM`);
        expect(say(F('gas'))).not.toContain(NOT);
        expect(say(F('gas'))).not.toContain(AWAY);
        m.unmount();
        m = mount();
      }
    });
    it('the line goes when the answer changes by itself', async () => {
      await start([]);
      await click(box());
      await back();
      await back([answer(i('gas'), { type: 'tick' }, 'Hamza', pm(11, 50))]);
      await reread();
      expect(say(F('gas'))).toContain('Hamza · 11:50 PM');
      expect(say(F('gas'))).not.toContain(NOT);
    });
    it('a lost "Take back" of any type: the answer stays with the line; done: open again; a new answer of another: theirs', async () => {
      await start();
      await tap('Take back', F('low'));
      expect(say(F('low'))).toContain(`Sana · 11:40 PM`);
      expect(say(F('low'))).toContain(AWAY);
      expect(say(F('low'))).not.toContain('What you typed');
      await back();
      expect(say(F('low'))).toContain('Onions, tissue');
      expect(say(F('low'))).toContain(NOT);
      lostNow();
      await tap('Take back', F('low'));
      await back([answer(i('low'), { type: 'text', text: 'Milk' }, 'Hamza', pm(11, 55))]);
      expect(say(F('low'))).toContain('MilkHamza · 11:55 PM');
      expect(say(F('low'))).not.toContain(NOT);
      lostNow();
      await tap('Take back', F('low'));
      await back([]);
      expect(say(F('low'))).not.toContain('Milk');
      expect(say(F('low'))).not.toContain(NOT);
    });
    it('[2nd] one option over a saved one never looks saved: the hub’s own answer is named, no "Take back", and the line; Cancel shows it again', async () => {
      await start([answer(i('clean'), { type: 'choice', ids: [i('bad')] }, 'Hamza', pm(11, 38), { note: 'Cleaner called' })]);
      await pick('clean', 'good');
      const marked = (id: string) => $(`${F('clean')} [data-option="${i(id)}"]`)!.getAttribute('aria-checked');
      const looks = () => {
        expect([marked('good'), marked('bad')]).toEqual(['true', 'false']);
        expect(say(F('clean'))).toContain('Bad · Hamza · 11:38 PM');
        expect(buttons('Take back', F('clean'))).toHaveLength(0);
      };
      looks();
      expect(say(F('clean'))).not.toContain(NOT);
      await back();
      looks();
      expect(say(F('clean'))).toContain(NOT);
      expect(buttons('Save', F('clean'))[0]!.disabled).toBe(false);
      await tap('Cancel', F('clean'));
      expect([marked('good'), marked('bad')]).toEqual(['false', 'true']);
      expect(say(F('clean'))).toContain('Cleaner called');
      expect(say(F('clean'))).not.toContain(NOT);
      expect(buttons('Take back', F('clean'))).toHaveLength(1);
    });
    it('[2nd] one option in an empty field: the line too, and the next tap on it sends it', async () => {
      await start([]);
      await pick('clean', 'fair');
      await back();
      expect(say(F('clean'))).toContain(NOT);
      await pick('clean', 'fair');
      expect(hub.sent).toHaveLength(2);
      expect(say(F('clean'))).not.toContain(NOT);
    });
    it('one option while another person chose another one: theirs is shown', async () => {
      await start([]);
      await pick('clean', 'fair');
      expect(say(F('clean'))).toContain(`${AWAY} What you typed is still here.`);
      await back([answer(i('clean'), { type: 'choice', ids: [i('good')] }, 'Hamza', pm(11, 50))]);
      expect($(`${F('clean')} [data-option="${i('good')}"]`)!.getAttribute('aria-checked')).toBe('true');
      expect($(`${F('clean')} [data-option="${i('fair')}"]`)!.getAttribute('aria-checked')).toBe('false');
      expect(buttons('Save', F('clean'))).toHaveLength(0);
    });
  });
  it('[P9-04] what is said under a field is brought into view', async () => {
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.textContent ?? ''); };
    try {
      vi.useFakeTimers();
      await closing();
      type('freezer', '−18');
      hub.answers = [() => ((hub.failRead = LOST), LOST)];
      await tap('Save', F('freezer'));
      expect(seen.at(-1)).toContain('No answer from the hub.');
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
  it('[QA P9-21] after Save the second of a double tap cannot fall on "Take back"; a tick does not wait', async () => {
    delete document.body.dataset['held'];
    await closing({ day: day({ forms: [shared(CLOSING, [])] }) });
    await click($(`${F('gas')} [role="checkbox"]`));
    expect([hub.sent.length, document.body.dataset['held']]).toEqual([1, undefined]);
    type('freezer', '−18');
    await tap('Save', F('freezer'));
    expect([hub.sent.length, document.body.dataset['held']]).toEqual([2, '']);
  });
  it('a double tap sends once; another tablet’s answer comes within a minute and leaves the typing alone', async () => {
    vi.useFakeTimers();
    await closing();
    type('freezer', '−1');
    await act(async () => {
      const b = $(`${F('door')} button.btn--primary`)!;
      setValue($(`[name="${i('door')}"]`), '23:45');
      b.click();
      b.click();
    });
    await flush(8);
    expect(hub.sent).toHaveLength(1);
    hub.day = day({ forms: [shared(CLOSING, [...CLOSED_SO_FAR, answer(i('off'), { type: 'choice', ids: [i('oven'), i('mixer')] }, 'Hamza', pm(11, 52))])] });
    await reread();
    expect(say(F('off'))).toContain('Oven, MixerHamza · 11:52 PM');
    expect(($(`[name="${i('freezer')}"]`) as HTMLInputElement).value).toBe('−1');
  });
  it('an opening form after the close, and a closing form after the next Start day, can no longer be changed', async () => {
    await show(`/forms/${OPENING.form_id}`, { day: day({ state: 'closed', forms: [shared(OPENING, [], { can_fill: false })] }) });
    expect(say()).toContain('This can no longer be changed.');
    expect(say(F('lights'))).toContain('Lights on');
    expect(($(`${F('lights')} [role="checkbox"]`) as HTMLButtonElement).disabled).toBe(true);
    m.unmount();
    m = mount();
    vi.useFakeTimers();
    await closing();
    hub.day = day({ business_day_id: 'D30', business_date: '2026-12-30', forms: [shared(CLOSING, [])] });
    await reread();
    expect(say()).toContain('This can no longer be changed.');
    expect(document.querySelectorAll('[data-field]')).toHaveLength(0);
  });
  it('the hub is not reached: the buttons are off and it is said', async () => {
    await closing({}, { online: false });
    expect(say()).toContain('The hub is not reached. What you typed is still here.');
    expect(($(`${F('clean')} [data-option="${i('fair')}"]`) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('an any-time form (pictures 85 – 87)', () => {
  const typeAll = async () => {
    await pick('which', 'big');
    type('temp', '−18');
  };
  it('Send marks what is empty; a full one goes out once with its id, and a new fill begins', async () => {
    await any();
    expect(say()).toContain('Nothing sent yet');
    expect(buttons('Send')[0]!.disabled).toBe(true);
    type('temp', '−18');
    await tap('Send');
    expect(hub.sent).toHaveLength(0);
    expect(say(F('which'))).toContain('Fill this.');
    expect(say()).toContain('1 field is still empty.');
    await pick('which', 'big');
    const { submission_id } = DRAFT()!;
    hub.subs = [sub(submission_id, 'Bilal', pm(8, 0), fill('big', -18))];
    await tap('Send');
    expect(last()).toEqual({ business_day_id: 'D29', submission_id, form_id: FREEZER.form_id, rev: 1, seen: 0, answers: fill('big', -18) });
    expect(say('[data-fill]')).toContain('Sent');
    expect(say(`[data-sent="${submission_id}"]`)).toContain('Bilal · 8:00 PMBig · −18 °C');
    expect(DRAFT()).toBeNull();
    check();
  });
  it('the sent ones: name, time, answers, "Changed"; put right under the same id; taken back', async () => {
    await any({ subs: SENT });
    expect(say('[data-sent="S2"]')).toContain('Nida · 5:45 PMChanged · Sana · 6:05 PMBig · −17 °C · Too much ice inside');
    await tap('Put right', '[data-sent="S2"]');
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('−17');
    type('temp', '−16');
    await tap('Send');
    expect(last()).toMatchObject({ submission_id: 'S2', seen: 2, rev: 1, answers: fill('big', -16, true) });
    expect($('[data-fill="new"]')).not.toBeNull();
    await tap('Take back', '[data-sent="S1"]');
    expect(last()).toMatchObject({ submission_id: 'S1', seen: 1, answers: null });
  });
  it('[P9-15] a "Put right" that was sent says so, also when its answer was lost and it is found again', async () => {
    await any({ subs: SENT });
    await tap('Put right', '[data-sent="S1"]');
    type('temp', '−16');
    delete document.body.dataset['held'];
    await tap('Send');
    expect(say('[data-fill="new"]')).toContain('Sent');
    expect(document.body.dataset['held']).toBe(''); // QA P9-21
    await tap('Put right', '[data-sent="S1"]');
    expect(say('[data-fill="right"] .kh-note')).toBe('');
    type('temp', '−17');
    hub.answers = [() => ((hub.subs = [...SENT.slice(0, 2), sub('S1', 'Hamza', pm(2, 10), fill('big', -17), { versions: 2, changed: { name: 'Bilal', at: pm(6, 5) } })]), LOST)];
    await tap('Send');
    expect(say('[data-fill="new"]')).toContain('Sent');
    expect(say()).not.toContain('No answer');
  });
  it('changed by another person meanwhile: what the hub has is shown, the typed stays, the next Send says it was seen', async () => {
    await any({ subs: SENT });
    await tap('Put right', '[data-sent="S1"]');
    type('temp', '−16');
    hub.subs = [...SENT.slice(0, 2), sub('S1', 'Hamza', pm(2, 10), fill('big', -17, true), { versions: 2, changed: { name: 'Sana', at: pm(6, 5) } })];
    hub.answers = [no('CONFIG_STALE', { entity: 'submission' })];
    await tap('Send');
    expect(say('[data-fill]')).toContain('This was changed meanwhile. Look at it and send again.Big · −17 °C · Too much ice insideChanged · Sana · 6:05 PM');
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('−16');
    await tap('Send');
    expect(last()).toMatchObject({ submission_id: 'S1', seen: 2 });
    hub.answers = [no('CONFIG_STALE', { entity: 'submission' })];
    await tap('Take back', '[data-sent="S3"]');
    expect(say('[data-sent="S3"]')).toContain('This was changed meanwhile. Look at it.');
  });
  it('[P9-05, P9-03] "Take back" without an answer: gone when the hub has it, and said when it has not', async () => {
    vi.useFakeTimers();
    await any({ subs: SENT });
    const S1 = '[data-sent="S1"]';
    for (const done of [false, true]) {
      hub.answers = [() => ((hub.failRead = LOST), LOST)];
      await tap('Take back', S1);
      expect(say(S1)).toContain('It may or may not be saved.');
      expect(say(S1)).not.toContain('What you typed');
      delete hub.failRead;
      if (done) hub.subs = [...SENT.slice(0, 2), sub('S1', 'Hamza', pm(2, 10), null, { versions: 2, changed: { name: 'Bilal', at: pm(6, 5) } })];
      await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
      await flush(4);
      expect(say(S1)).not.toContain('No answer');
      expect(say(S1).includes('Not saved. Tap again.')).toBe(!done);
    }
    expect(say(S1)).toContain('Taken back · Bilal · 6:05 PM');
  });
  it('[P9-05] "Take back" whose answer was lost, and the hub is there at once', async () => {
    await any({ subs: SENT });
    hub.answers = [() => ((hub.subs = [...SENT.slice(0, 2), sub('S1', 'Hamza', pm(2, 10), null, { versions: 2, changed: { name: 'Bilal', at: pm(6, 5) } })]), LOST)];
    await tap('Take back', '[data-sent="S1"]');
    expect(say('[data-sent="S1"]')).toContain('Taken back · Bilal');
    expect(say('[data-sent="S1"]')).not.toContain('No answer');
  });
  it('[P9-08] a "Put right" that is open when the next day starts: t-41, no Send, what was typed stays until Cancel', async () => {
    vi.useFakeTimers();
    await any({ subs: SENT });
    await tap('Put right', '[data-sent="S2"]');
    type('temp', '−16');
    hub.day = day({ business_day_id: 'D30', business_date: '2026-12-30' });
    hub.subs = [];
    await reread();
    await reread();
    expect(say('[data-fill="right"]')).toContain('A new day has started, or the day is closed. This can no longer be changed.');
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('−16');
    expect(buttons('Send')[0]!.disabled).toBe(true);
    expect(hub.sent).toHaveLength(0);
    await tap('Cancel');
    expect($('[data-fill="new"]')).not.toBeNull();
    expect(say()).not.toContain('This can no longer be changed.');
  });
  it('[P9-08] the day changes unseen: "Put right" and "Take back" go out with the day of the entry, and t-41 is said once the list is another', async () => {
    for (const press of ['Send', 'Take back']) {
      await any({ subs: SENT });
      if (press === 'Send') {
        await tap('Put right', '[data-sent="S2"]');
        type('temp', '−16');
      }
      hub.answers = [() => ((hub.day = day({ business_day_id: 'D30', business_date: '2026-12-30' })), (hub.subs = []), no('BUSINESS_DAY_NOT_OPEN', { submission_known: true }))];
      await tap(press, press === 'Send' ? undefined : '[data-sent="S2"]');
      expect(last()).toMatchObject({ business_day_id: 'D29', submission_id: 'S2' });
      expect(say('[data-fill]')).toContain('This can no longer be changed.');
      m.unmount();
      m = mount();
    }
  });
  it('the answer was lost but it was written: found again by its id, never sent twice', async () => {
    await any();
    await typeAll();
    const id = DRAFT()!.submission_id;
    hub.answers = [() => ((hub.subs = [sub(id, 'Bilal', pm(8, 0), fill('big', -18))]), LOST)];
    await tap('Send');
    expect(say('[data-fill]')).toContain('Sent');
    expect(say('[data-fill]')).not.toContain('No answer');
    expect(DRAFT()).toBeNull();
    expect(hub.sent).toHaveLength(1);
  });
  it('the answer was lost, the answers were changed: it goes on as a correction', async () => {
    vi.useFakeTimers();
    await any();
    await typeAll();
    const id = DRAFT()!.submission_id;
    hub.answers = [() => ((hub.failRead = LOST), LOST)];
    await tap('Send');
    expect(say('[data-fill]')).toContain('It may or may not be saved');
    type('temp', '−19');
    delete hub.failRead;
    hub.subs = [sub(id, 'Bilal', pm(8, 0), fill('big', -18))];
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
    await flush(4);
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('−19');
    await tap('Send');
    expect(last()).toMatchObject({ submission_id: id, seen: 1, answers: fill('big', -19) });
  });
  it('the page is left and opened again: the fill is there, with its id; another person has their own', async () => {
    await any();
    await typeAll();
    const id = DRAFT()!.submission_id;
    m.unmount();
    m = mount();
    await render(`/forms/${FREEZER.form_id}`, { me: { staff_id: 'S-OTHER', name: 'Sana' } });
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('');
    m.unmount();
    m = mount();
    await render(`/forms/${FREEZER.form_id}`);
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('−18');
    await tap('Send');
    expect(last()).toMatchObject({ submission_id: id });
  });
  it('typed yesterday: said on top; it asks the old day first, and only then takes this day and a new id', async () => {
    await any();
    await typeAll();
    const id = DRAFT()!.submission_id;
    m.unmount();
    m = mount();
    hub.day = day({ business_day_id: 'D30', business_date: '2026-12-30', forms: [anyTime()] });
    await render(`/forms/${FREEZER.form_id}`);
    expect(say('[data-old]')).toBe('Typed on 29 Dec, not sent yet.Clear');
    hub.answers = [no('BUSINESS_DAY_NOT_OPEN', { submission_known: false })];
    await tap('Send');
    expect(hub.sent.map((s) => [s.payload['business_day_id'], s.payload['submission_id'] === id])).toEqual([['D29', true], ['D30', false]]);
    expect(say('[data-fill]')).toContain('Sent');
    check();
  });
  it('typed yesterday and written there with other answers: nothing goes to the new day', async () => {
    await any();
    await typeAll();
    m.unmount();
    m = mount();
    hub.day = day({ business_day_id: 'D30', business_date: '2026-12-30', forms: [anyTime()] });
    await render(`/forms/${FREEZER.form_id}`);
    hub.answers = [no('BUSINESS_DAY_NOT_OPEN', { submission_known: true })];
    await tap('Send');
    expect(hub.sent).toHaveLength(1);
    expect(say('[data-fill]')).toContain('This can no longer be changed.');
    await tap('Clear');
    expect(DRAFT()).toBeNull();
    expect($('[data-old]')).toBeNull();
  });
  it('the day changed while typing: the words stay and it is said', async () => {
    await any();
    await typeAll();
    hub.answers = [() => ((hub.day = day({ business_day_id: 'D30', business_date: '2026-12-30', forms: [anyTime()] })), no('BUSINESS_DAY_NOT_OPEN', { submission_known: false }))];
    await tap('Send');
    expect(say('[data-fill]')).toContain('A new day has started. What you typed is still here. Send it again.');
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('−18');
  });
  it('the form was changed, or deleted, while it was filled', async () => {
    await any();
    await typeAll();
    const next = { ...FREEZER, rev: 2, fields: FREEZER.fields.slice(1) };
    hub.answers = [() => ((hub.day = day({ forms: [anyTime(0, { form: next })] })), no('CONFIG_STALE', { entity: 'form', gone: false }))];
    await tap('Send');
    expect(say('[data-fill]')).toContain('This form was just changed. Look at your answers and send again.');
    await tap('Send');
    expect(last()).toMatchObject({ rev: 2, answers: [{ field_id: i('temp'), value: { type: 'number', n: -1800 } }] });
    m.unmount();
    m = mount();
    await any({ day: day({ forms: [anyTime(3, { can_fill: false })] }), subs: SENT });
    expect(say('[data-fill]')).toContain('This form is no longer used.');
    await tap('Put right', '[data-sent="S1"]');
    expect(buttons('Send')).toHaveLength(1);
  });
  it('[QA P9-26] changed, and then deleted, while it was filled: only "no longer used" is said, and once', async () => {
    vi.useFakeTimers();
    await any();
    await typeAll();
    hub.day = day({ forms: [anyTime(0, { form: { ...FREEZER, rev: 2, fields: FREEZER.fields.slice(1) } })] });
    await reread();
    expect(say('[data-fill]')).toContain('This form was just changed.');
    hub.day = day({ forms: [anyTime(1, { form: { ...FREEZER, rev: 2 }, can_fill: false })] });
    await reread();
    expect(say('[data-fill]')).toBe('This form is no longer used.');
    m.unmount();
    m = mount();
    await any({ day: day() });
    await typeAll();
    hub.answers = [() => ((hub.day = day({ forms: [anyTime(1, { can_fill: false })] })), no('CONFIG_STALE', { entity: 'form', gone: true }))];
    await tap('Send');
    expect(say('[data-fill]')).toBe('This form is no longer used.');
  });
  it('[QA P9-27] deleted while it was open, and nothing of it was sent that day: it is "no longer used", under its own name', async () => {
    vi.useFakeTimers();
    await any({ day: day({ forms: [anyTime()] }) });
    await typeAll();
    hub.day = day({ forms: [] });
    await reread();
    expect(say()).toContain('This form is no longer used.');
    expect(say()).toContain(FREEZER.name);
    expect(say()).not.toContain('There is no such form for this day.');
  });
  it('the day is full, and a form changed too often', async () => {
    await any({ subs: SENT });
    await typeAll();
    hub.answers = [no('VALIDATION_FAILED', { issues: [{ path: 'submission_id', message: 'day_full' }] })];
    await tap('Send');
    expect(say('[data-fill]')).toContain('No more can be sent for this day. The most is 200.');
    expect(($(`[name="${i('temp')}"]`) as HTMLInputElement).value).toBe('−18');
    hub.answers = [no('VALIDATION_FAILED', { issues: [{ path: 'submission_id', message: 'too_many_versions' }] })];
    await tap('Take back', '[data-sent="S1"]');
    expect(say('[data-sent="S1"]')).toContain('This was changed too often. It cannot be changed again.');
  });
});

describe('the card and the row (pictures 82, 88 – 90)', () => {
  const put = async (what: 'card' | 'row', over: Partial<FakeForms>) => {
    m.unmount();
    m = mount();
    hub = fakeForms(over);
    m.render(<ShellContext.Provider value={formsShell(hub)}>{what === 'card' ? <FormsCard from="manager" /> : <ClosingFormsRow />}</ShellContext.Provider>);
    await flush(8);
  };
  it('the card: a line for each when; after the close the opening line goes and what is left is said', async () => {
    await put('card', {});
    expect(say('[data-forms-card]')).toBe('Tasks and formsAt opening: all filledAt closing: 3 leftAny time: 1 formOpen');
    await tap('Open');
    expect(window.location.hash).toBe('#/forms?from=manager');
    await put('card', { day: day({ state: 'closed' }) });
    expect(say('[data-forms-card]')).toBe('Tasks and formsAt closing: 3 left. Fill them before you switch off.Any time: 1 formOpen');
    await put('card', { day: day({ forms: [] }) });
    expect($('[data-forms-card]')).toBeNull();
    await put('card', { failRead: LOST });
    expect(say('[data-forms-card]')).toContain('The forms could not be checked.');
  });
  it('the row speaks for all closing forms; nothing to say = no row; never red', async () => {
    await put('row', {});
    expect(say('[data-check-row="forms"]')).toBe('Closing forms: 3 not filled. You can still fill them after the close.Open');
    expect($('[data-check-row="forms"]')!.className).toBe('dk-check dk-check--warn');
    await put('row', { day: day({ forms: [shared(CLOSING, CLOSED_SO_FAR, { missing: 1, look: 2 })] }) });
    expect(say('[data-check-row="forms"]')).toContain('Closing forms: 1 not filled. You can still fill it after the close.2 to look at');
    await put('row', { day: day({ forms: [shared(CLOSING, [], { missing: 0, look: 1 })] }) });
    expect(say('[data-check-row="forms"]')).toContain('Closing forms: 1 to look at');
    for (const forms of [[shared(CLOSING, [], { missing: 0 })], [anyTime()], [shared(OPENING, [])]]) {
      await put('row', { day: day({ forms }) });
      expect($('[data-check-row="forms"]')).toBeNull();
    }
    await put('row', { day: null });
    expect($('[data-check-row="forms"]')).toBeNull();
    await put('row', { failRead: LOST });
    expect(say('[data-check-row="forms"]')).toContain('The forms could not be checked.');
    await put('row', { day: day({ forms: [], left_out: 2 }) });
    expect(say('[data-check-row="forms"]')).toContain('Some forms cannot be shown.');
  });
});
