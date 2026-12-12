import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { openSession } from '../../hub/test/helpers/test-hub';
import { itemId, PEOPLE, tableId, type DineDevice, type DineHub, type Who } from './02-dine-fixture';

// ⚠️ 03b v1.0.40 KQ23-15 (QA21-15, pilot gate): the helpers of the tap-table gate (03b-qa23-taps.spec.ts). The people act
// through the hub's API on their own devices (sessions opened at the hub), so the Pass and the kitchen screen are the
// only screens whose layout is measured; every tap measured is a real mouse tap at a point recorded BEFORE the action.

let seq = 0;

export class Api {
  readonly token: string;
  constructor(
    readonly g: DineHub,
    readonly who: Who,
    readonly device: DineDevice,
  ) {
    this.token = openSession(g.hub, { kind: 'staff', staffId: PEOPLE[who].staff_id, deviceId: device.device_id }).token;
  }
  private headers() {
    return { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token };
  }
  async command(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${this.g.baseURL}/commands/${kebab}`, {
      headers: this.headers(),
      data: {
        command_id: `qa23-${process.pid}-${seq}`,
        tenant_id: this.g.tenant_id,
        branch_id: this.g.branch_id,
        command_type: type,
        payload,
        // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
        occurred_at: Date.now(),
        actor_id: PEOPLE[this.who].staff_id,
        device_id: this.device.device_id,
      },
    });
    const body = (await res.json()) as { data?: { result?: Record<string, unknown> } & Record<string, unknown>; error?: unknown };
    expect(res.status(), `${type}: ${JSON.stringify(body.error)}`).toBe(200);
    return { ...(body.data ?? {}), ...(body.data?.result ?? {}) };
  }
  async query<T>(request: APIRequestContext, path: string): Promise<T> {
    const res = await request.get(`${this.g.baseURL}/queries/${path}`, { headers: this.headers() });
    expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
    return ((await res.json()) as { data: T }).data;
  }
}

/** a dine-in order on `table` (one line per name); its order and line ids */
export async function dineOrder(request: APIRequestContext, waiter: Api, table: string, items: readonly string[]): Promise<{ order_id: string; ids: string[] }> {
  seq += 1;
  const order_id = `QA23-${table.replace(/\s/g, '')}-${process.pid}-${seq}`;
  const lines = items.map((n, i) => ({ order_item_id: `${order_id}-${i}`, item_id: itemId(n), quantity: 1 }));
  await waiter.command(request, 'SubmitOrder', { order_id, order_type: 'dine_in', open_table: { table_id: tableId(table), party_size: 2 }, lines });
  return { order_id, ids: lines.map((l) => l.order_item_id) };
}

/** a paid takeaway token (cash at the hub); its order id, line ids and "Token n" */
export async function paidToken(request: APIRequestContext, cashier: Api, items: readonly string[]): Promise<{ order_id: string; ids: string[]; token: string }> {
  seq += 1;
  const order_id = `QA23-TK-${process.pid}-${seq}`;
  const lines = items.map((n, i) => ({ order_item_id: `${order_id}-${i}`, item_id: itemId(n), quantity: 1 }));
  const placed = await cashier.command(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, lines });
  const ref = `order_id=${encodeURIComponent(order_id)}`;
  const v = await cashier.query<{ splits: Array<{ split_no: number; state: string }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?${ref}`);
  const due = v.totals_by_mode.find((x) => x.mode_id === 'cash')!.total_minor;
  const split_no = v.splits.find((x) => x.state === 'open')!.split_no;
  await cashier.command(request, 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  const after = await cashier.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?${ref}`);
  await cashier.command(request, 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: after.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
  return { order_id, ids: lines.map((l) => l.order_item_id), token: String(placed['token']) };
}

/** the whole bill of a paid takeaway returned (asked by the cashier, approved by the manager's PIN) */
export async function refundToken(request: APIRequestContext, cashier: Api, manager: Api, order_id: string): Promise<void> {
  const view = await cashier.query<{ splits: Array<{ invoice: { invoice_id: string } | null }> }>(request, `bill?order_id=${encodeURIComponent(order_id)}`);
  const invoice_id = view.splits.find((s) => s.invoice !== null)!.invoice!.invoice_id;
  const asked = await cashier.command(request, 'ReturnFromInvoice', { invoice_id, lines: 'all', reason_code: 'quality' });
  const alert_id = (asked['pending'] as { alert_id: string }).alert_id;
  await manager.command(request, 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PEOPLE[manager.who].pin });
}

/** a target button: its card (data-order of the Pass card / data-id of the kitchen row) and its kind (btn--start …) */
export interface Target {
  name: string;
  card: string;
  kind: string;
  x: number;
  y: number;
}

const KINDS = ['btn--start', 'btn--done', 'btn--undo', 'btn--confirm', 'btn--ready', 'btn--hand', 'btn--customer', 'rp'];

/** what a finger at (x, y) hits: the card and the button kind, or null */
export async function hitAt(page: Page, x: number, y: number): Promise<{ card: string; kind: string } | null> {
  return page.evaluate(
    ([px, py, kinds]) => {
      const b = document.elementFromPoint(px as number, py as number)?.closest('button');
      if (b === null || b === undefined) return null;
      const card = b.closest('article.pc, article.kl');
      // ⚠️ 03b v1.0.42 KQ24-2: the early-Done ask is drawn in the page layer, outside its card; it names its card
      const id = card?.getAttribute('data-order') ?? card?.getAttribute('data-id') ?? b.getAttribute('data-order') ?? '?';
      const kind = (kinds as string[]).find((k) => b.classList.contains(k)) ?? (b.textContent ?? '').replace(/\s+/g, ' ').trim();
      return { card: id, kind };
    },
    [x, y, KINDS] as const,
  );
}

/** a button about to be tapped: where it is now (centre) and what it is */
export async function aim(page: Page, name: string, button: Locator, scroll = true): Promise<Target> {
  if (scroll) await button.scrollIntoViewIfNeeded();
  await expect(button).toBeVisible();
  const b = (await button.boundingBox())!;
  const x = Math.round(b.x + b.width / 2);
  const y = Math.round(b.y + b.height / 2);
  // what the button is (its card, its kind), from the button itself: a sheet open over it does not change what it is
  const what = await button.evaluate((b, kinds) => {
    const card = b.closest('article.pc, article.kl');
    return { card: card?.getAttribute('data-order') ?? card?.getAttribute('data-id') ?? b.getAttribute('data-order') ?? '?', kind: kinds.find((k) => b.classList.contains(k)) ?? (b.textContent ?? '').replace(/\s+/g, ' ').trim() };
  }, KINDS);
  return { name, card: what.card, kind: what.kind, x, y };
}

/**
 * the gate: after an action, the target is probed where it was (at `probes` ms after the action's moment), then tapped
 * there; a probe or the tap on anything else is a miss. Returns the misses (empty = 100 %).
 */
export async function tapAfter(page: Page, target: Target, probes: readonly number[] = [0, 2_500, 5_000]): Promise<string[]> {
  const misses: string[] = [];
  let t = 0;
  for (const at of probes) {
    if (at > t) await page.waitForTimeout(at - t);
    t = at;
    const hit = await hitAt(page, target.x, target.y);
    if (hit === null || hit.card !== target.card || (hit.kind !== target.kind && !(target.kind === 'btn--done' && hit.kind === 'btn--confirm')))
      misses.push(`${target.name} at +${at} ms hit ${hit === null ? 'nothing' : `${hit.card} · ${hit.kind}`}`);
  }
  await page.mouse.click(target.x, target.y);
  return misses;
}
