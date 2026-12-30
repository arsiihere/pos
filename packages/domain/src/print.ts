// 03c §3.6: the document a print job renders (ticket, slip, coming-up; 05's bills / receipts / Z through
// printDocument, §3.9). Browser-safe. Wrapped to 32 / 48 columns; long words break.

/** ⚠️ 03c v1.0.17 SL-3: a character size, width or height, 1 – 8 (`GS ! n`). */
export type DocCharSize = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type DocBlock =
  /**
   * ⚠️ 03c v1.0.17 SL-3: `w` / `h` (1 – 8 each, independent; `GS ! n`, n = (w − 1) × 16 + (h − 1)) win over `size`
   * (`size: 1 | 2` stays as `w = h = size`); `inverse` (`GS B 1` / `GS B 0`): every line padded with spaces to the full
   * width (centred as the align says), so the bar is full width. On 58 mm a 2×-wide text that would wrap drops to `w = 1`.
   */
  | {
      text: string;
      size?: 1 | 2;
      w?: DocCharSize;
      h?: DocCharSize;
      inverse?: boolean;
      bold?: boolean;
      align?: 'left' | 'center' | 'right';
    }
  /** ⚠️ 03c v1.0.17 SL-3: the printer-stored logo (`FS p 1 0`); a builder adds it only when the receipt asks (off by default). */
  | { logo: true }
  | { rule: true }
  | { feed: number }
  | { cut: true }
  | { drawer: true } // §3.9: drawer kick
  // ⚠️ 03c v1.0.11 §3.6 (05 row P-3): a QR code (ESC/POS GS ( k, model 2, error correction M); payload ≤ 400
  // characters; module size `size`, else the paper default (owner ruling R-26: 6 on 80 mm, 4 on 58 mm).
  | { qr: string; size?: 3 | 4 | 5 | 6 | 7 | 8 }
  // ⚠️ 03c v1.0.11 §3.6, §3.7 (05 row P-5): a fill block, replaced at send by the hub worker through the filler
  // registered for `fill` (registerDocumentFiller; 05: 'buyer_id' → the full number from invoice_buyers, ref =
  // invoice_id). The stored job keeps this block, never the filled text; renderText (pure) prints `last4`.
  | { fill: string; ref: string; last4: string }
  // ⚠️ 03c v1.0.43 NP-1 (02q §3.10): a note with Urdu letters, drawn as a picture of its own line; `instead` = the text
  // lines a printer without pictures, a preview or a picture that fails prints
  | { picture: string; instead: ReadonlyArray<Extract<DocBlock, { text: string }>> };

export interface Doc {
  width_cols?: 32 | 48;
  blocks: DocBlock[];
  /**
   * ⚠️ 03c v1.0.42 IM-1, IM-2: a customer slip — on 80 mm it prints as one picture drawn from these blocks
   * (`slipSvg`); `brand` is the restaurant name as written (the blocks carry it upper-cased), `initials` the logo
   * mark's letters (null = no mark: the template's logo is off). Absent = text mode only.
   */
  picture?: { brand: string; initials: string | null; /** ⚠️ 14 v0.3 P-42: an Urdu line keeps 0-9 */ latin_digits?: boolean };
  /**
   * ⚠️ 05 v1.0.41 DB-16: a reprinted receipt / credit note — `n` = 1 + the document's earlier print jobs, who and when.
   * Kept in the stored job (`print_jobs.payload`, the reprint audit of §6.22) with the staff id; prints nothing itself.
   */
  duplicate?: { n: number; by_staff_id: string | null; by_name: string; at: number };
}

/**
 * ⚠️ 03c v1.0.16 §3.11 trigger 1, §4.2 (02b-TK R6; hostile run 1): a queued Send · pay later submit prints its token
 * slip only when `now − queued_at ≤ TAKEAWAY_SLIP_REPLAY_MS`, else `skipped: 'replay_late'` (the customer has probably
 * left). A constant, not a setting.
 */
export const TAKEAWAY_SLIP_REPLAY_MS = 120_000;
