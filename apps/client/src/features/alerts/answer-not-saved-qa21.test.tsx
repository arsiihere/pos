import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOW, requestRow } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import { createAnswerSender, type HubLink } from './answer';
import { AnswerSheet } from './AnswerSheet';

// ⚠️ 01d v1.3.32 (QA21-22, MINOR): Imran typed his PIN while the hub restarted; the card went back to Approve with no
// word and he had to approve again. A lost answer says "Not saved · try again" — in the sheet and as a toast.

let m: Mounted;
afterEach(() => m?.unmount());

const CTX = { deviceToken: 'dev', sessionToken: 'sess', tenantId: 'T1', branchId: 'B1', deviceId: 'D1', staffId: 'S-IMRAN' };

function setup() {
  const hub: HubLink = { isUp: () => true, subscribe: () => () => undefined };
  // the hub drops mid-request: the fetch itself fails (no reply)
  const fetch = vi.fn(async () => {
    throw new TypeError('Failed to fetch');
  });
  const sender = createAnswerSender({ link: hub, context: () => CTX, fetch, newCommandId: () => '01JCMD' });
  const onToast = vi.fn();
  m = mount();
  m.render(<AnswerSheet row={requestRow({ alert_id: 'R1' })} canAnswer me={{ staffId: 'S-IMRAN', name: 'Imran' }} sender={sender} link={hub} nowMs={NOW} utcOffsetMs={0} sheet={false} onClose={() => undefined} onToast={onToast} />);
  return { fetch, onToast };
}

describe('[01d v1.3.32 QA21-22] a lost approval says "Not saved · try again"', () => {
  it('PIN typed, the hub drops: the PIN step says Not saved · try again, a warn toast says it too; Approve can be tried again', async () => {
    const s = setup();
    m.click(m.button('Approve'));
    const keys = m.container.querySelector('.pin__keys')!;
    for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
    m.click(m.button('Approve', keys));
    await flush(4);
    expect(s.fetch).toHaveBeenCalledTimes(1);
    expect(m.text()).toContain('Not saved · try again');
    expect(m.text()).not.toContain('Approved');
    expect(s.onToast).toHaveBeenCalledWith(expect.objectContaining({ text: 'Not saved · try again', tone: 'warn' }));
    // still on the PIN step: the person can type the PIN again and send
    expect(m.container.querySelector('.pin__keys')).not.toBeNull();
  });
});
