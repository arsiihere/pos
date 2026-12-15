import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { OWNER_DAY_SCHEMA_VERSION } from '@pos/domain';
import { OwnerDaySchemaV1 } from './owner-day.js';

// 07 §5.3, QA kit 2026-12-13: a doc's shape is pinned per schema_version. A shape change under the same version makes
// the cloud refuse every doc an older build wrote (DOC_INVALID) while the hub never rebuilds them (it rebuilds only the
// last 14 dates or a lower schema_version). Rule (plan, "OwnerDay shape rule"): after the first release, every shape
// change bumps schema_version and adds a new pinned file; a pinned file never changes. The files are read with
// readFileSync, not a Vitest snapshot, so `vitest -u` cannot rewrite them.
// Before the first release (v1 never shipped), a v1 shape change edits owner-day.shape.v1.json in the same commit.

const HERE = dirname(fileURLToPath(import.meta.url));
const shapeFile = (v: number) => join(HERE, 'shapes', `owner-day.shape.v${v}.json`);

/** Every schema_version the cloud may still hold, each with its own Zod schema. */
const SCHEMAS: Record<number, z.ZodType> = { 1: OwnerDaySchemaV1 };

const shapeOf = (schema: z.ZodType): string => `${JSON.stringify(z.toJSONSchema(schema, { io: 'input' }), null, 2)}\n`;

describe('[07 §5.3] OwnerDay shape pinned per schema_version', () => {
  for (const [v, schema] of Object.entries(SCHEMAS)) {
    it(`v${v}: the schema's JSON shape equals shapes/owner-day.shape.v${v}.json`, () => {
      const file = shapeFile(Number(v));
      expect(existsSync(file), `missing ${file}: pin the new version's shape (a new file, never an edit of an older one)`).toBe(true);
      expect(shapeOf(schema), `OwnerDay v${v} changed shape: bump OWNER_DAY_SCHEMA_VERSION and add a new pinned file`).toBe(readFileSync(file, 'utf8'));
    });
  }

  it('the current version is the newest pinned one, and its schema says that version', () => {
    const versions = Object.keys(SCHEMAS).map(Number);
    expect(Math.max(...versions)).toBe(OWNER_DAY_SCHEMA_VERSION);
    const current = SCHEMAS[OWNER_DAY_SCHEMA_VERSION]!;
    expect(z.toJSONSchema(current).properties?.schema_version).toMatchObject({ const: OWNER_DAY_SCHEMA_VERSION });
  });

  it('every pinned file has its schema here (an older version is never dropped while docs may hold it)', () => {
    const pinned = readdirSync(join(HERE, 'shapes'))
      .map((f) => /^owner-day\.shape\.v(\d+)\.json$/.exec(f)?.[1])
      .filter((v): v is string => v !== undefined)
      .map(Number);
    expect(pinned.sort()).toEqual(Object.keys(SCHEMAS).map(Number).sort());
  });
});
