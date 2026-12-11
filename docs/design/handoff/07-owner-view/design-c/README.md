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
- **Page:** warm grey page; white cards with large radii (22–28 px) and a hairline shadow.
- **Hero:** one maroon hero per screen with the big number. It carries the saffron delta chip and the saffron line against a dashed "usual" line.
- **Navigation:** pill tabs. The active tab is ink on white text.
- **Needs your eye:** rows with an icon tile. Urgent rows are red; the rest are neutral. Only urgent items use colour.
- **Leakage:** its hero is dark brown, so Leakage reads as a different place from Sales.
- **Night:** the same layout on a near-black page. The maroon hero stays.
- **Urdu:** right to left in Noto Nastaliq. Numbers, times, names and charts stay left to right inside `.l` / `.n` (isolated). The Urdu frames are taller because Nastaliq needs more line height.

## Tokens
C needs a small set of new tokens. They go in the `ov-` layer, and the existing Pulse tokens are reused where they exist. White label stays: a skin sets these.

| Token (new unless noted) | Day | Night | Used for |
|---|---|---|---|
| `--ov-page` | #F1EEEA | #110E0C | page background |
| `--ov-card` | #FFFFFF | #1C1714 | cards, pills |
| `--ov-ink` | #1F1A17 | #F3ECE3 | text, active tab |
| `--ov-muted` | #6F6862 | #A99D91 | secondary text |
| `--ov-tile` | #F4F1ED | #2A231E | neutral icon tile, inline buttons |
| `--ov-line` | #F1EEEA | #2A231E | row separators |
| `--pulse-maroon` (existing) | #6E140E | #6E140E | hero |
| `--pulse-saffron` (existing) | #F4A321 | #F4A321 | primary action, delta chip, today line |
| `--ov-leak-hero` | #231C18 | #2A1F1A | Leakage hero, Yesterday card |
| `--ov-urgent-bg` / `--ov-urgent` | #FCE8E3 / #B3261E | #3A1A14 / #FF8C7A | urgent rows, "above usual" leakage |
| `--ov-good-bg` / `--ov-good` | #E4F3EB / #1F7A50 | #10291C / #82E8B9 | exact, all clear, up |
| `--ov-radius-card` / `--ov-radius-hero` | 26px / 28px | | |
| `--ov-font` | 'Plus Jakarta Sans' (ur: 'Noto Nastaliq Urdu' first) | | needs adding to `packages/ui-kit/fonts` |

Contrast (measured): muted text on white 5.5:1; night muted on night card 6.7:1; hero sub-text on maroon 8.2:1; #3A0E07 on saffron 8.1:1; urgent red on its tile 5.5:1. Saffron is never used as text on white.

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
