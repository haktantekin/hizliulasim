'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { useAppSelector } from '@/store/hooks';
import type { SavedTransitStop } from '@/lib/transit/saved-transit';
import { openAlert } from './StopAlertButton';
import ForegroundStopAlerts from './ForegroundStopAlerts';

const StopAlertDialog = dynamic(() => import('./StopAlertDialog'), { ssr: false });

export default function StopAlerts() {
  const uid = useAppSelector(s => s.user.isAuthenticated ? s.user.user?.id : undefined);
  const [stop, setStop] = useState<SavedTransitStop | null>(null);
  const close = useCallback(() => setStop(null), []);
  useEffect(() => {
    function open(e: Event) { setStop((e as CustomEvent<SavedTransitStop>).detail); }
    window.addEventListener(openAlert, open);
    return () => window.removeEventListener(openAlert, open);
  }, []);
  return (
    <>
      {stop && <StopAlertDialog stop={stop} uid={uid} close={close} />}
      {uid && <ForegroundStopAlerts key={uid} uid={uid} />}
    </>
  );
}
