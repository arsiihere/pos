import { z } from 'zod';
// 08 v1.4 Part C §6.8, C11a: Meal people wires and bodies (owner only), shared by the cloud routes and apps/client
// (browser-safe: zod only). The phone is returned only here, to the owner; it is never in a snapshot, event or device.

// name 1–60 after trim. zod's max counts UTF-16 code units, the 0028 CHECK char_length(btrim(name)) counts characters:
// zod is never looser (a non-BMP character counts 2 here, 1 in Postgres), so a name that passes here passes the CHECK.
export const MealPersonName = z.string().trim().min(1).max(60);
// spaces and dashes removed (only those: a tab or newline is refused), then an optional leading + and 7–19 digits
export const MealPersonPhone = z
  .string()
  .transform((s) => s.replace(/[ -]/g, ''))
  .pipe(z.string().regex(/^\+?[0-9]{7,19}$/, { message: 'a phone number of 7–19 digits, an optional leading +' }));

export const MealPersonWire = z.object({
  meal_person_id: z.string(),
  name: z.string(),
  phone: z.string(),
  archived: z.boolean(),
});
export type MealPersonWire = z.infer<typeof MealPersonWire>;

// GET /v1/admin/meal-people: active first, then by name
export const MealPeopleListResponse = z.object({ data: z.object({ meal_people: z.array(MealPersonWire) }) });
// POST → 201, PATCH → 200
export const MealPersonResponse = z.object({ data: z.object({ meal_person: MealPersonWire }) });

// Not .strict(): the 08a admin bodies (admin/inventory.ts) are plain z.object, followed here.
export const CreateMealPersonBody = z.object({ name: MealPersonName, phone: MealPersonPhone });

// at least one field (archived: true = archive, false = restore)
export const PatchMealPersonBody = z
  .object({ name: MealPersonName.optional(), phone: MealPersonPhone.optional(), archived: z.boolean().optional() })
  .refine((b) => b.name !== undefined || b.phone !== undefined || b.archived !== undefined, { message: 'at least one field is required' });

export type MealPeopleListData = z.infer<typeof MealPeopleListResponse>['data'];
export type MealPersonData = z.infer<typeof MealPersonResponse>['data'];
export type CreateMealPersonRequest = z.input<typeof CreateMealPersonBody>;
export type PatchMealPersonRequest = z.input<typeof PatchMealPersonBody>;
