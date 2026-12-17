import { resolveCompCategory } from '@pos/domain';
import { t, type MessageKey } from '../../../../i18n';
import type { CompLinePayload } from '../contracts';

// 02b v1.0.11 §3.9, §6.8 (owner rulings Q-19, Q-28): the comp reason chips are the branch's `comp_reason_chips`
// (owner-edited labels), each sent as `reason_code` = its label, plus ONE fixed "Other" chip that sends 'other' with
// a required note (≤ 120). H9 fallback (cloud default still has "Other"): a config chip whose label lower-cases to
// `other` is not drawn, so only the fixed Other shows.

export const OTHER_CODE = 'other';
export const NOTE_MAX = 120;

/**
 * ⚠️ 02b v1.0.58 DN-B73 (QA22-4, lead 11 Dec): the built-in default chips (cloud migration 0028's 'Late', 'Wrong item',
 * 'Quality', 'Guest') and the fixed Other are words of the app, shown through their keys (Urdu on an Urdu tablet); a
 * label an owner typed is data, shown exactly as typed. Only the words change: `reason_code` stays the label.
 */
const BUILT_IN: Readonly<Record<string, MessageKey>> = {
  // ⚠️ 01a v2.19 CR-1 / 02b v1.0.66 QA28-3 (QA27 #47, owner ruling 14): the default reasons are the owner app's own
  // list, in the owner app's words (its kind words, `branches.chips.kind.*`): one source for the owner app, the waiter
  // tablet, the counter and the approval card
  'Guest (free)': 'branches.chips.kind.guest_comp',
  'Remake / quality': 'branches.chips.kind.remake_quality',
  'Staff meal': 'branches.chips.kind.staff_meal',
  'Owner meal': 'branches.chips.kind.owner_meal',
  // 0028's old default, for a branch whose owner kept those labels in an edited list
  Late: 'comp.reason.late',
  'Wrong item': 'comp.reason.wrong_item',
  Quality: 'comp.reason.quality',
  Guest: 'comp.reason.guest',
  [OTHER_CODE]: 'comp.other',
};

/** the words of a comp reason (a chip's label or a `reason_code`): a built-in one in the screen's language, else as typed */
export function compReasonText(reason: string): string {
  const key = Object.hasOwn(BUILT_IN, reason.trim()) ? BUILT_IN[reason.trim()] : undefined;
  return key === undefined ? reason : t(key);
}

export interface ReasonChip {
  /** what the chip shows */
  label: string;
  /** what `reason_code` carries */
  code: string;
  other: boolean;
}

export function reasonChips(configChips: readonly string[]): ReasonChip[] {
  const seen = new Set<string>();
  const chips: ReasonChip[] = [];
  for (const raw of configChips) {
    const label = raw.trim();
    if (label === '' || label.toLowerCase() === OTHER_CODE || seen.has(label)) continue;
    seen.add(label);
    chips.push({ label: compReasonText(label), code: label, other: false });
  }
  chips.push({ label: t('comp.other'), code: OTHER_CODE, other: true });
  return chips;
}

// 08 v1.4 Part C C9, C11 (02b O-2): "Who ate?". The chip's category comes from the applied snapshot's chips and
// kinds (`resolveCompCategory`: trim(lower()), first match, else 'other'). owner_meal → a REQUIRED meal person
// (active people of the snapshot's `meal_people`, C11a); staff_meal → an OPTIONAL staff member (with or without a
// PIN); every other category → no picker and neither field is sent.
export type ConsumerKind = 'meal_person' | 'staff';

export interface Consumer {
  id: string;
  name: string;
}

/** The picker a chip asks for, or null (no picker). */
export function whoAteKind(chip: ReasonChip | null, configChips: readonly string[], kinds: readonly string[] | undefined): ConsumerKind | null {
  if (chip === null) return null;
  const category = resolveCompCategory(configChips, kinds, chip.code);
  return category === 'owner_meal' ? 'meal_person' : category === 'staff_meal' ? 'staff' : null;
}

/** C11a: the active meal people of the applied snapshot (archived kept there for old reports, never offered). */
export function activeMealPeople(mealPeople: readonly unknown[] | undefined): Consumer[] {
  const out: Consumer[] = [];
  for (const p of mealPeople ?? []) {
    const r = p as { meal_person_id?: unknown; name?: unknown; active?: unknown } | null;
    if (r !== null && typeof r === 'object' && r.active === true && typeof r.meal_person_id === 'string' && typeof r.name === 'string') out.push({ id: r.meal_person_id, name: r.name });
  }
  return out;
}

/** The people whose name contains the search (case-insensitive), in the given order. */
export function searchPeople(people: readonly Consumer[], search: string): Consumer[] {
  const q = search.trim().toLowerCase();
  return q === '' ? [...people] : people.filter((p) => p.name.toLowerCase().includes(q));
}

/**
 * The CompLine payload, or null while it cannot be sent (no chip, Other without a note, units out of range, an owner
 * meal without its person). `who` is the picker's kind (whoAteKind) and the chosen id.
 */
export function compPayload(o: {
  order_item_id: string;
  units: number;
  max_units: number;
  chip: ReasonChip | null;
  note: string;
  who?: { kind: ConsumerKind | null; id: string | null };
}): CompLinePayload | null {
  if (o.chip === null || !Number.isSafeInteger(o.units) || o.units < 1 || o.units > o.max_units) return null;
  const note = o.note.trim().slice(0, NOTE_MAX);
  if (o.chip.other) return note === '' ? null : { order_item_id: o.order_item_id, units: o.units, reason_code: OTHER_CODE, note };
  const kind = o.who?.kind ?? null;
  const id = o.who?.id ?? null;
  if (kind === 'meal_person' && id === null) return null;
  // a config chip carries no note: a note typed for Other is not sent once another chip is picked
  const base = { order_item_id: o.order_item_id, units: o.units, reason_code: o.chip.code };
  return kind === null || id === null ? base : { ...base, consumed_by: id, consumed_by_kind: kind };
}
