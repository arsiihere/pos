import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN, NOW, requestRow, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { RequestNote } from '../billing/contracts';
import { createAnswerSender } from './answer';
import { AnswerSheet } from './AnswerSheet';
import { OpenCard } from './ui';

// ⚠️ 05 v1.0.79 QA18-19 (QA17 NIT 24 failed in use): the phone inbox's discount card printed the reason twice —
// “Regular customer” in the card's detail line and Regular customer again in the request's facts line. The real card,
// with the real facts read (`/queries/request-note`), names it once.

let m: Mounted;
afterEach(() => m?.unmount());

const note: RequestNote = { alert_id: 'D1', kind: 'discount', reason_code: 'regular_customer', note: null };

function shellWith(n: RequestNote): Shell {
  const api = { query: async () => ({ ok: true as const, data: n }) };
  return { api } as unknown as Shell;
}

const discount = row({
  alert_id: 'D1',
  kind: 'discount',
  family: 'action',
  raised_at: NOW - 2 * MIN,
  lock: { kind_label_key: 'alert.discount.lock', table_code: '4', point_code: null, requester_name: 'Zain' },
  card: { kind_label_key: 'alert.discount.card', table_code: '4', point_code: null, requester_name: 'Zain', device_name: 'Counter 1', details: { amount: 39_500, reason: 'regular_customer' } },
});

async function render(n: RequestNote): Promise<string> {
  m = mount();
  m.render(
    <ShellContext.Provider value={shellWith(n)}>
      <OpenCard row={discount} nowMs={NOW} utcOffsetMs={0} onOpen={() => undefined} />
    </ShellContext.Provider>,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return m.text();
}

describe('[05 v1.0.79 QA18-19] the inbox discount card names its reason once', () => {
  it('reason only: "Regular customer" once, never quoted and again plain', async () => {
    const text = await render(note);
    expect(text.match(/Regular customer/g)).toHaveLength(1);
  });

  it('reason and a note: the reason once, the note once', async () => {
    const text = await render({ ...note, note: 'family of the owner' });
    expect(text.match(/Regular customer/g)).toHaveLength(1);
    expect(text.match(/family of the owner/g)).toHaveLength(1);
  });
});

describe('[05 v1.0.79 QA18-19] the answer sheet opened from it names the reason once', () => {
  it('the Reason row only, never again in the facts line', async () => {
    const link = { isUp: () => true, subscribe: () => () => undefined };
    const sender = createAnswerSender({ link, context: () => null, fetch: vi.fn(), newCommandId: () => 'C' } as never);
    const r = requestRow({ alert_id: 'D1', kind: 'discount', lock: discount.lock, card: discount.card! });
    m = mount();
    m.render(
      <ShellContext.Provider value={shellWith(note)}>
        <AnswerSheet row={r} canAnswer me={{ staffId: 'S-IMRAN', name: 'Imran' }} sender={sender} link={link} nowMs={NOW} utcOffsetMs={0} sheet={false} onClose={() => undefined} onToast={() => undefined} />
      </ShellContext.Provider>,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(m.text().match(/Regular customer/g)).toHaveLength(1);
  });
});
