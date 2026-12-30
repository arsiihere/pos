import { afterEach, expect, it } from 'vitest';
import { mount } from '../../../../../test/dom';
import { setLanguage } from '../../../../i18n';
import { Tile, type TileModel } from './MenuTiles';

// 02b v1.0.73 LF-7 (QA S-6): a dish sold by weight says its weight on the badge ("14 kg"), never its grams ("14000").

const tile = (over: Partial<TileModel>): TileModel => ({ id: 'i', kind: 'item', name: 'Fish', sub: null, price_minor: 320_000, from: false, per: null, availability: { state: { kind: 'ok' }, orderable: true, cap: null }, zone: null, in_cart: 0, ...over });
const badge = (over: Partial<TileModel>) => {
  const m = mount();
  m.render(<Tile tile={tile(over)} onTap={() => undefined} />);
  const el = m.container.querySelector('.qty');
  const seen = el === null ? null : [el.textContent, el.getAttribute('aria-label')];
  m.unmount();
  return seen;
};

afterEach(() => setLanguage('en'));

it('[02b v1.0.73 LF-7] the badge: a count, a weight, a volume; none while nothing is weighed', () => {
  expect(badge({ in_cart: 3 })).toEqual(['3', '3 in order']);
  expect(badge({ in_cart: 14_000, per: 'kg' })).toEqual(['14 kg', '14 kg in order']);
  expect(badge({ in_cart: 500, per: 'l' })).toEqual(['0.5 L', '0.5 L in order']);
  expect(badge({ in_cart: 0, per: 'kg' })).toBeNull();
  setLanguage('ur');
  expect(badge({ in_cart: 14_000, per: 'kg' })![0]).toBe('14 کلو');
});
