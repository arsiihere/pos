# Back office fix plan — what is built, made right (11 Dec 2026)

**This is the list to build from.** It replaces the lane tables in `docs/reviews/00-qa20.md`; that file keeps the findings, causes and evidence for each id. Owner: first put right what exists; additions come after.

## Order

| Step | Lanes | Starts when |
|---|---|---|
| 1 | QA21: desk, dine, pass (running), manager (`docs/reviews/00-qa21.md` on `lane-05/qa21-report`) · **Stock** · **Hub admin** | now |
| 2 | **Manager** · **Owner app** | QA21 lanes, Stock and Hub admin are merged (same files) |
| 3 | QA22: the whole day, front and back office, with rush | step 2 merged |
| 4 | Checkpoint `module-02b-tk` → `main` | a clean QA22 |
| 5 | Backup → delivery → wave 2 (W-1 … W-5) | after step 4; the specs may be written earlier |

The kitchen engine (03d, `lane-05/priority-build`) runs beside all of it.

## Rules for every lane
Spec first (next free number on top of the module's newest at your final merge), failing test first, CLAUDE.md. Only your rows. A new event, permission, endpoint or table beyond the one migration named here: stop, ask the lead. English and Urdu, screenshots of each changed screen. Dates: business day, never calendar day. Merge `origin/module-02b-tk`, push once, both workflows green, report rows done / not done and the commit. No PR.

## Design and names (lead proposal, 11 Dec 2026; owner reviews on the canvas "Back office seedha")

Frames: `docs/design/back-office/*.dc.html` (open in a browser as plain markup; layout, order and words count, the app's own Pulse parts and tokens draw them). They rearrange what exists. Sample numbers are demo data; a figure in a frame that has no read today is left out, not built.

| App | New name (was) |
|---|---|
| Staff app | Manager (Manager tools) · Raw stock (Inventory) · Zone stock |
| Branch setup (Hub admin) | Ready dishes (Stock) · Devices (Screens and phones) · Tax reporting (Fiscal) · the rest unchanged. Menu groups: Stock and cost · Screens and printers · Sign-ins · Tax |
| Owner app | Menu items (Items) · Sizes (Size groups) · Choices (Choice groups) · Pick-up points (Points) · Owner meals (Meal people) · Branch settings (Branches and settings) · Billing and tax (Billing). Menu groups: Menu · Stock and recipes · Place · People · Money and rules |

Labels only: routes, keys, permissions and event names stay. Wherever this plan says Manager tools or Hub admin, the screen's label is the new one. Urdu labels go to the owner before merge.

| Frame | Lane |
|---|---|
| `ZoneStock`, `RawStock` | Stock |
| `BranchSetup` | Hub admin |
| `Manager` | Manager |
| `OwnerItem` and the owner menu groups | Owner app |

## Stock — `lane-05/stock-qa20-fix`
Files: staff `features/inventory`, `orders/zones`, hub admin `food-cost`, hub `inventory/`. Migration: cloud 0030 (S-3).

| # | Done when |
|---|---|
| QA20-1 BLOCKER | The raw stock screen looks and works like the rest of the app: real buttons, chosen reason looks chosen, forms open where tapped, ≥ 48 px |
| DR-1 | A difference and its warning always show; "recipes cover N % of sales" is a side note, never in place of the warning (08 S13) |
| DR-2 | A daily-count item with no typed price is costed at its received price, labelled (08 C7) |
| QA20-7 | Headline = cost ÷ sales of dishes with recipes, with the share of sales covered; no "0 %" for a dish without a recipe (C18) |
| QA20-8 | Recorded waste is inside "with comps, waste and staff meals" |
| QA20-10 | Close sheet asks first and shows the differences; past sheets open, read only |
| QA20-11 | First sheet says "First day: the difference starts tomorrow" |
| QA20-12 | Days show number and times; the screen opens the day that still needs a sheet |
| QA20-9 | One clear word in place of "OK OK"; limits unchanged |
| QA20-21, -22 | "Only daily-count items are here"; entries say Delivery / Waste / Count, in kg |
| S-1 | Names: Ready dishes, Zone stock, Raw stock, everywhere |
| S-2, S-5 | Zone headings no longer overlap; empty first, then low |
| S-3 | Order taker refills and counts his own zones only (`manage-zone-stock`, scope `my_zones`) |
| S-4 | After a zone count: "Was 24 · counted 19 · 5 short"; the same in the Activity log |
| S-6 | A Zone stock link on the Raw stock screen |
| Nits | Units in words, coverage rounds, "A-item" label |

## Hub admin — `lane-05/hub-qa20-fix`
Files: hub `admin/`, client `features/admin` (not `food-cost` contents).

| # | Done when |
|---|---|
| QA20-2 BLOCKER | A person with hub access and only some powers signs in every time and sees only their areas |
| QA20-4 | One menu on every page: same entries, order, names, language; Fiscal and Food cost have it too |
| QA20-3 | `/admin/` works; each refusal says what is true and what to do; nothing half-drawn before sign-in |
| QA20-6 | Editing a screen never asks for a second sign-in or loses the edit |
| QA20-5 (device part) | The device editor says when a listed person has a power whose screen this device doesn't show |
| QA20-17 (hub part) | Urdu complete, nothing overlaps |
| H-1 | A way back to Manager tools when opened from there |
| Nits | "Who's signing in?", no branch code in the name, S-1's names |

## Manager — `lane-05/manager-qa20-fix` (step 2)
Files: staff `desk/manager`, `shell`, hub day-close and alerts.

| # | Done when |
|---|---|
| M-1 | Manager tools has a Stock group (Ready dishes, Zone stock, Raw stock) and a Hub admin link; Dine in has a Zone stock button; each only with its power |
| M-2 | Order: requests → day → money → stock → seldom used; one Start day button |
| M-3, M-4 | Close the day reminds about zones and raw stock, never blocks; after closing it offers the raw stock sheet |
| QA20-13 | A blocked row names the drawer, the amount and who can sign now, with "Ask again" |
| QA20-14 | A request never shows Approve without bill, amount and reason, whoever became an approver late |
| QA20-25 | "Sana's drawer · Rs 200 short · counted by Imran" |
| QA20-23, -26 | No power → says so; no open day → "Start the day first"; never a false "Try again" |
| QA20-17 (staff part), -28 | Urdu doesn't overlap; alert ages are true; kitchen alerts close with the day |

## Owner app — `lane-05/owner-qa20-fix` (step 2)
Files: client `features/owner`, cloud where a row needs it.

| # | Done when |
|---|---|
| QA20-16 | A new dish can't be saved without choosing tax (a rate or "No tax"); a dish sold nowhere asks where to sell it |
| QA20-5 | Under a power that needs a screen: which screen, and which devices show it |
| QA20-24 | Publishing a recipe with an empty amount marks the row; "Missing amount" ≠ "Missing cost" |
| QA20-20 | Meal people: phone optional; says when the "Owner meal" reason is missing |
| DR-3 | A default petty cash category "Goods" for new restaurants |
| Section 5 | The wording and placement rows of the owner app that need no new data |

## Not in this plan
Wave 2 (W-1 … W-5), backup, delivery, purchase orders, attendance, splitting powers, Urdu owner app, kitchen low alerts.
