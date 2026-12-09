export type BusRouteTabId = 'schedule' | 'route' | 'live' | 'nearest' | 'info';

interface BuildBusRouteTabsInput {
  lineCode: string;
  stopCount: number;
  hasWpContent: boolean;
  hasNearestStop?: boolean;
  hasLive?: boolean;
}

export type BusRouteTab = { id: BusRouteTabId; label: string };

export function buildBusRouteTabs({ lineCode, stopCount, hasWpContent, hasNearestStop = true, hasLive = true }: BuildBusRouteTabsInput) {
  const tabs: BusRouteTab[] = [
    { id: 'schedule', label: `${lineCode} Sefer Saatleri` },
    { id: 'route', label: 'Güzergah' },
  ];

  if (stopCount > 0) {
    if (hasLive) tabs.push({ id: 'live', label: 'Canlı Araçlar' });
    if (hasNearestStop) tabs.push({ id: 'nearest', label: 'En Yakın Durak' });
  }
  if (hasWpContent) tabs.push({ id: 'info', label: `${lineCode} Hat Bilgileri` });

  return tabs;
}
