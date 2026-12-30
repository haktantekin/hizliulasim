'use client';

import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type Dispatch } from 'react';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import type { Coordinate } from '@/lib/transit/contracts';
import { prioritizeExactPlace, sortByProximity, stationSuggestions, type DistanceSuggestion } from '@/lib/transit/destination-suggestions';
import type { PlannerAction, PlannerEndpointRole, PlannerLookup, PlannerPrediction } from '@/lib/transit/presentation';
import type { PlannerLocation } from '@/lib/transit/share-url';

export type MetroStationOption = {
  id: string; lineCode: string; name: string; latitude: number; longitude: number;
};

function metroSuggestions(stations: MetroStationOption[] | undefined, query: string): PlannerPrediction[] | undefined {
  if (!stations?.length) return;
  const normalize = (v: string) => v.toLocaleLowerCase('tr').normalize('NFD')
    .replace(/\p{M}/gu, '').replaceAll('ı', 'i').replace(/[^a-z0-9]/g, '');
  const term = normalize(query);
  if (!term) return;
  const matches = stations.filter(({ lineCode, name }) => normalize(name + lineCode).includes(term)
    || normalize(lineCode + name).includes(term));
  if (matches.length) return matches.map(({ id, name, lineCode, latitude, longitude }) => ({
    id, description: name + ' · ' + lineCode, coordinate: [latitude, longitude],
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function readPredictions(payload: unknown): PlannerPrediction[] {
  if (!isRecord(payload) || !Array.isArray(payload.predictions)) throw new Error('Invalid place suggestions');
  const results = new Map<string, PlannerPrediction>();
  for (const prediction of payload.predictions) {
    if (isRecord(prediction) && typeof prediction.place_id === 'string' && prediction.place_id
      && typeof prediction.description === 'string' && prediction.description.trim()) {
      const point = prediction.coordinate;
      const coordinate: Coordinate | undefined = prediction.place_id.startsWith('hu-istanbul:')
        && Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
        ? [point[0], point[1]] : undefined;
      results.set(prediction.place_id, { id: prediction.place_id, description: prediction.description, coordinate });
    }
  }
  return [...results.values()];
}

async function fetchPlaceData(path: 'autocomplete' | 'details', params: URLSearchParams, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`/api/maps/${path}?${params}`, { signal });
  if (!response.ok) throw new Error('Place lookup failed');
  return response.json();
}

function placeCoordinates(id: string) {
  return {
    queryKey: ['transit-place-coordinate', id],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Coordinate> => {
      const payload = await fetchPlaceData('details', new URLSearchParams({ place_id: id }), signal);
      if (!isRecord(payload) || typeof payload.lat !== 'number' || typeof payload.lng !== 'number') {
        throw new Error('Invalid place coordinates');
      }
      return [payload.lat, payload.lng];
    },
  };
}

export function useNearbyPredictions(lookup: PlannerLookup, origin?: PlannerLocation): DistanceSuggestion[] {
  const predictions = lookup.kind === 'suggestions' ? lookup.predictions : undefined;
  const nearby = origin && predictions && predictions.length > 1 ? predictions : undefined;
  // Don't request place details while typing. Cache only public place IDs and
  // coordinates, never the rider's position. Local stations need no requests.
  const [settled, setSettled] = useState<PlannerPrediction[]>();
  useEffect(() => {
    if (!nearby?.some(item => !item.coordinate)) return;
    const timer = setTimeout(() => setSettled(nearby), 400);
    return () => clearTimeout(timer);
  }, [nearby]);
  const places = nearby && nearby === settled ? nearby.filter(item => !item.coordinate).slice(0, 5) : [];
  const details = useQueries({ queries: places.map(item => placeCoordinates(item.id)) });
  // Sort once per list, so each network response doesn't move items under the user's finger.
  if (!origin || !nearby || details.some(result => result.isPending)) return predictions ?? [];
  const coordinates = new Map<string, Coordinate>();
  details.forEach(({ data }, index) => { if (data) coordinates.set(places[index].id, data); });
  return sortByProximity(nearby, origin, coordinates);
}

export function useTransitLocationLookup(
  role: PlannerEndpointRole, lookup: PlannerLookup, dispatch: Dispatch<PlannerAction>, includeStations = false, istanbulMap = false,
  metroStations?: MetroStationOption[],
) {
  const client = useQueryClient();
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
          const stations = metroSuggestions(metroStations, lookup.query)
            ?? (includeStations ? stationSuggestions(lookup.query) : undefined);
          const predictions = stations ?? prioritizeExactPlace(lookup.query, readPredictions(
            await fetchPlaceData('autocomplete', new URLSearchParams({ input: lookup.query, ...(istanbulMap ? { istanbul: '1' } : {}) }), signal),
          ));
          if (!signal.aborted) dispatch({ type: 'suggestions', role, id, predictions });
        } else {
          const { prediction } = lookup;
          const [latitude, longitude] = prediction.coordinate ?? await client.fetchQuery<Coordinate>(placeCoordinates(prediction.id));
          const value = { name: prediction.description, latitude, longitude };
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
  }, [client, dispatch, includeStations, istanbulMap, lookup, metroStations, role]);
}
