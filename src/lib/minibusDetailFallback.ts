import type { MinibusCachedData, MinibusLine } from './minibusData.ts';

// Only share normalized, public İBB results within one server instance. The
// independent cookie sessions used to verify stops are never cached here.
export function createMinibusFallbackReader(
  load: (line: MinibusLine) => Promise<MinibusCachedData | null>,
  now = Date.now,
) {
  const entries = new Map<string, { result: Promise<MinibusCachedData | null>; until: number }>();
  return (line: MinibusLine) => {
    if (line.cachedData) return Promise.resolve(line.cachedData);
    const key = JSON.stringify([line.slug, line.vehicleType, line.sourceIds]);
    const previous = entries.get(key);
    if (previous && previous.until > now()) return previous.result;

    const entry = { result: load(line), until: Infinity };
    entries.delete(key);
    entries.set(key, entry);
    if (entries.size > 64) entries.delete(entries.keys().next().value!);
    entry.result.then(data => {
      // Retry failures and incomplete responses sooner than a successful lookup.
      entry.until = now() + (data && !data.errors.length ? 300_000 : 30_000);
    }, () => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return entry.result;
  };
}

export async function loadMinibusDetailWithFallback(
  cmsData: MinibusCachedData | null,
  loadOfficial: () => Promise<MinibusCachedData>,
  onOfficialError?: (error: unknown) => void,
): Promise<MinibusCachedData | null> {
  if (cmsData) return cmsData;

  try {
    return await loadOfficial();
  } catch (error) {
    onOfficialError?.(error);
    return null;
  }
}
