import { z } from 'zod';

// 02q §5.3: the snapshot's optional `table_qr` key: a branch's table QR ordering. Absent = off. Objects are not strict: a
// newer cloud may add fields.

const AvailabilityWindow = z.object({ start_ms: z.number().int(), end_ms: z.number().int() }).passthrough();
const Text = z.string().min(1).max(40);

export const TableQrShortcutSchema = z.discriminatedUnion('kind', [
  z.object({ shortcut_id: z.string(), kind: z.literal('call'), name_en: Text, name_ur: Text, icon: z.string().max(40) }),
  z.object({ shortcut_id: z.string(), kind: z.literal('order'), name_en: Text, name_ur: Text, icon: z.string().max(40), item_id: z.string(), quantity: z.number().int().min(1).max(99) }),
]);
export type TableQrShortcut = z.infer<typeof TableQrShortcutSchema>;

export const TableQrNoteChipSchema = z.object({ chip_id: z.string(), en: Text, ur: Text, allergy: z.boolean() });

export const SnapshotTableQrSchema = z.object({
  enabled: z.boolean(),
  template: z.enum(['bands', 'plain']).default('bands'),
  confirm_popup: z.boolean().default(true),
  show_item_time: z.boolean().default(false),
  show_promise: z.boolean().default(false),
  choosing_timeout_min: z.number().int().min(5).max(60).default(15),
  show_status: z.boolean().default(true),
  show_bill: z.boolean().default(true),
  default_serve: z.enum(['sync', 'immediate']).default('sync'),
  after_meal_item_id: z.string().nullable().default(null),
  best_seller_category_ids: z.array(z.string()).default([]),
  repeat_category_ids: z.array(z.string()).default([]),
  shortcuts: z.array(TableQrShortcutSchema).max(8).default([]),
  note_chips: z.array(TableQrNoteChipSchema).max(12).default([]),
  highlights: z.array(z.object({ item_id: z.string(), windows: z.array(AvailabilityWindow) })).max(6).default([]),
  /** §5.4 (B-17): the files of the dishes and deals; the hub gets each once. Added by the cloud, not in the owner's document */
  media: z.array(z.object({ target_id: z.string(), kind: z.string(), sha256: z.string(), content_type: z.string(), bytes: z.number().int() })).default([]),
});
export type SnapshotTableQr = z.infer<typeof SnapshotTableQrSchema>;

/** The branch's settings; a snapshot without the key (an older cloud, a new branch) reads as off. */
export const tableQrOf = (config: { table_qr?: SnapshotTableQr | undefined } | null): SnapshotTableQr => config?.table_qr ?? SnapshotTableQrSchema.parse({ enabled: false });
