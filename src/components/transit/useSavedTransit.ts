'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emitTransitActivity } from '@/lib/activityEvent';
import {
  accountSavedTransitQueryKey, parseSavedTransit, parseSavedTransitLocation, parseSavedTransitStop, readSavedTransit,
  type AccountSavedTransitChange, type SavedTransit, type SavedTransitStop, type TransitShortcut,
} from '@/lib/transit/saved-transit';
import type { PlannerLocation } from '@/lib/transit/share-url';
import { loadLocal, writeLocal } from '@/lib/transit/stop-alert-device';
import { splitBusFavorites } from '@/lib/transit/favorite-bus';
import { ruleFavoriteId } from '@/lib/transit/stop-alerts';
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
  async function commitAccountChange(accountId: number, change: AccountSavedTransitChange) {
    const records = await requestAccountSavedTransit(accountId, change);
    const key = [...accountSavedTransitQueryKey, accountId];
    await queryClient.cancelQueries({ queryKey: key, exact: true });
    if (getAccountId() !== accountId) return false;
    if (change.action === 'remove-stop') {
      try {
        const rows = loadLocal(accountId);
        if (rows.length) writeLocal(accountId, rows.filter(row => ruleFavoriteId(row.rule) !== change.id));
      } catch { /* Private storage may be disabled. */ }
    }
    if (queryClient.getQueryState(key)) queryClient.setQueryData(key, records);
    return change.action !== 'save-stop' || records.stops.some(({ id }) => id === change.stop.id);
  }

  const { mutateAsync } = useMutation({
    mutationKey: queryKey,
    scope: { id: `account-saved-transit:${userId}` },
    gcTime: 0,
    networkMode: 'always',
    mutationFn: async (change: AccountSavedTransitChange) => userId ? commitAccountChange(userId, change) : false,
  });
  const isSaving = useIsMutating({ mutationKey: queryKey, exact: true }) > 0;
  const ready = enabled && !auth.isLoading && (isAccount ? query.isSuccess : raw !== undefined);
  const records = ready ? (isAccount ? query.data ?? emptySaved : local) : emptySaved;
  const { buses, regular } = useMemo(() => splitBusFavorites(records.stops), [records.stops]);
  const saved = { places: records.places, stops: regular };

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
    buses,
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
    async addStop(stop: SavedTransitStop, signedInId?: number) {
      const valid = parseSavedTransitStop(stop);
      if (!valid) return false;
      // The login callback may still hold the guest render. Bind the write to the
      // account that just signed in, and never toggle an already saved stop off.
      const change = { action: 'save-stop', stop: valid } as const;
      try {
        const added = signedInId !== undefined
          ? await commitAccountChange(signedInId, change)
          : await save(change);
        if (added) emitTransitActivity('favorite');
        return added;
      } catch {
        return false;
      }
    },
    removeStop: (id: string) => save({ action: 'remove-stop', id }),
  };
}
