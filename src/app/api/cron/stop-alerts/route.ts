import { sendNotification } from 'web-push';
import { fetchIettStopArrivals } from '@/services/iett-stop-arrivals';
import { alertStore, pushSettings } from '@/services/stop-alerts';
import { dispatchStopAlerts, type AlertJob } from '@/services/dispatch-stop-alerts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get('authorization') !== 'Bearer ' + process.env.CRON_SECRET) {
    return new Response(null, { status: 401 });
  }
  const vapidDetails = pushSettings();
  if (!vapidDetails) return new Response(null, { status: 503 });
  try {
    const { jobs, lease } = await alertStore<{ jobs: AlertJob[]; lease: string }>({ action: 'claim' });
    const { results, stats } = await dispatchStopAlerts(jobs, {
      load: fetchIettStopArrivals,
      send: (sub, message, TTL) => sendNotification(sub, JSON.stringify(message), {
        vapidDetails, TTL, timeout: 5000, urgency: 'high',
      }),
    });
    if (results.length) await alertStore({ action: 'finish', lease, results });
    return Response.json(stats, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
