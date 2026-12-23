import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { mergeParking, validParkingSnapshot } from '../lib/parking.ts';
import { getIsparkSnapshot } from './ispark';

async function readParking() {
  try {
    const response = await fetch('https://cms.hizliulasim.com/wp-json/hizliulasim/v1/parking', {
      cache: 'no-store', signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error('Parking CMS HTTP ' + response.status);
    const data: unknown = await response.json();
    if (!validParkingSnapshot(data)) throw new Error('Invalid CMS parking data');
    return { data, backup: false };
  } catch (error) {
    console.warn('Otoparklar için yedek veri kullanılıyor', error);
    const file = await readFile(path.join(process.cwd(), 'wordpress/mu-plugins/hizliulasim-parking/parks.json.gz'));
    const data: unknown = JSON.parse(gunzipSync(file).toString());
    if (!validParkingSnapshot(data)) throw new Error('Invalid parking backup');
    return { data, backup: true };
  }
}

export async function getParkingDirectory() {
  const [{data, backup}, ispark] = await Promise.all([
    readParking(),
    getIsparkSnapshot().catch(error => {
      console.warn('İSPARK verileri alınamadı',error);
      return null;
    }),
  ]);
  return mergeParking(data, ispark, backup);
}
