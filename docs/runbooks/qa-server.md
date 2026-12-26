# The QA server (08e)

The kit, the fixer, Chrome QA and Chrome run on one rented Ubuntu machine, so that power and internet at the owner's place do not stop them. The owner follows both sessions from the phone, in the Claude app.

- **Now:** an Azure free account (200 USD, 30 days, started 26 December 2026), `Standard_D4as_v5` (4 vCPU, 16 GB) or the next best x86 size, 64 GB disk. **From 20 January 2027:** Contabo, 4 vCPU, 8 GB. (Google Cloud was the first plan; the owner's trial there is used up.)
- **`tools/qa-server/azure.sh`** creates the server on Azure. **`tools/qa-server/setup.sh`** sets up any Ubuntu 24.04 server, Azure or Contabo; on the server it is called `pos-qa`.
- **Demo data only.** No real restaurant data and no production keys on this machine. This repo is public: never write the server's address, a key or a password in it.
- The owner does every sign-up, payment and sign-in.

## 1. Create the Azure server (15 minutes, phone is enough)

1. In the phone's browser open `portal.azure.com` and sign in with the account that shows the credit. **Never press Upgrade.** As long as nobody does, the spending limit is on and the card is not charged.
2. Tap the Cloud Shell sign `>_` at the top (in a narrow window it is behind `…`). Choose **Bash**. If it asks about storage: **No storage account required**, pick the subscription, **Apply**.
3. Paste this and press Enter:

```bash
curl -fsSLO https://raw.githubusercontent.com/arsiihere/pos/lane-05/inventory-08e/tools/qa-server/azure.sh && bash azure.sh
```

What it does, in this order:

| Step | What |
|---|---|
| 1 | Goes on only on a free account whose spending limit is on |
| 2 | Reads, region by region from the nearest, your vCPU limit and the sizes open to you. Takes `Standard_D4as_v5` if it is open; else another x86 size with 4 vCPU and 16 GB; else 4 vCPU and 8 GB; else 2 vCPU and at least 8 GB. Anything of 200 USD a month or more is left out |
| | Nothing fits: it says STOP and creates nothing |
| 3 | Prints the size, the region, the cost per month (server, 64 GB disk, static address) and until 20 January. Waits 10 seconds; Ctrl+C stops it |
| 4 | Creates everything in one resource group, `qa-server-rg`: Ubuntu 24.04, static IP, only port 22 open, only with a key. If Azure refuses, it removes what was begun and tries the next one, 5 at most |
| 5 | Sets the mails at 100 and 150 USD |

4. The server sets itself up, 10 to 20 minutes, with nobody signed in. To see how far it is: `bash azure.sh status`. The end is **SETUP DONE**, then the list of what is still open (the sign-ins, the kit). If Cloud Shell has closed in between, the file is gone: paste the block again. It does not touch a server that is there.
5. **The mails:** if the block says "NOT SET YET", paste it again the next day; then it only sets the budget. A new account often has no cost data in its first day or two. Azure counts about once a day, so a mail can be a day late. It is a mail only; what stops the spending is the spending limit.

**Delete everything in one step:** `bash azure.sh delete`. It removes the group and the budget. (Azure makes one more group by itself, `NetworkWatcherRG`. It is empty and costs nothing.)

## 2. When the laptop has power (about 45 minutes, once)

Do not open the kit, the fixer or QA on the laptop. Not now and not later: two fixers would write over each other.

1. **Get the script on the laptop:**

```bash
cd ~ && curl -fsSLO https://raw.githubusercontent.com/arsiihere/pos/lane-05/inventory-08e/tools/qa-server/setup.sh
bash setup.sh laptop THE_SERVER_IP
```

   The block of section 1 printed the address; paste it in Cloud Shell again to see it. This command prints a line that starts with `az vm run-command`.

2. **Let the laptop in:** open `portal.azure.com` on the laptop, Cloud Shell, paste that line, Enter. It takes about a minute and says "Done".
3. **Copy everything:** `bash setup.sh send`. It copies `~/pos-qa-kit-08e`, `~/pos-manual-08e`, `~/qa-08e`, the kit's databases, and work of the fixer that was never pushed. It counts the bugs before and after and compares every file. The end is "the bug list is the same before and after". The laptop's copy stays as it is. After a power cut run it again.
4. **Open the tunnel** and leave this window open: `ssh -N qa-tunnel`. If a port is taken, something of the kit still runs on the laptop: restart the laptop.
5. **Sign in to GitHub:** in a second window `ssh qa-server`, then `pos-qa sign-in`. It shows a code; type it at `github.com/login/device`.
6. **First backup:** `pos-qa backup`. It makes a private repo `pos-qa-backup` in your account.
7. **Sign in to Claude, fixer:** `pos-qa start fixer`, `pos-qa open fixer`. Follow the screen: trust the folder, sign in with your claude.ai account (press `c` to copy the address, open it on the laptop, paste the code back). Then `/config`: **Push when Claude decides** and **Push when actions required** on. Leave with Ctrl+B, then D. If the fixer has not begun by itself, `pos-qa stop fixer`, `pos-qa start fixer`.
8. **Sign in to Chrome:** on the laptop open `http://localhost:6080/vnc.html`, Connect; the password is what `pos-qa desktop-password` prints. That is the server's desktop with Chrome. In that Chrome open `https://claude.ai/chrome`, add the extension, sign in with the **same** claude.ai account. Do not turn on Chrome sync.
9. **Wait for the fixer's line** "KIT READY ON THE SERVER" on the phone. Then `pos-qa start qa`, `pos-qa open qa`: trust the folder, `/chrome` must say connected. Allow a site if Chrome asks. Leave with Ctrl+B, then D.
10. **Test it once:** in Cloud Shell `bash azure.sh restart`. After about 5 minutes both sessions are back on the phone and `pos-qa check` is clean. If "Resume this conversation?" waits in a session, answer it once and choose not to be asked again.

From then on the laptop is not needed.

## 3. Every day

| What | How |
|---|---|
| Follow and answer | Claude app on the phone: **FIXER 08e** and **QA 08e** |
| Is everything well? | `pos-qa check` |
| See a session | `pos-qa open fixer` or `pos-qa open qa`; leave with Ctrl+B, then D |
| Stop or start one | `pos-qa stop qa`, `pos-qa start qa` |
| Chrome hangs | `pos-qa chrome-restart` |
| See the kit from the laptop | `ssh -N qa-tunnel`, then `http://localhost:7777` |
| From the phone, without the laptop | Cloud Shell: `bash azure.sh status`, `bash azure.sh restart`; is everything well: `az vm run-command invoke -g qa-server-rg -n qa-server --command-id RunShellScript --query 'value[0].message' -o tsv --scripts "pos-qa check"` |

The sign-in to Claude has an end date (`claude auth status --text`). When it ends, sign in again as in step 7.

## 4. What is open to the internet

Only SSH on port 22, only with a key. Azure's own firewall and the one on the machine both block everything else, and nothing else listens there:

- The hub and the cloud listen on every address by design (a restaurant's tablets must reach them). `pos-qa kit` loads a small file into every node process that turns "every address" into 127.0.0.1. Product code is not changed. So the kit is started **only** through `pos-qa kit`.
- The desktop (5901, 6080) and Postgres (5433) are on 127.0.0.1. Docker's own inner bridge (172.17.0.1) may be used by the kit's fake printers; it is not reachable from outside.
- `pos-qa check` lists whatever listens elsewhere.
- The user `qa` has no sudo. It is in the `docker` group, because the kit talks to its Postgres container; that is nearly as much as root. This machine holds only demo data, so this is accepted.

## 5. Backup

Every day at 04:20 (`pos-qa backup` does it now): the kit, its databases, all findings, QA's results, and the fixer's work that is not pushed. It goes to a **private** GitHub repo, `pos-qa-backup`, as a release; the last 14 are kept. The script refuses if that repo is not private, checks each database copy, and compares the size of what arrived. Claude's and GitHub's sign-ins are not in it.

It is not on Azure on purpose: a backup there would end together with the free account.

## 6. The free account ends

It ends after **30 days (25 January 2027) or when the 200 USD are used**, whichever is first. Azure then switches the subscription off and the server **stops**. It charges nothing by itself; only **Upgrade** would. A switched-off subscription is deleted later, after 1 to 90 days, so do not count on getting anything back: the backup in section 5 is what counts.

Expected use of `Standard_D4as_v5` in Central India: about 95 USD a month, 80 USD until 20 January (0.111 USD an hour from a third-party price list, plus disk and address). The block prints the real price of what it picked, from Microsoft's price list.

| Date | What |
|---|---|
| 18 January | Order Contabo (section 7) |
| **20 January (day 25)** | **Move.** Five days are left if something goes wrong |
| 22 January | Contabo has worked for two days: `bash azure.sh delete` |
| 25 January | Azure switches off by itself |

## 7. Move to Contabo on 20 January (under an hour once Contabo has handed the server over)

The backup is enough; Azure need not run any more. How long Contabo takes to hand a server over is not in our hands, so order it on 18 January.

| Minutes | Step |
|---|---|
| before | On the old server, if it still runs: `pos-qa stop qa`, `pos-qa stop fixer`, `pos-qa backup` |
| before | Order: the Cloud VPS with **4 vCPU, 8 GB**, at least 75 GB disk, **Ubuntu 24.04**, no panel, 1 month, no extras. Asia if offered, else Europe. A long root password; it is needed once |
| 0 to 3 | Laptop: `ssh root@NEW_IP`, then `curl -fsSLO https://raw.githubusercontent.com/arsiihere/pos/lane-05/inventory-08e/tools/qa-server/setup.sh` and `bash setup.sh install` |
| 3 to 20 | Setup runs. Meanwhile on the laptop: `bash setup.sh laptop NEW_IP` |
| 20 to 23 | In the root window paste the second line it printed, the one for Contabo. From now on a password no longer opens this server |
| 23 to 35 | `ssh qa-server`, `pos-qa sign-in`, `pos-qa restore`. It takes the newest backup and compares the bug list |
| 35 to 50 | Steps 4, 7, 8, 9 of section 2 (tunnel, Claude, Chrome, QA) |
| 50 to 55 | `ssh -i ~/.ssh/qa_server root@NEW_IP reboot`, then `pos-qa check` |

The two sessions start new there. They read their prompt files, the kit and the saved results, and go on from the last saved step.

## 8. Is 8 GB enough?

**Yes, with one thing at a time.** Measured on 2026-12-26 on a 4 vCPU machine with this repo:

| What | Memory |
|---|---|
| Hub and cloud, idle | 0.4 GB |
| Chrome with 7 app pages | up to 2.2 GB |
| Desktop, Postgres | 0.6 GB |
| Two Claude Code sessions | 0.5 GB idle; allow 1.5 GB |
| **All of it at rest** | **about 4.5 to 5 GB** |
| Client build, on top | 0.7 GB |
| Lint, on top | 0.8 GB |
| Typecheck, on top, as usual | **6.3 GB**: too much for 8 GB |
| Typecheck, on top, one at a time | 2.6 GB, 3.5 minutes instead of 2 |
| Related client tests, on top, as usual | **6.1 GB**: too much for 8 GB |
| Inventory tests (92), on top, one worker | 0.6 GB |

So on a machine under 12 GB (Contabo, or a small size on Azure) the script starts both sessions with one typecheck and one test worker at a time. No test is skipped; they take longer. 6 GB of swap is the reserve. It is tight, so on 8 GB no full local e2e run: CI does that anyway. 16 GB needs none of this.

## 9. What has been tried, and what has not

Tried by the lead on 2026-12-26 in a cloud container (Ubuntu 24.04), with stand-ins for SSH, GitHub and Docker: the copy with the bug list before and after, the refusal of a second copy, backup of a database while it is being written, restore, the refusal of a repo that is not private; for real: the desktop, its page in the browser, and hub and cloud on 127.0.0.1 only.

For Azure: every command of `azure.sh` was read by the real `az` tool without a sign-in, and the whole file ran against a stand-in: the wished size open, blocked, refused while creating, only a small one open, nothing open, limit 0, too dear, a paid account, the budget refused, a second run.

**Not tried:** a real Azure or Contabo machine; Microsoft's price list (closed from the lead's container); the full install from start to end; Chrome with the Claude extension on this desktop (Claude's docs do not mention a desktop like this); the return after a reboot; the real kit on a server. Step 2.10 and the fixer's first task cover them. If the extension does not work there, QA goes on in Chrome on the laptop through the tunnel, and the kit and the fixer stay on the server.
