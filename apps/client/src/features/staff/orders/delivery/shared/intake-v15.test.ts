import { describe, expect, it } from 'vitest';
import { areaMatches, changeToBring, deliverySubmitOf, longerThanUsual, notPrintable, openDeliveryAction, printableText, readBackOf, tenderProblem, tenderPresets, type CartDelivery } from './intake-model';

// ⚠️ 12 v1.5 §8 order screen (task 11b): DR-3 tender, DR-4 aliases, DR-10 printable texts, DR-11 open deliveries,
// DR-14 "longer than usual", the read-back line.

const AREAS = [
  { area_id: 'A1', name: 'Old Town', aliases: ['Clock Tower', 'Anarkali'], is_active: true, sort: 1 },
  { area_id: 'A2', name: 'Garden Block', aliases: [], is_active: true, sort: 0 },
  { area_id: 'A3', name: 'Canal Road', is_active: false, sort: 2 },
];
const cod: CartDelivery = { pay_plan: 'cod', phone: '03001234567', area_id: 'A1', address: { kind: 'new', text: '41-B, Street 6', save: true } };

describe('[12 v1.5 DR-3] tender', () => {
  it('COD only, never below what they owe; change to bring', () => {
    expect(tenderProblem({ ...cod, pays_with_minor: 500_000 }, 221_000)).toBeNull();
    expect(tenderProblem({ ...cod, pays_with_minor: 200_000 }, 221_000)).toBe('below_due');
    expect(tenderProblem({ ...cod, pay_plan: 'prepaid', pays_with_minor: 500_000 }, 221_000)).toBe('cod_only');
    expect(tenderProblem(cod, 221_000)).toBeNull();
    expect(changeToBring(500_000, 221_000)).toBe(279_000);
    expect(changeToBring(221_000, 221_000)).toBe(0);
    expect(changeToBring(undefined, 221_000)).toBeNull();
  });
  it('note presets above the amount due (Rs 500, 1,000, 5,000 notes), none at or below it', () => {
    expect(tenderPresets(221_000)).toEqual([250_000, 300_000, 500_000]);
    expect(tenderPresets(480_000)).toEqual([500_000, 1_000_000]);
    expect(tenderPresets(0)).toEqual([]);
  });
  it('Send carries pays_with_minor on COD only', () => {
    expect(deliverySubmitOf({ ...cod, pays_with_minor: 500_000 }).pays_with_minor).toBe(500_000);
    expect(deliverySubmitOf({ ...cod, pay_plan: 'prepaid', pays_with_minor: 500_000 }).pays_with_minor).toBeUndefined();
  });
});

describe('[12 v1.5 DR-4] area search by name or nickname', () => {
  it('prefix and word match on the name or any alias, case-insensitive; active areas only, in sort order', () => {
    expect(areaMatches(AREAS, '').map((a) => a.area_id)).toEqual(['A2', 'A1']);
    expect(areaMatches(AREAS, 'clock').map((a) => a.area_id)).toEqual(['A1']);
    expect(areaMatches(AREAS, 'tower').map((a) => a.area_id)).toEqual(['A1']);
    expect(areaMatches(AREAS, 'gar').map((a) => a.area_id)).toEqual(['A2']);
    expect(areaMatches(AREAS, 'canal')).toEqual([]);
    expect(areaMatches(AREAS, 'own').map((a) => a.area_id)).toEqual([]);
  });
});

describe('[12 v1.5 DR-10] printable texts', () => {
  it('printable ASCII set only', () => {
    expect(printableText('41-B, Street 6 (gate #2) "green"; ok/no & that\'s it:')).toBe(true);
    expect(printableText('گلبرگ')).toBe(false);
    expect(printableText('Café')).toBe(false);
    expect(notPrintable({ ...cod, address: { kind: 'new', text: 'گلبرگ', save: true } })).toBe('address');
    expect(notPrintable({ ...cod, address: { kind: 'new', text: 'ok', landmark: 'مسجد', save: true } })).toBe('landmark');
    expect(notPrintable({ ...cod, customer_name: 'علی' })).toBe('customer_name');
    // QA 2026-12-20 bug 5 (12 v1.6 DR-10, DR-9): the rider note prints on the rider slip, so it is checked too
    expect(notPrintable({ ...cod, note: 'گھنٹی بجائیں' })).toBe('note');
    expect(notPrintable({ ...cod, note: 'ring twice' })).toBeNull();
    expect(notPrintable(cod)).toBeNull();
    expect(notPrintable({ ...cod, address: { kind: 'saved', address_id: 'AD1' } })).toBeNull();
  });
});

describe('[12 v1.5 DR-11, 12-Q40 (1)] an open delivery for this caller', () => {
  it('Add to it only while WAITING; else a new order', () => {
    expect(openDeliveryAction({ state: 'waiting' })).toBe('add');
    expect(openDeliveryAction({ state: 'out' })).toBe('new');
    expect(openDeliveryAction({ state: 'came_back' })).toBe('new');
  });
});

describe('[12 v1.5 DR-14] longer than usual', () => {
  it('the kitchen part over slow_kitchen_ms, or rush on', () => {
    expect(longerThanUsual(26 * 60_000, 25 * 60_000, false)).toBe(true);
    expect(longerThanUsual(25 * 60_000, 25 * 60_000, false)).toBe(false);
    expect(longerThanUsual(5 * 60_000, 25 * 60_000, true)).toBe(true);
    expect(longerThanUsual(null, 25 * 60_000, false)).toBe(false);
  });
});

describe('[12 v1.5 §8] read-back line', () => {
  it('name, area and address, the amount and how, the door time', () => {
    expect(readBackOf({ name: 'Sara', area: 'Garden Block', address: '41-B, Street 6', landmark: 'Opposite the school', pay_plan: 'cod', total_minor: 221_000, door_ms: 1 })).toEqual({
      who: 'Sara',
      where: 'Garden Block, 41-B, Street 6, Opposite the school',
      total_minor: 221_000,
      how: 'cash',
      door_ms: 1,
    });
    expect(readBackOf({ name: null, area: 'Garden Block', address: null, landmark: null, pay_plan: 'prepaid', total_minor: 100, door_ms: null }).where).toBe('Garden Block');
  });
  it('[20 QA T-1] a weighed dish is read back in kg, never as a count of grams; one to weigh later by its name', () => {
    const lines = [{ qty: 750, name: 'Mutton Karahi', sale_unit: 'g' as const }, { qty: null, name: 'Fish', sale_unit: 'g' as const }, { qty: 2, name: 'Naan' }];
    expect(readBackOf({ name: null, area: 'A', address: null, landmark: null, pay_plan: 'cod', total_minor: 1, door_ms: null, lines }).items).toBe('0.75 kg Mutton Karahi, Fish, 2× Naan');
  });
  it('[12 v1.6 (owner D-6) R3-04] the rider note is read back too', () => {
    expect(readBackOf({ name: 'Sara', area: 'Garden Block', address: null, landmark: null, pay_plan: 'cod', total_minor: 100, door_ms: null, note: ' Ring bell twice ' }).note).toBe('Ring bell twice');
    expect(readBackOf({ name: 'Sara', area: 'Garden Block', address: null, landmark: null, pay_plan: 'cod', total_minor: 100, door_ms: null, note: '' }).note).toBeUndefined();
  });
});
