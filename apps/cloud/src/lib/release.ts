// 09 §6.2 C-3 / §1.5 S1–S2: the release tarball carries a RELEASE file
// `{ "commit": "<40 hex>", "sha12": "<12 hex>", "migrations": [...] }`; health reports its sha12.
// No file (dev, tests) → 'dev'. A present but broken file fails the boot: a broken tarball must not run silently.
export function parseRelease(text: string | undefined): string {
  if (text === undefined) return 'dev';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('invalid RELEASE file');
  }
  const sha12 = typeof parsed === 'object' && parsed !== null ? (parsed as { sha12?: unknown }).sha12 : undefined;
  if (typeof sha12 !== 'string' || !/^[0-9a-f]{12}$/.test(sha12)) throw new Error('invalid RELEASE file');
  return sha12;
}
