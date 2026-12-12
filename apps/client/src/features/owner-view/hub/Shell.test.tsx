import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import { OwnerViewHubShell } from './Shell';

let m: Mounted;
afterEach(() => m.unmount());

describe('[07 §8 G-13] /admin/owner/ shell', () => {
  it('starts with "← Hub admin", a link to /admin, under the Owner view title', () => {
    m = mount();
    m.render(<OwnerViewHubShell />);
    const back = m.button('← Hub admin');
    expect(back.getAttribute('href')).toBe('/admin');
    expect(m.container.querySelector('h1')?.textContent).toBe('Owner view');
  });
});
