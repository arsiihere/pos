import { useCallback, useMemo, useState } from 'react';
import { COUNT_NOTES, minorOf, money } from './format';
import { Ico, Money } from './parts';

// 12 v1.6 §8 desk Riders (docs/design/handoff/12/GAPS-cash.md reuse plan): the ShiftClose note pad (05 v1.0.41 DB-10:
// Rs 5,000 … Rs 10 counts, then Coins typed as an amount; the Σ is the count) as one shared part — the shift close and
// hand-over count with it, and the rider settle (12 #8, frames RiderReturn, SettleExact, SettleShort) counts the cash
// the rider hands in with it. State and the keyboard moves are here; the screens keep their own keys and dialogs.

/** the rows: the notes, then Coins (index COUNT_NOTES.length) */
export const NOTE_ROWS = COUNT_NOTES.length + 1;
const COINS = COUNT_NOTES.length;
const MAX_COUNT = 99_999;

export interface NoteCount {
  /** pieces per note, COUNT_NOTES order */
  counts: number[];
  /** coins, whole rupees */
  coins: number;
  /** the picked row (typed digits go there) */
  sel: number;
  /** Σ in minor units */
  total_minor: number;
  select(row: number): void;
  inc(row: number): void;
  dec(row: number): void;
  digit(d: number): void;
  backspace(): void;
  up(): void;
  down(): void;
  /** a real recount: every row from zero, the first row picked */
  reset(): void;
}

export function useNoteCount(): NoteCount {
  const [counts, setCounts] = useState<number[]>(() => COUNT_NOTES.map(() => 0));
  const [coins, setCoins] = useState(0);
  const [sel, setSel] = useState(0);
  const total_minor = minorOf(COUNT_NOTES.reduce((a, v, i) => a + v * (counts[i] ?? 0), 0) + coins);
  const at = useCallback((row: number, f: (c: number) => number) => {
    if (row === COINS) setCoins((c) => f(c));
    else setCounts((cs) => cs.map((c, i) => (i === row ? f(c) : c)));
  }, []);
  return useMemo(
    () => ({
      counts,
      coins,
      sel,
      total_minor,
      select: (row: number) => setSel(Math.max(0, Math.min(NOTE_ROWS - 1, row))),
      inc: (row: number) => at(row, (c) => Math.min(MAX_COUNT, c + 1)),
      dec: (row: number) => at(row, (c) => Math.max(0, c - 1)),
      digit: (d: number) => at(sel, (c) => Math.min(MAX_COUNT, c * 10 + d)),
      backspace: () => at(sel, (c) => Math.floor(c / 10)),
      up: () => setSel((s) => Math.max(0, s - 1)),
      down: () => setSel((s) => Math.min(NOTE_ROWS - 1, s + 1)),
      reset: () => {
        setCounts(COUNT_NOTES.map(() => 0));
        setCoins(0);
        setSel(0);
      },
    }),
    [counts, coins, sel, total_minor, at],
  );
}

/** the grid of the count (the ShiftClose markup, `dk-count` / `dk-cnt`) */
export function NoteGrid({ nc, coinsLabel }: { nc: NoteCount; coinsLabel: string }) {
  return (
    <div className="dk-count">
      {COUNT_NOTES.map((v, i) => (
        <div key={v} className={i === nc.sel ? 'dk-cnt is-sel' : 'dk-cnt'} onClick={() => nc.select(i)}>
          <span className="note" dir="ltr">
            {money(minorOf(v))}
          </span>
          <button type="button" aria-label="−" onClick={() => nc.dec(i)}>
            <Ico n="minus" />
          </button>
          <span className="n" dir="ltr">
            {nc.counts[i] ?? 0}
          </span>
          <button type="button" aria-label="+" onClick={() => nc.inc(i)}>
            <Ico n="plus" />
          </button>
          <Money m={minorOf(v * (nc.counts[i] ?? 0))} />
        </div>
      ))}
      <div className={nc.sel === COINS ? 'dk-cnt is-sel' : 'dk-cnt'} onClick={() => nc.select(COINS)}>
        <span className="note">{coinsLabel}</span>
        <span />
        <span className="n dk-u3-coins" dir="ltr">
          {money(minorOf(nc.coins))}
        </span>
        <span />
        <Money m={minorOf(nc.coins)} />
      </div>
    </div>
  );
}
