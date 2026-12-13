import { t } from "../../i18n";
import { fill } from "../../i18n/en";

// ⚠️ 01d v1.3.41 QA26-5: the one text of who a waiting request waits for. `names` is the hub's `waiting_for` (the
// signed-in people who may answer it, never the requester; my-requests and the seating read's pending_comp), so
// what is shown is exactly who the hub sends the request to. Every screen that names the approver uses this.

/** "waiting for Imran" · "waiting for Imran or Kashif" · "waiting for Imran, Kashif or 2 more" · none signed in */
export function waitingForText(names: readonly string[]): string {
  const [a, b] = names;
  if (a === undefined) return t("alerts.waiting_for_none");
  if (b === undefined) return fill(t("alerts.waiting_for_one"), { name: a });
  if (names.length === 2) return fill(t("alerts.waiting_for_two"), { a, b });
  return fill(t("alerts.waiting_for_many"), {
    a,
    b,
    n: String(names.length - 2),
  });
}

/** the hub's `waiting_for` of a row, or null when the hub sent none (an older hub) */
export function waitingForOf(row: Record<string, unknown>): string[] | null {
  const v = row["waiting_for"];
  return Array.isArray(v) && v.every((x) => typeof x === "string")
    ? (v as string[])
    : null;
}

/**
 * The table sheet's waiting card line: "Asked by Bilal · waiting for Imran". Without the hub's `waiting_for` (an
 * older hub) the old "a manager answers on their own phone" line; without a name, never "Someone".
 */
export function askedByText(
  name: string,
  waiting: readonly string[] | undefined,
): string {
  if (name === "") return t("dn.ap.s_anon");
  return waiting === undefined
    ? fill(t("dn.ap.s"), { name })
    : fill(t("dn.ap.s_for"), { name, waiting: waitingForText(waiting) });
}
