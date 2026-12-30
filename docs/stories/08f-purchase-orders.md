# Purchase order module: stories and rules

28 December 2026

## Ek nazar mein

System bataye kya, kitna aur kis vendor se mangwana hai. Order kabhi bhi ban sakta hai, aur jo bhi maal aaye us ka order record mein ho, chahe pehle bana ho ya baad mein.

1. **Hisaab:** kal ki andazan sale aur recipes se zaroorat nikle. Jin cheezon ki recipe nahi, un ki kam se kam aur zyada se zyada hadd se.
2. **Ghatao:** jo para hai aur jo raaste mein hai, wo nikal jaye.
3. **Baanto:** har vendor ka apna order bane.
4. **Bhejo:** print, ya WhatsApp mein paste.
5. **Milao:** maal aaye to order saamne ho, farq foran nazar aaye.
6. **Seekho:** kaunsa vendor sasta, poora aur saaf maal deta hai.

Teen cheezein isay aam purchase order se behtar banati hain:

- **Raaste wala maal gina jata hai**, is liye ek cheez do dafa nahi mangwai jati.
- **Zaroorat se zyada para maal** rupay mein dikhta hai, misaal freezer mein phansa hua gosht.
- **Vendor ka asli rate** dikhta hai, kharab maal nikal kar.

## Faislay

**Ho chuke (28 December 2026):**

- Vendor item se nahi, delivery se jurta hai. “Garam masala” ek hi item rahe, chahe paanch vendors se aaye.
- Har item pe vendors ki pehli pasand owner chune. System khud sasta vendor nahi chunega.
- Receive pe quality ka ek tap: theek ya kharab.
- Order pe pichla rate likha ho, taake vendor zyada maange to pata chale.
- Haq screen se milta hai, role se nahi. Koi item, vendor ya tareeqa code mein nahi likha jayega.
- Order kabhi bhi ban sakta hai: raat ko, din mein, ya maal aane ke baad. Vendor list se chuna jaye ya wahin naya likha jaye.
- Jo bhi maal aaye us ka order record mein ho. Petty cash se aaya ho to wo kharcha baad mein us order se jor diya jaye.
- Kam maal aaye to baqi khula rahe, baad mein aa kar bhara ja sake, aur jo kabhi na aaya wo bhi nazar aaye.
- Bare order pe approval ek setting hai, shuru mein band.
- Kal ki sale ka andaza pichle hafte ke isi din ki sale se khud bhara aaye, aur manager badal sake. Misaal: pichle Somwar 60 karahi, to is Somwar 60.
- Ehtiyat 10% ho, aur har item pe badli ja sake. Misaal: 40 kg ki zaroorat pe 44 kg.

## Stories

Teen hisse hain. Har hissa akela bhi kaam ka hai, aur agla tab shuru ho jab pehla `main` mein ho.

### Hissa A: order banana aur bhejna

**PO-1. Item ke vendors.** Owner ke taur pe main har item ke vendors aur un ki tarteeb rakhna chahta hoon.

- Mukammal jab: garam masala pe C pehla, A doosra ho. Har vendor pe packing (5 kg ka packet), pichla rate aur maal aane ka waqt likha ho. Order ya receive ke dauran naya vendor sirf naam likh kar ban jaye, aur list mein khud aa jaye. Milta julta naam pehle se ho to system pehle wahi dikhaye.

**PO-2. Ginti ka waqfa (N-7).** Owner ke taur pe main chawal hafte mein ek baar aur chicken roz ginna chahta hoon.

- Mukammal jab: hafte wali item sirf apne din ki ginti mein aaye. Us din na gini jaye to order pe likha ho “ginti 9 din purani”.

**PO-3. Recipe se zaroorat.** Manager ke taur pe main kal ki sale dekhoon aur system bataye kitna kachcha maal chahiye.

- Mukammal jab: 60 karahi × 0.5 kg aur 40 biryani × 0.25 kg se 40 kg chicken bane. 4 kg ehtiyat, 20 kg para hua, to order **24 kg**. Marinated chicken pari ho to us ka kachcha hissa bhi nikal jaye.

**PO-4. Hadd se zaroorat.** Store keeper ke taur pe main masale, tel aur tissue jaisi cheezein kam se kam aur zyada se zyada hadd pe chalana chahta hoon.

- Mukammal jab: garam masala ki hadd 5 aur 20 kg ho. 4 kg para ho aur kuch raaste mein na ho, to order **16 kg**.

**PO-5. Raaste wala maal.** Manager ke taur pe main nahi chahta ke ek cheez do dafa mangwai jaye.

- Mukammal jab: 4 kg para ho aur 6 kg raaste mein, to kul 10 kg hadd se upar hai aur order **0** bane. Aaj ke tareeqe se 16 kg banta, yani 6 kg zyada, Rs 1,840 ke rate pe Rs 11,040 phansa hua.

**PO-6. Vendors mein baantna.** Manager ke taur pe main 20 kg ko do vendors mein baantna chahta hoon.

- Mukammal jab: C se 12 kg Rs 1,700 pe aur A se 8 kg Rs 1,800 pe, kul **Rs 34,800**. Miqdar vendor ki packing ke hisaab se upar round ho, aur system ka number aur manager ka number dono nazar aayein.

**PO-7. Bhejna.** Manager ke taur pe main har vendor ka order print ya WhatsApp karna chahta hoon.

- Mukammal jab: ek vendor ki ek parchi bane, Urdu ya English mein, item, miqdar, rate aur din ke sath. Net na ho to print chale. Bhejne ke baad order band ho jaye; badalna ho to naya version bane aur purana record mein rahe.

### Hissa B: maal ko order se milana

**PO-8. Order saamne rakh kar receive.** *(Badla 2026-12-29, owner: lene wala wazan khud likhta hai; mangwaya hua wazan pehle se nahi likha hota, farq likhne ke baad dikhta hai; branch setting se purana tareeqa. Spec 15 O-18a.)* Store keeper ke taur pe main order kholoon aur sirf farq likhoon.

- Mukammal jab: C ka 12 kg ka order khule, 11 kg aur Rs 1,750 likha jaye. Screen kahe “1 kg kam, rate Rs 50 zyada, **Rs 550 ka farq**”. Order pehle se na ho to PO-14 chale.

**PO-9. Baqi maal.** Manager ke taur pe main dekhna chahta hoon ke kitna mangwaya tha, kitna aaya aur kitna kabhi nahi aaya.

- Mukammal jab: 12 kg mangwaya, aaj 7 kg aaya. Order khud “5 kg baqi” pe khula rahe, naye din ke sath.
- Kal 3 kg aaye to usi order mein bhara jaye, baqi 2 kg.
- 2 kg na aane hon to order band ho, wajah ke sath: vendor ke paas nahi tha, doosri jagah se le liya, ya ab nahi chahiye. Record mein hamesha “mangwaya 12, aaya 10, nahi aaya 2” rahe.
- 12 ki jagah 13 kg aaye to “1 kg zyada” likha aaye. Order ke ilawa koi aur cheez aaye to wo usi receive mein alag line bane.
- Ek list ho: “jo mangwaya tha aur nahi aaya”, vendor aur din ke hisaab se.

**PO-10. Quality.** Store keeper ke taur pe main kharab maal alag likhna chahta hoon.

- Mukammal jab: 4 kg mein se 1 kg “kharab, wapas” ho, to stock mein 3 kg jaye. Khate mein raqam sirf 3 kg ki ho, aur agar vendor ne poore paisay liye to ye bhi likha ja sake.

**PO-14. Baad ka order.** Store keeper ke taur pe main wo maal bhi likhna chahta hoon jis ka order pehle nahi bana tha.

- Mukammal jab: din mein tamatar khatam hue aur larka 5 kg le aaya. Main sirf receive likhoon, aur system us ka order khud bana de, nishan ke sath: “baad mein bana”. Alag se order bharna na pare.
- Owner ko dikhe ke hafte mein kitna maal baghair pehle order ke aaya, misaal 50 mein se 12.

**PO-15. Petty cash se jorna.** Manager ke taur pe main petty cash se aaya hua maal us ke order se jorna chahta hoon, chahe agle din.

- Mukammal jab: Rs 3,000 larke ko diye. Us ne Rs 1,000 ke tamatar aur Rs 1,600 ka lehsan liya, Rs 400 wapas kiye. Rs 2,600 ka kharcha dono orders se jure, aur kuch baqi na rahe.
- Rs 10,000 ke order mein Rs 4,000 petty cash se diye hon to vendor ke khate mein sirf Rs 6,000 rahe.
- Do list hon: maal wala petty cash jis ka order nahi jura, aur wo order jis ki payment ka pata nahi. Jorna lazmi nahi, magar bhoola hua nazar aaye.
- Ghalat jur jaye to khola ja sake, aur record rahe ke kis ne khola.

### Hissa C: seekhna

**PO-11. Vendors ka muqabla.** Owner ke taur pe main dekhna chahta hoon ke ek item pe kaunsa vendor asal mein sasta hai.

- Mukammal jab: neeche wali table owner app mein aaye, 30 din ki.

| Vendor | Aaya | Rate | Kharab, paisay wapas nahi | Asli rate |
| --- | --- | --- | --- | --- |
| A | 10 kg | Rs 1,800 | 0 kg | Rs 1,800 |
| B | 6 kg | Rs 2,000 | 0 kg | Rs 2,000 |
| C | 4 kg | Rs 1,700 | 1 kg | **Rs 2,267** |

C sab se sasta lagta hai, asal mein sab se mehnga hai. Sath mein ye bhi ho: kitni dafa kam aaya aur kitni dafa late.

**PO-12. Zyada para maal.** Owner ke taur pe main dekhna chahta hoon ke kitna paisa freezer mein phansa hai.

- Mukammal jab: 60 kg mutton para ho, roz 6 kg lagta ho aur hadd 3 din ki ho. App kahe “10 din ka maal, 42 kg zyada, Rs 2,000 pe **Rs 84,000** phansa hua”, aur order 0 rahe.

**PO-13. Urgent order.** Manager ke taur pe main din mein ek cheez foran mangwana chahta hoon.

- Mukammal jab: ek item ka order teen tap mein bane. Kisi aur ne wohi cheez aaj mangwa li ho to pehle dikhaye: “6 kg, Bilal, 20 minute pehle”.

### Abhi nahi

- Khud ba khud order bhejna, ya vendor ka app mein jawab dena.
- AI ka andaza: kam se kam 4 hafte ka saaf data chahiye.
- Kai branches ka ek central order.

## Rules

**Order aur hisaab**

- R1. Order se stock, cost ya khata kabhi nahi badalta. Sirf receive se badalta hai.
- R2. Order pehle se na ho to bhi receive chale, aur order receive ke sath khud bane. Order kabhi kaam nahi rokta.
- R3. Recipe wali item: order = zaroorat + ehtiyat − para hua − raaste mein. Zero se kam ho to 0.
- R4. Hadd wali item: para hua + raaste mein agar kam se kam hadd ya us se neeche ho, to order = zyada se zyada hadd − (para hua + raaste mein). Warna 0.
- R5. Pehle zaroorat, phir baantna, phir packing pe upar round. Round sirf ek dafa, har vendor ki line pe.
- R6. “Para hua” = aakhri ginti + us ke baad receive − us ke baad recipes ka istemal − waste. Ginti ki umar sath likhi ho.
- R7. Jis dish ki recipe nahi, order pe us ka naam aaye: “In dishes ka maal shamil nahi”. Chup chaap kam order na bane.

**Raaste wala maal**

- R8. Sirf bheja hua aur abhi band na hua order raaste mein gina jaye. Draft nahi.
- R9. Order apne din pe na aaye to raaste mein **nahi** gina jaye, aur laal line aaye: “Aaya ya nahi?” Warna bhoola hua order maal khatam karwa dega.
- R10. Ek item do log mangwayein to doosre ko pehla order dikhe. Rok nahi, sirf khabar.

**Receive aur vendor**

- R11. Receive hua maal order ki line se jure, item ya jagah ke andaze se nahi. Ek order pe kai deliveries ho sakti hain.
- R12. Rate ki jaanch Phase 5 wali hi ho (T2-11). Doosri na banayi jaye.
- R13. Vendor Phase 7 ki supplier list se aaye. Order pe alag list na bane.
- R14. Wapas kiya hua maal stock mein kabhi na jaye. Phase 5 ka bill total aur khata usi ke mutabiq hon.
- R15. Vendor ka asli rate = diye hue paisay ÷ istemal ke qabil maal. System sirf dikhaye, vendor khud na badle.
- R16. Rate ka muqabla usi vendor ki pichli delivery se ho. Vendor badalne ko “mehnga hua” na kaha jaye.

**Baad ka order, petty cash aur baqi maal**

- R20. Module chalne ke baad har receive ka ek order ho. “Baad mein bana” order kabhi raaste mein nahi gina jaye, aur vendor ke “kam aaya” ya “late” hisaab mein bhi nahi.
- R21. Petty cash ka paisa drawer se pehle hi nikal chuka hai. Jorne se paisa dobara na nikle, khate mein udhaar na bane, aur report mein wohi raqam maal aur kharcha dono mein na gini jaye.
- R22. Ek petty cash kai orders se jur sakta hai, aur ek order kai payments se. Juri hui raqam na petty cash ke asal kharche se barhe, na order ke bill se.
- R23. Baqi maal apne naye din tak hi raaste mein gina jaye, phir R9 chale. Band karne pe wajah lazmi ho.
- R24. Band order pe baad mein maal aa jaye to receive na ruke: order dobara khule.

**Aam**

- R17. Sab kuch hub pe, net ke baghair chale. Order ka number hub de.
- R18. Approval sirf setting se, shuru mein band.
- R19. Dobara tap ya net tootne pe order ya receive do dafa na bane.

**Pehle chahiye:** Phase 5 (rate aur bill total), Phase 7 (supplier list), aur zyada bikne wali dishes ki recipes.

**Code mein kahan jurega:** recipe ka hisaab `packages/domain/src/inventory/costing.ts` ke `explodeUsage` (734) aur `explodeStockItem` (785) se. Vendor abhi sirf likha hua naam hai: `packages/events/src/events/inventory/GoodsReceived.v1.ts:26`.
