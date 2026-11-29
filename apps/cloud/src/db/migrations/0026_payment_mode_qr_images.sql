-- 05 v1.0.41 DB-1 / 01a v2.13 BD-2 (owner 2026-11-29 DESK-BUILD, R1): the owner's static QR image per payment mode of a
-- branch (not in the billing settings document; the config snapshot's `billing` key carries it per mode). Decoded
-- ≤ 256 KiB, PNG / JPEG / WebP (the route checks the magic bytes). A new upload or a removal bumps the branch's
-- config_version, so the hub picks it up on its next poll.
CREATE TABLE payment_mode_qr_images (
  tenant_id    TEXT NOT NULL,
  branch_id    TEXT NOT NULL,
  mode_id      TEXT NOT NULL,
  sha256       TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  data         BYTEA NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 262144),
  updated_at   BIGINT NOT NULL,
  PRIMARY KEY (branch_id, mode_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, branch_id));
