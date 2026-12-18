import type { Doc, DocBlock } from '@pos/domain';
import { formatKeyCode, keyCodeGroups } from './key-code.js';

// 10 A23, A23a (HA5-21, HA16-13): the backup key card.
// - buildKeyCardDoc: pure renderer into 03c's receipt `Doc` — branch name, date, the key as Crockford base-32 groups
//   plus one check group (key-code.ts), and a QR of the same code. The check group is the last group printed, so "the
//   last 4 characters of the card" are the check group (the last-4 confirm).

const GROUPS_PER_LINE = 4;

export function buildKeyCardDoc(o: { branch_name: string; date: string; key: Uint8Array; cols: 32 | 48 }): Doc {
  const groups = keyCodeGroups(o.key);
  const lines: DocBlock[] = [];
  for (let i = 0; i < groups.length; i += GROUPS_PER_LINE) {
    lines.push({ text: groups.slice(i, i + GROUPS_PER_LINE).join(' '), bold: true, h: 2 });
  }
  return {
    width_cols: o.cols,
    blocks: [
      { text: 'BACKUP KEY CARD', align: 'center', bold: true, w: 2, h: 2 },
      { text: o.branch_name, align: 'center', bold: true },
      { text: o.date, align: 'center' },
      { rule: true },
      { text: 'Needed to restore a backup of this hub.' },
      { text: 'Keep it away from the hub and the USB drive.' },
      { rule: true },
      ...lines,
      { feed: 1 },
      { qr: formatKeyCode(o.key) },
      { cut: true },
    ],
  };
}
