import { describe, expect, it } from 'vitest';
import { TODO_05 } from '../features/billing/urdu-todo-05';
import { en } from './en';
import { ur } from './ur';

// ⚠️ 05 v1.0.41 DB-31: the petty cash request card's strings in Urdu. The words are the 05-DESK hand-off's, with
// the owner's screens' one word for petty cash (Urdu round, QA P9-51)
// (`petty.title` "Petty cash" → پیٹی کیش, `drop.*` سیف میں). Every `alert.petty_cash.*` key has Urdu in ur.ts or a
// row in docs/design/handoff/05/urdu-todo.md; Urdu keeps the {slots}.

const EN = en as Record<string, string>;
const UR = ur as Record<string, string | undefined>;
const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
const PETTY = Object.keys(EN).filter((k) => k.startsWith('alert.petty_cash.'));

describe('[05 v1.0.41 DB-31] alert.petty_cash.* Urdu', () => {
  it('every alert.petty_cash.* en key has an ur text or a 05/urdu-todo.md row; ur keeps the {slots}', () => {
    expect(PETTY).toEqual(expect.arrayContaining(['alert.petty_cash.name', 'alert.petty_cash.card', 'alert.petty_cash.lock', 'alert.petty_cash.reason.drop']));
    for (const key of PETTY) {
      const u = UR[key];
      expect(u !== undefined || TODO_05.has(key), key).toBe(true);
      if (u !== undefined) expect(holes(u), key).toBe(holes(EN[key]!));
    }
  });

  it('the hand-off words: name, card and the drop reason', () => {
    expect(UR['alert.petty_cash.name']).toBe('پیٹی کیش');
    expect(UR['alert.petty_cash.card']).toBe('پیٹی کیش · {amount} · {reason}');
    expect(UR['alert.petty_cash.reason.drop']).toBe('سیف میں نقد');
  });
});
