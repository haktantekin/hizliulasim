import { isKonyaBusCode, type KonyaBusDetail } from './konyaBus.ts';
import { createScheduledBusSnapshotReader } from './scheduledBusSnapshot.ts';

export function createKonyaSnapshotReader(readBytes: (file: string) => Promise<Buffer>) {
  const reader = createScheduledBusSnapshotReader({
    readBytes,
    versionPattern: /^konya-[0-9a-f]{32}$/,
    isLineCode: isKonyaBusCode,
    source: 'Konya',
    allowEmptyDirections: true,
    readMetadata: ({ sourceUpdatedAt }) => {
      if (typeof sourceUpdatedAt !== 'string' || !Number.isFinite(Date.parse(sourceUpdatedAt))) {
        throw new Error('Konya GTFS kaynak güncelleme tarihi geçersiz.');
      }
      return sourceUpdatedAt;
    },
  });

  return {
    directory: async () => {
      const { lines, metadata: sourceUpdatedAt } = await reader.directory();
      return { lines, sourceUpdatedAt };
    },
    line: async (code: string): Promise<KonyaBusDetail | null> => {
      const result = await reader.line(code);
      return result ? { ...result.detail, sourceUpdatedAt: result.metadata } : null;
    },
  };
}
