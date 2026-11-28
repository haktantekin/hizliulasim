'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchMetroClientList } from '@/lib/metroClient';
import type { MetroAnnouncement } from '@/types/metro';
import MetroAnnouncementList from './MetroAnnouncementList';

export default function MetroGeneralAnnouncements() {
  const { data, isPending, isError } = useQuery({
    queryKey: ['metro-announcements', 'general'],
    queryFn: () => fetchMetroClientList<MetroAnnouncement>('announcements', 'general'),
    staleTime: 300_000,
    retry: 1,
  });

  const emptyMessage = isError ? 'Genel duyurular şu anda alınamadı.' : 'Şu anda genel duyuru bulunmuyor.';
  return (
    <section className="mt-6" aria-labelledby="general-rail-announcements">
      <h2 id="general-rail-announcements" className="mb-3 text-lg font-semibold text-gray-900">Genel Duyurular</h2>
      {isPending ? (
        <p role="status" className="text-sm text-gray-500">Duyurular yükleniyor…</p>
      ) : (
        <MetroAnnouncementList announcements={data ?? []} emptyMessage={emptyMessage} />
      )}
    </section>
  );
}
