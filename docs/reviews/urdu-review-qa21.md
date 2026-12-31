# QA21 Urdu strings for a native-speaker check

Every Urdu string added or changed in QA21: the four lanes (PR #697, `pr/qa21`, on `module-02b-tk`) and the QA21 follow-up
(`lane-05/qa21-followup`). They are drafts: please check each against its English and mark any line to change.
The client shows English for a key with no Urdu; `{name}` placeholders stay as they are (filled in at run time).

Generated from `apps/client/src/i18n/ur.ts` and `apps/client/src/features/desk/strings.gen.ts` (a key whose Urdu is
new or different from `origin/module-02b-tk`). Total: 238 strings.

## QA21 follow-up (this branch) — 5

| Key | English | Urdu | File |
|---|---|---|---|
| `alerts.today_business` | Business day · {date} | کاروباری دن · {date} | i18n/ur.ts |
| `audit.range.business` | This business day | یہ کاروباری دن | i18n/ur.ts |
| `audit.range.prev_business` | Previous business day | پچھلا کاروباری دن | i18n/ur.ts |
| `remove.sub` | Free, no approval, only before the kitchen starts and before its ticket prints. After that it is a void. | بغیر خرچ اور منظوری کے، صرف کچن شروع ہونے اور اس کی پرچی چھپنے سے پہلے۔ اس کے بعد یہ ووئڈ ہے۔ | i18n/ur.ts |
| `today.closed` | Closed · {d} · {n} · nothing can change | بند · {d} · {n} · اب کچھ نہیں بدلے گا | desk/strings.gen.ts |

## QA21 lanes (PR #697) — 233

| Key | English | Urdu | File |
|---|---|---|---|
| `alert.served_card.title` | Food handed to you · {identifier} | کھانا آپ کے حوالے · {identifier} | i18n/ur.ts |
| `answer.confirm_on_phone` | Confirm on your phone | اپنے فون پر تصدیق کریں | i18n/ur.ts |
| `answer.not_saved` | Not saved · try again | محفوظ نہیں ہوا · دوبارہ کوشش کریں | i18n/ur.ts |
| `audit.f.business` | Business day · {date} | کاروباری دن · {date} | i18n/ur.ts |
| `audit.f.business_in` | the business day of {date} | {date} کے کاروباری دن | i18n/ur.ts |
| `bill.ask` | Ask | مانگیں | i18n/ur.ts |
| `bill.confirm` | Ask for the bill for {table}? | {table} کا بل مانگیں؟ | i18n/ur.ts |
| `billing.desk.not_printed_chip` | Not printed | پرنٹ نہیں ہوا | i18n/ur.ts |
| `billing.desk.ret_all` | Whole bill · every receipt: {refs} | پورا بل · ہر رسید: {refs} | i18n/ur.ts |
| `billing.desk.ret_err_title` | Return not asked | واپسی نہیں مانگی گئی | i18n/ur.ts |
| `billing.desk.ret_share` | Part of this was paid on {refs} · return it there too to give it all back | اس کا کچھ حصہ {refs} پر ادا ہوا · سب واپس دینے کے لیے وہاں سے بھی واپس کریں | i18n/ur.ts |
| `billing.desk.share_left` | {item} · the share on {ref} is still paid | {item} · {ref} پر حصہ ابھی ادا شدہ ہے | i18n/ur.ts |
| `billing.desk.share_return` | Return it from {ref} | {ref} سے واپس کریں | i18n/ur.ts |
| `boost.confirm` | Ask the kitchen to hurry order {id}? | کچن سے آرڈر {id} جلدی کروائیں؟ | i18n/ur.ts |
| `busy.open_here` | Open here | یہاں کھولیں | i18n/ur.ts |
| `busy.own_other_screen` | You're ordering on {table} on another screen | آپ دوسری سکرین پر {table} کا آرڈر لے رہے ہیں | i18n/ur.ts |
| `busy.see_table` | See the table | میز دیکھیں | i18n/ur.ts |
| `busy.still_can` | You can still ask for the bill, call a waiter or clean. | آپ پھر بھی بل مانگ سکتے ہیں، ویٹر بلا سکتے ہیں یا صفائی کر سکتے ہیں۔ | i18n/ur.ts |
| `call.nobody` | Nobody else is working — you can call again in 5 min | کوئی اور کام پر نہیں — 5 منٹ بعد دوبارہ بلا سکتے ہیں | i18n/ur.ts |
| `call.nobody_sub` | Go yourself or ask a manager | خود جائیں یا مینیجر سے کہیں | i18n/ur.ts |
| `call.sub` | One tap sends. Its waiters get it; your screen stays quiet. | ایک ٹیپ سے جاتا ہے۔ اس کے ویٹروں کو ملتا ہے؛ آپ کی سکرین خاموش رہتی ہے۔ | i18n/ur.ts |
| `call.title` | Call a waiter to {table} | {table} پر ویٹر بلائیں | i18n/ur.ts |
| `comp.ask` | Ask for approval | منظوری مانگیں | i18n/ur.ts |
| `comp.do` | Comp | مفت | i18n/ur.ts |
| `comp.needs_manager` | Needs a manager's approval · online only | مینیجر کی منظوری چاہیے · صرف آن لائن | i18n/ur.ts |
| `comp.note` | Note | نوٹ | i18n/ur.ts |
| `comp.other` | Other | دیگر | i18n/ur.ts |
| `comp.pick_reason` | Pick a reason | وجہ چنیں | i18n/ur.ts |
| `comp.title` | Give {item} free? | {item} مفت دیں؟ | i18n/ur.ts |
| `comp.units` | Units | تعداد | i18n/ur.ts |
| `comp.waiting` | Waiting for approval — {amount} comp | منظوری کا انتظار — {amount} مفت | i18n/ur.ts |
| `comp.withdraw` | Withdraw | واپس لیں | i18n/ur.ts |
| `compit.badge` | Sent again · asks to comp | دوبارہ بھیجا · مفت کا پوچھے گا | i18n/ur.ts |
| `compit.body` | Sent again for a dish the guest already had. It’s on the bill unless you comp it. | ایسی ڈش کے لیے دوبارہ بھیجا جو مہمان کو پہلے مل چکی تھی۔ مفت نہ کریں تو بل پر رہے گا۔ | i18n/ur.ts |
| `compit.cart_info` | {item} is in a new round for {table}. After Send you’ll be asked to comp it. | {item} {table} کے نئے راؤنڈ میں ہے۔ بھیجنے کے بعد اسے مفت کرنے کا پوچھا جائے گا۔ | i18n/ur.ts |
| `compit.kept` | Kept on the bill | بل پر رکھا | i18n/ur.ts |
| `compit.kept_sub` | You can still comp it from the line. | آپ لائن سے اب بھی اسے مفت کر سکتے ہیں۔ | i18n/ur.ts |
| `compit.no` | No, keep on the bill | نہیں، بل پر رکھیں | i18n/ur.ts |
| `compit.title` | Comp the new {item}? | نیا {item} مفت کریں؟ | i18n/ur.ts |
| `compit.yes` | Yes, comp it | ہاں، مفت کریں | i18n/ur.ts |
| `compit.yes_hint` | Yes opens Comp with the item and units filled in. You pick the reason. | ہاں سے مفت کا خانہ آئٹم اور تعداد کے ساتھ کھلتا ہے۔ وجہ آپ چنیں۔ | i18n/ur.ts |
| `dn.prom.together_k` | Next food at | اگلا کھانا | i18n/ur.ts |
| `dn.prom.with_you_s` | The Pass handed them to you. Serve them now. | پاس نے آپ کو دے دیا۔ ابھی پیش کریں۔ | i18n/ur.ts |
| `dn.seat.pick_first` | Pick how many guests first | پہلے مہمانوں کی تعداد چنیں | i18n/ur.ts |
| `dn.st.with_you` | With you | آپ کے پاس | i18n/ur.ts |
| `dn.t.round_cooking` | 1 round cooking | 1 راؤنڈ پک رہا ہے | i18n/ur.ts |
| `dn.t.rounds_cooking` | {n} rounds cooking | {n} راؤنڈ پک رہے ہیں | i18n/ur.ts |
| `dn.t.serve_now` | serve now | ابھی پیش کریں | i18n/ur.ts |
| `forcemove.notice_receiver` | A manager gave you {table} | مینیجر نے {table} آپ کو دے دی | i18n/ur.ts |
| `handover.lead_told` | Your lead was told | آپ کے لیڈ کو بتا دیا گیا | i18n/ur.ts |
| `handover.result.accepted` | {name} accepted {table} | {name} نے {table} لے لی | i18n/ur.ts |
| `handover.result.closed` | Handover of {table} closed: the table changed | {table} دینے کی درخواست بند: میز بدل گئی | i18n/ur.ts |
| `handover.result.declined` | {name} declined {table} | {name} نے {table} لینے سے انکار کیا | i18n/ur.ts |
| `handover.result.to_someone_else` | Hand over to someone else | کسی اور کے حوالے کریں | i18n/ur.ts |
| `handover.waiting` | Waiting for {name} | {name} کا انتظار | i18n/ur.ts |
| `handover.waiting_answer` | Waiting for an answer | جواب کا انتظار | i18n/ur.ts |
| `handover.withdraw` | Withdraw | واپس لیں | i18n/ur.ts |
| `late.send_ready` | Send what's ready | جو تیار ہے بھیجیں | i18n/ur.ts |
| `late.title` | {table} — about {n} min late | {table} — تقریباً ⁨{n}⁩ منٹ دیر | i18n/ur.ts |
| `late.wait` | Wait | رکیں | i18n/ur.ts |
| `menu.here_kitchen` | 0 here · kitchen | یہاں 0 · کچن | i18n/ur.ts |
| `move.tag_owner` | {name}'s | {name} کی | i18n/ur.ts |
| `offline.bar` | Reconnecting… showing the last known tables | دوبارہ جڑ رہا ہے… آخری معلوم میزیں دکھا رہا ہے | i18n/ur.ts |
| `offline.bar_hint` | Ask for bill, Clean and Mark served still work | بل مانگنا، صفائی اور پیش کرنا اب بھی چلتے ہیں | i18n/ur.ts |
| `offline.bar_queue` | Reconnecting… {n} waiting to send | دوبارہ جڑ رہا ہے… ⁨{n}⁩ بھیجنا باقی | i18n/ur.ts |
| `pair.again` | This screen must be paired again | اس سکرین کو دوبارہ جوڑنا ہوگا | i18n/ur.ts |
| `pair.again_sub` | Ask a manager. Unsent orders stay on this screen. | مینیجر سے کہیں۔ نہ بھیجے گئے آرڈر اسی سکرین پر رہیں گے۔ | i18n/ur.ts |
| `pair.show_code` | Show pairing code | جوڑنے کا کوڈ دکھائیں | i18n/ur.ts |
| `release.body` | Anything he hasn't sent stays on his screen. | جو انہوں نے نہیں بھیجا وہ ان کی سکرین پر رہے گا۔ | i18n/ur.ts |
| `release.reason` | Reason | وجہ | i18n/ur.ts |
| `release.title` | Release {name}'s lock on {table}? | {table} پر {name} کا لاک چھوڑیں؟ | i18n/ur.ts |
| `remove.of` | Remove {n} of {m} · not cooking yet | ⁨{m}⁩ میں سے ⁨{n}⁩ ہٹائیں · ابھی پک نہیں رہا | i18n/ur.ts |
| `remove.sub` | Free, no approval, only before the kitchen starts and before its ticket prints. After that it is a void. | صرف کچن شروع ہونے سے پہلے۔ مفت، منظوری نہیں۔ | i18n/ur.ts |
| `remove.title` | Remove items | آئٹم ہٹائیں | i18n/ur.ts |
| `remove.use_void` | Already cooking — use Void | پک رہا ہے — ووئڈ کریں | i18n/ur.ts |
| `return.closed` | This order is closed | یہ آرڈر بند ہے | i18n/ur.ts |
| `return.fix` | Fix | ٹھیک کریں | i18n/ur.ts |
| `return.fix_sub` | Same plate · reheat, add salt | وہی پلیٹ · گرم کریں، نمک ڈالیں | i18n/ur.ts |
| `return.new_item` | Send it as a new item | نئے آئٹم کے طور پر بھیجیں | i18n/ur.ts |
| `return.remake` | Remake | دوبارہ بنائیں | i18n/ur.ts |
| `return.remake_sub` | New plate · full cook time | نئی پلیٹ · پورا پکنے کا وقت | i18n/ur.ts |
| `return.sub` | No reason, no charge. A remade dish stays on the bill unless comped. | کوئی وجہ نہیں، کوئی چارج نہیں۔ دوبارہ بنی ڈش بل پر رہتی ہے جب تک مفت نہ کی جائے۔ | i18n/ur.ts |
| `return.title` | Send back {item}? | {item} واپس بھیجیں؟ | i18n/ur.ts |
| `send.ready_now` | Ready now | ابھی تیار | i18n/ur.ts |
| `served.mark_n` | Mark {n} served | ⁨{n}⁩ پیش کر دیں | i18n/ur.ts |
| `served.sub` | Ready lines are ticked. Lines the kitchen hasn't got yet can't be served. | تیار لائنوں پر نشان لگا ہے۔ جو لائنیں ابھی کچن کو نہیں ملیں وہ پیش نہیں ہو سکتیں۔ | i18n/ur.ts |
| `served.title` | Mark served | پیش کر دیں | i18n/ur.ts |
| `sheet.act.force_move` | Force move | زبردستی منتقل کریں | i18n/ur.ts |
| `sheet.act.join` | Join a table | میز جوڑیں | i18n/ur.ts |
| `sheet.act.move` | Move party | پارٹی منتقل کریں | i18n/ur.ts |
| `sheet.act.release_mine` | Release my lock | اپنا لاک چھوڑیں | i18n/ur.ts |
| `sheet.act.release_other` | Release {name}'s lock | {name} کا لاک چھوڑیں | i18n/ur.ts |
| `sheet.act.split` | Split the party | پارٹی الگ کریں | i18n/ur.ts |
| `sheet.offline` | Hub offline. Ask for bill and Clean will be sent when it's back. | ہب آف لائن ہے۔ بل مانگنا اور صفائی ہب واپس آنے پر بھیجے جائیں گے۔ | i18n/ur.ts |
| `sheet.read_only_holder` | {name} has this table. Only {name} or a manager can take orders or hand it over. | یہ میز {name} کے پاس ہے۔ صرف {name} یا مینیجر آرڈر لے سکتا ہے یا اسے کسی کے حوالے کر سکتا ہے۔ | i18n/ur.ts |
| `sheet.take_over_from` | Take over from {name} | {name} سے لے لیں | i18n/ur.ts |
| `sheet.their_table` | {name}'s table | {name} کی میز | i18n/ur.ts |
| `sheet.waiter_note` | You can mark food served and clean tables. | آپ کھانا پیش کر سکتے ہیں اور میزیں صاف کر سکتے ہیں۔ | i18n/ur.ts |
| `split.just_free` | No orders — just free {table} | کوئی آرڈر نہیں — بس {table} خالی کریں | i18n/ur.ts |
| `split.step_orders` | Tick the orders that go to {table} | جو آرڈر {table} پر جائیں ان پر نشان لگائیں | i18n/ur.ts |
| `split.step_target` | Target | کہاں | i18n/ur.ts |
| `split.sub` | Orders move whole. Splitting a bill is at the cashier. | آرڈر پورے منتقل ہوتے ہیں۔ بل کیشیئر پر الگ ہوتا ہے۔ | i18n/ur.ts |
| `split.summary` | {n} order goes to {to}. {m} stay on {from}. | ⁨{n}⁩ آرڈر {to} پر جائیں گے۔ ⁨{m}⁩ {from} پر رہیں گے۔ | i18n/ur.ts |
| `split.title` | Split {table} | {table} الگ کریں | i18n/ur.ts |
| `staff.grant.requires_approval` | Needs approval | منظوری چاہیے | i18n/ur.ts |
| `stage.badge.comped` | Comped ×{n} | مفت ×{n} | i18n/ur.ts |
| `stage.badge.replacement` | Replacement | متبادل | i18n/ur.ts |
| `stage.counter_served` | From the counter · Served | کاؤنٹر سے · پیش | i18n/ur.ts |
| `stage.no_kitchen` | No kitchen — serve when ready | کچن نہیں — تیار ہو تو پیش کریں | i18n/ur.ts |
| `stage.not_tracked` | Not tracked | ٹریک نہیں ہوتا | i18n/ur.ts |
| `stage.served` | Served · {time} | پیش · {time} | i18n/ur.ts |
| `stage.served_closed` | Served · closed | پیش · بند | i18n/ur.ts |
| `tables.archived_group` | Archived tables | آرکائیو میزیں | i18n/ur.ts |
| `tables.empty` | No tables yet | ابھی کوئی میز نہیں | i18n/ur.ts |
| `tables.empty_floor` | No tables on this floor | اس فلور پر کوئی میز نہیں | i18n/ur.ts |
| `tables.empty_sub` | Ask the owner to add floors and tables. | مالک سے فلور اور میزیں شامل کروائیں۔ | i18n/ur.ts |
| `tables.err.not_assigned` | This table is not assigned to you | یہ میز آپ کو نہیں دی گئی | i18n/ur.ts |
| `tables.err.not_holder` | Only the person who has this table can do this | یہ صرف وہی کر سکتا ہے جس کے پاس یہ میز ہے | i18n/ur.ts |
| `tables.err.other_owner` | Hand it over to {name}; they move it | {name} کے حوالے کریں؛ وہ اسے منتقل کریں گے | i18n/ur.ts |
| `tables.err.other_owner_holder` | {name} has this table. Ask {name} to do it. | یہ میز {name} کے پاس ہے۔ {name} سے کہیں۔ | i18n/ur.ts |
| `tables.err.outside_scope` | This table is outside your floors | یہ میز آپ کے فلور سے باہر ہے | i18n/ur.ts |
| `tables.err.unknown` | That did not work. Try again. | یہ نہیں ہو سکا۔ دوبارہ کوشش کریں۔ | i18n/ur.ts |
| `tables.flag.late_unknown` | Late | دیر | i18n/ur.ts |
| `tables.loading` | Loading tables… | میزیں لوڈ ہو رہی ہیں… | i18n/ur.ts |
| `tables.mark.check_printed` | Check bill printed | چیک بل پرنٹ ہو گیا | i18n/ur.ts |
| `tables.mark.reopened` | Reopened | دوبارہ کھلی | i18n/ur.ts |
| `tables.mine_empty` | You have no tables right now. | ابھی آپ کے پاس کوئی میز نہیں۔ | i18n/ur.ts |
| `tables.ny.ago` | {n} min ago | ⁨{n}⁩ منٹ پہلے | i18n/ur.ts |
| `tables.ny.by_ago` | {name} · {n} min ago | {name} · ⁨{n}⁩ منٹ پہلے | i18n/ur.ts |
| `tables.ny.call` | Call | بلایا | i18n/ur.ts |
| `tables.toast.already_asked` | Already asked | پہلے ہی مانگا جا چکا | i18n/ur.ts |
| `tables.toast.already_called` | Already called | پہلے ہی بلایا جا چکا | i18n/ur.ts |
| `tables.toast.back_online` | Back online | دوبارہ آن لائن | i18n/ur.ts |
| `tables.toast.forced_released` | Lock released | لاک چھوڑ دیا | i18n/ur.ts |
| `tables.toast.free` | {table} is free | {table} خالی ہے | i18n/ur.ts |
| `tables.toast.moved` | Moved to {table} | {table} پر منتقل | i18n/ur.ts |
| `tables.toast.orders_moved` | {n} orders moved to {table} | ⁨{n}⁩ آرڈر {table} پر منتقل | i18n/ur.ts |
| `tables.toast.queued` | Will be sent when the hub is back | ہب واپس آنے پر بھیجا جائے گا | i18n/ur.ts |
| `tables.toast.sent_to` | Sent to {name} | {name} کو بھیج دیا | i18n/ur.ts |
| `tables.toast.waiter_called` | Waiter called | ویٹر کو بلا لیا | i18n/ur.ts |
| `tv.updated` | Updated {time} | {time} پر تازہ | i18n/ur.ts |
| `ver.from` | from {day} | {day} سے | desk/strings.gen.ts |
| `void.amount.direct` | Leaves the bill and the kitchen at once. | فوراً بل اور کچن سے ہٹ جاتا ہے۔ | i18n/ur.ts |
| `void.amount.not_weighed` | Not weighed yet, so nothing is on the bill for it. | ابھی وزن نہیں ہوا، اس لیے بل پر اس کا کچھ نہیں۔ | i18n/ur.ts |
| `void.amount.still_answers` | A manager still answers. | مینیجر پھر بھی جواب دے گا۔ | i18n/ur.ts |
| `void.block.day_closed` | Business day closed | کاروباری دن بند | i18n/ur.ts |
| `void.block.move_not_granted` | You can't move to stock | آپ اسٹاک میں نہیں ڈال سکتے | i18n/ur.ts |
| `void.block.not_movable_stage` | Not cooking or cooked | نہ پک رہا ہے نہ پکا ہے | i18n/ur.ts |
| `void.block.stock_not_tracked` | Stock not tracked for this item | اس آئٹم کا اسٹاک ٹریک نہیں ہوتا | i18n/ur.ts |
| `void.can_void` | You can void this · comes off the bill now | آپ یہ ووئڈ کر سکتے ہیں · ابھی بل سے ہٹ جائے گا | i18n/ur.ts |
| `void.cancel_order` | Cancel order | آرڈر منسوخ کریں | i18n/ur.ts |
| `void.comp_waiting` | Comp waiting | مفت کا انتظار | i18n/ur.ts |
| `void.deal_portions` | Deal portions | ڈیل کے حصے | i18n/ur.ts |
| `void.disposition.moved_partly` | Cooked parts to stock, the rest released | پکے ہوئے حصے اسٹاک میں، باقی چھوڑ دیے | i18n/ur.ts |
| `void.disposition.moved_partly.hint` | Cooking or cooked parts go to ready stock; parts not started are let go | پکتے یا پکے حصے ریڈی اسٹاک میں جاتے ہیں؛ جو شروع نہیں ہوئے وہ چھوڑ دیے جاتے ہیں | i18n/ur.ts |
| `void.disposition.other.placeholder` | What happens to it? (required) | اس کا کیا ہوگا؟ (ضروری) | i18n/ur.ts |
| `void.do` | Void | ووئڈ | i18n/ur.ts |
| `void.err.not_allowed.again` | Choose where it goes again. | دوبارہ چنیں کہ کہاں جائے گا۔ | i18n/ur.ts |
| `void.err.offline.hint` | Voids need the hub; nothing was sent. | ووئڈ کے لیے ہب چاہیے؛ کچھ نہیں بھیجا گیا۔ | i18n/ur.ts |
| `void.loading` | Reading what this void does… | دیکھ رہا ہے کہ یہ ووئڈ کیا کرے گا… | i18n/ur.ts |
| `void.note.count` | {n}/200 | {n}/200 | i18n/ur.ts |
| `void.note.label` | Why? | کیوں؟ | i18n/ur.ts |
| `void.note.placeholder` | Write why | وجہ لکھیں | i18n/ur.ts |
| `void.note.required` | Write why — needed for Other | وجہ لکھیں — دیگر کے لیے ضروری | i18n/ur.ts |
| `void.out.other` | Other | دیگر | i18n/ur.ts |
| `void.out.parts_below` | Parts below | حصے نیچے | i18n/ur.ts |
| `void.out.staff_meal` | Staff meal | اسٹاف کا کھانا | i18n/ur.ts |
| `void.pending.blocked` | Can't be approved as stock any more — withdraw and ask again | اب اسٹاک کے طور پر منظور نہیں ہو سکتا — واپس لیں اور دوبارہ مانگیں | i18n/ur.ts |
| `void.pending.blocked_why` | It was served while the void waited. | ووئڈ کے انتظار میں یہ پیش ہو گیا۔ | i18n/ur.ts |
| `void.pending.other` | Asked by {name} · {time} · waiting for a manager | {name} نے مانگا · {time} · مینیجر کا انتظار | i18n/ur.ts |
| `void.pending.other_noname` | Asked at {time} · waiting for a manager | {time} پر مانگا · مینیجر کا انتظار | i18n/ur.ts |
| `void.reason.walk_out` | Walked out without paying | پیسے دیے بغیر چلے گئے | i18n/ur.ts |
| `void.stage.cooked` | Cooked | پک چکا | i18n/ur.ts |
| `void.toast.asked` | Void asked — waiting for approval | ووئڈ مانگا — منظوری کا انتظار | i18n/ur.ts |
| `void.toast.asked.sub` | {item} ×{n} | {item} ×{n} | i18n/ur.ts |
| `void.toast.cancelled` | Order cancelled | آرڈر منسوخ | i18n/ur.ts |
| `void.toast.cancelled.sub` | {removed} removed · {voids} voids waiting for approval | {removed} ہٹائے · {voids} ووئڈ منظوری کے انتظار میں | i18n/ur.ts |
| `void.toast.cancelled.sub_direct` | {removed} removed · {voids} voided | {removed} ہٹائے · {voids} ووئڈ ہوئے | i18n/ur.ts |
| `void.toast.voided` | Voided | ووئڈ ہو گیا | i18n/ur.ts |
| `void.toast.voided.sub` | {item} ×{n} · {amount} off the bill | {item} ×{n} · {amount} بل سے کم | i18n/ur.ts |
| `void.toast.withdrawn` | Request withdrawn | درخواست واپس لے لی | i18n/ur.ts |
| `void.toast.withdrawn.sub` | {item} is back on the bill | {item} دوبارہ بل پر ہے | i18n/ur.ts |
| `void.weighed_whole` | Weighed item — the whole line is voided. | وزن والا آئٹم — پوری لائن ووئڈ ہوتی ہے۔ | i18n/ur.ts |
| `void.write_why_first` | Write why first | پہلے وجہ لکھیں | i18n/ur.ts |
| `void_all.child` | + {name} ×{n} | + {name} ×{n} | i18n/ur.ts |
| `void_all.disposition_note` | What happens to the Other lines? | دیگر لائنوں کا کیا ہوگا؟ | i18n/ur.ts |
| `void_all.dsel.label` | Where {item} goes | {item} کہاں جائے گا | i18n/ur.ts |
| `void_all.dsel.moved` | To ready stock | ریڈی اسٹاک میں | i18n/ur.ts |
| `void_all.dsel.moved_partly` | Cooked parts to stock | پکے ہوئے حصے اسٹاک میں | i18n/ur.ts |
| `void_all.each_waits` | Each voided line waits for a manager. | ہر ووئڈ لائن مینیجر کا انتظار کرتی ہے۔ | i18n/ur.ts |
| `void_all.go.ask` | ask to void {m} | ⁨{m}⁩ ووئڈ کی منظوری مانگیں | i18n/ur.ts |
| `void_all.go.ask_first` | Ask to void {m} | ⁨{m}⁩ ووئڈ کی منظوری مانگیں | i18n/ur.ts |
| `void_all.go.remove` | Remove {n} | ⁨{n}⁩ ہٹائیں | i18n/ur.ts |
| `void_all.go.void` | void {m} | ⁨{m}⁩ ووئڈ کریں | i18n/ur.ts |
| `void_all.go.void_first` | Void {m} | ⁨{m}⁩ ووئڈ کریں | i18n/ur.ts |
| `void_all.keep` | Keep order | آرڈر رکھیں | i18n/ur.ts |
| `void_all.left_below` | What is left is below. Answer or withdraw the comp, then try again. | جو بچا ہے نیچے ہے۔ مفت کا جواب دیں یا واپس لیں، پھر دوبارہ کوشش کریں۔ | i18n/ur.ts |
| `void_all.lines` | {n} line | {n} لائن | i18n/ur.ts |
| `void_all.lines_n` | {n} lines | {n} لائنیں | i18n/ur.ts |
| `void_all.nothing_cancelled` | {error} — nothing was cancelled | {error} — کچھ منسوخ نہیں ہوا | i18n/ur.ts |
| `void_all.reason_sub` | required · one for all lines | ضروری · سب لائنوں کے لیے ایک | i18n/ur.ts |
| `void_all.reloaded` | The list is reloaded. Try again when the table is free. | فہرست دوبارہ لوڈ ہو گئی۔ میز خالی ہو تو دوبارہ کوشش کریں۔ | i18n/ur.ts |
| `void_all.remove_group` | Remove | ہٹائیں | i18n/ur.ts |
| `void_all.remove_group.sub` | · not started · free, no approval | · شروع نہیں ہوا · مفت، منظوری نہیں | i18n/ur.ts |
| `void_all.removed` | {item} ×{n} removed | {item} ×{n} ہٹا دیا | i18n/ur.ts |
| `void_all.removed_now` | Removed lines go at once. | ہٹائی گئی لائنیں فوراً چلی جاتی ہیں۔ | i18n/ur.ts |
| `void_all.retry` | Try again · void {m} | دوبارہ کوشش · ⁨{m}⁩ ووئڈ کریں | i18n/ur.ts |
| `void_all.sub` | {rounds} · removes what the kitchen hasn't started, voids the rest | {rounds} · جو کچن نے شروع نہیں کیا وہ ہٹاتا ہے، باقی ووئڈ کرتا ہے | i18n/ur.ts |
| `void_all.sub_one` | Removes what the kitchen hasn't started, voids the rest | جو کچن نے شروع نہیں کیا وہ ہٹاتا ہے، باقی ووئڈ کرتا ہے | i18n/ur.ts |
| `void_all.title` | Cancel the order? | آرڈر منسوخ کریں؟ | i18n/ur.ts |
| `void_all.void_group` | Void | ووئڈ | i18n/ur.ts |
| `void_all.void_group.sub` | · kitchen started · a manager answers each line | · کچن شروع کر چکا · ہر لائن کا جواب مینیجر دے گا | i18n/ur.ts |
| `void_all.void_group.sub_direct` | · kitchen started · off the bill at once | · کچن شروع کر چکا · فوراً بل سے ہٹ جائے گا | i18n/ur.ts |
| `void_all.voids_not_sent` | The voids were not sent: {error} | ووئڈ نہیں بھیجے گئے: {error} | i18n/ur.ts |
| `void_all.waste_all` | Waste all | سب ضائع | i18n/ur.ts |
| `void_all.with_child` | · with {child} | · {child} کے ساتھ | i18n/ur.ts |
| `void_table.menu` | Cancel table | میز منسوخ کریں | i18n/ur.ts |
| `void_table.round` | Round {n} | راؤنڈ {n} | i18n/ur.ts |
| `void_table.round_done` | Round {n} cancelled | راؤنڈ ⁨{n}⁩ منسوخ | i18n/ur.ts |
| `void_table.title` | Cancel the table? | میز منسوخ کریں؟ | i18n/ur.ts |
| `void_table.toast.asked` | Voids asked | ووئڈ کی منظوری مانگی | i18n/ur.ts |
| `void_table.toast.cancelled` | Table cancelled | میز منسوخ | i18n/ur.ts |
| `void_table.toast.sub` | {removed} removed · {voided} voided · {asked} waiting for approval | {removed} ہٹائے · {voided} ووئڈ ہوئے · {asked} منظوری کے انتظار میں | i18n/ur.ts |
| `zone.count` | Count | گنیں | i18n/ur.ts |
| `zone.empty` | Empty | خالی | i18n/ur.ts |
| `zone.low` | Low | کم | i18n/ur.ts |
| `zone.refill` | Refill | بھریں | i18n/ur.ts |
| `zone.refill_title` | Add {item} to {zone} | {zone} میں {item} شامل کریں | i18n/ur.ts |
| `zone.title` | Zone stock | زون اسٹاک | i18n/ur.ts |
| `zone.too_late` | Too late to undo here. Fix the count on the zone screen. | یہاں واپس کرنے میں دیر ہو گئی۔ زون سکرین پر گنتی ٹھیک کریں۔ | i18n/ur.ts |
| `zone.undo` | Undo · {time} | واپس کریں · {time} | i18n/ur.ts |
| `zone.undo_hint` | Puts {n} back in the {zone} count | {zone} کی گنتی میں ⁨{n}⁩ واپس ڈالتا ہے | i18n/ur.ts |
| `zone.warn_at` | warn at {n} | ⁨{n}⁩ پر خبردار | i18n/ur.ts |
