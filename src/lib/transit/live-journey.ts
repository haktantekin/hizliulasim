import type { Coordinate, TransitMode } from './contracts.ts';

export const liveJourneyViewPath = '/canli-yolculuk';
export const liveJourneyApiPath = '/api/transit/live-journey';

export interface LiveJourneyPoint {
  name: string;
  coordinate: Coordinate;
  code?: string;
}

export interface LiveJourneyPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
  recordedAt: number;
}

export type LiveJourneyLeg = { geometry: Coordinate[]; durationMinutes: number } & (
  | { kind: 'walk'; mode: 'walking' }
  | { kind: 'ride'; mode: Exclude<TransitMode, 'walking'>; lineCode: string; headsign?: string;
      board: LiveJourneyPoint; alight: LiveJourneyPoint }
);

export interface LiveJourneySnapshot {
  stage: 'walk' | 'board' | 'ride' | 'replanning';
  title: string;
  detail?: string;
  currentLine?: string;
  nextLine?: string;
  remainingStops?: number;
  position: LiveJourneyPosition | null;
  steps: LiveJourneyLeg[];
  destination?: LiveJourneyPoint;
}

export interface LiveJourneyView {
  snapshot: LiveJourneySnapshot;
  updatedAt: number;
  expiresAt: number;
}

export const maxLiveJourneyGeometryPoints = 120;
const rideModes = ['bus', 'metro', 'tram', 'rail', 'ferry', 'funicular', 'cable_car', 'minibus'] as const;

export function isLiveJourneyToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/u.test(value);
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= max ? value : undefined;
}

function numberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function epoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000;
}

function coordinate(value: unknown): Coordinate | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [latitude, longitude] = value;
  return numberInRange(latitude, -90, 90) && numberInRange(longitude, -180, 180) ? [latitude, longitude] : null;
}

function point(value: unknown): LiveJourneyPoint | null {
  const data = record(value);
  if (!data) return null;
  const name = text(data.name, 180);
  const location = coordinate(data.coordinate);
  return name && location ? { name, coordinate: location, code: text(data.code, 32) } : null;
}

function position(value: unknown): LiveJourneyPosition | null {
  const data = record(value);
  if (!data) return null;
  const { latitude, longitude, accuracy, recordedAt } = data;
  return numberInRange(latitude, -90, 90) && numberInRange(longitude, -180, 180)
    && numberInRange(accuracy, 0, 5_000) && epoch(recordedAt)
    ? { latitude, longitude, accuracy, recordedAt } : null;
}

function leg(value: unknown): LiveJourneyLeg | null {
  const data = record(value);
  if (!data || !numberInRange(data.durationMinutes, 0, 1_440) || !Array.isArray(data.geometry)
    || data.geometry.length < 1 || data.geometry.length > maxLiveJourneyGeometryPoints) return null;
  const geometry: Coordinate[] = [];
  for (const value of data.geometry) {
    const location = coordinate(value);
    if (!location) return null;
    geometry.push(location);
  }

  const common = { geometry, durationMinutes: data.durationMinutes };
  if (data.kind === 'walk' && data.mode === 'walking') return { ...common, kind: 'walk', mode: 'walking' };
  const mode = rideModes.find((mode) => data.mode === mode);
  const lineCode = text(data.lineCode, 32);
  const board = point(data.board);
  const alight = point(data.alight);
  return data.kind === 'ride' && mode && lineCode && board && alight
    ? { ...common, kind: 'ride', mode, lineCode, board, alight, headsign: text(data.headsign, 180) } : null;
}

export function parseLiveJourneySnapshot(value: unknown): LiveJourneySnapshot | null {
  const data = record(value);
  if (!data) return null;
  const { stage } = data;
  const title = text(data.title, 180);
  if (!title || (stage !== 'walk' && stage !== 'board' && stage !== 'ride' && stage !== 'replanning')
    || !Array.isArray(data.steps) || data.steps.length > 32) return null;

  const steps: LiveJourneyLeg[] = [];
  for (const value of data.steps) {
    const step = leg(value);
    if (!step) return null;
    steps.push(step);
  }

  return {
    stage, title, steps,
    detail: text(data.detail, 240),
    currentLine: stage === 'ride' ? text(data.currentLine, 32) : undefined,
    nextLine: stage === 'walk' || stage === 'board' ? text(data.nextLine, 32) : undefined,
    remainingStops: stage === 'ride' && numberInRange(data.remainingStops, 0, 1_000) ? data.remainingStops : undefined,
    destination: point(data.destination) ?? undefined,
    position: position(data.position),
  };
}

export function parseLiveJourneyView(value: unknown): LiveJourneyView | null {
  const data = record(value);
  if (!data || !epoch(data.updatedAt) || !epoch(data.expiresAt) || data.expiresAt <= data.updatedAt) return null;
  const snapshot = parseLiveJourneySnapshot(data.snapshot);
  return snapshot ? { snapshot, updatedAt: data.updatedAt, expiresAt: data.expiresAt } : null;
}
