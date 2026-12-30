# Urdu to-do (module 04)

One section per lane (`## VU1`, `## VU2`); whoever merges second rebases and keeps both sections.

## VU2

Audit log (04-S03, 04-C04–C06, 04-D09).

Keys in `apps/client/src/i18n/en.ts` added by lane VU2 with no entry in `ur.ts`; they show in English on an Urdu page until translated (01a S49 fallback). `ur.ts` holds what the Urdu frames show (`AuditUrdu`, and `VoidSheetUrdu` for the void reason words). `apps/client/src/features/audit/strings.test.ts` checks that every `audit.*` key is either in `ur.ts` or listed here (not both).

Needs native review as well: the `audit.*` entries of `ur.ts` (from AuditUrdu; the date formats `audit.date`, `audit.date_short`, `audit.date_long` are only the order "day month", month names from `alerts.months`, integrator O12).

120 keys.

| Key | English | Note |
|---|---|---|

## VU1 (voids)

Keys in `apps/client/src/i18n/en.ts` added by lane VU1 (handoff 04 CHANGES §2.1–§2.8) with no entry in `ur.ts`. They show in English on an Urdu page until translated (01a S49 fallback). The Urdu that frames `VoidSheetUrdu`, `VoidPendingUrdu` and `AnswerVoidUrdu` show is in `ur.ts`. `apps/client/test/voids-i18n.test.ts` checks that every VU1 key is either in `ur.ts` or listed here.

11 keys. ⚠️ QA21-23 (02a v1.1.29 DN-88): the void sheets' keys left this list with draft Urdu in `ur.ts` (native review pending).

| Key | English | Note |
|---|---|---|

Needs native review as well (in `ur.ts`, no frame shows them):

- `line.void` (ووئڈ, was منسوخ… for the 02b placeholder).
- `alert.void_approval.lock` ({table} · ووئڈ · {requester}, the 02b comp lock pattern; 01d's labels test needs every `alert.*` key in `ur.ts` or the 01d to-do list).
- `admin_stock.errors.DAY_CLOSE_BLOCKED_one` (the singular of the 01a plural, 04 v1.0.4 §8).
- `admin_stock.errors.DAY_CLOSE_BLOCKED` and `_one`: the 01a Urdu says آئٹم ہٹانے کی درخواستیں ("requests to remove an item") where the 04 frames say ووئڈ (void). One word for both, after native review.

## 05 P0.15

Audit actions, groups and the `walk_out` void reason (05 rows V-2, V-3; owner ruling R-28, 2026-11-19).

Keys in `apps/client/src/i18n/en.ts` added by 05 task P0.15 with no entry in `ur.ts`; they show in English on an Urdu page until translated (01a S49 fallback). `strings.test.ts` checks that every `audit.*` key is either in `ur.ts` or listed here (not both).

36 keys.

| Key | English | Note |
|---|---|---|

## 02b-TK (04 v1.0.9)

Audit actions of the takeaway pilot (04 v1.0.9 §3.6: 05 V-4, 02b TK-16). Keys in `apps/client/src/i18n/en.ts` with no entry in `ur.ts`; they show in English on an Urdu page until translated (01a S49 fallback).

4 keys.

| Key | English | Note |
|---|---|---|
