import type { LinePageData } from './iett-page-data.ts';
import type { LineOverviewRow } from './line-overview.ts';

// Short, recognizable stops along each route. For a loop the two termini
// in the feed can be identical. Recheck the pair against each new timetable.
const landmarks = new Map<string, [string, string]>([
  ['1', ['Kirazlıtepe', 'Kadıköy']],
  ['3', ['Burhaniye', 'Kadıköy']],
  ['5', ['Akasya Konutları', 'Harem']],
  ['8', ['Akasya Konutları', 'Kadıköy']],
  ['11K', ['Kazım Karabekir', 'Bağlarbaşı']],
  ['11L', ['Esatpaşa', 'Harem']],
  ['13AB', ['Kısıklı', 'Bostancı']],
  ['14K', ['Kazım Karabekir', 'Kadıköy']],
  ['14KS', ['Sultanbeyli', 'Kozyatağı Metro']],
  ['14M', ['Kavacık', 'Kadıköy']],
  ['14T', ['Atatürk Mahallesi', 'Kozyatağı']],
  ['15KB', ['Kavacık', 'Bostancı Köprüsü']],
  ['15N', ['Kandilli', 'Üsküdar']],
  ['15S', ['Üsküdar', 'Yalnız Selvi']],
  ['15T', ['Tokatköy', 'Üsküdar']],
  ['15Z', ['Güzeltepe', 'Üsküdar']],
  ['19S', ['Yenidoğan', 'Kadıköy']],
  ['25S1', ['Hacıosman', 'Sarıyer Merkez']],
  ['25S2', ['Hacıosman', 'Sarıyer Merkez']],
  ['29', ['İstinye', 'Zincirlikuyu']],
  ['29A', ['Ata Caddesi', 'Zincirlikuyu']],
  ['29B', ['Fatih Sultan Mehmet', '4. Levent']],
  ['29GM', ['Gazeteciler Sitesi', 'Hacıosman']],
  ['29M2', ['Hacıosman', 'İstinye']],
  ['30M', ['Beşiktaş', 'Mecidiyeköy']],
  ['33ES', ['Giyimkent', 'Eminönü']],
  ['33M', ['Giyimkent', 'Mecidiyeköy']],
  ['33Y', ['Giyimkent', 'Eminönü']],
  ['34AS', ['Avcılar', 'Söğütlüçeşme']],
  ['34BZ', ['Beylikdüzü', 'Zincirlikuyu']],
  ['34C', ['Beylikdüzü', 'Cevizlibağ']],
  ['34Z', ['Zincirlikuyu', 'Söğütlüçeşme']],
  ['36AY', ['Taşoluk', 'Yenibosna Metro']],
  ['36YS', ['Yassıören', 'Arnavutköy']],
  ['38E', ['Gaziosmanpaşa', 'Eminönü']],
  ['38Z', ['Zübeyde Hanım', 'Aksaray']],
  ['41', ['Sinpaş', '4. Levent']],
  ['42K', ['Sarıyer', 'Kazım Karabekir']],
  ['42Z', ['Kazım Karabekir', 'Zincirlikuyu']],
  ['43R', ['Rumeli Hisarüstü', 'Kabataş']],
  ['48', ['Göktürk', 'Mecidiyeköy']],
  ['48C', ['Kemerburgaz', 'Çiftalan']],
  ['48K', ['Kemerburgaz', 'Oniki Evler']],
  ['48N', ['Emniyettepe', 'Taksim']],
  ['54KT', ['Kaptanpaşa', 'Harbiye']],
  ['55T', ['Gaziosmanpaşa', 'Harbiye']],
  ['57UL', ['Beşiktaş', 'Kuruçeşme Üstü']],
  ['58N', ['Fatih Sultan Mehmet', 'Kabataş']],
  ['58S', ['Levazım', 'Kabataş']],
  ['59K', ['Karayolları', 'Şişli']],
  ['59RH', ['Rumeli Hisarüstü', 'Hacıosman']],
  ['65A', ['Seyrantepe', 'Kağıthane']],
  ['66', ['Gülbağ', 'Eminönü']],
  ['70FE', ['Feriköy', 'Eminönü']],
  ['70FY', ['Feriköy', 'Yenikapı']],
  ['70KY', ['Kurtuluş', 'Yenikapı']],
  ['73', ['Kuyumcukent', 'Harbiye']],
  ['73B', ['Florya', 'Bakırköy']],
  ['74', ['Hilton Sitesi', 'Eminönü']],
  ['76A', ['Vaditepe', 'Yenikapı']],
  ['76GM', ['Su Ürünleri Hali', 'Beykent']],
  ['78E', ['Fenertepe', 'Kayabaşı Kiptaş']],
  ['79E', ['Kayabaşı Kiptaş', 'Eminönü']],
  ['79F', ['Kayaşehir', 'Yenibosna Metro']],
  ['79GE', ['Osmanlı Caddesi', 'Eminönü']],
  ['79Y', ['Kayabaşı Kiptaş', 'Yenibosna']],
  ['89C', ['İkitelli Garajı', 'Harbiye']],
  ['90', ['Draman', 'Eminönü']],
  ['97A', ['Basın Sitesi', 'Eminönü']],
  ['98TB', ['Fatih Mahallesi', 'Bakırköy']],
  ['122D', ['Atatürk Mahallesi', 'Mecidiyeköy']],
  ['129L', ['4. Levent', 'Bostancı Köprüsü']],
  ['130T', ['Aydınlı TOKİ', 'Deniz Harp Okulu']],
  ['132A', ['Sultanbeyli', 'Kartal']],
  ['132D', ['Kartal', 'Kurtdoğmuş']],
  ['132H', ['Pendik', 'Sabiha Gökçen']],
  ['141A', ['Kanuni Sultan Süleyman', 'Mehmet Akif Ersoy']],
  ['142F', ['Yeşilkent', 'Avcılar']],
  ['144B', ['Deliklikaya', 'Su Ürünleri Hali']],
  ['146B', ['Metrokent', 'Eminönü']],
  ['146M', ['Metrokent', 'Mecidiyeköy']],
  ['152', ['Hacıosman Metro', 'Kısırkaya']],
  ['300', ['Silivri', 'TÜYAP']],
  ['300D', ['Değirmenköy', 'TÜYAP']],
  ['320A', ['Battalgazi', 'Harem']],
  ['336A', ['Balaban', 'Mescid-i Selam']],
  ['402', ['Binkılıç', 'Çatalca']],
  ['522', ['Özyeğin Üniversitesi', 'Mecidiyeköy']],
  ['AND2K', ['Kurtköy', 'Uzunçayır']],
  ['BA-1', ['Araba Meydanı', 'Karadağ']],
  ['BA-4', ['Araba Meydanı', 'Nakibey Plajı']],
  ['BA-5', ['Araba Meydanı', 'Dilburnu']],
  ['BN1', ['Halkalı', 'Eminönü']],
  ['BU-1', ['Burgazada', 'Kalpazankaya']],
  ['HA-1', ['Düzayak', 'Burak Reis']],
  ['HA-2', ['Düzayak', 'Çam Limanı']],
  ['HA-3', ['Heybeliada', 'Değirmenburnu']],
  ['HA-7', ['Heybeliada', 'Akçakoca']],
  ['HT18', ['Hadımköy', 'Haramidere']],
  ['KA-2', ['Kınalıada', 'Halk Plajı']],
  ['KA-7', ['Kınalıada', 'Narçiçeği']],
  ['KM15', ['Pendik', 'Sultanbeyli']],
  ['KM17', ['Tuzla Emlak Konutları', 'Tavşantepe']],
  ['KM18', ['Kurtköy', 'Sabancı Üniversitesi']],
  ['KM23', ['Kavakpınar', 'Cevizli']],
  ['KM31', ['Kartal', 'Uğur Mumcu']],
  ['MK11', ['Olimpiyatköy', 'Kayaşehir']],
  ['MK16', ['Olimpiyatköy', 'Küçükçekmece']],
  ['MK19', ['Ayazma', 'Ziya Gökalp Metro']],
  ['MK49', ['Sultangazi', 'Gazi Mahallesi']],
  ['SG-1', ['Kadıköy', 'Sabiha Gökçen']],
  ['T2', ['Taksim', 'Tünel']],
]);

function key(name: string) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ı', 'i').replace(/[^a-z0-9]/g, '');
}

type SearchData = {
  stops: ReadonlyArray<Pick<LinePageData['stops'][number], 'DURAKADI' | 'YON'>>;
  schedules: ReadonlyArray<{ first: { SGUNTIPI: string } }>;
};

function dayLabel(schedules: SearchData['schedules']) {
  const days = new Set(schedules.map(({ first }) => first.SGUNTIPI));
  if (!days.has('C')) return 'Planlanan';
  if (days.has('I') && days.has('P')) return 'Hafta içi ve hafta sonu';
  if (days.has('I')) return 'Hafta içi ve cumartesi';
  return 'Hafta içi';
}

export function lineSearchCopy(code: string, data: SearchData | undefined,
  rows: ReadonlyArray<Pick<LineOverviewRow, 'direction' | 'count' | 'ring'>> = [],
  guide?: { route: string; minutes: number | null } | null) {
  if (guide && code === '34T' && guide.minutes !== null) {
    return {
      heading: 'Metrobüs Güzergâhı ve Süresi (' + guide.route + ')',
      description: 'İETT, 34T ' + guide.route + ' metrobüsü için tek yön süresini ' + guide.minutes
        + ' dakika olarak veriyor. Saatleri ve durakları resmî İETT bağlantısından kontrol edin.',
    };
  }
  if (guide && code === 'AND2S') {
    return {
      heading: 'Sarıgazi Otobüs Hattı ve Bilet Tarifesi',
      description: 'İETT, AND2S hattını ' + guide.route + ' adıyla listeliyor. Tek biletli tarife bilgisini inceleyin ve sefer saatleri için İETT sayfasına gidin.',
    };
  }
  const pair = landmarks.get(code);
  if (!data?.schedules.length || !pair || !rows.length) return;
  const [a, b] = pair.map(key);
  const stops = data.stops.map(stop => ({ name: key(stop.DURAKADI), direction: stop.YON }));
  const matched = rows.some(row => {
    const names = stops.filter(s => s.direction === row.direction).map(s => s.name);
    return names.some((name, i) => name.includes(a) && names.some((other, j) => i !== j && other.includes(b)));
  });
  if (!matched) return;

  const route = pair.join('–');
  const mode = code === 'T2' ? 'Tramvay' : code.startsWith('34') ? 'Metrobüs' : 'Otobüs';
  const subject = mode === 'Otobüs' ? 'Saatleri ve Durakları' : mode + ' Saatleri ve Durakları';
  const heading = subject.length + route.length + code.length > 58 ? 'Saatleri (' + route + ')' : subject + ' (' + route + ')';
  const ring = rows.find(row => row.ring);
  const outbound = rows.find(row => row.direction === 'D');
  const inbound = rows.find(row => row.direction === 'G');
  let counts = 'hattının ana güzergâhında ' + rows[0].count;
  if (ring) counts = 'ring seferinde ' + ring.count;
  else if (outbound && inbound) {
    counts = outbound.count === inbound.count ? 'hattında her iki yönde de ' + outbound.count
      : 'hattında gidişte ' + outbound.count + ', dönüşte ' + inbound.count;
  }
  const description = 'İETT ' + code + ' ' + route + ' ' + counts + ' durak var. '
    + dayLabel(data.schedules) + ' ' + mode.toLocaleLowerCase('tr-TR') + ' saatlerini ve durak sırasını inceleyin.';
  return { heading, description };
}
