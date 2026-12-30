// ⚠️ 12 DR-3 (02q QA P1-18): the snapshot → compute.ts mapping lives in @pos/events `billing-rules.ts`, shared with the
// client's order screen; the hub's modules read it from here as before.
export {
  builtInBillingDefaults,
  computeModes,
  computeRulesAt,
  hubBilling,
  MIN_EFFECTIVE_FROM,
  newOrderCashDue,
  ruleInForce,
  withModesOn,
  type BuiltInBillingDefaults,
  type HubBilling,
} from '@pos/events';
