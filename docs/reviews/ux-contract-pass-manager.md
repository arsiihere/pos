# UI contract · Pass and Manager tools (phone) · for the redesign

**Status:** factual, code-level input for a designer. No design opinions. Written 2026-12-14 on `lane-05/qa-local-setup` @ 9d2c05f03 (the QA26 build: app dfc07568 merged). Specs: **03b v1.0.43** (KDS & Pass), **05 v1.0.90** (Billing, manager tools), **01d v1.3.40** (requests), 05a v1.0.13 (device screens). No app code was changed for this document.

**Goal it serves:** a redesign that is fast to build and test. Restyle and rearrange what exists; add as little as possible. Every element below has a stable ID, its data source, its exact text (en / ur), its tap action, its size rules, the spec rows and tests that pin it, and a change budget.

## How to read it

| Part | What |
|---|---|
| A · Pass | `#/pass` on the Pass tablet (landscape 1280 × 800, 1920 × 1080; TCL 1000 × 528 / 600 × 928): mounting, component tree, element inventory, must-keep rules, change budget |
| B · Manager phone | the manager's phone (390 × 844): request stack, Requests, Phone approvals + PIN, answer sheet, Inbox, Manager home, To verify, Money trail, Today so far, Close the day, Closed days, the floor card stack |
| C · Patch debt and the good reference | the QA21–QA26 patches (what each solved, whether a cleaner layout removes it) and what the cashier desk / order-taker screens do right (tokens, classes, grids) |
| D · Element → screenshots | every element ID linked to the screenshots where it shows |
| E · What the capture showed | facts seen in the screenshots that the code reading alone did not say |
| F · Screenshot list | every file with its caption |
| G · Tablet target | the Pass and Manager tools measured at the TCL 9198S candidate sizes A–D (+ 600 × 928 for Manager): size table, what breaks, the rule behind each break, budget tag |

**Change budget tags** (used in A §4 and B §14):

| Tag | Means |
|---|---|
| **FREE** | CSS only: colour, type, spacing, borders, icon, order inside its parent. No test changes beyond visual / size guards. |
| **CHEAP** | move to another existing parent, merge / shorten / hide existing text, swap an existing component. Small TSX change, its unit test, maybe one e2e selector. |
| **COSTLY** | a new element, new data, a new interaction, a new state or a new hub field. Spec-first (version bump), plan, code, tests. Each COSTLY idea says roughly what it takes. |

**IDs:** `PASS-…` (Pass), `MGR-…` (manager phone). An ID names a visible element, not a component; the real component and class are in the same row. Paths are from the repo root.

## The data behind the screenshots ("Seed rush (UX audit)")

`tools/qa/seed-rush.sh` (Kit tab button **Seed rush (UX audit)** = `qa-local/qa.sh seed-rush`: reset + seed) creates, through the hub's own commands (`qa-local/src/seed-rush.ts`), on the desk kit at real time:

| Where | What |
|---|---|
| Pass: 9 cards | Token 5 Ready, not collected (turns **late** / amber 60 s after the seed: `ready_window_ms` 60 000) · Token 6 paid, cooking · Token 7 **pay later** (unpaid, token slip printed) · Token 8 **counter only** · Token 9 one line **refunded** (Malai Boti; return approved, refunded in cash) · T6 **15-line family round** (Handi, Tandoor, BBQ, Karahi, Sides, Drinks, Desserts) · T3 **Ready** · T1 **handed over** to Bilal, not served yet (the card still shows) · T2 cooking with a comp waiting |
| Requests waiting (3) | comp (T2 Chicken Tikka, Owais), discount (T7, Rs 200, Sana), cash drop (Rs 2,000, bag B-7, Sana) |
| To verify (4) | Easypaisa ×2, JazzCash, Raast, on tokens handed to the customer (off the Pass) |
| Money | petty cash Rs 350 (Supplies, Sana) and the Token 9 return; T7 bill asked |

**Two kits (owner 2026-12-14).** The audit runs ONLY on **kit B** (`qa-local/qa.sh --kit b …`): its own cloud, hub, data, Postgres databases (`pos_qa_b*`) and ports (every kit A port + 100), its own fake printers (:9401 / :9402) and Kit tab (`localhost:3499`). Kit A (`localhost:3399`, the Chrome tester's) is never touched by the audit. On kit B the screenshots use its **audit devices and people** (Pass (audit) :3421 Tahir, Phone (audit) :3422 Rehan, KDS (audit) :3423, Tablet (audit) :3424 Junaid, Desk (audit) :3425 Rehan), so the shots say **Tahir** / **Rehan** where the tester's screens say Kashif / Imran; the cards and requests are the same seed.

**Gallery:** kit B's Kit tab → `http://localhost:3499/kit/ux-audit` (filter by screen, size, language, state). This document is served at `http://localhost:3499/kit/ux-contract`.

## Part A · Pass · PASS screen: UI contract for the redesign (code as of `lane-05/qa-local-setup`, 03b v1.0.43)

Scope: `/staff/#/pass` on a device with a point, landscape tablet 1280 × 800 and the 1920 × 1080 kiosk (portrait 800 × 1280 noted where it differs).
Paths are relative to `/home/arslan/pos/`. `PS` = `apps/client/src/features/pass/PassScreen.tsx`, `PC` = `…/pass/cards/PassCard.tsx`, `LR` = `…/pass/cards/LineRow.tsx`, `SA` = `…/pass/actions/ScreenlessActions.tsx`, `FG` = `apps/client/src/features/kds/fixed-grid.ts`, `TR` = `…/kds/actions/tap-rule.ts`, `K3A` = `packages/ui-kit/components/kds-03-additions.css`, `P03` = `packages/ui-kit/components/pulse-03.css`, `SPEC` = `docs/specs/03b_KDS_Pass_Spec_v1.0.43.md`.
Strings are quoted as `key` → EN / UR. "(EN)" in the UR column means `ur.ts` has no entry, so Urdu shows the English text.

---

### 0. How the screen is mounted

| Step | Where | What |
|---|---|---|
| Route `#/pass` | `apps/client/src/features/staff/shell/routes.tsx:191` | `{ name: 'pass', focus }` (`?focus=order:<id>` allowed) |
| Route → screen | `apps/client/src/features/staff/shell/slots.tsx:73-74` | `case 'pass': return <PassScreen />` |
| Page root | `apps/client/src/features/staff/StaffApp.tsx:1859` | `<div class="pu v-brand staff" lang dir>`: TopBar, ShellBanners, `.staff__warn` rows, `{page}` (= `<main class="pass">`), `Banners` (`.abns`), sheets, `ToastView` |
| Top-bar slot | `StaffApp.tsx:1884` (`extra={barValue}`), `apps/client/src/features/staff/tables/TopBar.tsx:195` | `.top-extra` holds the Pass filter tabs; `TopBar.tsx:181` drops a single screen tab when `extra` is set |
| Landing | `StaffApp.tsx:1267-1276` | a device whose catch-up has a `point_view` lands on `/pass` (only for a person with `run-pass`) |
| Alert stack | `StaffApp.tsx:1856` | `<Banners variant={portrait ? 'wide' : 'side'} single={device.type==='tablet'} requests={requestRows}>`. On a tablet: 1 card at a time + "{n} more new" bar |
| Portrait test | `apps/client/src/features/staff/shell/layout.ts:5` | `PORTRAIT_QUERY = '(orientation: portrait) and (min-width: 761px)'`, given to the screen as `shell.portrait` |
| CSS load order (staff) | `apps/client/src/app/ui-kit-staff.ts` | tokens → pulse-staff → pulse-02 → **pulse-03** (byte copy of the hand-off) → **kds-03-additions** (all Pass layout fixes) → pulse-04* → staff-02-additions → (later, from `features/staff/qa5-sizes.ts`) staff-05-qa5-sizes, staff-05-qa6-phone, staff-qa25t-tablet |

Note on the CSS layers asked about: there is **no** `staff-qa2x` / `*-qa19…qa25` CSS file for the Pass. Every QA19–QA25 Pass rule lives in `K3A`, in dated blocks (`⚠️ 03b v1.0.34 KQ19-9` … `⚠️ 03b v1.0.43 KQ25-8`). `staff-qa25t-tablet.css` is the waiter tablet's layer; the only rule that reaches the Pass is `.pu.staff .dlg { overflow: auto }` (line 12), which touches the Pass's dialogs. `pulse-02.css:379` also defines a `.pdock` (`display: grid; 1fr 1fr 1.3fr`) for another screen; `K3A:350` overrides it on the Pass (same class name, a trap for a redesign).

---

### 1. Component tree (as it renders today)

```
StaffApp (.pu.staff)                                         features/staff/StaffApp.tsx:1859
├─ TopBar (.top)                                             features/staff/tables/TopBar.tsx
│   └─ .top-extra  ← Pass filter tabs, set by PassScreen via shell.bar.set(...)  PS:347-361
│       └─ nav.seg.pfilter.pfilter--bar  [button×4 data-filter, BagIcon on Takeaway, .n count]
├─ .staff__warn rows (session replaced, native notices, update…)  StaffApp.tsx:1947-2001 → placed by the Pass banner strip
├─ main.pass  (pass--undo while a customer hand-over Undo runs)   PS:482
│   ├─ StationStrip  .pstrip(.pstrip--wrap portrait)          cards/StationStrip.tsx:110-129  (only if stripOn, PS:485-487)
│   │   └─ Tile .pst [.dark.off | .off]  name · state word · Lane Off / Lane On buttons   StationStrip.tsx:22-108
│   ├─ div.seg.pfilter (fallback filter, only when no top bar slot)  PS:489-498
│   ├─ div.pscroll  (the card area; the grid's height source)  PS:499
│   │   ├─ EMPTY: div.empty.empty--pass  Ring(96) + icon, <b>title</b>, <span>sub</span>   PS:500-514
│   │   ├─ GRID: div.pcards.pcards--fixed (+ .pcards--1 portrait), ref=useFixedGrid   PS:516
│   │   │   ├─ div.pc.pc--gap[data-gap]  (a slot whose card left; hidden, untouchable)   PS:520
│   │   │   └─ PassCard → article.pc[.ready|.hold|.sent][.pc--next][.pc--late][data-order][data-orders]   PC:169
│   │   │       ├─ .pc__h  header                                   PC:170-229
│   │   │       │   ├─ .pc__id
│   │   │       │   │   ├─ Ident .pc__n  (token / table label / parking plate .plt + car type)   PC:84-103
│   │   │       │   │   ├─ .pc__ph  phone glyph (pickup order)       PC:173-180
│   │   │       │   │   └─ .pc__t  b.pc__next "Pack next" | "Waiting at counter" · b.pc__clr · b.pc__paid · .pc__ms (Ready by / Ready ~ / struck promise / Pickup / placed / "· no screen")   PC:182-219
│   │   │       │   └─ span.rd  readiness pill (All done / Ready / HOLD AT PASS / Cooking)   PC:221-228
│   │   │       ├─ .pc__on  order note                              PC:230-240
│   │   │       ├─ .pc__ls  lines area (scrolls inside the card)    PC:241-272
│   │   │       │   ├─ .pc__g  station heading (only 2+ stations)   PC:248-252
│   │   │       │   ├─ LineRow  div.pl[.ho][.pl--acts][data-id]     LR:53-117
│   │   │       │   │   ├─ .pl__t  "2 × Naan"
│   │   │       │   │   ├─ .pl__acts > ScreenlessActions .pl__ia [Start|gap] [Done] / [Undo m:ss]   SA:296-322
│   │   │       │   │   ├─ .row  chips: ptag--warn (not printed) · .stg stage · ptag (printed…) · .kround round · .kmk--prio · .kround[data-of]
│   │   │       │   │   └─ .pl__o  options · “note”; .pl__o > .kround[data-moved] "Moved from …"
│   │   │       │   └─ .pc__g "From the counter" + div.pl.pl--counter rows (pickup card station-less lines)   PC:259-271
│   │   │       ├─ .pc__slot[data-slot]  reserved status strip       PC:276-279
│   │   │       │   ├─ .pc__duerow > span.pc__due + AskChip button.pc__askb[data-ask]   PS:734-742, actions/AskSheet.tsx:76-92
│   │   │       │   ├─ .pc__rdy  Ready band: ✓ text · .t count-up · Undo m:ss button   PS:702-720
│   │   │       │   ├─ .pc__msg.pc__act.c-{tone}  card message      PS:721-726
│   │   │       │   └─ .pc__msg.c-warn.pc__late  "Ready n min ago — not collected"   PS:727-731
│   │   │       └─ .pc__f[.pc__f--1|.pc__f--none]  footer, always drawn   PC:281-293
│   │   │           ├─ button.btn.btn--ready  Ready to serve / Bag ready / "n of m ready"   PS:547-557
│   │   │           ├─ button.btn.btn--part.btn--quiet[data-part-handover]  "Hand over n of m · X missing"   PS:590-594
│   │   │           ├─ button.btn.btn--customer  Handed to customer (+ small.pc__why)   PS:602-614
│   │   │           ├─ button.btn.btn--hand  (main) | .btn--icon.pc__ib2 (dine-in icon) | .pc__ib2--sm.btn--quiet (counter icon)   PS:619, 638-647
│   │   │           └─ button.btn.rp  Reprint (03c slot action)      PC:283-292
│   │   └─ TakeoverSection section.tko | section.tko.tko--gone (kept empty place)   PS:750-771, takeover/TakeoverSection.tsx:135-204
│   │       ├─ .tko__h  icon · "<Station> screen offline" / sub · LaneControl · GiveMeMore
│   │       └─ .tko__b  div.kcards.kcards--fixed (KDS LineRow compact, RowActions, Reprint) + NextColumn
│   ├─ div.pbanners[data-banner-strip][hidden]  banner strip, sized by banner-strip.ts   PS:825
│   └─ div.pdock[data-dock]  bottom dock (52 px)                PS:826-845
│       ├─ .pdock__items  Offline .warnbar | PointArchived .msg.c-danger | ReadOnly .ro | RefundedNotes .kbn.rfn | .tk-toast.pass-undo
│       └─ button.btn.pdock__tidy[data-tidy]  Tidy / Tidy · n
├─ Overlays (portal into .pu through CardLayer, kds/card-layer.tsx:14)
│   ├─ PassConfirm .dlg.pass-confirm  (unprinted hand-over PS:773-786; part hand-over PS:788-800; line asks in SA)
│   ├─ NotStartedAsk (PassConfirm)   kds/actions/NotStartedAsk.tsx
│   ├─ CardAsk button.pl__ask.btn--confirm  "Done already? Tap again" over the Done box   SA:290-294
│   ├─ ReadySheet .scrim > .dlg.dlg--w "What is ready?"   PS:802-820 (unreachable today, see §5)
│   ├─ HandOverSheet .scrim > .dlg.dlg--w "Who is taking it?"   PS:846-859
│   └─ AskSheet .scrim > .dlg.dlg--w.pass-ask "Ask a manager"   PS:860-869
├─ Banners .abns (alert stack, incl. the request stack card)  features/alerts/Banner.tsx:394
└─ ToastView .toast
States replacing main.pass content: Loading (3 skeleton cards) states/Offline.tsx:16; PointRetired states/PointRetired.tsx:9 (PS:381)
```

---

### 2. Element inventory

Size column: `K3A:n` / `P03:n` = the rule that gives the size; later rules win. "48 dp" = the staff floor (`staff-qa25t-tablet.css` header: 1 CSS px = 1 dp).

#### 2.1 Top bar and filters

| ID | Shows | Data source | States / exact text (EN / UR) | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| PASS-TOP-FILTER | 4 tabs All · Dine-in · Takeaway · Parking, bag icon on Takeaway, red count badge `.n` on non-All tabs with n > 0 | `PASS_FILTERS` (`order-filter.ts:11`); counts `typeCounts(bagsOf(all orders))` PS:343-345 (bags, not orders); selection `readPassFilter()` from localStorage `pos.pass.filter` (`order-filter.ts:18-27`) | `pass.filter.all` All / سب; `pass.filter.dine_in` Dine-in / میز پر; `pass.filter.takeaway` Takeaway / ٹیک اوے; `pass.filter.parking` Parking / پارکنگ; nav `aria-label` `pass.filter.label` Show orders / آرڈر دکھائیں; `aria-pressed` on the chosen one | `setFilter(f)` PS:191-194: writes localStorage, re-lays out the grid at once (scope change, FG:307) | button min-height 52, padding 0 12, gap 6 (`K3A:96`, `K3A:231`); icon 20 (`K3A:97`); `.n` danger bg (`K3A:98`); base `.seg` button 56 (pulse-staff.css:75) overridden | SPEC v1.0.17 §8 (one row in top bar), KQ25-1 (kept with map); e2e `03b-qa25-pass.spec.ts:110` (Dine-in stays pressed after reload); unit `takeaway-filter.test.tsx:202`, `:242` |
| PASS-TOP-FILTER-FALLBACK | Same tabs inside `main.pass` (no icon) | as above | as above | as above | `.seg` defaults | only when `shell.bar === undefined` (PS:489); no test found that pins the visuals |
| PASS-STRIP | One tile per station of the point | `view.stations` (`point_view.stations`, contracts.ts `PointStation`) | shown only when a station is dark or has `lane_count > 1` (`stripOn`, PS:392), and that value is **settled**: it changes only on Tidy | — | `.pass .pstrip .pst` min-height 36, radius 12, name 14 px, word 12 px, buttons 44 (`K3A:180-184`); portrait wraps `.pstrip--wrap` (`K3A:47`) | SPEC v1.0.17 §8, KQ23-15 (6); unit `fixed-grid.test.tsx:145` (settled value) |
| PASS-STRIP-TILE-DARK | `.pst.dark.off`: name + "Screen offline" | `station.dark` | `pass.screen_offline` Screen offline / اسکرین بند | — | as PASS-STRIP; danger bg (`P03:136`) | SPEC §3.6; unit `takeover/takeover.test.tsx:134` |
| PASS-STRIP-TILE-NOSCREEN | `.pst.off`: name + monitor-off icon + "No screen" | `station.screenless` | `pass.no_screen` No screen / اسکرین نہیں | — | as above | SPEC §3.4 (Q-45) |
| PASS-STRIP-TILE-LANES | name, lanes word, Lane Off, Lane On, error line | `station.lanes` (own result after a tap, `StationStrip.tsx:53`); `laneTargets` | `pass.lanes` "{on} of {count} lanes" / "{on} میں سے {count} لین"; `kds.lanes_custom` Custom capacity (EN); `kds.lane_off` Lane Off (EN); `kds.lane_on` Lane On (EN); error `kds.lanes_failed` Can't change lanes now (EN) | `SetLaneState` (`StationStrip.tsx:62-72`); Lane Off hidden at the minimum, Lane On disabled when all on; no buttons without `run-pass`; disabled offline/busy | buttons min-height 44 (`K3A:184`) | SPEC §3.7, Q-44 |

#### 2.2 Grid, slots, empty and loading states

| ID | Shows | Data source | States / text | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| PASS-AREA | `.pscroll`: the scrolling card area (cards, then takeover sections) | — | — | vertical scroll | flex 1, `overflow-y: auto`, gap 12 (`K3A:103`); `scrollbar-gutter: stable` (`K3A:423`) | KQ25-2 (`css-qa25.test.ts:25`) |
| PASS-GRID | `.pcards.pcards--fixed` | `slots.arrange(shown keys, …, scope)` PS:391 from `useStableSlots(passGridId(point_id))` PS:369-370 | — | — | **3 columns landscape** (`--pcols` default 3, `P03:140`) at 1280 **and** 1920 (no width rule); **1 column portrait** (`.pcards--1`, `K3A:39`); `grid-auto-rows: var(--card-h)`, gap `--card-gap` 12 (`K3A:295`); `--card-h` = `fixedCardHeight(area, PASS_GRID)` = `max(260, ⌊(area − (rows−1)·12)/rows⌋)` (FG:39-42), rows 2 landscape / 3 portrait (FG:27-30); area = `.pscroll` inner height + banner-strip room (PS:378); written as `data-card-h` | — | KQ23-15 (1), KQ24-10, KQ25-4; unit `fixed-grid.test.tsx:13` (632 px area → 310 px, 6 fit at 1280 × 800), `:23` (floor), `:296` (height-only resize keeps), `:309` (strip excluded); e2e `03b-qa23-taps.spec.ts:134-137` (6 cards fully visible, heights = the function), `03b-qa24-taps.spec.ts:203-214`, `03b-qa25-pass.spec.ts:170`; class names `PassCard.test.tsx:218`, `:229`; e2e `03b-pass.spec.ts:22` (`pcards--1` only in portrait) |
| PASS-GRID-GAP | `div.pc.pc--gap[data-gap]` in a slot whose card left | `slot.gap` | invisible | none (`pointer-events: none`) | same cell size; `visibility: hidden` (`K3A:262`, `K3A:344`) | KQ23-15 (3), KQ24-9; e2e `03b-qa22-pass.spec.ts:111`, `:132`, `03b-qa19-pass.spec.ts:169-183`, `03b-qa25-pass.spec.ts:92` |
| PASS-EMPTY | `.empty.empty--pass`: 96 px ring (ok tone, 100 %), bell-like icon, title, sub | `shown.length === 0` (PS:500) | `pass.empty` No orders at the Pass (EN); filter on: `pass.empty.dine_in` No dine-in orders at the Pass / پاس پر میز کا کوئی آرڈر نہیں; `pass.empty.takeaway` … / پاس پر ٹیک اوے کا کوئی آرڈر نہیں; `pass.empty.parking` … / پاس پر پارکنگ کا کوئی آرڈر نہیں; sub `pass.empty_sub` Orders show here when their first line fires. (EN) | — | flex 1; ring 96 (`K3A:49-51`) | unit `PassCard.test.tsx:252`, `takeaway-filter.test.tsx:242` |
| PASS-LOADING | 3 skeleton cards `.pc.pc--sk` (id bar, 2 lines, button bar) | `view === null && !retired` (PS:381) | no text | — | `.sk--pbtn` 72 px (`K3A:41-45`) | unit `states/states.test.tsx:162` |
| PASS-RETIRED | full-screen `.empty.empty--pass[data-retired]`, danger ring, warning icon | `snap.retired` (D7 `point_view_refresh { view: null }`) | `pass.point_retired` This point was retired — ask a manager to set this tablet to another point / یہ پوائنٹ ختم کر دیا گیا — مینیجر سے کہیں کہ یہ ٹیبلٹ کسی اور پوائنٹ پر لگائیں | — | as PASS-EMPTY | SPEC §3.10, §6.16; unit `d7-refresh.test.tsx:140` |

#### 2.3 Card header

| ID | Shows | Data source | States / text | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| PASS-CARD | `article.pc` | one **bag** (`bagsOf`, `bags.ts:57`): takeaway token = root + additions (`bagKey`, `bags.ts:23`); else one order | classes: `.ready` (green ring), `.hold` (amber ring), `.sent` (pale green ring) (`P03:142-144`), `.pc--next`, `.pc--late` (amber fill, `K3A:81`) from `bagState` (`bags.ts:75`) | none on the card itself; glows (`pos-glow`) on an alert Open (`pass-place.ts`) | height = `--card-h` (no own height), radius 20, `overflow: hidden` (`K3A:296`); `data-order` = root id, `data-orders` = all ids (tests and deep links rely on these) | SPEC §3.4 ("Pass bag = token"); unit `bag-screen.test.tsx:121`; e2e selectors `article.pc[data-order=…]` throughout |
| PASS-CARD-HEADER | `.pc__h` row | — | — | — | **fixed 56 px**, `overflow: hidden` (`K3A:297`); `.pc__t` max 44 px (`K3A:298`); times row no wrap (`K3A:299`) | KQ23-15 (2) |
| PASS-CARD-IDENT | `.pc__n` big token/table chip | `order.identifier`: token → `tokenLabel` "Token 7" + day `small`; table → label; parking → plate `.plt` + car type | `send.token` Token / ٹوکن; car `kds.car.sedan` Sedan / سیڈان, `kds.car.mini` Mini (EN), `kds.car.large` Large (EN); always LTR | — | 28 px, min-width 64, accent fill (`K3A:188`); plate: no fill (`K3A:118`) | unit `PassCard.test.tsx:77`, `:134` (T4 → T9 live) |
| PASS-CARD-PHONE | `.pc__ph` phone glyph | `order.pickup_at_ms != null` | title/label `pass.phone_order` Phone order / فون آرڈر | — | 34 × 34 (`K3A:189`; base `K3A:119`) | SPEC v1.0.17 §8 |
| PASS-CARD-TITLE | `b.pc__next` | `next` = Takeaway filter && first card && state ≠ sent (PS:684); else state `sent` && readyBy | `pass.pack_next` Pack next / اگلا پیک کریں; `pass.waiting_counter` Waiting at counter / کاؤنٹر پر انتظار | — | 16 px, one line, ellipsis (`K3A:191`) | unit `takeaway-filter.test.tsx:202` |
| PASS-CARD-CLEARED | `b.pc__clr[data-cleared]` | `identifier.kind==='table' && cleared` | `pass.table_cleared` "· table cleared: pack or hand over" / "· میز صاف: پیک کریں یا حوالے کریں" | — | warn ink, may wrap (`K3A:124`) | KQ12-1; unit `PassCard.test.tsx:111` |
| PASS-CARD-PAID | `b.pc__paid` | `order.paid` or any line `paid` (bag: every order, `bags.ts:49`) | `pass.paid` PAID (EN) | — | as title | KQ1-3, KQ16-2; unit `PassCard.test.tsx:245` |
| PASS-CARD-TIMES | `.pc__ms`: ready-by, struck promise, pickup, placed, "· no screen" joined by "·" | `readyBy` = counter time (`times`, boosted "planned") or promise (Takeaway filter only) PS:668-674; `pickup_at_ms`; `placed_at`; one-station screenless | `pass.ready_by` "Ready by {time}" / "تیار ہوگا {time}"; `q.ready_planned` "Ready ~{t}" / "تقریباً {t} تک تیار" + `<s>` struck promise; `pass.pickup_label` "Pickup {time}" / "لینا ہے {time}"; `pass.placed` "placed {time}" / "آرڈر {time}"; `pass.group_no_screen` "{station} · no screen" / "{station} · اسکرین نہیں"; times 12-hour (`timeText`) | — | 13 px, last item 11 px (`K3A:192-195`), no wrap (`K3A:299`) | unit `takeaway-filter.test.tsx:145`, `:161`; e2e `02b-tk-pass.spec.ts:48-49`, `03b-pass.spec.ts:25` |
| PASS-CARD-PILL | `span.rd` readiness pill with icon | `state` (bagState / readiness) → PILL (PC:26-46) | `ready` (all done, not marked): `pass.all_done` All done / سب تیار (outlined); `sent`: `pass.ready` Ready / تیار (solid); `hold`: `pass.hold` HOLD AT PASS / پاس پر روکیں; `cooking`: `pass.cooking` Cooking / پک رہا ہے; `none` (all handed over): no pill | — | 30 px, 13 px (`K3A:196`); Urdu height auto (`P03:247`) | SPEC v1.0.19 §8 (one primary per state); unit `bag-screen.test.tsx:257`, `:380` |
| PASS-CARD-NOTE | `.pc__on` note icon + first line's `order_note` | `order.lines.find(order_note)` | free text | — | one line, ellipsis (`K3A:300-301`); not a fixed height (takes from the lines area) | unit `PassCard.test.tsx:77` |

#### 2.4 Card lines

| ID | Shows | Data source | States / text | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| PASS-CARD-LINES | `.pc__ls` lines area, every line (no fold) | `order.lines` grouped by station in the point's station order (PC:127-135), split parts grouped (`groupLines`, `cards/parts.ts:21`) | foot/top fade when more lines than fit (`K3A:305-310`) | scroll inside the card; an alert Open scrolls it to the line and flashes `pl--hit` (`pass-place.ts:48`) | takes the rest of the card height (`flex: 1 1 0`, `K3A:302`); no bottom padding (`K3A:429`); gutter stable | KQ24-1, KQ25-8; unit `PassCard.test.tsx:197`, `:400`, `pass-answer-qa19.test.tsx:144`; e2e `03b-qa24-taps.spec.ts:174-175` (9 lines, no `.pc__more`) |
| PASS-CARD-GROUP | `.pc__g` station heading | only when the card has 2+ stations | station name, or `pass.group_no_screen` "{station} · no screen" | — | **20 px** (Urdu 28 px) whole pixels (`K3A:430-431`) | KQ25-8 (`css-qa25.test.ts:30`) |
| PASS-LINE | `div.pl[data-id]` | `PassRow.line` | name `.pl__t` "2 × Naan" (`qtyText`) | — | **two fixed rows 20 + 24 px, min 46 px**; Urdu 26 + 28, min 56 (`K3A:326`, `:335`); name one line, ellipsis (`K3A:328`) | KQ24-8, KQ2-4; unit `PassCard.test.tsx:125` |
| PASS-LINE-ACTIONS | `.pl__acts` box: Start + Done (waiting), empty slot + Done (cooking), Undo m:ss (after own Done, 30 s), empty box otherwise | `lineActions` only with `canRun` (PS:694-699); `ScreenlessActions` state | icons only; sr text `kds.start` Start (EN), `kds.done` Done (EN); Undo shows "m:ss", title `kds.undo` "Undo {time}" (EN); Undo **disabled 2.5 s** after it appears (`.btn--guard`) | Start → `StartItem`; Done → `DoneItem` (asks first, see overlays); Undo → `UndoDone` | box **92 × 44** (`K3A:327`, `:329`); buttons **44 × 44** (`K3A:208`), < 48 dp floor; Undo spans the box (`K3A:339`); empty Start slot kept (`K3A:283`, SA:309) | KQ21-15, KQ23-15 (2), KQ24-7; unit `screenless.test.tsx:305`, `:398`; e2e `03b-qa21-pass.spec.ts:88-117` (Undo where Done was ±1 px), `03b-qa19-pass.spec.ts:83-105` (double tap never undoes) |
| PASS-LINE-CHIPS | `.row` one non-wrapping chip row, in this order: warning print tag, stage chip, other print tags, round, priority, "n of m done" | `lineTags(line)` (03c, `features/print/register.ts:79-92`), `stageOf` (LR:35), `rounds` (`passRounds`), `line.priority`, `PassRow.of` | stage: `pass.stage.waiting` waiting / انتظار (mute), `pass.stage.cooking` cooking / پک رہا ہے (warn), `pass.stage.done` done / تیار (ok), `pass.stage.handed_over` handed over / حوالے (info); print: `stage.not_printed` "Not printed · {printer}" / "پرنٹ نہیں ہوا · {printer}" (`.ptag--warn`), `print.tag.printed` Printed / پرنٹ ہوا, `print.tag.prints_later` Prints when started / شروع ہونے پر پرنٹ ہوگا, `print.tag.not_printed_done` Not printed / پرنٹ نہیں ہوا, `print.tag.no_ticket` No ticket · done on screen / پرچی نہیں · اسکرین پر مکمل; round `kds.round.this` this round / یہ باری, `kds.round.next` next round / اگلی باری, `kds.round.n` round {n} / باری {n}; priority `kds.priority` "Priority · {n} min late" / "ترجیح · {n} منٹ دیر" (`kds.priority_short` Priority / ترجیح); `pass.of_done` "{done} of {all} done" (EN) | — | row 24 px, chips 22 px, 11 px, never shrink, cut at row end (`K3A:330-334`); stage chip min-width 86 (`K3A:281`) | KQ24-8, KQ21-15; e2e `03b-qa24-taps.spec.ts` (printer down: tag whole, no overlap); unit `rounds-priority.test.tsx:65-114` |
| PASS-LINE-HANDED | `.pl.ho` muted name, stage "handed over", empty action box | `line.handed_over` | as stage | — | same 46 px | unit `PassCard.test.tsx:77` |
| PASS-LINE-OPTIONS | `.pl__o` options · “note” (`<bdi>`) | `line.options`, `line.kitchen_note` | free text | — | **not in the 2-row grid template** (`K3A:326` defines only areas t / r): extra rows; 13 px | KQ2-6; unit `PassCard.test.tsx:125` |
| PASS-LINE-MOVED | `.pl__o > .kround[data-moved]` | `line.moved_from` | `pass.moved_from` "Moved from {point}" / "{point} سے منتقل" | — | own row under the item | SPEC §3.10 R3-M-1; unit `d7-refresh.test.tsx:100`, `:114` |
| PASS-LINE-COUNTER | `.pc__g` "From the counter" + `div.pl.pl--counter` rows (qty × name, no chips, no actions) | pickup card's `no_station_lines` | `cart.from_counter` From the counter / کاؤنٹر سے | — | same `.pc .pl` rules | SPEC §3.4 R3-M-5; unit `customer.test.tsx:129` |
| PASS-LINE-LATE | no per-line "late" state exists. Lateness on a line = the priority chip `kds.priority`; on a card = PASS-CARD-NOTCOLLECTED | — | — | — | — | — |
| PASS-LINE-REFUNDED | no per-line "refunded" state exists: refunded lines leave the card; the notice is PASS-DOCK-REFUNDED | — | — | — | — | KQ23-5 |

#### 2.5 Card status strip (`.pc__slot`)

`.pc__slot` is **fixed 44 px**, scrolls if several items show, padding 2 × 8, items min 40 px (`K3A:312-313`); gutter stable. It never adds card height (PC:273-279).

| ID | Shows | Data source | States / text | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| PASS-SLOT-DUE | `.pc__due` red pill | merged eligibility of the bag's orders (`eligibilityOf`, open-orders read, PS:563-572); `dueText` PS:135-140 | `pass.due_amount` "Due {amount} — customer pays at counter" / "باقی {amount} — گاہک کاؤنٹر پر ادا کرے گا"; approved: `pass.due_approved_by` "Due {amount} · approved by {name}" / "باقی {amount} · {name} نے منظوری دی"; `pass.due_approved` "Due {amount} · approved" / "باقی {amount} · منظور شدہ" | — | 12 px, one line, ellipsis (`K3A:223`) | SPEC §3.4 R3-B-2, KQ19-19; unit `customer.test.tsx:164`, `due-approved-qa19.test.tsx:22`, `bag-screen.test.tsx:176-234`; e2e `02b-tk-pass.spec.ts:57-58` |
| PASS-SLOT-ASK | `button.pc__askb[data-ask]` shield/clock icon + word | `unpaidBills(...)` per bill (PS:566), request states (`unpaidRequestsOf`) | `pass.ask_manager` Ask a manager / مینیجر سے پوچھیں; then `pass.waiting_manager` Waiting for a manager… / مینیجر کا انتظار…; `pass.manager_rejected` Manager said no / مینیجر نے منع کر دیا; other person's request: `unpaid.already_waiting` (text via `statusOf`) | one bill askable → sends `RequestUnpaidHandover` at once; else opens PASS-SHEET-ASK (`AskSheet.tsx:76-92`); disabled while busy or offline | min-height 44, 12 px (`K3A:200`, `:224`) | SPEC §3.4 R3-B-2; unit `customer.test.tsx:299-335`, `bag-screen.test.tsx:188`, `:206`; e2e `02b-tk-pass.spec.ts:59` |
| PASS-SLOT-READYBAND | `.pc__rdy` ✓ text, count-up `.t`, Undo button | `openReady` per order (`readiness.ts:45`), latest Ready → `readyBand` (`actions/ready.ts:138-145`); names from `pass.names` | `pass.ready_at` "Ready · {time} · {name}" / "تیار · {time} · {name}" (name dropped if unknown); part: `pass.part_ready` "{n} of {all} ready" / "{all} میں سے {n} تیار" replaces "Ready"; count-up m:ss; Undo `pass.undo_ready` "Undo {time}" / "واپس {time}" for 30 s (`UNDO_DONE_MS`, `packages/domain/src/kds.ts:3`), hidden after any hand-over of that order | Undo → `UndoReadyToServe` per order (PS:711); refusal `pass.undo_closed` Too late to undo (EN) as toast | band one line, ellipsis; Undo 40 px high (`K3A:316-318`) | KQ15-2, KQ24-15; unit `band-qa24.test.tsx:57`, `actions/handover.test.tsx:318`; e2e `03b-pass.spec.ts:52`, `t1-pass.spec.ts:72` |
| PASS-SLOT-MSG | `.pc__msg.pc__act.c-{danger,warn,info,mute}` | card messages (`msgs`, kept with `bagLinesState`, cleared when the lines change, PS:664-667) or own hand-over line `handedLine` (`actions/handover.ts:59`) | refusals: `answer.error.offline` "No connection to the hub — try again." / "ہب سے رابطہ نہیں — دوبارہ کوشش کریں۔"; `pass.gone` (EN); `pass.nothing_done` (EN); `pass.nothing_left` (EN); `pass.not_due` Not due yet (EN); `pass.read_only` (EN); `pass.undo_closed` (EN); `pass.offline_counter` "Offline — hand over at the counter" / "آف لائن — کاؤنٹر پر حوالے کریں"; customer refusals `pass.take_payment_first` Take payment first / پہلے پیسے لیں, `pass.waiting_bill` Waiting for the bill / بل کا انتظار, `pass.other_items_not_ready` / "اس آرڈر کی باقی چیزیں ابھی تیار نہیں", `pass.pickup_at` "Pickup at {time} — use 'Customer is here' at the counter" / "{time} پر لینا ہے — …", `pass.outside_scope` / "یہ آرڈر آپ کا نہیں — کاؤنٹر پر حوالے کریں"; hand-over lines `pass.handed_left` "{n} handed to {name} · {k} left — tap Hand over again" (EN), `pass.handed_waiting` "Handed to {name} · waiting for Served" (EN) | — | one line, ellipsis (`K3A:314-315`) | KQ18-5; unit `screenless.test.tsx:281`, `actions/handover.test.tsx:168`, `:201`, `:294` |
| PASS-CARD-NOTCOLLECTED | `.pc__msg.c-warn.pc__late` + card `.pc--late` | `bagLate` (`bags.ts:87`) from `bag_ready_since` + `bag_ready_window_ms`, hub now | `pass.not_collected` "Ready {n} min ago — not collected" / "{n} منٹ سے تیار — کوئی نہیں آیا" | — | in the slot; card amber (`K3A:81-88`) | SPEC §3.4 R3-M-9, KQ21-21; unit `late.test.tsx:65`; e2e `t1-pass.spec.ts:81`, `02b-tk-pass.spec.ts:119-120` |

#### 2.6 Card footer (`.pc__f`)

Footer is **always drawn** (also empty, `pc__f--none`), **fixed 64 px**, buttons **52 px** high (`K3A:320-321`); flex row, primary `flex: 1 1 auto`, icon buttons 56 wide (`K3A:213-215`), counter Hand-over icon 48 × 48 (`K3A:235`). One primary per state (SPEC v1.0.19 §8). Every button `disabled` when `!up`.

| ID | Shows | Data source / when | States / text | Tap | Pinned by |
|---|---|---|---|---|---|
| PASS-FOOT-READY | `.btn.btn--ready` ✓ (dine-in) or bag icon (counter) | `bagging` (PS:537): `canRun && bagPickupOk && pending lines && state≠none && !(counter && sent)` | all done: `pass.mark_ready` Ready to serve / پیش کرنے کو تیار, counter `pass.bag_ready` Bag ready / بیگ تیار; not all done: `pass.part_ready` "{n} of {all} ready" and **disabled**; `.busy` while in flight | `tapReady` (PS:475-478): only when every pending line done → `MarkReadyToServe` per order, no ids | KQ16-1, KQ2-2; unit `ready-sheet.test.tsx:98`, `:109`, `:121`, `:127`, `bag-screen.test.tsx:303`, `:380`; e2e `03b-qa21-pass.spec.ts:123-147` |
| PASS-FOOT-PART | `.btn--part.btn--quiet[data-part-handover]` | counter card, customer button applicable, not all done, ≥ 1 done (PS:584) | `pass.part_handover` "Hand over {n} of {all} · {missing} missing" / "{all} میں سے {n} حوالے کریں · {missing} باقی" (missing = "2 × Halwa Puri") | opens PASS-CONFIRM-PART | KQ16-1, KQ17-4; unit `bag-screen.test.tsx:303`, `:344`, `:358` |
| PASS-FOOT-CUSTOMER | `.btn--customer` bag-tick icon, word, `small.pc__why` reason | counter card, `canCustomer` (run-pass + mark-served), `!bagging`, state `sent` or `ready` (PS:601); `customerButton` (`actions/customer.ts:352-358`) | `pass.handed_to_customer` Handed to customer / گاہک کو دے دیا; greyed reasons `pass.offline_counter`, `pass.take_payment_first`, `pass.waiting_bill` (texts above) | `tapCustomer` (PS:450-470): unprinted guard → fresh checks → Undo bar 5 s → queued `MarkServed` | SPEC §3.4 R3-B-2, R3-M-10; unit `customer.test.tsx:151-250`, `bag-screen.test.tsx:142`, `:257`, `:279`; e2e `02b-tk-pass.spec.ts:50`, `:56` |
| PASS-FOOT-HANDOVER | `.btn--hand`: main (dine-in, nothing to bag: icon + word), dine-in icon `.pc__ib2`, counter small quiet icon `.pc__ib2--sm` | `toHand` = canRun && a done, not handed line (PS:598); `handMain` (PS:616) | `pass.hand_over` Hand over / حوالے کریں (word or sr-only + title); **disabled 0.8 s** after it takes Ready's place (`.btn--guard` not set here, plain disabled); counter: disabled until bag sent or every line done (PS:632) | opens PASS-SHEET-HANDOVER (PS:633-636) | KQ21-F1, KQ25-6; unit `handover-guard-qa21.test.tsx:70`, `:119`, `:130`, `takeaway-filter.test.tsx:179`; e2e `03b-qa23-taps.spec.ts:189` |
| PASS-FOOT-REPRINT | `.btn.rp` printer icon + 03c label | `passCardActions` per order of the bag (03c slot, PC:142-158) | `print.reprint` Reprint (EN); toast `print.reprinting` / `print.reprinting_one` | runs every order's action once per tap (ref guard) | SPEC §8 D12, KQ15-1; unit `PassCard.test.tsx:145`, `:265-341` |

#### 2.7 Takeover section

| ID | Shows | Data source | States / text | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| PASS-TAKEOVER | `section.tko` under the cards: danger header, KDS rows grid, Next column | `pass.takeovers.stores()` (dark stations of this point); places `useStableSlots(gridId/takeovers)` PS:371, 395 | `pass.takeover` "{station} screen offline" / "{station} اسکرین بند"; `pass.takeover_sub` / "اس کا ناؤ اور اگلا یہاں ہے۔ …"; row notes `pass.takeover_no_answer` / "ہب سے جواب نہیں آیا — دوبارہ ٹیپ کریں", `pass.takeover_not_fired` / "ابھی کچن کو نہیں بھیجا گیا — پہلے پچھلے راؤنڈ"; end toast `pass.screen_back` "{station} screen is back" (EN); rows' own KDS strings stay English (TakeoverSection.tsx:21) | Start/Done/Undo (`RowActions`), Give me more, LaneControl, Reprint | **fixed 300 px** (`K3A:345`); rows `KDS_GRID.takeover` 1 row, floor 180 (FG:35), 2 columns + 300 px Next column (`P03:193-194`); ended section keeps an invisible place `.tko--gone` until Tidy (`K3A:346`) | SPEC §3.6, KQ23-15 (6), KQ25-1; unit `takeover/takeover.test.tsx:121-239`; e2e `03b-pass-takeover.spec.ts:20-105` (kiosk 1920 × 1080) |

#### 2.8 Banner strip and bottom dock

| ID | Shows | Data source | States / text | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| PASS-BANNER-BAND | `div.pbanners[data-banner-strip]` empty box that reserves room; the real items are `position: fixed` with bottoms `--pb-abns/-warn/-toast` | `useBannerStrip` (`banner-strip.ts:54-98`) measures `.abns`, `.staff__warn`, `.toast` (`STRIP_ITEMS`, `:12`), stacks them bottom-up with 8 px gaps (`STRIP_GAP`, `:14`; `stripLayout`, `:22`) | hidden at height 0 | none (`pointer-events: none`) | sits between `.pscroll` and `.pdock`; while shown, `.pscroll` is shorter (grid scrolls) but `--card-h` is computed **as if absent** (`stripRoom`, `:44`, added back in PS:378) | KQ25-4; unit `css-qa25.test.ts:40`, `:46`, `css-qa19.test.ts:17`, `:25`, `fixed-grid.test.tsx:309`; e2e `03b-qa25-pass.spec.ts:145-170` (nothing over a card, a tab or Tidy; `data-card-h` unchanged) |
| PASS-ALERT-STACK | `.abns` alert cards (`.abn`), 1 at a time on a tablet + `.abn__more` "{n} more new · Open inbox" (an invisible "0 more new" room bar when nothing more) | `Banners` (`features/alerts/Banner.tsx:179-420`), `single` on tablet, `MAX_BANNERS = 2` (`Banner.tsx:26`), tap hold `TAP_HOLD_MS = 1_000` (`:35`) | `alerts.open` Open / کھولیں; `alerts.more_new` "{n} more new" / "{n} اور نئے"; `alerts.open_inbox` Open inbox / اِن باکس کھولیں | Open → `tap(row)`; on #/pass an order/order_line target glows the card in place (`pass-place.ts:16`) and scrolls the line (`showPassLine`, `:48`) | fixed, bottom `var(--pb-abns)`; side variant (landscape), wide (portrait) `inset-inline: 14px` (`K3A:162-163`) | 01d §8.1; KQ19-6, KQ24-1, KQ25-4; e2e `03b-qa19-pass.spec.ts:59-80`, `:108-145`, `03b-qa21-pass.spec.ts:75-85` |
| PASS-REQUEST-STACK | ONE stack card for open manager requests the person can answer, newest on top, "+{n} waiting" | `requestStack(rows, canAct)` (`features/alerts/request-stack.ts:13-17`), passed as `requests` (`StaffApp.tsx:1844`) | `alerts.stack_waiting` "+{n} waiting" / "+{n} انتظار میں" | Open → AnswerSheet | takes the stack's first slot (`Banner.tsx:281`) | 01d v1.3.38 QA25-3 (not a Pass test) |
| PASS-SHELL-WARN | `.staff__warn .warnbar` rows (session replaced, native notices, no approver…) | `StaffApp.tsx:1947-2001` | 01d / 05b strings | per row | on the Pass: fixed, bottom `--pb-warn`, 40 px slim, one line (`K3A:165`, `:175-178`) | KQ25-4 |
| PASS-TOAST | shell `.toast` | `shell.toasts` (e.g. `pass.handed` "Handed to {name}" / "{name} کے حوالے", `pass.screen_back`, reprint) | — | — | fixed, centred, bottom `--pb-toast` (`K3A:164`) | KQ25-4 |
| PASS-DOCK | `.pdock[data-dock]`: items column + Tidy | — | — | — | **fixed 52 px** (`K3A:350`); items 52 px each, scroll if several (`K3A:351-352`) | KQ23-15 (6) |
| PASS-DOCK-OFFLINE | `.warnbar[role=status]` | `!shell.online` (PS:828) | `pass.offline` "No connection to the hub — reconnecting…" (EN) + small `pass.offline_sub` "Buttons are off; taps are not saved" (EN) | — | 52 px | SPEC §8; unit `states/states.test.tsx:95` (cards stay, every button off) |
| PASS-DOCK-READONLY | `.ro[role=status]` info icon + text | no `run-pass` (PS:829) | `pass.read_only` "You can see the Pass but not run it. Ask a manager." (EN) | — | 52 px | SPEC §3.9; unit `states.test.tsx:107` |
| PASS-DOCK-ARCHIVED | `.msg.c-danger[role=alert]` | a Pass command answered 404 `POINT_NOT_FOUND` (`watchPoint`, `states/PointArchived.tsx:23`); cleared on catch-up (PS:325) | `pass.point_archived` "This Pass point is archived. Ask a manager to set up this tablet again." (EN) | — (all actions hidden) | 52 px | SPEC §3.10; unit `states.test.tsx:116`, `:132` |
| PASS-DOCK-REFUNDED | `.kbn.c-danger.rfn[data-refunded]` rows + OK | `snap.refunded` (store) via `refundedGroups` (`kds/station/RefundedNotes.tsx`) | `kds.refunded` "Refunded · don't cook" / "رقم واپس · نہ پکائیں"; `kds.refunded_set_aside` "Refunded · don't serve · set aside" / "رقم واپس · پیش نہ کریں · الگ رکھیں"; lines "T7 · 1 × Malai Boti"; `kds.refunded_ok` OK / ٹھیک ہے | OK → `pass.store.dismissRefunded()` | 52 px, rows one line ellipsis (`K3A:354-361`) | KQ23-5; e2e `03b-qa23-taps.spec.ts:263` (dismiss moves no button) |
| PASS-DOCK-UNDO | `.tk-toast.tk-toast--ok.pass-undo[role=status]` text + Undo | last pending customer hand-over (`createHandovers`, `UNDO_MS = 5_000`, `features/staff/orders/takeaway/handover.ts:9`) | `pass.handed_undo` "{identifier} handed to customer · Undo" / "{identifier} گاہک کو دے دیا · واپس کریں", split at the last " · " (PS:876-879); part: `pass.ident_part` "{identifier} · {n} of {all}" / "{identifier} · {all} میں سے {n}" | Undo → `handovers.undo(id)` (no send) | in the dock, static (`K3A:356`); `main.pass--undo` while it shows | SPEC §3.4 R3-M-10, KQ18-21; unit `customer.test.tsx:194`, `bag-screen.test.tsx:142`, `:358` |
| PASS-DOCK-TIDY | `button.pdock__tidy[data-tidy]` | `waiting = slots.pending() + tkSlots.pending() + pendingGrids(gridId/takeover)` (PS:397) | `pass.tidy` Tidy / ترتیب دیں (disabled when 0); `pass.tidy_n` "Tidy · {n}" / "ترتیب دیں · {n}" | `tidyGrids(gridId)` (FG:244): lays out the cards, the takeover places and each takeover's rows; settles the strip | min-height 48, 15 px (`K3A:357`); works offline (view control) | KQ23-15 (4), KQ24-9, KQ25-1; unit `fixed-grid.test.tsx:97`, `:112`, `:132`, `:233`; e2e `03b-qa23-taps.spec.ts:268-270`, `03b-qa19-pass.spec.ts:181-183`, `03b-qa22-pass.spec.ts:135` |

#### 2.9 Overlays (all portal to `.pu` through `CardLayer`, `kds/card-layer.tsx:14`)

| ID | Shows | Trigger | Text (EN / UR) | Actions | Size / place | Pinned by |
|---|---|---|---|---|---|---|
| PASS-ASK-DONEAGAIN | `button.pl__ask.btn--done.btn--confirm` over the Done box: "Done already? Tap again" + "m:ss / m:ss" | `422 ITEM_DONE_CONFIRM_REQUIRED` on Done (SA:195-200) | `kds.done_again` "Done already? Tap again" / "ابھی مکمل؟ دوبارہ دبائیں"; `kds.done_early_time` "{elapsed} / {cook}" | its tap = Done with `confirm: true`; disappears after **5 s** (`CONFIRM_MS`) | fixed, z 25, ≤ 240 px wide (`ASK_MAX_W`, card-layer.tsx:12), same top/height as Done, end on Done's end, clamped on screen (`anchorBox`, `:33`); `K3A:416-418` | KQ24-2, KQ24-7, KQ18-6; unit `overlay-qa24.test.tsx:98`, `screenless.test.tsx:365`, `:424`, `card-layer.test.tsx:22-50`; e2e `03b-pass.spec.ts:73-108` (980 px), `03b-qa24-taps.spec.ts:198` |
| PASS-CONFIRM-NOTSTARTED | `.dlg.pass-confirm`: title, body, Cancel / Start and mark done | Done on a line not started (`doneNeedsStart`, or the hub's refusal) SA:167-171, 205-209 | `kds.not_started.title` Not started yet / ابھی شروع نہیں ہوا; `.body` "It is marked started and done now." / "اسے ابھی شروع اور مکمل لکھا جائے گا۔"; `.ok` Start and mark done / شروع کریں اور مکمل کریں; `common.cancel` Cancel / منسوخ کریں | confirm → StartItem (early if unfired) then DoneItem confirm per part | centred modal; Cancel first (default), Escape/scrim = Cancel | KQ25-7; unit `screenless.test.tsx:192`, `:250`, `:263`; e2e `03b-qa25-pass.spec.ts:139-144` |
| PASS-CONFIRM-DUESTART | `.dlg.pass-confirm` | Start on an unfired line refused `{ fired: false, due_at }` (SA:212-216) | `pass.due_start.title` "Due {time} · Start now?" / "وقت {time} · ابھی شروع کریں؟"; `.title_now` "Not due yet · Start now?" / "ابھی وقت نہیں ہوا · ابھی شروع کریں؟"; `.body` / "یہ ابھی بھیجا جائے گا: …"; `.ok` Start now / ابھی شروع کریں | early StartItem | centred modal | KQ18-4, KQ24-2; unit `screenless.test.tsx:140`, `overlay-qa24.test.tsx:71`; e2e `03b-qa24-taps.spec.ts:69-149` (every corner) |
| PASS-CONFIRM-UNPRINTED-DONE | `.dlg.pass-confirm` (plain tone) | Done on a fired line whose ticket is not on paper (SA:173-176) | `pass.unprinted.title` Not printed yet / ابھی پرنٹ نہیں ہوا; `.body_done` / "ہو سکتا ہے باورچی کو اس کا پتا نہ ہو۔ پھر بھی تیار کر دیں؟"; `.done` Mark done anyway / پھر بھی تیار | Done anyway | centred modal | KQ17-2; unit `screenless.test.tsx:104`, `overlay-qa24.test.tsx:87` |
| PASS-CONFIRM-UNPRINTED-HAND | `.dlg.pass-confirm` | Handed to customer with a done, unprinted line (PS:454-456) | `pass.unprinted.title`; `.body_handover` / "… پھر بھی حوالے کر دیں؟"; `.handover` Hand over anyway / پھر بھی حوالے کریں | `tapCustomer(…, anyway)` | centred modal | KQ17-2 |
| PASS-CONFIRM-PART | `.dlg.pass-confirm` | PASS-FOOT-PART | title & confirm `pass.part_handover_title` "Hand over {n} of {all}" / "{all} میں سے {n} حوالے کریں"; body `pass.part_handover_body` "{missing} is not ready. It stays on the Pass for this token." / "{missing} ابھی تیار نہیں۔ …" | `tapCustomer(bag, part=true)` | centred modal | KQ16-1, KQ17-3; unit `bag-screen.test.tsx:303` |
| PASS-SHEET-HANDOVER | `.scrim > .dlg.dlg--w` "Who is taking it?": identifier code, sub, done lines summary `.hosum`, receiver tiles `.rcv` (table team first, `.team`), Cancel | PASS-FOOT-HANDOVER | `pass.who_takes` / "کون لے جا رہا ہے؟"; `pass.hand_over_sub` / "ایک ٹیپ سے یہاں کی ہر تیار لائن حوالے۔"; `pass.table_team` "{table} team" / "{table} ٹیم"; `pass.no_receivers` (EN); `pass.receiver_invalid` (EN); `common.close` / `common.cancel` | tile → `Handover` per order with done lines (`HandOverSheet.tsx:59-85`) | tiles 3 columns, min-height 96 (`P03:212-213`) | SPEC §3.5, §6.11; unit `actions/handover.test.tsx:66-367`; e2e `03b-pass.spec.ts:60`, `03b-qa23-taps.spec.ts:204` |
| PASS-SHEET-ASK | `.dlg.dlg--w.pass-ask`: one row per unpaid bill "#14 · Rs 120 (addition)" with state; Withdraw/Close; Ask a manager | AskChip with 2+ bills or a waiting request | `pass.ask_manager`; `pass.take_payment_first` (sub); `pass.addition_tag` (addition) / (اضافہ); `unpaid.withdraw` Withdraw / واپس لیں; toasts `unpaid.approved`, `unpaid.not_needed`, `unpaid.offline` | Ask → one `RequestUnpaidHandover` per askable bill; Withdraw | `.rdpick` rows 56 px (`K3A:59`) | 02b v1.0.27 Q9; unit `bag-screen.test.tsx:206` |
| PASS-SHEET-READY | "What is ready?" pick sheet (`actions/ReadySheet.tsx`) | **never opened today**: `setPicking` is only ever called with `null` (PS:181, 809, 811) | `pass.ready_pick_title` / "کیا تیار ہے؟"; `pass.ready_pick_sub(_bag)`; `pass.ready_pick_confirm` "Ready to serve ({n})"; `pass.ready_pick_of` | — | — | unit `ready-sheet.test.tsx` tests the component alone |

---

### 3. Must-keep rules

Each rule: what may not break, the code constant / function, the spec row, the tests.

| # | Rule | Code (file:line) | Spec | Tests |
|---|---|---|---|---|
| M1 | **Cards never move by themselves.** A card that leaves keeps its slot as an invisible, untouchable gap; no timer, no tap, no event compacts the grid. | `arrangeSlots` FG:141-160; `useStableSlots` FG:285-335 ("no timer, no tap listener", FG:282); gap render PS:520; `.pc.pc--gap` `K3A:262` | KQ23-15 (3), KQ24-9 (`TIDY_IDLE_MS` withdrawn) | unit `fixed-grid.test.tsx:30`, `:97`, `:112`; e2e `03b-qa19-pass.spec.ts:108-183` (T4 never moves over > 9 s), `03b-qa22-pass.spec.ts:92-135`, `03b-qa24-taps.spec.ts` (15 s pause) |
| M2 | **Only Tidy compacts** (and a filter change). Tidy lays out the cards, the takeover sections' places and each takeover's rows of this point, and settles the station strip. Tidy is disabled when nothing waits, shows the count. | `tidyGrids` FG:244-254; `pendingGrids` FG:257; PS:397, 842-844 | KQ23-15 (4), KQ24-9, KQ25-1 | unit `fixed-grid.test.tsx:132`, `:233`; e2e `03b-qa23-taps.spec.ts:268-270`, `03b-qa19-pass.spec.ts:181-183` |
| M3 | **A new card takes the first empty slot**, else goes after the last. | FG:153-158 | KQ24-9 | unit `fixed-grid.test.tsx:42`, `:112` |
| M4 | **A filter change lays out at once** (scope); the Takeaway promise order that arrives a moment later also lays out at once (scope `takeaway:by-promise`). | FG:307; PS:391 | KQ23-15 (5) | unit `fixed-grid.test.tsx:132` |
| M5 | **The slot map and the filter survive navigation and reload**, per point, in localStorage (`pos.grid.<id>`, `pos.pass.filter`). | `GRID_STORAGE_PREFIX` FG:199; `readStored`/`writeStored` FG:203-223; `PASS_FILTER_KEY` `order-filter.ts:18` | KQ25-1 | unit `fixed-grid.test.tsx:196`, `:216`; e2e `03b-qa25-pass.spec.ts:63-117` |
| M6 | **One fixed card height per screen width + orientation**: 2 rows × 3 columns landscape (6 cards at 1280 × 800), 3 rows × 1 column portrait; floor 260 px; a height-only window change never recomputes it; computed without the banner strip. | `PASS_GRID` FG:27-30; `fixedCardHeight` FG:39-42; `gridKey` FG:70-72; `useFixedGrid` FG:80-128; PS:378; `.pcards--fixed` `K3A:295` | KQ23-15 (1), KQ24-10, KQ25-4 | unit `fixed-grid.test.tsx:13`, `:23`, `:296`, `:309`; e2e `03b-qa23-taps.spec.ts:134-137`, `03b-qa24-taps.spec.ts:203-214`, `03b-qa25-pass.spec.ts:170` |
| M7 | **Inside a card nothing changes height**: header 56, lines area takes the rest and scrolls, status slot 44 (scrolls if several), footer 64 always drawn (also empty), footer buttons 52. | `K3A:297`, `:302`, `:312`, `:320-321`; PC:273-293 | KQ23-15 (2) | e2e `03b-qa21-pass.spec.ts:88-147`, `03b-qa22-pass.spec.ts:139-167` (a card grows a band: no button moves) |
| M8 | **A line is 46 px (Urdu 56), two fixed rows**, one action box 92 × 44 whose shape never changes with the stage (empty Start slot kept while cooking; Undo where Done was); chips never shrink or overlap; stage chip ≥ 86 px. | `K3A:281`, `:283`, `:326-338`; SA:296-322 | KQ21-15, KQ24-8 | e2e `03b-qa21-pass.spec.ts:98-117` (Undo y within 1 px of Done), `03b-qa24-taps.spec.ts` (printer down) |
| M9 | **Every line is on the card** (no "+n more lines"); an alert's Open scrolls the card's own lines area (never the grid) and flashes the line. | PC:138-139; `showPassLine` `pass-place.ts:48-57`; `.pl--hit` `K3A:405-407` | KQ24-1 | unit `PassCard.test.tsx:400`, `pass-answer-qa19.test.tsx:144`; e2e `03b-qa24-taps.spec.ts:174-175` |
| M10 | **Hand over in Ready's place ignores taps for 0.8 s and is drawn disabled for exactly that long** (redrawn when the guard ends). | `HANDOVER_GUARD_MS = 800` TR:21; `GUARD_MS` TR:25; `guarded`/`guardEnd` TR:33-40; PS:168-179, 621-636 | KQ25-6 (was 2.5 s KQ24-7, 1 s KQ21-F1) | unit `handover-guard-qa21.test.tsx:70`, `:119`, `:130` |
| M11 | **Undo in Done's place ignores taps for 2.5 s, drawn disabled (`.btn--guard`)**; a double tap on Done never undoes it. | `UNDO_GUARD_MS = 2_500` TR:15; SA:120-125, 164, 235-236; `.btn.btn--guard` `K3A:411` | KQ24-7, KQ19-10 | unit `tap-rule.test.ts:6`; e2e `03b-qa19-pass.spec.ts:83-105` |
| M12 | **"Done already? Tap again" shows for 5 s**, over the Done box (same top/height, same pixels), in the page layer, ≤ 240 px, fully on screen; its tap is the confirm; after 5 s a tap is a new Done. | `CONFIRM_MS = 5_000` TR:14; `confirmShown` TR:28; SA:102-104, 290-294; `CardAsk`/`anchorBox` card-layer.tsx:33-84; `.pl__ask` `K3A:416-418` | KQ24-7 (1), KQ24-2, KQ18-6, KQ2-3 | unit `screenless.test.tsx:424`, `overlay-qa24.test.tsx:98`, `card-layer.test.tsx:22-50`; e2e `03b-pass.spec.ts:73-108` |
| M13 | **Every confirm/sheet opened from a card renders in the page layer (`CardLayer` into `.pu`)**, never inside the card. | card-layer.tsx:14-17; `PassConfirm.tsx` (uses CardLayer); PS:802-869 | KQ24-2 | unit `overlay-qa24.test.tsx:71-98`, `card-layer.test.tsx:50` |
| M14 | **The banner band never resizes the grid and nothing floats over a card, a tab or Tidy**: alert stack, shell warning row and toast sit in `.pbanners` above the dock; cards' area ends above it; `--card-h` is computed without it. | `banner-strip.ts:12-98` (`STRIP_ITEMS`, `STRIP_GAP = 8`, `stripLayout`, `stripRoom`); PS:375-378, 825; `K3A:160-165` | KQ25-4 (replaces KQ19-9, v1.0.17 toast) | unit `css-qa25.test.ts:40`, `:46`, `css-qa19.test.ts:17`, `:25`, `fixed-grid.test.tsx:309`; e2e `03b-qa25-pass.spec.ts:145-170`, `03b-qa19-pass.spec.ts:108-145` (still 3 columns, same boxes, with an alert up) |
| M15 | **The bottom dock is reserved (52 px) and holds Offline, read-only, archived, Refunded and the customer-Undo bar**; none pushes or covers a card. | `.pdock` `K3A:350-357`; PS:821-845 | KQ23-15 (6), KQ23-5 | unit `states/states.test.tsx:95-130` (dock selectors `main.pass .pdock …`); e2e `03b-qa23-taps.spec.ts:263` |
| M16 | **Takeover sections sit under the cards, fixed 300 px each**; a new one appears at once (moves no card), an ended one keeps an invisible place until Tidy. Station strip appears/leaves only on Tidy. | PS:392, 395, 748-771; `K3A:345-346` | KQ23-15 (6) | unit `takeover.test.tsx:134`, `:247`; `fixed-grid.test.tsx:145` |
| M17 | **No sideways shift from scroll bars** (`scrollbar-gutter: stable` on every Pass scroll area) and **no scroll bar on a box that does not overflow** (no `overflow: scroll`; whole-pixel rows; no bottom padding in `.pc__ls`). | `K3A:423`, `:429-431` | KQ25-2, KQ25-8 | unit `css-qa25.test.ts:25`, `:30` (the list is enforced); e2e `03b-qa25-pass.spec.ts:95`, `:118-132` |
| M18 | **One primary per state**: Bag ready / Ready to serve while something is not marked; then Handed to customer (counter) or Hand over (dine-in); Ready to serve acts only when every line is done (else "n of m ready", disabled); "All done" pill before marking, "Ready" pill only after. | PS:531-559, 599-616; PC:26-46; `readiness.ts:61-94` | v1.0.19 §8, KQ16-1, KQ2-2 | unit `bag-screen.test.tsx:257`, `:279`, `:380`, `ready-sheet.test.tsx:98-127`, `customer.test.tsx:177` |
| M19 | **One card per takeaway token** (root + additions); every bag action runs per order; one Due pill with the token's total of distinct bills. | `bagKey`/`bagsOf` `bags.ts:23-69`; PS:388, 560-572 | §3.4 v1.0.17, 02b v1.0.27 Q9 | unit `bag-screen.test.tsx:121-234` |
| M20 | **A card's message clears when its lines change**; a refusal on an unchanged card stays. | `bagLinesState` `bags.ts:119-123`; PS:402-411, 664-667 | KQ18-5 | unit `screenless.test.tsx:281` |
| M21 | **A Ready band shows only for dishes it holds that are still at the Pass**; its Undo lasts 30 s and goes after any hand-over of that order. | `openReady` `readiness.ts:45-59`; PS:656-662; `UNDO_DONE_MS = 30_000` `packages/domain/src/kds.ts:3` | KQ24-15, KQ15-2, B10 | unit `band-qa24.test.tsx:57`, `actions/handover.test.tsx:318` |
| M22 | **Offline: the cards stay, every action button is disabled** (filter chips and Tidy stay live); read-only: no action drawn; archived: actions hidden until the next catch-up. | `up` passed everywhere; PS:383-384, 828-829; `watchPoint` `PointArchived.tsx:23` | §8, §3.9, §3.10 | unit `states/states.test.tsx:95-160` |
| M23 | **Customer hand-over waits 5 s with Undo** before one queued `MarkServed` per order. | `UNDO_MS = 5_000` `staff/orders/takeaway/handover.ts:9`; PS:832-840 | §3.4 R3-M-10 | unit `customer.test.tsx:194`, `bag-screen.test.tsx:142` |
| M24 | **Buttons act on a single tap** (no double-tap zoom eating the 2nd tap). | `:is(.kl, .pl, .pc) .btn { touch-action: manipulation }` `K3A:238` | v1.0.22 P4-2 | — |
| M25 | **Identifiers stay LTR inside Urdu**; times are 12-hour hub time in a `.num` run. | `.pc__n` `direction: ltr` `P03:147`; PC:106-115 | §8 "12-hour times" | unit `PassCard.test.tsx:197` |
| M26 | **Open bag holds the idle lock**: while any card has a line not handed over, the device does not idle-lock. | PS:202-209 (`idleHoldOf`) | §3.4a | — (no Pass test found) |
| M27 | **Bill freshness**: one `open-orders?order_type=all` read while a counter card with the customer action shows, debounced ≥ 1 s; Takeaway promises read at start, 100 ms after a station-load event, every 30 s. | `actions/customer.ts:88` (`DEBOUNCE_MS = 1_000`); `takeaway-promises.ts:29-30`; PS:327-340, 197-217 | §3.4 R3-M-4; 02b §6.16 | unit `takeaway-filter.test.tsx:113`, `customer.test.tsx:151` |
| M28 | **DOM hooks the e2e set relies on** (renaming any breaks the gate): `main.pass`, `article.pc[data-order]`, `[data-orders]`, `.pcards`, `.pcards--1`, `.pcards > .pc--gap`, `[data-card-h]`, `.pl[data-id]`, `.btn--start/.btn--done/.btn--undo`, `.pl__ask.btn--confirm .btn__ask`, `.stg`, `.stg.c-ok`, `.pc__n`, `.pc__rdy`, `.pc__msg`, `.pc__late`, `.pc--late`, `.pc__due`, `[data-ask]`, `.pc__pickup(.num)`, `.pc__nos`, `.pc__f .btn--ready/.btn--hand/.btn--customer`, `.dlg.pass-confirm [data-confirm=ok|cancel]`, `.rcv`, `[data-tidy]`, `[data-refunded]`, `.abns > *`, `.toast`, `.tko:not(.tko--gone)`, card classes `ready`/`sent`, `pfilter button` with role name "Dine-in…" | — | — | grep of `apps/client/e2e/{03b-*,02b-tk-pass,t1-pass}.spec.ts` |

---

### 4. Change budget per element

FREE = CSS only (colour, type, spacing inside the fixed boxes, borders, icon, order inside its parent). CHEAP = move to another existing parent, merge/shorten/hide existing text, swap to an existing component. COSTLY = new element, data, interaction, state or hub field.
Cross-cutting caveat for FREE: the fixed boxes (header 56, line 46/56, action box 92 × 44, slot 44, footer 64/52, dock 52, takeover 300, gaps) are **behaviour** (M6–M8, M15–M16), not styling; changing a number is CSS, but it must keep the box fixed and update `css-qa25.test.ts:30` (whole pixels) and the e2e tap specs. Each layer below is in `K3A`; `P03` is a byte copy of the hand-off and is not edited (override in `K3A`).

| Element | Budget | Notes |
|---|---|---|
| PASS-TOP-FILTER (look, count badge, icon) | FREE | `.top .top-extra` / `.pfilter--bar` rules `K3A:95-98`, `:231` |
| PASS-TOP-FILTER (move into `main.pass`) | CHEAP | the fallback block exists (PS:489-498); but a row inside `main.pass` shrinks `.pscroll` → card height (fine: computed from the area), and `03b-qa25-pass.spec.ts:161` checks the tabs are not covered |
| PASS-STRIP tiles | FREE (look) / CHEAP (hide lanes text) | must stay a settled value (M16) |
| PASS-GRID columns/rows | CHEAP | `PASS_GRID` / `--pcols`; a 1920-only layout (e.g. 4 × 2) means a width-aware spec in `useFixedGrid` + `.pcards` media rule + unit test `fixed-grid.test.tsx:13` and the e2e "6 cards" assertion `03b-qa23-taps.spec.ts:137` |
| PASS-CARD colours per state (`.ready/.hold/.sent/.pc--late`) | FREE | |
| PASS-CARD-HEADER content order (ident, phone, title, times, pill) | FREE | inside the 56 px box; `.pc__t` max 44 |
| Hide placed time / phone glyph / "· no screen" | CHEAP | text only |
| PASS-CARD-PILL wording | CHEAP | i18n keys exist; spec v1.0.19 §8 names "All done" / "Ready" |
| PASS-CARD-NOTE | FREE / CHEAP (move into slot) | note is not a fixed box today; moving it into `.pc__slot` competes with Due/band/msg (scrolling slot) |
| PASS-LINE layout inside 46 px | FREE | two rows; chip order is in JSX (LR:70-96) → reorder = CHEAP (code, no data) |
| PASS-LINE-ACTIONS icons/size | FREE (look); size change = CHEAP with risk | 44 px buttons are under the 48 dp staff floor; growing to 48 needs the 92 px box → ~100 px and line min-height re-check (M8, `K3A:208`, `:327`, `:329`) |
| PASS-LINE-CHIPS colours/order | FREE (colours) / CHEAP (order, JSX) | warning print tag first is a KQ24-8 rule |
| PASS-LINE-OPTIONS | FREE | |
| PASS-SLOT items (Due, Ask, band, msg, not-collected) | FREE (look), CHEAP (shorten text) | the slot is 44 px and scrolls; the band's Undo and Ask are buttons inside it (40–44 px) |
| PASS-FOOT buttons look | FREE | heights fixed 52 |
| PASS-FOOT order / which is icon vs word | CHEAP | classes `pc__ib2`, `pc__ib2--sm`, `btn--quiet` already exist (PS:619) |
| PASS-FOOT-REPRINT position | CHEAP | 03c slot action, rendered by PC:283-292 |
| PASS-TAKEOVER look | FREE; height 300 → other fixed value CHEAP | must stay fixed (M16) |
| PASS-BANNER-BAND / stack / toast look | FREE | placement is the strip's (M14); any new floating thing must be added to `STRIP_ITEMS` |
| PASS-DOCK items look; Tidy label | FREE / CHEAP | dock height fixed 52 |
| PASS-DOCK-TIDY move (e.g. to top bar) | CHEAP | it is one button calling `tidyGrids(gridId)`; tests find `[data-tidy]` anywhere; must not be covered (`03b-qa25-pass.spec.ts:161`) |
| Overlays (dialogs, sheets) look | FREE | `.dlg.pass-confirm`, `.rcv`, `.rdpick` |
| PASS-EMPTY / LOADING / RETIRED look | FREE | |
| Urdu: missing translations (all "(EN)" rows) | CHEAP | add keys to `apps/client/src/i18n/ur.ts`; no code |

#### Foreseeable COSTLY ideas and what each takes

| Idea | What it takes |
|---|---|
| Per-line "late" state (line timer / red line on the Pass) | Pass lines carry `started_at`, `fired_at`, `cook_ms` in `LineDetail` already, but no timer is drawn: new LR element + tick use (`nowMs` exists in PS) + a rule for "late" (spec row, likely 03a's thresholds) + unit tests in `cards/PassCard.test.tsx`; must fit the 46 px line (M8) |
| Per-line "refunded" mark staying on the card | hub: a refunded line leaves the engine, so the Pass never holds it (KQ23-5): needs a `point_view` field or keeping the line → spec bump 03b §6.15, hub `PASS_SQL`, store, LR, tests |
| Card tap opens a detail view (order view) | new interaction + route/sheet; no card-level tap exists; would need `shell.orders.orderView`, a sheet via `CardLayer`, tests; risk to M7 tap targets |
| Pick sheet back ("What is ready?") | component exists but unreachable (KQ16-1 owner ruling 9 Dec): reopening is a behaviour change → spec row first |
| Bigger line action targets (48 dp) | CSS + `K3A` box widths + re-run tap e2e (`03b-qa21`, `03b-qa23-taps`, `03b-qa24-taps`); lines per card drop at 310 px |
| Per-card elapsed timer ("placed 12 min ago") | `placed_at` exists; header text + tick; header is 56 px fixed with no wrap — CHEAP-ish code but new UI state; tests in `PassCard.test.tsx` |
| 1920 × 1080 layout with more columns / 3 rows | `PASS_GRID` keyed by width (new spec field), `useFixedGrid` already keys on width; CSS `--pcols` media rule; update unit `fixed-grid.test.tsx` and e2e kiosk runs (`03b-pass-takeover.spec.ts`, `02b-tk-pass.spec.ts` run on kiosk) |
| Sorting/grouping cards by state (Ready first) | conflicts with M1–M3 (cards never move except Tidy) and §3.4 "oldest first": spec change |
| Showing the waiter/receiver on the card before Hand over | needs `pass-receivers` read per card (today only when the sheet opens, Q-54 "no timer"): new query load, spec |

---

### 5. Facts a designer should know (found while reading)

- At 1280 × 800 the unit test assumes a 632 px card area → **card height 310 px** (`fixed-grid.test.tsx:13`). Fixed parts take 56 + 44 + 64 = 164 px, so the lines area is ~146 px: **about 3 lines (46 px) in English, 2 in Urdu (56 px)** before the card's own scroll, less with a note row or station headings (20/28 px). Derived arithmetic, not measured.
- At 1920 × 1080 the Pass uses the **same 3 × 2 grid** (no width-specific rule exists); card height there is not pinned by any test.
- The top bar drops a single screen tab when the filter fills its slot (`TopBar.tsx:181`); the brand block shrinks first (`K3A:169-174`, `:232`).
- The ReadySheet ("What is ready?") is unreachable: `setPicking` is never called with an id (PS:181, 809, 811). SPEC §3.4 still describes the pick sheet; later rows KQ2-2 / KQ16-1 supersede it.
- `pulse-03.css` still has dead Pass rules (`.pc__more` `P03:167`, `.pl__a` `P03:162-163`) and `K3A` has `.pc__ask*` rules (`K3A:130-132`, `:144-145`) with no Pass element using them.
- The Pass's line Start/Done/Undo show for **every** station's lines (STAB-3), not only screenless ones; the "No screen" chip marks screenless stations.
- Urdu: many Pass keys have no Urdu entry (column UR "(EN)"): `pass.empty`, `pass.empty_sub`, `pass.offline`, `pass.offline_sub`, `pass.read_only`, `pass.point_archived`, `pass.gone`, `pass.not_due`, `pass.nothing_done`, `pass.nothing_left`, `pass.handed_left`, `pass.handed_waiting`, `pass.no_receivers`, `pass.receiver_invalid`, `pass.screen_back`, `pass.undo_closed`, `pass.paid`, `pass.of_done`, `kds.start`, `kds.done`, `kds.undo`, `kds.lane_off`, `kds.lane_on`, `kds.lanes_custom`, `kds.lanes_failed`, `kds.car.mini`, `kds.car.large`, `print.reprint`. The takeover rows' KDS words stay English by design (TakeoverSection.tsx:21).
- Card classes duplicated across layers: the same selector often appears 2–4 times in `K3A` (rounds v1.0.17, round 2, round 2b, KQ23-15, KQ24-8); the **last** one wins. A redesign should replace the stack rather than add a fifth layer, and keep `css-qa25.test.ts` / `css-qa19.test.ts` green (they read the CSS files).

---

### 6. Could not confirm

1. The real card height and lines-per-card at **1920 × 1080** and in **portrait 800 × 1280** (no test pins them; I did not run the app).
2. Whether `.pc__on` (order note) and `.pl__o` (options/notes rows) ever push the 46 px line rhythm in a way the KQ25-8 "whole-pixel" rule misses (`.pl__o` is outside the two-row grid template).
3. SPEC §6.11 says "the Pass client hides the caller's own tile" in the Hand over sheet; I found no filter in `HandOverSheet.tsx` or `sortReceivers` (`actions/handover.ts:19-21`) — it may be done by the hub or not at all.
4. Exact visual of the `single` tablet alert stack on the Pass (one card + "0 more new" room bar, `Banner.tsx:397-406`) — read from code only; its height feeds the banner strip.
5. Whether any e2e covers the request stack card (`data-request-stack`) on the Pass specifically; I found none in the listed Pass specs.
6. `staff-05-qa5-sizes.css` 14 px text / 56 px target floor: I found no Pass selector in it, so the Pass's 44 px line buttons and 11–13 px chips appear to sit below that floor; not checked in a browser.
7. Line numbers of e2e helper bodies (e.g. `03b-qa23-support.ts`) were not read in full; the listed lines are test titles and asserts.

## Part B · Manager phone · UI contract — Manager tools on the manager's phone (390 × 844)

Repo: `/home/arslan/pos` (branch `lane-05/qa-local-setup`). Factual, code-level, no design opinions.
Paths below are relative to the repo root; `C:` = `apps/client/src/features/`, `K:` = `packages/ui-kit/components/`,
`E:` = `apps/client/e2e/`, `S05` = `docs/specs/05_Billing_Spec_v1.0.90.md`, `S01d` = `docs/specs/01d_Notifications_Requests_Spec_v1.3.40.md`.
Strings: desk keys (`dt(...)`) live in `C:desk/strings.gen.ts` as `[en, ur]` pairs; app keys (`t(...)`) in `apps/client/src/i18n/en.ts` / `ur.ts`
(a key missing in `ur.ts` falls back to English — marked **ur: EN fallback**).

---

### 0. How the phone gets these screens (routing + shell)

| Fact | Code |
|---|---|
| "Phone" layout = window ≤ 760 px (`PHONE_QUERY = '(max-width: 760px)'`); separate from `device.type === 'phone'` (a phone device in a wide window). | `C:staff/shell/layout.ts:4`, `C:staff/StaffApp.tsx:298` |
| Root class `pu v-brand staff phone`, `dir=rtl` in Urdu. | `C:staff/StaffApp.tsx:1859` |
| `#/manager` → `ManagerRoute screen="home"` (desk component, **no phone variant**); `answerPath = phone ? '/approve' : '/requests'`; `shared = deviceView.access === 'everyone'`. | `StaffApp.tsx:1593-1608` |
| `#/day-close`, `#/reports` (Today so far), `#/days`, `#/trail` → `ManagerRoute` desk screens, **same component as the counter**. | `StaffApp.tsx:1623-1641` |
| `#/to-verify` → `PhoneRoute screen="verify"` (`PhoneToVerify`, cards) when `phone`, else desk `ToVerify` table. | `StaffApp.tsx:1642-1644` |
| `#/approve` → `PhoneRoute screen="approve"` (`PhoneApprovals`) — no permission gate on the route; list = `phoneRequests(views)`. | `StaffApp.tsx:1648-1650`, `C:desk/data/devices-live.ts:17-22` |
| `#/requests` → `RequestsToAnswer` (01d list). `#/inbox` (and fallback) → `Inbox`. | `StaffApp.tsx:1657-1658`, `1678-1696` |
| `#/tables` on phone → `TableMap` phone branch (not `DineFloor`). | `C:staff/tables/map/TableMap.tsx:96`, `152-196` |
| Gates: `/manager` = `has('manager')`; `/reports`,`/days`,`/trail` = `view-reports`; `/day-close` = `close-business-day`; `/to-verify` = `close-shift-for-others`. | `StaffApp.tsx:1242-1258` |
| Phone top bar (`header.ph-top`): title = `alerts.screen.<tab>` / `alerts.nav.requests` / `alerts.nav.inbox`; Requests (shield) + Inbox (tray) icon buttons with counts; avatar → `#/me`. On Manager routes the context slot is passed (`DESK_CONTEXT_ROUTES`), so the phone bar renders `ph-top ph-top--takeaway` with a **takeaway** glyph, label "Manager tools", sub `shell.ctx.manager_sub` ("Day {d} · open"), and the live line in `.ph-top__live`. The phone bar has **no** link-home on the context block (desk only). | `C:staff/tables/TopBar.tsx:101-122`, `StaffApp.tsx:1829`, `1883`, `C:staff/shell/screens.ts:110-114`, `C:desk/manager/ManagerRoute.tsx:98` |
| Bottom tab bar `nav.tabbar` (`a.tab`, `aria-current="page"`), one tab per profile screen + Me; Manager tab glyph `shield`. | `C:staff/tables/PhoneTabs.tsx:33-47`, `62-63` |
| AnswerSheet / NoticeSheet are a **bottom sheet** on phone (`sheet={phone || portrait}` → `.scrim--sheet .dlg`). | `StaffApp.tsx:2022-2038`, `K:pulse-staff.css:682-683` |

Global phone floors (pinned by the QA6 PHONE GUARD, en + ur, every route in `PHONE_ROUTES`): **every visible text ≥ 14 px, every visible target ≥ 55.5 px tall (56 px floor, not 48), no overlapping text cores, no floating `.abn/.abns` on `NO_FLOAT` routes, no bare input.** `E:05-desk-qa6-phone.spec.ts:11-12, 15-91, 105-127`; CSS floors `K:staff-05-qa5-sizes.css:38-79` (`.pu .tk-btn {min-height:56px}` l.70, `.pu .tk-ibtn` 56×56 l.69, `.pu .dk-filters button` l.71), `K:staff-05-desk-qa3-mgr.css:6-20` (`.pu.staff.phone .dk-root .tk-btn {min-height:56px}` l.20); spec S05 QA5-30 (l.937), QA5-G (l.948).

---

### 1. Banner / request stack on the phone (every screen)

#### 1.1 Tree
`StaffApp.tsx:1844-1857` → `Banners` (`C:alerts/Banner.tsx:179`) props: `variant = cardInFlow ? 'phone' : …`, `single = phone || device.type==='phone' || tablet`, `requests = requestRows`
→ `div.abns.abns--phone` → [stack card `div.abn.abn--stack[data-request-stack][data-alert]` (`rowNode(stackTop, waiting)`) | other `div.abn` cards | handover cards] → `div.abn__more[data-more-new]` or invisible `div.abn__more.abn__more--room`.
Each card: `WaitRing` (56) · `.ac__body` (`Tags`, `.ac__title` [`.tcode.tcode--sm`, `b`], `FromLine`/`.ac__who`, `.ac__det`, `.abn__waiting[data-stack-waiting]`) · `button.btn.btn--tone` "Open ›".

#### 1.2 Elements
| ID | Shows | Source | States / text (en / ur) | Tap | Size rules | Pinned by |
|---|---|---|---|---|---|---|
| MGR-BAN-STACK | ONE card for all open manager requests this person can act on, newest on top | `requestStack(snap.rows, canAct)` `C:alerts/request-stack.ts:13-17`; canAct = `answerableRow` `StaffApp.tsx:1434-1440` | hidden on `/requests`,`/approve`,`/inbox` (`PHONE_REQUEST_LISTS`); shown on Manager pages | Open → `tap(r,'banner')` → AnswerSheet over current screen | in page flow on phone (`.abns--phone {position:relative; margin:8px 12px 0}` `K:staff-02-additions.css:86`); grid `auto 1fr`, button full row (`K:pulse-staff.css:659-661`, `pulse-02.css:412-413`); button min-h 48 (`staff-02-additions.css:88`) raised to 56 by `staff-05-desk-qa3-mgr.css:16` | S01d QA25-3 (l.30); `request-stack-qa25.test.tsx:129,186,190,194`; `E:05-manager-qa25.spec.ts:281-310` |
| MGR-BAN-STACK-WAITING | "+{n} waiting" under the top request | `stackList.length - 1` (held during tap hold) `Banner.tsx:331` | `alerts.stack_waiting` "+{n} waiting" / "+{n} انتظار میں"; absent when n = 0 | — | text in card body (pushes in-flow page down) | `E:05-manager-qa25.spec.ts:244-249` (`toHaveText('+1 waiting')`) |
| MGR-BAN-OPEN | Open button | — | `alerts.open` "Open" / "کھولیں" | `onOpen(b)` | ≥ 56 px (`qa3-mgr.css:16`) | `E:05-manager-qa24-a.spec.ts:91-104` (every kind from Manager tools at 390) |
| MGR-BAN-MORE | "{n} more new · Open inbox" | `more = listed − drawnRows + slipsHidden` `Banner.tsx:335` | `alerts.more_new` "{n} more new" / "{n} اور نئے"; `alerts.open_inbox` "Open inbox" / "اِن باکس کھولیں" | whole bar → `#/inbox` | min-h 56 (`pulse-staff.css:654`, `qa3-mgr.css:17`); room kept invisible when n = 0 (`.abn__more--room` `pulse-staff.css:657`, `Banner.tsx:397-405`) | `Banner.test.tsx:76`; `E:02b-qa18-phone-banner.spec.ts:254,260` |
| MGR-BAN-OTHER | Non-request cards on phone | `phoneBannerRows` `StaffApp.tsx:259-270`: on `PHONE_NO_FLOAT` routes only urgent or answer-carrying rows; none on request lists | per kind | Open | one card max (`single` → `cap = 1`, `Banner.tsx:267`) | `phone-urgent-qa19.test.ts:12,17,28,39,43`; S01d QA19-20 (l.102), QA21-32 (l.82) |

---

### 2. Requests list — `#/requests` (`RequestsToAnswer`)

#### 2.1 Tree
`C:alerts/RequestsToAnswer.tsx:79` → empty: `main.body > section.lcard > div.empty` (`Ring` 96 + shield icon, `b`, `span`) (l.115-128) | else `main.body.body--two` → `section.lcard` ("You can answer": `.lcard__h` [`h2`, `span.cnt.num.cnt--hot`], `.lcard__b` → `OpenCard`/`RowCard.is-leaving`) + `section.lcard` ("For your information") (l.138-157).
Phone CSS: `.lcard` and `.lcard__b` are `display: contents`, headers visually hidden (`K:pulse-staff.css:919-927`) → on phone the cards stand directly in the body, can-answer group first, then FYI.

#### 2.2 Elements
| ID | Shows | Source | States / text | Tap | Size | Pinned by |
|---|---|---|---|---|---|---|
| MGR-REQ-LIST | open requests, two groups each **oldest first** | `requestViews(...)` → `rows`; `oldestFirst` l.77, `mine`/`fyi` l.112-113 | — | — | body grid 1 col, padding 8/16 (`pulse-staff.css:920`) | `RequestsToAnswer.test.tsx` |
| MGR-REQ-CARD | `OpenCard` (`.ac`): tcode, title, from-line, facts line (`RequestFactsLine`), amount `.ac__amt`, "Answer" pill | `C:alerts/ui.tsx:448-…`; facts `GET /queries/request-note` via `C:alerts/request-facts.tsx` | `alerts.answer` "Answer" / "جواب دیں"; read-only variant `.is-ro` for FYI | `tap(row)` → AnswerSheet | phone: `.ac` grid `auto 1fr`, `.ac__end` full row (`pulse-staff.css:806-808`) | `E:05-golden-day.spec.ts:729-737` (`phoneEverywhere`: inbox + manager say same facts) |
| MGR-REQ-LEAVING | row answered elsewhere: result line, slides out after `LEAVE_MS = 2_500` | `RequestsToAnswer.tsx:25`, 93-102 | `RowCard className="is-leaving"` | none | — | `RequestsToAnswer.test.tsx` |
| MGR-REQ-EMPTY | empty state | — | `requests.empty` "No requests waiting." (**ur: EN fallback**); `requests.empty_sub` "Requests you can answer appear here, oldest first." (**ur: EN fallback**) | — | — | — |
| MGR-REQ-GROUPHDR | "You can answer" / "For your information" + counts | l.142-151 | `requests.can_answer` / "آپ جواب دے سکتے ہیں"; `requests.fyi` / "آپ کی اطلاع کے لیے" | — | visually hidden on phone | — |

---

### 3. Phone approvals — `#/approve` (`PhoneApprovals`) incl. its PIN step

#### 3.1 Tree
`PhoneRoute` (`C:desk/devices/PhoneRoute.tsx:26-57`: `phoneRequests(rows)` then `withRequestFacts` read) → `PhoneApprovals` (`C:desk/devices/PhoneApprovals.tsx:279`)
→ `div.dk-root.dk-root--phone.dk-u4-phone[data-phone="approve"]` (l.423)
  → `PhoneTop` `header.ph-top2` (l.38-56): `button.tk-ibtn.dk-u4-back` (Back → `#/requests`), `b` title + `small` sub, `button.tk-ibtn` tray + `span.tk-count`
  → `div.ph-b` → current: `div.ph-card[data-alert-id]` (`Facts` l.97-207 · offline / message hints `.tk-hint.dk-u4-err` · either `div.ph-acts` [No, Yes] or PIN [`b.dk-u4-center`, error hint, `PinPadView` l.239-277: `div.ph-pin` dots + `div.tk-keypad` 3×4]) → then (card step only) `MiniCard`s `button.ph-card.dk-u4-mini[data-mini]` (l.210-236); empty: `div.ph-card.dk-u4-empty` (l.372-376).
Note: this screen draws its own top bar **under** the shell's `ph-top` (two bars).

#### 3.2 Elements
| ID | Shows | Source | States / text (en / ur) | Tap | Size | Pinned by |
|---|---|---|---|---|---|---|
| MGR-APPR-TOP-BACK | back arrow | — | aria `common.back` "Back"/"واپس" | → `#/requests` (`PhoneRoute.tsx:54`) | 48×48 in `K:staff-05-desk-u4.css:34`, raised to 56×56 by `.pu .tk-ibtn` (`qa5-sizes.css:69`) | `phone.test.tsx:57` |
| MGR-APPR-TOP-TITLE | "Requests" · "{n} waiting" | `open.length` (l.368) | `appr.title` "Requests"/"درخواستیں"; `appr.waiting_n` "{n} waiting"/"{n} باقی" | — | bar h 64 (`K:staff-05-desk.css:403`) | `phone.test.tsx:57,103` |
| MGR-APPR-TOP-TRAY | inbox count | `inboxBadge` (`inboxUnseen`) | aria `alerts.nav.inbox` | → `#/inbox` | 56×56 | `phone.test.tsx:57` |
| MGR-APPR-ORDER | **oldest request = full card**, others as mini cards in age order | `phoneRequests` sort `raised_at` asc (`devices-live.ts:20`); `current = open.find(currentId) ?? open[0]` (l.293) | — | — | — | `phone.test.tsx:355` |
| MGR-APPR-CARD-HEAD | kind chip + time | `CardHead` l.79-94 | discount: `trail.k.discount` "Discount"/"رعایت"; else `r.chip ?? r.title` (`alert.<kind>.name`) | — | — | `phone.test.tsx:69,319` |
| MGR-APPR-CARD-TITLE | `h2`: "Discount on {bill}" or alert title; variance: "Cash difference · {name}" | l.104, 135 | `appr.discount` "Discount on {n}"/"{n} پر رعایت"; `appr.variance` | — | h2 800 22px (`staff-05-desk.css:409`) | `phone.test.tsx:69,182` |
| MGR-APPR-CARD-AMT | amount `ph-amt` ("− Rs 571" for discount; "Short/Extra Rs n" for variance) | `amount_minor` | `shift.short` "Short"/"کم", `shift.over` "Extra"/"زیادہ" | — | 800 44px (`staff-05-desk.css:411`) | `phone.test.tsx:69,182`; `E:05-golden-day.spec.ts:906-910` |
| MGR-APPR-CARD-FACTS | item, Bill now → after, replaces, Reason · %, payment of, paid by, note, asked by, today's discounts | `withRequestFacts` (request-note) | `appr.bill_total` "Bill {n} → {m}"; `appr.reason` "Reason"/"وجہ"; `appr.asked_by` "{n} asks · Counter 1 kiosk · {t}"; `appr.history` | — | `.dk-kv.dk-u4-small` 15 px (`u4.css:36`) | `phone.test.tsx:69,88,302,339,365,373`; `E:05-golden-day.spec.ts:739-760` |
| MGR-APPR-CARD-NO | No button (start) | `r.no` | `appr.reject` "Say no"/"انکار"; accept kinds `answer.decline` (**ur: EN fallback**); variance `appr.dispute` "Dispute"/"اعتراض" | `choose(r, r.no)` | `.ph-acts` grid `1fr 1.4fr` (`staff-05-desk.css:412`); `.tk-btn--lg` 64 | `phone.test.tsx:157` |
| MGR-APPR-CARD-YES | Yes button (end, ok tone) | `r.yes` | `appr.approve` "Approve"/"منظور کریں"; `answer.accept`; variance `appr.signoff` "Sign off"/"منظور کریں" | money kind → PIN step; else `send(…,'session')` | 64 | `phone.test.tsx:111,201`; `E:05-golden-day.spec.ts:716` (`.ph-acts .tk-btn` nth 0/1) |
| MGR-APPR-PIN-TITLE | "Your PIN to approve" / "{name}, enter your PIN to reject" | l.397 | `appr.pin` / "منظوری کے لیے اپنا PIN"; `answer.pin_title_reject` (**ur: EN fallback**) | — | — | `phone.test.tsx:111,157` |
| MGR-APPR-PIN-DOTS | ≥ 4 dots | `pad.length()` | aria `pin.digits` | — | 18 px dots (`staff-05-desk.css:413-415`) | `phone.test.tsx:111` |
| MGR-APPR-PIN-KEYS | 1–9, ✓ (empty until `PIN_MIN = 4`), 0, ⌫ | `PinPad` (`C:alerts/answer.ts:26`) | ⌫ aria `pin.delete` "Delete"/"مٹائیں"; ✓ aria = yes/no label | digit / submit `send(…,'pin')` | `.tk-keypad` 3 cols, keys min-h 64 (`staff-02b-tk-6b.css:93-94`); ✓ green when enabled (`u4.css:44`) | `phone.test.tsx:111,126,168`; `E:05-golden-day.spec.ts:717-721` (`.dk-u4-pinok`) |
| MGR-APPR-PIN-ERR | hub's message; lock icon when locked | `settle` l.339-347 | hub text | keys off when locked | — | `phone.test.tsx:134,147` |
| MGR-APPR-OFFLINE | offline hint, both buttons off | `link.isUp()` | `answer.error.offline` "No connection to the hub — try again."/"ہب سے رابطہ نہیں — دوبارہ کوشش کریں۔" | — | — | `phone.test.tsx:215` |
| MGR-APPR-MINI | one-line card of each other request | `MiniCard` | variance sub `billing.desk.variance_short_sub/extra_sub` | `pick(id)` → full card | `padding 12px 16px` (`u4.css:41`); a `button` (whole card target) | `phone.test.tsx:95` |
| MGR-APPR-EMPTY | ✓ + "No requests waiting." | — | `requests.empty`, `requests.empty_sub` (**ur: EN fallback**) | — | — | `phone.test.tsx:103` |

---

### 4. AnswerSheet + PinStep (bottom sheet over any phone screen)

#### 4.1 Tree
`C:alerts/AnswerSheet.tsx:168` → `Dialog sheet` (`C:alerts/ui.tsx:598-…`, `.scrim.scrim--sheet > .dlg`) →
- detail: `.dlg__h` [`span.tcode`, `.dlg__t` (`Tags`, `h2#dt`, `FromLine` + waiting `Tag`), `CloseX`] · `.dlg__body` [`Facts` (`.facts > .fact`… incl. `RequestFactsLine`, Reason, `VoidFacts`), `Msg` offline/error, `.ro.ro--result` (closed), `.ro` shared / elsewhere / read-only] · `.acts` [`button.btn.btn--tone` No, `button.btn.btn--primary` Yes] or `button.btn--block.btn--lg` Close · `p.muted.pinboth` (void) (l.344-424)
- pin: `PinStep` (`C:alerts/PinStep.tsx:103-164`): `.dlg__h` [Back, grow, CloseX] · `Msg` · `.pin` [`h2.pin__t`, `p.pin__s`, `PinKeys` (`.pin__dots`, `p.pin__err`, `.pin__keys` 3×4: digits, Delete, 0, primary action), `p.pin__help`]
- done: `.done[role=status]` (`Ring` 110, `strong#dt`, request line) (l.315-325), closes after `DONE_MS = 1_500` (l.47, 243).

#### 4.2 Elements
| ID | Shows | Source | States / text | Tap | Size | Pinned by |
|---|---|---|---|---|---|---|
| MGR-SHEET-NO / -YES | Reject / Approve (or Decline / Accept; Running late: "Wait" / "Send what's ready") | `decisionsOf(row)` l.54-58; `slipLabels` l.73-77 | `answer.reject` "Reject"/"رد کریں"; `answer.approve` "Approve"/"منظور"; `answer.accept`/`decline` (**ur: EN fallback**) | money kind (`needs_pin==='always'`) → PIN; else session answer | `.acts` grid `1fr 1.4fr`, buttons min-h 72 (`pulse-staff.css:700-701`), phone 64 (`pulse-02.css:394`) | `E:05-manager-qa24-a.spec.ts:75-104`; `E:05-manager-qa22.spec.ts:75-101` |
| MGR-SHEET-SHARED | money card on an `everyone` device: no buttons | `sharedMoney` l.224 | `answer.approve_on_listed` (**ur: EN fallback**) | Close | — | `AnswerSheet.test.tsx` |
| MGR-SHEET-RESULT | closed while open → result line, buttons off | `closed` l.312-313, 375-380 | `closedText(...)` | — | — | `AnswerSheet.test.tsx` |
| MGR-PIN-TITLE | "{name}, enter your PIN to approve/reject" | l.329 | `answer.pin_title_approve`/`_reject` (**ur: EN fallback**) | — | — | `AnswerSheet.test.tsx` |
| MGR-PIN-KEYS | 3×4 pad; last key = primary (Approve/Reject) enabled at ≥ 4 digits; ghost-tap guard 400 ms | `PinKeys` l.19-100, `guardMs={400}` l.158 | `pin.delete` | digit / submit | `.pin__keys` 3 × 104 px cols, keys min-h 64 (`pulse-staff.css:718-719`); `--96` variant (`pulse-staff.css:879`) unused here (narrow=false) | `pin-ghost.test.tsx` |
| MGR-PIN-HELP | "Your PIN is not kept." | l.337 | `answer.pin_not_kept` / "آپ کا PIN محفوظ نہیں رکھا جاتا۔" | — | 14 px (`pulse-staff.css:725`) | — |
| MGR-PIN-NOTSAVED | NETWORK during answer → "Not saved · try again" in pin error (or detail message) + warn toast | `settle` l.271-278 | `answer.not_saved` "Not saved · try again"/"محفوظ نہیں ہوا · دوبارہ کوشش کریں" | Approve can be sent again | — | `answer-not-saved-qa21.test.tsx:29`; S01d QA21-22 (l.80) |
| MGR-SHEET-DONE | "Approved" / "Rejected" ring | l.315-325 | `answer.done_approved`/`_rejected` (**ur: EN fallback**) | auto-close 1.5 s | Ring 110 | `answer-late-qa24.test.tsx:35` |

---

### 5. Inbox on the phone — `#/inbox`

Tree: `C:alerts/Inbox.tsx:160` → `main.body.body--two[onPointerDownCapture=startHold]` → offline `.body__full > .msg.c-danger` · `section.lcard` Open (`OpenCard`s, held order) · `section.lcard` Today (`RowCard`s, `ForGroup`s, Load more). Phone: sections flattened, headers hidden (`pulse-staff.css:919-927`).

| ID | Shows | Source | Text | Tap | Pinned by |
|---|---|---|---|---|---|
| MGR-INBOX-OPEN | open action/urgent rows, action first then newest; order held 1 s after a tap (`INBOX_HOLD_MS = 1_000` l.44) | `inboxSections` l.91-118 | `alerts.open` | `tap` | `inbox-hold-qa19.test.tsx:22` |
| MGR-INBOX-TODAY | header follows business day | `todayHeader` l.18-22 | `alerts.today` "Today"/"آج"; `alerts.today_business(_closed)` | — | `inbox-business-day-qa21f.test.tsx`; `E:05-manager-qa23.spec.ts:84-110` |
| MGR-INBOX-RO | requests the hub says this person can't answer drawn read-only | `readOnly` prop `StaffApp.tsx:1236` | — | — | `inbox-qa18.test.tsx` |
| MGR-INBOX-EMPTY / OFFLINE | `alerts.empty` "Nothing needs you right now."/"ابھی آپ کے لیے کچھ نہیں۔"; `alerts.offline_since` | — | — | `Inbox.test.tsx` |

---

### 6. Manager home — `#/manager` (`ManagerHome`)

#### 6.1 Tree
`ManagerRoute` (`C:desk/manager/ManagerRoute.tsx:60-156`; requests = `views.filter(open && can_answer).map(requestOf)` l.147) → `ManagerHome` (`C:desk/manager/ManagerHome.tsx:63`) → `MgrRoot` (`div.dk-root.dk-root--kiosk.dk-mgr`, offline `div.tk-banner.tk-banner--danger`, `parts.tsx:62-77`) → `main.dk-page.dk-u3-col` (l.210):
`div.dk-h` [`h1`, `DaySub p`] · `LoadFailed` · `div.dk-grid4` (4 × `div.dk-kpi`) · `div.dk-grid3` (`button.dk-tool` × n: `span.ic`, `b`+`small`, chip, fwd icon) · requests `div.dk-card` [`h2` (shield, title, `span.tk-chip.tk-chip--brand`), `div.dk-kv[data-req]` × n, `div.tk-hint` or `button.tk-btn--lg.tk-btn--primary`] · `span.grow` · `div.dk-zone` [`h2`, `p`, `div.row` (blockers chip, Close the day… button)] or Start day row.
**No phone-specific CSS exists for `.dk-grid4` (4 cols, `staff-05-desk.css:337`), `.dk-grid3` (3 cols, l.336) or `.dk-tool` (min-h 96, l.342); grep for `@media`/`.phone` rules on these classes finds none.** Page scrolls (`.dk-root.dk-mgr > .dk-page {overflow-y:auto}` `K:staff-05-desk-qa19.css:7`).

#### 6.2 Elements
| ID | Shows | Source | Text (en / ur) | Tap | Size | Pinned by |
|---|---|---|---|---|---|---|
| MGR-HOME-TITLE | "Manager tools" + day line | `xReport` → `DaySub` (`parts.tsx:50-60`) | `mgr.title` "Manager tools"/"مینیجر ٹولز"; `today.sub` "Day {d} · live · nothing is closed yet"; `today.closed` "Closed · {d} · {n} · nothing can change" | — | h1 800 32 (`staff-05-desk.css:321`; ur 28) | `manager-home.test.tsx:73,79`; `closed-day-qa21f.test.tsx:39` |
| MGR-HOME-KPI-NET / -CARD / -OPEN / -DISC | Sales after returns (+ bills paid), Card, Still open (+ "{n} bills"), Discounts (+ count · See who gave them) | `data.today()` (X report) | `today.net`, `today.bills`, `shift.card`, `today.open`, `mgr.bills_n`, `today.disc`, `today.see_trail` | none (text only) | `.dk-kpi` money 800 34 (`staff-05-desk.css:340`) | `manager-home.test.tsx:73` |
| MGR-HOME-TOOL-TODAY | Today so far | `can.today` | `mgr.today` / `mgr.today_sub` | → `#/reports` | `.dk-tool` min-h 96 | `manager-home.test.tsx:91,105` |
| MGR-HOME-TOOL-TRAIL | Money trail + count chip | `data.moneyTrail().length` (only with `can.trail`) l.70-82 | `mgr.trail` / `mgr.trail_sub` | → `#/trail` | — | `manager-home.test.tsx:119`; `E:05-golden-day.spec.ts:3755-3762` |
| MGR-HOME-TOOL-SHIFTS | Shifts + "{n} open" warn chip | `today.shifts.filter(open)` | `mgr.shifts`, `mgr.shifts_sub`, `mgr.open_n` | → `#/day-close` | — | `manager-home.test.tsx:91` |
| MGR-HOME-TOOL-DAYS | Closed days | `can.days` | `mgr.days`, `mgr.days_sub` | → `#/days` | — | — |
| MGR-HOME-TOOL-VERIFY | To verify + warn chip count (> 0) | `data.toVerify('unverified').length` | `mgr.verify`, `mgr.verify_sub` | → `#/to-verify` | — | `manager-home.test.tsx:91` |
| MGR-HOME-TOOL-AUDIT/DEVICES/TEST | Activity log, Devices, Test alert | `can.*` | `mgr.audit`, `mgr.devices`, `alerts.nav.test` | → `#/audit`, `#/devices`, `#/test-alert` | — | `manager-home.test.tsx:91,105` |
| MGR-HOME-REQ-CARD | "Requests" + count; one `div.dk-kv[data-req]` per request: title, reason, who · time, facts line, amount | `requestOf` (`ManagerRoute.tsx:43-58`), `RequestFactsLine`, `cardAmountText` | `appr.title`; `appr.discount`; reason keys `disc.r.*` | rows not tappable | — | `manager-home.test.tsx:110`; `manager-qa17.test.tsx:8,17`; `E:05-golden-day.spec.ts:729-737` (`[data-req]` contains the same facts) |
| MGR-HOME-REQ-ANSWER | on a listed device: "Answer" → `answerPath` (`/approve` on phone); on a shared kiosk the hint instead | `answerPath = p.shared === false ? …` l.137, 172-182 | `close.fix.answer` "Answer"/"جواب دیں"; `mgr.answer_phone` | → `#/approve` | `tk-btn--lg` 64 | `manager-home.test.tsx:128`; S05 F25/QA-28 (l.1235, 1258) |
| MGR-HOME-ZONE | red End of day card | `nBlock = blockers(dayCheck)` (`day-check.ts:77`) | `mgr.zone` "End of day"/"دن کا اختتام"; `mgr.zone_p`; `mgr.blockers` "{n} things to finish first"/"پہلے {n} کام ختم کریں" (singular via `singularFor`) | — | `.dk-zone` (`staff-05-desk.css:347-350`) | `manager-home.test.tsx:138,148` |
| MGR-HOME-CLOSE | "Close the day…" | `can.close` | `mgr.close_day` / "دن بند کریں…" | → `#/day-close`; off offline (`off(closeOff)`) | `tk-btn--lg dk-u3-zonebtn` (`u3.css:20`) | `manager-home.test.tsx:138,170` |
| MGR-HOME-STARTDAY | Start day when the day is closed (zone hidden) | `p.dayOpen === 'closed'` l.240 | (StartDayButton) | Start day | — | `manager-home.test.tsx:154` |
| MGR-HOME-OFFLINE | danger banner "Hub offline — no money can be taken. Bills show as of {t}." + do-line | `MgrRoot` | `shell.offline.banner`, `shell.offline.do` | — | banner min-h 64 | `manager-home.test.tsx:170` |
| MGR-HOME-FAILED | "Bills didn't load · Try again" (not shown for `BUSINESS_DAY_NOT_OPEN`) | `loadFailed` `parts.tsx:105-108` | `desk.failed`, `desk.retry` | reload | — | `manager-home.test.tsx:161` |

---

### 7. To verify — phone `#/to-verify` (`PhoneToVerify`) and desk `ToVerify`

#### 7.1 Tree (phone)
`PhoneRoute` → `PhoneToVerify` (`C:desk/devices/PhoneToVerify.tsx:41`) → `div.dk-root.dk-root--phone.dk-u4-phone[data-phone="verify"]` → `PhoneTop` (no Back; tray count null → no badge) · `div.ph-b` [offline hint · failed hint + Try again · empty card · `div.ph-card.dk-u4-gap8[data-payment]` × n: row (wallet `Chip` + time) · row (`b.dk-u4-bill` token, `span.ph-amt.dk-u4-amt30`) · `span.mono.dk-u4-ref` · `div.ph-acts.dk-ver-acts(.is-done)` [Not received `tk-btn`, Matched `tk-btn--ok`, `span.dk-ver-done` result chip]] · `NotReceivedDialog`.
Desk (≥ 761 px): `ToVerify` (`C:desk/manager/ToVerify.tsx:21`) `table.dk-tbl` (8 cols) in `.dk-u3-scroll` + side card `.dk-side.dk-u3-side440`.

#### 7.2 Elements
| ID | Shows | Source | Text (en / ur) | Tap | Size | Pinned by |
|---|---|---|---|---|---|---|
| MGR-VERIFY-TOP | "To verify" · "{n} to verify · {m}" (waiting only) | `waiting` l.87-88, 94 | `ver.title` "To verify"/"تصدیق باقی"; `ver.total` "{n} to verify · {m}"/"{n} باقی · {m}" | tray → `#/inbox` | bar 64 | `phone.test.tsx:419` |
| MGR-VERIFY-LIST | cards newest first, then payment id | `api.toVerify({state:'unverified', cursor})` pages ≤ `MAX_PAGES = 20` (l.22, 50-65); `cardOrder` l.39 | — | — | `.ph-b` scrolls (`u4.css:32`) | `phone.test.tsx:451`; S05 QA23-12 (l.57) |
| MGR-VERIFY-ROW-WALLET | wallet chip + time | `walletText` | `qr.w.easypaisa`/`jazzcash`/`bank` | — | chip 14 px | `phone.test.tsx:419` |
| MGR-VERIFY-ROW-BILL / -AMT / -REF | token (`idName`), amount 30 px, reference mono 16 px | row | — | — | `u4.css:51-53` | `phone.test.tsx:419` |
| MGR-VERIFY-ROW-NOTRECV | "Not received" at the **start** | — | `ver.not_btn` "Not received"/"نہیں ملا" | opens `NotReceivedDialog` | `.ph-acts.dk-ver-acts {display:flex; justify-content:space-between; gap:48px}`, buttons `flex:0 0 auto; padding-inline:10px` (`K:staff-05-desk-qa24.css:6-7`); min-h 56 | `E:05-manager-qa24-b.spec.ts:128-146` (390, 360, 1568: N before M, ≥ 48 px apart, at row start/end); S05 QA24-17 (l.19) |
| MGR-VERIFY-ROW-MATCHED | "Matched" at the **far end** | — | `ver.tick` "Matched"/"مل گیا" | `verifyPayment {verified}` | same | same + `E:05-manager-qa23.spec.ts:243-275` |
| MGR-VERIFY-ROW-DONE | answered card **stays in place**; buttons kept hidden + inert, result chip on top | `answered` map l.49, `shownToVerify` l.90 (`C:desk/data/to-verify-shown.ts:17-27`); CSS `.dk-ver-acts.is-done > .tk-btn {visibility:hidden}`, `.dk-ver-done {position:absolute; inset:0}` (`K:staff-05-desk-qa23.css:4-6`) | `ver.matched` "Matched"/"مل گیا"; `ver.not` "Not received"/"نہیں ملا" | none (`aria-hidden`, `tabIndex -1`) | row keeps height | `phone.test.tsx:436`; `to-verify-qa25.test.tsx:123,137`; `E:05-manager-qa23.spec.ts:266-272` (next row's Matched x/y unchanged after 800 ms) |
| MGR-VERIFY-OFFLINE | "Hub offline — payments are off until it's back"; buttons off | `p.online` | `pay.why.offline` | — | — | `phone.test.tsx:480` |
| MGR-VERIFY-FAILED | load failed: "Not paid — nothing was taken" + "Try again (same payment, never twice)" (the pay panel's strings, reused) | l.102-109 | `pay.err.title`, `pay.err.retry` | reload | — | — |
| MGR-VERIFY-ERRTOAST | Matched/Not received refused → toast (`pay.err.title`, or `errors.PERMISSION_DENIED` for `own_payment`) | l.79-83 | — | — | — | — |
| MGR-VERIFY-EMPTY | ✓ "To verify" / "0 to verify · Rs 0" | l.111-116 | `ver.title`, `ver.total` | — | — | — |
| MGR-NR-DLG | "Not received — {amount} by {wallet}?", consequence line, reason chips (3), note field (required for Other), Cancel / Not received | `NotReceivedDialog` (`C:desk/manager/parts.tsx:159-211`); `NOT_RECEIVED_REASONS` | `desk.nr.title`; `desk.nr.what` / `what_after` / `what_any`; `desk.nr.why`; `desk.nr.reason.not_in_account` "Not in the account"/"اکاؤنٹ میں نہیں آیا", `.wrong_amount`, `.other`; `common.cancel`; `ver.not_btn` | confirm → `verifyPayment {not_received, reason_code, note?}` | `.tk-dlg.dk-u3-dlg680` (width 680, `u3.css:35`; `.tk-dlg` fixed, `top:max(24px,8vh)`, `staff-05-desk-s2.css:17`) | `phone.test.tsx:461`; `E:05-golden-day.spec.ts:919-935` (`[data-not-received]`, `#dk-nr-note`, `.tk-btn--danger`) |

Desk-only differences (phone never shows them): "· from {day}" for carried rows (`ToVerify.tsx:110-118`, `ver.from`), first waiting row `tr.is-sel`, side totals by wallet + `ver.carry`, live reload on bill frames (`useLiveReload`, l.36). **PhoneToVerify has no live reload subscription and does not show `from_business_date`.**

---

### 8. Money trail — `#/trail` (`MoneyTrail`)

Tree: `MgrRoot` → `main.dk-page` → `div.dk-main` [`div.dk-h` (`Back`, `h1`, `p` = `trailSub(day)`), `LoadFailed`, `div.dk-filters` (12 buttons), `div.dk-u3-scroll > table.dk-tbl` (7 cols)] + `div.dk-side.dk-u3-side420` (`div.dk-card` By person) (`C:desk/manager/MoneyTrail.tsx:143-237`). No phone CSS for `.dk-main/.dk-side` side-by-side layout or the 7-column table on this page (`.dk-side.dk-u3-side420 {width:420px}` `u3.css:12`).

| ID | Shows | Source | Text | Tap | Size | Pinned by |
|---|---|---|---|---|---|---|
| MGR-TRAIL-BACK | "← Manager tools" | `Back` `parts.tsx:79-86` | `mgr.title` | → `#/manager` | `tk-btn--lg` 64 | — |
| MGR-TRAIL-SUB | "Every money change · today: …" / "· 11 Dec, closed: …" | `data.trailDay()`; `trailSub` l.82-85 | `trail.sub`, `trail.day_today`, `trail.day_closed` | — | — | `manager-qa22.test.tsx:48,58` |
| MGR-TRAIL-FILTER-* | All · Flags · Discount · Free item · Void · Reopen · Returns · Payment removed · Service charge · Advances · Cash difference · Drawer opened | `FILTERS` l.22-35 | `trail.all`, `trail.flags`, `trail.k.*`, `trail.f.*` | `setFilter` (client-side) | `.dk-filters button` min-h 48 → 56 (`qa5-sizes.css:71`), wrap | `trail-verify.test.tsx:57,71,91` |
| MGR-TRAIL-ROW | time · what (+ ⚑ flags) · bill/"To {name}" · amount (− for comp removed) · reason (+ note) · asked by (name/device) · approved by or "no approval needed" | `data.moneyTrail()`, `data.moneyFlags()` (flag joins by bill+time l.107-114) | `trail.col.*`; `trail.self` | none | `.dk-tbl td {height:60px}` (`staff-05-desk.css:369`) | `trail-verify.test.tsx:46`; `manager-qa21.test.tsx:62,67`; `manager-qa22.test.tsx:31,37` |
| MGR-TRAIL-BYPERSON | name · count; one line per kind with sum (kinds never netted) | `byPerson` l.119-135 | `trail.by_person` | none | — | `trail-verify.test.tsx:112`; `manager-qa19.test.tsx:118` |

---

### 9. Today so far — `#/reports` (`TodaySoFar`)

Tree (`C:desk/manager/TodaySoFar.tsx:288-309`): `MgrRoot` → `main.dk-page.dk-u3-col` → `div.dk-h` [`Back`, `h1` + `DaySub`, Print button (open day only)] · `LoadFailed` · `div.dk-grid4` (4 KPIs) · `div.dk-grid2.dk-u3-g3` (3 cols, `u3.css:23`): By how · Discounts/Free/Voids/Reopens (+ Not received, See who gave them) · Open now (`dk-u3-span2`, 2-col `dk-u3-two` list) · Shifts (+ petty, petty in, advances, given back, cash to safe) · PRA.

| ID | Shows | Source | Text | Tap | Pinned by |
|---|---|---|---|---|---|
| MGR-TODAY-PRINT | Print (hidden on a closed day) | `data.printToday()` → `followReport` (toasts "Sent to…", then "Printed"/"Not printed") | `today.print`; `billing.report.printed*`, `stage.not_printed` | PrintReport x_report; offline → toast `tables.toast.needs_hub` | `manager-home.test.tsx:288,300,353`; `closed-day-qa21f.test.tsx:31` |
| MGR-TODAY-KPI-* | Sales after returns · Bills paid · Average bill (+ formula) · Still open (+ bills) | `data.today()` | `today.net/bills/avg/open`, `billing.report.per_bill` (**ur: EN fallback**) | — | `manager-home.test.tsx:197,244` |
| MGR-TODAY-BYHOW | per method (+ "to verify" note, change given / count), Total | `v.by_mode` | `today.by_how`, `pay.cash`, `today.change`, `bill.total` | — | `manager-home.test.tsx:197,266` |
| MGR-TODAY-DISC | discounts / free / voids / reopens (+ wallet not received) + See who gave them | `v.discounts…` | `today.disc/free/voids/reopens`, `desk.s5.wallet_not_received`, `today.see_trail` | → `#/trail` | `manager-home.test.tsx:197,288` |
| MGR-TODAY-OPEN | every open bill: id · opened time · "Open too long" chip | `v.open.rows` | `today.open_list`, `today.open_long` | none | `manager-home.test.tsx:197,276` |
| MGR-TODAY-SHIFTS / PRA | shifts with open chip / Short / Extra / not received; petty lines; PRA counts or "Not needed" | `v.shifts`, `v.petty…`, `v.fiscal` | `today.shifts`, `today.petty`, `today.fiscal_v`, `desk.fiscal.not_needed` | — | `manager-home.test.tsx:197,213,224,339` |

Live: re-reads on bill/shift frames and reconnect (`useLiveReload` l.35-37; `ManagerRoute.tsx:104-112`) — `manager-home.test.tsx:321`.

---

### 10. Close the day — `#/day-close` (`DayClose`, `day-check.ts`)

#### 10.1 Tree
`C:desk/manager/DayClose.tsx:80`. Three bodies:
- done (l.176-220): `main.dk-page.dk-u3-center > div.tk-empty.dk-u3-w720` [icon, `b` "Day {d} closed · DR-nnnn", `p` printing/printed line `[data-z-print]`, row: Closed days, Print again].
- last closed, between days (l.224-253): `div.tk-empty[data-day-closed-view]` [lock icon, `b` "Close the day · {label}", `DaySub`, row].
- checklist (l.455-536): `MgrRoot` → `main.dk-page` → `div.dk-main` [`div.dk-h` (`h1` "Close the day · {d}", `p`), `LoadFailed`, `CheckLine` × rows (`div.dk-check.dk-check--{ok|bad|warn}[data-check-row]` + sub rows `div.dk-sub`), msg banner, `span.grow`, zone (`div.dk-zone` with `label`+`input#dk-close-word`, `button.tk-btn--xl.tk-btn--block.tk-btn--danger`) or the disabled "Close the day · {n} to fix"] + `div.dk-side.dk-u3-side480` (Today so far card, only while not ready) + dialogs (`[data-kitchen-carry-dlg]`, `CarryDialog`).
Phone CSS: `@media (max-width:720px)` the side card stacks under the checklist (`K:staff-05-desk-qa22.css:4-7`). No `Back` button on this page (header has none).

#### 10.2 Elements
| ID | Shows | Source | States / text | Tap | Size | Pinned by |
|---|---|---|---|---|---|---|
| MGR-CLOSE-TITLE | "Close the day · {d}" ("12 Dec · DR-0003" on a same-date day) | `dayHeader(today)` l.139 | `close.title` "Close the day"/"دن بند کریں"; `close.sub` | — | h1 32 | `manager-qa22.test.tsx:83`; `E:05-manager-qa22.spec.ts:111-130` |
| MGR-CLOSE-ROW-* | rows in order: voids(requests) · shifts · diffs · unbilled · kitchen_unfired · kitchen · card · verify · fiscal | `checkRows` (`day-check.ts:45-75`) over `data.dayCheck()` + hub 409 lists | titles/subs: `billing.day_close.requests_waiting`, `close.voids_ok/_bad`, `close.shifts*`, `close.diffs*`, `close.unbilled*`, `billing.day_close.kitchen*`, `billing.card_check.title/bad/ok`, `close.verify`, `close.verify_warn`, `close.fiscal*` | — | `.dk-check` min-h 76 (58 inside `.dk-main`, `staff-05-desk.css:353,455`), ur 64 | `day-close.test.tsx:47,225,254,329,339`; `E:05-golden-day.spec.ts:3169-3184, 3395-3404, 3615-3618` |
| MGR-CLOSE-FIX-OPEN | requests row: list + "Open" | l.339-351 | `close.fix.open` "Open"/"کھولیں" | → `#/requests` | `.dk-u3-fix` 56 (`qa6-phone.css:29-30`) | `day-close.test.tsx:68` |
| MGR-CLOSE-FIX-SHIFT | per open shift: "Close this shift" | l.352-378 | `close.fix.close_shift` | own → `#/shift`; other → `#/shift?shift_id=` | 56 | `day-close.test.tsx:68,79,241` |
| MGR-CLOSE-FIX-ANSWER | per difference: "Answer" | l.379-400 | `close.fix.answer` | → `#/requests` (**not** `/approve`) | 56 | `day-close.test.tsx:68` |
| MGR-CLOSE-UNBILLED | bills with due + open time, held-round line, "Carry to tomorrow" once hub named them | l.401-430 | `close.fix.carry`; `held.dayclose` | opens `CarryDialog` | — | `day-close.test.tsx:85,210,273,440`; `E:05-manager-qa22.spec.ts:111-130` (Carry free to tap at 390) |
| MGR-CLOSE-KITCHEN | unfired paid orders + Carry (confirm); kitchen still working list (≤ `KITCHEN_SHOWN = 8`, "+N more") + tick | l.288-337, `KITCHEN_SHOWN` l.77 | `billing.day_close.kitchen_carry*`, `kitchen_tick` "I checked with the kitchen"/"میں نے کچن سے چیک کر لیا" | tick / confirm | — | `day-close.test.tsx:329,346,356,375,384`; `E:05-golden-day.spec.ts:3150-3190` |
| MGR-CLOSE-COUNT | per card method: name · POS total · Slip total input · **Save** · status slot · note (when diff) | `CardRow` l.612-716; `data.recordCardSettlement` | `billing.card_check.pos` "POS total", `.typed` "Slip total", `.save` "Save"/"محفوظ کریں", `.saving` "Saving…", `.match` "Matches"/"مل گیا"; `shift.short/over`; `desk.card.whole_rupees`; `billing.sheet.note`, `billing.sheet.write_why` | blur / Enter / Save → record (diff needs note) | input 140 px, 22 px font (`u3.css:42-43`); Save = `SteadyLabel` one width (`staff-05-desk-qa25.css:6-9`); status slot `flex:0 0 220px`, **150 px on phone** (`qa25.css:14-16`) | `day-close.test.tsx:121,141,171,189,262,494`; `E:05-manager-qa25.spec.ts:70-110` (1568 and 390: Save never moves ±1 px; "Matches" after Save on its line); S05 QA25-11 (l.14) |
| MGR-CLOSE-WORD | "Type CLOSE to confirm" input | `typed` (upper-cased, `maxLength 5`) l.487-490 | `close.confirm` / "تصدیق کے لیے CLOSE لکھیں" | — | 800 26 mono (`u3.css:44`) | `day-close.test.tsx:393`; `E:05-golden-day.spec.ts:3413-3415, 3650-3652, 3797-3799` |
| MGR-CLOSE-BTN | ready: "Close day {d} · print day report" (enabled only when typed `CLOSE`, online); not ready: "Close the day · {n} to fix" (`aria-disabled`) | `bad` l.137; `closeDay` l.141-174 | `close.btn` / "دن {d} بند کریں · رپورٹ پرنٹ"; `close.btn_off` / "دن بند کریں · {n} ٹھیک کرنا باقی" | CloseBusinessDay | `tk-btn--xl` 72, full width | `day-close.test.tsx:47,393,468`; `E:05-golden-day.spec.ts:3403-3404` |
| MGR-CLOSE-SIDE | Today so far mini card (net, bills, card, still open) — only while not ready | l.506-531 | `today.*`, `shift.card` | — | stacks under checklist ≤ 720 px | `E:05-manager-qa22.spec.ts:111-130` (main width > 300, card below main) |
| MGR-CLOSE-DONE | "Day {d} closed · DR-nnnn", printing → printed / not printed line, Closed days, Print again | `done` + `followDocument` z print l.95-112 | `close.done_t`, `close.done_p`, `billing.dayclose.report_printed/_not_printed`, `days.title`, `done.reprint` | → `#/days`; `printDay` | `tk-btn--lg` | `day-close.test.tsx:393,415`; `day-starts-qa12.test.tsx:22` |
| MGR-CLOSE-CLOSEDVIEW | between days: read-only last closed day + Closed days + Print again | `today.closed` l.224 | `close.title`, `today.closed` | as above | — | `closed-day-qa21f.test.tsx:45`; `E:05-golden-day.spec.ts:3467-3480` |
| MGR-CARRY-DLG | "Carry {n} orders to tomorrow", reasons (3), note for Other, Cancel / Carry | `CarryDialog` l.719-767 | `close.carry_t`, `close.carry_r` "Still eating", `billing.dayclose.reason.*` | `data.carryOver` | `.tk-dlg.dk-u3-dlg680` | `day-close.test.tsx:85` |

---

### 11. Closed days — `#/days` (`ClosedDays`)

Tree (`C:desk/manager/ClosedDays.tsx:70-133`): `MgrRoot` → `main.dk-page.dk-u3-col` → `div.dk-h` [`Back`, `h1`, `p`] · `LoadFailed` · `div.dk-u3-scroll` [`table.dk-tbl` 8 cols, `tr.is-sel` on the tapped row, Printed cell `button.dk-u3-cell`; `DayReport` (`section.dk-card[data-day-report][data-day-report-no]` → `ReportBody` from `C:billing/ReportsScreen`); "Load older" `tk-btn--block`].

| ID | Shows | Source | Text | Tap | Pinned by |
|---|---|---|---|---|---|
| MGR-DAYS-ROW | day ("12 Dec · DR-0003" when shared date), DR no., sales, cash, card, cash diff chip, closed by, printed | `data.closedDays(cursor)` (cursor pages; later pages dedupe by z_no, mark `latest:false`) | `days.col.*`; `days.title` "Closed days"/"بند دن"; `days.sub` | row → `setSel(i)` opens its report below (by DR no.) | `manager-home.test.tsx:372,384,394`; `manager-qa22.test.tsx:97` |
| MGR-DAYS-PRINT | ✓ / Print on… (failed) / … (waiting) / Print again | `row.print` | `done.print_to`, `done.reprint` | `printDay` (only `latest`, else toast `billing.report.older_z` (**ur: EN fallback**)) | `manager-home.test.tsx:384` |
| MGR-DAYS-REPORT | the selected DR body | `zReportByNo(date, z_no)`, keyed on shell api only | (billing report strings) | — | `manager-qa19.test.tsx:73`; S05 QA19-2 (l.206) |
| MGR-DAYS-OLDER | Load older | `next_cursor` | `billing.report.older` "Load older"/"پرانے دکھائیں" | `load(next)` | — |

---

### 12. Floor card stack on the phone — `#/tables` + table sheet

Tree: `TableMap` phone branch (`C:staff/tables/map/TableMap.tsx:152-196`) → `div.ph-body` [`div.chipsx` floor chips (`button.chip[aria-pressed]`), `div.chips` (Mine, Food ready `[data-ready]` on phone devices, Open orders), `div.zones` → `Zone` → `Tile`] + `div.phbar` New order (order takers). Banners (§1) sit in flow above it (`phoneCardInFlow` true at phone size). Tile tap → `#/tables/<id>` → `TableSheet` as bottom sheet (`scrim--sheet`, `C:staff/tables/sheet/TableSheet.tsx:255`) with waiting boxes:

| ID | Shows | Source | Text | Tap | Pinned by |
|---|---|---|---|---|---|
| MGR-FLOOR-STACK | the request stack card over the floor (newest on top, +n waiting) | §1 | §1 | Open → table sheet + AnswerSheet on top (deep link) | `E:05-manager-qa25.spec.ts:281-310`; `E:05-manager-qa23.spec.ts:113-128`; `E:05-manager-qa22.spec.ts:75-104`; `deeplink-answer-qa22.test.tsx:210` |
| MGR-FLOOR-COMPBOX | sheet line's `div.wcard.c-brand[data-alert]` "Comp waiting…" + Answer (approver's own device) | `CompWaiting.tsx:39,63-83`; `shell.answerHere` (`StaffApp.tsx:1442-1452`, never a cashier kiosk) | `comp.waiting(_plain)`, `alerts.answer` | `answerHere.open` → AnswerSheet | `E:05-manager-qa23.spec.ts:147-167`; `E:05-manager-qa24-b.spec.ts:44-70` (box gone at once after answer) |
| MGR-FLOOR-VOIDBOX | `div.wcard.c-danger[data-alert]` void waiting + ring + Answer | `C:voids/VoidWaiting.tsx` (~l.83-100) | `void.pending.*`, `alerts.answer` | same | same |
| MGR-FLOOR-BANNER-HOLD | 1 card max; no reorder/move within `TAP_HOLD_MS = 1_000` of any pointerdown; covers no tile/chip/button | `Banner.tsx:35, 212-230, 317-326` | — | — | `E:02b-qa18-phone-banner.spec.ts:225-280`; `Banner.test.tsx:68,76,86` |

---

### 13. Must-keep rules (a redesign may not break these)

| # | Rule | Test (file:line) | Spec row | Code constant / site |
|---|---|---|---|---|
| R1 | Requests this device can act on form **one** stack card, **newest on top**, "+{n} waiting"; never hidden after 6 s; answering shows the next; opened-but-unanswered stays | `request-stack-qa25.test.tsx:129,186,194`; `E:05-manager-qa25.spec.ts:281-310` | S01d QA25-3 (l.30) | `requestStack` `request-stack.ts:13-17`; `STACK_KEY` `Banner.tsx:38`; `StaffApp.tsx:1844` |
| R2 | Stack only for `MANAGER_REQUEST_KINDS` (Running late keeps its own banner); requests waiting at sign-in fold into the summary toast | `request-stack-qa25.test.tsx:160,190` | S01d QA25-3 | `C:alerts/labels.ts:52`; `waitingAtSignIn` `StaffApp.tsx:1844` |
| R3 | Phone: one card max; 1 s tap hold (cards, order and "+n" frozen); "more" bar room kept invisible | `Banner.test.tsx:68,76,86`; `E:02b-qa18-phone-banner.spec.ts:225-280` | S01d #134 (l.116ff), QA19-11 (l.100) | `TAP_HOLD_MS` `Banner.tsx:35`; `cap = single ? 1` l.267; `.abn__more--room` `pulse-staff.css:657` |
| R4 | No card on the request lists (`/requests`,`/approve`,`/inbox`); on other `PHONE_NO_FLOAT` pages only urgent / answer-carrying cards, **in page flow** (never floating) | `phone-urgent-qa19.test.ts:12-45`; `request-stack-qa25.test.tsx:174`; `E:05-desk-qa6-phone.spec.ts:105-127` | S01d QA19-20 (l.102), QA21-32 (l.82); S05 QA5-13 | `PHONE_NO_FLOAT` `StaffApp.tsx:249`, `PHONE_REQUEST_LISTS` l.251, `phoneBannerRows` l.259, `phoneCardInFlow` l.277 |
| R5 | Every card's Open on every Manager page opens Approve / Reject for **that** request (5 kinds) | `E:05-manager-qa24-a.spec.ts:75-104` | S01d QA24-3 (l.35) | `answerableRow` `StaffApp.tsx:1434`; `tap` l.1453 |
| R6 | Late answer: a sheet closed before its outcome never closes the next sheet; on `#/approve` a late outcome never moves the card picked since | `answer-late-qa24.test.tsx:35,63` | S01d QA24-3 | `gone` ref `AnswerSheet.tsx:212,240`; `sentOn` `PhoneApprovals.tsx:297,314-317` |
| R7 | Money kinds answer only through the PIN; digits live in the pad, never React state; cleared after every reply; keys off offline / locked; 4-digit minimum; 400 ms ghost-tap guard | `phone.test.tsx:111-168`; `pin-ghost.test.tsx` | 01d D02 | `PIN_MIN = 4` `answer.ts:26`; `guardMs={400}` `PinStep.tsx:158`; `needs_pin==='always'` `AnswerSheet.tsx:222` |
| R8 | Not saved: NETWORK → "Not saved · try again" in the sheet + warn toast; answer can be sent again | `answer-not-saved-qa21.test.tsx:29` | S01d QA21-22 (l.80) | `AnswerSheet.tsx:271-278` |
| R9 | Shared (`everyone`) device never offers money Approve; Manager home on a shared kiosk shows the hint instead of Answer | `manager-home.test.tsx:128` | S05 F25/QA-28 (l.1235,1258); 05a §3.9 | `sharedMoney` `AnswerSheet.tsx:224`; `answerPath` `ManagerHome.tsx:137`; `StaffApp.tsx:1604-1605` |
| R10 | Phone `#/approve`: oldest = full card, the others mini cards; answered card leaves, next becomes current | `phone.test.tsx:95,126,355` | S05 DU-25 (l.1367) | `devices-live.ts:20`; `PhoneApprovals.tsx:292-294` |
| R11 | To verify: an answered row **stays in its place** with its result (today's and carried alike) until the screen is left; waiting total counts only waiting rows | `to-verify-qa25.test.tsx:75,98,110,123,137`; `phone.test.tsx:436` | S05 QA25-5 (l.11), QA23-12 (l.57) | `shownToVerify` `to-verify-shown.ts:17`; `answered` `PhoneToVerify.tsx:49`, `ToVerify.tsx:38` |
| R12 | To verify: after Matched the next row's buttons don't move (x and y); answered row keeps the buttons' room (hidden, inert) | `E:05-manager-qa23.spec.ts:243-275` | S05 QA23-12 | `K:staff-05-desk-qa23.css:4-6`; `PhoneToVerify.tsx:142-155` |
| R13 | To verify: Not received at the start, Matched at the far end, ≥ 48 px apart at 360/390, both inside the row | `E:05-manager-qa24-b.spec.ts:128-146` | S05 QA24-17 (l.19) | `K:staff-05-desk-qa24.css:6-7` |
| R14 | Phone card order newest first then payment id (no swap on equal time) | `phone.test.tsx:451` | S05 QA23-12 | `cardOrder` `PhoneToVerify.tsx:39` |
| R15 | Not received never on one tap: reason (1 of 3) required, note required for Other; offline off | `phone.test.tsx:461`; `trail-verify.test.tsx:158,178` | S05 R-Q4/QA-25, QA24-12 | `NotReceivedDialog` `parts.tsx:159-211`; `noteReady` (`C:desk/reason-note`) |
| R16 | Card totals: Save never moves (±1 px) while typing short/extra/not-whole-rupees, Saving…, Matches; status after Save on its line | `E:05-manager-qa25.spec.ts:70-110` | S05 QA25-11 (l.14) | `SteadyLabel` `DayClose.tsx:667`; `.dk-cardst` `qa25.css:14-16` |
| R17 | Card total whole rupees only (refused on screen, never stripped); diff needs a note; blur waits for note | `day-close.test.tsx:121,141,171,189` | S05 S1/DB-28, QA-4 F53 | `CardRow` `DayClose.tsx:624-643` |
| R18 | Close the day: every red row + unticked kitchen warning blocks; button off with "{n} to fix"; zone (CLOSE input + button) only when 0; button enabled only on typed `CLOSE` and online | `day-close.test.tsx:47,393,468`; `E:05-golden-day.spec.ts:3174,3376,3403-3404` | S05 DU-24 (l.1366), QA10-8, QA17-19 | `blockers`/`toFix` `day-check.ts:77-79`; `bad` `DayClose.tsx:137`; guard l.142 |
| R19 | Manager home "{n} things to finish first" = same count as day close | `manager-home.test.tsx:138,148` | S05 G-5 | `blockers` `day-check.ts:77` |
| R20 | Close the day on phone: side card stacks under the checklist (≤ 720 px), checklist > 300 px wide, Carry tappable | `E:05-manager-qa22.spec.ts:111-130` | S05 QA22-8 | `K:staff-05-desk-qa22.css:4-7` |
| R21 | Manager pages scroll as the page (`.dk-page` overflow-y auto); shell never scrolls; Closed days report not re-read on shell re-render | `manager-qa19.test.tsx:66,73` | S05 QA19-2 (l.206) | `K:staff-05-desk-qa19.css:7`; `DayReport` effect `ClosedDays.tsx:141-153` |
| R22 | After Start day seen on Close the day → `#/manager`; screens re-read when the day starts; done screen kept until a start | `manager-qa23.test.tsx:54`; `day-starts-qa12.test.tsx:22` | S05 QA23-11 (l.56), QA12-16 | `afterDayStart` `ManagerRoute.tsx:162`; `useDayStarts` l.167 |
| R23 | Manager tab is selected on every Manager sub-page; tab → `#/manager` (phone: `nav a[href="#/manager"]`) | `manager-qa23.test.tsx:39,50`; `E:05-manager-qa23.spec.ts:189-210` | S05 QA23-11 | `screenOfPath` (`C:staff/shell/screens.ts`) |
| R24 | "Between days is no failure": `BUSINESS_DAY_NOT_OPEN` never shows "Bills didn't load" | `closed-day-qa21f.test.tsx:31-56`; `E:05-golden-day.spec.ts:3467-3480` | S05 QA11-8, QA21-F2a | `loadFailed` `parts.tsx:105` |
| R25 | Offline: money actions off (Close the day, Matched/Not received, Print), lists "as of {t}" | `manager-home.test.tsx:170,353`; `trail-verify.test.tsx:210`; `phone.test.tsx:215,480`; `day-close.test.tsx:468` | S05 B12, B03 | `MgrRoot` `parts.tsx:62-77`; `off(...)` sites |
| R26 | Same request facts on every surface (approval card, inbox card, Manager home row, sheet) | `E:05-golden-day.spec.ts:729-737, 911`; `manager-qa17.test.tsx:17` | S05 QA10-3/QA10-4 (l.581-582) | `RequestFactsLine`, `FACT_KINDS` `request-facts.tsx` |
| R27 | Money trail badge = trail row count | `manager-home.test.tsx:119`; `E:05-golden-day.spec.ts:3755-3762` | S05 F19, QA14-10 | `ManagerHome.tsx:74-82` |
| R28 | Phone floors: text ≥ 14 px, targets ≥ 56 px, no text overlap (ur), no floating card on NO_FLOAT routes, no bare input | `E:05-desk-qa6-phone.spec.ts:105-127` | S05 QA5-30 (l.937), QA5-G (l.948) | `qa5-sizes.css`, `qa6-phone.css`, `qa3-mgr.css:6-20` |
| R29 | Waiting box on the sheet disappears at once after Approve / Reject | `E:05-manager-qa24-b.spec.ts:44-70` | S01d QA24-5 | `CompWaiting.tsx`, `VoidWaiting.tsx` |
| R30 | Deep links: a card's Open from any screen lands on its place (table sheet) with Approve / Reject on top; the inbox `?focus=alert:<id>` glows, opens nothing | `deeplink-answer-qa22.test.tsx:210`; `deeplink-*.test.tsx` | S01d §3.13.2, §3.13.5 | `tapAlert` (`C:alerts/deeplink-tap.ts`); `Inbox.tsx:200-218` |

---

### 14. Change budget per element

FREE = CSS only · CHEAP = move to another existing parent / merge, shorten, hide existing text / swap an existing component · COSTLY = new element, data, interaction, state or hub field.

| Element(s) | Budget | Notes (what binds it) |
|---|---|---|
| Manager home grids (`dk-grid4`, `dk-grid3`, `dk-tool` sizes) for 390 | FREE | No phone rules exist; add `@media (max-width:760px)` on `.dk-root.dk-mgr`. Must keep ≥ 56 px targets / 14 px text (R28). Tests query `button.dk-tool` by text + `.tk-chip` (`golden-day:3762`) and `[data-req]`. |
| MGR-HOME-KPI-* reorder / hide sub-lines | FREE (order via CSS) / CHEAP (drop `.sub`) | `manager-home.test.tsx:73` reads four KPIs; check before hiding. |
| MGR-HOME-REQ-CARD rows | CHEAP (move under KPIs, shorten) | `[data-req]` must keep the facts text (R26). Making rows tappable → COSTLY (new interaction; would reuse `tap`/`answerHere.open`, needs a new test). |
| MGR-HOME-ZONE / CLOSE | FREE | `dk-u3-zonebtn`; keep blockers count (R19). |
| Money trail / Today so far / Closed days layout (side columns, 7–8-col tables) at 390 | FREE (stack `.dk-side` under `.dk-main`, as `qa22.css` does for 480) | Tables → cards would be CHEAP-to-COSTLY: CSS `display:block` on `tr/td` is FREE; a card component per row is COSTLY (new markup; `trail-verify.test.tsx`, `manager-home.test.tsx:372-394` query `table` rows). |
| Trail filter chips (12) | FREE (horizontal scroll / wrap) | min-h 56 (R28). |
| Day-close rows / sub rows / fix buttons | FREE | `[data-check-row]`, `#dk-close-word`, `[data-card-save]`, `[data-card-status]`, `[data-kitchen-*]` are e2e hooks — keep. Save position (R16). |
| Close-the-day zone sticky at the bottom | FREE (position: sticky inside `.dk-page` scroller) | Must stay reachable by scroll (R21); zone renders only when ready (R18). |
| PhoneToVerify card internals | FREE | Keep `.ph-card[data-payment]`, `.dk-ver-acts`, `.is-done`, `.dk-ver-done`; R11–R14 geometry. |
| Show "· from {day}" on phone cards | CHEAP | Data already in the row (`from_business_date`); copy `ToVerify.tsx:110-118` markup; add a `phone.test.tsx` case. |
| Phone To verify live reload | COSTLY (small) | Add `live` to `PhoneRouteProps`/`PhoneToVerify` (`useLiveReload`), like desk; tests in `phone.test.tsx`. |
| NotReceivedDialog width on phone | FREE | `.tk-dlg.dk-u3-dlg680` is 680 px with no phone override found (see §15). |
| PhoneApprovals duplicate top bar (`ph-top2` under `ph-top`) | CHEAP (hide `PhoneTop` title/Back on phone, keep tray) / FREE (CSS hide) | `phone.test.tsx:57` asserts Back, "Requests · 2 waiting", tray — test change needed if removed. |
| Approve full card facts ordering | FREE (CSS order) / CHEAP (reorder JSX) | `phone.test.tsx:69,182` assert text presence, golden day `cardText` contains; order not asserted (unconfirmed for every case). |
| Approve Yes/No buttons, keypad | FREE | `.ph-acts` nth(0)=No, nth(1)=Yes used by golden day (`:716`) — DOM order must stay. `.dk-u4-pinok` class used by golden day. |
| AnswerSheet bottom sheet layout | FREE | `.acts` order No then Yes; buttons found by role/name in e2e. |
| Banner stack card look (abns--phone) | FREE | Hooks: `.abns .abn[data-request-stack]`, `[data-stack-waiting]` text "+1 waiting", `[data-more-new]`, `.abn[data-alert] > .btn`. Height changes must not move anything during the 1 s hold (R3). |
| Phone top bar on Manager pages (takeaway glyph, no home link) | CHEAP | `TopBar.tsx:103-106` uses `TabGlyph screen="takeaway"` for any context; swap to the route's glyph (existing `TabGlyph('manager')`). |
| Urdu EN fallbacks (`requests.empty*`, `answer.pin_title_*`, `answer.done_*`, `answer.accept/decline`, `answer.approve_on_listed/_elsewhere`, `billing.report.older_z`, `billing.report.per_bill`) | CHEAP (add `ur.ts` keys) | Strings only; `i18n` guard tests may need updates. |
| Manager home "Requests" as a real stacked list with Approve/Reject in place | COSTLY | New interaction on home: reuse `PhoneApprovals` (needs `sender`, `link`, `meName` → `ManagerRouteProps` + `StaffApp.tsx:1596-1607`), R6/R7 tests duplicated; spec row in 05 (DU-21 change). |
| A Manager phone-specific home (cards instead of desk grid) | COSTLY | New component under `C:desk/manager/` or a `phone` prop on `ManagerHome`; keep `data-req`, `button.dk-tool` text hooks or update `golden-day:3762`, `manager-home.test.tsx`. Spec-first (05 DU-21). |
| Sticky "N waiting" request count on Manager pages (beyond the stack) | COSTLY | New state/element; would duplicate R1 stack; 01d spec change. |
| Swipe-to-answer / inline Matched undo on To verify | COSTLY | New interaction + hub semantics (VerifyPayment has no undo); 05 spec + hub. |
| Any new count/figure not in X report / day-check / to-verify / request-note | COSTLY | Hub query change (`desk-money.ts`, `@pos/events` schemas), 05 spec bump. |

---

### 15. Could not confirm

1. **NotReceivedDialog / CarryDialog width on a 390 phone:** `.tk-dlg.dk-u3-dlg680 {width:680px}` (`u3.css:35`) and `.tk-dlg` fixed with `translateX(-50%)` (`staff-05-desk-s2.css:17`); no phone `max-width` override found by grep. The golden day clicks inside it at 390 (`05-golden-day.spec.ts:919-935`), so it is usable in Playwright, but whether its edges sit off-screen was not checked.
2. **Manager home / Today so far / Money trail / Closed days rendering at 390:** no phone CSS for `.dk-grid4` (4 cols), `.dk-grid3`, `.dk-grid2.dk-u3-g3` (3 cols), `.dk-side.dk-u3-side420/440` or the 7–8-column `.dk-tbl` was found; the QA6 phone guard passes on these routes (sizes / overlaps), but horizontal overflow is not asserted there. Actual pixel layout not verified (no screenshot run; repo not modified).
3. Whether `.dk-x-h48` (desk To verify buttons, 48 px) is ever on a phone: the phone uses `PhoneToVerify`; desk `ToVerify` only above 760 px (and is raised to 56 by `.pu .tk-btn` anyway).
4. Exact Urdu text of a few long desk strings was truncated in my extraction (`mgr.answer_phone`, `mgr.zone_p`, `trail.sub`, `close.sub`, `ver.sub`); keys are exact, read `C:desk/strings.gen.ts:315,319,352,374,434` for the full text.
5. The 01d `§8.1 B01` section body (not only the changelog rows) was not read line by line; spec rows cited are the changelog tables at the top of S01d / S05.
6. `VoidWaiting.tsx` line numbers are approximate (~83-100); `OpenCard` markup was skimmed (`ui.tsx:448-540`).
7. Whether the phone `ph-top` context block ("Manager tools · Day … · open") shows on all Manager routes at 390 in practice — derived from code (`fillsContext` + `TopBar` phone branch), not from a run.

## Part C · Patch debt and the good reference · UI contract input: patch debt (QA21–QA26) and the good reference

Repo state read: branch `lane-05/qa-local-setup` @ 9d2c05f03 (QA25 fixes merged as dfc075686; **no QA26 fix is merged here**).
Line numbers below are from this checkout, checked with `grep -n` / `cat -n`.
QA report sources (not in this working tree, read from their report branches):
`941e58b4d:docs/reviews/00-qa21.md`, `c5ad9ef09:…/00-qa22.md`, `e17111b6f:…/00-qa23.md`, `9a3c1168c:…/00-qa24.md`,
`db2a01873:…/00-qa25.md` + `00-qa25-tablet.md`, `c84f6abc2:…/00-qa26.md`; `docs/reviews/00-qa26-tablet.md` is in the tree.

Merge commits per round (what touched CSS):

| Round | Commit | CSS touched |
|---|---|---|
| QA21 | a93ab0185 (+ follow-up 84fb8322b, no CSS) | kds-03-additions.css +18, pulse-dine.css +2, staff-05-desk.css +3 |
| QA22 | 3edbff7a3 | staff-05-desk-qa22.css (new, 7) |
| QA23 | f5f6bf54a | kds-03-additions.css +105, staff-05-desk-qa23.css (new, 11) |
| QA24 | 9eea14138 | kds-03-additions.css ±46, pulse-dine.css +6, staff-05-desk-qa24.css (new, 9) |
| QA25 | dfc075686 | kds-03-additions.css ±32, pulse-dine.css +6, pulse-staff.css +12, staff-05-desk-qa25.css (new, 20), staff-qa25t-tablet.css (new, 122) |
| QA26 | not merged | open branch `origin/lane-05/pass-qa26` (110a22ade, 9cffec263): kds-03-additions.css ±75, banner-strip.ts ±121, fixed-grid.ts ±76 (see A.6) |

The Pass CSS lives in `packages/ui-kit/components/pulse-03.css` (hand-off base, lines 129–179) plus
`packages/ui-kit/components/kds-03-additions.css` (every later round, 431 lines). There is no `pass-*.css`.
The manager's phone renders Manager tools as `dk-root dk-root--kiosk dk-mgr` (`apps/client/src/features/desk/manager/parts.tsx:64`)
inside `.pu.staff.phone`; only To verify and Approve have phone-specific frames (`desk/devices/PhoneToVerify.tsx:93`,
`PhoneApprovals.tsx:423`, chosen at `staff/StaffApp.tsx:1644,1650`).

---

### A. PATCH DEBT

Legend for the last column: **removable** = a cleaner layout makes the rule unnecessary; **simpler** = the rule's
intent stays but collapses into the base layout; **must stay** = behaviour rule (lead ruling / spec), whatever the layout.

#### A.1 Pass card and grid (CSS, `packages/ui-kit/components/kds-03-additions.css` unless noted)

| Patch (file:line) | Round | What it solved | Cleaner layout? |
|---|---|---|---|
| `:272-273` `.pc__slot` flex column; `.pc__rdy`/`.pc__msg` margin 0 | QA21 (KQ21-15) | QA21-15 buttons move under the finger: Ready band / notes moved under the buttons | **removable**: superseded by the fixed status strip `:312-319` (KQ23-15); `.pc__slot` is redefined there |
| `:281` `.pc .pl .stg { min-width: 86px }` | QA21 (KQ21-15) | stage chip width change slid Start/Done sideways | **removable**: overridden by `:332` (`min-width: 0`) once the action box got its own grid area (KQ24-8); dead rule |
| `:283` `.pl__ib--gap` hidden placeholder | QA21 (KQ21-15) | Start's empty slot once cooking, so Done keeps its place | **simpler** if the line's action cell is a fixed-width grid column (it is since `:327-329`); the placeholder element is still rendered (`pass/actions/ScreenlessActions.tsx:309`) |
| `:262` `.pc.pc--gap` / `:343` `.pcards--fixed > .pc--gap` | QA18 / QA23 | a card that left keeps its slot (no re-flow) | **must stay** (behaviour: "a card never moves by itself, only Tidy compacts", KQ24-9). The element is a grid placeholder; a fixed-row grid still needs it |
| `:295` `.pcards--fixed { grid-auto-rows: var(--card-h) }` | QA23 (KQ23-15) | QA21-15 (failed in QA21, QA22, QA23): one card height per screen | **simpler**: `--card-h` is written by JS (`kds/fixed-grid.ts:80` `useFixedGrid`); `grid-template-rows: repeat(2, 1fr)` on a grid whose height never changes would do it without JS. JS exists because the grid area changed height (banners, KQ25-4) — see QA26-2 |
| `:296-301` card header fixed 56 px, title max 44 px, chips nowrap, `.pc__on` ellipsis | QA23 | card height must not depend on content | **simpler** with a card built as fixed grid rows (header / lines / strip / footer) |
| `:302-311` `.pc__ls` scroller + `overscroll-behavior: contain` + 4-layer gradient "scroll shadow" | QA23 + QA24 (KQ24-1) | lines below the fold were hidden ("+n more", QA24-1 MAJOR) | **must stay** in some form (spec: every line reachable, KQ24-1); the scroll-shadow uses hard-coded `rgba(0,0,0,.16)` (`:309-310`) |
| `:312-319` `.pc__slot` ONE reserved status strip, height 44, `overflow-y: auto`, children 40 px | QA23 (KQ23-15) | QA21-15 / QA23-5: Due, Ready·Undo, hand-over row, notes pushed the buttons | **must stay** as a concept (reserved strip); the scroller inside a 44 px strip is what produced QA25-8 stray arrows (see `:429-431`, and QA26 branch KQ26-8b) — **simpler** if the strip holds exactly one row and clips |
| `:320-321` footer fixed 64 px, buttons 52 px | QA23 | footer always drawn so nothing above it moves | **must stay** (reserved footer); value 52 px is below `--touch-min` 56 |
| `:326-337` line = 2 fixed rows (20 + 24 px; Urdu 26 + 28), action box 92 × 44 px | QA24 (KQ24-8) | QA24-8 chips overlap, "Not printed · Kitchen printer" unreadable | **simpler** if the line row is a grid with named areas in the base (it is now, but layered over `pulse-03.css:157` and four earlier `.pl` overrides `:128,140,205,255`) |
| `:338-339` `.pl__ia` / Undo full width in the box | QA24 | Undo takes Done's box | stays with the fixed action box |
| `:345-347` takeover section fixed 300 px, `.tko--gone` hidden | QA23 (KQ23-15 (6)) | a takeover section appearing pushed every card | **simpler** as a fixed grid row; QA26 branch changes 300 → 352 px and adds a portrait rule (KQ26-8b) |
| `:349-357` `.pdock` reserved 52 px bottom dock, `.pdock__items` scroller, `.pdock__tidy` | QA23 (KQ23-5, KQ23-15 (6)) | QA23-5: "Refunded · don't cook" banner at the top pushed every card | **must stay** (reserved dock + Tidy are behaviour); `.pdock__items` being a scroller inside a 52 px row is the QA25-8 arrow source (QA26 branch clips it) |
| `:358-361` `.rfn` refunded rows | QA23 (KQ23-5) | refunded notice in the dock | stays |
| `:403-407` `@keyframes pl-hit`, `.pl--hit` | QA24 (KQ24-1) | alert Open must show its line inside the card's scroller | **must stay** (behaviour); background flash chosen because a ring is cut by the scroller |
| `:411` `.btn.btn--guard[disabled]` opacity .55 | QA24 (KQ24-7) | QA24-7 habitual second tap undid Done | **must stay** (tap rule, `kds/actions/tap-rule.ts:14-21`) |
| `:416-418` `.pl__ask` `position: fixed` page-layer overlay, max 240 px, shadow `rgb(0 0 0/.28)` | QA24 (KQ24-2) | QA24-2 MAJOR: "Start now?" confirm clipped inside card, sideways scrollbar | **simpler** only if the action box is wide enough for the ask; otherwise must stay (overlay placed by JS `kds/card-layer.tsx:33` `anchorBox`) |
| `:423` `scrollbar-gutter: stable` on 9 scroll areas | QA25 (KQ25-2) | QA25-2 cards slid sideways when the page scrollbar came and went (Windows kiosk) | **simpler**: needed only because these areas can overflow; on Android (overlay bars) it reserves nothing. Fewer nested scrollers = fewer entries. Pinned by `apps/client/src/features/pass/css-qa25.test.ts` |
| `:429-431` `.pc__ls` no bottom padding; `.pc__g` heading exactly 20 px (Urdu 28) | QA25 (KQ25-8) | QA25-8 stray mini scroll arrows (198.5 px content in a 198 px box) | **removable** if rows are fixed-height grid rows that clip, not a scroller sized to the px (QA26 report: QA25-8 NOT FIXED) |
| `:160-165` `.pbanners` strip; `.abns`/`.toast`/`.staff__warn` `position: fixed` at `--pb-*` bottoms | QA25 (KQ25-4) | QA25-4 docked banners covered the bottom-right card's footer | **replace**: this caused **QA26-2 MAJOR** (strip grows → grid area 929 → 712 px → row 2 footers cut for 2–6 s). Lead ruling 13 Dec: band ALWAYS reserved, scroller never resizes (implemented only on `origin/lane-05/pass-qa26`) |
| `:156` `.abns … bottom: var(--pb-abns)`; comment `:152-155` | QA19 (KQ19-9) then QA25 | QA19-9 alert re-flowed the grid 3 → 2 columns | **removable** once the band is reserved (QA26 branch rewrites it) |
| `:363` comment only (~~warning row over the dock~~) | QA25 | — | dead comment |
| `:367-401` KDS: `.pu.kds` 100dvh, `.kcards--fixed`, `.kl__body` scroller, `.kl__slot` 36 px scroller, ring 64 px, `.kdock` → row of its own (`:390-395`, KQ25-4) | QA23 / QA25 | QA21-15 on the KDS; QA25-4 KDS docked banners | shares `fixed-grid.ts` with the Pass; `.kl__slot` scroller is a QA25-8 source (QA26 branch clips it) |
| `:274-278` `.kcards { align-items: start }`, `.kl__slot` min 36 px, `.kl--gap` | QA21 (KQ21-15) | KDS hint line pushed buttons | **partly removable**: `.kcards--fixed` (`:369`) sets `align-items: stretch` and `:382` sets `.kl__slot` height 36, so `:274-275` are overridden whenever the grid is fixed |

Layered overrides of the same property on the Pass card (each a later round's patch over the last):

| Property | Chain (file:line → value) |
|---|---|
| `.pc` radius | `pulse-03.css:141` 22px → `kds-03-additions.css:112` 20px |
| `.pc__n` (token) | `pulse-03.css:147` 34px → `kds:116` 32px, radius 14 → `kds:188` 28px, radius 12 |
| `.pl` min-height | `pulse-03.css:157` 44 → `kds:128` 40 → `kds:140` 36 → `kds:205` 44 → `kds:326` 46 (Urdu 56, `:335`) |
| `.pl` columns | `pulse-03.css:157` → `kds:255` (KQ14-2) → `kds:326-327` (KQ24-8) |
| footer `.btn` min-height | `pulse-03.css:177` 72 → `kds:134` 60 → `kds:214` 56 → `kds:321` 52 (max 52) |
| `.pass` gap/padding | `pulse-03.css:129` 14/14-18 → `kds:99` 10/10-14 → `kds:226` 8/top 8 |
| `.pc__due` | `kds:126` 14px → `kds:199` 13px → `kds:223` 12px |
| `.pc__rdy` | `pulse-03.css:170` 15px, btn 56 → `kds:218` 13px, btn 44 (`:219`) → `kds:316-318` btn 40 |

#### A.2 Pass / KDS logic (TS, `apps/client/src/features/`)

| Patch (file:line) | Round | What it solved | Cleaner layout? |
|---|---|---|---|
| `kds/fixed-grid.ts:27-36` `PASS_GRID` (landscape 2 rows, portrait 3, gap 12, floor 260), `KDS_GRID` | QA23 (KQ23-15) | QA21-15 | **must stay** as the rule (rows per screen); the JS height computation is needed only while the grid area's height can change |
| `kds/fixed-grid.ts:39` `fixedCardHeight`, `:48` `innerHeight` (strips inline padding before measuring), `:70` `gridKey` (width+orientation only), `:80` `useFixedGrid(spec, area, room)` | QA23, QA24 (KQ24-10), QA25 (KQ25-4 `room`) | QA24-10 card height changed with window height; QA25-4 strip | **simpler / removable** if the grid area is a fixed CSS row (`1fr` between reserved bands): then `--card-h` = `1fr` |
| `kds/fixed-grid.ts:141` `arrangeSlots`, `:163` `slotsPending`, `:199-283` grid store (localStorage `pos.grid.`), `:244` `tidyGrids`, `:285` `useStableSlots` | QA23, QA24 (KQ24-9), QA25 (KQ25-1) | QA24-9 idle compaction moved cards before a tap; QA25-1 MAJOR inbox/reload re-ordered cards | **must stay** (behaviour: slots kept, first gap filled, only Tidy compacts, survives reload) |
| `pass/PassScreen.tsx:364-378` grid id, slots, `useBannerStrip`, `useFixedGrid(..., () => stripRoom(...))` | QA23–QA25 | as above | wiring; the `stripRoom` argument goes away with a reserved band |
| `pass/PassScreen.tsx:516-520` `pcards pcards--fixed`, `pc pc--gap` placeholders | QA23 | slot kept | must stay |
| `pass/PassScreen.tsx:825-845` `.pbanners` (hidden by default) + `.pdock` + Tidy button | QA23 / QA25 | dock and strip | dock/Tidy must stay; `.pbanners` sizing is the QA26-2 bug |
| `pass/banner-strip.ts:12-54` `STRIP_ITEMS`, `STRIP_VARS`, `stripLayout`, `stripRoom`, `useBannerStrip` (measures heights, writes `--pb-*`) | QA25 (KQ25-4) | QA25-4 | **replace**: strip "as tall as what shows" = QA26-2. QA26 branch rewrites to a fixed 52 px band with two lanes |
| `kds/actions/tap-rule.ts:14` `CONFIRM_MS=5000`, `:15` `UNDO_GUARD_MS=2500`, `:21` `HANDOVER_GUARD_MS=800`, `:28-46` | QA24 (KQ24-7), QA25 (KQ25-6) | QA24-7 second tap undid Done; QA25-6 Hand over ignored taps ~2 s | **must stay** (behaviour rule) |
| `pass/PassScreen.tsx:165-170, 621-628` Hand over guard after Ready | QA21-F1, QA24, QA25 | double tap on Ready became a hand-over | must stay |
| `kds/card-layer.tsx:4-46` `CardLayer`, `anchorBox`, `ASK_MAX_W=240`; `pass/actions/PassConfirm.tsx:10` | QA24 (KQ24-2) | QA24-2 MAJOR confirm clipped in the card | must stay while the line action box is narrower than the ask |
| `pass/actions/ScreenlessActions.tsx:295, 307-309` always-present action box, gap span | QA21/QA23 | line never changes shape | **simpler** with a fixed grid cell (no placeholder span) |
| `pass/cards/PassCard.tsx:273-281` reserved strip + footer always drawn (`pc__f--none`) | QA23 | nothing above the footer moves | must stay (structure) |
| `pass/cards/PassCard.tsx:18, 138` no "+n more" fold | QA24 (KQ24-1) | QA24-1 MAJOR rows 8+ unreachable | must stay |
| `pass/pass-place.ts:44-48` `showPassLine` | QA24 (KQ24-1) | alert Open scrolls to its line | must stay |
| `pass/order-filter.ts:14` filter chip kept with the slot map | QA25 (KQ25-1) | reload lost filter scope | must stay |
| `pass/cards/readiness.ts:39` one `openReady` | QA24 (KQ24-15) | QA24-15 band showed earlier hand-over time | logic, not layout |
| `kds/station/StationView.tsx:64-116`, `kds/station/LineRow.tsx:82,168`, `kds/header/ComingUp.tsx:28`, `kds/KdsApp.tsx:535` | QA21–QA25 | KDS fixed grid, reserved hint strip, Coming-up strip keeps its row, dock over Next | shares the Pass rules |
| Deleted: `pass/tap-hold.ts` (−155) + test | removed in QA23 | the 1–1.5 s "tap hold" of QA21/QA22 | already gone |

#### A.3 Alerts banner / request stack

| Patch (file:line) | Round | What it solved | Cleaner layout? |
|---|---|---|---|
| `alerts/Banner.tsx:80-88` `ROOMS` (Pass entry withdrawn), `:96-135` `useMenuRoom` measures rects every commit and writes inline `paddingBottom`/`marginTop` | QA19 → QA25 (KQ25-4, IQ25) | banners covering tiles / cards | **removable** where the screen reserves a band for banners (the Pass already left ROOMS) |
| `alerts/Banner.tsx:119-121` room is a MARGIN outside the column's scroller | QA25 integ (IQ25-1) | stack + DN-100 scrolling side column covered "Floor now" | follows from the measuring approach |
| `packages/ui-kit/components/pulse-dine.css:429-433` `.dn-side[data-banner-room] > .dn-ny__b { flex: 1 0 184px }` | QA25 integ (IQ25-1) | same | **removable** with a reserved banner band |
| `pulse-dine.css:419-427` `.abns` px positions per screen (376 / 456 / 470 px, `top: 92px !important`) | QA17–QA19 (01d #133) | stack off the sheet / column | hard-coded geometry; context for the redesign |
| `kds-03-additions.css:265` sheet over floor → stack bottom 16px | QA19 | stack over floor chips | same |
| `alerts/Banner.tsx:35` `TAP_HOLD_MS=1000`, `:198-222` phone stack held still after a tap | QA18 (#134) | phone card swapped under the finger | **must stay** (behaviour) |
| `alerts/Banner.tsx:200-380` ONE request stack card ("+n waiting"); `alerts/request-stack.ts:13` `requestStack` | QA25 (QA25-3) | QA25-3 newer card replaced older unanswered one on Manager tools | **must stay** (behaviour); reuses pre-existing `.abn--stack` (`pulse-02.css:412-413`) — no new CSS |
| `staff/StaffApp.tsx:249` `PHONE_NO_FLOAT`, `:273-279` `phoneCardInFlow` | QA21 (QA21-32) | QA21-32 floating urgent card covered Requests row / Export CSV | the in-flow card is what QA26-3 reports (see A.5) |
| `staff-02-additions.css:86-88` `.abns--phone { position: relative; flex: none }` (pre-QA21, 01d v1.3.10) | QA-R3 | phone banners never cover Close shift | **open bug QA26-3**: in-flow card pushes To verify down ~140 px when a request arrives; a reserved band or overlay would remove it |
| `staff-05-desk-qa3-mgr.css:24-25` `.dk-page { padding-inline-end: 500px }` / `padding-top: 220px` while banners show | QA3 (R3-16) | banner over Manager tools data on kiosk/tablet | padding that appears/disappears with a banner moves content (same class as QA26-3) |

#### A.4 Staff shell scroll (STAFF_SCROLL and friends)

| Patch (file:line) | Round | What it solved | Cleaner layout? |
|---|---|---|---|
| `staff-qa25t-tablet.css:12` STAFF_SCROLL: `overflow: auto; overscroll-behavior: contain` on 22 selectors (`.tv__b, .dlg__b, .dlg__body, .dlg, .pills, .chipsx, .cats, .items, .lines, .ph-body, .needs, .zones, .lcard__b, .dn-ny__b, .dn-nys, .dn-side, .dn-lgd, .tk-q__scroll, .tk-drawer__b, .vsheet-scroll, .vbody, .au__body`) | QA25T (DN-B83) | QA25T-1/-3/-4/-6 MAJORs: sheet, chips, item dialog, Needs you clipped on the real tablet | **simpler**: the list contains nested pairs (`.ph-body ⊃ .lines`, `.dlg ⊃ .dlg__b/.dlg__body`, `.tv__b ⊃ .lcard__b`, `.dn-side ⊃ .dn-ny__b/.dn-lgd`). **Known bug QA26T-1 MAJOR** (below). One scroller per region removes the bug class. Pinned by `apps/client/src/features/staff/shell/css-qa25t.test.ts:41-48` and e2e `apps/client/e2e/02b-qa25t-layout.spec.ts` |
| `staff-qa25t-tablet.css:13` chip rows lose their end fade mask | QA25T | last chip unreadable | follows from scrolling chip rows |
| `staff-qa25t-tablet.css:14, 23-25` dialog body flex; ≤ 640 px tall: dialog scrolls as one box | QA25T (DN-B83 a) | item dialog body squeezed in Urdu at 1000 × 528 | **simpler** with one scroller per dialog (QA26T-8: actions not pinned) |
| `staff-qa25t-tablet.css:18-19` STAFF_TEXT_WRAP list | QA25T (DN-B83 b) | one-line labels clipped (Nastaliq) | follows the README rule "no fixed heights on anything that holds text" |
| `staff-qa25t-tablet.css:28-35` 48 dp floors (`.step`, `.ln__m`, `.tk-rstrip__q`, `.dn-slot__sub`) | QA25T (DN-B83 c, DN-103) | QA25T-19 Quick add 132 × 30 | **removable** if base components honour the floor |
| `staff-qa25t-tablet.css:43-60` header ≤ 1100 px wide (hide clock, mark, names; brand wraps; header grows) | QA25T (DN-B84) | QA25T-11 landscape header | **still open**: QA26T-5 header 152 px tall, brand line wraps to 4 lines |
| `staff-qa25t-tablet.css:64-68` item cards ≥ 240 px | QA25T (DN-B84) | QA25T-11 | layout rule |
| `staff-qa25t-tablet.css:72-76` ≤ 640 px tall: takeaway cart scrolls as one box, sticky foot | QA25T (DN-B84) | QA25T-24 | single-scroller pattern (good) |
| `staff-qa25t-tablet.css:80-99` short landscape floor / table-sheet compaction | QA25T (DN-100, DN-101) | QA25T-1/-6/-11 | media-query compaction |
| `staff-qa25t-tablet.css:103` keyboard up → hide `.ph-top, .tabbar, .sbar`; `staff/shell/keyboard.ts:10-29` | QA25T (DN-B85) | QA25T-23 | **still open** in landscape (QA26T-6: 256 px WebView, no results visible) |
| `staff-qa25t-tablet.css:107-111` `.lang-pick`, `button.ph-me` 56 × 56 | QA25T (DN-B86) | QA25T-14 | component, keep |
| `staff-qa25t-tablet.css:115-118` shell banner parts wrap at 160 / 240 px | QA25T (DN-B87) | QA25T-12 | PARTLY fixed (QA26 retest) |
| `staff-qa25t-tablet.css:122` badge width fit-content | QA25T (DN-B88) | QA25T-20 | component fix |
| `pulse-staff.css:794-797` empty-cart ring never shrinks | QA25T (DN-B86) | QA25T-18 | component fix |
| `pulse-staff.css:936-942` `.dh-row` wraps | QA25T (TB-2) | QA25T-17 | component fix |
| `staff-05-desk-qa19.css:7` `.dk-mgr > .dk-page { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none }` (pre-QA21) | QA19 | QA19-2 BLOCKER Manager tools page didn't scroll | **must stay** in substance (the page is the one scroller); base shell `.pu.staff { position: fixed; height: 100dvh }` is `pulse-staff.css:822` |

**Known nested-scroller bug — QA26T-1 (MAJOR, `docs/reviews/00-qa26-tablet.md`).** Portrait 600 × 928, T6 with 15 cart lines:
`.ph-body` (overflow auto, 330 / 1317 px) never scrolls by touch; JS `scrollTop` works. The touch trace is touchstart, 35
touchmoves, `pointercancel`. Cause: the inner `.lines` box is also `overflow: auto; overscroll-behavior: contain` (from
`staff-qa25t-tablet.css:12`) but does not overflow (1293 / 1293) — `.ph-body > * { flex: none }` (`pulse-staff.css:311`)
lets it grow to content. The pan latches on `.lines`, which can't scroll, and `contain` stops chaining to `.ph-body`.
In landscape `.lines` is the real scroller (164 / 276) and works. The report names the same pattern in `.tv__b`/`.lcard__b`
and `.dlg`/`.dlg__b`. Chrome desktop does not reproduce it (the wheel does not latch). The QA25T e2e gate measures
overflow but does not swipe.

#### A.5 Manager phone screens

| Patch (file:line) | Round | What it solved | Cleaner layout? |
|---|---|---|---|
| `staff-05-desk-qa22.css:4-7` `@media (max-width: 720px)` Close the day: `.dk-page` column, `.dk-side.dk-u3-side480` width auto | QA22 (QA22-8) | phone: 480 px side figures left the checklist 0 px wide | **removable** if Manager tools pages have a phone layout (today they render the kiosk `dk-page` + fixed `dk-side` widths `staff-05-desk-u3.css:12-14` 420/440/480 px + `padding-top: 96px` on a 390 px phone; only the 480 variant has a phone rule) |
| `staff-05-desk-qa23.css:4-7` `.dk-ver-acts` keeps the 2 buttons' room (hidden + result on top), `.dk-ver-state` 9.5rem | QA23 (QA23-12) | rows shrank after Matched; next row's buttons moved up 12 px | **must stay** (behaviour: row keeps its height after an answer) |
| `staff-05-desk-qa23.css:9` `.ph-acts.dk-ver-acts { display: grid; gap: 32px }` | QA23 (QA23-12) | Not received next to Matched | **removable**: overridden by `staff-05-desk-qa24.css:6` (flex, gap 48) |
| `staff-05-desk-qa23.css:11` `a.tk-ctx.tk-ctx--link` | QA23 (QA23-11) | sub-page title tab dead | component |
| `staff-05-desk-qa24.css:6-9` phone card: Not received / Matched at opposite ends, gap 48 px; table gap 52 px | QA24 (QA24-17) | wrong button tapped (20–32 px apart) | **must stay** (behaviour: ≥ 48 px apart); values hard-coded |
| `staff-05-desk-qa25.css:6-9` `.dk-steady` SteadyLabel (all labels stacked in one grid cell); `desk/parts.tsx:64` | QA25 (QA25-11) | Save moved when "Matches" appeared | **must stay** (reusable pattern: button width from its widest label) |
| `staff-05-desk-qa25.css:14-16` `.dk-cardst` fixed slot 220 px (phone 150 px) after Save | QA25 (QA25-11) | state chip pushed Save | **simpler** as a grid column; QA26-7 reports the page still reflows after the last total is saved |
| `staff-05-desk-qa25.css:20` `.dk-u2-needs` fixed 360 px | QA25 (QA25-11) | discount sheet hint moved the button | grid column |
| `desk/manager/ToVerify.tsx:37, 56, 110, 130-133` carried rows stay with their result | QA21-2, QA22-10, QA23-12, QA24-17, QA25-5 | rows disappearing / sliding | behaviour |
| `staff/StaffApp.tsx:273-279` phone card in page flow on Manager tools | QA21 (QA21-32) | floating card covered data | **open QA26-3**: the in-flow card pushes rows ~140 px when a request arrives |
| `staff-05-desk.css:512-514` `.dk-row__m > .row.dk-x-gap6` chips wrap in the 430 px rail | QA21 (QA21-28) | "Back · approved" over "Already paid" (desk on tablet) | component |

#### A.6 What the unmerged QA26 Pass branch changes (for awareness)

`git diff HEAD...origin/lane-05/pass-qa26 -- packages/ui-kit/components/kds-03-additions.css`:
- `.pass > .pbanners { height: 52px; min-height: 52px }` always (BAND_H in banner-strip.ts); `.abns` at inline start,
  width `--pb-stack-w` (50 %), one 52 px row, rows clip; `.toast` and `.staff__warn` at inline end (`--pb-end-w` 40 %).
  Removes the v1.0.17 toast-over-top-bar rules. Compacts the alert card inside the band: ring 40 px, `.wt small` 9 px,
  body 13 px.
- KQ26-8b: `.pc__slot > *` exactly 40 px and clipped; controls in it ≤ 40 px; `.pdock__items > *` clipped, buttons 44 px;
  KDS `.kl__slot > *` max 36 px; KDS ring 64 → 48 px; takeover section 300 → 352 px; portrait takeover one column.
- KQ26-8: Tidy · n counts only cards that would move.
These are the same "fixed px box + clip" approach, one level further.

---

### B. THE GOOD REFERENCE

#### B.0 Two token systems are live (factual)

1. `packages/ui-kit/tokens.css` (mirrored in `tokens.json`): brand → derived → semantic + scale.
2. `packages/ui-kit/components/pulse-staff.css:483-561` `.pu.v-brand { … }` (hand-off `v-brand.css`), set on every staff
   root (`staff/StaffApp.tsx:1859` `pu v-brand staff`, `kds/KdsApp.tsx:370` `pu v-brand kds`).

Inside `.pu.v-brand` some tokens.css names are **redefined with different meaning**:

| Name | tokens.css (light) | `.pu.v-brand` (pulse-staff.css line) |
|---|---|---|
| `--surface` | `#F8F1E7` page ground | `#FFFFFF` card (`:486`); page ground is `--bg #F8F1E7` |
| `--line` | `#ECDFCF` | `#ECDFCF` (same) |
| `--ink` | `#2B130E` | `#2B130E` (same) |
| `--ok` | `#136A42` (ink) | `#198754` (= tokens `--ok-fill`) (`:505`); ink is `--ok-ink` |
| `--warn` | `#9C4700` | `#D9660A` (= `--warn-fill`) (`:506`) |
| `--danger` | `#A81D25` | `#C8262E` (= `--danger-fill`) (`:507`) |
| `--info` | `#1D4F9F` | `#2563C9` (= `--info-fill`) (`:508`) |
| `--accent-tint` vs `--accent-bg` | 9 % brand-secondary | `--accent-bg` 12 % (`:489`) |
| muted text | `--ink-muted #6E5549` | `--muted #7A6157`, `--ink-2 #5A3F36` (`:487`) |
| radii | `--radius-sm/md/lg/xl` 10/16/20/26 | `--r-sm/md/lg/xl` 10/16/20/26, `--r-tb` 20 (`:490`) |

The desk resets one of them: `staff-05-desk.css:10` `.dk-root { --surface: var(--bg) }`. The `tk-`/`dk-` classes use
tokens.css names that pulse does not redefine (`--surface-raised`, `--surface-sunken`, `--surface-soft`, `--ok-fill`,
`--ok-tint`, `--action`, `--action-edge`, `--control-edge`, `--ink-muted`, `--radius-*`), so they resolve to tokens.css
values; `tk-chip--ok { color: var(--ok) }` (`staff-02b-tk.css:25`) resolves to pulse's `#198754` inside `.pu`.
The Pass uses only pulse names (`--surface`, `--surface-2`, `--muted`, `--ok-bg`, `--ok-ink`, `--r-*`, `--card-shadow`).

#### B.1 Token table (tokens.css unless noted)

| Token | Value | Where used (examples, file:line) |
|---|---|---|
| `--brand-primary` / `--action` | `#F4A321` | `.tk-btn--primary` `staff-02b-tk.css:9`; `.tk-tok` `:63`; Pass `.pc__n` `kds-03-additions.css:116` |
| `--on-action` | `#3A0E07` | same |
| `--action-edge` | primary 70 % + black | `.tk-btn--primary` border + `box-shadow: 0 3px 0` `staff-02b-tk.css:9` |
| `--brand-secondary` / `--chrome` | `#6E140E` | `.ph-top2` `staff-05-desk.css:403`; `.dk-method.is-sel` `:208` |
| `--on-chrome`, `--on-chrome-muted`, `--chrome-raise` | `#FFF3E6`, 74 % mix, 12 % | `.tk-btn--chrome` `staff-02b-tk.css:13`; `.tk-back` `staff-02b-tk-6b.css:121` |
| `--accent`, `--accent-tint`, `--accent-ink` | `#6E140E`, 9 % on white, `#6E140E` | selection ring `0 0 0 3px var(--accent-tint)`: `.tk-search.is-focus` `staff-02b-tk.css:39`, `.tk-qr.is-sel` `:61`, `.tk-il.is-sel` `:119`, `.dk-row.is-sel` `staff-05-desk.css:120`; quantity colour `.tk-il__q` `staff-02b-tk.css:113`, `.dk-ln .q` `staff-05-desk.css:166` |
| `--surface` | `#F8F1E7` | desk page ground via `.dk-root` `staff-05-desk.css:523` |
| `--surface-raised` | `#FFFFFF` | `.tk-btn` `staff-02b-tk.css:8`, `.dk-row` `staff-05-desk.css:117`, `.dk-card` `:325`, `.ph-card` `:408`, `.tk-sheet` `staff-02b-tk-6b.css:17` |
| `--surface-sunken` | `#F1E7DA` | `.tk-chip` default `staff-02b-tk.css:23`, `.tk-x` `:99`, `.dk-seg` track `staff-05-desk.css:108`, `.tk-hint` |
| `--surface-soft` | `#FBF6EF` | `.tk-q__foot` `staff-02b-tk.css:73`, `.dn-fbar` `pulse-dine.css:15`, `.dk-method` |
| `--ink` / `--ink-muted` / `--ink-faint` | `#2B130E` / `#6E5549` / `#8A7266` | `.tk-chip` text `staff-02b-tk.css:23`; `.dk-row__m small` `staff-05-desk.css:133`; `.tk-empty__ic` |
| `--line` | `#ECDFCF` | `.dk-row` border 1.5px `staff-05-desk.css:117`; `.tk-sheet__h` border-bottom `staff-02b-tk-6b.css:20` |
| `--control-edge` | `#E2CFBC` | `.tk-btn` 1.5px border `staff-02b-tk.css:8`, `.tk-search` `:38`, `.tk-input` `:190`, `.dk-method` |
| `--ok` / `--ok-fill` / `--ok-tint` | `#136A42` / `#198754` / `#E3F3E9` | `.tk-btn--ok` `staff-02b-tk.css:10`, `.tk-chip--ok` `:25`, `.tk-rt` `:48`, `.dk-check--ok` `staff-05-desk.css:355` |
| `--warn` / `--warn-fill` / `--warn-tint` | `#9C4700` / `#D9660A` / `#FFEEDC` | `.tk-chip--warn` `staff-02b-tk.css:26`, `.tk-rt--late` `:55`, `.dn-seat__need` `pulse-dine.css:211` |
| `--danger` / `--danger-fill` / `--danger-tint` | `#A81D25` / `#C8262E` / `#FCE6E4` | `.tk-btn--danger` `staff-02b-tk.css:11`, `.tk-count` `:33`, `.tk-chip--danger` `:27` |
| `--info` / `--info-fill` / `--info-tint` | `#1D4F9F` / `#2563C9` / `#E8F0FC` | `.tk-chip--info` `:28`, `.tk-banner` `:153`, `.dk-row--wait` `staff-05-desk.css:121` |
| `--scrim` | `#2B130E8C` | `.tk-scrim` `staff-05-desk.css:64`, `.tk-scrim--fixed` `staff-02b-tk.css:148` (pulse `.scrim` uses literal `rgb(43 19 14/.46)` `pulse-staff.css:680`) |
| `--shadow-pop` | `0 2px 0 #E6D5C2, 0 18px 48px rgb(60 10 5/.18)` | `.tk-drawer` `staff-02b-tk.css:93`, `.tk-dlg` `staff-05-desk.css:65`, `.tk-toast` |
| `--radius-sm` | 10px | inputs (README) — 12 uses kit-wide |
| `--radius-md` | 16px | `.tk-btn` `staff-02b-tk.css:7`, `.tk-search` `:38`, `.dk-row` `staff-05-desk.css:116`, `.dk-seg` `:108`, `.dn-t` `pulse-dine.css:51` |
| `--radius-lg` | 20px | `.tk-btn--xl` `staff-02b-tk.css:15`, `.dk-card` `staff-05-desk.css:325`, `.ph-card` `:408`, `.dk-tbl` `:367`, `.tk-toast` |
| `--radius-xl` | 26px | `.tk-dlg` `staff-05-desk.css:65`, `.tk-sheet` top corners `staff-02b-tk-6b.css:17` |
| `--radius-pill` | 999px | `.tk-chip` `staff-02b-tk.css:22` |
| `--space-1…12` | 4/8/12/16/20/24/32/48 | **not used** in staff-02b-tk*, staff-05-desk*, pulse-*, kds-03-additions (only bundle.css 873, admin-03.css); staff CSS writes literal px (gaps mostly 8/10/12/6/4/14/16) |
| `--touch-min` / `--touch-kitchen` | 56px / 72px | **not used** in staff CSS; the 56 px floor is literal: `.tk-btn` 56 (`staff-02b-tk.css:7`), pulse `.btn` 56 (`pulse-staff.css:62`), enforced by `staff-05-qa5-sizes.css:39-40`; 48 dp floor for tablet `staff-qa25t-tablet.css:27-35` |
| `--font-display` | Bricolage Grotesque | titles: `.tk-dlg h2` 28/1.15 800 `staff-05-desk.css:66`, `.tk-sheet__t h2` 28 `staff-02b-tk-6b.css:23`, `.ph-card h2` 22/1.2 800 `staff-05-desk.css:409`, `.dk-bh h1` 32 `:155`, `.tk-empty b` 22 |
| `--font-sans` | Figtree | money/qty: `.dk-row__r .money` 800 22 `staff-05-desk.css:136`, `.dk-due .money` 56 `:215`, `.ph-amt` 44 `:411` |
| `--font-mono` | Geist Mono | `.tk-kbd` `staff-02b-tk.css:19` |
| `--font-urdu` | Noto Nastaliq Urdu | RTL titles `[dir="rtl"] .ph-card h2 { line-height: 1.7 }` `staff-05-desk.css:410`, `.tk-dlg__t` 26px `staff-02b-tk-6b.css:140` |

Type scale. tokens.css defines `.display` 40/46, `.title` 28/34, `.heading` 22/28, `.body-lg` 20/28, `.body` 17/24,
`.label` 17/22 700, `.caption` 15/20 (`tokens.css:89-98`); these classes have 0 uses in `features/{staff,desk,pass,kds,billing}`
(one `label` match). The desk/order-taker CSS hard-codes sizes that sit on that scale: 28 (dialog/sheet title = `.title`),
22 (card title, empty title = `.heading`), 17 (body, button, row title = `.body`/`.label`), 15 (meta, chip = `.caption`),
14 (floor, `staff-05-qa5-sizes.css:8-29`). Size counts in staff-02b-tk.css + staff-02b-tk-6b.css + staff-05-desk.css:
15px ×50, 16 ×43, 14 ×43, 17 ×37, 18 ×33, 20 ×21, 19 ×21, 13 ×17. Same count in kds-03-additions.css (Pass/KDS): 15 ×9,
13 ×9, 14 ×8, 11 ×6, 18 ×5, 12 ×5, 17 ×4, 16 ×4.

#### B.2 Layout grids that work

| Screen | Structure (file:line) |
|---|---|
| Cash desk kiosk | `.dk-root` column, fills shell (`staff-05-desk.css:523`) → `.dk-body` row (`:105`) = `.dk-rail` 540 px (`:106`) · `.dk-bill` flex 1 (`:152`) · `.dk-pay` 660 px (`:197`). Each column: fixed head (`.dk-rail__top` `:107`, `.dk-pay__f` foot `:199`) + ONE flex-1 body (`.dk-list` `:112`, `.dk-pay__b` `:198`). `.dk-list { overflow-y: auto; scrollbar-width: none }` `:524` |
| Cash desk tablet | `.dk-root--tablet`: rail 430 px (`:380`), pay 460 px (`:399`), row min 72 (`:381`), smaller money sizes (`:386-402`) — one modifier class, not media-query patches |
| Manager tools page | `.dk-page` row, gap 20, padding 20/24 (`:317`) = `.dk-main` flex (`:318`) + `.dk-side` 600 px (`:319`); the page is the one scroller on Manager tools (`staff-05-desk-qa19.css:7`) |
| Manager phone (To verify / Approve frames) | `.dk-root--phone.dk-u4-phone` column, 100 % height (`staff-05-desk-u4.css:31`) → `.ph-top2` 64 px chrome bar (`staff-05-desk.css:403`) → `.ph-b` body, padding 14, gap 12 (`:407`), `overflow-y: auto` (`staff-05-desk-u4.css:32`) → stack of `.ph-card` (`staff-05-desk.css:408`) |
| Takeaway order taker (kiosk) | `.osc--tk` with column widths as custom props `--tk-q-w` 440 / `--tk-cart-w` 560 (`staff-02b-tk.css:414`), stepped by `@media` 1700 / 1440 (`:415-416`); every column `min-height: 0; overflow: clip` and exactly one scroller each: `.tk-q__scroll` (`:419`), `.menu > .items` (`:422`), `.cart > .lines` (`:425`); everything else `flex: none` (`:426`) |
| Takeaway tablet | `.osc--tk-tablet` cart 440 px / max 44 % (`staff-02b-tk.css:343, 424`), items 3 columns gap 10 (`:349`) |
| Short screen fallback | one scroller for the whole column + sticky foot (`staff-qa25t-tablet.css:72-76`) |

#### B.3 Class table (component → what it is → file:line)

**Buttons** (two families exist: `tk-btn` on tokens.css, pulse `.btn` on `.pu.v-brand` vars; the Pass uses pulse `.btn` only)

| Class | What | file:line |
|---|---|---|
| `.tk-btn` | base: 56 px min, padding 0 20, radius-md, 1.5px control-edge, raised bg, 700 17px | `staff-02b-tk.css:7-8` |
| `.tk-btn--primary` | action fill, 3px bottom edge shadow | `staff-02b-tk.css:9` (desk copy `staff-05-desk.css:11`) |
| `.tk-btn--ok` | ok-fill, white text, 3px edge | `staff-02b-tk.css:10` |
| `.tk-btn--danger` | danger-fill, white | `staff-02b-tk.css:11`; in dialogs `.tk-dlg__acts .tk-btn--danger` uses `--danger` `staff-02b-tk-6b.css:147` |
| `.tk-btn--quiet` | transparent, ink-muted (secondary/tertiary) | `staff-02b-tk.css:12` |
| `.tk-btn--chrome` | on the chrome bar | `staff-02b-tk.css:13` |
| `.tk-btn--lg` / `--xl` | 64 px 19px / 72 px 21px radius-lg | `staff-02b-tk.css:14-15` |
| `.tk-btn--block` | full width | `staff-02b-tk.css:16` |
| `.tk-btn[aria-disabled]` | opacity .45, no shadow | `staff-02b-tk.css:17` |
| `.tk-x` | 56 × 56 round close, sunken | `staff-02b-tk.css:99` |
| `.tk-ibtn` | icon button, floor 56 × 56 | `staff-05-qa5-sizes.css:39` (`.ph-top2 .tk-ibtn` 48 × 48 `staff-05-desk.css:406`) |
| pulse `.btn` | 56 × 56 min, radius `--r-md`, `--btn-bg`, ring, 600 16px | `pulse-staff.css:62`; `--primary` `:63`; `--lg` 64 px `:64`; `--quiet` `:66`; `--tone` `:67`; `[disabled]` .4 `:702`; `.btn--danger` `pulse-02.css:165` |
| `.dk-steady` | button label that never changes width | `staff-05-desk-qa25.css:6-9`, `desk/parts.tsx:64` |

**Chips / badges / counts**

| Class | What | file:line |
|---|---|---|
| `.tk-chip` | THE badge: 30 px, pill, 700 15px, sunken/ink-muted | `staff-02b-tk.css:22-24` |
| `.tk-chip--ok/--warn/--danger/--info/--brand` | tint bg + status ink | `staff-02b-tk.css:25-29` |
| `.tk-chip--solid-ok/--solid-danger` | solid fill, white | `:30-31` |
| `.tk-chip--lg` | 36 px 16px | `:32` |
| `.tk-count` | 26 px danger count | `:33` |
| `.tk-kbd` | key hint (mono), hidden on tablet/phone | `:19`; `.dk-root--tablet .tk-kbd { display: none }` `staff-05-desk.css:437` |
| pulse `.st` / `.st--lg` | status pill 30 / 36 px via `--c-bg/--c-ink` tones | `pulse-staff.css:55-58`; tones `.c-ok`… `:43-53` |
| pulse `.pill` | 56 px filter pill, `aria-current` = accent ring | `pulse-staff.css:390-394` |

**List rows**

| Class | What | file:line |
|---|---|---|
| `.dk-row` | bill row: min 84 (tablet 72, dense 62), radius-md, 1.5px line border, 6px type stripe `::before` | `staff-05-desk.css:116-126` |
| `.dk-id` | coloured identifier block 58 px, 800 28 display | `:127-130` |
| `.dk-row__m` / `__r` | middle (b 17 / small 15 muted) / end (money 800 22) | `:131-137` |
| `.dk-ln` | bill line: grid 56px 1fr auto, min 54, 18px, bottom hairline | `:164-175` |
| `.dk-kv` | key/value row 40 px, hairline, value at end 800 19 | `:329-334` |
| `.dk-check` | checklist row 76 px, round status icon | `:353-361` |
| `.dk-tbl` | table, radius-lg, 16px | `:367-374` |
| `.tk-il` | item line 64 px, radius 14, 1.5px line, qty 800 20 accent-ink | `staff-02b-tk.css:112-119` |
| `.tk-qr` | queue row 76 px; `.is-sel` accent ring | `staff-02b-tk.css:60-72` |
| `.tk-rt` | token tile 118 px, ok-tint, 44px token | `staff-02b-tk.css:48-59` |

**Sheets / dialogs / toasts / banners**

| Class | What | file:line |
|---|---|---|
| `.tk-dlg` | centred dialog 620 px, radius-xl, padding 28, gap 18, shadow-pop; `h2` 800 28/1.15 display; `.tk-dlg__acts` equal grid columns gap 10 | `staff-05-desk.css:65-69` |
| `.tk-dlg__t`, `.tk-dlg__acts` (staff kit) | 800 30/1.15; 2-column grid gap 12 | `staff-02b-tk-6b.css:139, 146` |
| `.dlg.tk-sheet` | bottom sheet ≤ 880 px, radius-xl top, raised; `__h` head (18/22 padding, border-bottom), `__b` the one scroller (`overflow-y: auto`, padding 16/22, gap 18), `__f` foot (border-top) | `staff-02b-tk-6b.css:16-28, 75` |
| `.tk-drawer` | side drawer 720 px, head/body/foot | `staff-02b-tk.css:93-98`; phone variant `staff-02b-tk-6b.css:198-200` |
| `.tk-scrim` / `.tk-scrim--fixed` | `--scrim`, z 25 | `staff-05-desk.css:64`, `staff-02b-tk.css:148` |
| `.tk-toast` / `--ok` | ink / ok bg, radius-lg, shadow-pop, 17px 700, 48 px button | `staff-02b-tk.css:89-92` |
| `.tk-banner` / `--warn` / `--danger` / `--info` | full-width bar 56–64 px, 700 17px | `staff-02b-tk.css:153-154`; desk `staff-05-desk.css:33-38` |
| `.tk-hint` | sunken note box, radius-md, 15px 600 | `staff-05-desk.css:56` |
| `.tk-empty` | empty state: 88 px icon disc, 800 22 display title | `staff-02b-tk.css:81-86` |
| pulse `.dlg` / `.scrim--sheet .dlg` | 600 px dialog `--r-xl`, sheet radius 28px literal | `pulse-staff.css:682-690, 869` |

**Inputs / segmented**

| Class | What | file:line |
|---|---|---|
| `.tk-search` | 56 px, radius-md, control-edge; focus = accent border + 3px accent-tint ring | `staff-02b-tk.css:38-40` |
| `.tk-input` / `.tk-field` | 56 px, radius 12 (literal), 18px 600; label 14px 700 muted | `staff-02b-tk.css:188-191` |
| `.dk-seg` | segmented control on sunken track; selected = raised + 2px accent ring | `staff-05-desk.css:108-111` |

**Phone cards (manager)**

| Class | What | file:line |
|---|---|---|
| `.ph-top2` | 64 px chrome bar, title 800 19 display, sub 14 on-chrome-muted | `staff-05-desk.css:403-406` |
| `.ph-b` | phone body (padding 14, gap 12) | `:407`, scroll `staff-05-desk-u4.css:32` |
| `.ph-card` | raised card, radius-lg, 1px line, padding 16, gap 12; `h2` 800 22 | `staff-05-desk.css:408-410` |
| `.ph-amt` | 800 44 amount | `:411` |
| `.ph-acts` | 2-column action grid 1fr / 1.4fr gap 10 | `:412` (To verify override `staff-05-desk-qa24.css:6`) |

Interaction patterns already in the reference that the Pass/manager redesign can reuse: selection = accent border +
`0 0 0 3px var(--accent-tint)` (5 places above); one scroller per column with `min-height: 0` parents and `flex: none`
children (`staff-02b-tk.css:417-426`); widths as custom properties switched by one modifier/media step
(`--tk-q-w`/`--tk-cart-w`, `.dk-root--tablet`); `.dk-steady` for buttons whose text changes.

#### B.4 Where the Pass and manager CSS deviate from these tokens (hard-coded values)

**Pass (`pulse-03.css`, `kds-03-additions.css`)**

| file:line | Hard-coded | Token it parallels |
|---|---|---|
| `pulse-03.css:141` / `kds-03-additions.css:112` | `.pc` radius 22px → 20px | `--radius-lg` / `--r-lg` 20 |
| `kds-03-additions.css:116, 188` | `.pc__n` radius 14px / 12px | `--radius-sm` 10 / `--radius-md` 16 |
| `kds-03-additions.css:100, 104, 181, 200, 208, 218, 353, 354` | radii 14 / 18 / 12 / 12 / 12 / 12 / 14 / 14px | radius scale 10/16/20 |
| `kds-03-additions.css:277, 406` | 10px | `--radius-sm` (value equal, literal) |
| `pulse-03.css:149` | `.plt` `#F5F1E6`, `#111`, inset `#111` | none in tokens.css (KDS has `--plate-bg/--plate-ink` in `.pu.v-brand.kds` only, `pulse-staff.css:549`) |
| `kds-03-additions.css:309-310` | scroll shadows `rgba(0,0,0,0.16)` | no shadow token |
| `kds-03-additions.css:416` | `.pl__ask` `box-shadow: 0 4px 14px rgb(0 0 0/.28)` | `--shadow-pop` |
| `kds-03-additions.css:126` | `.pc__due` `color: var(--surface)` on `--danger` | white text on danger elsewhere is `#fff` (`.tk-btn--danger`) |
| `pulse-03.css:150, 155, 161, 165-166` | 13 / 12 / 13 / 12 / 12px | 14 px floor (`staff-05-qa5-sizes.css`), `.caption` 15 |
| `kds-03-additions.css:129, 139, 182-183, 193, 195, 196, 199, 200, 210, 211, 217, 218, 223, 224, 332, 333` | 13 / 11 / 14 / 12 / 13 / 11 / 13 / 13 / 13 / 13 / 11 / 12 / 13 / 12 / 12 / 11 / 11px | same floor; none of these selectors is in the qa5 floor list |
| `kds-03-additions.css:176-178` | Pass `.staff__warn .warnbar` height 40px, 14 / 12px | `.tk-banner` 56 px 17px |
| `kds-03-additions.css:208, 219, 312-318, 329` | line icon buttons 44 × 44, Ready band button 44 → 40, status strip 44, action box 92 × 44 | `--touch-min` 56; staff tablet floor 48 dp (`staff-qa25t-tablet.css:27`) |
| `kds-03-additions.css:320-321` | footer 64, buttons 52 | `.tk-btn` 56 / `--lg` 64 |
| `kds-03-additions.css:350-357` | dock 52, Tidy 48, dock buttons 44 | 56 |
| `kds-03-additions.css:297` | card header 56 px fixed | — |
| `kds-03-additions.css:345` | takeover 300 px fixed | — |
| `kds-03-additions.css:96, 102, 184` | top-bar filter 52 px; strip buttons 44px | 56 |
| `pulse-03.css:177`, `kds-03-additions.css:134, 214` | footer button 72 → 60 → 56 (then 52) | `.tk-btn--xl` 72 / `.tk-btn` 56 |
| `fixed-grid.ts:27-36` | gap 12 / 16, floors 260 / 220 / 180 px in JS | no spacing token used |

**Manager (phone + kiosk pages)**

| file:line | Hard-coded | Token it parallels |
|---|---|---|
| `staff-05-desk-qa23.css:4, 9` | gaps 32px | space scale (32 = `--space-8`, literal) |
| `staff-05-desk-qa24.css:6, 8` | gaps 48px / 52px | `--space-12` 48 (literal), 52 off-scale |
| `staff-05-desk-qa24.css:7`, `:9` | `padding-inline` 10 / 14px | — |
| `staff-05-desk-qa23.css:7` | `.dk-ver-state` min-width 9.5rem | — |
| `staff-05-desk-qa25.css:14, 16, 20` | fixed slots 220 / 150 / 360px | — |
| `staff-05-desk-qa22.css:4` | breakpoint 720px | pulse phone breakpoint is 760 (`pulse-staff.css:919`) and the staff `phone` class uses `PHONE_QUERY` |
| `staff-05-desk-u3.css:12-14` | side widths 420 / 440 / 480px + `padding-top: 96px` | — (rendered on a 390 px phone; only 480 has a phone rule) |
| `staff-05-desk.css:319` | `.dk-side` 600px | — |
| `staff-05-desk-qa3-mgr.css:24-25` | `padding-inline-end: 500px`, `padding-top: 220px` while banners show | — |
| `staff-05-desk-qa3-mgr.css:6-20` | phone floors 14px / 56px restated per selector | `--touch-min` 56 |
| `staff-05-desk.css:406` | `.ph-top2 .tk-ibtn` 48 × 48 | 56 floor (raised to 56 by `staff-05-qa5-sizes.css:39`) |
| `staff-05-desk-u4.css:36, 42, 51-53` | 15 / 14 / 20 / 30 / 16px literal sizes from frame inline styles | type scale |
| `pulse-staff.css:659` / `staff-02-additions.css:86-88` | phone banner `top: 74px`, margin 8/12, padding 10, button 48 | 56 floor restated in `staff-05-desk-qa3-mgr.css:16-20` |

---

### Could not confirm

- The **pass-qa26** fixes (always-reserved 52 px band, KQ26-8b clipping, Tidy count) are only on
  `origin/lane-05/pass-qa26`; not merged into this branch, not run here. A.6 is read from the diff only.
- No `manager-qa26` branch exists on origin (only `desk-qa26`, `pass-qa26`, `qa26-report`); QA26-3 (phone card pushes
  To verify down) has no fix I could find. No tablet-layout QA26 branch for QA26T-1 either.
- Whether the Pass runs on the phone/portrait Android WebView in production (QA26T-1 nested-scroller latching was seen
  only on the waiter's order screen, not on the Pass). The Pass `.pscroll` / `.pc__ls` / `.pc__slot` / `.pdock__items`
  are also nested `overflow-y: auto; overscroll-behavior: contain` boxes (`kds-03-additions.css:103, 302, 312, 351`),
  so the same latching is plausible on touch, but no report measures it.
- The QA25-8 stray arrows and QA25-2 sideways slide are Windows-kiosk (classic scrollbar) effects; I did not check them
  on Android.
- I did not render any screen; all values are from CSS/TS source. Effective cascade order between `kds-03-additions.css`,
  `staff-02-additions.css` and the desk layers follows the import order in `apps/client/src/app/ui-kit-staff.ts`,
  `features/desk/styles.ts`, `features/staff/qa5-sizes.ts`; I did not trace every specificity tie.
- Which QA findings the pre-QA21 Pass rules (`kds-03-additions.css:1-260`, QA2–QA19) solved is only taken from their
  inline comments, not from the older reports.

## Part D · Element → screenshots

Every link is a file in the repo: `docs/reviews/ux-audit/<screen>_<W>x<H>_<lang>_<state>.webp` (WebP q80; the list with captions is `docs/reviews/ux-audit/index.md`). Each cell names the state, then one link per size and language it was captured in. "not captured" names the state that would show it.

| Element ID | Screenshots |
|---|---|
| PASS-ALERT-STACK | **rush-banner**: [1000x528_en](ux-audit/pass_1000x528_en_rush-banner.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush-banner.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush-banner.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush-banner.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush-banner.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush-banner.webp) |
| PASS-AREA | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **rush-family-scrolled**: [1000x528_en](ux-audit/pass_1000x528_en_rush-family-scrolled.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush-family-scrolled.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush-family-scrolled.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush-family-scrolled.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush-family-scrolled.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush-family-scrolled.webp) [600x928_en](ux-audit/pass_600x928_en_rush-family-scrolled.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush-family-scrolled.webp) |
| PASS-ASK-DONEAGAIN | not captured: needs an early Done tap (live, 5 s) |
| PASS-BANNER-BAND | **rush-banner**: [1000x528_en](ux-audit/pass_1000x528_en_rush-banner.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush-banner.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush-banner.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush-banner.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush-banner.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush-banner.webp) · **rush-banner-later**: [1000x528_en](ux-audit/pass_1000x528_en_rush-banner-later.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush-banner-later.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush-banner-later.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush-banner-later.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush-banner-later.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush-banner-later.webp) · **toast**: [1000x528_en](ux-audit/pass_1000x528_en_toast.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_toast.webp) [1280x800_en](ux-audit/pass_1280x800_en_toast.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_toast.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_toast.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_toast.webp) |
| PASS-CARD | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CARD-CLEARED | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · not captured: a cleared order |
| PASS-CARD-GROUP | **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CARD-HEADER | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CARD-IDENT | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CARD-LINES | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CARD-NOTCOLLECTED | **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) |
| PASS-CARD-NOTE | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · not captured: an order note |
| PASS-CARD-PAID | **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-paylater**: [1000x528_en](ux-audit/pass_1000x528_en_card-paylater.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-paylater.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-paylater.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-paylater.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-paylater.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-paylater.webp) [600x928_en](ux-audit/pass_600x928_en_card-paylater.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-paylater.webp) |
| PASS-CARD-PHONE | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · not captured: a takeaway with a phone |
| PASS-CARD-PILL | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CARD-TIMES | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CARD-TITLE | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-CONFIRM-DUESTART | not captured: needs a confirm step (not started / unprinted / part / due) |
| PASS-CONFIRM-NOTSTARTED | **confirm-notstarted**: [1280x800_en](ux-audit/pass_1280x800_en_confirm-notstarted.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_confirm-notstarted.webp) · not captured: a confirm step (not started / unprinted / part / due) |
| PASS-CONFIRM-PART | not captured: needs a confirm step (not started / unprinted / part / due) |
| PASS-CONFIRM-UNPRINTED-DONE | not captured: needs a confirm step (not started / unprinted / part / due) |
| PASS-CONFIRM-UNPRINTED-HAND | not captured: needs a confirm step (not started / unprinted / part / due) |
| PASS-DOCK | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) |
| PASS-DOCK-ARCHIVED | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · not captured: an archived order |
| PASS-DOCK-OFFLINE | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · not captured: the hub stopped |
| PASS-DOCK-READONLY | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · not captured: a person without run-pass |
| PASS-DOCK-REFUNDED | **rush-banner**: [1000x528_en](ux-audit/pass_1000x528_en_rush-banner.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush-banner.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush-banner.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush-banner.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush-banner.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush-banner.webp) · **rush-banner-later**: [1000x528_en](ux-audit/pass_1000x528_en_rush-banner-later.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush-banner-later.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush-banner-later.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush-banner-later.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush-banner-later.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush-banner-later.webp) |
| PASS-DOCK-TIDY | **quiet**: [1000x528_en](ux-audit/pass_1000x528_en_quiet.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_quiet.webp) [1280x800_en](ux-audit/pass_1280x800_en_quiet.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_quiet.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_quiet.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_quiet.webp) · **hole-before-tidy**: [1000x528_en](ux-audit/pass_1000x528_en_hole-before-tidy.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_hole-before-tidy.webp) [1280x800_en](ux-audit/pass_1280x800_en_hole-before-tidy.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_hole-before-tidy.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_hole-before-tidy.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_hole-before-tidy.webp) · **after-tidy**: [1000x528_en](ux-audit/pass_1000x528_en_after-tidy.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_after-tidy.webp) [1280x800_en](ux-audit/pass_1280x800_en_after-tidy.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_after-tidy.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_after-tidy.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_after-tidy.webp) |
| PASS-DOCK-UNDO | **toast**: [1000x528_en](ux-audit/pass_1000x528_en_toast.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_toast.webp) [1280x800_en](ux-audit/pass_1280x800_en_toast.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_toast.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_toast.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_toast.webp) |
| PASS-EMPTY | **quiet**: [1000x528_en](ux-audit/pass_1000x528_en_quiet.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_quiet.webp) [1280x800_en](ux-audit/pass_1280x800_en_quiet.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_quiet.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_quiet.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_quiet.webp) · **quiet-portrait**: [600x928_en](ux-audit/pass_600x928_en_quiet-portrait.webp) [600x928_ur](ux-audit/pass_600x928_ur_quiet-portrait.webp) |
| PASS-FOOT | **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-ready**: [1000x528_en](ux-audit/pass_1000x528_en_card-ready.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-ready.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-ready.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-ready.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-ready.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-ready.webp) [600x928_en](ux-audit/pass_600x928_en_card-ready.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-ready.webp) |
| PASS-FOOT-CUSTOMER | **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) · **card-counter-only**: [1000x528_en](ux-audit/pass_1000x528_en_card-counter-only.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-counter-only.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-counter-only.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-counter-only.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-counter-only.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-counter-only.webp) [600x928_en](ux-audit/pass_600x928_en_card-counter-only.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-counter-only.webp) |
| PASS-FOOT-HANDOVER | **card-ready**: [1000x528_en](ux-audit/pass_1000x528_en_card-ready.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-ready.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-ready.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-ready.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-ready.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-ready.webp) [600x928_en](ux-audit/pass_600x928_en_card-ready.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-ready.webp) · **card-handed-round**: [1000x528_en](ux-audit/pass_1000x528_en_card-handed-round.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-handed-round.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-handed-round.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-handed-round.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-handed-round.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-handed-round.webp) [600x928_en](ux-audit/pass_600x928_en_card-handed-round.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-handed-round.webp) |
| PASS-FOOT-PART | **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-FOOT-READY | **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-FOOT-REPRINT | **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · **card-ready**: [1000x528_en](ux-audit/pass_1000x528_en_card-ready.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-ready.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-ready.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-ready.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-ready.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-ready.webp) [600x928_en](ux-audit/pass_600x928_en_card-ready.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-ready.webp) |
| PASS-GRID | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **after-tidy**: [1000x528_en](ux-audit/pass_1000x528_en_after-tidy.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_after-tidy.webp) [1280x800_en](ux-audit/pass_1280x800_en_after-tidy.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_after-tidy.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_after-tidy.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_after-tidy.webp) |
| PASS-GRID-GAP | **hole-before-tidy**: [1000x528_en](ux-audit/pass_1000x528_en_hole-before-tidy.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_hole-before-tidy.webp) [1280x800_en](ux-audit/pass_1280x800_en_hole-before-tidy.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_hole-before-tidy.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_hole-before-tidy.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_hole-before-tidy.webp) |
| PASS-LINE | **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) |
| PASS-LINE-ACTIONS | **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) |
| PASS-LINE-CHIPS | **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) |
| PASS-LINE-COUNTER | **card-counter-only**: [1000x528_en](ux-audit/pass_1000x528_en_card-counter-only.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-counter-only.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-counter-only.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-counter-only.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-counter-only.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-counter-only.webp) [600x928_en](ux-audit/pass_600x928_en_card-counter-only.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-counter-only.webp) |
| PASS-LINE-HANDED | **card-handed-round**: [1000x528_en](ux-audit/pass_1000x528_en_card-handed-round.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-handed-round.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-handed-round.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-handed-round.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-handed-round.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-handed-round.webp) [600x928_en](ux-audit/pass_600x928_en_card-handed-round.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-handed-round.webp) · **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) |
| PASS-LINE-LATE | **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) · **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) |
| PASS-LINE-MOVED | **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · not captured: lines moved between points |
| PASS-LINE-OPTIONS | **card-family**: [1000x528_en](ux-audit/pass_1000x528_en_card-family.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-family.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-family.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-family.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-family.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-family.webp) [600x928_en](ux-audit/pass_600x928_en_card-family.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-family.webp) · **card-cooking**: [1000x528_en](ux-audit/pass_1000x528_en_card-cooking.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-cooking.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-cooking.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-cooking.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-cooking.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-cooking.webp) [600x928_en](ux-audit/pass_600x928_en_card-cooking.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-cooking.webp) · not captured: a line with options / note |
| PASS-LINE-REFUNDED | **card-refunded**: [1000x528_en](ux-audit/pass_1000x528_en_card-refunded.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-refunded.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-refunded.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-refunded.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-refunded.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-refunded.webp) [600x928_en](ux-audit/pass_600x928_en_card-refunded.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-refunded.webp) |
| PASS-LOADING | not captured: needs the first load (skeletons) |
| PASS-REQUEST-STACK | **rush-banner**: [1000x528_en](ux-audit/pass_1000x528_en_rush-banner.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush-banner.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush-banner.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush-banner.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush-banner.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush-banner.webp) |
| PASS-RETIRED | not captured: needs a retired point |
| PASS-SHEET-ASK | not captured: needs Ask a manager on a Due card |
| PASS-SHEET-HANDOVER | **handover-sheet**: [1000x528_en](ux-audit/pass_1000x528_en_handover-sheet.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_handover-sheet.webp) [1280x800_en](ux-audit/pass_1280x800_en_handover-sheet.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_handover-sheet.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_handover-sheet.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_handover-sheet.webp) |
| PASS-SHEET-READY | not captured: needs never opens today (see the Pass section) |
| PASS-SHELL-WARN | not captured: needs a shell warning row |
| PASS-SLOT | **card-ready**: [1000x528_en](ux-audit/pass_1000x528_en_card-ready.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-ready.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-ready.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-ready.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-ready.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-ready.webp) [600x928_en](ux-audit/pass_600x928_en_card-ready.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-ready.webp) · **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) |
| PASS-SLOT-ASK | **card-ready**: [1000x528_en](ux-audit/pass_1000x528_en_card-ready.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-ready.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-ready.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-ready.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-ready.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-ready.webp) [600x928_en](ux-audit/pass_600x928_en_card-ready.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-ready.webp) · **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) |
| PASS-SLOT-DUE | **card-paylater**: [1000x528_en](ux-audit/pass_1000x528_en_card-paylater.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-paylater.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-paylater.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-paylater.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-paylater.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-paylater.webp) [600x928_en](ux-audit/pass_600x928_en_card-paylater.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-paylater.webp) |
| PASS-SLOT-MSG | **card-ready**: [1000x528_en](ux-audit/pass_1000x528_en_card-ready.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-ready.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-ready.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-ready.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-ready.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-ready.webp) [600x928_en](ux-audit/pass_600x928_en_card-ready.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-ready.webp) · **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) |
| PASS-SLOT-READYBAND | **card-ready**: [1000x528_en](ux-audit/pass_1000x528_en_card-ready.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-ready.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-ready.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-ready.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-ready.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-ready.webp) [600x928_en](ux-audit/pass_600x928_en_card-ready.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-ready.webp) · **card-late**: [1000x528_en](ux-audit/pass_1000x528_en_card-late.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-late.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-late.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-late.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-late.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-late.webp) [600x928_en](ux-audit/pass_600x928_en_card-late.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-late.webp) · **card-handed-round**: [1000x528_en](ux-audit/pass_1000x528_en_card-handed-round.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_card-handed-round.webp) [1280x800_en](ux-audit/pass_1280x800_en_card-handed-round.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_card-handed-round.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_card-handed-round.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_card-handed-round.webp) [600x928_en](ux-audit/pass_600x928_en_card-handed-round.webp) [600x928_ur](ux-audit/pass_600x928_ur_card-handed-round.webp) |
| PASS-STRIP | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) |
| PASS-STRIP-TILE-DARK | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · not captured: a dark KDS (shown: Karahi "Screen offline" in every rush shot) |
| PASS-STRIP-TILE-LANES | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · not captured: a station with lanes |
| PASS-STRIP-TILE-NOSCREEN | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) |
| PASS-TAKEOVER | not captured: needs a station taken over by the Pass |
| PASS-TOAST | **toast**: [1000x528_en](ux-audit/pass_1000x528_en_toast.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_toast.webp) [1280x800_en](ux-audit/pass_1280x800_en_toast.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_toast.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_toast.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_toast.webp) |
| PASS-TOP-FILTER | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **quiet**: [1000x528_en](ux-audit/pass_1000x528_en_quiet.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_quiet.webp) [1280x800_en](ux-audit/pass_1280x800_en_quiet.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_quiet.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_quiet.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_quiet.webp) |
| PASS-TOP-FILTER-FALLBACK | **rush**: [1000x528_en](ux-audit/pass_1000x528_en_rush.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_rush.webp) [1280x800_en](ux-audit/pass_1280x800_en_rush.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_rush.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_rush.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_rush.webp) [600x928_en](ux-audit/pass_600x928_en_rush.webp) [600x928_ur](ux-audit/pass_600x928_ur_rush.webp) · **quiet**: [1000x528_en](ux-audit/pass_1000x528_en_quiet.webp) [1000x528_ur](ux-audit/pass_1000x528_ur_quiet.webp) [1280x800_en](ux-audit/pass_1280x800_en_quiet.webp) [1280x800_ur](ux-audit/pass_1280x800_ur_quiet.webp) [1920x1080_en](ux-audit/pass_1920x1080_en_quiet.webp) [1920x1080_ur](ux-audit/pass_1920x1080_ur_quiet.webp) · not captured: no shell bar |
| MGR-APPR-CARD-AMT | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-CARD-FACTS | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-CARD-HEAD | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-CARD-NO | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-CARD-TITLE | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-CARD-YES | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-EMPTY | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-MINI | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-OFFLINE | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-ORDER | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-PIN-DOTS | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-PIN-ERR | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-PIN-KEYS | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-PIN-TITLE | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-TOP-BACK | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-TOP-TITLE | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-APPR-TOP-TRAY | **approve**: [390x844_en](ux-audit/phone_390x844_en_approve.webp) [390x844_ur](ux-audit/phone_390x844_ur_approve.webp) |
| MGR-BAN-MORE | **landing**: [390x844_en](ux-audit/phone_390x844_en_landing.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing.webp) · **landing-full**: [390x844_en](ux-audit/phone_390x844_en_landing-full.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing-full.webp) |
| MGR-BAN-OPEN | **landing**: [390x844_en](ux-audit/phone_390x844_en_landing.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing.webp) · **landing-full**: [390x844_en](ux-audit/phone_390x844_en_landing-full.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing-full.webp) |
| MGR-BAN-OTHER | **landing**: [390x844_en](ux-audit/phone_390x844_en_landing.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing.webp) · **landing-full**: [390x844_en](ux-audit/phone_390x844_en_landing-full.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing-full.webp) |
| MGR-BAN-STACK | **landing**: [390x844_en](ux-audit/phone_390x844_en_landing.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing.webp) · **landing-full**: [390x844_en](ux-audit/phone_390x844_en_landing-full.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing-full.webp) |
| MGR-BAN-STACK-WAITING | **landing**: [390x844_en](ux-audit/phone_390x844_en_landing.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing.webp) · **landing-full**: [390x844_en](ux-audit/phone_390x844_en_landing-full.webp) [390x844_ur](ux-audit/phone_390x844_ur_landing-full.webp) |
| MGR-CARRY-DLG | **dayclose-carry**: [390x844_en](ux-audit/phone_390x844_en_dayclose-carry.webp) · not captured: Carry tapped |
| MGR-CLOSE-BTN | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-CLOSEDVIEW | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-COUNT | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-DONE | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-FIX-ANSWER | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-FIX-OPEN | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-FIX-SHIFT | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-KITCHEN | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-ROW- | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-SIDE | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-TITLE | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-UNBILLED | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-CLOSE-WORD | **close-day**: [390x844_en](ux-audit/phone_390x844_en_close-day.webp) [390x844_ur](ux-audit/phone_390x844_ur_close-day.webp) |
| MGR-DAYS-OLDER | **closed-days**: [390x844_en](ux-audit/phone_390x844_en_closed-days.webp) [390x844_ur](ux-audit/phone_390x844_ur_closed-days.webp) |
| MGR-DAYS-PRINT | **closed-days**: [390x844_en](ux-audit/phone_390x844_en_closed-days.webp) [390x844_ur](ux-audit/phone_390x844_ur_closed-days.webp) |
| MGR-DAYS-REPORT | **closed-days**: [390x844_en](ux-audit/phone_390x844_en_closed-days.webp) [390x844_ur](ux-audit/phone_390x844_ur_closed-days.webp) |
| MGR-DAYS-ROW | **closed-days**: [390x844_en](ux-audit/phone_390x844_en_closed-days.webp) [390x844_ur](ux-audit/phone_390x844_ur_closed-days.webp) |
| MGR-FLOOR-BANNER-HOLD | **floor**: [390x844_en](ux-audit/phone_390x844_en_floor.webp) [390x844_ur](ux-audit/phone_390x844_ur_floor.webp) |
| MGR-FLOOR-COMPBOX | **floor**: [390x844_en](ux-audit/phone_390x844_en_floor.webp) [390x844_ur](ux-audit/phone_390x844_ur_floor.webp) |
| MGR-FLOOR-STACK | **floor**: [390x844_en](ux-audit/phone_390x844_en_floor.webp) [390x844_ur](ux-audit/phone_390x844_ur_floor.webp) |
| MGR-FLOOR-VOIDBOX | **floor**: [390x844_en](ux-audit/phone_390x844_en_floor.webp) [390x844_ur](ux-audit/phone_390x844_ur_floor.webp) |
| MGR-HOME-CLOSE | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-FAILED | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-KPI- | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-KPI-NET | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-OFFLINE | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-REQ-ANSWER | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-REQ-CARD | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-STARTDAY | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-TITLE | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-TOOL-AUDIT | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-TOOL-DAYS | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-TOOL-SHIFTS | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-TOOL-TODAY | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-TOOL-TRAIL | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-TOOL-VERIFY | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-HOME-ZONE | **manager**: [390x844_en](ux-audit/phone_390x844_en_manager.webp) [390x844_ur](ux-audit/phone_390x844_ur_manager.webp) |
| MGR-INBOX-EMPTY | **inbox**: [390x844_en](ux-audit/phone_390x844_en_inbox.webp) [390x844_ur](ux-audit/phone_390x844_ur_inbox.webp) |
| MGR-INBOX-OPEN | **inbox**: [390x844_en](ux-audit/phone_390x844_en_inbox.webp) [390x844_ur](ux-audit/phone_390x844_ur_inbox.webp) |
| MGR-INBOX-RO | **inbox**: [390x844_en](ux-audit/phone_390x844_en_inbox.webp) [390x844_ur](ux-audit/phone_390x844_ur_inbox.webp) |
| MGR-INBOX-TODAY | **inbox**: [390x844_en](ux-audit/phone_390x844_en_inbox.webp) [390x844_ur](ux-audit/phone_390x844_ur_inbox.webp) |
| MGR-NR-DLG | **verify-notreceived**: [390x844_en](ux-audit/phone_390x844_en_verify-notreceived.webp) [390x844_ur](ux-audit/phone_390x844_ur_verify-notreceived.webp) · not captured: Not received tapped |
| MGR-PIN-HELP | **answer-pin**: [390x844_en](ux-audit/phone_390x844_en_answer-pin.webp) [390x844_ur](ux-audit/phone_390x844_ur_answer-pin.webp) |
| MGR-PIN-KEYS | **answer-pin**: [390x844_en](ux-audit/phone_390x844_en_answer-pin.webp) [390x844_ur](ux-audit/phone_390x844_ur_answer-pin.webp) |
| MGR-PIN-NOTSAVED | not captured: needs an answer not saved |
| MGR-PIN-TITLE | **answer-pin**: [390x844_en](ux-audit/phone_390x844_en_answer-pin.webp) [390x844_ur](ux-audit/phone_390x844_ur_answer-pin.webp) |
| MGR-REQ-CARD | **requests**: [390x844_en](ux-audit/phone_390x844_en_requests.webp) [390x844_ur](ux-audit/phone_390x844_ur_requests.webp) · **request-1**: [390x844_en](ux-audit/phone_390x844_en_request-1.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-1.webp) · **request-2**: [390x844_en](ux-audit/phone_390x844_en_request-2.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-2.webp) · **request-3**: [390x844_en](ux-audit/phone_390x844_en_request-3.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-3.webp) |
| MGR-REQ-EMPTY | **requests**: [390x844_en](ux-audit/phone_390x844_en_requests.webp) [390x844_ur](ux-audit/phone_390x844_ur_requests.webp) · **request-1**: [390x844_en](ux-audit/phone_390x844_en_request-1.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-1.webp) · **request-2**: [390x844_en](ux-audit/phone_390x844_en_request-2.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-2.webp) · **request-3**: [390x844_en](ux-audit/phone_390x844_en_request-3.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-3.webp) |
| MGR-REQ-GROUPHDR | **requests**: [390x844_en](ux-audit/phone_390x844_en_requests.webp) [390x844_ur](ux-audit/phone_390x844_ur_requests.webp) · **request-1**: [390x844_en](ux-audit/phone_390x844_en_request-1.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-1.webp) · **request-2**: [390x844_en](ux-audit/phone_390x844_en_request-2.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-2.webp) · **request-3**: [390x844_en](ux-audit/phone_390x844_en_request-3.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-3.webp) |
| MGR-REQ-LEAVING | **answer-after**: [390x844_en](ux-audit/phone_390x844_en_answer-after.webp) [390x844_ur](ux-audit/phone_390x844_ur_answer-after.webp) · not captured: a request answered live |
| MGR-REQ-LIST | **requests**: [390x844_en](ux-audit/phone_390x844_en_requests.webp) [390x844_ur](ux-audit/phone_390x844_ur_requests.webp) · **request-1**: [390x844_en](ux-audit/phone_390x844_en_request-1.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-1.webp) · **request-2**: [390x844_en](ux-audit/phone_390x844_en_request-2.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-2.webp) · **request-3**: [390x844_en](ux-audit/phone_390x844_en_request-3.webp) [390x844_ur](ux-audit/phone_390x844_ur_request-3.webp) |
| MGR-SHEET-DONE | **answer-done**: [390x844_en](ux-audit/phone_390x844_en_answer-done.webp) [390x844_ur](ux-audit/phone_390x844_ur_answer-done.webp) · not captured: an answer saved |
| MGR-SHEET-NO | **answer-open**: [390x844_en](ux-audit/phone_390x844_en_answer-open.webp) [390x844_ur](ux-audit/phone_390x844_ur_answer-open.webp) |
| MGR-SHEET-RESULT | **answer-done**: [390x844_en](ux-audit/phone_390x844_en_answer-done.webp) [390x844_ur](ux-audit/phone_390x844_ur_answer-done.webp) |
| MGR-SHEET-SHARED | not captured |
| MGR-TODAY-BYHOW | **today-so-far**: [390x844_en](ux-audit/phone_390x844_en_today-so-far.webp) [390x844_ur](ux-audit/phone_390x844_ur_today-so-far.webp) |
| MGR-TODAY-DISC | **today-so-far**: [390x844_en](ux-audit/phone_390x844_en_today-so-far.webp) [390x844_ur](ux-audit/phone_390x844_ur_today-so-far.webp) |
| MGR-TODAY-KPI- | **today-so-far**: [390x844_en](ux-audit/phone_390x844_en_today-so-far.webp) [390x844_ur](ux-audit/phone_390x844_ur_today-so-far.webp) |
| MGR-TODAY-OPEN | **today-so-far**: [390x844_en](ux-audit/phone_390x844_en_today-so-far.webp) [390x844_ur](ux-audit/phone_390x844_ur_today-so-far.webp) |
| MGR-TODAY-PRINT | **today-so-far**: [390x844_en](ux-audit/phone_390x844_en_today-so-far.webp) [390x844_ur](ux-audit/phone_390x844_ur_today-so-far.webp) |
| MGR-TODAY-SHIFTS | **today-so-far**: [390x844_en](ux-audit/phone_390x844_en_today-so-far.webp) [390x844_ur](ux-audit/phone_390x844_ur_today-so-far.webp) |
| MGR-TRAIL-BACK | **money-trail**: [390x844_en](ux-audit/phone_390x844_en_money-trail.webp) [390x844_ur](ux-audit/phone_390x844_ur_money-trail.webp) |
| MGR-TRAIL-BYPERSON | **money-trail**: [390x844_en](ux-audit/phone_390x844_en_money-trail.webp) [390x844_ur](ux-audit/phone_390x844_ur_money-trail.webp) |
| MGR-TRAIL-FILTER- | **money-trail**: [390x844_en](ux-audit/phone_390x844_en_money-trail.webp) [390x844_ur](ux-audit/phone_390x844_ur_money-trail.webp) |
| MGR-TRAIL-ROW | **money-trail**: [390x844_en](ux-audit/phone_390x844_en_money-trail.webp) [390x844_ur](ux-audit/phone_390x844_ur_money-trail.webp) |
| MGR-TRAIL-SUB | **money-trail**: [390x844_en](ux-audit/phone_390x844_en_money-trail.webp) [390x844_ur](ux-audit/phone_390x844_ur_money-trail.webp) |
| MGR-VERIFY-EMPTY | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-ERRTOAST | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-FAILED | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-LIST | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-OFFLINE | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-ROW-BILL | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-ROW-DONE | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-ROW-MATCHED | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-ROW-NOTRECV | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-ROW-WALLET | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |
| MGR-VERIFY-TOP | **to-verify**: [390x844_en](ux-audit/phone_390x844_en_to-verify.webp) [390x844_ur](ux-audit/phone_390x844_ur_to-verify.webp) |

## Part E · What the capture showed (facts from the screenshots, kit B, 2026-12-14)

| # | Where (screenshot) | What shows | Element ID |
|---|---|---|---|
| E1 | `pass_1280x800_en_rush.png` (all Pass sizes) | **Token 9's footer text overflows over its buttons**: the part hand-over label "…nd over 3 of 4 · Chicken Karahi — Half r…" is drawn across the disabled Ready box, the hand-over icon and Reprint (a HOLD AT PASS card with one line refunded). | PASS-FOOT-PART |
| E2 | `pass_1280x800_en_card-paylater.png` | Token 7's due pill "Due Rs 3,118 — customer pays at counte" is cut at the card edge, and the line's chip row ends in "next rou…" under it. | PASS-SLOT-DUE, PASS-LINE-CHIPS |
| E3 | `pass_*_rush.png` | The station strip shows (BBQ, Counter, Handi, Tandoor "No screen", Karahi "Screen offline") because one station is dark (no KDS open on the Karahi screen): the strip row costs ~50 px of the card area at 1280 × 800. | PASS-STRIP, PASS-STRIP-TILE-DARK |
| E4 | `pass_1280x800_en_card-family.png` | T6 (15 order lines) shows 2 lines per card at 1280 × 800; the rest scroll inside the card; its footer says "0 of 16 ready" (a counter-station line or units counted, not the 15 order lines). | PASS-CARD-LINES, PASS-FOOT-READY |
| E5 | `pass_1280x800_en_rush.png` | Token 5 (Ready 1:32 ago, not collected) is amber with "Handed to customer"; a card that is Ready but not late (T3) keeps the plain Ready ring. | PASS-CARD-NOTCOLLECTED, PASS-SLOT-READYBAND |
| E6 | `pass_*_hole-before-tidy.png`, `pass_*_after-tidy.png` | After a hand-over the card's slot stays empty and the dock shows "Tidy · n"; Tidy lays the cards out again. With two languages on one seed the second hand-over (a dine-in round to a waiter) keeps its card ("sent"), so Tidy stays off: the capture runs one language per seed for the live states. |
| E7 | `phone_390x844_*_landing.png` | A phone with an owner opens straight on the PIN pad (no name list). | MGR-PIN-KEYS |
| E8 | `phone_390x844_en_requests.png` | Requests at 390 px: the "Waiting: 1 new · Open inbox" banner sits above the list; each request card is ~330 px tall (ring timer, tag, title, from, facts, amount + Answer); the cash-drop card's title wraps to 3 lines ("Cash to safe · Sana · Rs 2,000 · Drawer …"); only 2 cards fit on one screen. | MGR-BAN-STACK, MGR-REQ-CARD |
| E9 | `desk_*_landing.png`, `desk_*_bills.png` vs `desk_*_pay-*.png` | The first desk shots (Rehan, no shift of his own) show "No shift open" and the open-shift panel; the pay-flow shots (`pay-*`, Faraz with his own shift) show the real paying screen: cash with notes and change (`pay-cash-notes`), split (`pay-split`), card needs the bank first (`pay-card`: "Pick the card's bank first" when the code is typed before the bank), Not printed (`pay-not-printed`). |
| E10 | `kds_*_rush.png` | The KDS (audit, Karahi) shows the Karahi lines of the rush. | (reference) |

The Urdu shots show the English fallbacks listed in Part A §5 and Part B (strings with no `ur.ts` entry).

| E11 | `pass_*_rush-banner.png` | A line refunded while the Pass is open (Sadiq approves on Phone 2 (audit)) shows in the dock strip at the bottom: "Refunded · don't cook · Token 6 · 1 × …" + OK; the grid does not move. |
| E12 | `waiter_*_order-cart-full.png`, `waiter_600x928_*_order-cart-tab.png` | The order screen with 16 items: landscape keeps menu + cart side by side (cart list scrolls inside the right column, total / Send fixed); portrait splits Menu / Cart tabs, with Send fixed at the bottom.|

## Part F · Screenshot list

270 files, `<screen>_<W>x<H>_<lang>_<state>.png`, captured by `tools/qa/ux-shots.cjs` (headless Chromium; isMobile + hasTouch + deviceScaleFactor on the TCL and phone sizes).

| File | What it shows |
|---|---|
| [desk_1280x800_en_bill-t7.webp](ux-audit/desk_1280x800_en_bill-t7.webp) | Cashier desk: T7 bill open (bill asked, discount waiting) |
| [desk_1280x800_en_bills.webp](ux-audit/desk_1280x800_en_bills.webp) | Cashier desk: open bills (To pay) |
| [desk_1280x800_en_landing.webp](ux-audit/desk_1280x800_en_landing.webp) | Cashier desk (audit kiosk, Rehan) right after sign-in |
| [desk_1280x800_en_tables.webp](ux-audit/desk_1280x800_en_tables.webp) | Cashier desk: the floor |
| [desk_1280x800_en_takeaway.webp](ux-audit/desk_1280x800_en_takeaway.webp) | Cashier desk: takeaway order screen |
| [desk_1280x800_ur_bill-t7.webp](ux-audit/desk_1280x800_ur_bill-t7.webp) | Cashier desk: T7 bill open (bill asked, discount waiting) |
| [desk_1280x800_ur_bills.webp](ux-audit/desk_1280x800_ur_bills.webp) | Cashier desk: open bills (To pay) |
| [desk_1280x800_ur_landing.webp](ux-audit/desk_1280x800_ur_landing.webp) | Cashier desk (audit kiosk, Rehan) right after sign-in |
| [desk_1280x800_ur_tables.webp](ux-audit/desk_1280x800_ur_tables.webp) | Cashier desk: the floor |
| [desk_1280x800_ur_takeaway.webp](ux-audit/desk_1280x800_ur_takeaway.webp) | Cashier desk: takeaway order screen |
| [desk_1366x768_en_bill-t7.webp](ux-audit/desk_1366x768_en_bill-t7.webp) | Cashier desk: T7 bill open (bill asked, discount waiting) |
| [desk_1366x768_en_bills.webp](ux-audit/desk_1366x768_en_bills.webp) | Cashier desk: open bills (To pay) |
| [desk_1366x768_en_landing.webp](ux-audit/desk_1366x768_en_landing.webp) | Cashier desk (audit kiosk, Rehan) right after sign-in |
| [desk_1366x768_en_pay-bill-t3.webp](ux-audit/desk_1366x768_en_pay-bill-t3.webp) | Desk: T3 open |
| [desk_1366x768_en_pay-bill-t6.webp](ux-audit/desk_1366x768_en_pay-bill-t6.webp) | Desk: T6 open (family table, still eating) |
| [desk_1366x768_en_pay-bill.webp](ux-audit/desk_1366x768_en_pay-bill.webp) | Desk: Token 7 open (pay later, Rs 3,118) |
| [desk_1366x768_en_pay-card-paid.webp](ux-audit/desk_1366x768_en_pay-card-paid.webp) | Desk: card paid while the Counter printer is unreachable |
| [desk_1366x768_en_pay-card.webp](ux-audit/desk_1366x768_en_pay-card.webp) | Desk: card chosen: pick the bank, then the approval code |
| [desk_1366x768_en_pay-cash-notes.webp](ux-audit/desk_1366x768_en_pay-cash-notes.webp) | Desk: cash, the customer gave Rs 5,000 (change shown) |
| [desk_1366x768_en_pay-cash-paid.webp](ux-audit/desk_1366x768_en_pay-cash-paid.webp) | Desk: right after Paid (receipt / toast) |
| [desk_1366x768_en_pay-cash.webp](ux-audit/desk_1366x768_en_pay-cash.webp) | Desk: cash chosen |
| [desk_1366x768_en_pay-not-printed.webp](ux-audit/desk_1366x768_en_pay-not-printed.webp) | Desk: ~8 s later: the receipt waits as Not printed |
| [desk_1366x768_en_pay-shift-closed.webp](ux-audit/desk_1366x768_en_pay-shift-closed.webp) | Desk: Faraz signed in, no shift: the open-shift panel |
| [desk_1366x768_en_pay-shift-open.webp](ux-audit/desk_1366x768_en_pay-shift-open.webp) | Desk: shift open (Rs 5,000 float), To pay list |
| [desk_1366x768_en_pay-split.webp](ux-audit/desk_1366x768_en_pay-split.webp) | Desk: split (s) on T6 |
| [desk_1366x768_en_tables.webp](ux-audit/desk_1366x768_en_tables.webp) | Cashier desk: the floor |
| [desk_1366x768_en_takeaway.webp](ux-audit/desk_1366x768_en_takeaway.webp) | Cashier desk: takeaway order screen |
| [desk_1366x768_ur_bill-t7.webp](ux-audit/desk_1366x768_ur_bill-t7.webp) | Cashier desk: T7 bill open (bill asked, discount waiting) |
| [desk_1366x768_ur_bills.webp](ux-audit/desk_1366x768_ur_bills.webp) | Cashier desk: open bills (To pay) |
| [desk_1366x768_ur_landing.webp](ux-audit/desk_1366x768_ur_landing.webp) | Cashier desk (audit kiosk, Rehan) right after sign-in |
| [desk_1366x768_ur_pay-bill-t3.webp](ux-audit/desk_1366x768_ur_pay-bill-t3.webp) | Desk: T3 open |
| [desk_1366x768_ur_pay-bill-t6.webp](ux-audit/desk_1366x768_ur_pay-bill-t6.webp) | Desk: T6 open (family table, still eating) |
| [desk_1366x768_ur_pay-bill.webp](ux-audit/desk_1366x768_ur_pay-bill.webp) | Desk: Token 7 open (pay later, Rs 3,118) |
| [desk_1366x768_ur_pay-card-paid.webp](ux-audit/desk_1366x768_ur_pay-card-paid.webp) | Desk: card paid while the Counter printer is unreachable |
| [desk_1366x768_ur_pay-card.webp](ux-audit/desk_1366x768_ur_pay-card.webp) | Desk: card chosen: pick the bank, then the approval code |
| [desk_1366x768_ur_pay-cash-notes.webp](ux-audit/desk_1366x768_ur_pay-cash-notes.webp) | Desk: cash, the customer gave Rs 5,000 (change shown) |
| [desk_1366x768_ur_pay-cash-paid.webp](ux-audit/desk_1366x768_ur_pay-cash-paid.webp) | Desk: right after Paid (receipt / toast) |
| [desk_1366x768_ur_pay-cash.webp](ux-audit/desk_1366x768_ur_pay-cash.webp) | Desk: cash chosen |
| [desk_1366x768_ur_pay-not-printed.webp](ux-audit/desk_1366x768_ur_pay-not-printed.webp) | Desk: ~8 s later: the receipt waits as Not printed |
| [desk_1366x768_ur_pay-shift-closed.webp](ux-audit/desk_1366x768_ur_pay-shift-closed.webp) | Desk: Faraz signed in, no shift: the open-shift panel |
| [desk_1366x768_ur_pay-shift-open.webp](ux-audit/desk_1366x768_ur_pay-shift-open.webp) | Desk: shift open (Rs 5,000 float), To pay list |
| [desk_1366x768_ur_pay-split.webp](ux-audit/desk_1366x768_ur_pay-split.webp) | Desk: split (s) on T6 |
| [desk_1366x768_ur_tables.webp](ux-audit/desk_1366x768_ur_tables.webp) | Cashier desk: the floor |
| [desk_1366x768_ur_takeaway.webp](ux-audit/desk_1366x768_ur_takeaway.webp) | Cashier desk: takeaway order screen |
| [desk_1920x1080_en_bill-t7.webp](ux-audit/desk_1920x1080_en_bill-t7.webp) | Cashier desk: T7 bill open (bill asked, discount waiting) |
| [desk_1920x1080_en_bills.webp](ux-audit/desk_1920x1080_en_bills.webp) | Cashier desk: open bills (To pay) |
| [desk_1920x1080_en_landing.webp](ux-audit/desk_1920x1080_en_landing.webp) | Cashier desk (audit kiosk, Rehan) right after sign-in |
| [desk_1920x1080_en_pay-bill-t3.webp](ux-audit/desk_1920x1080_en_pay-bill-t3.webp) | Desk: T3 open |
| [desk_1920x1080_en_pay-bill-t6.webp](ux-audit/desk_1920x1080_en_pay-bill-t6.webp) | Desk: T6 open (family table, still eating) |
| [desk_1920x1080_en_pay-bill.webp](ux-audit/desk_1920x1080_en_pay-bill.webp) | Desk: Token 7 open (pay later, Rs 3,118) |
| [desk_1920x1080_en_pay-card-paid.webp](ux-audit/desk_1920x1080_en_pay-card-paid.webp) | Desk: card paid while the Counter printer is unreachable |
| [desk_1920x1080_en_pay-card.webp](ux-audit/desk_1920x1080_en_pay-card.webp) | Desk: card chosen: pick the bank, then the approval code |
| [desk_1920x1080_en_pay-cash-notes.webp](ux-audit/desk_1920x1080_en_pay-cash-notes.webp) | Desk: cash, the customer gave Rs 5,000 (change shown) |
| [desk_1920x1080_en_pay-cash-paid.webp](ux-audit/desk_1920x1080_en_pay-cash-paid.webp) | Desk: right after Paid (receipt / toast) |
| [desk_1920x1080_en_pay-cash.webp](ux-audit/desk_1920x1080_en_pay-cash.webp) | Desk: cash chosen |
| [desk_1920x1080_en_pay-not-printed.webp](ux-audit/desk_1920x1080_en_pay-not-printed.webp) | Desk: ~8 s later: the receipt waits as Not printed |
| [desk_1920x1080_en_pay-shift-closed.webp](ux-audit/desk_1920x1080_en_pay-shift-closed.webp) | Desk: Faraz signed in, no shift: the open-shift panel |
| [desk_1920x1080_en_pay-shift-open.webp](ux-audit/desk_1920x1080_en_pay-shift-open.webp) | Desk: shift open (Rs 5,000 float), To pay list |
| [desk_1920x1080_en_pay-split.webp](ux-audit/desk_1920x1080_en_pay-split.webp) | Desk: split (s) on T6 |
| [desk_1920x1080_en_tables.webp](ux-audit/desk_1920x1080_en_tables.webp) | Cashier desk: the floor |
| [desk_1920x1080_en_takeaway.webp](ux-audit/desk_1920x1080_en_takeaway.webp) | Cashier desk: takeaway order screen |
| [desk_1920x1080_ur_bill-t7.webp](ux-audit/desk_1920x1080_ur_bill-t7.webp) | Cashier desk: T7 bill open (bill asked, discount waiting) |
| [desk_1920x1080_ur_bills.webp](ux-audit/desk_1920x1080_ur_bills.webp) | Cashier desk: open bills (To pay) |
| [desk_1920x1080_ur_landing.webp](ux-audit/desk_1920x1080_ur_landing.webp) | Cashier desk (audit kiosk, Rehan) right after sign-in |
| [desk_1920x1080_ur_pay-bill-t3.webp](ux-audit/desk_1920x1080_ur_pay-bill-t3.webp) | Desk: T3 open |
| [desk_1920x1080_ur_pay-bill-t6.webp](ux-audit/desk_1920x1080_ur_pay-bill-t6.webp) | Desk: T6 open (family table, still eating) |
| [desk_1920x1080_ur_pay-bill.webp](ux-audit/desk_1920x1080_ur_pay-bill.webp) | Desk: Token 7 open (pay later, Rs 3,118) |
| [desk_1920x1080_ur_pay-card-paid.webp](ux-audit/desk_1920x1080_ur_pay-card-paid.webp) | Desk: card paid while the Counter printer is unreachable |
| [desk_1920x1080_ur_pay-card.webp](ux-audit/desk_1920x1080_ur_pay-card.webp) | Desk: card chosen: pick the bank, then the approval code |
| [desk_1920x1080_ur_pay-cash-notes.webp](ux-audit/desk_1920x1080_ur_pay-cash-notes.webp) | Desk: cash, the customer gave Rs 5,000 (change shown) |
| [desk_1920x1080_ur_pay-cash-paid.webp](ux-audit/desk_1920x1080_ur_pay-cash-paid.webp) | Desk: right after Paid (receipt / toast) |
| [desk_1920x1080_ur_pay-cash.webp](ux-audit/desk_1920x1080_ur_pay-cash.webp) | Desk: cash chosen |
| [desk_1920x1080_ur_pay-not-printed.webp](ux-audit/desk_1920x1080_ur_pay-not-printed.webp) | Desk: ~8 s later: the receipt waits as Not printed |
| [desk_1920x1080_ur_pay-shift-closed.webp](ux-audit/desk_1920x1080_ur_pay-shift-closed.webp) | Desk: Faraz signed in, no shift: the open-shift panel |
| [desk_1920x1080_ur_pay-shift-open.webp](ux-audit/desk_1920x1080_ur_pay-shift-open.webp) | Desk: shift open (Rs 5,000 float), To pay list |
| [desk_1920x1080_ur_pay-split.webp](ux-audit/desk_1920x1080_ur_pay-split.webp) | Desk: split (s) on T6 |
| [desk_1920x1080_ur_tables.webp](ux-audit/desk_1920x1080_ur_tables.webp) | Cashier desk: the floor |
| [desk_1920x1080_ur_takeaway.webp](ux-audit/desk_1920x1080_ur_takeaway.webp) | Cashier desk: takeaway order screen |
| [kds_1000x528_en_rush.webp](ux-audit/kds_1000x528_en_rush.webp) | Kitchen screen (Karahi station) during the rush |
| [kds_1000x528_ur_rush.webp](ux-audit/kds_1000x528_ur_rush.webp) | Kitchen screen (Karahi station) during the rush |
| [kds_1280x800_en_rush.webp](ux-audit/kds_1280x800_en_rush.webp) | Kitchen screen (Karahi station) during the rush |
| [kds_1280x800_ur_rush.webp](ux-audit/kds_1280x800_ur_rush.webp) | Kitchen screen (Karahi station) during the rush |
| [pass_1000x528_en_after-tidy.webp](ux-audit/pass_1000x528_en_after-tidy.webp) | After Tidy: the cards laid out again |
| [pass_1000x528_en_card-comp-waiting.webp](ux-audit/pass_1000x528_en_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_1000x528_en_card-cooking.webp](ux-audit/pass_1000x528_en_card-cooking.webp) | Token 6: paid, cooking |
| [pass_1000x528_en_card-counter-only.webp](ux-audit/pass_1000x528_en_card-counter-only.webp) | Token 8: counter-only token |
| [pass_1000x528_en_card-family.webp](ux-audit/pass_1000x528_en_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_1000x528_en_card-handed-round.webp](ux-audit/pass_1000x528_en_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_1000x528_en_card-late.webp](ux-audit/pass_1000x528_en_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_1000x528_en_card-paylater.webp](ux-audit/pass_1000x528_en_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_1000x528_en_card-ready.webp](ux-audit/pass_1000x528_en_card-ready.webp) | T3: Ready at the Pass |
| [pass_1000x528_en_card-refunded.webp](ux-audit/pass_1000x528_en_card-refunded.webp) | Token 9: one line refunded |
| [pass_1000x528_en_handover-sheet.webp](ux-audit/pass_1000x528_en_handover-sheet.webp) | Hand over tapped on Token 5: what opens |
| [pass_1000x528_en_hole-before-tidy.webp](ux-audit/pass_1000x528_en_hole-before-tidy.webp) | Token 5 gone: its slot stays empty until Tidy (Tidy shows the count) |
| [pass_1000x528_en_quiet.webp](ux-audit/pass_1000x528_en_quiet.webp) | Pass, day open, no orders yet |
| [pass_1000x528_en_rush-banner-later.webp](ux-audit/pass_1000x528_en_rush-banner-later.webp) | The same, ~10 s later |
| [pass_1000x528_en_rush-banner.webp](ux-audit/pass_1000x528_en_rush-banner.webp) | Pass right after a line of Token 6 was refunded live (Sadiq approved): the refund notice in the banner strip / dock |
| [pass_1000x528_en_rush-family-scrolled.webp](ux-audit/pass_1000x528_en_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_1000x528_en_rush.webp](ux-audit/pass_1000x528_en_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [pass_1000x528_en_toast.webp](ux-audit/pass_1000x528_en_toast.webp) | Right after the hand-over of Token 5: the toast / Undo |
| [pass_1000x528_ur_after-tidy.webp](ux-audit/pass_1000x528_ur_after-tidy.webp) | After Tidy: the cards laid out again |
| [pass_1000x528_ur_card-comp-waiting.webp](ux-audit/pass_1000x528_ur_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_1000x528_ur_card-cooking.webp](ux-audit/pass_1000x528_ur_card-cooking.webp) | Token 6: paid, cooking |
| [pass_1000x528_ur_card-counter-only.webp](ux-audit/pass_1000x528_ur_card-counter-only.webp) | Token 8: counter-only token |
| [pass_1000x528_ur_card-family.webp](ux-audit/pass_1000x528_ur_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_1000x528_ur_card-handed-round.webp](ux-audit/pass_1000x528_ur_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_1000x528_ur_card-late.webp](ux-audit/pass_1000x528_ur_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_1000x528_ur_card-paylater.webp](ux-audit/pass_1000x528_ur_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_1000x528_ur_card-ready.webp](ux-audit/pass_1000x528_ur_card-ready.webp) | T3: Ready at the Pass |
| [pass_1000x528_ur_card-refunded.webp](ux-audit/pass_1000x528_ur_card-refunded.webp) | Token 9: one line refunded |
| [pass_1000x528_ur_handover-sheet.webp](ux-audit/pass_1000x528_ur_handover-sheet.webp) | Hand over tapped on Token 5: what opens |
| [pass_1000x528_ur_hole-before-tidy.webp](ux-audit/pass_1000x528_ur_hole-before-tidy.webp) | Token 5 gone: its slot stays empty until Tidy (Tidy shows the count) |
| [pass_1000x528_ur_quiet.webp](ux-audit/pass_1000x528_ur_quiet.webp) | Pass, day open, no orders yet |
| [pass_1000x528_ur_rush-banner-later.webp](ux-audit/pass_1000x528_ur_rush-banner-later.webp) | The same, ~10 s later |
| [pass_1000x528_ur_rush-banner.webp](ux-audit/pass_1000x528_ur_rush-banner.webp) | Pass right after a line of Token 6 was refunded live (Sadiq approved): the refund notice in the banner strip / dock |
| [pass_1000x528_ur_rush-family-scrolled.webp](ux-audit/pass_1000x528_ur_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_1000x528_ur_rush.webp](ux-audit/pass_1000x528_ur_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [pass_1000x528_ur_toast.webp](ux-audit/pass_1000x528_ur_toast.webp) | Right after the hand-over of Token 5: the toast / Undo |
| [pass_1280x800_en_after-tidy.webp](ux-audit/pass_1280x800_en_after-tidy.webp) | After Tidy: the cards laid out again |
| [pass_1280x800_en_card-comp-waiting.webp](ux-audit/pass_1280x800_en_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_1280x800_en_card-cooking.webp](ux-audit/pass_1280x800_en_card-cooking.webp) | Token 6: paid, cooking |
| [pass_1280x800_en_card-counter-only.webp](ux-audit/pass_1280x800_en_card-counter-only.webp) | Token 8: counter-only token |
| [pass_1280x800_en_card-family.webp](ux-audit/pass_1280x800_en_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_1280x800_en_card-handed-round.webp](ux-audit/pass_1280x800_en_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_1280x800_en_card-late.webp](ux-audit/pass_1280x800_en_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_1280x800_en_card-paylater.webp](ux-audit/pass_1280x800_en_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_1280x800_en_card-ready.webp](ux-audit/pass_1280x800_en_card-ready.webp) | T3: Ready at the Pass |
| [pass_1280x800_en_card-refunded.webp](ux-audit/pass_1280x800_en_card-refunded.webp) | Token 9: one line refunded |
| [pass_1280x800_en_confirm-notstarted.webp](ux-audit/pass_1280x800_en_confirm-notstarted.webp) | Done tapped on a line not started (T6): the confirm |
| [pass_1280x800_en_handover-sheet.webp](ux-audit/pass_1280x800_en_handover-sheet.webp) | Hand over tapped on Token 5: what opens |
| [pass_1280x800_en_hole-before-tidy.webp](ux-audit/pass_1280x800_en_hole-before-tidy.webp) | Token 5 gone: its slot stays empty until Tidy (Tidy shows the count) |
| [pass_1280x800_en_quiet.webp](ux-audit/pass_1280x800_en_quiet.webp) | Pass, day open, no orders yet |
| [pass_1280x800_en_rush-banner-later.webp](ux-audit/pass_1280x800_en_rush-banner-later.webp) | The same, ~10 s later |
| [pass_1280x800_en_rush-banner.webp](ux-audit/pass_1280x800_en_rush-banner.webp) | Pass right after a line of Token 6 was refunded live (Sadiq approved): the refund notice in the banner strip / dock |
| [pass_1280x800_en_rush-family-scrolled.webp](ux-audit/pass_1280x800_en_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_1280x800_en_rush.webp](ux-audit/pass_1280x800_en_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [pass_1280x800_en_toast.webp](ux-audit/pass_1280x800_en_toast.webp) | Right after the hand-over of Token 5: the toast / Undo |
| [pass_1280x800_ur_after-tidy.webp](ux-audit/pass_1280x800_ur_after-tidy.webp) | After Tidy: the cards laid out again |
| [pass_1280x800_ur_card-comp-waiting.webp](ux-audit/pass_1280x800_ur_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_1280x800_ur_card-cooking.webp](ux-audit/pass_1280x800_ur_card-cooking.webp) | Token 6: paid, cooking |
| [pass_1280x800_ur_card-counter-only.webp](ux-audit/pass_1280x800_ur_card-counter-only.webp) | Token 8: counter-only token |
| [pass_1280x800_ur_card-family.webp](ux-audit/pass_1280x800_ur_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_1280x800_ur_card-handed-round.webp](ux-audit/pass_1280x800_ur_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_1280x800_ur_card-late.webp](ux-audit/pass_1280x800_ur_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_1280x800_ur_card-paylater.webp](ux-audit/pass_1280x800_ur_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_1280x800_ur_card-ready.webp](ux-audit/pass_1280x800_ur_card-ready.webp) | T3: Ready at the Pass |
| [pass_1280x800_ur_card-refunded.webp](ux-audit/pass_1280x800_ur_card-refunded.webp) | Token 9: one line refunded |
| [pass_1280x800_ur_confirm-notstarted.webp](ux-audit/pass_1280x800_ur_confirm-notstarted.webp) | Done tapped on a line not started (T6): the confirm |
| [pass_1280x800_ur_handover-sheet.webp](ux-audit/pass_1280x800_ur_handover-sheet.webp) | Hand over tapped on Token 5: what opens |
| [pass_1280x800_ur_hole-before-tidy.webp](ux-audit/pass_1280x800_ur_hole-before-tidy.webp) | Token 5 gone: its slot stays empty until Tidy (Tidy shows the count) |
| [pass_1280x800_ur_quiet.webp](ux-audit/pass_1280x800_ur_quiet.webp) | Pass, day open, no orders yet |
| [pass_1280x800_ur_rush-banner-later.webp](ux-audit/pass_1280x800_ur_rush-banner-later.webp) | The same, ~10 s later |
| [pass_1280x800_ur_rush-banner.webp](ux-audit/pass_1280x800_ur_rush-banner.webp) | Pass right after a line of Token 6 was refunded live (Sadiq approved): the refund notice in the banner strip / dock |
| [pass_1280x800_ur_rush-family-scrolled.webp](ux-audit/pass_1280x800_ur_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_1280x800_ur_rush.webp](ux-audit/pass_1280x800_ur_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [pass_1280x800_ur_toast.webp](ux-audit/pass_1280x800_ur_toast.webp) | Right after the hand-over of Token 5: the toast / Undo |
| [pass_1920x1080_en_after-tidy.webp](ux-audit/pass_1920x1080_en_after-tidy.webp) | After Tidy: the cards laid out again |
| [pass_1920x1080_en_card-comp-waiting.webp](ux-audit/pass_1920x1080_en_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_1920x1080_en_card-cooking.webp](ux-audit/pass_1920x1080_en_card-cooking.webp) | Token 6: paid, cooking |
| [pass_1920x1080_en_card-counter-only.webp](ux-audit/pass_1920x1080_en_card-counter-only.webp) | Token 8: counter-only token |
| [pass_1920x1080_en_card-family.webp](ux-audit/pass_1920x1080_en_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_1920x1080_en_card-handed-round.webp](ux-audit/pass_1920x1080_en_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_1920x1080_en_card-late.webp](ux-audit/pass_1920x1080_en_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_1920x1080_en_card-paylater.webp](ux-audit/pass_1920x1080_en_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_1920x1080_en_card-ready.webp](ux-audit/pass_1920x1080_en_card-ready.webp) | T3: Ready at the Pass |
| [pass_1920x1080_en_card-refunded.webp](ux-audit/pass_1920x1080_en_card-refunded.webp) | Token 9: one line refunded |
| [pass_1920x1080_en_handover-sheet.webp](ux-audit/pass_1920x1080_en_handover-sheet.webp) | Hand over tapped on Token 5: what opens |
| [pass_1920x1080_en_hole-before-tidy.webp](ux-audit/pass_1920x1080_en_hole-before-tidy.webp) | Token 5 gone: its slot stays empty until Tidy (Tidy shows the count) |
| [pass_1920x1080_en_quiet.webp](ux-audit/pass_1920x1080_en_quiet.webp) | Pass, day open, no orders yet |
| [pass_1920x1080_en_rush-banner-later.webp](ux-audit/pass_1920x1080_en_rush-banner-later.webp) | The same, ~10 s later |
| [pass_1920x1080_en_rush-banner.webp](ux-audit/pass_1920x1080_en_rush-banner.webp) | Pass right after a line of Token 6 was refunded live (Sadiq approved): the refund notice in the banner strip / dock |
| [pass_1920x1080_en_rush-family-scrolled.webp](ux-audit/pass_1920x1080_en_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_1920x1080_en_rush.webp](ux-audit/pass_1920x1080_en_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [pass_1920x1080_en_toast.webp](ux-audit/pass_1920x1080_en_toast.webp) | Right after the hand-over of Token 5: the toast / Undo |
| [pass_1920x1080_ur_after-tidy.webp](ux-audit/pass_1920x1080_ur_after-tidy.webp) | After Tidy: the cards laid out again |
| [pass_1920x1080_ur_card-comp-waiting.webp](ux-audit/pass_1920x1080_ur_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_1920x1080_ur_card-cooking.webp](ux-audit/pass_1920x1080_ur_card-cooking.webp) | Token 6: paid, cooking |
| [pass_1920x1080_ur_card-counter-only.webp](ux-audit/pass_1920x1080_ur_card-counter-only.webp) | Token 8: counter-only token |
| [pass_1920x1080_ur_card-family.webp](ux-audit/pass_1920x1080_ur_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_1920x1080_ur_card-handed-round.webp](ux-audit/pass_1920x1080_ur_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_1920x1080_ur_card-late.webp](ux-audit/pass_1920x1080_ur_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_1920x1080_ur_card-paylater.webp](ux-audit/pass_1920x1080_ur_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_1920x1080_ur_card-ready.webp](ux-audit/pass_1920x1080_ur_card-ready.webp) | T3: Ready at the Pass |
| [pass_1920x1080_ur_card-refunded.webp](ux-audit/pass_1920x1080_ur_card-refunded.webp) | Token 9: one line refunded |
| [pass_1920x1080_ur_handover-sheet.webp](ux-audit/pass_1920x1080_ur_handover-sheet.webp) | Hand over tapped on Token 5: what opens |
| [pass_1920x1080_ur_hole-before-tidy.webp](ux-audit/pass_1920x1080_ur_hole-before-tidy.webp) | Token 5 gone: its slot stays empty until Tidy (Tidy shows the count) |
| [pass_1920x1080_ur_quiet.webp](ux-audit/pass_1920x1080_ur_quiet.webp) | Pass, day open, no orders yet |
| [pass_1920x1080_ur_rush-banner-later.webp](ux-audit/pass_1920x1080_ur_rush-banner-later.webp) | The same, ~10 s later |
| [pass_1920x1080_ur_rush-banner.webp](ux-audit/pass_1920x1080_ur_rush-banner.webp) | Pass right after a line of Token 6 was refunded live (Sadiq approved): the refund notice in the banner strip / dock |
| [pass_1920x1080_ur_rush-family-scrolled.webp](ux-audit/pass_1920x1080_ur_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_1920x1080_ur_rush.webp](ux-audit/pass_1920x1080_ur_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [pass_1920x1080_ur_toast.webp](ux-audit/pass_1920x1080_ur_toast.webp) | Right after the hand-over of Token 5: the toast / Undo |
| [pass_600x928_en_card-comp-waiting.webp](ux-audit/pass_600x928_en_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_600x928_en_card-cooking.webp](ux-audit/pass_600x928_en_card-cooking.webp) | Token 6: paid, cooking |
| [pass_600x928_en_card-counter-only.webp](ux-audit/pass_600x928_en_card-counter-only.webp) | Token 8: counter-only token |
| [pass_600x928_en_card-family.webp](ux-audit/pass_600x928_en_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_600x928_en_card-handed-round.webp](ux-audit/pass_600x928_en_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_600x928_en_card-late.webp](ux-audit/pass_600x928_en_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_600x928_en_card-paylater.webp](ux-audit/pass_600x928_en_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_600x928_en_card-ready.webp](ux-audit/pass_600x928_en_card-ready.webp) | T3: Ready at the Pass |
| [pass_600x928_en_card-refunded.webp](ux-audit/pass_600x928_en_card-refunded.webp) | Token 9: one line refunded |
| [pass_600x928_en_quiet-portrait.webp](ux-audit/pass_600x928_en_quiet-portrait.webp) | Pass, day open, no orders yet |
| [pass_600x928_en_rush-family-scrolled.webp](ux-audit/pass_600x928_en_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_600x928_en_rush.webp](ux-audit/pass_600x928_en_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [pass_600x928_ur_card-comp-waiting.webp](ux-audit/pass_600x928_ur_card-comp-waiting.webp) | T2: cooking, a comp request waiting |
| [pass_600x928_ur_card-cooking.webp](ux-audit/pass_600x928_ur_card-cooking.webp) | Token 6: paid, cooking |
| [pass_600x928_ur_card-counter-only.webp](ux-audit/pass_600x928_ur_card-counter-only.webp) | Token 8: counter-only token |
| [pass_600x928_ur_card-family.webp](ux-audit/pass_600x928_ur_card-family.webp) | T6 family card alone (15 lines; its own line list scrolled to the end where it scrolls) |
| [pass_600x928_ur_card-handed-round.webp](ux-audit/pass_600x928_ur_card-handed-round.webp) | T1: round 1 handed over, round 2 cooking (card still shows) |
| [pass_600x928_ur_card-late.webp](ux-audit/pass_600x928_ur_card-late.webp) | Token 5: Ready, not collected (late, amber) |
| [pass_600x928_ur_card-paylater.webp](ux-audit/pass_600x928_ur_card-paylater.webp) | Token 7: pay-later token (unpaid) |
| [pass_600x928_ur_card-ready.webp](ux-audit/pass_600x928_ur_card-ready.webp) | T3: Ready at the Pass |
| [pass_600x928_ur_card-refunded.webp](ux-audit/pass_600x928_ur_card-refunded.webp) | Token 9: one line refunded |
| [pass_600x928_ur_quiet-portrait.webp](ux-audit/pass_600x928_ur_quiet-portrait.webp) | Pass, day open, no orders yet |
| [pass_600x928_ur_rush-family-scrolled.webp](ux-audit/pass_600x928_ur_rush-family-scrolled.webp) | Pass scrolled to the T6 family card (15 lines) |
| [pass_600x928_ur_rush.webp](ux-audit/pass_600x928_ur_rush.webp) | Pass in rush: 9 cards (tokens 5-9, T1, T2, T3, T6) as they first lay out |
| [phone_390x844_en_answer-after.webp](ux-audit/phone_390x844_en_answer-after.webp) | After the answer: the request leaves the list |
| [phone_390x844_en_answer-done.webp](ux-audit/phone_390x844_en_answer-done.webp) | PIN entered: the Rejected ring (closes after 1.5 s) |
| [phone_390x844_en_answer-open.webp](ux-audit/phone_390x844_en_answer-open.webp) | A request opened on the phone: Approve / Reject |
| [phone_390x844_en_answer-pin.webp](ux-audit/phone_390x844_en_answer-pin.webp) | Reject tapped: the PIN step |
| [phone_390x844_en_approve.webp](ux-audit/phone_390x844_en_approve.webp) | Phone approvals (#/approve, PhoneApprovals): the waiting requests, oldest first |
| [phone_390x844_en_close-day.webp](ux-audit/phone_390x844_en_close-day.webp) | Close the day (blocked: the day is busy) |
| [phone_390x844_en_closed-days.webp](ux-audit/phone_390x844_en_closed-days.webp) | Closed days |
| [phone_390x844_en_dayclose-carry.webp](ux-audit/phone_390x844_en_dayclose-carry.webp) | Close the day: Carry tapped: the dialog |
| [phone_390x844_en_floor.webp](ux-audit/phone_390x844_en_floor.webp) | The floor on the phone (cards stack) |
| [phone_390x844_en_inbox.webp](ux-audit/phone_390x844_en_inbox.webp) | Inbox on the phone |
| [phone_390x844_en_landing-full.webp](ux-audit/phone_390x844_en_landing-full.webp) | the manager phone (Rehan, audit) right after sign-in, whole page |
| [phone_390x844_en_landing.webp](ux-audit/phone_390x844_en_landing.webp) | the manager phone (Rehan, audit) right after sign-in (the request stack) |
| [phone_390x844_en_manager.webp](ux-audit/phone_390x844_en_manager.webp) | Manager tools home |
| [phone_390x844_en_money-trail.webp](ux-audit/phone_390x844_en_money-trail.webp) | Money trail (petty cash, cash drop asked, return, payments) |
| [phone_390x844_en_request-1.webp](ux-audit/phone_390x844_en_request-1.webp) | Request card 1 on Requests |
| [phone_390x844_en_request-2.webp](ux-audit/phone_390x844_en_request-2.webp) | Request card 2 on Requests |
| [phone_390x844_en_request-3.webp](ux-audit/phone_390x844_en_request-3.webp) | Request card 3 on Requests |
| [phone_390x844_en_requests.webp](ux-audit/phone_390x844_en_requests.webp) | Requests: the three waiting (comp, discount, cash drop) |
| [phone_390x844_en_to-verify.webp](ux-audit/phone_390x844_en_to-verify.webp) | To verify: 4 wallet payments |
| [phone_390x844_en_today-so-far.webp](ux-audit/phone_390x844_en_today-so-far.webp) | Today so far (#/reports, TodaySoFar) |
| [phone_390x844_en_verify-notreceived.webp](ux-audit/phone_390x844_en_verify-notreceived.webp) | To verify: Not received tapped: the dialog (reasons, note) |
| [phone_390x844_ur_answer-after.webp](ux-audit/phone_390x844_ur_answer-after.webp) | After the answer: the request leaves the list |
| [phone_390x844_ur_answer-done.webp](ux-audit/phone_390x844_ur_answer-done.webp) | PIN entered: the Rejected ring (closes after 1.5 s) |
| [phone_390x844_ur_answer-open.webp](ux-audit/phone_390x844_ur_answer-open.webp) | A request opened on the phone: Approve / Reject |
| [phone_390x844_ur_answer-pin.webp](ux-audit/phone_390x844_ur_answer-pin.webp) | Reject tapped: the PIN step |
| [phone_390x844_ur_approve.webp](ux-audit/phone_390x844_ur_approve.webp) | Phone approvals (#/approve, PhoneApprovals): the waiting requests, oldest first |
| [phone_390x844_ur_close-day.webp](ux-audit/phone_390x844_ur_close-day.webp) | Close the day (blocked: the day is busy) |
| [phone_390x844_ur_closed-days.webp](ux-audit/phone_390x844_ur_closed-days.webp) | Closed days |
| [phone_390x844_ur_floor.webp](ux-audit/phone_390x844_ur_floor.webp) | The floor on the phone (cards stack) |
| [phone_390x844_ur_inbox.webp](ux-audit/phone_390x844_ur_inbox.webp) | Inbox on the phone |
| [phone_390x844_ur_landing-full.webp](ux-audit/phone_390x844_ur_landing-full.webp) | the manager phone (Rehan, audit) right after sign-in, whole page |
| [phone_390x844_ur_landing.webp](ux-audit/phone_390x844_ur_landing.webp) | the manager phone (Rehan, audit) right after sign-in (the request stack) |
| [phone_390x844_ur_manager.webp](ux-audit/phone_390x844_ur_manager.webp) | Manager tools home |
| [phone_390x844_ur_money-trail.webp](ux-audit/phone_390x844_ur_money-trail.webp) | Money trail (petty cash, cash drop asked, return, payments) |
| [phone_390x844_ur_request-1.webp](ux-audit/phone_390x844_ur_request-1.webp) | Request card 1 on Requests |
| [phone_390x844_ur_request-2.webp](ux-audit/phone_390x844_ur_request-2.webp) | Request card 2 on Requests |
| [phone_390x844_ur_request-3.webp](ux-audit/phone_390x844_ur_request-3.webp) | Request card 3 on Requests |
| [phone_390x844_ur_requests.webp](ux-audit/phone_390x844_ur_requests.webp) | Requests: the three waiting (comp, discount, cash drop) |
| [phone_390x844_ur_to-verify.webp](ux-audit/phone_390x844_ur_to-verify.webp) | To verify: 4 wallet payments |
| [phone_390x844_ur_today-so-far.webp](ux-audit/phone_390x844_ur_today-so-far.webp) | Today so far (#/reports, TodaySoFar) |
| [phone_390x844_ur_verify-notreceived.webp](ux-audit/phone_390x844_ur_verify-notreceived.webp) | To verify: Not received tapped: the dialog (reasons, note) |
| [waiter_1000x528_en_order-cart-full.webp](ux-audit/waiter_1000x528_en_order-cart-full.webp) | Order taker: cart with ~14 lines (not sent) |
| [waiter_1000x528_en_order-empty.webp](ux-audit/waiter_1000x528_en_order-empty.webp) | Order taker: a new dine-in order (empty cart) |
| [waiter_1000x528_en_tables.webp](ux-audit/waiter_1000x528_en_tables.webp) | Waiter (Junaid, Tablet audit): the floor map in the rush |
| [waiter_1000x528_ur_order-cart-full.webp](ux-audit/waiter_1000x528_ur_order-cart-full.webp) | Order taker: cart with ~14 lines (not sent) |
| [waiter_1000x528_ur_order-empty.webp](ux-audit/waiter_1000x528_ur_order-empty.webp) | Order taker: a new dine-in order (empty cart) |
| [waiter_1000x528_ur_tables.webp](ux-audit/waiter_1000x528_ur_tables.webp) | Waiter (Junaid, Tablet audit): the floor map in the rush |
| [waiter_600x928_en_order-cart-full.webp](ux-audit/waiter_600x928_en_order-cart-full.webp) | Order taker: cart with ~14 lines (not sent) |
| [waiter_600x928_en_order-cart-tab.webp](ux-audit/waiter_600x928_en_order-cart-tab.webp) | Order taker: the Cart tab (portrait) |
| [waiter_600x928_en_order-empty.webp](ux-audit/waiter_600x928_en_order-empty.webp) | Order taker: a new dine-in order (empty cart) |
| [waiter_600x928_en_tables.webp](ux-audit/waiter_600x928_en_tables.webp) | Waiter (Junaid, Tablet audit): the floor map in the rush |
| [waiter_600x928_ur_order-cart-full.webp](ux-audit/waiter_600x928_ur_order-cart-full.webp) | Order taker: cart with ~14 lines (not sent) |
| [waiter_600x928_ur_order-empty.webp](ux-audit/waiter_600x928_ur_order-empty.webp) | Order taker: a new dine-in order (empty cart) |
| [waiter_600x928_ur_tables.webp](ux-audit/waiter_600x928_ur_tables.webp) | Waiter (Junaid, Tablet audit): the floor map in the rush |

## Part G · Tablet target

**Status:** facts only, 2026-12-14, branch `lane-05/ux-tablet` (from `lane-05/ux-contract` @ c76087461). No app code changed. Owner ruling: the Pass and Manager tools always run on the **TCL 9198S tablet** (Android 11), not the kiosk and not a phone.

**How it was captured.** Kit B (qa-local + `seed-rush.ts`) could not run in the cloud session: the Postgres role there may not create databases, and the change to allow it was refused. The same state was built on the **e2e dine-in hub** (`apps/client/e2e/02-dine-fixture.ts` `bootDineHub`: stub cloud, SQLite under TMPDIR, its own tick loop on a fixed hub clock) by `apps/client/e2e/ux-capture/tablet.ts` (capture only, not a test). Every step goes through the hub's own HTTP commands, by the person who would do it, on their own paired device:
- **Pass:** 9 cards. Token 5 Ready and late, Token 6 cooking, Token 7 pay later (Due + Ask a manager), Token 8 counter-only and all done, Token 9 with Malai Boti refunded, T6 a 15-line family round, T3 Ready, T1 handed over to Bilal, T2 cooking with a comp waiting.
- **Requests (3):** comp (T2), discount (T7, Rs 200), cash drop (Rs 2,000, bag B-7).
- **To verify (4):** Easypaisa ×2, JazzCash, Raast.
- **Also:** petty cash Rs 350.

So the dine-in kit's menu and people show: Kashif runs the Pass, and Imran uses a **Manager tablet** (device type `tablet`, listed for the two managers, screens dine_in / takeaway / parking / cashier / manager). Headless Chromium, `isMobile` + touch. Each Pass size and language ran on its own fresh hub, because the hand-over changes the data. One hub served every Manager page, read-only: no PIN was entered. Screenshots are `pass_<w>x<h>_<lang>_<state>.webp` and `mgr-tablet_<w>x<h>_<lang>_<page>.webp` (`docs/reviews/ux-audit/index.md`, section "Tablet target"). The 14 `pass_1000x528_*` files of these 7 states replace the kit B files of the same name.

| Size | CSS px | dpr | Android |
|---|---|---|---|
| A | 1000 × 528 | 2 | density 320, system bars shown (today) |
| B | 1000 × 600 | 2 | full screen, bars hidden |
| C | 1250 × 678 | 1.6 | density 256, "Display size: small" |
| D | 1333 × 728 | 1.5 | density 240, "smallest" |
| portrait | 600 × 928 | 2 | Manager only (Pass is locked to landscape) |

### G1. Pass: measured from the DOM (state `rush`, card area scrolled to the top)

| | A en / ur | B en / ur | C en / ur | D en / ur |
|---|---|---|---|---|
| Top bar `.top` height | **127 / 141** | **127 / 141** | 80 / 80 | 80 / 80 |
| Brand block (`.top .brand`) | 357 × 119 en, 391 × 133 ur: "Alerts: Kashif — pauses at 9:02 PM" on 4 lines | same as A | one line (`.bind` 259 px, nowrap) | one line |
| Station strip `.pstrip` | 36 (y 135) | 36 | 36 | 36 |
| Banner strip `.pbanners` | hidden (0) | hidden | hidden | hidden |
| Alert stack `.abns` | not drawn | not drawn | not drawn | not drawn |
| Toast (`toast` state) | `.tk-toast.pass-undo` in the dock: y 466, h 52, w 901 / 868 | y 538 | y 616 | y 666 |
| Dock `.pdock` | 52 (y 464) | 52 (y 536) | 52 (y 614) | 52 (y 664) |
| Card area `.pscroll` (top · visible h) | 179 · 277 / 193 · 263 | 179 · 349 / 193 · 335 | 132 · 474 | 132 · 524 |
| `data-card-h` | **260** | **260** | **260** | **260** |
| Card width | 315 | 315 | 398 | 426 |
| Grid rows × cols (9 cards) | 3 × 3 | 3 × 3 | 3 × 3 | 3 × 3 |
| Rows fully in view | 1 | 1 | 1 | 1 |
| Row 2 visible (of 260 px) | 3 / 0 | 75 / 61 | 200 / 200 | 250 / 250 |
| Lines visible per card (`.pl` rows wholly inside `.pc__ls`), en / ur | 1–2 / 1 | 1–2 / 1 | 1–2 / 1 | 1–2 / 1 |
| T6 family card: lines visible of its rows | 1 of 13 | 1 of 13 | 1 of 13 | 1 of 13 |
| Footer buttons wholly on screen | 3 of 9 cards (row 1) | 3 of 9 | 3 of 9 | **6 of 9** (row 2's buttons on screen; its last ~10 px cut) |
| Anything overlapping a card | none (the toast and the dock sit below the card area) | none | none | none |

The 600 × 928 Pass was not captured because the Pass is locked to landscape. The probe still shows that the Pass at 600 px gets the phone shell (`.pu.staff.phone`), not the portrait grid.

### G2. Manager tools on the Manager tablet

Document overflow (`scrollWidth > innerWidth`) was **false on every page and size**. Clipping happens inside inner scroll boxes, listed in the last column. The "Text overlaps" count is pairs of text boxes (elements with their own text) that cross by more than 3 px, on pages with no sheet open. On the request-open and PIN pages the count is meaningless: page text under the sheet is counted, so those pages were judged from the screenshots.

| Page | Size | Layout | Top bar en / ur | 1st request y en / ur | Text overlaps en / ur | Clipped inside |
|---|---|---|---|---|---|---|
| Home `#/manager` | A | desk `.dk-root--kiosk.dk-mgr` | 110 / 139 | – | 2 / 10 | – |
| | C | desk | 80 / 80 | – | 0 / 10 | – |
| | portrait | phone shell (`.pu.staff.phone`, bottom tabs) + desk `.dk-*` page | phone bar | – | 4 / 17 | `.dk-grid4` needs 640 px of 552; `.dk-grid3` 815 of 552; `main.dk-page` scrollWidth 839 > 600 |
| Requests `#/requests` | A | `RequestsToAnswer` (2 columns 507 / 441; neither `.ph-` nor `.dk-`) | 127 / 141 | **269 / 223** | 0 / 4 | – |
| | C | same (641 / 557) | 80 / 80 | 154 / 162 | 0 / 6 | – |
| | portrait | phone shell, 1 column | phone bar | 168 / 168 | 2 / 10 | – |
| Request opened + PIN | A, C, portrait | the request's table opens on the floor (side panel) with the answer sheet over it; Reject → PIN pad | – | – | (sheet: see above) | at A the PIN pad's bottom row ends at the dialog's edge |
| To verify `#/to-verify` | A | desk | 110 / 139 | – | 6 / 22 | `table.dk-tbl` 1064 px in a 492 px `.dk-u3-scroll` |
| | C | desk | 80 / 80 | – | 5 / 14 | 1064 px in 742 px |
| | portrait | `PhoneToVerify` cards | phone bar | – | 6 / 14 | – |
| Money trail `#/trail` | A / C / portrait | desk | 110·80 / 139·80 | – | 0·0·6 / 4·7·13 | portrait: `table.dk-tbl` wider than the screen |
| Today so far `#/reports` | A / C / portrait | desk | 110·80 / 139·80 | – | 0·0·12 / 9·8·29 | portrait: `.dk-grid4` 659 of 552; `main` 849 > 600 |
| Close the day `#/day-close` | A / C / portrait | desk | 110·80 / 139·80 | – | 0·0·1 / 7·9·10 | – |

### G3. What breaks at each size, the rule behind it, and its budget tag

Tags are the ones from this contract: FREE = CSS only, CHEAP = small TSX / constant + its test, COSTLY = new element / state / spec. "K3A" = `packages/ui-kit/components/kds-03-additions.css`, "QT" = `packages/ui-kit/components/staff-qa25t-tablet.css`.

| # | Screen | Sizes | What breaks (measured) | Rule / constant that causes it | Tag |
|---|---|---|---|---|---|
| G-P1 | Pass | A, B | Top bar 127 px (en) / 141 px (ur), 47–61 px taller than at C / D. The brand block's alerts line wraps to 4 lines. | QT:43 `@media (min-width: 761px) and (max-width: 1100px)` (the waiter tablet's narrow header, 02b DN-B84): QT:49 `.top { height: auto; min-height: 80px }`, QT:57 brand `b, span, .bind { white-space: normal }`, QT:58 `.top .bind { display: block !important }`. The Pass has no rule of its own here; K3A:169-171 (brand ellipsis) loses to it. C and D (≥ 1250) are outside the query. | FREE |
| G-P2 | Pass | A, B, C, D | Only one row of cards is ever fully in view. Row 2 shows 3 / 75 / 200 / 250 px of its 260 px at A / B / C / D. | `apps/client/src/features/kds/fixed-grid.ts:27-30` `PASS_GRID.landscape = { rows: 2, gap: 12, floor: 260 }` and `:39-42` `fixedCardHeight = max(floor, (area − gap) / 2)`. The card area is 277 / 349 / 474 / 524 px, always below 2 × 260 + 12 = 532, so the 260 floor wins at every candidate. | CHEAP (A §4 PASS-GRID columns/rows) |
| G-P3 | Pass | A, B, C, D | 1–2 order lines per card in English, 1 in Urdu. T6 shows 1 of its 13 rows; the rest scroll inside the card. The same at every size, because the card height is the same 260. | 260 px card less the fixed boxes: header 56 (K3A:297), the reserved slot (`PassCard.tsx:276-279`), footer 60 px buttons + 18 px padding (K3A:133-134). Urdu Nastaliq line height (K3A:228) takes the second line. | FREE (box sizes; the fixed-box caveat of A §4 applies) |
| G-P4 | Pass | A, B | Always 3 columns, so cards are 315 px wide. On Token 5 the "Handed to customer" label runs out of its button over the hand-over icon (`pass_1000x528_en_card-late`, `_ur_card-late`). | `packages/ui-kit/components/pulse-03.css:140` `.pcards { grid-template-columns: repeat(var(--pcols, 3), …) }`. Only `.pcards--1` (K3A:39, portrait) changes `--pcols`, and there is no width rule. Footer type: K3A:134 (`font-size: 17px`). | CHEAP (columns) / FREE (label size) |
| G-P5 | Pass | A, B, C, D | The station strip takes a 36 px row plus 8 px gap above the cards. Here 4 kitchen screens are offline; the strip shows whenever any station is dark or has lanes. | `apps/client/src/features/pass/PassScreen.tsx:392` (`stripOn`), K3A:181 (`.pst min-height: 36px`). | FREE (look) / CHEAP (hide) |
| G-P6 | Pass | A, B, C, D | The dock (52 px) is always drawn. The hand-over toast is drawn inside it, so it covers no card at any size. | K3A:350 (`.pdock height 52px`). The alert stack `.abns` would be `position: fixed; bottom: var(--pb-abns)` over the card area (K3A:162), but no alert-stack card showed on the Pass in this seed (see G5). | FREE |
| G-P7 | Pass | portrait | 600 × 928 does not get the Pass's portrait layout (one column, `pcards--1`). It gets the phone shell. | `apps/client/src/features/staff/shell/layout.ts:5` `PORTRAIT_QUERY = '(orientation: portrait) and (min-width: 761px)'`; `:4` `PHONE_QUERY = '(max-width: 760px)'` matches instead. The Pass is locked to landscape, so this is not in use. | CHEAP |
| G-M1 | Manager | A | Top bar 110 px on the Manager-tools pages (context box "Manager tools · Day 21 Oct · open" + alerts line on 3 lines) and 127 px on Requests. Urdu: 139 / 141. C: 80 px. | QT:43-59 (as G-P1). | FREE |
| G-M2 | Manager | A, C | The request-stack card ("Waiting: n new · Open inbox") floats over the page. At A on home / To verify it is squeezed to a ~34 px pill at y ≈ 96, across the top bar and the "No one can approve requests right now" band, with its text spilling out (en, ur). At A on Requests it is full size at the bottom right, over the "For your information" column. At C it floats over the KPI row (~205 px wide). | `packages/ui-kit/components/pulse-staff.css:650` `.abns { position: absolute; top: 92px; inset-inline-end: 20px; width: 470px }` (top 92 assumes the 80 px bar). The rule that narrows it to ~34 px at A was **not confirmed** (the probe read no `.abns` node at load time). | FREE (B §14 "Banner stack card look") |
| G-M3 | Manager | portrait | Home: the 4 KPI cards and the 3-column tool cards are cut at the right edge (`Disc…`, the Shifts card). They scroll sideways inside `main.dk-page` (scrollWidth 839), with no scroll bar on the document. Tool titles wrap one word per line ("Today / so far", "To / verify"). Today so far has the same cut (849). | `packages/ui-kit/components/staff-05-desk.css:336` `.dk-grid3 { repeat(3, 1fr) }` and `:337` `.dk-grid4 { repeat(4, 1fr) }`. `staff-05-desk.css` has **no `@media` rule** (no tablet or phone sizes), so the grid's content minimum (640 / 815 px) beats the 552 px column. | FREE (B §14 Manager home grids) |
| G-M4 | Manager | A, C (portrait: Money trail) | To verify: the payments table is 1064 px wide inside a 492 px (A) / 742 px (C) box next to the summary column. Columns after Amount are hidden behind a sideways scroll with no visible scroll bar. | `staff-05-desk.css:367` `.dk-tbl { width: 100% }` grows to its cells' width; `staff-05-desk-u3.css:9` `.dk-u3-scroll { overflow-y: auto; scrollbar-width: none }`. | FREE (B §14 tables / side columns) |
| G-M5 | Manager | A (C) | Urdu: tool-card titles overlap their sub-lines (home: "شفٹیں" over its 2-line sub-line; "پیسوں کا ریکارڈ" over 3 lines), and the header's context lines overlap ("مینیجر ٹولز" × "دن 21 Oct · کھلا"). Measured overlaps: home 10, To verify 22, Today so far 9 at A ur. | Nastaliq line height in the `.dk-tool` text and the header context box at 308 px card width. The exact rule was not isolated. | FREE |
| G-M6 | Manager | A, C, portrait | Tapping a request on Requests opens **the request's table on the floor** (side panel, `scrim--route`) with the answer sheet over it, not a sheet over the list. At A the PIN pad's last row (Delete / 0 / Reject) ends at the dialog's bottom edge. | Behaviour of the tablet `tap` path (`StaffApp.tsx` `tap`, the 01d deep link). The dialog's size rule at 528 px height was not isolated. | FREE (look) / COSTLY (open in place: new interaction) |

### G4. Which candidate size

- **A:** one full row with all footers. 1–2 lines per card (en), 1 (ur). Row 2: 3 px. The top bar is 127 / 141 px.
- **B:** the same as A, with row 2 at 75 px.
- **C:** one full row with footers. The same lines per card (the card is still 260). Top bar 80 px; row 2 at 200 px.
- **D:** one full row, plus row 2's footer buttons on screen (6 of 9 cards). The same lines per card. Top bar 80 px; row 2 at 250 of 260 px.

Lines per card do not change between A and D, because `PASS_GRID.landscape.floor` (260) sets the height at every candidate (G-P2). **D** shows the most of the grid; **C** is next.

### G5. Could not confirm

- The **"Waiting: n new" toast floating over the Pass cards at 1000 × 528** (from the kit B audit) did not reproduce. In this seed no alert-stack card reached the Pass person, so `.abns` was not drawn on the Pass at any size. On the Manager tablet it did show (G-M2).
- The rule that squeezes the Manager stack card to ~34 px at A (G-M2).
- Why "No one can approve requests right now" shows at A on the Manager tablet while Imran (a manager) is signed in there. It did not show in the C capture.
- The kit's own data (Tahir / Rehan, the qa-local menu, real-time clock) was not used (see "How it was captured"). Card and request counts, line counts and the order of the seed are the same as kit B's.
