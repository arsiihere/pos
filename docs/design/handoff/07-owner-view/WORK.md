# 07 · Owner View · How the owner really checks the business (Phase 2)

This file maps the owner's moments and what each one forces on the design. It is research only: no frames and no spec changes. Each moment states what the owner wants, what gets in the way, and what the design must do. "Spec" marks where v0.9.1 / v0.9.2 already covers it; "→ P3" marks a Phase 3 idea.

## 1. The moments

| # | Moment | Time / place | Hands, eyes, attention | Question in his head | What the screen must do |
|---|---|---|---|---|---|
| W-1 | **Car glance** | Stopped at a signal, or as a passenger; any time | One hand. Sun glare. 5–10 s. Patchy 4G | "Sab theek hai?" | The first screen answers without a scroll: Sales so far vs usual, and how many things need him. Large type, high contrast, no chart needed to get the answer. The last view stays on screen with "As of" while it reloads; never a blank spinner. |
| W-2 | **Between prayers** | Zuhr ~12:30–13:30 (**Friday Jummah 13:00–14:00 sits inside the lunch rush**), Asr, Maghrib, Isha | Short windows, phone out of the pocket | "Lunch kaisa ja raha hai?" | Friday is its own weekday in the baseline (spec OQ-4), so a Jummah dip never reads as a bad day. Comparing by clock hour (v0.9.2) makes "by 1:30 PM" mean 1:30 PM. |
| W-3 | **At a wedding / out at night** | 20:00–23:30: the dinner rush, the owner away | One hand, low brightness, people around, 20 s. Doesn't want staff names on a big screen in a crowd | "Dinner chal raha hai? Koi masla?" | Dark mode works (tokens have it). Headline first; names only one tap down. Not live must be obvious: at night a stale 8 PM figure would look like a dead dinner. |
| W-4 | **Night check after closing** | 00:00–01:30, after the day report; in bed | Two hands, time to read, Urdu | "Aaj ka din kaisa raha? Kisne kya kiya?" | Home shows the just-closed day as **Closed · 12 Dec · DR-0214** with whole-day deltas. The Leakage tab is read here, so this is where evidence depth matters. → P3 night summary card (07d later). |
| W-5 | **Morning 9 AM** | Breakfast rush since 07:00 | Glance | "Kal kaisa tha? Aaj shuru kaisa hua?" | ON-3: a Yesterday card on top while today is new or quiet. Journey 1 = 1 tap. |
| W-6 | **Distrust: "kisne discount diya?"** | Any time, often after a WhatsApp from someone | Focused, angry, wants a name | "Kisne diya, kisne approve kiya, kis bill pe, kitna?" | Every leak row names the requester **and** the approver. Every discount has an approver (OA-7), so a missing approver is itself a flag. The owner may distrust the **manager** too: approver = manager is the pattern to see. No ranking (§0). Per-person figures sit in a fixed order beside the team median at most. |
| W-7 | **WhatsApp screenshot to the manager** | Right after W-6 | Screenshot, crop, send | "Ye dekho, jawab do" | Today the share **is** a screenshot. Every card must carry enough context to screenshot on its own: **branch · date / DR number · "As of" time · the figure · who**. Without the date, a screenshot sent the next morning is ambiguous. Privacy holds by construction (OQ-6 labels), so a screenshot can't leak a plate or a phone. → P3: a "Send to manager" image built from the same fields. |
| W-8 | **Comparing with last Friday / last Eid** | Weekly; around Eid | — | "Pichle Friday se kam kyun?" | Spec: "vs usual Friday (4 Fridays)". **Eid and Ramadan are not in the baseline**: see §2. |
| W-9 | **Father and son, one login** | Both phones signed in as the same owner user | Different reading styles: father Urdu-first with headline numbers; son English, tables | — | Language is per device (02b-tk S-13), so each phone keeps its own. The remembered branch is per device. No "who looked at what" exists or is needed. The Home default must work for the less-technical reader. |
| W-10 | **Branch manager on the hub page** | 23:00 before day close, on the restaurant PC (1366–1920) or his phone on Wi-Fi | Two hands, time | "Aaj ke numbers sahi hain? Owner ko kya dikhega?" | He sees exactly what the owner sees for his branch (R5). He is often the **approver** in the leakage he is reading. OQ-2 lets `view-reports` see it all, which is fine: transparency deters. He never sees other branches (hub = one branch). Reset owner sync is his only action (`close-business-day`). |
| W-11 | **A new branch, first 2 weeks** | Opening month | Anxious owner, checks often | "Chal rahi hai ya nahi?" | "Not enough history yet" everywhere a delta would be. → P3: compare with his other branches' same weekday, or with the branch's own first days, instead of a blank. |
| W-12 | **Hub offline / power cut** | Load-shedding, an internet drop | — | "Numbers ruk kyun gaye?" | "Not live · Hub offline since 9:12 PM" in the header, on every tab, and on the All branches card. The figures stay, marked "As of 9:12 PM", never zeroed. Cloud-unreachable (the phone's own internet) shows a different banner (INHERITED S-5). |

## 2. Ramadan at launch (needs your eye)

- Pakistan's first fast is expected **8 or 9 Feb 2027**, and Eid-ul-Fitr **9–11 Mar 2027** (Daily Pakistan, 8 Nov 2026; Wego). **The 14 Feb launch is about day 6 of Ramadan.**
- Arif Chatkhara's rushes (breakfast 07:00–13:00, lunch, dinner) will look different for the first ~3½ weeks. Iftar ≈ 17:45 in Lahore. There may be a sehri service and no breakfast rush.
- **Baseline effect:**
  - Launch to about 7 Mar: below 2 same weekdays → "Not enough history yet". From week 3, "usual Friday" = Ramadan Fridays.
  - **After Eid** (mid-March), "usual Friday" compares normal Fridays with Ramadan Fridays for up to 4 weeks. Every delta reads as a big swing that means nothing.
  - **Eid days** (3 days, high or closed) poison that weekday's baseline for 4 weeks.
- **The design can't fix this alone** (OQ-4 is a ruling). It can:
  - say which dates the baseline used ("vs 4 Fridays: 19 Feb – 12 Mar");
  - mark a baseline date as Ramadan or Eid. → P3; needs a spec row; touches OQ-4.

## 2b. Owner answers, 12 Dec (Phase 2 questions)

| # | Question | Answer | Effect |
|---|---|---|---|
| PA-1 | How does the father want the answer? | "Do what is best" | Default = **one line (Urdu on an Urdu device) + 4 big numbers on the first screen**; tables below the fold. This serves the less-technical reader without hiding anything from the son (W-9). |
| PA-2 | Lakh or desk grouping? | "Standard: show million etc." | Every figure uses the desk's international grouping (**Rs 182,400**). Short forms (the one line, the All branches total, chart axes) use **K / million** ("Rs 1.82 million"; in Urdu "1.82 ملین", digits LTR). No lakh anywhere, in Urdu too. |
| PA-3 | Who opens the hub page? | Branch manager, and the owner's son at the branch | The hub page serves two readers. The manager at 23:00 (desk 1366–1920 or his phone) reads what the owner will see. The son reads it like the owner app, on Wi-Fi. Same screens (R5). The head cashier is not a reader, so no extra privacy layer is needed. |
| PA-4 | Ramadan / Eid in the baseline | Show which dates "usual" used, and mark Ramadan / Eid | UI: "vs 4 Fridays · 19 Feb – 12 Mar · 3 in Ramadan". This needs (a) the baseline dates in compose's output and (b) a Ramadan / Eid date marker. Both are spec rows (GAPS). The OQ-4 maths is unchanged. |

## 3. What this means for the design (feeds Phase 3 / 4)

1. **The headline is a sentence, then numbers.** The owner's question is always yes/no plus "how much": "Aaj ab tak Rs 1,82,400 · aam Friday se 12% zyada · 2 cheezein dekhni hain."
2. **Self-contained cards for screenshots**: branch, date / DR, As of on every card a screenshot could crop.
3. **Names one tap down**, not on the first screen (wedding privacy, a crowd around).
4. **Stale data must look stale**: a dimmed figure with "As of 9:12 PM". Not live is never only a badge in a corner.
5. **The baseline must say what "usual" means** (which dates), so Ramadan / Eid swings are explainable.
6. **Evidence depth is for the night check and the hub manager.** The car glance never needs it.
7. **One default for the less-technical reader**; the tables are there for whoever scrolls.
