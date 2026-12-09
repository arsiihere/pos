# 08d — Urdu to do

## Owner app (08 v1.4 Part D §8.4; u0)

Every 08d owner-app string: the stock item form's receiving switches and "Count daily" on a prepared item (01c row C-1, S2, S4, S17), and the branch settings page's variance limits (01a row A-1, 01b row B-2, S16). No Urdu frame exists for 08d. The stock item form is not an Urdu-checked page, so its keys show in English until the native read (a key missing from `ur.ts` falls back to `en.ts`). The branch settings page is Urdu-checked, so its keys have a draft Urdu text in `ur.ts`; each still needs the native read.

| Key | English | Draft Urdu |
|---|---|---|
| `stock_item.f08d_count_daily` | Count daily | — |
| `stock_item.f08d_count_daily_help` | Counted every night on the daily sheet, in its own unit. | — |
| `stock_item.f08d_receiving` | On receipt | — |
| `stock_item.f08d_weigh` | Weigh on receipt | — |
| `stock_item.f08d_weigh_help` | Received only by weight (g, kg, pao …), never in pieces. | — |
| `stock_item.f08d_weigh_g_only` | Only for stock counted in g. | — |
| `stock_item.f08d_pieces` | Count pieces on receipt | — |
| `stock_item.f08d_pieces_help` | The receiver also writes how many pieces came, e.g. 18.5 kg · 92 pcs. | — |
| `stock_item.f08d_pieces_not_here` | Only for stock counted in g or ml, not packets. | — |
| `branches.variance` | Daily stock sheet | روزانہ اسٹاک شیٹ |
| `branches.variance_help` | An item is marked over or under on the daily sheet only when its difference is above both limits. | روزانہ شیٹ پر کوئی چیز کم یا زیادہ تب ہی لکھی جاتی ہے جب اس کا فرق دونوں حدوں سے اوپر ہو۔ |
| `branches.variance.pct` | Difference above | فرق اس سے زیادہ |
| `branches.variance.pct_range` | Use 0.01 to 100 %. | 0.01 سے 100 % لکھیں۔ |
| `branches.variance.value` | And worth more than | اور قیمت اس سے زیادہ |
| `branches.variance.value_range` | Use Rs 0 to Rs 1,000,000. | Rs 0 سے Rs 1,000,000 لکھیں۔ |
