import { useEffect, useState } from 'react';
import { useLanguage } from '../../app/language';
import type { CloudAdmin, OwnerUser, StockItemKind } from '../../api/cloud-admin';
import { forcedRoute, matchOwnerRoute, navigate, useHashRoute } from '../../app/router';
import { ChangePassword } from './account/ChangePassword';
import { ChoiceGroupForm } from './choice-groups/ChoiceGroupForm';
import { ChoiceGroupList } from './choice-groups/ChoiceGroupList';
import { Dashboard } from './dashboard/Dashboard';
import { BranchPicker } from './BranchPicker';
import { BranchesView } from './branches/BranchesView';
import { BranchSettings } from './branches/BranchSettings';
import { BillingView } from './billing/BillingView';
import { BranchNames, storeBranch, storedBranch } from './branch';
import { DealForm } from './deals/DealForm';
import { DealList } from './deals/DealList';
import { FloorsView } from './floors/FloorsView';
import { GuardProvider, useLeave } from './guard';
import { LoginView } from './login/LoginView';
import { MealPeopleView } from './meal-people/MealPeopleView';
import { RulesPage } from './rules/RulesPage';
import { TableQrView } from './table-qr/TableQrView';
import { TypePricesView } from './type-prices/TypePricesView';
import { DeliveryView } from './delivery/DeliveryView';
import { MenuView } from './menu/MenuView';
import { Shell } from './Shell';
import { SizeGroupForm } from './size-groups/SizeGroupForm';
import { SizeGroupList } from './size-groups/SizeGroupList';
import { DeliveryPrices } from './delivery-prices/DeliveryPrices';
import { FormsPage } from './forms/FormsPage';
import { StockMoney } from './stock-money/StockMoney';
import { StockShortage } from './stock-shortage/StockShortage';
import { OwnerLowered, OwnerStatement, OwnerSuppliers } from './suppliers/SupplierPages';
import { StockItemForm } from './stock-items/StockItemForm';
import { StockItemInventory } from './stock-items/StockItemInventory';
import { StockItemList } from './stock-items/StockItemList';
import { RecipeEditor } from './recipes/RecipeEditor';
import { RecipeList } from './recipes/RecipeList';
import { RoleEditor } from './roles/RoleEditor';
import { RoleList } from './roles/RoleList';
import { StaffForm } from './staff/StaffForm';
import { StaffList } from './staff/StaffList';
import { PointsView } from './points/PointsView';
import { StationsView } from './stations/StationsView';
import { StockCountingView } from './stock-counting/StockCountingView';
import { TeamsView } from './teams/TeamsView';

// 08a §8.2: `new?kind=…` is a new stock item of that kind; any other segment is the stock item's id.
function newStockItem(id: string, branchId: string | null): { stockItemId: string; initialKind?: StockItemKind; limit?: 'days' | 'max'; limitBranch?: string | null } {
  // ⚠️ 15 v0.4 O-47: #/stock-items/<id>?limit=days|max ("Set a limit"), at the branch the page showed
  const limit = /^([^?]+)\?limit=(days|max)$/.exec(id);
  if (limit !== null) return { stockItemId: limit[1]!, limit: limit[2] as 'days' | 'max', limitBranch: branchId };
  const preset = /^new\?kind=(ingredient|packet)$/.exec(id);
  return preset === null ? { stockItemId: id } : { stockItemId: 'new', initialKind: preset[1] as StockItemKind };
}

// §8.1: the owner app. No token (or #/login) → login. #/ goes to #/dashboard (07 v0.9.3 §8 A4); the branch picker
// shows for a config page that needs a branch when none is picked
// (S52); #/menu needs no branch (S52, Q7); #/floors and #/stations need one and fall back to the picker.
// The cloud client clears the tokens and calls onLoggedOut after a refused refresh, so a re-render lands
// on login.
export function App({ api }: { api: CloudAdmin }) {
  // ⚠️ 01a v2.18 LS-1, LS-2: a language picked in the menu or on the sign-in page redraws the whole app now (keyed by
  // the language); the route, the signed-in session and the chosen branch are kept outside React and stay.
  const lang = useLanguage();
  return (
    <GuardProvider key={lang}>
      <WithBranchNames api={api} />
    </GuardProvider>
  );
}

// S58: the branch names are read once per sign-in; until they arrive, or when the read fails, the ID tail shows.
function WithBranchNames({ api }: { api: CloudAdmin }) {
  const [user, setUser] = useState(() => api.currentUser());
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const userId = user?.user_id ?? null;

  useEffect(() => {
    if (userId === null) return;
    let live = true;
    void api.listBranches().then((result) => {
      if (live && result.ok) setNames(new Map(result.data.branches.map((b) => [b.branch_id, b.name])));
    });
    return () => {
      live = false;
    };
  }, [api, userId]);

  return (
    <BranchNames.Provider value={names}>
      <Routes api={api} user={user} setUser={setUser} />
    </BranchNames.Provider>
  );
}

function Routes({
  api,
  user,
  setUser,
}: {
  api: CloudAdmin;
  user: OwnerUser | null;
  setUser: (next: OwnerUser | null) => void;
}) {
  const route = useHashRoute();
  const leave = useLeave();
  const allowed = user?.allowed_branch_ids ?? [];
  const [branchId, setBranchId] = useState<string | null>(() => storedBranch(allowed));

  const loggedIn = user !== null && route !== '/login' && api.currentUser() !== null;
  // 01b §8, B05: read each render, so a PASSWORD_CHANGE_REQUIRED answer (stored by the client) applies at once.
  const mustChange = loggedIn && (api.currentUser()?.must_change_password ?? false);
  const forced = loggedIn ? forcedRoute(route, mustChange) : null;

  useEffect(() => {
    if (forced !== null) navigate(forced);
    // 07 v0.9.3 §8 (A4): the owner app lands on the Dashboard (one branch: its Dashboard; several: All branches)
    else if (loggedIn && !mustChange && route === '/') navigate('/dashboard');
  }, [forced, loggedIn, mustChange, route]);

  function chooseBranch(next: string) {
    storeBranch(next);
    setBranchId(next);
  }

  function signOut() {
    void api.logout().then(() => {
      // 01a v2.12 QS-2: the remembered branch outlives the sign-out (the next sign-in checks it is still allowed)
      setBranchId(null);
      setUser(null);
      navigate('/login');
    });
  }

  if (!loggedIn) {
    return (
      <LoginView
        api={api}
        onLoggedIn={(next) => {
          setUser(next);
          // 01b v1.15 R4-2: the remembered branch, still allowed, is kept for the config pages (no "Which branch?")
          setBranchId(storedBranch(next.allowed_branch_ids));
          // ⚠️ Changed by 07 v0.9.3 §8 (A4): sign-in lands on the Dashboard (was Floors / Menu)
          navigate('/dashboard');
        }}
      />
    );
  }

  // 01b §8 B05: forced change after a support reset, with no side nav.
  if (mustChange) {
    return (
      <div className="pos-page">
        <ChangePassword
          api={api}
          userName={user.display_name}
          forced
          onChanged={() => {
            setUser(api.currentUser());
            navigate('/');
          }}
          onSignOut={signOut}
        />
      </div>
    );
  }

  // 01b §8: the 01b views. Staff and roles cover every branch (B8) and need no chosen branch; Teams and
  // Stock counting are per branch and fall back to the picker, as Floors and Stations do.
  const owner = matchOwnerRoute(route);
  // 08a §8.3 (C-8): a stock item's page (Units, Menu cost, Yield); the picked branch, if any, is its menu cost's.
  const inventory = /^\/stock-items\/([^/]+)\/inventory$/.exec(route);
  if (inventory !== null) {
    const id = decodeURIComponent(inventory[1]!);
    return (
      <Shell route={route} userName={user.display_name} counts={{ branches: allowed.length }} onSignOut={signOut}>
        <StockItemInventory key={id} api={api} stockItemId={id} branchIds={allowed} branchId={branchId} onBranch={chooseBranch} />
      </Shell>
    );
  }
  const ownerNeedsBranch = owner?.name === 'teams' || owner?.name === 'stock_counting' || owner?.name === 'billing' || owner?.name === 'delivery' || owner?.name === 'table_qr' || owner?.name === 'type_prices' || owner?.name === 'delivery_prices' || owner?.name === 'stock_shortage' || owner?.name === 'stock_money' || owner?.name === 'suppliers' || owner?.name === 'suppliers_lowered' || owner?.name === 'supplier' || (owner !== null && owner.name.startsWith('form'));
  const needsBranch = route === '/floors' || route === '/stations' || route === '/points' || ownerNeedsBranch;
  if (owner !== null && (!ownerNeedsBranch || branchId !== null)) {
    return (
      <Shell route={route} userName={user.display_name} counts={{ branches: allowed.length }} onSignOut={signOut}>
        {owner.name === 'staff' && <StaffList api={api} branchIds={allowed} />}
        {owner.name === 'staff_new' && <StaffForm key="new" api={api} staffId={null} branchIds={allowed} />}
        {owner.name === 'staff_edit' && <StaffForm key={owner.id} api={api} staffId={owner.id} branchIds={allowed} />}
        {owner.name === 'roles' && <RoleList api={api} />}
        {owner.name === 'role_edit' && <RoleEditor key={owner.id} api={api} roleId={owner.id} />}
        {owner.name === 'account_password' && (
          <ChangePassword api={api} userName={user.display_name} forced={false} onChanged={() => setUser(api.currentUser())} />
        )}
        {owner.name === 'branches' && <BranchesView api={api} />}
        {owner.name === 'branch_settings' && <BranchSettings key={owner.id} api={api} branchId={owner.id} />}
        {owner.name === 'teams' && branchId !== null && (
          <TeamsView api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {owner.name === 'stock_counting' && branchId !== null && (
          <StockCountingView key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {owner.name === 'billing' && branchId !== null && (
          <BillingView key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {/* ⚠️ 12 v1.4 §11 task 2b: delivery settings, areas and charge rules of the picked branch */}
        {owner.name === 'delivery' && branchId !== null && (
          <DeliveryView key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {(owner.name === 'rules' || owner.name === 'rules_late' || owner.name === 'rules_giving') && <RulesPage api={api} route={owner} branchIds={allowed} />}
        {owner.name === 'table_qr' && branchId !== null && <TableQrView key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />}
        {owner.name === 'type_prices' && branchId !== null && <TypePricesView key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />}
        {/* ⚠️ 08 v1.4.9 §8.8: the deliveries' rates against the owner's prices, of the picked branch */}
        {owner.name === 'delivery_prices' && branchId !== null && (
          <DeliveryPrices key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {/* ⚠️ 16 v0.2 K-8: what the picked branch's closed sheets say was used above its limits */}
        {owner.name === 'stock_shortage' && branchId !== null && <StockShortage key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />}
        {/* ⚠️ 15 v0.4 O-47: what the picked branch's store holds above the owner's limits */}
        {owner.name === 'stock_money' && branchId !== null && <StockMoney key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />}
        {/* ⚠️ 14 v0.3 P-33: the suppliers of the picked branch */}
        {owner.name === 'suppliers' && branchId !== null && <OwnerSuppliers key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />}
        {owner.name === 'suppliers_lowered' && branchId !== null && <OwnerLowered key={branchId} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />}
        {owner.name === 'supplier' && branchId !== null && <OwnerStatement key={`${branchId}:${owner.id}`} api={api} branchId={branchId} supplierId={owner.id} />}
        {/* 17 v0.4 C-30: what the picked branch's staff fill, and what they filled */}
        {(owner.name === 'forms' || owner.name === 'form_new' || owner.name === 'form_edit' || owner.name === 'form_days' || owner.name === 'form_day') && branchId !== null && (
          <FormsPage key={branchId} route={owner} api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {owner.name === 'size_groups' && <SizeGroupList api={api} />}
        {owner.name === 'size_group_edit' && <SizeGroupForm key={owner.id} api={api} groupId={owner.id} />}
        {owner.name === 'stock_items' && <StockItemList api={api} branchIds={allowed} branchId={branchId} onBranch={chooseBranch} />}
        {owner.name === 'stock_item_edit' && (
          // 08a §8.2: #/stock-items/new?kind=ingredient|packet (the list tab's New) presets the kind.
          <StockItemForm key={owner.id} api={api} branchIds={allowed} {...newStockItem(owner.id, branchId)} />
        )}
        {owner.name === 'choice_groups' && <ChoiceGroupList api={api} />}
        {owner.name === 'choice_group_edit' && <ChoiceGroupForm key={owner.id} api={api} groupId={owner.id} />}
        {owner.name === 'deals' && <DealList api={api} />}
        {owner.name === 'deal_edit' && <DealForm key={owner.id} api={api} dealId={owner.id} />}
        {/* 08b §8.1, §8.2: plate cost for the picked branch, as the stock items' menu cost */}
        {owner.name === 'recipes' && <RecipeList api={api} branchIds={allowed} branchId={branchId} onBranch={chooseBranch} />}
        {owner.name === 'recipe_edit' && (
          <RecipeEditor key={owner.id} api={api} recipeId={owner.id} branchIds={allowed} branchId={branchId} onBranch={chooseBranch} />
        )}
        {/* 08 v1.4 Part C §8 item 3: the owner's Meal people (tenant-wide) */}
        {owner.name === 'meal_people' && <MealPeopleView api={api} />}
      </Shell>
    );
  }
  // 07 v0.9.3 §8 (A4): #/dashboard and #/dashboard/<branch_id>; no branch pick needed (several → All branches)
  const dashboard = /^\/dashboard(?:\/([^/?]+))?(?:\?.*)?$/.exec(route); // Q07-12: the view's place rides after `?`
  if (dashboard !== null) {
    const picked = dashboard[1] === undefined ? null : decodeURIComponent(dashboard[1]);
    return (
      <Shell route={route} userName={user.display_name} counts={{ branches: allowed.length }} onSignOut={signOut}>
        <Dashboard api={api} branchIds={allowed} branchId={picked} onBranch={chooseBranch} />
      </Shell>
    );
  }
  // 01c: #/menu?item=… and #/menu?new_size_of=… (size group and stock item Open links) are the menu view too.
  const isMenu = route.split('?')[0] === '/menu';
  if (isMenu || (needsBranch && branchId !== null)) {
    return (
      <Shell route={route} userName={user.display_name} counts={{ branches: allowed.length }} onSignOut={signOut}>
        {isMenu && <MenuView api={api} />}
        {route === '/floors' && branchId !== null && (
          <FloorsView api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {route === '/stations' && branchId !== null && (
          <StationsView api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
        {route === '/points' && branchId !== null && (
          <PointsView api={api} branchId={branchId} branchIds={allowed} onBranch={chooseBranch} />
        )}
      </Shell>
    );
  }

  return (
    <BranchPicker
      branchIds={allowed}
      selectedId={branchId}
      userName={user.display_name}
      onContinue={(next) => {
        chooseBranch(next);
        navigate(needsBranch ? route : '/floors');
      }}
      onSignOut={() => leave(signOut)}
    />
  );
}
