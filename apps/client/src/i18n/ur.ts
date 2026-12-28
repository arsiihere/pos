import type { MessageKey } from './en';

// S49: Urdu texts, same keys as en.ts; a missing key falls back to English
// (docs/design/handoff/01a/urdu-todo.md). Source: frames OwnerMenuUrdu and StockUrdu.
export const ur: Partial<Record<MessageKey, string>> = {
  // 10 v0.21 §9: the restore Confirm's missing confirmation — draft, native read pending.
  'errors.RESTORE_CONFIRMATION_REQUIRED': 'ایک اور تصدیق ضروری ہے۔ نمبر دیکھیں اور دوبارہ تصدیق کریں۔',
  // 08b recipes catalogue. Urdu review is tracked in 08b/urdu-todo.md.
  'owner.nav.recipes': 'ترکیبیں',
  'menu.no_recipe': 'ترکیب نہیں',
  // 13 v1.1 row H-2: hub admin Backfill customers — drafts, native read pending
  'customers_backfill.title': 'کسٹمرز بیک فِل',
  'customers_backfill.sign_in': 'کسٹمرز بیک فِل کے لیے سائن اِن کریں',
  'customers_backfill.no_admins': 'یہاں کوئی ہب ایڈمن استعمال نہیں کر سکتا',
  'customers_backfill.help': 'کسٹمرز سے پہلے کے آرڈرز کو فون نمبر سے کسٹمر کے ساتھ جوڑتا ہے۔ دوبارہ چلانا محفوظ ہے؛ جہاں رکا تھا وہیں سے چلتا ہے۔',
  'customers_backfill.run': 'بیک فِل چلائیں',
  'customers_backfill.running': 'چل رہا ہے…',
  'customers_backfill.totals': '{linked} آرڈرز جوڑے · {created} کسٹمرز بنے · {remaining} باقی',
  'customers_backfill.done': 'فون والے تمام آرڈرز جُڑ گئے۔',
  // 08 v1.4 Part C §8 item 4 (00 row H-1): hub admin Food cost — drafts, native read pending (08c/urdu-todo.md).
  'food_cost.title': 'کھانے کی لاگت',
  'food_cost.days_title': 'کاروباری دن',
  'food_cost.closed': 'بند',
  'food_cost.open': 'کھلا',
  'food_cost.back': 'سب دن',
  'food_cost.day_open': 'دن ابھی کھلا ہے — اعداد بدلیں گے',
  'food_cost.unreliable': 'ناقابلِ اعتماد — ترکیبیں {pct} % فروخت کا احاطہ کرتی ہیں',
  'food_cost.status.no_recipe': 'ترکیب نہیں', // final kit Q07-102 (07's margin column)
  'food_cost.status.partial': 'جزوی',
  'food_cost.sales': 'فروخت (آرڈر کے دن کے حساب سے)',
  'food_cost.menu_cost_sold': 'مینو لاگت — فروخت',
  'food_cost.why_title': 'احاطہ کیوں نہیں',
  'food_cost.reason.recipe_not_in_config': 'ترکیب بدل گئی یا موجودہ کنفیگ میں نہیں — استعمال شمار نہیں ہوا',
  'food_cost.staff_meals_voided': 'اسٹاف کا کھانا — منسوخ',
  'food_cost.staff_meals_comped': 'اسٹاف کا کھانا — مفت',
  'owner.title': 'ریسٹورنٹ سیٹ اپ',
  'owner.nav.menu': 'مینیو',
  'owner.nav.floors': 'فلور اور میزیں',
  // "X میں سے Y" reads "Y of X".
  'menu.branches_of': '{m} میں سے {n} برانچ',
  'owner.nav.stations': 'کچن اسٹیشن',
  'owner.sign_out': 'سائن آؤٹ',
  // ⚠️ 01a v2.18 LS-2: the sign-in page's strings, drafts for the owner's review (01a/urdu-todo.md)
  'owner.login.title': 'سائن اِن',
  'owner.login.brand': 'POS',
  'owner.login.headline': 'ریسٹورنٹ ایک بار سیٹ کریں۔ ہر برانچ اسی پر چلے گی۔',
  'owner.login.line': 'مینو، قیمتیں، کچن اسٹیشن اور میزیں۔ تبدیلیاں ایک منٹ میں ہر برانچ تک پہنچ جاتی ہیں۔',
  'owner.login.caption': 'ریسٹورنٹ سیٹ اپ · صرف مالکان کے لیے',
  'owner.login.body': 'وہی مالک ای میل استعمال کریں جس سے آپ نے رجسٹر کیا تھا۔',
  'owner.login.show': 'دکھائیں',
  'owner.login.hide': 'چھپائیں',
  'owner.login.signing_in': 'سائن اِن ہو رہا ہے…',
  'owner.login.need_email': 'اپنی ای میل لکھیں۔',
  'owner.login.need_password': 'اپنا پاس ورڈ لکھیں۔',
  'owner.login.invalid_body': 'دونوں چیک کر کے دوبارہ کوشش کریں۔',
  'owner.login.cloud_down': 'ریسٹورنٹ کلاؤڈ سے رابطہ نہیں ہو رہا۔',
  'owner.login.cloud_down_body': 'انٹرنیٹ چیک کریں۔ آپ کا لکھا محفوظ ہے؛ دوبارہ سائن اِن دبائیں۔',
  'owner.login.email': 'ای میل',
  'owner.login.password': 'پاس ورڈ',
  'owner.login.submit': 'سائن اِن',
  'errors.LOGIN_INVALID': 'ای میل یا پاس ورڈ غلط ہے',
  'owner.menu.title': 'مینیو',
  'menu.shared_chip': 'سب برانچوں کا ایک',
  'owner.menu.new_item': 'نیا آئٹم',
  'owner.menu.items': 'آئٹم',
  'owner.menu.categories': 'کیٹیگری',
  'menu.tax_rates': 'ٹیکس',
  'menu.col_item': 'آئٹم',
  'owner.item.category': 'کیٹیگری',
  'menu.col_price': 'قیمت',
  'menu.col_notes': 'کہاں بکتا ہے',
  'owner.common.edit': 'ترمیم',
  'menu.per.piece': '/ عدد',
  'menu.per.kg': '/ کلو',
  'admin_stock.title': 'اسٹاک',
  // 01a v2.5 §8.2 (04 §4.5 A-1, G-21).
  'admin_stock.errors.DAY_CLOSE_BLOCKED': '{count} آئٹم ہٹانے کی درخواستیں ابھی کھلی ہیں — پہلے ان کا جواب دیں',
  // 04 v1.0.4 §8 Day close blocked (O9): count 1
  'admin_stock.errors.DAY_CLOSE_BLOCKED_one': '1 آئٹم ہٹانے کی درخواست ابھی کھلی ہے — پہلے اس کا جواب دیں',
  'admin_stock.errors.DAY_CLOSE_BLOCKED_more': 'اور {n} مزید',
  // ⚠️ 01a v2.7 §8.2 (05 row A-5; 05 §3.13).
  'admin_stock.errors.DAY_CLOSE_BLOCKED_shift_open': '{count} شفٹیں ابھی کھلی ہیں — پہلے انہیں بند کریں',
  'admin_stock.errors.DAY_CLOSE_BLOCKED_shift_open_one': '1 شفٹ ابھی کھلی ہے — پہلے اسے بند کریں',
  'admin_stock.errors.DAY_CLOSE_BLOCKED_unbilled_orders': '{count} آرڈرز کا ابھی بل نہیں بنا — پہلے بل بنائیں، منسوخ کریں یا اگلے دن میں لے جائیں',
  'admin_stock.errors.DAY_CLOSE_BLOCKED_unbilled_orders_one': '1 آرڈر کا ابھی بل نہیں بنا — پہلے بل بنائیں، منسوخ کریں یا اگلے دن میں لے جائیں',
  'admin_stock.day_close.drawer': 'کیش دراز',
  'admin_stock.day_close.open_minutes': '{n} منٹ سے کھلا',
  'admin_stock.filter.to_count': 'گننا باقی',
  'admin_stock.badge.low': 'کم',
  'admin_stock.filter.all': 'سب',
  'quantity.kg': 'کلو',
  'quantity.pieces': 'عدد',
  'admin_stock.add': 'شامل کریں',
  'admin_stock.badge.not_counted': 'آج نہیں گنا',
  'admin_stock.counted_n': '{m} میں سے {n}',
  'admin_stock.save': 'گنتیاں محفوظ کریں',
  // 01b (T50b): from the 01b *Urdu.html screens (docs/design/handoff/01b/screens)
  'owner.nav.staff': 'اسٹاف',
  'owner.nav.roles': 'رولز',
  'owner.nav.teams': 'ٹیمیں',
  'owner.nav.stock_counting': 'اسٹاک کی گنتی',
  'owner.nav.branches': 'برانچیں اور سیٹنگ',
  // 01a v2.7.1 §8.1 (05 row A-1 (6)): needed by the Urdu nav test; a native read is still due
  'owner.nav.billing': 'بلنگ',
  'owner.nav.people': 'لوگ', // owner decision 2026-10-30: one People entry
  'owner.nav.group.people': 'لوگ',
  'owner.nav.group.branches': 'برانچیں',
  // Pulse 01c hand-off: nav and size groups from the SizeGroupsUrdu frame; the rest — Urdu draft — needs native review
  'owner.nav.group.menu': 'مینیو',
  'owner.nav.group.restaurant': 'ریسٹورنٹ',
  'owner.nav.items': 'آئٹم',
  'owner.nav.size_groups': 'سائز گروپ',
  'owner.nav.choice_groups': 'چوائس گروپ',
  'owner.nav.deals': 'ڈیل',
  'owner.nav.stock_items': 'اسٹاک آئٹم',
  'size_groups.title': 'سائز گروپ',
  'size_groups.new': 'نیا سائز گروپ',
  'size_groups.helper': 'سائز گروپ آرڈر اسکرین پر ایک ٹائل ہے۔ ہر سائز ایک پورا آئٹم ہے۔',
  'size_groups.col_name': 'سائز گروپ',
  'size_groups.col_sizes': 'سائز',
  'size_groups.n_sizes': '{n} سائز',
  'size_groups.one_size': '1 سائز',
  'size_groups.search': 'سائز گروپ تلاش کریں',
  'size_groups.empty_title': 'ابھی کوئی سائز گروپ نہیں',
  'size_groups.empty_body': 'جب کوئی ڈش سائز میں آئے، جیسے ہاف اور فل، تو ایک بنائیں۔',
  'stale.title': 'کہیں اور بدلا گیا',
  'stale.body': 'آپ کے کھولنے کے بعد کسی نے اسے محفوظ کیا۔ آپ کا لکھا یہیں ہے — اسے کاپی کریں، پھر ری لوڈ کریں۔',
  'stale.reload': 'ری لوڈ',
  'fix.one': 'محفوظ کرنے سے پہلے 1 چیز ٹھیک کریں',
  'fix.count': 'محفوظ کرنے سے پہلے {n} چیزیں ٹھیک کریں',
  'in_use.title': '{name} ابھی آرکائیو نہیں ہو سکتا',
  'in_use.open': 'کھولیں',
  'removed.title': 'ہٹائے گئے',
  'removed.restore': 'واپس لائیں',
  'brow.unsaved': 'محفوظ نہیں',
  'brow.unsaved_for': '{branch}: تبدیلیاں محفوظ نہیں',
  'c01.at_each_branch': 'ہر برانچ میں',
  'c01.back_to': '{list} پر واپس',
  'stock_items.title': 'اسٹاک آئٹم',
  'stock_items.new': 'نیا اسٹاک آئٹم',
  'stock_item.unit': 'کس میں گنا جاتا ہے',
  'stock_item.counted_here': 'یہاں گنا جاتا ہے',
  'stock_item.alert_below': 'اس سے کم پر الرٹ',
  'stock_item.station': 'اسٹیشن',
  'owner.nav.change_password': 'پاس ورڈ بدلیں',
  'owner.nav.open': 'مینیو',
  'staff.title': 'اسٹاف',
  'roles.title': 'رولز',
  'teams.title': 'ٹیمیں',
  'teams.no_pin': 'پن نہیں',
  // 01b task 51: StaffUrdu, StaffFormUrdu, PinPhoneUrdu
  'staff.add': 'اسٹاف شامل کریں',
  'staff.find': 'نام تلاش کریں',
  'staff.all_branches': 'سب برانچیں',
  'staff.status': 'حالت',
  'staff.working': 'یہاں کام کر رہے',
  'staff.left': 'چھوڑ گئے',
  'staff.col_name': 'نام',
  'staff.col_roles': 'رولز',
  'staff.col_works_at': 'کہاں کام کرتے ہیں',
  'staff.col_pin': 'پن',
  'staff.pin_set': 'سیٹ ہے',
  'staff.pin_since': 'از {date}',
  'staff.pin_not_set': 'سیٹ نہیں',
  'staff.pin_not_set_help': 'پن سیٹ ہونے تک سائن اِن اسکرین پر نہیں۔',
  'staff.set_pin': 'پن سیٹ کریں',
  'staff.edit': 'ترمیم',
  'staff.back': 'واپس اسٹاف',
  'staff.edit_title': '{name} میں ترمیم',
  'staff.save': 'محفوظ کریں',
  'staff.who': 'کون',
  'staff.name': 'سائن اِن اسکرین پر نام',
  'staff.name_help': 'مختصر اور واضح: یہ ٹیبلٹ اور فون پر دکھتا ہے۔ زیادہ سے زیادہ 40 حروف۔',
  'staff.roles': 'رولز',
  'staff.roles_help': 'ایک یا زیادہ چنیں۔ ہر رول کیا کر سکتا ہے، یہ رولز میں طے ہے۔',
  'staff.works_at': 'کہاں کام کرتے ہیں',
  'staff.works_at_help': 'ان کا نام صرف ان برانچوں کی سائن اِن اسکرین پر دکھے گا۔',
  'staff.not_open': '{name} (ابھی نہیں کھلی)',
  'staff.reports_to': 'کس کو رپورٹ کرتے ہیں',
  'staff.reports_to_help': 'ہر برانچ میں یہ کس کو رپورٹ کرتے ہیں۔ رپورٹنگ لائن سے کوئی اضافی اجازت نہیں ملتی۔',
  'staff.at_branch': '{branch} میں',
  'staff.reports_to_at': '{branch} میں کس کو رپورٹ کرتے ہیں',
  'staff.floors': 'کن فلور پر کام کرتے ہیں',
  'staff.floors_help': 'اس لیے دکھ رہا ہے کہ {role} “ان کے فلور” استعمال کرتا ہے۔ رول طے کرتا ہے کیا کر سکتے ہیں؛ یہ طے کرتا ہے کن فلور پر۔',
  'staff.pin': 'پن',
  'staff.pin_set_on': '{date} کو سیٹ ہوا۔ بدلنے سے وہ ہر جگہ سے سائن آؤٹ ہو جائیں گے۔',
  'staff.reset_pin': 'پن بدلیں',
  'staff.never': 'کبھی اجازت نہیں (صرف مالک)',
  'staff.never_help': 'کسی ایک کام کو اس شخص کے لیے بند کریں چاہے رول اجازت دے۔',
  'staff.never_add': 'شامل کریں',
  'staff.never_none': 'کچھ بند نہیں۔',
  'staff.status_working': 'یہاں کام کر رہے ہیں۔ اپنی برانچوں میں سائن اِن کر سکتے ہیں۔',
  // Pulse 01c hand-off: deals (01c-E) — Urdu draft — needs native review
  'deals.title': 'ڈیلز',
  'deals.new': 'نئی ڈیل',
  'deals.search': 'ڈیل تلاش کریں',
  'deals.col_name': 'ڈیل',
  'deals.col_price': 'قیمت',
  'deals.col_parts': 'حصے',
  'deals.col_sold': 'کہاں بکتی ہے',
  'deals.sold_nowhere': 'ابھی کہیں نہیں بکتی',
  'deals.empty_title': 'ابھی کوئی ڈیل نہیں',
  'deals.checking': 'برانچیں چیک ہو رہی ہیں…',
  'deals.omitted': '{branch} پر نہیں بکتی: حصہ {n} کا کوئی آئٹم وہاں نہیں بنتا',
  'deal.new_title': 'نئی ڈیل',
  'deal.name': 'نام',
  'deal.price': 'ڈیل کی قیمت',
  'deal.tax': 'ٹیکس',
  'deal.no_tax': 'کوئی ٹیکس نہیں',
  'deal.hours': 'اوقات',
  'deal.parts': 'حصے',
  'deal.add_part': 'حصہ شامل کریں',
  'deal.part_n': 'حصہ {n}',
  'deal.part_fixed': 'طے شدہ',
  'deal.part_pick_one': 'گاہک ایک چنتا ہے',
  'deal.add_choice': 'آئٹم شامل کریں',
  'deal.included': 'شامل',
  'deal.sold_here': 'یہاں بکتی ہے',
  'deal.not_sold_here': 'یہاں نہیں بکتی',
  'deal.price_chip': 'ڈیل کی قیمت',
  'deal.price_here': 'یہاں قیمت',
  'deal_picker.title': 'حصہ {n} کے آئٹم',
  'deal_picker.search': 'آئٹم تلاش کریں',
  'deal_picker.add': '{n} حصے میں شامل کریں',
  // Pulse 01b hand-off CHANGES §3: staff list and staff form — Urdu draft — needs native review
  'staff.edit_row': '{name} میں ترمیم',
  'staff.pin_chip': '{state} · {since}',
  'staff.more': 'مزید',
  'staff.menu_left': '{name} کو چھوڑ گئے لکھیں',
  'staff.menu_info': 'اپنی برانچوں میں سائن اِن کر سکتے ہیں۔',
  'staff.advanced_never': 'ایڈوانس · کبھی اجازت نہیں',
  'staff.never_count': '{n} بلاک',
  'cando.count_allowed': '{n} کی اجازت',
  'cando.count_approval': '{n} کو منظوری چاہیے',
  'cando.count_never': '{n} کبھی نہیں',
  'cando.none': 'ابھی کسی چیز کی اجازت نہیں',
  'staff.add_short': 'شامل کریں',
  'staff.never_row_help': 'کبھی اجازت نہیں، چاہے رولز کچھ بھی کہیں',
  'staff.never_remove_short': 'ہٹائیں',
  'staff.mark_left': 'چھوڑ گئے',
  'staff.can_title': '{name} کیا کر سکتے ہیں',
  'staff.can_help': 'رولز جمع ہوتے ہیں: سب سے کھلی اجازت اور سب سے بڑی جگہ مانی جاتی ہے۔ “کبھی نہیں” ہمیشہ جیتتا ہے۔',
  'staff.can_all': 'تمام {n} دیکھیں',
  'staff.pin.title': '{name} کا نیا پن',
  'staff.pin.hand_over': 'فون {name} کو دیں۔',
  'staff.pin.hand_over_body': 'وہ نیا پن دو بار لکھیں گے۔ آپ کو نظر نہیں آئے گا۔',
  'staff.pin.step': 'مرحلہ {n} از 2',
  'staff.pin.type_new': 'نیا پن لکھیں',
  'staff.pin.phone_signs_out': 'محفوظ کرنے سے وہ ہر ڈیوائس سے سائن آؤٹ ہو جائیں گے۔',
  // 01b task 52: RolesUrdu, RoleEditorUrdu
  'roles.new': 'نیا رول',
  'roles.intro': 'رول ان کاموں کا مجموعہ ہے جو لوگ کر سکتے ہیں۔ اسکرینوں پر کچھ بھی رول کے نام پر منحصر نہیں۔',
  'roles.show': 'دکھائیں',
  'roles.active': 'فعال',
  'roles.archived': 'آرکائیو',
  'roles.default': 'پہلے سے',
  'roles.people_one': '1 لوگ',
  'roles.people': '{n} لوگ',
  'roles.idle': 'بیکار رہنے پر سائن آؤٹ',
  'roles.min': 'منٹ',
  'roles.idle_help': '1 سے 240 منٹ۔',
  'roles.idle_explain': 'دو رول والے کو لمبا وقت ملتا ہے۔ ٹیبلٹ اتنے منٹ بیکار رہنے پر سائن آؤٹ ہوتے ہیں۔',
  'roles.edit': 'ترمیم',
  'roles.back': 'واپس رولز',
  'roles.edit_title': '{name} میں ترمیم',
  'roles.save': 'رول محفوظ کریں',
  'roles.name': 'رول کا نام',
  'roles.name_help': 'زیادہ سے زیادہ 40 حروف۔ باقی رولز سے مختلف۔',
  'roles.explain_allowed': 'اجازت ہے',
  'roles.explain_allowed_text': ': وہ بس کر لیتے ہیں۔ ',
  'roles.explain_approval': 'منظوری چاہیے',
  'roles.explain_approval_text': ': وہ پوچھتے ہیں، اور درخواست چنے گئے رولز والوں کو جاتی ہے جو اپنی ڈیوائس پر اپنے پن سے منظور کرتے ہیں۔ ',
  'roles.explain_not': 'اجازت نہیں',
  'roles.explain_not_text': ': بٹن چھپ جاتا ہے۔',
  'roles.group.orders': 'آرڈر اور میزیں',
  'roles.group.kitchen': 'کچن آئٹم',
  'roles.group.bills': 'بل اور کیش',
  'roles.group.menu_stock': 'مینیو اور اسٹاک',
  'roles.group.people': 'لوگ اور اسکرینیں',
  'roles.group.reports': 'رپورٹیں اور لاگ',
  'roles.grant.allowed': 'اجازت ہے',
  'roles.grant.requires_approval': 'منظوری چاہیے',
  'roles.grant.not_granted': 'اجازت نہیں',
  'roles.where': 'کہاں',
  'roles.scope.my_floors': 'ان کے فلور',
  'roles.scope.my_team': 'ان کی ٹیم',
  'roles.scope_help.my_floors': 'ہر شخص کے فلور',
  'roles.scope_help.my_team': 'جو انہیں رپورٹ کرتے ہیں',
  'roles.approved_by': 'منظور کرنے والے',
  // Pulse 01b hand-off CHANGES §3: roles list and role editor (01b-B) — Urdu draft — needs native review
  'roles.menu_info': '{people} · {n} منٹ بعد سائن آؤٹ',
  'roles.menu_archive': '{role} آرکائیو کریں',
  'roles.new_short': 'نیا',
  'role_editor.grants_help': 'اجازت ہے، منظوری چاہیے، اجازت نہیں کا مطلب',
  'role_editor.count_allowed': '{n} اجازت ہے',
  'role_editor.count_approval': '{n} منظوری چاہیے',
  'role_editor.count_not': '{n} اجازت نہیں',
  // 01b task 55: PasswordUrdu
  'account.title': 'اکاؤنٹ',
  'account.heading': 'اپنا پاس ورڈ بدلیں',
  'account.for': 'برائے {name}',
  'account.current': 'موجودہ پاس ورڈ',
  'account.new': 'نیا پاس ورڈ',
  'account.show': 'دکھائیں',
  'account.new_help': 'کم از کم 10 حروف۔ چھوٹا جملہ یاد رکھنا آسان ہے۔',
  'account.again': 'نیا پاس ورڈ دوبارہ لکھیں',
  'account.explain': 'آپ کے اکاؤنٹ سے سائن اِن دوسرے فون اور لیپ ٹاپ سائن آؤٹ ہو جائیں گے۔ ہب ٹیبلٹ اور اسٹاف کے پن متاثر نہیں ہوں گے۔',
  'account.submit': 'پاس ورڈ بدلیں',
  'account.forgot': 'پاس ورڈ بھول گئے؟ سپورٹ کو{support} فون کریں۔',
  'support.on': ' {phone} پر',
  // Pulse 01b hand-off CHANGES §3: teams, stock counting, branches, password (01b-C) — Urdu draft — needs native review
  'teams.phone_hint': 'رپورٹنگ بدلنے کے لیے نام پر ٹیپ کریں۔',
  'branches.menu_id': 'برانچ آئی ڈی {tail}',
  'branches.menu_rename': '{branch} کا نام بدلیں',
  'account.forced_title': 'نیا پاس ورڈ چنیں',
  'branches.title_short': 'برانچیں',
  // 01b task 54: BranchesUrdu, BranchSettingsUrdu
  'branches.title': 'برانچیں اور سیٹنگ',
  'branches.open': 'کھلی',
  'branches.not_open': 'ابھی نہیں کھلی',
  'branches.hub_ok': 'ہب نے {seen} چیک کیا · {synced} تک تازہ',
  'branches.no_hub': 'ابھی ہب نہیں',
  'branches.behind': '{synced} تک تازہ۔',
  'branches.behind_body': 'ہب چیک کرتا ہے مگر تازہ تبدیلیاں نہیں لے رہا۔ اگر ایسا رہے تو سپورٹ کو{support} فون کریں۔',
  'branches.foot': 'نئی برانچ سپورٹ شامل کرتی ہے جب اس کا ہب لگتا ہے۔',
  'branches.rename': 'نام بدلیں',
  'branches.settings': 'سیٹنگ',
  'branches.ago_min': '{n} منٹ پہلے',
  'branches.ago_h': '{n} گھنٹے پہلے',
  'branches.back': 'واپس برانچیں',
  'branches.settings_title': '{name} کی سیٹنگ',
  'branches.save_settings': 'سیٹنگ محفوظ کریں',
  'branches.tax': 'ٹیکس',
  'branches.tax_help': 'بند ہو تو اس برانچ کے بلوں پر ٹیکس نہیں، چاہے آئٹم کا ٹیکس ریٹ کچھ بھی ہو۔ آن کرنے تک بند۔',
  'branches.tax_switch': 'اس برانچ میں ٹیکس لگائیں',
  'branches.day': 'کاروباری دن',
  'branches.stale': 'جب کاروباری دن اس سے زیادہ کھلا رہے تو خبردار کریں',
  'branches.stale_help': 'اسٹاک صفحہ کل کا دن بند کرنے کو کہتا ہے۔ 1 سے 48 گھنٹے۔',
  'branches.gap': 'دوسرا “دن شروع کریں” اتنی دیر میں نظرانداز کریں',
  'branches.gap_help': 'دو ٹیبلٹ سے دن دو بار شروع ہونے سے روکتا ہے۔ 0 سے 12 گھنٹے۔ اوپر والے گھنٹوں سے کم ہو۔',
  'branches.timing': 'کچن ٹائمنگ',
  'branches.timing_help': 'اس برانچ میں کچن وعدے اور آرڈر کیسے چلتے ہیں۔ معیاری قدریں زیادہ تر ریستورانوں کے لیے ٹھیک ہیں؛ وجہ معلوم ہو تو ہی بدلیں۔',
  'branches.timing_minutes_range': '{min} سے {max} منٹ لکھیں۔',
  'branches.timing_pct_range': '{min} سے {max} فیصد لکھیں۔',
  // 01a v2.4.3 (03b §4.5 A-2, P15-1): draft, needs native review.
  'branches.timing_seconds_range': '{min} سے {max} سیکنڈ لکھیں۔',
  'branches.timing.unit_min': 'منٹ',
  'branches.timing.unit_pct': '%',
  'branches.timing.unit_sec': 'سیکنڈ',
  'branches.timing.weights': 'آرڈر کا وزن',
  'branches.timing.weights_help': 'ہر قسم کا آرڈر کچن کی قطار میں کتنی جگہ لیتا ہے۔ 100 عام ڈائن اِن آرڈر ہے؛ بڑا عدد اس قسم کو آگے رکھتا ہے۔',
  'branches.timing.weight_dine_in_pct': 'ڈائن اِن',
  'branches.timing.weight_takeaway_pct': 'ٹیک اوے',
  'branches.timing.weight_delivery_pct': 'ڈیلیوری',
  'branches.timing.weight_parking_pct': 'پارکنگ',
  'branches.timing.weight_follow_up_pct': 'چلتے آرڈر میں اضافہ',
  'branches.timing.paddings': 'وعدے میں اضافی وقت',
  'branches.timing.paddings_help': 'گاہک سے کیے گئے وعدے میں آرڈر کی قسم کے مطابق اضافی منٹ۔ اسٹیشن اپنا الگ بھی رکھ سکتا ہے۔',
  'branches.timing.promise_padding_dine_in_ms': 'ڈائن اِن',
  'branches.timing.promise_padding_takeaway_ms': 'ٹیک اوے',
  'branches.timing.promise_padding_delivery_ms': 'ڈیلیوری',
  'branches.timing.promise_padding_parking_ms': 'پارکنگ',
  'branches.timing.others': 'تاخیر اور دوسری حدیں',
  'branches.timing.others_help': 'منٹ۔ اعشاریہ چلتا ہے: 0.5 یعنی 30 سیکنڈ۔',
  'branches.timing.slip_threshold_ms': 'آرڈر اتنا پیچھے ہو تو خبردار کریں',
  'branches.timing.slip_escalate_ms': 'مزید اتنے بعد الارم دیں',
  'branches.timing.cascade_step_ms': 'دوبارہ منصوبے کا قدم',
  'branches.timing.min_gain_ms': 'دوبارہ منصوبے کے لیے کم از کم فائدہ',
  'branches.timing.table_lock_ttl_ms': 'ٹیبل روکنے کا وقت',
  'branches.timing.order_abandon_ms': 'ہاتھ نہ لگا آرڈر اتنے بعد ہٹائیں',
  'branches.timing.returns_boost': 'واپس آئی ڈش قطار میں آگے',
  'branches.timing.returns_on': 'چالو',
  'branches.timing.returns_off': 'بند',
  'branches.timing.part_times': 'گاہک کو ہر حصے کا تیار وقت دکھائیں',
  'branches.timing.part_times_on': 'گاہک ہر حصے کا تیار وقت دیکھے',
  'branches.timing.part_times_off': 'گاہک صرف آرڈر کا وقت دیکھے',
  'branches.timing.part_times_help': 'ٹیک اوے رسید پر بڑے آرڈر کے ہر حصے کا تیار وقت چھپے گا ("4 تیار ~2:20 PM · 1 تیار ~2:40 PM")۔',
  // ⚠️ 03b v1.0.13 / v1.0.14 §3.3, §8 (STAB-6, STAB-7): the batch round tag and the priority chip
  'kds.round.this': 'یہ باری',
  'kds.round.next': 'اگلی باری',
  'kds.round.n': 'باری {n}',
  'kds.priority': 'ترجیح · {n} منٹ دیر',
  'kds.priority_short': 'ترجیح',
  // ⚠️ 03b v1.0.26 KQ2-3: the early-Done confirm inside the Done button
  'kds.done_again': 'ابھی مکمل؟ دوبارہ دبائیں',
  'kds.not_started.title': 'ابھی شروع نہیں ہوا', // ⚠️ 03b v1.0.43 KQ25-7; Urdu to confirm
  'kds.not_started.body': 'اسے ابھی شروع اور مکمل لکھا جائے گا۔', // ⚠️ 03b v1.0.43 KQ25-7; Urdu to confirm
  'kds.not_started.ok': 'شروع کریں اور مکمل کریں', // ⚠️ 03b v1.0.43 KQ25-7; Urdu to confirm
  'kds.done_early_time': '{elapsed} / {cook}',
  // 03b v1.0.29 KQ14-1 (QA14-14): a refunded bill's unserved lines
  'kds.refunded': 'رقم واپس · نہ پکائیں',
  'kds.refunded_set_aside': 'رقم واپس · پیش نہ کریں · الگ رکھیں', // ⚠️ 03b v1.0.40 KQ23-5 (QA23-5)
  'kds.refunded_lines': '{lines}',
  'kds.refunded_ok': 'ٹھیک ہے',
  // ⚠️ 03b v1.0.28 KQ13-4 (QA13-4)
  'kds.not_saved': 'محفوظ نہیں ہوا · دوبارہ کوشش کریں',
  // ⚠️ 01a v2.7.5 §8.1 MD-6 (STAB-7)
  'branches.timing.max_delay_default_ms': 'زیادہ سے زیادہ تاخیر (عام)',
  'branches.timing.max_delay_help': 'اگر کسی آئٹم کا کھانا اتنے منٹ دیر سے ہو تو کچن اسے اگلا پکائے (ترجیح)۔ جن آئٹمز کی تاخیر خالی ہو وہ یہی لیں۔',
  'timing.max_delay_no_limit': 'کوئی حد نہیں (30 منٹ بعد ترجیح)',
  'item.timing.max_delay': 'زیادہ سے زیادہ تاخیر (منٹ)',
  'item.timing.max_delay_default': 'برانچ کی عام ({n} منٹ)',
  'item.timing.max_delay_default_unknown': 'برانچ کی عام',
  'item.timing.max_delay_help': 'اگر اس آئٹم کا کھانا اتنے منٹ دیر سے ہو تو کچن اسے اگلا پکائے (ترجیح)۔',
  'branches.timing.returns_help': 'واپس بھیجی گئی ڈش انتظار والے آرڈروں سے پہلے پکتی ہے۔',
  'item.timing': 'ٹائمنگ',
  'item.timing_help': 'کچن انجن اس ڈش کی منصوبہ بندی کیسے کرتا ہے۔ معیاری قدریں زیادہ تر ڈشوں کے لیے ٹھیک ہیں۔',
  'item.timing.weight_pct': 'وزن',
  'item.timing.weight_help': '10 سے 1000 فیصد۔ 100 عام ڈش ہے۔',
  'item.timing.max_early': 'اتنا پہلے تیار ہو سکتی ہے (منٹ)',
  'item.timing.max_carry': 'پاس پر اتنی دیر رک سکتی ہے (منٹ)',
  'item.timing.max_carry_help': 'خالی کا مطلب کوئی حد نہیں۔',
  'item.timing.max_late': 'اتنی دیر سے ہو سکتی ہے (منٹ)',
  'item.timing.max_late_help': 'خالی کا مطلب کوئی حد نہیں۔',
  'item.timing.adjust': 'ٹھیک کرنے کے لیے واپس آئے تو پکنے کا وقت (منٹ)',
  'item.timing.adjust_help': 'ڈش ٹھیک کرنے کے لیے واپس آئے تو کچن اسے دوبارہ کتنی دیر پکاتا ہے۔',
  'item.timing.need_pct': '10 سے 1000 فیصد لکھیں۔',
  'item.timing.need_minutes': '{min} سے {max} منٹ لکھیں۔',
  'goeswith.title': 'ساتھ جاتا ہے',
  'goeswith.help': 'کاؤنٹر پر ساتھ تجویز ہوتا ہے: پوری کیٹیگریاں یا الگ آئٹم چنیں۔',
  'goeswith.help_item': 'کسی ہدف پر "کبھی تجویز نہ کریں" لگائیں تو کیٹیگری کی تجویز میں یہ ڈش یہاں نہیں آئے گی۔',
  'goeswith.add': 'تجویز شامل کریں',
  'goeswith.pick': 'کیٹیگری یا آئٹم چنیں',
  'goeswith.category': 'کیٹیگری',
  'goeswith.item': 'آئٹم',
  'goeswith.loading': 'مینو پڑھا جا رہا ہے…',
  'goeswith.none': 'ابھی کوئی تجویز نہیں۔',
  'goeswith.never': 'کبھی تجویز نہ کریں',
  'goeswith.remove': '{name} ہٹائیں',
  'goeswith.field_error': 'یہ تجویز محفوظ نہیں ہو سکتی: اس میں نام لیا گیا کیٹیگری یا آئٹم بدل گیا ہے۔ اسے ہٹائیں یا دوسرا چنیں۔',
  'branches.hours': 'گھنٹے',
  // 01b task 53: TeamsUrdu, ResponsibilitiesUrdu
  'teams.intro': '{branch} میں کون کس کو رپورٹ کرتا ہے۔ لائن شخص کے صفحے پر بدلیں۔',
  'teams.count_team': 'ٹیم میں {n} لوگ',
  'teams.count': '{n} لوگ',
  'teams.foot': 'جن کا اس برانچ میں کوئی لیڈ نہیں وہ اوپر ہیں۔ رپورٹنگ لائن سے کوئی اضافی اجازت نہیں ملتی۔',
  'counting.title': 'اسٹاک کی گنتی',
  'counting.intro': 'یہ لوگ اپنے اسٹیشنوں کا اسٹاک صفحہ دیکھتے ہیں۔ ایک اسٹیشن کئی لوگ بانٹ سکتے ہیں۔',
  'counting.save': 'محفوظ کریں',
  'counting.change': 'بدلیں',
  'counting.everyone_with': 'تمام {role}',
  'counting.nobody': 'ابھی کوئی نہیں',
  'counting.nobody_counts': '{branch} میں {station} کوئی نہیں گنتا۔',
  'counting.explain': 'گنتی کرنے والے کے رول پر “اسٹاک گننا اور آئٹم بند کرنا” = “ان کے اسٹیشن” اور “ہب ایڈمن کھولنا” ہونا چاہیے تاکہ اسٹاک صفحہ کھلے۔',
  'perm.void-item': 'پکتا ہوا آئٹم آرڈر سے ہٹانا',
  'perm.move-item-to-stock': 'ہٹایا گیا آئٹم تیار اسٹاک میں ڈالنا',
  'perm.mark-item-returned': 'آئٹم واپس آیا لکھنا',
  'perm.apply-discount': 'ڈسکاؤنٹ دینا',
  'perm.apply-refund': 'رقم واپس کرنا',
  'perm.apply-comp': 'آئٹم مفت دینا',
  'perm.reopen-bill': 'بند بل دوبارہ کھولنا',
  'perm.edit-menu': 'مینیو بدلنا',
  'perm.view-reports': 'سیلز رپورٹیں دیکھنا',
  'perm.take-order-anywhere': 'کسی بھی میز پر آرڈر لینا',
  'perm.boost-order': 'کچن میں آرڈر جلدی کروانا',
  'perm.approve-void': 'آئٹم ہٹانے کی منظوری دینا',
  'perm.force-release-table-lock': 'کسی اور کی کھلی میز چھڑوانا',
  'perm.reprint-ticket': 'کچن ٹکٹ دوبارہ پرنٹ کرنا',
  'perm.view-audit-log': 'آڈٹ لاگ دیکھنا',
  'perm.manage-roles': 'رولز بدلنا',
  'perm.manage-staff': 'اسٹاف شامل کرنا، پن بدلنا، ان لاک کرنا',
  'perm.manage-devices': 'اسکرینیں جوڑنا اور ہٹانا',
  'perm.access-hub-admin': 'ہب ایڈمن کھولنا',
  'perm.manage-stock': 'اسٹاک گننا اور آئٹم بند کرنا',
  // 03b B-1 (01b v1.8), G-6 — Urdu draft — needs native review
  'perm.run-pass': 'پاس چلانا: آرڈر تیار بتانا اور حوالے کرنا',
  // 01c task 20: stock page per stock item (§8)
  'admin_stock.badge.unused': 'یہاں کسی ڈش میں استعمال نہیں',
  // Pulse 01a hand-off CHANGES §3 (stock page), 01c-B02 — Urdu draft — needs native review
  'admin_stock.more': 'مزید: مینیو کی حالت اور دن بند کریں',
  'admin_stock.menu_ok': 'مینیو تازہ ہے',
  'admin_stock.left_hint': '{n} بیچنے کو باقی، {m} آرڈرز پر',
  'admin_stock.left': 'باقی',
  'admin_stock.col.stock_item': 'اسٹاک آئٹم · ڈشیں',
  'admin_stock.bar_note': 'دیگ ایک بار گنیں۔ ہر ڈش دکھاتی ہے کہ ابھی کتنی فروخت باقی ہے۔',
  'admin_stock.changed_in_setup': 'سیٹ اپ میں ایک اسٹاک آئٹم بدل گیا۔ یہ صفحہ دوبارہ لوڈ کریں اور پھر سے گنیں۔',
  'admin_stock.nothing_saved': 'کچھ محفوظ نہیں ہوا۔',
  'admin_stock.reload': 'دوبارہ لوڈ کریں',
  // Pulse 01a hand-off CHANGES §3 — Urdu draft — needs native review
  'common.more_for': '{name} کے مزید اختیارات',
  'owner.nav.close': 'سائیڈ مینیو بند کریں',
  'owner.picker.menu_line': 'مینیو سب برانچوں کا ایک ہے۔',
  'owner.picker.id_note': 'برانچ سیٹنگ میں نام رکھنے کے بعد برانچوں کے نام دکھیں گے۔ تب تک ہر برانچ کی آئی ڈی کا آخری حصہ دکھتا ہے۔',
  // Pulse 01a hand-off CHANGES §3: floors and stations — Urdu draft — needs native review
  'owner.floors.more': 'فلور کے مزید اختیارات',
  'floors.menu_info': 'ترتیب {n} · {t} میزیں · {s} نشستیں',
  'floors.menu_archive': '{floor} آرکائیو کریں',
  'floors.archived_shown': 'آرکائیو دکھائے جا رہے ہیں',
  'floors.hide_archived': 'آرکائیو فلور چھپائیں',
  'stations.used_by_short': '{n} آئٹم استعمال کرتے ہیں',
  'stations.used_by_names': '{n} آئٹم استعمال کرتے ہیں: {names}',
  'stations.menu_archive': '{station} آرکائیو کریں',
  'owner.stations.more': 'اسٹیشن کے مزید اختیارات',
  'stations.hide_archived': 'آرکائیو اسٹیشن چھپائیں',
  'stations.menu_info': 'آرکائیو سے پہلے دیکھا جاتا ہے کہ کوئی آئٹم یہاں نہ پکتا ہو۔',
  // Pulse 01a hand-off CHANGES §3: menu and item form — Urdu draft — needs native review
  'owner.menu.search': 'آئٹم تلاش کریں',
  'owner.menu.more': 'مینیو کے مزید اختیارات',
  'menu.show_archived_items': 'آرکائیو آئٹم دکھائیں',
  'menu.hide_archived_items': 'آرکائیو آئٹم چھپائیں',
  'menu.archived_shown': 'آرکائیو دکھائے جا رہے ہیں',
  'menu.col_order': 'ترتیب',
  'menu.col_tax': 'ٹیکس ریٹ',
  'categories.menu_archive': '{category} آرکائیو کریں',
  'categories.menu_hours': 'اوقات {hours}',
  'tax.menu_archive': '{rate} آرکائیو کریں',
  'item.more': 'اس آئٹم کے مزید اختیارات',
  'item.menu_archive': '{item} آرکائیو کریں',
  'item.menu_info_title': 'آرکائیو',
  'menu.new_short': 'نیا',
  // Pulse 01c hand-off: choice groups (01c-D) — Urdu draft — needs native review
  'choice_groups.title': 'چوائس گروپ',
  'choice_groups.new': 'نیا چوائس گروپ',
  'choice_groups.search': 'چوائس گروپ تلاش کریں',
  'choice_groups.checking': 'برانچیں چیک ہو رہی ہیں…',
  'choice_groups.required': 'لازمی',
  'choice_groups.optional': 'اختیاری',
  'choice_groups.omitted': '{branch} میں نہیں ملتا: اس کا آئٹم وہاں نہیں بکتا',
  'choice_groups.nothing_at': '{branch} میں کچھ نہیں ملتا — لازمی',
  'choice_group.options': 'آپشن',
  'choice_group.add_option': 'آپشن شامل کریں',
  'choice_group.applies': 'کہاں لاگو ہے',
  'choice_group.offered_here': 'یہاں ملتا ہے',
  'choice_group.same_as_base': 'اصل قیمت',
  'choice_group.f1': '“{group}” کا کوئی آپشن یہاں نہیں ملتا، اس لیے {branch} میں اس کے آئٹم آرڈر نہیں ہو سکتے۔',
  'choice_group.f1_save': 'آپ پھر بھی محفوظ کر سکتے ہیں۔',
  'applies.use': 'استعمال',
  'applies.not_here': 'یہاں نہیں',
  'applies.done': 'ہو گیا',
  // Pulse 01c-C item form sections and nested sizes — Urdu draft — needs native review
  'item.size_title': 'سائز گروپ',
  'item.put_in_group': 'سائز گروپ میں ڈالیں',
  'item.size_remove': 'سائز گروپ سے نکالیں',
  'item.size_name': 'سائز کا نام',
  'item.weighed_title': 'پیش کرتے وقت تولا جاتا ہے',
  'item.draw_title': 'اسٹاک',
  'item.stock_item': 'اسٹاک آئٹم',
  'item.stock_none': 'کوئی نہیں — گنتی نہیں',
  'item.uses': 'فی فروخت استعمال',
  'item.open_stock': 'اسٹاک آئٹم کھولیں',
  'item.create_stock': 'اسی نام سے اسٹاک آئٹم بنائیں',
  'item.mini_title': 'نیا اسٹاک آئٹم',
  'item.create_link': 'بنائیں اور جوڑیں',
  'item.finish_linking': 'جوڑنا مکمل کریں',
  'menu.size_group_sub': 'سائز گروپ · {n} سائز · ایک ٹائل',
  'item.stock_needs_ready': '“Kept ready” آن ہونے تک گنتی نہیں ہوتی۔',
  'item.stock_body': 'پہلے سے پکا کھانا: اسٹاک سے کتنا وقت لگتا ہے، اور ختم ہونے پر کیا ہو۔',
  // Owner decision 2026-10-30: folded item-form row — Urdu draft — needs native review
  'item.fold_title': 'برانچیں اور کچن، تیار اسٹاک، اوقات',
  'item.fold_draw': '{stock} · فی فروخت {qty}',
  'item.fold_not_counted': 'گنتی نہیں',
  'item.fold_draw_same': '{stock} · جتنا بیچا گیا',
  'item.show_kept_ready': '“Kept ready” دکھائیں',
  // 01d (task 39): from the 01d Urdu frames (docs/design/handoff/01d/design/*Urdu*.dc.html) — Urdu draft —
  // needs native review. The rest are in docs/design/handoff/01d/urdu-todo.md.
  'alert.test_alert.card': 'ٹیسٹ الرٹ · از {requester}',
  'alert.test_alert.lock': 'ٹیسٹ الرٹ · از {requester}',
  'alert.no_approver.lock': 'کوئی منظور نہیں کر سکتا',
  // month names: نومبر is on the frames; the others are the standard Urdu names (needs native review)
  'alerts.months': 'جنوری,فروری,مارچ,اپریل,مئی,جون,جولائی,اگست,ستمبر,اکتوبر,نومبر,دسمبر',
  'alerts.family.urgent': 'فوری',
  'alerts.family.action': 'کام',
  'alerts.family.info': 'اطلاع',
  'alerts.family.silent': 'رسید',
  'alerts.minutes_late': '≈ {n} منٹ دیر', // 03a §3.8, AD-37 (3); draft, needs native review (01d urdu-todo)
  'alerts.result_by': 'از {name}', // ⚠️ 05 v1.0.47 QA-28 (F32): draft, docs/plans/05-urdu-todo.md
  'alerts.from': 'از {name}',
  'alerts.waiting': '{n} منٹ سے انتظار',
  'alerts.tag.reminder': 'یاد دہانی',
  'alerts.tag.escalated': 'آگے بھیجا',
  'alerts.tag.for': '{name} کے لیے',
  'alerts.tag.moved': '{name} کو منتقل',
  'alerts.tag.earlier': '{date} سے',
  'alerts.tag.read_only': 'صرف دیکھیں',
  'alerts.closed.approved': '{name} نے منظور کیا {time}',
  'alerts.closed.withdrawn': 'واپس لے لی',
  'alerts.closed.bill_closed': 'بند: بل بند ہو گیا',
  'alerts.closed.expired': 'ختم',
  'alerts.answer': 'جواب دیں',
  'alerts.open': 'کھولیں',
  // 01d v1.3 §3.13: drafts, listed for checking in docs/design/handoff/01d/urdu-todo.md
  'alerts.target_closed': 'یہ آئٹم اب کھلا نہیں ہے۔',
  'alerts.back': 'واپس',
  'alerts.opened.table': 'ٹیبل {name} کھولی گئی',
  'alerts.opened.order': 'آرڈر {name} کھولا گیا',
  'alerts.opened.line': 'آئٹم {name} کھولا گیا',
  'alerts.opened.late': 'تاخیر والا آرڈر {name} کھولا گیا',
  'alerts.opened.zone_item': 'اسٹاک {name} کھولا گیا',
  'alerts.opened.pass': 'پاس کارڈ {name} کھولا گیا',
  'alerts.opened.inbox': 'الرٹ {name} کھولا گیا',
  'alerts.nav.inbox': 'ان باکس',
  'alerts.nav.requests': 'درخواستیں',
  'alerts.nav.test': 'ٹیسٹ الرٹ',
  'alerts.today': 'آج',
  'alerts.today_business': 'کاروباری دن · {date}', // ⚠️ 05 v1.0.83 QA21-F2b
  'alerts.today_business_closed': 'کاروباری دن · {date} · بند', // ⚠️ 05 v1.0.86 QA23-4
  'requests.can_answer': 'آپ جواب دے سکتے ہیں',
  'requests.fyi': 'آپ کی اطلاع کے لیے',
  'answer.item': 'آئٹم',
  'answer.quantity': 'تعداد',
  'answer.amount': 'رقم',
  // ⚠️ 12 v1.6 #7 (owner 12-Q51): the cash-once permit card
  'answer.open_entries': 'کھلی شکایات',
  'answer.order_total': 'آرڈر کی کل رقم',
  'answer.reason': 'وجہ',
  'answer.approve': 'منظور',
  'answer.reject': 'رد کریں',
  'bind.active': 'الرٹ: {name} — رکیں گے {time}',
  'bind.paused': 'الرٹ رکے ہوئے ہیں',
  'bind.none': 'الرٹ: کوئی نہیں',
  // 03a D1, A-1–A-10: Points page and the station Timing group
  'archive.station_blocked_by_stock': '{n} اسٹاک آئٹم اس اسٹیشن پر گنے جاتے ہیں۔ پہلے انہیں دوسرے اسٹیشن پر لے جائیں۔',
  'archive.open_stock_items': 'اسٹاک آئٹم کھولیں',
  'stations.used_by_stock_short': '{n} اسٹاک آئٹم استعمال کرتے ہیں',
  'stations.used_by_stock_names': '{n} اسٹاک آئٹم استعمال کرتے ہیں: {names}',
  'goeswith.failed': 'مینو نہیں پڑھا جا سکا۔ یہ فارم بند کر کے دوبارہ کھولیں؛ ساتھ چلنے والی چیزیں جیسی تھیں ویسی رہیں گی۔',
  'archive.station_blocked_by_stations': '{n} دوسرے اسٹیشن اسے متبادل کے طور پر رکھتے ہیں۔ پہلے اسے ان کے متبادل سے ہٹائیں۔',
  'stations.used_by_stations_short': '{n} اسٹیشن استعمال کرتے ہیں',
  'stations.used_by_stations_names': '{n} اسٹیشن استعمال کرتے ہیں: {names}',
  'owner.stations.alternate_need_type': 'کم از کم ایک قسم کا آرڈر چنیں۔',
  'owner.nav.points': 'پوائنٹس',
  'owner.points.title': 'پوائنٹس',
  'owner.points.intro': 'پوائنٹ وہ جگہ ہے جہاں تیار کھانا حوالے کیا جاتا ہے: پاس، تندور کی کھڑکی، کاؤنٹر۔ ہر اسٹیشن اپنا کھانا ایک پوائنٹ پر بھیجتا ہے۔',
  'owner.points.empty': 'ابھی کوئی پوائنٹ نہیں',
  'owner.points.empty_body': 'پوائنٹ شامل کریں، پھر ہر کچن اسٹیشن پر اسے چنیں۔',
  'owner.points.add': 'پوائنٹ شامل کریں',
  'owner.points.new_title': 'پوائنٹ شامل کریں',
  'owner.points.new_body': 'جہاں تیار کھانا حوالے کیا جاتا ہے۔',
  'owner.points.save': 'پوائنٹ محفوظ کریں',
  'owner.points.name': 'پوائنٹ کا نام',
  'owner.points.sort': 'ترتیب (نمبر؛ چھوٹا پہلے آتا ہے)',
  'owner.points.position_n': 'ترتیب {n}',
  'owner.points.more': 'پوائنٹس کے مزید اختیارات',
  'owner.points.hide_archived': 'آرکائیو پوائنٹس چھپائیں',
  'owner.stations.timing': 'وقت',
  'owner.stations.timing_body': 'کچن اس اسٹیشن کی منصوبہ بندی کیسے کرتا ہے۔ عام طور پر ڈیفالٹ ٹھیک رہتے ہیں۔',
  'owner.stations.policy': 'آرڈر کی ترتیب',
  'owner.stations.policy.waada_guard': 'وعدے کا وقت محفوظ رکھیں (ڈیفالٹ)',
  'owner.stations.policy.edf': 'جس کا وعدہ پہلے، وہ پہلے',
  'owner.stations.policy.fifo': 'جو پہلے آیا، وہ پہلے',
  'owner.stations.freeze': 'شروع ہونے کے بعد بند رہتا ہے (منٹ)',
  'owner.stations.freeze_help': 'ڈیفالٹ 2۔ شروع ہونے کے اتنے قریب آرڈر نہیں ہلتے۔',
  'owner.stations.min_slack': 'اتنا فالتو وقت رکھیں (منٹ)',
  'owner.stations.min_slack_help': 'ڈیفالٹ 1۔',
  'owner.stations.padding': 'وعدے پر اضافی وقت (منٹ)',
  'owner.stations.padding_help': 'خالی = برانچ کی قدر۔',
  'owner.stations.padding_branch': 'برانچ کی قدر',
  'owner.stations.pressure_window': 'رش کی جانچ اتنا آگے دیکھتی ہے (منٹ)',
  'owner.stations.pressure_amber': 'زرد رش کی سطح (وقفے میں گنجائش کا %)',
  'owner.stations.pressure_help': 'زرد، سرخ سے کم ہونا چاہیے۔',
  'owner.stations.pressure_red': 'سرخ رش کی سطح (وقفے میں گنجائش کا %)',
  'owner.stations.pressure_alert': 'رش اتنی دیر رہے تو الرٹ (منٹ)',
  'owner.stations.lane_units': 'ہر لین کی گنجائش',
  'owner.stations.lane_help': 'خالی = برابر بانٹ۔ گنجائش سے زیادہ نہیں۔',
  'owner.stations.lane_auto': 'خودکار',
  'owner.stations.reserve_units': 'اس اسٹیشن کے اپنے آرڈر کی قسموں کے لیے محفوظ جگہیں',
  'owner.stations.reserve_help': 'دوسری قسم کے آرڈر انہیں استعمال نہیں کر سکتے۔ 0 سے گنجائش تک۔',
  'owner.stations.pause': 'روکا جا سکتا ہے',
  'owner.stations.pause_on': 'روکا جا سکتا ہے: آن',
  'owner.stations.pause_off': 'روکا جا سکتا ہے: آف',
  'owner.stations.pause_help': 'باورچی یہاں نیا کام روک سکتا ہے۔',
  // ⚠️ 01a v2.15 CS-2
  'owner.stations.counter': 'فوراً تیار: پکانا نہیں (مشروبات، میٹھا، تیار چیزیں)',
  'owner.stations.counter_help': 'صرف ان چیزوں کے لیے آن کریں جو آرڈر ہوتے ہی حوالے کی جاتی ہیں۔ کڑاہی یا تندور کا کاؤنٹر جہاں کھانا پکتا ہے کچن اسٹیشن ہے: اسے بند رہنے دیں۔',
  'owner.stations.counter_short': 'فوراً تیار: اسٹارٹ / ڈن نہیں',
  'owner.stations.field.is_counter': 'فوراً تیار',
  'owner.stations.alternates': 'دوسرے اسٹیشن جو اس کی جگہ پکا سکتے ہیں',
  'owner.stations.alternates_body': 'اس برانچ کے صرف وہ اسٹیشن جو ہر آرڈر الگ پکاتے ہیں۔ چنیں کون سے آرڈر وہ سنبھالیں اور کون سے ان کے اپنے ہیں۔',
  'owner.stations.alternate_add': 'اسٹیشن شامل کریں',
  'owner.stations.alternate_pick': 'اسٹیشن چنیں',
  'owner.stations.alternate_none': 'ہر آرڈر الگ پکانے والا کوئی اور اسٹیشن نہیں ہے۔',
  'owner.stations.alternate_serves': 'سنبھالتا ہے',
  'owner.stations.alternate_home': 'اپنے آرڈر',
  'owner.stations.alternate_remove': '{name} ہٹائیں',
  'owner.stations.remove': 'ہٹائیں',
  'owner.stations.order.dine_in': 'ڈائن اِن',
  'owner.stations.order.takeaway': 'ٹیک اوے',
  'owner.stations.order.delivery': 'ڈیلیوری',
  'owner.stations.order.parking': 'پارکنگ',
  'owner.stations.carry_times': 'ہر پوائنٹ تک لے جانے کا وقت',
  'owner.stations.carry_body': 'یہاں سے پوائنٹ تک کھانا لے جانے کے منٹ۔ خالی = 0۔',
  'owner.stations.carry_to': '{point} تک (منٹ)',
  'owner.stations.field.point_id': 'پوائنٹ',
  'owner.stations.field.policy': 'آرڈر کی ترتیب',
  'owner.stations.field.freeze_ms': 'بند رہنے کا وقت',
  'owner.stations.field.min_slack_keep_ms': 'فالتو وقت',
  'owner.stations.field.promise_padding_ms': 'وعدے کا اضافی وقت',
  'owner.stations.field.pressure_window_ms': 'رش کی جانچ کا وقفہ',
  'owner.stations.field.pressure_amber_bp': 'زرد سطح',
  'owner.stations.field.pressure_red_bp': 'سرخ سطح',
  'owner.stations.field.pressure_alert_ms': 'رش الرٹ کا وقت',
  'owner.stations.field.pause_enabled': 'روکا جا سکتا ہے',
  'owner.stations.field.lane_units': 'لین کی گنجائش',
  'owner.stations.field.reserve_units': 'فوری آرڈر کا ذخیرہ',
  'owner.stations.field.alternates': 'دوسرے اسٹیشن',
  'owner.stations.field.carry_times': 'لے جانے کے اوقات',
  'errors.reference.not_slot': 'یہاں صرف ہر آرڈر الگ پکانے والے اسٹیشن استعمال ہو سکتے ہیں۔',
  'errors.reference.self': 'اسٹیشن اپنا ہی متبادل نہیں ہو سکتا۔',
  'archive.in_use_size_groups': '{n} سائز گروپ ابھی اسے استعمال کرتے ہیں۔ انہیں دوسری کیٹیگری میں لے جائیں یا پہلے آرکائیو کریں۔',
  'archive.in_use_deals': '{n} ڈیلز ابھی اسے استعمال کرتی ہیں۔ ان کی ترتیب بدلیں یا پہلے آرکائیو کریں۔',
  'archive.open_size_groups': 'سائز گروپ کھولیں',
  'archive.open_deals': 'ڈیلز کھولیں',
  'errors.VALIDATION_FAILED': 'خانے چیک کر کے دوبارہ کوشش کریں۔',
  'common.cancel': 'منسوخ کریں',
  'owner.common.show_archived': 'آرکائیو دکھائیں',
  'owner.common.archive': 'آرکائیو کریں',
  'owner.common.restore': 'بحال کریں',
  'archive.item_title': '{name} آرکائیو کریں؟',
  'archive.archive_name': '{name} آرکائیو کریں',
  'archive.blocked_title': '{name} ابھی آرکائیو نہیں ہو سکتا',
  'owner.stations.mode_two_tap_short': 'باورچی شروع اور مکمل دباتا ہے',
  'owner.stations.mode_single_tap_short': 'ایک بار مکمل دبانا',
  'owner.stations.mode_auto_done_short': 'وقت پورا ہونے پر مکمل',
  'owner.stations.cooks_batches': 'بیچ میں پکاتا ہے',
  'owner.stations.cooks_each': 'ہر آرڈر الگ پکاتا ہے',
  'owner.stations.at_a_time': 'ایک وقت میں {n}',
  'archive.station_blocked_body': '{n} آئٹم یہاں پکتے ہیں۔ پہلے انہیں دوسرے اسٹیشن پر لے جائیں یا {branch} میں “یہاں نہیں بکتا” لگائیں۔',
  'common.close': 'بند کریں',
  'owner.stations.save_station': 'اسٹیشن محفوظ کریں',
  'owner.stations.station_name': 'اسٹیشن کا نام',
  'owner.stations.location_label': 'کہاں ہے (اختیاری)',
  'owner.stations.type': 'کیسے پکاتا ہے',
  'owner.stations.type_locked': 'جب تک آئٹم یہ اسٹیشن استعمال کریں، یہ نہیں بدل سکتا۔',
  'owner.stations.capacity_batch': 'ایک وقت میں کتنے بیچ',
  'owner.stations.capacity': 'ایک وقت میں کتنے',
  'owner.stations.freshness_minutes': 'پکا ہوا بیچ اتنی دیر تازہ رہتا ہے (منٹ)',
  'owner.stations.completion_mode': 'باورچی مکمل کیسے کرتا ہے',
  'owner.stations.programs': 'بیچ کی ترکیبیں',
  'owner.stations.programs_body': 'پوری دیگ کے لیے ایک طے شدہ پکائی۔',
  'owner.stations.minutes_n': '{n} منٹ',
  'owner.stations.add_program': 'ترکیب شامل کریں',
  'archive.and_more': 'اور {n} مزید',
  'owner.stations.title': 'اسٹیشن',
  'owner.stations.add_station': 'اسٹیشن شامل کریں',
  'archive.station_body': 'اس برانچ کے باورچیوں کو یہ نظر نہیں آئے گا۔ آرکائیو دکھائیں سے اسے بحال کر سکتے ہیں۔',
  'archive.station_type_blocked': 'جب تک آئٹم {name} استعمال کریں، پکانے کا طریقہ نہیں بدل سکتا',
  'archive.open_items': 'یہ آئٹم کھولیں',
  'owner.stations.mode_two_tap': 'شروع + مکمل دبانا',
  'owner.stations.mode_single_tap': 'ایک بار مکمل دبانا',
  'owner.stations.mode_auto_done': 'خود، وقت پورا ہونے پر',
  'owner.stations.type_slot': 'ایک وقت میں ایک آرڈر',
  'owner.stations.type_batch': 'بیچ میں',
  'owner.stations.new_station_title': 'کچن اسٹیشن شامل کریں',
  'owner.stations.new_station_body': 'اسٹیشن وہ جگہ ہے جہاں کھانا پکتا ہے: تندور، کڑاہی کاؤنٹر، دیگ، فرائر۔',
  'owner.stations.freshness_help': 'اس کے بعد اس بیچ سے نہیں دیا جاتا۔ 0 = کوئی حد نہیں۔',
  'owner.stations.new_program_title': 'بیچ کی نئی ترکیب',
  'owner.stations.program_name': 'ترکیب کا نام',
  'owner.stations.new_program_for': '{name} کے لیے بیچ کی نئی ترکیب',
  'owner.stations.program_body': 'پوری دیگ کے لیے ایک طے شدہ پکائی۔ یہاں پکنے والے آئٹم ترکیب چنتے ہیں۔',
  'owner.stations.cook_minutes': 'پکنے کا وقت (منٹ)',
  'owner.stations.cook_help': 'زیادہ سے زیادہ 4 گھنٹے۔',
  'owner.stations.archive_program': 'یہ ترکیب آرکائیو کریں',
  'owner.stations.save_program': 'ترکیب محفوظ کریں',
  'owner.category.name': 'کیٹیگری کا نام',
  'owner.category.position': 'ترتیب',
  'owner.hours.label': 'دستیاب اوقات',
  'owner.category.new': 'نئی کیٹیگری',
  'owner.category.edit': 'کیٹیگری میں ترمیم',
  'owner.category.position_help': 'آرڈر کرتے وقت 1 پہلے دکھتا ہے۔',
  'owner.category.hours_note': '{name} کے ہر آئٹم پر یہی اوقات لگتے ہیں۔ آئٹم انہیں کم کر سکتا ہے، بڑھا نہیں سکتا۔',
  'owner.category.this': 'یہ کیٹیگری',
  'owner.common.cancel': 'منسوخ کریں',
  'owner.category.save': 'کیٹیگری محفوظ کریں',
  'owner.hours.invalid': 'وقت HH:MM میں لکھیں۔',
  'owner.hours.equal': 'شروع اور آخر کا وقت الگ ہونا چاہیے۔',
  'owner.hours.category_none': 'کیٹیگری کے اوقات بھی لگتے ہیں۔ {name} کے کوئی اوقات نہیں۔',
  'owner.hours.category_has': 'کیٹیگری کے اوقات بھی لگتے ہیں۔ {name}: {hours}۔',
  'owner.hours.all_day': 'سارا دن',
  'owner.hours.set_hours': 'صرف طے شدہ اوقات میں',
  'owner.hours.always': 'ہمیشہ دستیاب',
  'owner.hours.from': 'سے',
  'owner.hours.to': 'تک',
  'owner.hours.remove': 'ہٹائیں',
  'owner.hours.wraps': '{hours} آدھی رات کے بعد تک چلتا ہے',
  'owner.hours.add_n': 'اوقات شامل کریں ({n} مزید ہو سکتے ہیں)',
  'owner.hours.overlap': '{hours} آرڈر ہو سکتا ہے (آئٹم اور کیٹیگری کے مشترک اوقات)',
  'owner.item.unit_piece': 'نگ',
  'owner.item.unit_g': 'گرام (کلو میں دکھتا ہے)',
  'owner.item.unit_ml': 'ملی لیٹر (لیٹر میں دکھتا ہے)',
  'item.per_piece': 'فی نگ',
  'item.per_kg': 'فی کلو',
  'item.per_l': 'فی لیٹر',
  'menu.per.l': '/ لیٹر',
  'errors.CONFIG_NAME_TAKEN': 'یہ نام پہلے سے استعمال میں ہے۔ کوئی اور نام چنیں۔',
  'item.section.customers': 'گاہک کیا دیکھتے ہیں',
  'item.in_use_groups': 'چوائس گروپ: {n}',
  'item.in_use_deals': 'ڈیل: {n}',
  'item.need_name': 'نام لکھیں، زیادہ سے زیادہ 60 حروف۔',
  'item.section.price': 'قیمت',
  'item.need_price': 'قیمت روپے میں لکھیں، جیسے 1,200۔',
  'item.section.kitchen': 'کچن',
  'item.need_cook': 'پکنے کا وقت 1 منٹ سے 4 گھنٹے تک لکھیں۔',
  // ⚠️ 01a v2.20 ST-1 – ST-3 (QA28): drafts (01a/urdu-todo.md)
  'item.no_cook': 'پکنے کا وقت نہیں چاہیے: {why}۔',
  'item.no_cook.ready': 'یہ تیار آئٹم ہے',
  'item.no_cook.counter': 'ہر برانچ میں فوراً تیار',
  'item.no_cook.batch': 'بیچ کی ترکیب وقت طے کرتی ہے',
  'item.no_cook.mixed': 'فوراً تیار یا بیچ کی ترکیب سے',
  'item.sold_nowhere': 'ابھی فروخت پر نہیں: کسی برانچ میں اسٹیشن چنیں، پھر عملہ بیچ سکے گا۔',
  'item.sold_nowhere_short': 'کسی برانچ میں فروخت پر نہیں',
  'item.choose_station': 'اسٹیشن چنیں',
  'menu.needs_station': 'اسٹیشن چاہیے',
  'item.no_program': '{station} پر ابھی کوئی بیچ ترکیب نہیں',
  'item.new_program': 'نئی بیچ ترکیب',
  'item.need_program': '{station}: بیچ ترکیب چنیں، یا "نئی بیچ ترکیب" سے بنائیں۔',
  'item.need_prep': 'منٹ لکھیں یا خالی چھوڑ دیں۔',
  'item.section.stock': 'تیار اسٹاک',
  'item.stock_time_long': 'پکنے کے وقت ({n} منٹ) سے کم ہونا چاہیے۔',
  'errors.reference.program_required': 'بیچ کی ترکیب چنیں۔',
  'item.branches_title': 'برانچیں اور کچن',
  'item.section.hours': 'اوقات',
  'errors.reference.category_mismatch': 'اس آئٹم کو اس کے سائز گروپ والی کیٹیگری میں رکھیں۔',
  'item.need_size_name': 'سائز کا نام لکھیں، زیادہ سے زیادہ 30 حروف۔',
  'errors.reference.unit_mismatch': 'یہ اسٹاک کسی اور اکائی میں گنا جاتا ہے۔ یہ آئٹم نگ میں بیچیں یا دوسرا اسٹاک چنیں۔',
  'item.need_uses': 'لکھیں کہ ایک فروخت میں کتنا لگتا ہے، اسٹاک آئٹم کی اکائی میں۔',
  'item.changed.price': 'قیمت',
  'item.changed.cook': 'پکنے کا وقت',
  'item.changed.name': 'نام',
  'item.changed.other': 'دوسری تفصیلات',
  'item.changed.kitchen': 'کچن',
  'owner.item.new': 'نیا آئٹم',
  'item.in_use_change': '{name} ابھی نہیں بدل سکتا',
  'owner.item.no_tax': 'کوئی ٹیکس نہیں',
  'owner.item.edit': 'آئٹم میں ترمیم',
  'item.add': 'آئٹم شامل کریں',
  'item.save': 'آئٹم محفوظ کریں',
  'item.fix_n': 'محفوظ کرنے سے پہلے {n} چیزیں ٹھیک کریں',
  'item.partial': 'آئٹم محفوظ ہو گیا۔ ایک برانچ نہیں ہوئی۔',
  'item.partial_body': '{branch}: {reason} کوئی اور اسٹیشن یا “یہاں نہیں بکتا” چنیں، پھر دوبارہ محفوظ کریں۔',
  'item.save_branch_again': '{branch} دوبارہ محفوظ کریں',
  'item.need_category': 'پہلے کیٹیگری شامل کریں۔',
  'item.quick_group': 'سائز گروپ: {name}',
  'owner.item.price': 'قیمت',
  'owner.menu.rupees': 'روپے',
  'item.price_was': 'پہلے {old} روپے تھی۔ کھلے آرڈروں پر پرانی قیمت رہتی ہے۔',
  'owner.item.tax_class': 'ٹیکس',
  'item.cook_n': '{n} منٹ پکتا ہے',
  'item.reach_branches': 'ہر برانچ کو نئی قیمت ایک منٹ میں مل جاتی ہے۔',
  'item.save_price': 'قیمت محفوظ کریں',
  'item.size_pick': 'سائز گروپ چنیں',
  'item.size_name_placeholder': 'مثلاً ہاف',
  'item.size_name_help': 'ٹائل پر دکھتا ہے، جیسے ہاف · فل۔',
  'item.size_section_plain': 'کیا یہ کسی ڈش کا ایک سائز ہے، جیسے ہاف یا فل؟',
  'item.weighed_help': 'آرڈر لینے والا آرڈر کرتے وقت یا کاؤنٹر پر وزن لکھتا ہے۔',
  'owner.common.archived': 'آرکائیو',
  'item.stock_line_none': '{branch}: گنتی نہیں',
  'item.stock_line_alert': '{branch}: {station}، {n} سے کم پر الرٹ',
  'item.stock_not_used': 'استعمال نہیں: دیتے وقت تولے جانے والے آئٹم اسٹاک استعمال نہیں کرتے۔',
  'item.stock_help': 'اختیاری۔ وہ دیگ یا پیک جوڑیں جس سے یہ ڈش دی جاتی ہے۔',
  'item.stock_linked': 'وہ دیگ یا پیک جس سے یہ ڈش دی جاتی ہے۔',
  'item.stock_linked_shared': 'وہ دیگ یا پیک جس سے یہ ڈش دی جاتی ہے۔ اس ڈش کے دوسرے سائز کے ساتھ مشترک۔',
  'item.uses_help': 'اسٹاک آئٹم کی اکائی میں۔',
  'item.uses_a_sale': 'ایک فروخت میں {qty}۔',
  'item.uses_same': 'جس اکائی میں بکتا ہے اسی میں گنا جاتا ہے: ہر فروخت میں جتنا بکا اتنا لگتا ہے۔',
  'item.stock_head': '{name} · {unit} میں گنتی · {keeps}',
  'item.keeps': 'رات بھر رہتا ہے',
  'item.no_keep': 'رات بھر نہیں رہتا',
  'item.more_n': '+{n} مزید',
  'item.create_stock_note': 'پہلے سے پکا کر رکھے کھانے کے لیے۔',
  'item.mini_uses_placeholder': 'مثلاً 0.5',
  'item.mini_uses_help': 'ایک {size} میں دیگ کا کتنا حصہ لگتا ہے۔',
  'item.creating': 'اسٹاک آئٹم بن رہا ہے… ({total} میں سے {n})',
  'item.mini_save_first': 'پہلے آئٹم محفوظ کریں: “کیسے بکتا ہے” یا کسی برانچ کا اسٹیشن بدلا ہے۔',
  'item.mini_note': 'رات بھر رکھنا اور الرٹ بعد میں اسٹاک آئٹم پر لگائے جا سکتے ہیں۔',
  'item.partway': 'اسٹاک آئٹم بن گیا، مگر آئٹم ابھی جڑا نہیں۔',
  'item.partway_body': '“{name}” اسٹاک آئٹم میں ہے۔ اس ڈش کی گنتی کے لیے جوڑنا مکمل کریں۔',
  'item.archive_body': 'یہ آرڈر سے ہٹ جائے گا۔ پرانے آرڈروں میں رہے گا۔',
  'owner.item.name': 'آئٹم کا نام',
  'owner.item.description': 'مختصر تفصیل (اختیاری)',
  'owner.item.sale_unit': 'کیسے بکتا ہے',
  'item.branches_body': 'کہاں بکتا ہے، وہاں قیمت کیا ہے اور کون سا اسٹیشن پکاتا ہے۔ اصل قیمت ({price} روپے) کے لیے قیمت خالی چھوڑیں۔',
  'owner.branch': 'برانچ',
  'item.price_here': 'یہاں قیمت',
  'owner.item.station': 'اسٹیشن',
  'owner.item.program': 'بیچ کی ترکیب',
  'item.price_at': '{branch} میں قیمت',
  'owner.item.not_sold_here': 'یہاں نہیں بکتا',
  'item.price_same': 'وہی: {price}',
  'owner.item.stock_program': 'پہلے سے پکے بیچ کی ترکیب',
  'owner.item.no_stock_program': 'کوئی نہیں',
  'item.no_recipe_needed': 'ہر آرڈر الگ پکتا ہے · ترکیب کی ضرورت نہیں',
  'owner.item.cook_minutes': 'پکنے کا وقت (منٹ)',
  'owner.item.prep_minutes': 'پلیٹ لگانے کا اضافی وقت (منٹ)',
  'owner.item.serve_mode': 'کب دیں',
  'owner.item.serve_immediate': 'تیار ہوتے ہی',
  'owner.item.serve_sync': 'میز کے ساتھ',
  'item.kept_ready': 'تیار رکھا جاتا ہے',
  'owner.item.stock_time_minutes': 'اسٹاک سے دینے کا وقت (منٹ)',
  'owner.item.out_of_stock': 'پہلے سے پکا اسٹاک ختم ہو تو',
  'owner.item.cook_fresh': 'تازہ پکائیں',
  'owner.item.sold_out': 'ختم',
  'item.preview': 'عملے کو کیسا دکھے گا',
  'item.sum_tile': 'ایک ٹائل “{group}” · سائز {size}',
  'item.sum_own_tile': 'اپنی الگ ٹائل',
  'item.sum_weighed': 'آرڈر کرتے وقت وزن لکھا جاتا ہے',
  'item.sum_not_counted': 'ہب پر گنتی نہیں',
  'item.in_use_body': 'یہ ابھی یہاں پیش ہو رہا ہے۔ پہلے انہیں بدلیں یا آرکائیو کریں۔',
  'archive.item_body': 'ایک منٹ میں ہر برانچ کے آرڈر سے ہٹ جائے گا۔ پرانے آرڈر اور رپورٹیں اسے رکھتی ہیں۔ آرکائیو سے بحال کر سکتے ہیں۔',
  'owner.menu.new_tax_class': 'نئے ٹیکس ریٹ کا نام',
  'owner.menu.rate_percent': 'ریٹ',
  'owner.menu.add_tax_class': 'ٹیکس ریٹ شامل کریں',
  'tax.name': 'نام',
  'tax.rate': 'ریٹ',
  'tax.edit': 'ٹیکس ریٹ میں ترمیم',
  'tax.save': 'ٹیکس ریٹ محفوظ کریں',
  'tax.name_help': 'عملہ یہ بل پر دیکھتا ہے۔',
  'tax.rate_help': 'زیادہ سے زیادہ 2 اعشاریہ، جیسے 16 یا 7.5۔',
  'tax.applies_note': 'نیا ریٹ محفوظ کرنے کے بعد بند ہونے والے ہر بل پر لگے گا، ابھی کھلی میزوں سمیت۔',
  'tax.archive_title': 'یہ ٹیکس ریٹ آرکائیو کریں',
  'archive.in_use_body': '{n} آئٹم ابھی اسے استعمال کرتے ہیں۔ پہلے انہیں کسی اور پر لے جائیں یا آرکائیو کریں۔',
  'menu.item_gone': 'یہ آئٹم اب یہاں نہیں۔ شاید کسی اور ڈیوائس پر ہٹا دیا گیا ہے۔',
  'owner.menu.new_category': 'نئی کیٹیگری',
  'menu.new_tax': 'نیا ٹیکس ریٹ',
  'menu.group_n': 'گروپ: {name}',
  'menu.view': 'دیکھیں',
  'owner.menu.read_only': 'آپ مینیو دیکھ سکتے ہیں مگر بدل نہیں سکتے۔',
  'menu.read_only_body': 'مشترکہ مینیو صرف تمام برانچوں کا مالک بدل سکتا ہے۔',
  'menu.section': 'حصہ',
  'owner.menu.category_filter': 'کیٹیگری',
  'owner.menu.all_categories': 'تمام کیٹیگریاں',
  'menu.no_items': 'یہاں کوئی آئٹم نہیں',
  'menu.no_match': '“{q}” سے کوئی آئٹم نہیں ملا',
  'menu.no_match_body': 'ہجے چیک کریں یا آرکائیو میں دیکھیں۔',
  'menu.clear_search': 'تلاش صاف کریں',
  'menu.show_archived': 'آرکائیو دکھائیں',
  'menu.open_group': '{name} کھولیں',
  'owner.menu.load_more': 'مزید دکھائیں',
  'menu.cats_order_help': 'ترتیب بتاتی ہے کہ آرڈر اسکرین پر کیٹیگری کہاں دکھے۔ 1 پہلے دکھتا ہے۔',
  'menu.tax_default': 'نئے آئٹموں کے لیے معیاری',
  'archive.category_body': 'یہ ہر برانچ کی آرڈر اسکرین سے ہٹ جائے گی۔ آرکائیو سے بحال کر سکتے ہیں۔',
  'archive.tax_body': 'نئے آئٹم اسے نہیں چن سکیں گے۔ آرکائیو سے بحال کر سکتے ہیں۔',
  'menu.first.stations': 'ہر برانچ میں کھانا کہاں پکتا ہے: تندور، کڑاہی کاؤنٹر، دیگ۔',
  'menu.first.floors': 'وہ میزیں جو ویٹر چنتے ہیں، فلور بہ فلور۔',
  'menu.first.categories': 'آرڈر اسکرین کے گروپ، جیسے ناشتہ، کڑاہی، روٹیاں، مشروبات۔',
  'menu.first.add_categories': 'کیٹیگریاں شامل کریں',
  'menu.first.tax_title': 'ٹیکس ریٹ (اختیاری)',
  'menu.first.tax': 'ٹیکس نہیں لیتے تو چھوڑ دیں۔ معیاری “کوئی ٹیکس نہیں” ہے۔',
  'menu.first.add': 'شامل کریں',
  'menu.first.items': 'کم از کم ایک کیٹیگری چاہیے۔',
  'menu.first.add_items': 'آئٹم شامل کریں',
  'menu.first.title': 'خوش آمدید، آئیے آپ کا ریسٹورنٹ سیٹ کریں',
  'menu.first.body': 'پانچ مرحلے۔ آپ کسی پر بھی بعد میں واپس آ سکتے ہیں۔ ہر برانچ کو تبدیلیاں ایک منٹ میں مل جاتی ہیں۔',
  'branches.back_short': 'برانچیں',
  'branches.stale_range': '1 سے 48 گھنٹے لکھیں۔',
  'branches.gap_range': '0 سے 12 گھنٹے لکھیں۔',
  'branches.gap_not_less': 'پرانے دن کے گھنٹوں ({n}) سے کم ہونا چاہیے۔',
  'branches.settings_saved': 'سیٹنگ محفوظ ہو گئی۔ {name} کو تقریباً ایک منٹ میں مل جائے گی۔',
  'branches.ago_now': 'ابھی',
  'branches.ago_days': '{n} دن پہلے',
  'branches.renamed': 'نام بدل کر {name} ہو گیا۔',
  'branches.renamed_body': 'وہاں کی ہب اسکرینوں پر ابھی پرانا نام رہے گا۔',
  'branches.away': '{branch} کا ہب آخری بار {seen} چیک ہوا۔',
  'branches.away_body': 'آن لائن واپس آنے پر اسے تبدیلی مل جائے گی۔',
  'branches.never_synced': 'ابھی تازہ نہیں۔',
  'branches.name_required': 'نام لکھیں، زیادہ سے زیادہ 60 حروف۔',
  'branches.name_taken': 'ایک اور برانچ کا نام {name} ہے۔',
  'branches.rename_title': '{name} کا نام بدلیں',
  'branches.name': 'برانچ کا نام',
  'branches.name_help': 'زیادہ سے زیادہ 60 حروف۔ آپ کی دوسری برانچوں سے الگ۔',
  'branches.rename_note': 'برانچ کی ہب اسکرینوں پر ابھی پرانا نام دکھتا رہے گا۔',
  'owner.nav.floors_short': 'فلور',
  'owner.nav.stations_short': 'اسٹیشن',
  'owner.branch_title': 'آپ کون سی برانچ سیٹ کر رہے ہیں؟',
  'owner.branch_body': 'فلور، میزیں اور کچن اسٹیشن ایک برانچ کے ہوتے ہیں۔ آپ صفحے کے اوپر سے کبھی بھی بدل سکتے ہیں۔',
  'owner.open_menu': 'مینیو کھولیں',
  'owner.continue_with': '{branch} کے ساتھ جاری رکھیں',
  'common.and': 'اور',
  'discard.title': '{name} کی تبدیلیاں چھوڑ دیں؟',
  'discard.discard': 'تبدیلیاں چھوڑ دیں',
  'discard.keep': 'ترمیم جاری رکھیں',
  'discard.body': 'آپ نے {fields} بدلا ہے۔ یہ ابھی محفوظ نہیں۔',
  'errors.network': 'کلاؤڈ تک رسائی نہیں ہو رہی۔ انٹرنیٹ چیک کریں؛ جو لکھا ہے وہ محفوظ ہے۔',
  'errors.PERMISSION_DENIED': 'اسے صرف تمام برانچوں کا مالک بدل سکتا ہے۔',
  'errors.reference.unit_mismatch_stock': 'کچھ ڈشیں یہ اسٹاک پرانی اکائی میں استعمال کرتی ہیں۔ پہلے وہ ڈشیں بدلیں۔',
  'errors.CONFIG_REFERENCE_INVALID': 'جس چیز کا حوالہ ہے وہ آرکائیو ہے یا موجود نہیں۔ کوئی اور چنیں۔',
  'errors.NOT_FOUND_stale': 'کسی نے اسے ہٹا دیا ہے۔ صفحہ تازہ کر دیا گیا ہے۔',
  'common.cloud_down': 'ریسٹورنٹ کلاؤڈ تک رسائی نہیں — دوبارہ کوشش جاری ہے…',
  'common.cloud_down_body': 'آپ کی تبدیلیاں اس صفحے پر رہیں گی۔ انٹرنیٹ آنے پر محفوظ ہو سکے گا۔',
  'common.saved': 'محفوظ ہو گیا',
  'archive.archived': 'آرکائیو ہو گیا',
  'common.undo': 'واپس کریں',
  'errors.CONFIG_IN_USE': 'ابھی استعمال میں ہے۔ جو اسے استعمال کرتا ہے پہلے اسے آرکائیو کریں یا ہٹائیں۔',
  // ⚠️ Changed by 13 v1.0 §9 (Customers)
  'errors.CUSTOMER_NOT_FOUND': 'یہ کسٹمر نہیں ملا۔',
  'errors.CUSTOMER_ALREADY_EXISTS': 'یہ کسٹمر پہلے سے موجود ہے۔',
  'errors.CUSTOMER_PHONE_TAKEN': 'یہ نمبر کسی اور کسٹمر کا ہے۔',
  'errors.CUSTOMER_PHONE_LIMIT': 'ایک کسٹمر کے زیادہ سے زیادہ {limit} نمبر ہو سکتے ہیں۔',
  'errors.CUSTOMER_PHONE_NOT_FOUND': 'یہ نمبر اس کسٹمر کا نہیں۔',
  'errors.CUSTOMER_LAST_PHONE': 'کسٹمر کا کم از کم ایک نمبر ضروری ہے۔ پہلے دوسرا نمبر شامل کریں۔',
  'errors.CUSTOMER_ADDRESS_NOT_FOUND': 'یہ پتہ نہیں ملا۔',
  'errors.CUSTOMER_ADDRESS_EXISTS': 'یہ پتہ کسی اور کسٹمر کا ہے۔',
  'errors.CUSTOMER_ADDRESS_LIMIT': 'اس کسٹمر کے پہلے ہی {limit} پتے ہیں۔ ایک ہٹانے کے لیے مینیجر سے کہیں۔',
  'errors.CUSTOMER_ORDER_MISMATCH': 'یہ آرڈر اس کسٹمر کا نہیں۔',
  'errors.CUSTOMER_BLACKLIST_ENTRY_EXISTS': 'یہ بلیک لسٹ اندراج کسی اور کسٹمر پر ہے۔',
  'errors.CUSTOMER_ARCHIVED': 'یہ کسٹمر آرکائیو ہو چکا ہے، اسے بدلا نہیں جا سکتا۔',
  'errors.CUSTOMER_TAG_INVALID': 'یہ ٹیگ مالک کی فہرست میں نہیں۔',
  'errors.CUSTOMER_TAG_LIMIT': 'ایک کسٹمر کے زیادہ سے زیادہ {limit} ٹیگ ہو سکتے ہیں۔',
  // ⚠️ Changed by 12 v1.3 §9 (Delivery)
  'errors.DELIVERY_DISABLED': 'ڈیلیوری آرڈرز ابھی شروع نہیں ہوئے۔',
  'errors.DELIVERY_AREA_INVALID': 'یہ علاقہ ڈیلیوری فہرست میں نہیں۔ کوئی اور علاقہ چنیں۔',
  'errors.DELIVERY_PREPAID_ONLY': 'یہ کسٹمر بلیک لسٹ ہے۔ پہلے پیسے لیں، یا مینیجر سے پوچھیں۔',
  'errors.DELIVERY_PREPAID_UNAVAILABLE': 'یہاں پہلے ادائیگی ممکن نہیں۔ مینیجر سے پوچھیں۔',
  'errors.DELIVERY_CHARGE_TAX_CLASS_REQUIRED': 'ڈیلیوری چارج کے لیے ٹیکس کلاس چاہیے۔ مالک سے سیٹ کروائیں۔',
  'errors.DELIVERY_NOT_DISPATCHABLE': 'یہ آرڈر ابھی نہیں بھیجا جا سکتا۔',
  'errors.RIDER_INVALID': 'یہ رائیڈر ابھی ٹرپ نہیں لے سکتا۔ کوئی اور رائیڈر چنیں۔',
  'errors.DELIVERY_NOT_OUT': 'یہ آرڈر کسی رائیڈر کے پاس باہر نہیں۔',
  'errors.DELIVERY_STATE_CHANGED': 'یہ آرڈر کسی اور ڈیوائس پر بدل گیا۔ دوبارہ دیکھیں۔',
  'errors.DELIVERY_NOT_EDITABLE': 'یہ آرڈر اب بدلا نہیں جا سکتا۔',
  'errors.ORDER_NOT_DELIVERY': 'یہ ڈیلیوری آرڈر نہیں۔',
  'errors.DELIVERY_CHARGE_LOCKED': 'ڈیلیوری چارج اب بدلا نہیں جا سکتا۔',
  'errors.DELIVERY_AREA_PAUSED': 'اس علاقے کی ڈیلیوری ابھی بند ہے۔',
  'errors.DELIVERY_PAY_PLAN_INVALID': 'یہ آرڈر اب دروازے پر کیش میں نہیں بدل سکتا۔',
  'errors.RIDER_NOT_IN': 'پہلے اس رائیڈر کی حاضری لگائیں۔',
  'errors.RIDER_ON_TRIP': 'یہ رائیڈر ابھی ٹرپ پر ہے۔ پہلے اس کا حساب کریں۔',
  // ⚠️ 05 v1.0.101 FB-1, FB-10
  'errors.FISCAL_NOT_AVAILABLE': 'یہ برانچ بل ٹیکس اتھارٹی کو نہیں بھیجتی۔ فائنل بل استعمال کریں۔',
  'errors.FISCALIZE_LATER_INVALID': 'یہ بل ابھی نہیں بھیجا جا سکتا: اس میں تبدیلی ہوئی ہے یا یہ کریڈٹ نوٹ ہے۔',
  'errors.DELIVERY_ID_ALREADY_EXISTS': 'یہ کسی اور ڈیلیوری کے لیے پہلے ہی بھیجا جا چکا ہے۔ دوبارہ کوشش کریں۔',
  'errors.DELIVERY_BILL_FROZEN': 'رائیڈر کے باہر ہونے تک بل طے ہے۔',
  'errors.DELIVERY_PERMIT_PENDING': 'کیش آن ڈیلیوری کی اجازت کے لیے مینیجر کا انتظار ہے۔',
  'errors.DELIVERY_PERMIT_INVALID': 'یہ اجازت استعمال نہیں ہو سکتی۔ مینیجر سے دوبارہ پوچھیں۔',
  'errors.DELIVERY_NOT_SETTLEABLE': 'اس آرڈر کا حساب ابھی نہیں ہو سکتا۔',
  'errors.TRIP_FLOAT_NOT_OPEN': 'اس ٹرپ کا کھلا ہوا پیسہ پہلے ہی حساب ہو چکا۔',
  'errors.FLOAT_NEEDS_DRAWER_SHIFT': 'کھلا پیسہ دینے کے لیے دراز شفٹ کھولیں۔',
  'errors.DELIVERY_SETTLE_PENDING': 'کم رقم کی منظوری کے لیے مینیجر کا انتظار ہے۔',
  'errors.RIDER_SHORT_APPROVAL_STALE': 'منظوری کے بعد رقم بدل گئی۔ دوبارہ پوچھیں۔',
  'errors.RIDER_RECEIVABLE_EXCEEDED': 'یہ رائیڈر کے ذمے رقم سے زیادہ ہے۔',
  'errors.RIDER_RECEIVABLE_CLOSED': 'یہ رقم پہلے ہی حساب ہو چکی۔',
  'errors.TRIP_ALREADY_EXISTS': 'یہ ٹرپ پہلے سے موجود ہے۔',
  // ⚠️ 12 v1.5 §9 (step-8 review F-m10): #9 RepayRiderShort / S-4 refuse a non-cash mode
  'errors.PAYMENT_MODE_INVALID': 'یہ ادائیگی کا طریقہ یہاں نہیں چلتا — رائیڈر کی رقم صرف نقد میں لی جاتی ہے۔',
  'errors.SETTLEMENT_ALREADY_EXISTS': 'یہ حساب پہلے سے موجود ہے۔',
  'errors.PERMISSION_DENIED.contact_masked': 'آپ اس کسٹمر کا پورا رابطہ نہیں دیکھ سکتے۔ مینیجر سے کہیں۔',
  'common.loading': 'لوڈ ہو رہا ہے…',
  'common.slow': 'کام جاری ہے۔ اس میں چند سیکنڈ لگ سکتے ہیں۔',
  'quantity.l': 'لیٹر',
  'quantity.pcs': 'نگ',
  'quantity.invalid': 'نمبر چیک کریں: پورے نگ، یا کلو اور لیٹر 3 اعشاریہ تک۔',
  'owner.stations.field.name': 'نام',
  'owner.stations.field.location_label': 'جگہ',
  'owner.stations.field.station_type': 'پکانے کا طریقہ',
  'owner.stations.field.capacity': 'ایک وقت میں کتنے',
  'owner.stations.field.freshness_window_ms': 'تازگی کا وقت',
  'owner.stations.field.completion_mode': 'مکمل کرنے کا طریقہ',
  'size_group.draws': '{stock} سے {qty} لیتا ہے',
  'stock_items.at': '{branch}: {station}',
  'stock_item.name': 'نام',
  'errors.reference.archived': 'یہ آرکائیو ہو چکا ہے۔ کوئی اور چنیں۔',
  'errors.reference.not_found': 'یہ اب موجود نہیں۔ کوئی اور چنیں۔',
  'errors.reference.wrong_branch': 'یہ اسٹیشن کسی اور برانچ کا ہے۔',
  // 08a §9 (C-10): the item form's stock picker names it (01a timing pages need Urdu); draft, native read in 08a/urdu-todo.md
  'errors.reference.wrong_kind': 'یہاں صرف تیار اسٹاک استعمال ہو سکتا ہے۔ یہ خام مال یا پیکٹ ہے۔',
  'errors.reference.program_not_allowed': 'یہ اسٹیشن ہر آرڈر الگ پکاتا ہے؛ اسے ترکیب نہیں چاہیے۔',
  'errors.reference.program_wrong_station': 'یہ ترکیب کسی اور اسٹیشن کی ہے۔',
  'errors.reference.stock_time_exceeds_cook_time': 'پکنے کے وقت سے کم ہونا چاہیے۔',
  'errors.UNKNOWN': 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔',
  // ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22): a page on an old build
  'nv.banner': 'نیا ورژن — یہ آرڈر بھیجیں، پھر ری لوڈ کریں',
  'nv.reload': 'ری لوڈ کریں',
  'errors.CLIENT_RELOAD_REQUIRED': 'پہلے ری لوڈ کریں — ہب پر نیا ورژن ہے',
  'errors.CONFIG_STALE': 'آپ کے کھولنے کے بعد کسی نے اسے بدل دیا ہے',
  'errors.IDEMPOTENCY_KEY_MISMATCH': 'یہ فارم پہلے دوسری قدروں سے محفوظ ہو چکا ہے۔ فہرست تازہ کر دی گئی ہے؛ مزید شامل کرنے سے پہلے اسے دیکھ لیں۔',
  'form.range.max_minutes': '{max} منٹ یا اس سے کم لکھیں۔',
  'form.range.min_minutes': '{min} منٹ یا اس سے زیادہ لکھیں۔',
  'form.range.max_percent': '{max} فیصد یا اس سے کم لکھیں۔',
  'form.range.min_percent': '{min} فیصد یا اس سے زیادہ لکھیں۔',
  'form.range.max': '{max} یا اس سے کم لکھیں۔',
  'form.range.min': '{min} یا اس سے زیادہ لکھیں۔',
  'form.length_max': 'زیادہ سے زیادہ {max} حروف لکھیں۔',
  'form.above_capacity': 'ایک وقت کی گنجائش سے زیادہ نہیں ہو سکتا۔',
  'form.amber_below_red': 'سرخ سطح سے کم ہونا چاہیے۔',
  // 01a v2.2 / v2.3 §8.1 (02a A-1, 02b A-1): zones, the ready-item checkbox, the ordering settings (02p task 6)
  'zones.title': 'زون',
  'zones.add': 'زون شامل کریں',
  'zones.add_to': '{floor} میں زون شامل کریں',
  'zones.edit': 'زون {name} میں تبدیلی',
  'zones.zone': 'زون',
  'zones.none': 'کوئی زون نہیں',
  'zones.name': 'زون کا نام',
  'zones.save': 'زون محفوظ کریں',
  'zones.remove': 'ہٹائیں',
  'branches.timing.ordering': 'آرڈر اور زون',
  'branches.timing.ordering_help': 'منٹ۔ اعشاریہ چلتا ہے: 0.5 یعنی 30 سیکنڈ۔',
  'branches.timing.queue_auto_send_max_ms': 'انتظار میں آرڈر زیادہ سے زیادہ اتنے بعد کچن بھیجیں',
  'branches.timing.zone_undo_ms': 'زون اسٹاک میں واپسی کا وقت',
  'branches.timing.slow_item_threshold_ms': 'آئٹم اتنے بعد سست شمار کریں',
  // 01a v2.4.2 (03b v1.0.2 §4.5 B-2): draft, needs native review.
  'branches.timing.kds': 'کچن اسکرین اور پاس',
  'branches.timing.kds_help': 'پہلے دو پورے سیکنڈ میں؛ پیش شدہ وقت منٹ میں۔',
  'branches.timing.ready_window_ms': 'تیار ڈش کے لیے اتنے بعد مزید لوگوں کو بلائیں',
  'branches.timing.kds_offline_ms': 'کچن اسکرین کو اتنے بعد بند سمجھیں',
  'branches.timing.dish_late_pct': 'پکتی ڈش پاس پر لیٹ (پکنے کے وقت کا %)', // ⚠️ 03b v1.0.46 KR3-18, 01a A-4
  'branches.timing.pass_vibrate': 'کچھ لیٹ ہو تو پاس پر تھرتھراہٹ', // ⚠️ 03b v1.0.46 KR3-20
  'branches.timing.pass_sound': 'کچھ لیٹ ہو تو پاس پر آواز', // ⚠️ 03b v1.0.46 KR3-20
  'branches.timing.served_estimate_ms': 'حوالے کیا گیا کھانا اتنے بعد پیش شدہ شمار کریں',
  'branches.timing.served_estimate_switch': 'حوالے کیا گیا کھانا خود پیش شدہ شمار کریں',
  'branches.timing.served_estimate_help': 'بند: کھانا تب ہی پیش شدہ شمار ہو گا جب کوئی Served دبائے۔',
  'branches.chips': 'کامپ کی وجوہات',
  'branches.chips_help': 'لائن کامپ کرتے وقت یہ وجوہات دکھائی جاتی ہیں۔ 1 سے 10 وجوہات، ہر ایک الگ۔',
  'branches.chips.duplicate': 'دو وجوہات ایک جیسی ہیں۔ ہر وجہ الگ ہونی چاہیے، چاہے بڑے چھوٹے حروف کا فرق ہو۔',
  'branches.chips.add': 'وجہ شامل کریں',
  'branches.chips.label_n': 'وجہ {n}',
  'branches.chips.remove_n': '{name} ہٹائیں',
  'branches.chips.range': '1 سے {n} وجوہات دیں، ہر ایک 1 سے {max} حروف کی۔',
  // ⚠️ 08c v1.1 (01a row A-1; 08 Part C §8 items 1, 3, §6.8): the chip Kind and the Meal people page. Urdu: draft, native read in docs/design/handoff/08c/urdu-todo.md
  'branches.chips.kind_n': 'وجہ {n} کی قسم',
  'branches.chips.kind.guest_comp': 'مہمان (مفت)',
  'branches.chips.kind.remake_quality': 'دوبارہ بنانا / کوالٹی',
  'branches.chips.kind.staff_meal': 'اسٹاف کا کھانا',
  'branches.chips.kind.owner_meal': 'مالک کا کھانا',
  'branches.chips.kind.other': 'دیگر',
  // 08d (08 Part D §8.4, S16; 01a row A-1): the daily sheet's variance limits. Urdu: draft, native read in docs/design/handoff/08d/urdu-todo.md
  'branches.variance': 'روزانہ اسٹاک شیٹ',
  'branches.variance_help': 'روزانہ شیٹ پر کوئی چیز کم یا زیادہ تب ہی لکھی جاتی ہے جب اس کا فرق دونوں حدوں سے اوپر ہو۔',
  'branches.variance.pct': 'فرق اس سے زیادہ',
  'branches.variance.pct_range': '0.01 سے 100 % لکھیں۔',
  'branches.variance.value': 'اور قیمت اس سے زیادہ',
  'branches.variance.value_range': 'Rs 0 سے Rs 1,000,000 لکھیں۔',
  // ⚠️ 08 v1.4.7 §8.6 (08e S-4)
  'branches.count_close': 'دن بند کرتے وقت گنتی',
  'branches.count_close_help': 'دن ہر حال میں بند ہو سکتا ہے۔',
  'branches.count_close.warn': 'یاد دلائیں',
  'branches.count_close.off': 'بند',
  'branches.count_close.warn_help': 'دن بند کرنے کی اسکرین بتاتی ہے کہ کتنی چیزیں نہیں گنی گئیں۔',
  'branches.count_close.off_help': 'کوئی یاد دہانی نہیں۔',
  'owner.nav.meal_people': 'کھانے والے لوگ',
  // ⚠️ 12 v1.4 §11 task 2b: Restaurant → Delivery
  'owner.nav.delivery': 'ڈیلیوری',
  'delivery.title': 'ڈیلیوری',
  'delivery.intro': 'اس برانچ کی ڈیلیوری: اسے آن کریں، بل پر چارج کا نام رکھیں، وہ علاقے لکھیں جہاں آپ ڈیلیوری کرتے ہیں اور طے کریں کہ ہر آرڈر ڈیلیوری کے کتنے پیسے دے گا۔',
  'delivery.save': 'محفوظ کریں',
  'delivery.remove': 'ہٹائیں',
  'delivery.none': 'کوئی نہیں',
  'delivery.err.check_field': 'سرخ نشان والا خانہ چیک کریں۔',
  'delivery.settings.title': 'سیٹنگ',
  'delivery.settings.help': 'ڈیلیوری آن ہو تو ہی اسٹاف ڈیلیوری آرڈر لے سکتا ہے۔',
  'delivery.settings.enabled': 'ڈیلیوری آن',
  'delivery.settings.default_charge': 'عام چارج (روپے)',
  'delivery.settings.default_charge_help': 'جب نیچے کوئی رول آرڈر پر فٹ نہ ہو تو یہ چارج لگتا ہے۔ 0 = مفت۔',
  'delivery.settings.float_max': 'رائیڈر زیادہ سے زیادہ کتنا کھلا لے جائے (روپے)',
  'delivery.settings.float_max_help': 'ایک ٹرپ کے لیے رائیڈر کو دیا گیا کھلا اس سے زیادہ نہیں ہو سکتا۔',
  'delivery.item.title': 'بل پر چارج',
  'delivery.item.help': 'بل اور رسید پر ڈیلیوری چارج کا نام، اور اس کی ٹیکس کلاس۔ ہر برانچ کے لیے ایک۔ اسے محفوظ کیے بغیر ڈیلیوری آن نہیں ہو سکتی۔',
  'delivery.item.default_name': 'ڈیلیوری چارج',
  'delivery.item.name': 'بل پر نام',
  'delivery.item.tax_class': 'ٹیکس کلاس',
  'delivery.item.tax_class_pick': 'ٹیکس کلاس چنیں',
  'delivery.areas.title': 'علاقے',
  'delivery.areas.help': 'وہ جگہیں جہاں آپ ڈیلیوری کرتے ہیں۔ سفر کا وقت تیاری کے وقت میں جمع ہو کر گاہک کو ڈیلیوری کا وقت دیتا ہے۔',
  'delivery.areas.empty': 'ابھی کوئی علاقہ نہیں۔',
  'delivery.areas.name': 'علاقے کا نام',
  'delivery.areas.minutes': 'سفر (منٹ)',
  'delivery.areas.min_order': 'کم از کم آرڈر (روپے)',
  'delivery.areas.active': 'ڈیلیوری جاری',
  'delivery.areas.active_n': '{name} میں ڈیلیوری',
  'delivery.areas.add': 'علاقہ شامل کریں',
  // ⚠️ 12 v1.5 DR-4 (QA 2026-12-20): area nicknames on the owner Delivery page
  'delivery.areas.aliases': 'دوسرے نام',
  'delivery.areas.aliases_help': 'وہ نام جو کال کرنے والے لیتے ہیں، جیسے کوئی نشانی۔ آرڈر اسکرین ان سے علاقہ ڈھونڈتی ہے۔ زیادہ سے زیادہ 5۔',
  'delivery.areas.alias_placeholder': 'مثلاً کلاک ٹاور',
  'delivery.areas.alias_for_n': '{name} کا دوسرا نام',
  'delivery.areas.alias_add': 'دوسرا نام شامل کریں',
  'delivery.areas.alias_remove_n': 'دوسرا نام {alias} ہٹائیں',
  'delivery.areas.alias_repeat': 'اس علاقے کا یہ نام پہلے سے ہے۔',
  'delivery.areas.alias_long': 'دوسرا نام زیادہ سے زیادہ 40 حروف کا ہو سکتا ہے۔',
  'delivery.areas.alias_full': 'زیادہ سے زیادہ 5 نام۔ نیا ڈالنے کے لیے ایک ہٹائیں۔',
  'delivery.rules.title': 'ڈیلیوری چارج کے رول',
  'delivery.rules.help': 'رول اوپر سے چیک ہوتے ہیں۔ جو پہلا رول آرڈر پر فٹ آئے وہی چارج لگتا ہے؛ کوئی فٹ نہ ہو تو عام چارج۔ آرڈر کی رقم = کھانا، ڈسکاؤنٹ، سروس چارج اور ٹیکس سے پہلے۔ مثال: لیک سٹی، 2,000 روپے سے → 0 (مفت)؛ لیک سٹی → 100؛ کوئی بھی علاقہ → 200۔',
  'delivery.rules.save_areas_first': 'نیا علاقہ رول میں لگانے کے لیے پہلے علاقے محفوظ کریں۔',
  'delivery.rules.empty': 'کوئی رول نہیں: ہر آرڈر پر عام چارج لگے گا۔',
  'delivery.rules.n': 'رول {n}',
  'delivery.rules.area': 'علاقہ',
  'delivery.rules.any_area': 'کوئی بھی علاقہ',
  'delivery.rules.min': 'آرڈر سے (روپے)',
  'delivery.rules.max': 'آرڈر سے کم (روپے)',
  'delivery.rules.charge': 'چارج (روپے)',
  'delivery.rules.up': 'اوپر کریں',
  'delivery.rules.down': 'نیچے کریں',
  'delivery.rules.add': 'رول شامل کریں',
  'delivery.try.title': 'آزمائیں',
  'delivery.try.amount': 'آرڈر کی رقم (روپے)',
  'delivery.try.free': 'مفت ڈیلیوری',
  'delivery.try.charge': 'ڈیلیوری چارج {amount} روپے',
  'meal_people.title': 'کھانے والے لوگ',
  'meal_people.intro': 'وہ لوگ جو مالک کا کھانا کھاتے ہیں۔ جب کوئی لائن مالک کے کھانے کے طور پر کامپ ہو، اسٹاف اس فہرست سے چنتا ہے کہ کس نے کھایا۔',
  'meal_people.privacy': 'فون نمبر آپ کے اکاؤنٹ میں رہتے ہیں؛ یہ ریسٹورنٹ کے آلات پر نہیں بھیجے جاتے',
  'meal_people.add': 'شخص شامل کریں',
  'meal_people.new_title': 'نیا کھانے والا شخص',
  'meal_people.edit_title': '{name} میں تبدیلی',
  'meal_people.save': 'محفوظ کریں',
  'meal_people.name': 'نام',
  'meal_people.phone': 'فون',
  'meal_people.phone_help': 'خالی جگہ اور ڈیش ٹھیک ہیں؛ شروع میں + لگا سکتے ہیں۔',
  'meal_people.name_invalid': '1 سے 60 حروف کا نام دیں۔',
  'meal_people.phone_invalid': '7 سے 19 ہندسوں کا فون نمبر دیں، شروع میں + لگا سکتے ہیں۔',
  'meal_people.empty': 'ابھی کوئی کھانے والا شخص نہیں',
  'meal_people.empty_body': 'وہ لوگ شامل کریں جو مالک کا کھانا کھاتے ہیں، جیسے گھر والے۔',
  'meal_people.archive_body': 'اسٹاف کو یہ شخص "کس نے کھایا؟" میں نظر نہیں آئے گا۔ پرانی رپورٹوں میں نام رہے گا۔',
  'meal_people.dirty': 'کھانے والا شخص',
  'item.ready_item': 'تیار آئٹم (پکایا نہیں جاتا)',
  'item.in_use_zones': 'زون: {n}',
  'item.ready_item_help': 'پانی، بوتل یا پیک شدہ آئٹم۔ اس سے میز کبھی سبز نہیں ہوتی۔',
  'archive.in_use_zones': '{n} زون اس آئٹم کو اپنی فہرست میں رکھتے ہیں۔ پہلے اسے ان کی فہرست سے نکالیں۔',
  'archive.station_blocked_by_zones': '{n} زون اس اسٹیشن پر آئٹم بناتے ہیں۔ پہلے ان کا اسٹیشن بدلیں۔',
  'archive.open_floors': 'فلور کھولیں',
  'stations.used_by_zones_short': '{n} زون استعمال کرتے ہیں',
  'stations.used_by_zones_names': '{n} زون استعمال کرتے ہیں: {names}',
  'errors.reference.wrong_floor': 'یہ زون کسی اور فلور کا ہے۔',
  'errors.reference.not_piece': 'زون میں صرف نگ کے حساب سے بکنے والے آئٹم رکھے جا سکتے ہیں۔',
  'errors.reference.requires_weighing': 'تولا جانے والا آئٹم زون میں نہیں رکھا جا سکتا۔',
  // ---- 02a client (W0.3): frames TableMapUrdu, TilesUrdu, TableSheetUrdu; the rest in 02a/urdu-todo.md ----
  'tables.zone.mine': 'آپ کا زون',
  'tables.zone.other': '{name} کا زون',
  'tables.zone.count': '{n} میزیں',
  'tables.filter.all': 'سب میزیں',
  'tables.filter.mine': 'میری',
  'tables.needs_you': 'آپ کی توجہ',
  'tables.state.free': 'خالی',
  'tables.state.seated': 'بیٹھے ہیں',
  'tables.state.ordered': 'آرڈر ہو گیا',
  'tables.state.eating': 'کھانا میز پر',
  'tables.state.bill': 'بل',
  'tables.state.clean': 'صفائی',
  'tables.lock.you': 'آپ',
  'tables.lock.name': '{name}',
  'tables.flag.waiting_to_send': 'بھیجنا باقی',
  'tables.flag.call_sent': 'بلایا · {n} منٹ',
  'tables.flag.archived': 'آرکائیو',
  'sheet.your_table': 'آپ کی میز',
  'sheet.take_order': 'آرڈر لیں',
  'sheet.add_items_round': 'آئٹم شامل · راؤنڈ {n}',
  // owner 2026-12-05 (GAPS DN-G32): the owner's Urdu
  'sheet.open_for': 'کھلا · {n} منٹ',
  'sheet.since': '{time} سے',
  'sheet.act.bill': 'بل مانگیں',
  'sheet.act.call': 'ویٹر بلائیں',
  'sheet.act.hand': 'حوالے کریں',
  'sheet.act.more': 'مزید',
  'busy.title': '{name} آرڈر لے رہے ہیں',
  // not on a frame (needs native review, 02a/urdu-todo.md): the lock / alert keys (01d labels test) and the Q-18 reasons
  'lock.released_by': 'آپ کی میز {table} {name} نے چھوڑ دی',
  'lock.released_ttl': 'آپ کی میز {table} · ⁨{n}⁩ منٹ کچھ نہ کرنے پر چھوٹ گئی', // ⚠️ 05 v1.0.80 QA19-17: the count apart from the table ("T2 5" read "T25")
  'lock.holder_changed': 'اب یہ میز {name} کے پاس ہے',
  'lock.other_device': 'دوسرے آلے پر کھل گئی',
  'lock.keep_draft': 'ڈرافٹ رکھیں',
  'lock.holder_changed_can_send': 'آپ یہ آرڈر پھر بھی بھیج سکتے ہیں۔ میز {name} کی رہے گی۔',
  'alert.table_handover.card': 'میز حوالگی',
  'alert.table_handover.lock': '{table} · میز حوالگی · {requester}',
  'alert.call_waiter.card': 'بلاوا',
  'alert.call_waiter.lock': '{table} · ویٹر بلایا',
  'tables.reason.went_home': 'گھر چلے گئے',
  'tables.reason.tablet_dead': 'ٹیبلٹ بند',
  'tables.reason.left_table': 'میز چھوڑ دی',
  'tables.reason.shift_ended': 'شفٹ ختم',
  'tables.reason.rebalance': 'کام برابر کرنا',
  'tables.reason.ac': 'اے سی',
  'tables.reason.bigger_table': 'بڑی میز',
  'tables.reason.guest_asked': 'مہمان نے کہا',
  'tables.reason.other': 'دیگر',
  // ---- 02b client (W0.3): frames OrderUrdu, TableViewUrdu; the rest in 02b/urdu-todo.md ----
  'order.new': 'نیا آرڈر',
  'order.round': 'راؤنڈ {n}',
  'order.your_table': 'آپ کی میز',
  'order.guests': '{n} مہمان',
  'menu.search': 'مینو میں تلاش کریں',
  'menu.left': '{n} باقی',
  'menu.slow': '{n} منٹ',
  'menu.now': 'ابھی',
  'menu.about': 'تقریباً {n} منٹ',
  'menu.estimate_hint': 'اندازہ — وعدہ کا وقت کارٹ میں ہے',
  'menu.sold_out': 'ختم',
  'menu.not_counted': 'آج گنا نہیں',
  'menu.not_now': 'ابھی نہیں · {window}',
  'cart.title': 'آرڈر',
  'cart.title_new_bill': 'نیا بل', // ⚠️ 02b v1.0.62 DN-B86 (QA25T-18)
  'cart.from_counter': 'کاؤنٹر سے',
  'cart.food_together': 'کھانا ایک ساتھ',
  'cart.all_together': 'سب ایک ساتھ',
  'cart.now': 'ابھی',
  'cart.all_ready': 'سب تیار',
  'cart.part_ready': '{n} تیار ~{time}',
  'serve.label': 'پیش کریں',
  'serve.together': 'ایک ساتھ',
  'serve.as_ready': 'جیسے تیار ہو',
  'serve.mixed': 'ملا جلا',
  'serve.menu_default': 'مینو کے مطابق',
  'serve.badge_together': 'ایک ساتھ',
  'serve.badge_as_ready': 'جیسے تیار ہو',
  'cart.note': 'آرڈر نوٹ',
  'cart.hold': 'روکیں',
  'cart.send': 'کچن کو بھیجیں',
  'tv.orders': 'آرڈر',
  'tv.food_at': 'کھانا {time} پر', // owner 2026-12-05 (GAPS DN-G32)
  'tv.to_weigh': '+ {n} وزن باقی',
  'stage.later': 'بعد میں',
  'stage.held': 'رُکا ہوا',
  'stage.held_after': 'رُکا ہوا — کڑاہی کے بعد',
  'stage.sent': 'کچن کو گیا',
  'stage.not_printed': 'پرنٹ نہیں ہوا · {printer}',
  'billing.desk.kitchen_not_printed': 'پرنٹ نہیں ہوا · {printer} — واپس آنے پر چھپ جائے گا',
  'stage.cooking': 'پک رہا ہے',
  'stage.ready': 'تیار',
  'stage.weight_pending': 'وزن باقی',
  'stage.badge.weight_pending': 'وزن باقی',
  'orders.new_car': 'گاڑی کا نیا آرڈر',
  'orders.open': 'کھلے آرڈر',
  // not on a frame (needs native review, 02b/urdu-todo.md): the alert keys (01d labels test)
  'alert.comp.card': 'مفت',
  'alert.comp.lock': '{table} · مفت · {requester}',
  'alert.slip_warning.card': '{table} · دیر ہو رہی ہے',
  'alert.slip_warning.lock': '{table} · دیر ہو رہی ہے',
  // ⚠️ 03a v1.2.20 EF-2: a screen station's fired line nobody started 2 min after its fire (lock: never the item)
  'alert.line_not_started.card': '{table} · {item} · {station} · شروع نہیں ہوا',
  'alert.line_not_started.lock': '{table} · شروع نہیں ہوا',
  'alert.station_not_started.card': '{station}: {count} آئٹم شروع نہیں ہوئے · {minutes} منٹ',
  'alert.station_not_started.lock': 'آئٹم شروع نہیں ہوئے',
  'alert.line_cooking_long.card': '{table} · {item} · {station} · دیر سے پک رہا ہے',
  'alert.line_cooking_long.lock': '{table} · دیر سے پک رہا ہے',
  'alert.zone_stock_low.card': 'زون کا ایک آئٹم کم ہو رہا ہے',
  'alert.zone_stock_low.lock': 'زون کا ایک آئٹم کم ہو رہا ہے',
  'alert.zone_stock_out.card': 'زون کا ایک آئٹم ختم ہو گیا',
  'alert.zone_stock_out.lock': 'زون کا ایک آئٹم ختم ہو گیا',
  // ---- lane A (02a client) ----
  'signin.pin_needs_hub': 'سائن اِن کے لیے ہب چاہیے',
  'signin.locked_for': 'بہت زیادہ غلط PIN۔ {t} بعد دوبارہ کوشش کریں۔',
  'signin.device_locked_for': 'اس اسکرین پر بہت زیادہ غلط PIN۔ {t} بعد دوبارہ کوشش کریں۔',
  'pair.wipe_failed': 'اس سکرین کو ری سیٹ نہیں کیا جا سکا۔ مینیجر سے پوچھیں۔',
  'topbar.floor': 'فلور',
  'tabs.tables': 'میزیں',
  'tabs.orders': 'آرڈر',
  'tabs.me': 'میں',
  // ---- lane B (02a client) ----
  'tables.ny.bill': 'بل مانگا',
  'tables.ny.yours_ago': 'آپ کی · {n} منٹ پہلے',
  'tables.ny.ordering': '{name} آرڈر لے رہے ہیں',
  'tables.ny.ordering_sub': 'آپ کا زون · ان کی میز',
  'tables.ny.clean': 'صفائی',
  'tables.flag.late': '{n} منٹ دیر',
  'tables.tile.min': '· {n} منٹ',
  'tables.held': 'رکے ہوئے',
  // ---- lane C (02a client) ----
  // 22a: needs native review (not on an Urdu frame except the guests / seats line of TableSheetUrdu)
  'sheet.guests_seats': '{n} مہمان · {m} نشستیں',
  'sheet.seats': '{m} نشستیں',
  'sheet.ordering': '{name} آرڈر لے رہے ہیں',
  'sheet.take_order_busy': 'آرڈر لیں — {name} آرڈر لے رہے ہیں',
  'sheet.clean_title': 'بل ادا ہو گیا · صفائی کا انتظار',
  'sheet.split_first': 'پہلے الگ کریں — {table} جڑی ہوئی ہے',
  'sheet.join_sub': 'خالی میز یا دوسری پارٹی',
  'sheet.split_sub': 'پورے آرڈر منتقل کریں یا {table} خالی کریں',
  'sheet.split_sub_one': 'پورے آرڈر دوسری میز پر منتقل کریں',
  'busy.own_line': '{table} پر آپ کا آرڈر دوسری اسکرین پر کھلا ہے۔ یہاں کھولیں؟ وہ اسکرین اپنا ڈرافٹ رکھے گی۔',
  'release.required': 'ضروری',
  'release.note': 'نوٹ',
  'release.note_hint': 'اختیاری — 120 تک',
  'release.go': 'چھوڑیں',
  'takeover.title': '{table} کو {name} سے لیں؟',
  'takeover.line': 'یہ آپ کا زون ہے۔ {name} کا نہ بھیجا گیا آرڈر ان کی اسکرین پر رہے گا۔',
  'takeover.go': 'لے لیں',
  // 22b: needs native review
  'handover.has_one': '1 میز',
  'handover.gone': '{name} ابھی سائن ان نہیں ہیں۔ کسی اور کو چنیں۔',
  'forcemove.me_sub': '{name} · آپ',
  'move.optional': 'اختیاری',
  'move.owner_title': '{table} {name} کی میز ہے',
  'move.owner_line': '{from} {name} کے حوالے کریں؛ وہ اسے منتقل کر سکتی ہیں۔',
  'move.owner_go': '{name} کے حوالے کریں',
  'join.go': 'جوڑیں',
  'join.yours': 'آپ کی',
  'join.order_one': '1 آرڈر',
  'join.orders_n': '{n} آرڈر',
  'split.joined': '(جڑی ہوئی)',
  'split.go': 'الگ کریں',
  'split.round': 'راؤنڈ {n}',
  'split.items': '{n} آئٹم',
  'tables.back': 'واپس',
  'tables.ok': 'ٹھیک ہے',
  // 22c: needs native review
  'bill.asked': 'بل مانگ لیا',
  'clean.label': 'صفائی',
  // ⚠️ 05 v1.0.80 QA19-17: the clean dialog was English on the Urdu screens
  'clean.title': '{table} صاف کر دیں؟',
  'clean.body': 'میز خالی ہو جائے گی۔',
  'clean.anyway_body': 'پھر بھی صاف کریں؟ اس کا آرڈر اس کی سکرین پر ڈرافٹ رہے گا۔ {table} خالی ہو جائے گی۔',
  'clean.open_orders': '{table} پر ابھی {n} آرڈر ہیں۔ پہلے بل ادا ہونا چاہیے۔',
  'tables.retry': 'دوبارہ کوشش کریں',
  // ---- lane D (02a client) ----
  // 02a §8 Banners (02a-B10) detail lines and fallbacks (23a)
  'lock.released': 'آپ کی میز {table} چھوڑ دی گئی',
  'lock.someone': 'کوئی اور',
  'lock.kept': 'آپ کا آرڈر ڈرافٹ میں محفوظ ہے۔',
  'lock.kept_hold': 'آپ کا آرڈر ڈرافٹ میں محفوظ ہے۔ اسے روکیں یا ختم کریں۔',
  'lock.kept_other_device': 'یہ آرڈر یہاں ڈرافٹ میں رہے گا۔',
  'lock.kept_ttl': 'آپ کا آرڈر محفوظ ہے۔ میز خالی ہو تو بھیجنے پر واپس مل جائے گی۔',
  'lock.ok': 'ٹھیک ہے',
  // 02a §8 Offline, 02b §8 Queue (02-B02 OrderOffline bar) (23c)
  'offline.bar_orders': 'دوبارہ جُڑ رہا ہے… {n} آرڈر بھیجنے کے انتظار میں',
  'offline.bar_orders_one': 'دوبارہ جُڑ رہا ہے… 1 آرڈر بھیجنے کے انتظار میں',
  'offline.bar_reconnecting': 'دوبارہ جُڑ رہا ہے…',
  'offline.bar_order_hint': 'بھیجیں اب بھی کام کرتا ہے — آرڈر یہیں انتظار کرے گا',
  'offline.bar_free_hint': 'نئی میز بٹھانے کے لیے ہب چاہیے · بیٹھی میزوں کے راؤنڈ یہیں انتظار کریں گے', // ⚠️ 02b v1.0.62 DN-B84 (QA25T-5)
  // 02a §8 Handover waiting card / Table sheet, 02a-C02–C05 (23b)
  'handover.sent': 'میز دینے کی درخواست {time} پر بھیجی',
  'handover.waiting_answer_late': 'جواب کا انتظار — {n} منٹ · خود جا کر پوچھیں',
  'handover.result.stays_yours': 'میز آپ ہی کی رہے گی۔',
  'handover.result.theirs': 'اب یہ میز {name} کی ہے۔',
  'handover.fact.orders': 'آرڈر',
  'handover.fact.total': 'اب تک کا بل',
  'handover.det.orders': '{n} آرڈر',
  'handover.stale': 'بل ادا ہو گیا، صفائی کا انتظار ہے۔ میز صاف ہونے پر یہ درخواست بند ہو جائے گی۔',
  'forcemove.open_table': 'میز کھولیں',
  // ---- lane Q (02b client) ----
  // ---- lane O (02b client) ----
  'menu.sections': 'مینیو کے حصے',
  'menu.items_n': '{n} آئٹم',
  'menu.deals_n': '{n} ڈیل',
  'menu.from': 'سے',
  'menu.by_weight': 'وزن کے حساب سے',
  'menu.in_order': 'آرڈر میں {n}',
  'order.tab.menu': 'مینیو',
  'order.tab.cart': 'آرڈر',
  'cart.quantity': 'تعداد',
  'cart.less': 'ایک کم',
  'cart.more': 'ایک اور',
  'cart.edit': 'بدلیں',
  'cart.remove': 'ہٹائیں',
  'cart.weight_pending': 'وزن باقی ہے',
  'cart.send_short': 'بھیجیں',
  'cart.prob.not_now': 'ابھی نہیں',
  'order.seating_missing': 'یہ ٹیبل بدل گئی ہے۔ آرڈر لینے کے لیے ٹیبلز پر واپس جائیں۔',
  'weight.after_weighing_plus': 'ابھی {amount} · باقی وزن کے بعد',
  'deal.needs_options': 'ایسا انتخاب چاہیے جو ڈیل میں نہیں',
  'sheet.changed': 'یہ آئٹم بدل گیا — دوبارہ چنیں',
  'deal.options': 'آپشن',
  'deal.choose_options': 'آپشن چنیں',
  'deal.options_missing': '{part} کے آپشن چنیں',
  'deal.part_options_sub': 'اس ڈیل میں {n} کے لیے',
  'deal.options_done': 'ہو گیا',
  'deal.options_dropped': 'کچھ آپشن اب مینیو میں نہیں — دوبارہ چنیں',
  'opt.group_full': '{group} میں زیادہ سے زیادہ {n}',
  'send.ready_by': '{time} تک تیار',
  'send.food_together_at': 'کھانا ایک ساتھ',
  'send.last_food_at': 'آخری کھانا', // ⚠️ 02b v1.0.67 DN-B93 (QA27 #46): the lines' times differ
  'send.zone_empty': 'زون خالی — {item} کچن کو بھیج دیا',
  'send.label_table': 'آرڈر · {table}',
  'held.dine_in': 'ٹیبل آرڈر',
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-25): a tablet / phone's Held (not a shared counter)
  'held.on_device': 'اس ڈیوائس پر ہولڈ',
  'held.round': 'روکا ہوا راؤنڈ',
  'held.tag': 'روکا ہوا',
  'held.on_bill': 'بل پر روکا گیا — کچن کو نہیں بھیجا',
  // ⚠️ 05 v1.0.72 QA14-12
  'held.pay_q': '{n} آئٹم روکے گئے، ابھی نہیں بھیجے۔',
  'held.pay_q_one': '1 آئٹم روکا گیا، ابھی نہیں بھیجا۔',
  'held.pay_p': 'پیسے لینے سے پہلے انہیں ابھی کچن بھیجیں، یا بل سے ہٹا دیں۔',
  'held.pay_send': 'ابھی بھیجیں',
  'held.pay_remove': 'بل سے ہٹائیں',
  'held.sent_toast': 'روکے گئے آئٹم کچن بھیج دیے ({n})',
  'held.removed_toast': 'روکے گئے آئٹم بل سے ہٹا دیے ({n})',
  'held.dayclose': 'ابھی نہیں بھیجا: {list}۔ پہلے کیش ڈیسک پر ابھی بھیجیں یا بل سے ہٹائیں۔',
  'held.already_sent': 'پہلے ہی کچن کو بھیج دیا گیا — بل پر رہے گا۔', // ⚠️ 05 v1.0.72 QA14-12: Remove refused, the waiter sent it meanwhile
  'held.queued': 'روکا ہوا · ابھی ہب کو نہیں گیا',
  // ⚠️ 02b QA19-33
  'held.r.paid': '{table} کا بل اس راؤنڈ کے کچن پہنچنے سے پہلے ادا ہو گیا',
  'held.r.cleared': '{table} اس راؤنڈ کے کچن پہنچنے سے پہلے خالی ہو گئی',
  'held.r.not_sent': '{lines} نہیں بھیجا گیا',
  'held.r.new_bill': '{table} پر نیا بل شروع کریں',
  'held.r.seat_again': '{table} پر دوبارہ بٹھائیں',
  'dn.t.orders_not_sent': '{n} آرڈر نہیں بھیجے گئے',
  'held.bill_paid': 'یہ بل ادا ہو چکا — راؤنڈ شامل نہیں ہوا',
  'held.send': 'کچن کو بھیجیں',
  'held.new_bill': 'نیا بل شروع کریں',
  'held.at': '{time} روکا',
  'order.parking.plate_err': '2 سے 12 انگریزی حروف، ہندسے، خالی جگہ یا ڈیش',
  'order.parking.required': 'ضروری',
  'order.parking.optional': 'اختیاری',
  'send.failed': 'نہیں گیا — دوبارہ کوشش کریں',
  'send.refused_why': 'نہیں گیا — {why}',
  'send.an_item': 'ایک آئٹم',
  'send.needs_sign_in': 'نہیں گیا — دوبارہ سائن ان کریں، پھر بھیجیں',
  'draft.ok': 'ٹھیک ہے',
  'note.kitchen_title': 'کچن نوٹ · {item}',
  'note.order_title': 'آرڈر نوٹ',
  'note.sub': 'کچن کے لیے ویسا ہی چھپے گا۔ بھیجنے کے بعد نہیں بدلے گا۔',
  'note.label': 'نوٹ',
  'note.count': '{n}/{max}',
  'note.cancel': 'رہنے دیں',
  'note.save': 'نوٹ محفوظ کریں',
  'opt.reason.sold_out': 'ختم',
  'opt.reason.not_now': 'ابھی نہیں',
  'opt.fix': 'انتخاب دیکھیں',
  'deal.done': 'ہو گیا',
  'weight.entered': 'وزن',
  'weight.delete': 'مٹائیں',
  'weight.range': '0.05 سے 50 {unit} تک',
  'weight.rounds': '50 {unit} تک گول',
  // ---- lane T (02b client) ----
  'line.remove': 'ہٹائیں',
  'line.weight': 'وزن لکھیں',
  'line.void': 'ووئڈ',
  'line.err.stage': 'یہ آئٹم آگے بڑھ گیا — تازہ کر دیا',
  'line.err.billed': 'اس آرڈر کا بل بن چکا ہے',
  'line.err.settled': 'اس لائن کا کچھ حصہ بل سے نکل چکا ہے',
  'line.err.gone': 'یہ آرڈر اب کھلا نہیں',
  'line.err.not_weighed': 'یہ آئٹم وزن والا نہیں',
  'line.err.lost': 'ہب سے جواب نہیں آیا — دوبارہ کوشش کریں',
  'line.unit_l': 'لیٹر',
  'weight.saved': 'وزن محفوظ · {amount}',
  'remove.printed': 'اس کا کچن ٹکٹ چھپ چکا — اب یہ ووئڈ ہے', // ⚠️ 02b QA19-7
  'remove.n': '{n} ہٹائیں',
  'remove.parts_follow': '{stage} · اس کے حصے بھی',
  'weight.title': 'وزن لکھیں · {item}',
  'weight.sub': '50 گرام کے قدم · بل تک درست ہو سکتا ہے',
  'weight.save': 'محفوظ کریں',
  'contact.name': 'نام',
  'contact.phone': 'فون',
  'ov.takeaway_name': 'ٹیک اوے · {name}',
  'ov.parking_car': 'پارکنگ · {car}',
  'ov.promise': 'وعدہ',
  'ov.placed': '{time} پر دیا',
  'ov.placed_by': '{time} پر دیا · {name}',
  'ov.call': 'کال',
  'ov.boost': 'جلدی کروائیں',
  'ov.total': 'کل',
  'line.send_back': 'واپس بھیجیں',
  'return.closed_sub': '30 منٹ سے زیادہ پہلے پیش ہوا۔',
  'return.closed_line': '{item} نئے آئٹم کے طور پر بھیجیں؟ یہ نئے راؤنڈ میں جائے گا۔ بھیجنے کے بعد مفت کرنے کا پوچھا جائے گا۔',
  'comp.reason': 'وجہ',
  'comp.required': 'ضروری',
  'comp.waiting_plain': 'منظوری کا انتظار',
  'comp.as_asked': 'مانگی گئی رقم',
  // 08c C11, C11a (02b O-2): "Who ate?"; draft, needs native review (02b urdu-todo)
  'comp.who_ate': 'کس نے کھایا؟',
  'comp.optional': 'اختیاری',
  'comp.who_ate_search': 'نام سے تلاش کریں',
  'comp.who_ate_none': 'ابھی کوئی کھانے والا شخص نہیں — مالک انہیں مالک ایپ میں شامل کرتا ہے',
  'comp.who_ate_gone': 'یہ شخص اب فہرست میں نہیں — دوبارہ چنیں کس نے کھایا',
  'comp.who_ate_changed': 'یہ وجہ بدل گئی ہے — دیکھ کر دوبارہ بھیجیں',
  'tv.n_orders': '{n} آرڈر',
  'tv.queued_served': 'قطار میں — ہب واپس آنے پر بھیجا جائے گا',
  'late.title_unknown': '{table} — دیر ہو رہی ہے',
  'late.groups': 'اس میز پر {n} دیر والے گروپ · سب ایک ساتھ',
  'late.send': 'بھیجیں',
  'late.send_now': 'ابھی بھیجیں',
  'late.goes_with': '{item} کے ساتھ جاتا ہے · جلدی کروائیں',
  'late.hurry': 'جلدی کروائیں',
  // ---- lane L (02b client) ----
  'orders.filter_all': 'سب',
  'orders.placed': 'آرڈر {time} پر',
  'orders.placed_by': 'آرڈر {time} پر · {who}',
  'orders.named': '{name} · آرڈر {time} پر',
  'orders.dine_in': 'ڈائن اِن · چھوڑا ہوا',
  'orders.table': 'ٹیبل',
  'orders.opens_table': 'ٹیبل کھلتی ہے',
  'orders.empty': 'کوئی کھلا آرڈر نہیں',
  'orders.held_row': '{table} · روکا ہوا · نہیں بھیجا', // ⚠️ 02a v1.1.33 DN-102 (QA25T-10)
  'orders.load_failed': 'آرڈر لوڈ نہیں ہو سکے۔',
  'orders.retry': 'دوبارہ کوشش کریں',
  'kiosk.tables': 'ٹیبلز',
  'kiosk.held': 'روکے ہوئے',
  'zone.live': 'لائیو',
  'zone.empty_list': 'دکھانے کو کوئی زون نہیں',
  'zone.load_failed': 'زون کی گنتی لوڈ نہیں ہو سکی۔',
  'zone.add': 'شامل کریں',
  'zone.now_store': 'ابھی {n} · اسٹور سے اسٹاک آتا ہے',
  'zone.count_title': '{zone} میں {item} گنیں',
  'zone.now_count': 'ابھی {n} · گنتی طے ہوتی ہے',
  'zone.counted_is': 'گنتی',
  'zone.counted': 'گنتی ہو گئی · اب {n}',
  'zone.err.my_zones': 'یہ زون آپ کا نہیں ہے',
  'zone.err.stock': 'اسٹور میں صرف {n} ہے — اتنا شامل نہیں ہو سکتا',
  'zone.err.day': 'دن شروع نہیں ہوا',
  // ---- 03b client (W0.3): frames PassUrdu, PassHandOverUrdu, PassTakeoverUrdu, AlertCardsUrdu, KitchenScreensUrdu,
  // PrintersUrdu; every alert.* / alerts.* key (01d labels test; native review for those not on a frame, see
  // 03b/urdu-todo.md); the rest in 03b/urdu-todo.md. The KDS is English only (P1).
  'kds.car.sedan': 'سیڈان',
  'pass.title': '{point}',
  'pass.ready': 'تیار',
  'pass.hold': 'پاس پر روکیں',
  'pass.stage.waiting': 'انتظار',
  'pass.stage.cooking': 'پک رہا ہے',
  'pass.stage.done': 'تیار',
  'pass.stage.handed_over': 'حوالے',
  'pass.mark_ready': 'پیش کرنے کو تیار',
  'pass.bag_ready': 'بیگ تیار',
  'pass.pack_next': 'اگلا پیک کریں',
  'pass.ready_by': 'تیار ہوگا {time}',
  'pass.filter.label': 'آرڈر دکھائیں',
  'pass.filter.all': 'سب',
  'pass.filter.dine_in': 'میز پر',
  'pass.filter.takeaway': 'ٹیک اوے',
  'pass.filter.delivery': 'ڈیلیوری', // ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-5)
  'pass.filter.parking': 'پارکنگ',
  'pass.empty.dine_in': 'پاس پر میز کا کوئی آرڈر نہیں',
  'pass.empty.takeaway': 'پاس پر ٹیک اوے کا کوئی آرڈر نہیں',
  'pass.empty.delivery': 'پاس پر ڈیلیوری کا کوئی بیگ نہیں', // ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-5)
  'pass.empty.parking': 'پاس پر پارکنگ کا کوئی آرڈر نہیں',
  'pass.ready_pick_title': 'کیا تیار ہے؟',
  'pass.ready_pick_sub': 'نشان لگی چیزیں ویٹر کو تیار کے طور پر جائیں گی۔',
  'pass.ready_pick_confirm': 'پیش کرنے کو تیار ({n})',
  'pass.ready_pick_of': '{total} میں سے {n}',
  'pass.ready_at': 'تیار · {time} · {name}',
  'pass.part_ready': '{all} میں سے {n} تیار',
  'pass.part_handover': '{all} میں سے {n} حوالے کریں · {missing} باقی',
  'pass.part_handover_title': '{all} میں سے {n} حوالے کریں',
  'pass.ident_part': '{identifier} · {all} میں سے {n}', // ⚠️ 03b v1.0.33 KQ18-21
  'pass.part_handover_body': '{missing} ابھی تیار نہیں۔ یہ اسی ٹوکن کے لیے پاس پر رہے گا۔',
  'pass.undo_ready': 'واپس {time}',
  'pass.hand_over': 'حوالے کریں',
  'pass.who_takes': 'کون لے جا رہا ہے؟',
  'pass.table_team': '{table} ٹیم',
  'pass.handed': '{name} کے حوالے',
  'pass.takeover': '{station} اسکرین بند',
  'pass.no_screen': 'اسکرین نہیں',
  'pass.screen_offline': 'اسکرین بند',
  'nav.pass': 'پاس',
  'print.reprinting_one': '1 ٹکٹ دوبارہ پرنٹ ہو رہا ہے',
  'print.tag.printed': 'پرنٹ ہوا',
  'print.tag.prints_later': 'شروع ہونے پر پرنٹ ہوگا',
  'print.tag.not_printed_done': 'پرنٹ نہیں ہوا', // ⚠️ 03b v1.0.32 KQ17-1/2 (QA17-3)
  'print.tag.no_ticket': 'پرچی نہیں · اسکرین پر مکمل', // ⚠️ 03c v1.0.30 PQ18-15 (QA18-15); Urdu to confirm
  'pass.unprinted.title': 'ابھی پرنٹ نہیں ہوا', // ⚠️ 03b v1.0.32 KQ17-1/2 (QA17-3)
  'pass.due_start.title': 'وقت {time} · ابھی شروع کریں؟', // ⚠️ 03b v1.0.33 KQ18-4 (QA18-4); Urdu to confirm
  'pass.due_start.title_now': 'ابھی وقت نہیں ہوا · ابھی شروع کریں؟', // ⚠️ 03b v1.0.33 KQ18-4; Urdu to confirm
  'pass.due_start.body': 'یہ ابھی بھیجا جائے گا: اس کی پرچی پرنٹ ہوگی اور باورچی اسے شروع کرے گا۔', // ⚠️ 03b v1.0.33 KQ18-4; Urdu to confirm
  'pass.due_start.ok': 'ابھی شروع کریں', // ⚠️ 03b v1.0.33 KQ18-4; Urdu to confirm
  'pass.unprinted.body_done': 'ہو سکتا ہے باورچی کو اس کا پتا نہ ہو۔ پھر بھی تیار کر دیں؟', // ⚠️ 03b v1.0.32 KQ17-1/2 (QA17-3)
  'pass.unprinted.body_handover': 'ہو سکتا ہے باورچی کو اس کا پتا نہ ہو۔ پھر بھی حوالے کر دیں؟', // ⚠️ 03b v1.0.32 KQ17-1/2 (QA17-3)
  'pass.unprinted.done': 'پھر بھی تیار', // ⚠️ 03b v1.0.32 KQ17-1/2 (QA17-3)
  'pass.unprinted.handover': 'پھر بھی حوالے کریں', // ⚠️ 03b v1.0.32 KQ17-1/2 (QA17-3)
  'alert.ready_to_serve.dishes': '{identifier} · {n} ڈشیں', // ⚠️ 01d v1.3.25 DN-16a (DN-G26)
  'alert.ready_to_serve.card': 'پیش کرنے کو تیار · {identifier} · {point}',
  'alert.ready_to_serve.lock': 'پیش کرنے کو تیار · {table} · {point}',
  'alert.served_card.card': 'کھانا آپ کے حوالے · {identifier} — میز پر رکھ کر ”پیش“ ٹیپ کریں',
  'alert.served_card.lock': 'کھانا حوالے ہو گیا · {table}',
  'alert.served_card.title': 'کھانا آپ کے حوالے · {identifier}', // ⚠️ 03b v1.0.35 KQ21-27 (QA21-27)
  'alert.kds_offline.card': '{station} اسکرین بند',
  'alert.kds_offline.lock': 'کچن اسکرین بند',
  'alert.kds_offline.help': 'اس کے ٹکٹ پاس ٹیبلٹ پر ہیں۔ اسکرین کی تار اور بجلی چیک کریں۔',
  'alert.printer_problem.card': '{printer} · {problem}',
  'alert.printer_problem.lock': 'پرنٹر مسئلہ',
  'alert.printer_problem.problem.paper_out': 'کاغذ ختم',
  'alert.printer_problem.problem.offline': 'آف لائن',
  'alert.printer_problem.problem.not_printing': 'پرنٹ نہیں ہو رہا',
  'alert.printer_problem.problem.ticket_not_built': 'ٹکٹ نہیں بن سکا',
  'alert.printer_problem.help.paper_out': 'نیا رول لگائیں۔ انتظار والے ٹکٹ خود پرنٹ ہوں گے۔',
  'alert.printer_problem.help.offline': 'پرنٹر کی بجلی اور تار چیک کریں۔',
  'alert.printer_problem.help.not_printing': 'ٹکٹ نہیں نکل رہے۔ پرنٹر چیک کر کے ٹیسٹ پرنٹ کریں۔',
  'alert.printer_problem.help.ticket_not_built': 'وہ آرڈر کچن اسکرین پر دیکھیں۔ ہو سکتا ہے یہ کاغذ پر نہ ہو۔',
  'alert.printer_problem.dismiss': 'ہٹائیں',
  'alert.printer_problem.stays': 'دن بند ہونے تک رہے گا',
  'alerts.closed.dismissed': 'ہٹا دیا',
  'alerts.closed.undone': 'پاس نے واپس لے لیا',
  'alerts.closed.updated': 'تازہ — نیا کارڈ دیکھیں',
  'alerts.closed.moved': '{table} پر منتقل',
  'alerts.closed.screen_back': 'اسکرین واپس',
  'alerts.closed.screen_removed': 'اسکرین ہٹا دی',
  'alerts.closed.printing_again': 'دوبارہ پرنٹ ہو رہا ہے',
  'kitchen_screens.title': 'کچن اسکرینیں',
  'kitchen_screens.point': 'پوائنٹ: {point}',
  'kitchen_screens.volume': 'آواز',
  'kitchen_screens.bind_help': 'پاس خود ڈیوائس پر طے ہوتا ہے۔ کوئی ڈیوائس کھولیں اور اس کی پاس اسکرین اور پوائنٹ چنیں۔',
  'kitchen_screens.lanes': '{count} میں سے {on} لین چالو',
  'kitchen_screens.lanes_custom': 'خاص گنجائش',
  'kitchen_screens.state.connected': 'جڑی ہوئی',
  'kitchen_screens.state.signed_out': 'سائن آؤٹ',
  'kitchen_screens.no_screen': 'اسکرین نہیں — لائنیں پاس پر',
  'kitchen_screens.lane_label': 'لین لیبل',
  'kitchen_screens.pass_tablets': 'پاس ٹیبلٹ',
  'printers.title': 'پرنٹر',
  'printers.edit': 'بدلیں',
  'printers.archive': 'آرکائیو',
  'printers.test': 'ٹیسٹ پرنٹ',
  'printers.status.clean': 'تیار',
  'printers.status.unknown': 'حالت معلوم نہیں',
  'printers.no_status': 'یہ پرنٹر حالت نہیں بتاتا',
  'printers.usb_note': 'USB پرنٹر کاغذ ختم ہونے کا نہیں بتا سکتے۔ LAN پرنٹر بہتر ہیں۔',
  'printers.top_margin_help': 'پہلی لائن سے اوپر خالی کاغذ؟ پرنٹر کے سیٹ اپ ٹول میں ایک بار ٹاپ مارجن کم کرنے (آٹو بیک فیڈ) کی سیٹنگ آن کریں۔ Epson: memory switch "paper reduction: upper margin"۔ ٹیسٹ پرنٹ دکھاتا ہے کتنا بچا۔',
  'printers.waiting': '{n} انتظار میں',
  'printers.last_printed': 'آخری پرنٹ {time}',
  'printers.checked': 'چیک {time}',
  'outputs.title': 'اسٹیشن آؤٹ پٹ',
  'outputs.mode.screen': 'صرف اسکرین',
  'outputs.mode.fallback': 'اسکرین، بند ہو تو کاغذ',
  'outputs.mode.both': 'اسکرین اور کاغذ',
  'outputs.mode.printer': 'صرف کاغذ',
  'outputs.archived': 'آرکائیو اسٹیشن',
  'print_queue.title': 'پرنٹ قطار',
  'print_queue.empty': 'کچھ انتظار میں نہیں',
  'admin.pr.queue_empty': 'کچھ انتظار میں نہیں',
  'admin.pr.output_released': 'کوئی پرنٹر نہیں — آرکائیو پر چھوڑ دیا',
  // 07 §8: the /admin/owner/ page
  'admin.nav_owner_view': 'مالک کا منظر',
  'admin.owner.back': 'ہب ایڈمن',
  // ---- lane K (03b client) ----
  // ---- lane P (03b client) ----
  // P2 (from PassUrdu; pass.empty_sub is in docs/design/handoff/03b/urdu-todo.md, lane P)
  'pass.placed': 'آرڈر {time}',
  'pass.cooking': 'پک رہا ہے',
  'pass.lanes': '{on} میں سے {count} لین',
  'pass.group_no_screen': '{station} · اسکرین نہیں',
  // P3 (from PassHandOverUrdu; pass.handed_waiting is in docs/design/handoff/03b/urdu-todo.md, lane P)
  'pass.hand_over_sub': 'ایک ٹیپ سے یہاں کی ہر تیار لائن حوالے۔',
  // P4 (from PassTakeoverUrdu; pass.screen_back is in docs/design/handoff/03b/urdu-todo.md, lane P)
  'pass.takeover_sub': 'اس کا ناؤ اور اگلا یہاں ہے۔ اسکرین واپس آنے تک یہاں ٹیپ کریں۔',
  'pass.takeover_no_answer': 'ہب سے جواب نہیں آیا — دوبارہ ٹیپ کریں', // QA BUG-17; Urdu to confirm
  'pass.takeover_not_fired': 'ابھی کچن کو نہیں بھیجا گیا — پہلے پچھلے راؤنڈ', // QA BUG-17; Urdu to confirm
  // ---- lane A (03b client) ----
  // A1 kitchen screens (from KitchenScreensUrdu; the rest is in docs/design/handoff/03b/urdu-todo.md, lane A)
  'kitchen_screens.stations': 'اسٹیشن',
  'kitchen_screens.stations_help': 'ہر اسٹیشن کی اسکرینیں، لین اور آواز۔ 0 خاموش۔',
  'kitchen_screens.pass_tablets_help': 'پوائنٹ سے جڑے ٹیبلٹ سائن اِن کے بعد پاس دکھاتے ہیں۔',
  'kitchen_screens.tablet_sub': 'پاس ٹیبلٹ · ہمیشہ الرٹ',
  'kitchen_screens.lane': 'لین: {label}',
  'kitchen_screens.no_lane_label': 'لین لیبل نہیں',
  'kitchen_screens.change': 'بدلیں',
  'kitchen_screens.use_tablet': 'ٹیبلٹ کو پاس ٹیبلٹ بنائیں',
  'kitchen_screens.play': 'اس ڈیوائس پر چلائیں',
  'admin_03.nav.other_jobs': 'دوسرے کام',
  // 00 v1.21 HP-5, 05a v1.0.14 HA-3 — Urdu draft, needs native review
  'admin.ended.idle': 'آپ کا ایڈمن سیشن {n} منٹ استعمال نہ ہونے پر ختم ہو گیا۔ اپنے PIN سے دوبارہ سائن اِن کریں۔',
  'admin.ended.signed_out': 'آپ ہب ایڈمن سے سائن آؤٹ ہو گئے۔ اپنے PIN سے دوبارہ سائن اِن کریں۔',
  'admin.ended.no_device': 'ایڈمن سیشن ختم — کسی جوڑی گئی اسکرین پر ہب ایڈمن کھولیں (ہب کمپیوٹر پر: ہب کنسول) اور اپنے PIN سے سائن اِن کریں',
  'admin.ended.no_device_title': 'ہب ایڈمن کسی جوڑی گئی اسکرین پر کھولیں',
  'admin.shared_note': 'مشترکہ اسکرین پر ہب ایڈمن 3 منٹ استعمال نہ ہونے پر سائن آؤٹ ہو جاتا ہے۔',
  // A5 alert cards (written without a frame text: listed under "Needs native review" in 03b/urdu-todo.md)
  'alerts.closed.moved_plain': 'منتقل',
  'alerts.closed.served': 'پیش ہو گیا',
  'alert.served_card.help': 'میز پر رکھ کر ”پیش“ ٹیپ کریں',
  'alert.ready_to_serve.escalated': '{point} · {n} منٹ سے کوئی نہیں آیا',
  // 04 VU2 Audit log (frame AuditUrdu; keys without a frame: docs/design/handoff/04/urdu-todo.md)
  'audit.tab': 'آڈٹ لاگ',
  'audit.f.date': 'تاریخ',
  'audit.f.staff': 'اسٹاف',
  'audit.f.actions': 'کام',
  'audit.f.today': 'آج · {date}',
  'audit.f.business': 'کاروباری دن · {date}',
  // ⚠️ 05 v1.0.83 QA21-F2b
  'audit.range.business': 'یہ کاروباری دن',
  'audit.range.prev_business': 'پچھلا کاروباری دن',
  'audit.f.business_in': '{date} کے کاروباری دن',
  'audit.f.everyone': 'سب',
  'audit.f.all_actions': 'سب کام',
  'audit.caption': 'نیا پہلے · ہب کا وقت',
  'audit.export': 'CSV ایکسپورٹ',
  'audit.col.time': 'وقت',
  'audit.col.who': 'کس نے',
  'audit.col.action': 'کام',
  'audit.col.target': 'کس پر',
  'audit.col.reason': 'وجہ',
  'audit.col.outcome': 'نتیجہ',
  'audit.col.amount': 'رقم',
  'audit.col.approver': 'منظور کرنے والا',
  // AuditUrdu "آج · 17 Nov": day then month, no weekday; month names from alerts.months (integrator O12)
  'audit.date': '{d} {month}',
  'audit.date_short': '{d} {month}',
  'audit.date_long': '{d} {month} {y}',
  'audit.action.given_back': 'واپس دیے', // ⚠️ 05 v1.0.61 QA8-8
  'audit.action.void_requested': 'ووئڈ مانگا',
  'audit.action.admin_signed_in': 'ہب ایڈمن میں سائن اِن', // ⚠️ 04 v1.0.11 (05a v1.0.14 HA-4); Urdu to confirm
  'audit.action.device_token_rotated': 'ہب کمپیوٹر پر ہب کنسول کھولا', // ⚠️ 04 v1.0.11 (00 v1.21 HP-2); Urdu to confirm
  'audit.action.void_answered': 'ووئڈ کا جواب',
  'audit.action.item_voided': 'آئٹم ووئڈ',
  'audit.action.item_moved_to_stock': 'ریڈی اسٹاک میں',
  'audit.action.item_removed': 'آئٹم ہٹایا',
  'audit.out.moved': 'اسٹاک میں',
  'audit.out.wastage': 'ضائع',
  'audit.out.approved': 'منظور',
  'audit.reason.customer_changed_mind': 'گاہک نے ارادہ بدل لیا',
  'audit.reason.wrong_order_taken': 'غلط آرڈر لیا',
  'audit.reason.too_late': 'بہت دیر ہو گئی',
  'audit.reason.quality': 'کوالٹی',
  'audit.reason.other': 'دیگر',
  'audit.method.in_person': 'خود آ کر',
  'audit.end_today': 'آج کے سب اندراج',
  // the full month names are the 01d `alerts.months` Urdu list (integrator O12)
  'audit.range.month_title': '{month} {y}',
  'audit.months_long': 'جنوری,فروری,مارچ,اپریل,مئی,جون,جولائی,اگست,ستمبر,اکتوبر,نومبر,دسمبر',
  // 04 §8 Void sheet (VU1), from frame VoidSheetUrdu; the rest is in docs/design/handoff/04/urdu-todo.md.
  'void.title': '{item} ووئڈ کریں؟',
  'void.of': '{n} میں سے',
  'void.what_happens': 'کیا ہوگا',
  'void.where': 'کہاں جائے گا',
  'void.suggested': 'تجویز',
  'void.disposition.moved': 'ریڈی اسٹاک میں ڈالیں',
  'void.disposition.moved.hint': 'پکا ہوا کھانا اگلے آرڈر کے لیے ریڈی اسٹاک میں',
  'void.disposition.wastage': 'ضائع',
  'void.disposition.wastage.hint': 'پھینک دیا',
  'void.disposition.staff_meal': 'اسٹاف کا کھانا',
  'void.disposition.staff_meal.hint': 'اسٹاف کھائے گا',
  'void.disposition.other': 'دیگر',
  'void.disposition.other.hint': 'بتائیں اس کا کیا ہوگا',
  'void.out.moved': 'اسٹاک میں',
  'void.out.wastage': 'ضائع',
  'void.out.released': 'چھوڑ دیا',
  'void.reason.customer_changed_mind': 'گاہک نے ارادہ بدل لیا',
  'void.reason.wrong_order_taken': 'غلط آرڈر لیا',
  'void.reason.too_late': 'بہت دیر ہو گئی',
  'void.reason.quality': 'کوالٹی',
  'void.reason.other': 'دیگر',
  'void.amount': 'بل سے کم ہوگا',
  'void.amount.approval': 'مینیجر اپنے آلے پر جواب دے گا۔ تب تک یہ لائن لاک ہے۔',
  'void.stage.not_started': 'شروع نہیں ہوا',
  'void.stage.cooking': 'پک رہا ہے',
  'void.stage.served': 'پیش',
  // 04 §8 Pending tag (VU1), from frame VoidPendingUrdu.
  'void.pending.tag': 'ووئڈ زیرِ التوا',
  'void.pending.not_counted': '{amount} زیرِ التوا ووئڈ شامل نہیں',
  'void.pending.still_counted': '{amount} ووئڈ زیرِ التوا · منیجر کی منظوری تک بل میں شامل',
  'void.pending.title': 'ووئڈ زیرِ التوا',
  'void.pending.mine': '×{units} · {reason} · {disposition}',
  'void.pending.units': '×{units}',
  'void_all.list_sep': '، ',
  'void_all.list_and': ' اور ',
  // 04 §8 Approver card (VU1), from frame AnswerVoidUrdu.
  'alert.void_approval.card': 'ووئڈ کی درخواست',
  'alert.void_approval.name': 'ووئڈ کی درخواست',
  // no frame: the 02b comp lock pattern with the frames' word ووئڈ (04 urdu-todo: needs native review)
  'alert.void_approval.lock': '{table} · ووئڈ · {requester}',
  'void.answer.lines': 'لائنیں اور مرحلہ',
  // ---- 05 client (task 43a): frame AnswerUrdu05 draws the word رعایت; .card / .lock composed on the 02b comp / 04 void pattern (needs native review) ----
  'alert.discount.name': 'رعایت',
  'alert.discount.card': 'رعایت · {identifier} · {amount} · {reason}',
  'alert.discount.lock': '{table} · رعایت · {requester}',
  // ---- 05 client (task 34): frame OpenBillsUrdu ----
  'billing.nav': 'بل',
  'billing.list.title': 'کھلے بل',
  'billing.list.col.bill': 'بل',
  'billing.list.col.type': 'قسم',
  'billing.list.col.status': 'حالت',
  'billing.list.col.open': 'کھلا',
  'billing.list.col.total': 'اگر نقد',
  'billing.list.paid': 'ادا {amount}',
  'billing.badge.check_printed': 'چیک بل پرنٹ {time}',
  'billing.badge.partly_paid': 'جزوی ادائیگی',
  'billing.badge.open_too_long': 'بہت دیر سے کھلا · {duration}',
  'billing.badge.waiting': 'منظوری کا انتظار',
  'billing.type.dine_in': 'ڈائن اِن',
  'billing.type.takeaway': 'ٹیک اوے',
  'billing.type.parking': 'پارکنگ',
  // ---- 05 client (task 38): frame BillUrdu ----
  'billing.check_bill': 'چیک بل پرنٹ',
  'billing.already_paid': 'پہلے ادا شدہ', // 05 v1.0.35 §6.3 (R3-M-1; owner 2026-11-26); not in strings-table.md; Urdu to confirm
  'billing.remaining_payable': 'باقی قابلِ ادائیگی', // 05 v1.0.35 §6.3 (R3-M-1); not in strings-table.md; Urdu to confirm
  // ---- 05 client (task 35): frame BillUrdu ----
  'billing.state.open': 'کھلا',
  'billing.state.partly_paid': 'جزوی ادائیگی',
  'billing.lines.title': 'بل پر',
  'billing.lines.count': '{n} آئٹم',
  'billing.tot.head': 'بل',
  'billing.tot.if_cash': 'نقد',
  'billing.tot.by_card': 'کارڈ',
  'billing.tot.subtotal': 'ذیلی کل',
  'billing.tot.discount': 'رعایت',
  'billing.tot.rounding': 'راؤنڈنگ ایڈجسٹمنٹ',
  'billing.dues.cash_k': 'نقد',
  'billing.dues.card_k': 'کارڈ',
  'pad.mode.cash': 'نقد ریٹ',
  'pad.mode.digital': 'ڈیجیٹل',
  'pad.mode.digital_ref': 'ڈیجیٹل · حوالہ',
  'pad.idle': 'ادائیگی کا طریقہ چنیں',
  'pad.idle_sub': 'اسی قسم کی واجب رقم خود بھر جائے گی۔',
  'billing.close': 'بل بند کریں',
  'billing.blocks.head': 'ابھی بند نہیں ہو سکتا',
  'billing.blocks.balance_due': 'نقد میں {cash} یا کارڈ سے {card} لیں',
  // ---- 05 client (task 37): frame BillUrdu ----
  'billing.discount.field': 'رعایت',
  'billing.discount.button': 'رعایت',
  'billing.split.button': 'تقسیم',
  'billing.sheet.needs': 'منظوری چاہیے',
  // ---- 05 client (task 43b): frame DayCloseUrdu ----
  'errors.DAY_CLOSE_BLOCKED.shift_open': '{count} شفٹیں ابھی کھلی ہیں — پہلے انہیں بند کریں',
  // ---- 05 client (task 37, buyer): frame BuyerUrdu ----
  'billing.buyer.title': 'خریدار کی تفصیل',
  'billing.buyer.sub': '{threshold} سے زیادہ پر ضروری',
  'billing.buyer.name': 'نام',
  'billing.buyer.type': 'شناخت کی قسم',
  'billing.buyer.number': 'شناختی نمبر',
  'billing.buyer.privacy': 'یہ نمبر صرف بند کرتے وقت بھیجا جاتا ہے، پھر مٹ جاتا ہے۔ کسی اسکرین پر دوبارہ نظر نہیں آتا — صرف گاہک کی رسید پر چھپتا ہے۔',
  'billing.buyer.refuses': 'گاہک انکار کرتا ہے',
  'billing.buyer.use': 'اس بندش کے لیے',
  // ---- 05 client (task 39, shift): frame ShiftUrdu ----
  'billing.shift.mine': 'میری شفٹ',
  'billing.shift.state_open': 'کھلی',
  'billing.shift.since': '{time} سے',
  'billing.shift.float_short': 'شروع کی رقم',
  'billing.shift.digital': 'کارڈ اور آن لائن',
  'billing.shift.digital_sub': 'بینک کی پرچیوں سے ملائیں',
  'billing.shift.payments': '{count} ادائیگیاں',
  'billing.shift.refunds_one': '1 رقم واپسی', // ⚠️ 12 v1.6 R3-25; Urdu to confirm
  'billing.shift.refunds': '{count} رقم واپسی', // ⚠️ 12 v1.6 R3-25; Urdu to confirm
  'billing.shift.by': '{name}',
  'billing.shift.by_takeover': '{name} (ٹیک اوور)',
  'billing.shift.cash': 'نقد',
  'billing.shift.cash_sub': 'صرف تعداد — رقم نہیں',
  'billing.shift.after_count': 'رقم گنتی کے بعد',
  'billing.shift.petty': 'پیٹی کیش اور کھلے ایڈوانس',
  'billing.shift.petty_out': 'نقد باہر · {category}',
  'billing.shift.advance': '{name} · ایڈوانس',
  'billing.shift.advance_open': 'کھلا · گنتی نہیں روکتا',
  'billing.shift.count_title': 'دراز کی نقدی گنیں',
  'billing.shift.blind': 'متوقع رقم گنتی کے بعد دکھائی جائے گی — پہلے گنیں۔',
  'billing.shift.counted': 'گنی ہوئی نقدی',
  'billing.shift.count_close': 'گن کر بند کریں',
  'billing.shift.handover': 'حوالگی پر گنتی',
  'billing.shift.skip': 'گنے بغیر بند کریں',
  'billing.shift.delete': 'Delete',
  'billing.shift.nav': 'میری شفٹ',
  // ---- 05 client (task 40, petty): frame PettyUrdu ----
  'billing.petty.title': 'پیٹی کیش',
  'billing.petty.from_drawer': '{name} کی دراز شفٹ سے',
  'billing.petty.kind_advance': 'ایڈوانس',
  'billing.petty.kind_out': 'نقد باہر',
  'billing.petty.kind_in': 'نقد اندر',
  // ⚠️ 05 v1.0.41 DESK-BUILD lane C — draft, review in docs/plans/05-urdu-todo.md
  'billing.petty.kind_drop': 'سیف میں نقد',
  // ⚠️ 05 v1.0.41 DB-31
  'alert.petty_cash.reason.drop': 'سیف میں نقد',
  // ⚠️ 05 v1.0.41 DB-31 — the 05-DESK hand-off's `petty.title` words; draft, review in docs/plans/05-urdu-todo.md.
  // `alert.petty_cash.lock` stays in 05/urdu-todo.md: it feeds the tablet's generated lock-strings.json (05b M-9).
  'alert.petty_cash.name': 'چھوٹا خرچ',
  'alert.cash_drop.lock': 'سیف میں نقد · {requester}',
  'alert.petty_cash.card': 'چھوٹا خرچ · {amount} · {reason}',
  'billing.drop.title': 'سیف میں نقد',
  'billing.drop.bag_no': 'بیگ نمبر',
  'billing.drop.prompt': 'دراز بھر گیا ہے — کیش ڈراپ کریں',
  'billing.drop.waiting': 'بھیج دیا — مینیجر کی تصدیق کا انتظار ہے',
  'billing.shift.cash_to_safe': 'سیف میں نقد',
  'billing.shift.drawer_held_by': 'یہ دراز {name} کی شفٹ میں ہے',
  'billing.count.by_notes': 'نوٹ گن کر',
  'billing.count.note_value': 'Rs {value}',
  'billing.count.coins': 'سکے',
  'billing.advances.left_today': 'آج {cap} میں سے {left} باقی',
  'errors.VALIDATION_FAILED.counted_minor': 'نوٹوں کا جوڑ لکھی ہوئی رقم سے مختلف ہے — دوبارہ گنیں',
  'billing.drawer_drop': 'کیش ڈراپ کے لیے دراز کی حد',
  'billing.drawer_drop_help': 'اس سے زیادہ ہونے پر کیشیئر سے سیف میں نقد رکھنے کو کہا جاتا ہے۔ خالی چھوڑیں تو Rs 100,000۔ ہر ڈراپ کے لیے مینیجر کی منظوری چاہیے۔',
  'billing.petty.amount': 'رقم',
  'billing.petty.limit': '{limit} تک فوراً درج ہوتا ہے',
  'billing.petty.category': 'قسم',
  'billing.petty.paid_to': 'کس کو دیا',
  'billing.petty.paid_to_sub': 'اختیاری · رپورٹ میں نہیں دکھتا',
  'billing.petty.note_ph': 'نوٹ (“دیگر” کے لیے ضروری)',
  'billing.petty.record': 'درج کریں',
  // ---- 05 client (task 41, day close): frame DayCloseUrdu ----
  'billing.dayclose.title': 'دن بند کریں',
  'billing.dayclose.close': 'دن بند کریں',
  'billing.dayclose.nav': 'دن بند',
  'billing.dayclose.open_since': '{time} سے · دراز نہیں',
  'billing.dayclose.open_since_drawer': '{time} سے · دراز',
  'billing.dayclose.what': 'کھلی درخواستیں منسوخ ہو جاتی ہیں اور دن کی رپورٹ پرنٹ ہوتی ہے۔',
  'billing.dayclose.step_voids': 'void کی درخواستیں',
  'billing.dayclose.step_shifts': 'کھلی شفٹیں',
  'billing.dayclose.step_orders': 'بغیر بل آرڈر',
  'billing.dayclose.clear': 'صاف',
  'billing.dayclose.fix': 'اسے ٹھیک کریں',
  'billing.dayclose.next': 'اس کے بعد',
  'billing.dayclose.order_hint': 'ہر بار ایک رکاوٹ دکھتی ہے۔ ٹھیک کر کے دوبارہ “دن بند کریں” دبائیں۔',
  'billing.dayclose.shifts_sub': 'ہر ایک اس شخص کی شفٹ اندھی گنتی کے ساتھ کھولتا ہے۔',
  'billing.dayclose.close_shift': 'یہ شفٹ بند کریں',
  // ---- 02b-TK client (batch C1): docs/design/handoff/02b-tk/strings-table.md ----
  'c.times_day': 'دن شروع ہونے پر وقت دکھے گا',
  'c.name': 'نام',
  'c.phone': 'فون',
  'c.optional': 'اختیاری',
  'c.name_ph': 'گاہک کا نام',
  'c.phone_err': '+92 کے بعد 10 ہندسے لکھیں',
  't.sent': 'بھیج دیا · تیار',
  't.queued': 'ابھی نہیں گیا — ہب واپس آنے پر ٹوکن ملے گا',
  'q.waiting_send': 'بھیجنے کا انتظار',
  'q.waiting_day': 'انتظار — دن شروع نہیں ہوا',
  // 02b-TK C1-4 (frames ItemSheetEdit, ItemSheet): not in strings-table.md; Urdu to confirm
  'opt.save': 'تبدیلیاں محفوظ کریں',
  'opt.more': 'ایک اور {option}',
  'opt.less': 'ایک کم {option}',
  'l.title': 'یہ آرڈر نہیں گیا',
  'l.body': '{n} آئٹم · {money}۔ اس کا کیا کریں؟',
  'l.hold': 'ہولڈ کریں',
  'l.discard': 'ختم کریں',
  'l.stay': 'یہیں رہیں',
  // ---- 02b-TK client (batch C2): docs/design/handoff/02b-tk/strings-table.md ----
  'q.search_token': 'ٹوکن نمبر', // not in strings-table.md; Urdu to confirm
  'q.search': 'ٹوکن، نام یا فون',
  'q.ready': 'تیار — حوالے کریں',
  'q.cooking': 'بن رہا ہے',
  'q.later': 'فون آرڈر — بعد میں',
  'q.yesterday': 'پچھلے دن سے',
  'q.from_dr': '{dr} سے',
  'q.owes': 'حوالے — باقی رقم', // 02b v1.0.29 QA-R2 BUG-7; Urdu to confirm
  'q.owes_row': 'حوالے — باقی {amount}', // Urdu to confirm
  'q.collect': 'حوالے کریں',
  'q.collect_pay': 'پیسے لیں',
  'q.part': 'کچھ دیا · باقی',
  'q.paid': 'ادا',
  'q.due': 'باقی',
  // ⚠️ 02b v1.0.34 QR4-6 (QA-R4 UX-12)
  'billing.dayclose.due': 'باقی',
  'billing.dayclose.udhaar': 'ادھار',
  'q.held': 'ہولڈ',
  'q.all': 'سب آرڈر',
  'q.empty_t': 'ابھی کوئی ٹیک اوے آرڈر نہیں',
  'q.empty_p': 'بھیجے گئے آرڈر یہاں رہیں گے جب تک گاہک لے نہ جائے۔',
  'q.failed': 'آرڈر لوڈ نہیں ہوئے',
  'q.retry': 'دوبارہ کوشش',
  'q.as_of': 'آخری اپ ڈیٹ',
  // 02b-TK C2-1 (frame PhoneQueue tab): not in strings-table.md; Urdu to confirm
  'q.tab': 'قطار',
  'v.placed': '{t} پر {who} نے لیا',
  'cd.welcome': 'خوش آمدید', // not in strings-table.md; Urdu to confirm
  'cd.total': 'کل', // not in strings-table.md; Urdu to confirm
  'cd.paid': 'ادا ہو گیا', // not in strings-table.md; Urdu to confirm
  'cd.thanks': 'شکریہ! اپنا ٹوکن پرچی پر دیکھیں', // from CustomerDisplay.dc.html; Urdu to confirm
  'cd.open': 'گاہک کی اسکرین', // not in strings-table.md; Urdu to confirm
  'c.ready_by': 'تیار ہوگا',
  'v.ready_at': 'تیار ہوگا',
  'v.bill': 'بل',
  'v.waiting': 'انتظار',
  'v.cooking': 'بن رہا ہے',
  'v.ready': 'تیار',
  'v.given': 'دے دیا',
  'v.collected': 'سب حوالے کریں',
  'v.give_ready': 'تیار چیزیں ابھی دیں',
  'v.pay': 'پیسے لیں',
  'v.add': 'مزید ڈالیں',
  'v.call': 'فون',
  't.collected': 'حوالے کر دیا',
  't.undo': 'واپس کریں',
  // 02b-TK C2-2 (ruling R2; owner ruling 2026-11-24 #2: Due greys Hand over, no override in the pilot): not in strings-table.md; Urdu to confirm
  'v.pay_first': 'پہلے پیسے لیں',
  // Historical R2 copy. OR-7 disabled the client override. Urdu to confirm.
  'v.override': 'بغیر ادائیگی حوالے کریں · مینیجر',
  'dl.rider_note_shown': 'رائیڈر کے لیے: {note}', // ⚠️ 12 v1.6 (owner D-6, R3-04)
  'dl.qa.adding': 'اضافہ:', // ⚠️ 12 v1.6 (QA) R3-07 (1): "Adding to D3"
  'ctx.adding': 'ٹوکن میں اضافہ',
  'c.add_to': 'ٹوکن میں ڈالیں',
  // 02b-TK C2-3 (02b §3.2 step 2 errors; a busy cart): not in strings-table.md; Urdu to confirm
  'c.add_gone': 'اس ٹوکن میں مزید آئٹم نہیں ڈل سکتے (بند، منسوخ یا دوسرے دن کا) — نیا آرڈر بھیجیں',
  'c.add_busy': 'پہلے یہ کارٹ بھیجیں یا ہولڈ کریں، پھر ٹوکن میں ڈالیں',
  'v.remove': 'ہٹائیں / منسوخ',
  // 02b-TK C2-4 (05 §3.10 refund path; 02b §6.2 / 04 §6.1 errors): not in strings-table.md; Urdu to confirm
  'v.refund_first': 'ادا ہو چکا: پہلے بل دوبارہ کھولیں (بل ← دوبارہ کھولیں)، پھر یہاں آئٹم ہٹائیں — بل واپسی کی رقم دکھائے گا',
  'line.err.closed_split': 'یہ آئٹم بل کے ادا شدہ حصے پر ہے — واپسی کیلئے بل دوبارہ کھولیں',
  'line.err.void_not_allowed': 'یہ آئٹم ابھی void نہیں ہو سکتا — تازہ کر دیا',
  // 02b-TK C2-5 (frame HeldDrawer "Held … · by Sana"; R3): not in strings-table.md; Urdu to confirm
  'h.by': '{name} نے',
  'h.shared': 'اس کاؤنٹر پر سب یہ دیکھتے ہیں۔ میز کے آرڈر اسی کے پاس رہتے ہیں جس نے ہولڈ کیے۔',
  // ---- 02b-TK client (batch C3): docs/design/handoff/02b-tk/strings-table.md ----
  'c.send_later': 'بھیجیں · پیسے بعد میں',
  'c.phone_pay': 'ادائیگی', // PhoneMenu; Urdu to confirm
  'c.send_pay': 'بھیجیں اور پیسے لیں',
  'c.queued_pay': 'پیسوں کیلئے ہب چاہیے۔ ابھی بھیجیں، لائیو ہونے پر پیسے لیں۔',
  'p.title': 'پیسے لیں',
  'p.due': 'ادا کرنا ہے',
  'p.given': 'گاہک نے دیے',
  'p.exact': 'پورے',
  'p.change': 'بقایا دیں',
  'p.short': 'کم ہیں',
  'p.done': 'فائنل بل', // ⚠️ owner D-12 (QA R3-16)
  'p.done_sub': 'رسید پرنٹ',
  'p.later': 'بعد میں',
  'p.cancel_q': 'یہ آرڈر منسوخ کریں؟', // ⚠️ 12 v1.6 (QA R3-07, owner D-23)
  'p.cancel_sub': 'پیسے نہیں ملے۔ کچن اسے روک دے گا اور چیزیں کارٹ میں واپس آ جائیں گی۔',
  'p.cancel_yes': 'ہاں، آرڈر منسوخ کریں',
  'p.cancel_no': 'نہیں، پیسے لیں',
  'p.cancelled': 'آرڈر {d} منسوخ — کارٹ میں واپس',
  'p.cancel_err': 'آرڈر منسوخ نہیں ہوا: {why}',
  'p.machine': 'کارڈ منظور ہوا؟',
  'p.ref': 'آخری 4 ہندسے / سلپ نمبر',
  'p.paid_t': 'ادا ہو گیا',
  'p.change_big': 'بقایا دیں',
  'p.receipt': 'رسید پرنٹ ہو رہی ہے',
  'p.next': 'اگلا گاہک',
  'p.err': 'ادائیگی نہیں ہوئی',
  'p.err_sub': 'کچھ نہیں کٹا۔ دوبارہ کوشش کریں یا دوسرا طریقہ چنیں۔',
  'p.offline': 'ہب بند — ابھی ادائیگی درج نہیں ہو سکتی',
  // 02b-TK C3-1 (frame PayError note; 05 §6.9 / §6.12 refusals): not in strings-table.md; Urdu to confirm
  'p.err_kitchen': 'بعد میں لینے پر یہ باقی رہے گا — آرڈر کچن میں جا چکا ہے۔',
  'p.err_day': 'دن شروع نہیں ہوا — پیسے لینے سے پہلے دن شروع کریں',
  'p.close_err': 'بل بند نہیں ہوا',
  'p.close_err_sub': 'ادائیگی ہو گئی ہے۔ دوبارہ کوشش کریں، یا بل کھول کر مکمل کریں۔',
  'p.open_bill': 'بل کھولیں',
  // 02b-TK C3-2 (05 §6.3 errors on the token view / adding cart): not in strings-table.md; Urdu to confirm
  'v.check_day': 'دن شروع نہیں ہوا — ابھی چیک بل نہیں',
  'v.check_denied': 'آپ اس آرڈر کا چیک بل پرنٹ نہیں کر سکتے',
  // ---- 02b-TK client (A2 batch 1, item 1 shell: frames ShellAnatomy, PersonMenu, DayNotStarted): strings-table.md ----
  'shell.back': 'واپس',
  'shell.signed_out_hub': 'آپ سائن آؤٹ ہو گئے۔ دوبارہ سائن اِن کریں۔',
  'shell.not_allowed.title': 'اجازت نہیں',
  'shell.not_allowed.body': 'آپ کا رول اس ڈیوائس پر یہ اسکرین استعمال نہیں کر سکتا۔ ضرورت ہو تو مینیجر سے پوچھیں۔',
  'shell.not_allowed.home': 'میری اسکرین پر جائیں',
  'shell.me.switch': 'یوزر بدلیں',
  'shell.me.switch_sub': 'کاؤنٹر کسی اور کو دیں',
  'shell.me.switch_sub_tablet': 'ٹیبلٹ کسی اور کو دیں', // ⚠️ 05 v1.0.76 QA17-17
  'shell.me.lock': 'اسکرین لاک کریں',
  'shell.me.lock_sub': 'آپ کے آرڈر ویسے ہی رہیں گے',
  'shell.me.shift': 'میری شفٹ',
  'shell.me.language': 'زبان',
  'lock.title': 'الرٹس',
  'lock.sign_in': 'تفصیل دیکھنے کے لیے سائن اِن کریں', // QA-R2 BUG-16; Urdu to confirm
  'c.pick_late': 'باورچی خانہ {can} تک بنا سکتا ہے، {asked} تک نہیں', // QA-R2 BUG-16; Urdu to confirm
  'shell.signin.summary': 'منتظر: {parts}', // QA-R2 BUG-26; Urdu to confirm
  'shell.signin.late': '{n} دیر سے', // QA-R2 BUG-26; Urdu to confirm
  'shell.signin.new': '{n} نئے', // QA-R2 BUG-26; Urdu to confirm
  'shell.me.signout': 'سائن آؤٹ',
  'shell.me.signout_sub': 'نہ بھیجے آرڈر پہلے ہولڈ ہوں گے',
  'shell.day.closed': 'دن شروع نہیں ہوا — آرڈر نہیں جا سکتے، وقت نہیں دکھ سکتا',
  'shell.day.start': 'دن شروع کریں',
  'shell.day.ask': 'مینیجر سے دن شروع کروائیں',
  'shell.shift.closed': 'شفٹ نہیں کھلی — کیش نہیں لے سکتے',
  'shell.shift.open': 'میری شفٹ کھولیں',
  'ctx.new': 'نیا ٹیک اوے',
  'ctx.token_after': 'ٹوکن بھیجنے کے بعد',
  // 02b-TK A2 item 1 (frame PersonMenu "Opened 7:02 AM · float Rs 5,000"; the lock screen opened from the menu): not in strings-table.md; Urdu to confirm
  'shell.me.shift_open': '{time} پر کھلی · شروع کی رقم {money}',
  'shell.locked': 'اسکرین لاک ہے',
  // ---- 02b-TK client (A2 batch 1, item 2 keyboard speed mode: frame KeyboardMode): strings-table.md ----
  'm.search': 'آئٹم لکھیں — مثلاً 4 نان',
  'm.keys': 'کیز',
  // 02b-TK A2 item 2 (frame KeyboardMode hint "4n = 4 × naan · hk = half karahi · Enter add · Esc clear"): not in strings-table.md; Urdu to confirm
  'm.max_qty': 'زیادہ سے زیادہ {n}', // QA-R2 BUG-24; Urdu to confirm
  'm.hint_qty': '4 × نان',
  'm.hint_initials': 'آدھی کڑاہی',
  'm.hint_add': 'ڈالیں',
  'm.hint_clear': 'صاف کریں',
  // ---- 02b-TK client (A2 batch 2, item 3 tiles: frame TileStates): strings-table.md (the sample names / times are placeholders) ----
  'm.sold_out': 'ختم',
  'm.not_now': '{time} سے',
  'm.paused': '{station} رکا ہوا',
  't.sold_out': '{item} ختم ہے — کچن سے پوچھیں',
  // 02b-TK A2 item 3 (frame TileStates "tap shows why" for the other reasons): not in strings-table.md; Urdu to confirm
  't.off_reason': '{item} — {reason}',
  // ---- 02b-TK client (A2 batch 2, item 4 rush mode: frame HomeRush): strings-table.md ----
  'shell.rush': 'رش موڈ',
  'c.who_add': 'نام / فون',
  // ---- 02b-TK client (A2 batch 2, item 5a Ready by reason: frame CartTimeDelta): strings-table.md (sample → placeholders) ----
  'c.delta': '{item} سے {n} منٹ بڑھ گئے — {station} اسٹیشن بھرا ہے',
  // 02b-TK A2 item 5a (a busy band, or no station news): not in strings-table.md; Urdu to confirm
  'c.delta_busy': '{item} سے {n} منٹ بڑھ گئے — {station} اسٹیشن مصروف ہے',
  'c.delta_plain': '{item} سے {n} منٹ بڑھ گئے',
  // ---- 02b-TK client (A2 batch 2, item 5b serve question: frame ServeChoice): strings-table.md (sample "Paye" → {item}) ----
  'c.serve_q': '{item} ابھی تیار ہیں۔ ابھی دے دیں؟',
  'c.serve_together': 'سب ایک ساتھ {t}',
  'c.serve_now': '{item} ابھی، باقی {t}',
  // 02b-TK A2 item 5b (two or more things ready now): not in strings-table.md; Urdu to confirm
  'c.serve_q_many': '{item} ابھی تیار ہیں۔ ابھی دے دیں؟',
  // ---- 02b-TK L-CLIENT-1 item 4 (01a v2.11 §6.9a, test 222): Points page Receives, archive refusal (D7), Default Pass; 03b v1.0.16 §3.8 routing_gaps warnings ----
  'owner.points.edit': 'ترمیم', // not in strings-table.md; Urdu to confirm
  'owner.points.edit_title': 'پوائنٹ میں ترمیم', // not in strings-table.md; Urdu to confirm
  'owner.points.receives': 'کون سے آرڈر لیتا ہے', // not in strings-table.md; Urdu to confirm
  'owner.points.receives_all': 'تمام آرڈر کی قسمیں', // not in strings-table.md; Urdu to confirm
  'owner.points.receives_help': 'ہر آئٹم اس پاس پر جاتا ہے جو اس کے آرڈر کی قسم لیتا ہے؛ کوئی نہ ہو تو اسٹیشن کے پاس پر۔', // not in strings-table.md; Urdu to confirm
  'owner.points.receives_n': 'لیتا ہے: {types}', // not in strings-table.md; Urdu to confirm
  'owner.points.type.dine_in': 'میز پر', // not in strings-table.md; Urdu to confirm
  'owner.points.warn.same_position': 'پوائنٹس {names} کی جگہ ایک ہی ہے ({n}) — ہر ایک کو اپنی جگہ دیں', // QA-R2 BUG-8; Urdu to confirm
  'owner.points.warn.tie': '{type} آرڈر {count} پاس سے ملتے ہیں: {names} — یہ اسٹیشن کے ڈیفالٹ پاس پر جاتے ہیں', // QA-R2 BUG-8; Urdu to confirm
  'owner.points.warn.gap': '{type} آرڈرز کا کوئی پاس نہیں — یہ اسٹیشن کے ڈیفالٹ پاس پر جاتے ہیں', // QA-R2 BUG-8; Urdu to confirm
  'owner.points.type.takeaway': 'ٹیک اوے', // not in strings-table.md; Urdu to confirm
  'owner.points.type.parking': 'پارکنگ', // not in strings-table.md; Urdu to confirm
  'owner.points.type.delivery': 'ڈیلیوری', // not in strings-table.md; Urdu to confirm
  'owner.points.delivery_readonly': 'جیسا محفوظ تھا ویسا رہے گا۔ ڈیلیوری کے آرڈر ابھی نہیں لیے جاتے۔', // not in strings-table.md; Urdu to confirm
  'owner.points.archive_moves_body': 'یہاں انتظار کرنے والے آرڈر اس پاس پر چلے جائیں گے جو انہیں اب لیتا ہے۔ بعد میں بحال کر سکتے ہیں۔', // not in strings-table.md; Urdu to confirm
  'owner.points.archive_refused': 'پہلے کوئی اور پاس پوائنٹ فعال کریں', // not in strings-table.md; Urdu to confirm
  'owner.stations.default_pass': 'بنیادی پاس', // not in strings-table.md; Urdu to confirm
  'owner.stations.default_pass_help': 'جب کوئی پاس آرڈر کی قسم نہ لے، اور برابری کی صورت میں۔', // not in strings-table.md; Urdu to confirm
  'kitchen_screens.gap.fallback': '{station} کے {type} آرڈرز کا کوئی {type} پاس نہیں — یہ {point} پر جاتے ہیں', // not in strings-table.md; Urdu to confirm
  'kitchen_screens.gap.tie': '{station} کے {type} آرڈرز {n} پاس سے ملتے ہیں: {points} — یہ {point} پر جاتے ہیں', // not in strings-table.md; Urdu to confirm
  'kitchen_screens.gap.detail': 'مالک کی ایپ کے پوائنٹس صفحے پر "کون سے آرڈر لیتا ہے" بدلیں، پھر ہب پر تبدیلی آنے کے بعد یہاں دوبارہ لوڈ کریں۔', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-1 item 1 (03b v1.0.16 §3.4 Pickup identity, Readiness, Handed to customer, Bill freshness, Tap and send; §8): Pass pickup cards and the customer hand-over ----
  'pass.handed_to_customer': 'گاہک کو دے دیا', // not in strings-table.md; Urdu to confirm
  'pass.take_payment_first': 'پہلے پیسے لیں', // not in strings-table.md; Urdu to confirm
  'pass.other_items_not_ready': 'اس آرڈر کی باقی چیزیں ابھی تیار نہیں', // not in strings-table.md; Urdu to confirm
  'pass.tidy': 'ترتیب دیں', // ⚠️ 03b v1.0.40 KQ23-15; Urdu to confirm
  'pass.r3.next_round': "اگلا راؤنڈ", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.next_round_at': "اگلا راؤنڈ · {time}", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.priority': "{n} منٹ لیٹ", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.due_now': "اب وقت ہے · شروع کریں", // ⚠️ 03b v1.0.46 KR3-18
  'pass.r3.dish_late': "{n} منٹ سے پک رہا ہے — معمول سے زیادہ", // ⚠️ 03b v1.0.46 KR3-18
  'pass.r3.who_table': "میز تک کون لے جائے گا؟", // ⚠️ 03b v1.0.46 KR3-17
  'pass.r3.who_counter': "کون لے جائے گا؟", // ⚠️ 03b v1.0.46 KR3-17
  'pass.r3.refunded': "رقم واپس · نہ پکائیں", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.start': "شروع", // ⚠️ 03b v1.0.45 KR3-1, KR3-9: the Pass's pills in the screen's language (the KDS stays English, P1)
  'pass.r3.done': "ہوگیا", // ⚠️ 03b v1.0.45 KR3-1, KR3-9
  'pass.r3.undo': "واپس", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.paid': "ادا شدہ", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.unpaid': "ادائیگی باقی", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.order_late': "آرڈر لیٹ: وقت سے {n} منٹ زیادہ", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.waiting_pass': "پاس پر انتظار: {n} منٹ", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.ready_at': "تیار {time}", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.min': "{n} منٹ", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.of_done': "{done} / {all} ہو گئے", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.due': "باقی {amount}", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.pays_at_counter': "کاؤنٹر پر ادا کرے گا", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.offline_strip': "{station} کی اسکرین بند ہے — اس کی ڈشیں یہیں سے پکوائیں", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.no_screen_list': "{stations}: اسکرین نہیں", // ⚠️ 03b v1.0.45 KR3
  'pass.r3.own_screens_list': "{stations}: اپنی اسکرین", // ⚠️ 03b v1.0.45 KR3
  'pass.tidy_n': 'ترتیب دیں · {n}',
  'pass.handed_undo': '{identifier} گاہک کو دے دیا · واپس کریں', // not in strings-table.md; Urdu to confirm
  'pass.offline_counter': 'آف لائن — کاؤنٹر پر حوالے کریں', // not in strings-table.md; Urdu to confirm
  'pass.pickup_at': '{time} پر لینا ہے — کاؤنٹر پر \'گاہک آ گیا\' استعمال کریں', // not in strings-table.md; Urdu to confirm
  'pass.due': 'باقی — گاہک کاؤنٹر پر ادا کرے گا', // not in strings-table.md; Urdu to confirm
  'pass.due_amount': 'باقی {amount} — گاہک کاؤنٹر پر ادا کرے گا', // 03b v1.0.17; Urdu to confirm
  'pass.due_approved_by': 'باقی {amount} · {name} نے منظوری دی', // ⚠️ 03b v1.0.34 KQ19-19; Urdu to confirm
  'pass.due_approved': 'باقی {amount} · منظور شدہ', // ⚠️ 03b v1.0.34 KQ19-19; Urdu to confirm
  'pass.addition_tag': '(اضافہ)', // 03b v1.0.17; Urdu to confirm
  'pass.ready_pick_sub_bag': 'نشان والی چیزیں تیار ہو کر بیگ میں جائیں گی۔', // 03b v1.0.17; Urdu to confirm
  'pass.waiting_counter': 'کاؤنٹر پر انتظار', // 03b v1.0.17; Urdu to confirm
  'pass.all_done': 'سب تیار', // 03b v1.0.19; Urdu to confirm
  'pass.phone_order': 'فون آرڈر', // 03b v1.0.17; Urdu to confirm
  'pass.waiting_bill': 'بل کا انتظار', // not in strings-table.md; Urdu to confirm
  'pass.pickup_label': 'لینا ہے {time}', // not in strings-table.md; Urdu to confirm
  'pass.hand_at_counter': 'کاؤنٹر پر حوالے کریں', // not in strings-table.md; Urdu to confirm
  'orders.err.outside_scope': 'یہ آرڈر آپ کا نہیں', // 02b v1.0.29 QA-R2 BUG-14; Urdu to confirm
  'pass.outside_scope': 'یہ آرڈر آپ کا نہیں — کاؤنٹر پر حوالے کریں', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-1 item 2 (03b v1.0.16 §3.4 Not collected, §3.5 R8 order-level counter alert, §8): amber Pass card and the counter Ready ----
  'pass.not_collected': '{n} منٹ سے تیار — کوئی نہیں آیا', // not in strings-table.md; Urdu to confirm
  'alert.ready_to_serve.counter': 'بیگ تیار — کاؤنٹر پر حوالے کریں', // not in strings-table.md; Urdu to confirm
  'alert.ready_to_serve.counter_escalated': '{n} منٹ سے کوئی نہیں آیا — مینیجر کو بتا دیا', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-2 item 1 (03b v1.0.16 §3.10, §6.16; 01a v2.11 §6.21; D7): the Pass refresh after a point archive, "Moved from", the config status archive refusal ----
  'pass.point_retired': 'یہ پوائنٹ ختم کر دیا گیا — مینیجر سے کہیں کہ یہ ٹیبلٹ کسی اور پوائنٹ پر لگائیں', // not in strings-table.md; Urdu to confirm
  'pass.moved_from': '{point} سے منتقل', // not in strings-table.md; Urdu to confirm
  'admin_stock.problem.archive_refused': 'مینو کی تبدیلی رد ہوئی: پہلے کوئی اور پاس پوائنٹ فعال کریں۔', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-2 item 2 (03b v1.0.16 §3.4 Not collected (R3-M-9), §3.5, D8; frames ReadyTiles, TokenLate): the amber counter Ready tile and the token drawer: strings-table.md (sample 17 → {n}) ----
  'q.waiting_min': '{n} منٹ · فون',
  'v.late': '{n} منٹ سے تیار — کوئی نہیں آیا',
  // ---- 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §3.7a, §8 OR-7; D2): unpaid hand-over — Ask a manager, waiting / rejected, the request card ----
  'pass.ask_manager': 'مینیجر سے پوچھیں', // not in strings-table.md; Urdu to confirm
  'pass.waiting_manager': 'مینیجر کا انتظار…', // not in strings-table.md; Urdu to confirm
  'pass.manager_rejected': 'مینیجر نے منع کر دیا', // not in strings-table.md; Urdu to confirm
  'unpaid.already_waiting': 'مینیجر سے پہلے ہی پوچھا جا چکا ہے', // not in strings-table.md; Urdu to confirm
  'unpaid.withdraw': 'واپس لیں', // not in strings-table.md; Urdu to confirm
  'unpaid.addition': '(اضافہ)', // not in strings-table.md; Urdu to confirm
  'unpaid.approved': 'مینیجر نے اجازت دے دی — حوالے کریں', // not in strings-table.md; Urdu to confirm
  'unpaid.not_needed': 'ابھی کچھ باقی نہیں — حوالے کریں', // not in strings-table.md; Urdu to confirm
  'unpaid.refused': 'ادائیگی نہیں ہوئی — پہلے پیسے لیں یا مینیجر سے پوچھیں', // not in strings-table.md; Urdu to confirm
  'unpaid.offline': 'آف لائن — ہب واپس آنے پر مینیجر سے پوچھیں', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.card': '{identifier} بغیر ادائیگی حوالے کریں', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.lock': 'بغیر ادائیگی حوالگی کی درخواست', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.name': 'بغیر ادائیگی حوالگی', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.closed': 'اب ضرورت نہیں — بل یا آرڈر بدل گیا', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.why.due_changed': 'بل بڑھ گیا — دوبارہ پوچھیں', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.why.handed_over': 'پہلے ہی حوالے ہو چکا', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.why.order_cancelled': 'آرڈر منسوخ ہو گیا', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.why.bill_closed': 'بل ادا ہو گیا', // not in strings-table.md; Urdu to confirm
  'alert.hand_over_unpaid.why.day_closed': 'دن بند ہو گیا', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-3 item 1 (05 v1.0.35 §6.3, §6.3a, §8; 02b v1.0.25 §8 OR-5 / R6; D9): cart / Due check bill — gross and remaining payable, the cart's refusals, Print receipt again ----
  'billing.check_amounts': 'کل رقم {gross} · باقی قابلِ ادائیگی {due}', // not in strings-table.md; Urdu to confirm
  'billing.check_not_printed': 'چیک بل پرنٹ نہیں ہوا — {why}', // not in strings-table.md; Urdu to confirm
  'billing.receipt_again': 'رسید دوبارہ پرنٹ کریں', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-3 item 2 (03c v1.0.16 §3.11, §6.14, §8; 02b v1.0.25 §3.2 steps 2b, 10a, 11 (R6)): the takeaway token slip — Send · pay later's slip result, Print token ----
  'v.print': 'ٹوکن پرنٹ',
  'takeaway.slip.printing': 'پرچی پرنٹ ہو رہی ہے', // not in strings-table.md; Urdu to confirm
  'takeaway.slip.printed': 'سلپ پرنٹ ہو گئی',
  'billing.print.printed': '{printer} پر پرنٹ ہو گیا', // ⚠️ 05 v1.0.80 QA19-17: "Printed on Counter printer" was English
  'takeaway.slip.not_printed_on': 'سلپ پرنٹ نہیں ہوئی · {printer} — سلپ پرنٹ کریں',
  'takeaway.slip.not_printed': 'پرچی پرنٹ نہیں ہوئی — پرچی پرنٹ کریں', // not in strings-table.md; Urdu to confirm
  'takeaway.slip.no_printer': 'پرچی کا پرنٹر نہیں لگا — ٹوکن اسکرین پر ہے', // not in strings-table.md; Urdu to confirm
  'takeaway.slip.off': 'ٹوکن پرچی بند ہے', // not in strings-table.md; Urdu to confirm
  'errors.TAKEAWAY_SLIP_NOT_ALLOWED': 'اس آرڈر کی پرچی نہیں — ادائیگی ہو چکی، منسوخ ہے یا ٹیک اوے نہیں', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-3 01b test 119 R3-M-3 (01b v1.12 B-5, §5.1c): the hand-over-unpaid label and the role editor's out-of-date banner ----
  'perm.hand-over-unpaid': 'بغیر ادائیگی آرڈر حوالے کرنے کی اجازت دینا', // not in strings-table.md; Urdu to confirm
  // [08d P0.5] 08d row B-1: the five inventory permissions (owner ruling G-2); draft, no Urdu frame for 08d
  'perm.receive-stock': 'اسٹاک وصول کرنا', // not in strings-table.md; Urdu to confirm
  'perm.record-waste': 'ضائع شدہ مال درج کرنا', // not in strings-table.md; Urdu to confirm
  'perm.count-inventory': 'انوینٹری گننا', // not in strings-table.md; Urdu to confirm
  'perm.close-daily-sheet': 'روزانہ شیٹ بند کرنا', // not in strings-table.md; Urdu to confirm
  'perm.reverse-inventory-entry': 'اسٹاک کی انٹری واپس کرنا', // not in strings-table.md; Urdu to confirm
  'roles.by_screen': 'انوینٹری اسکرین سے ملتا ہے', // Urdu to confirm
  'roles.by_screen_help': 'یہ حق دینے کے لیے ڈیوائسز میں ٹیبلٹ پر انوینٹری چنیں۔', // Urdu to confirm
  // ⚠️ Changed by 13 v1.0 (row B-1) / 12 v1.3 (row B-1)
  'perm.edit-customer': 'کسٹمر میں تبدیلی',
  'perm.blacklist-customer': 'کسٹمر کو بلیک لسٹ کرنا',
  'perm.dispatch-delivery': 'رائیڈر کے ساتھ ڈلیوری بھیجنا',
  'perm.deliver-orders': 'آرڈر پہنچانا (رائیڈر)',
  'perm.settle-rider-cash': 'رائیڈر کا کیش حساب',
  'perm.pause-delivery-area': 'ڈیلیوری کا علاقہ روکیں',
  'perm.close-bill-system-only': 'فائنل بل بنائیں (ٹیکس اتھارٹی کو نہیں بھیجا جاتا)',
  'perm.fiscalize-invoice-later': 'فائنل بل بعد میں ٹیکس اتھارٹی کو بھیجیں',
  'roles.out_of_date': 'یہ ایپ پرانی ہے — رولز بدلنے کے لیے دوبارہ لوڈ کریں', // not in strings-table.md; Urdu to confirm
  'roles.out_of_date_body': 'اس رول میں ایسی اجازت ہے جو ایپ کا یہ ورژن نہیں جانتا۔ ابھی محفوظ کرنے سے وہ ہٹ سکتی ہے۔', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-4 item 3 (02b v1.0.25 §8; 05 v1.0.35 §6.3a, §8): the takeaway cart footer's own line sum is labelled "Items" ----
  'cart.items_label': 'آئٹم', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §3.2 step 2b, §6.14, §8 Phone and pickup (R4)): the takeaway cart's pickup chips, its range and refusals, Kitchen times it for ----
  'c.pickup': 'کب لیں گے',
  'c.times_pickup_bad': 'تیار ہونے کا وقت دیکھنے کے لیے لینے کا وقت ٹھیک کریں',
  'c.pick_now': 'ابھی',
  'c.pick_15': '\u2066+15\u2069 منٹ', // ⚠️ 02b v1.0.33 QR3-3 (QA-R3 BUG-8): "+15" as an LTR isolate (the "+" stays before the number), short enough to show whole
  'c.pick_30': '\u2066+30\u2069 منٹ', // ⚠️ 02b v1.0.33 QR3-3 (QA-R3 BUG-8): "+15" as an LTR isolate (the "+" stays before the number), short enough to show whole
  'c.pick_45': '\u2066+45\u2069 منٹ', // ⚠️ 02b v1.0.33 QR3-3 (QA-R3 BUG-8): "+15" as an LTR isolate (the "+" stays before the number), short enough to show whole
  'c.pick_time': 'وقت…',
  'c.ready_later': 'کچن اس وقت کیلئے بنائے گا',
  'c.pick_range': 'لینے کا وقت {from} سے {to} تک', // not in strings-table.md; Urdu to confirm
  'c.pick_err.passed': 'یہ وقت گزر چکا ہے', // QA-R2 BUG-17; Urdu to confirm
  'c.pick_err.too_early': 'بہت جلدی — سب سے پہلے {t} پر لے سکتے ہیں', // not in strings-table.md; Urdu to confirm
  'c.pick_err.after_day_end': 'بہت دیر — دن {t} پر ختم ہوتا ہے', // not in strings-table.md; Urdu to confirm
  'c.pick_err.other_day': 'یہ وقت کسی اور کاروباری دن کا ہے — آج کا وقت چنیں', // not in strings-table.md; Urdu to confirm
  'c.pick_err.no_time_left': 'آج لینے کا کوئی وقت باقی نہیں — ابھی چنیں، یا پہلے دن بند کریں', // not in strings-table.md; Urdu to confirm
  'queue.why.PICKUP_TIME_INVALID': 'لینے کا وقت ممکن نہیں تھا', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-5 item 2 (02b v1.0.25 §6.6, §8 02b-R4-3; 03a v1.2.11 PK-5; D1): Customer is here on a pickup token (BoostOrder) ----
  'v.here': 'گاہک آ گیا — ابھی بنائیں', // not in strings-table.md; Urdu to confirm
  'v.here_done': 'کچن اب بنا رہا ہے', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK BR-1 (02b v1.0.25 §6.16): after Customer is here, the planned ready time beside the struck-through promise ----
  'q.ready_planned': 'تقریباً {t} تک تیار', // not in strings-table.md; Urdu to confirm
  // ---- 02b-TK L-CLIENT-6a (kiosk home fidelity; strings-table.md) ----
  'm.min': '{n} منٹ',
  'c.ready_by_sub': 'گاہک کو بتائیں',
  'c.counter': 'کاؤنٹر سے',
  'c.kitchen': 'کچن سے',
  'c.times_none': 'ہب واپس آنے پر وقت دکھے گا',
  'c.note_add': 'نوٹ لکھیں',
  'c.note_edit': 'نوٹ بدلیں',
  't.print': 'دوبارہ پرنٹ',
  // ---- 02b-TK L-CLIENT-6b (frames Token*, Pay*, ItemSheet*, DealSheet, HeldDrawer, CustomerDisplay, PersonMenu; Urdu drafts in urdu-todo.md) ----
  'h.title': 'اس کاؤنٹر پر ہولڈ',
  'h.resume': 'جاری رکھیں',
  'h.discard': 'ختم کریں',
  'h.at': '{time} پر ہولڈ',
  'h.not_kitchen': 'ہولڈ آرڈر کچن میں نہیں گئے۔ بھیجنے کیلئے جاری رکھیں۔',
  'h.empty': 'اس کاؤنٹر پر کچھ ہولڈ نہیں',
  'is.size': 'سائز',
  'is.pick': '{n} چنیں',
  'is.up_to': '{n} تک چنیں',
  'is.any': 'جتنے چاہیں',
  'is.each': 'فی عدد',
  'is.weight': 'وزن',
  'is.steps': '{n} گرام کے حساب سے',
  'is.weigh_later': 'بعد میں تولیں — قیمت تولنے کے بعد',
  'is.turned_off': 'کچن نے بند کر دیا',
  'is.note_ph': 'کچن کیلئے نوٹ ({n})',
  'is.qty': 'تعداد',
  'is.save': 'تبدیلیاں محفوظ کریں',
  'is.min': '{n} منٹ',
  'is.ready_now': 'ابھی تیار',
  'is.ready_by': '{t} تک تیار',
  'is.station_busy': '{station} اسٹیشن مصروف',
  'is.station_full': '{station} اسٹیشن بھرا ہوا',
  'is.in_deal': 'اس ڈیل میں',
  'is.part_pick': '{n}× — ایک چنیں',
  'c.add_delta': '{token} کا تیار وقت:',
  'v.late_chip': 'دیر',
  'v.hurry': 'کچن کو جلدی',
  'v.print_slip': 'پرچی پرنٹ کریں',
  'tr.title': 'ٹوکن سے ہٹائیں',
  'tr.can_remove': 'ہٹایا جا سکتا ہے',
  'tr.void_mgr': 'void کیلئے مینیجر چاہیے',
  'tr.void_ok': 'void ہو سکتا ہے',
  'tr.void_chip': 'Void · منظوری',
  'tr.void': 'Void',
  'tr.bill': 'بل {from} سے {to} ہو جائے گا۔ ابھی ادا نہیں ہوا، اس لیے کچھ واپس نہیں۔',
  'tr.bill_paid': 'بل {from} سے {to} ہو جائے گا۔ {paid} ادا ہو چکے — بل سے {back} واپس کریں۔',
  'tr.go': '{n} {item} ہٹائیں',
  'tr.go_n': '{n} آئٹم ہٹائیں',
  'tr.keep': 'رہنے دیں',
  // ⚠️ 05 v1.0.67 SM-8
  'p.wallet_ok': 'ادائیگی موصول ہوئی؟',
  'p.wallet_hint': 'ادائیگی پہنچنے کی تصدیق کریں، پھر اس کی ٹرانزیکشن آئی ڈی لکھیں۔',
  'p.wallet_ref': 'ٹرانزیکشن آئی ڈی',
  'p.card_hint': 'کارڈ کاؤنٹر پر لیا جاتا ہے',
  'shell.manager.title': 'مینیجر ٹولز',
  'opt.add': 'آرڈر میں ڈالیں',
  'opt.kitchen_note': 'کچن کیلئے نوٹ',
  // ⚠️ 02b v1.0.46 DN-B50 (QA12-18)
  'opt.kitchen_note_edit': 'کچن کیلئے نوٹ بدلیں',
  'opt.note_saved': 'نوٹ: “{note}”',
  'opt.choose': '{n} چنیں',
  'opt.up_to': '{n} تک',
  'opt.choose_missing': '{group} میں {n} چنیں',
  'menu.not_available': 'دستیاب نہیں',
  'weight.after_weighing': 'قیمت تولنے کے بعد',
  'weight.now': 'ابھی وزن لکھیں',
  'weight.later': 'بعد میں تولیں',
  'weight.later_note': '“وزن باقی” کے ساتھ ڈال دیا۔ بل سے پہلے کیشیئر یا مینیجر وزن لکھے گا۔',
  'stage.sent_back': 'واپس بھیجا',
  'order.toast.boosted': 'کچن کو جلدی کا کہہ دیا',
  'stage.badge.removed': 'ہٹا دیا',
  'send.sending': 'کچن کو بھیج رہے ہیں…',
  'billing.bill.load_failed': 'بل لوڈ نہیں ہوا۔',
  // ⚠️ 05 v1.0.101 FB-8 / v1.0.103 FB-12
  'billing.final.bill': 'فائنل بل',
  'billing.final.sub_verify': 'تصدیق باقی · رسید پرنٹ',
  // ⚠️ 05 v1.0.103 FB-13 (1)
  'billing.final.asked': 'فائنل بل کے لیے مینیجر سے پوچھا ہے۔ ان کی ہاں پر بل بند ہو گا۔',
  'billing.final.refused': 'مینیجر نے فائنل بل سے انکار کیا۔ ٹیکس آفس والے فائنل سے بند کریں۔',
  'billing.final.with': 'فائنل {authority} کے ساتھ',
  'billing.final.no_code': 'اس ادائیگی کا {authority} کوڈ نہیں ہے',
  // ⚠️ 05 v1.0.103 FB-13c
  'billing.final.send_to': '{authority} کو بھیجیں',
  'billing.final.sent_to': '{authority} کو بھیج دیا',
  'billing.final.send_asked': 'یہ بل {authority} کو بھیجنے کے لیے مینیجر سے پوچھا ہے۔',
  'billing.final.send_refused': 'مینیجر نے انکار کیا۔ بل صرف سسٹم میں رہے گا۔',
  'billing.final.send_failed': '{authority} کو نہیں بھیجا گیا۔ دوبارہ کوشش کریں۔',
  'billing.closed_empty': 'بند · کچھ بل نہیں · پیسے واپس',
  'billing.check_printed_toast': 'چیک بل پرنٹ ہو گیا',
  'billing.no_printer': 'بل کا پرنٹر نہیں لگا — گاہک کو اسکرین دکھائیں',
  'billing.total_changed': 'کل رقم {amount} ہو گئی — دیکھ کر دوبارہ بند کریں',
  // 05 v1.0.37 §9 / §8 (QA-R2): Urdu to confirm
  // ⚠️ 05 v1.0.41 DB-2 (lane A2): Urdu drafts, review in docs/plans/05-urdu-todo.md
  'errors.PAYMENT_MODE_TAX_NOT_SET': 'اس ادائیگی کے طریقے کا ٹیکس ریٹ ابھی نہیں لگا — مالک سے لگوائیں، یا کوئی اور طریقہ چنیں',
  'billing.mode_tax_rate': 'ٹیکس ریٹ %',
  'billing.mode_tax_rate_unset': 'ٹیکس ریٹ لگائیں — اس کے بغیر یہ طریقہ ادائیگی نہیں لے سکتا۔',
  'billing.err.tax_rate': '0 سے 100 تک فیصد لکھیں، جیسے 16 یا 5.5۔',
  'billing.field.tax_rates': 'ادائیگی کے طریقے کا ٹیکس ریٹ',
  'errors.BILL_DUE_CHANGED': 'بل بدل گیا — اب {amount}۔ کچھ نہیں لیا گیا؛ رقم دیکھ کر دوبارہ لیں',
  'p.bill_changed': 'بل بدل گیا — اب {amount}',
  'p.split_of': 'حصہ {k} از {n}',
  'p.split_more': 'اس بل پر {amount} اور',
  'pad.maybe_in': 'یہ ادائیگی شاید پہلے ہی ہو چکی ہے — دوبارہ لینے سے پہلے ادائیگیاں دیکھیں',
  'tables.toast.needs_hub': 'ہب چاہیے',
  'billing.check_sent': 'چیک بل {printer} پر بھیج دیا',
  'billing.print.reprint_sent': 'دوبارہ پرنٹ {printer} پر بھیج دیا',
  'errors.INVOICE_NOT_FOUND': 'یہ انوائس نہیں ملی',
  'contact.title': 'گاہک کا رابطہ',
  'contact.logged': 'یہ دیکھنا درج ہوتا ہے',
  'request.find_approver': 'انتظار — مینیجر کو ڈھونڈیں',
  'order.takeaway': 'ٹیک اوے',
  'order.parking': 'پارکنگ',
  'tables.changed': 'یہ میز بدل گئی — تازہ کر دیا',
  'alerts.screen.dine_in': 'میزیں',
  'alerts.screen.takeaway': 'ٹیک اوے',
  'alerts.screen.parking': 'پارکنگ',
  'alerts.screen.cashier': 'کیش ڈیسک',
  'alerts.screen.pass': 'پاس',
  'alerts.screen.manager': 'مینیجر ٹولز',
  'alerts.screen.inventory': 'انوینٹری', // [08d P0.5] 05a v1.0.6 D-1 (owner ruling G-2); not in strings-table.md; Urdu to confirm
  'alerts.screen.delivery': 'ڈیلیوری', // ⚠️ 12 v1.4 (05a v1.0.15 row S-1); Urdu to confirm
  'alerts.device.tablet': 'ٹیبلٹ',
  'alerts.device.cashier_kiosk': 'کیشیئر کیوسک',
  'alerts.device.phone': 'فون',
  'alerts.live': 'لائیو',
  'alerts.hub_offline': 'ہب بند ہے',
  // ⚠️ 02b v1.0.32 QO-2 (owner R3-1, BUG-3): the kiosk's own screen when it boots without the hub
  'offline_boot.title': 'ہب سے رابطہ نہیں ہو رہا',
  'offline_boot.orders': '{n} آرڈر اس ڈیوائس پر محفوظ ہیں اور ہب واپس آنے پر بھیج دیے جائیں گے',
  'offline_boot.orders_one': '1 آرڈر اس ڈیوائس پر محفوظ ہے اور ہب واپس آنے پر بھیج دیا جائے گا',
  'offline_boot.none': 'اس ڈیوائس پر کچھ بھیجنے کے لیے باقی نہیں',
  'offline_boot.signin': 'ہب کے جواب دیتے ہی سائن ان خود کھل جائے گا۔',
  'alerts.more_new': '{n} اور نئے',
  'alerts.stack_waiting': '+{n} انتظار میں',
  'alerts.band_empty': 'نئے الرٹ یہاں دکھیں گے', // ⚠️ 01d v1.3.41 QA26-3
  // ⚠️ 01d v1.3.41 QA26-5
  'alerts.waiting_for_one': '{name} کا انتظار',
  'alerts.waiting_for_two': '{a} یا {b} کا انتظار',
  'alerts.waiting_for_many': '{a}، {b} یا {n} اور کا انتظار',
  'alerts.waiting_for_none': 'مینیجر کے سائن ان کا انتظار',
  'alerts.open_inbox': 'اِن باکس کھولیں',
  'alerts.signin.who': 'کون سائن اِن کر رہا ہے؟',
  'alerts.signin.pick': 'اپنا نام دبائیں، پھر اپنا PIN۔',
  'alerts.signin.submit': 'سائن اِن',
  'alerts.signin.pin_for': '{name}، اپنا PIN لکھیں',
  'alerts.signin.none': 'ابھی یہاں کوئی سائن اِن نہیں کر سکتا۔',
  'alerts.signin.retry': 'ابھی دوبارہ کوشش کریں',
  'alerts.signin.offline': 'ہب سے رابطہ نہیں — دوبارہ کوشش ہو رہی ہے…',
  'alerts.signin.active': '{name} اس ڈیوائس پر سائن اِن ہے۔ لینے کیلئے اپنا PIN دوبارہ لکھیں۔',
  'alerts.sign_out_short': 'سائن آؤٹ',
  'answer.back': 'واپس',
  'answer.pin_not_kept': 'آپ کا PIN محفوظ نہیں رکھا جاتا۔',
  'answer.not_saved': 'محفوظ نہیں ہوا · دوبارہ کوشش کریں', // ⚠️ 01d v1.3.32 QA21-22
  'answer.error.offline': 'ہب سے رابطہ نہیں — دوبارہ کوشش کریں۔',
  'answer.error.failed': 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔',
  'answer.error.internal': 'یہ جواب لاگو نہیں ہو سکا — ہب میں خرابی آئی۔ درخواست ابھی انتظار میں ہے؛ کچھ نہیں بدلا۔',
  'answer.error.busy': 'مصروف — دوبارہ کوشش کریں۔',
  'staff.locked': 'لاک',
  'send.token': 'ٹوکن',
  'send.sent': 'بھیج دیا',
  // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-32): the Sent dialog's held lines
  'send.held_after': '{n} {name} رُکے · کڑاہی کے بعد',
  'send.held': '{n} {name} رُکے',
  'send.done': 'ہو گیا',
  'send.new_takeaway': 'نیا ٹیک اوے',
  'send.not_yet': 'ابھی نہیں گیا',
  'send.time_updated': 'وقت بدل گیا: {item} {time}',
  'cart.empty': 'آئٹم ڈالنے کیلئے دبائیں',
  'cart.items': '{n} آئٹم',
  'cart.fix_first': 'پہلے {n} آئٹم ٹھیک کریں',
  'cart.cant_send': '{n} آئٹم نہیں جا سکتا — پہلے ٹھیک کریں',
  'cart.times_later': 'بھیجنے پر وقت طے ہوگا',
  'cart.prob.only_left': 'صرف {n} باقی',
  'cart.prob.station_paused': 'کچن اسٹیشن رکا ہوا ہے',
  'cart.prob.set_to': '{n} کر دیں',
  'day.not_started': 'دن شروع نہیں ہوا',
  'day.start': 'دن شروع کریں',
  'day.started': 'دن شروع ہو گیا',
  'day.start_failed': 'دن شروع نہیں ہوا — دوبارہ کوشش کریں',
  'day.ask_manager': 'مینیجر سے دن شروع کروائیں۔ آپ کا آرڈر محفوظ ہے۔',
  'menu.here': '{n} یہاں',
  'draft.back': 'آپ کا نہ بھیجا آرڈر واپس آ گیا',
  'draft.kept_since': '{time} سے اس اسکرین پر رکھا ہے',
  'held.title': 'اس اسکرین پر ہولڈ',
  'held.resume': 'جاری رکھیں',
  'held.discard_ask.title': 'یہ رکا ہوا آرڈر پھینک دیں؟', // ⚠️ R-5 (owner; QA R3-12)
  'held.discard_ask.body': "{items}۔ یہ کچن میں نہیں گیا، اور واپس نہیں آ سکے گا۔",
  'held.discard': 'ختم کریں',
  'queue.in_log': 'نہیں گیا — قطار کا لاگ دیکھیں',
  'queue.title': 'نہیں گیا',
  'tr.pick': 'جو ہٹانا ہے وہ چنیں',
  // ---- end L-CLIENT-6b ----
  // ---- ⚠️ 02b v1.0.33 QR3-3 (owner 2026-11-28 QA-R3, BUG-8): the staff screens' leftover English (PIN pad, queue and
  // send toasts, alerts, the takeaway rail, Test alert, Devices); Urdu to confirm. Menu names stay data. ----
  'pin.label': 'PIN',
  'pin.digits': '{n} ہندسے',
  'alerts.slip_late': 'تقریباً {n} منٹ دیر',
  'pin.delete': 'مٹائیں',
  'pin.submit': 'داخل کریں',
  'alert.request_result.card': 'درخواست کا جواب آ گیا · {table}',
  'alert.request_result.lock': 'درخواست کا جواب آ گیا · {table}',
  'alert.request_result.approved': 'درخواست منظور · {table}',
  'alert.request_result.rejected': 'درخواست رد · {table}',
  'alert.request_result.withdrawn': 'آپ نے درخواست واپس لے لی · {table}',
  'alert.request_result.obsolete': 'درخواست بند · {table}',
  'alert.request_result.overridden': 'درخواست کا فیصلہ بدل دیا گیا · {table}',
  'alert.pin_use_failed.card': 'آپ کا PIN {device} پر لکھا گیا اور جواب نہیں گیا',
  'alert.pin_use_failed.lock': 'آپ کا PIN {device} پر استعمال ہوا',
  'alert.approval_receipt.card': 'آپ نے درخواست کا جواب دیا · {table} · {requester}',
  'alert.approval_receipt.lock': 'آپ نے درخواست کا جواب دیا · {table}',
  'alert.answered_on_requester_device.card': 'آپ نے {table} کی درخواست کا جواب {device} پر دیا',
  'alert.answered_on_requester_device.lock': 'آپ نے {device} پر درخواست کا جواب دیا',
  'alert.no_approver.card': 'ابھی کوئی درخواست منظور نہیں کر سکتا',
  'alert.device_waiting.card': 'ایک ڈیوائس منظوری کی منتظر ہے',
  'alert.device_waiting.lock': 'ڈیوائس منتظر ہے',
  'alerts.unknown.request': '{table} · درخواست · {requester}',
  'alerts.unknown.alert': '{table} · الرٹ · {requester}',
  'alerts.kind_fallback': 'درخواست',
  'alerts.closed.rejected': '{name} نے {time} پر رد کیا',
  'alerts.closed.closed': 'بند',
  'alerts.result.approved': 'منظور',
  'alerts.result.rejected': 'رد',
  'alerts.result.approved_by': '{name} نے منظور کیا',
  'alerts.result.rejected_by': '{name} نے رد کیا',
  'alerts.open_elsewhere': 'اسے {screen} والی ڈیوائس پر کھولیں',
  'shell.tab_removed': 'یہ اسکرین اس ڈیوائس سے ہٹا دی گئی',
  'alerts.empty': 'ابھی آپ کے لیے کچھ نہیں۔',
  'alerts.for_group': '{name} کے لیے · {n} · کوئی ڈیوائس نہیں',
  'bind.someone': 'کوئی',
  'alerts.signin.not_paired': 'یہ ڈیوائس ہب سے جڑی نہیں۔ پہلے جوڑیں۔',
  'alerts.sign_out': '{name} — سائن آؤٹ',
  'alerts.device.kds': 'کچن اسکرین',
  'alerts.empty_sub': 'نئے الرٹ یہاں اور بینر میں آتے ہیں۔',
  'alerts.offline_since': 'ہب سے رابطہ نہیں — دوبارہ کوشش کریں۔ فہرست {time} کی ہے۔',
  'alerts.load_more': 'مزید دکھائیں',
  'alerts.new': 'نیا',
  'alerts.min': 'منٹ',
  'alerts.days': '{n} دن',
  'alerts.replaced': 'یہ صفحہ کسی اور ٹیب یا اسکرین پر کھلا ہے۔',
  'alerts.use_here': 'یہاں استعمال کریں',
  'alerts.no_approver_clears': 'کسی منظور کرنے والے کے سائن اِن پر ختم ہو جائے گا',
  'alerts.closed.day_closed': 'بند: دن بند ہو گیا',
  'alerts.closed.shift_closed': 'بند: شفٹ بند ہو گئی',
  'test.send_to': 'کسے بھیجیں',
  'test.point_off': 'پوائنٹ: پوائنٹ بننے کے بعد دستیاب۔',
  'test.summary': 'ٹیسٹ الرٹ جائے گا',
  'test.send': 'ٹیسٹ بھیجیں',
  'test.after': 'آپ دیکھیں گے کہ یہ کب پہنچا اور کس ڈیوائس پر دیکھا گیا۔',
  'test.title': 'ٹیسٹ الرٹ بھیجیں',
  'test.person': 'شخص',
  'test.team': 'ٹیم',
  'test.device': 'ڈیوائس',
  'test.point': 'پوائنٹ',
  'test.direct': 'براہِ راست ماتحت',
  'test.whole': 'پوری ٹیم',
  'test.team_of': '{name} کی ٹیم',
  'test.this_device': 'یہ ڈیوائس',
  'test.person_sub': 'ان کی ڈیوائسیں، یا ان کے لیڈ کا ٹیبلٹ اگر ان کی کوئی نہیں',
  'test.not_found': 'نہیں ملا — فہرست دوبارہ لوڈ کریں۔',
  'test.denied': 'آپ ٹیسٹ الرٹ نہیں بھیج سکتے۔',
  'order.dinein_hint': 'ڈائن اِن نقشے پر ٹیبل سے شروع ہوتا ہے۔',
  'order.takeaway.sub': 'دونوں اختیاری۔ ٹوکن بھیجنے کے بعد ملتا ہے۔',
  'order.takeaway.name': 'گاہک کا نام',
  'order.takeaway.phone': 'فون',
  'order.takeaway.phone_err': '10 سے 13 ہندسے لکھیں',
  'order.takeaway.skip': 'چھوڑیں',
  'order.takeaway.next': 'آگے',
  'order.parking.plate': 'گاڑی کا نمبر',
  'order.parking.plate_hint': 'ضروری · انگریزی حروف',
  'order.parking.type': 'گاڑی کی قسم',
  'order.parking.small': 'چھوٹی گاڑی',
  'order.parking.sedan': 'سیڈان',
  'order.parking.large': 'بڑی',
  'send.not_yet_sub': 'ہب واپس آنے پر چلا جائے گا۔ ٹوکن بھیجنے کے بعد۔',
  'send.new_parking': 'نئی پارکنگ',
  'send.queued_sent': 'ٹیک اوے بھیج دیا',
  'queue.sub': 'جو اس اسکرین نے بھیجنا چاہا اور ہب نے نہیں لیا۔',
  'queue.signed_out': 'نہیں گیا: {name} سائن آؤٹ ہو گئے تھے',
  'queue.changed': 'نہیں گیا: ٹیبل بدل چکی تھی',
  'queue.send_again_as': '{name} کے نام سے دوبارہ بھیجیں',
  'queue.copy': 'نئے آرڈر میں نقل کریں',
  'queue.discard': 'ختم کریں',
  'queue.waiting': '{n} بھیجنے کے منتظر',
  'order.toast.sent': 'بھیج دیا',
  'order.toast.queued': 'ابھی نہیں گیا — ہب واپس آنے پر جائے گا',
  'order.toast.time_updated': 'وقت بدل گیا',
  'order.toast.served': 'پیش کر دیا',
  'order.toast.sent_back': 'واپس بھیجا · {time} پر تیار',
  'order.toast.comp_asked': 'کمپ مانگا — منظوری کا انتظار',
  'order.toast.refilled': 'دوبارہ بھرا · اب {n}',
  'order.toast.all_sent': 'سب بھیج دیا',
  'order.toast.some_not_sent': '{n} نہیں گئے — قطار کا لاگ دیکھیں',
  'queue.reloaded': 'نہیں گیا: یہ اسکرین دوبارہ شروع ہوئی',
  'queue.too_old': 'نہیں گیا: بہت دیر انتظار کیا',
  'queue.refused': 'نہیں گیا: {reason}',
  'queue.sent_card_sub': '{time} پر قطار میں لگا · ٹوکن پکاریں',
  'queue.ok': 'ٹھیک ہے',
  'queue.why.ITEM_SOLD_OUT': '{item} ختم ہو گیا',
  'queue.why.ITEM_UNAVAILABLE': '{item} دستیاب نہیں',
  'queue.why.ITEM_OUT_OF_HOURS': '{item} ابھی نہیں ملتا',
  'queue.why.STATION_PAUSED': 'کچن کا ایک اسٹیشن رکا ہوا ہے',
  'queue.why.BUSINESS_DAY_NOT_OPEN': 'دن شروع نہیں ہوا',
  'queue.why.MENU_ITEM_NOT_FOUND': 'ایک آئٹم اب مینیو پر نہیں',
  'queue.why.DEAL_NOT_FOUND': 'ایک ڈیل اب مینیو پر نہیں',
  'queue.why.OPTION_CHOICE_INVALID': 'ایک آئٹم کے انتخاب بدل گئے',
  'queue.why.ORDER_ITEM_ID_IN_USE': 'یہ کسی اور آرڈر سے ٹکرا گیا',
  'queue.why.ORDER_NOT_FOUND': 'آرڈر اب کھلا نہیں',
  'queue.why.ORDER_BILLED': 'بل پہلے ہی بند ہو چکا',
  'queue.why.ITEM_WRONG_STAGE': 'آئٹم پیش کرنے کے لیے تیار نہیں تھا',
  'queue.why.TABLE_NEEDS_CLEANING': 'ٹیبل صاف ہونی ہے',
  'queue.why.TABLE_ALREADY_LOCKED': 'ٹیبل پر کوئی اور آرڈر لے رہا ہے',
  'queue.why.TABLE_NO_ORDERS': 'ٹیبل پر کوئی آرڈر نہیں',
  'queue.why.TABLE_HAS_OPEN_ORDERS': 'پہلے بل ادا ہونا ہے',
  'queue.why.PERMISSION_DENIED': 'اس شخص کو اجازت نہیں',
  'queue.why.VALIDATION_FAILED': 'آرڈر مکمل نہیں تھا',
  'queue.why.other': 'ہب نے نہیں لیا',
  'queue.item': 'ایک آئٹم',
  'queue.copied': 'نقل ہو گیا',
  'queue.copy_failed': 'نقل اس اسکرین پر نہیں رکھی جا سکی',
  'orders.abandoned': 'چھوڑا ہوا',
  'orders.ready': 'تیار {n}/{m}',
  'orders.promise': 'وعدہ',
  'orders.from_date': '{date} سے',
  'orders.no_tap': '{n} گھنٹے سے کچن کا کوئی ٹیپ نہیں',
  'orders.stage_gap': 'ٹیک اوے کے لیے کچن کے مرحلے ابھی نہیں آتے: لائنیں پیش / پیش نہیں دکھاتی ہیں۔',
  'orders.served': 'پیش کر دیا',
  'orders.not_served': 'پیش نہیں ہوا',
  'billing.report.nav': 'رپورٹیں',
  'devices.title': 'ڈیوائسیں',
  'devices.group.waiting': 'منتظر',
  'devices.group.kitchen': 'کچن',
  'devices.group.personal': 'ذاتی',
  'devices.group.counter': 'کاؤنٹر',
  'devices.group.floor': 'فلور',
  'devices.group.pass': 'پاس',
  'devices.group.back_office': 'دفتر',
  'devices.needs_review': 'جانچ ضروری',
  'devices.warn.none': 'کوئی اسکرین ہب ایڈمن نہیں کھول سکتی',
  'devices.warn.one': 'صرف ایک اسکرین ہب ایڈمن کھول سکتی ہے — ایک بیک اپ جوڑیں',
  'devices.hw.order_taker': 'آرڈر لینے والا ٹیبلٹ',
  'devices.hw.tablet': 'ٹیبلٹ',
  'devices.hw.cashier_kiosk': 'کیشیئر کیوسک',
  'devices.hw.kds': 'کچن اسکرین',
  'devices.hw.phone': 'فون',
  'devices.hw.unknown': 'ڈیوائس',
  'devices.everyone': 'سب',
  'devices.approve': 'منظور کریں',
  'devices.edit': 'بدلیں',
  'devices.reload': 'دوبارہ لوڈ کریں',
  'devices.empty': 'ابھی کوئی ڈیوائس نہیں',
  'devices.load_failed': 'ڈیوائسیں لوڈ نہیں ہو سکیں۔',
  'devices.save': 'محفوظ کریں',
  'devices.form.code': 'ڈیوائس پر دکھایا گیا کوڈ',
  'devices.form.code_hint': 'وہ کوڈ لکھیں جو آپ ڈیوائس پر دیکھ رہے ہیں۔',
  'devices.form.name': 'نام',
  'devices.form.hardware': 'ہارڈویئر',
  'devices.form.access': 'کون سائن اِن کر سکتا ہے',
  'devices.form.listed': 'چنے ہوئے لوگ',
  'devices.form.people': 'لوگ',
  // ⚠️ 05a v1.0.14 HA-9 (QA28 #6): device names stay in English (as on the hub page)
  'devices.suggest.counter': 'Counter {n}',
  'devices.suggest.tablet': 'Tablet {n}',
  'devices.suggest.phone': "{name}'s phone",
  'devices.suggest.kds': 'Kitchen screen · {station}',
  'devices.suggest.kds_none': 'Kitchen screen',
  'devices.form.dropped_phone': '{screens} فون پر دستیاب نہیں — ہٹا دیا گیا۔',
  'devices.form.dropped_tablet': '{screens} ٹیبلٹ پر دستیاب نہیں — ہٹا دیا گیا۔',
  'devices.form.dropped_cashier_kiosk': '{screens} کیشیئر کیوسک پر دستیاب نہیں — ہٹا دیا گیا۔',
  'devices.form.fell_back': 'اس کی معمول کی اسکرینیں چن لی گئیں۔',
  'devices.form.screens': 'اسکرینیں',
  'devices.form.point': 'پاس پوائنٹ',
  'devices.form.station': 'اسٹیشن',
  'devices.form.pick': 'چنیں',
  'devices.err.generic': 'محفوظ نہیں ہوا۔ خانے دیکھ کر دوبارہ کوشش کریں۔',
  'devices.err.network': 'ہب تک رسائی نہیں ہوئی۔ دوبارہ کوشش کریں۔',
  'devices.err.signed_out': 'دوبارہ سائن اِن کریں۔',
  'devices.err.DEVICE_ACCESS_SELF': 'اس ڈیوائس پر آپ کی رسائی ختم ہو جائے گی',
  'devices.err.PAIRING_REQUEST_NOT_FOUND': 'اس کوڈ کی کوئی منتظر درخواست نہیں۔',
  'devices.err.STATION_NOT_FOUND': 'وہ اسٹیشن اب نہیں رہا۔',
  'devices.err.STAFF_NOT_FOUND': 'ان میں سے ایک شخص اب نہیں رہا۔',
  'devices.err.POINT_NOT_FOUND': 'وہ پوائنٹ اب نہیں رہا۔',
  'devices.err.DEVICE_NOT_FOUND': 'وہ ڈیوائس اب نہیں رہی۔',
  'devices.err.PERMISSION_DENIED': 'یہ ڈیوائس ڈیوائسیں نہیں سنبھال سکتی۔',
  // ---- end QA-R3 ----
  // ---- 05 v1.0.46 DESK fix 3 (DU-43: the Money trail's reason labels; draft Urdu, docs/plans/05-urdu-todo.md) ----
  'billing.comp_remove.reason.comped_by_mistake': 'غلطی سے مفت کیا',
  'billing.comp_remove.reason.wrong_line': 'غلط آئٹم',
  'billing.comp_remove.reason.other': 'دیگر',
  'billing.pay_remove.reason.wrong_mode': 'غلط ادائیگی کی قسم',
  'billing.pay_remove.reason.wrong_amount': 'غلط رقم',
  'billing.pay_remove.reason.customer_changed': 'گاہک نے ارادہ بدل لیا',
  'billing.pay_remove.reason.other': 'دیگر',
  'billing.pay_remove.reason.own_payment': 'اپنی ادائیگی',
  'billing.pay_remove.own_row': '{name} نے ہٹائی (اپنی ادائیگی)',
  'billing.report.credit_reason.wrong_item_billed': 'غلط آئٹم بل میں',
  'billing.report.credit_reason.wrong_payment_mode': 'غلط ادائیگی کی قسم',
  // ⚠️ 12 v1.6 (QA) R3-13 (2): رپورٹ اسکرین — رائیڈر اور کھلی ڈیلیوری (05 DZ-4)
  // ⚠️ 05 DZ-7 (owner D-4 2026-12-21): ڈیلیوری چارجز اپنی لائن میں، آئٹم سیل میں نہیں
  'billing.report.delivery_charges': 'ڈیلیوری چارجز',
  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21)
  'billing.report.returns': 'واپسیاں · {count}',
  'billing.report.returns_by': 'منظوری {name} · {count}',
  'billing.report.returns_approved': 'منظوری {names}',
  'billing.report.riders': 'رائیڈر',
  'billing.report.rider.floats_out': 'کھلے پیسے دیے',
  'billing.report.rider.floats_back': 'کھلے پیسے واپس',
  'billing.report.rider.cod': 'دروازے پر وصول',
  'billing.report.rider.short_loss': 'کمی (نقصان)',
  'billing.report.rider.short_owed': 'کمی (واجب)',
  'billing.report.rider.repaid': 'واجب ادا',
  'billing.report.rider.written_off': 'واجب معاف',
  'billing.report.rider.extra': 'زائد',
  'billing.report.rider.trips': 'چکر {trips} · پہنچائے {delivered} · واپس {back}',
  'billing.report.rider.avg': 'دروازے تک اوسط',
  'billing.report.rider.minutes': '{n} منٹ',
  'billing.report.delivery_open': 'کھلی ڈیلیوری',
  'billing.report.open.paid_out': 'راستے میں، ادا شدہ ({n})',
  'billing.report.open.refunds_owed': 'واپسی باقی ({n})',
  'billing.report.open.money_held': 'منسوخ، پیسے رکے ({n})',
  'billing.report.open.float': 'کھلے پیسے باہر · {name} · {at}',
  'billing.report.open.owed': 'واجب · {name} · {at} سے',
  'billing.report.shift_times': '{from} – {to}', // ⚠️ 05 v1.0.62 QA9-20: draft
  'billing.report.shift_now': 'ابھی', // ⚠️ 05 v1.0.62 QA9-20: draft
  'billing.report.credit_reason.customer_returned_item': 'گاہک نے آئٹم واپس کیا',
  'billing.report.credit_reason.price_error': 'قیمت غلط',
  'billing.report.credit_reason.other': 'دیگر',
  'billing.sc.reason.customer_request': 'گاہک نے کہا',
  'billing.sc.reason.service_complaint': 'سروس کی شکایت',
  'billing.sc.reason.staff_meal': 'عملے کا کھانا',
  'billing.sc.reason.other': 'دیگر',
  // ---- 05 v1.0.45 DESK-UI round 2 (DU-37; draft Urdu, docs/plans/05-urdu-todo.md) ----
  'billing.desk.returned_units': '{n} واپس',
  'billing.desk.returned_all': 'واپس', // ⚠️ 05 v1.0.90 QA25-9
  'billing.desk.returned_shares': '{m} میں سے {n} حصے واپس', // ⚠️ 05 v1.0.90 QA25-9
  'billing.desk.pay_later_making': 'بعد میں ادائیگی · تیار ہو رہا ہے', // ⚠️ 05 v1.0.90 QA25-10
  'billing.desk.pay_later_ready': 'بعد میں ادائیگی · تیار', // ⚠️ 05 v1.0.91 QA26-11: a pay-later token of counter items only (ready now)
  'billing.desk.split_free_with': 'فرد {n} کے ساتھ', // ⚠️ 05 v1.0.91 QA26-1: a comped line in the split sheet, placed by itself
  'billing.desk.split_free_goes': '{item} کے ساتھ', // ⚠️ 05 v1.0.91 QA26-1: its anchor line not placed yet
  // ---- 05 v1.0.47 DESK QA round 1 (QA-20 – QA-29; draft Urdu, docs/plans/05-urdu-todo.md) ----
  'billing.desk.take_wallets': 'والٹ · میری شفٹ',
  'billing.desk.take_to_verify': '{amount} چیک کرنا باقی ({n})',
  'billing.desk.mixed_first': 'پہلے یہ حصہ',
  'billing.desk.mixed_amount': 'اس حصے کی رقم',
  'billing.desk.mixed_of': '{method} سے {amount} میں سے',
  'billing.desk.mixed_then': 'پھر باقی',
  'billing.desk.mixed_rest': 'یہ حصہ آنے کے بعد باقی رقم اپنے ٹیکس پر بنے گی۔',
  'billing.desk.mixed_next': 'پہلے {amount} {method} سے لیں',
  'billing.desk.mixed_part_paid': '{amount} ادا · پھر باقی {method} سے',
  'billing.desk.use_drawer': 'یہ دراز استعمال کریں ({name})',
  'billing.desk.use_drawer_here': 'اس ڈیوائس کا دراز استعمال کریں',
  'billing.desk.shift_already_open': 'اس دراز پر {name} کی شفٹ کھلی ہے',
  'billing.desk.shift_already_open_anon': 'اس دراز پر ایک اور شفٹ کھلی ہے',
  'billing.desk.last_counted': 'آخری گنتی {amount}',
  'billing.desk.paid_my_shift': 'ادا · میری شفٹ',
  'billing.desk.my_requests': 'آپ کی درخواستیں منتظر',
  'billing.desk.my_request_wait': '{n} منٹ سے منتظر',
  'billing.desk.my_requests_none': 'کوئی منتظر نہیں',
  'billing.desk.my_request_wait_for': '{who} · {n} منٹ', // ⚠️ 01d v1.3.41 QA26-5
  'billing.desk.take_back': 'واپس لیں',
  'billing.desk.r_miscounted': 'شاید گنتی میں غلطی ہوئی',
  // ---- end 05 v1.0.47 desk ----
  // ---- 05 v1.0.48 desk QA2 (QB-1 – QB-17; draft Urdu, docs/plans/05-urdu-todo.md) ----
  'billing.desk.paid_full': 'پوری رقم ادا', // ⚠️ 05 v1.0.57 P3 (R6-4): draft, docs/plans/05-urdu-todo.md
  'billing.day_close.requests_waiting': 'مینیجر کی منتظر درخواستیں', // ⚠️ 05 v1.0.57 P6: draft
  'billing.day_close.carried': 'پچھلے دن سے · {mode} · {name}',
  'billing.day_close.verify_from': 'تصدیق باقی · {day} سے · {mode} · {name}',
  'billing.day_close.verify_today': 'تصدیق باقی · آج · {mode} · {name}', // ⚠️ 05 v1.0.76 QA17-13
  'billing.day_close.kitchen_unfired': 'کچن تک نہ پہنچا ادا شدہ کھانا',
  'billing.day_close.kitchen_unfired_bad': '{n} ادا شدہ · کچن کو نہیں بھیجا گیا۔ پاس پر بھیجیں، کیش ڈیسک پر رقم واپس کر کے ہٹائیں، یا آگے لے جائیں۔',
  'billing.day_close.kitchen_unfired_carried': 'مینیجر نے آگے لے جایا · کچن ابھی بنائے گا',
  'billing.day_close.kitchen': 'کچن ابھی کام کر رہا ہے',
  'billing.day_close.kitchen_ok': 'کچھ پک نہیں رہا، انتظار یا دیر نہیں',
  // ⚠️ 05 v1.0.102 DZ-3 (12 v1.6 §3.9): ڈیلیوری — دن بند کرنے کی تنبیہات
  'billing.day_close.delivery_paid_out_t': 'ادا شدہ ڈیلیوریاں راستے میں',
  'billing.day_close.delivery_paid_out': '{n} راستے میں · {amount}',
  'billing.day_close.delivery_floats_t': 'رائیڈر کے پاس ریزگاری',
  'billing.day_close.delivery_floats': '{who}',
  'billing.day_close.delivery_owed_t': 'رائیڈروں کے ذمے',
  'billing.day_close.delivery_owed': '{who}',
  'billing.day_close.delivery_held_t': 'منسوخ، رقم ابھی پاس',
  'billing.day_close.delivery_held': '{n} · {amount}',
  'billing.day_close.delivery_refunds_t': 'واپسی کی رقم باقی',
  'billing.day_close.delivery_refunds': '{n} · {amount}',
  'billing.day_close.kitchen_warn': '{n} ابھی پک رہے ہیں، حوالے نہیں ہوئے یا دیر سے ہیں · چیک کر کے نشان لگائیں',
  'billing.day_close.kitchen_ticked': 'کچن سے چیک کر لیا',
  'billing.day_close.kitchen_tick': 'میں نے کچن سے چیک کر لیا',
  'billing.day_close.kitchen_carry': 'آگے لے جائیں · کچن ابھی بنائے گا',
  'billing.day_close.kitchen_carry_q': 'ادا شدہ کھانا بنے بغیر دن بند کریں؟',
  'billing.day_close.kitchen_carry_p': '{list}۔ گاہک ادائیگی کر چکا ہے۔ یقینی بنائیں کہ بندش کے بعد کچن یہ بنائے۔',
  'billing.day_close.kitchen_carry_yes': 'ہاں، آگے لے جائیں',
  'billing.day_close.k.cooking': 'پک رہا ہے',
  'billing.day_close.k.waiting_tk': 'حوالے نہیں ہوا',
  'billing.day_close.k.waiting_dine': 'پیش نہیں ہوا',
  'billing.day_close.k.late': '{n} منٹ دیر',
  'desk.today.petty_in': 'پیٹی کیش اندر', // ⚠️ 05 v1.0.57 P13: draft
  'billing.desk.left': 'باقی:', // ⚠️ 05 v1.0.49 QC-1: draft, docs/plans/05-urdu-todo.md
  'billing.desk.left_or': 'یا',
  'billing.desk.left_cash': 'کیش',
  'billing.desk.left_card': 'کارڈ',
  'billing.desk.credit_issued_give': 'کریڈٹ نوٹ جاری · واپس دیں',
  'billing.desk.refund_cash': 'نقد {amount}',
  // ⚠️ 05 v1.0.103 D-10 (owner D-10, 2026-12-21)
  'billing.desk.paid_by': 'ادائیگی: {modes}',
  'billing.desk.refund_by': 'واپسی کا طریقہ',
  'billing.desk.refund_pick': 'چنیں کہ رقم کس طریقے سے واپس جائے',
  'billing.desk.refund_err_title': 'کریڈٹ نوٹ جاری ہو گیا — رقم ابھی واپس نہیں ہوئی',
  'cd.open_scan': '{name} کھولیں اور اسکین کریں',
  'billing.desk.pra_not_needed': 'PRA انوائس: ضرورت نہیں',
  'billing.desk.pra_offline': 'ہب بند ہے · PRA کی صورتحال معلوم نہیں',
  'billing.desk.check_reprint_p': 'چیک بل پرنٹ ہونے کے بعد کل رقم بدل گئی۔',
  'billing.desk.check_printing': 'چیک بل پرنٹ ہو رہا ہے',
  'billing.desk.check_printing_on': 'چیک بل {printer} پر پرنٹ ہو رہا ہے',
  'billing.desk.check_reprint': 'نیا چیک بل پرنٹ کریں',
  'billing.desk.ctx_shift': 'شفٹ {t} سے · {drawer} دراز',
  'billing.desk.ctx_day': 'دن {d} · {dr}', // ⚠️ 05 v1.0.76 QA17-8
  'billing.desk.badge_back': 'واپس · منظور', // ⚠️ 05 v1.0.76 QA17-9
  'billing.desk.shift_since': '{t} سے · {drawer} دراز · {n} سے شروع',
  'billing.desk.shift_since_anon': '{t} سے · {n} سے شروع',
  'billing.desk.receipt_on': 'رسید {printer} پر پرنٹ ہو رہی ہے',
  'billing.desk.receipt_printing': 'رسید پرنٹ ہو رہی ہے',
  'billing.desk.mixed_rest_live': 'پھر تقریباً {amount} {method} سے',
  // ---- end 05 v1.0.48 desk QA2 ----
  // ---- 05 v1.0.44 DESK-BUILD fix 2 (DB-39; draft Urdu, docs/plans/05-urdu-todo.md) ----
  'errors.BILL_NOT_OPEN_paid_by': '{name} نے یہ بل {time} پر {device} سے ادا کر دیا',
  // ---- 05 v1.0.41 DESK-BUILD lane A1 (draft Urdu; docs/plans/05-urdu-todo.md) ----
  'errors.PAYMENT_REFERENCE_INVALID': 'یہ ریفرنس درست نہیں لگتا — دوبارہ دیکھیں',
  'errors.PAYMENT_REFERENCE_INVALID_card': 'کارڈ کوڈ 6 حروف یا ہندسوں کا ہوتا ہے',
  'errors.PAYMENT_NOT_VERIFIABLE.removed': 'یہ ادائیگی ہٹا دی گئی تھی',
  'errors.PAYMENT_NOT_VERIFIABLE.not_to_verify': 'یہاں صرف QR / والیٹ ادائیگیاں چیک ہوتی ہیں',
  'errors.PERMISSION_DENIED.own_payment': 'اپنی ادائیگی کوئی اور چیک کرے',
  'billing.pay.qr_wallet': 'QR / والیٹ',
  'billing.wallet.easypaisa': 'ایزی پیسہ',
  'billing.wallet.jazzcash': 'جاز کیش',
  'billing.wallet.bank_raast': 'بینک / راست',
  'billing.verify.title': 'تصدیق باقی',
  'billing.verify.unverified': 'ابھی چیک نہیں ہوئی',
  'billing.verify.flagged': 'مشکوک',
  'billing.verify.verified': 'تصدیق شدہ',
  'billing.verify.not_received': 'موصول نہیں ہوئی', // ⚠️ 05 v1.0.50 S5: draft, docs/plans/05-urdu-todo.md
  'billing.verify.count': '{count} چیک نہیں ہوئیں · {amount}',
  'billing.card_settlement.title': 'کارڈ کا ٹوٹل',
  'billing.card_settlement.not_entered': 'درج نہیں',
  'billing.card_settlement.difference': 'کارڈ کا فرق',
  'cd.pay_qr': 'ادائیگی کے لیے اسکین کریں',
  'audit.action.payment_verified': 'QR ادائیگی چیک ہوئی',
  'audit.action.card_settlement_recorded': 'کارڈ کا ٹوٹل درج ہوا',
  'billing.qr_mode_name': 'QR / والیٹ طریقہ',
  'billing.qr_wallet': 'ایپ',
  'billing.qr_on': '{name} آن',
  'billing.qr_add': '{name} شامل کریں (QR / والیٹ)',
  'billing.qr_save_first': 'پہلے محفوظ کریں، پھر اس کی QR تصویر لگائیں',
  'billing.qr_image': 'QR تصویر',
  'billing.qr_none': 'ابھی کوئی QR تصویر نہیں',
  'billing.qr_upload': '{name} کی QR تصویر اپ لوڈ کریں',
  'billing.qr_remove': 'QR تصویر ہٹائیں',
  'billing.field.qr_modes': 'QR / والیٹ طریقے',
  // DB-28 (round 2)
  'errors.DAY_CLOSE_BLOCKED.card_settlement_missing': '{count} کارڈ طریقوں کا ٹوٹل درج نہیں — پہلے درج کریں',
  'errors.DAY_CLOSE_BLOCKED.card_settlement_missing_one': '1 کارڈ طریقے کا ٹوٹل درج نہیں — پہلے درج کریں',
  'billing.card_settlement.note_required': 'لکھیں کہ کارڈ کا ٹوٹل کیوں مختلف ہے',
  'billing.report.credit_reason.payment_not_received': 'ادائیگی نہیں ملی',
  // ---- end lane A1 ----
  // ---- 05 v1.0.41 desk build, lane D1 (DB-6, DB-7, DB-15, DB-22): Urdu drafts, docs/plans/05-urdu-todo.md ----
  'audit.action.service_charge': 'سروس چارج آن / آف',
  'alert.details.discount_of_total': 'Rs {total} میں سے Rs {amount} کی چھوٹ ({percent}%)',
  'alert.details.discount_of_subtotal': 'Rs {amount} کی چھوٹ · بل Rs {total} · سب ٹوٹل کا {percent}%', // ⚠️ 05 v1.0.62 QA9-12: draft
  'errors.VALIDATION_FAILED.not_dine_in': 'سروس چارج صرف ڈائن اِن بل پر لگتا ہے۔',
  // ---- end lane D1 ----
  // ⚠️ 05 v1.0.41 DB-12, DB-22 (lane D2): Urdu drafts, listed in docs/plans/05-urdu-todo.md for review
  'audit.action.bill_items_returned': 'ادا شدہ بل سے اشیاء واپس',
  // ⚠️ 05 v1.0.46 DB-44: Urdu draft (for the 05 Urdu review list)
  'audit.action.shift_difference_explained': 'شفٹ کے فرق کی وجہ بتائی گئی',
  'audit.action.payment_not_received': 'ادائیگی موصول نہیں ہوئی', // ⚠️ 05 v1.0.47 R-Q4: draft, docs/plans/05-urdu-todo.md
  'audit.action.unsent_packed': 'کچن کو جانے سے پہلے ادائیگی · پیک', // ⚠️ 05 v1.0.48 QB-13: draft, docs/plans/05-urdu-todo.md
  'errors.RETURN_PENDING': 'اس بل کی واپسی پر مینیجر سے پہلے ہی پوچھا جا چکا ہے',
  'errors.RETURN_UNITS_EXCEEDED': 'اس آئٹم کے صرف {units} واپس ہو سکتے ہیں',
  'errors.INVOICE_NOT_RETURNABLE.credited': 'اس بل کا کریڈٹ پہلے ہی ہو چکا ہے — واپس کرنے کو کچھ نہیں',
  'errors.INVOICE_NOT_RETURNABLE.bill_open': 'یہ بل ابھی ادا نہیں ہوا — بل پر ہی آئٹم بدلیں',
  'errors.INVOICE_NOT_RETURNABLE.nothing_left': 'اس بل کی ہر چیز پہلے ہی واپس ہو چکی ہے',
  'errors.RETURN_REFUNDED': 'اس واپسی کے پیسے پہلے ہی واپس دیے جا چکے ہیں',
  'errors.RETURN_NOT_FOUND': 'یہ واپسی نہیں ملی — بل پر واپس جائیں',
  'alert.return_items.name': 'اشیاء واپسی',
  'alert.return_items.card': 'واپسی · {identifier} · {amount} واپس · {reason}',
  'alert.return_items.lock': '{table} · اشیاء واپسی · {requester}',
  'billing.return_reason.cold': 'ٹھنڈا / تازہ نہیں',
  'billing.return_reason.wrong_item': 'غلط آئٹم دیا',
  'billing.return_reason.quality': 'ذائقہ / معیار',
  'billing.return_reason.late': 'بہت دیر ہو گئی',
  'billing.return_reason.other': 'دیگر',
  // ⚠️ 12 v1.5 (05 row BL-3): the delivery reasons (a paid delivery cancel, 12 D-6)
  'billing.return_reason.delivery_came_back': 'ڈیلیوری واپس آئی',
  'billing.return_reason.delivery_cancelled': 'ڈیلیوری منسوخ',
  // ---- 05 v1.0.41 DESK-BUILD lane B (DB-11, DB-13, DB-14): draft, see docs/plans/05-urdu-todo.md ----
  'errors.BILL_CODE_NOT_FOUND': 'اس کوڈ کا کوئی بل نہیں ملا — دوبارہ اسکین کریں یا تلاش کریں',
  // ⚠️ 05 v1.0.47 R-Q3 (QA-8): draft, see docs/plans/05-urdu-todo.md
  'errors.PAYMENT_REFERENCE_DUPLICATE': 'یہ ریفرنس آج پہلے ہی استعمال ہو چکا ہے — دوبارہ دیکھیں',
  'billing.precheck.void_pending': 'ووئڈ منظوری کا انتظار',
  'billing.blocks.unsent_items': '{n} آئٹم ابھی کچن کو نہیں بھیجے گئے: {items}', // ⚠️ 05 v1.0.48 QB-13: draft, docs/plans/05-urdu-todo.md
  'billing.precheck.weight_pending': 'وزن درکار',
  'billing.precheck.tax_unresolved': 'ٹیکس مقرر نہیں — مالک سے پوچھیں',
  'billing.precheck.mode_tax_not_set': 'نقد کا ٹیکس ریٹ مقرر نہیں — مالک سے پوچھیں',
  'billing.precheck.fiscal_not_ready': 'ٹیکس دفتر سے رابطہ تیار نہیں — مالک سے پوچھیں',
  'billing.phone_last4': '•••• {last4}',
  // ---- end lane B ----
  // ---- 05 v1.0.47 DESK QA round 1 (lane-05/qa1-client-manager): draft, see docs/plans/05-urdu-todo.md ----
  'desk.nr.title': 'وصول نہیں ہوا — {wallet} سے {amount}؟',
  'desk.nr.what': 'بل ادا شدہ رہے گا۔ {amount} {name} کی شفٹ میں کمی لکھی جائے گی۔',
  'desk.nr.what_after': '{name} کی شفٹ بند ہونے کے بعد: {amount} الگ لائن پر لکھا جائے گا، بند شفٹ کے اعداد نہیں بدلیں گے۔ بل ادا شدہ رہے گا۔',
  'desk.nr.what_any': 'بل ادا شدہ رہے گا۔ {amount} اسی شفٹ میں کمی لکھی جائے گی جس نے لیا تھا۔',
  'desk.nr.why': 'کیوں وصول نہیں ہوا؟',
  'desk.nr.reason.not_in_account': 'اکاؤنٹ میں نہیں آیا',
  'desk.nr.reason.wrong_amount': 'غلط رقم',
  'desk.nr.reason.other': 'دیگر',
  'desk.card.whole_rupees': 'صرف پورے روپے — پیسے نہیں',
  'desk.fiscal.not_needed': 'ضرورت نہیں',
  'desk.fiscal.not_needed_n': '{n} کی ضرورت نہیں',
  'alert.petty_cash.advance_card': 'ایڈوانس · {name} · {amount} · دراز سے باہر',
  'alert.petty_cash.reason.advance': 'ایڈوانس',
  'alerts.amount_short': 'کم {amount}',
  'alerts.amount_over': 'زیادہ {amount}',
  // ---- 05 v1.0.48 QA2 (client manager tools, phone, activity log) ----
  'desk.trail.sc_on': 'سروس چارج لگایا',
  'desk.trail.comp_removed': 'مفت آئٹم واپس', // ⚠️ 05 v1.0.76 QA17-14
  'desk.today.advances': 'عملے کے ایڈوانس',
  'desk.today.given_back': 'واپس دیے (واپسی)', // ⚠️ 05 v1.0.61 QA8-25: draft
  'billing.desk.disc_pct_sub': 'سب ٹوٹل کا {pct}', // ⚠️ 05 v1.0.61 QA8-24: draft
  'billing.desk.disc_pct_base': '{base} سب ٹوٹل کا {pct}', // ⚠️ 05 v1.0.61 QA8-24: draft
  'desk.today.cash_to_safe': 'سیف میں نقد', // ⚠️ 05 v1.0.61 QA8-25
  'desk.sent_to': '{names} کو بھیجا · {n} منٹ',
  // ---- end 05 v1.0.48 QA2 client manager ----
  // ⚠️ 12 v1.3 row D-1 (Urdu drafts)
  'alert.blacklisted_cod.name': 'کیش آرڈر، بلیک لسٹ کسٹمر',
  'alert.blacklisted_cod.card': '{identifier} کے لیے کیش آن ڈیلیوری · بلیک لسٹ',
  'alert.blacklisted_cod.lock': 'کیش آن ڈیلیوری · {requester}',
  // ⚠️ 12 v1.5 DR-16 (01d v1.3.45): the came-back blacklist request
  'alert.blacklist_request.name': 'ڈیلیوری سے نمبر بلیک لسٹ',
  'alert.blacklist_request.card': '{identifier} کو بلیک لسٹ کریں؟ {table} واپس آیا',
  'alert.blacklist_request.lock': 'بلیک لسٹ کی درخواست · {requester}',
  'alert.rider_short.name': 'رائیڈر کی کمی',
  'alert.rider_short.card': 'رائیڈر کی کمی · {identifier} · {amount}',
  'alert.rider_short.lock': 'رائیڈر کی کمی · {requester}',
  // ⚠️ 05 v1.0.103 FB-13: close_system_only
  'alert.close_system_only.name': 'فائنل بل',
  'alert.close_system_only.card': '{identifier} کو فائنل بل کے طور پر بند کریں · {amount}',
  'alert.close_system_only.lock': 'فائنل بل · {requester}',
  // ⚠️ 05 v1.0.103 FB-13 (2): fiscalize_later
  'alert.fiscalize_later.name': 'ٹیکس آفس بھیجیں',
  'alert.fiscalize_later.card': '{identifier} ٹیکس آفس بھیجیں · {amount}',
  'alert.fiscalize_later.lock': 'ٹیکس آفس بھیجیں · {requester}',
  'alert.shift_variance.name': 'کیش کا فرق',
  'alert.shift_variance.card': 'کیش کا فرق · {requester} · {amount}',
  'alert.shift_variance.lock': 'کیش کا فرق · {requester}',
  // ---- end 05 v1.0.47 QA1 ----
  // ---- 05 v1.0.50 QA3 manager lane (draft, docs/plans/05-urdu-todo.md) ----
  'desk.card.save': 'محفوظ کریں',
  'desk.trail.removed_after_check': 'چیک بل کے بعد ہٹایا',
  'desk.trail.after_close': 'بند ہونے کے بعد',
  'desk.trail.advance_to': '{name} کو',
  'alerts.counted_expected': 'گنا {counted} · ہونا چاہیے {expected}',
  // ---- end 05 v1.0.50 QA3 manager lane ----
  // ---- 05 v1.0.50 S1 + QD-4 (Urdu drafts, docs/plans/05-urdu-todo.md) ----
  'billing.card_method.pick': 'کون سا کارڈ؟',
  'billing.card_method.code_bad': 'یہ کوڈ {name} کے اصول سے نہیں ملتا',
  'billing.card_methods': 'کارڈ کے طریقے',
  'billing.card_methods_help': 'ہر اُس بینک کے لیے ایک جس سے آپ کارڈ لیتے ہیں ("Card · HBL"، "Card · Meezan")۔ ہر ایک کا اپنا منظوری کوڈ کا اصول اور ٹیکس ریٹ۔',
  'billing.card_method_name': 'کارڈ کا طریقہ',
  'billing.card_method_new': 'کارڈ',
  'billing.card_method_pattern': 'منظوری کوڈ کا اصول',
  'billing.card_method_pattern_help': 'خالی = 6 حروف یا ہندسے',
  'billing.card_method_add': 'کارڈ کا طریقہ شامل کریں',
  'billing.card_check_setting': 'دن بند کرتے وقت کارڈ کے ٹوٹل چیک کریں',
  'billing.card_check_setting_help': 'دن بند ہونے سے پہلے مینیجر ہر کارڈ طریقے کا ٹوٹل بینک سلپ سے لکھتا ہے۔',
  'billing.card_check.title': 'کارڈ کے ٹوٹل',
  'billing.card_check.bad': 'ہر کارڈ طریقے کا ٹوٹل لکھیں',
  'billing.card_check.ok': 'سب کارڈ ٹوٹل درج ہو گئے',
  'billing.card_check.pos': 'پی او ایس ٹوٹل',
  'billing.card_check.typed': 'سلپ کا ٹوٹل',
  'billing.card_check.sales': 'کارڈ سیل (سلپ)', // ⚠️ 12 v1.6 R3-28
  'billing.card_check.refunds': 'کارڈ ریفنڈ (سلپ)', // ⚠️ 12 v1.6 R3-28
  'billing.card_check.net': 'نیٹ پی او ایس ٹوٹل', // ⚠️ 12 v1.6 R3-28 minor; Urdu to confirm
  'billing.card_check.save': 'محفوظ کریں',
  'billing.card_check.saving': 'محفوظ ہو رہا ہے…',
  'billing.report.kpi_none_required': 'ضرورت نہیں',
  'billing.card_check.match': 'مل گیا',
  'billing.shift.wallets': 'والیٹ',
  // ---- end 05 v1.0.50 S1 ----
  // ---- 05 v1.0.50 S5 – S9 (lane-05/simplify-s5) ----
  'billing.report.after_close': 'بند ہونے کے بعد · {name} · {mode} · نشان لگایا: {by}',
  'billing.report.marked_by': 'نشان لگایا: {by}', // ⚠️ 05 v1.0.68 QA11-5
  'billing.report.wallets_to_verify': 'تصدیق باقی والٹ', // ⚠️ 05 v1.0.79 QA18-9
  'billing.report.verify_row': 'تصدیق باقی · {mode} · {name}', // ⚠️ 05 v1.0.79 QA18-9
  'billing.dayclose.step_requests': 'جواب کی منتظر درخواستیں',
  'billing.dayclose.requests_one': '1 درخواست ابھی جواب کی منتظر ہے — پہلے اس کا جواب دیں',
  'billing.dayclose.requests': '{count} درخواستیں ابھی جواب کی منتظر ہیں — پہلے ان کا جواب دیں',
  'billing.dayclose.requests_sub': 'ہر کھلی درخواست دن بند ہونے سے روکتی ہے۔',
  'billing.shift.why_diff': 'گنتی مختلف ہے — کیوں؟ شفٹ بند کرنے کے لیے وجہ چنیں',
  'billing.shift.close_with_reason': 'اس وجہ کے ساتھ شفٹ بند کریں',
  'billing.shift.why_extra_n': '{n} زیادہ — کیوں؟ (بند کرنے کے لیے ضروری)',
  'billing.shift.why_short_n': '{n} کم — کیوں؟ (بند کرنے کے لیے ضروری)',
  'desk.wait.rejected_by': '{name} نے منع کر دیا',
  'desk.wait.rejected': 'مینیجر نے منع کر دیا',
  'desk.wait.withdrawn': 'واپس لے لیا',
  'desk.wait.closed': 'یہ درخواست بند ہو گئی',
  'desk.wait.nothing_changed': 'کچھ نہیں بدلا۔ بند کریں، یا دوبارہ پوچھیں۔',
  'desk.sent_manager': 'مینیجر کو بھیجا · {n} منٹ',
  'billing.desk.variance_short_sub': '{n} نے شفٹ {m} کم پر بند کی',
  'billing.desk.variance_extra_sub': '{n} نے شفٹ {m} زیادہ پر بند کی',
  // ⚠️ 05 v1.0.67 SM-4
  'desk.sm4.title': 'شفٹ رپورٹ',
  'desk.sm4.opening': 'ابتدائی کیش',
  'desk.sm4.cash_taken': 'وصول شدہ کیش',
  'desk.sm4.expected': 'متوقع کیش',
  'desk.sm4.counted': 'گنا گیا',
  'desk.sm4.diff': 'فرق',
  'desk.sm4.printing': 'شفٹ رپورٹ پرنٹ ہو رہی ہے…',
  'desk.sm4.printed': 'شفٹ رپورٹ پرنٹ ہو گئی',
  'desk.sm4.not_printed': 'شفٹ رپورٹ پرنٹ نہیں ہوئی',
  'desk.sm4.print_again': 'دوبارہ پرنٹ کریں',
  'desk.s5.wallet_not_received': 'والٹ کی رقم نہیں ملی',
  'desk.s7.remove_service': 'سروس چارج ہٹائیں (منیجر)',
  'billing.s7.service_on': 'سروس چارج',
  // ⚠️ 05 v1.0.67 SM-5
  'billing.disc.give_help': 'آپ کا رول یہ ڈسکاؤنٹ دے سکتا ہے۔ مینیجر کی ضرورت نہیں۔',
  'billing.disc.give_pin_help': 'آپ کا رول یہ ڈسکاؤنٹ دے سکتا ہے۔ تصدیق کے لیے اپنا پن لکھیں۔ مینیجر کی ضرورت نہیں۔',
  'billing.disc.pin': 'آپ کا پن',
  'billing.disc.pin_enter': 'اپنا پن لکھیں',
  // ⚠️ 05 v1.0.67 SM-1
  'billing.sm9.prefix_first': 'پہلا بل {ref} کے طور پر پرنٹ ہوگا۔', // ⚠️ 05 v1.0.67 SM-9
  'billing.sm1.scope': 'سروس چارج کس پر',
  'billing.sm1.scope_every': 'ہر بل',
  'billing.sm1.scope_dine_in': 'صرف ڈائن اِن',
  'billing.sm1.scope_help': 'صرف ڈائن اِن: ٹیک اوے، پارکنگ اور بعد میں ادائیگی والے بلوں پر سروس چارج نہیں لگتا۔',
  'billing.s7.service_rate': 'سروس چارج کی شرح (%)',
  // ---- end 05 v1.0.50 S5 – S9 ----
  // ---- 05 v1.0.50 S2 / S3 (lane-05/simplify-s2: bill hold, no 2-minute undo) ----
  'audit.action.bill_taken_over': 'بل دوسرے کاؤنٹر نے لے لیا',
  'audit.action.held_removed': 'رکی ہوئی چیزیں ادائیگی پر ہٹا دی گئیں',
  'audit.action.owner_sync_reset': 'مالک سے ہم آہنگی ری سیٹ ہوئی',
  // ⚠️ 13 v1.0 row AU-1
  'audit.action.customer_blacklisted': 'کسٹمر بلیک لسٹ ہوا',
  'audit.action.customer_blacklist_lifted': 'بلیک لسٹ ہٹائی گئی',
  'audit.action.customer_phone_removed': 'کسٹمر کا نمبر ہٹایا گیا',
  'audit.action.customer_name_changed': 'کسٹمر کا نام بدلا',
  'audit.action.customer_address_changed': 'کسٹمر کا پتہ بدلا',
  'audit.action.customer_address_removed': 'کسٹمر کا پتہ ہٹایا گیا',
  'audit.action.customer_archived': 'کسٹمر آرکائیو ہوا',
  // ⚠️ 12 v1.3 row AU-1 (Urdu drafts)
  'audit.action.delivery_came_back': 'ڈیلیوری واپس آئی',
  'audit.action.delivery_address_changed': 'ڈیلیوری کا پتہ بدلا',
  'audit.action.delivery_marked_by_desk': 'ڈیسک نے ڈیلیوری درج کی',
  'audit.action.rider_settled': 'رائیڈر کا حساب ہوا',
  'audit.action.rider_short_booked': 'رائیڈر کی کمی ادھار میں درج',
  'audit.action.rider_short_repaid': 'رائیڈر نے کمی ادا کی',
  'audit.action.rider_short_written_off': 'رائیڈر کی کمی معاف',
  'audit.action.delivery_charge_set': 'ڈیلیوری چارج بدلا',
  'audit.action.blacklisted_cod_requested': 'بلیک لسٹ کسٹمر کے لیے کیش آن ڈیلیوری مانگی',
  'audit.action.blacklisted_cod_answered': 'بلیک لسٹ کسٹمر کی کیش آن ڈیلیوری کا جواب',
  'audit.action.delivery_area_paused': 'ڈیلیوری کا علاقہ روکا گیا',
  'audit.action.bill_closed_system_only': 'فائنل بل بنایا گیا (ٹیکس اتھارٹی کو نہیں بھیجا گیا)',
  'audit.action.invoice_fiscalized_later': 'فائنل بل بعد میں ٹیکس اتھارٹی کو بھیجا گیا',
  'audit.action.delivery_area_resumed': 'ڈیلیوری کا علاقہ پھر کھولا گیا',
  'audit.action.rider_slip_reprinted': 'رائیڈر سلپ دوبارہ چھپی',
  'audit.action.delivery_pay_plan_changed': 'ڈیلیوری دروازے پر کیش میں بدلی',
  'audit.action.rider_marked_in': 'رائیڈر کی حاضری لگی',
  'audit.action.rider_marked_out': 'رائیڈر چھٹی پر گیا',
  'audit.action.blacklist_requested': 'ڈیلیوری سے بلیک لسٹ کی درخواست',
  'audit.action.blacklist_request_answered': 'بلیک لسٹ کی درخواست کا جواب',
  'errors.BILL_HELD_ELSEWHERE': '{name} دوسرے کاؤنٹر پر اس بل کی ادائیگی لے رہے ہیں',
  'billing.desk.hold.taking': '{device} ({name}) ادائیگی لے رہا ہے · {time}',
  'billing.desk.next_all_held': 'انتظار کے سب بل کسی اور کاؤنٹر پر کھلے ہیں',
  'billing.desk.draft_taken': '{name} یہ بل لے رہے ہیں · اگر آپ نے کارڈ چارج کیا ہے تو وہ چارج منسوخ کریں',
  'billing.desk.draft_card': 'اگر آپ نے کارڈ چارج کیا ہے تو وہ چارج منسوخ کریں',
  'billing.desk.still_paying': 'کیا ابھی ادائیگی لے رہے ہیں؟',
  'billing.desk.still_yes': 'ہاں',
  'billing.desk.still_letgo': 'چھوڑ دیں',
  'billing.desk.let_go': 'ادائیگی چھوڑ دی گئی · یہاں کچھ چارج نہیں ہوا',
  'billing.desk.credit_reprint': 'کریڈٹ نوٹ {ref} دوبارہ پرنٹ کریں · DUPLICATE',
  'billing.desk.credit_reprinted': 'کریڈٹ نوٹ {ref} پرنٹر کو بھیج دیا · DUPLICATE',
  'billing.desk.petty_done_out': 'چھوٹا خرچ باہر · {amount} درج ہو گیا',
  'billing.desk.petty_done_in': 'چھوٹا خرچ اندر · {amount} درج ہو گیا',
  'billing.desk.comp_undo': 'دوبارہ چارج کریں',
  'billing.desk.comp_undone': '{item} دوبارہ چارج ہو گیا',
  'billing.desk.comp_paid': 'بل ادا ہو چکا — مفت آئٹم صرف کھلے بل پر واپس ہوتا ہے',
  'billing.desk.comp_offline': 'آف لائن — ہب واپس آنے پر مفت آئٹم واپس لیں',
  'alert.petty_cash.in_card': 'پیٹی کیش اندر · {name} · {amount}', // ⚠️ 05 v1.0.57 P11: draft
  'alert.petty_cash.out_card': 'پیٹی کیش باہر · {name} · {amount}', // ⚠️ 05 v1.0.57 P11: draft
  'alert.discount.replaces': '{what} کی رعایت کی جگہ', // ⚠️ 05 v1.0.57 P9: draft
  'errors.DROP_OVER_DRAWER': 'یہ دراز اتنا نہیں دے سکتا — مینیجر سے پوچھیں۔',
  'answer.error.drop_over_drawer': 'یہ دراز اتنا نہیں دے سکتا۔', // ⚠️ 05 v1.0.57 P10: draft, docs/plans/05-urdu-todo.md
  'alert.petty_cash.drop_bag': 'تھیلا {bag}',
  'alert.petty_cash.drop_card': 'سیف میں نقد · {name} · {amount} · دراز میں {expected}',
  'alert.petty_cash.drop_over': 'دراز میں موجود رقم سے زیادہ — منظور نہیں ہو گی', // ⚠️ 05 v1.0.62 QA9-14: draft
  'billing.desk.rm_err_title': 'ادائیگی نہیں ہٹی',
  'billing.desk.method_code': '{method} · کوڈ {code}',
  'billing.desk.pick_card': 'پہلے کارڈ کا بینک چنیں',
  'billing.shift.note_required': 'نوٹ (ضروری)', // ⚠️ 05 v1.0.62 QA9-13: draft
  'billing.desk.close_paid': 'بل بند کریں · پہلے ہی ادا ہو چکا',
  'billing.desk.settled_q': 'کچھ باقی نہیں',
  'billing.desk.settled_hint': 'یہ بل پہلے ہی ادا ہو چکا ہے۔ اسے بند کریں — نہ کوئی طریقہ، نہ کوئی رقم۔',
  'billing.desk.disc_add_note': 'نوٹ لکھیں',
  'billing.desk.disc_refused': '{amount} کم · منظور نہیں',
  'billing.desk.disc_err_title': 'رعایت نہیں مانگی گئی',
  'billing.desk.disc_replaces': 'اس بل پر {amount} رعایت ہے ({reason})۔ نئی رعایت اس کی جگہ لے گی — مینیجر منظور کرتا ہے۔', // ⚠️ 05 v1.0.54 QA5-40: draft
  'billing.desk.credit_row': 'کریڈٹ نوٹ {ref}', // ⚠️ 05 v1.0.54 QA5-3: draft
  'billing.desk.refunded_row': 'رقم واپس', // ⚠️ 05 v1.0.103 D-10b: draft
  'billing.desk.bill_row': 'بل',
  'billing.desk.after_returns_row': 'واپسی کے بعد',
  'billing.desk.after_return': 'واپسی کے بعد', // ⚠️ 05 v1.0.54 QA5-3: draft
  'billing.desk.left_qr': 'کیو آر / والٹ', // ⚠️ 05 v1.0.54 QA5-3: draft
  'billing.desk.returned_row': 'واپس',
  'billing.desk.why_extra': 'کیش زیادہ کیوں ہے؟ ({n} سے زیادہ پر ضروری)',
  'billing.desk.petty_used': 'ایک شفٹ میں {n} تک فوراً درج ہوتا ہے · {u} استعمال ہو چکا',
  'billing.desk.petty_ask': 'مینیجر سے پوچھیں · {n}',
  'billing.desk.done_stay': 'اسی بل پر · اگلے کے لیے Enter',
  'billing.desk.split_part': 'فرد {n}',
  'billing.desk.not_received_chip': 'وصول نہیں ہوا',
  'billing.desk.hold.offline': ' · آف لائن',
  'billing.desk.hold.take': 'میں لے لوں گا',
  'billing.desk.hold.confirm_title': 'یہ بل لے لیں؟',
  'billing.desk.hold.confirm': '{name} کے کاؤنٹر پر یہ بل کھلا ہے۔ اگر انہوں نے پیسے یا کارڈ لے لیا ہے تو پہلے ان سے پوچھیں۔',
  'tv.food_late': 'کھانا لیٹ ہے',
  // ⚠️ 05 v1.0.55 QA5-29 (R5-29): the desk / shift / day-close strings that still showed in English on the Urdu desk
  'billing.shift.skipped': 'شفٹ گنے بغیر بند ہوئی',
  'billing.shift.pick_receiver': 'چنیں کون سنبھالے گا',
  'billing.shift.confirm_handover': '{amount} گن کر {name} کو دیں؟',
  'billing.shift.confirm_handover_yes': 'ہاں، دے دیں',
  'billing.shift.skip_what': 'شفٹ بغیر گنتی اور بغیر نقد فرق کے بند ہو گی۔ دن کی رپورٹ پر بغیر گنتی لکھی جائے گی۔ یہ صرف اجازت والوں کو نظر آتا ہے۔',
  'billing.shift.signed_out': 'آپ سائن آؤٹ ہو گئے — دوبارہ سائن اِن کریں',
  'billing.shift.day_not_open': 'دن شروع نہیں ہوا — مینیجر سے شروع کروائیں',
  'billing.shift.someone': 'کوئی',
  'billing.sc.title': 'سروس چارج ہٹائیں',
  'billing.sc.remove': 'ہٹائیں',
  'billing.print.failed_plain': '{printer} پر پرنٹ نہیں ہوا',
  'billing.report.printed': '{printer} کو بھیج دیا',
  'billing.report.not_printed': 'رپورٹ کا پرنٹر نہیں — کچھ پرنٹ نہیں ہوا',
  'billing.sheet.note': 'نوٹ',
  'billing.dayclose.reason.customer_will_pay_later': 'گاہک بعد میں ادا کرے گا',
  'billing.dayclose.reason.other': 'دیگر',
  'billing.dayclose.blocked_generic': 'ابھی کچھ دن بند ہونے سے روک رہا ہے۔ اسے ٹھیک کریں، پھر دن بند کریں دوبارہ دبائیں۔',
  'billing.sheet.write_why': 'پہلے وجہ لکھیں',
  'billing.report.older': 'پرانے دکھائیں',
  'alerts.amount': 'Rs {amount}',
  'billing.desk.only_alnum': 'صرف حروف اور ہندسے',
  'billing.desk.scan_none': 'نہیں ملا · {code}',
  'billing.desk.hold.taken': '{name} نے {time} پر یہ بل لے لیا۔ اس بل کے پیسے نہ لیں۔',
  'billing.desk.paid_elsewhere': '{name} نے یہ بل {time} پر ادا کر دیا۔ اگر آپ نے کارڈ چارج کیا ہے تو وہ چارج ابھی منسوخ کریں۔',
  'billing.desk.bill_changed': 'بل بدل گیا: {from} → {to}',
  'billing.desk.rm.remove': 'ہٹائیں',
  'billing.desk.rm.note': 'اس کھلے بل پر آپ کی اپنی ادائیگی فوراً ہٹ جاتی ہے۔ کسی اور کی ادائیگی کے لیے مینیجر۔',
  // ---- end 05 v1.0.50 S2 / S3 ----
  // ⚠️ 05 v1.0.51 QE-1: drafts, docs/plans/05-urdu-todo.md
  'alerts.strip.n': 'جواب کے لیے {n} درخواستیں',
  'alerts.strip.one': 'جواب کے لیے 1 درخواست',
  'alerts.strip.none': 'کوئی نئی درخواست نہیں',
  'alerts.strip.other_one': '1 نیا الرٹ', // ⚠️ 05 v1.0.80 QA19-25
  'alerts.strip.other_n': '{n} نئے الرٹ', // ⚠️ 05 v1.0.80 QA19-25
  'alerts.strip.n_title': '{n} درخواستیں',
  'alerts.strip.one_title': '1 درخواست',
  'alerts.strip.close': 'بند کریں',
  // ---- ⚠️ 05 v1.0.58 QA6 screens lane ----
  'billing.shift.float': 'ابتدائی نقد', // QA6 phone guard: was English in Urdu
  'billing.j.from_start': 'شروع سے',
  // ⚠️ 02b v1.0.47 DN-B51 (QA13-2)
  'send.unsure': 'پتا نہیں گیا یا نہیں',
  'send.checking': 'چیک ہو رہا ہے…',
  'send.not_sent': 'نہیں گیا',
  'send.not_sent_sub': 'ہب نے جواب نہیں دیا۔ آرڈر یہیں محفوظ ہے — دوبارہ بھیجیں وہی آرڈر بھیجے گا، دو بار کبھی نہیں۔',
  'send.keep': 'یہیں رکھیں',
  'send.not_yet_sub_no_token': 'ہب واپس آنے پر چلا جائے گا۔',
  'billing.desk.code_back': 'ہب واپس آنے سے پہلے لکھا گیا کوڈ دکھایا گیا ہے — اسے چیک کریں، یا کوڈ دوبارہ لکھیں۔',
  'cd.to_pay': 'ادا کرنا ہے',
  'cd.thank_you': 'شکریہ',
  'billing.desk.rm.sub': '{method} · {amount} · {name} نے لی۔ مینیجر کی منظوری چاہیے؛ تب تک ادائیگی بل پر رہے گی۔',
  'billing.desk.rm.sub_anon': '{method} · {amount}۔ مینیجر کی منظوری چاہیے؛ تب تک ادائیگی بل پر رہے گی۔',
  'billing.desk.rm.payment_of': '{method} · {name} نے {time} پر لی',
  'billing.desk.ret.paid_by': 'ادائیگی: {method}',
  // 02a-DINE floor (lane U1a): strings-table.md Urdu; new keys (dn.ctx.* with {floor}, dn.f.dense, dn.seat.pick,
  // dn.seat.none) are listed in docs/design/handoff/02a-dine/urdu-todo.md
  'dn.ctx.dine': 'ڈائن اِن',
  'dn.ctx.dine_sub': '{floor} · آپ کی {n} میزیں',
  'dn.ctx.kiosk_sub': '{floor} · {n} میزیں · {m} پر لوگ',
  'dn.f.all': 'سب فلور',
  'dn.f.mine': 'میری',
  'dn.f.everyone': 'سب کی',
  'dn.f.held': 'رُکے آرڈر',
  'dn.f.queue': 'بھیجنے کا انتظار',
  'dn.f.seat': 'میز پر بٹھائیں',
  'dn.f.dense': 'چھوٹی ٹائلیں',
  'dn.st.free': 'خالی',
  'dn.st.seated': 'بیٹھے ہیں',
  'dn.st.ordered': 'بن رہا ہے',
  'dn.st.eating': 'کھا رہے ہیں',
  'dn.st.bill': 'بل مانگا',
  'dn.st.clean': 'صفائی',
  'dn.st.late': 'دیر',
  'dn.t.bill': 'بل',
  'dn.t.late': 'دیر',
  'dn.t.min': '{n} منٹ',
  'dn.t.no_order_s': 'آرڈر نہیں',
  'seat.anyway.title': '{name} {table} پر آرڈر لے رہے ہیں · پھر بھی بٹھائیں؟',
  'seat.anyway.go': 'پھر بھی بٹھائیں',
  'dn.t.ordering': '{name} آرڈر لے رہے ہیں',
  'dn.t.seats': '{n} نشستیں',
  'dn.t.you': 'آپ',
  'dn.t.for': '{name} کے لیے',
  'dn.t.for_you': 'آپ کے لیے',
  'dn.t.printed': 'چیک بل پرنٹ',
  'tables.mark.check_old': 'پرانی رقم — دوبارہ پرنٹ کریں', // ⚠️ 05 v1.0.68 QA11-9
  'dn.t.not_sent': '{n} نہیں گئے',
  'dn.t.reopened': 'دوبارہ کھلا',
  'dn.st.drinks_ready': 'کاؤنٹر پر تیار',
  'dn.st.refunded': 'رقم واپس',
  'dn.st.ready': 'کھانا تیار',
  'dn.st.with_you': 'آپ کے پاس', // ⚠️ 02a v1.1.29 DN-86 (QA21-4)
  'dn.t.serve_now': 'ابھی پیش کریں',
  'dn.t.round_cooking': '1 راؤنڈ پک رہا ہے',
  'dn.t.rounds_cooking': '{n} راؤنڈ پک رہے ہیں',
  'dn.prom.with_you_s': 'پاس نے آپ کو دے دیا۔ ابھی پیش کریں۔',
  'dn.st.food': 'ادا · کھانا آ رہا ہے',
  // ⚠️ 02a v1.1.18 DN-47 – DN-50 / 02b v1.0.46 DN-B49 / 03b v1.0.27 KQ12-1 (QA12-1, QA12-6)
  'dn.st.paid': 'ادا',
  'dn.st.paid_n': 'ادا · {n} آ رہے ہیں',
  'dn.sl.paid': 'ادا',
  'dn.sl.clean': 'صفائی',
  'dn.sl.new_bill_sub': 'اسی میز پر نیا آرڈر',
  'dn.sl.clean_n': '{n} ابھی سرو نہیں ہوئے',
  'dn.sl.clean_sub': 'میز خالی کریں',
  'dn.cw.t2': '{n} ڈشیں ابھی سرو نہیں ہوئیں۔ پھر بھی صاف کریں؟',
  'clean.anyway': 'پھر بھی صاف کریں',
  'sheet.mark_clean': 'صاف کریں',
  'dn.cw.stay': 'یہ پاس پر {c} · میز صاف: پیک کریں یا حوالے کریں کے نام سے رہیں گی۔',
  'dn.held.sent': 'بھیج دیا',
  'dn.held.paid_naan': 'روکا ہوا نان بھیج دیا: بل ادا ہو گیا',
  'dn.held.paid_items': 'روکی ہوئی چیزیں بھیج دیں: بل ادا ہو گیا',
  'dn.held.removed': '{n} چیزیں کاؤنٹر پر ہٹا دی گئیں', // ⚠️ 05 v1.0.72 QA14-12: the counter removed a held round at pay
  'dn.held.round_removed': 'کاؤنٹر پر ہٹا دیا گیا',
  'dn.held.removed_one': '1 چیز کاؤنٹر پر ہٹا دی گئی',
  'pass.table_cleared': '· میز صاف: پیک کریں یا حوالے کریں',
  'dn.t.ready_n': 'تیار · {n}',
  'dn.t.items': '{n} آئٹم',
  'dn.t.food': 'کھانا',
  'dn.t.held': 'روکا ہوا',
  'dn.t.held_n': '{n} روکے ہوئے', // ⚠️ 02a v1.1.33 DN-102 (QA25T-10)
  'dn.t.naan_wait': 'نان رُکے ہیں',
  'dn.ny.ready': 'کھانا تیار · {n} ڈشیں',
  'dn.ny.ready_sub': 'پاس پر',
  'dn.ny.late_due': 'کھانا {t} تک آنا تھا',
  'dn.ny.naan': 'نان آپ کے کہنے پر',
  'dn.ny.naan_sub': 'کڑاہی {t} پر · نان ابھی بھیجیں؟',
  'dn.ny.food': 'ادا · کھانا آ رہا ہے · {n} آئٹم',
  'dn.ny.void_wait': 'منسوخی منتظر · {name}',
  'dn.ny.comp_wait': 'مفت کی منظوری منتظر · {name}',
  'dn.ny.discount_wait': 'رعایت منتظر · {name}',
  'dn.ny.approve_own': 'مینیجر اپنے فون پر جواب دیں گے',
  'dn.ny.approve_here': 'جواب دینے کے لیے ٹیپ کریں', // ⚠️ 01d v1.3.36 QA23-3
  'dn.z.count': '{n} میزیں · {f} خالی',
  'dn.ny.title': 'آپ کی ضرورت',
  'dn.ny.floor': 'فلور ابھی',
  'dn.ny.floor_sub': 'سب آرڈر لینے والے',
  'dn.ny.bill': 'بل مانگے {n} منٹ',
  'dn.ny.bill_sub': 'کیش یا کارڈ پوچھیں · ادائیگی کاؤنٹر پر',
  'dn.ny.late': '{n} منٹ دیر',
  'dn.ny.empty_t': 'آپ کی سب میزیں ٹھیک ہیں',
  'dn.ny.empty_p': 'تیار کھانا، دیر، بل اور ادائیگی یہاں فوراً دکھیں گے۔',
  'dn.ny.as_of': '{t} تک — بدل چکا ہو سکتا ہے',
  'dn.ban.offline': 'ہب بند ہے — کھلے بل کا راؤنڈ یہیں رُکے گا اور واپسی پر جائے گا؛ نئی میز کے لیے ہب چاہیے۔ فلور {t} تک کا ہے۔', // ⚠️ 02a QA19-15
  'dn.seat.pick': 'خالی میز چنیں',
  'dn.seat.none': 'ابھی کوئی میز خالی نہیں',
  'dn.seat.guests': '{g} مہمان',
  'dn.seat.title': '{c} پر بٹھائیں',
  'dn.seat.sub': '{floor} · {n} نشستیں · خالی',
  'dn.seat.q': 'کتنے مہمان؟',
  'dn.seat.big': '{g} مہمان · {n} نشستیں · {t} استعمال کریں',
  'dn.seat.big_none': '{g} مہمان · {n} نشستیں',
  'dn.seat.big_sub': 'صرف انتباہ — آپ پھر بھی یہیں بٹھا کر بھیج سکتے ہیں۔',
  'dn.seat.note': 'بھیجنے یا ‘ابھی بٹھائیں’ تک کچھ بُک نہیں ہوتا — واپس جائیں تو میز خالی رہے گی۔',
  'dn.seat.start': 'آرڈر شروع · {g} مہمان',
  'dn.seat.start_pick': 'آرڈر شروع',
  'dn.seat.pick_first': 'پہلے مہمانوں کی تعداد چنیں', // ⚠️ 02a v1.1.29 DN-89 (QA21-24)
  'dn.seat.only': 'ابھی بٹھائیں، آرڈر بعد میں',
  'dn.seat.use': '{t} استعمال کریں',
  // ⚠️ 02a v1.1.15 DN-22 / DN-19c (U3 table sheet; strings-table.md sl.*, bl.*, sh.*, lk.*, ap.*)
  'stage.served_by': 'سرو · {name}',
  'dn.sl.group': 'ٹیبل کے کام',
  'dn.sl.add': 'اور منگوائیں',
  'dn.sl.add_sub': 'اور 4 نان…',
  'dn.sl.add_locked': '{name} آرڈر لے رہے ہیں',
  'dn.sl.add_view': 'صرف دیکھیں',
  'dn.sl.serve': 'سرو کریں',
  'dn.sl.serve_n': '{n} تیار',
  'dn.sl.serve_none': 'کچھ تیار نہیں',
  'dn.sl.serve_pass': '{n} پاس پر', // ⚠️ 02a v1.1.33 DN-101 (QA25T-8)
  'dn.sl.bill': 'بل',
  'dn.sl.bill_sub': 'مانگیں · پرنٹ نہیں',
  'dn.sl.bill_asked': 'مانگا · {n} منٹ',
  'dn.sl.bill_off': 'پہلے آرڈر',
  'dn.sl.more': 'مزید اختیارات',
  'dn.sl.more_sub': 'منتقل · جوڑیں · دیں',
  // ⚠️ 02a v1.1.17 DN-40 (QA2 D2-29)
  'dn.sl.mw.move': 'منتقل',
  'dn.sl.mw.join': 'جوڑیں',
  'dn.sl.mw.split': 'الگ کریں',
  'dn.sl.mw.give': 'دیں',
  'dn.sl.mw.call': 'مدد بلائیں',
  'dn.sl.mw.guests_left': 'مہمان چلے گئے',
  'dn.sl.mw.cancel': 'منسوخ',
  'dn.sl.mw.release_mine': 'چھوڑ دیں',
  'dn.sl.mw.release_other': 'لاک کھولیں',
  'dn.prom.late_k': 'دیر — {t} تک آنا تھا',
  'dn.prom.late': '{n} منٹ دیر',
  'dn.prom.late_s': 'گاہک کو بتائیں۔',
  'dn.prom.drinks_k': 'کاؤنٹر پر تیار',
  'dn.prom.ready_k': 'کھانا پاس پر تیار',
  'dn.prom.ready': '{n} ڈشیں',
  // ⚠️ 02a v1.1.31 DN-94 (QA23-1 / QA23-9): the box's other places, each with its own dishes
  'dn.rd.refunded_n': '{n} کی رقم واپس', // ⚠️ 02a v1.1.31 DN-95 (QA23-9): a round header's refunded dishes
  'dn.n.dishes': '{n} ڈشیں', // ⚠️ 02a v1.1.33 DN-104 (QA25T-21)
  // ⚠️ 02a v1.1.31 DN-96 (QA23-1 with QA16-2): the dishes still at the Pass, each served on purpose
  'dn.prom.at_pass_k': 'پاس پر تیار',
  'dn.prom.dish': '{n} × {name}',
  'dn.prom.took': 'پیش کر دیا (میں لے گیا)',
  'dn.prom.took_label': 'پیش کیا {n} × {name} · {c}',
  'dn.prom.row_with_you': 'آپ کے پاس · {names}',
  'dn.prom.row_counter': 'کاؤنٹر پر تیار · {names}',
  'dn.prom.ready_s': 'ابھی لے جائیں۔',
  'dn.prom.part_s': 'یہ ابھی لے جائیں۔ باقی ابھی پک رہا ہے۔',
  // ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): the 5 s hold — not yet the counter's
  'dn.prom.asking_k': 'بل مانگ رہے ہیں',
  'dn.prom.asking': 'مانگ رہے ہیں…',
  'dn.sl.bill_asking': 'مانگ رہے ہیں…',
  'dn.prom.bill_k': 'بل {t} پر مانگا · کاؤنٹر کے پاس ہے',
  'dn.prom.bill': '{n} منٹ سے انتظار',
  'dn.prom.bill_s': 'کچھ پرنٹ نہیں ہوا۔ پوچھیں: کیش یا کارڈ؟ کیش اور کارڈ کی رقم الگ ہے۔',
  'dn.prom.bill_s_printed': 'چیک بل پرنٹ ہو گیا۔',
  'dn.prom.together_k': 'اگلا کھانا', // ⚠️ 02a v1.1.29 DN-87 (QA21-14)
  'dn.prom.karahi_k': 'کڑاہی آئے گی',
  'dn.prom.in': '{n} منٹ میں',
  'dn.prom.karahi_s': 'نان رُکا ہے — کڑاہی قریب ہو تو بھیجیں۔',
  // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): a plain held round waits (not a naan round)
  'dn.prom.held_s': '{n} منٹ میں · ایک راؤنڈ رُکا ہے',
  'dn.sv.all': '{c} · سب ⁨{n}⁩ دے دیے', // ⚠️ 05 v1.0.80 QA19-17: "Family 1 · 3", never "Family 13"
  'dn.sv.done': '{c} · ⁨{n}⁩ دے دیے', // ⚠️ 05 v1.0.80 QA19-17: "Family 1 · 3", never "Family 13"
  'dn.sv.weigh': 'پہلے وزن کریں — پھر سرو کریں',
  'dn.bl.ask': 'بل مانگیں',
  'dn.bl.asked_toast': '{c} کا بل مانگا',
  'dn.bl.undo': 'واپس',
  // ⚠️ 02a v1.1.15 §3.13 DN-19d: a lost hold (power cut / app killed inside the 5 s)
  'dn.bl.lost_t': 'بل ابھی نہیں مانگا گیا',
  'dn.bl.lost_s': '{time} پر بل مانگا تھا؛ وہ نہیں گیا۔',
  'dn.bl.ask_now': 'ابھی مانگیں',
  'dn.bl.cash': 'کیش',
  'dn.bl.card': 'کارڈ',
  'dn.bl.tax': 'ٹیکس {n}%',
  'dn.bl.counter': 'ادائیگی کاؤنٹر پر',
  'dn.bl.counter_sub': 'کیش {m} · کارڈ {c}۔',
  'dn.bl.print': 'چیک بل پرنٹ کریں',
  'dn.bl.print_where': 'کاؤنٹر پرنٹر پر',
  'dn.bl.printed': '{printer} پر پرنٹ ہوا',
  'dn.bl.no_printer': 'بل پرنٹر نہیں — کاؤنٹر سے کہیں',
  'dn.bl.paid': 'یہ بل ادا ہو چکا ہے',
  'dn.bl.asked_again': 'دوبارہ؟ کچھ بھیجنا نہیں — کاؤنٹر کے پاس پہلے سے ہے۔',
  // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-30)
  'dn.total': 'اب تک بل · سروس چارج اور ٹیکس سے پہلے',
  'dn.held.after': 'رُکا · کڑاہی کے بعد',
  'dn.held.send_naan': 'نان بھیجیں',
  // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): a plain held round's Send
  'dn.held.send_now': 'ابھی بھیجیں',
  'dn.lk.t': '{name} یہاں آرڈر لے رہے ہیں',
  'dn.lk.s': 'آپ دیکھ، پیش اور بل مانگ سکتے ہیں۔',
  'dn.ap.comp': 'مفت کا انتظار · {units} {item}',
  'dn.ap.t': 'منسوخی کا انتظار · {units} {item}',
  'dn.ap.s': '{name} نے پوچھا · مینیجر اپنے فون پر جواب دیں گے۔',
  'dn.ap.s_for': '{name} نے پوچھا · {waiting}', // ⚠️ 01d v1.3.41 QA26-5
  'dn.ap.s_anon': 'مینیجر اپنے فون پر جواب دیں گے۔', // ⚠️ 01d v1.3.41 QA26-5
  'dn.ap.take_back': 'واپس لیں',
  'dn.ctx.table': 'میز {c}',
  'dn.ctx.table_sub': '{floor} · {g} مہمان · {who}',
  'dn.back.floor': 'فلور',
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5 / D2-25): "table changed" names the table and has a way back
  'dn.ctx.changed': 'میز بدل گئی',
  'dn.changed': '{c} بدل گئی — جوڑی، الگ یا منتقل ہوئی۔',
  'dn.changed.kept': '{c} بدل گئی — جوڑی، الگ یا منتقل ہوئی۔ آپ کا آرڈر ہولڈ میں محفوظ ہے۔',
  'dn.changed.kept_anon': 'یہ میز بدل گئی — جوڑی، الگ یا منتقل ہوئی۔ آپ کا آرڈر ہولڈ میں محفوظ ہے۔',
  'dn.changed.back': 'فلور پر واپس',
  'dn.changed.open': '{c} کا آرڈر کھولیں',
  'dn.c.send_to': '{c} کو بھیجیں',
  'dn.c.ask': 'پہلے مشروبات؟',
  'dn.c.ask_now': 'مشروبات ابھی، کھانا {t}',
  'dn.c.ask_all': 'سب ایک ساتھ {t}',
  'dn.c.ask_now_plain': 'مشروبات ابھی، کھانا بعد میں',
  'dn.c.ask_all_plain': 'سب ایک ساتھ',
  'dn.c.for': '{c} کا آرڈر · {g} مہمان',
  'dn.c.first': 'پہلا آرڈر · ابھی کچھ نہیں گیا',
  // ⚠️ 02b v1.0.42 DN-G7 (strings-table c.after, c.after_btn, c.grp_after, c.naan_note; the rest new, no frame)
  'dn.c.after': 'کڑاہی کے بعد · آپ بھیجیں گے',
  'dn.c.after_btn': 'کڑاہی کے بعد',
  'dn.c.grp_after': 'کڑاہی کے بعد · گرم',
  'dn.c.naan_note': 'نان: کڑاہی تیار ہو تو ‘نان بھیجیں’ دبائیں',
  'dn.c.not_sent': 'نہیں گیا · {why}',
  'dn.c.why_bill': 'بل کھلا نہیں',
  'dn.c.why_table': 'میز بدل گئی',
  'dn.c.why_first': 'کڑاہی والا آرڈر نہیں گیا',
  'dn.c.ns_discard': 'ختم کریں',
  'dn.c.ns_hold': 'دوبارہ روکیں',
  'dn.c.ns_send': 'ابھی بھیجیں',
  'dn.c.ns_confirm': 'نان ابھی کچن جائے گا',
  'dn.l.title': '{c} کا آرڈر نہیں گیا',
  'dn.l.body': '{n} آئٹم · {m}۔ بھیجنے تک میز بُک نہیں۔',
  'dn.l.body_seated': '{n} آئٹم · {m}۔ بھیجنے تک کچن میں کچھ نہیں جائے گا۔',
  'dn.l.hold': '{c} کیلئے رکھیں',
  'dn.l.stay': 'یہیں رہیں',
  'dn.l.discard': 'ختم کریں',
  'dn.send.needs_hub': '{c} پر بٹھانے کے لیے ہب چاہیے',
  'dn.send.needs_hub_p': 'میز ابھی بُک نہیں۔ آپ کا آرڈر یہیں محفوظ ہے — ہب واپس آئے تو دوبارہ بھیجیں۔',
  'dn.send.unsent_back': '1 آرڈر نہیں بھیجا گیا',
  'dn.kept.notice': '{t} کا آرڈر نہیں بھیجا گیا', // ⚠️ 02a v1.1.23 DN-74; Urdu to confirm
  'dn.kept.open': 'کھولیں',
  'dn.send.unsent_send': 'بھیجیں',
  'dn.send.unsent_checking': '1 آرڈر چیک ہو رہا ہے…',
  'dn.send.unsent_unsure': 'پتا نہیں 1 آرڈر بھیجا گیا یا نہیں',
  'dn.send.unsent_retry': 'دوبارہ چیک کریں',
  'dn.send.retry': 'دوبارہ بھیجیں',
  'dn.send.taken': '{who} نے ابھی {c} پر بٹھایا',
  'dn.send.taken_anon': '{c} پر ابھی کسی نے بٹھایا',
  'dn.send.taken_p': 'کچھ نہیں گیا۔ آپ کا آرڈر اس ٹیبلٹ پر محفوظ ہے۔',
  'dn.send.cleaning': '{c} پہلے صاف کرنی ہے',
  'dn.err.moved_t': '{c} {who} کو دے دی گئی',
  'dn.err.moved_p': 'کچھ نہیں گیا۔ آپ کے {n} آئٹم اس ٹیبلٹ پر محفوظ ہیں۔',
  'dn.err.keep': 'رُکا ہوا رکھیں',
  'dn.err.send_to': '{who} کو بھیجیں',
  'dn.err.no_grant': 'کسی اور کی میز پر صرف مینیجر بھیج سکتا ہے۔',
  // ⚠️ 02a v1.1.15 DN-22 §8 Quick add (frame QuickAdd; hand-off strings qa.*); the round is "آرڈر 2" (no ordinal suffix)
  'dn.qa.title': '{c} میں اضافہ — اور؟',
  'dn.qa.bill_no': 'بل نہیں مانگا',
  'dn.qa.bill_asked': 'بل مانگا گیا',
  'dn.qa.lead': 'یہ میز کیا منگواتی ہے، اور ابھی کیا ساتھ جاتا ہے',
  'dn.qa.on_table': '{m} · اس میز پر {n}',
  'dn.qa.empty': 'یہاں ابھی کچھ نہیں منگوایا — پورا مینو کھولیں',
  'dn.qa.menu': 'پورا مینو',
  'dn.qa.send': '{c} کو بھیجیں · آرڈر {nth}',
  'dn.qa.sent': '{c} کو بھیج دیا',
  'dn.qa.nth_st': '{n}',
  'dn.qa.nth_nd': '{n}',
  'dn.qa.nth_rd': '{n}',
  'dn.qa.nth_th': '{n}',
  // ⚠️ 01d v1.3.25 DN-16 (frames WaiterReady Urdu, WaiterEmpty; strings-table.md ph.*)
  'ph.sub': '{name} · {floors}', // ⚠️ GAPS DN-G30
  'ph.floor_sep': ' + ',
  'ph.title': 'کھانا تیار',
  'ph.empty_t': 'پاس پر کچھ نہیں',
  'ph.empty_p': 'آپ کے فلور کا کھانا تیار ہو تو میز نمبر کے ساتھ یہاں بجے گا۔',
  'ph.r1': '{n} ڈشیں · {who}',
  'ph.dishes': '{n} ڈشیں',
  'ph.yours': 'آپ کی میز',
  'ph.theirs': '{name} کی میز',
  'ph.at_pass': '{lines} · پاس پر',
  'ph.list_sep': '، ',
  'ph.serve': 'میں نے {c} کو دے دیا · {n} ڈشیں',
  'ph.who': '{holder} کو ‘{me} نے دیا’ دکھے گا',
  'ph.already': 'پہلے ہی پیش ہو گیا',
  'ph.weigh_first': 'پہلے وزن کریں — پھر سرو کریں',
  // ⚠️ 02a v1.1.16 §8 More (DN-23, frame SheetMore; strings-table.md mo.*; 02a-dine/urdu-todo.md)
  'dn.mo.title': '{c} کیلئے مزید',
  'dn.mo.seated': '{m} منٹ سے بیٹھے',
  'dn.mo.no_order': 'ابھی آرڈر نہیں',
  'dn.mo.orders': '{n} آرڈر',
  'dn.mo.move': 'دوسری میز پر منتقل',
  'dn.mo.move_s': 'وہی لوگ، بڑی میز',
  'dn.mo.join': 'میز جوڑیں',
  'dn.mo.join_s': 'دو میزیں ملائیں · ایک ہی فلور',
  'dn.mo.split': 'لوگ الگ کریں',
  'dn.mo.split_live': 'آرڈر دوسری میز پر بھیجیں',
  'dn.mo.split_s': 'الگ کرنے کیلئے آرڈر چاہیے',
  'dn.mo.split_first': 'پہلے الگ کریں',
  'dn.mo.give': 'میز کسی اور کو دیں',
  'dn.mo.give_s': 'دوسرا آرڈر لینے والا سنبھالے',
  'dn.mo.call': 'مددگار بلائیں',
  'dn.mo.call_s': 'پانی، پلیٹیں، صفائی',
  'dn.mo.release': 'مہمان چلے گئے — میز خالی کریں',
  'dn.mo.release_s': 'صرف جب کچھ آرڈر نہ ہوا',
  'dn.mo.cancel': 'اس میز کا آرڈر منسوخ',
  'dn.mo.cancel_s': 'صرف آپ کی میز · مینیجر منظور کرے',
  'dn.mo.let_go': 'میز چھوڑ دیں',
  'dn.mo.release_other': '{name} کا لاک کھولیں',
  'dn.mo.theirs': '{name} کی میز',
  // ⚠️ 02a v1.1.16 §8 Move / Join (DN-24, DN-25; strings-table.md mv.*, jn.*; 02a-dine/urdu-todo.md)
  'dn.mv.title': '{c} کو منتقل کریں…',
  'dn.mv.sub': 'میز چنیں',
  'dn.mv.lead': 'خالی میزیں · {g} مہمانوں کو {g} نشستیں',
  'dn.mv.lead_free': 'خالی میزیں',
  'dn.mv.seats': '{n} نشستیں',
  'dn.mv.small': 'چھوٹی',
  'dn.mv.go': '{t} پر منتقل کریں',
  'dn.jn.title': '{c} سے جوڑیں',
  'dn.jn.lead': '{c} کے ساتھ خالی میز جوڑیں · صرف یہی فلور',
  'dn.jn.total': 'ملا کر {n} نشستیں',
  // ⚠️ 02a v1.1.17 DN-38 (QA2 D2-23)
  'dn.jn.yours': 'آپ کی میز',
  'dn.jn.theirs': '{name} کی میز',
  'dn.jn.st.seated': 'بیٹھے ہیں',
  'dn.jn.st.ordered': 'بن رہا ہے',
  'dn.jn.st.eating': 'کھا رہے',
  'dn.jn.st.bill': 'بل مانگا',
  'dn.jn.go': '{c} + {t} جوڑیں · {n} نشستیں',
  'dn.jn.other_floor': 'دوسرے فلور کی میزیں نہیں جُڑ سکتیں۔',
  'dn.jn.other_floor_err': '{t} دوسرے فلور پر ہے — دوسرے فلور کی میزیں نہیں جُڑ سکتیں۔',
  // ⚠️ 02a v1.1.16 §8 Give the table to… (DN-26; strings-table.md gv.*; 02a-dine/urdu-todo.md)
  'dn.gv.title': '{c} دیں…',
  'dn.gv.sub': '{name} کی میز · آپ مینیجر ہیں',
  'dn.gv.sub_mine': 'آپ کی میز',
  'dn.gv.lead': '{name} سے {c} کون لے گا؟',
  'dn.gv.working': 'کام پر · {n} میزیں',
  'dn.gv.off': 'سائن اِن نہیں',
  'dn.gv.none': 'ابھی کوئی اور {c} نہیں لے سکتا۔',
  'dn.gv.why': 'کیوں',
  'dn.gv.r2': 'زیادہ میزیں',
  'dn.gv.cart': '{name} کے ٹیبلٹ پر نہ بھیجا گیا کارٹ رُکا ہوا رہے گا — ضائع نہیں ہوگا۔',
  'dn.gv.go': '{c} {name} کو دیں',
  // ⚠️ 02a v1.1.16 §8 CleanWarn / TABLE_NOT_YOURS (DN-27; strings-table.md cl2.*; 02a-dine/urdu-todo.md)
  'dn.cw.title': '{c} صاف کریں؟',
  'dn.cw.t': '{n} آئٹم ابھی کچن میں ہیں',
  'dn.cw.s': 'ابھی صاف کیا تو اگلی پارٹی کو مل سکتی ہیں۔',
  'dn.cw.mgr': 'مینیجر اپنے فون پر منظور کرے۔',
  'dn.cw.ask': '{c} صاف کرنے کیلئے مینیجر سے پوچھیں',
  'dn.cw.not_yours': '{c} {name} کی میز ہے — صرف {name} یا مینیجر اسے خالی کر سکتے ہیں۔',
  'dn.cw.locked': '{name} {c} پر آرڈر لے رہے ہیں — {name} یا مینیجر سے کہیں۔',
  // ⚠️ 02a v1.1.16 §8 Split back (DN-30; 02a-dine/urdu-todo.md)
  'dn.sp.split_off': 'الگ کی گئی · {n} آرڈر',
  // ⚠️ 02a v1.1.16 §8 Offline sheet (DN-29; strings-table.md of.*; 02a-dine/urdu-todo.md)
  'dn.of.chip': '{t} تک',
  'dn.of.t': 'ہب بند · یہ {c} {t} تک کا',
  'dn.of.s': 'بھیجنا، سرو، بل اور صفائی صرف {c} کیلئے اس ٹیبلٹ پر رُکیں گے۔ پیسے اور منتقلی کیلئے ہب چاہیے۔',
  'dn.sl.bill_queued': 'قطار میں',
  'billing.dayclose.report_printed': "دن کی رپورٹ {n} {printer} پر پرنٹ ہو گئی۔ کل کا دن تب شروع ہوگا جب کوئی دن شروع کرے گا۔", // ⚠️ 05 v1.0.70
  'billing.dayclose.report_not_printed': "دن کی رپورٹ {n} · پرنٹ نہیں ہوئی · {printer}۔ پرنٹر واپس آنے پر پرنٹ ہو جائے گی۔", // ⚠️ 05 v1.0.70
  // 05 v1.0.97 B-2 (10 row B-2): the day-close result's backup state
  'billing.dayclose.backup.running': 'بیک اپ جاری ہے — کمپیوٹر بند نہ کریں',
  'billing.dayclose.backup.done': 'بیک اپ مکمل: آپ کمپیوٹر بند کر سکتے ہیں',
  'billing.dayclose.backup.local_only': 'بیک اپ اس کمپیوٹر پر محفوظ ہو گیا۔ USB ناکام: {reason}۔ آپ کمپیوٹر بند کر سکتے ہیں اور مینیجر کو بتائیں',
  'billing.dayclose.backup.failed': 'بیک اپ ناکام: کمپیوٹر بند نہ کریں، سپورٹ کو{support} فون کریں',
  'billing.dayclose.backup.due': 'بند ہونے کے بعد بیک اپ نہیں بنا', // ⚠️ 10 v0.22 BR-23 draft, native read pending
  'billing.dayclose.backup.r.not_found': 'USB اسٹک نہیں ملی',
  'billing.dayclose.backup.r.disk_full': 'USB اسٹک بھری ہوئی ہے',
  'billing.dayclose.backup.r.read_only': 'USB اسٹک پر لکھا نہیں جا سکتا',
  'billing.dayclose.backup.r.hash_mismatch': 'کاپی کی جانچ درست نہیں نکلی',
  'billing.dayclose.backup.r.local_failed': 'اس کمپیوٹر پر کاپی ناکام ہوئی',
  'billing.dayclose.backup.r.never': 'USB اسٹک پر ابھی کوئی بیک اپ نہیں',
  'billing.desk.give_backs': "واپس دیں", // ⚠️ 05 v1.0.70
  'billing.desk.give_back_row': "{amount} واپس دیں · {ref}", // ⚠️ 05 v1.0.70
  'billing.desk.give_back_sub': "بل {bill} · {name} نے منظور کیا", // ⚠️ 05 v1.0.70
  'billing.desk.give_back_sub_plain': "بل {bill} · منظور", // ⚠️ 05 v1.0.70
  'desk.sm4.cash_back': "واپس دیا گیا کیش (واپسی)", // ⚠️ 05 v1.0.70
  'desk.sm4.net_cash': "خالص کیش", // ⚠️ 05 v1.0.70
  'billing.sm1.scope_help_every': "ہر بل: ڈائن اِن، ٹیک اوے، پارکنگ اور بعد میں ادائیگی والے سب بلوں پر سروس چارج لگتا ہے۔", // ⚠️ 05 v1.0.70
  'desk.sm4.rider_out': 'کھلے پیسے دیے', // ⚠️ 05 v1.0.102 DZ-5 (12 v1.6 QA R3-13; no "float" on screen, R5-49)
  'desk.sm4.rider_back': 'رائیڈر سے کیش واپس',
  'desk.sm4.rider_repaid': 'رائیڈر کی کمی ادا',
  'desk.sm4.rider_floats_back': 'کھلے پیسے واپس', // ⚠️ 05 v1.0.103 DZ-8 (owner D-13, QA R3-19 (1)(2); no "float" on screen, R5-49)
  'desk.sm4.rider_short': 'رائیڈر کی کمی',
  'desk.sm4.rider_extra': 'رائیڈر سے زائد',
  'desk.sm4.riders_handed_in': 'رائیڈرز نے جمع کرائے',
  'desk.sm4.rider_for_bills': 'بلوں کا کیش، وصول شدہ کیش میں',
  'desk.sm4.rider_written_off': 'رائیڈر کی کمی معاف',
  'desk.sm4.advances_returned': "واپس آئے ایڈوانس", // ⚠️ 05 v1.0.71
  'desk.sm4.petty_in': 'پیٹی کیش اندر', // ⚠️ 05 v1.0.76 QA17-4
  'desk.sm4.petty_out': 'پیٹی کیش باہر', // ⚠️ 05 v1.0.76 QA17-4
  'desk.sm4.to_safe': 'سیف میں کیش ({n})', // ⚠️ 05 v1.0.76 QA17-4
  'billing.desk.disc_rejected_by': 'رعایت نامنظور · {id} · {name} نے', // ⚠️ 05 v1.0.73 QA15-14
  'billing.desk.disc_rejected': 'رعایت نامنظور · {id}', // ⚠️ 05 v1.0.73 QA15-14
  'billing.desk.open_failed': "{id} نہیں کھلا · کنکشن دیکھیں اور دوبارہ Enter دبائیں", // ⚠️ 05 v1.0.71
  'alerts.reconnecting_as_of': "دوبارہ جُڑ رہا ہے… · {time} تک", // ⚠️ 05 v1.0.71
  'billing.report.printed_ack': "پرنٹ ہو گیا · {printer}", // ⚠️ 05 v1.0.71
  'billing.desk.refunded_net': "پوری رقم واپس · خالص {n}", // ⚠️ 05 v1.0.71
  'billing.desk.refunded_chip': 'رقم واپس', // ⚠️ 05 v1.0.72 QA14-19: a Paid row returned in full
  'send.ready_now': 'ابھی تیار', // ⚠️ 05 v1.0.81 QA21-11; Urdu to confirm
  // ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2)); Urdu to confirm
  'send.not_ready': 'نہیں گیا — آرڈر مکمل نہیں۔ جو دکھا رہا ہے وہ ٹھیک کریں، پھر بھیجیں۔',
  'send.key_pay_first_only': 'بھیجیں اور پیسے لیں صرف پہلے پیسوں والے آرڈر کیلئے ہے — بھیجنے کیلئے F9 دبائیں',
  'send.key_no_pay': 'یہاں بھیجیں اور پیسے لیں نہیں — بھیجنے کیلئے F9 دبائیں',
  'billing.desk.note_required': 'نوٹ (ضروری)', // ⚠️ 05 v1.0.88 QA24-12; Urdu to confirm
  'billing.desk.note_optional': 'نوٹ (اختیاری)', // ⚠️ 05 v1.0.88 QA24-12; Urdu to confirm
  'billing.desk.note_required_why': '{reason} کے لیے چند الفاظ لکھیں: کیا ہوا؟', // ⚠️ 05 v1.0.88 QA24-12; Urdu to confirm
  'billing.desk.not_printed_chip': 'پرنٹ نہیں ہوا', // ⚠️ 05 v1.0.81 QA21-5; Urdu to confirm
  'billing.desk.ret_err_title': 'واپسی نہیں مانگی گئی', // ⚠️ 05 v1.0.81 QA21-1: a refused return, never payment wording; Urdu to confirm
  'billing.desk.ret_share': 'اس کا کچھ حصہ {refs} پر ادا ہوا · سب واپس دینے کے لیے وہاں سے بھی واپس کریں', // ⚠️ 05 v1.0.81 QA21-1: an equal / amount split's share; Urdu to confirm
  'billing.desk.ret_all': 'پورا بل · ہر رسید: {refs}', // ⚠️ 05 v1.0.81 QA21-1: Whole bill on a split bill; Urdu to confirm
  'billing.desk.ret_charge_elsewhere': 'ڈیلیوری چارجز رسید {ref} پر ہیں — وہاں سے واپس کریں', // ⚠️ 12 v1.6 (owner D-26); Urdu to confirm
  'billing.desk.ret_charge': 'ڈیلیوری چارجز {amount} سمیت', // ⚠️ 12 v1.6 (QA R3-24, owner D-22); Urdu to confirm
  'billing.desk.share_left': '{item} · {ref} پر حصہ ابھی ادا شدہ ہے', // ⚠️ 05 v1.0.81 QA21-1: the rest of a returned line; Urdu to confirm
  'billing.desk.share_return': '{ref} سے واپس کریں', // ⚠️ 05 v1.0.81 QA21-1; Urdu to confirm
  'billing.report.taker_cash_back': "{name} · نقد واپسی", // ⚠️ 05 v1.0.71
  // ---- 08d u1: the device Inventory screen; draft, no Urdu frame for 08d (docs/design/handoff/08d/urdu-todo-u1.md) ----
  'inventory.loading': 'انوینٹری لوڈ ہو رہی ہے…', // not in strings-table.md; Urdu to confirm
  'inventory.hub_down': 'ہب سے رابطہ نہیں — جو آپ نے لکھا وہ اس آلے پر محفوظ ہے', // not in strings-table.md; Urdu to confirm
  'inventory.retry': 'دوبارہ کوشش کریں', // not in strings-table.md; Urdu to confirm
  'inventory.not_set_up': 'انوینٹری سیٹ اپ نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.start_day': 'پہلے دن شروع کریں', // not in strings-table.md; Urdu to confirm
  'inventory.dropped': 'انوینٹری کی کچھ سیٹنگز پڑھی نہیں جا سکیں', // not in strings-table.md; Urdu to confirm
  'inventory.day_open': 'کاروباری دن {date} · کھلا', // not in strings-table.md; Urdu to confirm
  'inventory.day_closed': 'کاروباری دن {date} · بند', // not in strings-table.md; Urdu to confirm
  'inventory.sheet_closed': 'اس دن کی شیٹ بند ہو چکی ہے', // not in strings-table.md; Urdu to confirm
  'inventory.todays_cost': 'آج کی لاگت', // not in strings-table.md; Urdu to confirm
  'inventory.menu_cost': 'مینو لاگت', // not in strings-table.md; Urdu to confirm
  'inventory.no_cost': 'ابھی لاگت نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.received': 'وصول', // not in strings-table.md; Urdu to confirm
  'inventory.transfer_in': 'ٹرانسفر آمد', // not in strings-table.md; Urdu to confirm
  'inventory.waste': 'ضائع', // not in strings-table.md; Urdu to confirm
  'inventory.count': 'گنتی', // not in strings-table.md; Urdu to confirm
  'inventory.pieces': '{n} عدد', // not in strings-table.md; Urdu to confirm
  'inventory.not_counted': 'گنا نہیں گیا', // not in strings-table.md; Urdu to confirm
  'inventory.counted_by': '{name} نے {time} پر گنا', // not in strings-table.md; Urdu to confirm
  'inventory.estimated': 'اندازہ', // not in strings-table.md; Urdu to confirm
  'inventory.after_count': 'گنتی کے بعد — دوبارہ گنیں؟', // not in strings-table.md; Urdu to confirm
  'inventory.a_items': 'کچا سامان', // not in strings-table.md; Urdu to confirm
  'inventory.cooked_items': 'تیار اشیاء', // not in strings-table.md; Urdu to confirm
  'inventory.unit.piece': 'عدد', // not in strings-table.md; Urdu to confirm
  'inventory.unit.piece_one': 'عدد', // not in strings-table.md; Urdu to confirm
  'inventory.per.piece': 'عدد', // not in strings-table.md; Urdu to confirm
  'inventory.action.receive': 'مال وصول کریں', // not in strings-table.md; Urdu to confirm
  'inventory.action.transfer': 'ٹرانسفر وصول کریں', // not in strings-table.md; Urdu to confirm
  'inventory.action.waste': 'ضائع درج کریں', // not in strings-table.md; Urdu to confirm
  'inventory.action.undo': 'اندراج واپس لیں', // not in strings-table.md; Urdu to confirm
  'inventory.f.item': 'آئٹم', // not in strings-table.md; Urdu to confirm
  'inventory.f.unit': 'اکائی', // not in strings-table.md; Urdu to confirm
  'inventory.f.qty': 'مقدار', // not in strings-table.md; Urdu to confirm
  'inventory.f.pieces': 'عدد', // not in strings-table.md; Urdu to confirm
  'inventory.f.supplier': 'سپلائر (اختیاری)', // not in strings-table.md; Urdu to confirm
  'inventory.f.from': 'کہاں سے', // not in strings-table.md; Urdu to confirm
  'inventory.f.add_line': 'آئٹم شامل کریں', // not in strings-table.md; Urdu to confirm
  'inventory.f.remove_line': 'ہٹائیں', // not in strings-table.md; Urdu to confirm
  'inventory.f.stage': 'مرحلہ', // not in strings-table.md; Urdu to confirm
  'inventory.f.reason': 'وجہ', // not in strings-table.md; Urdu to confirm
  'inventory.f.note': 'نوٹ', // not in strings-table.md; Urdu to confirm
  'inventory.stage.raw': 'کچا', // not in strings-table.md; Urdu to confirm
  'inventory.stage.cooked': 'تیار', // not in strings-table.md; Urdu to confirm
  'inventory.reason.spoiled': 'خراب', // not in strings-table.md; Urdu to confirm
  'inventory.reason.expired': 'میعاد ختم', // not in strings-table.md; Urdu to confirm
  'inventory.reason.dropped': 'گر گیا', // not in strings-table.md; Urdu to confirm
  'inventory.reason.burnt': 'جل گیا', // not in strings-table.md; Urdu to confirm
  'inventory.reason.quality_reject': 'کوالٹی میں رد', // not in strings-table.md; Urdu to confirm
  'inventory.reason.other': 'دیگر', // not in strings-table.md; Urdu to confirm
  'inventory.waste.cooked_hint': 'تیار: منسوخ پلیٹیں خود گنی جاتی ہیں۔ انہیں یہاں درج نہ کریں۔', // not in strings-table.md; Urdu to confirm
  'inventory.count.help_total': 'سب کچھ گنیں، ہر جگہ کا ملا کر ایک ٹوٹل لکھیں', // not in strings-table.md; Urdu to confirm
  'inventory.count.help_last_night': 'کل رات کی گنتی درج کریں', // not in strings-table.md; Urdu to confirm
  'inventory.count.help_day': '{date} کی گنتی درج کریں', // Urdu to confirm
  'inventory.count.last_night_day': 'گزشتہ رات کا دن گنیں ({date})', // not in strings-table.md; Urdu to confirm
  'inventory.count.save': 'گنتی محفوظ کریں', // not in strings-table.md; Urdu to confirm
  'inventory.save': 'محفوظ کریں', // not in strings-table.md; Urdu to confirm
  'inventory.saved': 'محفوظ ہو گیا', // not in strings-table.md; Urdu to confirm
  'inventory.saved_open_day': 'کھلے دن پر محفوظ ہو گیا', // not in strings-table.md; Urdu to confirm
  'inventory.my_entries': 'آج کے اندراج', // not in strings-table.md; Urdu to confirm
  'inventory.undo.note_missing': 'وجہ لکھیں', // not in strings-table.md; Urdu to confirm
  'inventory.undo.note': 'کیوں (ضروری)', // not in strings-table.md; Urdu to confirm
  'inventory.undo.correct': 'صحیح مقدار لکھیں', // docs/design/08e/phase-5/26 (QA P5-07); Urdu to confirm
  'inventory.undo.confirm': 'واپس لیں', // not in strings-table.md; Urdu to confirm
  'inventory.large.title': 'بڑی مقدار — یقین ہے؟', // not in strings-table.md; Urdu to confirm
  'inventory.large.body': '{name}: {qty} اب تک کی سب سے بڑی مقدار ({max}) کے 5 گنا سے زیادہ ہے۔', // not in strings-table.md; Urdu to confirm
  'inventory.large.confirm': 'ہاں، محفوظ کریں', // not in strings-table.md; Urdu to confirm
  'inventory.qty_invalid': 'عدد درج کریں', // not in strings-table.md; Urdu to confirm
  // 08 v1.4.5 §8.4 (S1b-6 – S1b-12); *…* = bold
  'inventory.entry.wait': 'ابھی تصدیق نہیں ہوئی', // Urdu to confirm
  'inventory.entry.is_receive': 'مال وصول', // Urdu to confirm
  'inventory.entry.is_undo': 'اندراج کی واپسی', // Urdu to confirm
  'inventory.entry.is_close': 'شیٹ کی بندش', // Urdu to confirm
  'inventory.entry.more': 'اور {n} مزید', // Urdu to confirm
  'inventory.entry.dont': 'اسے دوبارہ نہ لکھیں، نہ یہاں، نہ کسی اور ٹیبلٹ پر۔', // Urdu to confirm
  'inventory.entry.dont_know': 'معلوم نہیں کہ محفوظ ہوئی یا نہیں۔ "چیک کریں" ہب پر دیکھتا ہے، دوبارہ کچھ نہیں بھیجتا۔', // Urdu to confirm
  'inventory.entry.total_receive': 'ہب پر {date} کو {name} کی کل وصولی:', // Urdu to confirm
  'inventory.entry.total_transfer': 'ہب پر {date} کو {name} کی کل ٹرانسفر وصولی:', // Urdu to confirm
  'inventory.entry.total_waste': 'ہب پر {date} کو {name} کا کل ضائع:', // Urdu to confirm
  'inventory.entry.try': 'دوبارہ کوشش کریں', // Urdu to confirm
  'inventory.entry.check': 'چیک کریں', // Urdu to confirm
  'inventory.entry.checking': 'دیکھ رہے ہیں…', // Urdu to confirm
  'inventory.entry.first': 'پہلے اوپر والی انٹری مکمل کریں۔', // Urdu to confirm
  'inventory.entry.signed_out': 'دوبارہ سائن اِن کریں، پھر دوبارہ کوشش کریں۔', // Urdu to confirm
  'inventory.entry.denied': 'آپ کو اس کی اجازت نہیں۔ کسی ایسے سے کہیں جسے ہو۔', // Urdu to confirm
  'inventory.entry.back_to': '{line}: یہ محفوظ نہیں ہوئی۔ {why}۔ {name} کو سائن اِن کرنے پر فارم دوبارہ ملے گا۔', // Urdu to confirm
  'inventory.entry.saved': 'محفوظ ہو گیا: {line}', // Urdu to confirm
  'inventory.entry.look': 'فہرست میں دیکھیں', // Urdu to confirm
  'inventory.entry.not_sure': 'ہب اس انٹری کی تصدیق نہیں کر سکا۔', // Urdu to confirm
  'inventory.entry.look_receive': '{date} کی وصولیاں یہ ہیں:', // Urdu to confirm
  'inventory.entry.look_transfer': '{date} کی ٹرانسفر وصولیاں یہ ہیں:', // Urdu to confirm
  'inventory.entry.look_waste': '{date} کو یہ ضائع لکھا گیا:', // Urdu to confirm
  'inventory.entry.look_count': '{date} کی گنتیاں یہ ہیں:', // Urdu to confirm
  'inventory.entry.look_reverse': '{date} کی انٹریاں یہ ہیں:', // Urdu to confirm
  'inventory.entry.look_sheet': '{date} کی روزانہ شیٹ دیکھیں:', // Urdu to confirm
  'inventory.entry.no_sheet': 'اس دن کی شیٹ ابھی نہیں بنی', // Urdu to confirm
  'inventory.entry.look_what': 'اگر فہرست میں ہے تو محفوظ ہے۔ اگر نہیں، تو {advice}', // Urdu to confirm
  'inventory.entry.look_undo_what': 'اگر انٹری ابھی فہرست میں ہے تو واپس نہیں ہوئی۔ پھر اسے دوبارہ واپس کریں۔', // Urdu to confirm
  'inventory.entry.again': 'دوبارہ لکھیں۔', // Urdu to confirm
  'inventory.entry.again_count': 'دوبارہ گنیں۔', // Urdu to confirm
  'inventory.entry.no_list': 'فہرست نہیں کھل سکی۔ تھوڑی دیر میں دوبارہ دیکھیں۔', // Urdu to confirm
  'inventory.entry.ask_look': '{name} سے کہیں کہ وہ دیکھیں۔', // Urdu to confirm
  'inventory.entry.checked': 'دیکھ لیا', // Urdu to confirm
  'inventory.entry.not_saved': 'یہ محفوظ نہیں ہوئی', // Urdu to confirm
  'inventory.entry.new_day': 'نیا دن شروع ہو چکا ہے۔ یہ انٹری {date} کی تھی۔', // Urdu to confirm
  'inventory.entry.day_closed': 'دن بند ہو چکا ہے۔ یہ انٹری {date} کی تھی۔', // Urdu to confirm
  'inventory.entry.last_count': 'گزشتہ رات کی گنتی', // Urdu to confirm
  'inventory.entry.day_count': '{date} کی گنتی', // Urdu to confirm
  'inventory.entry.last_night': 'گزشتہ رات', // Urdu to confirm
  'inventory.entry.count_first': 'پہلے {count} کریں۔', // Urdu to confirm
  'inventory.entry.enter_receive': 'آج صرف تب لکھیں جب یہ {count} میں *شامل نہیں* تھی۔', // Urdu to confirm
  'inventory.entry.enter_waste': 'آج صرف تب لکھیں جب یہ کھانا {count} میں *شامل* تھا۔', // Urdu to confirm
  'inventory.entry.enter_receive_later': 'نیا دن شروع ہونے پر صرف تب لکھیں جب یہ {count} میں *شامل نہیں* تھی۔', // Urdu to confirm
  'inventory.entry.enter_waste_later': 'نیا دن شروع ہونے پر صرف تب لکھیں جب یہ کھانا {count} میں *شامل* تھا۔', // Urdu to confirm
  'inventory.entry.unsure': 'یقین نہیں؟ تو {advice}', // Urdu to confirm
  'inventory.entry.ask_receive': 'نہ لکھیں۔ جس نے مال وصول کیا اس سے پوچھیں۔', // Urdu to confirm
  'inventory.entry.ask_waste': 'نہ لکھیں۔ جس نے پھینکا اس سے پوچھیں۔', // Urdu to confirm
  'inventory.entry.count_day': '{date} کی گنتی', // Urdu to confirm
  'inventory.entry.ok': 'ٹھیک ہے', // Urdu to confirm
  'inventory.entry.form_new_day': '*نیا دن شروع ہو چکا ہے۔* یہ انٹری {date} کی تھی، اس لیے محفوظ نہیں ہوئی۔', // Urdu to confirm
  'inventory.entry.go_today': 'آج پر جائیں', // Urdu to confirm
  'inventory.entry.for_day': '{date} کے لیے', // Urdu to confirm
  'inventory.entry.count_again': 'جیسے لکھا تھا ویسے محفوظ نہیں ہوا۔ یہ دوبارہ گنیں: {names}', // Urdu to confirm
  'inventory.entry.count_sheeted': '{names}: گنتی محفوظ نہیں ہوئی، اور اس دن کی شیٹ بن چکی ہے۔', // Urdu to confirm
  'inventory.entry.old_sent': 'یہ شاید پہلے ہی محفوظ ہو چکی ہے۔ پہلے انٹریوں میں دیکھیں۔', // Urdu to confirm
  'inventory.err.network': 'شاید محفوظ نہیں ہوا — کنکشن دیکھ کر دوبارہ کوشش کریں (دوبارہ کوشش محفوظ ہے)', // not in strings-table.md; Urdu to confirm
  'inventory.err.generic': 'محفوظ نہیں ہوا ({code})', // not in strings-table.md; Urdu to confirm
  'inventory.err.not_tracked': 'یہ آئٹم یہاں روزانہ نہیں گنا جاتا', // not in strings-table.md; Urdu to confirm
  'inventory.err.item_not_found': 'یہ آئٹم اب اسٹاک سیٹنگز میں نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.err.weigh_required': 'وزن کریں — kg یا g میں درج کریں', // not in strings-table.md; Urdu to confirm
  'inventory.err.not_convertible': 'یہ اکائی اس آئٹم کے لیے نہیں چلتی', // not in strings-table.md; Urdu to confirm
  'inventory.err.day_not_allowed': 'یہ دن یہ اندراج نہیں لے سکتا', // not in strings-table.md; Urdu to confirm
  'inventory.err.day_not_found': 'یہ کاروباری دن نہیں ملا', // not in strings-table.md; Urdu to confirm
  'inventory.err.reversed': 'پہلے ہی واپس لیا جا چکا', // not in strings-table.md; Urdu to confirm
  'inventory.err.not_own': 'آپ صرف اپنے اندراج واپس لے سکتے ہیں', // not in strings-table.md; Urdu to confirm
  'inventory.err.permission': 'آپ کے لیے اجازت نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.err.validation': 'قدریں دیکھ کر دوبارہ کوشش کریں', // not in strings-table.md; Urdu to confirm
  'inventory.err.not_packet': 'ٹرانسفر سے صرف پیکٹ آتے ہیں', // not in strings-table.md; Urdu to confirm
  'inventory.err.pieces_required': 'عدد کی تعداد بھی درج کریں', // not in strings-table.md; Urdu to confirm
  'inventory.err.signed_out': 'آپ سائن آؤٹ ہو گئے — دوبارہ سائن ان کریں، پھر محفوظ کریں', // not in strings-table.md; Urdu to confirm
  // ---- 08d u2 (08 v1.4 Part D §8.2, S13, S18; Dp-4, Dp-9, Dp-17): Close and the last-14 sheet list. Drafts, docs/design/handoff/08d/urdu-todo-u2.md ----
  'inventory.close.title': 'شیٹ بند کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.missing': 'ابھی نہیں گنا: {names}۔', // not in strings-table.md; Urdu to confirm
  'inventory.close.confirm_after': 'دوبارہ گنے بغیر بند کریں (یہ اشیاء ناقابلِ اعتبار لکھی جائیں گی)', // not in strings-table.md; Urdu to confirm
  'inventory.close.action': 'شیٹ بند کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.closed': 'شیٹ بند ہو گئی', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.count_missing': 'پہلے انہیں گنیں: {names}', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.recount_only': 'گنتی کے بعد درج: {names} — دوبارہ گنیں', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.moves_after_count': 'گنتی کے بعد درج: {names} — دوبارہ گنیں، یا دوبارہ گنے بغیر بند کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.not_closed': 'پہلے کاروباری دن بند کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.has_sheet': 'اس دن کی شیٹ پہلے سے بند ہے', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.later_sheet': 'بعد کے دن کی شیٹ پہلے سے بند ہے', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.no_day': 'بند کرنے کو کوئی کاروباری دن نہیں — پہلے دن شروع اور بند کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.err.sheet_not_found': 'اس دن کی کوئی شیٹ نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.action': 'بچا ہوا پھینکا', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.title': '{name}: تیار بچا کھانا پھینکا', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.help': 'جتنا پھینکا وہ لکھیں — گنتی باقی بچے کے برابر ہو جائے گی', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.qty': 'پھینکا ({unit})', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.recount': 'گنتی ہو جائے گی {qty}', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.more_than_count': 'گنتی ({qty}) سے زیادہ', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.save': 'ضائع اور دوبارہ گنتی محفوظ کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.reopened': 'اگر دن دوبارہ کھولا گیا تھا تو بند کرنے سے پہلے دوبارہ گنیں', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.whole_only': 'صرف پورے {unit} لکھیں', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.saved_title': 'ضائع محفوظ ہو گیا', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.saved_body': 'گنتی کو ابھی دوبارہ گنتی چاہیے — ابھی دوبارہ کوشش کریں، یا بند کر کے یہ چیز دوبارہ گنیں', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.retry': 'دوبارہ گنتی پھر بھیجیں', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.close_anyway': 'پھر بھی بند کریں', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.opening': 'شروع', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.closing': 'آخر', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.actual': 'استعمال', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.sold': 'فروخت', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.comp': 'مفت', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.void_waste': 'منسوخ (ضائع)', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.staff_meal': 'اسٹاف کھانا (منسوخ)', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.theoretical': 'ترکیب کے مطابق', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.variance': 'فرق', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.flag.over': 'زیادہ', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.flag.under': 'کم', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.flag.ok': 'ٹھیک', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.flag.unreliable': 'ناقابلِ اعتبار', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.no_flag': 'کوئی نشان نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.at_todays_cost': '{money} آج کی لاگت پر', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.at_menu_cost': '{money} مینو لاگت پر', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.no_cost': 'لاگت نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.why.baseline': 'ابھی شروع کی گنتی نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.why.coverage': 'کچھ فروخت کی لاگت نہیں نکل سکی', // not in strings-table.md; Urdu to confirm
  'inventory.why.estimated': 'گنتی اندازہ ہے', // not in strings-table.md; Urdu to confirm
  'inventory.why.no_cost': 'لاگت نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.why.cooked_excluded': 'آج کسی تیار چیز کی ترکیب ہٹائی یا بدلی گئی، یا وہ چیز اب گنی نہیں جاتی۔', // not in strings-table.md; Urdu to confirm
  'inventory.why.cooked_partial': 'ایک تیار چیز کی ترکیب نامکمل ہے', // not in strings-table.md; Urdu to confirm
  'inventory.why.usage_partial': 'ایک ترکیب نامکمل ہے', // not in strings-table.md; Urdu to confirm
  'inventory.why.moves_after_count': 'گنتی کے بعد درج', // not in strings-table.md; Urdu to confirm
  'inventory.why.sales_after_count': 'گنتی کے بعد {qty} استعمال ہوا۔', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.show': 'کھولیں', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.title': 'روزانہ شیٹیں', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.loading': 'شیٹیں لوڈ ہو رہی ہیں…', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.empty': 'ابھی کوئی شیٹ نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.summary': 'زیادہ {over} · کم {under} · ناقابلِ اعتبار {unreliable} · ٹھیک {ok}', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.out_of_date': 'پرانی', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.back': 'روزانہ شیٹیں', // not in strings-table.md; Urdu to confirm
  // 08 v1.4.4 §8.3 (08e S-1a)
  'inventory.saving': 'محفوظ ہو رہا ہے…', // not in strings-table.md; Urdu to confirm
  'inventory.away': 'ہب سے رابطہ نہیں۔ محفوظ کرنا بند ہے؛ جو آپ نے لکھا وہ یہیں رہے گا۔', // not in strings-table.md; Urdu to confirm
  'inventory.stock_link': 'لائیو اسٹاک', // not in strings-table.md; Urdu to confirm
  'inventory.counted_of': '{m} میں سے {n} گنے گئے', // not in strings-table.md; Urdu to confirm
  'inventory.count.save_n': 'گنتی محفوظ کریں ({n})', // not in strings-table.md; Urdu to confirm
  'inventory.entries.all': 'سب {n} دکھائیں', // not in strings-table.md; Urdu to confirm
  'inventory.entries.fewer': 'کم دکھائیں', // not in strings-table.md; Urdu to confirm
  'inventory.pick.search': 'آئٹم تلاش کریں', // not in strings-table.md; Urdu to confirm
  'inventory.pick.none': 'کوئی چیز نہیں ملی', // not in strings-table.md; Urdu to confirm
  'inventory.pick.change': 'بدلیں', // not in strings-table.md; Urdu to confirm
  'inventory.unit.kg': 'kg', // not in strings-table.md; Urdu to confirm
  'inventory.unit.l': 'L', // not in strings-table.md; Urdu to confirm
  'inventory.shared.title': 'اس شیٹ کی ہر چیز ناقابلِ اعتبار ہے', // not in strings-table.md; Urdu to confirm
  'inventory.shared.coverage': 'ترکیبیں فروخت کا {pct} % پورا کرتی ہیں۔ {need} % چاہیے۔ جو ترکیبیں اور قیمتیں باقی ہیں وہ ڈالیں۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.coverage_unknown': 'ترکیبیں فروخت کے بہت کم حصے کو پورا کرتی ہیں۔ {need} % چاہیے۔ جو ترکیبیں اور قیمتیں باقی ہیں وہ ڈالیں۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.baseline': 'پہلی شیٹ: ابھی شروع کی گنتی نہیں۔ فرق اگلی شیٹ پر نظر آئے گا۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.baseline_missed': 'پچھلی رات کی شیٹ نہیں بنی، اس لیے شروع کی گنتی نہیں۔ فرق اگلی شیٹ پر نظر آئے گا۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.baseline_unknown': 'اس دن کی شروع کی گنتی نہیں۔ فرق اگلی شیٹ پر نظر آئے گا۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.estimated': 'ہر چیز میں ایک اندازے والی گنتی ہے۔ اگلی بار تول کر یا گن کر لکھیں۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.no_cost': 'ابھی کسی چیز کی لاگت نہیں۔ مال وصول کرتے وقت قیمت لکھیں، یا مالک کی ایپ میں قیمت ڈالیں۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.cooked_excluded': 'آج کسی تیار چیز کی ترکیب ہٹائی یا بدلی گئی، یا وہ چیز اب گنی نہیں جاتی۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.cooked_partial': 'ایک تیار چیز کی ترکیب نامکمل ہے۔ مالک کی ایپ میں مکمل کریں۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.usage_partial': 'ایک ترکیب نامکمل ہے۔ مالک کی ایپ میں مکمل کریں۔', // not in strings-table.md; Urdu to confirm
  'inventory.shared.moves_after_count': 'ہر چیز گنتی کے بعد درج ہوئی۔ اگلی بار آخری اندراج کے بعد گنیں۔', // not in strings-table.md; Urdu to confirm
  'inventory.title': 'انوینٹری', // not in strings-table.md; Urdu to confirm
  'inventory.unit.pcs': 'عدد', // not in strings-table.md; Urdu to confirm
  'inventory.back_today': 'آج پر واپس', // not in strings-table.md; Urdu to confirm
  'inventory.count.night': 'رات کی گنتی · {date}', // not in strings-table.md; Urdu to confirm
  'inventory.count.night_closed': 'رات کی گنتی · {date} · بند', // not in strings-table.md; Urdu to confirm
  'inventory.count.help_title': 'گننے سے پہلے', // not in strings-table.md; Urdu to confirm
  'inventory.count.help_zero': 'کچھ نہیں بچا؟ 0 لکھیں، خالی نہ چھوڑیں', // not in strings-table.md; Urdu to confirm
  'inventory.count.help_guess': '"اندازہ" پر نشان صرف تب لگائیں جب اندازے سے لکھا ہو', // not in strings-table.md; Urdu to confirm
  'inventory.count.retype': 'بدلنے کے لیے عدد دوبارہ لکھیں', // not in strings-table.md; Urdu to confirm
  'inventory.count.typed': 'لکھا ہے، محفوظ نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.count.bad_number': '{name}: عدد درج کریں', // not in strings-table.md; Urdu to confirm
  'inventory.entries.day': 'اندراج · {date}', // not in strings-table.md; Urdu to confirm
  'inventory.entries.none': 'ابھی کوئی اندراج نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.f.no_price': 'قیمت نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.f.max_lines': 'ایک اندراج میں زیادہ سے زیادہ 20 آئٹم۔ محفوظ کریں، پھر نیا شروع کریں۔', // not in strings-table.md; Urdu to confirm
  'inventory.f.qty_zero': '{name}: مقدار 0 سے زیادہ ہونی چاہیے', // not in strings-table.md; Urdu to confirm
  'inventory.f.price_zero': '{name}: قیمت 0 سے زیادہ ہونی چاہیے', // not in strings-table.md; Urdu to confirm
  'inventory.f.too_large': '{name}: یہ عدد بہت بڑا ہے', // not in strings-table.md; Urdu to confirm
  'inventory.f.reason_missing': 'وجہ چنیں', // not in strings-table.md; Urdu to confirm
  'inventory.f.whole_pieces': '{name}: صرف پورے عدد لکھیں', // not in strings-table.md; Urdu to confirm
  'inventory.f.unpicked': 'فہرست سے آئٹم چنیں، یا تلاش خالی کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.last_night_text': 'گزشتہ رات ({date}) کی شیٹ ابھی نہیں بنی۔', // not in strings-table.md; Urdu to confirm
  'inventory.close.this_day_text': 'اس دن ({date}) کی شیٹ ابھی نہیں بنی۔', // not in strings-table.md; Urdu to confirm
  'inventory.close.open': '{date} کی شیٹ بند کریں', // not in strings-table.md; Urdu to confirm
  'inventory.close.page': 'شیٹ بند کریں · {date}', // not in strings-table.md; Urdu to confirm
  'inventory.close.missing_do': 'پہلے گنیں، پھر شیٹ بند کریں۔', // not in strings-table.md; Urdu to confirm
  'inventory.close.count': 'گنیں', // not in strings-table.md; Urdu to confirm
  'inventory.close.after_title': 'گنتی کے بعد درج ہوا', // not in strings-table.md; Urdu to confirm
  'inventory.close.count_again': 'دوبارہ گنیں', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.section': 'گنتی کے بعد تیار کھانا پھینکا؟', // not in strings-table.md; Urdu to confirm
  'inventory.leftover.counted': 'گنتی {qty}', // not in strings-table.md; Urdu to confirm
  'inventory.close.what_title': 'کیا ہوگا', // not in strings-table.md; Urdu to confirm
  'inventory.close.what': 'شیٹ دیکھتی ہے کہ کتنا استعمال ہوا اور ترکیبوں کے مطابق کتنا ہونا چاہیے تھا۔ بند کرنے کے بعد اس دن کی گنتی نہیں بدلی جا سکتی۔', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.last14': 'آخری 14 دن', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.page': 'شیٹ · {date}', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.closed_by': '{name} نے {time} پر بند کی', // not in strings-table.md; Urdu to confirm
  'inventory.sheets.closed_at': '{time} پر بند ہوئی', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.result': 'نتیجہ', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.details': 'تفصیل', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.numbers': 'اعداد کے مطابق', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.used_is': '= شروع + وصول + ٹرانسفر آمد − ضائع − آخر۔', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.recipes_is': '= جو کچھ فروخت، مفت، منسوخ یا اسٹاف نے کھایا، اس کے لیے ترکیبوں کو جتنا چاہیے۔ تفصیل کے لیے آئٹم دبائیں۔', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.more': 'ترکیبوں سے {qty} زیادہ استعمال ہوا', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.less': 'ترکیبوں سے {qty} کم استعمال ہوا', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.exact': 'بالکل ترکیبوں کے مطابق استعمال ہوا', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.no_diff': 'ابھی فرق نہیں', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.with_value': '{words}، {value}', // not in strings-table.md; Urdu to confirm
  'inventory.sheet.value_none': 'لاگت نہیں', // not in strings-table.md; Urdu to confirm
  // ---- 08 v1.4.6 §8.5 (08e S-2, S-3, S-9; E3-15 – E3-20) ----
  'inventory.count_only': 'گنتی ہوتی ہے، کمی کا حساب نہیں', // Urdu to confirm
  'inventory.count_only.no_recipe': 'اس کی ترکیب نہیں ہے۔', // Urdu to confirm
  'inventory.count_only.recipe_incomplete': 'اس کی ترکیب نامکمل ہے۔', // Urdu to confirm
  'inventory.count_only.uses_no_counted_ingredient': 'اس کی ترکیب کی کوئی چیز روز نہیں گنی جاتی۔', // Urdu to confirm
  'inventory.count.help_once': 'آخری ڈش کچن سے نکلنے کے بعد، سب ایک ہی بار میں گنیں', // Urdu to confirm
  'inventory.count.help_throw': 'جو کھانا پھینکنا ہے اسے ضائع میں لکھیں، گنیں نہیں', // Urdu to confirm
  'inventory.count.late': '*نیا دن شروع ہو چکا ہے، اس لیے یہ گنتی اندازہ مانی جائے گی۔* اگلی بار نیا دن شروع کرنے سے پہلے گنیں۔', // Urdu to confirm
  'inventory.pick.others': 'روز نہیں گنی جاتیں', // Urdu to confirm
  'inventory.pick.last': 'پچھلی ڈیلیوری {price}', // Urdu to confirm
  'inventory.f.last_delivery': 'پچھلی بار: {price}، {date}', // Urdu to confirm
  'inventory.entry.again_today': 'آج دوبارہ لکھیں۔', // Urdu to confirm
  'inventory.entry.again_later': 'نیا دن شروع ہونے پر دوبارہ لکھیں۔', // Urdu to confirm
  'inventory.entry.again_named_today': '{names}: آج دوبارہ لکھیں۔', // Urdu to confirm
  'inventory.entry.again_named_later': '{names}: نیا دن شروع ہونے پر دوبارہ لکھیں۔', // Urdu to confirm
  'inventory.close.not_needed': 'گنتی نہیں ہوئی، شیٹ پھر بھی بند ہو سکتی ہے: {names}۔', // Urdu to confirm
  'inventory.close.not_needed.no_recipe': 'اس کی ترکیب نہیں ہے، اس لیے یہ کسی حساب میں نہیں۔', // Urdu to confirm
  'inventory.close.not_needed.recipe_incomplete': 'اس کی ترکیب نامکمل ہے، اس لیے یہ کسی حساب میں نہیں۔', // Urdu to confirm
  'inventory.close.not_needed.uses_no_counted_ingredient': 'اس کی ترکیب کی کوئی چیز روز نہیں گنی جاتی، اس لیے یہ کسی حساب میں نہیں۔', // Urdu to confirm
  'inventory.close.not_needed.many': 'یہ کسی حساب میں نہیں۔', // Urdu to confirm
  // ⚠️ 08 v1.4.7 §8.6 (08e S-4)
  'inventory.remind.row': 'انوینٹری کی گنتی',
  'inventory.remind.not_counted': '{n} چیزیں نہیں گنی گئیں',
  'inventory.remind.not_counted_one': '1 چیز نہیں گنی گئی',
  'inventory.remind.comma': '، ',
  'inventory.remind.row_warn': '{items}: {names}۔ گنتی کے بغیر آج اور کل کی کمی کا حساب نہیں بنے گا۔',
  'inventory.remind.row_left': '{items}: {names}۔',
  'inventory.remind.row_ok': 'تمام {n} چیزیں گنی جا چکی ہیں',
  'inventory.remind.row_unreadable': 'گنتی چیک نہیں ہو سکی۔ انوینٹری میں دیکھیں۔',
  'inventory.remind.for_day': '{day} کی {items}',
  'inventory.remind.before_next': 'نیا دن شروع کرنے سے پہلے گن لیں۔ اس کے بعد کی گنتی صرف اندازہ مانی جائے گی۔',
  'inventory.remind.sheet_open': '{day} کی شیٹ ابھی بند نہیں ہوئی',
  'inventory.remind.stop': '۔',
  'inventory.remind.all_counted': 'سب کچھ گنا جا چکا ہے۔',
  'inventory.remind.can_close': '{items}، شیٹ پھر بھی بند ہو سکتی ہے۔',
  'inventory.remind.see_short': 'کمی دیکھنے کے لیے شیٹ بند کریں۔',
  'inventory.remind.unreadable': 'گنتی چیک نہیں ہو سکی۔',
  'inventory.remind.other_device': 'انوینٹری اس ٹیبلٹ پر کھولیں جس پر وہ لگی ہوئی ہے۔',
  'inventory.remind.start': 'گزشتہ رات کی {items}۔ دن شروع کرنے سے پہلے گن لیں، بعد کی گنتی صرف اندازہ مانی جائے گی۔',
  'inventory.remind.start_day': '{day} کی {items}۔ دن شروع کرنے سے پہلے گن لیں، بعد کی گنتی صرف اندازہ مانی جائے گی۔',
  'inventory.remind.start_sheet': 'گزشتہ رات کی شیٹ ابھی بند نہیں ہوئی۔',
  'inventory.remind.next_day': '{day} کی شیٹ بند نہیں ہوئی۔ اسے آج کی شیٹ سے پہلے بند کریں، ورنہ دونوں دنوں کی کمی کا حساب نہیں بنے گا۔',
  'inventory.remind.now_estimate': '{items}۔ اب کی گنتی اندازہ ہوگی۔',
  'inventory.sheet.up_to_more': 'ترکیبوں سے {qty} تک زیادہ استعمال ہوا', // Urdu to confirm
  'inventory.sheet.up_to_less': 'ترکیبوں سے {qty} تک کم استعمال ہوا', // Urdu to confirm
  'inventory.sheet.at_least_more': 'ترکیبوں سے کم از کم {qty} زیادہ استعمال ہوا', // Urdu to confirm
  'inventory.sheet.at_least_less': 'ترکیبوں سے کم از کم {qty} کم استعمال ہوا', // Urdu to confirm
  'inventory.sheet.about_more': 'ترکیبوں سے تقریباً {qty} زیادہ استعمال ہوا', // Urdu to confirm
  'inventory.sheet.about_less': 'ترکیبوں سے تقریباً {qty} کم استعمال ہوا', // Urdu to confirm
  'inventory.why.used_after_open': 'گنتی کے بعد کچھ استعمال ہوا۔', // Urdu to confirm
  'inventory.why.opening_used': 'گزشتہ گنتی کے بعد {qty} استعمال ہوا، اس لیے شروع کی مقدار پکی نہیں۔', // Urdu to confirm
  'inventory.why.opening_open': 'گزشتہ گنتی کے بعد کچھ استعمال ہوا، اس لیے شروع کی مقدار پکی نہیں۔', // Urdu to confirm
  'inventory.why.opening_estimated': 'گزشتہ گنتی اندازہ تھی۔', // Urdu to confirm
  'inventory.why.opening_incomplete': 'گزشتہ شیٹ کی آخر کی گنتی مکمل نہیں تھی۔', // Urdu to confirm
  'inventory.why.link_changed': 'کوئی ترکیب، یا روز گنی جانے والی چیزیں بدلی ہیں، اس لیے آج فرق نہیں۔ فرق اگلی شیٹ پر نظر آئے گا۔', // Urdu to confirm
  'inventory.why.late_count': 'نیا دن شروع ہونے کے بعد گنتی ہوئی۔', // Urdu to confirm
  'inventory.shared.link_changed': 'کوئی ترکیب، یا روز گنی جانے والی چیزیں بدلی ہیں، اس لیے آج فرق نہیں۔ فرق اگلی شیٹ پر نظر آئے گا۔', // Urdu to confirm
  'inventory.shared.late_count': 'نیا دن شروع ہونے کے بعد گنتی ہوئی۔', // Urdu to confirm
  'inventory.shared.opening_estimated': 'گزشتہ گنتی اندازہ تھی۔', // Urdu to confirm
  'inventory.shared.opening_incomplete': 'گزشتہ شیٹ کی آخر کی گنتی مکمل نہیں تھی۔', // Urdu to confirm
  'inventory.left_out.title': 'اس حساب میں شامل نہیں', // Urdu to confirm
  'inventory.left_out.before': 'گزشتہ گنتی کے بعد استعمال:', // Urdu to confirm
  'inventory.left_out.note': 'ان میں لگا سامان نیچے کی چیزوں پر زیادہ استعمال دکھا سکتا ہے۔ جس تیار چیز کی روز گنتی نہیں، اس کا نام یہاں نہیں آ سکتا۔', // Urdu to confirm
  'inventory.left_out.maybe': 'یہ "اس حساب میں شامل نہیں" والی چیزوں میں لگا ہو سکتا ہے۔', // Urdu to confirm
  'inventory.left_out.no_recipe': 'ترکیب نہیں', // Urdu to confirm
  'inventory.left_out.option_no_recipe': 'ایک آپشن کی ترکیب نہیں', // Urdu to confirm
  'inventory.left_out.old_recipe': 'پرانی ترکیب', // Urdu to confirm
  'inventory.left_out.recipe_incomplete': 'ترکیب نامکمل', // Urdu to confirm
  'inventory.left_out.not_counted': 'گنا نہیں گیا', // Urdu to confirm
  // 08 v1.4.8 §8.7 (08e S-5, S-7): the bill of a delivery, late amounts, a rate that looks wrong
  'inventory.f.rate': 'ریٹ (Rs)', // Urdu to confirm
  'inventory.f.rate_per': 'ریٹ (\u2066Rs/{unit}\u2069)', // Urdu to confirm
  'inventory.f.amount': 'رقم (Rs)', // Urdu to confirm
  'inventory.f.amount_bill': 'بل کی رقم', // Urdu to confirm
  'inventory.bill.total': 'بل کا ٹوٹل', // Urdu to confirm
  'inventory.bill.together': 'سب آئٹم ملا کر', // Urdu to confirm
  'inventory.bill.more': 'بل آئٹمز سے {money} زیادہ ہے۔ کس کا ریٹ بدلا ہے؟', // Urdu to confirm
  'inventory.bill.less': 'بل آئٹمز سے {money} کم ہے۔ کس کا ریٹ بدلا ہے؟', // Urdu to confirm
  'inventory.bill.grey_sub': 'ہلکا لکھا ہوا = پچھلی بار کا ریٹ۔ جس کا ریٹ بدلا ہے صرف اس کا نیا ریٹ لکھیں۔', // Urdu to confirm
  'inventory.bill.match': 'بل سے برابر ہے۔', // Urdu to confirm
  'inventory.bill.match_sub': 'سب ریٹ محفوظ ہو جائیں گے۔', // Urdu to confirm
  'inventory.bill.round': 'دکاندار نے {money} چھوڑ دیے', // Urdu to confirm
  'inventory.bill.round_up': 'دکاندار نے {money} زیادہ لکھے', // Urdu to confirm
  'inventory.bill.unround': 'واپس لیں', // Urdu to confirm
  'inventory.bill.no_rate_any': 'ریٹ نہیں لکھا: {names}۔', // Urdu to confirm
  'inventory.bill.no_rate': 'ریٹ نہیں لکھا: {names}۔ باقی آئٹم {sum} بنتے ہیں، بل {total} کا ہے۔', // Urdu to confirm
  'inventory.bill.typed_sum': 'جن کی رقم لکھی ہے: {money}۔', // Urdu to confirm
  'inventory.bill.grey_off': 'ہلکے لکھے ریٹ محفوظ نہیں ہوتے۔ انہیں لکھیں، یا بل کا ٹوٹل لکھیں۔', // Urdu to confirm
  'inventory.bill.one_grey': 'ہلکی لکھی ہوئی رقم پچھلی بار کی ہے۔ بل پر لکھی رقم لکھیں۔', // Urdu to confirm
  'inventory.bill.ask_title': 'آئٹم {items} بنتے ہیں، بل پر {bill} لکھا ہے۔ پھر بھی محفوظ کریں؟', // Urdu to confirm
  'inventory.bill.ask_yes': 'پھر بھی محفوظ کریں', // Urdu to confirm
  'inventory.go_back': 'واپس جائیں', // Urdu to confirm
  'inventory.price.sure': '{money} فی {unit}۔ پکا؟', // Urdu to confirm
  'inventory.price.was_last': '{name} پچھلی بار {money} فی {unit} تھا ({date})۔', // Urdu to confirm
  'inventory.price.was_set': '{name}: آپ کا مقرر ریٹ {money} فی {unit} ہے۔', // Urdu to confirm
  'inventory.price.yes': 'ہاں، {money}', // Urdu to confirm
  'inventory.price.fix': 'درست کریں', // Urdu to confirm
  'inventory.per_word.kg': 'کلو', // Urdu to confirm
  'inventory.per_word.l': 'لیٹر', // Urdu to confirm
  'inventory.per_word.piece': 'عدد', // Urdu to confirm
  'inventory.saved_unpriced': 'ریٹ پکا نہیں: {names}۔ ڈیلیوریوں میں جا کر لکھیں۔', // Urdu to confirm
  'inventory.dl.title': 'ڈیلیوریاں', // Urdu to confirm
  'inventory.dl.row_one': '1 ڈیلیوری کے بل کی رقم نہیں لکھی', // Urdu to confirm
  'inventory.dl.row_many': '{n} ڈیلیوریوں کے بل کی رقم نہیں لکھی', // Urdu to confirm
  'inventory.dl.missing': 'رقم باقی', // Urdu to confirm
  'inventory.dl.missing_n': 'رقم باقی ({n})', // Urdu to confirm
  'inventory.dl.all': 'سب', // Urdu to confirm
  'inventory.dl.by': 'وصول کیا: {name}', // Urdu to confirm
  'inventory.dl.added_by': 'رقم لکھی: {name}', // Urdu to confirm
  'inventory.dl.no_supplier': 'سپلائر کا نام نہیں', // Urdu to confirm
  'inventory.dl.already': 'گنے ہوئے مال کا بل', // Urdu to confirm
  'inventory.dl.no_amount': 'رقم نہیں لکھی', // Urdu to confirm
  'inventory.dl.not_confirmed': 'ریٹ پکا نہیں', // Urdu to confirm
  'inventory.dl.add': 'رقم لکھیں', // Urdu to confirm
  'inventory.dl.change': 'رقم بدلیں', // Urdu to confirm
  'inventory.dl.more': 'مزید دکھائیں', // Urdu to confirm
  'inventory.dl.none_missing': 'ہر ڈیلیوری کی رقم لکھی ہوئی ہے۔', // Urdu to confirm
  'inventory.price.of': '{date} کی ڈیلیوری', // Urdu to confirm
  'inventory.price.fixed': 'یہاں مقدار نہیں بدلتی۔', // Urdu to confirm
  'inventory.price.sheets': 'جو شیٹ بند ہو چکی، وہ نہیں بدلے گی۔', // Urdu to confirm
  'inventory.price.nothing': 'رقم یا بل کا ٹوٹل لکھیں۔', // Urdu to confirm
  'inventory.price.now': '{name} کی آج کی لاگت اب {cost} ہے۔', // Urdu to confirm
  'inventory.price.no_change': 'محفوظ ہو گیا۔ آج کی لاگت نہیں بدلی۔', // Urdu to confirm
  'inventory.price.changed': 'کسی نے ابھی اس ڈیلیوری کی رقم لکھی ہے۔ دوبارہ دیکھ لیں۔', // Urdu to confirm
  'inventory.gone.line': '{name} کے {money}', // Urdu to confirm
  'inventory.gone.total': 'بل کا ٹوٹل {money}', // Urdu to confirm
  'inventory.gone.title': '{what} ہٹ جائیں گے۔ ہٹا دیں؟', // Urdu to confirm
  'inventory.gone.yes': 'ہٹا دیں', // Urdu to confirm
  'inventory.correct.hint': 'جو محفوظ ہوا تھا وہی لکھا ہے۔ صرف غلط چیز بدلیں۔', // Urdu to confirm
  'inventory.correct.unread': 'یہ ڈیلیوری نہیں کھل سکی۔ دوبارہ کوشش کریں۔', // Urdu to confirm
  'inventory.close.no_bill': 'بل کی رقم نہیں لکھی: {items}۔', // Urdu to confirm
  'inventory.close.no_bill_sub': 'روپے کا حساب غلط ہو سکتا ہے۔ شیٹ پھر بھی بند ہو سکتی ہے۔', // Urdu to confirm
  'inventory.sheet.unpriced': 'روپے کا حساب غلط ہو سکتا ہے: {qty} کے بل کی رقم نہیں لکھی تھی۔', // Urdu to confirm
  'inventory.bill_only.button': 'یہ کل رات کی گنتی میں تھا: صرف بل محفوظ کریں', // Urdu to confirm
  'inventory.bill_only.button_day': 'یہ {date} کی گنتی میں تھا: صرف بل محفوظ کریں', // Urdu to confirm
  'inventory.bill_only.head': '{date} کے لیے۔ یہ مال پہلے ہی گنتی میں ہے، اس لیے آج کا سٹاک نہیں بڑھے گا۔', // Urdu to confirm
  'inventory.bill_only.saved': '{date} کا بل محفوظ ہو گیا۔', // Urdu to confirm
  'inventory.bill_only.not_counted_one': '{names} کی گنتی {date} کو نہیں ہوئی تھی۔ اسے مال وصول میں لکھیں۔', // Urdu to confirm
  'inventory.bill_only.not_counted': '{names} کی گنتی {date} کو نہیں ہوئی تھی۔ انہیں مال وصول میں لکھیں۔', // Urdu to confirm
  'inventory.err.entry_gone': 'یہ ڈیلیوری اب فہرست میں نہیں ہے۔', // Urdu to confirm
  'inventory.entry.is_price': 'بل کی رقم', // Urdu to confirm
  'inventory.entry.is_bill': 'صرف بل', // Urdu to confirm
  'inventory.entry.look_price': 'ڈیلیوریوں میں {date} پر دیکھیں: کیا رقم لکھی ہوئی ہے؟', // Urdu to confirm
  'inventory.entry.look_price_what': 'اگر لکھی ہے تو محفوظ ہے۔ اگر نہیں، تو دوبارہ لکھیں۔', // Urdu to confirm
  'inventory.entry.look_bill': '{date} کی وصولیاں یہ ہیں:', // Urdu to confirm
  'inventory.batch_note': 'اگر یہ چیز روز گنی جاتی ہے اور اس کے اجزاء بدلتے ہیں، تو اگلی شیٹ ان چیزوں کا فرق نہیں دکھائے گی۔ بیچ ترکیبیں ایک ساتھ شائع کریں۔', // Urdu to confirm
  // ⚠️ 02a v1.1.29 DN-88 (QA21-23): every key the dine screens read (tables, the table's orders, serve / comp / remove /
  // send back, late, zones, voids) has Urdu; a test fails on a missing one (i18n/dine-urdu.test.ts). Drafts — a native
  // read is pending, as the other Urdu drafts.
  'pair.again': 'اس سکرین کو دوبارہ جوڑنا ہوگا',
  'pair.again_sub': 'مینیجر سے کہیں۔ نہ بھیجے گئے آرڈر اسی سکرین پر رہیں گے۔',
  'pair.show_code': 'جوڑنے کا کوڈ دکھائیں',
  'handover.result.accepted': '{name} نے {table} لے لی',
  'handover.result.declined': '{name} نے {table} لینے سے انکار کیا',
  'handover.result.closed': '{table} دینے کی درخواست بند: میز بدل گئی',
  'handover.result.to_someone_else': 'کسی اور کے حوالے کریں',
  'forcemove.notice_receiver': 'مینیجر نے {table} آپ کو دے دی',
  'handover.waiting_answer': 'جواب کا انتظار',
  'handover.waiting': '{name} کا انتظار',
  'handover.lead_told': 'آپ کے لیڈ کو بتا دیا گیا',
  'handover.withdraw': 'واپس لیں',
  'tables.toast.queued': 'ہب واپس آنے پر بھیجا جائے گا',
  'tables.toast.already_asked': 'پہلے ہی مانگا جا چکا',
  'bill.confirm': '{table} کا بل مانگیں؟',
  'bill.ask': 'مانگیں',
  'tables.toast.already_called': 'پہلے ہی بلایا جا چکا',
  'call.nobody': 'کوئی اور کام پر نہیں — 5 منٹ بعد دوبارہ بلا سکتے ہیں',
  'call.nobody_sub': 'خود جائیں یا مینیجر سے کہیں',
  'tables.toast.waiter_called': 'ویٹر کو بلا لیا',
  'call.title': '{table} پر ویٹر بلائیں',
  'call.sub': 'ایک ٹیپ سے جاتا ہے۔ اس کے ویٹروں کو ملتا ہے؛ آپ کی سکرین خاموش رہتی ہے۔',
  'tables.toast.free': '{table} خالی ہے',
  'tables.toast.free_no_seat': '{table} خالی ہے · میز صرف آرڈر لینے والے بٹھا سکتے ہیں',
  'release.title': '{table} پر {name} کا لاک چھوڑیں؟',
  'release.body': 'جو انہوں نے نہیں بھیجا وہ ان کی سکرین پر رہے گا۔',
  'release.reason': 'وجہ',
  'tables.err.unknown': 'یہ نہیں ہو سکا۔ دوبارہ کوشش کریں۔',
  'tables.err.other_owner_holder': 'یہ میز {name} کے پاس ہے۔ {name} سے کہیں۔',
  'move.tag_owner': '{name} کی',
  'split.title': '{table} الگ کریں',
  'split.sub': 'آرڈر پورے منتقل ہوتے ہیں۔ بل کیشیئر پر الگ ہوتا ہے۔',
  'split.step_target': 'کہاں',
  'split.step_orders': 'جو آرڈر {table} پر جائیں ان پر نشان لگائیں',
  'split.just_free': 'کوئی آرڈر نہیں — بس {table} خالی کریں',
  'split.summary': '⁨{n}⁩ آرڈر {to} پر جائیں گے۔ ⁨{m}⁩ {from} پر رہیں گے۔',
  'busy.still_can': 'آپ پھر بھی بل مانگ سکتے ہیں، ویٹر بلا سکتے ہیں یا صفائی کر سکتے ہیں۔',
  'busy.see_table': 'میز دیکھیں',
  'sheet.act.release_other': '{name} کا لاک چھوڑیں',
  'busy.own_other_screen': 'آپ دوسری سکرین پر {table} کا آرڈر لے رہے ہیں',
  'busy.open_here': 'یہاں کھولیں',
  'tables.err.outside_scope': 'یہ میز آپ کے فلور سے باہر ہے',
  'tables.err.not_holder': 'یہ صرف وہی کر سکتا ہے جس کے پاس یہ میز ہے',
  'tables.err.not_assigned': 'یہ میز آپ کو نہیں دی گئی',
  'tables.err.other_owner': '{name} کے حوالے کریں؛ وہ اسے منتقل کریں گے',
  'tables.loading': 'میزیں لوڈ ہو رہی ہیں…',
  'tables.empty': 'ابھی کوئی میز نہیں',
  'tables.empty_sub': 'مالک سے فلور اور میزیں شامل کروائیں۔',
  'tables.mine_empty': 'ابھی آپ کے پاس کوئی میز نہیں۔',
  'tables.empty_floor': 'اس فلور پر کوئی میز نہیں',
  'tables.archived_group': 'آرکائیو میزیں',
  'tables.ny.call': 'بلایا',
  'tables.ny.by_ago': '{name} · ⁨{n}⁩ منٹ پہلے',
  'tables.ny.ago': '⁨{n}⁩ منٹ پہلے',
  'tables.flag.late_unknown': 'دیر',
  'tables.mark.reopened': 'دوبارہ کھلی',
  'tables.mark.check_printed': 'چیک بل پرنٹ ہو گیا',
  'tables.toast.back_online': 'دوبارہ آن لائن',
  'offline.bar_queue': 'دوبارہ جڑ رہا ہے… ⁨{n}⁩ بھیجنا باقی',
  'offline.bar': 'دوبارہ جڑ رہا ہے… آخری معلوم میزیں دکھا رہا ہے',
  'offline.bar_hint': 'بل مانگنا، صفائی اور پیش کرنا اب بھی چلتے ہیں',
  'sheet.take_over_from': '{name} سے لے لیں',
  'sheet.act.force_move': 'زبردستی منتقل کریں',
  'sheet.act.release_mine': 'اپنا لاک چھوڑیں',
  'sheet.act.move': 'پارٹی منتقل کریں',
  'sheet.act.join': 'میز جوڑیں',
  'sheet.act.split': 'پارٹی الگ کریں',
  'void_table.menu': 'میز منسوخ کریں',
  'answer.confirm_on_phone': 'اپنے فون پر تصدیق کریں',
  'sheet.their_table': '{name} کی میز',
  'sheet.offline': 'ہب آف لائن ہے۔ بل مانگنا اور صفائی ہب واپس آنے پر بھیجے جائیں گے۔',
  'tables.toast.moved': '{table} پر منتقل',
  'tables.toast.sent_to': '{name} کو بھیج دیا',
  'sheet.waiter_note': 'آپ کھانا پیش کر سکتے ہیں اور میزیں صاف کر سکتے ہیں۔',
  'sheet.read_only_holder': 'یہ میز {name} کے پاس ہے۔ صرف {name} یا مینیجر آرڈر لے سکتا ہے یا اسے کسی کے حوالے کر سکتا ہے۔',
  'tables.toast.forced_released': 'لاک چھوڑ دیا',
  'tables.toast.orders_moved': '⁨{n}⁩ آرڈر {table} پر منتقل',
  'served.title': 'پیش کر دیں',
  'tv.updated': '{time} پر تازہ',
  'zone.too_late': 'یہاں واپس کرنے میں دیر ہو گئی۔ زون سکرین پر گنتی ٹھیک کریں۔',
  'zone.title': 'زون اسٹاک',
  'zone.undo': 'واپس کریں · {time}',
  'zone.undo_hint': '{zone} کی گنتی میں ⁨{n}⁩ واپس ڈالتا ہے',
  'boost.confirm': 'کچن سے آرڈر {id} جلدی کروائیں؟',
  'compit.kept': 'بل پر رکھا',
  'compit.kept_sub': 'آپ لائن سے اب بھی اسے مفت کر سکتے ہیں۔',
  'compit.title': 'نیا {item} مفت کریں؟',
  'compit.body': 'ایسی ڈش کے لیے دوبارہ بھیجا جو مہمان کو پہلے مل چکی تھی۔ مفت نہ کریں تو بل پر رہے گا۔',
  'compit.no': 'نہیں، بل پر رکھیں',
  'compit.yes': 'ہاں، مفت کریں',
  'compit.yes_hint': 'ہاں سے مفت کا خانہ آئٹم اور تعداد کے ساتھ کھلتا ہے۔ وجہ آپ چنیں۔',
  'stage.badge.comped': 'مفت ×{n}',
  'comp.pick_reason': 'وجہ چنیں',
  'comp.ask': 'منظوری مانگیں',
  'comp.do': 'مفت',
  'comp.title': '{item} مفت دیں؟',
  'comp.needs_manager': 'مینیجر کی منظوری چاہیے · صرف آن لائن',
  'comp.units': 'تعداد',
  'comp.note': 'نوٹ',
  'comp.waiting': 'منظوری کا انتظار — {amount} مفت',
  'comp.withdraw': 'واپس لیں',
  'served.sub': 'تیار لائنوں پر نشان لگا ہے۔ جو لائنیں ابھی کچن کو نہیں ملیں وہ پیش نہیں ہو سکتیں۔',
  'served.mark_n': '⁨{n}⁩ پیش کر دیں',
  'remove.title': 'آئٹم ہٹائیں',
  // ⚠️ 05 v1.0.83 QA21-F4: the QA21-9 text ("…and before its ticket prints. After that it is a void."), draft for the native check
  'remove.sub': 'مفت، منظوری کے بغیر، صرف کچن شروع ہونے اور اس کی پرچی چھپنے سے پہلے۔ اس کے بعد یہ ووئڈ ہے۔',
  'remove.use_void': 'پک رہا ہے — ووئڈ کریں',
  'remove.printed_void': 'ٹکٹ پرنٹ ہو گیا · ووئڈ کریں', // ⚠️ 02b v1.0.61 DN-B82 (QA24-6) draft for the native review
  'remove.ticket_printed': 'ٹکٹ پرنٹ ہو گیا', // ⚠️ 02b v1.0.61 DN-B82 (QA24-6) draft
  'remove.reason_sub': 'آرڈر منسوخ ہو جائے گا — وجہ بتائیں',
  'remove.of': '⁨{m}⁩ میں سے ⁨{n}⁩ ہٹائیں · ابھی پک نہیں رہا',
  'return.closed': 'یہ آرڈر بند ہے',
  'return.new_item': 'نئے آئٹم کے طور پر بھیجیں',
  'return.title': '{item} واپس بھیجیں؟',
  'return.sub': 'کوئی وجہ نہیں، کوئی چارج نہیں۔ دوبارہ بنی ڈش بل پر رہتی ہے جب تک مفت نہ کی جائے۔',
  'return.fix': 'ٹھیک کریں',
  'return.fix_sub': 'وہی پلیٹ · گرم کریں، نمک ڈالیں',
  'return.remake': 'دوبارہ بنائیں',
  'return.remake_sub': 'نئی پلیٹ · پورا پکنے کا وقت',
  'comp.other': 'دیگر',
  // ⚠️ 02b v1.0.58 DN-B73 (QA22-4): the built-in default comp reasons (drafts; native review)
  'comp.reason.late': 'دیر',
  'comp.reason.wrong_item': 'غلط آئٹم',
  'comp.reason.quality': 'معیار',
  'comp.reason.guest': 'مہمان',
  'void.cancel_order': 'آرڈر منسوخ کریں',
  'stage.counter_served': 'کاؤنٹر سے · پیش',
  'stage.served_closed': 'پیش · بند',
  'stage.refunded': 'رقم واپس', // ⚠️ 02b v1.0.58 DN-B78 (QA22-1)
  'stage.served': 'پیش · {time}',
  'stage.not_tracked': 'ٹریک نہیں ہوتا',
  'stage.with_you': 'آپ کے پاس', // ⚠️ 02a v1.1.33 DN-103 (QA25T-16)
  'stage.at_pass': 'پاس پر تیار', // ⚠️ 02a v1.1.33 DN-103
  'stage.counter_ready': 'کاؤنٹر پر تیار', // ⚠️ 02a v1.1.33 DN-103
  'stage.no_kitchen': 'کچن نہیں — تیار ہو تو پیش کریں',
  'stage.badge.replacement': 'متبادل',
  'compit.badge': 'دوبارہ بھیجا · مفت کا پوچھے گا',
  'menu.here_kitchen': 'یہاں 0 · کچن',
  'compit.cart_info': '{item} {table} کے نئے راؤنڈ میں ہے۔ بھیجنے کے بعد اسے مفت کرنے کا پوچھا جائے گا۔',
  'late.title': '{table} — تقریباً ⁨{n}⁩ منٹ دیر',
  'late.wait': 'رکیں',
  'late.send_ready': 'جو تیار ہے بھیجیں',
  'zone.count': 'گنیں',
  'zone.refill_title': '{zone} میں {item} شامل کریں',
  'zone.refill': 'بھریں',
  'zone.warn_at': '⁨{n}⁩ پر خبردار',
  'zone.empty': 'خالی',
  'zone.low': 'کم',
  'void_all.retry': 'دوبارہ کوشش · ⁨{m}⁩ ووئڈ کریں',
  'void_all.go.remove': '⁨{n}⁩ ہٹائیں',
  'void_all.go.ask': '⁨{m}⁩ ووئڈ کی منظوری مانگیں',
  'void_all.go.void': '⁨{m}⁩ ووئڈ کریں',
  'void_all.go.ask_first': '⁨{m}⁩ ووئڈ کی منظوری مانگیں',
  'void_all.go.void_first': '⁨{m}⁩ ووئڈ کریں',
  'void.comp_waiting': 'مفت کا انتظار',
  'void.write_why_first': 'پہلے وجہ لکھیں',
  'void_table.round_done': 'راؤنڈ ⁨{n}⁩ منسوخ',
  'void_all.nothing_cancelled': '{error} — کچھ منسوخ نہیں ہوا',
  'void_all.reloaded': 'فہرست دوبارہ لوڈ ہو گئی۔ میز خالی ہو تو دوبارہ کوشش کریں۔',
  'void_all.removed': '{item} ×{n} ہٹا دیا',
  'void_all.voids_not_sent': 'ووئڈ نہیں بھیجے گئے: {error}',
  'void_all.left_below': 'جو بچا ہے نیچے ہے۔ مفت کا جواب دیں یا واپس لیں، پھر دوبارہ کوشش کریں۔',
  'void.toast.cancelled': 'آرڈر منسوخ',
  'void.toast.cancelled.sub': '{removed} ہٹائے · {voids} ووئڈ منظوری کے انتظار میں',
  'void.toast.cancelled.sub_direct': '{removed} ہٹائے · {voids} ووئڈ ہوئے',
  'void_table.toast.asked': 'ووئڈ کی منظوری مانگی',
  'void_table.toast.cancelled': 'میز منسوخ',
  'void_table.toast.sub': '{removed} ہٹائے · {voided} ووئڈ ہوئے · {asked} منظوری کے انتظار میں',
  'void.err.offline.hint': 'ووئڈ کے لیے ہب چاہیے؛ کچھ نہیں بھیجا گیا۔',
  'void_all.with_child': '· {child} کے ساتھ',
  'void_all.child': '+ {name} ×{n}',
  'void_all.sub_one': 'جو کچن نے شروع نہیں کیا وہ ہٹاتا ہے، باقی ووئڈ کرتا ہے',
  'void_all.sub': '{rounds} · جو کچن نے شروع نہیں کیا وہ ہٹاتا ہے، باقی ووئڈ کرتا ہے',
  'void_table.round': 'راؤنڈ {n}',
  'void_all.title': 'آرڈر منسوخ کریں؟',
  'void_table.title': 'میز منسوخ کریں؟',
  'void_all.remove_group': 'ہٹائیں',
  'void_all.remove_group.sub': '· شروع نہیں ہوا · مفت، منظوری نہیں',
  'void_all.lines': '{n} لائن',
  'void_all.lines_n': '{n} لائنیں',
  'void_all.void_group': 'ووئڈ',
  'void_all.void_group.sub': '· کچن شروع کر چکا · ہر لائن کا جواب مینیجر دے گا',
  'void_all.void_group.sub_direct': '· کچن شروع کر چکا · فوراً بل سے ہٹ جائے گا',
  'void_all.waste_all': 'سب ضائع',
  'void_all.dsel.label': '{item} کہاں جائے گا',
  'void_all.dsel.moved_partly': 'پکے ہوئے حصے اسٹاک میں',
  'void_all.dsel.moved': 'ریڈی اسٹاک میں',
  'void_all.reason_sub': 'ضروری · سب لائنوں کے لیے ایک',
  'void.note.label': 'کیوں؟',
  'void.note.count': '{n}/200',
  'void.note.placeholder': 'وجہ لکھیں',
  'void_all.disposition_note': 'دیگر لائنوں کا کیا ہوگا؟',
  'void.disposition.other.placeholder': 'اس کا کیا ہوگا؟ (ضروری)',
  'void.disposition.none': 'ڈیلیوری چارج (کھانا نہیں)', // ⚠️ 12 v1.4 (04 row V-1); Urdu to confirm
  'void_all.removed_now': 'ہٹائی گئی لائنیں فوراً چلی جاتی ہیں۔',
  'void_all.each_waits': 'ہر ووئڈ لائن مینیجر کا انتظار کرتی ہے۔',
  'void.amount.direct': 'فوراً بل اور کچن سے ہٹ جاتا ہے۔',
  'void_all.keep': 'آرڈر رکھیں',
  'void.disposition.moved_partly': 'پکے ہوئے حصے اسٹاک میں، باقی چھوڑ دیے',
  'void.stage.cooked': 'پک چکا',
  'void.toast.asked': 'ووئڈ مانگا — منظوری کا انتظار',
  'void.toast.asked.sub': '{item} ×{n}',
  'void.toast.voided': 'ووئڈ ہو گیا',
  'void.toast.voided.sub': '{item} ×{n} · {amount} بل سے کم',
  'void.deal_portions': 'ڈیل کے حصے',
  'void.weighed_whole': 'وزن والا آئٹم — پوری لائن ووئڈ ہوتی ہے۔',
  'void.loading': 'دیکھ رہا ہے کہ یہ ووئڈ کیا کرے گا…',
  'void.disposition.moved_partly.hint': 'پکتے یا پکے حصے ریڈی اسٹاک میں جاتے ہیں؛ جو شروع نہیں ہوئے وہ چھوڑ دیے جاتے ہیں',
  'void.note.required': 'وجہ لکھیں — دیگر کے لیے ضروری',
  'void.amount.not_weighed': 'ابھی وزن نہیں ہوا، اس لیے بل پر اس کا کچھ نہیں۔',
  'void.amount.still_answers': 'مینیجر پھر بھی جواب دے گا۔',
  'void.can_void': 'آپ یہ ووئڈ کر سکتے ہیں · ابھی بل سے ہٹ جائے گا',
  'void.toast.withdrawn': 'درخواست واپس لے لی',
  'void.toast.withdrawn.sub': '{item} دوبارہ بل پر ہے',
  'void.pending.blocked': 'اب اسٹاک کے طور پر منظور نہیں ہو سکتا — واپس لیں اور دوبارہ مانگیں',
  'void.pending.blocked_why': 'ووئڈ کے انتظار میں یہ پیش ہو گیا۔',
  'void.pending.other_noname': '{time} پر مانگا · مینیجر کا انتظار',
  'void.pending.other': '{name} نے مانگا · {time} · مینیجر کا انتظار',
  'void.err.not_allowed.again': 'دوبارہ چنیں کہ کہاں جائے گا۔',
  'void.block.move_not_granted': 'آپ اسٹاک میں نہیں ڈال سکتے',
  'void.reason.walk_out': 'پیسے دیے بغیر چلے گئے',
  'void.do': 'ووئڈ',
  'void.block.stock_not_tracked': 'اس آئٹم کا اسٹاک ٹریک نہیں ہوتا',
  'void.block.not_movable_stage': 'نہ پک رہا ہے نہ پکا ہے',
  'void.block.day_closed': 'کاروباری دن بند',
  'void.out.staff_meal': 'اسٹاف کا کھانا',
  'void.out.other': 'دیگر',
  'void.out.parts_below': 'حصے نیچے',
  'staff.grant.requires_approval': 'منظوری چاہیے',
  // 07 v0.9.3 §8: the owner view (hub /admin/owner/ + owner app Dashboard). Texts from docs/design/handoff/07-owner-view/
  // strings-table.md (`new` rows), plus the screen keys after them; Urdu drafts, native review in urdu-todo.md.
  'owner_view.nav.group': 'کاروبار',
  'owner_view.nav.dashboard': 'ڈیش بورڈ',
  'owner_view.nav.all_branches': 'تمام برانچیں',
  'owner_view.brand_sub': 'مالک کی ایپ',
  'owner_view.tab.home': 'خلاصہ',
  'owner_view.tab.sales': 'فروخت',
  'owner_view.tab.leakage': 'نقصان',
  'owner_view.session.today': 'آج',
  'owner_view.session.yesterday': 'کل',
  'owner_view.session.whole_date': '{d} · پوری تاریخ ({list})',
  'owner_view.session.open_part': 'کھلا دن',
  'owner_view.fresh.closed_range': 'بند · {t} تک',
  'owner_view.live': 'لائیو',
  'owner_view.as_of': '{t} تک',
  'owner_view.as_of_stamp': '{b} · {d} · {t} تک',
  'owner_view.as_of_stamp_hub': '{d} · {t} تک',
  'owner_view.not_live.offline': 'لائیو نہیں · ہب {t} سے بند',
  'owner_view.not_live.delayed': 'لائیو نہیں · ڈیٹا {t} سے رکا ہوا',
  'owner_view.not_live.body': 'اعداد {t} تک کے ہیں، ابھی کے نہیں۔ برانچ کا ہب واپس آن لائن ہوتے ہی خود اپڈیٹ ہوں گے۔',
  'owner_view.not_live.short': 'لائیو نہیں',
  'owner_view.not_live.body_delayed': 'اعداد {t} تک کے ہیں، ابھی کے نہیں۔ ہب آن ہے مگر اعداد دیر سے آ رہے ہیں؛ یہ خود ہی پورے ہو جائیں گے۔',
  'owner_view.not_live.reset': 'لائیو نہیں · برانچ کے ہب کو ری سیٹ چاہیے (کیا بیک اپ سے بحال ہوا؟)',
  'owner_view.not_live.body_reset': 'اعداد {t} تک کے ہیں، ابھی کے نہیں۔ برانچ پر ہب میں مالک سے ہم آہنگی ری سیٹ ہوتے ہی اپڈیٹ ہوں گے۔',
  'owner_view.e15_reset': 'ری سیٹ چاہیے',
  'owner_view.not_live.replaced': 'لائیو نہیں · برانچ کے ہب کو ری سیٹ چاہیے (کیا ہب بدلا گیا؟)',
  'owner_view.e15_sheet.do_replaced': 'برانچ کے ہب کو ری سیٹ چاہیے (کیا ہب بدلا گیا؟)۔ ایک پرانا ہب ابھی بھی بھیج رہا ہے۔ برانچ پر جو کاروباری دن بند کر سکتا ہے وہ اس ہب کے "مالک سے ہم آہنگی" ٹائل پر ری سیٹ دبائے جو برانچ چلائے۔',
  'owner_view.e15_sheet.what': 'مالک کی ایپ کو اس برانچ کے ہب سے تازہ اعداد نہیں ملے۔ جو آپ دیکھ رہے ہیں وہ {t} تک کا ہے۔ برانچ پر کچھ ضائع نہیں ہوا۔',
  'owner_view.e15_sheet.since': '{t} سے',
  'owner_view.e15_sheet.do_offline': 'ہب آف لائن ہے۔ دیکھیں کہ برانچ کا ہب آن ہے اور انٹرنیٹ ہے؛ اعداد خود برابر ہو جائیں گے۔',
  'owner_view.e15_sheet.do_offline_key': 'اگر ہب آن ہے اور انٹرنیٹ ہے تو ہو سکتا ہے ہب کی کلید رد ہو رہی ہو یا اسے ری سیٹ چاہیے: ہب ایڈمن صفحہ دیکھیں۔',
  'owner_view.e15_sheet.do_delayed': 'ہب آن ہے مگر اعداد دیر سے آ رہے ہیں۔ برانچ سے انٹرنیٹ چیک کروائیں؛ اعداد خود برابر ہو جائیں گے۔',
  'owner_view.e15_sheet.do_reset': 'برانچ کے ہب کو ری سیٹ چاہیے (کیا بیک اپ سے بحال ہوا؟)۔ برانچ پر جو کاروباری دن بند کر سکتا ہے وہ ہب کے "مالک سے ہم آہنگی" ٹائل پر ری سیٹ دبائے۔',
  'owner_view.all.not_live_since': 'لائیو نہیں · {t} سے',
  'owner_view.clock_off': 'ہب کی گھڑی {n} منٹ غلط',
  'owner_view.cloud_down': 'آپ کا فون انٹرنیٹ سے نہیں جڑ رہا۔ {t} والا منظر دکھایا جا رہا ہے۔',
  'owner_view.retry': 'دوبارہ کوشش',
  'owner_view.earlier_hub': 'پچھلے ہب سے',
  'owner_view.earlier_not_closed': 'پچھلے ہب سے · بند نہیں ہوا',
  'owner_view.line.earlier': '{d} · پچھلے ہب سے · بند نہیں ہوا · {rs}',
  'owner_view.earlier_hub_body': 'یہ دن برانچ کے پچھلے ہب نے درج کیا تھا، اسے بدلنے سے پہلے۔ وہاں یہ بند نہیں ہوا، اس لیے یہ {t} تک کے اعداد ہیں۔',
  'owner_view.branch': 'برانچ',
  'owner_view.line.live': 'آج اب تک {rs} · {cmp} · {eye}',
  'owner_view.line.closed': '{d} بند ہوا · {rs} · {cmp} · {eye}',
  'owner_view.line.up': 'عام {wd} سے {p}% زیادہ',
  'owner_view.line.down': 'عام {wd} سے {p}% کم',
  'owner_view.line.same': 'عام {wd} جتنا',
  'owner_view.line.first': 'یہاں پہلا {wd} · ابھی موازنہ نہیں',
  'owner_view.line.eye_n': '{n} چیزیں دیکھنی ہیں',
  'owner_view.line.eye_1': '1 چیز دیکھنی ہے',
  'owner_view.line.eye_0': 'سب ٹھیک',
  'owner_view.line.stale': '{t} تک: {rs} · برانچ لائیو نہیں',
  'owner_view.line.empty': 'دن {t} پر شروع ہوا · ابھی کوئی بل نہیں',
  'owner_view.line.sub_live': 'واپسی کے بعد فروخت، دن کے اسی وقت سے موازنہ۔',
  'owner_view.line.sub': 'واپسی کے بعد فروخت۔',
  'owner_view.kpi.leakage': 'کل نقصان',
  'owner_view.delta.up': '{p}% زیادہ',
  'owner_view.delta.down': '{p}% کم',
  'owner_view.delta.same': 'معمول جتنا',
  'owner_view.delta.times': 'معمول سے {x} گنا',
  'owner_view.vs_time': 'عام {wd} کے {t} تک سے',
  'owner_view.vs_day': 'پورے عام {wd} سے',
  'owner_view.avg_none': 'کوئی بل نہیں',
  'owner_view.no_sales': 'ابھی کوئی فروخت نہیں',
  'owner_view.no_sales_day': 'اس دن کوئی فروخت نہیں',
  'owner_view.usual_zero': 'عام {wd} کو {t} تک کوئی فروخت نہیں',
  'owner_view.usual_zero_day': 'پورے عام {wd} کو کوئی فروخت نہیں',
  'owner_view.vs_range': 'ان {n} دنوں کے عام سے',
  'owner_view.usual_dates': 'معمول = {dates}',
  'owner_view.no_history': 'ابھی کافی پرانا ریکارڈ نہیں',
  'owner_view.no_history_n': 'اب تک {have} پچھلے {wd} · موازنہ {d} سے شروع',
  'owner_view.avg_note': 'خالص فروخت ÷ بل',
  'owner_view.sales_help': 'ٹیکس اور سروس چارج شامل ہیں۔ واپسی سے پہلے، فروخت میں ٹیکس {tax} اور سروس چارج {sc} تھا۔',
  'owner_view.sales_help_tax': 'ٹیکس شامل ہے۔ واپسی سے پہلے، فروخت میں ٹیکس {tax} تھا۔',
  'owner_view.unrefunded': '{rs} کی واپسی ابھی لوٹائی نہیں گئی؛ دن بند ہونے پر فروخت اتنی کم ہو جائے گی۔',
  // ⚠️ 07 v0.9.13 FB-O1
  'owner_view.fiscal_sent': '{authority} کو بھیجا: {rs} (ٹیکس {tax})',
  'owner_view.fiscal_system_only': 'صرف سسٹم میں: {rs} (ٹیکس {tax})',
  'owner_view.fiscal_sent_later': 'پچھلے دنوں کے بل آج {authority} کو بھیجے: {rs} (ٹیکس {tax})',
  'owner_view.leak_whole_day': 'اب تک، پورے عام {wd} سے',
  'owner_view.eye.title': 'توجہ طلب',
  'owner_view.eye.high': 'فوری',
  'owner_view.eye.med': 'دیکھیں',
  'owner_view.eye.clear': 'اب تک سب ٹھیک ہے',
  'owner_view.eye.clear_closed': 'سب ٹھیک رہا',
  'owner_view.eye.more': '{n} اور',
  'owner_view.eye.and_more': 'اور {n} مزید',
  'owner_view.e1': 'کیش {rs} کم',
  'owner_view.e1_over': 'کیش {rs} زیادہ',
  'owner_view.e1_s': '{who} کی شفٹ · {t} پر گنا · {why}',
  'owner_view.e2': '{n} ادائیگیاں تصدیق باقی',
  'owner_view.e2_s': 'والٹ / بینک · سب سے پرانی {d} سے',
  'owner_view.e3_s': '{n} ادائیگی · {who} نے نشان لگایا',
  'owner_view.e4': 'رعایتیں عام {wd} سے {x} گنا',
  'owner_view.e4_s': 'اب تک {rs} · عام پورا دن {u}',
  'owner_view.e4_s_closed': '{rs} · عام پورا دن {u}',
  'owner_view.e6_void': 'بل پرنٹ کے بعد وائیڈ',
  'owner_view.e6_reopen': 'بل دوبارہ کھولا',
  'owner_view.e6_s': '{label} · {item} · {who}',
  'owner_view.e7_s': '{label} · {m} منٹ سے کھلا',
  'owner_view.e10': 'PRA نے {n} انوائس رد کیں',
  'owner_view.e10_s': 'ہب کے فسکل صفحے پر ٹھیک کریں',
  'owner_view.chart.so_far': 'اب تک کی فروخت بمقابلہ معمول',
  'owner_view.chart.today': 'آج',
  'owner_view.chart.usual': 'عام {wd}',
  'owner_view.chart.now': 'ابھی',
  'owner_view.take.ahead': '{t} سے عام {wd} سے آگے۔',
  'owner_view.order_type': 'آرڈر کی قسم',
  'owner_view.order_type_take': 'فروخت کا {p}% ڈائن اِن سے آیا۔',
  'owner_view.pay_take': 'لی گئی رقم میں کیش {p}% ہے۔',
  'owner_view.open_now': 'ابھی کھلے',
  'owner_view.open_long_n': '{n} بہت دیر سے کھلے',
  'owner_view.yday.title': 'کل · {d}',
  'owner_view.yday.open': 'کل کا دن کھولیں',
  'owner_view.yday.why': 'جب تک آج کا دن ابھی شروع ہو رہا ہے، یہ دکھایا جاتا ہے۔',
  'owner_view.night.title': 'دن بند · {t}',
  'owner_view.night.cash': '{n} شفٹ میں کیش {rs} کم',
  'owner_view.days_so_far': 'اس برانچ کے اب تک کے دن',
  'owner_view.new_branch': 'نئی برانچ: ہر دن کے 2 ہفتے بعد موازنہ شروع ہوگا۔',
  'owner_view.empty_day': 'آج ابھی کوئی بل نہیں۔ پہلا ادا شدہ بل ایک منٹ میں یہاں نظر آئے گا۔',
  'owner_view.building': 'پرانے دن تیار ہو رہے ہیں ({n} باقی)',
  'owner_view.building_body': 'برانچ کا ہب ہر منٹ ایک پرانا دن تیار کرتا ہے۔ یہ دن تقریباً {n} منٹ میں تیار ہوگا۔ کچھ ضائع نہیں ہوا۔',
  'owner_view.picker.title': 'دن چنیں',
  'owner_view.picker.close': 'بند کریں',
  'owner_view.picker.live': 'لائیو',
  'owner_view.picker.second': 'اس تاریخ کا دوسرا دن',
  'owner_view.picker.third': 'اس تاریخ کا تیسرا دن',
  'owner_view.picker.nth': 'اس تاریخ کا {n}واں دن',
  'owner_view.picker.preparing': 'تیار ہو رہا ہے…',
  'owner_view.range.today': 'آج',
  'owner_view.range.yesterday': 'کل',
  'owner_view.range.7': '7 دن',
  'owner_view.range.28': '28 دن',
  'owner_view.range.custom': 'تاریخیں چنیں',
  'owner_view.range.max': 'ایک وقت میں 31 دن تک۔',
  'owner_view.by_hour': 'گھنٹہ وار فروخت',
  'owner_view.by_day': 'روزانہ فروخت',
  'owner_view.take.busiest': 'اب تک سب سے مصروف گھنٹہ: {h}، {rs} (معمول {u})۔',
  'owner_view.take.busiest_closed': 'سب سے مصروف گھنٹہ: {h}، {rs} (معمول {u})۔',
  'owner_view.take.range': '{n} دن: {rs} · بہترین دن {d}، {b}۔',
  'owner_view.avg_days': 'دنوں کی اوسط',
  'owner_view.so_far_bar': 'اب تک',
  'owner_view.usual_mark': 'اس دن کا معمول',
  'owner_view.takings': 'عملے نے کتنی ادائیگیاں لیں',
  'owner_view.takings_note': 'نام کی ترتیب میں۔ کس نے پیسے لیے، یہ نہیں کہ کس نے بیچا۔',
  'owner_view.tax': 'ٹیکس، قسم کے حساب سے',
  'owner_view.tax_note': 'جیسے دن کی رپورٹ میں ہے۔',
  'owner_view.items': 'آئٹم فروخت (آرڈر کے دن کے حساب سے، ٹیکس سے پہلے)',
  'owner_view.items_help': 'فروخت وہ رقم ہے جو گاہکوں نے اس دن ادا کی، ٹیکس اور سروس چارج سمیت، اور واپسی اسی دن گنی جاتی ہے جس دن ہو۔ آئٹم فروخت اس دن آرڈر ہوا کھانا ہے، ٹیکس سے پہلے، بعد کی واپسی سمیت۔ اگلے دن تک چلنے والے آرڈر اور پچھلے دنوں کے کھانے کی واپسی دونوں میں فرق لاتے ہیں۔',
  'owner_view.items.col.item': 'آئٹم',
  'owner_view.items.col.units': 'بکے',
  'owner_view.items.orders_n': '{n} آرڈر',
  'owner_view.items.col.sales': 'آئٹم فروخت',
  'owner_view.items.col.cost': 'مینو لاگت',
  'owner_view.items.col.margin': 'منافع',
  'owner_view.items.no_cost': '{n} کی لاگت نہیں',
  'owner_view.items.all': 'تمام {n} آئٹم',
  'owner_view.categories': 'کیٹیگریز',
  'owner_view.items_none': 'اس دن کوئی آئٹم فروخت نہیں۔',
  'owner_view.range_err': '31 یا کم دن چنیں۔',
  'owner_view.leak.help': 'نیچے کی تمام اقسام کا جوڑ۔ وائیڈ کی مالیت منظور شدہ وائیڈ، اور چیک بل پرنٹ ہونے کے بعد ہٹائے گئے آئٹم ہیں: یہ دن کی رپورٹ میں نہیں، اس لیے یہ جوڑ دن کی رپورٹ کے نقصان سے زیادہ ہے۔',
  'owner_view.void_help': 'منظور شدہ وائیڈ، اور چیک بل پرنٹ ہونے کے بعد ہٹائے گئے آئٹم، مینو قیمت پر۔ پرنٹ سے پہلے ہٹائے گئے آئٹم اور منسوخ آرڈر شامل نہیں۔ یہ دن کی رپورٹ میں نہیں، اس لیے ڈیسک کی "وائیڈ" لائن کم دکھاتی ہے۔',
  'owner_view.k.return': 'واپسی',
  'owner_view.k.void': 'وائیڈ کی مالیت (دن کی رپورٹ میں نہیں)',
  'owner_view.k.unpaid': 'بغیر ادائیگی حوالے',
  'owner_view.k.cash_short': 'کیش کم',
  'owner_view.k.waste': 'ضائع',
  'owner_view.k.n': '{n} بار',
  'owner_view.k.none': 'کوئی نہیں',
  'owner_view.reasons': 'وجوہات',
  'owner_view.other': 'دیگر (نام درج نہیں)',
  'owner_view.median': 'ٹیم کا درمیانہ {rs}',
  'owner_view.name_order': 'نام کی ترتیب میں، درجہ بندی نہیں۔ لکیر ٹیم کا درمیانہ ہے۔',
  'owner_view.evidence': 'ہر ایک، تازہ ترین پہلے',
  'owner_view.evidence_cap': '{m} میں سے تازہ ترین {n}۔ باقی ڈیسک کے "پیسوں کا ریکارڈ" میں ہیں۔',
  'owner_view.self_ok': 'خود منظور کیا',
  'owner_view.no_ok': 'کسی نے منظور نہیں کیا',
  'owner_view.landed': 'توجہ طلب سے کھولا: نشان والی قطار۔',
  'owner_view.who_line': '{a} نے مانگا · {b} نے منظور کیا',
  'owner_view.cash_shifts': 'شفٹ وار کیش',
  'owner_view.shift_line': '{range} · ہونا چاہیے {e} · گنا {c}',
  'owner_view.shift_open': '{t} سے ابھی کھلی',
  'owner_view.shift_still_open': 'ابھی کھلی',
  'owner_view.weighed': 'وزن سے',
  'owner_view.exact': 'پورا',
  'owner_view.signoff_wait': 'منظوری باقی',
  'owner_view.signed_off': 'منظور شدہ',
  'owner_view.signoff_disputed': 'اختلاف',
  'owner_view.verify_live': '{n} ادائیگیاں · {rs} · سب سے پرانی {t}',
  'owner_view.verify_n': '{n} ادائیگیاں · سب سے پرانی {t} سے',
  'owner_view.verify_closed': '— صرف کھلے دن کے لیے',
  'owner_view.waste_items': 'اسٹاک آئٹم کے حساب سے ضائع',
  'owner_view.back_leak': 'نقصان',
  'owner_view.all.title': 'تمام برانچیں',
  'owner_view.all.line': '{n} برانچیں · اب تک {rs} · {eye} · {nl}',
  'owner_view.all.line_past': '{n} برانچیں · {rs} · {eye}',
  'owner_view.all.nl_n': '{n} لائیو نہیں',
  'owner_view.all.nl_0': 'سب لائیو',
  'owner_view.all.closed_n': '{n} دن بند',
  'owner_view.all.all_closed': 'تمام دن بند',
  'owner_view.all.total': 'تمام {n} برانچیں مل کر',
  'owner_view.all.order': 'آپ کی برانچوں کی ترتیب۔ درجہ بندی نہیں۔',
  'owner_view.all.things': '{n} دیکھنی ہیں',
  'owner_view.all.date': 'جمعہ 11 دسمبر · آج',
  'owner_view.all.date_today': '{d} · آج',
  'owner_view.all.dates_differ': 'ہر برانچ اپنی کاروباری تاریخ پر',
  'admin.owner.no_perm': 'آپ مالک کا منظر نہیں دیکھ سکتے',
  'admin.owner.no_perm_b': 'اس کے لیے "رپورٹس دیکھیں" کی اجازت چاہیے۔ مالک سے اپنے رول میں شامل کروائیں۔',
  'admin.owner.sign_in': 'مالک کا منظر دیکھنے کے لیے سائن ان کریں',
  'admin.owner.same': 'مالک ایپ پر یہی اعداد دیکھتا ہے۔',
  'owner_view.wd.0': 'اتوار',
  'owner_view.wd.1': 'پیر',
  'owner_view.wd.2': 'منگل',
  'owner_view.wd.3': 'بدھ',
  'owner_view.wd.4': 'جمعرات',
  'owner_view.wd.5': 'جمعہ',
  'owner_view.wd.6': 'ہفتہ',
  'owner_view.title': 'مالک کا منظر',
  'owner_view.so_far': 'اب تک',
  'owner_view.up_to': '{t} تک',
  'owner_view.this_day': 'یہ دن',
  'owner_view.kpi.open_n': '{n} ابھی کھلے',
  'owner_view.error.title': 'یہ دن لوڈ نہیں ہو سکا',
  'owner_view.error.body_cloud': 'آپ کا فون مالک کی ایپ تک نہیں پہنچ سکا۔ برانچ میں کچھ ضائع نہیں ہوا۔',
  'owner_view.error.body_hub': 'یہ صفحہ ہب تک نہیں پہنچ سکا۔ کچھ ضائع نہیں ہوا۔',
  'owner_view.day_missing': 'یہ دن دستیاب نہیں',
  'owner_view.day_missing_body': 'ہو سکتا ہے برانچ پر یہ بدل دیا گیا یا ہٹا دیا گیا ہو۔ کچھ ضائع نہیں ہوا۔',
  'owner_view.day_missing_open': 'تازہ ترین دن کھولیں',
  'owner_view.error.no_access': 'آپ اس برانچ کے اعداد نہیں دیکھ سکتے۔',
  'owner_view.older_rows': 'تازہ ترین 50 قطاروں سے پرانی',
  'owner_view.missing_old': '— اس دن کے ریکارڈ میں نہیں (ہب کا پرانا ورژن)',
  'owner_view.no_cmp_unclosed': 'نامکمل دن کا موازنہ نہیں',
  'owner_view.waste_unvalued': 'اس کے علاوہ پکے کھانے کے {n} ضائع اندراج، یہاں قیمت نہیں لگی (ہب پر روزانہ شیٹس دیکھیں)۔',
  'owner_view.whole_date_note': 'پوری تاریخ: {list}',
  'owner_view.picked_whole_date': 'آپ نے {dr} چنا۔ فروخت اور نقصان پوری تاریخ دکھاتے ہیں: {list}۔ خلاصہ صرف {dr} دکھاتا ہے۔',
  'owner_view.day2_body': '{d} کا پہلا دن {dr} ہے۔ یہ اعداد صرف اس دن کے ہیں۔ پہلا دن دنوں کی فہرست سے چنیں۔',
  'owner_view.k.after_print_n': '{n} بل پرنٹ کے بعد',
  'owner_view.cat.deals': 'ڈیلز',
  'owner_view.cat.none': 'کوئی کیٹیگری نہیں',
  'owner_view.range.from': 'سے',
  'owner_view.range.to': 'تک',
  'owner_view.range.show': 'دکھائیں',
  'owner_view.range_err_n': '31 یا کم دن چنیں۔ یہ {n} دن ہیں۔',
  'owner_view.leak.none_today': 'آج کوئی نہیں',
  'owner_view.leak.none': 'کوئی نہیں',
  'owner_view.items_open_units': 'کھلے بلوں پر {n} شامل ہیں (ابھی وصول نہیں ہوئے)',
  'owner_view.e3': 'والٹ کی رقم نہیں ملی {rs}',
  'owner_view.e7': 'بہت دیر سے کھلا · {rs} باقی',
  'owner_view.e10_pending': '{n} باقی',
  'owner_view.e15_offline': 'ہب بند ہے',
  'owner_view.e15_delayed': 'ڈیٹا رکا ہوا ہے',
  'owner_view.open_due': 'ابھی کھلے {rs} باقی · {n} بل',
  'owner_view.no_usual': 'ابھی معمول نہیں',
  'owner_view.no_usual_session': 'دو سیشن والی تاریخ کے ایک سیشن کا کوئی معمول نہیں',
  'owner_view.no_usual_session_s': 'دو سیشن والی تاریخ کے ایک سیشن کا کوئی معمول نہیں',
  'owner_view.loading': 'لوڈ ہو رہا ہے…',
  'owner_view.picker.open': 'دن چنیں',
  'owner_view.shift_of': '{who} کی شفٹ',
  'owner_view.shift_closed_at': '{t} پر بند',
  'owner_view.dash_only_open': '— صرف کھلے دن کے لیے',
  'owner_view.reason_other': 'دیگر',
  'owner_view.by_requester': 'کس نے مانگا',
  'owner_view.by_approver': 'کس نے منظور کیا',
  'owner_view.leak_open': '{kind} کھولیں',
  'owner_view.all.open': '{b} کھولیں',
  'owner_view.tax_total': 'کل ٹیکس',
  'owner_view.not_synced': 'ابھی ہم آہنگ نہیں ہوا',
  'owner_view.no_days_heard': 'ابھی کوئی دن نہیں · ہب جڑا ہے، آخری رابطہ {t}',
  'owner_view.no_data': 'اس برانچ سے ابھی کوئی ڈیٹا نہیں آیا',
  'owner_view.no_data_body': 'برانچ کا ہب پہلا دن بھیجے گا تو اعداد یہاں نظر آئیں گے۔',
  'owner_view.all.backup_alert': 'بیک اپ 30 گھنٹے سے پرانا · ہب دیکھیں', // 07 v0.9.12 O-2
  'owner_view.all.no_day': 'اس تاریخ کو کوئی دن نہیں کھلا',
  // 12 delivery intake (12 v1.4 §8 Delivery — New order; task 11, design 2026-12-20). Urdu drafts.
  'order.delivery': 'ڈیلیوری',
  'dl.new': 'نئی ڈیلیوری',
  'dl.ask_who': 'پوچھیں کون بول رہا ہے',
  'dl.phone': 'فون',
  'dl.name': 'نام · اختیاری',
  'dl.looking': 'نمبر دیکھا جا رہا ہے…',
  'dl.lookup_failed': 'نمبر نہیں دیکھا جا سکا۔ آرڈر پھر بھی لے سکتے ہیں۔',
  'dl.new_customer': 'نیا نمبر',
  'dl.orders_before': 'پہلے آرڈر کر چکے ہیں',
  'dl.deliver_to': 'کہاں پہنچانا ہے',
  'dl.new_address': 'نیا پتہ',
  'dl.last_used': 'آخری بار {date}',
  'dl.masked_hint': 'آپ اسے چن سکتے ہیں۔ پتہ چھپا رہے گا۔',
  'dl.area': 'علاقہ',
  'dl.area_pick': 'علاقہ چنیں',
  'dl.address': 'گھر، گلی، بلاک',
  'dl.address_ph': 'House 9, Lane 2, University Road',
  'dl.landmark': 'نشانی · اختیاری',
  'dl.save_address': 'اگلی بار کے لیے محفوظ کریں',
  'dl.label.home': 'گھر',
  'dl.label.office': 'دفتر',
  'dl.label.other': 'دوسرا',
  'dl.note': 'رائیڈر کے لیے نوٹ · اختیاری',
  'dl.pay': 'ادائیگی',
  'dl.cod': 'دروازے پر نقد',
  'dl.prepaid': 'پہلے ادائیگی',
  'dl.pay_first': 'پہلے ادائیگی',
  'dl.pay_first_why': 'یہ نمبر بلیک لسٹ میں ہے: {reasons}',
  'dl.ask_cash': 'مینیجر سے نقد کی اجازت مانگیں',
  'dl.waiting': 'انتظار · {who}',
  'dl.keep_taking': 'آرڈر لیتے رہیں۔ ہاں کہنے پر نقد کھل جائے گا۔',
  'dl.take_back': 'واپس لیں',
  'dl.cash_allowed': 'مینیجر نے ایک بار نقد کی اجازت دی',
  'dl.cash_refused': 'مینیجر نے منع کیا۔ پہلے ادائیگی۔',
  'dl.charge': 'ڈیلیوری',
  'dl.charge_free': 'مفت',
  'dl.min_order': '{area}: کم از کم آرڈر {min} — {short} اور',
  // 12 delivery intake v1.5 (12 v1.5 §8 order screen; DR-3, DR-4, DR-10, DR-11, DR-14, read-back; task 11b)
  'dl.v15.orders_count': '{n} آرڈر',
  'dl.v15.already_open': 'اس کالر کا آرڈر پہلے سے کھلا ہے',
  'dl.v15.with_rider': '{rider} کے پاس',
  'dl.v15.left_at': '{time} نکلا',
  'dl.v15.door_by': '{time} تک دروازے پر',
  'dl.v15.add_to': '{token} میں شامل کریں',
  'dl.v15.area_search': 'علاقہ ڈھونڈیں',
  'dl.v15.area_search_ph': 'علاقہ یا اس کے قریب کی جگہ',
  'dl.v15.english_only': 'یہ انگریزی حروف میں لکھیں۔ کاغذ ابھی اردو نہیں چھاپ سکتا۔',
  'dl.v15.they_give': 'وہ دیں گے',
  'dl.v15.exact': 'پورے پیسے',
  'dl.v15.tender_clear': 'ہٹائیں',
  'dl.v15.bring_change': 'بقایا ساتھ لے جائیں',
  'dl.v15.below_due': 'آرڈر سے کم ہے۔ دوبارہ پوچھیں۔',
  'dl.v15.cod_only': 'صرف دروازے پر نقد کے لیے۔',
  'dl.v15.longer': 'معمول سے زیادہ وقت لگے گا۔ بھیجنے سے پہلے بتا دیں۔',
  'dl.v15.read_back': 'پڑھ کر سنائیں',
  'dl.v15.cash': 'نقد',
  'dl.v15.paid_first': 'پہلے ادائیگی',
  'dl.v15.kitchen_ride': 'کچن {kitchen} + راستہ {ride} منٹ',
  'dl.v15.delivery_line': 'ڈیلیوری',
  'dl.deliver_at': 'دروازے پر',
  'dl.soonest': 'جلد از جلد',
  'dl.missing.phone': 'پہلے فون نمبر لکھیں',
  'dl.missing.area': 'علاقہ چنیں',
  'dl.missing.address': 'پتہ لکھیں',
  'dl.offline': 'ہب سے رابطہ نہیں۔ ڈیلیوری ابھی نہیں بھیجی جا سکتی۔',
  'dl.not_sent_no_answer': 'نہیں بھیجا گیا — ہب نے جواب نہیں دیا۔ ڈیلیوری بعد میں خود نہیں جاتی: ہب واپس آنے پر دوبارہ بھیجیں۔', // ⚠️ 12 v1.6 (QA) R3-10
  'dl.sent': '{d} بھیج دیا',
  'dl.sent_by': '{time} تک دروازے پر',
  'dl.new_delivery': 'نئی ڈیلیوری',
  'dl.reason.refused': 'دروازے پر انکار',
  'dl.reason.not_found': 'نہیں ملے',
  'dl.reason.wrong_address': 'غلط پتہ',
  'dl.reason.fake_order': 'جعلی آرڈر',
  'dl.reason.other': 'دوسرا',
  'dl.address_not_saved': 'پتہ محفوظ نہیں ہوا — پہلے ہی 5 ہیں، مینیجر سے کہیں',
  // 12 delivery detail — 12 v1.4 §8, task 11
  'dd.state.kitchen': 'کچن میں',
  'dd.state.kitchen_n': '{m} میں سے {n} تیار',
  'dd.state.ready': 'تیار',
  'dd.state.out': 'راستے میں',
  'dd.state.came_back': 'واپس آ گیا',
  'dd.state.delivered': 'پہنچ گیا',
  'dd.door_by': 'دروازے پر',
  'dd.collect': 'وصول کریں',
  'dd.total': 'کل',
  'dd.paid': 'ادا شدہ',
  'dd.not_paid': 'ادا نہیں ہوا',
  'dd.rider': 'رائیڈر',
  'dd.late': 'دیر',
  'dd.gone': 'یہ ڈلیوری اب کھلی نہیں۔',
  'dd.add': 'چیزیں شامل کریں',
  'dd.address': 'پتہ بدلیں',
  'dd.charge': 'ڈلیوری چارج',
  'dd.cancel': 'منسوخ کریں',
  'dd.delivered': 'پہنچ گیا',
  'dd.came_back': 'واپس آ گیا',
  'dd.why.out': 'راستے میں ہوتے ہوئے نہیں',
  'dd.why.delivered': 'پہنچ چکا ہے',
  'dd.why.came_back': 'واپس آنے کے بعد نہیں',
  'dd.why.paid': 'ادائیگی ہو چکی ہے',
  'dd.why.manager': 'صرف مینیجر',
  'dd.reason.customer_not_found': 'گاہک نہیں ملا',
  'dd.reason.refused': 'دروازے پر انکار',
  'dd.reason.wrong_address': 'غلط پتہ',
  'dd.reason.customer_cancelled': 'ارادہ بدل گیا',
  'dd.reason.other': 'کچھ اور',
  'dd.cb.title': '{d} واپس کیوں آیا؟',
  'dd.cb.note': 'کیا ہوا؟',
  'dd.cb.blacklist': 'اس نمبر کو بلیک لسٹ کریں',
  'dd.cb.go': 'واپس آیا لکھیں',
  'dd.cb.done': '{d} واپس آ گیا',
  'dd.cb.ask_blacklist': 'یہ نمبر بلیک لسٹ کرنے کے لیے مینیجر سے پوچھیں', // ⚠️ 12 v1.5 DR-16 (QA round 2 bug 34)
  'dd.cb.done_asked': '{d} واپس آ گیا — نمبر بلیک لسٹ کرنے کے لیے مینیجر سے پوچھ لیا',
  'dd.done.delivered': '{d} پہنچ گیا',
  'dd.addr.title': '{d} کا نیا پتہ',
  'dd.addr.area': 'علاقہ',
  'dd.addr.text': 'گھر اور گلی',
  'dd.addr.landmark': 'نشانی',
  'dd.addr.english': 'پتہ انگریزی حروف میں لکھیں: سلپ پرنٹر اردو نہیں چھاپ سکتا۔',
  'dd.addr.new_charge': 'نیا چارج',
  'dd.addr.charge_kept': 'چارج وہی رہے گا',
  'dd.addr.door_by': 'دروازے پر',
  'dd.addr.save': 'پتہ محفوظ کریں',
  'dd.addr.done': '{d} کا پتہ بدل گیا',
  'dd.ch.title': '{d} کا ڈلیوری چارج',
  'dd.ch.free': 'مفت',
  'dd.ch.amount': 'رقم',
  'dd.ch.why': 'کیوں؟',
  'dd.ch.save': 'چارج محفوظ کریں',
  'dd.ch.done': '{d} کا ڈلیوری چارج بدل گیا',
  'dd.ch.same': 'چارج پہلے ہی یہی ہے',
  'dd.pass.paid': 'ادا شدہ',
  'dd.pass.not_paid': 'ادا نہیں ہوا',
  // 12 delivery board — ⚠️ 12 v1.4 §8 Board
  'dl.board.title': 'ڈیلیوری بورڈ',
  'dl.board.sub': '{open} کھلے · {late} لیٹ',
  'dl.board.kitchen': 'کچن میں',
  'dl.board.later': 'آج بعد میں',
  'dl.board.to_pay': 'پیسوں کا انتظار · ابھی کچن میں نہیں', // ⚠️ 12 v1.6 (QA R3-07, owner D-23)
  'dl.board.needs_look': 'دیکھنا ضروری ہے', // ⚠️ 12 v1.6 (QA R3-26, owner D-24); Urdu to confirm
  'dl.board.dropped': 'کچن نے چھوڑ دیا — {n} گھنٹے سے کوئی ٹیپ نہیں', // ⚠️ 12 v1.6 (QA R3-26, owner D-24); Urdu to confirm
  'dl.board.look.dispatch': 'روانہ کریں', // ⚠️ 12 v1.6 (QA R3-26, owner D-24); Urdu to confirm
  'dl.board.look.picked': 'چن لیا', // ⚠️ 12 v1.6 (QA R3-26, owner D-24); Urdu to confirm
  'dl.board.look.cancel': 'منسوخ کریں', // ⚠️ 12 v1.6 (QA R3-26, owner D-24); Urdu to confirm
  'dl.board.ready': 'جانے کو تیار',
  'dl.board.came_back': 'واپس آئے',
  'dl.board.road': 'راستے میں',
  'dl.board.tab.kitchen': 'کچن',
  'dl.board.tab.ready': 'تیار',
  'dl.board.tab.road': 'راستہ',
  'dl.board.by': '{t} تک',
  'dl.board.of_ready': '{m} میں سے {n} تیار',
  'dl.board.late_min': '{n} منٹ لیٹ',
  'dl.board.ride_min': '{n} منٹ کا راستہ',
  'dl.board.not_paid': 'ادائیگی نہیں ہوئی',
  'dl.board.paid': 'ادا شدہ',
  'dl.board.pick': '{n} چنیں',
  'dl.board.picked_n': '{n} چنے گئے',
  'dl.board.to_collect': 'وصول کرنا ہے',
  'dl.board.clear': 'صاف کریں',
  'dl.board.out_since': '{t} سے باہر',
  'dl.board.send_with': '{n} بیگ {name} کے ساتھ بھیجیں',
  'dl.board.send_with_one': '1 بیگ {name} کے ساتھ بھیجیں',
  'dl.board.no_riders': 'ابھی کوئی رائیڈر حاضر نہیں۔ "آج کون حاضر ہے" میں حاضری لگائیں۔',
  'dl.board.empty': 'ابھی کوئی ڈیلیوری نہیں',
  'dl.board.empty_body': 'فون پر لیے گئے آرڈر حساب ہونے تک یہاں نظر آتے ہیں۔',
  'dl.board.new_order': 'نیا آرڈر',
  'dl.board.failed': 'بورڈ نہیں پڑھا جا سکا۔',
  'dl.board.retry': 'دوبارہ پڑھیں',
  'dl.board.reason.came_back.customer_not_found': 'گاہک نہیں ملا',
  'dl.board.reason.came_back.refused': 'دروازے پر انکار',
  'dl.board.reason.came_back.wrong_address': 'غلط پتا',
  'dl.board.reason.came_back.customer_cancelled': 'گاہک نے ارادہ بدل لیا',
  'dl.board.reason.came_back.other': 'دیگر',
  'dl.load.title': '{name} کا بیگ بھریں',
  'dl.load.say': 'ہر نمبر بیگ میں ڈالتے ہوئے رائیڈر کو پڑھ کر سنائیں',
  'dl.load.items_paid': 'ادا شدہ',
  'dl.load.two_areas': 'ایک چکر میں {n} علاقے: {areas}',
  'dl.load.late_left': '{area} کا {token} لیٹ ہے اور ابھی یہیں ہے',
  'dl.load.add': '{token} شامل کریں',
  'dl.load.float': 'کھلے پیسے',
  'dl.load.float_less': 'کھلے پیسے کم',
  'dl.load.float_more': 'کھلے پیسے زیادہ',
  'dl.load.float_hint': 'گاہکوں کو {amount} کھلے چاہئیں', // ⚠️ 12 v1.6 DR-3 (QA R3-03)
  'dl.load.float_short': 'گاہکوں کو {need} کھلے چاہئیں — زیادہ سے زیادہ کھلے پیسے {max}۔ کم بیگ بھیجیں یا رائیڈر کو بتائیں۔',
  'dl.load.float_max': 'زیادہ سے زیادہ {amount}', // ⚠️ 12 v1.6 (QA bug 27; R-4)
  'dl.board.blacklisted': 'بلیک لسٹ · پہلے ادائیگی', // ⚠️ 12 v1.6 (QA bug 33; R-2)
  'dl.load.total_float': '+ کھلے پیسے',
  'dl.load.brings_back': 'واپس لائے گا',
  'dl.load.send': '{name} کو بھیجیں',
  'dl.load.cancel': 'ابھی نہیں',
  'dl.send.goes_with': '{name} {tokens} لے کر جا رہا ہے',
  'dl.send.slips_in': 'پرچیاں {n} سیکنڈ میں چھپیں گی',
  'dl.send.undo': 'واپس لیں',
  'dl.send.done': '{name} {tokens} لے کر راستے میں ہے',
  'dl.send.no_slip': 'پرچی پرنٹر نہیں: رائیڈر کے لیے پتے لکھ دیں۔',
  'dl.send.refused': '{token} نہیں جا سکتا: {reason}',
  'dl.send.reason.not_delivery': 'یہ ڈیلیوری نہیں',
  'dl.send.reason.already_out': 'پہلے سے راستے میں',
  'dl.send.reason.cancelled': 'منسوخ',
  'dl.send.reason.partly_cancelled': 'اس کا کچھ حصہ منسوخ ہے',
  'dl.send.reason.cancel_pending': 'منسوخی مینیجر کے انتظار میں ہے',
  'dl.send.reason.not_ready': 'ابھی تیار نہیں',
  'dl.send.reason.not_paid': 'ابھی ادائیگی نہیں ہوئی',
  'dl.send.reason.cod_blacklisted': 'یہ نمبر نقد کے لیے بلیک لسٹ ہے',
  'dl.send.reason.partly_returned': 'اس کا کچھ حصہ واپس ہوا',
  // 12 delivery board v1.5 — ⚠️ 12 v1.5 §8 Board (§11 task 11b; DR-1, DR-2, DR-5, DR-15, 12-Q45; Takeaway strip G-C28)
  'dl.board.items': '{n} چیزیں',
  'dl.board.item_one': '1 چیز',
  'dl.board.back_for': '{n} منٹ سے واپس',
  'dl.board.ready_in': '{n} منٹ میں تیار',
  'dl.board.free': 'جانے کو فارغ',
  'dl.board.in_since': '{t} سے حاضر',
  'dl.board.back_about': 'تقریباً {t} تک واپس',
  'dl.board.should_be_back': '{n} منٹ پہلے واپس آ جانا چاہیے تھا',
  'dl.board.hand_in': '{amount} جمع کروانے ہیں',
  'dl.board.no_rider_in': 'ابھی کوئی رائیڈر حاضر نہیں۔ "آج کون حاضر ہے" میں حاضری لگائیں۔',
  'dl.board.find': 'نمبر، نام یا فون',
  'dl.board.find_none': 'کوئی کھلی ڈیلیوری نہیں ملی',
  'dl.board.find_left': '{t} پر نکلا',
  'dl.board.find_door': '{t} تک دروازے پر',
  'dl.board.state.waiting': 'کچن میں',
  'dl.board.state.ready': 'جانے کو تیار',
  'dl.board.state.out': 'راستے میں',
  'dl.board.state.delivered': 'پہنچا دیا',
  'dl.board.state.came_back': 'واپس آیا',
  'dl.riders.open': 'آج کون حاضر ہے',
  'dl.riders.title': 'آج کون حاضر ہے',
  'dl.riders.mark_in': 'حاضر لگائیں',
  'dl.riders.mark_out': 'چھٹی لگائیں',
  'dl.riders.not_in': 'حاضر نہیں',
  'dl.riders.out': 'راستے میں',
  'dl.riders.none': 'عملے کی فہرست میں کوئی رائیڈر نہیں',
  'dl.areas.open': 'علاقے',
  'dl.areas.title': 'علاقے',
  'dl.areas.ride': '{n} منٹ کا سفر',
  'dl.areas.paused_until': '{t} تک بند',
  'dl.areas.pause_30': '30 منٹ کے لیے بند کریں',
  'dl.areas.pause_60': '1 گھنٹے کے لیے بند کریں',
  'dl.areas.resume': 'دوبارہ کھولیں',
  'dl.areas.paused_done': '{area} {t} تک بند ہے',
  'dl.areas.resumed_done': '{area} میں دوبارہ آرڈر لیے جا سکتے ہیں',
  'dl.strip.title': 'ڈیلیوری',
  'dl.strip.ready': '{n} تیار',
  'dl.strip.late': '{n} لیٹ',
  'dl.strip.in': 'حاضر:',
  'dl.strip.send': 'بیگ بھیجیں',
  'dl.strip.nobody': 'کوئی فارغ نہیں',
  // 12 delivery detail v1.5 (12 v1.5 §8, DR-1 – DR-3, DR-6 – DR-8; task 11b)
  'dd.taken_by': '{who} نے {t} پر لیا',
  'dd.pays_with': '{x} دے گا، {y} واپس لے جائیں',
  'dd.reprint': 'پرچی دوبارہ چھاپیں',
  'dd.reprint.done': '{d} کی پرچی پرنٹر کو بھیج دی',
  'dd.reprint.no_printer': 'پرچی کا پرنٹر نہیں لگا — پرچی نہیں چھپی', // QA 2026-12-20 bug 16
  'dd.pay_plan': 'اس کی بجائے دروازے پر نقد لیں',
  'dd.pp.done': '{d}: دروازے پر نقد',
  'dd.addr.saved': 'محفوظ پتے',
  'dd.pass.cash_at_door': 'دروازے پر نقد',
  // 12 delivery cash — 12 v1.5 §8, task 11b
  'dc.riders': 'رائیڈرز',
  'dc.orders': '{n} آرڈر',
  'dc.is_back': 'واپس آ گیا',
  'dc.out_since': '{t} سے باہر',
  'dc.owes_short': '{amount} دینے ہیں',
  'dc.came_back_n': '{n} واپس آئے',
  'dc.sheet_t': '{name} — نقد',
  'dc.st.out': 'باہر',
  'dc.st.delivered': 'پہنچا دیا',
  'dc.paid': 'ادا شدہ',
  'dc.came_back': 'واپس آیا',
  'dc.float': '{t} پر دیا گیا کھلا',
  'dc.should_bring': 'لانے ہیں',
  'dc.short_today': 'آج کی کمی',
  'dc.short_out.owed': 'ادھار',
  'dc.short_out.written_off': 'معاف کر دیا',
  'dc.short_out.loss': 'نقصان',
  'dc.owes': '{name} پر {date} سے {amount} باقی',
  'dc.repay': 'واپس لیں',
  'dc.write_off': 'معاف کریں',
  'dc.repay_t': '{name} واپس کر رہا ہے',
  'dc.takes_now': 'ابھی لیں',
  'dc.still_owes': 'پھر بھی باقی',
  'dc.amount': 'رقم',
  'dc.mode': 'کس میں',
  'dc.take': '{amount} لیں',
  'dc.write_off_t': '{name} کی کمی معاف کریں',
  'dc.write_off_go': '{amount} معاف کریں',
  'dc.wo.unrecoverable': 'واپس نہیں مل سکتے',
  'dc.wo.left_job': 'نوکری چھوڑ گیا',
  'dc.wo.other': 'کوئی اور وجہ',
  'dc.note': 'نوٹ',
  'dc.note_required': 'نوٹ (کوئی اور وجہ کے لیے ضروری)',
  'dc.zero': 'رقم لکھیں',
  'dc.over': 'یہ اس پر باقی رقم سے زیادہ ہے',
  'dc.back': 'واپس',
  'dc.repaid': '{name} نے {amount} واپس کیے',
  'dc.written_off': '{amount} معاف کر دیے',
  // 12 delivery repeat (12 v1.5 DR-12; 02b v1.0.25 §6.18b; task 11b)
  'rp.open': 'پچھلے آرڈر',
  'rp.title': 'پہلے منگوایا',
  'rp.loading': 'پچھلے آرڈر دیکھ رہے ہیں…',
  'rp.empty': 'اس نمبر کا کوئی پچھلا آرڈر نہیں',
  'rp.denied': 'آپ کو پچھلے آرڈر دیکھنے کی اجازت نہیں',
  'rp.failed': 'پچھلے آرڈر نہیں ملے۔ دوبارہ کوشش کریں۔',
  'rp.repeat': 'دوبارہ منگوائیں',
  'rp.off_menu': 'اب مینو میں نہیں',
  'rp.weigh_again': 'دوبارہ تولیں',
  'rp.gone_item': 'آئٹم',
  'rp.close': 'بند کریں',
  // 12 delivery settle — 12 v1.6 §8, task 11b
  'ds.title': '{name} کا حساب',
  'ds.only_tap': 'صرف وہی دبائیں جو غلط ہوا',
  'ds.settle_n': 'حساب کریں · {n} آرڈر',
  'ds.settle_final': 'حساب کریں · فائنل بل', // ⚠️ 12 v1.6 R3-25; Urdu to confirm
  'ds.orders_one': '1 آرڈر', // ⚠️ 12 v1.6 R3-25; Urdu to confirm
  'ds.orders_n': '{n} آرڈر', // ⚠️ 12 v1.6 R3-25; Urdu to confirm
  'ds.fix': 'بدلیں',
  'ds.paid_other': 'کسی اور طریقے سے ادا',
  'ds.paid_by': '{mode} سے ادا',
  'ds.reference': 'ٹرانزیکشن نمبر',
  'ds.buyer_name': 'خریدار کا نام',
  'ds.buyer_id': 'خریدار کی آئی ڈی',
  'ds.marked_out': 'ابھی راستے میں درج ہے۔ حساب کرنے سے ڈیلیور ہو جائے گا۔',
  'ds.delivered': 'ڈیلیور ہو گیا',
  'ds.paid': 'ادا شدہ',
  'ds.float': '{t} پر دیا گیا کھلا',
  'ds.should': 'لانا چاہیے',
  'ds.count_notes': 'نوٹ گنیں',
  'ds.type_amount': 'رقم لکھیں',
  'ds.coins': 'سکے',
  'ds.amount': 'رقم (روپے)',
  'ds.gave': 'رائیڈر نے دیا',
  'ds.left_to_count': 'گننا باقی',
  'ds.exact': 'پورا',
  'ds.short_by': 'کم',
  'ds.extra': 'زیادہ',
  'ds.short_manager': '{name} کے {amount} کم ہیں — ہر کمی کا فیصلہ مینیجر کرتا ہے۔',
  'ds.why_short': 'کمی کیوں ہے؟',
  'ds.r.counted_wrong': 'غلط گنا',
  'ds.r.change_given': 'غلط بقایا دیا',
  'ds.r.lost': 'کھو گیا',
  'ds.r.other': 'کچھ اور',
  'ds.note': 'نوٹ',
  'ds.note_required': 'نوٹ (کچھ اور کے لیے ضروری)',
  'ds.ask': 'مینیجر سے پوچھیں',
  'ds.waiting': '{names} کا انتظار',
  'ds.waiting_any': 'مینیجر کا انتظار',
  'ds.give_back': 'جواب آنے تک نقد {name} کو واپس دے دیں۔',
  'ds.take_back': 'واپس لیں اور دوبارہ گنیں',
  'ds.take_back_failed': 'درخواست واپس نہیں ہو سکی۔ دوبارہ کوشش کریں۔',
  'ds.approved': 'مینیجر نے منظور کر دیا۔ اب نقد لیں اور حساب کریں۔',
  // ⚠️ 05 v1.0.103 FB-13 (1)
  'ds.final_waiting': 'فائنل بل کے لیے مینیجر سے پوچھا ہے۔ ان کی ہاں پر حساب ہو گا۔',
  'ds.final_approved': 'مینیجر نے فائنل بل کی اجازت دے دی۔ اب حساب کریں۔',
  'ds.rejected': 'مینیجر نے منع کر دیا۔ دوبارہ گنیں۔',
  'ds.gone': 'درخواست بند ہو گئی۔ دوبارہ گنیں۔',
  'ds.done': '{name} کا حساب ہو گیا',
  'ds.done_line': '{n} آرڈر بند · {amount} دراز میں',
  'ds.done_owes': '{name} کے ذمے {amount}',
  'ds.next': 'اگلا: {name}',
  'ds.close': 'بند کریں',
  'ds.back': 'واپس',
  'ds.not_settleable': '{token} کا ابھی حساب نہیں ہو سکتا: {why}',
  'ds.need.nothing': 'حساب کے لیے کچھ نہیں',
  'ds.need.count': 'پہلے نقد گنیں',
  'ds.need.short_reason': 'بتائیں کمی کیوں ہے',
  'ds.need.short_note': 'کچھ اور کے لیے نوٹ لکھیں',
  'ds.need.door_reference': 'ٹرانزیکشن نمبر لکھیں',
  'ds.pc.title': '{d} منسوخ کریں — اس کی ادائیگی ہو چکی ہے',
  'ds.pc.how': 'ہر رسید کی ایک واپسی، ہر ایک کی منظوری مینیجر دے گا۔ رقم کیش ڈیسک پر گاہک کی مرضی کے طریقے سے (نقد، کارڈ یا والیٹ) واپس ہوگی، اور تب تک واجب الادا رہے گی۔', // ⚠️ 05 v1.0.103 D-10
  'ds.pc.receipts': 'رسیدیں',
  'ds.pc.food': 'کھانا',
  'ds.pc.ask': 'مینیجر سے پوچھیں',
  'ds.pc.asked': 'مینیجر سے پوچھ لیا — {n} واپسیاں منتظر',
  'ds.pc.no_perm': 'ادا شدہ بل صرف وہی واپس کر سکتا ہے جو ادائیگیاں لیتا ہو۔',
  'ds.pc.none': 'واپسی کے لیے کوئی رسید باقی نہیں۔',
  'answer.short_owed': '{name} کے ذمے',
  'answer.short_loss': 'نقصان کے طور پر منظور',
  'answer.short_rider': 'رائیڈر',
  // 12 delivery QA ui (owner QA 2026-12-20; 12 v1.6 §8 board, drawer)
  'dl.board.ready_behind': 'کچن {n} منٹ پیچھے',
  'dl.board.paused': '{area} {t} تک بند',
  'dd.order_note': 'آرڈر نوٹ: {note}',
  'dl.board.earlier': 'پہنچا دیا، حساب باقی:',
  'dl.board.all_out': 'سب رائیڈر باہر ہیں۔ ایک کے واپس آنے تک بیگ یہیں رہیں گے۔',
  'dl.board.open_bag': '{d} کھولیں',
  'dd.keep_order': 'آرڈر رہنے دیں', // ⚠️ 12 v1.6 QA R3-26 minors; Urdu to confirm
  'dl.carried': 'پچھلے دن سے', // ⚠️ 12 v1.6 D-28 (R3-15); Urdu to confirm
  'dd.ch.no_change': 'کوئی تبدیلی نہیں: چارج پہلے ہی {x} ہے',
  // 12 delivery intake QA — 12 v1.6 §8 (owner QA 2026-12-20)
  'dl.qa.board': 'بورڈ',
  'dl.qa.total': 'کل',
  'dl.qa.area_none': 'کوئی علاقہ نہیں ملا',
  'dl.qa.paused_until': '{t} تک بند',
  'dl.qa.area_paused': '{area} میں ڈیلیوری {t} تک بند ہے۔ کوئی اور علاقہ چنیں۔',
  'dl.qa.bring_change': '{amount} کا کھلا ساتھ لائیں',
  'dl.qa.add_to': '{d} میں شامل کریں',
  'dl.qa.open_more': 'یہاں صرف 3 کھلی ڈیلیوریاں دکھتی ہیں۔ بورڈ پر سب ہیں۔',
};
