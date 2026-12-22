'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { izmirBusLinePath } from '@/lib/eshotBus';
import { activeEshotAlerts, type EshotAlert } from '@/lib/eshotAlerts';

const date = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  dateStyle: 'short',
  timeStyle: 'short',
});
export default function EshotAlerts({ code, codes }: { code?: string; codes?: string[] }) {
  const { data, isError, isPending, dataUpdatedAt } = useQuery({
    queryKey: ['eshot-alerts'],
    staleTime: 120000,
    refetchInterval: 300000,
    retry: 1,
    queryFn: async ({ signal }): Promise<{ items: EshotAlert[]; saved?: string }> => {
      const res = await fetch('/api/eshot/duyurular', { signal });
      if (!res.ok) throw Error('Duyurular alınamadı');
      return res.json();
    },
  });
  if (isPending)
    return (
      <p id="eshot-duyurular" role="status" className="mb-3 text-xs text-gray-500">
        Hat duyuruları yükleniyor…
      </p>
    );
  if (isError)
    return (
      <p role="status" className="mb-3 text-sm text-slate-600">
        ESHOT duyuruları şu anda alınamadı.
      </p>
    );
  const allowed = new Set(codes ?? [code]);
  const rows = activeEshotAlerts(data.items, dataUpdatedAt).filter((r) => allowed.has(r.code));
  if (!rows.length && code) return null;
  const list = (
    <div className="divide-y divide-amber-200">
      {data.saved && <p>Son kayıt · {date.format(Date.parse(data.saved))}</p>}
      {rows.map((item, i) => (
        <article key={i} className="py-3">
          {!code && (
            <Link
              className="mr-2 font-semibold underline"
              prefetch={false}
              href={izmirBusLinePath(item.code)}
            >
              {item.code} hattı
            </Link>
          )}
          <span>{item.title}</span>
          <p className="mt-1 text-xs">
            {date.format(Date.parse(item.start))} – {date.format(Date.parse(item.end))}
          </p>
        </article>
      ))}
    </div>
  );
  const style = 'mb-4 scroll-mt-24 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950';
  return code ? (
    <section className={style}>
      <h2 className="font-bold">{code} hattı duyuruları</h2>
      {list}
    </section>
  ) : (
    <details id="eshot-duyurular" className={style}>
      <summary className="cursor-pointer font-semibold">
        ESHOT duyuruları · {new Set(rows.map((r) => r.code)).size} hat
      </summary>
      <div className="max-h-80 overflow-y-auto">{list}</div>
    </details>
  );
}
