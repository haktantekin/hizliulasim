import { EGO_LIVE_URL, EGO_TIMETABLE_URL } from './egoBus.ts';

export const DATA_SOURCES = {
  iett: {
    name: 'İETT',
    url: 'https://iett.istanbul/',
    displayUrl: 'iett.istanbul',
    description: 'Otobüs hatları, duraklar, sefer bilgileri ve duyurular',
    official: true,
  },
  ibbOpenData: {
    name: 'İBB Açık Veri Portalı – İETT GTFS',
    url: 'https://data.ibb.gov.tr/dataset/iett-gtfs-verisi',
    displayUrl: 'data.ibb.gov.tr',
    description: 'Toplu taşıma rota planlama ve zaman çizelgesi verileri',
    official: true,
  },
  iettLive: {
    name: 'İBB Açık Veri Portalı – İETT Sefer Gerçekleşme',
    url: 'https://data.ibb.gov.tr/dataset/sefer-gerceklesme-web-servisi',
    displayUrl: 'data.ibb.gov.tr',
    description: 'Hat bazında canlı araç konumları ve sefer gerçekleşme verileri',
    official: true,
  },
  ibbOpenDataLicense: {
    name: 'İBB Açık Veri Lisansı',
    url: 'https://data.ibb.gov.tr/license',
    displayUrl: 'data.ibb.gov.tr/license',
    description: 'İBB Açık Veri Portalı üzerinden yayımlanan verilerin kullanım koşulları',
    official: true,
  },
  egoTimetables: {
    name: 'EGO Genel Müdürlüğü – Hareket Saatleri',
    url: EGO_TIMETABLE_URL,
    displayUrl: 'ego.gov.tr',
    description: 'Ankara otobüs hatları, planlanan kalkış saatleri ve sıralı güzergâh durakları',
    official: true,
  },
  egoLive: {
    name: 'EGO Cep’te – Otobüs Nerede?',
    url: EGO_LIVE_URL,
    displayUrl: 'ego.gov.tr',
    description: 'Ankara otobüslerinin EGO tarafından bildirilen canlı konum bilgileri',
    official: true,
  },
  ibbToilets: {
    name: 'İBB Açık Veri Portalı – Şehir Tuvaletleri',
    url: 'https://data.ibb.gov.tr/dataset/sehir-tuvaletleri-veri-seti',
    displayUrl: 'data.ibb.gov.tr',
    description: 'İstanbul şehir tuvaletlerinin konumları, hizmet yerleri ve kayıtlı durumları',
    official: true,
  },
  metroIstanbul: {
    name: 'Metro İstanbul',
    url: 'https://www.metro.istanbul/',
    displayUrl: 'metro.istanbul',
    description: 'Raylı sistem hatları, istasyonlar ve hizmet duyuruları',
    official: true,
  },
  ispark: {
    name: 'İSPARK',
    url: 'https://ispark.istanbul/',
    displayUrl: 'ispark.istanbul',
    description: 'Otopark konumu, kapasitesi, doluluk ve ücret bilgileri',
    official: true,
  },
  ibbMinibus: {
    name: 'İBB Minibüsüm Nerede?',
    url: 'https://application2.ibb.gov.tr/tulasim/MinibusumNerede.aspx',
    displayUrl: 'application2.ibb.gov.tr',
    description: 'Minibüs ve taksi dolmuş hatları ile güzergâh bilgileri',
    official: true,
  },
  ibbMinibusFare: {
    name: 'İBB Minibüs Ücret Tarifesi',
    url: 'https://application2.ibb.gov.tr/tulasim/ucrettarife.aspx',
    displayUrl: 'application2.ibb.gov.tr',
    description: 'Minibüs ve taksi dolmuş ücret tarifeleri',
    official: true,
  },
  ibbCityMap: {
    name: 'İBB Şehir Haritası',
    url: 'https://sehirharitasi.ibb.gov.tr/',
    displayUrl: 'sehirharitasi.ibb.gov.tr',
    description: 'İlçe sınırları ve güzergâh geometrileri',
    official: true,
  },
  openChargeMap: {
    name: 'Open Charge Map',
    url: 'https://openchargemap.org/',
    displayUrl: 'openchargemap.org',
    description: 'Topluluk tarafından sağlanan elektrikli araç şarj noktaları',
    official: false,
  },
  googleMaps: {
    name: 'Google Maps',
    url: 'https://maps.google.com/',
    displayUrl: 'maps.google.com',
    description: 'Harita, yer arama ve yol tarifi hizmetleri',
    official: false,
  },
  openStreetMap: {
    name: 'OpenStreetMap',
    url: 'https://www.openstreetmap.org/copyright',
    displayUrl: 'openstreetmap.org',
    description: 'Açık harita altlığı ve coğrafi veriler',
    official: false,
  },
} as const;

export type DataSourceKey = keyof typeof DATA_SOURCES;

