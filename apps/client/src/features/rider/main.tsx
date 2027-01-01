import { riderNative } from './native';
import { renderRider } from './render';

// 12r RA-1: the entry inside the APK (`pnpm --filter @pos/client build:rider` → apps/rider/www). The stand-in is not in it.
const native = riderNative(window);
if (native === null) throw new Error('RiderNative missing: this page runs only inside the rider app');
renderRider(native);
