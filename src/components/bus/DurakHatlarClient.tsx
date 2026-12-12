'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { StopPageData } from './iett-page-data';
import { Bus, ArrowRight, Loader2 } from 'lucide-react';
import IettDataFreshness from './IettDataFreshness';
import { parseIettFreshnessHeaders, type IettFreshness } from '@/lib/iett-static/presentation';
import { buildIettLineContextHref, getIettDirectionLabel, iettHospitalVariantParentCode } from '@/lib/iett-route-variant-codes';
import { useIett19vPatterns } from './useIett19vPatterns';

interface GecenHat {
  hatKodu: string;
  hatAdi: string;
  yon: string;
  sirano: number;
  patternId?: string;
}

export default function DurakHatlarClient({ durakKodu, durakAdi, initialData }: {
  durakKodu: string; durakAdi: string; initialData?: StopPageData;
}) {
  const router = useRouter();
  const [fetchedLines, setHatlar] = useState<GecenHat[]>([]);
  const hatlar: GecenHat[] = initialData?.lines ?? fetchedLines;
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
      .then((data: GecenHat[]) => {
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
      const exactMatches = verifiedPatterns.flatMap((pattern): GecenHat[] => {
        if (pattern.direction !== hat.yon) return [];
        const stop = pattern.stops.find((row) => row.DURAKKODU === durakKodu);
        return stop ? [{ hatKodu: pattern.displayCode, hatAdi: pattern.title, yon: pattern.direction,
          sirano: stop.SIRANO, patternId: pattern.id }] : [];
      });
      return exactMatches.length ? exactMatches : [hat];
    })
    : hatlar;

  return (
    <div className="mb-6">
      <h2 className="mb-2 flex flex-col items-center gap-2 text-base font-semibold text-brand-dark-blue">
        {durakAdi} Durağından Geçen Otobüs Hatları
        {!loading && <span className="text-sm font-normal text-gray-400">({new Set(visibleLines.map((line) => line.hatKodu)).size} hat)</span>}
      </h2>
      {!loading && <IettDataFreshness className="mb-4 text-center" freshness={freshness} />}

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
          <p>Bu duraktan geçen hat bilgisi bulunamadı.</p>
        </div>
      )}

      {!loading && !error && hatlar.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleLines.map((hat) => (
            <Link
              key={`${hat.hatKodu}-${hat.yon}-${hat.sirano}-${hat.patternId ?? ''}`}
              href={buildIettLineContextHref(hat.hatKodu)}
              prefetch={false}
              onNavigate={(event) => {
                event.preventDefault();
                router.push(buildIettLineContextHref(hat.hatKodu, {
                  direction: hat.yon, stopCode: durakKodu, patternId: hat.patternId,
                }));
              }}
              className="flex items-center gap-3 bg-white border border-gray-100 rounded-lg p-4 hover:border-brand-soft-blue/30 hover:shadow-sm transition-all group"
            >
              <div className="bg-brand-orange/10 rounded-lg px-3 py-2 flex-shrink-0">
                <span className="font-bold text-brand-orange text-sm">{hat.hatKodu}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-sm text-gray-900">{hat.hatAdi}</div>
                <div className="flex items-center gap-2 text-xs text-gray-500 mt-0.5">
                  <span>{getIettDirectionLabel(hat.yon)}</span>
                  <span>•</span>
                  <span>{hat.sirano}. durak</span>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-brand-soft-blue flex-shrink-0 transition-colors" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
