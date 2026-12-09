import '../../../app/ui-kit-admin';
import { mount } from '../../../app/mount';
import { createFoodCostApi } from './api';
import { FoodCostApp } from './FoodCost';

// 08 v1.4 Part C §8 item 4 (00 row H-1): the /admin/food-cost/ entry.
const api = createFoodCostApi({ onSignedOut: () => {} });

mount(<FoodCostApp api={api} />);
