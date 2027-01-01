import { piece, t } from './index';
import { fill } from './en';

/** 03b v1.0.55 KR4-2: "Karahi 8 min late", the same words on every screen; a name that ends in a number is set apart ("Seekh ×6 · 21 min late"). */
export const itemLateText = (name: string | null, minutes: number): string =>
  name === null ? fill(t('pass.r4.late'), { n: String(minutes) }) : fill(t('pass.r4.item_late'), { item: `${piece(name)}${/\d$/.test(name) ? ' ·' : ''}`, n: String(minutes) });
