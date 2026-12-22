'use client';
import CityBusLineList from '@/components/bus/CityBusLineList';
import { gaziantepPath } from '@/lib/gaziantep';
import type { EshotBusLine } from '@/lib/eshotBus';

export default function GaziantepList({ lines }: { lines: EshotBusLine[] }) {
  return (
    <CityBusLineList city="Gaziantep" searchId="gaziantep-search" lines={lines} linePath={gaziantepPath} />
  );
}
