import { z } from 'zod';

// ⚠️ 13 v1.1 §6.0: shared fields of the customer events.
export const CustomerId = z.string().min(1);
/** `parsePhone`'s output: the typed digits, 10–13 (02b §3.1 / 13 P-1). Never a phone key. */
export const PhoneDigits = z.string().regex(/^\d{10,13}$/);
export const CustomerName = z.string().min(1).max(40);
export const AddressLabel = z.enum(['home', 'office', 'other']);
export const BLACKLIST_REASONS = ['refused', 'not_found', 'wrong_address', 'fake_order', 'other'] as const;
export const BlacklistReason = z.enum(BLACKLIST_REASONS);
export const CustomerSource = z.enum(['manual', 'order']);
