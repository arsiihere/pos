import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';

/**
 * ⚠️ 02a v1.1.36 DN-106 (QA27 #23): a free table tapped by someone who can't seat it (no Order taker role, no
 * `take-order`) does not open; the toast says why. One text for the phone map and the tablet floor.
 */
export const freeTapToast = (table: string): string => fill(t('tables.toast.free_no_seat'), { table });
