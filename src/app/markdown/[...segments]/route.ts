import { guideRoots, isAgentPage, publicOrigin } from '@/lib/agentPaths';

// Dynamic params are resolved on demand. Only successful public documents enter the CDN.
export async function GET(_request: Request, { params }: { params: Promise<{ segments: string[] }> }) {
  const { segments } = await params;
  const target = '/' + segments.join('/');
  const missing = () => new Response('Sayfa bulunamadı.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  if (!target.endsWith('.md') || segments.some(s => s.includes('/'))) return missing();
  const path = target.slice(0, -3);
  if (!isAgentPage(path)) return missing();
  const [, root, first, second] = path.split('/');
  const guide = guideRoots.includes(root);
  try {
    let body: string | null;
    if (guide) {
      body = await (await import('./editorial')).editorial(path);
    } else {
      const { bus, minibus, rail } = await import('./lines');
      body = root === 'rayli-sistemler' ? await rail(first)
        : root === 'otobus-hatlari' ? await bus(first, second) : await minibus(first, second);
    }
    if (!body) return missing();
    const url = publicOrigin + encodeURI(path);
    const footer = guide ? '' : '\n\nSaatler planlıdır. Anlık değişiklikler için işletmeci duyurularını kontrol edin. ' +
      '[Veri kaynakları](' + publicOrigin + '/veri-kaynaklari)';
    return new Response(`${body}${footer}\n\n[Hızlı Ulaşım · Özgün sayfa](${url})\n`, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, follow',
        Link: `<${url}>; rel="canonical", <${publicOrigin}/llms.txt>; rel="describedby"`,
        'Cache-Control': 'public, max-age=60',
        'Vercel-CDN-Cache-Control': `public, s-maxage=${guide ? 3600 : 900}, stale-while-revalidate=300`,
      },
    });
  } catch {
    return new Response('Veri geçici olarak alınamıyor.', {
      status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '300' },
    });
  }
}
