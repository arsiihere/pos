# The QA server (08e)

The kit, the fixer, Chrome QA and Chrome run on one rented Ubuntu machine, so that power and internet at the owner's place do not stop them. The owner follows both sessions from the phone, in the Claude app.

- **First choice:** Google Cloud free trial, `e2-standard-4` (4 vCPU, 16 GB), 60 GB disk. **Fallback:** Contabo, 4 vCPU, 8 GB.
- **One script for both:** `tools/qa-server/setup.sh`. On the server it is called `pos-qa`.
- **Demo data only.** No real restaurant data and no production keys on this machine. This repo is public: never write the server's address, a key or a password in it.
- The owner does every sign-up, payment and sign-in.

## 1. Create the Google server (15 minutes, phone is enough)

1. In the phone's browser open `cloud.google.com/free`, sign in with your Google account, **Get started for free**. Country, card. The card is a check; the trial does not charge it unless you press **Upgrade** or **Activate full account**. **Never press that.**
2. Open `console.cloud.google.com`. Open **Cloud Shell**: the `>_` sign at the top right (or "Cloud Shell" in the Google Cloud app). If it asks, **Authorize**.
3. Paste this block and press Enter. It picks every option below by itself. The first time takes a few minutes; if it says that the project or billing is missing, open **Compute Engine** once in the console's menu, press **Enable**, and paste it again.

```bash
gcloud config set project "$(gcloud projects list --format='value(projectId)' --limit=1)"
gcloud services enable compute.googleapis.com
gcloud compute addresses create qa-server-ip --region=asia-south1
gcloud compute instances create qa-server --zone=asia-south1-a \
  --machine-type=e2-standard-4 \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=60GB --boot-disk-type=pd-balanced \
  --address=qa-server-ip --no-service-account --no-scopes --deletion-protection
gcloud compute firewall-rules delete default-allow-rdp default-allow-icmp --quiet
gcloud compute instances list
```

At the end `qa-server` stands there with **RUNNING**. If Mumbai has no room, use `asia-southeast1` and `asia-southeast1-b` instead.

**The same by hand** (Compute Engine, VM instances, Create instance; Google may word a field a little differently):

| Page | Field | Choose |
|---|---|---|
| Machine configuration | Name | `qa-server` |
| | Region, zone | `asia-south1 (Mumbai)`, `asia-south1-a` |
| | Series, machine type | **E2**, **e2-standard-4** (4 vCPU, 16 GB). Not Arm, not Spot |
| OS and storage | Change: operating system, version | **Ubuntu**, **Ubuntu 24.04 LTS, x86/64, amd64**. Not Minimal, not Arm |
| | Disk type, size | Balanced persistent disk, **60** GB |
| Networking | Allow HTTP / HTTPS traffic | both **off** |
| | Network interface, External IPv4 | **Reserve static external IP address**, name `qa-server-ip` |
| Security | Service account | **No service account** |
| Advanced | Deletion protection | **on** |

4. Set up the machine. Still in Cloud Shell (Enter on every question):

```bash
gcloud compute ssh qa-server --zone=asia-south1-a
```

then, on the server:

```bash
curl -fsSLO https://raw.githubusercontent.com/arsiihere/pos/lane-05/inventory-08e/tools/qa-server/setup.sh
sudo bash setup.sh install
```

It runs 10 to 15 minutes, also when the phone loses its connection. The same command shows it again. The end is **SETUP DONE**, then the list of what is still open (the sign-ins, the kit).

5. **Money:** Billing, Budgets & alerts, Create budget: 250 USD, untick credits so that the used amount counts, mail at 50 %, 90 %, 100 %. Write the day of sign-up in your calendar, and day 80.

## 2. When the laptop has power (about 45 minutes, once)

Do not open the kit, the fixer or QA on the laptop. Not now and not later: two fixers would write over each other.

1. **Get the script on the laptop:**

```bash
cd ~ && curl -fsSLO https://raw.githubusercontent.com/arsiihere/pos/lane-05/inventory-08e/tools/qa-server/setup.sh
bash setup.sh laptop THE_SERVER_IP
```

   The IP is on the VM instances page, External IP. The command prints one line that starts with `sudo pos-qa add-laptop`.

2. **Let the laptop in:** VM instances page, the **SSH** button beside `qa-server`, paste that line, Enter.
3. **Copy everything:** `bash setup.sh send`. It copies `~/pos-qa-kit-08e`, `~/pos-manual-08e`, `~/qa-08e`, the kit's databases, and work of the fixer that was never pushed. It counts the bugs before and after and compares every file. The end is "the bug list is the same before and after". The laptop's copy stays as it is. After a power cut run it again.
4. **Open the tunnel** and leave this window open: `ssh -N qa-tunnel`. If a port is taken, something of the kit still runs on the laptop: restart the laptop.
5. **Sign in to GitHub:** in a second window `ssh qa-server`, then `pos-qa sign-in`. It shows a code; type it at `github.com/login/device`.
6. **First backup:** `pos-qa backup`. It makes a private repo `pos-qa-backup` in your account.
7. **Sign in to Claude, fixer:** `pos-qa start fixer`, `pos-qa open fixer`. Follow the screen: trust the folder, sign in with your claude.ai account (press `c` to copy the address, open it on the laptop, paste the code back). Then `/config`: **Push when Claude decides** and **Push when actions required** on. Leave with Ctrl+B, then D. If the fixer has not begun by itself, `pos-qa stop fixer`, `pos-qa start fixer`.
8. **Sign in to Chrome:** on the laptop open `http://localhost:6080/vnc.html`, Connect; the password is what `pos-qa desktop-password` prints. That is the server's desktop with Chrome. In that Chrome open `https://claude.ai/chrome`, add the extension, sign in with the **same** claude.ai account. Do not turn on Chrome sync.
9. **Wait for the fixer's line** "KIT READY ON THE SERVER" on the phone. Then `pos-qa start qa`, `pos-qa open qa`: trust the folder, `/chrome` must say connected. Allow a site if Chrome asks. Leave with Ctrl+B, then D.
10. **Test it once:** `sudo reboot` in the browser SSH window. After about 5 minutes both sessions are back on the phone and `pos-qa check` is clean. If "Resume this conversation?" waits in a session, answer it once and choose not to be asked again.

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
| Commands from the phone | VM instances page, **SSH**; or the Google Cloud app |

The sign-in to Claude has an end date (`claude auth status --text`). When it ends, sign in again as in step 7.

## 4. What is open to the internet

Only SSH on port 22, only with a key. The firewall on the machine blocks everything else, and nothing else listens there:

- The hub and the cloud listen on every address by design (a restaurant's tablets must reach them). `pos-qa kit` loads a small file into every node process that turns "every address" into 127.0.0.1. Product code is not changed. So the kit is started **only** through `pos-qa kit`.
- The desktop (5901, 6080) and Postgres (5433) are on 127.0.0.1. Docker's own inner bridge (172.17.0.1) may be used by the kit's fake printers; it is not reachable from outside.
- `pos-qa check` lists whatever listens elsewhere.
- The user `qa` has no sudo. It is in the `docker` group, because the kit talks to its Postgres container; that is nearly as much as root. This machine holds only demo data, so this is accepted.

## 5. Backup

Every day at 04:20 (`pos-qa backup` does it now): the kit, its databases, all findings, QA's results, and the fixer's work that is not pushed. It goes to a **private** GitHub repo, `pos-qa-backup`, as a release; the last 14 are kept. The script refuses if that repo is not private, checks each database copy, and compares the size of what arrived. Claude's and GitHub's sign-ins are not in it.

It is not on Google on purpose: a backup there would end together with the trial.

## 6. The trial ends

The trial ends after **90 days or when the 300 USD are used**, whichever is first. Google then **stops** the machine; it charges nothing by itself. For about 30 days the machine can be had back only by upgrading to a paid account.

Expected use: about 80 USD a month for this machine in Mumbai (a third-party price list; check the first week under Billing). So the 90 days come first. **Move on day 80.**

## 7. Move to Contabo (under an hour once Contabo has handed the server over)

The backup is enough; Google need not run any more. How long Contabo takes to hand a server over is not in our hands, so order it on day 78.

| Minutes | Step |
|---|---|
| before | On Google, if it still runs: `pos-qa stop qa`, `pos-qa stop fixer`, `pos-qa backup` |
| before | Order: the Cloud VPS with **4 vCPU, 8 GB**, at least 75 GB disk, **Ubuntu 24.04**, no panel, 1 month, no extras. Asia if offered, else Europe. A long root password; it is needed once |
| 0 to 3 | Laptop: `ssh root@NEW_IP`, then the two lines of 1.4 (`curl …`, `bash setup.sh install`) |
| 3 to 20 | Setup runs. Meanwhile on the laptop: `bash setup.sh laptop NEW_IP` |
| 20 to 23 | In the root window paste the `add-laptop` line, without `sudo`. From now on a password no longer opens this server |
| 23 to 35 | `ssh qa-server`, `pos-qa sign-in`, `pos-qa restore`. It takes the newest backup and compares the bug list |
| 35 to 50 | Steps 4, 7, 8, 9 of section 2 (tunnel, Claude, Chrome, QA) |
| 50 to 55 | `sudo reboot` as root, then `pos-qa check` |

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

So on a machine under 12 GB the script starts both sessions with one typecheck and one test worker at a time. No test is skipped; they take longer. 6 GB of swap is the reserve. It is tight, so on 8 GB no full local e2e run: CI does that anyway. 16 GB needs none of this.

## 9. What has been tried, and what has not

Tried by the lead on 2026-12-26 in a cloud container (Ubuntu 24.04), with stand-ins for SSH, GitHub and Docker: the copy with the bug list before and after, the refusal of a second copy, backup of a database while it is being written, restore, the refusal of a repo that is not private; for real: the desktop, its page in the browser, and hub and cloud on 127.0.0.1 only.

**Not tried:** a real Google or Contabo machine; the full install from start to end; Chrome with the Claude extension on this desktop (Claude's docs do not mention a desktop like this); the return after a reboot; the real kit on a server. Step 2.10 and the fixer's first task cover them. If the extension does not work there, QA goes on in Chrome on the laptop through the tunnel, and the kit and the fixer stay on the server.
