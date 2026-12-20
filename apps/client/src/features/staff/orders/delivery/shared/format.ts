import { language } from '../../../../../i18n';

// ⚠️ 12 v1.4 §8: a short hub-local date ("3 Dec") for the delivery screens (blacklist entries, last used address).
export function shortDate(ms: number, utcOffsetMs: number): string {
  return new Intl.DateTimeFormat(language() === 'ur' ? 'ur-PK' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(ms + utcOffsetMs);
}
