import { execFile } from 'node:child_process';
import { districtSamples, hour, reviewCount } from './mobility-reviews.ts';

// Don't parse the municipal feeds or construct two routing graphs on Next's
// request thread. Persist the due time so restarts and sleep do not lose it.
const service = globalThis as typeof globalThis & { huWalkReviewTimer?: NodeJS.Timeout };

export function startLocalReviews() {
  if (service.huWalkReviewTimer || process.env.NODE_ENV !== 'development') return;
  if (!process.allowedNodeEnvironmentFlags.has('--experimental-strip-types')) {
    console.warn('Otomatik yaya kontrolü için Node 22.15+ gerekiyor.');
    return;
  }
  function check() {
    const args = ['--experimental-strip-types', 'scripts/harita/istanbul-walk-refresh.mjs', '--if-due'];
    if (process.allowedNodeEnvironmentFlags.has('--use-system-ca')) args.unshift('--use-system-ca');
    execFile(process.execPath, args, { windowsHide: true, timeout: 720000 }, (error, output) => {
      if (error) console.warn('Yerel yaya kontrolü başarısız. Bir saat içinde yeniden denenecek.', error.message);
      else if (output) console.info(output);
    });
  }
  service.huWalkReviewTimer = setInterval(check, hour / 4).unref();
  console.info(`Yerel yaya kontrolü etkin. ${districtSamples.length} ilçe, ${reviewCount} kontrol.`);
  check();
}
