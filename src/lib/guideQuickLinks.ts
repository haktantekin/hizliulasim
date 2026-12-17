import type { TocHeading } from './articleToc.ts';
import { transitFarePath } from './transit/fare-contract.ts';

interface GuideLink {
  label: string;
  href: string;
}

// IDs come from buildArticleContent. Prefer the specific section over an FAQ
// with a similar title, and drop the shortcut if an editor removes its target.
type Section = [label: string, id: RegExp];
const genericSections: Section[] = [
  ['Rotalar', /^(?:en-kolay-ulasim|ulasim-secenekleri)|-ulasim-karsilastirmasi$/],
  ['Otobüsler', /(?:^|-)(?:giden-otobusler|otobus-hatlari|gecen-otobusler)$/],
  ['Yürüyüş', /(?:istasyonundan|duragindan|metrodan)-.*yuruyus$/],
  ['Metro', /^metro-ile-|^metrodan-/],
  ['Erişilebilirlik', /^erisilebilirlik|^engelli-yolcular-icin-/],
  ['Otopark', /(?:^|-)otopark(?:i|-var-mi|-durumu)?$/],
];

const featuredSections: Record<string, Section[]> = {
  'emaar-avm-nasil-gidilir': [
    ['Otobüsler', /^emaar-avmye-giden-otobusler$/],
    ['Göztepe aktarması', /^goztepe-metro-uzerinden-/],
    ['Metrobüs', /^metrobus-ile-/],
  ],
  'cam-ve-sakura-devlet-hastanesi': [
    ['Hastane blokları', /-hastane-bloklarina-/],
    ['Otobüsler', /^hastane-yerleskesine-ulasan-otobusler$/],
    ['Otopark', /-otopark-var-mi$/],
  ],
  'itu-ayazaga-kampusu': [
    ['Bina girişi', /-metrodan-bina-girisine$/],
    ['Kampüs ringi', /-kampus-ici-ring-servisi$/],
    ['Süreler', /^yaklasik-sure-karsilastirmasi$/],
  ],
  'kadikoyden-uskudara': [
    ['Rotalar', /-marmaray-otobus-ve-vapur-karsilastirmasi$/],
    ['Otobüsler', /-otobus-hatlari$/],
  ],
};

// Skip the preceding metro directions when someone needs the block lookup.
function targetBlockTable(html: string, link: GuideLink) {
  const id = 'rehber-hastane-bloklari';
  const figure = /<figure\b[^>]*>\s*<table\b[^>]*>\s*(?:<thead\b[^>]*>\s*)?<tr\b[^>]*>\s*<th\b[^>]*>\s*Blok\s*<\/th>\s*<th\b[^>]*>\s*Hastane\s*<\/th>/i;
  return html.replace(figure, (match) => {
    const tag = match.slice(0, match.indexOf('>'));
    if (tag.includes(`id="${id}"`)) link.href = '#' + id;
    if (/\sid\s*=/i.test(tag) || html.includes(`id="${id}"`)) return match;
    link.href = '#' + id;
    const attrs = /\sclass=(["'])/.test(tag)
      ? tag.replace(/\sclass=(["'])/, ' class=$1scroll-mt-24 ')
      : tag + ' class="scroll-mt-24"';
    return attrs + ` id="${id}" tabindex="-1"` + match.slice(tag.length);
  });
}

export function buildGuideNavigation(slug: string, headings: readonly TocHeading[], html: string) {
  const links: GuideLink[] = [];
  const sections = Object.hasOwn(featuredSections, slug) ? featuredSections[slug] : genericSections;
  if (sections === genericSections && headings.length < 8) return { html, links };
  for (const [label, pattern] of sections) {
    const target = headings.find(({ id }) => pattern.test(id));
    if (!target) continue;
    links.push({ label, href: '#' + target.id });
    if (links.length === 3) break;
  }

  if (slug === 'cam-ve-sakura-devlet-hastanesi') {
    const blocks = links.find(({ label }) => label === 'Hastane blokları');
    if (blocks) html = targetBlockTable(html, blocks);
  }
  if (slug === 'kadikoyden-uskudara') {
    links.push({ label: 'Ücreti hesapla', href: transitFarePath });
    if (!html.includes(transitFarePath)) {
      html = html.replace(/<h([2-6])\b[^>]*\sid="en-ekonomik-secenek-hangisi"[^>]*>[^<]*<\/h\1>/i,
        (heading) => heading + `<p><a href="${transitFarePath}">İstanbulkart ücretini hesaplayın</a>. Başlangıç ve varış noktalarını seçip kart türünüze göre rotaları karşılaştırabilirsiniz.</p>`);
    }
  }
  return { html, links };
}
