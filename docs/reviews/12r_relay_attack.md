# 12r: attack on the riders' relay (cloud mailbox and hub worker), 2026-12-30

Phase 7.5 of `docs/plans/12r-plan.md`; spec 12r v0.10 §3.11, §6.12. **Not the fresh reviewer the plan asks for:** I wrote this code, so I share its blind spots. A second pair of eyes is still wanted.

**How:** the real cloud app over HTTP and the real hub in one process on a dev machine, Postgres beside it, no Caddy, no internet in between. The numbers show the size of a thing, not what the production box does.

**Result:** a stranger who knows the address gets nothing and slows nothing down that the cloud's other routes did not already allow. A rider with a rooted phone could stop the relay for all riders (fixed), and fill the cloud's memory (fixed). He can still fill the hub's own table of positions: **open, needs a decision** (F-3).

## Findings

| # | Sev | Finding | Outcome |
|---|---|---|---|
| F-1 | Major | **One message stopped the relay for every rider of the branch.** A sealed track upload whose body is 20,000 nested brackets (40 KB) is read without a fault, but writing it out again for the hub's own route throws. The error left the whole step; the hub waited 60 s before the next. One such message a minute keeps the relay down for the evening. The Wi-Fi path was never touched | Fixed: a message that breaks is dropped, acknowledged and counted alone; the others are answered in the same step. Test in `worker.int.test.ts` |
| F-2 | Major | **Answers nobody collects were kept without a limit** for 1 h. 900 uncollected `my-trips` made each answer to that phone 376 KB and growing by about 420 bytes a message; with a full trip an answer can be 64 KB, so 3,600 an hour is over 200 MB for one phone, sent again at each call | Fixed: the 50 newest per phone, the oldest go first (12r RL-6). An honest phone loses nothing, it asks again. Test in `relay.int.test.ts` |
| F-3 | Major, open | **A rider can fill the hub's table of positions.** `POST /delivery/track` has no limit per trip, on the Wi-Fi or by relay. 300,000 points on one trip (600 uploads, seconds on the Wi-Fi, about 25 min by relay) took 19 MB, and one read of the live map then held the hub for 331 ms, the trips list for 722 ms. It grows with the points, and everything else on the hub waits meanwhile. His name is on every row | Not changed: what the phone should hear is not in the spec. Proposal below |
| F-4 | Minor | A body with a `__proto__` key gets `500 INTERNAL_ERROR` from the hub instead of 400. It does nothing else, and it is the hub's own reading of JSON, so it is the same on the Wi-Fi and older than the relay | Not changed |
| F-5 | Minor | On a restaurant phone, a rider who copied the key and token keeps them until the next rider's phone has used its own. Until then he can collect and acknowledge the other's answers. He cannot open them; the other rider's phone asks again | Accepted: ends by itself at the next rider's first message |
| F-6 | Note | The relay makes a stolen, unlocked phone useful from anywhere, not only on the staff Wi-Fi: until it is removed it shows the customers of its open trips and can mark those orders | As designed (12-Q58). RB-8 §3 step 6: remove a lost phone at once; the hub refuses its next message |

**Proposal for F-3:** at most 10,000 points a trip (more than 40 h at a point every 15 s). Past it the hub keeps nothing more of that trip and answers with a final result, so the phone drops the chunk instead of trying again. That needs one word in §6.9 (a new result, or `not_your_trip` used for it too) and a look at what the Kotlin side does with it.

## What I tried

### A stranger who knows the cloud's address

| Try | Result |
|---|---|
| No token, an empty one, `Basic`, 8,000 letters, `__proto__`, `constructor`, SQL text | 401 each |
| 5,000 wrong phone tokens, 50 at once | 401; 2.2 s in all, both ends together. No database statement and no log line for a wrong phone token |
| 5,000 wrong branch keys on the hub's route | 401; 2.1 s. One database read each, as on every route that takes a branch key |
| Guess a token | 256 random bits: not possible |
| A 50 MB body without a token | 401 after 128 KB; the rest is not taken |
| 200 connections with half a header | The cloud's health answered in 3 ms; Node closes them after 60 s |
| Other spellings of the address, GET, OPTIONS | 404, or 401 where it is the same route |
| Reach the hub | No way: the hub only calls out |

**Wrong tokens per IP: no limit added.** The attack showed no harm that a limit would take away: a wrong phone token costs one hash and one look into memory, and a limiter would itself have to remember every address. Somebody with many machines can flood any page of the cloud; that is a matter for Caddy and Lightsail, not for this route.

### A rider with a rooted phone (he has his keys, his tokens and his session)

| Try | Result |
|---|---|
| A call that is not one of the five (`pin`, `__proto__`, `constructor`), or a `path` in the envelope | Dropped and counted |
| A line break in a token, to add a header | Dropped |
| Not JSON, `null`, no body, an unknown query field | Dropped, or 400; other riders not held up |
| Deep nesting | F-1 |
| Never collect | F-2 |
| A key id that does not exist | `unknown_key`, nothing more |
| Mark a trip that is not his; name the cashier in `actor_id` | `DELIVERY_STATE_CHANGED`; `VALIDATION_FAILED` |
| A tap dated 1970 | Raised to the moment of dispatch |
| A `my-trips` dated 2100 | 200; the time means nothing there |
| Fill the trail | F-3 |

### Already covered by tests before this attack (not repeated)

Changed text, a wrong key, another device's envelope, an answer sent back as a call; other tenants and branches; 60 calls a minute; 64 KB a message; a removed phone; a cloud restart; nothing of a message in the cloud's database or logs.

## Not tried

Through Caddy and TLS on the real box; a flood from many machines; the memory of the real process over an evening; the phone's own side (a hostile cloud that answers the app); another app on the same phone.
