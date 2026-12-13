'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emitTransitActivity } from '@/lib/activityEvent';
import {
  accountSavedTransitQueryKey, parseSavedTransit, parseSavedTransitLocation, parseSavedTransitStop, readSavedTransit,
  type AccountSavedTransitChange, type SavedTransit, type SavedTransitStop, type TransitShortcut,
} from '@/lib/transit/saved-transit';
import type { PlannerLocation } from '@/lib/transit/share-url';
import { store } from '@/store';
import { useAppSelector } from '@/store/hooks';

const storageKey = 'hizliulasim.saved-transit';
const changeEvent = 'hizliulasim:saved-transit-change';
const emptySaved: SavedTransit = { places: {}, stops: [] };
const unavailable = 'Hesap kayıtları alınamadı. Lütfen tekrar deneyin.';

function getSnapshot() {
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function subscribe(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) notify();
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener(changeEvent, notify);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(changeEvent, notify);
  };
}

function updateSavedTransit(update: (saved: SavedTransit) => void): boolean {
  try {
    const storage = window.localStorage;
    const saved = parseSavedTransit(storage.getItem(storageKey));
    update(saved);
    storage.setItem(storageKey, JSON.stringify(saved));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(changeEvent));
  return true;
}

function getAccountId() {
  const { isAuthenticated, isLoading, user } = store.getState().user;
  return isAuthenticated && !isLoading ? user?.id : undefined;
}

async function requestAccountSavedTransit(userId: number, change?: AccountSavedTransitChange, signal?: AbortSignal) {
  if (getAccountId() !== userId) throw new Error('Oturum değişti. Lütfen sayfayı yenileyin.');
  const response = await fetch('/api/auth/saved-transit', {
    cache: 'no-store',
    signal,
    ...(change && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, ...change }),
    }),
  }).catch(() => { throw new Error(unavailable); });
  if (response.status === 401) throw new Error('Oturumunuz sona erdi. Lütfen yeniden giriş yapın.');
  if (!response.ok) throw new Error(unavailable);
  const data: { userId?: number } | null = await response.json().catch(() => { throw new Error(unavailable); });
  if (data?.userId !== userId || getAccountId() !== userId) {
    throw new Error('Oturum değişti. Lütfen sayfayı yenileyin.');
  }
  return readSavedTransit(data);
}

export function useSavedTransit(enabled = true) {
  const auth = useAppSelector((state) => state.user);
  const isAccount = auth.isAuthenticated;
  const userId = isAccount ? auth.user?.id : undefined;
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => undefined);
  const local = useMemo(() => parseSavedTransit(raw ?? null), [raw]);
  const queryClient = useQueryClient();
  const queryKey = [...accountSavedTransitQueryKey, userId] as const;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => {
      if (!userId) throw new Error('Hesap kayıtlarını görmek için giriş yapın.');
      return requestAccountSavedTransit(userId, undefined, signal);
    },
    enabled: enabled && !auth.isLoading && Boolean(userId),
    staleTime: 0,
    gcTime: 0,
    networkMode: 'always',
    retry: false,
  });
  const { mutateAsync } = useMutation({
    mutationKey: queryKey,
    scope: { id: `account-saved-transit:${userId}` },
    gcTime: 0,
    networkMode: 'always',
    mutationFn: async (change: AccountSavedTransitChange) => {
      if (!userId) return false;
      const records = await requestAccountSavedTransit(userId, change);
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (getAccountId() !== userId) return false;
      if (queryClient.getQueryState(queryKey)) queryClient.setQueryData(queryKey, records);
      return true;
    },
  });
  const isSaving = useIsMutating({ mutationKey: queryKey, exact: true }) > 0;
  const ready = enabled && !auth.isLoading && (isAccount ? query.isSuccess : raw !== undefined);
  const saved = ready ? (isAccount ? query.data ?? emptySaved : local) : emptySaved;

  async function save(change: AccountSavedTransitChange) {
    if (!ready) return false;
    if (isAccount) {
      try {
        return await mutateAsync(change);
      } catch {
        return false;
      }
    }
    const currentAuth = store.getState().user;
    if (currentAuth.isAuthenticated || currentAuth.isLoading) return false;
    return updateSavedTransit((records) => {
      switch (change.action) {
        case 'set-place':
          if (change.location) records.places[change.shortcut] = change.location;
          else delete records.places[change.shortcut];
          break;
        case 'save-stop':
          if (!records.stops.some(({ id }) => id === change.stop.id)) records.stops.push(change.stop);
          break;
        case 'remove-stop':
          records.stops = records.stops.filter(({ id }) => id !== change.id);
          break;
      }
    });
  }

  return {
    saved,
    ready,
    authLoading: auth.isLoading,
    isAccount,
    isSaving,
    error: query.isError ? query.error.message : null,
    retry: () => { if (userId) void query.refetch(); },
    async setPlace(shortcut: TransitShortcut, location: PlannerLocation | null) {
      const valid = parseSavedTransitLocation(location);
      if (location && !valid) return false;
      return save({ action: 'set-place', shortcut, location: valid });
    },
    async toggleStop(stop: SavedTransitStop) {
      const valid = parseSavedTransitStop(stop);
      if (!valid) return false;
      const current = isAccount ? saved : parseSavedTransit(getSnapshot());
      if (current.stops.some(({ id }) => id === valid.id)) return save({ action: 'remove-stop', id: valid.id });
      const added = await save({ action: 'save-stop', stop: valid });
      if (added) emitTransitActivity('favorite');
      return added;
    },
    removeStop: (id: string) => save({ action: 'remove-stop', id }),
  };
}
