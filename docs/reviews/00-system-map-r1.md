# System map r1 — restaurant POS, blank install to one short day

**Date:** Sun 6 Dec 2026 · **Run:** 01:45 → 02:49 PKT (≈64 min: Part A 31 min, Part B 30 min, owner actions ≈3 min)
**Tester:** Claude driving Chrome tabs on localhost, demo data/PINs from the sheet.

**Rough time per Part A step:** A1 hub platform 4 min · A2 owner account/branch 3 · A3 billing 4 · A4 stations/points 3 · A5 menu 9 · A6 staff/roles 5 · A7 floors 2 · A8 inventory 3 · A9 hub admin/devices/printers 13 · A10 config delivery 2.

**Times stuck: 6** — (1) /setup refused with Customer Wi-Fi blank (A1.3), (2) device Edit from hub admin dead-ends (A9.5), (3) first admin can't add printers (A9.6, worked from Manager phone), (4) default Waiter can't take orders (B3.1, fixed role in owner app + re-sign-in), (5) Counter 1 never saw "Day started" until reload (B1.2), (6) day close blocked by a Rs 97 open order with no carry option (B7.5, reopened a shift to collect it).

**Test-harness notes (not product bugs):** the Chrome side-panel tools dropped out at 02:42; B9.6–B10 ran in a new tab group, so the original 10 device tabs could not be observed after the restart. My file-upload tool can't read /home/arslan, so QR uploads were not tested.

## 1. Matrix

| ID | Area | Screen / step | Status | Evidence (one line) | Severity | Belongs to |
|---|---|---|---|---|---|---|
| A1.1 | HUB-PLATFORM | /setup page, address list | WORKS | 192.168.0.108 (Wi-Fi) preselected; 172.17.0.1 docker0; "Other address" | | system |
| A1.2 | HUB-PLATFORM | Submit with empty code | CONFUSING | "Check the highlighted field." — code box only gets a faint border | | system |
| A1.3 | HUB-PLATFORM | Provision with Customer Wi-Fi ranges blank | BROKEN | POST /setup/provision 400 VALIDATION_FAILED "invalid setup body" (guest_network_cidrs:[]); UI "Check the highlighted field." with nothing highlighted; passes only after typing a range (10.99.0.0/24) | BLOCKER | system |
| A1.4 | HUB-PLATFORM | Restart + first-admin link + PIN | WORKS | "Hub is ready" ~10 s → "Signed in as Owner. Keep this tab open. Closing it signs you out." | | system |
| A1.5 | HUB-PLATFORM | Installer alone? | CONFUSING | Would fail at A1.3 without guessing a Wi-Fi range; bootstrap page shows only "Approve a screen", hub admin home only via a back link | | system |
| A2.1 | OWNER-ACCOUNT | Owner login + wrong password | WORKS | "Email or password is wrong / Check both and try again." then lands on "Welcome, let's set up your restaurant" | | system |
| A2.2 | OWNER-ACCOUNT | Account page | MISSING | Sidebar has only "Change password" + "Sign out"; no account/business profile page | | system |
| A2.3 | OWNER-ACCOUNT | Create restaurant / add branch | MISSING | "A new branch is added by support when its hub is installed." (suspect confirmed) | | system |
| A2.4 | BRANCH | Rename Branch 1 → Main Branch | WORKS | Rename dialog: "The hub screens at the branch keep showing the old name for now."; devices/hub admin still show "Branch 1" | | system |
| A2.5 | BRANCH | Branch settings (tax, business day, kitchen timing) | WORKS | "Settings saved. Main Branch gets them within about a minute." | | system |
| A2.6 | BRANCH | Address / phone on branch | MISSING | No address/phone fields on branch settings; only in Billing → Receipt | | system |
| A2.7 | BRANCH | Branch tax switch | CONFUSING | "Charge tax at this branch" is OFF by default ("Off until you turn it on"), separate from Billing tax rates | | desk |
| A3.1 | BILLING-SETTINGS | Jurisdiction / rounding | WORKS | Options "Pakistan (no authority) / Punjab / No authority"; "Rounding To 100 minor units, nearest, on all payments" (Rs 1) | | desk |
| A3.2 | BILLING-SETTINGS | Service charge 5% on dine-in | MISSING | Only "Service charge on every bill" — no dine-in-only scope | | desk |
| A3.3 | BILLING-SETTINGS | Limits, receipt header, prefix QB, drawer 50,000 | WORKS | Preview shows "Main Branch / NTN 1234567-8 / 1 Test Road, Lahore / 042-0000000" | | desk |
| A3.4 | BILLING-SETTINGS | NTN field | MISSING | No NTN field; "Show tax registration" toggle exists, NTN typed as a header line | | desk |
| A3.5 | BILLING-SETTINGS | Payment modes + tax per mode | WORKS | Cash 16, Easypaisa/JazzCash/Bank-Raast 5, Card 5 saved; reload kept all values | | desk |
| A3.6 | BILLING-SETTINGS | Cash out of the box | CONFUSING | Cash tax rate blank: "Set the tax rate — this payment type cannot take payments until it has one." | | desk |
| A3.7 | BILLING-SETTINGS | QR image upload | NOT TESTED | Control present ("QR image / No QR image yet / Choose File"); my tool can't read /home/arslan files | | desk |
| A3.8 | BILLING-SETTINGS | Save → reload | WORKS | "Billing settings saved. Reaches the counters within a minute."; PUT …/billing 200 | | desk |
| A4.1 | STATIONS-POINTS | Add stations | WORKS | Karahi/BBQ/Tandoor/Drinks/Counter created (POST /stations 201) | | dine-in |
| A4.2 | STATIONS-POINTS | Add station with "How many at once" blank | CONFUSING | "Check the fields and try again." — no field marked | | dine-in |
| A4.3 | STATIONS-POINTS | Counter = ready items, no kitchen screen | CONFUSING | No station type for it; "Ready item (not cooked)" is per item; hub later shows "No screen — its lines show on the Pass" | | dine-in |
| A4.4 | STATIONS-POINTS | Points list | WORKS | "Pass · Position 0 · Receives: All order types" with Edit/Archive + Add point (suspect "no list of points" is false) | | dine-in |
| A4.5 | STATIONS-POINTS | Stations empty state | CONFUSING | Empty Stations page shows nothing but the Add button | MINOR | system |
| A5.1 | MENU | Welcome "Tax rates (optional) Add" | BROKEN | Click does nothing (no dialog, no console error) until a category exists, then the Tax rates tab opens by itself | MINOR | system |
| A5.2 | MENU | Tax class list | CONFUSING | Lives only as a tab inside Menu (suspect confirmed); class rate 16% vs per-payment-mode rates — unclear which wins | | desk |
| A5.3 | MENU | New item tax default | CONFUSING | Every new item/deal defaults to "No tax" even after "Sales tax" exists | | desk |
| A5.4 | MENU | Categories | WORKS | Karahi 0, BBQ 1, Bread 2, Drinks 3 | | system |
| A5.5 | MENU | Items + validation | WORKS | Missing price → "1 thing to fix before saving / Price: Enter the price in rupees, like 1,200." | | system |
| A5.6 | MENU | Sizes Half 1,450 / Full 2,700 | WORKS | Size group "Chicken Karahi · 2 sizes · one tile" | | system |
| A5.7 | MENU | Choice group Spice (required) | WORKS | List "Spice Required Pick 1 Mild, Normal, Hot · Item Seekh Kabab" | | system |
| A5.8 | MENU | Choice option price | CONFUSING | Blank price → "Type a price (0 is free), or pick an item it goes to the kitchen as." | | system |
| A5.9 | MENU | Deal Karahi Deal Rs 1,600 | WORKS | Parts Half ×1, Naan ×2, Soft drink ×1; branch "Sold here · Deal price" | | system |
| A5.10 | MENU | Deal branch save | CONFUSING | Top Save → "Discard your changes to Karahi Deal? You changed Main Branch." — branch row has its own Save | | system |
| A5.11 | MENU | Availability window | WORKS | Lassi "Only at set hours" 12:00 AM–11:59 PM, preview "00:00–23:59" | | system |
| A5.12 | MENU | Per-branch price | WORKS | Lassi list badge "Main Branch Rs 260" (later 270) | | system |
| A5.13 | MENU | Turn an item Off | MISSING | Item menu has only "Archive"; used station "Not sold here" → Roghni Naan "0 of 1 branches" | | system |
| A6.1 | STAFF-ROLES | Six people + PINs | WORKS | "Imran's PIN is saved. It works at Main Branch in about a minute." | | system |
| A6.2 | STAFF-ROLES | PIN mismatch edge | WORKS | "The two PINs are different. Type them again." | | system |
| A6.3 | STAFF-ROLES | PIN set after save | CONFUSING | No PIN in Add staff form; row shows "Not set · Not on sign-in screens until a PIN is set." | | system |
| A6.4 | STAFF-ROLES | Custom role Senior cashier | CONFUSING | New role starts all "Not allowed", no copy-from; done as Cashier + Senior cashier (discount only); "What Sana can do: 13 allowed · 6 needs approval" | | system |
| A6.5 | STAFF-ROLES | Teams / reports-to | WORKS | "Imran Manager · 2 people in their team" → Bilal, Owais | | system |
| A7.1 | FLOORS | Floors + tables | WORKS | "Main Hall 6 tables · 24 seats" T1–T6; Family Hall F1–F2 8 seats | | dine-in |
| A7.2 | FLOORS | Zones | CONFUSING | "Add zone" only inside a floor ("Window" saved); no standalone zones list (suspect confirmed) | | dine-in |
| A8.1 | INVENTORY | Stock item Chicken (g) | WORKS | Created; "Grams and millilitres are typed as kg and L on the hub" | | system |
| A8.2 | INVENTORY | Recipe Chicken Karahi Half | WORKS | Chicken 500 g → "Published. Branches get it with the next menu update." | | system |
| A8.3 | INVENTORY | Stock counting assignment | WORKS | Karahi → "Everyone with Manager"; "Stock counting at Main Branch saved." | | system |
| A9.1 | HUB-ADMIN-HOME | Home cards | WORKS | Screens and phones / Locked out "After 5 wrong PINs" / Signed in now / Kitchen screens / Printers / Fiscal | | system |
| A9.2 | DEVICES-PAIRING | /pair on a new port | CONFUSING | New device says "This screen must be paired again" before "Show pairing code" | | system |
| A9.3 | DEVICES-PAIRING | Approve 10 devices | WORKS | Code + type + screens + listed people; "Screen approved … will open in a few seconds" (~3 s) | | system |
| A9.4 | DEVICES-PAIRING | Default device names | BROKEN | First cashier screen defaulted "Counter 2"; second tablet defaulted "Tablet 1" → two devices named "Tablet 1" | MINOR | system |
| A9.5 | DEVICES-PAIRING | Edit a device from hub admin | BROKEN | "Edit" → /staff/#/devices?edit=… shows "This screen must be paired again"; menu has only "Remove" — can't rename | MAJOR | system |
| A9.6 | PRINTERS | Add printer as first admin | BROKEN | save-printer 400 VALIDATION_FAILED "device_id does not match the token" (device_id ""); UI "Check the fields and try again." | BLOCKER | system |
| A9.7 | PRINTERS | Add printers via Manager phone (workaround) | WORKS | Counter + Kitchen added; stations "Screen and paper · Kitchen"; All bills → Counter; reload kept it | | system |
| A9.8 | PRINTERS | Hub admin from a shared counter | WORKS | "This screen cannot open the hub admin pages. It is shared by everyone." (clear message) | | system |
| A9.9 | KITCHEN-SCREENS-ADMIN | One screen per station | WORKS | 4 stations "Connected", volume 70; Counter "No screen — its lines show on the Pass" | | dine-in |
| A9.10 | KITCHEN-SCREENS-ADMIN | Pass tablet status | CONFUSING | Pass card "Offline / Use a tablet as Pass tablet" although the Pass tablet was paired with the Pass screen | | dine-in |
| A9.11 | FISCAL | Fiscal page | MISSING | Only "Authority credentials … No POS IDs in the branch fiscal settings"; no sidebar/back; owner billing does list "Punjab" | | desk |
| A9.12 | STOCK-DAY | Hub stock page | WORKS | "Menu version 41", "Start today's business day", 6 items Selling On (Roghni absent) | | system |
| A9.13 | HUB-ADMIN-HOME | Sub-page navigation | CONFUSING | Printers/Kitchen/Stock sidebar has no Fiscal link; Fiscal page has no navigation | MINOR | system |
| A10.1 | CONFIG-DELIVERY | New item → device | WORKS | Green Tea saved 02:13:57, on Counter 1 Drinks by 02:14:47 (<50 s) | | system |
| A10.2 | CONFIG-DELIVERY | Price edit → Counter 1 | WORKS | Lassi branch price 260→270 at 02:14:13, Counter 1 showed "Rs 270" by 02:15:23 (~70 s) | | system |
| A10.3 | CONFIG-DELIVERY | New item → Tablet 1 | WORKS | Checked in B3: Drinks "3 items" incl. Green Tea (couldn't open a table before day start) | | dine-in |
| A10.4 | CONFIG-DELIVERY | Staff/floors → devices | WORKS | Counter 1 sign-in lists all 7 people; Manager phone shows T1–T6, F1–F2 | | system |
| B1.1 | MANAGER-PHONE | Start the day (Imran) | WORKS | Dine in "Start day" → toast "Day started" (no confirm) | | system |
| B1.2 | COUNTER | Day start reaches an open counter | BROKEN | Counter 1 kept "The day hasn't started … Your order is kept." with Send disabled for >1 min after start; only a reload fixed it | MAJOR | desk |
| B1.3 | COUNTER | Sana opens shift with Rs 5,000 | WORKS | Quick "5,000" button → "Shift open · drawer opened" | | desk |
| B1.4 | CROSS-CUTTING | Reload signs the user out | CONFUSING | Reload → "Who is signing in?"; after sign-in "Your unsent order is back · Kept on this screen since 2:20 AM" | | system |
| B2.1 | TAKEAWAY | Cash order with change | WORKS | Half Karahi + 2 Naan: "To pay Rs 1,852", gave 2,000 → "Give change Rs 148"; receipt TOKEN 1 matches | | desk |
| B2.2 | TAKEAWAY | Card order | WORKS | Cash Rs 1,379 → Card Rs 1,254 (5% tax), approval ABC123 → "Paid · Rs 1,254" | | desk |
| B2.3 | TAKEAWAY | Easypaisa order + Imran verifies | WORKS | "Paid · Rs 462"; Manager phone To verify "Token 3 Easypaisa EP1234 Rs 462" → Matched → "0 to verify" | | desk |
| B2.4 | TAKEAWAY | Wallet payment panel wording | CONFUSING | Easypaisa panel reads "Card approved? The card is taken at the counter. Last 4 digits / slip no." | | desk |
| B2.5 | TAKEAWAY | Service charge on takeaway | BROKEN | Every takeaway bill carries 5% SC: receipt TOKEN 1 "Service charge 77" (only "on every bill" can be set) | BLOCKER | desk |
| B2.6 | TAKEAWAY | Required choice + ready item | WORKS | Seekh dialog "Choose 1 in Spice"; cart "Soft drink is ready now. Give it now?" | | desk |
| B2.7 | CUSTOMER-DISPLAY | Follows the counter | BROKEN | Stayed "Welcome · خوش آمدید" while items were added and during cash/card pay; only Easypaisa showed "To pay Rs 462" → "Thank you · Rs 462" | MAJOR | desk |
| B2.8 | SLIPS | Token slip | WORKS | Receipt "TOKEN 1 - PAID / Ready ~2:44 AM - show this at pickup"; kitchen tickets per station | | desk |
| B3.1 | DINE-IN-TABLET | Waiter (default role) opens T1 | BROKEN | Tap T1 → toast "T1 is free", nothing opens, no New order button; default Waiter "Take orders: Not allowed" | BLOCKER | dine-in |
| B3.2 | DINE-IN-TABLET | Role change reaches the tablet | CONFUSING | After Waiter → Take orders Allowed, tablet unchanged until sign-out/in; then "T1, Free, 4 seats, for you" + New order | | dine-in |
| B3.3 | DINE-IN-TABLET | Waiter idle sign-out | CONFUSING | "You were signed out. Sign in again." after 5 min idle (Waiter default) — every few minutes during service | | dine-in |
| B3.4 | DINE-IN-TABLET | T1: Full Karahi + Seekh Hot + 4 Naan + Deal | WORKS | Sent: Full 2:53, Karahi Deal "Now", Seekh 2:45, 4× Naan 2:32; Rs 5,560 | | dine-in |
| B3.5 | DINE-IN-TABLET | F1 round 1 + round 2 | WORKS | "Add items · Round 2"; "Drinks first? Drinks now, food 2:40 AM" → Sent | | dine-in |
| B3.6 | DINE-IN-TABLET | Guest count | BROKEN | Tapped "2" on T2 and F2 → header and ticket "Owais - 1 guests" | MINOR | dine-in |
| B3.7 | CONFIG-DELIVERY | New item on Tablet 1 (A10.3) | WORKS | Drinks "3 items" incl. Green Tea; Bread "1 item" (Roghni off) | | system |
| B3.8 | DINE-IN-TABLET | Table tile status | BROKEN | T1 tile kept "Bilal ordering" after send; "Cooking" after served | MINOR | dine-in |
| B4.1 | KDS | Each station sees only its lines | WORKS | Karahi: Token1 Half, T1 Full, T1 Half "(Karahi Deal)"; Tandoor: deal Naan split out; Drinks: Lassi only | | dine-in |
| B4.2 | KDS | Bump | CONFUSING | Done → "Done already? 0:05 of 20:00 — tap again" (text overflows); 2nd tap after ~5 s silently reverts; only a quick double tap bumps → "Undo 0:28" | | dine-in |
| B4.3 | PASS | Order comes together, hand over | WORKS | T1 "Ready · 2:32 AM · Kashif" → Hand over → "Who is taking it?" → "Handed to Bilal · waiting for Served" | | dine-in |
| B4.4 | PASS | Partial ready (F1) | BROKEN | "What is ready?" → "Ready to serve (3)" → card shows "Nothing is done yet to hand over" | MAJOR | dine-in |
| B4.5 | PASS | Mark served | CONFUSING | No Served button on Pass or T1 panel; tablet Inbox "ACTION Ready to serve ✓ Served"; tile still "Cooking" | | dine-in |
| B5.1 | MANAGER-PHONE | Void 1 Naan on T1 | MISSING | Cash desk: no void/remove on lines; More = Remove service charge / Customer CNIC/NTN / Undo a free item; Waiter "Remove a cooking item: Not allowed" | | desk |
| B5.2 | COUNTER | Senior cashier discount | BROKEN | Sana (Cashier + Senior cashier, "Give a discount: Allowed") still got "Ask a manager" | MAJOR | desk |
| B5.3 | MANAGER-PHONE | Approve Rs 200 on F1 | WORKS | URGENT popup ~3 s → Approve → PIN → counter "Imran approved Rs 200 off on F1"; F1 Rs 1,742 | | desk |
| B5.4 | MANAGER-PHONE | Reject Rs 100 on T1 | CONFUSING | Inbox "Request rejected", but T1 kept "Can't close yet: discount waiting for a manager" until reopened | | desk |
| B6.1 | COUNTER | T1 split in two, cash + card, with SC | WORKS | "Person 1 Cash Rs 3,364 · Card Rs 3,058" → "Paid · Rs 6,422 · Cash + Card"; receipts QBS000004/5 match | | desk |
| B6.2 | COUNTER | Check bills | WORKS | "Bill asked 2:35 AM · Check bill printed 2:35 AM"; slips CHECK BILL - NOT A RECEIPT ×2 | | desk |
| B6.3 | COUNTER | F1 one payment | WORKS | Gave 2,000 → "Give change Rs 258"; receipt QBS000006 TOTAL Rs 1,742 | | desk |
| B6.4 | COUNTER | Reprint | WORKS | F1 slip "DUPLICATE #1 / Reprinted by Sana - 2:36 AM"; T1 paid screen auto-closed after "opens in 2 s" before Print again | | desk |
| B6.5 | COUNTER | Cash desk shift strip | CONFUSING | Strip shows Card / Wallets / Bills / Still to pay — no cash taken | | desk |
| B7.1 | REPORTS-CLOSE | Sana counts and closes shift | WORKS | "Counted Rs 11,958 · Should be Rs 11,958 · Cash difference Rs 0" | | desk |
| B7.2 | REPORTS-CLOSE | Shift report | MISSING | Close goes straight to "Open your shift"; no shift report on screen or slip (only inside the day report) | | desk |
| B7.3 | REPORTS-CLOSE | Today so far | WORKS | Sales 11,732 · Card 4,312 · Cash 6,958 (change 406) · Easypaisa 462 · Discounts 1 Rs 200 | | desk |
| B7.4 | REPORTS-CLOSE | Day-close gap | WORKS | "The day opened too recently to close; nothing changed." until daygap 0 | | desk |
| B7.5 | REPORTS-CLOSE | Unpaid order at close | CONFUSING | "Orders not paid · 1 still open · F2 Rs 97" — no carry-forward action; had to reopen a shift to take Rs 97 | | desk |
| B7.6 | REPORTS-CLOSE | Close the day + Z | WORKS | "Day 6 Dec closed. Day report DR-0001 is printing."; slip Total 11,829 = Net 10,170 + SC 509 + tax 933 + 217 | | desk |
| B7.7 | REPORTS-CLOSE | Z on screen | CONFUSING | Closed days row "DR-0001 Rs 11,829 · Cash 7,055 · Card 4,312" — no wallet column; tapping the row opens nothing | | desk |
| B8.1 | OWNER-AFTER-DAY | Sales / reports / audit in owner app | MISSING | Sidebar unchanged; Branches only "Hub checked just now · Up to date just now" (suspect confirmed) | | system |
| B9.1 | CROSS-CUTTING | Reload Tablet 1 mid-order | WORKS | Signed out; T2 shows Free, Held 0; reopening T2 → "Your unsent order is back" with Lassi (hidden until reopened) | | dine-in |
| B9.2 | CROSS-CUTTING | Urdu and back | CONFUSING | Menus/nav Urdu + RTL (کیش ڈیسک, ٹیک اوے) but Open shift page stayed English ("?Why first"); English restore WORKS | | system |
| B9.3 | CROSS-CUTTING | Wrong PIN ×3 on tablet | CONFUSING | Each try "Wrong PIN." — no count or lockout warning (hub locks after 5) | | system |
| B9.4 | CROSS-CUTTING | Bilal tries hub admin / manager | WORKS | No Manager tools tab; 3303/admin/printers/ → "This screen cannot open the hub admin pages" (3303/admin/ → raw JSON ROUTE_NOT_FOUND) | | system |
| B9.5 | CROSS-CUTTING | Tablet 2 offline, take an order | BROKEN | Banner "Hub offline — orders wait here…" but "Take order" disabled, toast "Needs the hub"; signed-out waiter: "Signing in needs the hub" | MAJOR | dine-in |
| B9.6 | CROSS-CUTTING | Kitchen printer off → order → on | CONFUSING | F2 ticket waited with no warning (KDS just lacked "Printed"); after on: slip "…TABLE-F2-printed-late" | | system |
| B9.7 | CROSS-CUTTING | qa.sh restart | WORKS | Tandoor KDS + Tablet 2 back "Live" by themselves; Owais still signed in (10 older tabs not observable) | | system |
| B10.1 | SLIPS | Counts per type | WORKS | Kitchen ticket 17 · Receipt 8 · Check bill 2 · Day report 1; 0 still not printed | | desk |
| B10.2 | SLIPS | Receipt vs bill on screen | WORKS | QBS000006: Items 1,640 · Discount -200 · SC 72 · tax 230.40 · Rounding -0.40 · TOTAL 1,742 · Change 258 = screen | | desk |
| B10.3 | SLIPS | Receipt header | BROKEN | Every receipt starts "BRANCH 1" then "Main Branch" (old name + header line) | MINOR | desk |
| B10.4 | SLIPS | Bill number prefix | CONFUSING | Prefix set "QB", slips print "Bill QBS000001" | | desk |
| B10.5 | SLIPS | Wallet tax label | BROKEN | Easypaisa receipt prints "Sales tax 5% (card)"; DR-0001 folds it into "Sales tax 5% card 217" | MINOR | desk |
| B10.6 | SLIPS | Day report counts | CONFUSING | DR-0001 "Invoices 7" and "Bills 6 / Average bill 1,972" (split counted twice vs once) | | desk |

## 2. Counts

### Per status
| Status | Rows |
|---|---|
| WORKS | 61 |
| BROKEN | 16 |
| MISSING | 10 |
| CONFUSING | 32 |
| BLOCKED | 0 |
| NOT TESTED | 1 |
| **Total** | **120** |

BROKEN by severity: BLOCKER 4 · MAJOR 6 · MINOR 6

### Per area
| Area | WORKS | BROKEN | MISSING | CONFUSING | BLOCKED | NOT TESTED |
|---|---|---|---|---|---|---|
| HUB-PLATFORM | 2 | 1 |  | 2 |  |  |
| OWNER-ACCOUNT | 1 |  | 2 |  |  |  |
| BRANCH | 2 |  | 1 | 1 |  |  |
| BILLING-SETTINGS | 4 |  | 2 | 1 |  | 1 |
| STATIONS-POINTS | 2 |  |  | 3 |  |  |
| MENU | 7 | 1 | 1 | 4 |  |  |
| STAFF-ROLES | 3 |  |  | 2 |  |  |
| FLOORS | 1 |  |  | 1 |  |  |
| INVENTORY | 3 |  |  |  |  |  |
| HUB-ADMIN-HOME | 1 |  |  | 1 |  |  |
| DEVICES-PAIRING | 1 | 2 |  | 1 |  |  |
| PRINTERS | 2 | 1 |  |  |  |  |
| KITCHEN-SCREENS-ADMIN | 1 |  |  | 1 |  |  |
| FISCAL |  |  | 1 |  |  |  |
| STOCK-DAY | 1 |  |  |  |  |  |
| CONFIG-DELIVERY | 5 |  |  |  |  |  |
| MANAGER-PHONE | 2 |  | 1 | 1 |  |  |
| COUNTER | 5 | 2 |  | 1 |  |  |
| CROSS-CUTTING | 3 | 1 |  | 4 |  |  |
| TAKEAWAY | 4 | 1 |  | 1 |  |  |
| CUSTOMER-DISPLAY |  | 1 |  |  |  |  |
| SLIPS | 3 | 2 |  | 2 |  |  |
| DINE-IN-TABLET | 2 | 3 |  | 2 |  |  |
| KDS | 1 |  |  | 1 |  |  |
| PASS | 1 | 1 |  | 1 |  |  |
| REPORTS-CLOSE | 4 |  | 1 | 2 |  |  |
| OWNER-AFTER-DAY |  |  | 1 |  |  |  |

## 3. Money check (no wrong total found)

Every on-screen total matched the slips and the Z report: Gross 10,370 − discount 200 = Net 10,170; service charge 509 (77+57+21+278+72+4); tax 16% cash 933 (244.80+444.80+230.40+12.80), 5% card/wallet 217 (57+21+139); **Total 11,829** = Card 4,312 + Cash 7,055 + Easypaisa 462. Both shifts closed with difference 0 (11,958 and 12,055). Tax is taken on items after discount, not on service charge; per-line rounding shown as a "Rounding" line. The only money *rule* issue is B2.5 (service charge on takeaway), plus the wallet tax being labelled "card" (B10.5).

## 4. TOP 10 pilot threats (worst first)

1. **B3.1 Default Waiter can't take orders** — out of the box, no waiter can open a table and the tablet only says "T1 is free"; dine-in is dead on day one.
2. **A1.3 /setup fails when Customer Wi-Fi ranges is blank** — 400 "invalid setup body" with "Check the highlighted field" and nothing highlighted; an installer stops at step 1.
3. **A9.6 First admin can't add printers** — "device_id does not match the token"; printers only work if someone knows to open hub admin on a listed personal phone.
4. **B2.5 Service charge hits takeaway** — only "service charge on every bill" exists, so every takeaway customer is overcharged 5%; this is money and customer trust.
5. **B9.5 No offline ordering for a new table** — on a Wi-Fi blip a waiter can't start a table, and a signed-out waiter (5-min idle) can't sign back in.
6. **B1.2 Day start doesn't reach an open counter** — the cashier sees "day hasn't started" and can't send until someone reloads; first minutes of every day stall.
7. **B4.4 Pass partial ready fails** — "Ready to serve (3)" ends in "Nothing is done yet to hand over"; staggered dishes (the normal case) get stuck at the pass.
8. **B5.1 No void from the counter / waiter** — Sana has no control to remove a line and the default Waiter can't either; wrong items stay on bills.
9. **B5.2 Custom role permissions ignored** — "Senior cashier" with Give a discount: Allowed still needs a manager, so the owner can't delegate as configured.
10. **A9.5 Devices can't be edited from hub admin** — Edit dead-ends on "This screen must be paired again", and default naming produced two "Tablet 1"; the owner can't fix it.

## 5. Setup friction — 5 places a new owner would call for help

1. **Hub install (A1.3, A9.2, A1.5).** Needs to know: type any customer Wi-Fi range or setup fails; the bootstrap page only offers "Approve a screen" and hub admin home is behind a back link; a new device saying "must be paired again" is normal.
2. **Tax, three switches (A2.7, A3.6, A5.2–A5.3, B10.5).** Needs to know: branch "Charge tax at this branch" is OFF by default; Cash can't take payments until its tax rate is typed; the per-payment-mode rate (16% cash / 5% others) is what bills use, not the "Sales tax 16%" class; new items/deals default to "No tax".
3. **Who can do what (B3.1–B3.3, A6.4, B5.2).** Needs to know: the default Waiter can't take orders; role changes only apply after the person signs out and in; a new role starts with everything "Not allowed" and has no copy-from; waiters sign out after 5 idle minutes.
4. **Printers and device settings (A9.5–A9.8).** Needs to know: printers and device edits only work from hub admin opened on a personal phone/device set to "Only listed people", not from the setup laptop or a shared counter.
5. **Menu items not showing (A5.3, A5.9–A5.13).** Needs to know: every item's station starts "Not sold here" until picked per branch; a deal is "sold nowhere" until its branch row is toggled and saved with its own Save; there is no simple Off — use "Not sold here" or Archive.

## 6. NOT TESTED / BLOCKED (and what unblocks them)

| Item | Why | What would unblock it |
|---|---|---|
| A3.7 QR image upload (Easypaisa/JazzCash/Raast) | Upload tool can't read /home/arslan files | Attach the 3 PNGs in chat, or owner uploads by hand |
| QR shown on customer display / check bill for wallets | No QR uploaded | Same as above |
| JazzCash and Bank/Raast payments | Breadth limit: one wallet (Easypaisa) used | One takeaway each next round |
| Void request + approve (B5 asked "void 1 Naan") | No void control for Cashier/Waiter (B5.1) | A void entry point, or give Waiter "Remove a cooking item: Needs approval" and retry |
| B9.7 recovery of the 10 original device tabs | Side-panel tools dropped before restart | Re-run restart with all device tabs in one controllable group |
| On-screen Z report detail (B7.7) | Row tap opens nothing | Fix tap, or a "View" control |
| Shift report (B7.2) | Not shown or printed at shift close | A shift report screen/slip |
| Pass tablet "Offline" in hub Kitchen screens (A9.10) | Cause not investigated (breadth round) | Check after Kashif signs in; compare with "Use a tablet as Pass tablet" |
| Zone → table assignment, zone stock | Light pass only (A7.2) | Depth round on zones |
| Punjab / PRA fiscal | Jurisdiction "Punjab" listed but not selected; hub fiscal page has only credentials | Pick Punjab on a scratch branch and record what the hub asks |
| Spare device 3310 | Spare, not paired | Pair as second Pass or customer screen if wanted |
| Phone layouts / exact sizes | Window can't be resized (rule) | Real devices |

Restore after this round: `qa-local/qa.sh daygap 4` (QA set it to 0), and the Waiter role was edited (Take orders → Allowed) and Bilal/Owais got assigned tables — reload `blank-load` to retest from the true default.