// QA-only: the demo desi menu (Rs prices). Stations are the kitchen's; Counter items are ready at once.
// Rounding checks: Soft drink Rs 150 → card / wallet 5 % = Rs 157.50 (not rounded: rounding applies to cash only);
// Chai Rs 110 → cash 16 % = Rs 127.60 → Rs 128. A 16 % total can never land on .50 with whole-rupee prices
// (16 × P is never ≡ 50 mod 100), so .50 lands on the 5 % modes.

export interface StationPlan {
  name: string;
  type: 'slot' | 'batch';
  capacity: number;
  freshness_min?: number;
  programs?: [string, number][];
  /** 01a v2.15 CS-2: "Ready at once: no cooking" — its items are done when the order is sent (03a LN-5); slot only */
  is_counter?: boolean;
}
export const STATIONS: StationPlan[] = [
  { name: 'Karahi', type: 'slot', capacity: 4 },
  { name: 'BBQ', type: 'slot', capacity: 6 },
  { name: 'Tandoor', type: 'batch', capacity: 12, freshness_min: 10, programs: [['Naan', 3], ['Roghni Naan', 4], ['Kulcha', 4]] },
  { name: 'Handi', type: 'slot', capacity: 4 },
  { name: 'Counter', type: 'slot', capacity: 20, is_counter: true },
];

export const CATEGORIES = ['Breakfast', 'Karahi', 'BBQ', 'Handi & Daal', 'Tandoor', 'Sides', 'Drinks', 'Desserts'];

export interface ItemPlan {
  name: string;
  category: string;
  price: number;
  station: string;
  cook_min: number;
  program?: string;
  variant?: { group: string; name: string };
}
export const VARIANT_GROUPS: { name: string; category: string }[] = [
  { name: 'Chicken Karahi', category: 'Karahi' },
  { name: 'Mutton Karahi', category: 'Karahi' },
];

export const ITEMS: ItemPlan[] = [
  { name: 'Paye', category: 'Breakfast', price: 650, station: 'Handi', cook_min: 5 },
  { name: 'Beef Nihari', category: 'Breakfast', price: 750, station: 'Handi', cook_min: 5 },
  { name: 'Halwa Puri', category: 'Breakfast', price: 450, station: 'Handi', cook_min: 8 },
  { name: 'Chicken Karahi — Half', category: 'Karahi', price: 1450, station: 'Karahi', cook_min: 20, variant: { group: 'Chicken Karahi', name: 'Half' } },
  { name: 'Chicken Karahi — Full', category: 'Karahi', price: 2700, station: 'Karahi', cook_min: 25, variant: { group: 'Chicken Karahi', name: 'Full' } },
  { name: 'Mutton Karahi — Half', category: 'Karahi', price: 2400, station: 'Karahi', cook_min: 28, variant: { group: 'Mutton Karahi', name: 'Half' } },
  { name: 'Mutton Karahi — Full', category: 'Karahi', price: 4600, station: 'Karahi', cook_min: 32, variant: { group: 'Mutton Karahi', name: 'Full' } },
  { name: 'White Karahi', category: 'Karahi', price: 1650, station: 'Karahi', cook_min: 22 },
  { name: 'Seekh Kabab ×6', category: 'BBQ', price: 1100, station: 'BBQ', cook_min: 12 },
  { name: 'Chicken Tikka', category: 'BBQ', price: 650, station: 'BBQ', cook_min: 14 },
  { name: 'Malai Boti', category: 'BBQ', price: 950, station: 'BBQ', cook_min: 12 },
  { name: 'Reshmi Kabab ×6', category: 'BBQ', price: 1200, station: 'BBQ', cook_min: 12 },
  { name: 'Chicken Boti', category: 'BBQ', price: 900, station: 'BBQ', cook_min: 12 },
  { name: 'Daal Mash', category: 'Handi & Daal', price: 450, station: 'Handi', cook_min: 8 },
  { name: 'Daal Chana', category: 'Handi & Daal', price: 400, station: 'Handi', cook_min: 8 },
  { name: 'Chicken Handi', category: 'Handi & Daal', price: 1350, station: 'Handi', cook_min: 18 },
  { name: 'Mix Sabzi', category: 'Handi & Daal', price: 450, station: 'Handi', cook_min: 10 },
  { name: 'Naan', category: 'Tandoor', price: 40, station: 'Tandoor', cook_min: 3, program: 'Naan' },
  { name: 'Roghni Naan', category: 'Tandoor', price: 80, station: 'Tandoor', cook_min: 4, program: 'Roghni Naan' },
  { name: 'Garlic Naan', category: 'Tandoor', price: 120, station: 'Tandoor', cook_min: 4, program: 'Roghni Naan' },
  { name: 'Kulcha', category: 'Tandoor', price: 60, station: 'Tandoor', cook_min: 4, program: 'Kulcha' },
  { name: 'Raita', category: 'Sides', price: 120, station: 'Counter', cook_min: 1 },
  { name: 'Salad', category: 'Sides', price: 150, station: 'Counter', cook_min: 1 },
  { name: 'Lassi — Sweet', category: 'Drinks', price: 250, station: 'Counter', cook_min: 2 },
  { name: 'Lassi — Salted', category: 'Drinks', price: 250, station: 'Counter', cook_min: 2 },
  { name: 'Soft drink', category: 'Drinks', price: 150, station: 'Counter', cook_min: 1 },
  { name: 'Mineral water', category: 'Drinks', price: 120, station: 'Counter', cook_min: 1 },
  { name: 'Chai', category: 'Drinks', price: 110, station: 'Counter', cook_min: 3 },
  { name: 'Kashmiri Chai', category: 'Drinks', price: 180, station: 'Counter', cook_min: 4 },
  { name: 'Kheer', category: 'Desserts', price: 250, station: 'Counter', cook_min: 1 },
  { name: 'Gulab Jamun ×2', category: 'Desserts', price: 200, station: 'Counter', cook_min: 1 },
];

export const FLOORS: { name: string; tables: [string, number][] }[] = [
  { name: 'Main Hall', tables: [['T1', 4], ['T2', 4], ['T3', 4], ['T4', 4], ['T5', 4], ['T6', 6], ['T7', 6]] },
  { name: 'Upper Hall', tables: [['T8', 4], ['T9', 4], ['T10', 4], ['T11', 4], ['T12', 6], ['T13', 6], ['T14', 8]] },
  { name: 'Family Hall', tables: [['Family 1', 10], ['Family 2', 12]] },
];

// Modifier groups in EVERY kit (desk baseline; the dine-in baseline reuses them and adds its own): Naan "Add butter"
// (+Rs 20) and the Karahis "Hot" (free) for the modifier test. Targets are desk items / variant groups only.
export type ModifierGroupSeed = { name: string; max: number; options: Array<[string, number]>; links: Array<{ kind: 'category' | 'variant_group' | 'item'; name: string }> };
export const MODIFIER_GROUPS: ModifierGroupSeed[] = [
  {
    name: 'Spice level',
    max: 1,
    options: [['Mild', 0], ['Medium', 0], ['Hot', 0]],
    links: [
      { kind: 'variant_group', name: 'Chicken Karahi' },
      { kind: 'variant_group', name: 'Mutton Karahi' },
      { kind: 'item', name: 'White Karahi' },
      { kind: 'item', name: 'Chicken Handi' },
    ],
  },
  { name: 'Naan', max: 1, options: [['Add butter', 20]], links: [{ kind: 'item', name: 'Naan' }, { kind: 'item', name: 'Roghni Naan' }] },
];
