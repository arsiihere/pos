# 08c — Urdu to do

Every 08c owner-app string (08 v1.4 Part C §8 items 1, 3 and 4: the comp reason "Kind" select, the Meal people page and its nav entry; item 4, the hub admin Food cost page, in its own section below). No Urdu frame exists for 08c; `ur.ts` has a draft Urdu text for each item 1 and 3 key below (the branch settings page and the nav are Urdu-checked pages); in the Food cost section (item 4) only the keys with a Draft Urdu entry have one, "—" falls back to English. Each still needs the native read.

| Key | English | Draft Urdu |
|---|---|---|
| `branches.chips.kind_n` | Kind of reason {n} | وجہ {n} کی قسم |
| `branches.chips.kind.guest_comp` | Guest (free) | مہمان (مفت) |
| `branches.chips.kind.remake_quality` | Remake / quality | دوبارہ بنانا / کوالٹی |
| `branches.chips.kind.staff_meal` | Staff meal | اسٹاف کا کھانا |
| `branches.chips.kind.owner_meal` | Owner meal | مالک کا کھانا |
| `branches.chips.kind.other` | Other | دیگر |
| `owner.nav.meal_people` | Meal people | کھانے والے لوگ |
| `meal_people.title` | Meal people | کھانے والے لوگ |
| `meal_people.intro` | The people who eat owner meals. When a line is comped as an owner meal, staff pick who ate it from this list. | وہ لوگ جو مالک کا کھانا کھاتے ہیں۔ جب کوئی لائن مالک کے کھانے کے طور پر کامپ ہو، اسٹاف اس فہرست سے چنتا ہے کہ کس نے کھایا۔ |
| `meal_people.privacy` | Phone numbers stay in your account; they are not sent to the restaurant's devices | فون نمبر آپ کے اکاؤنٹ میں رہتے ہیں؛ یہ ریسٹورنٹ کے آلات پر نہیں بھیجے جاتے |
| `meal_people.add` | Add person | شخص شامل کریں |
| `meal_people.new_title` | New meal person | نیا کھانے والا شخص |
| `meal_people.edit_title` | Edit {name} | {name} میں تبدیلی |
| `meal_people.save` | Save | محفوظ کریں |
| `meal_people.name` | Name | نام |
| `meal_people.phone` | Phone | فون |
| `meal_people.phone_help` | Spaces and dashes are fine; an optional + at the start. | خالی جگہ اور ڈیش ٹھیک ہیں؛ شروع میں + لگا سکتے ہیں۔ |
| `meal_people.name_invalid` | Give a name of 1 to 60 characters. | 1 سے 60 حروف کا نام دیں۔ |
| `meal_people.phone_invalid` | Give a phone number of 7 to 19 digits, with an optional + at the start. | 7 سے 19 ہندسوں کا فون نمبر دیں، شروع میں + لگا سکتے ہیں۔ |
| `meal_people.empty` | No meal people yet | ابھی کوئی کھانے والا شخص نہیں |
| `meal_people.empty_body` | Add the people who eat owner meals, such as family. | وہ لوگ شامل کریں جو مالک کا کھانا کھاتے ہیں، جیسے گھر والے۔ |
| `meal_people.archive_body` | Staff will no longer see this person under "Who ate?". Past reports keep the name. | اسٹاف کو یہ شخص "کس نے کھایا؟" میں نظر نہیں آئے گا۔ پرانی رپورٹوں میں نام رہے گا۔ |
| `meal_people.dirty` | Meal person | کھانے والا شخص |

## Hub admin Food cost (08 v1.4 Part C §8 item 4; 00 row H-1)

Every string of the `/admin/food-cost/` page (`apps/client/src/i18n/en.ts`, keys `food_cost.*`) and the hub admin side-nav / home tile label `admin.nav_food_cost` (`apps/hub/src/lib/strings.ts`). No Urdu frame exists for 08c; keys with a draft in `ur.ts` / the hub `UR` still need the native read, the rest show in English (a key missing from `ur.ts` falls back to `en.ts`). I12: "Menu cost" must never read as "today's cost" in Urdu. The comp "Kind" labels are the owner app's `branches.chips.kind.*` (above), shared with the chips editor (row A-1).

| Key | English | Draft Urdu |
|---|---|---|
| `food_cost.title` | Food cost | کھانے کی لاگت |
| `food_cost.sign_in` | Sign in to see food cost | — |
| `food_cost.no_admins` | No one here can see reports | — |
| `food_cost.load_failed` | Could not read the food cost. | — |
| `food_cost.no_permission` | You can’t see reports | — |
| `food_cost.no_permission_detail` | Food cost needs the View reports permission. Ask the owner. | — |
| `food_cost.days_title` | Business days | کاروباری دن |
| `food_cost.days_help` | Pick a day to see the menu cost of what was sold against its sales. | — |
| `food_cost.days_none` | No business days yet | — |
| `food_cost.closed` | Closed | بند |
| `food_cost.open` | Open | کھلا |
| `food_cost.back` | All days | سب دن |
| `food_cost.day_open` | Day still open — figures will change | دن ابھی کھلا ہے — اعداد بدلیں گے |
| `food_cost.unreliable` | Unreliable — recipes cover {pct} % of sales | ناقابلِ اعتماد — ترکیبیں {pct} % فروخت کا احاطہ کرتی ہیں |
| `food_cost.no_value` | — | — |
| `food_cost.pct` | {pct} % | — |
| `food_cost.totals_title` | Totals | — |
| `food_cost.sales` | Sales (by order day) | فروخت (آرڈر کے دن کے حساب سے) |
| `food_cost.sales_note` | Can differ from the day report when a bill was carried, reopened or returned on another day; a bill still open on a later day adds its sales when it closes. | — |
| `food_cost.menu_cost_sold` | Menu cost — sold | مینو لاگت — فروخت |
| `food_cost.menu_cost_comps` | Menu cost — comps | — |
| `food_cost.menu_cost_void_waste` | Menu cost — void waste | — |
| `food_cost.fc` | Food cost % (menu cost) | — |
| `food_cost.fc_all` | Food cost % with comps, waste and staff meals | — |
| `food_cost.coverage` | Recipes cover | — |
| `food_cost.uncosted_lines` | Lines without a cost | — |
| `food_cost.staff_meals_voided` | Staff meals — voided | اسٹاف کا کھانا — منسوخ |
| `food_cost.staff_meals_comped` | Staff meals — comped | اسٹاف کا کھانا — مفت |
| `food_cost.why_title` | Why not covered | احاطہ کیوں نہیں |
| `food_cost.why_row` | {name} — {reason} — {amount} | — |
| `food_cost.reason.item_no_recipe` | item has no recipe | — |
| `food_cost.reason.option_no_recipe` | option has no recipe | — |
| `food_cost.reason.recipe_not_in_config` | Recipe changed or missing in the current config — usage not counted | ترکیب بدل گئی یا موجودہ کنفیگ میں نہیں — استعمال شمار نہیں ہوا |
| `food_cost.reason.partial_cost` | cost is partial | — |
| `food_cost.reason.no_cost_row` | not costed | — |
| `food_cost.items_title` | Items sold | — |
| `food_cost.col.item` | Item | — |
| `food_cost.col.units` | Sold | — |
| `food_cost.col.sales` | Sales | — |
| `food_cost.col.menu_cost` | Menu cost | — |
| `food_cost.col.fc` | Food cost % | — |
| `food_cost.status.partial` | Partial | — |
| `food_cost.status.no_recipe` | No recipe | — |
| `food_cost.comps_title` | Comps | — |
| `food_cost.voids_title` | Voids | — |
| `food_cost.disposition.wastage` | Wastage | — |
| `food_cost.disposition.staff_meal` | Staff meal | — |
| `food_cost.disposition.moved` | To stock | — |
| `food_cost.disposition.other` | Other | — |
| `food_cost.disposition.none` | Not started | — |
| `food_cost.returned_title` | Returned after the bill | — |
| `food_cost.units` | × {n} | — |
| `food_cost.none` | None | — |
| `admin.nav_food_cost` | Food cost | کھانے کی لاگت |
