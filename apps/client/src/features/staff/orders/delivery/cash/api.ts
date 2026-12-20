import type { HubResult } from '../../../../../api/hub-admin';
import type { StaffTransport } from '../../api';
import type { RiderCashBody, WriteOffReason } from './model';

// 12 v1.4 §6.3 Q2 `rider-cash` and §6.1 #9 RepayRiderShort / #10 WriteOffRiderShort (hub `delivery/queries/rider-cash.ts`,
// `delivery/commands/rider-shorts.ts`), on the staff api. Payloads as the hub's schemas take them.

export interface RiderCashApi {
  riders(): Promise<HubResult<RiderCashBody>>;
  repay(p: { repayment_id: string; receivable_id: string; amount_minor: number; mode_id: string }): Promise<HubResult<{ receivable_id: string; open_minor: number }>>;
  writeOff(p: { write_off_id: string; receivable_id: string; amount_minor: number; reason_code: WriteOffReason; note?: string }): Promise<HubResult<{ receivable_id: string; open_minor: number }>>;
}

export function riderCashApi(staff: StaffTransport): RiderCashApi {
  return {
    riders: () => staff.query<RiderCashBody>('/queries/rider-cash'),
    repay: (p) => staff.command('RepayRiderShort', p),
    writeOff: (p) => staff.command('WriteOffRiderShort', p),
  };
}
