import { cache } from 'react';
import { createGaziantepSnapshotReader, isGaziantepKey } from '@/lib/gaziantepSnapshot';
import backup from '@/data/gaziantep-index.json';
import { createPublishedBusService } from './published-bus';

const gaziantep = createPublishedBusService({
  city: 'Gaziantep',
  slug: 'gaziantep',
  isLineCode: isGaziantepKey,
  createReader: createGaziantepSnapshotReader,
});

// The snapshot reader already retries the previous verified CMS version before throwing.
export const getGaziantepDirectory = cache(async () => {
  try {
    return await gaziantep.directory();
  } catch (error) {
    if (!(error instanceof AggregateError)) throw error;
    return { lines: backup.lines, sourceUpdatedAt: backup.date };
  }
});

export const getGaziantepLine = cache(async (code: string) => {
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/i.test(code)) return null;
  try {
    // A retired code can still have a warm detail cache. Only the current catalogue can admit it.
    const key = code.toUpperCase();
    const directory = await gaziantep.directory();
    if (!directory.lines.some((line) => line.code.toUpperCase() === key)) return null;
    return await gaziantep.line(key);
  } catch (error) {
    if (!(error instanceof AggregateError)) throw error;
    const { getBundledGaziantepLine } = await import('@/lib/gaziantepFallback');
    return getBundledGaziantepLine(code);
  }
});

export async function getGaziantepSitemapCodes() {
  return (await getGaziantepDirectory()).lines.map((line) => line.code);
}
