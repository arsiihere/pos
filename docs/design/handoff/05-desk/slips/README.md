# 05-DESK · Thermal slips (owner scope, 29 Nov 2026)

The four slips the cash desk and kitchen print, redesigned for **text-mode ESC/POS** at **80 mm (48 columns)** and **58 mm (32 columns)**: customer **receipt**, **check bill**, **token slip** and **kitchen ticket** (dine-in, takeaway, parking, delivery), plus a **printer test slip** for setup. No raster, no emoji, no Urdu on paper (R6, PC437).

- `golden/<slip>.<80|58>.txt` — column-exact text renders (the golden files a renderer test compares against).
- `png/<slip>.<80|58>.png` — what the paper looks like (thermal look, 1 px = 1 printer dot).
- `html/` — the source of the PNGs. `paper.txt` — paper length per slip.
- `gen/slips.py` — every slip as data → the three outputs. `python3 slips/gen/slips.py --png` from `docs/design/handoff/05-desk` (needs `qrcode`, Playwright + Chrome).

"Before" renders are rebuilt from the code on `module-02b-tk` @ `97d5e267` (`packages/domain/src/billing/docs.ts`, `apps/hub/src/print/render/jobs.ts`, `takeaway-slip.ts`, `apps/hub/src/print/escpos.ts`) and the owner's notes on real paper. They show where each problem comes from; they are not photos.

## How to read a golden render

```
 B22I|▓▓▓▓ＴＡＫＥＡＷＡＹ▓▓＃５７▓▓▓▓|
 ^^^^ gutter: B = bold · WxH size (22 = double width + height, 12 = double height, 66 = 6×) · I = inverse
```

- The box is exactly 48 or 32 printer columns wide.
- Double-width text is drawn in full-width letters (each takes 2 columns, as on paper).
- `▓` is an inverted (black) blank. Inverse bars are full width because the text is padded with spaces and `GS B` inverts spaces too.
- 4× to 6× numbers are drawn as block digits; QR codes as half-blocks (shape only — the PNG has the true size).
- `L` = printer-stored logo (optional, off by default). `✂` = the cut.

## The problems on today's paper, and what fixes them

| # | Problem (build 97d5e267) | Where it comes from | Fix in this design |
|---|---|---|---|
| P1 | **4–5 blank lines on top of every slip** | Every document ends `{ feed: 3 }, { cut: true }` (`docs.ts` `END`, the token slip ends `{ feed: 1 }`), then `GS V 66 0`, which itself feeds paper up to the cutter. The paper between the print head and the cutter (fixed by the printer, ~10–15 mm) becomes the top of the next slip; the extra LFs waste more at the bottom. Nothing is printed before the first line (only `ESC @`), so the top gap is the head-to-cutter distance. | 1) Drop the trailing `feed` on every document: `GS V 66 0` alone is enough. 2) Turn on the printer's **top-margin reduction / paper-saving back-feed** once in its setup tool (Epson memory switch "paper reduction: upper margin"; most 80 mm Xprinter / Rongta / Black Copper models have the same "auto back-feed" option). 3) The test slip measures what is left. |
| P2 | **"TAKEAWAY" prints as "TAKEA\"AY"** in double size | The hub sends a plain `W` (0x57) after `ESC @`, with no `ESC t` (code page) or `ESC R` (character set), and never cancels Chinese mode. On many Chinese-firmware printers the power-on character set or Chinese mode is not PC437 / USA, and some swap glyphs in the doubled font. Not provable from code alone. | After `ESC @` always send `FS .` (cancel Chinese mode), `ESC t 0` (PC437) and `ESC R 0` (USA). Print the **test slip**: it has `TAKEAWAY WWW MWM` at 2×2 and the full A–Z at every size. If `W` is still wrong after those three commands, it's the printer's font ROM: replace that model or use 2×1 for that word. |
| P3 | Receipt has no name, address, phone, NTN | `headerBlocks` prints only what the receipt settings hold; the pilot's `header_lines`, `address`, `phone` and the `show` flags are empty / off. | Receipt settings get defaults that are **on**: name (2×2), address, phone, registrations on one line. The owner fills them once (01a receipt settings). |
| P4 | `.00` on every amount | `formatMinor` always prints the exponent. | Whole rupees everywhere; paisa only where the value has them (a tax or rounding line). |
| P5 | Subtotal = Total, both printed | `totalBlocks` always prints Subtotal; with tax-inclusive prices it equals the total. | "Items" only when something sits between it and the total; inclusive tax is one "incl. sales tax" memo line under TOTAL. |
| P6 | "Cash 2,760 · Change 1,240" without what was given | the payment row prints `amount_minor`, not `tendered_minor`. | **Cash given 4,000 / Change 1,240** (bold). |
| P7 | Per-item ready times on the receipt | `ready_times` lines on the receipt. | One "Ready ~2:16 PM" line on the token block only. |
| P8 | Internal "Invoice S000007" instead of the PRA number + QR | the `none` fiscal adapter (no PRA adapter built: GAPS G-15); the receipt always prints `invoice_ref`. | **PRA invoice** number (bold) + native QR + "Scan to verify on PRA". Our bill number stays small in the header. While PRA is pending: an inverse "PRA NUMBER PENDING" bar and "ask for a reprint". |
| P9 | No footer | `footer_lines` empty. | One footer line from settings ("Shukriya! Phir aaiye - Thank you"). No marketing QR on the fiscal receipt (owner, 29 Nov). |
| P10 | Kitchen items in normal size | `ticketDoc` prints lines bold at size 1. | Items **2×2** on 80 mm (`4 x NAAN`), **1×2** on 58 mm; modifiers `» kam ghee` bold. |
| P11 | Random `#YSNGBN` on the kitchen ticket | `show_order_id` prints `#${order_id.slice(-6)}`. | No internal ids on any slip. |
| P12 | No station ready-by | not in `ticketDoc`. | `READY BY 2:16 PM` (1×2 bold) under the station line. |
| P13 | Order type as plain text | `meta` line `TAKEAWAY  Ali  #…` at size 1. | **Inverse 2×2 bar**: `TAKEAWAY #57` / `TABLE 7` / `PARKING LEA-4471` / `DELIVERY D12`. |
| P14 | Token number not big, printed 3 times | `#13` size 2 + "Aap ka token: 13" + footer `#13 …`. | One number, **6×6** on 80 mm, **5×5** on 58 mm. |

## ESC/POS command map (text mode only)

Send once per job, after `ESC @`: `FS .` `ESC t 0` `ESC R 0` `ESC 3 28`. Then per line only what changes.

| Element | Command | Bytes (hex) | Today in `escpos.ts` |
|---|---|---|---|
| Initialise | `ESC @` | `1B 40` | ✓ |
| Cancel Chinese mode | `FS .` | `1C 2E` | **missing** (P2) |
| Code page PC437 | `ESC t 0` | `1B 74 00` | **missing** (P2) |
| Character set USA | `ESC R 0` | `1B 52 00` | **missing** (P2) |
| Line spacing 28 dots (3.5 mm) | `ESC 3 n` | `1B 33 1C` | **missing** — default ≈ 1/6" (4.2 mm); −17 % paper on every normal line |
| Align left / centre / right | `ESC a n` | `1B 61 00/01/02` | ✓ |
| Bold on / off | `ESC E n` | `1B 45 01/00` | ✓ |
| Size W×H (1–8 each) | `GS ! n`, n = (W−1)·16 + (H−1) | `1D 21 11` (2×2), `1D 21 01` (1×2), `1D 21 10` (2×1), `1D 21 55` (6×6), `1D 21 44` (5×5) | only 1×1 and 2×2 (`size: 1 \| 2`) — **extend** to W, H independent |
| Inverse on / off | `GS B n` | `1D 42 01/00` | **missing** — needed for every bar |
| QR model 2, module size, ECC M, store, print | `GS ( k` fn 165 / 167 / 169 / 180 / 181 | `1D 28 6B 04 00 31 41 32 00` · `… 03 00 31 43 0n` · `… 03 00 31 45 31` · `… pL pH 31 50 30 d…` · `… 03 00 31 51 30` | ✓ (`qrBytes`); module size: **4 on 80 mm, 3 on 58 mm** (~15 mm square) |
| Printer-stored logo (optional) | `FS p n m` (legacy NV) or `GS ( L` fn 69 | `1C 70 01 00` | **missing** — off by default (+20 mm a slip) |
| Feed n lines | `ESC d n` | `1B 64 0n` | LFs — **remove the trailing feed** (P1) |
| Cut (feed to cutter + partial cut) | `GS V 66 0` | `1D 56 42 00` | ✓ |
| Drawer kick | `ESC p 0 25 250` | `1B 70 00 19 FA` | ✓ (cash payments only) |

Characters on paper: PC437 only. `·` isn't in PC437 (03c maps it to a space), so slips use `-`. `»` (0xAF), `½`, `°` exist. `×` doesn't: `4 x NAAN`.

## Layout rules (both widths)

1. **No blank line before the first printed line**, no feed before the cut.
2. **One idea per inverse bar**, full width, at the top: what the slip is for (order type, PAID, CHECK BILL, DUPLICATE, PRA PENDING).
3. **The number people look for is the biggest thing**: TOTAL 2×2 on the receipt and check bill, token 6×6 / 5×5, items 2×2 / 1×2 in the kitchen.
4. **Whole rupees**; paisa only where they exist. Amounts right-aligned, comma-grouped.
5. **58 mm**: anything 2× wide that would wrap drops to 1×2 (same height, normal width). The PRA number goes on its own line.
6. **No internal ids** (order id, ticket id). Bill number only on the receipt header and the duplicate marker.
7. **Reprint = `DUPLICATE #n`** (2×2 inverse) + who and when, from the print-job count (owner idea O18).
8. **Check bill and token slip carry a small bill QR** (`POSB:<short bill key>`, module 3–4) for scan-to-open at the desk (owner idea O1). It is the only QR on those slips; the receipt's only QR is PRA's.
9. **Token slip: no customer phone, ever** (QA ruling 29 Nov). It prints the restaurant name and the **restaurant's** phone, the customer's first name only, the token and the ready time.
10. **Takeaway paid at order prints one slip**: the receipt with the token block on top (`TOKEN 57 - PAID`, Ready ~time). Pay-at-pickup prints the token slip; the receipt comes at payment.
10. Every bill still prints a receipt in the pilot (owner, 29 Nov: "Receipt chahiye?" not now).

## Paper length (estimate)

Normal lines at 28 dots (after) vs ~34 dots (before); double height 52 dots; QR = modules × module size; before includes the 5 blank top lines. Excludes the printer's own head-to-cutter gap, which P1's setting removes. Full list: `paper.txt`.

| Slip (80 mm) | Before | After | Saved |
|---|---|---|---|
| Takeaway paid first, cash, 5 items | receipt 144 + token 81 = **225 mm** (2 slips) | **112 mm** (1 slip) | **−50 %** |
| Check bill, table of 6 lines | **115 mm** | **82 mm** (69 without the scan QR) | **−29 %** |
| Kitchen ticket, 2 items | **62 mm** | **44 mm** | **−29 %** |
| Token slip, pay at counter | **81 mm** | **65 mm** (incl. scan QR and the restaurant phone) | **−20 %** |

At Rs ~50k / month of paper, a 25–40 % cut is **roughly Rs 12–20k a month per branch** — an estimate; measure with the test slip and a week of real slips.

## Slips in this folder

| Slip | 80 mm | 58 mm |
|---|---|---|
| BEFORE · receipt, check bill, token, kitchen | `before-*.80` | `before-*.58` |
| Receipt · takeaway paid first, cash (one slip with token) | `receipt-takeaway-cash.80` | `.58` |
| Receipt · dine-in, cash, PRA + QR | `receipt-cash-dine-in.80` | `.58` |
| Receipt · takeaway, card, approval code | `receipt-card-takeaway.80` | `.58` |
| Receipt · PRA number pending | `receipt-pra-pending.80` | `.58` |
| Receipt · DUPLICATE #2 | `receipt-duplicate.80` | `.58` |
| Receipt · with the optional logo | `receipt-with-logo.80` | `.58` |
| Check bill · cash and card totals + scan QR | `check-bill.80` | `.58` |
| Token slip · pay at counter / paid | `token-pay-at-counter.80`, `token-paid.80` | `.58` |
| Kitchen ticket · takeaway, dine-in, FIRST, parking, delivery | `kitchen-*.80` | `.58` |
| Printer test slip | `printer-test.80` | `.58` |

## What the renderer needs (spec rows)

- `DocBlock` gains `w`, `h` (1–8), `inverse`, `logo`; `escpos.ts` gains `FS .`, `ESC t`, `ESC R`, `ESC 3`, `GS B`, independent `GS !`, optional `FS p` — **03c §3.6**.
- Documents drop the trailing `feed` (`END`) — **03c**, **05 §6.22**.
- Receipt: `tendered_minor` per cash payment, PRA label + number + QR, receipt-settings defaults on, the token block for paid-first takeaway, `DUPLICATE #n` + reprinted-by — **05 §3.16, §6.22**, **01a** receipt settings.
- Kitchen ticket: order-type bar, `READY BY` per station, items 2×2 / 1×2, no `show_order_id` — **03c §3.3** (ticket layout), **03b** ready-by.
- Check bill / token slip: bill QR payload `POSB:<key>` + the desk resolving it — **05 §6.3**, **03c §3.11**, client.
- Line spacing, logo and printer-setup steps — **03c** printer settings.
