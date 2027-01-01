import { newUlid } from '../../app/ulid';
import { now, renderRider } from './render';
import { riderStandIn, type StandIn } from './stand-in';

// 12r §8.2: the same screens in a browser, over the stand-in, for the e2e tests and Chrome QA. Never in the APK.
// `window.riderStandIn.setOnline(false)` = he left the restaurant's Wi-Fi.
const native = riderStandIn({ fetch: (...a) => fetch(...a), now, newId: () => newUlid(), storage: sessionStorage });
(window as unknown as { riderStandIn: StandIn }).riderStandIn = native;
native.start();
renderRider(native);
