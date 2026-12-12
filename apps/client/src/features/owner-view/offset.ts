// 07 v0.9.3 §3.2 A3: every clock time on the owner screens uses the response's `utc_offset_ms` (hubTime at build,
// S47: never the runtime zone, never an assumed zone). A read without one gives null, and the screens show no time.
export function utcOffsetOf(data: unknown): number | null {
  const v = (data as { utc_offset_ms?: unknown } | null)?.utc_offset_ms;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
