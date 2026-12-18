// 05 v1.0.43 DU-14 (CHANGES §2, OA-3; TAPS numpad note): the cash desk's keys, numpad first. A pure state machine: the
// desk feeds every keydown (`KeyboardEvent.key`) with the hub-clock-free page time and its phase, and gets the actions.
//   idle / bill : digits type into search, Enter opens the top match, Esc clears the search; ⚠️ 05 v1.0.47 QA-27: a
//                 letter that is no hotkey starts the search, and once it has text every printable key types into it
//   bill        : `/` cash · `*` card · `−` QR / wallet · S split · R round-off (asks a manager) · P print again
//   cash        : digits = customer gave, Backspace, Enter = Paid
//   card / qr   : letters and digits type the approval code (upper case) / the reference, Enter = Paid
//   paid        : Enter = next bill (with text typed: open the search result), P = print again, letters / digits search
// A USB 2D scanner "types" `POSB:<code>` + Enter: caught in every phase, its keys never reach the pad (D-23). A `P` is
// held for SCAN_FLUSH_MS to see whether a scan follows; the desk calls `flush` on a timer. Every key is ignored for
// KEY_LOCK_MS after a bill opens (D-6) — except a scan, which only opens a bill.

export type DeskPhase = 'idle' | 'bill' | 'cash' | 'card' | 'qr' | 'paid';
export type DeskMethod = 'cash' | 'card' | 'qr';

export interface DeskKeyContext {
  phase: DeskPhase;
  /** page time the current bill opened at (null: none open) */
  billOpenedAt: number | null;
  /** ⚠️ 05 v1.0.47 QA-27 (F35): text is typed in the search — every printable key types into it, no hotkey fires */
  search?: boolean;
}

export type DeskKeyAction =
  | { kind: 'search_type'; ch: string }
  | { kind: 'search_back' }
  | { kind: 'search_open' }
  | { kind: 'search_clear' }
  | { kind: 'search_move'; by: 1 | -1 }
  | { kind: 'method'; method: DeskMethod }
  | { kind: 'gave_digit'; ch: string }
  | { kind: 'gave_back' }
  | { kind: 'code_char'; ch: string }
  | { kind: 'code_back' }
  | { kind: 'ref_char'; ch: string }
  | { kind: 'ref_back' }
  | { kind: 'paid' }
  | { kind: 'next' }
  | { kind: 'split' }
  | { kind: 'round_off' }
  | { kind: 'print_again' }
  | { kind: 'scan'; code: string }
  /** ⚠️ 05 v1.0.55 QA5-34 (R5-34): Esc on a pay screen (cash, card, wallet) leaves it — back to the bill */
  | { kind: 'pay_back' }
  /** ⚠️ 05 v1.0.55 QA5-41 (R5-41): a key outside letters and digits in the card code / the wallet reference — refused */
  | { kind: 'code_junk' }
  | { kind: 'ref_junk' };

export const KEY_LOCK_MS = 600;
/** a scanner types a key every few ms; a person far slower */
export const SCAN_FLUSH_MS = 80;
const SCAN_BODY_MS = 300;
const PREFIX = 'POSB:';

const isDigit = (k: string) => k.length === 1 && k >= '0' && k <= '9';
const isAlnum = (k: string) => k.length === 1 && /[0-9a-z]/i.test(k);

function mapKey(key: string, c: DeskKeyContext, now: number): DeskKeyAction[] {
  if (c.billOpenedAt !== null && now - c.billOpenedAt < KEY_LOCK_MS) return [];
  const up = key.length === 1 ? key.toUpperCase() : key;
  switch (c.phase) {
    case 'idle':
    case 'bill': {
      if (isDigit(key)) return [{ kind: 'search_type', ch: key }];
      if (key === 'Enter') return [{ kind: 'search_open' }];
      if (key === 'Escape') return [{ kind: 'search_clear' }];
      if (key === 'Backspace') return [{ kind: 'search_back' }];
      if (key === 'ArrowDown') return [{ kind: 'search_move', by: 1 }];
      if (key === 'ArrowUp') return [{ kind: 'search_move', by: -1 }];
      // ⚠️ 05 v1.0.47 QA-27 (F35): once the search has text, every printable key types into it — never a hotkey
      if (c.search === true && key.length === 1) return [{ kind: 'search_type', ch: key }];
      if (c.phase === 'idle') return isAlnum(key) ? [{ kind: 'search_type', ch: key }] : [];
      if (key === '/') return [{ kind: 'method', method: 'cash' }];
      if (key === '*') return [{ kind: 'method', method: 'card' }];
      if (key === '-' || key === '−') return [{ kind: 'method', method: 'qr' }];
      if (up === 'S') return [{ kind: 'split' }];
      if (up === 'R') return [{ kind: 'round_off' }];
      if (up === 'P') return [{ kind: 'print_again' }];
      // a letter that is no hotkey starts a search (LEA 4471, Family 2)
      if (isAlnum(key)) return [{ kind: 'search_type', ch: key }];
      return [];
    }
    case 'cash': {
      if (isDigit(key)) return [{ kind: 'gave_digit', ch: key }];
      if (key === 'Backspace') return [{ kind: 'gave_back' }];
      if (key === 'Enter') return [{ kind: 'paid' }];
      if (key === 'Escape') return [{ kind: 'pay_back' }];
      // ⚠️ 05 v1.0.61 QA8-7 (R8-7, lead: R7-6 covers EVERY box the cashier types into): "Customer gave" has the keys —
      // "-", "/", "*" and any other printable key are ignored, never a method switch ("70-" switched to QR). Esc first.
      return [];
    }
    case 'card': {
      if (key === 'Escape') return [{ kind: 'pay_back' }];
      if (isAlnum(key)) return [{ kind: 'code_char', ch: up }];
      if (key === 'Backspace') return [{ kind: 'code_back' }];
      if (key === 'Enter') return [{ kind: 'paid' }];
      // ⚠️ 05 v1.0.60 QA7-6 (R7-6, lead ruling): the code box has the focus — no shortcut fires in it ("AB-" switched to
      // QR, wiped the code and hid the split's people). "/", "*", "-" are characters like any other: refused (QA5-41)
      if (key.length === 1) return [{ kind: 'code_junk' }];
      return [];
    }
    case 'qr': {
      if (key === 'Escape') return [{ kind: 'pay_back' }];
      if (isAlnum(key)) return [{ kind: 'ref_char', ch: key }];
      // ⚠️ 05 v1.0.60 QA7-6 (R7-6): the reference box has the focus — "/" and "*" are refused characters, never Cash / Card
      if (key.length === 1) return [{ kind: 'ref_junk' }];
      if (key === 'Backspace') return [{ kind: 'ref_back' }];
      if (key === 'Enter') return [{ kind: 'paid' }];
      return [];
    }
    case 'paid': {
      // ⚠️ 05 v1.0.73 QA15-1 (BLOCKER): the done screen never wins over the cashier — a letter / digit starts a search
      // (as on any other screen), and Enter with text typed opens the SEARCH result; Enter = Next bill only when nothing
      // was typed. Esc stays here ("Staying on this bill"); "/" (no method on a paid bill) is ignored.
      if (key === 'Enter') return [c.search === true ? { kind: 'search_open' } : { kind: 'next' }];
      if (key === 'Escape') return [{ kind: 'search_clear' }];
      if (key === 'Backspace') return c.search === true ? [{ kind: 'search_back' }] : [];
      if (c.search === true && key.length === 1) return [{ kind: 'search_type', ch: key }];
      if (up === 'P') return [{ kind: 'print_again' }];
      if (isAlnum(key)) return [{ kind: 'search_type', ch: key }];
      return [];
    }
  }
}

export interface DeskKeys {
  feed(key: string, now: number, c: DeskKeyContext): DeskKeyAction[];
  /** give back a held `P` / broken prefix once the scan wait is over */
  flush(now: number): DeskKeyAction[];
}

export function createDeskKeys(): DeskKeys {
  let held: Array<{ key: string; c: DeskKeyContext; at: number }> = [];
  const heldText = () => held.map((h) => h.key).join('').toUpperCase();

  const replay = (): DeskKeyAction[] => {
    const out = held.flatMap((h) => mapKey(h.key, h.c, h.at));
    held = [];
    return out;
  };

  const flush = (now: number): DeskKeyAction[] => {
    if (held.length === 0) return [];
    const last = held[held.length - 1]!.at;
    const full = heldText().startsWith(PREFIX);
    if (now - last >= (full ? SCAN_BODY_MS : SCAN_FLUSH_MS)) return replay();
    return [];
  };

  return {
    flush,
    feed(key, now, c) {
      const out = flush(now);
      if (held.length > 0) {
        const text = heldText();
        if (text.startsWith(PREFIX)) {
          if (key === 'Enter') {
            held = [];
            return [...out, { kind: 'scan', code: text }];
          }
          if (key.length === 1) {
            held.push({ key, c, at: now });
            return out;
          }
          return [...out, ...replay(), ...mapKey(key, c, now)];
        }
        const next = text + key.toUpperCase();
        if (key.length === 1 && PREFIX.startsWith(next.slice(0, PREFIX.length)) && next.length <= PREFIX.length) {
          held.push({ key, c, at: now });
          return out;
        }
        return [...out, ...replay(), ...mapKey(key, c, now)];
      }
      if (key === 'P' || key === 'p') {
        held = [{ key, c, at: now }];
        return out;
      }
      return [...out, ...mapKey(key, c, now)];
    },
  };
}
