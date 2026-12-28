# 02q Table QR ordering: stories aur rules (phase 1)

| | |
|---|---|
| Status | **v0.9, 28 Dec 2026** (hostile review ke baad: `docs/reviews/02q-stories-hostile_run1.md`). Owner ke faisle: `02q-g0.md` (D-1 – D-41). Code `ff9ca44b` pe parkha gaya |
| Shakal | Har story: misaal, rules, "Mukammal jab". Rules ke number spec mein yehi rahenge |
| Usool | **Guest ke raaste mein koi rukawat nahi** (D-21). System jhoot nahi bolta: jo hua nahi, wo "ho gaya" nahi dikhta |

Lafz: **visit** = ek party ka waqt: pehle scan se table Clean hone tak. Paid ke baad aane wala naya phone nayi visit hai (R1-6). **Table ka cart** = wo cheezein jo abhi bheji nahi gayin. **Round** = ek dafa bheja hua order. **Holder** = us table ka zimmedar order taker (02a).

---

## A. Guest ka phone

### QR-1. Scan karke shuru

**Story:** Guest ke taur pe main baithte hi QR scan karke menu dekhna chahta hoon, bina app aur bina waiter ka intezar kiye.

**Misaal:** Ali T7 pe baithta hai, scan karta hai, naam "Ali", log 4. Sara scan karti hai: us se sirf naam poocha jata hai.

- **R1-1** Har table ka apna QR, chhapa hua aur mustaqil. Page pe bara "Table 7".
- **R1-2** Naam optional. Khali chhore to "Guest 1", "Guest 2". Do Ali hon to "Ali", "Ali 2".
- **R1-3** Log (1 – 50) optional, sirf pehle phone se, aur sirf tab jab table pe ginti na ho. Khali ho to ginti khali rehti hai, 1 nahi maani jati. Order taker badal sakta hai.
- **R1-4** Scan se table seated **nahi** hoti. Pehla order hub pe pohanchte hi hoti hai.
- **R1-5** Refresh, browser band, phone lock: dobara scan pe wohi naam, wohi cart. Pehle order se pehle naya phone ek dafa poocha jaye: "Ali yahan chun raha hai, aap sath hain?" (D-49). Koi na ho to chunna khud khatam (D-50).
- **R1-6** Table "To clean" ho aur naya phone scan kare: us ki **apni nayi visit**, khali cart, purane guest ka bill nahi dikhta. Menu dikhe, Send band, "Table saaf ho rahi hai". Holder ko "T7 saaf karo · guest baith gaya", ek dafa. Clean hote hi ye visit table pe lag jati hai aur Send khud khulta hai. Paid se pehle wale phones sirf apna bill dekhte hain, card dobara scan karne pe bhi.
- **R1-7** Restaurant ka din band ho, ya branch ne QR off kiya ho: page saaf bataye. QR off: "Order taker se order karein". Pehle se bheja order aur bill phir bhi dikhe.

**Mukammal jab:** Ali scan se menu tak 2 tap mein pohanche (naam aur log chhor ke); T7 ka QR kabhi T8 na khole; scan karke chale jane se map pe T7 free rahe.

### QR-2. Menu

**Story:** Guest ke taur pe main poora menu, tasveer, price aur apni zaban mein dekhna chahta hoon.

**Misaal:** Mutton handi, photo, 10 second ki video, Rs 1,600. Sara Urdu chunti hai; Ali ka phone English hi rehta hai.

- **R2-1** Wohi items, variants (Half / Full), options, deals aur prices jo order taker ko is branch mein milte hain. Alag menu nahi.
- **R2-2** Zaban har phone ki apni: English ya Urdu. Dish ka naam jaisa owner ne likha.
- **R2-3** Photo aur video optional. Na ho to card phir bhi poora. Video teen jagah (D-37): "Aaj ki khaas" khud chalti hai, baghair awaz; dish ke page aur intezar ki screen pe dabane se.
- **R2-4** Khatam, band (Off), ya waqt se bahar item nazar aaye magar dab na sake: "Khatam", "7 baje se".
- **R2-5** Kg wala item: "Rs 2,400 / kg · qeemat wazan ke baad". Guest andaza wazan chunta hai (½, 1, 2 kg); kitchen ko wohi dikhe. Asal wazan staff likhta hai, bill usi pe. (D-33)
- **R2-6** Item ka time sirf jab owner ne on kiya ho (R12-1). Ye **is waqt** ka andaza hai: pakne ka waqt aur kitchen ki line, 5 minute tak gol. Kitchen ka hisaab na mile to time nahi dikhta.
- **R2-8** "Kitne logon ke liye" (maslan 2 – 3) owner item pe likhta hai; na likhe to nahi dikhta.
- **R2-9** Do template, A aur C; maloomat aur rules dono mein ek jaise (D-35).
- **R2-10** Qeemat chhoti, "Rs" ke baghair; page pe likha ho: "Qeematen rupay mein", aur tax ya service charge alag ho to wo bhi. Menu pe cart ka jor nahi, sirf ginti (D-38). Koi bhi cheez qeemat dikhaye baghair add nahi hoti.
- **R2-11** Size pe pehle "kitne logon ke liye", phir qeemat. Menu pe sab se sasta size: "1,150 se shuru". Koi size pehle se chuna hua nahi. "3 log hon to ek ke 720" sirf jab owner ne logon ki ginti likhi ho.
- **R2-12** "Aaj sab se zyada mangwayi gayi" sirf asal ginti se: aaj kam az kam 10, sab se upar wali ek cheez, un categories mein se jo owner chune (roti, paani bahar; O-2). Hataya hua order ginti mein nahi. Haath se nahi lagta.
- **R2-7** Har line pe note: owner ke tayar chips dono zabanon mein ("Kam mirch", "Nuts allergy"), aur khula note 80 harf tak. Note kitchen tak **hamesha parhne layak** pohanche, Urdu mein bhi, printer wale station pe bhi. Allergy chip order taker ko bhi dikhe.

**Mukammal jab:** hub ki price aur guest ki price har item pe ek ho; item khatam hone ke baad phones pe 5 second mein "Khatam"; bina photo wale menu mein koi khali dabba na ho.

### QR-3. Ek table, ek live cart

**Story:** Doston ke sath baithe guest ke taur pe main dekhna chahta hoon ke kaun kya daal raha hai, taake cheez do dafa na aaye.

**Misaal:** Ali 1 karahi daalta hai. Sara ke phone pe foran "Ali ne 1 Chicken karahi daali". Sara 2 naan hatati hai: "Sara ne 2 naan hataye".

- **R3-1** Cart hub pe hai, table ka ek. Har phone wohi dekhta hai.
- **R3-2** Koi bhi kisi ki cheez badal sakta hai. Har line pe daalne wale ka naam, aur aakhri tabdeeli.
- **R3-3** Do log ek sath naan +1 karein to 2 barhein, ek nahi. Ek ne line hata di aur doosra +1 kare: line wapis 1 se aaye.
- **R3-4** Joined tables (T7 + T8) ka ek hi cart, kisi bhi QR se. Join: sab phones ek dafa dobara scan karein, apni daali hui cheezein sath aati hain (D-47). Table move: jis visit ka order ja chuka, us ke phones sath jate hain. Alag karna: phones aur cart asal visit ke sath, doosri table wale naya scan karein. Refresh visit ke peeche jata hai, naya scan card ke peeche.
- **R3-5** Free table ka chhora hua cart aur us ke phones 15 minute baad khatam. Is dauran staff ko tile pe "2 phones chun rahe hain".
- **R3-6** Cart mein cheez khatam ho jaye to line pe foran "Khatam"; baqi cart bheja ja sake.
- **R3-7** Order taker ka tablet wala adhoora order alag rehta hai, guest ke cart mein nahi milta.
- **R3-8** Order se pehle wala cart kabhi kisi doosri party ke bill se na jure: T3 ki party T7 pe laayi jaye to T7 ke purane phones ko dobara scan karna hota hai. Order taker khud T7 khole aur wahan phones pehle se chun rahe hon to tablet poochta hai "wohi mehman hain?".
- **R3-9** Cart mein 40 lines tak; us ke baad "Pehle ye bhej dein".

**Mukammal jab:** 6 phones ek sath 100 tabdeeliyan karein aur sab pe ek hi cart ho; tabdeeli 1 second mein doosre phone pe nazar aaye.

### QR-4. Kitchen bhejna

**Story:** Guest ke taur pe main order khud bhejna chahta hoon aur pakka jaan-na chahta hoon ke wo gaya ya nahi.

**Misaal:** Ali Send dabata hai. Popup: "Table 7 ke liye bhej rahe hain", 1 karahi (Ali), 6 naan (Sara), is order ka total cash Rs 2,592, card Rs 2,520, "Kitchen mein jane ke baad sirf staff hata sakta hai. Pakna shuru ho gaya to cancel nahi hoga." Bhejein. 5 second Undo, phir "Order mil gaya".

- **R4-1** Popup har dafa (D-24). Owner ise off kar sakta hai (R12-1).
- **R4-2** Popup mein sab ki cheezein naam ke sath. Koi doosra abhi chun raha ho to "Sara abhi chun rahi hai". Rokta nahi.
- **R4-3** Koi bhi bhej sakta hai. Do log ek sath dabayen: ek hi order, doosre ko "Ali ne bhej diya".
- **R4-4** Send pe hub jaanch karta hai, phir 5 second Undo. Us dauran cart band. 5 second baad dobara jaanch: sab theek to order jata hai, Ali ka phone band ho tab bhi. Baqi surtein neeche ki list mein.
- **R4-5** Seedha kitchen. Koi confirm nahi, koi rupee ki had nahi (D-21).
- **R4-6** "Drinks pehle" ya "Sab sath": order taker wala chunao. Default owner ka.
- **R4-7** "Order mil gaya" sirf hub ke pakka karne ke baad. Wi-Fi jaye to "bhej rahe hain"; wapis aate hi asal haal. Hub band ho kar chale to 5 second wala order **nahi** jata, cart wapis khulta hai.
- **R4-8** Bhejte waqt koi cheez khatam ho chuki ho: kuch na jaye, "Raita khatam ho gaya, baqi bhejein?" Ek tap mein baqi jaye.
- **R4-9** Popup ka total "is order ka total" hai, hub se, "Rs" ke sath aur saaf (D-40): har payment tareeqe ka jahan farq ho, service charge aur tax samet; kg wali cheez alag likhi ho.
- **R4-10** Bill mangne ke baad bhi order ho sakta hai, Paid hone tak (D-23). Paid ke baad Send band: "Order taker ko bulayein". Order taker Paid ke baad naya order de to naya bill banta hai; purane phones sirf purana bill dekhte hain, Send ke liye dobara scan (O-1).

Undo ke 5 second mein kuch badal jaye:

| Kya hua | Natija |
|---|---|
| Undo dabaya | Kuch nahi jata, cart jaisa tha |
| Cheez khatam ho gayi | Kuch nahi jata, cart khulta hai, sab phones pe "Nahi gaya: raita khatam", order taker ko "T7 ka order nahi gaya" |
| Price badal gayi | Kuch nahi jata, naya total dikhe aur dobara poocha jaye |
| Bill Paid, din band, ya QR off | Kuch nahi jata, wajah likhi aaye |
| Table move ya join | Order nayi jagah ke bill mein jata hai |
| Hub band ho kar chala | Kuch nahi jata, cart wapis |


**Mukammal jab:** Send ko 10 dafa tez dabane se ek order bane; Send ke beech Wi-Fi kaatne pe na order ghayab ho na do dafa jaye; Send se bill utna hi barhe jitna popup mein tha (usi payment tareeqe pe, rounding ke ek qadam ke andar); upar ki list ka har khana test ho.

### QR-5. Status

**Story:** Guest ke taur pe main dekhna chahta hoon ke khana kahan tak pohancha.

**Misaal:** Karahi "Pak rahi hai", Pepsi "Counter se aa rahi hai", naan "Order mil gaya".

- **R5-1** Har line: Baari mein → Pak raha hai → Tayyar → Aa gaya. Sirf staff ke asal tap se. System ka apna andaza ("khud done", "khud served") guest ko "Tayyar" ya "Aa gaya" ban kar nahi dikhta. Counter ya zone ki cheez: "Counter se aa rahi hai". Jis station pe sirf printer ho: "Kitchen mein", jab tak Pass ya serve ka tap na ho.
- **R5-9** Status screen pe koi rakam nahi, sirf "Bill" ka lafz, hamesha maujood (D-39).
- **R5-10** Sab kuch serve ho jaye: "Mazay se khayein", neeche zyada se zyada 2 cheezein dobara mangwane ko aur 1 meethi cheez (owner chunta hai), har ek apni qeemat ke sath. "Bill mangwayein" wahin, saaf button.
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
- **R7-2** Cart mein ek waqt mein ek suggestion (serve ke baad wali screen: R5-10). "Nahi" pe is visit mein dobara nahi. Pehle se cart ya order mein ho to nahi. Khatam ho to nahi.
- **R7-3** Suggestion Send ko kabhi na roke.
- **R7-4** "Aaj ki khaas": 6 tak items, din aur waqt ke sath. Is ka aur R7-1 ka owner screen naya kaam hai: aaj code mein sirf khali table hai.
- **R7-5** Owner ko ginti: kitni dafa dikhi, li gayi, kitne rupay. Hataye hue items ginti se bahar.

**Mukammal jab:** owner karahi → 4 naan lagaye, guest le, aur report mein 1 dikhi, 1 li, Rs 160 aaye.

### QR-8. Shortcuts

**Story:** Guest ke taur pe main ek tap mein paani ya roti mangwana chahta hoon.

**Misaal:** "Paani" → order taker ko "T7 · Paani". "Roti ×4" → cart, popup, kitchen, Rs 160 bill mein.

- **R8-1** Owner khud banata hai, har branch mein 8 tak: naam (English, Urdu), nishan, qism.
- **R8-2** **Bulana** (muft): sirf khabar. **Order:** menu ka item, cart ke zariye, bill mein.
- **R8-3** Wohi "Bulana" 5 minute mein dobara: nayi khabar nahi, "Bula liya, 2 minute pehle". "Paani" ke baad "Safai" alag khabar hai.
- **R8-4** Order se pehle, free table pe bhi chale. Khabar: table ka assigned order taker, wo na ho to floor ke order takers, wo bhi na hon to manager.
- **R8-5** Staff "Ho gaya" kare to phone pe "Ho gaya".

**Mukammal jab:** "Paani" bill mein kabhi na aaye; "Roti" hamesha aaye; 10 dafa dabane pe tablet ek dafa baje.

### QR-9. Bill

**Story:** Guest ke taur pe main apna bill dekhna, sambhalna aur phone se mangna chahta hoon.

**Misaal:** Bill: cash Rs 2,765, card Rs 2,688. Sara "Card" chunti hai: "T7 · Bill · Card · Rs 2,688" order taker aur cashier dono ko.

- **R9-1** Rakam hub ke bill se, wohi jo cashier dekhta hai: discount, service charge, tax. Phone hisaab nahi karta.
- **R9-2** Har payment tareeqe ka total alag, sirf jab farq ho. Tax off ho to tax ki line nahi (D-29). Ek se zyada bill hon to alag alag.
- **R9-3** "Bill mangwao": branch ke chalu tareeqon mein se ek chuno (Cash, Card …). Sirf khabar; payment cashier hi darj karta hai. Badla ja sakta hai, aakhri wala chalta hai.
- **R9-4** "Sara ne daala: Rs 640": jis ne jitni ginti barhayi us ke naam, tax se pehle. Ye bill ki taqseem nahi, aur page yehi likhe. Discount ho to ye hissa na dikhe.
- **R9-5** PDF. Paid se pehle "PROVISIONAL - NOT A TAX INVOICE". Paid ke baad "COPY", invoice number ke sath. Staff ke naam aur buyer ka tax number kabhi nahi. (D-34)
- **R9-6** Paid ke baad 2 ghante tak bill aur PDF khule, sirf un phones pe jo Paid se pehle visit mein the, restaurant ke Wi-Fi pe. Bill dobara khule to naya haal dikhe. Page yaad dilaye: "Jane se pehle download kar lein".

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

- **R11-1** Khud baithi table ka holder: us table ka assigned order taker. Wo na ho ya sign in na ho: us floor ke sab order takers ko khabar, jo pehle "Main dekhta hoon" dabaye wo holder. Tab tak table "Kisi ki nahi", order phir bhi jata hai, aur manager us pe sab kar sakta hai.
- **R11-2** Har round pe "QR" aur bhejne wale ka naam. Hisaab aur audit mein order guest ka likha jaye, kisi order taker ke naam nahi.
- **R11-3** Order taker ka menu khula ho to bhi guest ka order jaye. Dono ek sath free T7 pe bhejein: dono usi ek bill mein. Order taker ko "Ali 7 cheezein mangwa chuka hai, us mein daalein?", us ka cart zaya nahi.
- **R11-4** Hatana aaj ke rules se: slip chhapne se pehle order taker; baad mein manager ki OK; pak chuka to manager, aur khana stock mein ja sakta hai (D-16, D-19). Nayi wajah: "QR ghalat order".
- **R11-5** Kitchen screen aur slip pe aam round, sath "QR". Guest ka naam slip pe nahi.
- **R11-6** Bulana, bill, "saaf karo" aur QR order ek hi "Needs you" list mein.
- **R11-7** Order taker visit se koi phone hata sake. Ye tanbeeh hai, rok nahi: wo dobara scan kar sakta hai. Rok ke liye order taker us table ka QR band kare; Clean pe khud khatam (D-45).
- **R11-8** Staff ne bheji hui cheez hata di: guest ke phone pe foran "Raita nahi ban saka, bill se hata diya".

**Mukammal jab:** QR round aur order taker ka round kitchen, bill aur din ke hisaab mein ek jaise chalein; bina assigned order taker wali table ka order bhi kitchen pohanche.

---

## C. Owner

### QR-12. Settings aur table cards

- **R12-1** Har branch: QR on / off; popup; item ka time; promise time; status; phone pe bill aur PDF. Shuru mein: QR off, item time off, promise time off, baqi on, template A.
- **R12-2** QR off karte hi naye order band. Cart ki cheezein bheji nahi jatin, Undo wala order bhi nahi. Bheje hue order aur bill chalte rahein.
- **R12-3** Table cards ki print: table ka naam, Wi-Fi QR, menu QR, do line hidayat, dono zabanein. Ek table ya sab.
- **R12-4** Ek table ka QR badla ja sake (card chori ho jaye). Purana foran band.
- **R12-5** Photo aur video ki size ki had; bari file pe saaf paigham. Hub tak pohanchne ke baad internet ke baghair bhi dikhein.
- **R12-6** Din band karte waqt: Send band, Undo wale order wapis, khule cart khatam. Cart din band hone ko na roke.

**Misaal:** Owner "Rooftop" ki 20 tables ke cards ek sath print karta hai.

**Mukammal jab:** nayi branch bina code badle QR chala le; har setting badalne ke 2 minute mein phones pe asar ho (internet chalta ho).

---

## D. Network

### QR-13. Guest sirf guest page tak

**Misaal:** Guest Wi-Fi pe baitha phone cashier ka address kholta hai: kuch nahi khulta.

- **R13-1** Guest page ka alag raasta (port). Staff ka raasta guest Wi-Fi se band, router pe bhi aur hub pe bhi.
- **R13-2** Page sirf: menu, apni visit ka cart, order, status, bill, bulana. Doosri table, staff ke naam, phone number, cost, sales kabhi nahi.
- **R13-3** Bohat zyada chhupi requests bhejne wala phone rukta hai; aam guest ko kabhi pata na chale.
- **R13-4** Staff ka kaam pehle: guests ka rush cashier aur kitchen ko sust na kare.
- **R13-5** 4 floor aur 350 logon ke liye: 200 phones ek sath. Aaj ka likha guest raasta sirf status page ke liye tha aur is ke liye chhota hai; naya version pehla kaam hai.
- **R13-6** Hub dobara chal raha ho: phone "Ek minute" dikhaye aur khud wapis jure. Cart ka zyada se zyada aakhri 1 second zaya ho.

**Mukammal jab:** asli router pe guest Wi-Fi se staff ka har address band mile; 200 phones chalte hue cashier ka Paid aur order taker ka Send 200 phones ke sath 1.2 guna se zyada sust na hon (p95, pilot PC pe); 1 point aur 10 phones ka test ek floor pe pass ho.

---

## Banane ki tarteeb (phase 1 ke andar)

1. Guest ka raasta (QR-13), scan, menu photo ke sath, cart, Send, status, staff side, bill screen pe, bulana, settings.
2. Suggestions, "Aaj ki khaas", video, PDF, naam wala jor.

Sab phase 1 hai. Tarteeb sirf is liye ke hissa 1 akela bhi chal sake.

## Phase 1 mein nahi

Phone se payment, takeaway / parking / delivery QR, ghar se order, AI, khud lagne wala discount, rush / stock / munafe wali policy, Urdu dish names, bill ki asal taqseem phone se.
