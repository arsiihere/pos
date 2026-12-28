import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../../../packages/ui-kit/tokens.css';
import '../../../../../packages/ui-kit/components/guest.css';
import { GuestApp } from './GuestApp';

// 02q §8.1: the guest's page, served by the guest door only at /q and /q/:code.
const container = document.getElementById('root');
if (container === null) throw new Error('#root missing');
createRoot(container).render(
  <StrictMode>
    <GuestApp />
  </StrictMode>,
);
