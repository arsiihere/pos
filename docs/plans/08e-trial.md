# 08e: restaurant trial of stock, orders and suppliers, 2 to 3 days

One page for the owner. Phases 1 to 7, S-8, 8A and 8B, one branch. **Nothing is installed until the owner says so** (`08e-loop.md` §1.1). The build is a commit of `main` the owner has named; 8 C, the forms and full Urdu are not needed for it.

**The question of the trial:** can the staff order, receive, waste, count and close the sheet by themselves, in Urdu, and are the shortage and the supplier's balance real?

**Everything real stays in the restaurant's own system.** Supplier names, debts, rates and photos never go into the public repo; the notes go to the lead in the chat, without them.

## 1. Before (the day before, after closing)

1. **Small lists.** Owner app: "Count daily" on **8 to 10 costly items** (chicken, beef, oil, rice …), each with a price, and complete recipes for the dishes that use them. **3 suppliers** only, each with the items they bring. No change of recipes or ticks during the trial.
2. **One store tablet.** Hub admin → Devices: tick **Inventory** only there, and **Suppliers** only where money is paid. Who signs in on the store tablet can undo another person's entry and close the sheet. To keep one person out: Staff → "Never allow" (`docs/runbooks/inventory-screen-rights.md`).
3. **Install, only after the day is closed**, never during service:
   - "Backup done: you may switch off" is on the screen, and admin home shows **Last backup** OK twice: this PC and the USB stick. If not, stop here.
   - **The cloud first** (`docs/runbooks/cloud-deploy.md`), then the hub's installer (`docs/runbooks/RB-5-hub-install.md` §12; a new PC: the whole RB-5). An old cloud does not take what the new hub sends.
   - After the hub's update save any change under People once, so that everybody's rights arrive. Only then set "Never allow: Manage suppliers", else it does not hold.
   - "The new version did not start. Go back?" → **Yes**, and call support. "Data written since … will not be in the restored hub. Go back anyway?" → **No**, and call support.
4. **What we owe today:** for the 3 suppliers enter the opening balance, one line per old bill. A supplier who has not agreed to the figure is left out.
5. **Check in ten minutes:** a test bill opens and prints; the store tablet has the Inventory tab, another tablet does not; an old bill opens as before; the 3 balances are as on paper; the owner app shows the branch.
6. **Cash desk only on a wide screen**, 1280 or more, never held upright or on a phone. An orders tablet takes the money of a takeaway or of a delivery paid first in its own pay panel, by somebody who may take payments; a table is paid at the Cash desk.
7. Show the screens in Urdu to three people: who orders, who receives, who counts at night.

## 2. Every day

| When | Who | What |
|---|---|---|
| Goods arrive | store | **Receive**, at once, against the order. Weigh first and type **your own** weight; the ordered quantity shows after it. Bad goods: "Bad, sent back". Write the bill's amount; the bill goes into a folder |
| Food is thrown away | kitchen, store | **Waste**, at once, with the reason. Food voided on a bill is counted by itself: do not enter it again |
| A supplier is paid | who pays | Suppliers → **Pay**. From the counter only with the shift open; "owner paid" or bank does not touch the drawer |
| After the last dish has left the kitchen | counter | **Count** everything, everywhere, one total per item. Nothing left → 0. "Estimated" only for a guess. Look at the unit (kg, dozen) before typing |
| Then | who buys | **Orders**: look at what it suggests, change it where you know better, then send |
| Then | the usual person | Close the business day |
| Then | counter or owner | **Close sheet**. Weigh again whatever it names, before looking for a reason |
| Next morning | owner | Phone: **Stock shortage** of yesterday |

- **Night 1 shows no difference.** It is the opening count. The first real answer is on night 2, so three nights give two answers. "Not reliable" on the phone is not a loss.
- **Orders in the first days are only a suggestion.** They read the sales of the last days, so the paper order goes on beside them; write down where the two differ.
- **"Not confirmed yet"** on the screen: press "Try again". Do not type the entry again.
- **If anything stops the billing:** the restaurant goes on as it does without the system, and support is called. Stock and orders can wait; bills cannot.

## 3. What to write down (paper, one line each)

1. Time, who, which screen, what they wanted, what happened. A photo of the screen.
2. Minutes for the night count and for the order, and how many items.
3. Every time somebody asked "what do I press now?", and the word they did not understand. English on a staff screen: the text of it.
4. For the 3 costliest items: the difference on the sheet, and the same item weighed by the owner that night.
5. For the 3 suppliers, on the last day: the balance on the screen, in the paper register, and what the supplier says.
6. Deliveries, waste, orders by phone or payments that were not entered, and why.

## 4. After it

- **Good enough when:** the staff does nights 2 and 3 without help; the count takes under 15 minutes; every shortage above Rs 500 has a reason somebody can name; the 3 balances agree with the paper or the difference is one known bill; no entry was lost or doubled.
- The owner sends the notes. The lead sorts them: bug, wording, owner decision, later phase.
- The owner then decides the order of batches (10) and whole chicken (11).

**Known, not a bug:** a changed recipe quantity can show a small difference once on the next sheet; a dish without a recipe is named under "Not in this calculation"; under 95 % of sales covered by recipes the sheet says "Unreliable"; many less used screens still fall back to English until the Urdu work is done. **Not tried before:** paper on the real 58 mm printer; print one order and one statement on day 1.
