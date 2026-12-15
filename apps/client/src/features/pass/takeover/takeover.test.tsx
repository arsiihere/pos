import type { LineDetail } from '@pos/domain';
import type { KdsStationBody, StationPlanBody, WsServerMessage } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { HubResult } from '../../../api/hub-admin';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { registerLineAction, type LineActionCtx } from '../../kds/slots';
import { ShellContext, type Shell } from '../../staff/shell/hooks';
import { createLiveBus } from '../../staff/shell/live';
import type { PointStation, PointViewBody } from '../contracts';
import { passLiveOf, type PassLive } from '../live';
import { PassScreen } from '../PassScreen';
import { t } from '../../../i18n';

// 03b v1.0.8 §3.6, §8 (Q-50, Q-56; P4): a dark station of this point — ~~a section "{Station} screen offline" with its
// Now / Next rows~~ ⚠️ 03b v1.0.46 KR3-19 (owner, part 2): the takeover panel is gone. The red strip under the top bar
// says it ("Tandoor screen is offline — cook its dishes from here") and carries what only the panel had: Give me more
// and that station's lanes; its dishes get Start / Done on the cards (KR3-1, as every station's); the card's Reprint
// (KR3-3) replaces the per-row one; when the takeover ends with dishes still out → "Tandoor screen is back".
// Every behaviour test of the panel is kept here, pointed at where the behaviour now lives.

const ST = 'ST-TANDOOR';

function detail(id: string, over: Partial<LineDetail> = {}): LineDetail {
  return {
    order_item_id: id,
    order_id: `O-${id}`,
    station_id: ST,
    point_id: 'PT',
    identifier: { kind: 'table', label: 'T4 + T5' },
    order_type: 'dine_in',
    item_name: 'Naan',
    units: 6,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 300_000,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
    ...over,
  };
}
const nowLine = (id: string, over: Partial<KdsStationBody['now'][number]> = {}): KdsStationBody['now'][number] => ({
  ...detail(id),
  stage: 'added',
  fired_at: 1_000,
  started_at: null,
  mark: null,
  done_undone: false,
  ...over,
});
const body = (over: Partial<KdsStationBody> = {}): KdsStationBody => ({
  station_id: ST,
  day_open: true,
  sound_volume: 70,
  has_printer: false,
  lanes: { lanes_on: 2, lane_count: 2 },
  now: [],
  details: [],
  ...over,
});
const plan = (ids: string[]): StationPlanBody => ({
  station_id: ST,
  as_of_seq: 1,
  lines: ids.map((id) => ({ order_item_id: id, order_id: `O-${id}`, fire_ms: 50_000, deadline_ms: 90_000, mark: null, frozen: true })),
});
const STATIONS: PointStation[] = [
  { station_id: 'ST-KARAHI', name: 'Karahi', lanes: { lanes_on: 1, lane_count: 1 }, dark: false },
  { station_id: ST, name: 'Tandoor', lanes: { lanes_on: 2, lane_count: 2 }, dark: false },
];
const view = (over: Partial<PointViewBody> = {}): PointViewBody => ({ point_id: 'PT', stations: STATIONS, orders: [], takeovers: [], ...over });

let seq = 10;
const ev = (event_type: string, payload: Record<string, unknown>): WsServerMessage => ({ type: 'event', seq: (seq += 1), event: { event_id: `E${seq}`, event_type, schema_version: 1, payload } });

function setup(o: { runPass?: boolean; answers?: Record<string, Array<HubResult<unknown>>> } = {}) {
  const live = createLiveBus();
  const sent: Array<{ type: string; payload: unknown }> = [];
  const toasts: string[] = [];
  const shell = {
    live,
    clock: { nowMs: () => 20_000, utcOffsetMs: 0 },
    api: {
      roster: () => new Promise(() => undefined),
      command: (type: string, payload: unknown) => {
        sent.push({ type, payload });
        return Promise.resolve(o.answers?.[type]?.shift() ?? { ok: false, error: { kind: 'network' } });
      },
      query: () => Promise.resolve({ ok: false, error: { kind: 'network' } }),
    },
    permissions: { allowed: (p: string) => p === 'run-pass' && o.runPass !== false },
    toasts: { show: (t: { text: string }) => toasts.push(t.text) },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Asif' },
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
  } as unknown as Shell;
  const pass: PassLive = passLiveOf(shell);
  const raw = (f: WsServerMessage) => {
    // the staff page's onFrame: the bus, then the Pass (IR-17)
    live.frame(f);
    pass.frame(f);
  };
  return { shell, raw, sent, toasts };
}

let m: Mounted;
afterEach(() => m?.unmount());
function show(shell: Shell) {
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <PassScreen />
    </ShellContext.Provider>,
  );
}

/** a Pass order with dishes at the Tandoor (the dark station) and the Karahi */
const pointLine = (id: string, stage: 'added' | 'cooking' | 'done', over: Partial<LineDetail> = {}) => ({ ...detail(id, { order_id: 'O1', ...over }), stage, handed_over: false, fired_at: 1_000, started_at: stage === 'added' ? null : 5_000 });
const withOrder = (lines: ReturnType<typeof pointLine>[], over: Partial<PointViewBody> = {}): PointViewBody =>
  view({ orders: [{ order_id: 'O1', identifier: { kind: 'table', label: 'T4 + T5' }, placed_at: 0, ready: null, lines }] as unknown as PointViewBody['orders'], ...over });
const dark = (list: PointStation[] = STATIONS) => list.map((st) => (st.station_id === ST ? { ...st, dark: true } : st));
const pill = () => m.container.querySelector<HTMLElement>(`[data-offline="${ST}"]`);
const cardRow = (id: string) => m.container.querySelector<HTMLElement>(`article.pc .pl[data-id="${id}"]`)!;

describe('[03b §3.6, ⚠️ v1.0.46 KR3-19] an offline station: the red strip + Start / Done on the cards (no takeover panel)', () => {
  it('[03b §3.6, KR3-19] no panel; the red strip; Start / Done on the card rows; Give me more and Lane on the strip under run-pass', async () => {
    const s = setup({ answers: { StartItem: [{ ok: true, data: { started: ['A'] } }], GiveMeMore: [{ ok: true, data: { pulled: null } }] } });
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: withOrder([pointLine('A', 'added'), pointLine('B', 'cooking')]), station_plan: [plan(['N1'])] } });
    show(s.shell);
    expect(pill()).toBeNull();
    s.raw({ type: 'station_takeover', station_id: ST, active: true, view: body({ now: [nowLine('A'), nowLine('B', { stage: 'cooking', started_at: 5_000 })] }) });
    s.raw({ type: 'point_view_refresh', view: withOrder([pointLine('A', 'added'), pointLine('B', 'cooking')], { stations: dark() }) } as unknown as WsServerMessage);
    await flush();
    // KR3-19: no section anywhere; the strip says it, in red
    expect(m.container.querySelector('section.tko')).toBeNull();
    expect(pill()?.querySelector('b')?.textContent).toBe('Tandoor screen is offline');
    // the dark station's dishes: Start on the waiting row, Done on the cooking one — one pill each (KR3-1, KR3-22)
    expect([...cardRow('A').querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Start']);
    expect([...cardRow('B').querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Done']);
    m.click(m.button('Start', cardRow('A')));
    await flush();
    expect(s.sent[0]).toEqual({ type: 'StartItem', payload: { order_item_id: 'A' } });
    // Give me more (was in the section's header) is on the red pill; the lanes (2) keep their tile in the strip
    m.click(m.button('Give me more', pill()!));
    await flush();
    expect(s.sent[1]).toEqual({ type: 'GiveMeMore', payload: { station_id: ST } });
    expect(m.container.querySelector('[data-station-strip]')?.textContent).toContain('Lane Off');
    m.unmount();

    // without run-pass: the strip and the rows only, no buttons on the pill or the rows
    const r = setup({ runPass: false });
    r.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: withOrder([pointLine('A', 'added')], { takeovers: [body({ now: [nowLine('A')] })], stations: dark() }) } });
    show(r.shell);
    expect(pill()).not.toBeNull();
    expect(pill()?.querySelectorAll('button')).toHaveLength(0);
    expect(cardRow('A').querySelectorAll('button')).toHaveLength(0);
  });

  it('[QA BUG-17; 03b §3.6, KR3-19] Start on an offline station\'s dish never fails silently: the hub\'s refusal or no answer shows why on the card; a single-tap station shows Done only', async () => {
    const s = setup({ answers: { StartItem: [{ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'A', stage: 'added' } } }] } });
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: withOrder([pointLine('A', 'added'), pointLine('B', 'added', { item_name: 'Roti' })], { takeovers: [body({ now: [nowLine('A'), nowLine('B')] })], stations: dark() }) } });
    show(s.shell);
    await flush();
    const card = () => m.container.querySelector<HTMLElement>('article.pc')!;
    m.click(m.button('Start', cardRow('A')));
    await flush();
    expect(s.sent[0]).toEqual({ type: 'StartItem', payload: { order_item_id: 'A' } });
    // the hub says it is not fired yet (stage added): "Not due yet" on the card (ScreenlessActions' refusal)
    expect(card().querySelector('.pc__msg')?.textContent).toBe('Not due yet');
    // no answer from the hub (the answers ran out: network) — asked again once with the same id, then it says so
    m.click(m.button('Start', cardRow('B')));
    await flush();
    expect(s.sent.filter((c) => c.type === 'StartItem' && (c.payload as { order_item_id: string }).order_item_id === 'B').length).toBeGreaterThanOrEqual(1);
    expect(card().querySelector('.pc__msg')?.textContent).toBe(t('answer.error.offline'));
    m.unmount();

    // a single-tap station (branch config): the row offers Done, never a Start the hub refuses
    const one = setup();
    (one.shell as unknown as { config: unknown }).config = { snapshot: () => ({ stations: [{ station_id: ST, completion_mode: 'single_tap' }] }), subscribe: () => () => undefined };
    one.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: withOrder([pointLine('A', 'added')], { takeovers: [body({ now: [nowLine('A')] })], stations: dark() }) } });
    show(one.shell);
    await flush();
    const labels = [...cardRow('A').querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).not.toContain('Start');
    expect(labels.some((x) => (x ?? '').includes('Done'))).toBe(true);
  });

  it('[03b Q-50, KR3-19] no row asks for a "takeover" line action any more: the card\'s Reprint (KR3-3) prints its dishes, the dark station\'s included', async () => {
    const seen: LineActionCtx[] = [];
    const off = registerLineAction((_line, ctx) => {
      seen.push(ctx);
      return null;
    });
    try {
      const s = setup();
      s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: withOrder([pointLine('A', 'added')], { takeovers: [body({ has_printer: true, now: [nowLine('A')] })], stations: dark() }) } });
      show(s.shell);
      await flush();
      expect(seen.some((c) => c.surface === 'takeover')).toBe(false);
      expect(cardRow('A')).not.toBeNull();
    } finally {
      off();
    }
  });

  it('[03b Q-56] takeover end with dishes still out → toast "Tandoor screen is back"; end with nothing left → no toast', async () => {
    const s = setup();
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view() } });
    show(s.shell);
    s.raw({ type: 'station_takeover', station_id: ST, active: true, view: body({ now: [nowLine('A')] }) });
    await flush();
    s.raw({ type: 'station_takeover', station_id: ST, active: false });
    await flush();
    expect(m.container.querySelector('section.tko')).toBeNull();
    expect(s.toasts).toEqual(['Tandoor screen is back']);

    // again, but every line got done and left before the end: it ends quietly
    s.raw({ type: 'station_takeover', station_id: ST, active: true, view: body({ now: [nowLine('B')] }) });
    s.raw(ev('ItemServed', { order_item_ids: ['B'], source: 'tap' }));
    await flush();
    s.raw({ type: 'station_takeover', station_id: ST, active: false });
    await flush();
    expect(s.toasts).toEqual(['Tandoor screen is back']);
  });
});
