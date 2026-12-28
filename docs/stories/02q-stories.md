# 02q Table QR ordering: stories aur rules (phase 1)

| | |
|---|---|
| Status | **Draft v0.1, 28 Dec 2026.** Owner ke faisle: `02q-g0.md` (D-1 – D-32). Code `ff9ca44b` pe parkha gaya |
| Shakal | Har story: misaal, rules, "Mukammal jab". Rules ke number spec mein yehi rahenge |
| Usool | **Guest ke raaste mein koi rukawat nahi** (D-21). System jhoot nahi bolta: jo hua nahi, wo "ho gaya" nahi dikhta |

Lafz: **visit** = guest ke baithne se table Clean hone tak. **Table ka cart** = wo cheezein jo abhi bheji nahi gayin. **Round** = ek dafa bheja hua order. **Holder** = us table ka zimmedar order taker (02a).

---

## A. Guest ka phone

### QR-1. Scan karke shuru

**Story:** Guest ke taur pe main baithte hi QR scan karke menu dekhna chahta hoon, bina app aur bina waiter ka intezar kiye.

**Misaal:** Ali T7 pe baithta hai, scan karta hai, naam "Ali", log 4. Sara scan karti hai: us se sirf naam poocha jata hai.

- **R1-1** Har table ka apna QR, chhapa hua aur mustaqil. Page pe bara "Table 7".
- **R1-2** Naam optional. Khali chhore to "Guest 1", "Guest 2". Do Ali hon to "Ali", "Ali 2".
- **R1-3** Log (1 – 50) optional, sirf pehle phone se, aur sirf tab jab table pe ginti na ho. Order taker ginti badal sakta hai.
- **R1-4** Scan se table seated **nahi** hoti. Pehla order hub pe pohanchte hi hoti hai.
- **R1-5** Refresh, browser band, phone lock: dobara scan pe wohi naam, wohi cart.
- **R1-6** Table "To clean" ho: menu dikhe, Send band, "Table saaf ho rahi hai". Holder ko "T7 saaf karo · guest baith gaya", ek dafa. Clean hote hi Send khud khule.
- **R1-7** Restaurant ka din band ho, ya branch ne QR off kiya ho: page saaf bataye. QR off: "Order taker se order karein". Pehle se bheja order aur bill phir bhi dikhe.

**Mukammal jab:** Ali scan se menu tak 2 tap mein pohanche (naam aur log chhor ke); T7 ka QR kabhi T8 na khole; scan karke chale jane se map pe T7 free rahe.

### QR-2. Menu

**Story:** Guest ke taur pe main poora menu, tasveer, price aur apni zaban mein dekhna chahta hoon.

**Misaal:** Mutton handi, photo, 10 second ki video, Rs 1,600. Sara Urdu chunti hai; Ali ka phone English hi rehta hai.

- **R2-1** Wohi items, variants (Half / Full), options, deals aur prices jo order taker ko is branch mein milte hain. Alag menu nahi.
- **R2-2** Zaban har phone ki apni: English ya Urdu. Dish ka naam jaisa owner ne likha.
- **R2-3** Photo aur video optional. Na ho to card phir bhi poora. Video khud nahi chalti, dabane pe chalti hai.
- **R2-4** Khatam, band (Off), ya waqt se bahar item nazar aaye magar dab na sake: "Khatam", "7 baje se".
- **R2-5** Kg wala item: "Rs 2,400 / kg · qeemat wazan ke baad". Guest mangwa sakta hai, wazan staff likhta hai.
- **R2-6** Item ka time sirf jab owner ne on kiya ho (R12-1).
- **R2-7** Allergy ya "kam mirch": guest har line pe chhota note likh sakta hai (80 harf, aaj wali hadh).

**Mukammal jab:** hub ki price aur guest ki price har item pe ek ho; item khatam hone ke baad phones pe 5 second mein "Khatam"; bina photo wala menu bhi theek lage.

### QR-3. Ek table, ek live cart

**Story:** Doston ke sath baithe guest ke taur pe main dekhna chahta hoon ke kaun kya daal raha hai, taake cheez do dafa na aaye.

**Misaal:** Ali 1 karahi daalta hai. Sara ke phone pe foran "Ali ne 1 Chicken karahi daali". Sara 2 naan hatati hai: "Sara ne 2 naan hataye".

- **R3-1** Cart hub pe hai, table ka ek. Har phone wohi dekhta hai.
- **R3-2** Koi bhi kisi ki cheez badal sakta hai. Har line pe daalne wale ka naam, aur aakhri tabdeeli.
- **R3-3** Do log ek sath naan +1 karein to 2 barhein, ek nahi. Ek ne line hata di aur doosra +1 kare: line wapis 1 se aaye.
- **R3-4** Joined tables (T7 + T8) ka ek hi cart, kisi bhi QR se. Table move ho to cart aur phones sath jayen.
- **R3-5** Free table ka chhora hua cart 15 minute baad khatam. Is se pehle naya guest aaye to "Purana cart hai · Naya shuru karein".
- **R3-6** Cart mein cheez khatam ho jaye to line pe foran "Khatam"; baqi cart bheja ja sake.
- **R3-7** Order taker ka tablet wala adhoora order alag rehta hai, guest ke cart mein nahi milta.

**Mukammal jab:** 6 phones ek sath 100 tabdeeliyan karein aur sab pe ek hi cart ho; tabdeeli 1 second mein doosre phone pe nazar aaye.

### QR-4. Kitchen bhejna

**Story:** Guest ke taur pe main order khud bhejna chahta hoon aur pakka jaan-na chahta hoon ke wo gaya ya nahi.

**Misaal:** Ali Send dabata hai. Popup: "Table 7 ke liye bhej rahe hain", 1 karahi (Ali), 6 naan (Sara), total Rs 2,592 tax ke sath, "Kitchen mein jane ke baad sirf order taker hata sakta hai. Pakna shuru ho gaya to cancel nahi hoga." Bhejein. 5 second Undo, phir "Order mil gaya".

- **R4-1** Popup har dafa (D-24). Owner ise off kar sakta hai (R12-1).
- **R4-2** Koi doosra abhi cheezein chun raha ho to popup kahe "Sara abhi chun rahi hai". Rokta nahi.
- **R4-3** Koi bhi bhej sakta hai. Do log ek sath dabayen: ek hi order, doosre ko "Ali ne bhej diya".
- **R4-4** Undo ke 5 second hub ginta hai. Us dauran cart sab ke liye band. Undo pe cart jaisa tha waisa. Phone band ho jaye to bhi order chala jata hai.
- **R4-5** Seedha kitchen. Koi confirm nahi, koi rupee ki had nahi (D-21).
- **R4-6** "Drinks pehle" ya "Sab sath": order taker wala chunao. Default owner ka.
- **R4-7** "Order mil gaya" sirf hub ke pakka karne ke baad. Wi-Fi jaye to "bhej rahe hain"; wapis aate hi asal haal. Purana order der se khud kabhi na jaye.
- **R4-8** Bhejte waqt koi cheez khatam ho chuki ho: kuch na jaye, "Raita khatam ho gaya, baqi bhejein?" Ek tap mein baqi jaye.
- **R4-9** Popup aur Undo ke beech price badle to naya total dikhe aur dobara poocha jaye.
- **R4-10** Bill mangne ke baad bhi order ho sakta hai, Paid hone tak (D-23). Paid ke baad Send band: "Order taker ko bulayein".

**Mukammal jab:** Send ko 10 dafa tez dabane se ek order bane; Send ke beech Wi-Fi kaatne pe na order ghayab ho na do dafa jaye; popup ka total aur bill ka total barabar ho.

### QR-5. Status

**Story:** Guest ke taur pe main dekhna chahta hoon ke khana kahan tak pohancha.

**Misaal:** Karahi "Pak rahi hai", Pepsi "Aa gayi", naan "Order mil gaya".

- **R5-1** Har line: Order mil gaya → Pak raha hai → Tayyar → Aa gaya. Sirf staff ke asal tap se; system khud andaza nahi lagata.
- **R5-2** Staff ne hataya: line kati hui, "Hata diya gaya", bill se bahar.
- **R5-3** Promise time sirf jab owner ne on kiya ho: "Taqreeban 8:27". Waqt guzar jaye to "Thori der aur", purana waqt nahi.
- **R5-4** Guest sab rounds dekhta hai, order taker ke diye hue bhi.

**Mukammal jab:** kitchen screen pe Start ke 5 second mein phone pe "Pak raha hai"; bina tap ke kabhi "Tayyar" na aaye.

### QR-6. Aur mangwana

**Misaal:** Khane ke beech "Aur mangwao" mein naan sab se upar: ×4, Send, popup, bas.

- **R6-1** Is visit mein mangwayi cheezein upar, aakhri wali pehle. Khatam cheez na dikhe.
- **R6-2** Naya round, usi bill mein.

**Mukammal jab:** 4 naan "Aur mangwao" se 4 tap mein bhej diye jayen, popup samet.

### QR-7. Suggestions ("senior order taker", pehla qadam)

**Story:** Owner ke taur pe main chahta hoon ke QR wo cheezein bechay jo acha order taker bechta hai.

**Misaal:** Karahi cart mein aayi, naan nahi: "Sath mein 4 naan? Rs 160 · Haan · Nahi". Shaam 7 se 9 upar "Aaj ki khaas: Mutton handi".

- **R7-1** Har item ke sath 4 tak cheezein aur ginti, owner chunta hai (01a `companions`).
- **R7-2** Ek waqt mein ek suggestion. "Nahi" pe is visit mein dobara nahi. Pehle se cart ya order mein ho to nahi. Khatam ho to nahi.
- **R7-3** Suggestion Send ko kabhi na roke.
- **R7-4** "Aaj ki khaas": 6 tak items, din aur waqt ke sath.
- **R7-5** Owner ko ginti: kitni dafa dikhi, li gayi, kitne rupay. Hataye hue items ginti se bahar.

**Mukammal jab:** owner karahi → 4 naan lagaye, guest le, aur report mein 1 dikhi, 1 li, Rs 160 aaye.

### QR-8. Shortcuts

**Story:** Guest ke taur pe main ek tap mein paani ya roti mangwana chahta hoon.

**Misaal:** "Paani" → order taker ko "T7 · Paani". "Roti ×4" → cart, popup, kitchen, Rs 160 bill mein.

- **R8-1** Owner khud banata hai, har branch mein 8 tak: naam (English, Urdu), nishan, qism.
- **R8-2** **Bulana** (muft): sirf khabar. **Order:** menu ka item, cart ke zariye, bill mein.
- **R8-3** Wohi "Bulana" 5 minute mein dobara: nayi khabar nahi, "Bula liya, 2 minute pehle". Alag naam ka bulana chal jaye.
- **R8-4** Order se pehle, free table pe bhi chale.
- **R8-5** Staff "Ho gaya" kare to phone pe "Ho gaya".

**Mukammal jab:** "Paani" bill mein kabhi na aaye; "Roti" hamesha aaye; 10 dafa dabane pe tablet ek dafa baje.

### QR-9. Bill

**Story:** Guest ke taur pe main apna bill dekhna, sambhalna aur phone se mangna chahta hoon.

**Misaal:** Bill: cash Rs 2,765, card Rs 2,688. Sara "Card" chunti hai: "T7 · Bill · Card · Rs 2,688" order taker aur cashier dono ko.

- **R9-1** Rakam hub ke bill se, wohi jo cashier dekhta hai: discount, service charge, tax. Phone hisaab nahi karta.
- **R9-2** Har payment tareeqe ka total alag, sirf jab farq ho. Tax off ho to tax ki line nahi (D-29).
- **R9-3** "Bill mangwao": Cash ya Card. Ye sirf khabar hai; payment cashier hi darj karta hai. Baad mein badal sakta hai.
- **R9-4** Kisne kya daala, us ka jor: "Sara ne daala: Rs 640". Ye bill ki taqseem nahi, aur page yehi likhe.
- **R9-5** PDF. Paid se pehle upar "PROVISIONAL - NOT A TAX INVOICE". Paid ke baad raseed wala matn.
- **R9-6** Paid ke baad 2 ghante tak bill aur PDF khule, sirf us visit ke phones pe, restaurant ke Wi-Fi pe. Page yaad dilaye: "Jane se pehle download kar lein".

**Mukammal jab:** guest, order taker aur cashier teeno ko ek hi rakam dikhe; naya guest purane guest ka bill kabhi na dekh sake.

### QR-10. Visit khatam

**Misaal:** Ali ne pay kiya, T7 clean hui. Parking se Ali ka phone "Visit khatam". Agla guest scan kare to khali cart.

- **R10-1** Clean hote hi us visit ke phones order nahi kar sakte. Dobara order ke liye table pe scan.
- **R10-2** Purane phone ka page naye guest ki koi cheez na dikhaye.

**Mukammal jab:** Clean ke baad purane phone se Send, Undo, bulana aur cart sab refuse hon.

---

## B. Order taker aur kitchen

### QR-11. Staff ko khabar aur ikhtiyar

**Story:** Order taker ke taur pe main dekhna chahta hoon ke meri table ne kya mangwaya, taake main do dafa na likhoon.

**Misaal:** T7 ki tile: "QR order · 7 items · 8:14". Order taker usi bill mein raita daalta hai.

- **R11-1** Khud baithi table ka holder: us table ka assigned order taker. Wo na ho ya sign in na ho: us floor ke sab order takers ko khabar, jo pehle "Main dekhta hoon" dabaye wo holder. Tab tak order rukta nahi.
- **R11-2** Har round pe "QR" aur bhejne wale ka naam. Audit mein bhi.
- **R11-3** Order taker ka menu khula ho to bhi guest ka order jaye.
- **R11-4** Hatana aaj ke rules se: slip chhapne se pehle order taker; baad mein manager ki OK; pak chuka to manager, aur khana stock mein ja sakta hai (D-16, D-19). Nayi wajah: "QR ghalat order".
- **R11-5** Kitchen screen aur slip pe aam round, sath "QR". Guest ka naam slip pe nahi.
- **R11-6** Bulana, bill, "saaf karo" aur QR order ek hi "Needs you" list mein.

**Mukammal jab:** QR round aur order taker ka round kitchen, bill aur din ke hisaab mein ek jaise chalein; bina assigned order taker wali table ka order bhi kitchen pohanche.

---

## C. Owner

### QR-12. Settings aur table cards

- **R12-1** Har branch: QR on / off; popup; item ka time; promise time; status; phone pe bill aur PDF. Shuru mein: QR off, item time off, promise time off, baqi on.
- **R12-2** QR off karte hi naye order band; cart mein pari cheezein nahi jatin; bheje hue order aur bill chalte rahein.
- **R12-3** Table cards ki print: table ka naam, Wi-Fi QR, menu QR, do line hidayat, dono zabanein. Ek table ya sab.
- **R12-4** Ek table ka QR badla ja sake (card chori ho jaye). Purana foran band.
- **R12-5** Photo aur video ki size ki had; bari file pe saaf paigham. Hub tak pohanchne ke baad internet ke baghair bhi dikhein.

**Misaal:** Owner "Rooftop" ki 20 tables ke cards ek sath print karta hai.

**Mukammal jab:** nayi branch bina code badle QR chala le; har setting badalne ke 1 minute mein phones pe asar ho.

---

## D. Network

### QR-13. Guest sirf guest page tak

**Misaal:** Guest Wi-Fi pe baitha phone cashier ka address kholta hai: kuch nahi khulta.

- **R13-1** Guest page ka alag raasta (port). Staff ka raasta guest Wi-Fi se band, router pe bhi aur hub pe bhi.
- **R13-2** Page sirf: menu, apni visit ka cart, order, status, bill, bulana. Doosri table, staff ke naam, phone number, cost, sales kabhi nahi.
- **R13-3** Bohat zyada chhupi requests bhejne wala phone rukta hai; aam guest ko kabhi pata na chale.
- **R13-4** Staff ka kaam pehle: guests ka rush cashier aur kitchen ko sust na kare.
- **R13-5** 4 floor aur 350 logon ke liye: 200 phones ek sath.

**Mukammal jab:** asli router pe guest Wi-Fi se staff ka har address band mile; 200 phones chalte hue cashier ka Paid aur order taker ka Send aam raftar pe rahein; 1 point aur 10 phones ka test ek floor pe pass ho.

---

## Phase 1 mein nahi

Phone se payment, takeaway / parking / delivery QR, ghar se order, AI, khud lagne wala discount, rush / stock / munafe wali policy, Urdu dish names, bill ki asal taqseem phone se.
