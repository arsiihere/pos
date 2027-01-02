import type { MenuVideoWire } from '@pos/events';
import type {
  AdminBranch,
  AdminCategory,
  AdminFloor,
  AdminFloorList,
  AdminZone,
  CreateZoneRequest,
  PatchZoneRequest,
  AdminMenuItem,
  AdminMenuPage,
  AdminPoint,
  AdminProgram,
  AdminRoute,
  AdminStation,
  AdminTable,
  AdminTaxClass,
  AdminWindow,
  BillingSettings,
  BillingSettingsWire,
  BranchRenameRequest,
  BranchSettingsPatchRequest,
  BranchWire,
  ChangedPassword,
  JurisdictionWire,
  CreateStockItemRequest,
  CreateItemPriceRequest,
  CreateItemUnitRequest,
  CreateYieldRequest,
  InventoryDetail,
  ItemPriceCreated,
  ItemUnitCreated,
  MenuCostWire,
  StockItemKind,
  YieldProfileCreated,
  CreateVariantGroupRequest,
  CreateDealRequest,
  DealBranchWire,
  DeliveryPricesData,
  StockMoneyData,
  StockShortageData,
  BranchFormsData,
  PutBranchFormsRequest,
  FormDaysData,
  FormDayData,
  KeepDeliveryPriceBody,
  DealWire,
  CreateOwnerSupplierRequest,
  OwnerLoweredData,
  OwnerStatementData,
  OwnerSupplier,
  OwnerSuppliersData,
  PatchOwnerSupplierRequest,
  PatchDealRequest,
  PutDealBranchRequest,
  ChangedVersions,
  ChangePasswordRequest,
  CreateCategoryRequest,
  CreateFloorRequest,
  CreateMenuItemRequest,
  CreateModifierGroupRequest,
  CreatePointRequest,
  CreateProgramRequest,
  CreateStationRequest,
  CreateTableRequest,
  CreateTaxClassRequest,
  OwnerLogin,
  OwnerUser,
  PatchCategoryRequest,
  PatchFloorRequest,
  PatchMenuItemRequest,
  PatchModifierGroupRequest,
  PatchPointRequest,
  PatchProgramRequest,
  PatchStockItemRequest,
  PatchVariantGroupRequest,
  PatchStationRequest,
  PatchTableRequest,
  PatchTaxClassRequest,
  PutItemRouteRequest,
  PutModifierGroupBranchRequest,
  PutStockItemBranchRequest,
  ModifierGroupBranchWire,
  ModifierGroupWire,
  ResponsibilitiesPutRequest,
  ResponsibilitySetWire,
  RoleCreateRequest,
  RolePatchRequest,
  RoleWire,
  StaffCreateRequest,
  StaffPatchRequest,
  StaffWire,
  StockItemBranchWire,
  StockItemWire,
  StockOrderingWire,
  PutStockOrderingRequest,
  TeamNode,
  VariantGroupWire,
  CostWire,
  CoverageWire,
  CreateRecipeInput,
  PatchRecipeInput,
  PublishRecipeInput,
  RecipeCreated,
  RecipeDetailData,
  RecipeHistoryEntry,
  RecipeLineWire,
  RecipeListData,
  RecipeOwnerType,
  RecipePatched,
  RecipePublished,
  RecipeSummaryWire,
  RecipeVersionWire,
  RecipeWarningWire,
  DraftSaved,
  SaveDraftRequest,
  CreateMealPersonRequest,
  MealPeopleListData,
  MealPersonData,
  MealPersonWire,
  PatchMealPersonRequest,
} from '@pos/events';
// ⚠️ 12 v1.4 §11 task 2b (01a v2.21 A-1): the owner's delivery pages
import type {
  DeliveryAreasBody,
  DeliveryAreaWire,
  DeliveryChargeItemBody,
  DeliveryChargeItemWire,
  DeliveryChargeRulesBody,
  DeliveryChargeRuleWire,
  DeliverySettingsBody,
  DeliverySettingsWire,
  PutTableQrBody,
  TableQrWire,
  TypePricesData,
  PutTypePricesBody,
  RulesData,
  PutRulesRequest,
} from '@pos/events';

// §8.1: the owner app's cloud client for §6.2–§6.16 and the 00 owner login. Tokens live in
// sessionStorage (cleared when the tab closes). On 401 JWT_INVALID it refreshes once and repeats the
// request with the same headers (so the same Idempotency-Key); a second refusal logs out.
// D5, §7.7: the types come from the @pos/events schemas the cloud routes use.

const ACCESS_KEY = 'owner_access_token';
const REFRESH_KEY = 'owner_refresh_token';
const USER_KEY = 'owner_user';
// 01b §3.7, §6.13: the lock notice from login or a rotating refresh, shown until the owner dismisses it.
const NOTICE_KEY = 'owner_lockout_notice';

export type { OwnerUser };

export type CloudError =
  | { kind: 'network' }
  | { kind: 'logged_out' }
  | { kind: 'permission_denied'; reason: string | null }
  | { kind: 'api'; status: number; code: string; details: Record<string, unknown> };

export type CloudResult<T> = { ok: true; data: T } | { ok: false; error: CloudError };

export type Branch = AdminBranch;
// 08 v1.4 Part C §6.8 (C11a): the owner's Meal people; the phone is returned only to the owner.
export type MealPerson = MealPersonWire;
// 05 §4.5 row A-1 (4) (01a v2.7.1 §6.25, §6.26): the branch billing settings document and the read-only jurisdiction catalog.
export type BillingDocument = BillingSettingsWire;
export type PutBillingBody = BillingSettings & { expected_version: string };
export type Jurisdiction = JurisdictionWire;
export type AvailabilityWindow = AdminWindow;
export type Table = AdminTable;
export type Floor = AdminFloor;
export type Zone = AdminZone;
export type FloorWithZones = AdminFloorList['floors'][number];
export type ZoneSummary = FloorWithZones['zones'][number];
export type CreateZoneBody = CreateZoneRequest;
export type PatchZoneBody = PatchZoneRequest;
export type Station = AdminStation;
export type Point = AdminPoint;
export type StationType = Station['station_type'];
export type CompletionMode = Station['completion_mode'];
export type Program = AdminProgram;
export type TaxClass = AdminTaxClass;
export type Category = AdminCategory;
export type Route = AdminRoute;
export type MenuItem = AdminMenuItem;
export type ServeMode = MenuItem['serve_mode'];
export type OutOfStockBehaviour = MenuItem['out_of_stock_behaviour'];
export type MenuPage = AdminMenuPage;

// The §6.11 query string (not a body; the cloud's MenuQuery coerces limit from text).
export interface MenuQuery {
  q?: string;
  category_id?: string;
  status?: 'active' | 'archived';
  cursor?: string;
  limit?: number;
}

export type CreateFloorBody = CreateFloorRequest;
export type PatchFloorBody = PatchFloorRequest;
export type CreateTableBody = CreateTableRequest;
export type PatchTableBody = PatchTableRequest;
export type CreateStationBody = CreateStationRequest;
export type PatchStationBody = PatchStationRequest;
export type CreatePointBody = CreatePointRequest;
export type PatchPointBody = PatchPointRequest;
export type CreateProgramBody = CreateProgramRequest;
export type PatchProgramBody = PatchProgramRequest;
export type CreateTaxClassBody = CreateTaxClassRequest;
export type PatchTaxClassBody = PatchTaxClassRequest;
export type CreateCategoryBody = CreateCategoryRequest;
export type PatchCategoryBody = PatchCategoryRequest;
export type CreateMenuItemBody = CreateMenuItemRequest;
export type PatchMenuItemBody = PatchMenuItemRequest;
export type PutItemRouteBody = PutItemRouteRequest;

// 01b §5.3, §6
export type { ChangedVersions, TeamNode };
export type Staff = StaffWire;
export type Role = RoleWire;
export type ResponsibilitySet = ResponsibilitySetWire;
export type BranchDetail = BranchWire;
export type MovedReport = { staff_id: string; branch_id: string; lead_staff_id: string | null };

// 01c §5.4, §6.1–§6.9: size groups (code: variant groups) and stock items.
export type VariantGroup = VariantGroupWire;
export type StockItemBranch = StockItemBranchWire;
export interface StockDrawer {
  item_id: string;
  name: string;
  variant_name: string | null;
  quantity_per_sale_unit: number;
}
// 08a §6.1 (C-5): each listed item adds menu_cost (I7 for the asked branch; null = no price, never 0).
export type StockItem = StockItemWire & { branches: StockItemBranch[]; drawers: StockDrawer[]; menu_cost: MenuCost | null };
export type StockUnit = StockItemWire['stock_unit'];
// 08a §5.3, §6.1, §6.4–§6.7: the inventory config of a stock item (units, menu cost, yield).
export type { StockItemKind };
export type MenuCost = MenuCostWire;
export type StockItemInventoryData = InventoryDetail;
export interface StockItemListQuery {
  status?: 'active' | 'archived';
  kind?: StockItemKind;
  branch_id?: string;
}
// 01c §5.4, §6.10–§6.12a: choice groups (code: modifier groups) and their per-branch difference lists.
export type ModifierGroup = ModifierGroupWire;
export type ModifierGroupBranch = ModifierGroupBranchWire;
export type ModifierOption = ModifierGroupWire['options'][number];
export type ModifierLink = ModifierGroupWire['links'][number];

// 08 v1.1 Part B §5.4, §6.1–§6.6: recipes (AD-16 / AD-17 wires); costs are CostWire, never 0 for a missing cost (D9).
export type {
  CostWire,
  CoverageWire,
  RecipeHistoryEntry,
  RecipeLineWire,
  RecipeOwnerType,
  RecipeSummaryWire,
  RecipeVersionWire,
  RecipeWarningWire,
};
export type RecipeList = RecipeListData;
export type RecipeDetail = RecipeDetailData;
export type SaveDraftBody = SaveDraftRequest;
export interface RecipeListQuery {
  branch_id?: string;
  filter?: 'missing' | 'partial';
}

// 01c §5.4, §6.13–§6.16: deals; branch entries carry is_sold (AD-6) and list every allowed branch.
export type DealBranch = DealBranchWire;
export type Deal = DealWire & { branches: DealBranch[] };

type LoginData = OwnerLogin;
export type LockoutNotice = NonNullable<OwnerLogin['lockout_notice']>;

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; // ⚠️ 01a v2.13 BD-2: + DELETE (the QR image)

export interface CloudAdminOptions {
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  baseUrl?: string;
  storage?: Storage;
  onLoggedOut: () => void;
  // 01b §8: `403 PASSWORD_CHANGE_REQUIRED` from any owner route sends the owner to #/account/password.
  onPasswordChangeRequired?: () => void;
}

type Reply = { status: number; body: unknown } | null;

function errorOf(reply: { status: number; body: unknown }): CloudError {
  const error = (reply.body as { error?: { code?: unknown; details?: unknown } } | null)?.error;
  const code = typeof error?.code === 'string' ? error.code : 'INTERNAL';
  const details = (typeof error?.details === 'object' && error.details !== null ? error.details : {}) as Record<
    string,
    unknown
  >;
  if (code === 'PERMISSION_DENIED') {
    return { kind: 'permission_denied', reason: typeof details['reason'] === 'string' ? details['reason'] : null };
  }
  return { kind: 'api', status: reply.status, code, details };
}

// S53: after a network failure the client probes with a read on this backoff until the cloud answers.
export function probeDelayMs(attempt: number): number {
  return Math.min(500 * 2 ** attempt, 5_000);
}

// 01b §8, review 2 N9: a failed JWT guard read is the cloud-unreachable state (S53), never a sign-out.
function isUnavailable(reply: Reply): boolean {
  return reply !== null && reply.status === 503;
}

function isJwtInvalid(reply: Reply): boolean {
  if (reply === null || reply.status !== 401) return false;
  const error = errorOf(reply);
  return error.kind === 'api' && error.code === 'JWT_INVALID';
}

export function createCloudAdmin(options: CloudAdminOptions) {
  const fetchFn = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const base = options.baseUrl ?? '';
  const storage = options.storage ?? sessionStorage;
  let refreshing: Promise<boolean> | null = null;
  // S53: the cloud is down after a network failure until any call (a probe or the user's) gets an answer.
  // The probe re-reads the last GET path; its answer is thrown away, so it never replaces an open form.
  let down = false;
  let lastRead: string | null = null;
  let probeTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<(down: boolean) => void>();
  const noticeListeners = new Set<() => void>();

  function setDown(next: boolean): void {
    if (next === down) return;
    down = next;
    if (!next && probeTimer !== null) {
      clearTimeout(probeTimer);
      probeTimer = null;
    }
    for (const listener of listeners) listener(next);
  }

  function scheduleProbe(attempt: number): void {
    if (probeTimer !== null || lastRead === null) return;
    const path = lastRead;
    probeTimer = setTimeout(() => {
      probeTimer = null;
      void send('GET', path, undefined, {}).then((reply) => {
        if (reply !== null && !isUnavailable(reply)) setDown(false);
        else if (down) scheduleProbe(attempt + 1);
      });
    }, probeDelayMs(attempt));
  }

  function storeLogin(data: LoginData): void {
    storage.setItem(ACCESS_KEY, data.access_token);
    storage.setItem(REFRESH_KEY, data.refresh_token);
    storage.setItem(USER_KEY, JSON.stringify(data.user));
    // Older answers (00 before v1.5) carry no notice at all.
    if (data.lockout_notice) {
      storage.setItem(NOTICE_KEY, JSON.stringify(data.lockout_notice));
      for (const listener of noticeListeners) listener();
    }
  }

  function clearLogin(): void {
    storage.removeItem(ACCESS_KEY);
    storage.removeItem(REFRESH_KEY);
    storage.removeItem(USER_KEY);
    storage.removeItem(NOTICE_KEY);
  }

  async function send(method: Method, path: string, body: unknown, headers: Record<string, string>): Promise<Reply> {
    const access = storage.getItem(ACCESS_KEY);
    const all: Record<string, string> = { ...headers };
    if (access !== null) all['Authorization'] = `Bearer ${access}`;
    if (body !== undefined) all['Content-Type'] = body instanceof Blob ? body.type : 'application/json';
    try {
      const response = await fetchFn(base + path, {
        method,
        headers: all,
        ...(body === undefined ? {} : { body: body instanceof Blob ? body : JSON.stringify(body) }),
      });
      const reply = { status: response.status, body: await response.json() };
      if (!isUnavailable(reply)) setDown(false);
      return reply;
    } catch {
      return null;
    }
  }

  async function refreshOnce(): Promise<boolean> {
    const token = storage.getItem(REFRESH_KEY);
    if (token === null) return false;
    const reply = await send('POST', '/v1/auth/refresh', { refresh_token: token }, {});
    if (reply === null || reply.status !== 200) return false;
    storeLogin((reply.body as { data: LoginData }).data);
    return true;
  }

  function setMustChange(value: boolean): void {
    const raw = storage.getItem(USER_KEY);
    if (raw !== null) storage.setItem(USER_KEY, JSON.stringify({ ...(JSON.parse(raw) as OwnerUser), must_change_password: value }));
  }

  function logOut(): void {
    clearLogin();
    options.onLoggedOut();
  }

  function loggedOut<T>(): CloudResult<T> {
    logOut();
    return { ok: false, error: { kind: 'logged_out' } };
  }

  async function call<T>(method: Method, path: string, body?: unknown, idempotencyKey?: string): Promise<CloudResult<T>> {
    if (method === 'GET') lastRead = path;
    const headers: Record<string, string> = idempotencyKey === undefined ? {} : { 'Idempotency-Key': idempotencyKey };
    let reply = await send(method, path, body, headers);
    if (isJwtInvalid(reply)) {
      // Concurrent calls share one refresh; a refused refresh logs out once, not once per waiting call.
      refreshing ??= refreshOnce()
        .then((ok) => {
          if (!ok) logOut();
          return ok;
        })
        .finally(() => {
          refreshing = null;
        });
      if (!(await refreshing)) return { ok: false, error: { kind: 'logged_out' } };
      reply = await send(method, path, body, headers);
      if (isJwtInvalid(reply)) return loggedOut();
    }
    if (reply === null || isUnavailable(reply)) {
      setDown(true);
      scheduleProbe(0);
      return { ok: false, error: { kind: 'network' } };
    }
    if (reply.status >= 200 && reply.status < 300) return { ok: true, data: (reply.body as { data: T }).data };
    const error = errorOf(reply);
    if (error.kind === 'api' && error.code === 'PASSWORD_CHANGE_REQUIRED') {
      setMustChange(true);
      options.onPasswordChangeRequired?.();
    }
    return { ok: false, error };
  }

  const branch = (branchId: string) => `/v1/admin/branches/${encodeURIComponent(branchId)}`;
  // A query string from the set values, in the given order ('' when none is set).
  const queryString = (query: object) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (typeof v === 'string') params.set(k, v);
    const text = params.toString();
    return text === '' ? '' : `?${text}`;
  };
  const id = encodeURIComponent;

  return {
    currentUser(): OwnerUser | null {
      const raw = storage.getItem(USER_KEY);
      return raw === null || storage.getItem(ACCESS_KEY) === null ? null : (JSON.parse(raw) as OwnerUser);
    },

    async login(email: string, password: string): Promise<CloudResult<OwnerUser>> {
      const reply = await send('POST', '/v1/auth/login', { email, password }, {});
      if (reply === null) return { ok: false, error: { kind: 'network' } };
      if (reply.status !== 200) return { ok: false, error: errorOf(reply) };
      const data = (reply.body as { data: LoginData }).data;
      storeLogin(data);
      return { ok: true, data: data.user };
    },

    // 01b B01: the lock notice, until dismissed (cleared on sign-out with the tokens).
    lockoutNotice(): LockoutNotice | null {
      const raw = storage.getItem(NOTICE_KEY);
      return raw === null ? null : (JSON.parse(raw) as LockoutNotice);
    },
    dismissLockoutNotice(): void {
      storage.removeItem(NOTICE_KEY);
      for (const listener of noticeListeners) listener();
    },
    onLockoutNotice(listener: () => void): () => void {
      noticeListeners.add(listener);
      return () => noticeListeners.delete(listener);
    },

    cloudDown: (): boolean => down,
    onCloudDown(listener: (down: boolean) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // S50 a: best effort. The body is read when each request is sent, so after a refresh (which rotates
    // the refresh token, 00 M49) the repeated logout carries the new one. Storage is cleared either way.
    async logout(): Promise<void> {
      const body = () => ({ refresh_token: storage.getItem(REFRESH_KEY) ?? '' });
      if (storage.getItem(REFRESH_KEY) !== null) {
        const reply = await send('POST', '/v1/auth/logout', body(), {});
        if (isJwtInvalid(reply) && (await refreshOnce())) await send('POST', '/v1/auth/logout', body(), {});
      }
      clearLogin();
      lastRead = null;
      setDown(false);
    },

    // 07 v0.9.3 §6.3: the owner view reads (`branches`, `days`, `home`, `sales`, `leaks`; GET only, JWT). The owner app's
    // adapter (features/owner/dashboard/api.ts, cloudOwnerApi) shapes them for the shared screens.
    ownerViewRead: <T>(resource: 'branches' | 'days' | 'home' | 'sales' | 'leaks', query: Record<string, string | undefined>) =>
      call<T>('GET', `/v1/admin/owner-view/${resource}${queryString(query)}`),

    // §6.7b (S58) the owner's branches, for their names; 01b B19 the hub times and their warning threshold
    listBranches: () => call<{ branches: Branch[]; hub_stale_after_ms: number }>('GET', '/v1/admin/branches'),

    // 05 A-1 (4), 01a §6.25 / §6.26: billing settings (a PUT is a branch write, no Idempotency-Key) and the catalog
    getBilling: (branchId: string) => call<{ billing: BillingDocument }>('GET', `${branch(branchId)}/billing`),
    putBilling: (branchId: string, body: PutBillingBody) =>
      call<{ billing: BillingDocument }>('PUT', `${branch(branchId)}/billing`, body),
    // ⚠️ 01a v2.13 BD-2 (05 v1.0.41 DB-1): a payment mode's static QR image (a mode of the saved document only)
    putQrImage: (branchId: string, modeId: string, body: { content_type: 'image/png' | 'image/jpeg' | 'image/webp'; data_base64: string }) =>
      call<{ qr_image: { mode_id: string; sha256: string; content_type: string; size_bytes: number } }>('PUT', `${branch(branchId)}/payment-modes/${id(modeId)}/qr-image`, body),
    deleteQrImage: (branchId: string, modeId: string) =>
      call<{ mode_id: string; removed: boolean }>('DELETE', `${branch(branchId)}/payment-modes/${id(modeId)}/qr-image`),
    /** BD-2 owner preview: the stored image's bytes, or null (none, or not reachable). */
    async qrImage(branchId: string, modeId: string): Promise<Blob | null> {
      const access = storage.getItem(ACCESS_KEY);
      try {
        const response = await fetchFn(`${base}${branch(branchId)}/payment-modes/${id(modeId)}/qr-image`, {
          method: 'GET',
          headers: access === null ? {} : { Authorization: `Bearer ${access}` },
        });
        return response.status === 200 ? await response.blob() : null;
      } catch {
        return null;
      }
    },
    // 02q §5.4: the photo of a dish or a deal
    putMenuPhoto: (targetId: string, body: { content_type: 'image/webp' | 'image/jpeg' | 'image/png'; data_base64: string }) =>
      call<{ photo: { sha256: string } | null }>('PUT', `/v1/admin/menu-photos/${id(targetId)}`, body),
    deleteMenuPhoto: (targetId: string) => call<{ photo: null }>('DELETE', `/v1/admin/menu-photos/${id(targetId)}`),
    /** 02q B-32: the file as it is */
    menuVideo: (targetId: string) => call<{ video: MenuVideoWire | null }>('GET', `/v1/admin/menu-videos/${id(targetId)}`),
    putMenuVideo: (targetId: string, file: Blob) => call<{ video: MenuVideoWire | null }>('PUT', `/v1/admin/menu-videos/${id(targetId)}`, file),
    deleteMenuVideo: (targetId: string) => call<{ video: null }>('DELETE', `/v1/admin/menu-videos/${id(targetId)}`),
    /** the stored file, or null (none, or not reachable) */
    async menuPhoto(targetId: string): Promise<Blob | null> {
      const access = storage.getItem(ACCESS_KEY);
      try {
        const response = await fetchFn(`${base}/v1/admin/menu-photos/${id(targetId)}`, { method: 'GET', headers: access === null ? {} : { Authorization: `Bearer ${access}` } });
        return response.status === 200 ? await response.blob() : null;
      } catch {
        return null;
      }
    },
    listJurisdictions: (jurisdictionId?: string) =>
      call<{ jurisdictions: Jurisdiction[] }>(
        'GET',
        `/v1/admin/jurisdictions${jurisdictionId === undefined ? '' : `?jurisdiction_id=${id(jurisdictionId)}`}`,
      ),

    // §6.2–§6.6 floors and tables
    listFloors: (branchId: string) =>
      call<AdminFloorList>('GET', `${branch(branchId)}/floors`),
    createFloor: (branchId: string, body: CreateFloorBody, key: string) =>
      call<{ floor: Floor }>('POST', `${branch(branchId)}/floors`, body, key),
    patchFloor: (branchId: string, floorId: string, body: PatchFloorBody) =>
      call<{ floor: Floor }>('PATCH', `${branch(branchId)}/floors/${id(floorId)}`, body),
    // §6.6a, §6.6b (02a A-1, 02b A-1) zones; routes / stock_items are replace lists
    createZone: (branchId: string, body: CreateZoneBody, key: string) =>
      call<{ zone: Zone }>('POST', `${branch(branchId)}/zones`, body, key),
    patchZone: (branchId: string, zoneId: string, body: PatchZoneBody) =>
      call<{ zone: Zone }>('PATCH', `${branch(branchId)}/zones/${id(zoneId)}`, body),
    createTable: (branchId: string, body: CreateTableBody, key: string) =>
      call<{ table: Table & { floor_id: string } }>('POST', `${branch(branchId)}/tables`, body, key),
    patchTable: (branchId: string, tableId: string, body: PatchTableBody) =>
      call<{ table: Table & { floor_id: string } }>('PATCH', `${branch(branchId)}/tables/${id(tableId)}`, body),

    // §6.8–§6.10 stations and programs
    listStations: (branchId: string) =>
      call<{ stations: (Station & { programs: Program[] })[]; points: Point[] }>('GET', `${branch(branchId)}/stations`),
    createStation: (branchId: string, body: CreateStationBody, key: string) =>
      call<{ station: Station }>('POST', `${branch(branchId)}/stations`, body, key),
    patchStation: (branchId: string, stationId: string, body: PatchStationBody) =>
      call<{ station: Station }>('PATCH', `${branch(branchId)}/stations/${id(stationId)}`, body),
    // §6.9a points (03a A-1): the list is part of listStations
    createPoint: (branchId: string, body: CreatePointBody, key: string) =>
      call<{ point: Point }>('POST', `${branch(branchId)}/points`, body, key),
    patchPoint: (branchId: string, pointId: string, body: PatchPointBody) =>
      call<{ point: Point }>('PATCH', `${branch(branchId)}/points/${id(pointId)}`, body),
    createProgram: (branchId: string, stationId: string, body: CreateProgramBody, key: string) =>
      call<{ program: Program & { station_id: string } }>(
        'POST',
        `${branch(branchId)}/stations/${id(stationId)}/programs`,
        body,
        key,
      ),
    patchProgram: (branchId: string, stationId: string, programId: string, body: PatchProgramBody) =>
      call<{ program: Program & { station_id: string } }>(
        'PATCH',
        `${branch(branchId)}/stations/${id(stationId)}/programs/${id(programId)}`,
        body,
      ),

    // §6.11–§6.16 menu
    getMenu: (query: MenuQuery) => {
      const params = new URLSearchParams();
      if (query.q !== undefined) params.set('q', query.q);
      if (query.category_id !== undefined) params.set('category_id', query.category_id);
      if (query.status !== undefined) params.set('status', query.status);
      if (query.cursor !== undefined) params.set('cursor', query.cursor);
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      const search = params.toString();
      return call<MenuPage>('GET', `/v1/admin/menu${search === '' ? '' : `?${search}`}`);
    },
    createTaxClass: (body: CreateTaxClassBody, key: string) =>
      call<{ tax_class: TaxClass }>('POST', '/v1/admin/tax-classes', body, key),
    patchTaxClass: (taxClassId: string, body: PatchTaxClassBody) =>
      call<{ tax_class: TaxClass }>('PATCH', `/v1/admin/tax-classes/${id(taxClassId)}`, body),
    createCategory: (body: CreateCategoryBody, key: string) =>
      call<{ category: Category }>('POST', '/v1/admin/categories', body, key),
    patchCategory: (categoryId: string, body: PatchCategoryBody) =>
      call<{ category: Category }>('PATCH', `/v1/admin/categories/${id(categoryId)}`, body),
    createMenuItem: (body: CreateMenuItemBody, key: string) =>
      call<{ item: MenuItem }>('POST', '/v1/admin/menu-items', body, key),
    patchMenuItem: (itemId: string, body: PatchMenuItemBody) =>
      call<{ item: MenuItem }>('PATCH', `/v1/admin/menu-items/${id(itemId)}`, body),
    putItemRoute: (itemId: string, branchId: string, body: PutItemRouteBody) =>
      call<{ route: Route | null }>('PUT', `/v1/admin/menu-items/${id(itemId)}/routes/${id(branchId)}`, body),

    // 01c §6.1–§6.2 size groups (variant groups); the list is the §6.3 menu read's `variant_groups`.
    createVariantGroup: (body: CreateVariantGroupRequest, key: string) =>
      call<{ variant_group: VariantGroup }>('POST', '/v1/admin/variant-groups', body, key),
    patchVariantGroup: (variantGroupId: string, body: PatchVariantGroupRequest) =>
      call<{ variant_group: VariantGroup }>('PATCH', `/v1/admin/variant-groups/${id(variantGroupId)}`, body),

    // 01c §6.6–§6.9 stock items and their per-branch rows (a branch PUT takes no Idempotency-Key)
    // 08a §6.1: kind (absent = every kind) and branch_id (for menu_cost) join 01c's status.
    listStockItems: (query: StockItemListQuery = {}) =>
      call<{ can_edit_tenant: boolean; stock_items: StockItem[] }>('GET', `/v1/admin/stock-items${queryString(query)}`),
    createStockItem: (body: CreateStockItemRequest, key: string) =>
      call<{ stock_item: StockItemWire }>('POST', '/v1/admin/stock-items', body, key),
    patchStockItem: (stockItemId: string, body: PatchStockItemRequest) =>
      call<{ stock_item: StockItemWire }>('PATCH', `/v1/admin/stock-items/${id(stockItemId)}`, body),
    putStockItemBranch: (stockItemId: string, branchId: string, body: PutStockItemBranchRequest) =>
      call<{ branch: StockItemBranch | null }>(
        'PUT',
        `/v1/admin/stock-items/${id(stockItemId)}/branches/${id(branchId)}`,
        body,
      ),

    // 08a §6.4–§6.7: the item page read, and its three appends (each with the form's Idempotency-Key)
    /** 15 v0.3 O-1, O-3 (S-7): limits, safety and suppliers of an item at one branch; the whole row with its version, no key */
    getStockOrdering: (stockItemId: string, branchId: string) => call<{ ordering: StockOrderingWire }>('GET', `/v1/admin/stock-items/${id(stockItemId)}/branches/${id(branchId)}/ordering`),
    putStockOrdering: (stockItemId: string, branchId: string, body: PutStockOrderingRequest) =>
      call<{ ordering: StockOrderingWire }>('PUT', `/v1/admin/stock-items/${id(stockItemId)}/branches/${id(branchId)}/ordering`, body),
    getStockItemInventory: (stockItemId: string, query: { branch_id?: string } = {}) =>
      call<StockItemInventoryData>('GET', `/v1/admin/stock-items/${id(stockItemId)}/inventory${queryString(query)}`),
    createItemUnit: (stockItemId: string, body: CreateItemUnitRequest, key: string) =>
      call<ItemUnitCreated>('POST', `/v1/admin/stock-items/${id(stockItemId)}/units`, body, key),
    createItemPrice: (stockItemId: string, body: CreateItemPriceRequest, key: string) =>
      call<ItemPriceCreated>('POST', `/v1/admin/stock-items/${id(stockItemId)}/prices`, body, key),
    // ⚠️ 08 v1.4.9 §3.7: a branch's delivery rates against the set prices, and "Keep my price" (the same PUT twice is the same answer)
    getStockMoney: (branchId: string) => call<StockMoneyData>('GET', `/v1/admin/stock-money${queryString({ branch_id: branchId })}`), // 15 v0.4 O-47
    getStockShortage: (branchId: string) => call<StockShortageData>('GET', `/v1/admin/stock-shortage${queryString({ branch_id: branchId })}`), // 16 v0.2 K-9
    // 17 v0.4 §6: the branch's forms (the whole list under its version), and what was filled
    getBranchForms: (branchId: string) => call<BranchFormsData>('GET', `/v1/admin/branches/${id(branchId)}/forms`),
    putBranchForms: (branchId: string, body: PutBranchFormsRequest) => call<BranchFormsData>('PUT', `/v1/admin/branches/${id(branchId)}/forms`, body),
    getFormDays: (branchId: string) => call<FormDaysData>('GET', `/v1/admin/form-days${queryString({ branch_id: branchId })}`),
    getFormDay: (dayId: string, branchId: string) => call<FormDayData>('GET', `/v1/admin/form-days/${id(dayId)}${queryString({ branch_id: branchId })}`),
    getDeliveryPrices: (branchId: string) => call<DeliveryPricesData>('GET', `/v1/admin/delivery-prices${queryString({ branch_id: branchId })}`),
    keepDeliveryPrice: (body: KeepDeliveryPriceBody) => call<{ branch_id: string; stock_item_id: string }>('PUT', '/v1/admin/delivery-prices/keep', body),
    createYield: (stockItemId: string, body: CreateYieldRequest, key: string) =>
      call<YieldProfileCreated>('POST', `/v1/admin/stock-items/${id(stockItemId)}/yields`, body, key),

    // 08b §6.1–§6.6 recipes: the create takes an Idempotency-Key; draft save, publish and archive / restore carry
    // expected_version (V13) instead. branch_id? picks the costs' branch (B12).
    listRecipes: (query: RecipeListQuery = {}) => call<RecipeList>('GET', `/v1/admin/recipes${queryString(query)}`),
    getRecipe: (recipeId: string, query: { branch_id?: string } = {}) =>
      call<RecipeDetail>('GET', `/v1/admin/recipes/${id(recipeId)}${queryString(query)}`),
    createRecipe: (body: CreateRecipeInput, key: string) => call<RecipeCreated>('POST', '/v1/admin/recipes', body, key),
    // AD-26 (d): the draft PUT and the publish take branch_id? for their response's costs, as the reads.
    saveRecipeDraft: (recipeId: string, body: SaveDraftBody, query: { branch_id?: string } = {}) =>
      call<DraftSaved>('PUT', `/v1/admin/recipes/${id(recipeId)}/draft${queryString(query)}`, body),
    publishRecipe: (recipeId: string, body: PublishRecipeInput, query: { branch_id?: string } = {}) =>
      call<RecipePublished>('POST', `/v1/admin/recipes/${id(recipeId)}/publish${queryString(query)}`, body),
    patchRecipe: (recipeId: string, body: PatchRecipeInput) =>
      call<RecipePatched>('PATCH', `/v1/admin/recipes/${id(recipeId)}`, body),

    // 01c §6.13–§6.16 deals (status?: AD-30 a) and their per-branch rows (a branch PUT takes no Idempotency-Key)
    listDeals: (query: { status?: 'active' | 'archived' } = {}) =>
      call<{ can_edit_tenant: boolean; deals: Deal[] }>(
        'GET',
        `/v1/admin/deals${query.status === undefined ? '' : `?status=${query.status}`}`,
      ),
    createDeal: (body: CreateDealRequest, key: string) => call<{ deal: DealWire }>('POST', '/v1/admin/deals', body, key),
    patchDeal: (dealId: string, body: PatchDealRequest) =>
      call<{ deal: DealWire }>('PATCH', `/v1/admin/deals/${id(dealId)}`, body),
    putDealBranch: (dealId: string, branchId: string, body: PutDealBranchRequest) =>
      call<{ branch: DealBranch | null }>('PUT', `/v1/admin/deals/${id(dealId)}/branches/${id(branchId)}`, body),

    // 01c §6.10–§6.12a choice groups (modifier groups); a branch PUT takes no Idempotency-Key
    listModifierGroups: (query: { status?: 'active' | 'archived' } = {}) =>
      call<{ can_edit_tenant: boolean; modifier_groups: ModifierGroup[] }>(
        'GET',
        `/v1/admin/modifier-groups${query.status === undefined ? '' : `?status=${query.status}`}`,
      ),
    createModifierGroup: (body: CreateModifierGroupRequest, key: string) =>
      call<{ modifier_group: ModifierGroup }>('POST', '/v1/admin/modifier-groups', body, key),
    patchModifierGroup: (modifierGroupId: string, body: PatchModifierGroupRequest) =>
      call<{ modifier_group: ModifierGroup }>('PATCH', `/v1/admin/modifier-groups/${id(modifierGroupId)}`, body),
    putModifierGroupBranch: (modifierGroupId: string, branchId: string, body: PutModifierGroupBranchRequest) =>
      call<{ branch: ModifierGroupBranch }>(
        'PUT',
        `/v1/admin/modifier-groups/${id(modifierGroupId)}/branches/${id(branchId)}`,
        body,
      ),

    // 01b §6.1–§6.4 staff and PINs
    listStaff: (query: { status?: 'active' | 'left'; branch_id?: string }) => {
      const params = new URLSearchParams();
      if (query.status !== undefined) params.set('status', query.status);
      if (query.branch_id !== undefined) params.set('branch_id', query.branch_id);
      const search = params.toString();
      return call<{ staff: Staff[] }>('GET', `/v1/admin/staff${search === '' ? '' : `?${search}`}`);
    },
    createStaff: (body: StaffCreateRequest, key: string) =>
      call<{ staff: Staff; changed_versions: ChangedVersions }>('POST', '/v1/admin/staff', body, key),
    patchStaff: (staffId: string, body: StaffPatchRequest) =>
      call<{ staff: Staff; moved_reports: MovedReport[]; changed_versions: ChangedVersions }>(
        'PATCH',
        `/v1/admin/staff/${id(staffId)}`,
        body,
      ),
    // The PIN is only passed through; the caller clears it from its state after the request (§8).
    setPin: (staffId: string, pin: string) =>
      call<{ staff: Staff; changed_versions: ChangedVersions }>('PUT', `/v1/admin/staff/${id(staffId)}/pin`, { pin }),

    // 01b §6.5–§6.7 roles
    listRoles: (query: { archived?: boolean } = {}) =>
      call<{ roles: Role[] }>('GET', `/v1/admin/roles${query.archived === true ? '?archived=true' : ''}`),
    createRole: (body: RoleCreateRequest, key: string) =>
      call<{ role: Role; changed_versions: ChangedVersions }>('POST', '/v1/admin/roles', body, key),
    patchRole: (roleId: string, body: RolePatchRequest) =>
      call<{ role: Role; changed_versions: ChangedVersions }>('PATCH', `/v1/admin/roles/${id(roleId)}`, body),

    // 01b §6.8–§6.10, §6.12 branches, responsibilities and teams
    getResponsibilities: (branchId: string) => call<ResponsibilitySet>('GET', `${branch(branchId)}/responsibilities`),
    putResponsibilities: (branchId: string, body: ResponsibilitiesPutRequest) =>
      call<ResponsibilitySet & { changed_versions: ChangedVersions }>('PUT', `${branch(branchId)}/responsibilities`, body),
    renameBranch: (branchId: string, body: BranchRenameRequest) =>
      call<{ branch: BranchDetail }>('PATCH', branch(branchId), body),
    getBranchSettings: (branchId: string) => call<{ branch: BranchDetail }>('GET', `${branch(branchId)}/settings`),
    patchBranchSettings: (branchId: string, body: BranchSettingsPatchRequest) =>
      call<{ branch: BranchDetail }>('PATCH', `${branch(branchId)}/settings`, body),
    // 08 v1.4 Part C §6.8 Meal people (owner only): POST and PATCH both run withIdempotency, so both take an
    // Idempotency-Key; a PATCH carries { name?, phone?, archived? } (archived: false = restore).
    // ⚠️ 14 v0.3 P-31, P-33: the branch's suppliers; the entries are read only
    getSuppliers: (branchId: string) => call<OwnerSuppliersData>('GET', `/v1/admin/suppliers${queryString({ branch_id: branchId })}`),
    getSupplierStatement: (q: { branch_id: string; supplier_id: string; from: string; to: string }) => call<OwnerStatementData>('GET', `/v1/admin/suppliers/statement${queryString(q)}`),
    getSuppliersLowered: (q: { branch_id: string; from: string; to: string }) => call<OwnerLoweredData>('GET', `/v1/admin/suppliers/lowered${queryString(q)}`),
    createSupplier: (body: CreateOwnerSupplierRequest, key: string) => call<{ supplier: OwnerSupplier }>('POST', '/v1/admin/suppliers', body, key),
    patchSupplier: (supplierId: string, body: PatchOwnerSupplierRequest, key: string) => call<{ supplier: OwnerSupplier }>('PATCH', `/v1/admin/suppliers/${id(supplierId)}`, body, key),
    listMealPeople: () => call<MealPeopleListData>('GET', '/v1/admin/meal-people'),
    createMealPerson: (body: CreateMealPersonRequest, key: string) => call<MealPersonData>('POST', '/v1/admin/meal-people', body, key),
    patchMealPerson: (mealPersonId: string, body: PatchMealPersonRequest, key: string) =>
      call<MealPersonData>('PATCH', `/v1/admin/meal-people/${id(mealPersonId)}`, body, key),
    // ⚠️ 12 v1.4 §11 task 2b (01a v2.21 A-1): delivery settings, areas and charge rules per branch, the charge item per
    // tenant. Each PUT sends the whole document / list (a branch write, no Idempotency-Key).
    // 02q §6.6: the whole document each time, with the version it was read at
    getTableQr: (branchId: string) => call<{ table_qr: TableQrWire }>('GET', `${branch(branchId)}/table-qr`),
    // 20 §4: one branch's prices by order type, the whole set every time
    getTypePrices: (branchId: string) => call<TypePricesData>('GET', `/v1/admin/type-prices${queryString({ branch_id: branchId })}`),
    putTypePrices: (body: PutTypePricesBody, key: string) => call<{ branch_id: string; version: string }>('PUT', '/v1/admin/type-prices', body, key),
    // 23 §3: the order settings of all branches (null) or of one
    getRules: (branchId: string | null) => call<RulesData>('GET', `/v1/admin/rules${branchId === null ? '' : queryString({ branch_id: branchId })}`),
    putRules: (body: PutRulesRequest, key: string) => call<{ version: string }>('PUT', '/v1/admin/rules', body, key),
    putTableQr: (branchId: string, body: PutTableQrBody) => call<{ table_qr: TableQrWire }>('PUT', `${branch(branchId)}/table-qr`, body),
    getDeliverySettings: (branchId: string) => call<{ settings: DeliverySettingsWire }>('GET', `${branch(branchId)}/delivery-settings`),
    putDeliverySettings: (branchId: string, body: DeliverySettingsBody) =>
      call<{ settings: DeliverySettingsWire }>('PUT', `${branch(branchId)}/delivery-settings`, body),
    getDeliveryAreas: (branchId: string) => call<{ branch_id: string; areas: DeliveryAreaWire[] }>('GET', `${branch(branchId)}/delivery-areas`),
    putDeliveryAreas: (branchId: string, body: DeliveryAreasBody) =>
      call<{ branch_id: string; areas: DeliveryAreaWire[] }>('PUT', `${branch(branchId)}/delivery-areas`, body),
    getDeliveryChargeRules: (branchId: string) =>
      call<{ branch_id: string; rules: DeliveryChargeRuleWire[] }>('GET', `${branch(branchId)}/delivery-charge-rules`),
    putDeliveryChargeRules: (branchId: string, body: DeliveryChargeRulesBody) =>
      call<{ branch_id: string; rules: DeliveryChargeRuleWire[] }>('PUT', `${branch(branchId)}/delivery-charge-rules`, body),
    getDeliveryChargeItem: () => call<{ charge_item: DeliveryChargeItemWire | null }>('GET', '/v1/admin/delivery/charge-item'),
    putDeliveryChargeItem: (body: DeliveryChargeItemBody) => call<{ charge_item: DeliveryChargeItemWire | null }>('PUT', '/v1/admin/delivery/charge-item', body),
    getTeamTree: (branchId: string) => call<{ branch_id: string; roots: TeamNode[] }>('GET', `${branch(branchId)}/team-tree`),

    // 01b §6.11: the new pair replaces the stored one (every older token stops working); the user no
    // longer has to change the password.
    async changePassword(body: ChangePasswordRequest): Promise<CloudResult<ChangedPassword>> {
      const result = await call<ChangedPassword>('POST', '/v1/auth/change-password', body);
      if (result.ok) {
        storage.setItem(ACCESS_KEY, result.data.access_token);
        storage.setItem(REFRESH_KEY, result.data.refresh_token);
        setMustChange(false);
      }
      return result;
    },
  };
}

export type CloudAdmin = ReturnType<typeof createCloudAdmin>;
