'use client';

import { useEffect, type Dispatch } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import type { PlannerAction, PlannerEndpointRole, PlannerLookup, PlannerPrediction } from '@/lib/transit/presentation';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function readPredictions(payload: unknown): PlannerPrediction[] {
  if (!isRecord(payload) || !Array.isArray(payload.predictions)) throw new Error('Invalid place suggestions');
  const results = new Map<string, PlannerPrediction>();
  for (const prediction of payload.predictions) {
    if (isRecord(prediction) && typeof prediction.place_id === 'string' && prediction.place_id
      && typeof prediction.description === 'string' && prediction.description.trim()) {
      results.set(prediction.place_id, { id: prediction.place_id, description: prediction.description });
    }
  }
  return [...results.values()];
}

async function fetchPlaceData(path: 'autocomplete' | 'details', params: URLSearchParams, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`/api/maps/${path}?${params}`, { signal });
  if (!response.ok) throw new Error('Place lookup failed');
  return response.json();
}

export function useTransitLocationLookup(role: PlannerEndpointRole, lookup: PlannerLookup, dispatch: Dispatch<PlannerAction>) {
  useEffect(() => {
    if (lookup.kind === 'geolocation') {
      const { id } = lookup;
      let active = true;
      function fail(message: string) {
        dispatch({ type: 'lookup-failed', role, id, message });
      }
      if (!navigator.geolocation) {
        fail('Tarayıcınız konum paylaşımını desteklemiyor. Bir yer arayabilirsiniz.');
        return;
      }
      requestCurrentPosition(
        navigator.geolocation,
        ({ coords }) => {
          const value = { name: 'Konumum', latitude: coords.latitude, longitude: coords.longitude };
          dispatch({ type: 'resolve-location', role, id, value });
        },
        (error) => fail(error.code === 1
          ? 'Konum izni verilmedi. Bir yer arayabilirsiniz.'
          : 'Konumunuz alınamadı. Bir yer arayabilir veya tekrar deneyebilirsiniz.'),
        { timeout: 10000 },
        () => active,
      );
      return () => { active = false; };
    }
    if (lookup.kind !== 'search' && lookup.kind !== 'details') return;

    const { id } = lookup;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        if (lookup.kind === 'search') {
          const payload = await fetchPlaceData('autocomplete', new URLSearchParams({ input: lookup.query }), signal);
          if (!signal.aborted) dispatch({ type: 'suggestions', role, id, predictions: readPredictions(payload) });
        } else {
          const { prediction } = lookup;
          const payload = await fetchPlaceData('details', new URLSearchParams({ place_id: prediction.id }), signal);
          if (!isRecord(payload) || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') {
            throw new Error('Invalid place coordinates');
          }
          const value = { name: prediction.description, latitude: payload.lat, longitude: payload.lng };
          if (!signal.aborted) dispatch({ type: 'resolve-location', role, id, value });
        }
      } catch {
        if (!signal.aborted) dispatch({
          type: 'lookup-failed', role, id, message: lookup.kind === 'search'
            ? 'Yer araması yapılamadı. Tekrar deneyin.'
            : 'Seçilen yerin koordinatları alınamadı. Başka bir yer seçebilirsiniz.',
        });
      }
    }, lookup.kind === 'search' ? 300 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [dispatch, lookup, role]);
}
