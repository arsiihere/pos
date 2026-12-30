import '../../../app/ui-kit-admin';
import '../../../../../../packages/ui-kit/components/table-cards.css';
import { mount } from '../../../app/mount';
import { createTableCardsApi } from './api';
import { TableCardsApp } from './TableCards';

// 02q R12-3: the /admin/table-cards/ entry.
mount(<TableCardsApp api={createTableCardsApi({ onSignedOut: () => {} })} />);
