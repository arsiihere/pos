/// <reference types="node" />
// S27: subpath "@pos/domain/hash" only; not re-exported from the browser-safe root.
import { createHash } from 'node:crypto';

export function sha256hex(s: string | Buffer): string {
  return createHash('sha256').update(s).digest('hex');
}

export function canonicalJson(v: unknown): string {
  if (v === undefined) throw new Error('canonicalJson: undefined');
  if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') throw new Error(`canonicalJson: ${typeof v}`);
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map((item) => canonicalJson(item)).join(',')}]`;
  const keys = Object.keys(v).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson((v as Record<string, unknown>)[key])}`).join(',')}}`;
}

/** 07 v0.9.1 §5.1 / §5.3 (T12): an OwnerDay's `doc_hash`. The doc holds figures only, so the hash does too. */
export function ownerDayHash(doc: import('./owner-view/types.js').OwnerDay): string {
  return sha256hex(canonicalJson(doc));
}
