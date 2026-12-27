# Who can use the Inventory screen (release note and check)

Spec: 08 v1.4.5 §8.4, S1b-1 – S1b-4, S1b-12. For the update that brings hub 08 v1.4.5 to a restaurant.

## 1. For the owner, in plain words

- **The tablet gives the right, not the role.** On a tablet with the **Inventory** screen, everyone who can sign in there can receive, waste, count, close the sheet and undo.
- That includes **undoing another person's entry** and **closing the sheet**.
- So **tick Inventory only on the store tablet** (Hub admin → Devices).
- To keep **one person** out, open that person in Staff and choose **"Never allow"** for the action. That always wins.
- The five ticks in Roles are gone. They now read "Given by the Inventory screen". Old ticks are kept and do nothing on a tablet.
- **A tablet without the Inventory screen can no longer be used to receive.** Tick it before the update if goods are received there today.

## 2. Before and after the update

Read only, on a **copy** of the hub's database: take the copy as in `RB-7-hub-restore.md` (its `sqlite3.exe` step) and delete it afterwards.

**Query 1: the tablets with the Inventory screen, and who signs in there.** Go through the list with the owner. Every line is a tablet where all five actions work.

```sql
SELECT d.device_name, d.device_type, p.access,
       CASE p.access WHEN 'everyone' THEN 'everyone in the branch'
            ELSE (SELECT group_concat(s.display_name, ', ') FROM device_people dp JOIN staff s ON s.staff_id = dp.staff_id WHERE dp.device_id = d.device_id) END AS people
FROM device_profiles p
JOIN devices d ON d.device_id = p.device_id AND d.revoked_at IS NULL
WHERE EXISTS (SELECT 1 FROM json_each(p.screens) WHERE value = 'inventory')
ORDER BY d.device_name;
```

**Query 2: the roles that hold one of the five while none of their people can sign in on such a tablet.** Those people lose the action with the update. Tick Inventory on their tablet, or add them to the store tablet, first.

```sql
SELECT r.name AS role, group_concat(DISTINCT rp.permission) AS had
FROM roles r
JOIN role_permissions rp ON rp.role_id = r.role_id
 AND rp.permission IN ('receive-stock','record-waste','count-inventory','close-daily-sheet','reverse-inventory-entry')
WHERE NOT EXISTS (
  SELECT 1 FROM device_profiles p
  JOIN devices d ON d.device_id = p.device_id AND d.revoked_at IS NULL
  JOIN staff_roles sr ON sr.role_id = r.role_id
  WHERE EXISTS (SELECT 1 FROM json_each(p.screens) WHERE value = 'inventory')
    AND (p.access = 'everyone' OR EXISTS (SELECT 1 FROM device_people dp WHERE dp.device_id = p.device_id AND dp.staff_id = sr.staff_id)))
GROUP BY r.role_id
ORDER BY r.name;
```

## 3. After the update

1. Sign in on the store tablet: the Inventory tab is there, with Receive, Transfer in, Waste and Close sheet.
2. Sign in on another tablet: no Inventory tab.
3. If someone was set to "Never allow", check that the action is missing for them.
