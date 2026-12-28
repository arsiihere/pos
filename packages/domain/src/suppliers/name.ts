/** 14 v0.3 P-3: two suppliers of a branch have the same name when these are equal; one home for the hub and the cloud. */
export const supplierNameKey = (name: string): string => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** P-22: the fixed petty cash category of a supplier's money; never in the settings' list. */
export const SUPPLIER_PAYMENT_CATEGORY = 'supplier_payment';
/** ⚠️ 14 v0.3 P-22: how reports, like the settings' categories, name it. */
export const SUPPLIER_PAYMENT_NAME = 'Supplier payment';
