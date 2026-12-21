import '../../../app/ui-kit-admin';
import { mount } from '../../../app/mount';
import { createCustomersAdminApi } from './api';
import { BackfillApp } from './Backfill';

// 13 v1.1 row H-2 (00 HPA): the /admin/customers/backfill/ entry.
const api = createCustomersAdminApi({ onSignedOut: () => {} });

mount(<BackfillApp api={api} />);
