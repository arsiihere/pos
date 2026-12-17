# QA28 · item 1 — built screens (03b v1.0.48 KQ28-1, KQ28-6, 02a v1.1.35 DN-105, owner rulings 11 and 12)

Built on `lane-05/pass-28`. The Pass shows every line of the stations allocated to its point, the counter's Ready-at-once
lines (Raita, Kheer, drinks marked counter) included. ⚠️ Changed by owner ruling 12 (03a v1.2.24 LN-10, 03b KQ28-6; was:
they arrive ticked, done at fire): they arrive started (ring, no Start pill) with one **Ready** pill; the Pass person taps
Ready once it's poured or plated (no "Done already?" ask), and it goes out with the card's hand-over. A new counter line
buzzes the Pass (sound per `pass_sound`), and an untapped one goes late like a dish. A counter station never reads "no screen" (it needs none).

| File | Made by | What it shows |
|---|---|---|
| `rush-1333x728-en.png`, `rush-1333x728-ur.png`, `rush-1280x800-*.png` | `apps/client/e2e/03b-r3b-shots.spec.ts`, `R3B_SHOTS=<this folder>` | the design rush: T1's Raita, T6's Raita and Kheer under COUNTER with their Ready pill, no Start; T6's count reads the Ready-tapped lines only (the design's 15 dishes) |
| `qa28-1-pass-counter-lines-{kiosk,tablet-landscape}.png`, `qa28-1-pass-card-*.png` | `apps/client/e2e/03b-qa28-pass.spec.ts`, `SHOTS=<this folder>` | T5 Karahi + Kheer + Raita: the Karahi has Start, the Kheer and Raita a Ready pill and no Start |
| `qa28-1-pass-ready-{kiosk,tablet-landscape}.png` | same | after Ready on both: ticked, the tile reads Food ready (ready_units 2) |
| `qa28-1-pass-handed-*.png` | same | after Hand over → Bilal: "Handed to Bilal", the Kheer and Raita out (tile handed_units 2), the Karahi stays |
| `qa28-2-kds-*.png` | same | item 2 (KQ28-2): the KDS cards show the option and the whole long note, nothing scrolls inside a card |

Kiosk 1920 × 1080; tablet landscape 1333 × 728 (the TCL Pass tablet).
