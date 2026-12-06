import { describe, expect, it } from 'vitest';
import { createDeskKeys, KEY_LOCK_MS, SCAN_FLUSH_MS, type DeskKeyContext } from './keymap';

// 05 v1.0.43 DU-14 (CHANGES §2, OA-3): the kiosk numpad-first key map.

const ctx = (o: Partial<DeskKeyContext> = {}): DeskKeyContext => ({ phase: 'idle', billOpenedAt: null, ...o });

function feedAll(keys: string[], c: DeskKeyContext, start = 10_000) {
  const k = createDeskKeys();
  const out = [];
  let now = start;
  for (const key of keys) {
    out.push(...k.feed(key, now, c));
    now += 5;
  }
  out.push(...k.flush(now + SCAN_FLUSH_MS));
  return out;
}

describe('[05 v1.0.43 DU-14] desk key map', () => {
  it('digits type into search and Enter opens the top match', () => {
    expect(feedAll(['7', 'Enter'], ctx())).toEqual([{ kind: 'search_type', ch: '7' }, { kind: 'search_open' }]);
  });

  it('Esc clears the search', () => {
    expect(feedAll(['Escape'], ctx())).toEqual([{ kind: 'search_clear' }]);
  });

  it('/ cash, * card, − QR / wallet once a bill is open', () => {
    const c = ctx({ phase: 'bill', billOpenedAt: 0 });
    expect(feedAll(['/'], c)).toEqual([{ kind: 'method', method: 'cash' }]);
    expect(feedAll(['*'], c)).toEqual([{ kind: 'method', method: 'card' }]);
    expect(feedAll(['-'], c)).toEqual([{ kind: 'method', method: 'qr' }]);
    expect(feedAll(['−'], c)).toEqual([{ kind: 'method', method: 'qr' }]);
  });

  it('with no bill open the method keys do nothing', () => {
    expect(feedAll(['/', '*', '-'], ctx())).toEqual([]);
  });

  it('on cash, digits are what the customer gave and Enter is Paid', () => {
    const c = ctx({ phase: 'cash', billOpenedAt: 0 });
    expect(feedAll(['1', '0', '0', '0', '0', 'Backspace', 'Enter'], c)).toEqual([
      { kind: 'gave_digit', ch: '1' },
      { kind: 'gave_digit', ch: '0' },
      { kind: 'gave_digit', ch: '0' },
      { kind: 'gave_digit', ch: '0' },
      { kind: 'gave_digit', ch: '0' },
      { kind: 'gave_back' },
      { kind: 'paid' },
    ]);
  });

  it('[05 v1.0.61 QA8-7 R8-7] on cash, "-", "/", "*" and any other printable key in Customer gave are ignored — never a method switch', () => {
    const c = ctx({ phase: 'cash', billOpenedAt: 0 });
    expect(feedAll(['7', '0', '-', '/', '*', '+', 'a', '0'], c)).toEqual([
      { kind: 'gave_digit', ch: '7' },
      { kind: 'gave_digit', ch: '0' },
      { kind: 'gave_digit', ch: '0' },
    ]);
    expect(feedAll(['Escape'], c)).toEqual([{ kind: 'pay_back' }]);
  });

  it('on card, letters and digits type the approval code (upper case), Enter is Paid', () => {
    const c = ctx({ phase: 'card', billOpenedAt: 0 });
    expect(feedAll(['4', '8', 'k', 'Enter'], c)).toEqual([
      { kind: 'code_char', ch: '4' },
      { kind: 'code_char', ch: '8' },
      { kind: 'code_char', ch: 'K' },
      { kind: 'paid' },
    ]);
  });

  it('on QR / wallet, keys type the reference, Enter is Paid', () => {
    const c = ctx({ phase: 'qr', billOpenedAt: 0 });
    expect(feedAll(['a', '1', 'Enter'], c)).toEqual([{ kind: 'ref_char', ch: 'a' }, { kind: 'ref_char', ch: '1' }, { kind: 'paid' }]);
  });

  it('S split, R round-off, P print again on an open bill', () => {
    const c = ctx({ phase: 'bill', billOpenedAt: 0 });
    expect(feedAll(['s'], c)).toEqual([{ kind: 'split' }]);
    expect(feedAll(['R'], c)).toEqual([{ kind: 'round_off' }]);
    expect(feedAll(['p'], c)).toEqual([{ kind: 'print_again' }]);
  });

  it('on the Paid screen Enter opens the next bill and P prints again', () => {
    const c = ctx({ phase: 'paid', billOpenedAt: 0 });
    expect(feedAll(['Enter'], c)).toEqual([{ kind: 'next' }]);
    expect(feedAll(['P'], c)).toEqual([{ kind: 'print_again' }]);
  });

  it('ignores every key for 600 ms after a bill opens', () => {
    const k = createDeskKeys();
    const c = ctx({ phase: 'cash', billOpenedAt: 1_000 });
    expect(k.feed('5', 1_000 + KEY_LOCK_MS - 1, c)).toEqual([]);
    expect(k.feed('Enter', 1_000 + 300, c)).toEqual([]);
    expect(k.feed('5', 1_000 + KEY_LOCK_MS, c)).toEqual([{ kind: 'gave_digit', ch: '5' }]);
  });

  it('a POSB: scan opens that bill from any phase, and its letters never reach the pad', () => {
    for (const phase of ['idle', 'bill', 'cash', 'card', 'qr', 'paid'] as const) {
      const out = feedAll([...'POSB:SAB12CD34', 'Enter'], ctx({ phase, billOpenedAt: 0 }));
      expect(out).toEqual([{ kind: 'scan', code: 'POSB:SAB12CD34' }]);
    }
  });

  it('a scan is caught case-insensitively and with a lower-case prefix', () => {
    expect(feedAll([...'posb:kxx99yy88', 'Enter'], ctx())).toEqual([{ kind: 'scan', code: 'POSB:KXX99YY88' }]);
  });

  it('a P that no scan follows is Print again once the scan wait is over', () => {
    const k = createDeskKeys();
    const c = ctx({ phase: 'paid', billOpenedAt: 0 });
    expect(k.feed('P', 5_000, c)).toEqual([]);
    expect(k.flush(5_000 + SCAN_FLUSH_MS - 1)).toEqual([]);
    expect(k.flush(5_000 + SCAN_FLUSH_MS)).toEqual([{ kind: 'print_again' }]);
  });

  it('a P followed by another key after the wait is two keys', () => {
    const k = createDeskKeys();
    const c = ctx({ phase: 'bill', billOpenedAt: 0 });
    expect(k.feed('P', 5_000, c)).toEqual([]);
    expect(k.feed('S', 5_000 + SCAN_FLUSH_MS + 10, c)).toEqual([{ kind: 'print_again' }, { kind: 'split' }]);
  });

  it('a broken prefix (PO then a digit) gives back the keys it held', () => {
    const c = ctx({ phase: 'card', billOpenedAt: 0 });
    expect(feedAll(['P', 'O', '1'], c)).toEqual([
      { kind: 'code_char', ch: 'P' },
      { kind: 'code_char', ch: 'O' },
      { kind: 'code_char', ch: '1' },
    ]);
  });

  it('modifier and unknown keys do nothing', () => {
    expect(feedAll(['Shift', 'Control', 'F5', 'Tab'], ctx({ phase: 'bill', billOpenedAt: 0 }))).toEqual([]);
  });
});

describe('[05 v1.0.47 QA-27, F35] text in the search never fires a hotkey', () => {
  const QA = [...'x7#@!ZZq 99999 ;DROP'];
  it('the QA’s junk typed with a bill open: every key types into the search, R (DROP) never asks the round-off', () => {
    const k = createDeskKeys();
    let now = 10_000;
    const out = [];
    let typed = '';
    for (const key of [...QA, 'Enter']) {
      const got = k.feed(key, now, { phase: 'bill', billOpenedAt: 0, search: typed !== '' });
      for (const a of got) if (a.kind === 'search_type') typed += a.ch;
      out.push(...got);
      now += 200; // a person typing: every held P is flushed before the next key
      for (const a of k.flush(now)) {
        if (a.kind === 'search_type') typed += a.ch;
        out.push(a);
      }
    }
    expect(typed).toBe('x7#@!ZZq 99999 ;DROP');
    expect(out.filter((a) => a.kind !== 'search_type')).toEqual([{ kind: 'search_open' }]);
  });

  it('with the search empty and a bill open, S / R / P are still the hotkeys; a letter that is none starts the search', () => {
    const c = ctx({ phase: 'bill', billOpenedAt: 0 });
    expect(feedAll(['s'], c)).toEqual([{ kind: 'split' }]);
    expect(feedAll(['r'], c)).toEqual([{ kind: 'round_off' }]);
    expect(feedAll(['x'], c)).toEqual([{ kind: 'search_type', ch: 'x' }]);
  });
});

describe('[05 v1.0.60 QA7-6 R7-6] no shortcut fires while the code / reference box has the focus', () => {
  const typed = (keys: string[], c: DeskKeyContext) => {
    const k = createDeskKeys();
    let now = 10_000;
    return keys.flatMap((key) => ((now += 400), [...k.feed(key, now, c), ...k.flush(now + SCAN_FLUSH_MS + 1)]));
  };
  it('"AB-" in the card code: A, B, then a refused key — never the QR method; "/" and "*" the same', () => {
    const c = ctx({ phase: 'card', billOpenedAt: 0 });
    expect(typed(['A', 'B', '-'], c)).toEqual([{ kind: 'code_char', ch: 'A' }, { kind: 'code_char', ch: 'B' }, { kind: 'code_junk' }]);
    expect(typed(['/'], c)).toEqual([{ kind: 'code_junk' }]);
    expect(typed(['*'], c)).toEqual([{ kind: 'code_junk' }]);
    expect(typed(['s'], c)).toEqual([{ kind: 'code_char', ch: 'S' }]);
  });
  it('the wallet reference: "/" and "*" are refused characters, never Cash / Card', () => {
    const c = ctx({ phase: 'qr', billOpenedAt: 0 });
    expect(typed(['/'], c)).toEqual([{ kind: 'ref_junk' }]);
    expect(typed(['*'], c)).toEqual([{ kind: 'ref_junk' }]);
    expect(typed(['-'], c)).toEqual([{ kind: 'ref_junk' }]);
  });
});
