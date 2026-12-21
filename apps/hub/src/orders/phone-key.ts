// 02b v1.0.25 §3.1 Phone key (R1). ⚠️ Changed by 13 v1.0 (row Q-1, 02b v1.0.68): the rules moved to @pos/domain
// (`phoneKey`, beside `parsePhone`); this module re-exports it so 02b's callers keep their import.
export { phoneKey } from '@pos/domain';
