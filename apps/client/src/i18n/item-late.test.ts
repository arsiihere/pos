import { expect, it } from 'vitest';
import { itemLateText } from './item-late';

it('[03b v1.0.55 KR4-2] the dish and its minutes; two numbers never run into one another', () => {
  expect(itemLateText('Karahi', 8)).toBe('Karahi 8 min late');
  expect(itemLateText('Seekh Kabab ×6', 21)).toBe('Seekh Kabab ×6 · 21 min late');
  expect(itemLateText(null, 4)).toBe('4 min late');
});
