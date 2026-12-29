# 08e: restaurant trial of the Inventory screen, 2 to 3 days

One page for the owner. Phases 1 to 3. Nothing is installed until the owner says so (`08e-loop.md` §1.1). Phase 4 starts when the owner says so.

**The question of the trial:** can the staff receive, waste, count and close the sheet by themselves, in Urdu, and is the shortage the sheet names real?

## 1. Before (the day before, about an hour, after closing)

1. **Small list.** In the owner app tick "Count daily" on **8 to 10 costly items** only (chicken, beef, mutton, oil, rice …). Each needs a price, and the dishes that use it a complete recipe. Do not change recipes or ticks during the trial.
2. **One store tablet.** Hub admin → Devices: tick **Inventory** only there. Whoever signs in on it can undo another person's entry and close the sheet. To keep one person out: Staff → "Never allow". The two checks are in `docs/runbooks/inventory-screen-rights.md`.
3. **Install, only after the day is closed**, never during service:
   - "Backup done: you may switch off" is on the screen, and admin home shows **Last backup** OK twice: this PC and the USB stick. If not, stop here.
   - The cloud first, if it has a new release; then the hub's installer: `docs/runbooks/RB-5-hub-install.md` §12. A new PC: the whole RB-5.
   - Suppliers and khata (Phase 7): the cloud must be the new one before the hub: an old cloud takes no "agreed" line and stores no khata day. After the hub's update save any change under People once, so that everybody's rights arrive; only then set "Never allow: Manage suppliers", else it does not hold.
   - "The new version did not start. Go back?" → **Yes**, and call support. "Data written since … will not be in the restored hub. Go back anyway?" → **No**, and call support.
4. **Check in five minutes:** one test bill opens and prints; the store tablet has the Inventory tab, another tablet does not; an old bill and an old sheet open as before.
5. Show two people the screen, in Urdu: one who receives, one who counts at night.

## 2. Every day

| When | Who | What |
|---|---|---|
| Goods arrive | store | **Receive**, at once, with the bill's price. Bill in a folder |
| Food is thrown away | kitchen, store | **Waste**, at once, with the reason. Food voided on a bill is counted by itself: do not enter it again |
| After the last dish has left the kitchen | counter | **Count** everything, everywhere, one total per item. Nothing left → 0. "Estimated" only for a guess. Look at the unit (kg, dozen) before typing |
| Then | the usual person | Close the business day |
| Then | counter or owner | **Close sheet**. Weigh again whatever it names, before looking for a reason |

- **Night 1 shows no difference.** It is the opening count. The first real answer is on night 2, so three nights give two answers.
- **"Not confirmed yet"** on the screen: press "Try again". Do not type the entry again.
- **If anything stops the billing:** the restaurant goes on as it does without the system, and support is called. Inventory can wait; bills cannot.

## 3. What to write down (paper, one line each)

1. Time, who, which screen, what they wanted, what happened. A photo of the screen.
2. Minutes for the night count, and how many items.
3. Every time somebody asked "what do I press now?", and the word they did not understand.
4. For the 3 costliest items: the difference on the sheet, and the same item weighed by the owner that night.
5. Deliveries or waste that were not entered, and why.

## 4. After it

- **Good enough for Phase 4:** the staff does nights 2 and 3 without help; the count takes under 15 minutes; every shortage above Rs 500 has a reason somebody can name; no entry was lost or doubled.
- The owner sends the notes. The lead sorts them: bug, wording, owner decision, later phase.
- The owner decides the place of S-8 (shortage on the owner's phone), and says when Phase 4 starts.

**Known, not a bug:** a changed recipe quantity can show a small difference once on the next sheet; a dish without a recipe is named under "Not in this calculation"; under 95 % of sales covered by recipes the sheet says "Unreliable".
