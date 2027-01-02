// 12r R-OFF's way of comparing a whole evening with `main`'s (rider-app-off-evening.int.test.ts), for 21 §8 "Nobody uses it".

/** ids that are drawn at random become #1, #2 … by their first place; everything else is compared as it is */
export function named<T>(value: T): T {
  const seen = new Map<string, string>();
  const text = JSON.stringify(value).replace(/\b[0-9A-HJKMNP-TV-Z]{26}\b|\b[0-9a-f]{64}\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, (id) => {
    if (!seen.has(id)) seen.set(id, `#${seen.size + 1}`);
    return seen.get(id)!;
  });
  return JSON.parse(text) as T;
}

/** every place where the two differ, as `path: main → here` */
export function differences(a: unknown, b: unknown, path: string, out: string[] = []): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
    return out;
  }
  out.push(`${path}: ${JSON.stringify(a)?.slice(0, 160)} → ${JSON.stringify(b)?.slice(0, 160)}`);
  return out;
}
