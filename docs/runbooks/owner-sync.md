# Owner sync runbook (07 Owner View)

Source: `docs/specs/07_Owner_View_Spec_v0.9.3.md` §6.2, §7.2, §7.4, §12.1. The hub builds one owner doc per business-day session
(`owner_days`) and pushes the changed ones to the cloud; the owner app and the hub page `/admin/owner/` read them.

## Deploy order: the cloud before the hubs

Deploy the cloud release first, then the hubs (run 6 §2.3). A hub that pushes a doc the cloud does not know yet
(a newer `schema_version`) gets `DOC_SCHEMA_UNSUPPORTED` and sets that doc aside. Set-aside docs retry when the hub
restarts (a new release) and every 24 hours, so the order only delays them, but the owner sees the gap meanwhile.

## After restoring a hub database: press "Reset owner sync"

A restored hub DB holds an older generation and older docs. Its pushes either come back `stale` or the cloud answers
`reset_required`; the admin home then says "Reset required" or "Owner sync may need Reset (was this hub restored?)".

1. Sign in to the hub admin with a staff member who has **Close business day**.
2. On the hub admin home (`http://<hub>/admin`), under the **Owner sync** line, press **Reset owner sync…** and confirm.
3. The hub asks the cloud for a new generation, then marks every doc to push again. The status line goes back to
   "Owner sync: up to date" after the next pushes.

If the cloud is unreachable, the button answers "not available" and nothing changes: press it again when the hub is
online. Pressing it twice makes two resets; the hub keeps the last generation (this is safe).

## Rebuild a day older than 14 business dates

The worker refreshes closed days of the last 14 business dates by itself. For an older day (for example after a fix),
delete its doc and let the worker rebuild it as a backfill (newest first, one session per minute). On the hub:

```sql
DELETE FROM owner_days WHERE business_date >= ? AND closed = 1;
```

Bind `?` to the first business date (`YYYY-MM-DD`) to rebuild. The open session is never deleted by this line.
