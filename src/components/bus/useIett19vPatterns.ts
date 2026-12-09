import { useEffect, useState } from 'react';
import { iettHospitalVariantParentCode } from '@/lib/iett-route-variant-codes';
import { parseIettFreshnessHeaders } from '@/lib/iett-static/presentation';
import { iett19vPatterns, iett19vSnapshotVersion } from './bus-route-variants';

type Patterns = typeof iett19vPatterns;
const emptyPatterns: Patterns = [];

export function selectIett19vPatternsFromResponse(expectedVersion: string, actualVersion: string | null, rows: unknown): Patterns {
  if (expectedVersion !== actualVersion || !Array.isArray(rows)) return emptyPatterns;
  return iett19vPatterns.filter((pattern) => rows.some((row: unknown) =>
    typeof row === 'object' && row !== null
      && 'SHATKODU' in row && row.SHATKODU === iettHospitalVariantParentCode
      && 'SGUZERAH' in row && row.SGUZERAH === pattern.id
      && 'SYON' in row && row.SYON === pattern.direction));
}

export async function fetchIett19vPatterns({ version, signal }: { version?: string; signal?: AbortSignal } = {}): Promise<Patterns> {
  try {
    const response = await fetch(`/api/iett/sefer-saatleri?hatKodu=${iettHospitalVariantParentCode}`, { signal });
    if (!response.ok) return emptyPatterns;
    const actualVersion = parseIettFreshnessHeaders(response.headers)?.version;
    if (!actualVersion || (version && version !== actualVersion)) return emptyPatterns;
    return selectIett19vPatternsFromResponse(version ?? actualVersion, actualVersion, await response.json());
  } catch {
    return emptyPatterns;
  }
}

export function useIett19vPatterns(version: string | null, enabled: boolean): Patterns {
  const [verified, setVerified] = useState<{ version: string; patterns: Patterns } | null>(null);

  useEffect(() => {
    if (!enabled || !version || version === iett19vSnapshotVersion) return;
    const controller = new AbortController();

    void fetchIett19vPatterns({ version, signal: controller.signal }).then((patterns) => {
      if (!controller.signal.aborted) setVerified({ version, patterns });
    });

    return () => controller.abort();
  }, [enabled, version]);

  if (version === iett19vSnapshotVersion) return iett19vPatterns;
  if (enabled && verified?.version === version) return verified.patterns;
  return emptyPatterns;
}
