import { t, language } from '.';
import { seedNameUr } from './seed-names-ur';

/** A name the system itself put in at the start, in the screen's language (the list: seed-names-ur.ts); any other as typed. */
export function seedName(name: string): string {
  if (name === 'Delivery charge') return t('delivery.item.default_name');
  return language() === 'ur' ? seedNameUr(name) : name;
}
