# The rider app's QA server

A second machine on your Azure free account, only for the rider app: the kit, an Android phone inside the computer, Chrome, and two Claude sessions, **FIXER RIDER** and **QA RIDER**. The 08e server is not touched. Demo data only. This repo is public: never write the server's address, a key or a password in it.

**Cost:** the real price on 30 December 2026 was about 189 USD a month (East Asia; nothing nearer or cheaper was open), about 6 USD a day. With the 08e server that is nearly all of the 200 USD by 20 January, and when the credit is used up Azure stops BOTH servers. So: pause it on days without QA, delete it when QA is done. Azure counts both on the same credit. The spending limit stays on: the card is not charged, and **never press Upgrade**. The script shows the real price and waits 10 seconds before it creates anything.

## What you do, once (phone, about 40 minutes, most of it waiting)

1. **Create it.** `portal.azure.com` → the sign `>_` → **Bash** (storage: "No storage account required"). Paste, press Enter:

```bash
curl -fsSLO https://raw.githubusercontent.com/arsiihere/pos/lane-05/rider-app/tools/qa-rider/azure-rider.sh && bash azure-rider.sh
```

   It says **STOP** and creates nothing if no fitting machine is open to you: send that screen to the lead. Else wait 25 minutes, then `bash azure-rider.sh status`. The end is **SETUP DONE** and a list of what is still open. (Cloud Shell closed? Open it again and paste the block again: it does not touch a server that is there.)

2. **Go in:** `bash azure-rider.sh open`. You are now on the server.

3. **GitHub:** type `pos-rider sign-in`. It shows a code; type it at `github.com/login/device`.

4. **Claude, first time (the sessions):** `pos-rider start fixer`, then `pos-rider open fixer`. Trust the folder, sign in with your claude.ai account (it shows an address; open it, sign in, paste the code back). In `/config` switch on **Push when Claude decides** and **Push when actions required**. Leave with Ctrl+B, then D. If the fixer has not begun by itself: `pos-rider stop fixer`, `pos-rider start fixer`.

5. **The Android phone:** `pos-rider emulator install`. It shows Google's licence for the Android tools and asks you; `y` accepts it. 5 to 10 minutes.

6. **Claude, second time (Chrome).** Leave the server with `exit`, then `bash azure-rider.sh desktop`. It prints a password and says where to tap: you see the server's screen with Chrome. There open `https://claude.ai/chrome`, add the extension, sign in with the **same** account. No Chrome sync.
   *Not tried yet from a phone. If the picture does not come, use the laptop:* download `tools/qa-rider/setup-rider.sh`, run `bash setup-rider.sh laptop THE_ADDRESS` (the address stands in the Azure portal under `qa-rider`), paste the line it prints in Cloud Shell, then `ssh -N rider-tunnel` and open `http://localhost:6081/vnc.html`.

7. **Start QA:** `bash azure-rider.sh open`, `pos-rider start qa`, `pos-rider open qa`: trust the folder; `/chrome` must say connected. Leave with Ctrl+B, then D. Last look: `pos-rider check`.

Then nothing. Both sessions stand in the Claude app on your phone. They work only when the lead has set "READY FOR QA", and they come back by themselves after a restart. QA asks you only decisions about money and policy.

## Later

| What | How (Cloud Shell; the file is gone after a while: paste the block of step 1 again) |
|---|---|
| Is everything well? | `bash azure-rider.sh status` |
| Something hangs | `bash azure-rider.sh restart`, 5 minutes |
| "Claude is not offered in this server's country" | `bash azure-rider.sh move` |
| No QA for a day or more | `bash azure-rider.sh pause`; later `bash azure-rider.sh resume` |
| Chrome hangs | on the server `pos-rider chrome-restart` |
| The Claude sign-in has ended | step 4 again |
| Delete it | `bash azure-rider.sh delete`. The findings are in `docs/plans/12r-findings.md`; nothing else on it is worth keeping |

- **Mails** come when this server alone has cost 50 and 80 USD in a month. "NOT SET YET": paste the block again the next day. The 08e mails count both servers, so they come earlier than planned.
- **20 January:** both servers must leave the free account (`docs/runbooks/qa-server.md`, section 6). Is QA done by then: delete this one. If not, the lead says where it goes; the new place must allow the Android emulator (`/dev/kvm`).
- **Only port 22 is open,** only with a key. The kit, the desktop and the emulator listen on 127.0.0.1.

**Tried:** `azure-rider.sh` against a stand-in for Azure (fitting size, none, refused, a paid account, a server that is there). **Not tried:** a real Azure machine, the setup from start to end, the emulator, the desktop through Cloud Shell. The sizes are those whose page at Microsoft says "Nested Virtualization: Supported" ([Dasv5](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dasv5-series), [Dsv5](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dsv5-series), [Dsv4](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dsv4-series), [Ddsv4](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/ddsv4-series), [Dsv3](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dsv3-series)). `status` says whether `/dev/kvm` is really there.
