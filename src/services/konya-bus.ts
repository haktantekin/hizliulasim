import { isKonyaBusCode } from '@/lib/konyaBus';
import { createKonyaSnapshotReader } from '@/lib/konyaSnapshot';
import { createPublishedBusService } from './published-bus';

const konya = createPublishedBusService({
  city: 'Konya',
  slug: 'konya',
  isLineCode: isKonyaBusCode,
  createReader: createKonyaSnapshotReader,
});

export const getKonyaBusDirectory = konya.directory;
export const getKonyaBusSitemapCodes = konya.sitemapCodes;
export const getKonyaBusLine = konya.line;
