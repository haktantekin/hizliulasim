import { unstable_cache } from 'next/cache';
import { readIsparkSnapshot } from '@/lib/isparkSnapshot';

const CMS_BASE = 'https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-ispark/';
const loadIspark = unstable_cache(readIsparkSnapshot, ['ispark-cms-v1'], { revalidate: 300 });

export function getIsparkSnapshot() {
  return loadIspark(process.env.ISPARK_STATIC_BASE_URL?.trim() || CMS_BASE);
}
