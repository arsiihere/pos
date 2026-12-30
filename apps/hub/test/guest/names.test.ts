import { expect, it } from 'vitest';
import { distinct } from '../../src/guest/names.js';

it('[02q V-10] QA P7-9: a second equal name gets a number that nobody on this bill has', () => {
  expect(distinct(['Ali', 'Sara', 'ali', 'Ali 2', 'Ali'])).toEqual(['Ali', 'Sara', 'ali 3', 'Ali 2', 'Ali 4']);
  expect(distinct(['Guest 1', 'Guest 1', 'Guest 2'])).toEqual(['Guest 1', 'Guest 3', 'Guest 2']);
  expect(distinct([null, 'Ali'])).toEqual([null, 'Ali']);
});
