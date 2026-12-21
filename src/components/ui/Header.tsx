'use client';

import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Menu, LogIn, User, LogOut, Trash2 } from 'lucide-react';
import { useDrawer } from '../providers/DrawerProvider';
import { useAppSelector } from '../../store/hooks';
import { useLogout } from '../../hooks/useAuth';
import Link from 'next/link';
import Image from 'next/image';
import AuthModal from './AuthModal';
import HomeLogoLink from './HomeLogoLink';
import ScreenTips from './ScreenTips';

// Reset transient account UI when Next.js changes pages. The drawer has its own route handler.
export default function Header() {
  const pathname = usePathname();
  return <HeaderControls key={pathname} home={pathname === '/'} />;
}

function HeaderControls({ home }: { home: boolean }) {
  const { isOpen, toggle } = useDrawer();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const { user, isAuthenticated } = useAppSelector((state) => state.user);
  const logoutMutation = useLogout();

  // Close user menu on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const handleLogout = () => {
    logoutMutation.mutate(undefined);
    setUserMenuOpen(false);
  };

  return (
    <>
      <header className="top-0 left-0 z-50 w-full">
        <div className="container mx-auto grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-4 pt-4">
          <div className="flex items-center gap-3">
            <button
              onClick={toggle}
              aria-label="Menüyü aç" aria-expanded={isOpen} aria-haspopup="dialog" aria-controls="site-menu-dialog"
              className="grid size-11 place-items-center text-gray-600 hover:text-brand-orange transition-colors"
            >
              <Menu size={24} />
            </button>
          </div>

          <HomeLogoLink />

          {/* Auth UI */}
          <div className="flex items-center justify-self-end">
            {home && <ScreenTips screen="home" />}
            {isAuthenticated && user ? (
              <div className="relative" ref={userMenuRef}>
                <button
                  onClick={() => setUserMenuOpen(!userMenuOpen)}
                  aria-label="Hesabım" aria-expanded={userMenuOpen}
                  className="flex size-11 items-center justify-center gap-1.5 p-0.5 rounded-full hover:ring-2 hover:ring-brand-orange/30 transition-all"
                >
                  {user.avatar_url ? (
                    <Image width={32} height={32} unoptimized
                      src={user.avatar_url}
                      alt={user.name}
                      className="w-8 h-8 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-brand-orange text-white flex items-center justify-center text-xs font-semibold">
                      {user.name?.charAt(0)?.toUpperCase() || 'U'}
                    </div>
                  )}
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-lg border border-gray-100 py-1 z-[100]">
                    <Link
                      href={user.username ? `/u/${user.username}` : '/profil'}
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                    >
                      <User size={16} />
                      <span>Profil</span>
                    </Link>
                    <Link
                      href="/hesap-silme"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 size={16} />
                      <span>Hesap ve Verilerin Silinmesi</span>
                    </Link>
                    <button
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <LogOut size={16} />
                      <span>Çıkış Yap</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                aria-label="Üye Girişi" className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-brand-orange hover:bg-orange-50 transition-colors"
              >
                <LogIn size={18} />
                <span className="hidden sm:inline">Üye Girişi</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Auth Modal */}
      {authModalOpen && createPortal(
        <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />,
        document.body
      )}
    </>
  );
}
