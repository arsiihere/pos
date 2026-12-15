# 01a — Urdu still to translate

Keys in `apps/client/src/i18n/en.ts` with no entry in `ur.ts` (S49). They show in English on an Urdu page until translated. The translated keys came from the frames `OwnerMenuUrdu` and `StockUrdu`.

450 keys listed below (01a v2.18 LS-2: the 18 sign-in page keys moved to the drafts table at the end) (02p task 6 fix round: 21 zone keys added; en.ts 1691 keys, 889 with an Urdu text).

| Key | English |
|---|---|
| `admin_stock.login.title` | Sign in to manage stock |
| `admin_stock.login.pick` | Tap your name. |
| `admin_stock.login.no_admins` | No one here can count stock |
| `admin_stock.errors.network` | The hub cannot be reached. Check the Wi-Fi; what you typed is kept. |
| `admin_stock.errors.PERMISSION_DENIED` | You do not have permission for this. Ask a manager. |
| `admin_stock.status.version` | Menu version {version} |
| `admin_stock.status.no_menu` | No menu yet |
| `admin_stock.status.checked` |  · checked {minutes} min ago |
| `admin_stock.status.checked_now` |  · checked just now |
| `admin_stock.status.offline` |  · offline |
| `admin_stock.status.waiting` | Waiting for hub confirmation |
| `admin_stock.problem.rejected` | Menu update refused ({reason}). |
| `admin_stock.problem.apply_failed` | Menu update could not be applied. |
| `admin_stock.problem.still_using` |  The hub is still using version {version}. |
| `admin_stock.problem.no_menu` |  The hub has no menu yet. |
| `admin_stock.problem.unauthorized` | The hub's cloud key was refused. Call support. |
| `admin_stock.reconnecting` | Reconnecting to the hub… |
| `admin_stock.alert.low` | Low: {items} |
| `admin_stock.alert.out` | Out: {items} |
| `admin_stock.search` | Search items |
| `admin_stock.category` | Category |
| `admin_stock.all_categories` | All categories |
| `admin_stock.empty` | No items in the menu yet. |
| `admin_stock.on_hand` | Count now |
| `admin_stock.confirm` | Still right |
| `admin_stock.available_label` | Left to sell |
| `admin_stock.set_at` | Counted {time} |
| `admin_stock.sold_out_when_0` | Sold out when 0 |
| `admin_stock.available` | On |
| `admin_stock.off` | Off |
| `admin_stock.badge.hours` | Hours {hours} |
| `admin_stock.badge.off_since` | Off since {day} |
| `admin_stock.nothing_to_save` | Change or confirm a count first. |
| `admin_stock.add_label` | Add |
| `admin_stock.day.open` | Day open: {day} since {time} ({hours} h) |
| `admin_stock.day.closed` | Day closed at {time} |
| `admin_stock.day.close` | Close day |
| `admin_stock.day.close_confirm` | Close the business day? Counts of items that do not keep overnight will read 0 until the next day is started |
| `admin_stock.day.cancel` | Cancel |
| `admin_stock.day.opened_recently` | This day was started less than {hours} h ago; nothing changed. |
| `admin_stock.day.start` | Start day |
| `admin_stock.day.none_open` | Counts belong to a day. Start it, then count what's ready. |
| `admin_stock.day.retry_needs_day` | The business day is not open, so this was not saved. Start the day to save it. |
| `admin_stock.stale.text` | Yesterday's day is still open since {time}. Close it and start a new day? |
| `admin_stock.stale.close_and_start` | Close it and start today |
| `admin_stock.stale.keep` | Keep it open |
| `admin_stock.counted_last_night` | Counted last night {time} |
| `admin_stock.on_orders` | {n} on orders |
| `admin_stock.stale.body` | Nobody closed it last night. Close it and start today, so this morning's counts belong to today. |
| `admin_stock.reconnecting_body` | Usually a Wi-Fi drop or the hub restarting. Keep counting; nothing you typed is lost. |
| `admin_stock.save_one` | Save 1 count |
| `admin_stock.save_n` | Save {n} counts |
| `admin_stock.saved_at` | {n} counts saved at {time} |
| `admin_stock.all_counted` | Every item is counted for today. |
| `admin_stock.save_help` | Counts are saved together. Fresh batches save at once. |
| `admin_stock.waiting` | {n} counts waiting |
| `admin_stock.waiting_body` | Tap Save once the hub is back. |
| `admin_stock.kept.title` | Your {n} unsaved counts from {time} are back. |
| `admin_stock.kept.body` | You were signed out for being idle. Check them, then save. |
| `admin_stock.kept.changed` | Changed since, not brought back: {items}. |
| `admin_stock.kept.discard` | Discard |
| `admin_stock.kept.not_saved` | {n} counts not saved |
| `admin_stock.kept.on_device` | Kept on this tablet |
| `admin_stock.kept.not_saved_yet` | Not saved yet |
| `admin_stock.carry.title` | {n} counts from last night |
| `admin_stock.carry.body` | If the pots still hold the same, confirm them all at once. Change any that are different first. |
| `admin_stock.carry.all` | All {n} are still right |
| `admin_stock.signed_in_as` | Signed in as {name} |
| `admin_stock.sign_out` | Sign out |
| `admin_stock.sign_out_ask` | Sign out with {n} unsaved counts? |
| `admin_stock.sign_out_body` | Save them now, keep them on this tablet for when you are back, or discard them. |
| `admin_stock.sign_out_keep` | Keep on this tablet |
| `admin_stock.adding` | Adding… |
| `admin_stock.added` | Added {n} |
| `admin_stock.switch_off_failed` | Couldn't switch off. Try again. |
| `admin_stock.switch_on_failed` | Couldn't switch on. Try again. |
| `admin_stock.not_counted_now` | {name} is no longer counted. The list is refreshed. |
| `admin_stock.shell.title` | Hub admin |
| `admin_stock.shell.home` | Hub admin |
| `admin_stock.shell.devices` | Screens and phones |
| `admin_stock.shell.sessions` | Signed in now |
| `admin_stock.shell.lockouts` | Locked out |
| `admin_stock.day.close_title` | Close today's business day? |
| `admin_stock.day.started` | Day started |
| `admin_stock.day.keeps_overnight` | Keep overnight |
| `admin_stock.day.switched_off` | Switched off |
| `admin_stock.day.start_title` | Start today's business day |
| `admin_stock.day.not_saved_title` | These counts were not saved |
| `admin_stock.day.counts_kept` | Your {n} counts are kept. |
| `admin_stock.day.start_and_save` | Start day and save |
| `admin_stock.day.opened_recently_small` | Someone started it at {time}. Keep counting. |
| `admin_stock.problem.body` | Selling goes on with the current version. The owner can fix it in Restaurant setup. |
| `admin_stock.filter` | Show |
| `admin_stock.filter.low_out` | Low or out |
| `admin_stock.filter.off` | Off |
| `admin_stock.none_here` | Nothing here |
| `admin_stock.no_match` | No item matches “{q}” |
| `admin_stock.no_match_body` | Only items counted each morning and items you can switch off are here. |
| `admin_stock.clear_search` | Clear search |
| `admin_stock.col.item` | Item |
| `admin_stock.col.add` | Fresh batch |
| `admin_stock.col.selling` | Selling |
| `admin_stock.unit.piece` | pieces |
| `admin_stock.unit.g` | counted in kg |
| `admin_stock.unit.ml` | counted in L |
| `admin_stock.keeps_overnight` | keeps overnight |
| `admin_stock.badge.out` | Out |
| `admin_stock.sheet.title` | Add a fresh batch |
| `admin_stock.sheet.now` | {name} · {left} left now |
| `admin_stock.sheet.how_many` | How many are ready? |
| `admin_stock.sheet.after` | After adding: {left} left to sell |
| `admin_stock.sheet.add_n` | Add {n} |
| `admin_stock.login.offline` | Can't reach the hub — retrying… |
| `admin_stock.login.offline_body` | The names appear when the hub answers. |
| `admin_stock.login.retry_now` | Retry now |
| `admin_stock.login.no_admins_body` | The owner gives the stock job to a person in Staff and roles. Then their name shows here. |
| `admin_stock.login.who` | Who's signing in? |
| `admin_stock.login.forgot` | Forgot your PIN? The owner can reset it in Restaurant setup. |
| `admin_stock.login.pin_for` | PIN for {name} |
| `admin_stock.login.tries_left` | {n} tries left, then the PIN is locked for a while. |
| `admin_stock.login.locked_for` | Locked for {n} min. |
| `common.loading` | Loading… |
| `common.saved` | Saved |
| `common.undo` | Undo |
| `common.cancel` | Cancel |
| `archive.archived` | Archived |
| `staff.locked_for` | Locked · {n} min |
| `common.slow` | Still working. This can take a few seconds. |
| `quantity.l` | L |
| `quantity.invalid` | Check the number: whole pieces, or kg and L with up to 3 decimals. |
| `owner.nav.floors_short` | Floors |
| `owner.nav.stations_short` | Stations |
| `owner.nav.label` | Sections |
| `owner.branch` | Branch |
| `owner.branch_title` | Which branch are you setting up? |
| `owner.branch_body` | Floors, tables and kitchen stations belong to one branch. You can switch any time from the top of the page. |
| `owner.menu_shared_title` | Menu is the same for every branch |
| `owner.menu_shared_body` | Items, categories, prices and tax need no branch. |
| `owner.open_menu` | Open the menu |
| `owner.continue_with` | Continue with {branch} |
| `common.and` | and |
| `common.close` | Close |
| `common.cloud_down` | Can't reach the restaurant cloud — retrying… |
| `common.cloud_down_body` | Your changes stay on this page. Save works again when the internet is back. |
| `discard.title` | Discard your changes to {name}? |
| `discard.body` | You changed {fields}. They are not saved yet. |
| `discard.keep` | Keep editing |
| `discard.discard` | Discard changes |
| `archive.item_title` | Archive {name}? |
| `archive.archive_name` | Archive {name} |
| `archive.blocked_title` | {name} can't be archived yet |
| `archive.floor_body` | Waiters can't pick it any more. You can restore it from Show archived. |
| `archive.floor_blocked_body` | It still has {n} tables in use. Move them to another floor or archive them first. |
| `archive.floor_tables_then_floor` | Archive all {n} tables, then the floor |
| `owner.floors.seats_n` | {n} seats |
| `floors.summary` | {tables} tables · {seats} seats |
| `floors.archived_on` | Archived {date} · {n} tables · waiters can't pick it |
| `floors.first_title` | Add your first floor |
| `floors.first_body` | Name the floor, then add its tables in one go. You can rename or add more later. |
| `floors.first_table` | First table |
| `floors.last_table` | Last table |
| `floors.seats_per_table` | Seats per table (optional) |
| `floors.seats_help` | Leave empty if it varies. |
| `floors.parking_note` | Parking is not a table; it has its own order type. |
| `floors.add_floor_and_tables` | Add floor and {n} tables |
| `floors.adding_progress` | Adding {i} of {n}… |
| `floors.add_n_tables` | Add {n} tables |
| `floors.adds_n` | Adds {n} tables: {list}, {seats} seats each. |
| `floors.adds_n_no_seats` | Adds {n} tables: {list}. |
| `floors.names_taken` | {names} already used at {branch}. Pick other numbers. |
| `floors.stopped_at` | Stopped at {name}: {reason} The tables before it were added. |
| `floors.range_invalid` | Use one prefix and up to 100 numbers, like T1 to T12. |
| `floors.from` | From |
| `floors.to` | To |
| `floors.seats_each` | Seats each |
| `floors.rename` | Rename |
| `floors.done` | Done |
| `floors.position` | Position |
| `floors.position_help` | 1 shows first on the floor. |
| `floors.add_tables` | Add tables |
| `floors.edit_table` | Edit table {name} |
| `floors.save_table` | Save table |
| `floors.table_name` | Table name |
| `floors.table_name_help` | What waiters tap. Short is best. |
| `floors.seats` | Seats |
| `floors.floor` | Floor |
| `floors.archive_table` | Archive this table |
| `floors.archive_table_body` | Waiters can't pick it. An open order on it can still be billed. |
| `errors.CONFIG_NAME_TAKEN_table` | {name} is already used at {branch}. Pick another name. |
| `owner.common.show_archived` | Show archived |
| `owner.common.archive` | Archive |
| `owner.common.restore` | Restore |
| `owner.common.archived` | Archived |
| `owner.common.cancel` | Cancel |
| `owner.floors.title` | Floors and tables |
| `owner.floors.floor_name` | Floor name |
| `owner.floors.add_floor` | Add floor |
| `owner.stations.title` | Stations |
| `owner.stations.station_name` | Station name |
| `owner.stations.location_label` | Where it is (optional) |
| `owner.stations.type` | How it cooks |
| `owner.stations.type_slot` | One order at a time |
| `owner.stations.type_batch` | In batches |
| `owner.stations.capacity` | How many at once |
| `owner.stations.capacity_batch` | Batches at the same time |
| `owner.stations.freshness_minutes` | A cooked batch stays fresh for (min) |
| `owner.stations.freshness_help` | After that it is not served from this batch. 0 = no limit. |
| `owner.stations.completion_mode` | Cook marks it done by |
| `owner.stations.mode_two_tap` | Start + Done taps |
| `owner.stations.mode_two_tap_short` | cook taps Start and Done |
| `owner.stations.mode_single_tap` | One Done tap |
| `owner.stations.mode_single_tap_short` | one Done tap |
| `owner.stations.mode_auto_done` | Itself, when the time is up |
| `owner.stations.mode_auto_done_short` | done when the time is up |
| `owner.stations.add_station` | Add station |
| `owner.stations.programs` | Batch recipes |
| `owner.stations.programs_body` | A fixed cook for a whole pot. |
| `owner.stations.minutes_n` | {n} min |
| `owner.stations.cooks_each` | cooks each order |
| `owner.stations.cooks_batches` | cooks in batches |
| `owner.stations.at_a_time` | {n} at a time |
| `owner.stations.type_locked` | Can't change while items use this station. |
| `owner.stations.new_station_title` | Add a kitchen station |
| `owner.stations.new_station_body` | A station is a place where food is cooked: a tandoor, a karahi counter, a degh, a fryer. |
| `owner.stations.new_program_title` | New batch recipe |
| `owner.stations.new_program_for` | New batch recipe for {name} |
| `owner.stations.program_body` | One fixed cook for a whole pot. Items pick a recipe when they are cooked here. |
| `owner.stations.cook_help` | Up to 4 hours. |
| `owner.stations.save_program` | Save recipe |
| `owner.stations.archive_program` | Archive this recipe |
| `owner.stations.archive_station` | Archive this station |
| `owner.stations.save_station` | Save station |
| `owner.stations.field.name` | the name |
| `owner.stations.field.location_label` | where it is |
| `owner.stations.field.station_type` | how it cooks |
| `owner.stations.field.capacity` | how many at once |
| `owner.stations.field.freshness_window_ms` | the freshness time |
| `owner.stations.field.completion_mode` | how it is marked done |
| `archive.station_body` | Cooks at this branch stop seeing it. You can restore it from Show archived. |
| `archive.station_type_blocked` | The cooking type can't change while items use {name} |
| `archive.station_blocked_body` | {n} items are cooked here. Move them to another station or mark them Not sold here at {branch} first. |
| `archive.open_items` | Open these items |
| `archive.and_more` | and {n} more |
| `owner.stations.program_name` | Recipe name |
| `owner.stations.cook_minutes` | Cooking time (min) |
| `owner.stations.add_program` | Add recipe |
| `owner.menu.read_only` | You can see the menu but not change it. |
| `owner.menu.new_tax_class` | New tax rate name |
| `owner.menu.rate_percent` | Rate |
| `owner.menu.add_tax_class` | Add tax rate |
| `owner.menu.search` | Search items |
| `owner.menu.category_filter` | Category |
| `owner.menu.all_categories` | All categories |
| `owner.menu.status` | Show |
| `owner.menu.status_active` | Active |
| `owner.menu.status_archived` | Archived |
| `owner.menu.rupees` | Rs |
| `owner.menu.load_more` | Load more |
| `owner.menu.new_category` | New category |
| `owner.category.new` | New category |
| `owner.category.edit` | Edit category |
| `owner.category.name` | Category name |
| `owner.item.new` | New item |
| `owner.item.edit` | Edit item |
| `owner.item.name` | Item name |
| `owner.item.group_label` | Group with other sizes (optional) |
| `owner.item.description` | Short description (optional) |
| `owner.item.tax_class` | Tax |
| `owner.item.no_tax` | No tax |
| `owner.item.price` | Price |
| `owner.item.serve_mode` | Serve |
| `owner.item.serve_immediate` | When ready |
| `owner.item.serve_sync` | With the table |
| `owner.item.cook_minutes` | Cooking time (min) |
| `owner.item.prep_minutes` | Extra time to plate (min) |
| `owner.item.stock_time_minutes` | Serve from stock in (min) |
| `owner.item.out_of_stock` | When pre-cooked stock runs out |
| `owner.item.cook_fresh` | Cook fresh |
| `owner.item.sold_out` | Sold out |
| `owner.item.stock_unit` | Stock unit |
| `owner.item.sale_unit` | Sold by |
| `owner.item.unit_piece` | Pieces |
| `owner.item.unit_g` | Grams (shown as kg) |
| `owner.item.unit_ml` | Millilitres (shown as L) |
| `owner.item.per_piece_g` | Grams per piece |
| `owner.item.per_piece_ml` | Millilitres per piece |
| `owner.item.unit_change_warning` | Takes effect when the next business day starts; that day needs a new count of this item at every branch. |
| `owner.item.low_stock` | Low stock alert at (empty = none) |
| `owner.item.carries_over` | Keeps overnight |
| `owner.item.station` | Station |
| `owner.item.not_sold_here` | Not sold here |
| `owner.item.program` | Batch recipe |
| `owner.item.stock_program` | Pre-cooked batch recipe |
| `owner.item.no_stock_program` | None |
| `owner.hours.label` | Available hours |
| `owner.hours.always` | Always available |
| `owner.hours.from` | From |
| `owner.hours.to` | To |
| `owner.hours.remove` | Remove |
| `owner.hours.equal` | From and To must be different. |
| `owner.hours.invalid` | Enter times as HH:MM. |
| `menu.per.l` | / L |
| `menu.read_only_body` | Only an owner of every branch can change the shared menu. |
| `menu.section` | Section |
| `menu.no_items` | No items here |
| `menu.no_match` | No items match “{q}” |
| `menu.no_match_body` | Check the spelling, or look in Archived. |
| `menu.clear_search` | Clear search |
| `menu.show_archived` | Show archived |
| `menu.group_n` | Group: {name} |
| `menu.sold_out_when_gone` | Sold out when gone |
| `menu.view` | View |
| `menu.cats_order_help` | Order sets where the category shows on the order screen. 1 shows first. |
| `menu.tax_default` | Default for new items |
| `menu.new_tax` | New tax rate |
| `menu.first.title` | Welcome, let's set up your restaurant |
| `menu.first.body` | Five steps. You can come back to any of them later. Each branch gets the changes within a minute. |
| `menu.first.stations` | Where food is cooked at each branch: tandoor, karahi counter, degh. |
| `menu.first.floors` | The tables waiters pick, floor by floor. |
| `menu.first.categories` | Groups on the order screen, like Breakfast, Karahi, Breads, Drinks. |
| `menu.first.add_categories` | Add categories |
| `menu.first.tax_title` | Tax rates (optional) |
| `menu.first.tax` | Skip if you don't charge tax. \"No tax\" is the default. |
| `menu.first.add` | Add |
| `menu.first.items` | Needs at least one category. |
| `menu.first.add_items` | Add items |
| `tax.edit` | Edit tax rate |
| `tax.save` | Save tax rate |
| `tax.name` | Name |
| `tax.name_help` | Staff see this on the bill. |
| `tax.rate` | Rate |
| `tax.rate_help` | Up to 2 decimals, e.g. 16 or 7.5. |
| `tax.applies_note` | The new rate applies to every bill closed after you save, including tables that are open now. |
| `tax.archive_title` | Archive this tax rate |
| `archive.item_body` | It disappears from ordering at every branch within a minute. Past orders and reports keep it. You can restore it from Archived. |
| `archive.category_body` | It stops showing on the order screen at every branch. You can restore it from Archived. |
| `archive.tax_body` | New items can no longer pick it. You can restore it from Archived. |
| `archive.in_use_body` | {n} items still use it. Move them to another one or archive them first. |
| `owner.category.position` | Position |
| `owner.category.position_help` | 1 shows first when ordering. |
| `owner.category.hours_note` | Every item in {name} follows these hours. An item can narrow them further, never widen them. |
| `owner.category.this` | this category |
| `owner.category.save` | Save category |
| `owner.hours.all_day` | All day |
| `owner.hours.set_hours` | Only at set hours |
| `owner.hours.add_n` | Add hours ({n} more allowed) |
| `owner.hours.wraps` | {hours} runs past midnight |
| `owner.hours.overlap` | Can be ordered {hours} (item and category overlap) |
| `owner.hours.category_none` | The category's hours also apply. {name} has none. |
| `owner.hours.category_has` | The category's hours also apply. {name}: {hours}. |
| `item.per_piece` | per piece |
| `item.per_kg` | per kg |
| `item.per_l` | per L |
| `item.section.customers` | What customers see |
| `item.section.price` | Price |
| `item.section.kitchen` | Kitchen |
| `item.section.stock` | Ready-made stock |
| `item.section.hours` | Hours |
| `item.need_name` | Enter a name, up to 60 letters. |
| `item.need_price` | Enter the price in rupees, like 1,200. |
| `item.need_cook` | Enter a cooking time from 1 minute to 4 hours. |
| `item.need_prep` | Enter minutes, or leave it empty. |
| `item.stock_time_long` | Must be shorter than the cooking time ({n} min). |
| `item.need_per` | Enter a whole number. |
| `item.changed.price` | the price |
| `item.changed.cook` | the cooking time |
| `item.changed.name` | the name |
| `item.changed.other` | other details |
| `item.changed.kitchen` | the kitchen |
| `item.fix_n` | {n} things to fix before saving |
| `item.partial` | Item saved. One branch was not. |
| `item.partial_body` | {branch}: {reason} Pick another station or Not sold here, then save again. |
| `item.save_branch_again` | Save {branch} again |
| `item.need_category` | Add a category first. |
| `item.add` | Add item |
| `item.save` | Save item |
| `item.price_was` | Was Rs {old}. Open orders keep the old price. |
| `item.cook_n` | Cooks {n} min |
| `item.reach_branches` | Each branch gets the new price within a minute. |
| `item.save_price` | Save price |
| `item.group_help` | Half and Full show side by side when ordering. |
| `item.branches_title` | Branches and kitchen |
| `item.branches_body` | Where it is sold, its price there, and which station cooks it. Leave the price empty to use the main price (Rs {price}). |
| `item.price_here` | Price here |
| `item.price_same` | Same: {price} |
| `item.price_at` | Price at {branch} |
| `item.no_recipe_needed` | Cooks each order · no recipe needed |
| `item.stock_body` | For food cooked in advance and counted each morning. |
| `item.kept_ready` | Kept ready |
| `item.conversion` | {n} plates use {counted}. |
| `item.no_conversion` | Sold by kg and counted in kg: no conversion needed. Half kg sells as 0.5. |
| `item.archive_title` | Archive this item |
| `item.archive_body` | It disappears from ordering. Past orders keep it. |
| `item.archive` | Archive item |
| `item.preview` | How staff will see it |
| `item.warns_below` | Warns below {n} |
| `errors.CONFIG_NAME_TAKEN` | That name is already used. Choose another name. |
| `errors.CONFIG_IN_USE` | Still in use. Archive or move what uses it first. |
| `errors.CONFIG_REFERENCE_INVALID` | Something it points to is archived or missing. Choose another one. |
| `errors.PERMISSION_DENIED` | Only an owner of every branch can change this. |
| `errors.LOGIN_LOCKED_OUT` | Too many tries. Wait a few minutes, then try again. |
| `errors.IP_LOCKED_OUT` | Too many tries. Wait a few minutes, then try again. |
| `errors.IDEMPOTENCY_KEY_MISMATCH` | This form was already saved with other values. The list is reloaded; check it before adding again. |
| `errors.VALIDATION_FAILED` | Check the fields and try again. |
| `errors.PIN_INVALID` | Wrong PIN. Try again. |
| `errors.PIN_LOCKED_OUT` | Too many wrong PINs. Wait, then try again. |
| `errors.DEVICE_LOCKED_OUT` | Too many wrong PINs on this screen. Wait, then try again. |
| `errors.ADMIN_SESSION_REQUIRED` | You were signed out. Sign in again. |
| `errors.DEVICE_TOKEN_INVALID` | This screen must be paired again. |
| `errors.DEVICE_REVOKED` | This screen must be paired again. |
| `errors.DEVICE_TYPE_NOT_ALLOWED` | This kind of screen cannot do that. |
| `errors.DEVICE_NOT_OWNED` | This phone belongs to someone else. |
| `errors.HUB_NOT_PROVISIONED` | The hub is being set up. |
| `errors.reference.archived` | This was archived. Pick another one. |
| `errors.reference.not_found` | This no longer exists. Pick another one. |
| `errors.reference.wrong_branch` | This station belongs to another branch. |
| `errors.reference.program_required` | Choose a batch recipe. |
| `errors.reference.program_not_allowed` | This station cooks each order; it takes no recipe. |
| `errors.reference.program_wrong_station` | This recipe belongs to another station. |
| `errors.reference.stock_time_exceeds_cook_time` | Must be shorter than the cooking time. |
| `errors.NOT_FOUND_stale` | Someone removed this. The page is refreshed. |
| `errors.network` | The cloud cannot be reached. Check the internet connection; what you typed is kept. |
| `errors.UNKNOWN` | Something went wrong. Try again. |
| `admin_stock.carry.title_one` | 1 count from last night |
| `quantity.pcs` | pcs |
| `zones.new` | New zone |
| `zones.invalid` | Check the zone: a name of 1 to 40 characters, whole-number thresholds from 0 to 5000, and a station for every item. |
| `zones.routes_title` | Made in this zone |
| `zones.routes_help` | Items that are made in this zone instead of the kitchen station. Tables in this zone send these items to the station you pick. |
| `zones.stock_title` | Stock kept in this zone |
| `zones.stock_help` | Counted items served straight from this zone, such as raita or bottles. Pieces only; a weighed item cannot be kept here. |
| `zones.add_item` | Add an item made here |
| `zones.add_stock` | Add an item kept here |
| `zones.pick_item` | Choose an item |
| `zones.station_for` | Station for {item} |
| `zones.threshold` | Warn at or below |
| `zones.threshold_range` | Type a whole number from 0 to 5000. |
| `zones.archive` | Archive this zone |
| `zones.archive_body` | Its tables go back to the floor with no zone. Its items are kept if you restore it. |
| `zones.table_help` | A table can sit in one zone of its floor. |
| `zones.table_moved_help` | A table that moves to another floor leaves its zone. Pick the zone after saving. |
| `archive.floor_zones_body` | It still has {n} zones. Archive them first; their tables go back to the floor. |
| `archive.floor_zones_then_floor` | Archive all {n} zones, then the floor |
| `archive.floor_all_then_floor` | Archive all {tables} tables and {zones} zones, then the floor |
| `zones.archive_confirm_body` | Its active tables go back to the floor with no zone, and restoring the zone does not put them back. Its item lists are kept. |
| `zones.unknown_item` | Unknown item |
| `billing.title` | Billing |
| `billing.save` | Save billing settings |
| `billing.saved` | Billing settings saved |
| `billing.dirty` | Billing settings for {name} |
| `billing.catalog_down` | The jurisdiction list could not be read. The settings below can still be edited. |
| `billing.jurisdiction` | Jurisdiction |
| `billing.jurisdiction_help` | The tax and fiscal rules this branch follows. |
| `billing.jurisdiction_unknown` | This jurisdiction is not in the list. |
| `billing.yes` | Yes |
| `billing.no` | No |
| `billing.none` | None |
| `billing.j.help` | Set by the catalog. You choose among its entries above; you cannot change an entry. |
| `billing.j.authority` | Tax authority |
| `billing.j.no_authority` | None (no fiscal reporting) |
| `billing.j.currency` | Currency |
| `billing.j.tenant_currency` | Your currency |
| `billing.j.prices_include_tax` | Prices include tax |
| `billing.j.rounding` | Rounding |
| `billing.j.no_rounding` | None |
| `billing.j.rounding_value` | To {step} minor units, {mode}, on {applies} payments |
| `billing.j.credit` | Refund after payment |
| `billing.j.credit_invoice` | By credit invoice |
| `billing.j.credit_none` | Not supported |
| `billing.j.effective_from` | Rules in force since |
| `billing.j.fiscal_number` | Fiscal number on the receipt |
| `billing.j.one_tax` | One tax per tax class, at the class rate. |
| `billing.service` | Service charge |
| `billing.service_help` | A percentage added to the bill, 0 to 30. Leave 0 for none. |
| `billing.order.dine_in` | Dine in |
| `billing.order.takeaway` | Takeaway |
| `billing.order.parking` | Parking |
| `billing.order.delivery` | Delivery |
| `billing.limits` | Limits |
| `billing.max_discount` | Largest discount |
| `billing.max_discount_help` | Percent of a bill a discount may take. |
| `billing.variance` | Cash count difference to flag |
| `billing.variance_help` | A shift whose count differs by more than this needs a sign-off. |
| `billing.petty` | Petty cash limit |
| `billing.petty_help` | The most one petty cash payment can be. |
| `billing.open_bill` | Flag a bill left open for |
| `billing.open_bill_help` | Minutes. |
| `billing.receipt` | Receipt |
| `billing.receipt_help` | What prints on a customer receipt. |
| `billing.header` | Header lines |
| `billing.footer` | Footer lines |
| `billing.lines_help` | One line per row, up to 6 lines of 48 characters. |
| `billing.address` | Address |
| `billing.phone` | Phone |
| `billing.prefix` | Invoice prefix |
| `billing.prefix_help` | Up to 6 characters before the bill number. May be empty. |
| `billing.show.tax_reg_no` | Show tax registration |
| `billing.show.address` | Show address |
| `billing.show.phone` | Show phone |
| `billing.show.cashier` | Show cashier |
| `billing.show.order_no` | Show order number |
| `billing.show.bill_no` | Show bill number |
| `billing.preview` | Receipt preview |
| `billing.preview_help` | A sample bill laid out as the printer will print it. |
| `billing.paper` | Paper |
| `billing.paper_80` | 80 mm |
| `billing.paper_58` | 58 mm |
| `billing.fiscal` | Fiscal reporting |
| `billing.fiscal_help` | How bills are reported to the tax authority. The authority's key is set on the hub, never here. |
| `billing.environment` | Environment |
| `billing.env_sandbox` | Test (sandbox) |
| `billing.env_production` | Live (production) |
| `billing.integration_status` | Integration status |
| `billing.integration_status_help` | Picks which of the authority's tax rates apply. |
| `billing.integrated` | Integrated |
| `billing.not_integrated` | Not integrated |
| `billing.default_pos` | Default POS ID |
| `billing.fiscalize` | Report {type} bills |
| `billing.payment_modes` | Payment modes |
| `billing.payment_modes_help` | Kept as they are. They are not changed on this page. |
| `billing.mode_active` | on |
| `billing.mode_off` | off |
| `billing.adapter_settings` | Fiscal settings |
| `billing.rates` | Rates |
| `billing.tax_categories` | Tax categories |
| `billing.tax_categories_help` | The fiscal category of each tax class. It applies to every branch. |
| `billing.tax_read_only` | Only an owner of every branch can change tax categories. |
| `billing.tax_none` | There are no tax classes yet. |
| `billing.needs_category` | Needs a category |
| `billing.fiscal_category` | Fiscal category |
| `billing.category_none` | None |
| `billing.err.service_range` | Type a percent from 0 to 30, with at most 2 decimals. |
| `billing.err.whole` | Type a whole number. |
| `billing.err.money` | Type an amount, with at most 2 decimals. |
| `billing.err.lines_count` | At most 6 lines. |
| `billing.err.line_length` | Each line is at most 48 characters. |
| `billing.err.prefix_length` | At most 6 characters. |
| `billing.err.reference` | This is not valid for the chosen jurisdiction. |
| `billing.err.not_found` | This is not in the jurisdiction's list. |
| `billing.err.currency_mismatch` | This jurisdiction uses a different currency than yours. |
| `billing.err.profile_missing` | Some tax classes have no fiscal category. Set them under Tax categories. |
| `billing.err.integration_status` | This jurisdiction has no rates for this status. Pick the other one. |
| `billing.err.invalid` | Check this value. |
| `billing.err.unmapped` | The cloud refused the settings: check {where}. |
| `billing.field.jurisdiction_id` | Jurisdiction |
| `billing.field.service` | Service charge |
| `billing.field.max_discount_pct` | Largest discount |
| `billing.field.variance` | Cash count difference to flag |
| `billing.field.petty` | Petty cash limit |
| `billing.field.open_bill_flag_minutes` | Flag a bill left open for |
| `billing.field.header` | Header lines |
| `billing.field.footer` | Footer lines |
| `billing.field.address` | Address |
| `billing.field.phone` | Phone |
| `billing.field.invoice_prefix` | Invoice prefix |
| `billing.field.show` | Receipt parts shown |
| `billing.field.registrations` | Tax registration |
| `billing.field.environment` | Environment |
| `billing.field.integration_status` | Integration status |
| `billing.field.default_pos_id` | Default POS ID |
| `billing.field.fiscalize` | Bills reported |

## Drafts for review: the sign-in page (01a v2.18 LS-2, owner 2026-12-15)

The language switch on the sign-in page needs the page in Urdu, so its keys got these drafts. The owner reviews them with 07's drafts.

| Key | English | Urdu (draft) |
|---|---|---|
| `owner.login.title` | Sign in | سائن اِن |
| `owner.login.brand` | POS | POS |
| `owner.login.headline` | Set up your restaurant once. Every branch follows. | ریسٹورنٹ ایک بار سیٹ کریں۔ ہر برانچ اسی پر چلے گی۔ |
| `owner.login.line` | Menu, prices, kitchen stations and tables. Changes reach each branch within a minute. | مینو، قیمتیں، کچن اسٹیشن اور میزیں۔ تبدیلیاں ایک منٹ میں ہر برانچ تک پہنچ جاتی ہیں۔ |
| `owner.login.caption` | Restaurant setup · owners only | ریسٹورنٹ سیٹ اپ · صرف مالکان کے لیے |
| `owner.login.body` | Use the owner email you registered with. | وہی مالک ای میل استعمال کریں جس سے آپ نے رجسٹر کیا تھا۔ |
| `owner.login.show` | Show | دکھائیں |
| `owner.login.hide` | Hide | چھپائیں |
| `owner.login.signing_in` | Signing in… | سائن اِن ہو رہا ہے… |
| `owner.login.need_email` | Enter your email. | اپنی ای میل لکھیں۔ |
| `owner.login.need_password` | Enter your password. | اپنا پاس ورڈ لکھیں۔ |
| `owner.login.invalid_body` | Check both and try again. | دونوں چیک کر کے دوبارہ کوشش کریں۔ |
| `owner.login.cloud_down` | Can't reach the restaurant cloud. | ریسٹورنٹ کلاؤڈ سے رابطہ نہیں ہو رہا۔ |
| `owner.login.cloud_down_body` | Check the internet. What you typed is kept; tap Sign in again. | انٹرنیٹ چیک کریں۔ آپ کا لکھا محفوظ ہے؛ دوبارہ سائن اِن دبائیں۔ |
| `owner.login.email` | Email | ای میل |
| `owner.login.password` | Password | پاس ورڈ |
| `owner.login.submit` | Sign in | سائن اِن |
| `errors.LOGIN_INVALID` | Email or password is wrong | ای میل یا پاس ورڈ غلط ہے |
