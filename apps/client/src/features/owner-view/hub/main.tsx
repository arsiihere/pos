import '../../../app/ui-kit-admin';
import { mount } from '../../../app/mount';
import { OwnerViewHubShell } from './Shell';

// 07 v0.9.3 §8: the /admin/owner/ entry (admin-owner). Batch 4 wires the page; the shared screens and the hub adapter
// (hubOwnerApi) come in batch 6.
mount(<OwnerViewHubShell />);
