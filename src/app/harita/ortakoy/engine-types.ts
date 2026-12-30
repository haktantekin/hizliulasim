export type Point = [number, number];
export type Direction = 'G' | 'D';
export type Walk = '112071' | '112072';
export type ProjectedPin = { point: Point; u: number; v: number; x: number; y: number };
export interface Engine {
  projectPins?(pins: ProjectedPin[]): void;
  trace?(path: Point[], approximate: boolean, redraw: () => void, stops: readonly { point: Point }[]): (() => void) | undefined;
  overview?(points: Point[], panelTop?: number): void;
  layers?(filters: import('./layers').Filters, duty: import('./groves').MapRow[]): void;
  visit?(point: Point, zoom: number): void;
  project(point: Point): { x: number; y: number };
  show(direction: Direction, walk: Walk | null): void;
  zoomLevel?(): number;
  animating?(): boolean;
  primeStops?(points: Point[]): () => void;
  zoom(change: number): void;
  focus(point: Point, zoom?: number, stopBoard?: boolean): void;
  fit(points: Point[]): void;
  reset(): void;
  rotate(): void;
  tilt(enabled: boolean): void;
  destroy(): void;
}
