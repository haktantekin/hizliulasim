'use client';

import dynamic from 'next/dynamic';
const Map = dynamic(() => import('./TransitLeaflet'), {
  ssr: false,
  loading: () => <div className="h-72 rounded-xl bg-slate-100 p-4">Harita yükleniyor…</div>,
});

export type TransitPoint = { name: string; lat: number; lng: number; detail?: string };
export type TransitMapProps = {
  label: string;
  points: TransitPoint[];
  paths?: number[][][];
  focus?: TransitPoint;
};
export default function TransitMap(props: TransitMapProps) {
  return <Map {...props} />;
}
