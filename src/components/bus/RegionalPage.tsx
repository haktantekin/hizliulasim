import Breadcrumb from '@/components/ui/Breadcrumb';
import { calendar, catalog } from '@/services/regional';
import OperatorExplorer from './OperatorExplorer';
import { isOperator, displayDate, regions } from '@/lib/regional';
import RegionalExplorer from './RegionalExplorer';
import { connection } from 'next/server';
import Link from 'next/link';

type Region = (typeof regions)[number];
export function regionMeta(city: Region) {
  const titles: Record<string, string> = {
    aksaray: 'Sağlık Kasabası Otobüs Saatleri',
    kilis: 'Dolmuş Güzergâhları Arşivi',
    edirne: 'Toplu Taşıma Güzergâhları',
    kahramanmaras: 'Otobüs Sefer Saatleri',
    bilecik: 'Minibüs ve Halk Otobüsü Saatleri',
    gumushane: 'Otobüs ve Mahalle Servisi Saatleri',
    rize: 'Otobüs ve Dolmuş Saatleri',
    siirt: 'Otobüs Kalkış ve Varış Saatleri',
    karabuk: 'Otobüs ve Minibüs Saatleri',
    bolu: 'Otobüs Hatları ve Sefer Saatleri',
    aydin: 'Otobüs Hatları ve Saatleri',
    isparta: 'Halk Otobüsü Hatları ve Saatleri',
    nevsehir: 'Otobüs Hareket Saatleri',
    karaman: 'Otobüs Hareket Saatleri',
    bursa: 'BURULAŞ Duyuruları ve Raylı Sistemler',
    kayseri: 'Ulaşım Hat Arama ve Sefer Değişiklikleri',
    manisa: 'Otobüs Hatları, Duraklar ve Sefer Saatleri',
  };
  const title = titles[city.slug]
    ? city.name + ' ' + titles[city.slug]
    : city.name +
      (city.slug === 'denizli'
        ? ' Kart Dolum Noktaları'
        : city.slug === 'balikesir' || city.slug === 'kutahya'
          ? ' Otobüs Güzergâhları ve Durakları'
          : ' Otobüs Hatları ve Durakları');
  return {
    title,
    description: city.name + ' ulaşımı · ' + city.detail,
    alternates: { canonical: city.href },
  };
}
const sources: Record<string, string[]> = {
  canakkale: ['toplu-tasima-duraklari', 'kent-kart-bayii-noktalari'],
  balikesir: [
    'balikesir-toplu-tasima-guzergahlar-ve-durak-konumlari',
    'btt-balkart-dolum-noktalari',
    'otopark-konum-verileri',
    'taksi-durak-konumlari',
  ],
  kutahya: ['kutahya-belediyesi-otobus-guzergahlari', 'kutahya-belediyesi-otobus-durak-yerleri'],
  denizli: ['denizli-otobus-kart-dolum-yerleri'],
};
export default async function RegionalPage({
  city,
  ferry = false,
  rail = false,
}: {
  city: Region;
  ferry?: boolean;
  rail?: boolean;
}) {
  await connection();
  const { slug, name } = city;
  if (isOperator(slug)) {
    const source = await catalog(slug);
    const directory = {
      ...source,
      groups: source.groups.map((g) => ({
        ...g,
        items: g.items?.map(({ id, url, name, detail, previousCheck }) => ({
          id,
          url,
          name,
          detail,
          previousCheck,
        })),
      })),
    };
    return (
      <main className="container mx-auto px-4 py-6">
        <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{regionMeta(city).title}</h1>
        <p className="mt-2 text-sm text-slate-600">{city.detail}</p>
        <Breadcrumb
          className="my-4"
          items={[{ label: 'Otobüs Hatları', href: '/otobus-hatlari' }, { label: name }]}
        />
        <OperatorExplorer key={slug} city={slug} directory={directory} />
        <footer className="mt-5 text-sm text-slate-600">
          {slug === 'manisa' && (
            <a href="https://manulas.com.tr/hatlar" className="mr-3 text-brand-dark-blue underline">
              MANULAŞ
            </a>
          )}
          <a className="text-brand-dark-blue underline" href={directory.source}>
            {directory.publisher}
          </a>{' '}
          · Son kontrol {displayDate(directory.checked)}
        </footer>
      </main>
    );
  }
  const isKo = slug === 'kocaeli';
  const a = isKo ? await catalog('kocaeli') : null;
  const period = !isKo && (!sources[slug] || slug === 'canakkale') ? await calendar(slug) : undefined;
  const lines = a?.lines
    .map(({ code, name, mode, slug }) => ({ code, name, mode, slug }))
    .sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true }));
  const site = 'https://acikveri.' + slug + '.bel.tr';
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">
        {ferry ? 'Kocaeli Vapur Hatları ve İskeleler' : regionMeta(city).title}
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        {city.detail}
        {a ? ' · GTFS kaynak tarihi ' + displayDate(a.date) : ''}
      </p>
      <Breadcrumb
        className="my-4"
        items={[
          ferry
            ? { label: 'Vapur Hatları', href: '/vapur-hatlari' }
            : { label: 'Otobüs Hatları', href: '/otobus-hatlari' },
          { label: name },
        ]}
      />
      {slug === 'canakkale' && (
        <nav
          id="vapur"
          className="mb-4 flex flex-wrap gap-4 text-sm font-semibold text-brand-dark-blue underline"
        >
          <a href="https://gdu.com.tr/sefer-tarifeleri">GESTAŞ vapur tarifeleri</a>
          <a href="https://gdu.com.tr/duyurular">Sefer duyuruları ve iptaller</a>
        </nav>
      )}
      {['balikesir', 'kutahya', 'denizli'].includes(slug) && (
        <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          Belediyenin yayımladığı arşiv verileri gösteriliyor. Güncel konumlar ve güzergâhlar değişmiş
          olabilir.
        </p>
      )}
      <RegionalExplorer
        key={slug + (rail ? 'rail' : '')}
        city={slug}
        name={name}
        lines={lines}
        first={
          ferry ? 'Vapur' : rail ? 'Tramvay' : isKo ? 'Otobüs' : slug === 'canakkale' ? 'Duraklar' : undefined
        }
        period={period}
      />
      {isKo ? (
        <p className="mt-5 flex flex-wrap gap-3 text-sm text-brand-dark-blue underline">
          <Link href={ferry ? city.href : '/vapur-hatlari/kocaeli'}>
            {ferry ? 'Kocaeli otobüs hatları' : 'Kocaeli vapur hatları'}
          </Link>
          <a href="https://ulasav.csb.gov.tr/dataset/41-toplu-ulasim-gtfs-verisi">
            Kocaeli Büyükşehir Belediyesi · GTFS
          </a>
          <a href="https://ulasav.csb.gov.tr/dataset/41-iskele-konum-ve-bilgileri-2026">İskeleler</a>
          <a href="https://ulasav.csb.gov.tr/dataset/41-kobis-park-yerleri">KOBİS</a>
          <a href="https://veri.kocaeli.bel.tr/tr/license">Açık veri lisansı</a>
        </p>
      ) : (
        sources[slug] && (
          <footer className="mt-5 flex flex-wrap gap-3 text-sm text-brand-dark-blue">
            {name} {['balikesir', 'denizli'].includes(slug) ? 'Büyükşehir Belediyesi' : 'Belediyesi'} açık
            verileri
            {sources[slug].map((s, i) => (
              <a key={s} href={site + '/dataset/' + s} className="underline">
                {
                  (
                    {
                      canakkale: ['Duraklar', 'Kent Kart'],
                      balikesir: ['BTT', 'Balkart', 'Otoparklar', 'Taksi durakları'],
                      kutahya: ['Güzergâhlar', 'Duraklar'],
                      denizli: ['Dolum noktaları'],
                    } as Record<string, string[]>
                  )[slug][i]
                }
              </a>
            ))}
            {slug === 'balikesir' && (
              <a href={site + '/dataset/balikesir-toplu-tasima-a-s-hat-tarifeleri'} className="underline">
                BTT ücret arşivi (2025)
              </a>
            )}
            {slug === 'kutahya' && (
              <a href={site + '/dataset/?q=guzergah'} className="underline">
                Belediyenin güzergâh ve saat arşivi
              </a>
            )}
            <a href={site + '/license'} className="underline">
              Açık veri lisansı
            </a>
          </footer>
        )
      )}
    </main>
  );
}
