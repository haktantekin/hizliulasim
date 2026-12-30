'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import AuthModal from '@/components/ui/AuthModal';
import { useAppSelector } from '@/store/hooks';

const Pilot = dynamic(() => import('./Pilot'), {
  ssr: false,
  loading: () => <p role="status">Ortaköy haritası hazırlanıyor…</p>,
});
export default function OrtakoyPage() {
  const { isLoading, isAuthenticated } = useAppSelector((state) => state.user);
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  return (
    <>
      <Pilot
        city={process.env.NEXT_PUBLIC_ISTANBUL_PILOT === '1'}
        enabled={!isLoading && isAuthenticated}
        loadingSession={isLoading}
        onLogin={() => setOpen(true)}
        retry={retry}
      />
      <AuthModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onSignedIn={() => {
          setOpen(false);
          setRetry((v) => v + 1);
        }}
      />
    </>
  );
}
