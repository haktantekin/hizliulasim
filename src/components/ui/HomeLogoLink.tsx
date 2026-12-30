'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import LogoIcon from '../icons/LogoIcon';

export default function HomeLogoLink({ className = '' }: { className?: string }) {
  const pathname = usePathname();
  return (
    <Link
      href="/"
      prefetch={pathname?.startsWith('/otobus-hatlari/') || pathname === '/yol-tarifi' ? false : undefined}
      aria-label="Ana Sayfa"
      className={`grid size-11 place-items-center rounded-xl text-brand-orange hover:bg-orange-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange ${className}`}
    >
      <LogoIcon className="size-6" />
    </Link>
  );
}
