# 05-DESK hostile Chrome QA, round 1 (2026-11-29)

Run by a Claude in Chrome agent on the local `rush` kit (`lane-05/qa-local-setup`), against `module-02b-tk` @ 517391ff, on localhost.
Below: the agent's running log (steps as it went), then its report. Pasted verbatim by the cash-desk lead.

## Running log

I'll start by checking which state the kit is in and getting onto the devices. I'll use `localhost` instead of the LAN IP: it's the same machine, and entering the demo PINs is only safe on a local dev host.

Counter 1 is up on localhost. Signing in as Sana.

The `rush` scenario is loaded: 11 bills to pay and 14 paid today. I'll start with the money math on T9, the Chai bill.

Symbols are stripped and lowercase is upper-cased. Now 5 characters + Enter, which must be blocked.

Blocked at 5 characters. Note that a "Waiting: 1 new / Open inbox" toast now sits **on top of the Paid button**. Now Card declined, then retry.

Good guard. Confirming the decline.

Decline resets cleanly. Now cash on T9: pay less than due, then Enter.

Under is blocked, and the cash breakdown adds up (670 + 107.20 − 0.20 = 777). Now the typo case: 7,770 for 777.

The confirm appears. Now the mash attack: Enter ×3 while the dialog is up. A cashier slamming Enter must not end up accepting Rs 6,993 change.

Enter does nothing in the dialog: safe, but a keyboard-only cashier is stuck until they reach for the mouse. Trying Esc.

Focus is left on `<body>` with no focus trap in the dialog. Do keystrokes leak through to the amount behind it?

No leak. Fixing the amount, then the double-tap attack: Exact, then a rapid double-click on Paid.

Charged once: Paid today 14→15 and Still to pay down by exactly 777 (47,979 → 47,202). It auto-opens the next bill in 3 s. Checking where it lands.

T2: cash 3,630 × 1.16 = 4,210.80 → 4,211 ✓. Card 3,630 × 1.05 = **3,811.50**, shown as **3,812**. That's the second reproduction. I'll pay it by card to see what the record and slip store.

At this window width, "Chicken Karahi — **Full**" overflows onto the "6× Naan" row. Noting that layout overlap. Picking Card by click.

"Not paid — nothing was taken · Pick the card machine", but no machine picker is visible anywhere on this screen. Looking for it in the DOM.

There's no machine picker in the DOM at all. Retrying: first clicking Paid directly, then re-tapping the Card tile.

Reproduced 3/3: card can't be completed on Counter 1, and the error points to a picker that doesn't exist. Checking what the hub actually returned.

The hub returns **400** on `POST /commands/add-payment`. To get the request and response bodies, I'll wrap `fetch` with a read-only logger in this tab.

Opening Counter 2 in a second tab to check whether card works there (and later for the two-cashier tests).

Signing in on Counter 2 as Ali (a cashier with no open shift).

Counter 2 is offering Ali **"Use this drawer (Counter 1)"**, which is the drawer Sana's shift already holds. Reading that panel closely.

Attack 18 variant: Ali opens a shift on Counter 1's drawer while Sana's shift is open on it. This must be refused.

Ali's shift opened (200). Which drawer did it bind to?

The payload is just `as_drawer: true` for the Counter 2 device, so the "(Counter 1)" label is likely a **mislabel** of Counter 2's own drawer. Checking My shift to confirm.

Ali's shift reads **"Counter 1 drawer · started with Rs 5,000"**. Now checking Sana's shift on Counter 1 to see if two open shifts share one drawer.

780 × 1.16 = 904.80 → 905 ✓, card 819 ✓. The `/` shortcut didn't register here (focus was on the list after the click). Clicking Cash.

Change Rs 95 ✓. Side note: the **"Paid today" tab shows 0 on Counter 2** but 15 on Counter 1, so it is per-shift while labelled as "today". Paying.

The viewport keeps changing size under me, so my click hit Delete. Switching to element refs.

Hub admin has no Money trail. Checking the staff app's user menu on Counter 1.

No Money trail for a cashier, so it's probably a manager view. Opening Imran's phone (approver), which is also needed for the approval attacks.

Token 7: base 1,260 → cash 1,461.60 → 1,462 ✓, card 1,323 ✓.

Change Rs 538 ✓ (500+20+10+5+2+1). Re-reading Today so far.

"Live" report hasn't moved: still 16 bills and #7 still in "Open now". Waiting, then reloading.

Now the approval path. Imran's phone said it "can't approve money" because it's a "shared kiosk". Opening the requests from the phone.

Quick check with one **wrong PIN** first (staying well below the 5-attempt lockout), then the right one.

Wrong PIN rejected, with no remaining-attempts hint. Entering the correct PIN.

Void approved; T12 is now Rs 1,560 pre-tax. Expected on Counter 1: cash 1,560 × 1.16 = 1,809.60 → **1,810**, card **1,638**.

1,810 ✓. **Attack 13 (bill changes under the cashier):** I'll open T12 on Counter 1 with cash Rs 2,000 typed in, then add an item from Imran's phone (Take order), then press Paid on Counter 1.

Still stale after 5 s. Pressing Enter now, with the request logger re-armed.

The Money trail badge still says **0** after I approved the T12 void (Rs 1,100). Opening it.

Token 8: base 1,600, so wallet should be 1,680 ✓. Picking QR / wallet.

Paid is disabled without a reference. Trying Enter anyway, then paying with reference `TID777001`, which I'll reuse on a second bill.

Blocked ✓. Paying with `TID777001`.

The wallet tile shows **Rs 1,082** for 1,081.50 (F2, 4/4). Pay with the duplicate reference.

"Not received" happened on **one tap with no confirmation or PIN**, and there's no undo on the row. Did Token 8 come back to To pay on Counter 1?

**Token 8 didn't reopen.** It's not in To pay, Paid today is still 18, and Sana's "Card · my shift" still includes the Rs 1,680. Checking the day report after a pause, since it lags.

Attack 5: mixed payment on T7 (cash Rs 6,415; base 5,530, so card = 5,806.50).

"Part cash, part card" did nothing. Trying a direct click on it.

**"Part cash, part card" is dead** (2/2): no panel, no change. Meanwhile an **"URGENT · Reopen bill · from Imran"** toast appeared, probably the follow-up to "Not received" on Token 8. Opening it.

Re-splitting the remaining Rs 603 is allowed. The new shares are named "Person 1 / Person 2" again, which clashes with the Person 1 who already paid. Checking 3-way rounding.

The split dialog closed under a viewport shift; I'll come back to it if time allows. Attack 23, scanner junk in search: random text + Enter, then a `POSB:` code for an unknown bill.

No request was created, so the "R" didn't fire. Reproducing the hotkey leak once more with a clean "d" typed into the search box.

Inconclusive: focus wasn't in the box (Ctrl+A selected the whole page), and "ad" didn't open Discount this time. I'll log the hotkey leak as 1/1. Moving on to attack 15, petty cash.

Over-the-limit test: Supplies, then type "-5001" to probe both the negative sign and the Rs 5,000 limit.

Nothing registered, not even the digits. Locating the amount input by ref.

Good: it waits for Imran, and there's a **"Take back"** button. That finally sets up attack 14: Sana takes it back, then Imran tries to approve it anyway.

Opening the request on the phone first (dialog up), then Sana takes it back, then Imran presses Approve.

Pass: the phone flips live to "Withdrawn" and Approve is disabled. Now attack 16, staff advance to yourself.

"Sana — Not to yourself" is labelled. Clicking it anyway.

Sana can't be selected ✓. Over-the-cap test: Rs 5,001 to Ali.

Over the cap is blocked ✓. New attack: **advance to Imran, then Imran approves it on his own phone**. That's self-dealing. Rs 1,000.

Ali's "Paid today" now lists the whole day, and Token 8 is still listed as "Rs 1,680 Easypaisa" paid (more F27 evidence). I'll check the invoice sequence for gaps while I'm here.

Invoice QAS000014 is missing from Paid today. It's probably T11's split-1 invoice (Rs 1,462), which can't be found or reprinted from this list. I'll note it as a gap and switch Counter 2 to Urdu.

Urdu works overall: the layout mirrors and money stays LTR ("Rs 4,211"). Zooming into the Family 2 row, which looks clipped.

Expected isn't shown before counting ✓. "This shift → Card Rs 15,887" again includes wallets (F10, 3/3). Counting Rs 17,000 = 3 × 5,000 + 2 × 1,000.

Sana's panel still says **"Wallet payments to verify: 5 · Rs 7,172"**, including the Token 8 payment that was marked Not received. The manager screen says 4 · Rs 5,492. Pressing Count done.

The button says "show the difference", but it goes straight to an irreversible close-shift confirm. Closing.

"Count again" turns out to be a *reason* chip, not a recount, so blind-count integrity holds. The label is misleading, though. Closing the shift to the manager.

Sana's new shift opened (200). Also, the whole page has **scrolled up and the header bar is gone**, a layout glitch. Checking the manager's Shifts page to see which drawers the open shifts hold.

The manager screen shows **"Shift variance · Sana"**, another banned word. Opening Shifts.

The Urdu menu also says "فلوٹ" (float). Back to English, then Paid today → T13.

Return more than was bought: tapping + on Soft drink 5 times (4 were bought).

Capped at 4 ✓, and Rs 696 = 600 × 1.16 ✓. Down to 1 drink (expect Rs 174), reason, then Ask a manager.

Rs 174 ✓. Asking the manager, then approving on Imran's phone.

The return card doesn't say **which item** is coming back, only the amount and reason. Approving.

Header says "Paid · Rs 3,932", but the T13 list row and the bill's "Total in cash" still say **Rs 4,106**. Now return again: the cap must be 3 remaining drinks.

Capped at 3 ✓, and 450 × 1.16 = 522 ✓. The dialog subtitle still says "Cash Rs 4,106". Closing it and trying attack 10, Reopen, on T13.

Reopen after a partial return is a good edge case. The bill holds Rs 4,106 paid and Rs 174 refunded, so after reopening, the net due should be Rs 0. Requesting it ("Wrong cash / card").

Paid is disabled at Rs 0. Tapping Exact, then Paid.

**"Not paid — nothing was taken · Check the fields and try again."** A reopened bill with Rs 0 due can't be closed. Reading the hub's response.

Confirmed: the UI sends `add-payment` with `amount_minor: 0` instead of just closing the bill, and the hub rejects it (must be ≥ 1). Retrying once for the 2/2.

2/2: **a reopened bill with Rs 0 due can't be closed**, and it isn't in any list. Logging, then the day-close attack.

The sign-off card shows no counted/expected figures and none of Sana's reason, just "Rs -468". Approving.

Filling the first machine with Rs 2,846 and leaving the second empty, which should still block.

Both machines show "Extra Rs 1" (2/2). One item left to fix, probably the mismatch notes. Adding them.

Card machine settlement stays red even with notes. If the manager can only clear it by guessing the hidden paisa, that's a stuck day close. Trying 2845.50 on the first machine.

Counter 1 now shows reopened T13 under "Still eating" as "Part paid Rs 0", so F38 is about stale lists rather than a lost bill. Counter 2 is on Paid today; switching it to To pay.

Opening LEB 118 on both counters with Cash and Rs 1,195 typed in, but not paying yet.

Now firing Paid on both counters back-to-back.


## Hostile QA report: QA Desi cash desk (`rush` scenario)

I found **53 issues: 8 blocker, 15 major, 26 minor, 4 nit.** Four of the blockers break the money directly:
- **Card can't be taken on Counter 1 at all** (F1).
- **The day report subtracts every rupee of change twice** (F8).
- **A cashier can remove the service charge after printing the check bill, with no approval** (F15).
- **A manager can approve a cash advance to himself** (F30).

I tested on `localhost` rather than the LAN IP, because that's the only safe place to type the demo PINs; it's the same hub. I couldn't do two attacks without you: **stopping the hub (22)** and **reading the slip files (28)**.

Screenshot IDs below are from my session. Only `ss_3590a1bgh` (the day-close screen) was saved as a file, so for the others the exact steps are your repro. The test data is now messy (Token 8 marked not received, T13 stuck reopened, two shifts open), so run `qa.sh rush` before re-testing.

| id | sev | device / screen | exact steps | expected vs actual (Rs) | repro | shot |
|---|---|---|---|---|---|---|
| F1 | **BLOCKER** | Counter 1 / Card | T2 → Card → code QA1234 → Paid | Should be paid. Instead: "Not paid · Pick the card machine", but there's no machine picker anywhere. The hub returns 400 because the UI never sends `card_machine_id` | 4/4 | ss_6566k83q5 |
| F8 | **BLOCKER** | Manager / Today so far | Pay Token 7 (1,462) cash, customer gives 2,000 (change 538) | Cash line should rise by 1,462. It rose by **924**. Sales minus money received = **633 = all change given** (95 + 538). The drawer's expected amount is correct (17,468), so only the report is wrong | 2/2 | text |
| F15 | **BLOCKER** | Counter 1 / Family 2 | Add service charge (12,302) → Check bill → Remove | Should wait for a manager. It drops to 11,716 instantly; the trail says "after bill printed · no approval needed". A cashier can keep **Rs 586** per table | 1/1 | trail |
| F27 | **BLOCKER** | Manager / To verify | Token 8 Easypaisa 1,680 → Not received | The bill should go back to To pay. It doesn't: Paid today, Sana's "Card" total and Easypaisa 4,967 all still count the 1,680 | 1/1 | ss_9685k4oxu |
| F30 | **BLOCKER** | Counter 1 → Imran's phone | Staff advance → **Imran** Rs 1,000 → Imran approves with his own PIN | Should be refused (he's the recipient). It's approved; the trail has no recipient and no flag | 1/1 | ss_3476h7z8g |
| F37 | **BLOCKER** | Counter 2 / T13 | Return 1 Soft drink (174, approved) → Reopen (approved) → due Rs 0 → Cash → Exact → Paid | Should close. Instead "Not paid · check the fields": the UI sends `amount_minor: 0` and gets a 400. The bill is stuck, and **day sales drop by 3,932** (30,260 → 26,154) | 2/2 | ss_1860vor4m |
| F39 | **BLOCKER** | Manager / Close the day | Ali's shift and Sana's new shift are both open | Shows "Open shifts — All counted" in green | 1/1 | ss_3590a1bgh |
| F53 | **BLOCKER** | Close the day / card settlement | Type the POS figure shown (2,846) into Machine total | Shows "Extra Rs 1" (the real total has paisa). Typing "2845.50" strips the dot → "Extra Rs 281,705". It stays red even with a note, so **the day can't close** | 2/2 | text |
| F2 | MAJOR | Pay tiles / "Say this amount" / Total by card | T9 (670), T2 (3,630), Family 2, LEA 4471 by card or wallet | Should show 703.50 / 3,811.50 / 11,135.25 / 1,081.50. Shows **704 / 3,812 / 11,135 / 1,082**, while the system sends the paisa amount. The cashier keys a different figure into the terminal | 4/4 | ss_3155n78ty |
| F9 | MAJOR | Counter 2 / open shift | With Sana's shift open, Ali → "Use this drawer (Counter 1)" → Open | It opens. Both shifts say "Counter 1 drawer · started with 5,000". Either two cashiers share one drawer or Counter 2's drawer is misnamed | 1/1 | text |
| F10 | MAJOR | Counter 1 / "Card · my shift" | Compare with the manager's Card total | Shows 13,125 against a real card total of 5,691: it includes all wallets, unverified ones too. Rose +1,680 and +1,082 on wallet payments | 3/3 | text |
| F13 | MAJOR | Counter 1 | T2 on card machine → reload | The "On card machine" marker is lost with no "did it charge?" prompt, so the customer could be charged twice | 1/1 | — |
| F16 | MAJOR | Money trail | One tap on Remove service charge | **Two** "Service charge off 505" rows; Sana's total counts it twice (2,610) | 1/1 | trail |
| F17 | MAJOR | Money trail | Service charge and discount rows | Bill column empty; no device column, though the header promises one | 2/2 | trail |
| F21 | MAJOR | Dine-in panel vs cash desk | T12 with a void waiting | Dine-in: "1,560, void not counted", with the whole 2× kabab line struck. Cash desk: 3,086 including it | 1/1 | ss_5637sw7r8 |
| F26 | MAJOR | Wallet + To verify | Token 8 and LEA 4471 both paid with reference **TID777001** | Accepted; no duplicate flag anywhere | 1/1 | ss_2413qjeh1 |
| F28 | MAJOR | To verify | Tap Not received | Applies on one tap: no confirmation, no PIN, no undo | 1/1 | — |
| F31 | MAJOR | Phone / request card | Advance request (F30) | Reads "Petty cash · Other · 1,000", with no recipient and no mention of an advance | 1/1 | ss_16814sh93 |
| F33 | MAJOR | Money trail | After Not received (F27) | No row recorded | 1/1 | — |
| F34 | MAJOR | Counter 1 / pay screen | T7 and T11 → "Part cash, part card" | Does nothing, so mixed payment is impossible | 2/2 | ss_7006e2plt |
| F35 | MAJOR | Counter 1 / search | Type `x7#@!ZZq 99999 ;DROP` + Enter | Letters fire hotkeys: the **Discount dialog opened** on T11 and the box shows "799999" | 1/2 | ss_9525v0jp5 |
| F40 | MAJOR | Close the day | Card settlement rows | Two rows both "POS card total 2,846" with no machine names | 1/1 | ss_3590a1bgh |
| F42 | MAJOR | T13 / PRA | Paid bill QAS000010 | "PRA invoice sending…" for 20+ min. The API said `not_required`, day close says "All sent", the report says "0 sent" | 1/1 | — |
| F3 | MINOR | "Is that right?" dialog | 7,770 for 777 → Enter / Esc | Focus stays on the page body; Enter and Esc do nothing (safe, but you need the mouse) | 2/2 | ss_79396xyec |
| F4 | MINOR | Change panel | Exact payment, change 0 | Still suggests "take Rs 77 more → give back Rs 77" | 2/2 | ss_5319pgoum |
| F5 | MINOR | Toasts | Inbox item arrives | Covers the Paid button | 1/1 | ss_4788ilq8q |
| F7 | MINOR | Bill row | T2 on card | Row shows the cash price 4,211 | 1/1 | — |
| F11 | MINOR | Today so far | Payment-method lines | Sum to 25,942 vs Total 25,941 (later 29,628 vs 29,627) | 2/2 | — |
| F12 | MINOR | Today so far ("live") | Pay a bill | Doesn't update until you navigate away and back | 1/1 | — |
| F14 | MINOR | Paid today tab | Ali / after closing a shift | Shows 0, 1 or 2 while the list has 18 rows; it's per shift but labelled "today" | 3/3 | — |
| F18 | MINOR | Money trail | Reasons | Raw codes: `customer_changed_mind`, `regular_customer` | 2/2 | — |
| F19 | MINOR | Manager tile | After a void | Money trail badge still "0" | 1/1 | — |
| F20 | MINOR | Discount request | 500 off | Shows "4.1%" (against the price including tax); the real discount is 4.7% | 1/1 | ss_9596mex7c |
| F22 | MINOR | Pay screen | Manager adds an item while change is shown | Stale 1,810 / change 190 stays on screen; the guard only fires on Paid (the guard itself works) | 1/1 | ss_2365brxjd |
| F23 | MINOR | Cashier's Requests panel | Her own void and discount waiting | Not listed, so she can't see or withdraw them | 1/1 | ss_66772x6dc |
| F24 | MINOR | Phone | For your information | "Running late" alerts for paid T1, T3, T6, T9; some have no table name | 1/1 | — |
| F25 | MINOR | Imran's own phone | Manager tools | Says "this kiosk is shared, so it can't approve money" | 2/2 | — |
| F29 | MINOR | Wallet done screen | Pay by Easypaisa | Says "QR / wallet" without naming the app | 1/1 | — |
| F32 | MINOR | Approval toasts | After approvals | Says "approved · from Sana" or "from Ali" instead of Imran | 2/2 | ss_3703a9mzu |
| F36 | MINOR | Phone | Withdrawn request dialog | Stays open after navigating away | 1/1 | — |
| F38 | MINOR | Counter 2 | Reopened T13 | Missing from both lists until reload | 1/1 | — |
| F41 | MINOR | Close the day | 12 bills open (40,450) | Only a warning; the row overflows the page to the right | 1/1 | ss_3590a1bgh |
| F43 | MINOR | T13 after return | Return 1 drink | Strikes through all 4 drinks; list row and bill block still say 4,106 while the header says 3,932 | 1/1 | ss_0136ir2lb |
| F44 | MINOR | Return request card | T13 return | Doesn't say which item is coming back | 1/1 | ss_8032svqui |
| F45 | MINOR | Staff screen wording | Menus, tiles, toasts | "float Rs 5,000" / "فلوٹ", "Shift variance", "Rs -468" | 3/3 | — |
| F46 | MINOR | Blind close | "Count done — show the difference" | Goes straight to an irreversible close; a reason chip is labelled "Count again" but doesn't recount | 1/1 | ss_9434ld171 |
| F47 | MINOR | After closing a shift | Open a new one | Starting cash defaults to 5,000 though 17,000 was just counted | 1/1 | — |
| F48 | MINOR | Wallets to verify | After Not received | Sana's shift: 5 / 7,172; manager: 4 / 5,492 | 1/1 | — |
| F50 | MINOR | Urdu | Switch language | Right-to-left and LTR money are fine; the Family 2 row is clipped and overlaps | 1/1 | ss_7025uo9jr |
| F6 | NIT | Bill items at ~1,456 px | Family 2, T2, T12 | Long item names overlap the next row | 3/3 | ss_76760mdiw |
| F49 | NIT | Tap targets | Measured | "Customer screen" button 30 px tall; To pay / Paid today 52 px; key-hint chips 13 px text | — | — |
| F51 | NIT | Counter 1 | After opening a shift | Page scrolls so the header bar is out of view | 1/1 | ss_3368h67sp |
| F52 | NIT | Paid today list | View list | Invoice QAS000014 (T11 split 1) isn't listed | 1/1 | — |

**Counts:** 8 blocker · 15 major · 26 minor · 4 nit.

**Attacks that passed clean:**
- **Approval code:** symbols are stripped, lowercase becomes uppercase, and 5 characters are blocked.
- **Card declined:** it asks "did the slip say APPROVED?" before you can retry.
- **Cash entry:** paying less is blocked, and a 10× typo triggers "Is that right?". Double-click on Paid plus Enter ×3 charged once.
- **Cash maths and wallet reference:** every cash, change and split total I checked by hand was right. A wallet payment without a reference is blocked.
- **Approval guards:** a bill with a void waiting can't be paid, and a wrong PIN is refused. A bill changed mid-payment is rejected with "Nothing was taken".
- **Two counters, one bill:** the second counter got 409 and "Sana paid this at 11:09 PM on Counter 1".
- **Petty cash and advances:** negative amounts are stripped, over 5,000 needs a manager, and Take back flips the phone to "Withdrawn" with Approve disabled. You can't give yourself an advance, and the daily cap is enforced.
- **Returns:** more than bought is capped, a second return is capped at what's left, and the give-back is whole rupees (174 / 522).
- **Blind close:** the expected amount stays hidden until the count is done, and the expected cash (17,468) matched my hand calculation exactly.
- **Urdu:** layout flips right-to-left and money stays left-to-right.

**Not run:**
- **Need you:** 22 (stop the hub mid-payment) and 28 (open the slip files to check DUPLICATE #n, the PRA line and no phone numbers on token slips).
- **Blocked by F1/F34:** 6 (split three ways, each paid differently) and two cashiers on one card machine.
- **Out of time:** 17 (cash drop), customer display, sign out / close tab mid-flow, and asking for a discount twice.

**Top 3 "this will lose money at a real counter" risks:**
1. **Card is broken and doesn't reconcile.** Card can't be taken on Counter 1 (F1). Where it can be taken, the screen tells the cashier to key a rounded amount (F2), and the day can't close because settlement never matches (F53). Cashiers will work around it by ringing card as cash, and the drawer and the terminal will never agree.
2. **Money can leave without real approval.** A cashier can remove the service charge after the check bill is printed (F15). A manager can approve his own advance (F30). One wallet "Paid" screen can settle two bills (F26). "Not received" leaves an unpaid bill booked as paid (F27). Each one is a quiet, repeatable leak.
3. **The owner's numbers are wrong.** The day report subtracts change twice (F8), a reopened bill wipes its sales and can't be closed again (F37), and day close says every shift is counted while two are open (F39). The owner will see shortages that don't exist and miss ones that do.