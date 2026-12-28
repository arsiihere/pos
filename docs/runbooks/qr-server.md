# The server of 02q (table QR ordering)

The 02q kit, "FIXER 02q", "QA 02q" and their Chrome run on a rented Ubuntu machine of their own. Nothing here touches the server, kit, database or sessions of 08e. How it works, what is open to the internet, the memory needs and Contabo are the same as in `docs/runbooks/qa-server.md` (08e), sections 3, 4, 6 and 8; only the names differ:

| | 08e | 02q |
|---|---|---|
| Files | `tools/qa-server/` | `tools/qr-server/` |
| Azure group and machine | `qa-server-rg`, `qa-server` | `qr-server-rg`, `qr-server` |
| On the laptop | `ssh qa-server`, `ssh -N qa-tunnel` | `ssh qr-server`, `ssh -N qr-tunnel` |
| Sessions in the Claude app | FIXER 08e, QA 08e | FIXER 02q, QA 02q |
| Private backup repo | `pos-qa-backup` | `pos-qr-backup` |

- **Demo data only.** This repo is public: never write the server's address, a key or a password in it. The owner does every sign-in.
- The command on the server is called `pos-qa` here too.
- **Open one tunnel at a time on the laptop:** both use the same ports.
- **Cost:** created on 29 December 2026 in South India as `Standard_D4as_v5`: about 190 USD a month, twice the estimate (6 USD a day when on, 0.5 when off). The owner lets it run day and night (29 December 2026: 195 USD were left after 08e's first days). Look at the credit about once a week; if it falls too fast, `bash qr.sh night` switches this server off every night at 3:00 and `bash qr.sh start` brings it back. When the credit is used up, **both servers stop**. It uses the same 200 USD as 08e's server. The script prints the price before it creates anything. The budget mails that 08e's script set count both. When the 200 USD are used, or on 25 January 2027, both servers stop. **Never press Upgrade.**

## 1. Create it (phone is enough, 10 minutes)

`portal.azure.com` → Cloud Shell `>_` → Bash → paste:

```bash
curl -fsSL -o qr.sh https://raw.githubusercontent.com/arsiihere/pos/qr/02q-table-ordering/tools/qr-server/azure.sh && bash qr.sh
```

It creates nothing if nothing fits (a free account may have no vCPUs left in one region; it looks in the others). Then it sets itself up, 10 to 20 minutes: `bash qr.sh status`, until **SETUP DONE**. Later also `bash qr.sh restart`, `night`, `stop`, `start` and `delete`.

## 2. Sign in (laptop, about 45 minutes, once)

1. Laptop: `cd ~ && curl -fsSL -o qr-setup.sh https://raw.githubusercontent.com/arsiihere/pos/qr/02q-table-ordering/tools/qr-server/setup.sh && bash qr-setup.sh laptop THE_SERVER_IP`. It prints a line that starts with `az vm run-command`: paste it in Cloud Shell.
2. Leave a window open with `ssh -N qr-tunnel` (close 08e's tunnel first). In a second window `ssh qr-server`, then `pos-qa sign-in` (GitHub, by a code).
3. `pos-qa start fixer`, `pos-qa open fixer`: trust the folder, sign in to Claude, `/config` → both pushes on. Leave with Ctrl+B, then D.
4. `http://localhost:6080/vnc.html`, password from `pos-qa desktop-password`: in that Chrome add the extension from `https://claude.ai/chrome` with the same account.
5. The fixer builds the kit. When it says "KIT READY": `pos-qa start qa`, `pos-qa open qa`, `/chrome` must say connected. Then `pos-qa backup` once.
6. Test it once: `bash qr.sh restart` in Cloud Shell; after 5 minutes `pos-qa check` is clean.

## 3. What has been tried

The script is 08e's with other names; the parts that copy a kit from a laptop and set the budget are left out. `azure.sh` ran against a stand-in for Azure (created, there already, nothing fits, paid account, delete). **Not tried by the 02q lead:** a real Azure machine from this copy, a second server on the same free account, Claude's sign-ins.
