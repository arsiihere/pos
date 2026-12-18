-- 08 v1.4 Part C §5.2 (08c; 01a rows A-0, A-1, A-2, C11a). The next free cloud number at PR time (08c AD-13). One release bump.
-- 01a v2.4.4 (row A-0): the chips default without "Other"; stored "Other" removed; an emptied list takes the default.
ALTER TABLE branch_engine_settings
  ALTER COLUMN comp_reason_chips SET DEFAULT ARRAY['Late','Wrong item','Quality','Guest'];
UPDATE branch_engine_settings
   SET comp_reason_chips = COALESCE(
         NULLIF((SELECT array_agg(c ORDER BY i) FROM unnest(comp_reason_chips) WITH ORDINALITY t(c, i) WHERE lower(c) <> 'other'), '{}'),
         ARRAY['Late','Wrong item','Quality','Guest'])
 WHERE EXISTS (SELECT 1 FROM unnest(comp_reason_chips) c WHERE lower(c) = 'other');

-- 08c (row A-1): one category per chip, index-aligned.
ALTER TABLE branch_engine_settings
  ADD COLUMN comp_reason_chip_kinds TEXT[] NOT NULL
    DEFAULT ARRAY['guest_comp','remake_quality','remake_quality','guest_comp'];
UPDATE branch_engine_settings SET comp_reason_chip_kinds = (
  SELECT array_agg(CASE lower(c) WHEN 'late' THEN 'guest_comp' WHEN 'wrong item' THEN 'remake_quality'
                                  WHEN 'quality' THEN 'remake_quality' WHEN 'guest' THEN 'guest_comp' ELSE 'other' END
                   ORDER BY i)
  FROM unnest(comp_reason_chips) WITH ORDINALITY AS t(c, i));                                   -- C10 backfill
ALTER TABLE branch_engine_settings ADD CONSTRAINT comp_reason_chip_kinds_valid CHECK (
  cardinality(comp_reason_chip_kinds) = cardinality(comp_reason_chips)
  AND comp_reason_chip_kinds <@ ARRAY['staff_meal','owner_meal','guest_comp','remake_quality','other']);
-- 08c C11a (row A-2): Meal people, owner-managed, per tenant. The phone never leaves the cloud.
-- Cloud conventions (0018 / 0019): TEXT ids (ULID minted by the service), BIGINT ms times, owner writes FK owner_users.
CREATE TABLE meal_people (
  tenant_id       TEXT NOT NULL REFERENCES tenants (tenant_id),
  meal_person_id  TEXT NOT NULL,                                   -- ULID
  name            TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  phone           TEXT NOT NULL CHECK (phone ~ '^\+?[0-9]{7,19}$'),
  archived_at     BIGINT,
  created_by      TEXT NOT NULL,
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, meal_person_id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES owner_users (tenant_id, user_id)
);                                                    -- GET list and the snapshot read: by tenant_id (PK prefix)
-- config_audit entity 'meal_person' (the 0019 pattern; live list re-read first, 01b D-5: last written by 0019).
ALTER TABLE config_audit DROP CONSTRAINT config_audit_entity_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_entity_check CHECK (entity IN (
  'floor','table','station','batch_program','tax_class','category','menu_item','item_route','branch_settings',
  'staff','role','responsibility','branch','owner_user',
  'variant_group','stock_item','stock_item_branch','modifier_group','deal','deal_branch',
  'point','zone','billing_settings',
  'stock_item_unit','item_price','yield_profile',
  'recipe','recipe_version',
  'meal_person'));
-- release bump (0017 / MD-3 pattern): every branch's config_version + 1 so hubs receive the changes
UPDATE branches SET config_version = config_version + 1;
