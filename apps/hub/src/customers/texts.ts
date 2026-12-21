import type { CommandCtx } from '../commands/registry.js';

// ⚠️ 13 v1.1 §2 (hub state), §5 `customer_texts`: address text, landmark, entry and lift notes. Written by commands in
// the command's own transaction; never reset by a projection rebuild, never synced, never logged (05's `bill_texts`).

export type CustomerTextField = 'address_text' | 'landmark' | 'entry_note' | 'lift_note';
export type CustomerTextWrite = { subject_id: string; field: CustomerTextField; text: string } | { subject_id: string; field: CustomerTextField | '*'; erase: true };

/** 1 statement per row: an upsert, or a delete (`field: '*'` erases every field of the subject). */
export function writeCustomerTexts(ctx: Pick<CommandCtx, 'tx'>, texts: readonly CustomerTextWrite[]): void {
  for (const t of texts) {
    if ('erase' in t) {
      if (t.field === '*') ctx.tx.db.prepare('DELETE FROM customer_texts WHERE subject_id = ?').run(t.subject_id);
      else ctx.tx.db.prepare('DELETE FROM customer_texts WHERE subject_id = ? AND field = ?').run(t.subject_id, t.field);
    } else {
      ctx.tx.db.prepare('INSERT INTO customer_texts (subject_id, field, text) VALUES (?, ?, ?) ON CONFLICT (subject_id, field) DO UPDATE SET text = excluded.text').run(t.subject_id, t.field, t.text);
    }
  }
}
