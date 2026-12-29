/**
 * 05 v1.0.105 PC-5 (02q QA P1-32, money): on a bill never closed before, once money went back out of a split, no payment
 * of it is removed (the hub refuses it too): the desk would ask for the whole of it again.
 */
export const moneyGivenBack = (split: { payments: ReadonlyArray<{ direction: 'in' | 'out' }> } | null | undefined, reopen_count: number): boolean =>
  reopen_count === 0 && (split?.payments.some((x) => x.direction === 'out') ?? false);
