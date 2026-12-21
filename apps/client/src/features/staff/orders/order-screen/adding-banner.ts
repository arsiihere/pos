import { t } from '../../../../i18n';

/** ⚠️ 12 v1.6 (QA) R3-07 (1): the "Adding to …" banner's words — a delivery is "D3", never "token D3". */
export function addingBanner(order_type: string): string {
  return t(order_type === 'delivery' ? 'dl.qa.adding' : 'ctx.adding');
}
