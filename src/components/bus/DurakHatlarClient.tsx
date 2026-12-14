'use client';

import { useState, useEffect } from 'react';
import StopLineCard from './StopLineCard';
import { stopLineKey, type PassingLine, type StopLineInfo } from './stop-line-info';
import type { StopPageData } from './iett-page-data';
import { Bus, Loader2 } from 'lucide-react';
import IettDataFreshness from './IettDataFreshness';
import { parseIettFreshnessHeaders, type IettFreshness } from '@/lib/iett-static/presentation';
import { iettHospitalVariantParentCode } from '@/lib/iett-route-variant-codes';
import { useIett19vPatterns } from './useIett19vPatterns';

export default function DurakHatlarClient({ durakKodu, durakAdi, initialData, initialInfo }: {
  durakKodu: string; durakAdi: string; initialData?: StopPageData; initialInfo?: Record<string, StopLineInfo>;
}) {
  const [fetchedLines, setHatlar] = useState<PassingLine[]>([]);
  const hatlar: PassingLine[] = initialData?.lines ?? fetchedLines;
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState(false);
  const [fetchedFreshness, setFreshness] = useState<IettFreshness | null>(null);
  const freshness = initialData?.freshness ?? fetchedFreshness;

  useEffect(() => {
    if (initialData) return;
    let cancelled = false;

    fetch(`/api/iett/durak-hatlar?kod=${durakKodu}`)
      .then((res) => {
        if (!res.ok) throw new Error('fetch failed');
        if (!cancelled) setFreshness(parseIettFreshnessHeaders(res.headers));
        return res.json();
      })
      .then((data: PassingLine[]) => {
        if (!cancelled) setHatlar(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [durakKodu, initialData]);

  const verifiedPatterns = useIett19vPatterns(freshness?.version ?? null,
    !loading && !error && hatlar.some((line) => line.hatKodu === iettHospitalVariantParentCode));
  const visibleLines = verifiedPatterns.length > 0
    ? hatlar.flatMap((hat) => {
      if (hat.hatKodu !== iettHospitalVariantParentCode) return [hat];
      const exactMatches = verifiedPatterns.flatMap((pattern): PassingLine[] => {
        if (pattern.direction !== hat.yon) return [];
        const stop = pattern.stops.find((row) => row.DURAKKODU === durakKodu);
        return stop ? [{ hatKodu: pattern.displayCode, hatAdi: pattern.title, yon: pattern.direction,
          sirano: stop.SIRANO, patternId: pattern.id }] : [];
      });
      return exactMatches.length ? exactMatches : [hat];
    })
    : hatlar;

  const uniqueLines = Array.from(new Map(visibleLines.map(line => [stopLineKey(line), line])).values());
  return (
    <div id="durak-hatlari" className="mb-6 scroll-mt-32">
      <h2 className="mb-2 flex flex-wrap items-center gap-2 text-base font-semibold text-brand-dark-blue">
        {durakAdi} Durağı · Otobüs hatları
        {!loading && uniqueLines.length > 0 && <span className="text-sm font-normal text-gray-600">({new Set(visibleLines.map((line) => line.hatKodu)).size} hat)</span>}
      </h2>
      {!loading && !initialData && <IettDataFreshness className="mb-4" freshness={freshness} />}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-gray-500 py-8 justify-center">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Geçen hatlar aranıyor… Bu işlem biraz zaman alabilir.</span>
        </div>
      )}

      {error && !loading && (
        <div className="text-center py-8 text-gray-500">
          <Bus className="w-10 h-10 mx-auto mb-2 text-gray-300" />
          <p>Geçen hat bilgisi alınamadı.</p>
        </div>
      )}

      {!loading && !error && hatlar.length === 0 && (
        <div className="text-center py-8 text-gray-500">
          <Bus className="w-10 h-10 mx-auto mb-2 text-gray-300" />
          <p>Bu durak için planlı otobüs hattı bilgisi bulunamadı.</p>
        </div>
      )}

      {!loading && !error && hatlar.length > 0 && (
        <div className={'grid items-start gap-3 ' + (uniqueLines.length > 1 ? 'md:grid-cols-2 xl:grid-cols-3' : '')}>
          {uniqueLines.map(line => (
            <StopLineCard key={stopLineKey(line)} line={line} stopCode={durakKodu}
              initial={initialInfo?.[stopLineKey(line)]} patterns={verifiedPatterns} version={freshness?.version} />
          ))}
        </div>
      )}
    </div>
  );
}
