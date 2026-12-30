import { z } from 'zod';
import { SnapshotTableQrSchema, TableQrNoteChipSchema, TableQrShortcutSchema } from '../config-table-qr.js';

// 02q §5.3, §6.6: the owner's document of a branch's table QR ordering. The whole of it every time; the ids are made by
// the owner app and stay with their row.

const Id = z.string().min(1).max(40);
const unique = (path: string, ids: (d: { [k: string]: unknown }) => string[]) => (d: object, ctx: z.RefinementCtx) => {
  const all = ids(d as { [k: string]: unknown });
  if (new Set(all).size !== all.length) ctx.addIssue({ code: 'custom', path: [path], message: 'the same twice' });
};
const Window = z.object({ start_ms: z.number().int().min(0).max(86_400_000), end_ms: z.number().int().min(0).max(86_400_000) }).strict();

export const TableQrDocument = SnapshotTableQrSchema.omit({ media: true }).extend({
  after_meal_item_id: Id.nullable().default(null),
  best_seller_category_ids: z.array(Id).max(50).default([]),
  repeat_category_ids: z.array(Id).max(50).default([]),
  shortcuts: z.array(TableQrShortcutSchema).max(8).default([]),
  note_chips: z.array(TableQrNoteChipSchema).max(12).default([]),
  highlights: z.array(z.object({ item_id: Id, windows: z.array(Window).max(6) }).strict()).max(6).default([]),
}).strict();
export type TableQrDocument = z.infer<typeof TableQrDocument>;

export const PutTableQrBody = TableQrDocument.extend({ expected_version: z.string().min(1).max(64) })
  .superRefine(unique('shortcuts', (d) => (d['shortcuts'] as Array<{ shortcut_id: string }>).map((s) => s.shortcut_id)))
  .superRefine(unique('note_chips', (d) => (d['note_chips'] as Array<{ chip_id: string }>).map((c) => c.chip_id)))
  .superRefine(unique('highlights', (d) => (d['highlights'] as Array<{ item_id: string }>).map((h) => h.item_id)));
export type PutTableQrBody = z.infer<typeof PutTableQrBody>;

export const TableQrResponse = z.object({ data: z.object({ table_qr: TableQrDocument.extend({ branch_id: z.string(), version: z.string(), saved: z.boolean() }) }) });
export type TableQrWire = z.infer<typeof TableQrResponse>['data']['table_qr'];
