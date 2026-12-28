import { UNCLAIMED_HOLDER } from '@pos/domain';
import { t } from '../../../i18n';
import type { MapTile } from './contracts';

/** 02q §3.5: the table was opened by a guest's order and nobody has taken it yet. */
export const isNobodys = (tile: Pick<MapTile, 'holder'>): boolean => tile.holder?.staff_id === UNCLAIMED_HOLDER;

/** The holder's name for a sentence or a label; "Nobody" for a table of nobody. */
export const holderName = (tile: Pick<MapTile, 'holder'>): string => (isNobodys(tile) ? t('tables.nobody') : (tile.holder?.name ?? ''));
