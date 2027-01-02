// 21 §0 with 23: what the owner has decided about changing an order, for one dish or for the branch. One place, so that the
// preview, the command and the answer to a request read the same. The stored keys (`order.rest_packed`, `order.served_moves`,
// `order.started_price`) come with plan A2 task 8; until then these are the defaults of §0.
export interface ChangeSubject {
  /** null for a deal: it has no setting of its own, its category's counts (R-7) */
  item_id: string | null;
  category_id: string | null;
}

export interface ChangeRules {
  /** R-4: the guest has eaten a part, the rest is packed */
  rest_packed(): 'one_bill' | 'separate' | 'staff';
  /** R-4: may food the guest already has go to a takeaway or a car's bill */
  served_moves(dish: ChangeSubject): boolean;
  /** R-6: the price of a dish already started when the type changes */
  started_price(dish: ChangeSubject): 'old' | 'new' | 'staff';
}

export const CHANGE_RULE_DEFAULTS: ChangeRules = {
  rest_packed: () => 'staff',
  served_moves: () => false,
  started_price: () => 'old',
};

let rules: ChangeRules = CHANGE_RULE_DEFAULTS;
export const changeRules = (): ChangeRules => rules;

/** Where the settings are bound (task 8) and what a test sets; null = the defaults. */
export function bindChangeRules(own: Partial<ChangeRules> | null): void {
  rules = { ...CHANGE_RULE_DEFAULTS, ...own };
}
