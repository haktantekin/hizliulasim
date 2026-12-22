import { parseEshotAlerts, activeEshotAlerts } from '@/lib/eshotAlerts';
import backup from '@/data/eshot-alerts.json';

export async function GET() {
  try {
    const res = await fetch('https://openfiles.izmir.bel.tr/211488/docs/eshot-otobus-hat-duyurulari.csv', {
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 1800 },
    });
    if (!res.ok) throw Error('ESHOT duyuruları alınamadı');
    const rows = parseEshotAlerts(await res.text());
    return Response.json(
      { items: activeEshotAlerts(rows, Date.now()) },
      { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } },
    );
  } catch {
    if (Date.now() - Date.parse(backup.checked) < 36 * 3600000) {
      return Response.json(
        { items: activeEshotAlerts(backup.items, Date.now()), saved: backup.checked },
        { headers: { 'Cache-Control': 'public, max-age=60' } },
      );
    }
    return Response.json({ error: 'UNAVAILABLE' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
