import { fetchCategories, fetchPosts } from '@/services/wordpress';
import { guideRoots, isAgentPage, publicOrigin } from '@/lib/agentPaths';
import { walkingRouteCities } from '@/lib/walkingRoutes';

export const revalidate = 3600;

export async function GET() {
  // Reuse the same two WordPress requests as the RSS feed. Never enumerate individual lines.
  const [posts, categories] = await Promise.all([
    fetchPosts({ per_page: 50, orderby: 'date', order: 'desc' }), fetchCategories(),
  ]);
  const byId = new Map(categories.map(category => [category.id, category]));
  const latest: string[] = [];
  for (const post of posts) {
    const assigned = post.categoryIds.map(id => byId.get(id)).filter(c => c !== undefined);
    const category = assigned.find(c => c.parentId && guideRoots.includes(byId.get(c.parentId)?.slug ?? ''))
      ?? assigned.find(c => !c.parentId && guideRoots.includes(c.slug));
    if (!category) continue;
    const root = category.parentId ? byId.get(category.parentId)?.slug : category.slug;
    const slug = walkingRouteCities.find(city => city.cmsSlug === category.slug)?.slug ?? category.slug;
    const path = category.parentId ? `/${root}/${slug}/${post.slug}` : `/${root}/${post.slug}`;
    if (!isAgentPage(path)) continue;
    const title = post.title.replace(/[\n\r[\]]/g, ' ').trim();
    latest.push(`- [${title}](${publicOrigin}${path}.md)`);
    if (latest.length >= 15) break;
  }

  const body = `# Hızlı Ulaşım

> Türkiye'de toplu taşıma hatları, yol tarifleri, tren saatleri ve yürüyüş rotaları için bağımsız ulaşım rehberi.

Sefer saatleri Türkiye yerel saatidir. Planlanan seferler ve ücretler değişebilir. Anlık konumlar ve sefer değişiklikleri için ilgili sayfayı ve işletmecinin güncel duyurularını kontrol edin.

## Yolculuk planlama

- [Yol tarifi](${publicOrigin}/yol-tarifi)
- [Ulaşım ücreti hesaplama](${publicOrigin}/ulasim-ucreti-hesaplama)
- [Duraklar](${publicOrigin}/otobus-duraklari)
- [Veri kaynakları](${publicOrigin}/veri-kaynaklari)

## Rehber ve hat dizinleri

Rehber yazılarını ve tekil hatları Markdown olarak okumak için sayfa adresinin sonuna .md ekleyin. Örnekler [500T](${publicOrigin}/otobus-hatlari/500t.md) ve [M2](${publicOrigin}/rayli-sistemler/M2.md).

${[
  ['Otobüs hatları', 'otobus-hatlari'], ['Minibüs hatları', 'minibus-hatlari'],
  ['Raylı sistemler', 'rayli-sistemler'], ['Nasıl gidilir?', 'ulasim-rehberi'],
  ['Tren ve sefer saatleri', 'saat-bilgileri'], ['Yürüyüş rotaları', 'yuruyus-rotalari'],
  ['Yakıt tüketimi', 'ne-kadar-yakar'],
].map(([label, slug]) => `- [${label}](${publicOrigin}/${slug}) · [Site haritası](${publicOrigin}/sitemaps/${slug}.xml)`).join('\n')}

## Son yayımlanan içerikler

${latest.join('\n')}

- [Son yazılar (RSS)](${publicOrigin}/feed.xml)
- [Tüm site haritaları](${publicOrigin}/sitemap.xml)
`;
  return new Response(body, { headers: {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
    'Vercel-CDN-Cache-Control': `public, s-maxage=${latest.length ? 3600 : 60}, stale-while-revalidate=300`,
  } });
}
