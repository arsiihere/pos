# Runbook: load test of Table QR ordering (02q T-20a, T-20)

One question: do 200 guests' phones slow the staff down on the restaurant's PC? The test takes about 90 minutes: two runs of 45. Plan two hours, with the restaurant **closed**.

It is a program of its own. It starts its own hub with an invented restaurant, in its own new folder and on its own ports (18080 to 18083). It does not open, read or stop the restaurant's hub, its data, its service or its printers, and it uses no internet. Do not run it while staff work: it takes the processor and the disk from them.

## Before

1. The restaurant is closed and the day is closed. The restaurant's hub may stay on; nobody uses it.
2. The PC is on mains power, will not go to sleep in the next two hours, and no Windows update is running.
3. 2 GB are free on the disk **the hub uses** (normally C:). The test must lie on that disk, because it measures that disk.
4. Copy `qr-load-windows.zip` to the PC (a USB stick will do), for example into `Downloads`. Right-click it, **Extract All**.

## Start

Open the extracted folder `qr-load-windows` and double-click **`start.cmd`**.

- If Windows says "Windows protected your PC": **More info**, then **Run anyway** (the program has no paid signature).
- If the Windows firewall asks about `pos-hub.exe`: **Cancel**. The test on one PC needs no network.

Then leave the PC alone until the end. Do not close the black window.

## What you see

| Line in the window | Time |
|---|---|
| Run 1 of 2: the largest cart about each minute | |
| Starting the test's own hub ... | a few seconds |
| Warming up | 1 minute |
| Part 1 of 2: 20 minutes without phones | 20 minutes |
| The phones come in ... | 1 minute |
| Part 2 of 2: 20 minutes with 200 phones | 20 minutes |
| PASS, FAIL or NOT MEASURED | |
| Run 2 of 2: the largest cart only at the start, in the middle and at the end; the same lines again | 45 minutes |
| Where the result is | |

The result is `result.html` in the new folder `run-<date>-<time>` beside `start.cmd`. Open it with a double click.

The page shows both runs. **The first one counts.** It sends the largest possible cart (40 lines, 200 units) about each minute, more than a real evening brings; the second one sends it three times, everything else is the same, and it is there only for comparison.

Under the verdict stand the **pauses**: every time the test's hub stood still for one second or more, with its run, its part and its minute, for example "Run 1, with phones, minute 7: 1.4 s". They do not change the verdict. If there was none, the page says so.

- **PASS**: with the phones, sending an order and closing a bill each take the staff at most 1.2 times as long as without, or at most 30 ms more, whichever allows more, and no staff command failed. The page says both times and what was allowed. Nobody feels 30 ms.
- **FAIL**: they take longer, or something failed. No guest scans a code before this is repaired.
- **NOT MEASURED**: the test did not run as it should; the page says why. Run it once more. It is not a pass.

## After

Send `result.html` and `numbers.json` from that folder. There are no names, addresses or keys in them. The test has stopped everything it started; its folder stays until you delete it. When the result has arrived, delete `qr-load-windows` and the ZIP.

## If it stops

- **"Port ... is taken"**: another program has it. Open a command window in the folder and write `start.cmd --port 28080`.
- **"The folder ... is not empty"**: wait a minute and start again; every start makes a new folder.
- **You want to stop it:** Ctrl+C in the window, or close the window. Nothing of it stays behind. After the first run its result is already in the folder.
- **It stops by itself:** take a photo of the last lines and send `hub\hub.log` (and `hub-2\hub.log`, if it is there) from the `run-...` folder.
- **The restaurant's hub** is not touched by any of this. If you want to be sure, open the staff page once after the test.

## The phones from a second computer (better, if there is one)

200 phones on the same PC take a part of its processor, which real phones do not. With a second Windows PC in the **same cable network**:

1. Copy and extract the ZIP on both.
2. On the restaurant's PC, a command window in the folder: `start.cmd --second-computer`. When the firewall asks: **Allow**, private networks. The window shows an address like `http://...:18082`.
3. On the second PC: `start.cmd --phones-only http://...:18082` with that address, before Part 1 ends. Leave its window open: it does both runs.
4. The result is on the restaurant's PC and says "a second computer". Afterwards remove the firewall's permission for `pos-hub.exe` in the folder `qr-load-windows` again. The hub's own rule stays.

## Building the ZIP (for us)

On the build machine, clean tree, client built (`pnpm --filter @pos/client build`):

```
node tools/qr-load/build.mjs win32
```

It makes `tools/qr-load/dist/qr-load-windows.zip`; `linux` makes the Linux one (start with `./start.sh`). Node comes from nodejs.org and is checked against its published sums. `--test` takes the running Node instead, for a try on the build machine.

**A rush without phones (for us, no verdict; owner 31 Dec 2026):** `--rush 120` runs staff only, that many minutes, and writes `rush.txt` and `rush.json` into the folder: `SubmitOrder` and `CloseSplit` p50 / p95 by three minutes, the longest pause, the dishes held. 260 orders an hour with a third of them takeaway (the dinner peak and mix of 03a §10.6), all 88 tables taken, the kitchen cooking in real time (`tools/qr-load/src/rush.ts` says what is guessed). The first hour fills the restaurant: read the second.

Options for a try: `--minutes 2` (each half of each run, at least 2; with fewer than 4 the second run says NOT MEASURED, because three largest carts do not fit), `--phones 300` (100 to 400; without it 200), `--orders 200` (staff orders an hour), `--port`, `--folder`. A result counts only with the 20 minutes and on the restaurant's PC.
