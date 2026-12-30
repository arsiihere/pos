# POS inventory: user stories, kya bana hai aur kya banana hai

Dec 25, 2026

**Pehla kaam S-1 hai: Inventory screen ko istemal ke qabil banana.** Baqi har story isi screen pe nazar aayegi.

Kul 38 stories hain: 17 ban chuki hain (B), 9 adhoori hain (S) aur 12 bani hi nahi (N). Code references `main` ke commit `f700545` (24 December 2026) ke hain. Line number naye commit ke baad badal sakte hain. 26 December ke do hostile reviews ke baad badla gaya: `docs/stories/08e-review.md`.

## Banane ki tarteeb

1 se 6 pilot se pehle. Har line alag PR hai. “Rules” wala code `docs/stories/08e-g0.md` ka section hai.

| # | Stories | Kaam | Rules | Haal |
| --- | --- | --- | --- | --- |
| 1 | S-1 | Inventory screen ka design | T5 | S-1a ban gaya; S-1b agla hai |
| 2 | S-2, S-3, S-9 | Koi bhi item ginni aur receive ho, aur sheet jhooti kami na dikhaye | T0 | Shuru nahi |
| 3 | S-4 | Day close pe ginti ki yaad-dehani | T1 | Shuru nahi |
| 4 | S-5, S-7 | Bill ki raqam baad mein, aur ghalat rate pe sawal | T3, T2-11 | Shuru nahi |
| 5 | S-6 | Rate ka farq | T2 | Shuru nahi |
| 6 | N-3 | Supplier aur khata | Pehle stories aur rules, owner ki haan (T3-12 tay hai) | Shuru nahi |
| 7 | PO-1 se PO-15 (N-6 aur N-7 in mein) | Purchase order, teen hisse: A, B, C | `08f-purchase-orders.md` | Shuru nahi |
| 8 | N-1 | Opening aur closing ki list | T4 | Shuru nahi |
| 9 | N-2 | Batch entry | Pehle stories aur rules, owner ki haan | Shuru nahi |
| 10 | N-9 | Ek cheez se kai hisse: poora chicken se leg, thigh aur chest | Pehle stories aur rules, owner ki haan | Shuru nahi |

**Owner, 27 December 2026:** line 2 (`docs/plans/08e-loop.md` ka Phase 3) ke baad restaurant mein 2 se 3 din ka trial, phir aage. Is table ki line 1 loop ke Phase 1 aur 2 hain, is liye loop ka number yahan se ek zyada hai.

**Baad mein, tarteeb abhi tay nahi:**

- **S-8**, kami owner ke phone pe: trial se pehle, 7B ke foran baad (owner, 2026-12-29). Har din ki 5 sab se bari kamiyan rupees mein; sheet band na hui ho to saaf "sheet band nahi hui"; jo line bharose ke laiq nahi wo wahi kehlaye, nuqsan nahi.
- **N-11**, doosri branch ko maal: doosri branch ke system pe aane se **pehle** zaroor.
- N-4, N-5, N-8, N-10, N-12.

## Jo ban chuka hai

Ye 17 stories dobara nahi banani. Raste chhote likhe hain:

- `hub/` = `apps/hub/src/`
- `client/` = `apps/client/src/features/`
- `cloud/` = `apps/cloud/src/modules/`
- `domain/` = `packages/domain/src/`
- `events/` = `packages/events/src/`

### Owner ka setup

| ID | Story | Code |
| --- | --- | --- |
| B-1 | Owner item banata hai: unit, price, safai ka nuqsaan, “Count daily” | `client/owner/stock-items/StockItemForm.tsx:164`, `cloud/inventory/service.ts:184` |
| B-2 | Owner dish aur batch ki recipe likhta hai, 3 darje tak | `client/owner/recipes/RecipeEditor.tsx`, `cloud/recipes/publish.ts`, `domain/inventory/costing.ts:330` |
| B-3 | Owner har plate ki cost dekhta hai | `domain/inventory/costing.ts:554`, `client/owner/recipes/live-cost.ts` |
| B-4 | Owner tay karta hai kaun kya kare (Inventory mein ab role nahi, screen: T5-13), aur farq ki had (3%, Rs 500) | `domain/permissions.ts:50`, `client/owner/branches/BranchSettings.tsx:265` |

### Roz ka stock

| ID | Story | Code |
| --- | --- | --- |
| B-5 | Store keeper maal receive karta hai: wazan, raqam, pieces, supplier ka naam. Sirf “Count daily” wali items, aur sirf din khula ho to | `hub/inventory/commands/receive-goods.ts:148` |
| B-6 | Bohat zyada miqdar pe system “sure?” poochta hai | `hub/inventory/cost.ts:130` |
| B-7 | Doosri jagah se aaya masala packet darj hota hai. Maal bhejna nahi hai (N-11) | `hub/inventory/commands/receive-transfer.ts:20` |
| B-8 | Kharab ya gira maal wajah ke sath darj hota hai | `hub/inventory/commands/record-waste.ts:75` |
| B-9 | Raat ko ginti hoti hai, “Estimated” bhi likh sakte hain | `hub/inventory/commands/record-count.ts:168` |
| B-10 | Ghalat entry wapis hoti hai, jab tak sheet band na ho | `hub/inventory/commands/reverse-inventory-entry.ts:353` |

### Hisaab

| ID | Story | Code |
| --- | --- | --- |
| B-11 | Sale aur recipe se pata chalta hai kitna lagna chahiye tha | `hub/inventory/usage.ts:432`, `domain/inventory/costing.ts:734` |
| B-12 | Daily sheet kami dikhati hai: Over, Under, OK ya Unreliable. Kuch halat mein ghalat “certain” kami aati hai, ya asli chhup jati hai: raat bhar mein badli recipe, ginti ke baad ka khana, andaze wali ya subah der se ki gayi ginti (S-2), bina recipe ki dish ya batch (S-9), bina raqam ya ghalat raqam wali delivery (S-5, S-7) | `hub/inventory/commands/close-daily-sheet.ts:300`, `domain/inventory/sheet.ts:249` |
| B-13 | Subah pichli raat ki sheet band ho sakti hai | `client/inventory/close/CloseSection.tsx:433` |
| B-14 | Delivery se item ka aaj ka average rate banta hai | `domain/inventory/mwa.ts:121` |
| B-15 | Bill band hote hi dish ki cost lagti hai, din ka food cost banta hai | `hub/inventory/sale-cost/bill-close.ts:160`, `hub/inventory/queries/food-cost.ts:187` |

### Jure hue hisse

| ID | Story | Code |
| --- | --- | --- |
| B-16 | Tayar cheezon ka live stock (paye, raita, coke) | `client/admin/stock/StockApp.tsx`, `hub/commands/set-precooked-stock.ts:23` |
| B-17 | Counter se kharcha limit aur manager approval ke sath, aur owner ya staff ka khana naam ke sath. Limit poori shift ke bina-approval kharche ka jor hai, har payment ki alag nahi | `hub/billing/commands/petty-cash.ts:396`, `hub/orders/commands/comp-line.ts:102` |

**Test:** 25 December ko B-5, B-9, B-10, B-11, B-12, B-14 aur B-15 teen alag menu ke sath chalayi gayin, sahi chalin. Baqi code parh kar likhi hain.

## Jo adhoora hai

In 9 stories ka kuch code mojood hai, magar kaam poora nahi hota.

### S-1. Inventory screen istemal ke qabil ho

**Story:** Store keeper ke taur pe mujhe tablet pe bare, saaf button chahiye, taake main receive, waste aur ginti jaldi kar sakoon.

- **Abhi:** screen `pos-btn` jaisi classes use karti hai, magar staff app un ki CSS load nahi karti. Button saada text lagte hain, aur Receive ka form safhe ke neeche khulta hai.
- **Code:** `client/inventory/InventoryScreen.tsx:235` aur `:263`, `client/inventory/close/CloseSection.tsx`, `apps/client/src/app/ui-kit-staff.ts`. Ye masla `docs/plans/08d-status.md` ke Z3 item 1 mein pehle se likha hai.
- **Mukammal jab:** har button kam se kam 44 px ka ho, Receive dabate hi form samne ho, aur tablet aur phone dono pe English aur Urdu mein test pass ho.
- **Sath mein:** staff app se live stock screen ka link. Owner app mein “Counted fresh each morning” wala label saaf ho (`apps/client/src/i18n/en.ts:862`): wo tayar stock ka hai, raat ki ginti ka nahi.
- **CI:** browser test `08-` naam se ho aur CI ki list mein jure, warna wo kabhi nahi chalega (T5 Tests).
- **Screen hi haq hai:** jis tablet pe Inventory screen ho, us pe sign in karne wala receive, waste, ginti, sheet band aur Undo sab kare. Role nahi poocha jata (T5-13).
- **Sahi din, ek hi baar:** Monday ke liye kholi hui receive, transfer ya waste entry Tuesday pe na jaye, na pehli dafa na dobara. Ek jaisi do asli deliveries dono darj hon. Jis entry ka jawab na aaye, wo upar nazar aaye aur us ke tay hone tak us tablet se kuch aur na jaye (T5-11).

### S-2. Jis item pe “Count daily” ho, wo gini jaye

**Story:** Jis ke paas Inventory screen hai, us ke taur pe main har tayar cheez ginna chahta hoon, chahe us ki recipe ho ya na ho.

- **Abhi:** tayar item sirf tab gini jati hai jab us ki recipe mein roz ginne wala ingredient ho. Chutney pe `422` aata hai, aur us ke sath bheji poori ginti reject hoti hai.
- **Code:** `hub/inventory/items.ts:72` aur `:114`
- **Mukammal jab:** bina recipe wali item gini jaye aur baqi sheet kharab na ho. Us ki ginti reh jaye to sheet na ruke. Recipe din mein ya raat bhar mein hate ya lage, na jhooti kami dikhe na asli kami chhupe. Ginti ke baad biki, girayi ya staff ko di cheez na agle din pakki kami bane, na chori chhupaye: sheet “5 kg tak kam” likhe. Andaze wali, ya naya din khulne ke baad ki gayi ginti se agle din pakka ilzaam na bane (T0-8, T0-12).

### S-3. Har item ki delivery darj ho

**Story:** Store keeper ke taur pe main hafte ya mahine wali cheezein bhi receive karna chahta hoon, bina unhein roz gine.

- **Abhi:** “Count daily” off ho to receive pe `422 not_a_item` aata hai.
- **Code:** `hub/inventory/items.ts:122`
- **Mukammal jab:** dahi receive ho, us ki “Last delivery” price dikhe, aur raat ki ginti mein na aaye. Nayi item ki pehli delivery ka rate zaya na ho (T0-9). Hub doosre din ki entry na le (T0-14).

### S-4. Din band karte waqt ginti yaad dilayi jaye

**Story:** Jo din band karta hai, us ke taur pe main din band karte waqt dekhna chahta hoon ke kitni items reh gayin, taake sheet na chhoote.

- **Abhi:** bina ginti ke din band ho jata hai, koi warning nahi. Ek raat ki ginti reh jaye to do din ka kami ka hisaab jata hai.
- **Code:** `client/desk/manager/day-check.ts:13` aur `:50`, `client/desk/manager/DayClose.tsx`, `hub/commands/close-business-day.ts:24`
- **Mukammal jab:** “3 items not counted” nazar aaye, aur din band hone ke baad “Close sheet” ka button mile. Agle din “Start day” se pehle bhi yaad dilaye, kyun ke naya din khulne ke baad ki ginti sirf andaza mani jati hai. Restaurant khud chune: off ya warning. “Rok” nahi banana.

### S-5. Bill ki raqam baad mein lage

**Story:** Jis ke paas Inventory screen hai, us ke taur pe main maal aaj receive karke raqam kal likhna chahta hoon. Das cheezon ka ek bill ho to sirf total likhoon, aur wahi rate theek karoon jo badla.

- **Abhi:** raqam sirf entry wapis karke dobara daalne se lagti hai, aur sheet band ho to `409 has_sheet` aata hai.
- **Code:** `hub/inventory/commands/reverse-inventory-entry.ts:306`, `hub/inventory/projections/inventory.ts`
- **Mukammal jab:** purani delivery pe raqam lage, average rate sahi ho, aur band sheet na badle. Wazan theek karne se raqam na ure. Bina raqam wali delivery sheet pe likhi aaye. Supplier khate (N-3) ki raqam bhi yahi ho, doosri nahi (T3-11). Bill ka total aur items ka hisaab mile to sab rate pakke. Na mile to “Rate not confirmed”, farq kabhi khud na bante (T3-12).

### S-6. Delivery ka rate badle to owner ko pata chale

**Story:** Owner ke taur pe main janna chahta hoon ke chicken 700 se 800 ho gayi, taake food cost purane rate pe na rahe.

- **Abhi:** food cost hamesha owner ki likhi price se banti hai. Delivery Rs 1,400 pe aayi, food cost wahi rahi.
- **Code:** `hub/inventory/sale-cost/bill-close.ts:160`, `domain/inventory/prices.ts:32`, `cloud/inventory/service.ts:223`
- **Kya mehnga, kya sasta:** owner app mein list, “Tamatar Rs 100 → Rs 130, 30% mehnga” (T2-12).
- **Mukammal jab:** 5% se zyada farq pe owner se app mein poocha jaye. “Update” sirf usi branch ki price badle, 30 din ke liye. Rate khatam ho ya “har branch” wali nayi price us branch tak na pohanche, to owner ko pata chale.

### S-7. Ghalat rate pe system pooche

**Story:** Store keeper ke taur pe agar main 700 ki jagah 7,000 likh doon to system mujhe roke.

- **Abhi:** Rs 7,000/kg bina pooche qabool ho gaya. “Sure?” sirf miqdar pe aata hai.
- **Code:** `hub/inventory/commands/receive-goods.ts:181`, `hub/inventory/cost.ts:130`
- **Mukammal jab:** set price se 50% se zyada farq ho to doosri tap maangi jaye. Set price na ho to pichli delivery se mila kar. Baad mein raqam likhte waqt aur entry theek karte waqt bhi.

### S-8. Kami owner ke phone pe dikhe

**Story:** Owner ke taur pe main ghar baithe dekhna chahta hoon ke kaunsi item kitni kam nikli.

- **Abhi:** kami sirf branch ki sheet pe hai. Owner app mein waste aur sale ka data jata hai, kami ka nahi. Wahan “Leakage” bills ka hai, stock ka nahi.
- **Code:** `events/owner-view/owner-day.ts:70`, `hub/owner-view/inputs.ts:102`, `client/owner-view/Leakage.tsx`
- **Mukammal jab:** owner app mein sab se bari 5 kamiyan rupees ke sath nazar aayein, aur jis din sheet band na hui ho wahan saaf likha ho. Pehle cloud update ho, phir hub: purana cloud naye field pe poore din ka data rok deta hai.

### S-9. Sheet bataye kaunsi dish hisaab mein nahi

**Story:** Jis ke paas Inventory screen hai, us ke taur pe main dekhna chahta hoon ke aaj kaunsi dish bina recipe ke biki ya muft di gayi, taake us ka maal chori na lage.

- **Abhi:** coverage 95% ya zyada ho to bina recipe wali dish ka maal “Over” mein aata hai, koi wajah nahi likhi hoti. Owner ya staff ka khana coverage ko kam bhi nahi karta.
- **Code:** `hub/inventory/usage.ts:460` aur `:504`, `domain/inventory/sheet.ts:322`. Food cost page (`uncovered_top`) biki hui dish dikhata hai, sheet nahi.
- **Mukammal jab:** band sheet pe likha ho “Not in this calculation: Naan × 1 (no recipe)”, 100% coverage pe bhi, aur us dish pe bhi jis ke andar ki tayar cheez ki recipe na ho. Bina recipe wala batch (10 kg chicken se bani marination) aur kal raat ginti ke baad biki aisi dish bhi naam se likhi ho (T0-13).

## Jo bana hi nahi

In 12 stories ka code repo mein nahi hai. “Jure ga” se murad wo jagah hai jahan naya kaam lage ga. Kuch ke naam `docs/stories/08-g0.md` ke section 5 mein pehle se soche hue hain.

### N-1. Opening aur closing ki list

**Story:** Owner ke taur pe main apni list khud likhna chahta hoon (gas band, freezer ka temperature), taake jis ke paas screen ho wo roz tick kare.

- **Jure ga:** `hub/commands/open-business-day.ts:17`, `client/desk/manager/day-check.ts:50`
- **Mukammal jab:** list shuru mein khaali ho, owner line jore, aur kisne kab tick kiya mehfooz rahe. Din shuru karna ya band karna kabhi na ruke.

### N-2. Batch entry

**Story:** Cook ke taur pe main likhna chahta hoon ke 12 kg chicken se 11 kg marinated bani, taake zyada maal lagna chori na lage.

- **Abhi:** cook ne 10 ki jagah 12 kg lagaya to sheet pe 2 kg “ghayab” dikha.
- **Jure ga:** naya event `ProductionBatchRecorded`, `domain/inventory/sheet.ts:249`, `domain/inventory/costing.ts:785`
- **Mukammal jab:** sheet alag dikhaye ke kitna recipe se zyada laga aur kitna waqai ghayab hai. Batch na likhi ho to hisaab aaj jaisa chale.

### N-3. Supplier aur khata

**Story:** Manager ke taur pe main dekhna chahta hoon ke kis supplier ka kitna baaqi hai aur kaunsa bill late hai.

- **Abhi:** supplier sirf likha hua naam hai (`events/events/inventory/GoodsReceived.v1.ts:26`), petty cash se jura nahi.
- **Stories:** 13 stories aur faisle `14-suppliers-khata-g1-decisions.md` mein hain. Ye file repo ke `main` mein abhi nahi hai.
- **Tay shuda:** counter ki limit owner rakhe, supplier list har branch ki alag, purana bill pehle, bill ki photo abhi nahi.
- **26 December ko tay hua:** supplier payment ki limit har supplier pe, poore din ki. Kai cheezon ke ek bill ka total khate mein jata hai (T3-12).
- **Mukammal jab:** chicken Rs 21,680 receive karke “counter se” chunein to stock barhe, khata 0 rahe aur counter ka cash utna hi kam ho.

### N-4. Store aur Kitchen ki alag ginti

**Story:** Store keeper ke taur pe main Store aur Kitchen alag ginna chahta hoon, taake pata chale kami kahan hui.

- **Jure ga:** `hub/inventory/commands/record-count.ts:168`, `hub/inventory/projections/inventory.ts`
- **Mukammal jab:** do khaane jor kar kul ginti banayein, aur setting off ho to screen aaj jaisi rahe.

### N-5. Kitchen ko maal dena

**Story:** Store keeper ke taur pe main likhna chahta hoon ke 24 kg kitchen ko diya, taake din mein baar baar store na khule.

- **Jure ga:** naya event `StockIssued`, `domain/permissions.ts:50`
- **Mukammal jab:** kul stock na badle, sirf jagah badle. Zyada maal ke liye approval chahiye ya nahi, ye restaurant permission se tay kare.

### N-6. Kal ka order

**Owner, 28 December 2026:** ye ab purchase order module ka hissa hai (`08f-purchase-orders.md`, PO-3 se PO-7). Wahan ka text chalega.

**Story:** Manager ke taur pe main kal ki andazan sale likhoon aur system bataye kya mangwana hai.

- **Pehle chahiye:** S-2, S-3, N-7 aur zyada tar dishes ki recipes
- **Jure ga:** `domain/inventory/costing.ts:734`
- **Mukammal jab:** 40 kg chahiye, 4 kg ehtiyat, Store mein 15 aur Kitchen mein 5 ho to order 24 kg bane. Manager bhejne se pehle badal sake.

### N-7. Ginti ka waqfa: roz, hafte ya mahine

**Owner, 28 December 2026:** ye ab purchase order module ka hissa hai (`08f-purchase-orders.md`, PO-2). Wahan ka text chalega.

**Story:** Owner ke taur pe main chawal hafte mein ek baar ginna chahta hoon, taake order ko pata ho kitna para hai.

- **Jure ga:** `client/owner/stock-items/StockItemForm.tsx:164`, `hub/inventory/items.ts:197`
- **Mukammal jab:** hafte wali item sirf apne din ki ginti mein aaye.

### Baad mein

| ID | Story | Kyun baad mein |
| --- | --- | --- |
| N-8 | System khud kal ki sale ka andaza lagaye | Kam se kam 4 hafte ka saaf data chahiye |
| N-9 | Ek cheez se kai hisse: poora chicken se leg, thigh aur chest; gosht aur yakhni bhi | Pehle N-2 chale. Sheet us hisse ka naam le jo kam hai, sirf chicken ka nahi. Wohi hissa alag se bhi khareeda ja sake (owner, 27 December) |
| N-10 | Dihari: har banday ka fixed rate, manager us din badal sake | Khate ke baad, alag hissa hai |
| N-11 | Doosri branch ko maal bhejna, aur wahan receive karna | Doosri branch chalne se **pehle** zaroori: 5 kg udhaar diya to bhejne wali branch pe jhooti kami aati hai. 08 spec §12.4 |
| N-12 | Kharab maal supplier ko wapas | Sheet band hone se pehle entry wapis ho sakti hai; baad mein sirf waste. Khate (N-3) ke sath |

## Kaam shuru karna

1. Repo mein do files rakhein: `docs/stories/08e-g0.md` (rules) aur `docs/stories/08e-stories.md` (ye document).
2. Claude Code mein ye paste karein:

```text
Read CLAUDE.md, docs/stories/08e-stories.md and docs/stories/08e-g0.md.
Build S-1 first (rules: section T5).
Check every file and line reference against the current code before relying on it.
Write the spec amendment only, then stop for hostile review in a fresh session. Do not write code yet.
```

3. Review pass ho to plan, phir code. S-1 merge hone ke baad `S-1` aur `T5` ki jagah agli story likhein.
4. S-8 aur N-2 se N-7 ke rules abhi nahi likhe. Un pe pehle spec banegi, code nahi. S-9 ke rules T0-13 mein hain.

**Owner ka kaam sath sath:** item prices, phir sab se zyada bikne wali dishes ki recipes. Jab tak 95% sale ki recipe na ho, sheet ki har line “Unreliable” aati hai (`domain/inventory/sheet.ts:322`).
