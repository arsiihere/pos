# Foundation v1.22: DRAFT of the proposed bump (12r Rider App, row Y-1)

**DRAFT, not in force.** v1.21 stays the source of truth until the owner approves (README R34). This file holds only what would change; on approval v1.21 is copied to `00_Foundation_Spec_v1.22.md`, the rows below are written into it with "Changed by" markers, and this file is deleted. Written 2026-12-30.

**In one sentence:** the cloud may pass on a rider's sealed messages when he is on the road, and that needs a third kind of sign-in at the cloud and one new row in the "who owns what" table.

### Changes in v1.22 (12r Rider App v0.10, row Y-1)

| Row | Change | Where |
|---|---|---|
| F-1 | The tenant-scope guard knows one more credential: **`relay-token`**, a rider phone's own random token. It is checked against the list of token hashes that the branch's hub sent with its branch key; tenant, branch and device come from that list, never from the request. It opens one route, `POST /v1/rider-relay/phone`, and nothing else. No new route opts out of the guard. | §3.4 item 1 |
| F-2 | Authority table, one new row (below). | §3.1 |
| F-3 | Module list of `apps/cloud`: + `rider-relay` (it has no `repository.ts`: it keeps nothing in the database). | §7, folder structure |

**F-1, new text in §3.4 item 1, after "the branch API key (sync routes)":**

> or a rider phone's **relay token** (12r RL-4: checked in memory against the hash list the branch's hub sent; only `POST /v1/rider-relay/phone`)

**F-2, new row in §3.1:**

| Domain | Single authority | Hub owns (live) | Cloud owns (canonical) | Must NEVER |
|---|---|---|---|---|
| Riders' messages on the road (12r §3.11) | Hub (per branch) | The keys, the token list, every decision and answer | (none): sealed messages in memory, ≤ 1 h, lost at a restart | Cloud open, store or log a message, or answer one itself; hub open a port for it (it only calls out) |

### Why not only in 12r

§3.4 lists the credentials that may stand in for a tenant, and the code of the guard (`apps/cloud/src/plugins/tenant-scope.ts`) already has the third kind. The foundation should name it, so that a later reader does not take it for a hole.

### What does not change

The default-on guard and its opt-out list; "the hub has no remote dependency on its request path" (the hub calls the cloud from a worker, never inside a request); D57 (one cloud instance); events, money and tables. The branch switch stays off by default.
