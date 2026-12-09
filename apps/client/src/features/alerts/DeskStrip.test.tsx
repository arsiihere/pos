import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, row } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskAlertStrip } from './DeskStrip';

// 05 v1.0.51 QE-1 (R3-16, R3-15): on the cashier desk the alert cards never float over content — a one-line strip at the
// top of the rail ("2 requests · Open") opens them in a sheet; urgent makes the strip red; nothing else moves.

let m: Mounted;
let host: HTMLElement;
beforeEach(() => {
  m = mount();
  // the desk rail's strip slot (Rail.tsx `[data-alert-strip]`)
  host = document.createElement('div');
  host.setAttribute('data-alert-strip', '');
  document.body.appendChild(host);
});
afterEach(() => {
  m.unmount();
  host.remove();
  setLanguage('en');
});

const info = (id: string) => row({ alert_id: id, family: 'action' });

describe('[05 v1.0.51 QE-1, R3-16] the cashier desk’s alert strip', () => {
  it('two requests → "2 requests · Open" in the rail’s strip slot; no card floats anywhere (no .abns)', async () => {
    m.render(<DeskAlertStrip rows={[info('A1'), info('A2')]} nowMs={NOW} noApprover={false} onOpen={() => {}} />);
    await flush(4);
    const strip = host.querySelector<HTMLElement>('[data-strip]')!;
    expect(strip).not.toBeNull();
    // ⚠️ 05 v1.0.76 QA17 NIT 27: the requests this counter can ANSWER — never read as "Your requests waiting" (3)
    expect(strip.textContent).toContain('2 requests to answer·Open');
    expect(strip.textContent).not.toContain('· ·');
    expect(strip.querySelector('button')!.textContent).toContain('Open');
    expect(strip.className).not.toContain('dk-alerts__strip--urgent');
    expect(document.querySelector('.abns')).toBeNull();
  });

  it('an urgent one makes the strip red', async () => {
    m.render(<DeskAlertStrip rows={[info('A1'), row({ alert_id: 'U1', family: 'urgent' })]} nowMs={NOW} noApprover={false} onOpen={() => {}} />);
    await flush(4);
    expect(host.querySelector('[data-strip]')!.className).toContain('dk-alerts__strip--urgent');
  });

  it('Open → a sheet with every card (not two); a card’s Open answers it and closes the sheet', async () => {
    const onOpen = vi.fn();
    const rows = [info('A1'), info('A2'), info('A3')];
    m.render(<DeskAlertStrip rows={rows} nowMs={NOW} noApprover={false} onOpen={onOpen} />);
    await flush(4);
    host.querySelector<HTMLButtonElement>('[data-strip] button')!.click();
    await flush(4);
    const sheet = document.querySelector<HTMLElement>('[data-strip-sheet]')!;
    expect(sheet).not.toBeNull();
    expect(sheet.querySelectorAll('[data-alert]')).toHaveLength(3);
    expect(sheet.querySelector('.abn__more')).toBeNull();
    sheet.querySelector<HTMLButtonElement>('[data-alert="A2"] button')!.click();
    await flush(4);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ alert_id: 'A2' }));
    expect(document.querySelector('[data-strip-sheet]')).toBeNull();
  });

  it('nothing new → the strip stays (same slot, "No new requests"), so the rail never jumps (R3-15); no-approver reads in the same line', async () => {
    m.render(<DeskAlertStrip rows={[]} nowMs={NOW} noApprover onOpen={() => {}} />);
    await flush(4);
    const strip = host.querySelector<HTMLElement>('[data-strip]')!;
    expect(strip.textContent).toContain('No new requests');
    expect(strip.textContent).toContain('No one can approve requests right now');
    expect(strip.querySelector('button')).toBeNull();
  });

  it('one request reads "1 request"', async () => {
    m.render(<DeskAlertStrip rows={[info('A1')]} nowMs={NOW} noApprover={false} onOpen={() => {}} />);
    await flush(4);
    expect(host.querySelector('[data-strip]')!.textContent).toContain('1 request to answer·Open');
  });
});
