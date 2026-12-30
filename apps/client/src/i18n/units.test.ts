import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from './index';
import { ur } from './ur';
import { quantityText, unitWord } from './units';

// 08e, owner 2026-12-30: کلو، گرام، لیٹر on every page, and one word for a recipe: ریسیپی
afterEach(() => setLanguage('en'));
describe('one word for one thing', () => {
  it('English reads as before', () => {
    expect([quantityText(2_600, 'g'), quantityText(500, 'ml'), quantityText(8, 'piece')]).toEqual(['2.6 kg', '0.5 L', '8']);
    expect(['kg', 'g', 'l', 'ml', 'peti'].map(unitWord)).toEqual(['kg', 'g', 'L', 'ml', 'peti']);
  });
  it('Urdu has the Urdu word; a unit the owner named stays as named', () => {
    setLanguage('ur');
    expect([quantityText(2_600, 'g'), quantityText(500, 'ml'), quantityText(8, 'piece')]).toEqual(['2.6 کلو', '0.5 لیٹر', '8']);
    expect(['kg', 'g', 'l', 'ml', 'peti'].map(unitWord)).toEqual(['کلو', 'گرام', 'لیٹر', 'ملی لیٹر', 'peti']);
  });
  it('no Urdu text has a Latin unit or the other word for a recipe', () => {
    const wrong = Object.entries(ur).filter(([, v]) => /ترکیب/.test(v) || /(^|[^A-Za-z{}])(kg|g|ml|L)([^A-Za-z{}]|$)/.test(v));
    expect(wrong).toEqual([]);
  });
});
