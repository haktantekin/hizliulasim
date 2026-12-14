'use client';

import CityBusLineList from '@/components/bus/CityBusLineList';
import type { EshotBusLine } from '@/lib/eshotBus';
import { konyaBusLinePath } from '@/lib/konyaBus';

export default function KonyaBusList({ lines }: { lines: readonly EshotBusLine[] }) {
  return <CityBusLineList city="Konya" searchId="konya-bus-search" lines={lines} linePath={konyaBusLinePath} />;
}
