'use client';

import Link from 'next/link';
import { useAppSelector } from '../../store/hooks';

export default function FooterAccountDeletionLink() {
  const hasAccount = useAppSelector((state) => state.user.isAuthenticated && Boolean(state.user.user));

  if (!hasAccount) return null;

  return (
    <li>
      <Link href="/hesap-silme" className="hover:text-brand-dark-blue">Hesap ve Verilerin Silinmesi</Link>
    </li>
  );
}
