# 07 · Owner View · Sign-off before plan batch 6 (screens)

Tick each box, or write a change next to it. Open `INDEX.html` to see every frame; the PNGs are in `design/screens/`.

## Look (direction C)
- [x] Direction C (Soft cards) is the look. The owner picked it on 12 Dec. See `design-c/INDEX.html`.
- [ ] The `--ov-*` tokens in `design-c/README.md` are accepted, and the fonts are added to `packages/ui-kit/fonts`:
  - Plus Jakarta Sans;
  - Noto Nastaliq Urdu.
- [ ] Night and Urdu are drawn for Home, Sales and Leakage. They read well.
- [ ] Hub admin at 1366 is right:
  - the Owner view tile;
  - the Owner sync row in all 6 statuses, plus view-reports-only;
  - the Reset confirm, with "Keep as is" as the primary button;
  - the hub owner page, with its "← Hub admin" link.

## Data and spec
- [ ] **Spec 07 v0.9.2** carries A1–A7 as written in GAPS G-1 to G-7, plus G-8 to G-11, G-13 and G-14. This includes **G-3's clock rule** (approved 12 Dec): "usual by 2:30 PM" = whole hours + the current hour pro rata, with the label rounded down to :00 / :30.
- [x] The **new rows G-8 to G-14** were decided by the owner on 12 Dec (GAPS.md, decisions table). G-8, G-9, G-10, G-11, G-13 and G-14 are taken; G-12 is deferred (the pilot keeps "PRA"). The rows were:
  - G-8: the Yesterday block in `.home`;
  - G-9: Sales in the cloud `/days`;
  - G-10: per-kind usual;
  - G-11: PRA `acked`;
  - G-12: the tax authority name from config;
  - G-13: the hub back link;
  - G-14: Reset disabled while offline or the key is refused.
- [ ] **Deferred items D-1 to D-7** appear in no launch frame: send image, person sheet, Audit-log link, by-hour across a range, ideas 14–16, season marking, and the §12.3 items.

## Figures agree with the desk
- [ ] Sales after returns = the desk's Today so far / the day report (`net_after_credits`).
- [ ] Average bill is shown in whole rupees, as on the desk.
- [ ] Free items = the desk's net figure (A5).
- [ ] Void is always "Void value (not on the day report)", and the Total leakage help text says so. There is no "Z" anywhere.
- [ ] Money by method sums to Sales after returns (in − out).
- [ ] Every shared word and its Urdu come from the desk strings (`strings-table.md`, source `desk`).

## Screens
- [ ] **Landing and nav:** 1 branch → Dashboard; several → All branches. The nav group "Business → Dashboard" is there, and the brand sub reads "Owner app".
- [ ] **Home:**
  - the one line;
  - the KPI order on the phone (Sales, Leakage, then Bills · Average);
  - every delta names its comparison and its dates;
  - Needs your eye: Urgent / Check, max 12 + "N more", "All clear so far";
  - so far vs usual;
  - Open now (still open Rs, to verify, PRA);
  - the splits.
- [ ] **Sales:**
  - range chips (Today · Yesterday · 7 days · 28 days · Pick dates ≤ 31);
  - by hour (one day) or per-date bars (range) against usual marks;
  - order type, methods, staff takings in name order, tax by class;
  - items with the §3.3 help text, and categories.
- [ ] **Leakage:**
  - total + help;
  - 9 kinds in a fixed order;
  - per kind: asked by / approved by in name order with the team median, reasons, "Other", and every row newest first;
  - cash per shift, To verify (open day only), waste by stock item.
- [ ] **Drill:** a rule row lands on its marked evidence row (≤ 2 taps to evidence everywhere). The row is the end.
- [ ] **All branches:** the one line, the combined total, cards in your order, no ranking, Not live per branch.
- [ ] **Hub:**
  - the tile chip and the Owner sync row (6 statuses);
  - the Reset confirm (the safe answer is primary), working, done and failed states;
  - the reset-required banner;
  - the `/admin/owner/` back link and "The owner sees these same figures";
  - the no-permission page.

## States, devices, language
- [ ] These states are each drawn: empty, normal, busy (2,046 bills · 9 kinds · 15 rules), building, not enough history, not live, earlier hub, two sessions on a date, error.
- [ ] Phone 390, tablet 800×1280 and 1280×800, hub 1920 / 1366 / phone.
- [ ] Rotating, or switching branch or date, keeps the tab, range, open kind and scroll position.
- [ ] Urdu RTL:
  - money, times, tokens and DR numbers stay LTR;
  - chevrons and bars mirror;
  - item names stay English.
- [ ] White label (HomeBrand) and dark (HomeNight) use the tokens only; there is no new token.
- [ ] Privacy: labels only "Table 4", "#41", "Parking SUV", "<item> × 2", "<staff> shift". No note, phone, plate or customer name in any frame.

## Language and wording
- [ ] The Urdu drafts in `urdu-todo.md` are reviewed by the owner (checklist). Check in particular: خلاصہ / فروخت / نقصان, توجہ طلب, and مالک سے ہم آہنگی.
- [ ] Money format: Rs 182,400; short forms in K / million; no lakh.

**Approved by:** ____________________ **Date:** __________
