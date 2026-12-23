'use client';

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Home, Bus, BusFront, Map, Clock, ParkingCircle, Menu, X, User, UserPlus, LogIn, LogOut, Mail, Ship, TrainFront, Zap, Navigation, Accessibility, Trash2, Toilet, Cross, ShieldCheck, UtensilsCrossed, Calculator, Footprints } from 'lucide-react';
import { useDrawer } from '../providers/DrawerProvider';
import { useAppSelector } from '../../store/hooks';
import { useLogout } from '../../hooks/useAuth';
import LogoIcon from '../icons/LogoIcon';
import AuthModal from './AuthModal';
import { CookiePreferencesButton } from './CookieBanner';
import DrawerSearchForm from './DrawerSearchForm';
import { bottomBarItems } from '../../lib/bottomBarNavigation';
import { bottomDrawerItems, getDrawerLegalLinks } from '../../lib/siteNavigation';
import { getBottomBarLayerStyle } from '../../lib/uiLayers';

const drawerIcons = {
  home: Home,
  map: Map,
  clock: Clock,
  bus: Bus,
  minibus: BusFront,
  navigation: Navigation,
  calculator: Calculator,
  train: TrainFront,
  ship: Ship,
  charging: Zap,
  parking: ParkingCircle,
  accessibility: Accessibility,
  toilets: Toilet,
  pharmacy: Cross,
  restaurants: UtensilsCrossed,
  walking: Footprints,
  mail: Mail,
} as const;

const BottomBar = () => {
  const pathname = usePathname();
  const { isOpen: drawerOpen, open, close } = useDrawer();
  const drawer = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');

  const { user, isAuthenticated } = useAppSelector((state) => state.user);
  const logoutMutation = useLogout();

  // Close drawer on route change
  useEffect(() => { close(); }, [pathname, close]);

  // Keep the dialog mounted so the browser can restore either opener when it closes.
  useLayoutEffect(() => {
    const dialog = drawer.current;
    if (!drawerOpen || !dialog) return;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    closeButton.current?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('popstate', close);
      document.body.style.overflow = overflow;
      dialog.close();
      if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [drawerOpen, close]);

  const isSection = (href: string) => pathname === href || (href !== '/' && pathname?.startsWith(`${href}/`));

  const bottomBarIcons = {
    map: Map,
    bus: Bus,
    minibus: BusFront,
    navigation: Navigation,
    menu: Menu,
  } as const;

  const shortLabel = { map: 'Rehber', bus: 'Otobüs', minibus: 'Minibüs', navigation: 'Yol Tarifi', menu: 'Menü' };
  const drawerContent = drawerOpen ? (
      <nav
        className="flex h-full flex-col [&_:focus-visible]:ring-2 [&_:focus-visible]:ring-inset [&_:focus-visible]:ring-brand-soft-blue"
        aria-label="Ana menü"
      >
        <div className="flex items-center justify-between p-4 border-b border-gray-100">
          <Link href="/" onClick={close} className="flex items-center gap-2">
            <LogoIcon className="h-6 w-6" ariaHidden color="#F26101" />
            <span className="font-medium text-brand-orange tracking-wide">HIZLI ULAŞIM</span>
          </Link>
          <button
            ref={closeButton}
            type="button"
            onClick={close}
            aria-label="Menüyü kapat"
            className="grid size-11 place-items-center text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto py-2 flex flex-col">
          {bottomDrawerItems.map(item => {
            const isActive = isSection(item.href);
            const Icon = drawerIcons[item.icon];
            return (
              <Fragment key={item.href}>
                {item.href === '/' && <DrawerSearchForm />}
                <Link
                  href={item.href}
                  aria-current={isActive ? (pathname === item.href ? 'page' : 'location') : undefined}
                  prefetch={item.href === '/yol-tarifi' ? false : undefined}
                  onClick={close}
                  className={`flex items-center gap-3 px-5 py-3.5 text-sm transition-colors ${
                    isActive
                      ? 'text-brand-orange bg-orange-50 font-semibold border-r-2 border-brand-orange'
                      : 'text-gray-700 hover:bg-gray-50 hover:text-brand-soft-blue'
                  }`}
                >
                  <Icon size={20} strokeWidth={1.5} />
                  <span>{item.label}</span>
                </Link>
              </Fragment>
            );
          })}
          <CookiePreferencesButton className="flex w-full shrink-0 items-center gap-3 px-5 py-3.5 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 hover:text-brand-soft-blue focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-soft-blue">
            <ShieldCheck size={20} strokeWidth={1.5} aria-hidden="true" />
            <span>Çerez Tercihleri</span>
          </CookiePreferencesButton>
          <div className="border-t border-gray-100 mx-5 my-2" />
          <div className="px-5 flex flex-wrap gap-x-4 gap-y-1">
            {getDrawerLegalLinks(isAuthenticated && Boolean(user)).map(item => (
              <Link
                key={item.href}
                href={item.href}
                onClick={close}
                className="text-xs text-gray-400 hover:text-gray-600 transition-colors py-1"
              >
                {item.label}
              </Link>
            ))}
          </div>
          {isAuthenticated && user && (
            <div className="mx-5 mt-4 overflow-hidden rounded-xl border border-gray-100">
              <Link
                href={user.username ? `/u/${user.username}` : '/profil'}
                onClick={close}
                className="flex items-center gap-3 px-4 py-3 text-sm text-gray-700 transition-colors hover:bg-gray-50"
              >
                <User size={17} aria-hidden="true" />
                Profil
              </Link>
              <Link
                href="/hesap-silme"
                onClick={close}
                className="flex items-center gap-3 border-t border-gray-100 px-4 py-3 text-sm text-red-600 transition-colors hover:bg-red-50"
              >
                <Trash2 size={17} aria-hidden="true" />
                Hesap ve Verilerin Silinmesi
              </Link>
            </div>
          )}
          {!isAuthenticated && (
            <div className="flex gap-2 px-5 pt-4">
              <button
                onClick={() => { close(); setAuthTab('register'); setAuthModalOpen(true); }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-brand-orange text-white text-sm font-medium hover:bg-orange-600 transition-colors"
              >
                <UserPlus size={16} />
                Üye Ol
              </button>
              <button
                onClick={() => { close(); setAuthTab('login'); setAuthModalOpen(true); }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg border border-brand-soft-blue text-brand-soft-blue text-sm font-medium hover:bg-brand-light-blue transition-colors"
              >
                <LogIn size={16} />
                Giriş Yap
              </button>
            </div>
          )}
        </div>
        <div className="border-t border-gray-100 p-4 space-y-3">
          {isAuthenticated && user && (
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-700">Merhaba, <span className="font-semibold">{user.name}</span></span>
              <button
                onClick={() => { logoutMutation.mutate(undefined); close(); }}
                disabled={logoutMutation.isPending}
                className="flex items-center gap-1.5 text-sm text-red-500 hover:text-red-700 transition-colors"
              >
                <LogOut size={16} />
                Çıkış Yap
              </button>
            </div>
          )}
        </div>
      </nav>
  ) : null;

  return (
    <>
      <div
        data-site-bottom-bar
        className={`bottom-[max(.5rem,env(safe-area-inset-bottom))] left-0 w-full transition-opacity duration-300 ${drawerOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
        style={getBottomBarLayerStyle()}
      >
        <nav data-tip="tabs" aria-label="Alt gezinme" className="grid grid-cols-5 items-center max-w-md w-[96%] mx-auto py-1 px-1 border border-gray-200 shadow-none bg-white rounded-full [&_:focus-visible]:ring-2 [&_:focus-visible]:ring-inset [&_:focus-visible]:ring-brand-soft-blue">
          {bottomBarItems.map((item) => {
            const Icon = bottomBarIcons[item.icon];

            if (item.kind === 'link') {
              const isActive = isSection(item.href) || (item.icon === 'bus' && isSection('/otobus-duraklari'));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={item.href === '/yol-tarifi' ? false : undefined}
                  aria-label={item.label}
                  aria-current={isActive ? (pathname === item.href ? 'page' : 'location') : undefined}
                  className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium transition-colors ${
                    isActive ? 'font-bold text-brand-dark-blue bg-blue-50' : 'text-gray-600 hover:text-brand-soft-blue hover:bg-brand-light-blue'
                  }`}
                >
                  <Icon strokeWidth={1.7} size={20} aria-hidden="true" />
                  <span>{shortLabel[item.icon]}</span>
                </Link>
              );
            }

            return (
              <button
                key={item.intent}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={drawerOpen}
                aria-controls="site-menu-dialog"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  open();
                }}
                aria-label={item.label}
                className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium transition-colors text-gray-600 hover:text-brand-soft-blue hover:bg-brand-light-blue"
              >
                <Icon strokeWidth={1.7} size={20} aria-hidden="true" />
                <span>{shortLabel[item.icon]}</span>
              </button>
            );
          })}
        </nav>
      </div>
      <dialog
        id="site-menu-dialog"
        ref={drawer}
        aria-label="Ana menü"
        className="fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-72 max-w-full overflow-hidden border-0 bg-white p-0 text-gray-900 backdrop:bg-black/50"
        style={{ boxShadow: '4px 0 25px rgba(0,0,0,0.15)' }}
        onCancel={(event) => { event.preventDefault(); close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      >
        {drawerContent}
      </dialog>
      {authModalOpen && createPortal(
        <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} defaultTab={authTab} />,
        document.body
      )}
    </>
  );
};

export default BottomBar;
