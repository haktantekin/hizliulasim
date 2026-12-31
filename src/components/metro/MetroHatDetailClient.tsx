'use client';

import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import type { MetroLine, MetroStation, MetroAnnouncement } from '@/types/metro';
import { useStopFavorites } from '@/components/transit/useStopFavorites';
import { toFavoriteMetroStation } from '@/lib/transit/metro-favorites';
import { fetchMetroClientList } from '@/lib/metroClient';
import { buildMetroDetailHeadings } from '@/lib/metroRoutes';
import { EquipmentBadges, EquipmentNotice, useEquipment } from './EquipmentPanel';
import MetroAnnouncementList from './MetroAnnouncementList';
import {
  Loader2, Clock, CircleDot, Megaphone,
  MapPin,
} from 'lucide-react';

function colorToCSS(color: MetroLine['Color']): string {
  if (!color) return '#6B7280';
  if (typeof color === 'string') return color;
  return `rgb(${color.Color_R},${color.Color_G},${color.Color_B})`;
}

const StationMap = dynamic(() => import('./StationMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[350px] bg-gray-100 rounded-xl animate-pulse flex items-center justify-center">
      <MapPin className="w-8 h-8 text-gray-300" />
    </div>
  ),
});

interface Props {
  hatKodu: string;
  initialRoute?: { line: MetroLine; stations: MetroStation[] };
}

export default function MetroHatDetailClient({ hatKodu, initialRoute }: Props) {
  const equipment = useEquipment();
  const [line, setLine] = useState<MetroLine | null>(initialRoute?.line ?? null);
  const [stations, setStations] = useState<MetroStation[]>(initialRoute?.stations ?? []);
  const [announcements, setAnnouncements] = useState<MetroAnnouncement[]>([]);
  const [stationsUnavailable, setStationsUnavailable] = useState(false);
  const [announcementsUnavailable, setAnnouncementsUnavailable] = useState(false);
  const [loading, setLoading] = useState(!initialRoute);
  const [error, setError] = useState(false);
  const [activeTab, setActiveTab] = useState<'stations' | 'announcements'>('stations');
  const headings = buildMetroDetailHeadings(hatKodu);
  const favorites = useStopFavorites(Boolean(headings));

  useEffect(() => {
    let cancelled = false;
    async function fetchData() {
      try {
        // Keep the server-rendered line and stops visible during the live refresh.
        if (!initialRoute) setLoading(true);
        setError(false);

        // First fetch all lines to find this line's data
        const allLines = await fetchMetroClientList<MetroLine>('lines');
        const found = allLines.find(
          l => (l.Name || '').toUpperCase() === hatKodu.toUpperCase()
        );

        if (!found) throw new Error('Hat bilgisi bulunamadı.');

        if (!cancelled) setLine(found);

        // Fetch stations, announcements in parallel
        const [stationsResult, announcementsResult] = await Promise.allSettled([
          fetchMetroClientList<MetroStation>('stations', found.Id),
          fetchMetroClientList<MetroAnnouncement>('announcements', found.Id),
        ]);

        if (cancelled) return;

        setStationsUnavailable(!initialRoute && stationsResult.status === 'rejected');
        setAnnouncementsUnavailable(announcementsResult.status === 'rejected');
        const stationsData = stationsResult.status === 'fulfilled' ? stationsResult.value : [];
        if (!initialRoute || stationsData.length > 0) {
          setStations(stationsData.sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0)));
        }

        setAnnouncements(announcementsResult.status === 'fulfilled' ? announcementsResult.value : []);
      } catch {
        if (!cancelled) {
          if (initialRoute) setAnnouncementsUnavailable(true);
          else setError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchData();
    return () => { cancelled = true; };
  }, [hatKodu, initialRoute]);

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true">
        {headings && <h2 className="text-lg font-semibold text-gray-900">{headings.schedule}</h2>}
        <div className="flex flex-col items-center justify-center py-16 text-gray-400">
          <Loader2 className="w-8 h-8 animate-spin mb-3" />
          <p className="text-sm">Hat bilgileri yükleniyor...</p>
        </div>
        {headings && <h2 className="text-lg font-semibold text-gray-900">{headings.route}</h2>}
      </div>
    );
  }

  if (error || !line) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
        <p className="text-red-700 font-medium">Hat bilgisi bulunamadı.</p>
        <p className="text-sm text-red-500 mt-1">Lütfen daha sonra tekrar deneyin.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Line info card */}
      <div className="bg-white border border-gray-100 rounded-xl p-4">
        <div className="flex items-center gap-3 mb-3">
          <div
            className="w-4 h-4 rounded-full flex-none"
            style={{ backgroundColor: colorToCSS(line.Color) }}
          />
          <span className="font-bold text-gray-800 text-lg">{line.Name}</span>
          <span className="text-gray-600">{line.LongDescription}</span>
          <span
            className={`text-xs font-medium px-2 py-0.5 rounded-full ml-auto ${
              line.IsActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'
            }`}
          >
            {line.IsActive ? 'Aktif' : 'Kapalı'}
          </span>
        </div>
        {headings && <h2 className="mb-2 text-lg font-semibold text-gray-900">{headings.schedule}</h2>}
        <div className="flex flex-wrap gap-4 text-sm text-gray-500">
          {line.FirstTime && (
            <div className="flex items-center gap-1">
              <Clock className="w-4 h-4" />
              İlk sefer: {line.FirstTime}
            </div>
          )}
          {line.LastTime && (
            <div className="flex items-center gap-1">
              <Clock className="w-4 h-4" />
              Son sefer: {line.LastTime}
            </div>
          )}
          {headings && !line.FirstTime && !line.LastTime && <p>İlk ve son sefer saati bilgisi bulunamadı.</p>}
          {!stationsUnavailable && (
            <div className="flex items-center gap-1">
              <CircleDot className="w-4 h-4" />
              {stations.length} İstasyon
            </div>
          )}
        </div>
      </div>

      {headings && <h2 className="text-lg font-semibold text-gray-900">{headings.route}</h2>}
      {stations.length > 0 && (
        <StationMap stations={stations} lineColor={colorToCSS(line.Color)} />
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
        {[
          { key: 'stations' as const, label: 'İstasyonlar', icon: CircleDot },
          { key: 'announcements' as const, label: 'Duyurular', icon: Megaphone },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeTab === tab.key
                ? 'bg-white text-brand-soft-blue shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
            {tab.key === 'announcements' && announcements.length > 0 && (
              <span className="bg-orange-100 text-orange-700 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                {announcements.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {favorites.feedback}
      {activeTab === 'stations' && (
        <div className="space-y-1">
          <EquipmentNotice query={equipment}/>
          {stations.map((station, i) => {
            const stop = headings && toFavoriteMetroStation(station);
            return (
              <div
                key={station.Id}
                className="flex items-center gap-3 p-3 bg-white border border-gray-50 rounded-lg"
              >
                <div className="flex flex-col items-center">
                  <div
                    className="w-3 h-3 rounded-full border-2"
                    style={{ borderColor: colorToCSS(line.Color) }}
                  />
                  {i < stations.length - 1 && (
                    <div
                      className="w-0.5 h-4 mt-0.5"
                      style={{ backgroundColor: colorToCSS(line.Color) }}
                    />
                  )}
                </div>
                <div className="flex-1">
                  <span className="text-sm font-medium text-gray-800">{station.Description || station.Name}</span>
                  <EquipmentBadges items={equipment.isError ? [] : equipment.data?.items.filter(item => item.lineId === line.Id && item.stationId === station.Id) ?? []}/>
                </div>
                <span className="text-xs text-gray-400">{i + 1}</span>
                {stop && favorites.star(stop)}
              </div>
            );
          })}

          {stations.length === 0 && (
            <div className="text-center py-8 text-gray-400 text-sm">
              {stationsUnavailable ? 'İstasyon bilgisi şu anda alınamadı.' : 'İstasyon bilgisi henüz mevcut değil.'}
            </div>
          )}
        </div>
      )}

      {activeTab === 'announcements' && (
        <MetroAnnouncementList announcements={announcements} emptyMessage={announcementsUnavailable
          ? 'Duyuru bilgisi şu anda alınamadı.'
          : 'Bu hat için duyuru bulunmuyor.'} />
      )}
    </div>
  );
}
