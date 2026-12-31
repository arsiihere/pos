import { t, language } from '.';

// Urdu round (QA P9-50): a way to pay, a petty cash category and a reason are data the owner can rename; the hub keeps
// the name as it was typed. The names the system itself puts in at the start read in Urdu; any other stays as typed.
const URDU: Readonly<Record<string, string>> = {
  Cash: 'کیش',
  Card: 'کارڈ',
  JazzCash: 'جاز کیش',
  Easypaisa: 'ایزی پیسہ',
  Supplies: 'سامان',
  Utilities: 'یوٹیلیٹی بل',
  Transport: 'رکشہ / پیٹرول',
  'Staff advance': 'عملے کو ایڈوانس',
  Other: 'دیگر',
  'Supplier payment': 'سپلائر کو ادائیگی',
  // the reasons a new restaurant starts with (discount, free item)
  'Regular customer': 'پرانا گاہک',
  'Remake / quality': 'دوبارہ بنانا / کوالٹی',
};
export function seedName(name: string): string {
  if (name === 'Delivery charge') return t('delivery.item.default_name');
  if (language() !== 'ur') return name;
  // "Card · HBL": the word in Urdu, the bank as the owner named it (as the desk's `methodName`)
  if (name.startsWith('Card · ')) return `${URDU['Card']!} · ${name.slice(7)}`;
  return Object.hasOwn(URDU, name) ? URDU[name]! : name;
}
