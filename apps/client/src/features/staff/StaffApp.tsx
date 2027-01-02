import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { wipeDeviceKeys } from '../../api/hub-admin';
import { pollEvery, withTimeout } from '../../api/net';
import { createHubClock } from '../../app/hub-clock';
import { navigate, useHashRoute } from '../../app/router';
import { chooseLanguage, language, t, type Language } from '../../i18n';
import { fill } from '../../i18n/en';
import { createPortal } from 'react-dom';
import { forwardBandScroll } from './alert-band-scroll';
import { AlertBandSlotContext } from '../alerts/band-slot';
import { ALERT_CONSTANTS } from '@pos/domain';
import { createAnswerSender } from '../alerts/answer';
import { AnswerSheet, NoticeSheet, type Toast } from '../alerts/AnswerSheet';
import { requestStack } from '../alerts/request-stack';
import { Banners } from '../alerts/Banner';
import { followLateDishes } from '../alerts/follow-late';
import { BindingHeader } from '../alerts/BindingHeader';
import { BillScreen, billRefOfSearch } from '../billing/BillScreen';
import { ShiftRoute } from '../desk/shift/ShiftRoute';
import { ManagerRoute } from '../desk/manager/ManagerRoute';
import { InventoryScreen } from '../inventory/InventoryScreen';
import { SuppliersScreen } from '../suppliers/SuppliersScreen';
import { FormsPage, fromOf } from '../forms/FormsPage';
import { DeliveryBoardPage } from './orders/delivery/board/BoardPage';
import { PhoneRoute } from '../desk/devices/PhoneRoute';
import { Inbox, inboxUnseen } from '../alerts/Inbox';
import { DeskAlertStrip, deskStripRows, deskToPay, InStrip, requestCount, subscribeDeskToPay } from '../alerts/DeskStrip';
import { setDiscountReasonLabels, timeText } from '../alerts/labels';
import { Receipts } from '../alerts/Receipts';
import { RequestsToAnswer, requestViews, type RequestRow, type RequestView } from '../alerts/RequestsToAnswer';
import { createAlertConnection, hubSocketUrl, REPLACED_REASON, type SocketLike } from '../alerts/socket';
import { webAudioSink, type AudioSink, type ToneContext } from '../alerts/sounds';
import { createAlertStore, type AlertRow, type AlertStore, type Timers } from '../alerts/store';
import type { WsAlertClosed } from '@pos/events';
import { TestAlert } from '../alerts/TestAlert';
import { Ico, isRequest } from '../alerts/ui';
import { createStaffApi, type Device, type PageMeta, type Resolution, type RosterPerson, type SessionInfo, type SignedIn } from './api';
import { SignIn } from './SignIn';
import { createOrdersApi } from './orders/api';
import { CustomerDisplay } from './orders/customer-display/CustomerDisplay';
import { DISPLAY_CHANNEL, DISPLAY_ROUTE } from './orders/customer-display/channel';
import { pendingCompsOf } from './orders/actions/pending-comps';
import { unpaidRequestsOf } from './orders/unpaid/requests';
import { LateAlertsContext, type LateAlertRow } from './orders/late/late-groups';
import { IdleLock } from './orders/lock/IdleLock';
import { letLeavePass } from './orders/order-screen/leave-pass';
import { useDrafts } from './orders/order-screen/OrderScreen';
import { afterSignIn, keptUnsentOf, type KeptUnsent } from './orders/kept-unsent';
import { holdLeftDrafts } from './orders/drafts/hold-left';
import { NewOrderSheet } from './orders/new-order/NewOrderSheet';
import { QueuedSentCard } from './orders/queue/QueuedSentCard';
import { sayPricesChanged } from './orders/send/prices-changed';
import { QueuedPaidNotice } from './orders/queue/QueuedPaidNotice';
import { DoorReturnWatch } from './orders/delivery/cash/DoorReturnWatch';
import { riderAppOn, useRiderAppOf } from './orders/delivery/shared/rider-app';
import { createEnqueue, queueOf } from './orders/queue/enqueue';
import { useDrainOnReadsBack } from './orders/queue/reads-back';
import { createShellHooks } from './orders/queue/shell-hooks';
import { createShellConfig, type BranchConfigReply } from './shell/config';
import { createContextSlot, TK_BACK_EVENT } from './shell/context-slot';
import { createRushSlot } from './shell/rush-slot';
import { createBarSlot } from './shell/bar-slot';
import { createInputActivity } from './shell/input-activity';
import { readOwnShift, shiftEvent, type OwnShift } from './shell/own-shift';
import { asksForShift, drawerless, ShellBanners, showsShiftBanner } from './shell/ShellBanners';
import { createDayWatch } from './orders/order-screen/day-open';
import type { BusinessDayView } from '../billing/contracts';
import { useSheetLeft, type InventoryReminder } from '../inventory/reminder';
import { startDayMode } from './orders/order-screen/DayNotStarted';
import { money } from './orders/money';
import { ShellContext, type Shell } from './shell/hooks';
import { createLiveBus } from './shell/live';
import { signInSummary } from './shell/signin-summary';
import { createPermissions } from './shell/permissions';
import { pendingVoidsOf } from '../voids/pending';
import { PHONE_QUERY, PORTRAIT_QUERY, useMedia } from './shell/layout';
import { StartDayButton } from './orders/order-screen/DayNotStarted';
import { fallbackScreens, fillsContext, homeOf, landingOf, rememberTab, SCREEN_ROUTE, screenOfPath, tabsOf, visibleScreens } from './shell/screens';
import { handleBack, screenBackStep } from '../native/back-key';
import { consumeFocus, matchStaffRoute, orderHref, routePath, withoutFocus } from './shell/routes';
import { heldDineHref } from './orders/order-screen/held-list';
import type { Draft } from './orders/contracts';
import { isSlotRoute, RouteSlot } from './shell/slots';
import { NotAllowed } from './shell/NotAllowed';
import { createToastBus, ToastView } from './shell/toast';
import { createTablesApi } from './tables/api';
import { HandoverLayer } from './tables/cards/HandoverLayer';
import { floorHref, floorOf, routeFloor } from './tables/map/filters';
import { followReadyAlerts, sharedMapStore } from './tables/map/map-store';
import { PairAgain } from './tables/PairAgain';
import { createLocalFlags } from './tables/local-flags';
import { MeTab, PhoneTabs, type PhoneTab } from './tables/PhoneTabs';
import { WaiterReady, readySub } from './tables/waiter/WaiterReady';
import type { ScreenKey } from '@pos/domain';
import { TopBar } from './tables/TopBar';
import { createPrintSkipDismiss } from '../alerts/labels-03b';
import { AuditLog } from '../audit/AuditLog';
import { createDevicesApi } from '../devices/api';
import { CustomersScreen } from '../customers/CustomersScreen';
import { DeviceList } from '../devices/DeviceList';
import { checkTarget } from '../alerts/deeplink-check';
import { canAnswer as canAnswerRow, tapAlert } from '../alerts/deeplink-tap';
import { dropHandover } from './orders/preload';
import type { OrdersCatchUp } from './orders/contracts';
import { LiveRegion } from '../alerts/LiveRegion';
import { PrintSkipContext, type PrintSkipCtx } from '../alerts/ui';
import { passLiveOf } from '../pass/live';
import { deviceContextOf, nativeBridge, needsAppUpdate, readStaffBuild, revokeNotice, type NativeBridge, type NativeState, type RevokeNoticeKey } from '../native/bridge';
import { anyBusy, createVersionWatch, dialogOpen, readHubBuild } from '../../app/new-version';
import { DeviceHealth } from '../native/DeviceHealth';
import { DeskRoute, useDeskCount } from '../desk/DeskRoute';
import { dt } from '../desk/i18n';
import type { BillingTransport } from '../billing/api';
import './qa5-sizes';
import { useKeyboardUp } from './shell/keyboard';
import { requestClosed } from '../alerts/request-closes';

// 01d task 41: the hub-served staff entry /staff/ (spec §8.1; hand-off PROMPT "Staff entry shell"). Maroon 80 px
// top bar: brand block (mark, branch, device; the third line is the B05 slot, task 42), the segmented nav
// Inbox · Requests (approvers) · Test alert (manage-devices), then Live / Hub offline, the clock and the person
// chip (sign out). Portrait: the nav on its own row. Kiosk: no browser back, the nav is the way back. Phone: a
// bottom tab bar Tables · Orders · Requests (approvers, Q-73) · Inbox · Me. The page is 100dvh; only the lists scroll. Dialogs,
// banners and the toast render inside the .pu root.
// 02a §8, 02b §8 (W0.6, Q-3): the 02 shell — hash routes to the lane slots (shell/routes.tsx, shell/slots.tsx), the
// socket's catch_up / event frames on the live bus (shell/live.ts), the branch settings (shell/config.ts), the full
// effective permissions (§3.15), one toast bus, the queue (25b); all handed down by ShellContext.
// 02 combined wiring (task 28; IR-5, IR-7, IR-11, IR-12): the queue takes the branch auto-send window and the shell's
// unpair path; the queued-and-sent token card sits at the root (also over the sign-in screen, so a sign-in drain is
// caught); the idle lock gets the login's TTL and signs the page out; the late cards get every alert row (open and
// closed); a request_result row is told to the pending-comp store; the map's New order opens 02b's New order sheet.
// 02b-TK A2 item 1 (frames ShellAnatomy, PersonMenu, DayNotStarted; MAPPING TK-SH01–03): the screen's context slot in
// the bar, the person chip's menu (Switch user = the name tiles + PIN with takeover, 00 HPA §6.9 M20; Lock = the idle
// lock now; My shift; Sign out — never one tap), the day / shift banners under the bar on the takeaway screens (the
// catch-up business day; 05 §6.16 own shift, 404 = none). Leaving the order screen holds its unsent cart (C1-5).

const TICK_MS = 15_000;
/** ⚠️ 05 v1.0.62 QA9-5: how often a screen re-reads the hub's clock besides every reconnect */
const HUB_TIME_RESYNC_MS = 5 * 60_000;
/** ⚠️ 00 v1.16 CR-6: reads that were down at least this long re-read every screen when they answer again… */
const REREAD_AFTER_GAP_MS = 3_000;
/** …at most this often */
const REREAD_MIN_GAP_MS = 30_000;
/** 05b M-18: the red bar after the alert service has been disconnected this long */
const ALERTS_DOWN_MS = 60_000;
/** 05b §3.5 (N-5): a kept device is checked again / its trigger retried after this */
const NATIVE_RETRY_MS = 5_000;
/** review B-client #1: after this many checks in a row the retry backs off to NATIVE_BACKOFF_MS */
const NATIVE_RETRY_TRIES = 5;
const NATIVE_BACKOFF_MS = 60_000;
/** 05b M-18: PosNative.health() is polled this often while the page is visible; no answer within the timeout = down */
const HEALTH_POLL_MS = 20_000;
const HEALTH_TIMEOUT_MS = 5_000;
/** 05b M-13: at sign-out the staff-build reload waits for the logout at most this long */
const SIGN_OUT_RELOAD_WAIT_MS = 3_000;
/** 05b M-21: the last device context this page sent (not a secret), so a page load can send it before sign-in */
const NATIVE_CONTEXT_KEY = 'pos-native-context';
/** 05b N-9: the page's token was offered to native through /pair once in this tab */
const NATIVE_OFFERED_KEY = 'pos-native-offered';
/**
 * ⚠️ 05 v1.0.50 QD-13 (R3-35, lead ruling 2026-11-30): a phone device keeps its staff sign-in (the /auth/pin answer,
 * its session token) in sessionStorage — this tab only, gone when the tab closes — as the admin pages keep theirs
 * (00 hub spec M79), so a reload does not sign the manager out. Never on a kiosk or tablet (shared devices). A page
 * load checks it with the hub's session read before the signed-in shell shows; sign out, Switch user, an expired or
 * revoked session (any SESSION_* answer) clear it. The hub's session expiry is unchanged.
 */
const KEPT_SESSION_KEY = 'pos-staff-session';
function keptSession(): SignedIn | null {
  try {
    const v = JSON.parse(storageGet('session', KEPT_SESSION_KEY) ?? 'null') as Partial<SignedIn> | null;
    return v !== null && signedInShape(v) ? (v as SignedIn) : null;
  } catch {
    return null;
  }
}

/**
 * ⚠️ 12 v1.6 (QA, owner D-21 2026-12-21 18:47; QA R3-22 attempt 3), an exception to 05b §2 / 00 HPA §8.1 / 05 QA6-32 for
 * one reload: right before a D-18 reload (the self-reload onto a new build, or the banner's Reload) a signed-in kiosk,
 * desk, tablet or Pass page hands its sign-in to the next load — this tab's sessionStorage, read and removed at the next
 * page start, used only within RELOAD_HANDOVER_MS, on this device, and once the hub's session read names the same staff.
 */
const RELOAD_HANDOVER_KEY = 'pos-staff-reload-handover';
const RELOAD_HANDOVER_MS = 60_000;
type ReloadHandover = SignedIn & { device_id: string; expires_at: number };
function readHandover(): ReloadHandover | null {
  try {
    const v = JSON.parse(storageGet('session', RELOAD_HANDOVER_KEY) ?? 'null') as Partial<ReloadHandover> | null;
    return v !== null && typeof v.device_id === 'string' && typeof v.expires_at === 'number' && signedInShape(v) ? (v as ReloadHandover) : null;
  } catch {
    return null;
  }
}
function signedInShape(v: Partial<SignedIn>): boolean {
  return typeof v.session_token === 'string' && typeof v.staff_id === 'string' && typeof v.display_name === 'string' && typeof v.session_id === 'string' && Array.isArray(v.role_ids) && typeof v.idle_ttl_ms === 'number';
}

function storageGet(kind: 'local' | 'session', key: string): string | null {
  try {
    return (kind === 'local' ? window.localStorage : window.sessionStorage).getItem(key);
  } catch {
    return null;
  }
}
function storageSet(kind: 'local' | 'session', key: string, value: string | null): void {
  try {
    const st = kind === 'local' ? window.localStorage : window.sessionStorage;
    if (value === null) st.removeItem(key);
    else st.setItem(key, value);
  } catch {
    // storage blocked: nothing kept
  }
}
type NativeContext = { always_on: boolean; language: string; lock_task: boolean };
function cachedContext(): NativeContext | null {
  try {
    const v = JSON.parse(storageGet('local', NATIVE_CONTEXT_KEY) ?? 'null') as Partial<NativeContext> | null;
    if (v === null || typeof v.always_on !== 'boolean' || typeof v.lock_task !== 'boolean') return null;
    return { always_on: v.always_on, lock_task: v.lock_task, language: typeof v.language === 'string' ? v.language : 'en' };
  } catch {
    return null;
  }
}
const SEEN_FLUSH_MS = 250;
const SEEN_BATCH = 50;

const browserTimers: Timers = {
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

let audio: AudioContext | null = null;
const browserSink = webAudioSink(() => {
  try {
    audio ??= new AudioContext();
    return audio as unknown as ToneContext;
  } catch {
    return null;
  }
});

/** 05a §6.7: what `GET /queries/session` says of this device (null before sign-in, or on a hub that sends none) */
type DeviceView = NonNullable<SessionInfo['device']>;

interface Me {
  staffId: string;
  name: string;
  allowed: ReadonlySet<string>;
  /** 02a §3.15: the whole Resolution per permission (grant + scope), from /queries/session */
  permissions: Record<string, Resolution> | null;
  /** 02b §8 Device idle lock: the login reply's idle_ttl_ms */
  idleTtlMs: number;
}


export interface StaffAppProps {
  device: Device;
  meta: PageMeta;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  createSocket?: (url: string) => SocketLike;
  sink?: AudioSink;
  timers?: Timers;
  /** 02a §8 Login (tests): forget the pairing keys; default `wipeDeviceKeys` of the pairing store */
  wipeKeys?: () => Promise<void>;
  /** 02a §8 Login (tests): where PairAgain's button goes; default `location.assign` */
  goToPair?: (path: string) => void;
  /** 05b §4.2: the tablet app's PosNative (tests inject a fake); default read from `window.Capacitor`; null = a browser */
  native?: NativeBridge | null;
  /** 05b M-13 (tests): this page's `pos-staff-build` meta; default read from the page */
  staffBuild?: string | null;
  /** 05b M-13 (tests): default `location.reload` */
  reload?: () => void;
}

/** ⚠️ 05 v1.0.55 QA5-13 (R5-13): the phone screens no floating alert card ever covers */
export const PHONE_NO_FLOAT: ReadonlySet<string> = new Set(['/requests', '/approve', '/to-verify', '/inbox', '/day-close', '/trail', '/days', '/reports', '/manager', '/shift', '/bills', '/bill', '/audit', '/devices', '/test-alert', '/rider-trips']);
/** ⚠️ 01d v1.3.31 (QA19-20): the phone screens that list the open requests themselves (the request is on screen) */
const PHONE_REQUEST_LISTS: ReadonlySet<string> = new Set(['/requests', '/approve', '/inbox']);

/**
 * ⚠️ Changed by 01d v1.3.31 (QA19-20, lead ruling; was R5-13: none on those screens): on a phone an URGENT request (every
 * request kind is urgent, 05 R-49 / 04) shows its card on every screen, the Manager tools pages too ("To verify": a
 * Rs 914 refund request only changed the badges) — except the lists that show the request itself. Other cards stay off
 * the R5-13 screens. Rows as given elsewhere.
 */
export function phoneBannerRows<T extends { family: string; answers?: readonly unknown[] | null | undefined }>(rows: readonly T[], path: string, phoneLike: boolean): readonly T[] {
  if (!phoneLike || !PHONE_NO_FLOAT.has(path)) return rows;
  return PHONE_REQUEST_LISTS.has(path) ? [] : rows.filter(isPhoneRequestCard);
}

/**
 * ⚠️ 01d v1.3.32 (QA21-23): a free item (02b `comp`, family `action`) is a request a manager answers too, yet only the
 * badges changed on Manager tools. A row that carries answers is a request: it gets the card like the urgent ones.
 */
function isPhoneRequestCard(r: { family: string; answers?: readonly unknown[] | null | undefined }): boolean {
  return r.family === 'urgent' || (r.answers?.length ?? 0) > 0;
}

/**
 * ⚠️ 01d v1.3.32 (QA21-32): a phone's card sits in the page flow (it pushes the screen down) on the Manager tools pages
 * also when the phone's window is wide (a phone by its device, not its size): there a floating card covered the
 * Requests row and Export CSV. Elsewhere a phone device in a wide window keeps the floating card (01d v1.3.29 #134).
 */
export function phoneCardInFlow(phoneSize: boolean, deviceType: string, path: string): boolean {
  return phoneSize || (deviceType === 'phone' && PHONE_NO_FLOAT.has(path));
}

/**
 * ⚠️ 01d v1.3.41 QA26-3: the phone's alert band — one fixed-height slot between the top bar and the page, kept whenever
 * the card sits in the page flow (`phoneCardInFlow`) and someone is signed in (not on the Switch user names), whether a
 * card shows or not: a card, a toast or a queued card that comes or goes never moves the page under the finger.
 */
export function alertBandShown(cardInFlow: boolean, signedIn: boolean, switching: boolean): boolean {
  return cardInFlow && signedIn && !switching;
}

export function StaffApp(props: StaffAppProps | { device?: undefined; utcOffsetMs?: number }) {
  const route = useHashRoute();
  if (route === DISPLAY_ROUTE) {
    return <CustomerDisplay />;
  }
  return props.device === undefined ? null : <StaffSession {...props} />;
}

function StaffSession({ device, meta, fetch, createSocket, sink, timers, wipeKeys, goToPair, native: nativeProp, staffBuild: staffBuildProp, reload: reloadProp }: StaffAppProps) {
  // 05b §4.2: the bridge once per page (undefined → read from the window)
  const [native] = useState<NativeBridge | null>(() => (nativeProp === undefined ? nativeBridge() : nativeProp));
  const [pageBuild] = useState<string | null>(() => (staffBuildProp === undefined ? readStaffBuild() : staffBuildProp));
  const reloadPage = reloadProp ?? (() => window.location.reload());
  const nativeTimers = timers ?? browserTimers;
  const pairPath = goToPair ?? ((path: string) => window.location.assign(path));
  // 05b M-8: each (alert_id, step) the page shows is reported once
  const reported = useRef(new Set<string>());
  const phone = useMedia(PHONE_QUERY);
  const portrait = useMedia(PORTRAIT_QUERY);
  useKeyboardUp(); // ⚠️ 02b v1.0.62 DN-B85 (QA25T-23): the bars step aside while the keyboard is up
  const route = useHashRoute();
  const [me, setMe] = useState<Me | null>(null);
  const [deviceView, setDeviceView] = useState<DeviceView | null>(null);
  const meRef = useRef<Me | null>(null);
  meRef.current = me;
  // ⚠️ 00 v1.16 CR-10 (QA14-29): the shell's person keeps its identity between renders — a screen memoised on it (the
  // desk's data) was rebuilt on every frame and read everything again (shift, payment modes, fiscal: ~90 a minute)
  const shellMeId = me?.staffId ?? null;
  const meName = me?.name ?? null;
  const shellMe = useMemo(() => (shellMeId === null || meName === null ? null : { staff_id: shellMeId, name: meName }), [shellMeId, meName]);
  const signOutRef = useRef<() => void>(() => {});
  // 02a §8 Login (Q-13): the hub no longer knows this device (roster 401 / 403, socket close 4403)
  const unpairRef = useRef<() => void>(() => {});
  const wipeAndPairRef = useRef<() => void>(() => {});
  // 05b §3.5 (N-5, N-9): the confirmRevoked check (set below)
  const nativeCheckRef = useRef<() => void>(() => {});
  const [nativeNotice, setNativeNotice] = useState<RevokeNoticeKey | null>(null);
  // 05b M-14 / M-18
  const reloadRef = useRef(reloadPage);
  reloadRef.current = reloadPage;
  // ⚠️ 12 v1.6 D-21: writes the one-time hand-over (set below, where the session is known)
  const handOverRef = useRef<() => void>(() => {});
  // ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22 MAJOR), was 05b M-13 (tablets only): every /staff/ page compares its
  // build (the pos-staff-build meta) with the hub's staff_build — at load, on each socket (re)connect, after each sign-in
  // and every 10 min. A new build: the page reloads itself at a safe moment (no open sheet / dialog, an empty cart);
  // until then the banner with Reload, every command refused on the device ("Reload first"), a sign-out reloads.
  const [version] = useState(() =>
    createVersionWatch({
      pageBuild,
      readHubBuild: () => readHubBuild(fetch ?? ((input: string) => window.fetch(input))),
      safe: () => !dialogOpen() && !anyBusy(),
      reload: () => {
        handOverRef.current(); // ⚠️ 12 v1.6 D-21: the D-18 reload (self or the banner's Reload) keeps the sign-in
        reloadRef.current();
      },
      timers: nativeTimers,
    }),
  );
  const stale = useSyncExternalStore(version.subscribe, version.stale);
  useEffect(() => {
    const stop = version.start();
    void version.check();
    return stop;
  }, [version]);
  const [appUpdate, setAppUpdate] = useState(false);
  const [alertsDown, setAlertsDown] = useState(false);
  // a SignIn remount reads the roster again (a kept device's trigger retried, §3.5)
  const [signInKey, setSignInKey] = useState(0);
  const [unpaired, setUnpaired] = useState(false);
  const [wipe, setWipe] = useState<'pending' | 'done' | 'failed'>('pending');
  // the hub counts every accepted command as session activity (commands/route.ts); queries never (§6.7–6.10)
  const activityRef = useRef<() => void>(() => {});
  const hubFetch = useMemo(() => {
    // ⚠️ 00 v1.16 CR-1: every request of the page has the 10 s time limit (the staff api adds its own per request)
    const base = withTimeout(fetch ?? ((input: string, init?: RequestInit) => window.fetch(input, init)));
    return async (input: string, init?: RequestInit): Promise<Response> => {
      const response = await base(input, init);
      if (response.ok && input.includes('/commands/')) activityRef.current();
      return response;
    };
  }, [fetch]);
  // a session counter: replies still in flight from an earlier session are dropped
  const sessionGen = useRef(0);
  // 01d v1.3.2 §3.13.3 (#253 review): every alert id seen closed by an alert_closed frame in this session, read
  // synchronously by a tap's state re-read (a request known only from requests-to-answer leaves that list on close)
  const closedSeen = useRef(new Set<string>());
  // ⚠️ 02b v1.0.30 QK-8 (BUG-26): this sign-in's hub time and whether its summary toast was shown
  const caughtUp = useRef<ReadonlySet<string> | null>(null);
  const summaryShown = useRef(false);

  const api = useMemo(() => createStaffApi({ device, meta, fetch: hubFetch, onSignedOut: () => signOutRef.current(), reloadFirst: () => version.stale() }), [device, meta, hubFetch, version]);
  // ⚠️ 05 v1.0.50 QD-13 (R3-35): a phone keeps its sign-in for this tab; the kept one is checked before it is shown
  const keepSession = device.type === 'phone';
  const lastSignIn = useRef<SignedIn | null>(null);
  // ⚠️ 02a v1.1.23 DN-74: a restored unsent order opens by itself after sign-in only if the person has not acted since
  // the sign-in finished (a tap, a key, a navigation); else they stay where they are and the floor says so
  const drafts = useDrafts();
  const actedRef = useRef(false);
  const [keptUnsent, setKeptUnsent] = useState<KeptUnsent | null>(null);
  useEffect(() => {
    const acted = () => void (actedRef.current = true);
    window.addEventListener('pointerdown', acted, true);
    window.addEventListener('keydown', acted, true);
    window.addEventListener('hashchange', acted);
    return () => {
      window.removeEventListener('pointerdown', acted, true);
      window.removeEventListener('keydown', acted, true);
      window.removeEventListener('hashchange', acted);
    };
  }, []);
  // ⚠️ 12 v1.6 D-21: a D-18 reload's hand-over is checked the same way (not on a phone: it keeps its own sign-in)
  const [restoring, setRestoring] = useState(() => (keepSession ? keptSession() !== null : readHandover() !== null));
  const restoreStarted = useRef(false);
  // 02 shell services (W0.6)
  const liveBus = useMemo(() => createLiveBus(), []);
  // 03b W0.6 IR-17 / IR-17b: the page's one Pass live, made before the socket opens so it sees the first catch-up;
  // the socket's other frames (point_lines, station_takeover, station_notice, station_plan, printed_lines) reach it
  // through onFrame. Clock and api are read at call time (the clock is re-synced at sign-in).
  const apiRef = useRef(api);
  const landOnPass = useRef(false);
  apiRef.current = api;
  const pass = useMemo(() => passLiveOf({ live: liveBus, clock: { nowMs: () => clockRef.current.nowMs() }, api: { roster: () => apiRef.current.roster() } }), [liveBus]);
  const toasts = useMemo(() => createToastBus(), []);
  // 02b-TK TK-SH01: the context slot the screen on the route fills; the day watch for the banner under the bar
  const contextSlot = useMemo(() => createContextSlot(), []);
  const ctxValue = useSyncExternalStore(contextSlot.subscribe, contextSlot.get);
  // 02b-TK A2 item 4 (frame HomeRush): the takeaway screen's rush state; the Live pill is its toggle
  const rushSlot = useMemo(() => createRushSlot(), []);
  const rushValue = useSyncExternalStore(rushSlot.subscribe, rushSlot.get);
  // ⚠️ 03b v1.0.17 §8: the Pass's type tabs in the top bar
  const barSlot = useMemo(() => createBarSlot(), []);
  const barValue = useSyncExternalStore(barSlot.subscribe, barSlot.get);
  const dayWatch = useMemo(() => createDayWatch(liveBus), [liveBus]);
  useEffect(() => () => dayWatch.dispose(), [dayWatch]);
  const dayOpen = useSyncExternalStore(dayWatch.subscribe, dayWatch.state);
  // 02b-TK TK-SH02: Switch user (the name tiles over the signed-in page); Lock screen (each tap a new value)
  const [switching, setSwitching] = useState(false);
  const [lockTick, setLockTick] = useState(0);
  const tablesApi = useMemo(() => createTablesApi(api), [api]);
  const ordersApi = useMemo(() => createOrdersApi(api), [api]);
  const localFlags = useMemo(() => createLocalFlags(), []);
  const shellConfig = useMemo(() => createShellConfig({ load: () => api.query<BranchConfigReply | null>('/queries/branch-config'), live: liveBus }), [api, liveBus]);
  useEffect(() => () => shellConfig.dispose(), [shellConfig]);
  const riderApp = useRiderAppOf(shellConfig); // ⚠️ 12r v0.12 SW-3
  // ⚠️ 01d v1.3.12 DN-2, 05 v1.0.40 DG-14 (B22): request cards read a discount reason as the branch's own label
  useEffect(() => {
    const apply = () => setDiscountReasonLabels((shellConfig.snapshot() as { billing?: { discount_reasons?: Array<{ code: string; label: string }> } } | null)?.billing?.discount_reasons ?? null);
    apply();
    return shellConfig.subscribe(apply);
  }, [shellConfig]);
  // ⚠️ 05 v1.0.86 QA23-4: a live close is stamped on the hub's clock (clockRef, declared below; read only at a frame)
  const store = useMemo(
    () => createAlertStore({ sink: sink ?? browserSink, timers: timers ?? browserTimers, alwaysOn: device.type === 'cashier_kiosk', now: () => clockRef.current.nowMs() }),
    [sink, timers, device.type],
  );
  const [replaced, setReplaced] = useState(false);
  // BUG-12 (00 HPA M46, §6.21; 02b §8): the hub ended the session (socket 4401, or a SESSION_INVALID / SESSION_EXPIRED
  // reply): the sign-in screen says so until the next sign-in
  const [endedByHub, setEndedByHub] = useState(false);
  // every alert_closed frame, also for requests the store does not hold (seen only through requests-to-answer)
  const [closes, setCloses] = useState<ReadonlyMap<string, WsAlertClosed>>(new Map());
  // 04 §8 Pending tag (ruling Q1 (a) on #232): a void request raised, answered, withdrawn or closed reaches this page as
  // an 01d `alert` / `alert_closed` frame; the pending-voids store reads its orders again (the page's latest shell)
  const voidShell = useRef<Shell | null>(null);
  // ⚠️ 02b v1.0.34 QR4-1: the page's unpaid hand-over store (one per live bus), for the alert_closed frames below
  const unpaidRef = useRef<ReturnType<typeof unpaidRequestsOf> | null>(null);
  unpaidRef.current = unpaidRequestsOf({ live: liveBus, api });
  const reloadVoids = () => {
    if (voidShell.current !== null) void pendingVoidsOf(voidShell.current).reload();
  };
  const socketStore = useMemo<AlertStore>(
    () => ({
      ...store,
      onAlert(view) {
        store.onAlert(view);
        if (view.kind === 'void_approval' || view.kind === 'request_result') reloadVoids();
      },
      onCatchUp(rows) {
        store.onCatchUp(rows);
        // ⚠️ 02b v1.0.30 QK-8 (BUG-26): the first catch-up after a sign-in is what was waiting; its rows fold into the summary
        if (caughtUp.current === null) caughtUp.current = new Set(rows.map((r) => r.alert_id));
      },
      onClosed(frame) {
        closedSeen.current.add(frame.alert_id);
        store.onClosed(frame);
        // ⚠️ 12 v1.5 §8 (owner 2026-12-20): a requester's wait outside the store (the delivery cash-once permit) hears it
        requestClosed(frame.alert_id);
        setCloses((m) => new Map(m).set(frame.alert_id, frame));
        // ⚠️ 01d v1.3.37 QA24-5: a closed void request leaves its line's waiting box at once (then the orders are read again)
        if (voidShell.current !== null) pendingVoidsOf(voidShell.current).forget(frame.alert_id);
        reloadVoids();
        // ⚠️ 02b v1.0.34 QR4-1 (QA-R4 BUG-1): a closed unpaid hand-over request leaves its waiting card at once
        unpaidRef.current?.closed(frame.alert_id);
        // ⚠️ 01d v1.3.37 QA24-5: a closed comp request leaves the line's "Waiting for approval" box at once (any device)
        if (voidShell.current !== null) pendingCompsOf(voidShell.current).closed(frame.alert_id);
      },
    }),
    [store],
  );
  // 01d-B05, BF-5: the tablet's binding. The hub sends only the deadline (`alerts_open.binding_route_until`, `binding_route`;
  // null when the binding is not a route); the name is the person who last signed in on this page (AD-T42-1).
  const [bindingUntil, setBindingUntil] = useState<number | null>(null);
  const [boundName, setBoundName] = useState<string | null>(null);
  const conn = useMemo(
    () =>
      createAlertConnection({
        url: hubSocketUrl(),
        deviceType: device.type,
        deviceToken: device.token,
        store: socketStore,
        timers: timers ?? browserTimers,
        // ⚠️ 05 v1.0.71 QA13-5: the last frame's time, on the hub's clock ("Reconnecting… · as of hh:mm")
        now: () => clockRef.current.nowMs(),
        onBindingRoute: setBindingUntil,
        ...(createSocket === undefined ? {} : { createSocket }),
        // 05b D-2: inside the app the page never opens alert mode (AlertService holds it)
        nativeShell: native !== null,
        onShown: (row) => {
          if (native === null) return;
          const key = `${row.alert_id}:${row.step}`;
          if (reported.current.has(key)) return;
          reported.current.add(key);
          void native.reportShown({ alert_id: row.alert_id, step: row.step });
        },
        onFrame: (frame) => {
          liveBus.frame(frame);
          pass.frame(frame);
          // 05a §6.4 step 6, C-1: the device's profile changed; the tabs redraw
          if (frame.type === 'device_profile') {
            setDeviceView((v) => ({ device_id: v?.device_id ?? device.id, screens: frame.screens, access: frame.access, point_id: frame.point_id }));
          }
          // AD-K12 / W-3: the landing is for arrival only; a first catch-up with no point_view ends it
          if (frame.type === 'catch_up' && pass.store.snapshot().view === null) landOnPass.current = false;
        },
        onEnded: (code, reason) => {
          if (code === 4409 || reason === REPLACED_REASON) setReplaced(true);
          else if (code === 4401) {
            signOutRef.current();
            // 05b §3.5 (N-5): a session-socket 4401 is an unpair trigger inside the app too
            if (native !== null) nativeCheckRef.current();
          } else if (code === 4403) unpairRef.current();
        },
      }),
    [device, socketStore, timers, createSocket, liveBus, pass, native],
  );
  useEffect(() => () => conn.dispose(), [conn]);
  useEffect(() => () => store.dispose(), [store]);

  const snap = useSyncExternalStore(store.subscribe, store.snapshot);
  const up = useSyncExternalStore(conn.subscribe, () => conn.isUp());
  // ⚠️ 00 v1.16 CR-6 (QA14-3): "Live" only while frames arrive AND the hub's reads answer; when reads answer again after
  // failing, every screen reads again (the live bus's `reconnect`, the socket stays)
  const readsOk = useSyncExternalStore(api.health.subscribe, () => api.health.ok());
  const readsDownAt = useRef<number | null>(null);
  const lastReread = useRef(-Infinity);
  useEffect(() => {
    const at = performance.now();
    if (!readsOk) {
      readsDownAt.current ??= at;
      return;
    }
    const downAt = readsDownAt.current;
    readsDownAt.current = null;
    // a real gap only (≥ 3 s with no answer), at most once in 30 s: one path that keeps failing never starts a re-read loop
    if (downAt === null || at - downAt < REREAD_AFTER_GAP_MS || at - lastReread.current < REREAD_MIN_GAP_MS) return;
    lastReread.current = at;
    liveBus.reread?.();
  }, [readsOk, liveBus]);
  const liveNow = up && readsOk;
  // ⚠️ 05 v1.0.71 QA13-5 (lead 2026-12-08, MAJOR): "Live" only while data arrives (the socket's 10 s heartbeat watch); a
  // staff socket that had data and lost it reads "Reconnecting… · as of hh:mm" (the last frame), never "Live"
  const heardAt = useSyncExternalStore(conn.subscribe, () => conn.lastHeardAt());
  const mode = useSyncExternalStore(conn.subscribe, () => conn.mode());
  // the live bus hears the socket go down and come back (reconnect) and the page become visible again
  useEffect(() => liveBus.connection(up), [up, liveBus]);
  useEffect(() => {
    const onVisibility = () => liveBus.visibility(document.visibilityState);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [liveBus]);

  // S47: the hub's clock from the page (no device zone)
  const [clock, setClock] = useState(() => createHubClock({ now_ms: meta.hubNowMs, utc_offset_ms: meta.utcOffsetMs }));
  const [nowMs, setNow] = useState(() => clock.nowMs());
  useEffect(() => {
    setNow(clock.nowMs());
    const timer = setInterval(() => setNow(clock.nowMs()), TICK_MS);
    // ⚠️ 05 v1.0.58 QA6 NIT ("header clock one minute off from banner times"): the shell's clock also turns on each
    // minute boundary of the hub clock (it lagged up to 15 s behind a banner stamped now)
    let edge: ReturnType<typeof setTimeout>;
    const atMinute = () => {
      edge = setTimeout(() => {
        setNow(clock.nowMs());
        atMinute();
      }, 60_000 - (clock.nowMs() % 60_000) + 50);
    };
    atMinute();
    return () => {
      clearInterval(timer);
      clearTimeout(edge);
    };
  }, [clock]);
  // ⚠️ 05 v1.0.62 QA9-5 (R9-5, ruling "one clock: every stamp and every screen use the hub's clock"): the page's clock is
  // re-read from the hub on every (re)connect — a hub restart, a socket drop — and every HUB_TIME_RESYNC_MS, so a
  // screen never keeps the base it had at sign-in while the hub's records are stamped by a moved hub clock
  useEffect(() => {
    if (!up) return;
    let live = true;
    const sync = () =>
      void apiRef.current.hubTime().then((time) => {
        if (live && time.ok && time.data !== null) setClock(createHubClock(time.data));
      });
    sync();
    const timer = setInterval(sync, HUB_TIME_RESYNC_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [up]);
  const offset = clock.utcOffsetMs;
  /** ⚠️ 05 v1.0.71 QA13-5: the down pill — "Reconnecting… · as of hh:mm" once this session had data, else "Hub offline" */
  const offText = (): string =>
    mode === 'session' && heardAt !== null ? fill(t('alerts.reconnecting_as_of'), { time: timeText(heardAt, offset) }) : t('alerts.hub_offline');
  const clockRef = useRef(clock);
  clockRef.current = clock;
  // 02b §3.12 (task 28 wiring): the branch auto-send window from the shell config (null until read → the 01a default);
  // 403 DEVICE_REVOKED → the shell's unpair path (hub-admin wipeDeviceKeys, PairAgain; the queue is kept)
  const enqueue = useMemo(
    () =>
      createEnqueue({
        api,
        device,
        clock: () => clockRef.current,
        live: liveBus,
        maxAgeMs: () => shellConfig.config()?.queue_auto_send_max_ms ?? null,
        onDeviceRevoked: () => unpairRef.current(),
      }),
    [api, device, liveBus, shellConfig],
  );
  const shellHooks = useMemo(() => createShellHooks(enqueue), [enqueue]);
  // 20 P-12: every round the hub took, at once or hours later, on whatever page this is
  useEffect(() => queueOf(enqueue)?.onSent((n) => sayPricesChanged(toasts, n.entry.cart_sum, n.result)), [enqueue, toasts]);
  // ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-3): the hub answers again → the waiting orders go now
  const queuePending = useCallback(() => enqueue.pendingCount(), [enqueue]);
  const queueDrain = useCallback(() => queueOf(enqueue)?.drain() ?? Promise.resolve(), [enqueue]);
  useDrainOnReadsBack(readsOk, queuePending, queueDrain);
  const binding = bindingUntil === null ? null : { name: boundName ?? t('bind.someone'), until: bindingUntil };
  // AD-T42-2 (unattended): approximate until 9b. Set at sign-in, moved to hub-now + 2 h by this page's activity
  // (an accepted command), replaced by any binding_route frame.
  activityRef.current = () => {
    if (meRef.current !== null && device.type === 'tablet') setBindingUntil(clock.nowMs() + ALERT_CONSTANTS.binding_route_idle_ms);
  };

  // B03: the list is from when the socket went down (signed in only)
  const [offlineAt, setOfflineAt] = useState<number | null>(null);
  useEffect(() => {
    if (me === null || up) setOfflineAt(null);
    else setOfflineAt((at) => at ?? clock.nowMs());
  }, [up, me, clock]);

  // --------------------------------------------------------------------------------------------- data
  const [inboxLoading, setInboxLoading] = useState(true);
  const [cursor, setCursor] = useState<string | null>(null);
  // ⚠️ 05 v1.0.83 QA21-F2b: the business day the inbox's "Today" section holds (the hub lists that day's rows)
  const [inboxDay, setInboxDay] = useState<string | null>(null);
  // ⚠️ 05 v1.0.86 QA23-4: that day is closed (no day open since): the header labels it "· closed"
  const [inboxDayClosed, setInboxDayClosed] = useState(false);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [roster, setRoster] = useState<RosterPerson[]>([]);

  const [inboxFailed, setInboxFailed] = useState(false);
  /** ⚠️ 14 v0.3 P-24 (08e P7-28): the alert ids an inbox read of this page has listed */
  const inboxRead = useRef(new Set<string>());
  const loadInbox = useCallback(
    async (from: string | null) => {
      const gen = sessionGen.current;
      const [answer, day] = await Promise.all([api.inbox(from), from === null && typeof api.businessDay === 'function' ? api.businessDay() : null]);
      if (gen !== sessionGen.current) return; // an earlier session's reply
      const bday = day?.ok === true ? day.data.day : undefined;
      if (bday !== undefined) {
        setInboxDay(bday?.business_date ?? null);
        setInboxDayClosed(bday !== null && bday.closed_at !== null);
      }
      // a failed read stops the skeleton; the store's rows (socket) stay on screen and the read is retried
      setInboxLoading(false);
      setInboxFailed(!answer.ok);
      if (!answer.ok) return;
      for (const r of answer.data.alerts) inboxRead.current.add(r.alert_id);
      store.onInbox(answer.data.alerts);
      // ⚠️ 05 v1.0.86 QA23-4: the first page is the hub's list of the current business day: a closed row of an earlier
      // day that it no longer lists leaves the inbox (after Start day the list is the new day's, never Day 1's)
      if (bday != null) store.keepDay(bday.opened_at, answer.data.alerts.map((r) => r.alert_id));
      setCursor(answer.data.next_cursor);
    },
    [api, store],
  );
  const inboxRefresh = useRef<() => void>(() => {});
  inboxRefresh.current = () => void loadInbox(null);
  // ⚠️ 05 v1.0.86 QA23-4: Start day / Close the day (on any device) re-reads the inbox and its business day, so the
  // list and its header follow the hub's day without a reload (as day-open.ts does for the order screens)
  useEffect(
    () =>
      liveBus.subscribe((m) => {
        if (meRef.current === null) return;
        if (m.kind === 'event' && (m.event.event_type === 'BusinessDayOpened' || m.event.event_type === 'BusinessDayClosed')) inboxRefresh.current();
      }),
    [liveBus],
  );
  // ⚠️ 03b v1.0.55 KR4-5 (QA KR-12): an open "Running late" follows its dish (a Start after the alert moves its time)
  useEffect(
    () =>
      followLateDishes({
        live: liveBus,
        rows: () => (meRef.current === null ? [] : store.snapshot().rows),
        read: () => {
          const gen = sessionGen.current;
          void api.inbox(null).then((answer) => {
            if (gen === sessionGen.current && answer.ok) store.onInbox(answer.data.alerts);
          });
        },
      }),
    [liveBus, store, api],
  );
  // ⚠️ 14 v0.3 P-24 (08e P7-28): a petty cash request, or the answer to one, may be a supplier's: his name is in no frame
  // (P-24), only in the inbox read. One read for each that came by the socket.
  const pettyRows = snap.rows
    .filter((r) => (r.kind === 'request_result' ? r.request_label_key === 'alert.petty_cash.lock' : r.kind === 'petty_cash') && r.card !== undefined && r.money === undefined)
    .map((r) => r.alert_id)
    .join(',');
  useEffect(() => {
    if (meRef.current !== null && pettyRows.split(',').some((id) => id !== '' && !inboxRead.current.has(id))) inboxRefresh.current();
  }, [pettyRows]);
  const loadRequests = useCallback(async () => {
    const gen = sessionGen.current;
    const answer = await api.requests();
    if (gen === sessionGen.current && answer.ok) setRequests(answer.data.requests);
  }, [api]);

  // re-read requests-to-answer when a request alert arrives, steps or closes (the list is computed by the hub)
  const requestKey = `${snap.rows
    .filter((r) => isRequest(r))
    .map((r) => `${r.alert_id}:${r.step}:${r.state}`)
    .join(',')}|${closes.size}`;
  useEffect(() => {
    if (me === null) return;
    void loadRequests();
  }, [me, requestKey, up, loadRequests]);
  // ⚠️ 05 v1.0.58 QA6-19 (R6-19): the count never lags — a request raised or answered where this device gets no frame
  // (another person's request, a withdrawal) is caught by a re-read every 10 s
  // ⚠️ 00 v1.16 CR-10: never while the last read is in flight; once a minute while the page is hidden
  const signedInId = me?.staffId ?? null;
  useEffect(() => {
    if (signedInId === null) return;
    return pollEvery(() => loadRequests(), 10_000);
  }, [signedInId, loadRequests]);

  // re-read the inbox when the hub is back (a reconnect after a drop, or after a failed read)
  const wasDown = useRef(false);
  const signedInNow = me !== null;
  useEffect(() => {
    if (!signedInNow) {
      wasDown.current = false;
      return;
    }
    if (!up) {
      wasDown.current = true;
      return;
    }
    if (wasDown.current || inboxFailed) {
      wasDown.current = false;
      void loadInbox(null);
    }
  }, [up, signedInNow, inboxFailed, loadInbox]);

  // MarkAlertsSeen, batched (§6.4: up to 50 ids)
  const seenQueue = useRef<string[]>([]);
  const seenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 01d v1.3 §3.13.2 rule 3 (m10, G-1): one MarkAlertsSeen per alert per session; a repeated tap (it navigates and
  // glows again) sends none while the first send is queued, in flight or answered ok. A failed send removes the id,
  // so the next tap sends it again. Cleared with the session (sign-in, sign-out, unpair), as store.reset
  const seenSent = useRef(new Set<string>());
  const markSeen = (id: string) => {
    if (seenSent.current.has(id)) return;
    seenSent.current.add(id);
    if (!seenQueue.current.includes(id)) seenQueue.current.push(id);
    if (seenTimer.current !== null) return;
    seenTimer.current = setTimeout(() => {
      seenTimer.current = null;
      const ids = seenQueue.current.splice(0);
      for (let i = 0; i < ids.length; i += SEEN_BATCH) {
        const batch = ids.slice(i, i + SEEN_BATCH);
        const gen = sessionGen.current;
        // a failed send leaves the set, so a later tap sends it again; an ok reply keeps it (once per alert)
        void api.markSeen(batch).then((answer) => {
          if (!answer.ok && gen === sessionGen.current) for (const id of batch) seenSent.current.delete(id);
        });
      }
    }, SEEN_FLUSH_MS);
  };

  // 02b §8 Table view (task 28 wiring, as 23b's handovers): a request_result row reaching the page makes the pending-comp
  // store read my-requests once per alert (a comp answered elsewhere leaves its waiting card)
  const resultIds = me === null ? '' : snap.rows.filter((r) => r.kind === 'request_result').map((r) => r.alert_id).join(',');
  const resultsTold = useRef(new Set<string>());
  useEffect(() => {
    if (resultIds === '') return;
    const fresh = resultIds.split(',').filter((id) => !resultsTold.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) resultsTold.current.add(id);
    void pendingCompsOf({ orders: ordersApi, live: liveBus }).resultSeen();
    // ⚠️ 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §3.7a, 01d To 02b): the requester's unpaid hand-over result
    void unpaidRequestsOf({ live: liveBus, api }).resultSeen();
  }, [resultIds, ordersApi, liveBus, api]);

  // ------------------------------------------------------------------------------------------ session
  /** The session read's permissions (with `masked`) and device profile, for the person `staffId` (a stale reply is dropped). */
  const applySession = useCallback((staffId: string, info: SessionInfo) => {
    const allowed = new Set(Object.entries(info.permissions).filter(([, r]) => r.grant === 'allowed').map(([p]) => p));
    setMe((m) => (m === null || m.staffId !== staffId ? m : { ...m, allowed, permissions: info.permissions }));
    setDeviceView(info.device ?? null);
  }, []);
  // 05a §10 RF-5, C-1: a `device_profile` push missed while offline is not replayed; after a reconnect the session read
  // gives the current screens (and the masked permissions), so the tabs redraw without it
  useEffect(
    () =>
      liveBus.subscribe((msg) => {
        const who = meRef.current;
        // ⚠️ Changed by 00 v1.21 (HP-6, QA28 #43): + `permissions` — a role change shows without a reload or sign-in
        // ⚠️ 08 v1.4.5 S1b-1: + the device's profile — a screen just ticked also gives its rights
        const reread = msg.kind === 'reconnect' || msg.kind === 'permissions' || msg.kind === 'device_profile';
        if (!reread || who === null) return;
        const gen = sessionGen.current;
        void api.session().then((info) => {
          if (gen === sessionGen.current && info.ok) applySession(who.staffId, info.data);
        });
      }),
    [liveBus, api, applySession],
  );

  // ⚠️ 02b v1.0.62 DN-B83 (QA25T-2 MAJOR): a kill or a restart runs no unmount — when the page starts, every draft this
  // device left (neither held nor a first Send in flight) is held, so the floor, Held and Open orders show it
  const leftHeld = useRef<Promise<number> | null>(null);
  // ⚠️ 12 v1.6 (owner D-21 side 1, DN-74): the drafts this page's start held, by person — one reopens at the sign-in a D-18
  // reload's hand-over gives back (the proof the load was a D-18 reload); a kill, a plain reload or a restart keeps them
  // held (02b DN-B83, QA25T-2). The page start's first sign-in takes or drops them.
  const reloadHeld = useRef(new Map<string, Set<string>>());
  useEffect(() => {
    leftHeld.current ??= holdLeftDrafts(drafts, device.id, (held) => {
      for (const d of held) reloadHeld.current.set(d.staff_id, (reloadHeld.current.get(d.staff_id) ?? new Set()).add(d.draft_id));
    });
  }, [drafts, device.id]);

  /** D-21 side 1 (DN-74): out of Held and onto its order screen (as Held's Resume); false when none is left to reopen */
  const reopenHeld = async (mine: readonly Draft[], ids: ReadonlySet<string>): Promise<boolean> => {
    const d = mine.filter((x) => x.held && ids.has(x.draft_id)).sort((a, b) => b.updated_at - a.updated_at)[0];
    if (d === undefined) return false;
    const gen = sessionGen.current;
    const ok = await drafts.put({ ...d, held: false }).then(
      () => true,
      () => false,
    );
    if (!ok || gen !== sessionGen.current) return gen !== sessionGen.current;
    navigate(d.order_type === 'dine_in' ? heldDineHref(d) : orderHref(d.order_type, d.draft_id));
    return true;
  };

  const signedIn = async (who: SignedIn, handedOver = false) => {
    lastSignIn.current = who;
    void version.check(); // 12 v1.6 D-18: a sign-in compares the builds (R3-22: signed in again on an old page)
    if (keepSession) storageSet('session', KEPT_SESSION_KEY, JSON.stringify(who));
    sessionGen.current += 1;
    setSwitching(false);
    closedSeen.current.clear();
    seenSent.current.clear();
    dropHandover(); // dl cp6: a held tap read never outlives the session
    const gen = sessionGen.current;
    setReplaced(false);
    setEndedByHub(false);
    conn.setSession(who.session_token);
    setInboxLoading(true);
    setMe({ staffId: who.staff_id, name: who.display_name, allowed: new Set(), permissions: null, idleTtlMs: who.idle_ttl_ms });
    // ⚠️ 02b v1.0.30 QK-8 (BUG-26): what was raised before this sign-in folds into one summary toast
    caughtUp.current = null;
    summaryShown.current = false;
    // §3.7: a sign-in refreshes the header; the hub's own deadline (session end + 2 h) replaces this one when it sends it
    setBoundName(who.display_name);
    setBindingUntil(clock.nowMs() + ALERT_CONSTANTS.binding_route_idle_ms);
    // 05a §3.6, §8 C-1: the landing is the last tab, else the first screen of the device's profile, known once the
    // session read answers (below). 03b W0.6 (handoff Q-6): with no profile, a Pass tablet (point_view in the catch-up)
    // lands on the Pass; the socket opens with the session, so its catch-up usually comes after this: the effect below
    // moves the landing then.
    // 01d v1.3.2 §3.13.4 (9b, test 91): only the 9b form, #/inbox?focus=alert:<id> (a notification tap while signed
    // out), is kept through the sign-in: no landing, so the Inbox glows that card. Any other focus lands as today.
    const landing = matchStaffRoute(window.location.hash.replace(/^#/, ''));
    const keepFocus = landing.name === 'inbox' && landing.focus?.kind === 'alert';
    landOnPass.current = false;
    // DN-74: the sign-in finished — what the person does from here counts as acting
    actedRef.current = false;
    setKeptUnsent(null);
    const mineRead = (leftHeld.current ?? Promise.resolve(0)).then(() => drafts.list(device.id, who.staff_id)).catch(() => [] as Draft[]);
    const keptRead = mineRead.then(keptUnsentOf).catch(() => null);
    // D-21 side 1: the hand-over's sign-in takes this person's page-start held drafts (one reopen, newest first)
    const heldRead = (leftHeld.current ?? Promise.resolve(0)).then(() => {
      const ids = handedOver ? reloadHeld.current.get(who.staff_id) : undefined;
      reloadHeld.current.clear();
      return ids;
    });
    const [info, time] = await Promise.all([api.session(), api.hubTime(), shellConfig.refresh()]);
    if (gen !== sessionGen.current) return;
    // S47: re-sync the hub clock from branch-config hub_time (the page's clock is from when it loaded)
    if (time.ok && time.data !== null) setClock(createHubClock(time.data));
    if (info.ok) {
      applySession(who.staff_id, info.data);
      // DN-74: a restored unsent order — opened only if the person has not acted; else never moved (the floor notice)
      const step = keepFocus ? null : afterSignIn(await keptRead, actedRef.current);
      if (gen !== sessionGen.current) return;
      if (step?.kind === 'open') {
        const now = matchStaffRoute(window.location.hash.replace(/^#/, ''), device.type);
        if (!(now.name === 'order' && now.order_type === 'dine_in' && now.id === step.kept.table_id)) navigate(step.kept.href);
      } else if (step?.kind === 'stay') {
        setKeptUnsent(step.kept);
      } else if (handedOver && !keepFocus && !actedRef.current && (await reopenHeld(await mineRead, (await heldRead) ?? new Set<string>()))) {
        // D-21 side 1 (DN-74): a cart the page's start held reopened (no tap, key or navigation since the sign-in)
      } else if (!keepFocus) {
        const profile = info.data.device;
        if (profile === undefined || profile === null) {
          // a hub with no profile: today's landing (the Pass on a point tablet, once the catch-up says so)
          const fb = fallbackScreens(device.type, pass.store.snapshot().view !== null);
          landOnPass.current = !fb.includes('pass') && liveBus.lastSeq() < 0;
          navigate(landingOf(device.id, visibleScreens(fb, createPermissions(info.data.permissions))));
        } else {
          navigate(landingOf(device.id, visibleScreens(profile.screens, createPermissions(info.data.permissions))));
        }
      }
    } else if (!keepFocus) {
      navigate('/inbox');
    }
    void loadInbox(null);
    const people = await api.roster();
    if (gen === sessionGen.current && people.ok) setRoster(people.data.staff);
  };

  const signOut = useCallback(
    (callHub: boolean) => {
      storageSet('session', KEPT_SESSION_KEY, null); // ⚠️ 05 v1.0.50 R3-35: a sign-out (or the hub's) forgets the kept sign-in
      lastSignIn.current = null;
      sessionGen.current += 1;
      closedSeen.current.clear();
      seenSent.current.clear();
      dropHandover(); // dl cp6: a held tap read never outlives the session
      consumeFocus(); // §3.13.4 (#264 review): no focus of this person's carries into the next sign-in
      setOpened(null);
      setKeptUnsent(null); // DN-74: the notice is this person's
      setNewOrder(false);
      setSwitching(false);
      setCloses(new Map());
      setRequests([]);
      setCursor(null);
      setMe(null);
      setDeviceView(null);
      let loggedOut: Promise<unknown> = Promise.resolve();
      if (callHub) {
        loggedOut = api.signOut();
        setBindingUntil(null); // a logout ends the binding (§3.7); an idle sign-out keeps it
      }
      else api.drop();
      conn.setSession(null);
      // BUG-12: nothing of this session's catch-up seeds the next person's screens
      liveBus.forget();
      // 05b M-13 (12 v1.6 D-18): a newer staff build waited for this sign-out; the logout reaches the hub first (at most
      // 3 s), so a reload never leaves the session open on the hub
      if (version.stale()) {
        let done = false;
        const go = () => {
          if (done) return;
          done = true;
          nativeTimers.clearTimeout(wait);
          reloadRef.current();
        };
        const wait = nativeTimers.setTimeout(go, SIGN_OUT_RELOAD_WAIT_MS);
        void loggedOut.then(go, go);
      }
    },
    [api, conn, nativeTimers, liveBus, version],
  );
  signOutRef.current = () => {
    if (meRef.current !== null) setEndedByHub(true);
    signOut(false);
  };
  // ⚠️ 12 v1.6 D-21: the hand-over of this page's sign-in, written only by the D-18 reload (the version watch's reload);
  // nobody signed in, Switch user under way, or a phone (its own kept sign-in) → nothing
  handOverRef.current = () => {
    const who = lastSignIn.current;
    if (keepSession || switching || who === null || api.sessionToken() !== who.session_token) return;
    storageSet('session', RELOAD_HANDOVER_KEY, JSON.stringify({ ...who, device_id: device.id, expires_at: clockRef.current.nowMs() + RELOAD_HANDOVER_MS }));
  };
  // ⚠️ 05 v1.0.50 QD-13 (R3-35): a page load on a phone with a kept sign-in — the hub's session read confirms it
  // (then the sign-in runs as usual) or refuses it (the sign-in screen, the kept one cleared)
  useEffect(() => {
    if (!restoring || restoreStarted.current) return;
    restoreStarted.current = true;
    if (!keepSession) {
      // ⚠️ 12 v1.6 D-21: one load only — removed before anything is asked; this device, not expired, the same staff
      const handover = readHandover();
      storageSet('session', RELOAD_HANDOVER_KEY, null);
      if (handover === null || handover.device_id !== device.id || handover.expires_at <= clockRef.current.nowMs()) return setRestoring(false);
      const who: SignedIn = { session_token: handover.session_token, session_id: handover.session_id, staff_id: handover.staff_id, display_name: handover.display_name, role_ids: handover.role_ids, idle_ttl_ms: handover.idle_ttl_ms };
      api.restore({ token: who.session_token, staffId: who.staff_id });
      void api.session().then((info) => {
        if (info.ok && info.data.staff?.staff_id === who.staff_id) void signedIn(who, true).finally(() => setRestoring(false));
        else {
          api.drop();
          setRestoring(false);
        }
      });
      return;
    }
    const kept = keptSession();
    if (kept === null) return setRestoring(false);
    api.restore({ token: kept.session_token, staffId: kept.staff_id });
    void api.session().then((info) => {
      if (info.ok) void signedIn(kept).finally(() => setRestoring(false));
      else {
        storageSet('session', KEPT_SESSION_KEY, null);
        api.drop();
        setRestoring(false);
      }
    });
  });
  // the pairing keys go (the command queue and the drafts stay), the session and the socket end, PairAgain shows
  // review #193: a ref, not the state — a queue revoke and a socket 4403 in the same tick wipe once
  const unpairedRef = useRef(false);
  // 05b §3.4 / §3.5: inside the app every way to /pair goes through here, once per page
  const pairedOnce = useRef(false);
  const goPairOnce = () => {
    if (pairedOnce.current) return;
    pairedOnce.current = true;
    pairPath('/pair');
  };
  // 05b §3.5 (N-5): inside the app every unpair trigger asks native first; only `revoked: true` wipes
  unpairRef.current = () => {
    if (native === null) wipeAndPair();
    else nativeCheckRef.current();
  };
  const wipeAndPair = () => {
    if (unpairedRef.current) return;
    unpairedRef.current = true;
    sessionGen.current += 1;
    closedSeen.current.clear();
    seenSent.current.clear();
    dropHandover(); // dl cp6: a held tap read never outlives the session
    consumeFocus(); // §3.13.4 (#264 review): no focus of this person's carries into the next sign-in
    setOpened(null);
    setNewOrder(false);
    setSwitching(false);
    setCloses(new Map());
    setRequests([]);
    setCursor(null);
    setMe(null);
    setBindingUntil(null);
    api.drop();
    conn.dispose();
    setUnpaired(true);
    setWipe('pending');
    // M-17 / M-21: the device context this page sent belongs to the old pairing
    storageSet('local', NATIVE_CONTEXT_KEY, null);
    (wipeKeys ?? wipeDeviceKeys)().then(
      () => {
        setWipe('done');
        // 05b §3.4: inside the app a confirmed revoke goes straight to /pair (no page keys left)
        if (native !== null) goPairOnce();
      },
      () => setWipe('failed'),
    );
  };
  wipeAndPairRef.current = wipeAndPair;
  const onUnpaired = useCallback(() => unpairRef.current(), []);

  // ------------------------------------------------------------------------------------- 05b native shell
  // M-21: setSession at load and on every change of the signed-in person (sign-in, sign-out, idle, takeover, 4401)
  const sessionMsg: { signed_in: boolean; staff_id?: string } = me === null ? { signed_in: false } : { signed_in: true, staff_id: me.staffId };
  const sessionRef = useRef(sessionMsg);
  sessionRef.current = sessionMsg;
  const meKey = me?.staffId ?? null;
  // ⚠️ 00 v1.14 M101 (owner 2026-11-28 Q8; QA BUG-12): while someone is signed in, their taps and keys tell the hub they
  // are active (GET /queries/activity, at most once per 60 s); watching the screen does not
  useEffect(() => {
    if (meKey === null) return;
    return createInputActivity({ send: () => void api.query('/queries/activity'), now: () => clockRef.current.nowMs(), target: document }).attach();
  }, [meKey, api]);
  useEffect(() => {
    if (native !== null) void native.setSession(sessionRef.current);
  }, [native, meKey]);
  // M-21: setDeviceContext from the 05a device block (session read, /auth/pin, device_profile push); at a page load
  // before any sign-in, the last context this page sent (native keeps its own copy too, N-1)
  const lastCtx = useRef<NativeContext | null>(null);
  const sentCtx = useRef<string | null>(null);
  const [loadedCtx] = useState(() => cachedContext());
  if (lastCtx.current === null && loadedCtx !== null) lastCtx.current = { ...loadedCtx, language: language() };
  const sendCtx = useCallback(
    (force: boolean) => {
      const c = lastCtx.current;
      if (native === null || c === null) return;
      const key = JSON.stringify(c);
      if (!force && key === sentCtx.current) return;
      sentCtx.current = key;
      void native.setDeviceContext(c);
    },
    [native],
  );
  const deviceCtx = deviceView === null ? null : deviceContextOf(deviceView, language());
  const deviceCtxKey = deviceCtx === null ? null : JSON.stringify(deviceCtx);
  useEffect(() => {
    if (native === null) return;
    if (deviceCtxKey !== null) {
      lastCtx.current = JSON.parse(deviceCtxKey) as NativeContext;
      storageSet('local', NATIVE_CONTEXT_KEY, deviceCtxKey);
    }
    sendCtx(false);
  }, [native, deviceCtxKey, sendCtx]);

  // §3.5 (N-5, N-9): one confirmRevoked at a time; revoked → wipe + /pair; kept → the 00 §8.4 text, checked again
  const checking = useRef(false);
  const nativeRetry = useRef<unknown>(null);
  // checks in a row without a confirmed answer; reset once the session socket is up again (the device works)
  const nativeTries = useRef(0);
  useEffect(() => {
    if (!up || native === null) return;
    nativeTries.current = 0;
    setNativeNotice(null);
  }, [up, native]);
  nativeCheckRef.current = () => {
    if (native === null || checking.current || unpairedRef.current) return;
    checking.current = true;
    void native.confirmRevoked().then((r) => {
      checking.current = false;
      if (unpairedRef.current) return;
      if (r?.revoked === true) {
        setNativeNotice(null);
        wipeAndPairRef.current();
        return;
      }
      // N-9: native holds no token while the page still has its keys: offer them once (the pair page's resumePaired
      // calls setDeviceToken, which is allowed on /pair only); after that, the cannot-confirm notice
      if (r?.reason === 'NO_NATIVE_TOKEN' && storageGet('session', NATIVE_OFFERED_KEY) === null) {
        storageSet('session', NATIVE_OFFERED_KEY, '1');
        goPairOnce();
        return;
      }
      nativeTries.current += 1;
      const reasonNotice = revokeNotice(r === null ? 'no_answer' : r.reason);
      // the hub answered and native's token stands: the trigger is retried; a keep that lasts (the trigger keeps
      // coming back) is shown, never a silent loop
      const hubAnswered = reasonNotice === null;
      setNativeNotice(hubAnswered && nativeTries.current >= 2 ? 'native.notice.cannot_confirm' : reasonNotice);
      if (nativeRetry.current !== null) return;
      // review B-client #1: 5 s for the first tries, then 60 s
      const delay = nativeTries.current >= NATIVE_RETRY_TRIES ? NATIVE_BACKOFF_MS : NATIVE_RETRY_MS;
      nativeRetry.current = nativeTimers.setTimeout(() => {
        nativeRetry.current = null;
        if (!hubAnswered) nativeCheckRef.current();
        else {
          conn.retry();
          setSignInKey((k) => k + 1);
        }
      }, delay);
    });
  };
  useEffect(
    () => () => {
      if (nativeRetry.current !== null) nativeTimers.clearTimeout(nativeRetry.current);
    },
    [nativeTimers],
  );

  // §4.2 `state`: needs_context (N-1), paired: false (§3.5, N-9), the alert socket for the red bar (M-18)
  const [socketState, setSocketState] = useState<NativeState['alert_socket'] | null>(null);
  const gotState = useRef(false);
  const pairedFalseRef = useRef<() => void>(() => {});
  pairedFalseRef.current = () => {
    if (unpairedRef.current) {
      if (wipe === 'done') goPairOnce(); // no page keys left
      return;
    }
    nativeCheckRef.current();
  };
  useEffect(() => {
    if (native === null) return;
    const off = native.onState((st) => {
      gotState.current = true;
      if (st.needs_context === true) {
        void native.setSession(sessionRef.current);
        sendCtx(true);
      }
      if (st.alert_socket === 'up' || st.alert_socket === 'connecting' || st.alert_socket === 'down') setSocketState(st.alert_socket);
      if (st.paired === true) storageSet('session', NATIVE_OFFERED_KEY, null);
      if (st.paired === false) pairedFalseRef.current();
    });
    // M-18: until the first state event, the service's own answer
    void native.health().then((h) => {
      if (h === null || gotState.current) return;
      setSocketState(h.service_connected ? (h.alert_socket ?? 'down') : 'down');
    });
    // M-14: an app older than this page → "Update the app" and an update check
    void native.info().then((info) => {
      if (!needsAppUpdate(info)) return;
      setAppUpdate(true);
      void native.checkForUpdate();
    });
    return off;
  }, [native, sendCtx]);
  // M-18: health() every 20 s while the page is visible — the state event stops when :alerts dies, so the page asks;
  // service_connected false, a rejection (null) or no answer within 5 s is down
  const [healthDown, setHealthDown] = useState(false);
  useEffect(() => {
    if (native === null) return;
    let stopped = false;
    let gen = 0;
    let next: unknown = null;
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const poll = () => {
      gen += 1;
      const mine = gen;
      let settled = false;
      const settle = (down: boolean) => {
        if (settled || stopped || mine !== gen) return;
        settled = true;
        nativeTimers.clearTimeout(timeout);
        setHealthDown(down);
      };
      const timeout = nativeTimers.setTimeout(() => settle(true), HEALTH_TIMEOUT_MS);
      void native.health().then(
        (h) => settle(h === null || h.service_connected !== true),
        () => settle(true),
      );
    };
    const schedule = () => {
      next = nativeTimers.setTimeout(() => {
        next = null;
        if (!visible()) return;
        poll();
        schedule();
      }, HEALTH_POLL_MS);
    };
    const onVisibility = () => {
      if (next !== null) nativeTimers.clearTimeout(next);
      next = null;
      if (!visible()) return;
      poll();
      schedule();
    };
    if (visible()) schedule(); // the first answer is the load-time health() above
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      if (next !== null) nativeTimers.clearTimeout(next);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [native, nativeTimers]);
  const alertsNotUp = healthDown || (socketState !== null && socketState !== 'up');
  useEffect(() => {
    if (!alertsNotUp) {
      setAlertsDown(false);
      return;
    }
    const h = nativeTimers.setTimeout(() => setAlertsDown(true), ALERTS_DOWN_MS);
    return () => nativeTimers.clearTimeout(h);
  }, [alertsNotUp, nativeTimers]);

  // 12 v1.6 D-18 (05b M-13): every socket (re)connect compares the builds again
  const buildWasUp = useRef(false);
  useEffect(() => {
    if (up && !buildWasUp.current) void version.check();
    buildWasUp.current = up;
  }, [up, version]);

  const sender = useMemo(
    () =>
      createAnswerSender({
        link: conn,
        fetch: hubFetch,
        riderApp: () => riderAppOn(shellConfig.snapshot()), // ⚠️ 12r v0.12 SW-3
        // task 40's context(), filled from the staff sign-in and the page (H-10: memory only)
        context: () => {
          const token = api.sessionToken();
          const who = meRef.current;
          if (token === null || who === null) return null;
          return { deviceToken: device.token, sessionToken: token, tenantId: meta.tenantId, branchId: meta.branchId, deviceId: device.id, staffId: who.staffId };
        },
      }),
    [conn, hubFetch, api, device, meta, shellConfig],
  );

  // --------------------------------------------------------------------------------------------- ui state
  // only the id: the sheet reads the live row on every render (a close, an answer elsewhere, a lock view)
  const [opened, setOpened] = useState<string | null>(null);
  // 02a §8 Table map (IR-5): the map's New order opens 02b's New order sheet (Takeaway · Parking)
  const [newOrder, setNewOrder] = useState(false);
  const lastOpened = useRef<AlertRow | RequestView | null>(null);
  const setToast = useCallback((t: Toast) => toasts.show(t), [toasts]);
  const [summaries] = useState(() => new Map<string, string>());

  const held = useMemo(() => new Map(snap.rows.map((r) => [r.alert_id, r])), [snap.rows]);
  const views = useMemo(() => requestViews(requests, held, closes), [requests, held, closes]);
  // ⚠️ 05 v1.0.55 QA5-12 (R5-47): the bell counts open manager requests only (never a kitchen alert)
  // ⚠️ 05 v1.0.58 QA6-19 (R6-19): the bell and the desk strip show the SAME number (`requestCount`)
  const answerable = requestCount({ views, rows: snap.rows });
  const deskPay = useSyncExternalStore(subscribeDeskToPay, deskToPay);

  const allowed = me?.allowed ?? new Set<string>();
  // AD-T41-10 (review fix): from the hub's own list, never from a permission name
  const showRequests = requests.length > 0;
  // 05a §3.6, C-1: items follow the profile's screens and the masked permissions, never the width or the device type
  const permissions = useMemo(() => createPermissions(me?.permissions ?? null), [me?.permissions]);
  const hasPoint = useSyncExternalStore(pass.store.subscribe, () => pass.store.snapshot().view !== null);
  const profileScreens = useMemo(
    () => (deviceView === null ? fallbackScreens(device.type, hasPoint) : deviceView.screens),
    [deviceView, device.type, hasPoint],
  );
  const screens: ScreenKey[] = useMemo(() => (me === null ? [] : visibleScreens(profileScreens, permissions)), [me, profileScreens, permissions]);
  const has = (k: ScreenKey) => screens.includes(k);
  // ⚠️ 02b v1.0.34 QR4-3 (owner 2026-11-29 QA-R4, BUG-3): the tab labels are built for the current language, again on a switch
  const tabsLang = language();
  const tabs = useMemo(() => tabsOf(screens), [screens, tabsLang]);
  const showTest = has('manager') && allowed.has('manage-devices');
  // 04 §8 (VU2, R5): the audit log with view-audit-log granted outright (the hub refuses anything else), laptop and tablet
  const showAudit = has('manager') && allowed.has('view-audit-log');
  // 05a §8 (task 31): the device list, manage-devices unmasked (a listed device); width never decides (C-1)
  const showDevices = has('manager') && allowed.has('manage-devices');
  // 13 v1.3 §8 (12r v0.10 §6.8): listed-only, so never allowed on a shared device
  const showCustomers = riderApp && has('manager') && allowed.has('blacklist-customer');
  const devicesApi = useMemo(() => createDevicesApi(api), [api]);
  // 05 §8 Cashier screen (task 34, R5): the open-bills list with take-payment, kiosk and tablet
  const showBills = has('cashier') && allowed.has('take-payment');
  // ⚠️ 02b v1.0.37 SH-1 (owner 2026-11-29 DESK-UI): the Cash desk tab carries the bills waiting, read on every tab
  // ⚠️ 05 v1.0.65 QA10-5 (R10-5; lead ruling "Phone = desk"): the to-pay list — THE input of the one Ready-to-serve rule
  // (alerts/DeskStrip `readyToServe`) — is read on EVERY device of a person who may take payment (the manager's phone
  // too), not only on a kiosk with a Cash desk; the desk strip, the inbox and the phone's inbox all filter by it.
  const readyRule = allowed.has('take-payment');
  const inboxBadge = useMemo(() => inboxUnseen(snap.rows, readyRule ? deskPay : undefined, device.id), [snap.rows, readyRule, deskPay, device.id]); // ⚠️ 05 v1.0.86 QA23-13: + the device // ⚠️ 05 v1.0.70 QA12-12
  // ⚠️ 05 v1.0.65 QA10-15: the inbox's Answer only on requests this person may answer
  // ⚠️ 05 v1.0.72 QA14-17: "Read only" only where the hub said can_answer false (never for a request the read missed)
  const readOnlyIds = useMemo(() => new Set(views.filter((v) => !v.can_answer).map((v) => v.alert_id)), [views]);
  const deskCount = useDeskCount({ enabled: showBills || readyRule, transport: api as unknown as BillingTransport, live: liveBus, nowMs: clock.nowMs });
  const tabsCounted = useMemo(() => tabs.map((tab) => (tab.key === 'cashier' ? { ...tab, count: showBills ? deskCount : null } : tab)), [tabs, deskCount, showBills]);
  // 05 §8 Shift (task 39, R5): My shift with manage-own-shift granted outright (the hub's registry grant), every device
  const showShift = allowed.has('manage-own-shift');
  // 05 §8 Reports (task 42, R5): X and the Z list with view-reports, kiosk and tablet (frames at 1920 and 1280)
  const showReports = has('manager') && allowed.has('view-reports');
  // 05 §8 Day close (task 41, R5): close-business-day, kiosk and tablet (frames at 1920 and 1280)
  const showDayClose = has('manager') && allowed.has('close-business-day');
  // ⚠️ 05 v1.0.43 DU-23 (owner 2026-11-29 DESK-UI): To verify for the manager holders of §3.14 (05 v1.0.41 DB-4)
  const showVerify = has('manager') && allowed.has('close-shift-for-others');
  const showRiderTrips = riderApp && showVerify; // ⚠️ 12r v0.12 SW-3; 12r v0.10 §6.11; whether the tile stands: ManagerRoute (tracked, or a trail still kept)
  // BUG-18 (05a §3.6 O-16): the routes of a permission-gated screen; once the session read answered, one the person may
  // not use on this device shows Not allowed (never an empty Pass, a skeleton or the inbox in its place)
  const gated: Record<string, boolean> = {
    '/bills': showBills,
    '/bill': showBills,
    '/manager': has('manager'),
    // 17 v0.4 C-28: Manager tools or the Inventory screen on this device
    '/forms': has('manager') || has('inventory'),
    '/reports': showReports,
    '/day-close': showDayClose,
    // ⚠️ 05 v1.0.43 DU-22, DU-23: Closed days and Money trail with view-reports (DB-15); To verify (DB-4)
    '/days': showReports,
    '/trail': showReports,
    '/to-verify': showVerify,
    // ⚠️ 12r v0.12 SW-3: off, these two are not pages at all (as `main`), never "Not allowed"
    ...(riderApp ? { '/rider-trips': showRiderTrips, '/customers': showCustomers } : {}),
    '/audit': showAudit,
    '/devices': showDevices,
    '/test-alert': showTest,
    '/pass': has('pass'),
    // ⚠️ 02b v1.0.27 §8 (owner 2026-11-28 Q11): taking orders needs take-order
    '/takeaway': allowed.has('take-order'),
    '/orders': allowed.has('take-order'),
  };
  // 03b W0.6: Pass first in the nav on a device whose catch-up has a point_view
  // AD-K12 / W-3: leaving the landing route ends the landing too (a late catch-up never moves a person mid-task)
  useEffect(() => {
    if (route !== '/tables') landOnPass.current = false;
  }, [route]);
  useEffect(() => {
    if (!hasPoint || me === null || !landOnPass.current) return;
    landOnPass.current = false;
    // only from the landing, never away from a screen the person chose; never for a person without run-pass (BUG-18)
    if (route === '/tables' && permissions.allowed('run-pass')) navigate('/pass');
  }, [hasPoint, me, route, permissions]);
  // 03c §6.12 (Q-66): ONE DismissPrintSkip sender per signed-in session (keyed on its token), never per render, so a
  // send with no answer keeps its command_id for the next tap and a double tap shares one send; a 404 / 409 / 403
  // re-reads the inbox (the card shows its new state).
  const sessionToken = me === null ? null : api.sessionToken();
  const printSkipDismiss = useMemo(
    () => (sessionToken === null ? null : createPrintSkipDismiss((type, payload, id) => api.command(type, payload, { commandId: id }), () => void inboxRefresh.current())),
    [api, sessionToken],
  );
  const grantRelease = me?.permissions?.['force-release-table-lock'];
  const printSkip = useMemo<PrintSkipCtx | null>(
    () => (printSkipDismiss === null ? null : { grant: grantRelease, dismiss: printSkipDismiss, toast: (text) => toasts.show({ text, tone: 'warn' }) }),
    [printSkipDismiss, grantRelease, toasts],
  );

  // 01d v1.3.1 §3.13.2: a tap is current until the next tap, a session change (sessionGen) or a route change; a
  // stale tap's late check does nothing. The rows as of the last render, for the state re-read after the check.
  const tapGen = useRef(0);
  const liveRows = useRef({ views, held });
  liveRows.current = { views, held };
  // the deep link's own navigation (and its consumeFocus) is not a route change that makes its tap stale: a dine-in
  // slip still opens AnswerSheet when no LateCard renders (dl cs10, M3)
  const ownRoute = useRef<string | null>(null);
  useEffect(() => {
    if (ownRoute.current !== null && withoutFocus(route) === withoutFocus(ownRoute.current)) return;
    ownRoute.current = null;
    tapGen.current += 1;
  }, [route]);
  const seenHere = (row: AlertRow | RequestView) => {
    store.open(row.alert_id);
    markSeen(row.alert_id);
  };
  // the sheet opens only through tap() (rule 1 or rules 4 / 5): a tap's generation guard (tapGen) already stops a
  // stale tap from opening one over a newer tap's sheet, so no second counter is needed (#255 review 2)
  // ⚠️ 01d v1.3.37 QA24-3: a sheet's close closes that request's sheet only — a late close of an earlier sheet (its
  // "Approved" timer, a late answer) never closes the request opened since
  const closeSheet = (alert_id: string | undefined) => setOpened((cur) => (cur === alert_id ? null : cur));
  const openSheet = (row: AlertRow | RequestView) => {
    lastOpened.current = views.find((v) => v.alert_id === row.alert_id) ?? row;
    setOpened(row.alert_id);
  };
  // 01d v1.3.3 §3.13.2 rule 6 "Close returns" (DL Q-K (c)): the return record of the last deep-link navigation, on
  // every device: `from` the route the tap started on, `to` the route it landed on (both without focus). It goes at the
  // next navigation of any kind, on a session change and on a close return. The kiosk shows the Back chip while it is
  // set. For a dine-in OrderScreen start, `seat` is that seating's table and the time (merge resolution on return).
  type ReturnRecord = { from: string; to: string; seat: { table_id: string; seating_id: string; at: number } | null };
  const [back, setBack] = useState<ReturnRecord | null>(null);
  const deepNavigate = (href: string) => {
    ownRoute.current = href;
    const from = withoutFocus(route);
    // no record when the tap lands on the screen the person is already on (#257 review)
    if (withoutFocus(href) !== from) {
      const start = matchStaffRoute(from, device.type);
      let seat: ReturnRecord['seat'] = null;
      if (start.name === 'order' && start.order_type === 'dine_in') {
        const tile = sharedMapStore(tablesApi, liveBus).current()?.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.seating_id === start.id && x.primary_table_id === x.table_id);
        seat = { table_id: tile?.table_id ?? '', seating_id: start.id, at: clock.nowMs() };
      }
      setBack({ from, to: withoutFocus(href), seat });
    }
    // 02b-TK C1-5: a deep link leaves a takeaway cart without the leave guard (its Back returns to it, #105)
    letLeavePass(href);
    navigate(href);
  };
  const routeNow = withoutFocus(route);
  useEffect(() => {
    if (back !== null && routeNow !== back.to) setBack(null);
  }, [back, routeNow]);
  const meId = me?.staffId ?? null;
  useEffect(() => setBack(null), [meId]); // a session change (sign-in, sign-out, another person, unpair)

  /**
   * §3.13.7 "Where a return lands": the hash a close return and the Back chip go to, or null when the start route can
   * no longer be shown (rule 6): no staff route, or its gate is now false for this person.
   */
  const returnTarget = async (rec: ReturnRecord): Promise<string | null> => {
    const path = routePath(rec.from);
    if (path === '/audit') return showAudit ? rec.from : null;
    if (path === '/devices') return showDevices ? rec.from : null;
    if (path === '/customers') return showCustomers ? rec.from : null;
    if (path === '/bills' || path === '/bill') return showBills ? rec.from : null;
    if (path === '/shift') return showShift ? rec.from : null;
    if (path === '/reports') return showReports ? rec.from : null;
    if (path === '/day-close') return showDayClose ? rec.from : null;
    if (path === '/days' || path === '/trail') return showReports ? rec.from : null;
    if (path === '/to-verify') return showVerify ? rec.from : null;
    if (path === '/forms' || path.startsWith('/forms/')) return has('manager') || has('inventory') ? rec.from : null;
    if (path === '/rider-trips') return showRiderTrips ? rec.from : null;
    if (path === '/requests') return showRequests ? rec.from : null;
    if (path === '/test-alert') return showTest ? rec.from : null;
    if (/^\/receipts\/[^/]+$/.test(path)) return showTest ? rec.from : null;
    const start = matchStaffRoute(rec.from, device.type);
    if (start.name === 'pass') return hasPoint ? rec.from : null;
    if (start.name === 'inbox' && path !== '/inbox' && path !== '/' && path !== '') return null; // no staff route
    if (start.name === 'order' && start.order_type === 'dine_in') {
      // never back onto a dine-in OrderScreen without the lock: that table's sheet (Add items takes it again)
      const seat = rec.seat ?? { table_id: '', seating_id: start.id, at: clock.nowMs() };
      const r = await checkTarget(
        { alert_id: '', kind: 'call_waiter', raised_at: seat.at, target: { type: 'table', table_id: seat.table_id === '' ? '-' : seat.table_id, seating_id: seat.seating_id } },
        { orders: ordersApi, tables: tablesApi, heldMap: () => sharedMapStore(tablesApi, liveBus).current() },
      );
      return r.kind === 'open' ? withoutFocus(r.href) : '/tables';
    }
    return rec.from;
  };
  /**
   * A return waits for returnTarget (a dine-in start runs the open check): its result is dropped when the route
   * changed meanwhile (#273 review). A second close / Back tap always changes it: the first tap consumed the
   * record, so the second is the sheet's own close (an immediate navigate).
   */
  const landWhenStill = (target: Promise<string | null>, orElse: string) => {
    const at = withoutFocus(window.location.hash.replace(/^#/, ''));
    void target.then((to) => {
      if (withoutFocus(window.location.hash.replace(/^#/, '')) !== at) return;
      navigate(to ?? orElse);
    });
  };
  /** §3.13.2 rule 6: TableSheet / OrderView closed by the person (its close button, Escape on TableSheet). */
  const closeRouteSheet = (to: string) => {
    // ⚠️ 02a-DINE DN-1 (lane U1a): the table sheet closes to the floor its route carries (`&floor=`)
    const floor = to === '/tables' ? routeFloor(routeNow) : undefined;
    const fallback = floor === undefined ? to : floorHref(floor);
    const rec = back;
    if (rec === null || routeNow !== rec.to) return navigate(fallback); // a sheet opened normally: today's close
    setBack(null);
    landWhenStill(returnTarget(rec), fallback);
  };
  /** The kiosk Back chip: the same returnTarget; a start that can no longer be shown → that sheet's own close. */
  const goBack = () => {
    const rec = back;
    if (rec === null) return;
    setBack(null);
    const here = matchStaffRoute(routeNow, device.type);
    const sheetFallback = here.name === 'table' ? '/tables' : here.name === 'order_view' ? (has('takeaway') ? '/takeaway' : '/orders') : null;
    landWhenStill(returnTarget(rec), sheetFallback ?? rec.from);
  };
  // ⚠️ 05b v1.0.2 TB-1 (QA25T-2 MAJOR): Android Back (native hands it to the page; it never leaves the app) — the top
  // layer closes as Escape closes it, else the screen's own Back (the top bar's slot, the return record), else home
  // from a secondary screen, else nothing
  const screenBackRef = useRef<() => boolean>(() => false);
  screenBackRef.current = () => {
    if (me === null) return false;
    const step = screenBackStep({ ctx: contextSlot.get(), kioskBack: back !== null, route: window.location.hash.replace(/^#/, ''), home: homeOf(screens), tabRoots: screens.map((s) => SCREEN_ROUTE[s]) });
    if (step.kind === 'none') return false;
    if (step.kind === 'tk_back') window.dispatchEvent(new Event(TK_BACK_EVENT));
    else if (step.kind === 'kiosk') goBack();
    else navigate(step.route);
    return true;
  };
  useEffect(() => {
    if (native === null) return;
    return native.onBack(() => void handleBack(document, () => screenBackRef.current()));
  }, [native]);
  // 01d v1.3 §3.13.2: every tappable surface (Inbox cards, requests-to-answer rows, banners, the call banner) goes
  // through the one tap rule: no target → today's tap (seen, then the AnswerSheet / NoticeSheet over the current
  // screen, §8.1); a target → the open check, then the place or the toast
  /**
   * ⚠️ 01d v1.3.36 QA23-3: may the signed-in person answer `alert_id` here — the hub's requests-to-answer row says so
   * (`can_answer`), or the row the store holds carries the signed-in view's answers. One rule for every surface.
   */
  const answerableRow = (alert_id: string): AlertRow | RequestView | null => {
    const view = views.find((v) => v.alert_id === alert_id);
    if (view !== undefined && view.state !== 'closed' && view.can_answer === true) return view;
    const row = held.get(alert_id);
    return row !== undefined && row.state === 'open' && canAnswerRow(row) ? row : null;
  };
  // the floor and the sheet's waiting box answer on the approver's own device only — never the cashier kiosk (02a
  // DN-G18, owner ruling C-3: the kiosk lists waiting approvals as information)
  const ownDevice = device.type !== 'cashier_kiosk';
  const answerHere = {
    can: (alert_id: string) => ownDevice && me !== null && answerableRow(alert_id) !== null,
    open: (alert_id: string) => {
      const row = !ownDevice || me === null ? null : answerableRow(alert_id);
      if (row === null) return false;
      seenHere(row);
      openSheet(row);
      return true;
    },
  };
  const tap = (given: AlertRow | RequestView, source: 'banner' | 'list' = 'list') => {
    // ⚠️ 01d v1.3.36 QA23-3: a card whose row carries no answers (a lock-only view) while the hub lists the request as
    // answerable by this person is answerable (rule 4: Approve / Reject on top) — the same rule as answerHere
    const listed = answerableRow(given.alert_id);
    const row: AlertRow | RequestView = listed !== null && !canAnswerRow(given) ? { ...given, can_answer: true } : given;
    tapGen.current += 1;
    const gen = tapGen.current;
    const session = sessionGen.current;
    void tapAlert(row, {
      source,
      isCurrent: () => tapGen.current === gen && sessionGen.current === session,
      stateNow: () =>
        closedSeen.current.has(row.alert_id) ? 'closed' : (liveRows.current.views.find((v) => v.alert_id === row.alert_id) ?? liveRows.current.held.get(row.alert_id))?.state,
      orders: ordersApi,
      tables: tablesApi,
      heldMap: () => sharedMapStore(tablesApi, liveBus).current(),
      openSlips: () => (liveBus.part('orders') as OrdersCatchUp | undefined)?.open_slips,
      screens: () => deviceView?.screens, // 05a §8 (M-11): absent → today's route
      seen: () => seenHere(row),
      openSheet: () => openSheet(row),
      navigate: deepNavigate,
      settled: () => {
        // this tap's deep link is done: any later route change ends nothing of it. Only the current tap's: a stale
        // tap settling late (its arrival cancelled by a newer tap) must not clear the newer tap's own route (#263 review 2)
        if (tapGen.current === gen) ownRoute.current = null;
      },
      toast: (text) => toasts.show({ text, tone: 'warn' }),
    });
  };

  // the open sheet's row, live: the requests view (latest view wins), else the store's row; a row that left both
  // lists was closed while the sheet was open (requests-to-answer lists open requests only)
  let sheetRow: AlertRow | RequestView | null = null;
  if (opened !== null) {
    const live = views.find((v) => v.alert_id === opened) ?? held.get(opened);
    const last = lastOpened.current;
    const c = closes.get(opened);
    sheetRow =
      live ??
      (last === null
        ? null
        : { ...last, state: 'closed' as const, close_reason: c?.reason ?? last.close_reason, decision: c?.decision ?? last.decision, by_name: c?.by_name ?? last.by_name, close_note: c?.note ?? null });
    if (live !== undefined) lastOpened.current = live;
  }

  // --------------------------------------------------------------------------------------------- routes
  // 01d v1.3 §3.13.5 (m11): the raw checks below take no `focus`; compare the path, so a stray query never unmatches them
  const path = routePath(route);
  // ⚠️ 05 v1.0.47 QA-28 (F36): a sheet whose request closed while open (withdrawn, answered elsewhere) closes when the
  // person moves to another screen; an open request's sheet stays (the tap rule may open it over a new route)
  const sheetClosed = sheetRow !== null && sheetRow.state === 'closed';
  const sheetClosedRef = useRef(sheetClosed);
  sheetClosedRef.current = sheetClosed;
  const pathSeen = useRef(path);
  useEffect(() => {
    if (pathSeen.current === path) return;
    pathSeen.current = path;
    if (sheetClosedRef.current) setOpened(null);
  }, [path]);
  const shiftQueryId = path === '/shift' ? new URLSearchParams(route.split('?')[1] ?? '').get('shift_id') || null : null;
  const receiptsMatch = /^\/receipts\/([^/]+)$/.exec(path);
  const staffRoute = matchStaffRoute(route, device.type);
  // DN-74: the floor's "<table>'s order isn't sent · Open" ends once its order screen is open (Open, or the tile)
  const onKeptOrder = keptUnsent !== null && staffRoute.name === 'order' && staffRoute.order_type === 'dine_in' && staffRoute.id === keptUnsent.table_id;
  useEffect(() => {
    if (onKeptOrder) setKeptUnsent(null);
  }, [onKeptOrder]);
  // C-1: the tab the route belongs to; a route shared by two screens (the order view, zones, held) keeps the last tab
  const orderTypeOf = staffRoute.name === 'order' ? staffRoute.order_type : undefined;
  // ⚠️ 02b v1.0.45 DN-B46 (QA2 D2-19): the open orders list's `?type=dine_in` belongs to Dine in
  const listTypeOf = path === '/orders' ? new URLSearchParams(route.split('?')[1] ?? '').get('type') : null;
  // 17 v0.4 C-25: the forms stand under the screen they were opened from
  const formsHome = path === '/forms' || path.startsWith('/forms/') ? (fromOf(route) ?? (profileScreens.includes('manager') ? 'manager' : 'inventory')) : null;
  const routeKey = staffRoute.name === 'me' ? 'me' : formsHome !== null ? (formsHome === 'inventory' ? 'inventory' : 'manager') : screenOfPath(path, orderTypeOf, listTypeOf);
  // ⚠️ 02b v1.0.45 DN-B44 (QA2 D2-0): the order taker tablet (05a preset ['dine_in']) — `#/takeaway`, `#/orders`
  // (parking), `#/order/takeaway/…`, `#/order/parking/…` go to the floor (the device's home); any device whose profile
  // lacks the takeaway / parking screen does the same (nothing of that screen is drawn on the way). Permission gates stay
  // as they are (Not allowed).
  const offProfile = me !== null && me.permissions !== null && (routeKey === 'takeaway' || routeKey === 'parking') && !profileScreens.includes(routeKey);
  // ⚠️ 02a-DINE DN-G1 client half (lane U1a; CHANGES O-1): a profile whose only screen is Dine in hides the tab bar
  // (the context slot names the screen, filled by the Dine in floor); other profiles keep the brand block
  const dineOnlyProfile = me !== null && profileScreens.length === 1 && profileScreens[0] === 'dine_in';
  const oneScreenDine = dineOnlyProfile && !phone;
  const dineFloor = me !== null && !phone && (staffRoute.name === 'tables' || staffRoute.name === 'table');
  // ⚠️ 02a v1.1.14 §8 (DN-7, frame OrderNew): the dine-in order screen names its table in the bar, with "‹ Floor"
  const dineOrder = me !== null && !phone && staffRoute.name === 'order' && staffRoute.order_type === 'dine_in';
  let page: ReactNode;
  if (unpaired) {
    page = <PairAgain wipe={wipe} {...(goToPair === undefined ? {} : { go: goToPair })} />;
  } else if (me === null && restoring) {
    // ⚠️ 05 v1.0.50 QD-13 (R3-35): the kept sign-in is being checked — neither the shell nor the PIN yet
    page = <main className="body body--signin" aria-busy="true" />;
  } else if (me === null) {
    // ⚠️ 01d v1.3.9 §8.1 (owner 2026-11-28 QA-R2, UX): the signed-out sign-in screen shows NO alerts (was F01's lock
    // panel: up to 3 lock lines, urgent first); alert-mode frames still arrive (sounds, §8.3)
    page = (
      <SignIn
        key={signInKey}
        api={api}
        phone={phone}
        hubNowMs={() => clockRef.current.nowMs()}
        lockPanel={
          endedByHub ? (
            <div className="warnbar" role="status" data-signed-out="">
              <Ico name="lock" />
              {t('shell.signed_out_hub')}
            </div>
          ) : null
        }
        hooks={shellHooks}
        onUnpaired={onUnpaired}
        onSignedIn={(who) => void signedIn(who)}
      />
    );
  } else if (switching) {
    // 02b-TK TK-SH02 Switch user: the route's screen goes (its unsent takeaway is held, C1-5); the PIN takes over
    // ⚠️ 05b v1.0.2 TB-1: Android Back never cancels the PIN switch (`data-back-block`); its own Back does
    page = (
      <>
      <span hidden data-back-block="" />
      <SignIn api={api} phone={phone} lockPanel={null} hooks={shellHooks} {...(device.type === 'tablet' ? { switchSub: t('shell.me.switch_sub_tablet') } : {})} hubNowMs={() => clockRef.current.nowMs()} onUnpaired={onUnpaired} onSignedIn={(who) => void signedIn(who)}
        onBack={() => {
          // ⚠️ 05 v1.0.50 R3-35: Switch user cancelled — the same person goes on, kept again
          if (keepSession && lastSignIn.current !== null) storageSet('session', KEPT_SESSION_KEY, JSON.stringify(lastSignIn.current));
          setSwitching(false);
        }}
      />
      </>
    );
  } else if (offProfile) {
    page = null;
  } else if (me.permissions !== null && (gated[formsHome !== null ? '/forms' : path] === false || (receiptsMatch !== null && !showTest))) {
    page = <NotAllowed onHome={() => navigate(homeOf(screens))} />;
  } else if (staffRoute.name === 'me') {
    page = (
      <MeTab name={me.name} onSignOut={() => signOut(true)} language={{ current: language(), onPick: (next) => pickLanguage(next) }} {...(showShift ? { onShift: () => navigate('/shift') } : {})}>
        {native !== null && <DeviceHealth native={native} />}
      </MeTab>
    );
  } else if (isSlotRoute(staffRoute)) {
    // ⚠️ 05a v1.0.12 OT-1 (02a-DINE U2): a dine-in-only profile has no New order (takeaway / parking) anywhere
    page = <RouteSlot route={staffRoute} alertRows={snap.rows} {...(!(has('takeaway') || has('parking') || has('delivery')) ? {} : { onNewOrder: () => setNewOrder(true) })} />;
  } else if (path === '/manager' && has('manager')) {
    // ⚠️ 05 v1.0.43 DU-21 (owner 2026-11-29 DESK-UI): Manager tools — KPIs, tools, requests, End of day
    page = (
      <ManagerRoute
        screen="home"
        onNavigate={navigate}
        dayOpen={dayOpen === 'open' ? 'open' : dayOpen === 'closed' ? 'closed' : 'unknown'}
        requests={views}
        can={{ today: showReports, trail: showReports, shifts: showDayClose, days: showReports, verify: showVerify, audit: showAudit, devices: showDevices, test: showTest, close: showDayClose, customers: showCustomers, riders: showRiderTrips }}
        {...(allowed.has('close-business-day') ? { startDay: <StartDayButton className="tk-btn tk-btn--lg dk-u3-zonebtn" /> } : {})}
        // ⚠️ 05 v1.0.47 QA-28 (F25): "approve on your own phone — this kiosk is shared" only on a shared (everyone) device
        shared={deviceView?.access === 'everyone'}
        answerPath={phone ? '/approve' : '/requests'}
      />
    );
  } else if (path === '/inventory' && has('inventory')) {
    page = <InventoryScreen />; // 08 Part D §8.1 (08d u1): 05a screen key `inventory`
  } else if (formsHome !== null && (has('manager') || has('inventory'))) {
    page = <FormsPage route={route} home={has('manager') ? 'manager' : 'inventory'} />; // 17 v0.4 C-25
  } else if (path === '/suppliers' && has('suppliers')) {
    page = <SuppliersScreen inventory={has('inventory')} />; // 14 v0.3 P-43: 05a screen key `suppliers`
  } else if (path === '/delivery' && has('delivery')) {
    page = <DeliveryBoardPage />; // ⚠️ 12 v1.4 §8 Board (§11 task 11): 05a screen key `delivery`
  } else if (path === '/audit' && showAudit) {
    page = <AuditLog />;
  } else if (path === '/customers' && showCustomers) {
    page = <CustomersScreen onBack={() => navigate('/manager')} />;
  } else if (path === '/devices' && showDevices) {
    // §8: the QR / link `#/devices?r=<request_id>` opens that request's approve form (code still typed)
    const devicesQuery = new URLSearchParams(route.split('?')[1] ?? '');
    page = <DeviceList key={route} api={devicesApi} openRequestId={devicesQuery.get('r')} openEditId={devicesQuery.get('edit')} />;
  } else if (path === '/shift' && (showShift || (shiftQueryId !== null && allowed.has('close-shift-for-others')))) {
    // task 41: #/shift?shift_id=… opens that shift (day close's Close this shift, close-shift-for-others)
    // ⚠️ 02b v1.0.30 QK-9: #/shift?back=/takeaway (the banner's Open your shift) returns there once the shift is open
    const back = new URLSearchParams(route.split('?')[1] ?? '').get('back');
    const backTo = back !== null && /^\/[a-z0-9/_-]*$/i.test(back) ? back : null;
    // ⚠️ 05 v1.0.43 DU-20 (owner 2026-11-29 DESK-UI): my open shift is counted on the redrawn screens (ShiftRoute)
    page = <ShiftRoute key={route} {...(shiftQueryId === null ? {} : { shiftId: shiftQueryId })} {...(backTo === null ? {} : { back: backTo })} />;
  } else if (path === '/day-close' && showDayClose) {
    // ⚠️ 05 v1.0.43 DU-24 (owner 2026-11-29 DESK-UI): Close the day — every blocker at once, type CLOSE
    page = (
      <ManagerRoute
        screen="day-close"
        onNavigate={navigate}
        // ⚠️ 05 v1.0.50 QD-13 (R3-25): the header follows the day's state on every Manager tools screen
        dayOpen={dayOpen === 'open' ? 'open' : dayOpen === 'closed' ? 'closed' : 'unknown'}
        exits={{ closeShift: allowed.has('close-shift-for-others'), ownShift: showShift, bill: showBills, requests: showRequests, reports: showReports }}
      />
    );
  } else if (path === '/reports' && showReports) {
    // ⚠️ 05 v1.0.43 DU-22: Today so far (was X); Closed days (was Z) at #/days
    page = <ManagerRoute screen="today" onNavigate={navigate} dayOpen={dayOpen === 'open' ? 'open' : dayOpen === 'closed' ? 'closed' : 'unknown'} />;
  } else if (path === '/days' && showReports) {
    page = <ManagerRoute screen="days" onNavigate={navigate} dayOpen={dayOpen === 'open' ? 'open' : dayOpen === 'closed' ? 'closed' : 'unknown'} />;
  } else if (path === '/trail' && showReports) {
    // ⚠️ 05 v1.0.43 DU-23: Money trail; To verify
    page = <ManagerRoute screen="trail" onNavigate={navigate} dayOpen={dayOpen === 'open' ? 'open' : dayOpen === 'closed' ? 'closed' : 'unknown'} />;
  } else if (path === '/to-verify' && showVerify) {
    // ⚠️ 05 v1.0.43 DU-25 (lane U4, frame PhoneToVerify): on a phone, To verify as cards
    page = phone ? <PhoneRoute screen="verify" rows={views} sender={sender} link={conn} meName={me.name} inboxCount={inboxBadge} onNavigate={navigate} /> : <ManagerRoute screen="verify" onNavigate={navigate} />;
  } else if (path === '/rider-trips' && showRiderTrips) {
    page = <ManagerRoute screen="riders" onNavigate={navigate} dayOpen={dayOpen === 'open' ? 'open' : dayOpen === 'closed' ? 'closed' : 'unknown'} />; // 12r v0.10 GH-1
  } else if (path === '/ready' && device.type === 'phone') {
    // ⚠️ 01d v1.3.25 DN-16 (b) (frames WaiterReady, WaiterEmpty): a phone's Food ready — the store's open ready_to_serve rows
    page = <WaiterReady rows={snap.rows} />;
  } else if (path === '/approve') {
    // ⚠️ 05 v1.0.43 DU-25 (lane U4, frames PhoneApprove*): the 01d request answer screen on the approver's own phone
    page = <PhoneRoute screen="approve" rows={views} sender={sender} link={conn} meName={me.name} inboxCount={inboxBadge} onNavigate={navigate} />;
  } else if (path === '/bills' && showBills) {
    // ⚠️ 05 v1.0.43 DU-1 (owner 2026-11-29 DESK-UI): the Cash desk — rail · bill · pay on one screen
    page = <DeskRoute dayOpen={dayOpen === 'open' ? true : dayOpen === 'closed' ? false : null} onTool={() => navigate('/shift?back=/bills')} />;
  } else if (path === '/bill' && showBills && billRefOfSearch(route.split('?')[1] ?? '') !== null) {
    // 05 §8 Bill screen (task 35): #/bill?bill_id=…|seating_id=…|order_id=…
    page = <BillScreen key={route} billRef={billRefOfSearch(route.split('?')[1] ?? '')!} onBack={() => navigate('/bills')} />;
  } else if (path === '/requests' && showRequests) {
    page = <RequestsToAnswer rows={views} nowMs={nowMs} utcOffsetMs={offset} onOpen={tap} />;
  } else if (path === '/test-alert' && showTest) {
    page = (
      <TestAlert
        people={roster}
        device={{ device_id: device.id, device_type: device.type }}
        send={async (target) => {
          const answer = await api.sendTestAlert(target);
          if (answer.ok) return { ok: true, alert_id: answer.data.alert_id };
          return { ok: false, code: answer.error.kind === 'api' ? answer.error.code : 'NETWORK' };
        }}
        onSent={(id, to) => {
          summaries.set(id, fill(t('receipts.sent_by'), { time: timeText(clock.nowMs(), offset), name: me.name, target: to }));
          navigate(`/receipts/${encodeURIComponent(id)}`);
        }}
      />
    );
  } else if (receiptsMatch !== null && showTest) {
    const id = decodeURIComponent(receiptsMatch[1]!);
    page = <Receipts alertId={id} load={api.receipts} summary={summaries.get(id) ?? null} utcOffsetMs={offset} />;
  } else {
    page = (
      <Inbox
        rows={snap.rows}
        loading={inboxLoading}
        offlineAt={offlineAt}
        nowMs={nowMs}
        utcOffsetMs={offset}
        businessDate={inboxDay}
        businessDayClosed={inboxDayClosed}
        onOpen={tap}
        hasMore={cursor !== null}
        onMore={() => void loadInbox(cursor)}
        readOnly={readOnlyIds}
        deviceId={device.id} // ⚠️ 05 v1.0.86 QA23-13
        toPay={readyRule ? deskPay : undefined} // ⚠️ QA8-13 → ⚠️ 05 v1.0.65 QA10-5: every device of a take-payment holder (the phone too)
      />
    );
  }

  const noApprover = me !== null && snap.rows.some((r) => r.kind === 'no_approver' && r.state === 'open');
  const deviceWord = t(`alerts.device.${device.type}`);
  const live =
    mode === 'none' ? null : liveNow && rushValue !== null ? (
      // 02b-TK A2 item 4 (frames HomeRush, ShellAnatomy): on the takeaway screen the pill switches rush mode by hand
      <button type="button" className={rushValue.on ? 'live tk-live tk-live--rush' : 'live tk-live'} aria-pressed={rushValue.on} title={t('shell.rush')} onClick={rushValue.toggle}>
        <Ico name="wifi" />
        {rushValue.on ? (
          <>
            {t('shell.rush')} ·{' '}
            <span className="num" dir="ltr">
              {rushValue.count}
            </span>
          </>
        ) : (
          t('alerts.live')
        )}
      </button>
    ) : liveNow ? (
      <span className="live tk-live">
        <Ico name="wifi" />
        {t('alerts.live')}
      </span>
    ) : (
      <span className="live live--off tk-live--off">
        <Ico name="wifioff" />
        {offText()}
      </span>
    );
  // ⚠️ 02b v1.0.30 QK-8 (BUG-26): the banners raised before this sign-in → one summary toast (tap → Inbox), not a stack
  const summary = signInSummary(me === null ? [] : snap.banners, me === null ? null : caughtUp.current);
  const freshBanners = summary.folded.size === 0 ? snap.banners : snap.banners.filter((b) => !summary.folded.has(b.alert_id));
  useEffect(() => {
    if (summary.text === null || summaryShown.current) return;
    summaryShown.current = true;
    toasts.show({ text: summary.text, tone: 'warn', action: { label: t('alerts.open_inbox'), run: () => navigate('/inbox') } });
  }, [summary.text, toasts]);
  const lang = language();
  // ⚠️ 02b v1.0.30 QK-3: a language picked in the person menu re-renders the page (its root is keyed by the language)
  const [, setLangTick] = useState(0);
  /**
   * ⚠️ 02b v1.0.30 QK-3 (BUG-16): EN / اردو, kept on the device; the page re-renders now (no sign-out). ⚠️ 02b v1.0.62
   * DN-B86 (QA25T-14): ONE function for both switches — the person menu and the phone layout's Me page.
   */
  function pickLanguage(next: Language): void {
    if (next === language()) return;
    let storage: Storage | null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null; // blocked storage: this page still switches
    }
    chooseLanguage(next, storage);
    setLangTick((n) => n + 1);
  }

  // 02a §8 Top bar (IR-3): the floor control lists the map store's floors with their table counts; the choice is the hash
  // query #/tables?floor=<id> (absent = all). Shown on the map and its sheet (phone: the map draws floor chips itself).
  const mapStore = useMemo(() => sharedMapStore(tablesApi, liveBus), [tablesApi, liveBus]);
  const mapNow = useSyncExternalStore(mapStore.subscribe, mapStore.current);
  // ⚠️ QA19-4: the floor follows the Pass's Ready / Hand over (their alerts), live
  useEffect(() => followReadyAlerts(store, () => mapStore.refresh()), [store, mapStore]);
  const lastFloor = useRef<string | null>(null);
  if (route.startsWith('/tables') && !route.startsWith('/tables/')) lastFloor.current = floorOf(route);
  // ⚠️ 02a-DINE DN-1 (lane U1a): the Dine in floor draws its own floor bar (All floors + the floors) under the top
  // bar; the bar's floor control stays for the other table routes only (none today)
  const floors =
    me !== null && !phone && !dineFloor && (staffRoute.name === 'tables' || staffRoute.name === 'table')
      ? {
          choices: (mapNow?.floors ?? []).filter((f) => !f.archived).map((f) => ({ floor_id: f.floor_id, name: f.name ?? '', count: f.zones.reduce((n, z) => n + z.tables.length, 0) })),
          selected: lastFloor.current,
          onSelect: (floor_id: string) => navigate(floorHref(floor_id)),
        }
      : null;
  const shared = staffRoute.name === 'order_view' || staffRoute.name === 'zones' || staffRoute.name === 'held' || staffRoute.name === 'queue';
  const [lastTab, setLastTab] = useState<ScreenKey | null>(null);
  // ⚠️ 08 v1.4.7 E4-9, E4-11 (08e S-4): the closed day still without a daily sheet, one reader for every reminder
  const readBusinessDay = useCallback(() => api.query<BusinessDayView>('/queries/business-day'), [api]);
  const remindAtStart = path !== '/day-close' && routeKey !== 'inventory' && (startDayMode(permissions) !== null || has('inventory'));
  const sheetLeft = useSheetLeft({
    read: readBusinessDay,
    live: liveBus,
    who: me !== null && me.permissions !== null ? me.staffId : null,
    route: path,
    shown: (s) => (dayOpen === 'closed' ? s.between && (remindAtStart || path === '/day-close') : path === '/manager'),
  });
  const inventory: InventoryReminder = { sheet: sheetLeft, device: profileScreens.includes('inventory'), sees: has('inventory'), mayCount: allowed.has('count-inventory'), mayClose: allowed.has('close-daily-sheet') };
  const routeScreen = routeKey !== null && routeKey !== 'me' && screens.includes(routeKey) ? routeKey : null;
  const currentTab: PhoneTab | null = routeKey === 'me' ? 'me' : (routeScreen ?? (shared && lastTab !== null && screens.includes(lastTab) ? lastTab : null));
  useEffect(() => {
    // not before the session read: a hash left from before the sign-in is not a choice of this person
    if (me === null || me.permissions === null || routeScreen === null) return;
    setLastTab(routeScreen);
    rememberTab(device.id, routeScreen);
  }, [me, routeScreen, device.id]);
  // C-1: a screen taken off this device while the person is on it → the first remaining tab, and a toast
  // ⚠️ 00 v1.16 CR-4 (QA14-23): only the SAME person's screens, both read with their permissions — a change of person
  // (Switch user, a sign-in) is no profile change and never shows the toast
  const seenScreens = useRef<{ staffId: string | null; screens: ScreenKey[] }>({ staffId: null, screens: [] });
  useEffect(() => {
    const was = seenScreens.current;
    const who = me !== null && me.permissions !== null ? me.staffId : null;
    seenScreens.current = { staffId: who, screens };
    if (who === null || was.staffId !== who) return;
    const before = was.screens;
    const here = screenOfPath(path, orderTypeOf, listTypeOf);
    if (here !== null && before.includes(here) && !screens.includes(here)) {
      toasts.show({ text: t('shell.tab_removed'), tone: 'warn' });
      navigate(homeOf(screens));
    }
  }, [screens, me?.permissions === null ? null : (me?.staffId ?? null)]);
  // ⚠️ 02b v1.0.45 DN-B44: off the profile → home (the floor on a Dine in tablet)
  useEffect(() => {
    if (offProfile) navigate(homeOf(screens));
  }, [offProfile, path]);
  // 02b-TK TK-SH01, TK-SH02: the person's own shift (05 §6.16; 404 = none) for the shift banner and My shift's line,
  // read for a manage-own-shift holder on sign-in, on arriving at a takeaway screen, on a reconnect and a shift event
  const takeawayRoute = routeKey === 'takeaway';
  const shiftReadable = me !== null && allowed.has('manage-own-shift');
  const [ownShift, setOwnShift] = useState<OwnShift | null>(null);
  const readShift = useRef<() => void>(() => {});
  readShift.current = () => {
    if (!shiftReadable) return setOwnShift(null);
    const gen = sessionGen.current;
    void readOwnShift(() => api.query('/queries/shift')).then((v) => {
      if (gen === sessionGen.current) setOwnShift(v);
    });
  };
  useEffect(() => readShift.current(), [shiftReadable, meKey, takeawayRoute]);
  useEffect(
    () =>
      liveBus.subscribe((msg) => {
        if (msg.kind === 'reconnect' || (msg.kind === 'event' && shiftEvent(msg.event.event_type))) readShift.current();
      }),
    [liveBus],
  );
  const shiftSub =
    ownShift?.kind === 'open'
      ? fill(t('shell.me.shift_open'), { time: timeText(ownShift.opened_at, offset), money: money(ownShift.float_minor) })
      : ownShift?.kind === 'none' && asksForShift(me?.permissions?.['take-payment']) && !drawerless(device.type, phone) // ⚠️ 05 v1.0.48 QB-11 (R2-31); ⚠️ 05 v1.0.76 QA17-17
        ? t('shell.shift.closed')
        : null;
  const phoneTitle = currentTab === 'me' ? t('tabs.me') : currentTab !== null ? t(`alerts.screen.${currentTab}`) : path === '/ready' && device.type === 'phone' ? t('ph.title') : path === '/requests' && showRequests ? t('alerts.nav.requests') : path === '/shift' && (showShift || shiftQueryId !== null) ? t('shell.me.shift') : t('alerts.nav.inbox'); // ⚠️ QA P9-50: My shift was headed 'Inbox'
  // ⚠️ 05 v1.0.51 QE-1 (R3-16): on the cashier desk (not the phone) the alerts never float: a strip at the top of the
  // rail counts the open unseen ones and opens them in a sheet; the "No one can approve" line reads in it too
  const deskStrip = !phone && path === '/bills' && me !== null && !switching;
  // ⚠️ 05 v1.0.52 QA4-11 (R4-11): the strip's number is the open requests only (DeskStrip `stripCountRows`); an answered
  // request's notice (`request_result`) is not even listed — approvals make the number go down, never up
  // ⚠️ 05 v1.0.59 QA7-14 (R7-14): every open request (seen or not) — the number is this list's; a Ready card only while
  // its bill is still to pay on the desk
  const stripRows = deskStrip ? deskStripRows(snap.rows, deskPay) : [];
  const cardInFlow = !deskStrip && phoneCardInFlow(phone, device.type, path);
  // ⚠️ 01d v1.3.38 QA25-3: every open request the signed-in person can act on here (`answerableRow`, the one answer
  // rule) keeps a place in ONE stack card — newest on top, "+{n} waiting" — read from the open rows, so it never hides
  // after 6 s and a newer one never replaces an older one; none on the phone's request lists (they list them)
  // (02b v1.0.30 QK-8 kept: what was waiting at this sign-in folds into the summary toast → the Inbox, not a card)
  const waitingAtSignIn = caughtUp.current;
  const requestRows = deskStrip || me === null ? [] : phoneBannerRows(requestStack(snap.rows, (r) => waitingAtSignIn?.has(r.alert_id) !== true && answerableRow(r.alert_id) !== null), path, phone || device.type === 'phone').map((r) => {
    const money = views.find((v) => v.alert_id === r.alert_id)?.money; // ⚠️ 14 v0.3 P-24: the pop-up names the supplier
    return money === undefined ? r : { ...r, money };
  });
  const banners = deskStrip ? (
    <DeskAlertStrip rows={stripRows} nowMs={nowMs} noApprover={noApprover} onOpen={(r) => tap(r, 'banner')} />
  ) : // ⚠️ 01d v1.3.11 §8.1 B01 (QA-R4 UX-8): none while the Switch user name tiles are open (never over the names)
    // ⚠️ 05 v1.0.52 QA4-19 (R4-19): on a phone no card floats over its LISTS (requests / FYI, approve, to verify, inbox):
    // those screens list every alert themselves (it still sounds); a waiter's call cards elsewhere stay (01d)
    // ⚠️ 05 v1.0.55 QA5-13 (R5-13, R4-19): no floating card over ANY phone screen of the manager's / money side — day
    // close, the trail, Today so far, the lists, My shift, the bills — those screens list or count every alert
    // themselves (it still sounds, the badge counts it); a waiter's call cards on the table / order screens stay (01d)
    me !== null && opened === null && !switching && !((phone || device.type === 'phone') && PHONE_NO_FLOAT.has(path) && phoneBannerRows(freshBanners, path, true).length === 0 && requestRows.length === 0) ? (
      // ⚠️ 01d v1.3.29 #134 (QA18-1): a phone — by its size or its device (Imran's phone in a wide window) — shows one card
      // ⚠️ 01d v1.3.31 (QA19-11): a tablet too (waiters' tablets and the Pass): one card, the rest in "{n} more new"
      // ⚠️ 03b v1.0.44 KQ26-2: the Pass on any device — its band holds one card and the "more" bar's kept room
      <Banners banners={phoneBannerRows(freshBanners, path, phone || device.type === 'phone')} nowMs={nowMs} lockOnly={false} variant={cardInFlow ? 'phone' : portrait ? 'wide' : 'side'} single={phone || device.type === 'phone' || device.type === 'tablet' || path === '/pass'} requests={requestRows} counterScreens={profileScreens} onOpen={(r) => tap(r, 'banner')} onOpenInbox={() => navigate('/inbox')} />
    ) : null;
  // ⚠️ 01d v1.3.41 QA26-3: the phone's fixed alert band (`alertBandShown`)
  const alertBand = alertBandShown(cardInFlow, me !== null, switching);
  // ⚠️ 01d v1.3.41 QA26-3: a drag that starts on the band scrolls the page under it (never a dead strip)
  // (only where the band sits above the page; inside a page's own scrolling region the page scrolls under the finger itself)
  const bandRef = useRef<HTMLDivElement | null>(null);
  // ⚠️ 01d v1.3.41 QA26-3 (integration): a page that scrolls as one region (Manager tools) holds the band at its top
  const [bandSlot, setBandSlot] = useState<HTMLDivElement | null>(null);
  const bandInPage = alertBand && bandSlot !== null;
  useEffect(() => (alertBand && !bandInPage && bandRef.current !== null ? forwardBandScroll(bandRef.current) : undefined), [alertBand, bandInPage]);
  // ⚠️ 01d v1.3.11 §8.1 (owner 2026-11-29 QA-R4, UX-9): on a phone the toast and the queued-sent card never float over
  // Close this shift / Carry over N or a row's actions — ⚠️ 01d v1.3.41 QA26-3: inside the alert band, over its card
  const phoneFlow = (
    <div className="phone-flow">
      {/* ⚠️ 02b v1.0.40 S6b-6 (R6-2): a queued round the hub refused (its bill was paid) — never dropped silently */}
      <QueuedPaidNotice />
      <QueuedSentCard />
      {me !== null && <DoorReturnWatch />}
      <ToastView bus={toasts} />
    </div>
  );
  const bandEl = (
    <div className="ph-band" data-alert-band="" ref={bandRef}>
      <div className="ph-band__empty" aria-hidden="true">
        {t('alerts.band_empty')}
      </div>
      {banners}
      {phone && phoneFlow}
    </div>
  );
  // ⚠️ 03b v1.0.45 KR3-7: on the Pass the alerts line moves from the top bar into the person menu
  const passBar = path === '/pass';
  // ⚠️ 12r QA R-38: upright, the delivery board's top bar has no room for the alerts line: it goes into the person menu, as on the Pass
  const alertsInMenu = passBar || (portrait && routeKey === 'delivery');
  const bindingHeader = <BindingHeader binding={binding} nowMs={clock.nowMs} utcOffsetMs={offset} timers={timers ?? browserTimers} sink={sink ?? browserSink} />;
  const body = (
    <div key={lang} className={`pu v-brand staff${phone ? ' phone' : ''}${passBar && !phone ? ' staff--pass' : ''}`} lang={lang} dir={lang === 'ur' ? 'rtl' : 'ltr'} data-theme="light">
      <TopBar
        phone={phone}
        portrait={portrait}
        brandName={passBar ? t('alerts.screen.pass') : meta.branchName} // ⚠️ 03b v1.0.45 KR3-7: "Pass  Main"
        deviceLine={passBar ? meta.branchName : `${meta.branchName} · ${deviceWord}`}
        bind={
          device.type === 'tablet' && !alertsInMenu ? (
            bindingHeader
          ) : device.type === 'cashier_kiosk' && me !== null && !switching ? (
            <button type="button" className="tk-btn tk-btn--chrome cd-open" onClick={() => window.open(`/staff/#${DISPLAY_ROUTE}`, DISPLAY_CHANNEL)}>
              {t('cd.open')}
            </button>
          ) : null
        }
        floors={floors}
        live={live}
        clock={timeText(nowMs, offset)}
        person={me === null ? null : { name: me.name }}
        requests={showRequests ? answerable : null} // QA6-19: the same number as the strip (the bell only for a person who answers)
        inbox={inboxBadge}
        tabs={oneScreenDine ? [] : tabsCounted}
        currentTab={currentTab}
        shift={showShift}
        context={me !== null && !switching && (fillsContext(path, routeKey) || (dineFloor && oneScreenDine) || dineOrder) ? ctxValue : null}
        extra={me !== null && !switching ? barValue : null}
        menu={{
          ...(device.type === 'tablet' && alertsInMenu ? { alerts: bindingHeader } : {}), // ⚠️ 03b v1.0.45 KR3-7
          onSwitch: () => {
            // ⚠️ 05 v1.0.50 R3-35: Switch user forgets the kept sign-in (the next person's sign-in keeps theirs)
            storageSet('session', KEPT_SESSION_KEY, null);
            setSwitching(true);
          },
          onLock: () => setLockTick((n) => n + 1),
          shiftSub,
          ...(device.type === 'tablet' ? { switchSub: t('shell.me.switch_sub_tablet') } : {}), // ⚠️ 05 v1.0.76 QA17-17
          // ⚠️ 02b v1.0.30 QK-3 (BUG-16): EN / اردو, kept on the device; the page re-renders now (no sign-out)
          language: { current: lang, onPick: pickLanguage },
        }}
        title={me === null ? meta.branchName : phoneTitle}
        phoneSub={
          me === null ? (
            `${meta.branchName} · ${deviceWord}`
          ) : (
            <>
              <Ico name={up ? 'wifi' : 'wifioff'} className={`ico--15 ${up ? 'ico--ok' : 'ico--danger'}`} />
              {/* GAPS DN-G30 (frame WaiterReady): under "Food ready" my name and floors; offline the hub line stays */}
              {up && path === '/ready' && device.type === 'phone' ? (
                <bdi>{readySub(mapNow, me.staffId, me.name)}</bdi>
              ) : (
                <>
                  {up ? (
                    <>
                      {t('alerts.live')} · <span className="num">{timeText(nowMs, offset)}</span>
                    </>
                  ) : (
                    offText()
                  )}
                </>
              )}
            </>
          )
        }
        onNavigate={navigate}
        onSignOut={() => signOut(true)}
      />
      {/* 02b-TK TK-SH01, TK-SH03; ⚠️ 02b v1.0.37 SH-2 (owner 2026-11-29 DESK-UI): the day / shift banners under the bar,
          on every screen tab (not the inbox / requests); ⚠️ 05 v1.0.48 QB-11 (R2-31): the shift banner not for an order taker */}
      {me !== null && !switching && routeScreen !== null && (
        <ShellBanners
          {...(routeKey === 'cashier' ? { dayText: dt('shell.day.closed') } : {})}
          day={dayOpen}
          startDay={startDayMode(permissions)}
          inventory={remindAtStart ? inventory : null}
          place={`${meta.branchName} · ${timeText(nowMs, offset)}`}
          // ⚠️ 05 v1.0.52 QA4-19 (R4-19, R3-31): never on a phone DEVICE, whatever its width (the manager's phone)
          // ⚠️ 05 v1.0.76 QA17-17: nor on a tablet (no drawer)
          shift={showsShiftBanner(me.permissions?.['take-payment'], drawerless(device.type, phone)) ? ownShift : null}
          onOpenShift={showShift ? () => navigate(`/shift?back=${encodeURIComponent(path)}`) : null}
        />
      )}
      {/* 01d v1.3.3 §3.13.6a: the kiosk Back chip in the alert layer (top-start, above route sheets), not in the top bar */}
      {device.type === 'cashier_kiosk' && back !== null && me !== null && (
        <div className="abk">
          <button type="button" className="chip" onClick={goBack}>
            <Ico name="back" />
            {t('alerts.back')}
          </button>
        </div>
      )}
      {replaced && (
        <div className="staff__warn">
          <div className="warnbar" role="status">
            <Ico name="warn" />
            {t('alerts.replaced')}
            <button type="button" className="btn" onClick={() => (setReplaced(false), conn.setSession(api.sessionToken()))}>
              {t('alerts.use_here')}
            </button>
          </div>
        </div>
      )}
      {/* 05b §3.5 / 00 §8.4: a kept device's reason, while native checks again */}
      {nativeNotice !== null && (
        <div className="staff__warn">
          <div className="warnbar" role="status" data-native="notice">
            <Ico name="wifioff" />
            {t(nativeNotice)}
          </div>
        </div>
      )}
      {/* 05b M-18: the alert service disconnected for 60 s, on every staff screen */}
      {alertsDown && (
        <div className="staff__warn">
          {/* the kit's warnbar has no danger tone: the danger icon and a danger status chip */}
          <div className="warnbar c-danger" role="alert" data-native="alerts-down">
            <Ico name="warn" className="ico--danger" />
            <span className="st c-danger">{t('native.alerts_down')}</span>
          </div>
        </div>
      )}
      {/* 12 v1.6 D-18 (05b M-13): a new build while a sheet or a cart is open */}
      {stale && (
        <div className="staff__warn">
          <div className="warnbar" role="status" data-native="update-ready">
            <Ico name="info" />
            <span>{t('nv.banner')}</span>
            <button type="button" className="btn btn--sm" onClick={() => version.reloadNow()}>
              {t('nv.reload')}
            </button>
          </div>
        </div>
      )}
      {appUpdate && (
        <div className="staff__warn">
          <div className="warnbar" role="status" data-native="update-app">
            <Ico name="info" />
            {t('native.update_app')}
          </div>
        </div>
      )}
      {noApprover && !deskStrip && (
        <div className="staff__warn">
          <div className="warnbar" role="status">
            <Ico name="warn" />
            {t('alert.no_approver.card')}
            <small>{t('alerts.no_approver_clears')}</small>
          </div>
        </div>
      )}
      {/* ⚠️ 01d v1.3.10 §8.1 B01 (owner 2026-11-28 QA-R3, UX): on a phone the banners sit in the page flow above the
          screen — an urgent one (it stays until opened) pushes the screen down and never covers Close shift or a row's
          actions; elsewhere they float as before */}
      {/* ⚠️ Changed by 01d v1.3.41 QA26-3 (was v1.3.10 §8.1 B01 / v1.3.11 UX-9: the card and the toast pushed the screen
          down): where the card sits in the page flow, ONE alert band of a fixed height is always there — the card, the
          toast and the queued cards show inside it — so nothing that comes or goes moves the page under the finger */}
      {alertBand ? (
        bandInPage ? (
          createPortal(bandEl, bandSlot)
        ) : (
          bandEl
        )
      ) : (
        <>
          {cardInFlow && banners}
          {phone && phoneFlow}
        </>
      )}
      <AlertBandSlotContext.Provider value={alertBand ? setBandSlot : null}>{page}</AlertBandSlotContext.Provider>
      {phone && me !== null && <PhoneTabs tabs={tabs} current={currentTab} />}
      {!cardInFlow && banners}
      {me !== null && sheetRow !== null &&
        (isRequest(sheetRow) ? (
          <AnswerSheet
            key={sheetRow.alert_id}
            row={sheetRow}
            canAnswer={'can_answer' in sheetRow ? sheetRow.can_answer : sheetRow.set === 'answerer' && (sheetRow.answers?.length ?? 0) > 0}
            access={deviceView?.access}
            deviceId={device.id}
            me={{ staffId: me.staffId, name: me.name }}
            sender={sender}
            link={conn}
            nowMs={nowMs}
            utcOffsetMs={offset}
            sheet={phone || portrait}
            onClose={() => closeSheet(sheetRow?.alert_id)}
            onToast={setToast}
          />
        ) : (
          <NoticeSheet key={sheetRow.alert_id} row={sheetRow} utcOffsetMs={offset} sheet={phone || portrait} onClose={() => closeSheet(sheetRow?.alert_id)} />
        ))}
      {me !== null && (
        <>
          <HandoverLayer />
          <IdleLock key={me.staffId} lockNow={lockTick} {...(fetch === undefined ? {} : { fetch })} />
          {newOrder && <NewOrderSheet onClose={() => setNewOrder(false)} />}
        </>
      )}
      {/* IR-7: at the root, above the sign-in screen: a sign-in drain or a reconnect send shows its token here */}
      {!phone && <QueuedSentCard />}
      {/* ⚠️ 02b v1.0.40 S6b-6 (R6-2): a queued round the hub refused (its bill was paid) — never dropped silently */}
      {!phone && me !== null && <QueuedPaidNotice />}
      {/* 12r v0.12 §3.7a (QA R-25): a manager answered a cash return this desk asked for, whatever screen is open */}
      {!phone && me !== null && <DoorReturnWatch />}
      {/* ⚠️ 05 v1.0.52 QA4-11 (F5): on the cashier desk a toast shows in the strip's line, never over the pay column */}
      {!phone && (deskStrip ? <InStrip><ToastView bus={toasts} /></InStrip> : <ToastView bus={toasts} />)}
      {/* 01d v1.3 §3.13.6 (n4): the one polite live region of the staff shell ("Opened …"; not the toast) */}
      <LiveRegion />
    </div>
  );
  const shell: Shell = {
    inventory,
    device,
    meta,
    api,
    tables: tablesApi,
    orders: ordersApi,
    live: liveBus,
    config: shellConfig,
    permissions,
    toasts,
    enqueue,
    localFlags,
    clock,
    me: shellMe,
    online: up,
    readsOk, // ⚠️ 12 v1.6 (QA) R3-10
    phone,
    portrait,
    idleTtlMs: me?.idleTtlMs ?? null,
    signOut: () => signOut(false),
    closeRouteSheet,
    contextSlot,
    screens: profileScreens, // ⚠️ 02a-DINE DN-G1 (lane U1a): the profile's own screens (one-screen Dine in)
    rush: rushSlot,
    bar: barSlot,
    // BUG-5 (02b v1.0.30 §8): a fresh catch-up when contact the hub sends this device is missing
    resync: () => conn.resync(),
    keptUnsent, // ⚠️ 02a v1.1.23 DN-74
    answerHere, // ⚠️ 01d v1.3.36 QA23-3
  };
  voidShell.current = shell;
  // IR-11: the late cards read every alert row the page holds, open and closed (a slip closed without ItemsReleased)
  return (
    <ShellContext.Provider value={shell}>
      <LateAlertsContext.Provider value={snap.rows as readonly LateAlertRow[]}>
        <PrintSkipContext.Provider value={printSkip}>{body}</PrintSkipContext.Provider>
      </LateAlertsContext.Provider>
    </ShellContext.Provider>
  );
}

