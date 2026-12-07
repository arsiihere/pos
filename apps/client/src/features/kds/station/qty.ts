// ⚠️ 03b v1.0.26 KQ2-4 (QA2 D2-33, D1-46, D2-41): the quantity before an item name on the KDS, the Pass, the Ready and
// Hand-over sheets: "2 × Naan" with "×" (was "2 x"); a no-break space keeps the number and "×" together, and the
// quantity span runs straight into the name, so quantity and name stay on one line.
export const qtyText = (units: number): string => `${units}\u00a0×`;
