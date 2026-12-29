# RB-8: Rider app: install, day one, back to the paper slip

Spec: `docs/specs/12r_Rider_App_Spec_v0.10.md` §3.2 to §3.7, §7, MP-2. **Not before STOP 1** (`docs/plans/12r-plan.md`): no rider phone is paired in the restaurant until the owner says so. Written 2026-12-30 from the code and the spec; no step has been done on a real phone yet. **(coming)** = not built on that day: check it before day one.

## 1. Install

**Hub and cloud (developer, after closing time)**
1. Cloud release first (`cloud-deploy.md`): the owner's new delivery switches live there, and the riders' mailbox.
2. Then the hub: run the new installer over the old one (RB-5 §12). Wait for the backup before you leave.
3. Owner app: each rider has the role **Rider** and a PIN. Delivery → Settings: leave **Card at the door**, **See riders on trips** and **Riders work over mobile data** off on day one.

**Map (only when "See riders on trips" will be used)**
4. The developer brings the city's map file (`.pmtiles`, version 3). On the hub: Terminal (Admin), `pos-hub map install "<file>"`. No restart. A restore does not bring it back: run it again.

**The app file (developer)**
5. GitHub → Actions → **rider** → Run workflow, tick **release**. It needs the four `RIDER_RELEASE_*` secrets. Take `rider-release-<run>.apk` from the run. Never give a rider the debug file (`pos-rider-<run>.apk`): its key is public, and changing to the release file later means removing the app and pairing again.
6. Google developer account (owner): package `pk.arifchatkhara.rider` registered, before Google's check reaches these phones (spec §7).

**Each phone (5 minutes, Android 7 or newer, on the staff Wi-Fi, not the guest one)**
7. Copy the file to the phone, open it, allow "install unknown apps" for it. Open **Arif Rider**.
8. Type the hub's address (Hub admin → Hub checks → Hub address). Tap **Connect**. A code appears.
9. At the counter, someone who may add screens: Screens and phones → **Approve a screen** → the code → **Rider phone** → pick the rider. A restaurant phone: pick everyone who uses it, up to 20.
10. On the phone: name, PIN, then **Allow** for notifications, battery and exact alarms. On cheap brands also allow auto-start in the phone's own settings.
11. **Test before the first real order:** lock the phone, send one test trip. It must ring within 15 seconds.

**A new version later:** `pos-hub app-release add <apk> --app rider --version-code <run> --version-name <name> --stage <device id>` gives it to one phone; when it works, `pos-hub app-release mark-good <run> --app rider` gives it to all. The device id is on no screen; the developer reads it from the hub. A phone offers the update only while it has no trip, and the rider taps to install.

**Release note: always the cloud first, then the hub.** A cloud that is newer than the hub is harmless while the three switches of step 3 are off, so leave them off until the hub has followed. A hub that is newer than the cloud finds no mailbox and tries again once a minute; nothing is lost, but "Riders work over mobile data" does nothing until the cloud has followed. A cloud restart empties the mailbox by design: phones and hub ask again by themselves.

## 2. Day one

**The rider**
1. Come to the staff Wi-Fi, sign in with the PIN, lock the phone, keep it on you. Do not switch it off.
2. It rings: "Trip saved". Only then leave. **Take the paper slip too, all of day one.**
3. At the door: **Delivered** and how he paid, or **Couldn't deliver** and why. No signal is fine; the tap is saved. A wrong tap: **Undo** within 10 seconds, after that tell the counter.
4. Cash the customer gives you is handed in as cash. Never pay for him from your own JazzCash or card.
5. Back: wait near the counter until no tap is waiting. Hand in the cash and every bag. Sign out only then.

**The cashier**
1. Send trips as always. The slip still prints.
2. Rider back: open his settle. For each bag that came back: is it here? Only a manager can say it is lost.
3. "His phone has not sent these yet": ask him to open the app on the staff Wi-Fi. No phone? Answer Delivered or Came back yourself from the slip.
4. He says JazzCash: find it in the account first, then type the number and the amount you saw. Not there yet: **Check later** (coming). Never tick a payment you did not see.
5. "It was delivered after all" puts a wrong Came back right.
6. Cash back for a door payment: ask a manager in the app, pay after the yes, the rider signs the slip (the screen is (coming)).

**The manager, at closing:** every rider settled, no bag question open. An order that waits for its payment stops the day close.

## 3. Back to the paper slip

The slip and the counter's buttons do every step without the app, so this can be done in the middle of an evening, for one rider or for all.

1. **One rider, now:** he works from the slip; the counter taps Delivered or Came back for him. Nothing has to be switched off.
2. **First save his taps:** app open on the staff Wi-Fi until none is waiting. If they do not go, write them down from his screen and mark those orders at the counter.
3. **Then take the phone off:** Screens and phones → the phone → **Remove**. This wipes its trips, taps and pictures, so never before step 2. To use it again, pair it again.
4. **For everybody:** also switch off **Card at the door**, **See riders on trips** and **Riders work over mobile data** in the owner app. Payments already taken at the door stay and are settled as usual.
5. Do **not** put an old hub version back: the money and the orders are in the new one.
6. Lost or stolen phone: step 3 at once, without waiting for the taps.
