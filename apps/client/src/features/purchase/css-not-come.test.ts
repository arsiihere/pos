// 15 v0.3 O-24, picture 59 (QA P8B-29): on the phone the reason was squeezed into a narrow column beside the item.
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '../../../../../packages/ui-kit/components/purchase-orders-15.css'), 'utf8');

it('[15 O-24; QA P8B-29] "Did not come" on the phone: the reason has a line of its own', () => {
  const phone = css.slice(css.lastIndexOf('@media (max-width: 700px)'));
  expect(/\.og-not > li \{([^}]*)\}/.exec(phone)?.[1] ?? '').toContain('flex-direction: column;');
});
