import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOW, VOID_CARD, requestRow } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import { createAnswerSender, type HubLink } from './answer';
import { AnswerSheet } from './AnswerSheet';

// 01d v1.3.31 PQ19-13 (QA19-13): a "Running late" notice offers only what does something. Accept releases the slip's
// ready (`done`) lines (03a planRelease); with nothing ready it did nothing ("Accept just removes it"). So: with a ready
// line, "Wait" / "Send what's ready" (the late card's words); with none, only Close.

let m: Mounted;
afterEach(() => m?.unmount());

const hub: HubLink = { isUp: () => true, subscribe: () => () => undefined };
const CTX = { deviceToken: 'dev', sessionToken: 'sess', tenantId: 'T1', branchId: 'B1', deviceId: 'D1', staffId: 'S-SANA' };

function sheet(states: Array<'added' | 'cooking' | 'done'>) {
  const fetch = vi.fn(async () => reply(200, { data: { result: { alert_id: 'R1', decision: 'accept', answered_at: NOW } } }));
  const sender = createAnswerSender({ link: hub, context: () => CTX, fetch, newCommandId: () => '01JCMD' });
  const row = requestRow({
    alert_id: 'R1',
    kind: 'slip_warning',
    family: 'action',
    answers: ['accept', 'decline'],
    needs_pin: 'never',
    lock: { kind_label_key: 'alert.slip_warning.lock', table_code: '#1', point_code: null, requester_name: null },
    card: { ...VOID_CARD, kind_label_key: 'alert.slip_warning.card', table_code: '#1', details: { minutes_late: 4, lines: states.map((state, i) => ({ name: `Dish ${i}`, quantity: 1, state })) } },
  });
  m = mount();
  m.render(
    <AnswerSheet row={row} canAnswer me={{ staffId: 'S-SANA', name: 'Sana' }} sender={sender} link={hub} nowMs={NOW} utcOffsetMs={0} sheet={false} onClose={vi.fn()} onToast={vi.fn()} />,
  );
  const labels = () => [...m.container.querySelectorAll('button')].map((b) => b.textContent?.trim()).filter((s) => s !== '');
  return { fetch, labels };
}

describe('[01d v1.3.31 PQ19-13] the slip notice offers only actions that do something', () => {
  it('nothing ready: no Accept / Decline, only Close', () => {
    const s = sheet(['added', 'cooking']);
    expect(s.labels()).not.toContain('Accept');
    expect(s.labels()).not.toContain('Decline');
    expect(s.labels()).not.toContain("Send what's ready");
    expect(s.labels()).toContain('Close');
  });

  it("a ready line: Wait / Send what's ready; Send answers accept", async () => {
    const s = sheet(['done', 'cooking']);
    expect(s.labels()).toEqual(expect.arrayContaining(['Wait', "Send what's ready"]));
    expect(s.labels()).not.toContain('Accept');
    m.click(m.button("Send what's ready"));
    await flush();
    expect(JSON.parse((s.fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).payload).toEqual({ alert_id: 'R1', decision: 'accept', method: 'session' });
  });
});
