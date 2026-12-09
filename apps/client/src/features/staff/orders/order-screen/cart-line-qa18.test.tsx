import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { CartLineRow, type LineView } from './CartLine';

// ⚠️ 05 v1.0.79 QA18-22 (counter takeaway cart, the row's own stepper): at quantity 1 "One less" was a dead button and a
// line came off only by tapping it › Remove, with no hint. At 1 the stepper's first button IS Remove (named so, the x
// glyph); above 1 it is One less. The tablet's open-line stepper is unchanged.
let m: Mounted;
afterEach(() => m?.unmount());

const config = aBranchConfig();
const item = config.items[0]!;
const view = (quantity: number, o: Partial<LineView> = {}): LineView => ({
  line: { key: 'K', item_id: item.item_id, quantity, options: [] },
  eta_ms: 2_400_000,
  moved: false,
  zone_name: null,
  problem: null,
  open: false,
  cap: null,
  ...o,
});

function render(quantity: number, alwaysStepper = true, o: Partial<LineView> = {}) {
  const actions = { toggle: vi.fn(), setUnits: vi.fn(), remove: vi.fn(), edit: vi.fn() };
  m = mount();
  m.render(<CartLineRow view={view(quantity, o)} config={config} unitOf={() => 'piece'} utcOffsetMs={0} actions={actions} alwaysStepper={alwaysStepper} />);
  const first = m.container.querySelector<HTMLButtonElement>('.step button')!;
  return { actions, first };
}

describe('[05 v1.0.79 QA18-22] takeaway cart: at quantity 1 the stepper removes the line', () => {
  it('quantity 1: the first button reads "Remove", is enabled, and removes the line', () => {
    const { actions, first } = render(1);
    expect(first.getAttribute('aria-label')).toBe('Remove');
    expect(first.disabled).toBe(false);
    m.click(first);
    expect(actions.remove).toHaveBeenCalledWith('K');
    expect(actions.setUnits).not.toHaveBeenCalled();
  });

  it('quantity 2: "One less" sets 1, never removes', () => {
    const { actions, first } = render(2);
    expect(first.getAttribute('aria-label')).toBe('One less');
    m.click(first);
    expect(actions.setUnits).toHaveBeenCalledWith('K', 1);
    expect(actions.remove).not.toHaveBeenCalled();
  });

  it('the tablet (open line, no row stepper) keeps "One less" off at 1', () => {
    const { first } = render(1, false, { open: true });
    expect(first.getAttribute('aria-label')).toBe('One less');
    expect(first.disabled).toBe(true);
  });
});
