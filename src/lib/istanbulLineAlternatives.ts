// These pages answer searches for former services. They are not timetable records.
export const lineAlternatives = [
  {
    code: '31K', route: 'Kuyumcukent – Şirinevler',
    summary: 'Kuyumcukent’ten Şirinevler’e gitmek için 31K yerine 82 veya HT11’e binebilirsiniz. İki hat da Şirinevler’den geçiyor.',
    steps: [
      { label: '82 ile Şirinevler', href: '/otobus-hatlari/82', detail: 'Kuyumcukent’te Eminönü yönüne binin. Şirinevler durağında inin. Otobüs buradan sonra Eminönü’ne devam eder.' },
      { label: 'HT11 ile Şirinevler', href: '/otobus-hatlari/ht11', detail: 'Giyimkent yönündeki aracı seçin. Şirinevler’de inecekseniz Giyimkent’e kadar gitmeniz gerekmez.' },
    ],
    back: 'Şirinevler’den dönerken aracın önünde Kuyumcukent yazdığını kontrol edin. İki hattın da dönüş yönündeki durak listesine bakın.',
    source: 'https://www.iett.istanbul/Announcement/Detail/2887',
  },
  {
    code: '39D', route: 'Yeşilpınar – Yenikapı',
    summary: 'İETT, 39D hattını 24 Haziran 2024’te Alibeyköy entegrasyonu kapsamında kapattı. Yeşilpınar’dan Yenikapı’ya TM11 ve 50Y ile gidebilirsiniz.',
    steps: [
      { label: 'Yeşilpınar’dan TM11', href: '/otobus-hatlari/tm11', detail: 'Alibeyköy Metro yönüne binin. Aktarma için Alibeyköy Metro’da inerek 50Y’nin kalkış peronuna geçin.' },
      { label: 'Alibeyköy Metro’dan 50Y', href: '/otobus-hatlari/50y', detail: 'Yenikapı Etkinlik Alanı yönüne binin. Marmaray’a geçecekseniz Yenikapı Marmaray durağında inin. Etkinlik alanı için son durağa kadar devam edin.' },
    ],
    back: 'Yenikapı’dan Alibeyköy Metro yönündeki 50Y’ye binin. Alibeyköy’de Yeşilpınar yönündeki TM11’e geçin. Akşam dönüşünde iki hattın da son seferini kontrol edin.',
    source: 'https://iett.istanbul/Announcement/Detail/2801',
  },
  {
    code: '49Z', route: 'Yeşilpınar – Zincirlikuyu Metrobüs',
    summary: 'İETT, 49Z yerine Alibeyköy aktarması için TM11’i öneriyor. Zincirlikuyu’ya devam etmek için Alibeyköy Metro’da 50Z’ye geçebilirsiniz.',
    steps: [
      { label: 'Yeşilpınar’dan TM11', href: '/otobus-hatlari/tm11', detail: 'Alibeyköy Metro yönüne binin. Bu otobüs yolculuğun ilk bölümünü karşılar. Zincirlikuyu için aktarma yapın.' },
      { label: 'Alibeyköy Metro’dan 50Z', href: '/otobus-hatlari/50z', detail: 'Zincirlikuyu Metrobüs yönünü seçin. Metrobüse geçmek için durak listesinde Zincirlikuyu Metrobüs adını takip edin.' },
    ],
    back: 'Zincirlikuyu’dan dönüşte önce 50Z ile Alibeyköy Metro’ya gidin. Ardından Yeşilpınar yönündeki TM11’e binin. Her iki hattın dönüş saatlerine ayrı ayrı bakın.',
    source: 'https://iett.istanbul/Announcement/Detail/3096',
  },
  {
    code: '82S', route: 'Yenibosna Metro – İkitelli OSB / Metrokent',
    summary: 'İETT’nin yaz tarifesinde kapanan hatlar arasında yer alan 82S için güncel sefer görünmüyor. Yenibosna’dan İkitelli Sanayi’ye M9 ile, Metrokent’e M9 ve M3 ile ulaşabilirsiniz.',
    steps: [
      { label: 'Yenibosna’dan M9', href: '/rayli-sistemler/M9', detail: 'Olimpiyat yönüne binin ve İkitelli Sanayi istasyonunda inin. Sanayi bölgesindeki adresiniz için son yürüyüşü veya yerel bağlantıyı haritadan kontrol edin.' },
      { label: 'Metrokent için M3 aktarması', href: '/rayli-sistemler/M3', detail: 'İkitelli Sanayi’de M3 tabelalarını izleyin. Kayaşehir Merkez yönüne binip Başakşehir-Metrokent istasyonunda inin.' },
    ],
    back: 'Metrokent’ten M3 ile Bakırköy Sahil yönüne gidin. İkitelli Sanayi’de Ataköy yönündeki M9’a geçin ve Yenibosna’da inin.',
    source: 'https://iett.istanbul/Announcement/Detail/2807',
  },
];

export function alternativeForLine(code: string) {
  return lineAlternatives.find(item => item.code === code);
}
