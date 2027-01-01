# 12r Rider app: every new Urdu text, for the owner's read

Spec: `docs/specs/12r_Rider_App_Spec_v0.12.md` RA-8. State 2026-12-30: everything that is new against `main`. Sections 1 and 2 are from `rider/ahead-kotlin` @ `d33e70d29`, section 6 from `rider/p1-outcomes` @ `50ad90e5f`, the rest from `lane-05/rider-app` @ `bdefd079e`.

**How to use it.** Read the Urdu column. Where a text is wrong or sounds odd, write the row's English and your words. `{name}`, `{n}`, `{order}` and the like are filled in by the app. All Urdu here is a draft; no native reader has checked it.

**Still to come, not in this list:** the settle with payments at the door and "Check later", the list of door payments, the return and the manager's card (12r-plan 3.10, 4.6), the map and Rider trips (6.6). They have no texts yet. Printed slips are English only.

## Look at these first

| # | Text | Why |
|---|---|---|
| 1 | "Lock the phone and keep it on you": اسکرین لاک کر کے فون اپنے پاس رکھیں | **Changed 2026-12-30.** It said فون بند کر کے, which can be read as "switch the phone off" |
| 2 | "Type the Hub address. The manager finds it in Hub admin, under Hub checks" | **Changed.** It named the Devices page, which shows no address |
| 3 | "Counter: Devices, Approve": کاؤنٹر: ڈیوائسیں، منظور کریں | **Changed.** No button is called "New device" |
| 4 | "A trip may arrive late. Tap to fix": ٹرپ دیر سے آ سکتا ہے۔ ٹھیک کرنے کے لیے دبائیں | **Changed.** The first half was missing |
| 5 | "Yes, I am {name}. Take over": ہاں، میں {name} ہوں۔ فون میں لوں گا | **Changed.** "Take over" was missing |
| 6 | "{name}'s rider phone" | English in the Urdu version, as every proposed device name today ("{name}'s phone", "Tablet 2"). Left so |
| 7 | Customer: گاہک on the rider's phone, کسٹمر at the counter | One word for both? |
| 8 | Delivered: پہنچا دیا, پہنچ گیا and ڈیلیور ہوا | One word for all? |
| 9 | A saved tap: اندراج | Does a rider understand it? |

## 1. The rider's phone: screens

`apps/client/src/features/rider/strings.ts`. The restaurant sees these only on a rider phone.

| English | Urdu | Where |
|---|---|---|
| Rider app | رائیڈر ایپ | General |
| Arif Chatkhara | عارف چٹخارہ | General |
| اردو | English | General |
| Back | واپس | General |
| Connect this phone | یہ فون جوڑیں | Connect, code |
| Join the staff Wi-Fi first. Then type the Hub address. The manager finds it in Hub admin, under Hub checks. | پہلے اسٹاف وائی فائی سے جڑیں۔ پھر Hub address لکھیں۔ مینیجر کو یہ ”ہب ایڈمن“ میں Hub checks کے نیچے ملے گا۔ | Connect, code |
| Hub address | ہب کا پتہ (Hub address) | Connect, code |
| Connect | جوڑیں | Connect, code |
| Waiting for approval | منظوری کا انتظار | Connect, code |
| Counter: Devices, Approve | کاؤنٹر: ڈیوائسیں، منظور کریں | Connect, code |
| Show this code at the counter | یہ کوڈ کاؤنٹر پر دکھائیں | Connect, code |
| Code | کوڈ | Connect, code |
| The manager picks “Rider phone” and your name. This screen goes on by itself. | مینیجر ”رائیڈر کا فون“ اور آپ کا نام چنے گا۔ یہ اسکرین خود آگے بڑھے گی۔ | Connect, code |
| Type another address | دوسرا پتہ لکھیں | Connect, code |
| This is not an address. It looks like 192.168.1.20 | یہ پتہ درست نہیں۔ ایسا ہوتا ہے: 192.168.1.20 | Connect, code |
| No Wi-Fi. Join the staff Wi-Fi first. | وائی فائی نہیں ہے۔ پہلے اسٹاف وائی فائی سے جڑیں۔ | Connect, code |
| Nothing answers at this address. Check the number and the Wi-Fi. | اس پتے سے جواب نہیں آیا۔ نمبر اور وائی فائی دیکھیں۔ | Connect, code |
| This is the guest Wi-Fi. Join the staff Wi-Fi. | یہ مہمانوں کا وائی فائی ہے۔ اسٹاف وائی فائی سے جڑیں۔ | Connect, code |
| This is not the restaurant’s computer. Check the number. | یہ ریسٹورنٹ کا کمپیوٹر نہیں۔ نمبر دیکھیں۔ | Connect, code |
| Use the Hub address from Hub admin. | وہی Hub address لکھیں جو ”ہب ایڈمن“ میں ہے۔ | Connect, code |
| The restaurant’s computer is starting. Try again in a minute. | ریسٹورنٹ کا کمپیوٹر چل رہا ہے۔ ایک منٹ بعد کوشش کریں۔ | Connect, code |
| This is another branch. Your phone belongs to its own. | یہ دوسری برانچ ہے۔ آپ کا فون اپنی برانچ کا ہے۔ | Connect, code |
| It was approved as another kind of screen. Ask again, as a “Rider phone”. | اسے کسی اور اسکرین کے طور پر منظور کیا گیا۔ دوبارہ کہیں: ”رائیڈر کا فون“۔ | Connect, code |
| The code is too old. Ask for a new one. | کوڈ پرانا ہو گیا۔ نیا کوڈ لیں۔ | Connect, code |
| Too many tries. Wait a few minutes. | بہت زیادہ کوششیں۔ چند منٹ رکیں۔ | Connect, code |
| It did not work. Try again. | کام نہیں ہوا۔ دوبارہ کوشش کریں۔ | Connect, code |
| Good morning | السلام علیکم | PIN, take over |
| Good afternoon | السلام علیکم | PIN, take over |
| Good evening | السلام علیکم | PIN, take over |
| Who is riding? | کون جا رہا ہے؟ | PIN, take over |
| No names yet. Join the staff Wi-Fi. | ابھی نام نہیں آئے۔ اسٹاف وائی فائی سے جڑیں۔ | PIN, take over |
| {name}, enter your PIN | {name}، اپنا PIN لکھیں | PIN, take over |
| Tap your name | اپنا نام دبائیں | PIN, take over |
| Sign in | سائن اِن | PIN, take over |
| Delete | مٹائیں | PIN, take over |
| Wrong PIN. Try again. | PIN غلط ہے۔ دوبارہ لکھیں۔ | PIN, take over |
| Too many wrong PINs. Wait a little. | بہت زیادہ غلط PIN۔ تھوڑی دیر رکیں۔ | PIN, take over |
| You can sign in only on the staff Wi-Fi. | سائن اِن صرف اسٹاف وائی فائی پر ہوتا ہے۔ | PIN, take over |
| You cannot deliver now. Ask the manager. | آپ ابھی ڈیلیوری نہیں کر سکتے۔ مینیجر سے کہیں۔ | PIN, take over |
| Take over? | فون آپ لیں گے؟ | PIN, take over |
| {name} is signed in on this phone | اس فون پر {name} سائن اِن ہے | PIN, take over |
| If you go on, {name} is signed out here. His unsent taps stay saved and go when he signs in again. | آگے بڑھیں گے تو {name} یہاں سے سائن آؤٹ ہو جائے گا۔ اس کے باقی اندراج محفوظ رہیں گے اور اس کے دوبارہ سائن اِن کرنے پر جائیں گے۔ | PIN, take over |
| Yes, I am {name}. Take over | ہاں، میں {name} ہوں۔ فون میں لوں گا | PIN, take over |
| Set up this phone | یہ فون تیار کریں | First run |
| Once, about a minute | صرف ایک بار، تقریباً ایک منٹ | First run |
| So a new trip always reaches you | تاکہ ہر نیا ٹرپ آپ تک پہنچے | First run |
| Notifications | اطلاعات | First run |
| The sound when a trip comes | ٹرپ آنے کی آواز | First run |
| Battery | بیٹری | First run |
| Let the app run in your pocket | ایپ جیب میں بھی چلتی رہے | First run |
| Exact alarms | وقت پر الارم | First run |
| Wakes the app if the phone sleeps | فون سو جائے تو ایپ کو جگاتا ہے | First run |
| Allow | اجازت دیں | First run |
| Done | ہو گیا | First run |
| You can go on without these. Then a trip may arrive late. | آپ ان کے بغیر بھی آگے جا سکتے ہیں۔ پھر ٹرپ دیر سے آ سکتا ہے۔ | First run |
| Go on | آگے | First run |
| Connected to the restaurant | ریسٹورنٹ سے رابطہ ہے | No trip |
| Not on the restaurant Wi-Fi | ریسٹورنٹ کے وائی فائی پر نہیں | No trip |
| No trip yet | ابھی کوئی ٹرپ نہیں | No trip |
| Lock the phone and keep it on you. It rings when a trip is saved here. | اسکرین لاک کر کے فون اپنے پاس رکھیں۔ ٹرپ آنے پر گھنٹی بجے گی۔ | No trip |
| Come to the restaurant Wi-Fi to get a trip. | ٹرپ لینے کے لیے ریسٹورنٹ کے وائی فائی پر آئیں۔ | No trip |
| Notifications are not set up | اطلاعات کی اجازت نہیں | No trip |
| Battery is not set up | بیٹری کی اجازت نہیں | No trip |
| Exact alarms are not set up | الارم کی اجازت نہیں | No trip |
| A trip may arrive late. Tap to fix | ٹرپ دیر سے آ سکتا ہے۔ ٹھیک کرنے کے لیے دبائیں | No trip |
| New app ready | نئی ایپ تیار ہے | No trip |
| Tap to install | لگانے کے لیے دبائیں | No trip |
| Sign out | سائن آؤٹ | No trip |
| {n} stop left | {n} اسٹاپ باقی | Stops list |
| {n} stops left | {n} اسٹاپ باقی | Stops list |
| No restaurant Wi-Fi. Your taps are saved on this phone. | ریسٹورنٹ کا وائی فائی نہیں۔ آپ کے اندراج اس فون پر محفوظ ہیں۔ | Stops list |
| Enter your PIN to send {n} tap | {n} اندراج بھیجنے کے لیے اپنا PIN لکھیں | Stops list |
| Enter your PIN to send {n} taps | {n} اندراج بھیجنے کے لیے اپنا PIN لکھیں | Stops list |
| Enter your PIN to get trips | ٹرپ لینے کے لیے اپنا PIN لکھیں | Stops list |
| Tap here on the restaurant Wi-Fi | ریسٹورنٹ کے وائی فائی پر یہاں دبائیں | Stops list |
| Paid | ادا شدہ | Stops list |
| Delivered | پہنچا دیا | Stops list |
| Delivered, cash {amount} | پہنچا دیا، نقد {amount} | Stops list |
| Delivered, paid | پہنچا دیا، ادا شدہ | Stops list |
| Delivered, had paid | پہنچا دیا، پہلے سے ادا | Stops list |
| Delivered, sent | پہنچا دیا، بھیج دیا گیا | Stops list |
| Came back | واپس آیا | Stops list |
| Came back, sent | واپس آیا، بھیج دیا گیا | Stops list |
| Cancelled | کینسل | Stops list |
| Cannot be sent. Tell the counter | بھیجا نہیں جا رہا۔ کاؤنٹر کو بتائیں | Stops list |
| {order} saved on this phone | {order} اس فون پر محفوظ | Stops list |
| Undo for {n} second | واپس لینے کے لیے {n} سیکنڈ | Stops list |
| Undo for {n} seconds | واپس لینے کے لیے {n} سیکنڈ | Stops list |
| Undo | واپس لیں | Stops list |
| Next stop | اگلا اسٹاپ | One stop |
| Be there by {time} | {time} تک پہنچیں | One stop |
| {n} item | {n} آئٹم | One stop |
| {n} items | {n} آئٹم | One stop |
| Collect | لینے ہیں | One stop |
| Give back | واپس دینے ہیں | One stop |
| Take no money | کوئی رقم نہ لیں | One stop |
| The customer’s details are no longer on this phone. Ask the counter. | گاہک کی معلومات اب اس فون پر نہیں۔ کاؤنٹر سے پوچھیں۔ | One stop |
| Call | کال کریں | One stop |
| Couldn’t deliver | نہیں پہنچا سکا | One stop |
| Delivered | پہنچا دیا | One stop |
| {order} delivered? | {order} پہنچا دیا؟ | Did you take the cash? |
| To collect | لینے ہیں | Did you take the cash? |
| Did you take the cash? | کیا آپ نے نقد لے لیا؟ | Did you take the cash? |
| He gives {gives}? Give back {back}. | گاہک {gives} دے تو {back} واپس دیں۔ | Did you take the cash? |
| Yes, I have the cash | ہاں، نقد میرے پاس ہے | Did you take the cash? |
| No, something else | نہیں، کچھ اور | Did you take the cash? |
| {order}: how did they pay? | {order}: ادائیگی کیسے ہوئی؟ | How did they pay? |
| {who}. Sent again | {who}۔ دوبارہ بھیجا گیا | How did they pay? |
| He had already paid | اس نے پہلے ہی ادا کر دیا تھا | How did they pay? |
| To the first rider | پہلے رائیڈر کو | How did they pay? |
| He pays by {mode} | گاہک {mode} سے ادا کر رہا ہے | Number and picture |
| Number in the message (TID) | میسج میں لکھا نمبر (TID) | Number and picture |
| Number on the card slip | کارڈ کی رسید کا نمبر | Number and picture |
| Picture | تصویر | Number and picture |
| No picture | تصویر نہیں | Number and picture |
| Take a picture | تصویر لیں | Number and picture |
| Choose a picture | فون سے چنیں | Number and picture |
| Take again | دوبارہ لیں | Number and picture |
| Remove | ہٹائیں | Number and picture |
| You can save without them. The counter checks the payment. | آپ ان کے بغیر بھی محفوظ کر سکتے ہیں۔ کاؤنٹر ادائیگی دیکھے گا۔ | Number and picture |
| Delivered, paid | پہنچا دیا، ادا شدہ | Number and picture |
| Cash after all | نقد ہی دیا | Number and picture |
| No camera app on this phone. | اس فون پر کیمرا نہیں ہے۔ | Error messages |
| No pictures app on this phone. | اس فون پر تصویروں کی ایپ نہیں ہے۔ | Error messages |
| The picture was not saved. Try again. | تصویر محفوظ نہیں ہوئی۔ دوبارہ کوشش کریں۔ | Error messages |
| The rules | اصول | The rules |
| Read once, {name} | {name}، ایک بار پڑھ لیں | The rules |
| Money at the door | دروازے پر پیسے | The rules |
| Cash stays cash | نقد، نقد ہی رہے گا | The rules |
| Hand in the cash that the customer gave you. | گاہک نے جو نقد دیا، وہی کاؤنٹر پر جمع کرائیں۔ | The rules |
| Never pay for a customer | گاہک کی جگہ خود ادائیگی نہ کریں | The rules |
| Do not take his cash and pay from your own JazzCash or card. | اس سے نقد لے کر اپنے جاز کیش یا کارڈ سے نہ بھریں۔ | The rules |
| Bring the bag back | بیگ واپس لائیں | The rules |
| If you could not deliver, the counter asks for the bag. | ڈیلیور نہ ہو سکے تو کاؤنٹر بیگ مانگے گا۔ | The rules |
| I understand | میں سمجھ گیا | The rules |
| Location on trips | ٹرپ پر لوکیشن | Location |
| The restaurant sees where you are on a trip | ٹرپ کے دوران ریسٹورنٹ دیکھ سکتا ہے کہ آپ کہاں ہیں | Location |
| Only during a trip | صرف ٹرپ کے دوران | Location |
| From leaving until you are back. Never outside work. | نکلنے سے واپسی تک۔ کام کے علاوہ کبھی نہیں۔ | Location |
| Who sees it | کون دیکھتا ہے | Location |
| The counter and the managers. | کاؤنٹر اور مینیجر۔ | Location |
| How long | کتنے دن | Location |
| 30 days, up to 7 more in backups. Then it is deleted. | 30 دن، بیک اپ میں 7 دن اور۔ پھر مٹا دی جاتی ہے۔ | Location |
| You can switch it off | آپ بند کر سکتے ہیں | Location |
| Trips still work. The board then says “Location off”. | ٹرپ پھر بھی چلے گا۔ بورڈ پر “لوکیشن بند” لکھا آئے گا۔ | Location |
| Location is off | لوکیشن بند ہے | Location |
| The counter cannot see you. Tap to switch it on | کاؤنٹر آپ کو نہیں دیکھ سکتا۔ آن کرنے کے لیے دبائیں | Location |
| Delivered, {mode} {amount} | پہنچا دیا، {mode} {amount} | Stops list |
| Not cash | نقد نہیں | Trip finished |
| {order}: the counter is checking the payment | {order}: کاؤنٹر ادائیگی دیکھ رہا ہے | Trip finished |
| {order}: {amount} was returned to you today by {name} | {order}: {name} نے آج آپ کو {amount} واپس کیے | List, no trip, trip finished |
| {order}: {amount} was returned to you on {date} by {name} | {order}: {name} نے {date} کو آپ کو {amount} واپس کیے | List, no trip, trip finished |
| Tell the counter. They look for it in the account. | کاؤنٹر کو بتائیں۔ وہ اسے اکاؤنٹ میں دیکھیں گے۔ | Please read |
| What happened? | کیا ہوا؟ | What happened? (came back) |
| Not found | گاہک نہیں ملا | What happened? (came back) |
| Refused at the door | دروازے پر انکار | What happened? (came back) |
| Wrong address | غلط پتہ | What happened? (came back) |
| Changed their mind | ارادہ بدل گیا | What happened? (came back) |
| Other | کچھ اور | What happened? (came back) |
| Say what happened | لکھیں کیا ہوا | What happened? (came back) |
| Bring the bag back. The counter will ask for it. | بیگ واپس لائیں۔ کاؤنٹر اسے مانگے گا۔ | What happened? (came back) |
| Save: came back | محفوظ کریں: واپس آیا | What happened? (came back) |
| All stops done | سب اسٹاپ ہو گئے | Trip finished |
| Hand in at the counter | کاؤنٹر پر جمع کرائیں | Trip finished |
| Cash to bring | اتنا نقد لائیں | Trip finished |
| From customers | گاہکوں سے | Trip finished |
| Change money | کھلے پیسے | Trip finished |
| Bring {n} bag back | {n} بیگ واپس لائیں | Trip finished |
| Bring {n} bags back | {n} بیگ واپس لائیں | Trip finished |
| Please read | یہ پڑھیں | Please read |
| From the counter | کاؤنٹر کی طرف سے | Please read |
| {order}: the counter marked it {state} | {order}: کاؤنٹر نے لکھا ہے ”{state}“ | Please read |
| {order}: the counter sent it out again | {order}: کاؤنٹر نے یہ آرڈر دوبارہ بھیج دیا ہے | Please read |
| {order}: the counter must look at this | {order}: یہ کاؤنٹر کو دیکھنا ہے | Please read |
| Delivered | پہنچ گیا | Please read |
| Came back | واپس آ گیا | Please read |
| Settled | حساب ہو گیا | Please read |
| Cancelled | کینسل | Please read |
| You tapped {what} at {time}. Your tap was not used. | آپ نے {time} پر ”{what}“ دبایا تھا۔ وہ شمار نہیں ہوا۔ | Please read |
| Did the customer pay you? | کیا گاہک نے آپ کو رقم دی؟ | Please read |
| Tell the counter when you hand in the cash | نقد جمع کراتے وقت کاؤنٹر کو بتائیں | Please read |
| OK, I will tell them | ٹھیک ہے، بتا دوں گا | Please read |
| {n} tap was never sent | {n} اندراج کبھی نہیں گیا | Please read |
| {n} taps were never sent | {n} اندراج کبھی نہیں گئے | Please read |
| Show this at the counter. They mark these orders. | یہ کاؤنٹر پر دکھائیں۔ وہ یہ آرڈر لکھیں گے۔ | Please read |
| These are the taps of {name}. Show this at the counter. | یہ {name} کے اندراج ہیں۔ کاؤنٹر پر دکھائیں۔ | Please read |
| {n} tap is not sent yet | {n} اندراج ابھی نہیں گیا | Sign out |
| {n} taps are not sent yet | {n} اندراج ابھی نہیں گئے | Sign out |
| Go near the counter, on the staff Wi-Fi. They go by themselves in a few seconds. | کاؤنٹر کے پاس اسٹاف وائی فائی پر جائیں۔ یہ چند سیکنڈ میں خود چلے جائیں گے۔ | Sign out |
| Stay signed in | سائن اِن رہیں | Sign out |
| This order is already marked. | یہ آرڈر پہلے ہی لکھا جا چکا ہے۔ | Error messages |
| This order belongs to another rider. | یہ آرڈر دوسرے رائیڈر کا ہے۔ | Error messages |
| Not saved. Try again. | محفوظ نہیں ہوا۔ دوبارہ کوشش کریں۔ | Error messages |
| This phone cannot call. | یہ فون کال نہیں کر سکتا۔ | Error messages |

## 2. The rider's phone: notifications

`Contract.kt`. A locked phone shows these.

| English | Urdu | Where |
|---|---|---|
| Trip saved: {n} stops | ٹرپ محفوظ ہو گیا: {n} اسٹاپ | A new trip came |
| Enter your PIN to get trips | ٹرپ لینے کے لیے اپنا PIN لکھیں | PIN needed, no taps waiting |
| Enter your PIN to send {n} taps | {n} اندراج بھیجنے کے لیے اپنا PIN لکھیں | PIN needed, taps waiting |
| Connected to the restaurant | ریسٹورنٹ سے رابطہ ہے | Always on, at the restaurant |
| Not on the restaurant Wi-Fi | ریسٹورنٹ کے وائی فائی پر نہیں | Always on, on the road |
| Location is on for this trip | اس ٹرپ کے لیے لوکیشن آن ہے | During a trip |
| Open the app to keep location on | لوکیشن آن رکھنے کے لیے ایپ کھولیں | Location stopped |
| New app ready. Open to install it | نئی ایپ تیار ہے۔ لگانے کے لیے کھولیں | An update is ready |
| Connection | رابطہ | Name of the quiet channel in Android settings |
| Trips and PIN | ٹرپ اور PIN | Name of the loud channel in Android settings |

## 3. The counter: Delivery and rider cash

The counter PC and the tablets.

| English | Urdu | Where |
|---|---|---|
| Refused an item | ایک ڈش نہیں لی | Settle a rider, R-09 |
| Which item did the customer not take? | کسٹمر نے کون سی ڈش نہیں لی؟ | Settle a rider, R-09 |
| No item can be made free here. | یہاں کوئی ڈش مفت نہیں ہو سکتی۔ | Settle a rider, R-09 |
| Nothing taken at all? Then the order is “{back}”, not this. | کچھ بھی نہیں لیا؟ تو آرڈر ”{back}“ ہے، یہ نہیں۔ | Settle a rider, R-09 |
| Refused an item? First tap Delivered. | ایک ڈش نہیں لی؟ پہلے ”ڈیلیور ہو گیا“ دبائیں۔ | Settle a rider, R-09 |
| A free dish waits for the manager. | مفت ڈش کی درخواست مینیجر کے پاس ہے۔ | Settle a rider, why not yet |
| Another counter is taking payment for this bill. | دوسرے کاؤنٹر پر اس بل کی ادائیگی لی جا رہی ہے۔ | Settle, a refusal |
| A void waits for the manager. | ووئڈ کی درخواست مینیجر کے پاس ہے۔ | Settle, a refusal |
| {name} has the cash. The earlier {mode} {amount} stays in Door payments | نقد {name} کے پاس ہے۔ پہلے والی {mode} {amount} دروازے کی ادائیگیوں میں رہے گی | Settle, after "Yes, he has the cash" |
| A dish needs its weight. | ایک ڈش کا وزن ابھی نہیں لکھا گیا۔ | Settle, a refusal |
| Tax is not set. Ask the owner. | ٹیکس سیٹ نہیں ہے۔ مالک سے کہیں۔ | Settle, a refusal |
| Say first if the bag is here. | پہلے بتائیں بیگ یہاں ہے یا نہیں۔ | Message |
| It was delivered after all | آخر میں ڈیلیور ہو گیا تھا | Delivery order |
| Was {d} delivered after all? | کیا {d} آخر میں ڈیلیور ہو گیا تھا؟ | Delivery order |
| {name} brings the cash for it, if it is not paid yet. No new trip, slip or bill. | اگر پیسے ادا نہیں ہوئے تو {name} اس کا نقد لائے گا۔ نیا ٹرپ، سلپ یا بل نہیں بنے گا۔ | Delivery order |
| Marked by {name} | {name} نے درج کیا | Settle a rider |
| Is the bag of {d} here? | کیا {d} کا بیگ یہاں ہے؟ | Settle a rider |
| Yes, the bag is here | ہاں، بیگ یہاں ہے | Settle a rider |
| No bag | بیگ نہیں ہے | Settle a rider |
| No bag. What happened to {d}? | بیگ نہیں ہے۔ {d} کا کیا ہوا؟ | Settle a rider |
| What happened to {d}? | {d} کا کیا ہوا؟ | Settle a rider |
| The bag is lost: ask a manager | بیگ گم ہو گیا: مینیجر سے پوچھیں | Settle a rider |
| The bag is lost | بیگ گم ہو گیا | Settle a rider, for a manager |
| The split of this bill is not right. Open it at the Cash desk. | اس بل کی تقسیم ٹھیک نہیں۔ کیش ڈیسک پر کھولیں۔ | Settle a rider, refused |
| {d}: already asked. The request is with a manager. | {d}: درخواست پہلے ہی مینیجر کے پاس ہے۔ | Door payments, refused |
| First match the payment of {order} in {verify}. Then the cash goes back. | پہلے ”{verify}“ میں {order} کی ادائیگی ملائیں۔ پھر نقد واپس ہو گا۔ | Door payments, refused ({verify} = تصدیق باقی) |
| The rider app goes on and asks for the PIN. | رائیڈر ایپ آگے چلے گی اور پن مانگے گی۔ | Approve a screen (hub page) |
| What happened to the bag? | بیگ کا کیا ہوا؟ | Settle a rider |
| Save: the bag is lost | محفوظ کریں: بیگ گم ہو گیا | Settle a rider |
| Only a manager can say the bag is lost. A manager signs in here and answers. | بیگ گم ہونے کا صرف مینیجر بتا سکتا ہے۔ مینیجر یہاں سائن ان کر کے جواب دے۔ | Settle a rider |
| Bag lost | بیگ گم ہو گیا | Settle a rider |
| Someone who sends deliveries out must answer this. | اس کا جواب وہی دے سکتا ہے جو ڈیلیوری بھیجتا ہے۔ | Settle a rider |
| Delivered or Came back? | ڈیلیور ہوا یا واپس آیا؟ | Settle a rider |
| {name}’s phone has not sent these yet. Ask him to open the app. | {name} کے فون نے ابھی یہ نہیں بھیجے۔ اسے ایپ کھولنے کو کہیں۔ | Settle a rider |
| Save: {n} came back | محفوظ کریں: {n} واپس آئے | Settle a rider |
| First say if the bag is here | پہلے بتائیں بیگ یہاں ہے یا نہیں | Settle a rider |
| {d} is still open | {d} ابھی کھلا ہے | Settle a rider |
| First say: delivered or came back? | پہلے بتائیں: ڈیلیور ہوا یا واپس آیا؟ | Settle a rider |
| Say why it came back | بتائیں واپس کیوں آیا | Settle a rider |
| Already paid | پہلے ہی ادا ہو چکا | Cash return, the manager's card (R-51) |
| {amount} was already given back to {customer} | {amount} پہلے ہی {customer} کو واپس دیے جا چکے ہیں | Not received (R-36) |
| {amount} not received + {back} given back | {amount} نہیں آئے + {back} واپس دیے گئے | Not received, the cashier and the restaurant (12-Q70) |
| cash price {price} + {amount} given back | نقد قیمت {price} + واپس دیے گئے {amount} | Not received (R-36) |
| {amount} more than the order | آرڈر سے {amount} زیادہ | Settle, cash return, the manager's card (R-40) |
| That is more than the cash in this drawer. | یہ اس دراز کی نقد رقم سے زیادہ ہے۔ | Cash return, the manager's yes is refused (R-40) |
| {seen} for an order of {price}. Is that right? | {price} کے آرڈر کے {seen}۔ کیا یہ درست ہے؟ | Settle, cash return (R-65) |
| Correct it | درست کریں | Settle, cash return (R-65) |
| Yes, that much came | جی، اتنے ہی آئے | Settle, cash return (R-65) |
| No answer from the hub. Nothing is lost: press Settle again when it is back. | ہب سے جواب نہیں آیا۔ کچھ ضائع نہیں ہوا: واپس آنے پر دوبارہ حساب کریں۔ | Settle (R-67) |
| This drawer is {name}'s — take cash on your own drawer, or ask for a handover | یہ دراز {name} کا ہے۔ نقد اپنے دراز پر لیں، یا حوالگی کا کہیں | Every window that takes or gives cash (R-66) |
| Open your shift to take money | رقم لینے کے لیے اپنی شفٹ کھولیں | The same (R-66) |
| This device has no open drawer shift | اس ڈیوائس پر کوئی دراز شفٹ کھلی نہیں | The same (R-66) |
| This shift is already closed | یہ شفٹ بند ہو چکی ہے | The same (R-66) |
| This payment's shift is already counted — give the money back from your shift instead | اس ادائیگی کی شفٹ گنی جا چکی ہے۔ رقم اپنی شفٹ سے واپس دیں | The same (R-66) |
| Picture not sent yet | تصویر ابھی نہیں پہنچی | Settle, To verify, the manager's card (R-58) |

## 4. Approve and list a rider phone

The counter, and the hub's own pages.

| English | Urdu | Where |
|---|---|---|
| Rider phone | رائیڈر کا فون | Devices list (staff client) |
| Rider phones | رائیڈرز کے فون | Devices list (staff client) |
| Rider phone | رائیڈر کا فون | Devices list (staff client) |
| No one here has the Rider role yet. Give it to someone in the owner app. | ابھی کسی کے پاس رائیڈر کا کردار نہیں۔ مالک کی ایپ میں کسی کو دیں۔ | Devices list (staff client) |
| {name}'s rider phone | {name}'s rider phone | Devices list (staff client) |
| Someone on the list is not a rider. Pick riders only. | فہرست میں کوئی شخص رائیڈر نہیں۔ صرف رائیڈر چنیں۔ | Devices, message |
| Rider phone | رائیڈر کا فون | Approve a screen (hub page) |
| No one here has the Rider role yet. Give it to someone in the owner app. | ابھی کسی کے پاس رائیڈر کا کردار نہیں۔ مالک کی ایپ میں کسی کو دیں۔ | Approve a screen (hub page) |
| Rider phones | رائیڈرز کے فون | Screens and phones (hub page) |
| Rider phone | رائیڈر کا فون | Screens and phones (hub page) |
| {name}'s rider phone | {name}'s rider phone | Approve a screen (hub page) |
| Someone on the list is not a rider. Pick riders only. | فہرست میں کوئی شخص رائیڈر نہیں۔ صرف رائیڈر چنیں۔ | Message (hub page) |
| {orders} are out with {name}. Settle first. | {orders} ابھی {name} کے پاس ہیں۔ پہلے حساب کریں۔ | Remove a rider phone (hub page) |
| {orders} is out with {name}. Settle first. | {orders} ابھی {name} کے پاس ہے۔ پہلے حساب کریں۔ | Remove a rider phone (hub page), one order |

## 5. The owner app: Delivery settings

Owner app, Delivery, Settings.

| English | Urdu | Where |
|---|---|---|
| Card at the door | دروازے پر کارڈ | Settings |
| The rider can take a card payment at the door, and the card price prints on the rider slip and the delivery bill. | رائیڈر دروازے پر کارڈ سے پیمنٹ لے سکتا ہے، اور کارڈ کی قیمت رائیڈر سلپ اور ڈیلیوری بل پر چھپتی ہے۔ | Settings |
| Restaurant on the map | نقشے پر ریسٹورنٹ | Settings |
| Two numbers, like 31.36984, 74.18512. In Google Maps, press and hold on the restaurant, then copy the numbers it shows. | دو نمبر، جیسے 31.36984, 74.18512۔ گوگل میپس میں ریسٹورنٹ پر انگلی دبا کر رکھیں، پھر جو نمبر آئیں وہ کاپی کریں۔ | Settings |
| Where riders are | رائیڈر کہاں ہیں | Settings |
| While a rider is on a trip, the Delivery screen shows where he is, and a manager can see his road for 30 days. The rider is told. | رائیڈر ٹرپ پر ہو تو ڈیلیوری اسکرین دکھاتی ہے کہ وہ کہاں ہے، اور مینیجر 30 دن تک اس کا راستہ دیکھ سکتا ہے۔ رائیڈر کو یہ بتایا جاتا ہے۔ | Settings |
| Riders online | رائیڈر آن لائن | Settings |
| On the road, the rider app reaches the restaurant over the phone’s own internet, not only on the staff Wi-Fi. | راستے میں رائیڈر ایپ فون کے اپنے انٹرنیٹ سے بھی ریسٹورنٹ سے جڑتی ہے، صرف اسٹاف وائی فائی سے نہیں۔ | Settings |
| Set the restaurant on the map first: riders cannot be shown without it. | پہلے نقشے پر ریسٹورنٹ کی جگہ لکھیں: اس کے بغیر رائیڈر نہیں دکھائے جا سکتے۔ | Settings, message |

## 6. The manager's request

A cashier asks for cash back for a payment at the door.

| English | Urdu | Where |
|---|---|---|
| Give back a door payment | دروازے کی ادائیگی واپس کریں | Name of the request |
| Give cash back for a door payment · {identifier} | دروازے کی ادائیگی کا نقد واپس کریں · {identifier} | Card in the inbox |
| Door payment return · {requester} | دروازے کی ادائیگی کی واپسی · {requester} | Lock screen of the staff tablet |

## 7. Archive a customer

Manager tools, Customers.

| English | Urdu | Where |
|---|---|---|
| This customer has a delivery or a payment at the door that is not finished. Finish it first. | اس کسٹمر کی کوئی ڈیلیوری یا دروازے پر ہوئی ادائیگی ابھی مکمل نہیں۔ پہلے اسے مکمل کریں۔ | Message |
| This customer is blacklisted. Take him off the blacklist first. | یہ کسٹمر بلیک لسٹ پر ہے۔ پہلے اسے بلیک لسٹ سے ہٹائیں۔ | Message |
| Customers | کسٹمرز | Customers |
| Manager tools | مینیجر ٹولز | Customers |
| Name, or at least 4 digits of the number | نام، یا نمبر کے کم از کم 4 ہندسے | Customers |
| Search | تلاش کریں | Customers |
| Type at least 2 letters of the name, or 4 digits of the number. | نام کے کم از کم 2 حروف یا نمبر کے 4 ہندسے لکھیں۔ | Customers |
| No customer found. | کوئی کسٹمر نہیں ملا۔ | Customers |
| No name | نام نہیں | Customers |
| 1 order | 1 آرڈر | Customers |
| {n} orders | {n} آرڈر | Customers |
| Show more | مزید دکھائیں | Customers |
| Blacklisted | بلیک لسٹ | Customers |
| Archive… | آرکائیو کریں… | Customers |
| Archive for good | ہمیشہ کے لیے آرکائیو کریں | Archive, question |
| The customer is archived. | کسٹمر آرکائیو ہو گیا۔ | Customers |
| Archive {name}? | {name} کو آرکائیو کریں؟ | Archive, question |
| Erased: | مٹ جائے گا: | Archive, question |
| the name, numbers, birthday and saved addresses, every note about this customer, the address on each delivery, and the numbers and pictures of payments at the door. | نام، نمبر، سالگرہ اور محفوظ پتے، اس کسٹمر کے بارے میں ہر نوٹ، ہر ڈیلیوری کا پتہ، اور دروازے پر ہوئی ادائیگیوں کے نمبر اور تصویریں۔ | Archive, question |
| Stays: | باقی رہے گا: | Archive, question |
| the name and number on old orders and in the hub’s log, and for up to 30 days the way the riders took. | پرانے آرڈرز اور ہب کے ریکارڈ میں نام اور نمبر، اور 30 دن تک رائیڈرز کا راستہ۔ | Archive, question |
| This cannot be undone. | یہ واپس نہیں ہو سکتا۔ | Archive, question |
| Why? | کیوں؟ | Archive, question |
| The customer asked | کسٹمر نے کہا | Archive, question |
| Saved twice | دو بار محفوظ ہے | Archive, question |
| Other | کوئی اور وجہ | Archive, question |
| Take off the blacklist | بلیک لسٹ سے نکالیں | Customers (R-59) |
| Take {name} off the blacklist? | {name} کو بلیک لسٹ سے نکالیں؟ | Customers, question (R-59) |
| {name} is off the blacklist. | {name} کو بلیک لسٹ سے نکال دیا گیا۔ | Customers (R-59) |

## 8. The audit log

The list of what was done, for managers.

| English | Urdu | Where |
|---|---|---|
| Here | یہاں ہے | Bag answer |
| Not here | یہاں نہیں | Bag answer |
| Came-back bag checked | واپس آیا ہوا بیگ چیک ہوا | Line in the log |
| Came back corrected to delivered | واپسی درست کی: ڈیلیور ہو چکا تھا | Line in the log |
| tapped {t} | ٹیپ کیا {t} | Beside the time, when he tapped a minute or more before it arrived |
| Payment at the door recorded | دروازے کی ادائیگی درج ہوئی | Line in the log |
| Payment at the door returned | دروازے کی ادائیگی واپس کی | Line in the log |
| Payment at the door closed with a note | دروازے کی ادائیگی نوٹ کے ساتھ بند کی | Line in the log |
| Payment at the door charged to the rider | دروازے کی ادائیگی رائیڈر پر ڈالی | Line in the log |
| Rider's charge taken off | رائیڈر سے رقم ہٹائی | Line in the log |
| A cash return you asked for is no longer open. Look in Door payments | نقد واپسی کی آپ کی ایک درخواست اب کھلی نہیں۔ دروازے کی ادائیگیاں دیکھیں | On any screen, for a request answered on an earlier day |
| A request for this order waits for a manager. | اس آرڈر کی ایک درخواست مینیجر کے پاس ہے۔ | "It was delivered after all" while a request is open (the lead's words, R-53) |
