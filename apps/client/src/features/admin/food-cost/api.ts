import { createHubAdmin, type HubAdminOptions } from '../../../api/hub-admin';
import { createAdminPageApi } from '../kitchen-screens/api';
import type { FoodCostDay, FoodCostDays } from './types';

// 08 v1.4 Part C §6.5, §6.6 (00 row H-1): the hub client of /admin/food-cost/ (admin session, `view-reports`). Sign-in
// is the admin pages' shared part. Q-54: each read once when its view opens, never on a timer.
export function createFoodCostApi(options: HubAdminOptions) {
  const page = createAdminPageApi(options);
  const admin = createHubAdmin(options);
  return {
    ...page,
    /** 00 M89 / row H-1: the stored sign-in's `view-reports`; absent (a sign-in before H-1) or not a boolean → false.
     *  The hub's 403 stays the authority. */
    canViewReports: (): boolean => admin.permission('view-reports') === true,
    // §6.5
    days: () => page.query<FoodCostDays>('food-cost-days'),
    // §6.6
    day: (businessDayId: string) => page.query<FoodCostDay>(`food-cost-day?business_day_id=${encodeURIComponent(businessDayId)}`),
  };
}

export type FoodCostApi = ReturnType<typeof createFoodCostApi>;
