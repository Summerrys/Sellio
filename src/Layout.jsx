import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppRefreshHandler } from '@/lib/AppRefreshContext';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { createPageUrl } from './utils';
import { TenantProvider, useTenant } from './components/tenant/TenantContext';
import { toast } from 'sonner';
import { showError } from '@/lib/plainError';
import { ThemeProvider } from './components/theme/ThemeProvider';
import { NotificationProvider } from './components/notifications/NotificationProvider';
import NotificationBell from './components/notifications/NotificationBell';
import KitchenAutoPrint from './components/orders/KitchenAutoPrint';
import PointOfSaleIcon from './components/ui-custom/PointOfSaleIcon';
import RoleSwitcher from './components/dev/RoleSwitcher';
import {
  LayoutDashboard,
  ShoppingBag,
  ClipboardList,
  Grid3X3,
  Package,
  Users,
  Settings,
  BarChart3,
  LogOut,
  X,
  QrCode,
  Clock,
  Copy,
  Check,
  Store,
  Menu,
  Compass,
  MessageCircle,
  House,
  LayoutGrid,
  CircleUserRound,
  Star
} from 'lucide-react';
import BottomTabBar from './components/navigation/BottomTabBar';
import MerchantTabBar from './components/navigation/MerchantTabBar';
import ChatHeaderButton from './components/chat/ChatHeaderButton';
import { claimBusinessSetupOpen, needsBusinessSetup } from '@/lib/businessSetup';
import { choseExplore, pickedHere, rememberExplore, saveExploreChoice } from '@/lib/startChoice';
import { saveAccountLanguage } from '@/lib/accountLanguage';
import { HEADER_ICON_GROUP } from './components/ui-custom/headerIcons';
import { useChatUnread } from '@/lib/chat';
import { getSupabase } from '@/lib/supabaseClient';
import PricingModal from './components/subscription/PricingModal';
import OutletSwitch from './components/outlets/OutletSwitch';
import { Button } from '@/components/ui/button';
import { useAppUser } from '@/lib/AppUserContext';
import { isFnBIndustry } from '@/lib/industry';
import { cn } from '@/lib/utils';
import UpgradeWall from './components/subscription/UpgradeWall';
import BillingRecoveryWall from './components/subscription/BillingRecoveryWall';
import SubscriptionEndedNotice from './components/subscription/SubscriptionEndedNotice';
import BillingStatusBanner from './components/subscription/BillingStatusBanner';
import ShopNotice from './components/shop/ShopNotice';
import { reconcileBilling } from '@/lib/billing';
import AppLoader from '@/components/ui-custom/AppLoader';
import TrialReminderModal from './components/subscription/TrialReminderModal';
import { useTrialReminder } from '@/lib/trialReminder';
import AccountProfileModal from './components/profile/AccountProfileModal';
import { ShopMenuContext } from './components/navigation/ShopMenu';
import { ProfileAvatar } from './components/profile/ProfilePhoto';
import InstallBanner from './components/onboarding/InstallBanner';
import { installPromptSeen, offerInstall, OFFER_INSTALL_EVENT } from '@/lib/pwaInstall';
import { offerPushAlerts } from '@/lib/pushOffer';
import PlanFeatureNotice from './components/subscription/PlanFeatureNotice';
import { PAGE_FEATURES, itemWords } from '@/lib/planFeatures';
import { isShopTenant } from '@/lib/shopSelling';
import { SellProvider, useSell } from '@/lib/sell';
import { inAppFiles, clearExpiredFiles } from '@/lib/appFiles';
import { sellsPlans } from '@/lib/nativeApp';
import { useBackToClose, handOverBackStep } from '@/lib/useBackToClose';
import { isStaffAccount } from '@/lib/staffAccess';
import { rememberThisPhone } from '@/lib/deviceKey';
import { useAppText } from '@/lib/appText';


const publicPages = ['CustomerMenu', 'CustomerOrder', 'Auth', 'Join', 'Account', 'World', 'Explore'];
// A business's workspace pages on its bottom bar (Home and Me are on Explore).
const BUSINESS_TAB_PAGES = ['Products', 'Counter', 'Chats'];
// And on the bar of staff whose role has no Chats, in Chat's place (MerchantTabBar).
const NO_CHATS_TAB_PAGES = ['Orders', 'Inventory'];

function SidebarContent({ collapsed, currentPageName, tenant, user, isSuperAdmin, isRealSuperAdmin, hasPermission, clearAppUser, onNavigate, subscription, onOpenProfile, onToggleCollapse, onClose, onOpenPricing = null, staff = false }) {
  const { t } = useAppText();
  const navigate = useNavigate();
  const location = useLocation();
  const [linkCopied, setLinkCopied] = useState(false);
  const storefrontUrl = tenant?.slug ? `https://sellio.sg/store/${tenant.slug}` : null;
  const copyStorefrontLink = () => {
    if (!storefrontUrl) return;
    navigator.clipboard.writeText(storefrontUrl).then(() => {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    });
  };
  const superAdminItems = [];
  // One Chat for a shop's owner: the menu's Chats is the bottom bar's Chat (Explore's: chats as a
  // buyer and as the shop), with its count, on a phone and a computer alike. A free home shop's
  // since 10 Nov 2026 ("Sidebar menu Chat should be the same as the bottom Chat"), a business's
  // since 20 Dec 2026 ("one single source of truth"). A staff login has no Explore: its Chats, in
  // the menu and the bottom bar, is the shop's Chats page.
  const oneChat = !staff;

  // Check if user is admin
  const isAdmin = user?.role === 'admin';

  // Tenant menu with permission requirements
  const allTenantItems = [
    { label: t('Dashboard'), icon: LayoutDashboard, page: 'Dashboard', permission: null },
    // A home shop's Manage listings is its bottom bar's Listings: /Products sends a home shop
    // there (pages/Products.jsx), so the menu goes there itself and is lit up while it's open
    // (Alvin, 10 Nov 2026), as its Chats is the bottom bar's Chat.
    { label: isShopTenant(tenant) ? t('Manage listings') : itemWords(tenant?.seller_type, t).Products, icon: ShoppingBag, page: 'Products', to: isShopTenant(tenant) ? '/explore/listings' : null, permission: 'products.view' },
    { label: t('Categories'), icon: Grid3X3, page: 'Categories', permission: 'categories.view' },
    { label: t('Orders'), icon: ClipboardList, page: 'Orders', permission: 'orders.view' },
    // Chats: the owner's one Chat, or a staff login's shop Chats page (oneChat).
    { label: t('Chats'), icon: MessageCircle, page: 'Chats', to: oneChat ? '/explore/chats' : null, permission: 'chats.view' },
    { label: t('Ratings'), icon: Star, page: 'Ratings', permission: 'orders.view' },
    { label: t('Inventory'), icon: Package, page: 'Inventory', permission: 'inventory.view' },
    ...(isFnBIndustry(tenant?.industry) ? [{ label: t('Tables & QR'), icon: QrCode, page: 'Tables', permission: 'tables.view' }] : []),
    { label: t('User Management'), icon: Users, page: 'UserManagement', permission: ['staff.view', 'roles.view'] },
    { label: t('Reports'), icon: BarChart3, page: 'Reports', permission: 'reports.view' },
    { label: t('Settings'), icon: Settings, page: 'TenantSettings', permission: 'settings.view' },
    { label: t('Explore'), icon: Compass, page: 'Explore', permission: null },
  ];

  // Filter tenant items based on permissions
  const tenantItems = allTenantItems.filter(item => 
    // Staff logins have no Explore.
    !(staff && item.page === 'Explore') &&
    (item.permission === null || (Array.isArray(item.permission)
      ? item.permission.some(p => hasPermission?.(p))
      : hasPermission?.(item.permission)))
  );

  const navItems = [...superAdminItems, ...tenantItems];
  const chatUnread = useChatUnread(!!tenant?.id && hasPermission?.('chats.view'));
  // The one Chat: the bottom bar's count (buying and selling); a staff login: this shop's chats.
  const chatsWaiting = oneChat
    ? (Number(chatUnread.buying) || 0) + (Number(chatUnread.selling) || 0)
    : Number(chatUnread.by_tenant?.[tenant?.id]) || 0;

  return (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className={cn("flex items-center h-16 px-4 border-b border-slate-100", collapsed && "justify-center", onClose && "h-[56px] shrink-0 justify-between")}>
        <div className="flex items-center gap-2.5 min-w-0">
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? t('Expand menu') : t('Collapse menu')}
              title={collapsed ? t('Expand menu') : t('Collapse menu')}
              className="w-9 h-9 flex-shrink-0 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
          {onToggleCollapse && collapsed ? null : tenant?.logo_url ? (
            <img src={tenant.logo_url} alt={tenant.name} className={collapsed ? 'h-7 w-7 object-contain rounded' : 'h-8 object-contain'} />
          ) : (
            <>
              <img src="/branding/sellio-logo.webp" alt="Sellio" className={collapsed ? 'h-8 w-auto object-contain' : 'h-10 w-auto object-contain'} />
              {!collapsed && tenant?.name && (
                <div>
                  <span className="font-bold text-sm text-slate-900 tracking-tight">{tenant.name}</span>
                </div>
              )}
            </>
          )}
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={t('Close menu')} onClick={onClose}>
            <X className="w-4 h-4" />
          </Button>
        )}
      </div>

      {/* Storefront link + business name/plan badge, merged into one card.
          Every merchant has a storefront from the moment onboarding finishes,
          even before they've touched Design Store, so this is here from day
          one to make it easy to grab and send out for early promotion. */}
      {storefrontUrl && tenant && !collapsed && (
        <div className="mx-3 mt-4 mb-2 p-3 rounded-xl border border-slate-100" style={{ background: 'var(--color-primary-gradient)', opacity: 0.97 }}>
          <div className="flex items-center gap-1.5 mb-1.5">
            <Store className="w-3.5 h-3.5 text-white flex-shrink-0" />
            <p className="text-xs font-semibold text-white truncate flex-1">{tenant.name}</p>
            {(() => {
              const trialEnd = subscription?.current_period_end;
              const hoursLeft = trialEnd ? Math.max(0, Math.floor((new Date(trialEnd) - new Date()) / (1000 * 60 * 60))) : null;
              const daysLeft = hoursLeft !== null ? Math.floor(hoursLeft / 24) : null;
              if (subscription?.status === 'trial' && hoursLeft !== null) {
                return (
                  <span
                    className="flex-shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1"
                    style={{
                      background: hoursLeft <= 24
                        ? 'linear-gradient(90deg, #ef4444, #dc2626)'
                        : 'rgba(255,255,255,0.25)',
                      color: '#fff',
                    }}
                  >
                    <Clock className="w-2.5 h-2.5" />
                    {hoursLeft <= 24 ? t('{hoursLeft}h left', { hoursLeft }) : t('{daysLeft}d left', { daysLeft })}
                  </span>
                );
              }
              return (
                <span className="flex-shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/25 text-white capitalize">
                  {subscription?.tier || tenant.plan || t('Free')}
                </span>
              );
            })()}
          </div>
          <OutletSwitch tenant={tenant} onSeePlans={onOpenPricing} />
          <div className="flex items-center gap-1.5">
            <p className="flex-1 text-[11px] text-white/85 truncate">{storefrontUrl.replace('https://', '')}</p>
            <button
              onClick={copyStorefrontLink}
              className="flex-shrink-0 w-6 h-6 rounded-md bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors"
              title={t('Copy link')}
            >
              {linkCopied ? <Check className="w-3 h-3 text-white" /> : <Copy className="w-3 h-3 text-white" />}
            </button>
          </div>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item, idx) => {
          if (item.type === 'divider') {
            return <div key={idx} className="h-px bg-slate-100 my-3" />;
          }
          const Icon = item.icon;
          const to = item.to || createPageUrl(item.page);
          // On Explore's pages (a home shop's menu there): Explore is lit only on its home page.
          const isActive = item.to ? location.pathname.startsWith(item.to)
            : item.page === 'Explore' ? location.pathname === '/explore'
            : currentPageName === item.page;
          return (
            <Link
              key={item.page}
              to={to}
              onClick={onNavigate ? (event) => {
                // From the phone menu: the new page takes over the menu's Back step, so
                // Back from it returns to the page the menu was opened on.
                if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                // The page already open: just close the menu (opening it again would add
                // a second copy of the page, and the next Back would seem to do nothing).
                if (to !== window.location.pathname + window.location.search) navigate(to, { replace: handOverBackStep() });
                onNavigate();
              } : undefined}
              className={cn(
                "relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200",
                isActive
                  ? "text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-900 hover:bg-[rgb(var(--color-primary-100))]",
                collapsed && "justify-center px-2"
              )}
              style={isActive ? { background: 'var(--color-primary-gradient, rgb(var(--color-primary)))' } : {}}
              aria-current={isActive ? 'page' : undefined}
              title={collapsed ? item.label : undefined}
            >
              <Icon className="w-4.5 h-4.5 flex-shrink-0" style={{ width: 18, height: 18 }} />
              {!collapsed && <span>{item.label}</span>}
              {item.page === 'Chats' && chatsWaiting > 0 && (collapsed ? (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" aria-label={t('{chatsWaiting} waiting', { chatsWaiting })} />
              ) : (
                <span className={cn("ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-5 text-center", isActive ? "bg-white/90 text-slate-900" : "bg-rose-500 text-white")}>
                  {chatsWaiting > 99 ? '99+' : chatsWaiting}
                </span>
              ))}
            </Link>
          );
        })}
      </nav>

      {/* User Footer */}
      <div className={cn("p-3 border-t border-slate-100", collapsed && "flex justify-center")}>
        {!collapsed ? (
          <div className="flex items-center gap-3 p-2">
            <button
              className="flex items-center gap-3 flex-1 min-w-0 text-left hover:bg-slate-50 rounded-lg p-1 -m-1 transition-colors"
              onClick={onOpenProfile}
            >
              <ProfileAvatar
                email={user?.email}
                initial={user?.full_name?.charAt(0) || user?.email?.charAt(0)?.toUpperCase() || 'U'}
                size={32}
                fallbackClassName="bg-slate-100 text-slate-600 text-xs font-medium"
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-900 truncate">{user?.full_name || t('User')}</p>
                <p className="text-xs text-slate-400 truncate">{user?.email}</p>
              </div>
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 text-slate-400 hover:text-slate-600 flex-shrink-0"
              onClick={async () => {
                const supabase = await getSupabase();
                await supabase.auth.signOut({ scope: 'local' }); // this device only
                clearAppUser();
                window.location.replace(createPageUrl('Auth'));
              }}
            >
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 text-slate-400 hover:text-slate-600"
            onClick={async () => {
              const supabase = await getSupabase();
              await supabase.auth.signOut({ scope: 'local' }); // this device only
              clearAppUser();
              window.location.replace(createPageUrl('Auth'));
            }}
          >
            <LogOut className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

function AppLayout({ children, currentPageName }) {
  const { t, language: shownLanguage } = useAppText();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [subscription, setSubscription] = useState(null);
  const [showPricingModal, setShowPricingModal] = useState(false);
  const [showTrialModal, setShowTrialModal] = useState(false);
  const [canDismissTrialModal, setCanDismissTrialModal] = useState(true);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showInstallPrompt, setShowInstallPrompt] = useState(false);

  const { appUser: customUser, clearAppUser } = useAppUser();
  const { user, tenant, tenantUser, isSuperAdmin, isLoading, hasPermission, isOwner, noStore, canUseFeature } = useTenant();
  const staffAccount = isStaffAccount(customUser, tenantUser);
  const queryClient = useQueryClient();
  // Keep a signed-in staff member's permissions current: re-read their role and
  // membership every minute and whenever they return to the app, so an owner's
  // role change applies without the staff member signing out.
  // At most once every 30 seconds, and never restarting a read already on its way:
  // a burst of focus events once re-sent these two requests hundreds of times a
  // second and kept the workspace on its loading screen.
  useEffect(() => {
    let last = Date.now();
    const refresh = (force = false) => {
      if (!force && Date.now() - last < 30 * 1000) return;
      last = Date.now();
      queryClient.invalidateQueries({ queryKey: ['userRole'] }, { cancelRefetch: false });
      queryClient.invalidateQueries({ queryKey: ['tenantUser'] }, { cancelRefetch: false });
    };
    const onFocus = () => refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    const id = setInterval(() => refresh(true), 60 * 1000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [queryClient]);
  // This phone, for rating checks (lib/deviceKey): noted for whoever is signed in, so a
  // shop can't be rated from the phones its owner and staff use.
  useEffect(() => {
    if (user?.email) rememberThisPhone(user.email);
  }, [user?.email]);
  // Sellio's Android app: remove this person's saved files whose link has expired
  // (lib/appFiles), each time the app opens a shop.
  useEffect(() => {
    if (tenant?.id && inAppFiles()) clearExpiredFiles(tenant.id);
  }, [tenant?.id]);
  // Derived straight from the persisted tour progress rather than an ephemeral
  // signal — so it's correct on a fresh page load too, not just while the
  // Dashboard tour happens to be open. Once Dashboard is done, every remaining
  // not-yet-visited stage pulses together (not one at a time waiting on its
  // neighbor) — each one just drops out of the set as its own stage completes,
  // so Products/Orders/Settings all light up at once after Dashboard, then
  // narrows down to just Orders+Settings once Products is done, then just
  // Settings once Orders is done too.
  const tourProgress = user?.tour_progress || {};
  const tourActive = isOwner && !user?.has_seen_tour && !!tourProgress.dashboard;
  const navPulse = {
    products: tourActive && !tourProgress.products,
    orders: tourActive && !tourProgress.orders,
    settings: tourActive && !tourProgress.settings,
  };

  // A free shop (no counter): Home · Listings · Sell · Chat · Me — the same bar and the
  // same four pages as Explore, so there is one of each. The Dashboard opens from
  // "My shop" (Explore's header and Me); Orders from the top of Listings; Settings from Me.
  // A business: Home · Products · Counter · Chat · Me (MerchantTabBar), also on Explore, with
  // Orders on the tab at the right edge (OrdersTab). Home is the house icon on both.
  // Either way the Dashboard keeps the menu button in the header, as the shop's home page.
  const freeShopNav = isShopTenant(tenant) && !hasPermission('orders.create');
  const shopTabPages = freeShopNav ? ['Dashboard', 'Listings', 'Chats', 'Me'] : ['Dashboard', ...BUSINESS_TAB_PAGES];

  const dismissTrialModal = () => { sessionStorage.setItem('trial_modal_dismissed', 'true'); setShowTrialModal(false); };
  // The same count as Explore's Chat tab: chats about things you buy and you sell.
  const shopChats = useChatUnread(freeShopNav);
  const { openSell } = useSell();
  const shopChatsWaiting = (Number(shopChats.buying) || 0) + (Number(shopChats.selling) || 0);

  // "Install Sellio" (the banner at the top, InstallBanner), offered once per browser session
  // (offerInstall): on the sign-in page, when someone opens Sellio signed in (Explore, or a
  // shop's workspace), and in a business's setup (Step1Combined). Never in Sellio's Android
  // app, another app's built-in browser or the installed app; not on a sign-in link (an
  // invite, a password reset, finishing Google sign-in); and not while the person is
  // typing: then it's offered after they sign in. When the browser says Sellio is installed
  // already, the banner offers "Open in app" instead.
  const [installKind, setInstallKind] = useState('install');
  useEffect(() => {
    const show = (event) => {
      setInstallKind(event?.detail?.open ? 'open' : 'install');
      setShowInstallPrompt(true);
    };
    window.addEventListener(OFFER_INSTALL_EVENT, show);
    return () => window.removeEventListener(OFFER_INSTALL_EVENT, show);
  }, []);
  const location = useLocation();
  // A home shop that moved to a business plan: its owner goes through the rest of a business's
  // setup (pages/BusinessSetup.jsx) once on each phone or computer, opened from Explore or the
  // Dashboard; after that the Dashboard's card leads there until it's done. Never from another
  // page (an order's notification still opens the order).
  const navigateTo = useNavigate();
  useEffect(() => {
    if (!isOwner || staffAccount || !needsBusinessSetup(tenant)) return;
    if (currentPageName !== 'Explore' && currentPageName !== 'Dashboard') return;
    if (claimBusinessSetupOpen(tenant.id)) navigateTo(createPageUrl('BusinessSetup'));
  }, [isOwner, staffAccount, tenant, currentPageName, navigateTo]);
  // A signed-in account without a shop that hasn't picked Explore and buy is asked what it'd like
  // to do on each visit (the account page's three choices, lib/startChoice.js): Explore's home
  // opened without that (Sellio opened again, the website's start page) goes there first. A link
  // into Explore (a listing, a chat, an order, a search) opens as it is.
  // Picked on any phone or computer: the account's own row (app_users.explore_chosen_at) comes
  // with noStore, so there's nothing extra to wait for.
  const accountEmail = customUser?.email || user?.email || null;
  const exploreOnAccount = !!user?.explore_chosen_at;
  useEffect(() => {
    if (!noStore || staffAccount || !accountEmail) return;
    // Kept on this phone or computer too; one picked here before the account kept it goes onto the account.
    if (exploreOnAccount) rememberExplore(accountEmail);
    else if (pickedHere(accountEmail)) getSupabase().then((supabase) => saveExploreChoice(supabase, accountEmail)).catch(() => {});
  }, [noStore, staffAccount, accountEmail, exploreOnAccount]);
  // The language this person sees Sellio in goes on their account (app_users.language), for the
  // emails Sellio sends them (lib/accountLanguage.js); again whenever they switch.
  useEffect(() => {
    if (!user?.email || staffAccount) return;
    saveAccountLanguage(user.email, shownLanguage, user.language);
  }, [user?.email, user?.language, staffAccount, shownLanguage]);
  useEffect(() => {
    if (currentPageName !== 'Explore' || location.pathname !== '/explore' || location.search) return;
    if (!noStore || staffAccount || exploreOnAccount || choseExplore(accountEmail)) return;
    navigateTo('/Account', { replace: true });
  }, [currentPageName, location.pathname, location.search, noStore, staffAccount, exploreOnAccount, accountEmail, navigateTo]);
  const plainSignIn = currentPageName === 'Auth' && !customUser && !location.search && !location.hash;
  const installHere = plainSignIn ||
    (!!customUser && currentPageName !== 'Auth' && (currentPageName === 'Explore' || !publicPages.includes(currentPageName)));
  useEffect(() => {
    if (!installHere || installPromptSeen()) return undefined;
    const timer = setTimeout(() => {
      if (document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]')) return;
      // Checked when it's due (offerInstall): Sellio's Android app can connect a moment
      // after the page starts.
      offerInstall();
    }, plainSignIn ? 1200 : 600);
    return () => clearTimeout(timer);
  }, [installHere, plainSignIn, currentPageName]);

  // A shop's people who can see orders are offered alerts for new orders on their phone (the
  // Android app) or in their browser (PushPrompt asks, once Sellio has settled on the page).
  const offersOrderAlerts = !!user && !!tenant?.id && hasPermission('orders.view');
  useEffect(() => {
    if (!offersOrderAlerts) return undefined;
    const timer = setTimeout(() => offerPushAlerts('shop'), 1500);
    return () => clearTimeout(timer);
  }, [offersOrderAlerts]);

  const tenantId = tenant?.id;
  const refreshSubscriptionRef = useRef(null);
  const lastPlan = useRef(null); // the plan last read, to notice it change
  useAppRefreshHandler(() => refreshSubscriptionRef.current?.(true));

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    lastPlan.current = null; // another shop: nothing to compare yet

    const refreshSubscription = async (throwOnError = false) => {
      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase
          .from('subscriptions')
          .select('*')
          .eq('tenant_id', tenantId)
          .order('created_date', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (cancelled) return;
        setSubscription(data);
        // The plan changed (a home shop's first plan makes it a business shop; when that plan
        // ends it's a home shop again): read the shop again too.
        const plan = data ? `${data.stripe_subscription_id}|${data.status}|${data.tier}` : '';
        if (lastPlan.current !== null && lastPlan.current !== plan) {
          queryClient.invalidateQueries({ queryKey: ['currentTenant', tenantId] }, { cancelRefetch: false });
          queryClient.invalidateQueries({ queryKey: ['tenantDirect', tenantId] }, { cancelRefetch: false });
          queryClient.invalidateQueries({ queryKey: ['entitlements', tenantId] }, { cancelRefetch: false });
        }
        lastPlan.current = plan;
      } catch (error) {
        if (throwOnError) throw error;
        console.warn('Subscription refresh failed:', error.message);
      }
    };

    refreshSubscriptionRef.current = refreshSubscription;
    refreshSubscription();
    const timer = window.setInterval(refreshSubscription, 30 * 1000);
    // Back in front (the app, or the browser tab): the plan is read again at once, so a plan
    // bought or renewed on the website shows straight away (at most every 10 seconds).
    let lastFront = Date.now();
    const onFront = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastFront < 10 * 1000) return;
      lastFront = Date.now();
      refreshSubscription();
      queryClient.invalidateQueries({ queryKey: ['tenantSubscription', tenantId] }, { cancelRefetch: false });
      queryClient.invalidateQueries({ queryKey: ['subscription', tenantId] }, { cancelRefetch: false });
      queryClient.invalidateQueries({ queryKey: ['entitlements', tenantId] }, { cancelRefetch: false });
      queryClient.invalidateQueries({ queryKey: ['currentTenant', tenantId] }, { cancelRefetch: false });
      queryClient.invalidateQueries({ queryKey: ['tenantDirect', tenantId] }, { cancelRefetch: false });
    };
    document.addEventListener('visibilitychange', onFront);
    return () => {
      cancelled = true;
      refreshSubscriptionRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onFront);
    };
  }, [tenantId, queryClient]);

  useEffect(() => {
    if (!tenantId || !isOwner) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('billing') !== 'return') return;

    reconcileBilling(tenantId)
      .then((result) => {
        if (result?.subscription) setSubscription(result.subscription);
        toast.success(t('Billing status refreshed'));
      })
      .catch((error) => showError(error, t('Couldn’t check your billing'), { t }))

      .finally(() => {
        params.delete('billing');
        const query = params.toString();
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`); // keeps the app's page count
      });
  }, [tenantId, isOwner]);

  // "Your trial ends soon": only when no plan starts as the trial ends, as its plan was cancelled
  // (lib/trialReminder). Never for a plan that starts by itself, and never because Stripe
  // couldn't be asked.
  useTrialReminder({
    tenantId,
    isOwner,
    subscription,
    show: (closable) => { setCanDismissTrialModal(closable); setShowTrialModal(true); },
    hide: () => setShowTrialModal(false),
  });

  const gracePeriodEndsAt = subscription?.grace_period_ends_at
    ? new Date(subscription.grace_period_ends_at)
    : null;
  const hasActiveGrace = subscription?.status === 'past_due' &&
    gracePeriodEndsAt && gracePeriodEndsAt > new Date();
  // A free home shop is never locked by a plan: one that went back to the free plan keeps its
  // ended subscription's record (Alvin, 9 Nov 2026).
  const isLocked = tenant?.seller_type !== 'individual' && subscription && (
    subscription.status === 'cancelled' ||
    subscription.status === 'suspended' ||
    (subscription.status === 'past_due' && !hasActiveGrace) ||
    (subscription.status === 'trial' && new Date(subscription.current_period_end) < new Date())
  );

  // Persist scroll position per bottom-tab page
  const scrollPositions = useRef({});
  const handleTabNavigate = useCallback((page, isActive) => {
    if (isActive) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    // Save current scroll position for the current page
    scrollPositions.current[currentPageName] = window.scrollY;
  }, [currentPageName]);

  // Restore scroll position when page changes (bottom-tab pages only)
  useEffect(() => {
    const tabPages = shopTabPages;
    if (tabPages.includes(currentPageName)) {
      const saved = scrollPositions.current[currentPageName] ?? 0;
      // Use rAF to wait for render before restoring
      requestAnimationFrame(() => window.scrollTo({ top: saved, behavior: 'instant' }));
    }
  }, [currentPageName, freeShopNav]); // eslint-disable-line react-hooks/exhaustive-deps
  
  // Check if this is a REAL SuperAdmin OR dev role is set to superadmin
  const devRoleOverride = localStorage.getItem('dev_role_override');
  const isRealSuperAdmin = (!devRoleOverride && user?.role === 'admin') || devRoleOverride === 'superadmin';

  const displayUser = customUser || user;

  // The phone's own bottom area (the gesture bar): browsers, Sellio added to a home screen and
  // the iPhone app pad for it; in the Android app the inset is 0.
  const bottomSafeAreaInset = 'env(safe-area-inset-bottom, 0px)';

  // Setting up a store fills the screen, with no menu or bottom bar: a business's
  // onboarding, and a home seller's shop setup (the same look).
  const setupScreen = currentPageName === 'Onboarding' || currentPageName === 'ShopSetup' || currentPageName === 'BusinessSetup';

  // Phone / browser Back closes the phone menu first, and the trial reminder when it can
  // be dismissed — only while the workspace that shows them is on screen. On Explore or a
  // loading or locked screen they aren't shown, and Back "closing" an unseen window would
  // look like Back doing nothing.
  const workspaceShown = !(currentPageName === 'Explore' && staffAccount) &&
    !publicPages.includes(currentPageName) && !isLoading &&
    !(noStore && currentPageName !== 'Onboarding') && !isLocked;
  // A shop's owner on Explore's pages: the shop's side menu there too, from the menu button on
  // Listings and Chat, with the profile and plan windows its footer opens. A free home shop's
  // (Alvin, 10 Nov 2026) and a business's (12 Dec 2026: its Chat, Explore's since 30 Nov, has the
  // menu button as a home seller's does). Staff logins have no Explore.
  const exploreShopMenu = currentPageName === 'Explore' && isOwner && !!displayUser && !!tenantId && !staffAccount;
  const openShopMenu = useCallback(() => setMobileOpen(true), []);
  useBackToClose(mobileOpen && (workspaceShown || exploreShopMenu), () => setMobileOpen(false));
  // In the last 12 hours the reminder stays up until a plan is chosen (Choose a Plan). Sellio's
  // apps have no Choose a Plan (sellsPlans), so there it can always be closed: it would
  // otherwise block the shop until the trial ran out.
  const trialReminderClosable = canDismissTrialModal || !sellsPlans();
  useBackToClose(showTrialModal && trialReminderClosable && workspaceShown, dismissTrialModal);

  // Staff logins have no Explore (its pages, listings, chats and Me): their shop instead. Only an
  // open chat is theirs too: on a phone, a chat in the shop's Chats opens full screen there.
  const openChat = /^\/explore\/chats\/(?!(?:archived|new)\/?$)[^/]+\/?$/i.test(location.pathname);
  if (currentPageName === 'Explore' && staffAccount && !openChat) {
    return <Navigate to={createPageUrl('Dashboard')} replace />;
  }

  // The phone menu (and, on Explore's pages, the menu at any width: they have no side bar).
  const menuDrawer = (onExplore) => (
    <div
      data-testid="shop-menu"
      className={cn('fixed left-0 right-0 bottom-0', onExplore ? 'z-50' : 'lg:hidden z-40')}
      style={{ top: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
      <aside className="absolute left-0 top-0 h-full w-[280px] bg-white shadow-xl">
        <SidebarContent collapsed={false} currentPageName={currentPageName} tenant={tenant} user={displayUser} isSuperAdmin={isSuperAdmin} isRealSuperAdmin={isRealSuperAdmin} hasPermission={hasPermission} clearAppUser={clearAppUser} onNavigate={() => setMobileOpen(false)} onClose={() => setMobileOpen(false)} subscription={subscription} onOpenProfile={() => { setMobileOpen(false); setShowProfileModal(true); }} onOpenPricing={isOwner && sellsPlans() ? () => { setMobileOpen(false); setShowPricingModal(true); } : null} staff={staffAccount} />
      </aside>
    </div>
  );

  if (publicPages.includes(currentPageName)) {
    return (
      <ShopMenuContext.Provider value={exploreShopMenu ? openShopMenu : null}>
        {children}
        {exploreShopMenu && mobileOpen && menuDrawer(true)}
        {exploreShopMenu && (
          <>
            <AccountProfileModal
              open={showProfileModal}
              onClose={() => setShowProfileModal(false)}
              user={displayUser}
              subscription={subscription}
              onOpenPricing={() => setShowPricingModal(true)}
              clearAppUser={clearAppUser}
            />
            <PricingModal open={showPricingModal} onOpenChange={setShowPricingModal} tenantId={tenantId} currentTier={subscription?.tier ?? null} />
          </>
        )}
        <InstallBanner open={showInstallPrompt} kind={installKind} onClose={() => setShowInstallPrompt(false)} />
      </ShopMenuContext.Provider>
    );
  }

  if (isLoading) {
    return <AppLoader />;
  }

  // Signed in without an active store (a new account, or a staff login whose
  // access ended): the account page shows what they can do next.
  if (noStore && currentPageName !== 'Onboarding') {
    return <Navigate to="/Account" replace />;
  }

  // A page the store's plan doesn't include (opened by link or address bar).
  const planPageFeature = PAGE_FEATURES[currentPageName];
  const pageOutsidePlan = !!planPageFeature && !canUseFeature(planPageFeature);

  if (isLocked) {
    if (['past_due', 'suspended'].includes(subscription?.status)) {
      return <BillingRecoveryWall subscription={subscription} tenantId={tenantId} isOwner={isOwner} />;
    }
    // Only the owner can renew; staff get a plain "ask your owner" notice.
    return isOwner
      ? <UpgradeWall currentTier={null} />
      : <SubscriptionEndedNotice subscription={subscription} storeName={tenant?.name} />;
  }

  return (
    <div data-sellio-workspace className="min-h-screen bg-slate-50 flex">
      <style>{`
        :root {
          --sidebar-width: ${collapsed ? '72px' : '260px'};
        }
        body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; }
      `}</style>

      {/* Desktop Sidebar */}
      {!setupScreen && (
      <aside
        data-tour="desktop-nav"
        className={cn(
          "hidden lg:flex flex-col fixed left-0 top-0 h-screen bg-white border-r border-slate-100 z-30 transition-all duration-300",
          collapsed ? "w-[72px]" : "w-[260px]"
        )}
      >
        <SidebarContent collapsed={collapsed} currentPageName={currentPageName} tenant={tenant} user={displayUser} isSuperAdmin={isSuperAdmin} isRealSuperAdmin={isRealSuperAdmin} hasPermission={hasPermission} clearAppUser={clearAppUser} onNavigate={() => {}} subscription={subscription} onOpenProfile={() => setShowProfileModal(true)} onToggleCollapse={() => setCollapsed(!collapsed)} onOpenPricing={isOwner && sellsPlans() ? () => setShowPricingModal(true) : null} staff={staffAccount} />
      </aside>
      )}

      {/* Desktop workspace controls share the mobile notification provider. */}
      {!setupScreen && !window.location.pathname.startsWith('/store/') && !window.location.pathname.startsWith('/order/') && (
        <header
          data-app-header
          aria-label={t('Desktop workspace controls')}
          className="hidden lg:flex fixed right-0 top-0 h-16 items-center justify-end border-b border-slate-100 bg-white z-30 transition-[left] duration-300"
          style={{ left: collapsed ? '72px' : '260px' }}
        >
          <div className="flex w-full max-w-[1280px] items-center justify-end gap-3 px-8 mx-auto">
            {hasPermission('orders.create') && (
              <Link
                to={createPageUrl('Counter')}
                data-tour="take-orders-btn"
                aria-label={t('Take Orders')}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition-transform active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--color-primary))]"
                style={{ background: 'var(--color-primary-gradient)' }}
              >
                <PointOfSaleIcon className="h-5 w-5" aria-hidden="true" />
                {t('Take Orders')}
              </Link>
            )}
            <div className={HEADER_ICON_GROUP}>
              {displayUser && tenantId && hasPermission('chats.view') && <ChatHeaderButton tenantId={tenantId} staff={staffAccount} />}
              {displayUser && <NotificationBell />}
            </div>
          </div>
        </header>
      )}

      {/* Mobile Header — hidden on public storefront routes. Explore's 48px row (HeaderRow in
          components/explore/shared.jsx), so the bell sits in the same spot as on Explore and its tabs
          (Alvin, 30 Nov 2026). No chat button beside it: Chat is in every bottom bar now. */}
      {!setupScreen && !window.location.pathname.startsWith('/store/') && !window.location.pathname.startsWith('/order/') && (
      <div data-app-header className="lg:hidden fixed top-0 left-0 right-0 bg-white border-b border-slate-100 z-30 flex items-center px-4 justify-between"
        style={{ height: 'calc(48px + env(safe-area-inset-top, 0px))', paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        {/* No on-screen back arrow: the phone's own Back (button or swipe) goes back. */}
        <div className="flex items-center gap-2">
          {tenant?.logo_url ? (
            <button onClick={() => setMobileOpen(true)} data-tour="avatar-menu-btn" aria-label={t('Open menu')} className="flex items-center gap-2 h-11 active:opacity-70 transition-opacity">
              <Menu className="w-6 h-6 text-slate-700 flex-shrink-0" />
              <img src={tenant.logo_url} alt={tenant.name} className="h-8 w-auto object-contain rounded" />
            </button>
          ) : (
            <button onClick={() => setMobileOpen(true)} data-tour="avatar-menu-btn" aria-label={t('Open menu')} className="flex items-center gap-2 h-11 active:opacity-70 transition-opacity">
              <Menu className="w-6 h-6 text-slate-700 flex-shrink-0" />
              <img src="/branding/sellio-logo.webp" alt="Sellio" className="h-10 w-auto object-contain" />
            </button>
          )}
        </div>
        <div className={HEADER_ICON_GROUP}>
          {displayUser && <NotificationBell />}
        </div>
      </div>
      )}

      {/* Mobile Sidebar Overlay */}
      {mobileOpen && menuDrawer(false)}

      {/* Main Content */}
      <main
        className={cn(
          "flex-1 transition-all duration-300 min-h-screen overflow-x-hidden",
          (setupScreen || window.location.pathname.startsWith('/store/') || window.location.pathname.startsWith('/order/')) ? "pt-0" : "pt-[calc(48px+env(safe-area-inset-top,0px))] lg:pt-16",
          !setupScreen && (collapsed ? "lg:ml-[72px]" : "lg:ml-[260px]")
        )}
        style={{ paddingBottom: !setupScreen ? `calc(${bottomSafeAreaInset} + 72px)` : undefined }}
      >
        {!setupScreen && (
          <BillingStatusBanner
            subscription={subscription}
            tenantId={tenantId}
            isOwner={isOwner}
          />
        )}
        {!setupScreen && <ShopNotice tenantId={tenantId} className="mx-2 mt-3 sm:mx-6 lg:mx-8" />}

        <div className="p-2 sm:p-6 lg:p-8 max-w-[1280px] mx-auto overflow-x-hidden">
          {pageOutsidePlan
            ? (
              <PlanFeatureNotice
                feature={planPageFeature}
                personal={tenant?.seller_type === 'individual'}
                freeTrial={!tenant?.has_used_trial}
                onSeePlans={isOwner && sellsPlans() ? () => setShowPricingModal(true) : null}
              />
            )
            : children}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar — never show on public storefront routes */}
      {!setupScreen && !window.location.pathname.startsWith('/store/') && !window.location.pathname.startsWith('/order/') && (freeShopNav ? (
        <BottomTabBar
          bottomInset={bottomSafeAreaInset}
          sell={{ to: '/explore/listings?new=1', onClick: (event) => { event.preventDefault(); openSell(); }, pulse: navPulse.products }}
          tabs={[
            { page: 'Explore', to: '/explore', label: t('Home'), icon: House },
            { page: 'Listings', to: '/explore/listings', label: t('Listings'), icon: LayoutGrid, pulse: navPulse.products || navPulse.orders },
            { page: 'Chats', to: '/explore/chats', label: t('Chat'), icon: MessageCircle, badge: shopChatsWaiting },
            { page: 'Me', to: '/explore/me', label: t('Me'), icon: CircleUserRound, pulse: navPulse.settings },
          ].map((tab) => ({
            ...tab,
            key: tab.page,
            to: tab.to || createPageUrl(tab.page),
            active: currentPageName === tab.page,
            onClick: () => handleTabNavigate(tab.page, currentPageName === tab.page),
          }))}
        />
      ) : (
        <MerchantTabBar
          active={currentPageName === 'Chats' ? 'chats' : [...BUSINESS_TAB_PAGES, ...NO_CHATS_TAB_PAGES].includes(currentPageName) ? currentPageName : (staffAccount && currentPageName === 'Dashboard' ? 'home' : null)}
          onTab={(key, isActive) => handleTabNavigate(key, isActive)}
          bottomInset={bottomSafeAreaInset}
          staff={staffAccount}
          onStaffMe={() => setMobileOpen(true)}
        />
      ))}

      <AccountProfileModal
        open={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        user={displayUser}
        subscription={subscription}
        onOpenPricing={() => setShowPricingModal(true)}
        clearAppUser={clearAppUser}
      />
      <InstallBanner open={showInstallPrompt} kind={installKind} onClose={() => setShowInstallPrompt(false)} />
      <RoleSwitcher />
      <PricingModal open={showPricingModal} onOpenChange={setShowPricingModal} tenantId={tenantId} currentTier={subscription?.tier ?? null} />
      {showTrialModal && subscription?.status === 'trial' && (
        <TrialReminderModal
          hoursLeft={Math.max(0, Math.floor((new Date(subscription.current_period_end) - new Date()) / (1000 * 60 * 60)))}
          onUpgrade={() => { setShowTrialModal(false); setShowPricingModal(true); }}
          onDismiss={trialReminderClosable ? dismissTrialModal : null}
        />
      )}

    </div>
  );
}

export default function Layout({ children, currentPageName }) {
  return (
    <TenantProvider>
      {(tenantContext) => {
        // Check if dev role override is set to superadmin, or if user is real superadmin
        const devRoleOverride = localStorage.getItem('dev_role_override');
        const isDevSuperAdmin = devRoleOverride === 'superadmin';
        const isRealSuperAdmin = !devRoleOverride && tenantContext.user?.role === 'admin';
        // Theme belongs to the STORE. Owners have role 'admin', so the old
        // "superadmin" scope made every owner save into one shared row that
        // their staff (and other stores) never read. 'superadmin' is only
        // used when there is no store context at all.
        const themeScope = tenantContext.tenantId || ((isRealSuperAdmin || isDevSuperAdmin) ? 'superadmin' : null);

        return (
          <ThemeProvider tenantId={themeScope}>
            <NotificationProvider>
              <SellProvider>
                <KitchenAutoPrint />
                <AppLayout currentPageName={currentPageName}>{children}</AppLayout>
              </SellProvider>
            </NotificationProvider>
          </ThemeProvider>
        );
      }}
    </TenantProvider>
  );
}