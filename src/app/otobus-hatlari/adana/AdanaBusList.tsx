'use client';

import CityBusLineList from '@/components/bus/CityBusLineList';
import { adanaBusLinePath } from '@/lib/adanaBus';
import type { EshotBusLine } from '@/lib/eshotBus';

export default function AdanaBusList({ lines }: { lines: readonly EshotBusLine[] }) {
  return <CityBusLineList city="Adana" searchId="adana-bus-search" lines={lines} linePath={adanaBusLinePath} />;
}
