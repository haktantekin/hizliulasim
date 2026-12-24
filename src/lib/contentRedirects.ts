// Exact paths only. The old categories also contain unrelated and still-valid pages.
const contentRedirects = new Map<string, string>([
  ['/blog/ilceler/camlicaya-nasil-gidilir', '/ulasim-rehberi/korular/camlica-tepesine-nasil-gidilir'],
  ['/blog/iletisim', '/iletisim'],
  ['/deniz-ulasimi/136t', '/otobus-hatlari/136t'],
  ['/deniz-ulasimi/25s2', '/otobus-hatlari/25s2'],
  ['/deniz-ulasimi/36g', '/otobus-hatlari/36g'],
  ['/deniz-ulasimi/402', '/otobus-hatlari/402'],
  ['/deniz-ulasimi/deniz-ulasimi/u2', '/otobus-hatlari/u2'],
  ['/deniz-ulasimi/deniz-ulasimi/um60', '/otobus-hatlari/um60'],
  ['/deniz-ulasimi/deniz-ulasimi/um61', '/otobus-hatlari/um61'],
  ['/deniz-ulasimi/sm4', '/otobus-hatlari/sm4'],
  ['/deniz-ulasimi/um11', '/otobus-hatlari/um11'],
  ['/deniz-ulasimi/um36', '/otobus-hatlari/um36'],
  ['/deniz-ulasimi/um61', '/otobus-hatlari/um61'],
  ['/ne-kadar-yakar/ne-kadar-yakar', '/ne-kadar-yakar'],
  [
    '/ne-kadar-yakar/ne-kadar-yakar/1-6-benzinli-arac-kmde-ne-yakar',
    '/ne-kadar-yakar/1-6-benzinli-arac-kmde-ne-yakar',
  ],
  ['/saat-bilgileri/ankara-eskisehir-hizli-tren-saatleri', '/saat-bilgileri/eskisehir-ankara-hizli-tren-saatleri'],
  ['/saat-bilgileri/aydin-izmir-tren-saatleri', '/saat-bilgileri/aydin-izmir'],
  ['/saat-bilgileri/polatli-sincan-tren-saatleri', '/saat-bilgileri/polatli-sincan'],
  ['/saat-bilgileri/saat-bilgileri/adana-ceyhan-tren-saatleri', '/saat-bilgileri/adana-ceyhan-tren-saatleri'],
  ['/saat-bilgileri/saat-bilgileri/halkali-catalca-tren-saatleri', '/saat-bilgileri/halkali-catalca-tren-saatleri'],
  ['/ulasim-rehberi/alibeykoy-metro-istasyonu', '/ulasim-rehberi/ulasim-yapilari/alibeykoy-metro-istasyonu'],
  ['/ulasim-rehberi/ilceler/edirne', '/ulasim-rehberi/iller/edirne'],
  ['/ulasim-rehberi/kapikule-sinir-kapisi', '/ulasim-rehberi/ulasim-yapilari/kapikule-sinir-kapisi'],
  ['/ulasim-rehberi/kartal-metro-istasyonu', '/ulasim-rehberi/ulasim-yapilari/kartal-metro-istasyonu'],
  ['/ulasim-rehberi/mekanlar/kuyumcukent', '/ulasim-rehberi/avmler/kuyumcukent'],
  ['/ulasim-rehberi/pazarkule-sinir-kapisi', '/ulasim-rehberi/ulasim-yapilari/pazarkule-sinir-kapisi'],
  ['/ulasim-rehberi/saat-bilgileri/adana-dortyol-tren-saatleri', '/saat-bilgileri/adana-dortyol-tren-saatleri'],
  [
    '/ulasim-rehberi/saat-bilgileri/balikesir-akhisar-tren-saatleri',
    '/saat-bilgileri/balikesir-akhisar-tren-saatleri',
  ],
  [
    '/ulasim-rehberi/saat-bilgileri/bodrum-havaalani-servis-saatleri',
    '/saat-bilgileri/bodrum-havaalani-servis-saatleri',
  ],
  ['/ulasim-rehberi/saat-bilgileri/havas-servis-saatleri', '/saat-bilgileri/havas-servis-saatleri'],
  [
    '/ulasim-rehberi/saat-bilgileri/horsunlu-denizli-tren-saatleri',
    '/saat-bilgileri/horsunlu-denizli-tren-saatleri',
  ],
  [
    '/ulasim-rehberi/saat-bilgileri/paket-servis-saat-kaca-kadar-acik',
    '/saat-bilgileri/paket-servis-saat-kaca-kadar-acik',
  ],
  [
    '/ulasim-rehberi/sinema-tiyatrolar/cemil-topuzlu-acikhava-tiyatrosu-nasil-gidilir',
    '/ulasim-rehberi/sinema-tiyatrolar/harbiye-cemil-topuzlu-acikhava',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/academic-hospital-nasil-gidilir',
    '/ulasim-rehberi/hastaneler/academic-hospital-nasil-gidilir',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/altinkoy-acik-hava-muzesi-nasil-gidilir',
    '/ulasim-rehberi/muzeler/altinkoy-acik-hava-muzesi-nasil-gidilir',
  ],
  ['/ulasim-rehberi/ulasim-rehberi/avcilar-metrobus', '/ulasim-rehberi/ulasim-yapilari/avcilar-metrobus'],
  [
    '/ulasim-rehberi/ulasim-rehberi/ayrilik-cesmesi-marmaray-istasyonu',
    '/ulasim-rehberi/ulasim-yapilari/ayrilik-cesmesi-marmaray-istasyonu',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/basaksehir-devlet-hastanesi',
    '/ulasim-rehberi/hastaneler/basaksehir-devlet-hastanesi',
  ],
  ['/ulasim-rehberi/ulasim-rehberi/besiktas-kaymakamligi', '/ulasim-rehberi/resmi-daireler/besiktas-kaymakamligi'],
  [
    '/ulasim-rehberi/ulasim-rehberi/beykoz-korusu-sosyal-tesisleri',
    '/ulasim-rehberi/sosyal-tesisler/beykoz-korusu-sosyal-tesisleri',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/burhan-felek-spor-salonu-nasil-gidilir',
    '/ulasim-rehberi/etkinlik-dugun-balo-salonlari/burhan-felek-spor-salonu-nasil-gidilir',
  ],
  ['/ulasim-rehberi/ulasim-rehberi/buyuk-camlica-korusu', '/ulasim-rehberi/korular/buyuk-camlica-korusu'],
  ['/ulasim-rehberi/ulasim-rehberi/buyuk-mecidiye-camii', '/ulasim-rehberi/camiler/buyuk-mecidiye-camii'],
  [
    '/ulasim-rehberi/ulasim-rehberi/camlica-tepesine-nasil-gidilir',
    '/ulasim-rehberi/korular/camlica-tepesine-nasil-gidilir',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/erenkoy-ruh-ve-sinir-hastaliklari-hastanesine-nasil-gidilir',
    '/ulasim-rehberi/hastaneler/erenkoy-ruh-ve-sinir-hastaliklari-hastanesine-nasil-gidilir',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/espressolab-merter-nasil-gidilir',
    '/ulasim-rehberi/mekanlar/espressolab-merter-nasil-gidilir',
  ],
  ['/ulasim-rehberi/ulasim-rehberi/fatih-camii', '/ulasim-rehberi/camiler/fatih-camii'],
  [
    '/ulasim-rehberi/ulasim-rehberi/fatih-kaymakamligi-yol-tarifi',
    '/ulasim-rehberi/resmi-daireler/fatih-kaymakamligi-yol-tarifi',
  ],
  ['/ulasim-rehberi/ulasim-rehberi/forum-istanbul', '/ulasim-rehberi/avmler/forum-istanbul'],
  [
    '/ulasim-rehberi/ulasim-rehberi/halis-kurtca-kultur-merkezi',
    '/ulasim-rehberi/sosyal-tesisler/halis-kurtca-kultur-merkezi',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/halkali-marmaray-istasyonu',
    '/ulasim-rehberi/ulasim-yapilari/halkali-marmaray-istasyonu',
  ],
  ['/ulasim-rehberi/ulasim-rehberi/ibb-sarachane', '/ulasim-rehberi/resmi-daireler/ibb-sarachane'],
  ['/ulasim-rehberi/ulasim-rehberi/karlitepe-mesire-alani', '/ulasim-rehberi/korular/karlitepe-mesire-alani'],
  ['/ulasim-rehberi/ulasim-rehberi/metrocity-avm', '/ulasim-rehberi/avmler/metrocity-avm'],
  ['/ulasim-rehberi/ulasim-rehberi/pendik-yht-gari', '/ulasim-rehberi/ulasim-yapilari/pendik-yht-gari'],
  ['/ulasim-rehberi/ulasim-rehberi/polonezkoy-tabiat-parki', '/ulasim-rehberi/korular/polonezkoy-tabiat-parki'],
  ['/ulasim-rehberi/ulasim-rehberi/selimiye-kislasi', '/ulasim-rehberi/askeriye/selimiye-kislasi'],
  [
    '/ulasim-rehberi/ulasim-rehberi/sirkeci-marmaray-istasyonu',
    '/ulasim-rehberi/ulasim-yapilari/sirkeci-marmaray-istasyonu',
  ],
  [
    '/ulasim-rehberi/ulasim-rehberi/sogutlucesme-marmaray-istasyonu',
    '/ulasim-rehberi/ulasim-yapilari/sogutlucesme-marmaray-istasyonu',
  ],
  ['/ulasim-rehberi/ulasim-rehberi/suleymaniye-camii', '/ulasim-rehberi/camiler/suleymaniye-camii'],
  [
    '/ulasim-rehberi/ulasim-rehberi/yenikapi-marmaray-istasyonu',
    '/ulasim-rehberi/ulasim-yapilari/yenikapi-marmaray-istasyonu',
  ],
  [
    '/ulasim-rehberi/ulasim-yapilari/aktas-sinir-kapisi-yol-tarifi',
    '/ulasim-rehberi/ilceler/aktas-sinir-kapisi-yol-tarifi',
  ],
  ['/ulasim-rehberi/ulasim-yapilari/balikli-gol-yol-tarifi', '/ulasim-rehberi/goller/balikli-gol-yol-tarifi'],
  ['/ulasim-rehberi/ulasim-yapilari/beyoglu-sinemasi', '/ulasim-rehberi/sinema-tiyatrolar/beyoglu-sinemasi'],
  ['/ulasim-rehberi/ulasim-yapilari/buyuk-mecidiye-camii', '/ulasim-rehberi/camiler/buyuk-mecidiye-camii'],
  [
    '/ulasim-rehberi/ulasim-yapilari/cemil-topuzlu-acikhava-tiyatrosu-nasil-gidilir',
    '/ulasim-rehberi/sinema-tiyatrolar/harbiye-cemil-topuzlu-acikhava',
  ],
  ['/ulasim-rehberi/ulasim-yapilari/cevahir-avm', '/ulasim-rehberi/avmler/cevahir-avm'],
  ['/ulasim-rehberi/ulasim-yapilari/emirgan-korusu', '/ulasim-rehberi/korular/emirgan-korusu'],
  [
    '/ulasim-rehberi/ulasim-yapilari/erenkoy-ruh-ve-sinir-hastaliklari-hastanesine-nasil-gidilir',
    '/ulasim-rehberi/hastaneler/erenkoy-ruh-ve-sinir-hastaliklari-hastanesine-nasil-gidilir',
  ],
  ['/ulasim-rehberi/ulasim-yapilari/fatih-camii', '/ulasim-rehberi/camiler/fatih-camii'],
  ['/ulasim-rehberi/ulasim-yapilari/habur', '/ulasim-rehberi/ilceler/habur'],
  ['/ulasim-rehberi/ulasim-yapilari/istanbul-havalimani', '/ulasim-rehberi/havalimanlari/istanbul-havalimani'],
  [
    '/ulasim-rehberi/ulasim-yapilari/kadikoy-19-mayis-mahallesi',
    '/ulasim-rehberi/ilceler/kadikoy-19-mayis-mahallesi',
  ],
  [
    '/ulasim-rehberi/ulasim-yapilari/mecidiyekoy-metrobus-duragi',
    '/ulasim-rehberi/ulasim-yapilari/mecidiyekoy-metrobus',
  ],
  ['/ulasim-rehberi/ulasim-yapilari/sureyya-operasi', '/ulasim-rehberi/sinema-tiyatrolar/sureyya-operasi'],
  ['/ulasim-rehberi/ulasim-yapilari/trump-avm', '/ulasim-rehberi/avmler/trump-avm'],
]);

export function getContentRedirect(pathname: string): string | undefined {
  return contentRedirects.get(pathname.replace(/\/+$/, '').toLowerCase());
}
