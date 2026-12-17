# QA28 · item 1 — built screens (03b v1.0.48 KQ28-1, 02a v1.1.35 DN-105, owner ruling 11)

Built on `lane-05/pass-28`. The Pass shows every line of the stations allocated to its point, the counter's Ready-at-once
lines (Raita, Kheer, drinks marked counter) included: they arrive ticked (done at fire, 03a LN-5), with no Start pill, and
go out with the card's hand-over. A counter station never reads "no screen" (it needs none).

| File | Made by | What it shows |
|---|---|---|
| `rush-1333x728-en.png`, `rush-1333x728-ur.png`, `rush-1280x800-*.png` | `apps/client/e2e/03b-r3b-shots.spec.ts`, `R3B_SHOTS=<this folder>` | the design rush: T1's Raita, T6's Raita and Kheer under COUNTER, ticked, no Start; T6 "2 of 15 done" (the design's 15 dishes) |
| `qa28-1-pass-counter-lines-{kiosk,tablet-landscape}.png`, `qa28-1-pass-card-*.png` | `apps/client/e2e/03b-qa28-pass.spec.ts`, `SHOTS=<this folder>` | T5 Karahi + Kheer + Raita: the Karahi has Start, the Kheer and Raita ticked with none |
| `qa28-1-pass-handed-*.png` | same | after Hand over → Bilal: "Handed to Bilal", the Kheer and Raita out (tile handed_units 2), the Karahi stays |
| `qa28-2-kds-*.png` | same | item 2 (KQ28-2): the KDS cards show the option and the whole long note, nothing scrolls inside a card |

Kiosk 1920 × 1080; tablet landscape 1333 × 728 (the TCL Pass tablet).
