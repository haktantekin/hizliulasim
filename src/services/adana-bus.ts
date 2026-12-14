import { isAdanaBusCode } from '@/lib/adanaBus';
import { createAdanaSnapshotReader } from '@/lib/adanaSnapshot';
import { createPublishedBusService } from './published-bus';

const adana = createPublishedBusService({
  city: 'Adana',
  slug: 'adana',
  isLineCode: isAdanaBusCode,
  createReader: createAdanaSnapshotReader,
});

export const getAdanaBusDirectory = adana.directory;
export const getAdanaBusSitemapCodes = adana.sitemapCodes;
export const getAdanaBusLine = adana.line;
