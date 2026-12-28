'use client';

import { useState, useSyncExternalStore } from 'react';

const changed = 'hizliulasim:stop-direction';
function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(changed, notify);
  };
}

function directionStorageKey(code: string, userId?: number) {
  return 'hizliulasim.stop-direction.' + (userId ?? 'guest') + '.' + code;
}

// Only carry the current stop across an explicit sign-in from this board or its star.
export function keepGuestDirection(code: string, userId: number) {
  try {
    const direction = window.localStorage.getItem(directionStorageKey(code));
    if (!direction) return;
    window.localStorage.setItem(directionStorageKey(code, userId), direction);
    window.dispatchEvent(new Event(changed));
  } catch {
    // Storage can be disabled. Authentication and saving the stop must still succeed.
  }
}

// This display preference is scoped to one device, account and boarding platform.
export function useStopDirection(code?: string, userId?: number) {
  const key = code ? directionStorageKey(code, userId) : null;
  const [temporary, setTemporary] = useState<{ key: string; value: string }>();
  const value = useSyncExternalStore(subscribe, () => {
    if (!key) return '';
    try { return window.localStorage.getItem(key) ?? ''; }
    catch { return ''; }
  }, () => '');

  function select(direction: string) {
    if (!key) return;
    try {
      if (direction) window.localStorage.setItem(key, direction);
      else window.localStorage.removeItem(key);
      setTemporary(undefined);
      window.dispatchEvent(new Event(changed));
    } catch {
      setTemporary({ key, value: direction });
    }
  }
  return { direction: temporary && temporary.key === key ? temporary.value : value, select };
}
