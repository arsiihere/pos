import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createShiftFixture } from '../testing/manager-fake';

// ⚠️ 05 v1.0.80 QA19-28 (NIT): ONE "Open my shift" design — the banner's Open your shift (#/shift?back=…) showed an older
// full page (ShiftScreen's form) while the Cash desk shows its side panel (OpenShiftCard). The counter's #/shift with no
// open shift now shows that same card; once open it goes back where it came from (QK-9).

const nav = vi.hoisted(() => ({ to: [] as string[] }));
const hub = vi.hoisted(() => ({ opened: [] as unknown[], openErr: null as null | { code: string; details: Record<string, unknown> } }));
vi.mock('../../../app/router', () => ({ navigate: (p: string) => void nav.to.push(p) }));
vi.mock('../../billing/ShiftScreen', () => ({ ShiftScreen: () => <main className="b5-page" data-probe="old-shift-page" /> }));
vi.mock('../data/manager-live', () => ({ liveShift: () => createShiftFixture({ none: true }) }));
vi.mock('../data/live', () => ({
  liveDesk: () => ({
    shift: async () => ({ ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', message: '', details: { device_name: 'Counter 1', last_counted_minor: 1_250_000, drawer_held_by: null } } }),
    openShift: async (p: unknown) => {
      hub.opened.push(p);
      return hub.openErr === null ? { ok: true, data: { shift_id: 'SH-1' } } : { ok: false, error: { kind: 'api', status: 409, message: '', ...hub.openErr } };
    },
  }),
}));
const noop = () => () => undefined;
vi.mock('../../staff/shell/hooks', () => ({
  useShell: () => SHELL,
}));
const SHELL = {
  api: { roster: async () => ({ ok: true, data: { staff: [] } }) },
  config: { subscribe: noop, snapshot: () => null },
  clock: { utcOffsetMs: 5 * 3_600_000, nowMs: () => 0 },
  live: { subscribe: noop },
  contextSlot: { set: () => undefined },
  toasts: { show: () => undefined },
  permissions: { allowed: () => true },
  me: { name: 'Sana' },
  online: true,
  phone: false,
  portrait: false,
  device: { type: 'cashier_kiosk', id: 'D-K1' },
};

const { ShiftRoute } = await import('./ShiftRoute');

let m: Mounted;
beforeEach(() => {
  m = mount();
  nav.to = [];
  hub.opened = [];
  hub.openErr = null;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);

describe('[05 v1.0.80 QA19-28] one "Open my shift" design', () => {
  for (const lang of ['en', 'ur'] as const)
    it(`the banner's Open your shift (#/shift?back=/takeaway) shows the Cash desk's open card; Enter opens with the drawer and goes back (${lang})`, async () => {
      setLanguage(lang);
      m.render(<ShiftRoute back="/takeaway" />);
      await flush(10);
      expect($('[data-probe="old-shift-page"]'), 'never the older full page').toBeNull();
      expect($('.dk-root .dk-pay [data-open-shift-go]'), 'the Cash desk card').not.toBeNull();
      expect($('.dk-pay .dk-chips .is-sel')!.textContent, 'the drawer\'s last counted cash first').toContain('12,500');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await flush(10);
      expect(hub.opened).toEqual([{ float_minor: 1_250_000, as_drawer: true }]);
      expect(nav.to).toEqual(['/takeaway']);
    });

  it('a tablet (no drawer, QA17-17) keeps its own open form', async () => {
    SHELL.device = { type: 'tablet', id: 'D-T1' };
    try {
      m.render(<ShiftRoute back="/takeaway" />);
      await flush(10);
      expect($('[data-probe="old-shift-page"]')).not.toBeNull();
      expect($('[data-open-shift-go]')).toBeNull();
    } finally {
      SHELL.device = { type: 'cashier_kiosk', id: 'D-K1' };
    }
  });

  it('another person\'s shift on this drawer: says whose, stays', async () => {
    hub.openErr = { code: 'DRAWER_IN_USE', details: { staff_name: 'Ali' } };
    m.render(<ShiftRoute back="/takeaway" />);
    await flush(10);
    $('[data-open-shift-go]')!.click();
    await flush(10);
    expect(m.container.textContent).toContain('Ali');
    expect(nav.to).toEqual([]);
  });
});
