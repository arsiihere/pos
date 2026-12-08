import type { MealPersonWire } from '@pos/events';
import type { TenantSql } from '../../lib/config-version.js';

// 08 v1.4 Part C §5.2, §6.8 (C11a): the SQL of the meal_people table. Tenant SQL goes through TenantLevelRepository
// (`tenant_id = $1`). BIGINT ms columns reach here as strings; only archived_at is read (as "is archived").

const COLUMNS = 'meal_person_id, name, phone, archived_at';

interface RawMealPerson {
  meal_person_id: string;
  name: string;
  phone: string;
  archived_at: string | number | null;
}

export interface MealPersonRecord extends MealPersonWire {
  archived_at: number | null;
}

function record(row: RawMealPerson): MealPersonRecord {
  const archivedAt = row.archived_at === null ? null : Number(BigInt(String(row.archived_at)));
  return { meal_person_id: row.meal_person_id, name: row.name, phone: row.phone, archived: archivedAt !== null, archived_at: archivedAt };
}

export function mealPersonWire(row: MealPersonRecord): MealPersonWire {
  return { meal_person_id: row.meal_person_id, name: row.name, phone: row.phone, archived: row.archived };
}

// §6.8 GET: one statement, active first, then by name case-insensitively (C.UTF-8 sorts lowercase last; id breaks ties).
export async function selectMealPeople(db: TenantSql): Promise<MealPersonRecord[]> {
  const rows = await db.query<RawMealPerson>(
    `SELECT ${COLUMNS} FROM meal_people WHERE tenant_id = $1
      ORDER BY archived_at IS NOT NULL, lower(name), name, meal_person_id`,
  );
  return rows.map(record);
}

export async function insertMealPerson(
  db: TenantSql,
  row: { meal_person_id: string; name: string; phone: string; created_by: string; now: number },
): Promise<MealPersonRecord> {
  const rows = await db.query<RawMealPerson>(
    `INSERT INTO meal_people (tenant_id, meal_person_id, name, phone, archived_at, created_by, created_at, updated_at)
     SELECT tenant_id, $2, $3, $4, NULL, $5, $6, $6 FROM tenants WHERE tenant_id = $1
     RETURNING ${COLUMNS}`,
    [row.meal_person_id, row.name, row.phone, row.created_by, row.now],
  );
  if (rows.length !== 1) throw new Error('meal person row not written');
  return record(rows[0]!);
}

export async function lockMealPerson(db: TenantSql, mealPersonId: string): Promise<MealPersonRecord | undefined> {
  const rows = await db.query<RawMealPerson>(
    `SELECT ${COLUMNS} FROM meal_people WHERE tenant_id = $1 AND meal_person_id = $2 FOR UPDATE`,
    [mealPersonId],
  );
  return rows[0] === undefined ? undefined : record(rows[0]);
}

export async function updateMealPerson(
  db: TenantSql,
  row: { meal_person_id: string; name: string; phone: string; archived_at: number | null; now: number },
): Promise<MealPersonRecord> {
  const rows = await db.query<RawMealPerson>(
    `UPDATE meal_people SET name = $3, phone = $4, archived_at = $5, updated_at = $6
      WHERE tenant_id = $1 AND meal_person_id = $2
      RETURNING ${COLUMNS}`,
    [row.meal_person_id, row.name, row.phone, row.archived_at, row.now],
  );
  if (rows.length !== 1) throw new Error('meal person row not updated');
  return record(rows[0]!);
}
