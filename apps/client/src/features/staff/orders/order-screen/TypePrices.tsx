import type { BranchConfig } from '@pos/events';
import { hasTypePrices } from '@pos/events';
import { t } from '../../../../i18n';
import { Ico } from '../../../alerts/ui';
import type { OrderType } from '../contracts';

/** 20 §5 (picture 04): "Delivery prices" at the cart's head, when this type has prices of its own here. */
export function typePricesText(config: BranchConfig | null, type: OrderType): string | null {
  return config !== null && hasTypePrices(config, type) ? t(`cart.type_prices.${type}`) : null;
}

export function TypePrices({ text }: { text: string | null | undefined }) {
  if (text == null) return null;
  return (
    <span className="tprices c-info" data-type-prices="">
      <Ico name="tag" />
      {text}
    </span>
  );
}
