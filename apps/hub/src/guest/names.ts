// 02q §3.2 V-10: a guest's name. 0 – 20 characters without control characters; empty → "Guest n" (n = join order), made
// where it is shown; a name that is already in the visit gets " 2", " 3" …

const MAX = 20;

export function cleanName(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const text = raw.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === '\u200c' || c === '\u200d' ? c : ' ')).replace(/\s+/g, ' ').trim();
  const cut = [...text].slice(0, MAX).join('').trim();
  return cut === '' ? null : cut;
}

/** The name as it is stored: free in this visit. `taken` = the names of the other members. */
export function freeName(name: string | null, taken: ReadonlyArray<string | null>): string | null {
  if (name === null) return null;
  const used = new Set(taken.filter((n) => n !== null).map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const tail = ` ${i}`;
    const next = `${[...name].slice(0, MAX - tail.length).join('').trimEnd()}${tail}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

export const shownName = (m: { name: string | null; n: number }): string => m.name ?? `Guest ${m.n}`;

/** Names from more than one visit on one bill (joined tables, V-6): the first keeps its name; `null` stays. */
export function distinct(names: ReadonlyArray<string | null>): Array<string | null> {
  const used = [...names];
  const seen = new Set<string>();
  return names.map((name) => {
    if (name === null) return null;
    let free: string | null = name;
    if (seen.has(name.toLowerCase())) {
      const guest = /^Guest \d+$/.test(name);
      free = guest ? freeName('Guest', [...used, 'Guest', 'Guest 1']) : freeName(name, used);
      used.push(free);
    }
    seen.add(free!.toLowerCase());
    return free;
  });
}
