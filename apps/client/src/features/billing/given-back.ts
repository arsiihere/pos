/**
 * 05 §3.5 (7), D-14 (02q QA P1-32, money): on a bill never closed before, once money went back out of a split, the payment
 * it came from is not removed on its own: the desk would ask for the whole of it again. No Remove on its payments then.
 */
export const moneyGivenBack = (split: { payments: ReadonlyArray<{ direction: 'in' | 'out' }> } | null | undefined, reopen_count: number): boolean =>
  reopen_count === 0 && (split?.payments.some((x) => x.direction === 'out') ?? false);
