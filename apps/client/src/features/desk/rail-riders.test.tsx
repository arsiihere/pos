// 12 v1.5 §8 desk Riders (§11 task 11b; frames RiderReturn, DebtRepay): the rail's Riders slot shows on To pay (after the
// give-backs, before the bills), never on "Paid · my shift" and never on a failed read.
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { Rail, type RailProps } from './Rail';

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

const props = (o: Partial<RailProps> = {}): RailProps => ({ ...base, ...o }) as RailProps;
const base: RailProps = {
  rows: [],
  search: null,
  mode: 'normal',
  rush: false,
  now: 0,
  asOf: null,
  selKey: null,
  seg: 'pay',
  paidCount: 0,
  takings: { card_minor: 0, bills: 0, due_minor: 0 },
  onPick: () => {},
  onSeg: () => {},
  onRetry: () => {},
  onSearchFocus: () => {},
  onTool: () => {},
  riders: <div data-riders-slot="">Riders</div>,
  giveBacks: <div data-give-backs-slot="">give backs</div>,
};

describe('[12 v1.5 §8] Rail Riders slot', () => {
  it('on To pay: after the give-backs, before the bills', () => {
    m = mount();
    m.render(<Rail {...props()} />);
    const list = m.container.querySelector('.dk-list')!;
    const riders = list.querySelector('[data-riders-slot]');
    expect(riders).not.toBeNull();
    expect(list.querySelector('[data-give-backs-slot]')!.compareDocumentPosition(riders!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('not on Paid · my shift, not on a failed read', () => {
    m = mount();
    m.render(<Rail {...props({ seg: 'paid' })} />);
    expect(m.container.querySelector('[data-riders-slot]')).toBeNull();
    m.render(<Rail {...props({ mode: 'error' })} />);
    expect(m.container.querySelector('[data-riders-slot]')).toBeNull();
  });
});
