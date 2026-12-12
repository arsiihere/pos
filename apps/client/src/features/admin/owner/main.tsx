import '../../../app/ui-kit-admin';
import '../../../../../../packages/ui-kit/components/pulse-07-owner.css';
import { mount } from '../../../app/mount';
import { AdminOwnerApp } from './AdminOwner';
import { createHubOwnerApi } from './api';

// 07 v0.9.3 §8 (A4): the /admin/owner/ entry (admin-owner). Hub reads only; the owner app's cloud adapter and its JWT
// code never reach this bundle (test/build-output.test.ts).
const api = createHubOwnerApi({ onSignedOut: () => {} });

mount(<AdminOwnerApp api={api} />);
