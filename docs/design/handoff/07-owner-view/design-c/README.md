# 07 · Owner View · Direction C (Soft cards): the approved look

The owner chose direction C on 12 Dec. The reason: v1 had the right information, but it did not feel good to use. **C replaces v1's look.** It does not change the content: the figures, rules, states, wording, taps and spec mapping in the parent folder still apply.

## Files
- **`INDEX.html`**: every C frame, grouped by screen. 40 frames.
- **`*.html`**: standalone frames. They use local fonts from `fonts/` (@fontsource: Plus Jakarta Sans, Noto Nastaliq Urdu), so they work offline.
- **`screens/*.png`**: one full-height PNG per frame.
- **`canvas/*.dc.html`**: the source artboards, as on the design canvas. Edit these; then run `python3 gen/export_c.py`, which writes the HTML, the PNGs and `frames.json`, and reports overflow.
- **`gen/c/`**: the generators that first wrote the canvas artboards. They are kept as a record; `canvas/` is now the source.
- **`frames.json`**: frame list, size, and the measured content bottom for each frame.

## What C looks like
- **Type:** big numbers and headings use the display font at a heavy weight; text uses the sans font (Pulse's fonts in code).
- **Page:** warm grey page; white cards with large radii (22–28 px) and a hairline shadow.
- **Hero:** one maroon hero per screen with the big number. It carries the saffron delta chip and the saffron line against a dashed "usual" line.
- **Navigation:** pill tabs. The active tab is ink on white text.
- **Needs your eye:** rows with an icon tile. Urgent rows are red; the rest are neutral. Only urgent items use colour.
- **Leakage:** its hero is dark brown, so Leakage reads as a different place from Sales.
- **Night:** the same layout on a near-black page. The maroon hero stays.
- **Urdu:** right to left in Noto Nastaliq. Numbers, times, names and charts stay left to right inside `.l` / `.n` (isolated). The Urdu frames are taller because Nastaliq needs more line height.

## Tokens
The `--ov-*` tokens are defined in **`packages/ui-kit/components/pulse-07-owner.css`**, each from a Pulse theme token in `tokens.css`. This is an owner rule (12 Dec):
- No raw colour is allowed in that file; `apps/client/src/features/owner-view/css-tokens.test.ts` checks it.
- So another restaurant's `--brand-*` values, or `data-theme="dark"`, restyle the owner view with no layout or token edit.
- The hex values in the C frames are drawing values only. In the default Pulse brand, the code resolves close to them; another brand resolves to its own colours.

| Token | Defined from | C drawing value (day) | Used for |
|---|---|---|---|
| `--ov-page` | `var(--surface-sunken)` | #F1EEEA | page background |
| `--ov-card` | `var(--surface-raised)` | #FFFFFF | cards, pills |
| `--ov-tile` | `var(--surface-sunken)` | #F4F1ED | neutral icon tile, inline buttons |
| `--ov-line` | `var(--line)` | #F1EEEA | row separators |
| `--ov-ink` / `--ov-muted` | `var(--ink)` / `var(--ink-muted)` | #1F1A17 / #6F6862 | text |
| `--ov-hero` / `--ov-on-hero` / `--ov-on-hero-muted` | `var(--chrome)` / `var(--on-chrome)` / `var(--on-chrome-muted)` | #6E140E / #FFF4E8 / #F1CFC0 | the big-number hero |
| `--ov-accent` / `--ov-on-accent` | `var(--action)` / `var(--on-action)` | #F4A321 / #3A0E07 | delta chip, today's line, primary action |
| `--ov-usual-line` | `var(--on-chrome-muted)` | #F1CFC0 | dashed usual line |
| `--ov-leak-hero` / `--ov-on-leak-hero` | `color-mix(in oklab, var(--chrome-deep) 45%, var(--ink))` / `var(--surface-raised)` (dark: `color-mix(in oklab, var(--chrome) 35%, var(--surface-raised))` / `var(--ink)`) | #231C18 / #F6EEE6 | Leakage hero, Yesterday card |
| `--ov-urgent` / `--ov-urgent-bg` | `var(--danger)` / `var(--danger-tint)` | #B3261E / #FCE8E3 | urgent rows |
| `--ov-good` / `--ov-good-bg` | `var(--ok)` / `var(--ok-tint)` | #1F7A50 / #E4F3EB | exact, all clear, up |
| `--ov-landed-bg` / `--ov-landed-edge` | `var(--warn-tint)` / `var(--action)` | #FFF3D9 / #F4A321 | the row a Needs-your-eye tap lands on |
| `--ov-radius-card` / `--ov-radius-hero` | `var(--radius-xl)` / `calc(var(--radius-xl) + 2px)` | 26 / 28 px | |
| `--ov-shadow-card` / `--ov-shadow-hero` | `var(--shadow-raise)` / brand-tinted shadow (dark: `var(--shadow-pop)`) | | |

Night (the C night frames) is `data-theme="dark"`: the same tokens, resolved from Pulse's dark values.

**Fonts (owner rule, 12 Dec): no new font.** The C frames draw Plus Jakarta Sans; that is a drawing value only, like their hex colours. In code the layer uses Pulse's fonts through tokens, and `pulse-07-owner.css` names no font family directly (`css-tokens.test.ts` checks this):

| Token | Defined from | Used for |
|---|---|---|
| `--ov-font` | `var(--font-sans)` | text |
| `--ov-font-display` | `var(--font-display)` | big numbers and headings (C draws them at weight 800) |
| `--ov-font-urdu` | `var(--font-urdu)` | Urdu text (Noto Nastaliq Urdu, already in `packages/ui-kit/fonts`). Numbers, times and names stay in `--ov-font`, LTR. |

Plus Jakarta Sans is not added to `packages/ui-kit/fonts`.

## Frames in C
Every screen and state of the v1 hand-off is now drawn in C:

| Screen | C frames |
|---|---|
| Home | CF-Home, CF-HomeMorning (9 AM, Yesterday on top), CF-HomeEmpty, CF-HomeBusy (2,046 bills, 15 things: 12 rows + "3 more"), CF-HomeNotLive, CF-HomeClosedNight, CF-HomeDay2 (2nd day on a date), CF-HomeNewBranch, CF-HomeBuilding, CF-HomeEarlierHub, CF-HomeError, CF-SessionPicker, CF-HomeNight, CF-HomeUrdu, CF-HomeTablet (1280), CF-HomeBrand (another restaurant's skin: only tokens change), CF-HomeSources (source field per figure) |
| Sales | CF-Sales, CF-SalesWeek (7 days), CF-SalesCustom (> 31 days refused), CF-SalesNight, CF-SalesUrdu |
| Leakage | CF-Leakage, CF-LeakageBusy (all 9 kinds), CF-LeakageVoid, CF-LeakageDiscount (from E4), CF-LeakageCash (from E1), CF-LeakageNotReceived (from E3), CF-LeakageTablet (1280), CF-LeakageNight, CF-LeakageUrdu |
| All branches | CF-AllBranches (3), CF-AllBranches15 |
| Hub admin | CF-HubAdmin (1366), CF-HubSyncStates (6 statuses + view-reports-only), CF-HubResetConfirm, CF-HubResetFailed, CF-HubOwnerPage, CF-HubOwnerNoPermission |

Only the v1 extra sizes and repeats stay v1-only:
- tablet portrait and landscape for Sales, and tablet portrait for Leakage, plus the hub at 1920 and on the phone. These are the same components laid out wider.
- the Sources frames for Sales, Leakage, All branches and hub home. CF-HomeSources shows the method.
- the All branches and picker frames in Urdu.

## Leakage kinds (spec 07 v0.9.2 §3.4)
Every Leakage frame lists 9 kinds, in this order:
1. Discounts.
2. Free items.
3. Bills reopened.
4. Returns.
5. Void value (not on the day report).
6. **Handed over unpaid** (`owner_view.k.unpaid`): audit `unpaid_handover_approved`; the line says who approved it.
7. Cash short.
8. **Wallet not received** (desk key `desk.s5.wallet_not_received`): report `not_received`, split by shift; the line keeps "marked by".
9. Waste.

The normal Leakage frame keeps its order by Rs, and its zero kinds sit at the end as "None today".

Handed over unpaid and Wallet not received are two separate kinds, never one line. Needs your eye E3 ("Wallet not received") opens Leakage on the Wallet not received card, with the largest shift marked (CF-LeakageNotReceived, target `not_received`, `shift:<id>`, §3.6).

## Rules kept from v1 (checked again on the C frames)
- No "Z" anywhere. Void is always "Void value (not on the day report)".
- Money uses standard grouping (Rs 207,640); the short form is million (Rs 5.25 million). No lakh.
- Every delta names its comparison and its dates.
- People are in name order and never ranked. The median line is the team median.
- Reset owner sync: "Keep as is" is the primary (safe) button. Reset is disabled with a reason when offline, not set up or not allowed (G-14).
- Not live: figures show "as of" a time, are dimmed, and are compared at that time (Rs 499,360 by 9:12 PM).
- A new branch has no comparison until it has 2 of a weekday.
- The closed day compares with a usual whole Friday (Rs 612,480 vs Rs 602,800 = ↑ 2%).
