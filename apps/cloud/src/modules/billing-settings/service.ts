import { createHash } from 'node:crypto';
import { currencyExponent, DomainError } from '@pos/domain';
import {
  billingSettingsDocument,
  billingSettingsReferenceIssue,
  defaultBillingSettings,
  RATE_BP_TAX_CODE,
  rateBpRates,
  snapshotReceipt,
  type BillingSettings,
  type BillingSettingsWire,
  type PutBillingSettingsBodyShape,
  type SnapshotBilling,
} from '@pos/events';
import type pg from 'pg';
import type { z } from 'zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { bumpConfigVersion } from '../../lib/config-version.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { billingSettingsVersion, plainDocument as plain } from './versions.js';
import {
  deleteQrImage,
  selectBilling,
  selectJurisdictions,
  selectQrImage,
  selectSnapshotBilling,
  selectSnapshotQrImages,
  selectTaxClasses,
  upsertBilling,
  upsertQrImage,
  type StoredQrImage,
} from './repository.js';

// 05 §4.5 rows A-1 (3)–(5), A-2 (01a v2.6 §5.2b, §6.25, §6.26): the branch billing settings document, the read-only
// jurisdiction catalog and the snapshot `billing` key. A branch with no saved document has the default document
// (`defaultBillingSettings`) and no `billing` key in its snapshot (the hub's built-in defaults equal it).

export interface BillingSettingsDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}

export interface BillingOwnerRequest {
  tenant: TenantContext;
  ownerUserId: string;
}

function wire(branchId: string, document: BillingSettings): BillingSettingsWire {
  return { ...plain(document), branch_id: branchId, version: billingSettingsVersion(branchId, document) };
}

function documentOf(stored: { currency_code: string; document: BillingSettings | null }): BillingSettings {
  return (
    stored.document ??
    defaultBillingSettings({ currency_code: stored.currency_code, currency_exponent: currencyExponent(stored.currency_code) })
  );
}

// §6.25 GET: the path branch among the owner's (C2, no statement), then 1 statement.
export async function getBillingSettings(deps: BillingSettingsDeps, tenant: TenantContext, branchId: string) {
  assertBranchAllowed(tenant, branchId);
  const stored = await selectBilling(new TenantLevelRepository(tenant, deps.pool), branchId, { lock: false });
  if (stored === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  return { billing: wire(branchId, documentOf(stored)) };
}

/**
 * §6.25 PUT, C4 order: (1) 400 schema (C6; the step bound by the tenant's exponent once the currency is read);
 * (2) 404 branch (C2: allowed branch, then the locked row); (3) 409 CONFIG_STALE; (4) the A-2 checks
 * (`billingSettingsReferenceIssue`: the catalog, the tenant's currency and tax classes); `fiscal.switched_at` is the
 * service's (set when jurisdiction_id changes, else kept); (5) no-op → 200 with the stored document; then upsert,
 * one `billing_settings` audit row (create / update), the branch bump (S8).
 */
export async function putBillingSettings(
  deps: BillingSettingsDeps,
  req: BillingOwnerRequest,
  branchId: string,
  body: z.infer<typeof PutBillingSettingsBodyShape>,
) {
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    const stored = await selectBilling(repo, branchId, { lock: true });
    if (stored === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
    const { expected_version: expectedVersion, ...sent } = body;
    // Reading (C4 step 1 split): the route's Zod body checks every shape bound before the transaction; only the
    // exponent-dependent `rounding_step_minor` bound (1 … 10^(exponent + 4), H16-13) waits until here, because the
    // tenant's currency (hence its exponent) is read by `selectBilling` inside this transaction. So a body that fails
    // only that bound answers 404 for a foreign branch first, and takes the branch row lock before its 400.
    const parsed = billingSettingsDocument(currencyExponent(stored.currency_code)).safeParse(sent);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_FAILED', {
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      });
    }
    const before = documentOf(stored);
    if (expectedVersion !== billingSettingsVersion(branchId, before)) {
      throw new DomainError('CONFIG_STALE', { entity: 'billing_settings', id: branchId });
    }
    const switched = parsed.data.jurisdiction_id !== before.jurisdiction_id;
    const after: BillingSettings = plain({
      ...parsed.data,
      fiscal: {
        ...parsed.data.fiscal,
        switched_at: switched ? new Date(deps.clock.branchNow()).toISOString() : before.fiscal.switched_at,
      },
    });
    const [jurisdiction] = await selectJurisdictions(client, after.jurisdiction_id);
    const taxClasses = await selectTaxClasses(repo);
    const issue = billingSettingsReferenceIssue(after, {
      tenant_currency_code: stored.currency_code,
      jurisdiction:
        jurisdiction === undefined
          ? null
          : {
              jurisdiction_id: jurisdiction.jurisdiction_id,
              adapter_key: jurisdiction.adapter_key,
              currency_code: jurisdiction.currency_code,
              tax_reg_codes: jurisdiction.rules.flatMap((r) => r.receipt_fiscal?.tax_reg_labels.map((l) => l.code) ?? []),
              profile_taxes: jurisdiction.profile_taxes,
              rate_integration_statuses: jurisdiction.tax_rates.map((r) => r.integration_status),
            },
      tax_classes: taxClasses,
    });
    if (issue !== null) throw new DomainError('CONFIG_REFERENCE_INVALID', { ...issue });
    if (stored.document !== null && billingSettingsVersion(branchId, after) === billingSettingsVersion(branchId, before)) {
      return { billing: wire(branchId, before) };
    }
    const now = deps.clock.branchNow();
    await upsertBilling(repo, branchId, after, now);
    await writeConfigAudit(
      repo,
      {
        actor: { kind: 'owner', ownerUserId: req.ownerUserId },
        entity: 'billing_settings',
        entityId: branchId,
        branchId,
        action: stored.document === null ? 'create' : 'update',
        before: stored.document,
        after,
      },
      deps,
    );
    await deps.testHooks?.beforeBump?.();
    await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return { billing: wire(branchId, after) };
  });
}

// §6.26: read-only, global; 4 statements.
export async function listJurisdictions(deps: BillingSettingsDeps, jurisdictionId: string | undefined) {
  return { jurisdictions: await selectJurisdictions(deps.pool, jurisdictionId ?? null) };
}

/**
 * 05 §4.5 row A-1 (5) (01a v2.6 §4.3): the snapshot's optional `billing` key for a branch, or undefined when the
 * branch has no saved document (the hub then uses its built-in defaults, which equal the default document).
 * `jurisdiction.rules`: every effective_from row with the branch overrides applied (price mode, rounding step /
 * mode / applies_to, ⚠️ 05 v1.0.114 BD-2 the buyer details' amount) and `receipt_fiscal` mapped by `snapshotReceipt` (G-3). `tax_profiles`, per tax class given:
 * a jurisdiction with no profile rows → one `RATE_BP_TAX_CODE` tax at the class's rate_bp (§3.4); else the class's
 * `fiscal_category` profile list with its catalog rates (none for an unmapped class: the hub blocks it, §3.3 3a).
 * Rate overrides beat the catalog (#14) from their date on: for each (class, tax_code, payment_class,
 * integration_status) with overrides, the catalog rows dated before that key's earliest override stay (they still rule
 * the dates before it) and the rest are replaced by the override rows. 1 statement.
 */
export async function buildBillingSnapshot(
  db: pg.Pool | pg.PoolClient,
  o: {
    tenantId: string;
    branchId: string;
    taxClasses: ReadonlyArray<{ tax_class_id: string; name: string; rate_bp: number; fiscal_category?: string | null }>;
  },
): Promise<SnapshotBilling | undefined> {
  const repo = new TenantLevelRepository(Object.freeze({ tenantId: o.tenantId, branchIds: Object.freeze([o.branchId]) }), db);
  const stored = await selectSnapshotBilling(repo, o.branchId);
  if (stored === undefined || stored.document === null) return undefined;
  const settings = stored.document;
  // ⚠️ 05 v1.0.41 DB-1 / 01a v2.13 BD-2: the modes' QR images, + 1 statement (only when a document is saved)
  const qrImages = new Map((await selectSnapshotQrImages(repo, o.branchId)).map((q) => [q.mode_id, q]));
  const j = stored.jurisdiction;
  if (j === null) throw new Error(`jurisdiction ${settings.jurisdiction_id} missing from the catalog`);
  const rules = j.rules.map((r) => ({
    effective_from: r.effective_from,
    prices_include_tax: settings.prices_include_tax ?? r.prices_include_tax,
    rounding_step_minor: settings.rounding_step_minor ?? r.rounding_step_minor,
    rounding_mode: settings.rounding_method ?? r.rounding_mode,
    rounding_applies_to: settings.rounding_applies_to ?? r.rounding_applies_to,
    mixed_class_rule: 'higher_rate' as const,
    // ⚠️ 05 v1.0.114 BD-2: the branch's own amount beats the rule's; a rule with no ID types never asks
    buyer_id: r.buyer_id.accepted_types.length === 0 ? r.buyer_id : { ...r.buyer_id, threshold_minor: settings.buyer_id_threshold_minor ?? r.buyer_id.threshold_minor },
    receipt: snapshotReceipt(r.receipt_fiscal),
    catch_up_window_ms: r.catch_up_window_ms === null ? null : Number(r.catch_up_window_ms),
    credit_support: r.credit_support,
    ref: r.ref,
  }));
  for (const r of j.rules) {
    if (r.mixed_class_rule !== 'higher_rate') throw new Error('only higher_rate is supported (row A-2)');
  }
  const rateBpRule = j.profile_taxes.length === 0;
  const tax_profiles = o.taxClasses.map((c) => {
    const taxes = rateBpRule
      ? [{ seq: 1, tax_code: RATE_BP_TAX_CODE, label: c.name, compound: false, rates: rateBpRates(c.rate_bp) }]
      : j.profile_taxes
          .filter((p) => p.fiscal_category === (c.fiscal_category ?? null))
          .map((p) => ({
            seq: p.seq,
            tax_code: p.tax_code,
            label: p.label,
            compound: p.compound,
            rates: j.tax_rates
              .filter((r) => r.fiscal_category === p.fiscal_category && r.tax_code === p.tax_code)
              .map((r) => ({
                payment_class: r.payment_class,
                integration_status: r.integration_status,
                effective_from: r.effective_from,
                rate_bp: r.rate_bp,
                ref: r.notification_ref,
              })),
          }));
    return {
      tax_class_id: c.tax_class_id,
      taxes: taxes.map((t) => {
        const overrides = settings.rate_overrides.filter((ov) => ov.tax_class_id === c.tax_class_id && ov.tax_code === t.tax_code);
        if (overrides.length === 0) return t;
        // per (payment_class, integration_status): the earliest override date (ISO dates compare as strings)
        const earliest = new Map<string, string>();
        for (const ov of overrides) {
          const key = `${ov.payment_class}|${ov.integration_status}`;
          const seen = earliest.get(key);
          if (seen === undefined || ov.effective_from < seen) earliest.set(key, ov.effective_from);
        }
        return {
          ...t,
          rates: [
            ...t.rates.filter((r) => {
              const from = earliest.get(`${r.payment_class}|${r.integration_status}`);
              return from === undefined || r.effective_from < from;
            }),
            ...overrides.map((ov) => ({
              payment_class: ov.payment_class,
              integration_status: ov.integration_status,
              effective_from: ov.effective_from,
              rate_bp: ov.rate_bp,
              ref: ov.notification_ref,
            })),
          ],
        };
      }),
    };
  });
  return {
    ...settings,
    payment_modes: settings.payment_modes.map((m) => {
      const q = qrImages.get(m.mode_id);
      return { ...m, qr_image: q === undefined ? null : { sha256: q.sha256, content_type: q.content_type, data_base64: q.data_base64 } };
    }),
    jurisdiction: {
      jurisdiction_id: j.jurisdiction_id,
      adapter_key: j.adapter_key,
      currency_code: j.currency_code ?? stored.currency_code,
      currency_exponent: currencyExponent(stored.currency_code),
      rules,
    },
    tax_profiles,
  };
}


// ---------------------------------------------------------------------------------------------------------------
// ⚠️ 05 v1.0.41 DB-1 / 01a v2.13 BD-2 (owner 2026-11-29 DESK-BUILD, R1): the static QR image of a payment mode.
// ---------------------------------------------------------------------------------------------------------------

export const QR_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type QrImageType = (typeof QR_IMAGE_TYPES)[number];
/** BD-2: the decoded image is at most 256 KiB. */
export const QR_IMAGE_MAX_BYTES = 256 * 1024;

const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** The magic bytes of each accepted type: PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WebP `RIFF····WEBP`. */
export function matchesImageType(data: Buffer, type: QrImageType): boolean {
  if (type === 'image/png') return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/jpeg') return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  return data.length >= 12 && data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP';
}

const badImage = (message: string) =>
  new DomainError('VALIDATION_FAILED', { field: 'data_base64', issues: [{ path: 'data_base64', message }] });

/** BD-2 body checks (400 before any read, C4 step 1): base64, 1 … 256 KiB decoded, the magic bytes of `content_type`. */
export function decodeQrImage(body: { content_type: QrImageType; data_base64: string }): Buffer {
  if (!BASE64_RE.test(body.data_base64)) throw badImage('not base64');
  const data = Buffer.from(body.data_base64, 'base64');
  if (data.length === 0 || data.length > QR_IMAGE_MAX_BYTES) throw badImage(`at most ${QR_IMAGE_MAX_BYTES} bytes`);
  if (!matchesImageType(data, body.content_type)) throw badImage(`not a ${body.content_type} image`);
  return data;
}

export interface QrImageWire {
  mode_id: string;
  sha256: string;
  content_type: QrImageType;
  size_bytes: number;
}

/** The mode must be in the branch's saved document, else 404 PAYMENT_MODE_NOT_FOUND (no document = no mode). */
function requireSavedMode(stored: { document: BillingSettings | null } | undefined, branchId: string, modeId: string): void {
  if (stored === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  if (stored.document === null || !stored.document.payment_modes.some((m) => m.mode_id === modeId)) {
    throw new DomainError('PAYMENT_MODE_NOT_FOUND', { mode_id: modeId });
  }
}

/**
 * BD-2 `PUT …/payment-modes/:mode_id/qr-image`: 400 body (decodeQrImage) → 404 branch → 404 mode → upsert and the branch
 * bump (S8; the hub's next poll carries it in the snapshot). 4 statements in the transaction (branch lock, upsert, bump).
 */
export async function putQrImage(
  deps: BillingSettingsDeps,
  req: BillingOwnerRequest,
  branchId: string,
  modeId: string,
  body: { content_type: QrImageType; data_base64: string },
): Promise<{ qr_image: QrImageWire }> {
  const data = decodeQrImage(body);
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    requireSavedMode(await selectBilling(repo, branchId, { lock: true }), branchId, modeId);
    const sha256 = createHash('sha256').update(data).digest('hex');
    await upsertQrImage(repo, branchId, { mode_id: modeId, sha256, content_type: body.content_type, data }, deps.clock.branchNow());
    await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return { qr_image: { mode_id: modeId, sha256, content_type: body.content_type, size_bytes: data.length } };
  });
}

/** BD-2 `DELETE …/qr-image`: 404 branch → 404 mode; removes the image (bump only when there was one). */
export async function removeQrImage(deps: BillingSettingsDeps, req: BillingOwnerRequest, branchId: string, modeId: string): Promise<boolean> {
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    requireSavedMode(await selectBilling(repo, branchId, { lock: true }), branchId, modeId);
    const removed = await deleteQrImage(repo, branchId, modeId);
    if (removed) await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return removed;
  });
}

/** BD-2 `GET …/qr-image` (owner preview): 404 branch → 404 mode → 404 PAYMENT_MODE_NOT_FOUND when no image. 2 statements. */
export async function getQrImage(deps: BillingSettingsDeps, tenant: TenantContext, branchId: string, modeId: string): Promise<StoredQrImage> {
  assertBranchAllowed(tenant, branchId);
  const repo = new TenantLevelRepository(tenant, deps.pool);
  requireSavedMode(await selectBilling(repo, branchId, { lock: false }), branchId, modeId);
  const image = await selectQrImage(repo, branchId, modeId);
  if (image === undefined) throw new DomainError('PAYMENT_MODE_NOT_FOUND', { mode_id: modeId });
  return image;
}
