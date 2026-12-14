import { isEshotLineCode } from './eshotBus.ts';
import { createScheduledBusSnapshotReader } from './scheduledBusSnapshot.ts';

export function createEshotSnapshotReader(readBytes: (file: string) => Promise<Buffer>) {
  const reader = createScheduledBusSnapshotReader({
    readBytes,
    versionPattern: /^eshot-[0-9a-f]{32}$/,
    isLineCode: isEshotLineCode,
    source: 'ESHOT',
    readMetadata: () => undefined,
  });

  return {
    directory: async () => (await reader.directory()).lines,
    line: async (code: string) => (await reader.line(code))?.detail ?? null,
  };
}
