# Nöbetçi Eczaneler CMS modülü

## 81 il için nöbet ve konum aktarımı

Canlı kurulumda ulusal eklentinin ana dosyası ve aynı adlı alt dizin birlikte
<code>wp-content/plugins/hizliulasim-national-pharmacies/</code> altında yer alır.
Kaynak dosyalar bu depodaki <code>wordpress/mu-plugins/</code> dizinindedir.

* <code>hu_national_pharmacy_batch</code> iki dakikada bir sıradaki illerin nöbet listesini kontrol eder.
* <code>hu_national_pharmacy_coordinates</code> dakikada bir tek ilde en fazla sekiz eksik konumu
  [TİTCK harita ayrıntılarıyla](https://www.turkiye.gov.tr/saglik-titck-nobetci-eczane-sorgulama) karşılaştırır.
  İki görev de WP-Cron üzerinden çalışır. Ziyaretçi isteklerinde dışarıya sorgu yapılmaz.
* Konum doğrulanamazsa kayıt listede kalır. Eksik ayrıntılar üç saat sonra tekrar kontrol edilir.
  Bağlantı hatasında ilgili il için en az 15 dakika beklenir. İstek sınırı durumunda konum görevi
  tüm illerde duraklar ve kaynağın bildirdiği daha uzun bekleme süresine uyar.
* Sonuçlar <code>hu_national_pharmacy_pins</code> seçeneğinde nöbet bazında tutulur.
  [Ulusal API](https://cms.hizliulasim.com/wp-json/hizliulasim/v1/national-duty-pharmacies) doğrulanan
  konumların kaynağını <code>pinSource</code> alanında <code>titck</code> olarak döndürür.

Ulusal aktarım ve konum testlerini <code>php wordpress/tests/national-pharmacies.test.php</code> ile çalıştırabilirsiniz.

## Manuel kayıtlar ve İstanbul yedeği

Canlı CMS, `cmshizliulasim` temasının `functions.php` dosyası üzerinden yüklenir.

1. `nobetci-eczaneler.php` ve `nobetci-eczane-aktarimi.php` dosyalarını `wp-content/themes/cmshizliulasim/` dizinine yükleyin.
2. Temanın mevcut `functions.php` dosyasında aşağıdaki yükleme bloğunu kontrol edin. Gerekiyorsa iki modülü yükledikten sonra bu bloğu ekleyin.

```php
$nobetci_eczaneler_path = get_template_directory() . '/nobetci-eczaneler.php';
if (is_readable($nobetci_eczaneler_path)) {
    require_once $nobetci_eczaneler_path;
    $nobetci_eczane_aktarimi_path = get_template_directory() . '/nobetci-eczane-aktarimi.php';
    if (is_readable($nobetci_eczane_aktarimi_path)) {
        require_once $nobetci_eczane_aktarimi_path;
    }
}
```

Depodaki `mu-plugins/hizliulasim-duty-pharmacies.php`, tema dosyasını düzenleme olanağı bulunmayan kurulumlar için bir alternatiftir. O kurulumlarda iki modülden sonra `wp-content/mu-plugins/` dizinine yüklenir.

## İlk aktarım ve kontrol

WordPress yönetim panelinde **Nöbetçi Eczaneler → Otomatik Aktarım → Şimdi Güncelle** işlemini çalıştırın. [CMS eczane API’sinde](https://cms.hizliulasim.com/wp-json/hizliulasim/v1/duty-pharmacies) `automaticStatus` değerinin `available` olduğunu ve kayıt listesinin geldiğini doğrulayın.

Bu adres `404 rest_no_route` döndürüp yanıtta `X-LiteSpeed-Cache: hit` görünüyorsa, tek kullanımlık bir sorgu parametresiyle tekrar kontrol edin. Sorgu parametreli istek `200` dönerse **LiteSpeed Cache → Araçlar → Boşaltma → Şuna göre boşalt… → Adres** alanına `/wp-json/hizliulasim/v1/duty-pharmacies` yazın. **Boşaltılacaklar listesi** düğmesine basıp sorgu parametresiz adresi yeniden kontrol edin. [LiteSpeed belgeleri](https://docs.litespeedtech.com/lscache/lscwp/toolbox/#purge-by)

İsteğe bağlı adres eşleştirme için `HIZLIULASIM_PHARMACY_MAPBOX_TOKEN` değerini CMS sunucusunda tanımlayın.

## Yerel PHP testi

```sh
php wordpress/tests/nobetci-eczaneler.test.php
```

## Analytics

1. `mu-plugins/hizliulasim-anonymous-analytics.php` dosyasını CMS'te `wp-content/mu-plugins/` dizinine yükleyin veya `hizliulasim-anonymous-analytics` klasörüyle ZIP paketine alıp WordPress Eklentiler ekranından kurarak etkinleştirin. Tek bir kurulum yöntemi kullanın.
2. Web ve CMS, mevcut ortak yeniden doğrulama anahtarından sayaca özel bir anahtar türetir. Ayrı bir anahtar kullanılacaksa web sunucusunda `ANONYMOUS_ANALYTICS_SECRET` ve CMS sunucusunda aynı ortam değişkeni veya `HIZLIULASIM_ANONYMOUS_ANALYTICS_SECRET` sabiti tanımlanır. Anahtarı repoya eklemeyin.
3. Web uygulamasını sunucu ayarları tanımlandıktan sonra derleyin. WordPress adresi için mevcut `NEXT_PUBLIC_WP_API_URL` ayarı kullanılır.
4. WordPress yönetim menüsünde **Analytics** sayfasını açın. Şu anda, son 5 dakika ve son 30 dakika kartlarında ilgili sayfalar listelenir. Kartlar ve altlarındaki grafik, panel açıkken 5 saniyede bir yenilenir. Tarih seçerek o günün sayfa dökümüne bakabilirsiniz.
5. **URL bazında günlük trafik** alanına tam adresi veya sayfa yolunu girin. Ana sayfa için `/` kullanın. Canlı trafik ve günlük sayfa dökümündeki adresler de aynı raporu açar. Sorgu parametreleri ve bağlantıdaki `#` sonrası hesaba katılmaz. **Gün gün göster** seçilen sayfanın günlük tekil oturumlarını en yeni tarihten başlayarak listeler. İlk seçim son 30 gündür. Arşiv dahil tek seferde 366 güne kadar sorgulayabilirsiniz. Siteye kayıt gelen bir günde bu sayfa ziyaret edilmediyse 0, sitenin tamamı için kayıt yoksa — görünür.
6. **Bot trafiği** bölümünde son 30 dakikada istek gönderen en güncel 10 bot ve sayfa eşleşmesi görünür. **Günlük bot trafiği** seçilen günün toplam istek sayısını, botlara göre dağılımını ve en çok istek alan 10 sayfayı gösterir. Bu istekler ziyaretçi sayılarına, kaynaklara, URL geçmişine ve Excel raporlarına girmez.
7. **Şüpheli trafik** son 30 dakikada etkin olan şüpheli oturumların ve doğrulanmış botların son açık sayfalarını gösterir. Kartlarda her zaman aralığı için ziyaretçi sayısı ve hariç tutulan oturum sayısı ayrı görünür. **Günlük şüpheli trafik** seçilen günün kontrol sonuçlarını ve hariç tutulan oturumların ziyaret ettiği tüm sayfaları listeler. Bir oturum aynı gün birden çok sayfa ziyaret edebildiği için sayfa satırlarını toplamak tekil oturum sayısını vermez. Günlük ve aylık ülke tabloları başlıklarından açılır.

### BotID Basic ile ziyaretçi sayımı

Önce Analytics eklentisini 1.14.0 sürümüne güncelleyin ve ardından web uygulamasını Vercel'e yayımlayın. Vercel üretim ortamında OIDC erişimini ve ziyaret sonrası günlük rapora bir sonuç geldiğini doğrulayın. Ücretli Deep Analysis kullanılmaz. [Vercel BotID kurulumu](https://vercel.com/docs/botid/get-started)

Başarıyla kaydedilen herkese açık bir sayfa için tarayıcı ayrı bir `POST /api/analytics/traffic-check` isteği yapar. Aynı belge ve oturum için günde bir kez dener. Canlılık bildirimleri kontrol başlatmaz. BotID yanıtını yalnızca sunucu değerlendirir. CMS aynı gün sayılmış bir oturumla eşleşen sonucu saklar. Aynı oturumda birden çok kontrol varsa şüpheli sonucu önceliklidir. Sonra doğrulanmış bot, şüphe saptanmadı ve sonuçlanmadı sırası izlenir.

Şüpheli oturumlar ve doğrulanmış botlar canlı kartlardan, grafikten, günlük ve aylık toplam ve arşivlerden, 7 ve 30 günlük sayılardan, sayfa, kaynak ve ülke raporlarından ve dışa aktarımdan çıkarılır. Sonuç geldiğinde aynı günün önceki ziyaretleri de ayrılır. Sonuç gelene kadar oturum ziyaretçi görünür. Sonuçsuz veya kontrolsüz kayıtlar ziyaretçi sayılır. Kontroller siteye erişimi etkilemez.

Kontrol sonucu, tarih ve geçici kodun özeti 30 gün tutulur. Sayım dışı işaretler, ilgili ayın tekil toplamları hesaplanıp oturum ayrıntıları silinene kadar korunur. Arşivleme başarısız olursa bir sonraki saatlik denemede bu kayıtlar tekrar ziyaretçi sayılmaz. Kontrolü bulunmayan eski oturumlar ve ayrıntıları silinmiş arşivler geriye dönük sınıflandırılamaz.

Web uygulaması ilk kontrolü beklerken etkileşim bildirimlerini en çok 15 saniye bekletir. Şüpheli veya doğrulanmış bot sonucunda tarayıcı, açık belgedeki hareket, toplu etkileşim, harita tıklaması ve tercih istatistiklerini göndermez. Tercihlerin kaydedilmesi ve hareket izni geri çekilince yapılan silme işlemi bu karardan bağımsızdır. Özetlere tanımlayıcı eklenmez. Önceden birleştirilmiş özetlerden sonradan tek bir ziyaretin payı çıkarılamaz.

### Kendini bot olarak tanıtan araçlar

Web sunucusu herkese açık sayfalara gelen belge isteklerini (GET) yanıt oluşmadan önce değerlendirir. Tanınan botların JavaScript ile gönderdiği ek bildirimleri saymaz. Sınıflandırma istekte bildirilen `User-Agent` bilgisine dayanır. Bot kimliği doğrulanmaz ve önceki kayıtlar geriye dönük ayrıştırılamaz. İlk bot isteğinde oluşan ayrı tablo yalnızca İstanbul tarihini, bot grubunu, sorgu parametreleri çıkarılmış sayfa yolunu, istek sayısını ve son istek zamanını saklar.

### Oturum ölçümü

Desteklenen tarayıcılarda siteye açık sekmeler bellekteki bir geçici oturum kodunu paylaşır. Bu paylaşımı desteklemeyen tarayıcılarda kod sekmeye özgüdür. Canlı listede bir oturum son etkin olduğu sayfaya yazılır. Günlük sayfa dökümünde oturum aynı sayfaya kaç kez girerse girsin bir kez sayılır. Genel 7 ve 30 günlük sayılar, günlük veya sayfa toplamlarını toplamak yerine seçili dönemdeki farklı oturumları sayar.

Günlük ve aylık kaynak dökümleri, oturum başına bir kaynak kategorisi gösterir. Kaynak adresi saklanmaz. Kategori bildirilmeyen oturumlar **Kaynak kaydedilmedi** altında görünür.

Günlük ülke tablosu Vercel'in ülke kodunu gün içinde oturum başına bir kez sayar. IP adresi WordPress'e gönderilmez. Ülke kodu eksik oturumlar **Ülke bilinmiyor** altında yer alır. Her iki Excel raporu günlük ülke ve trafik kaynağı dağılımını içerir. Aylık raporda her oturumun ay içindeki ilk bilinen ülkesi ve kaynağı kullanılır. Tamamlanan ayların günlük ve aylık dökümleri, ayrıntılı oturum kayıtları temizlenmeden önce toplam olarak arşivlenir.

Canlı sayfa bilgisi zaman penceresi sonunda rapordan çıkar. WordPress'in saatlik görevi eski canlı kayıtları ve 30 günlük pencerenin dışındaki oturum kayıtlarını siler. Tekil ölçüm, CMS eklentisi ve web güncellemesi birlikte çalışmaya başladığında veri alır.

Etkin sayfalar tabloları, URL'nin önünde o aralıkta sayfayı açık tutan oturumların bilinen ülke bayraklarını gösterir. Ülke, oturumun bugünkü kaydından veya gerekiyorsa dünkü kaydından alınır. [Flagpedia](https://flagpedia.net/download/images) görselleri eklentiyle birlikte sunulur.

### Canlı hareketler

`plugins/hizliulasim-activity` klasörünü kendi adıyla ZIP içine alın ve Hızlı Ulaşım Analytics ile birlikte etkinleştirin. Mevcut sayacın anahtarını ve açık sayfa listesini kullanır. WordPress’te **Analytics → Canlı Hareketler** yalnızca yönetici yetkisiyle açılır. Panel görünürken beş saniyede bir yenilenir.

Hareket bildirimi için **Gizlilik seçenekleri → Kullanım hareketleri** seçilir. Önceki harita tercihi bu izni vermez. Son 30 dakikadaki en güncel 80 sekme ve sekme başına en fazla 64 olay gösterilir. Hareketsizlik eşiği 30 saniyedir. Tek başına hareketsiz bir sekme bot olarak sınıflandırılmaz. Çerez ve hareket seçimleri oturumdan bağımsız günlük toplamlar olarak 30 gün tutulur. Eski kayıtların temizliği WordPress zamanlayıcısına bağlıdır.

Kontrolde, izin verilene kadar `/api/analytics/activity` adresine hareket gitmediğini doğrulayın. Bir sayfa kaydırıp bir iç bağlantıyı açın. Sekme koduna tıklayın ve geçmişi kontrol edin. Hareket iznini kapattığınızda sekmenin rapordan çıkması gerekir. Bu işlemler için Google Analytics veya harita izni gerekmez.

### Toplu etkileşimler

1.1.0 sürümüyle **Analytics → Toplu Etkileşimler** günlük sayfa türü toplamlarını gösterir. Önce WordPress eklentisini aynı klasör adıyla güncelleyin, ardından Next.js sürümünü yayımlayın. Ayrı tablo ilk kullanımda açılır. Birincil anahtar gün ve sayfa türüdür. Her özet doğrudan tek bir satıra eklenir. Günlük en az beş özet alan gruplar görünür. Özet sayısı tekil kişi sayısını vermez. Son 30 Türkiye takvim günü gösterilir. Daha eski satırları mevcut `hu_activity_cleanup` zamanlaması temizler.

İlk tercih penceresi kapandıktan sonra sekme bazlı izni olmayan tarayıcı, herkese açık sayfa değiştiğinde veya ilk defa gizlendiğinde bir kez `/api/analytics/aggregate` adresine gönderim yapar. Yalnızca grup, iki sayaç, kaydırma basamağı, iki yuvarlanmış süre ve etkileşim işareti kabul edilir. İstekleri günlüğe yazmayın ve oturumlarla eşleştirmeyin. Tercih bildirimi ve mevcut oturum sayacı ayrı çalışır. Güncel izin değiştiğinde gönderilmemiş özet atılır.

Kontrolde ret sonrasında sekme geçmişine kayıt düşmediğini, özetin 204 aldığını ve aynı türdeki beşinci özetten önce satır görünmediğini doğrulayın. İzin verildiğinde yalnızca sekme bazlı ölçüm çalışır. PHP kontrolleri için `php -n wordpress/tests/activity.test.php` ile `php -n wordpress/tests/aggregate.test.php` çalıştırılır.

## Kent Lokantaları

1. `mu-plugins/hizliulasim-city-restaurants.php` dosyasını CMS’te `wp-content/mu-plugins/` dizinine yükleyin veya eklenti ZIP paketini **Eklentiler** ekranından kurup etkinleştirin. Tek bir kurulum yöntemi kullanın. Aktarım PHP DOM uzantısını kullanır.
2. WordPress yönetim panelinde **Kent Lokantaları → Şimdi Güncelle** işlemini çalıştırın. Panel son başarılı aktarımın tarihini ve lokanta listesini gösterir.
3. `/wp-json/hizliulasim/v1/city-restaurants` adresinde `updatedAt` ve `restaurants` alanlarını kontrol edin. Web bu veriyi `/kent-lokantalari/istanbul` sayfasında gösterir. Sayfa artımlı olarak beş dakikada bir yenilenebilir.

CMS, [İBB’nin tesis dizinini](https://tesislerimiz.ibb.istanbul/kentlokantalari) WP-Cron ile günde iki kez kontrol eder. Aktarım başarısız olursa son başarılı liste saklanır ve panelde hata görünür. CMS’ten geçerli bir liste alınamazsa web depodaki doğrulanmış ilk listeyi gösterir.

## Metro İstanbul ekipmanları, İzmir raylı sistemleri ve vapur katalogları

WordPress'teki **Hızlı Ulaşım – Açık Ulaşım Verileri** eklentisi İzmir ve İstanbul kataloglarını birbirinden bağımsız olarak 12 saatte bir yeniler. **Araçlar → Açık Ulaşım Verileri** ekranında son başarılı aktarım, sonraki görev ve hata bilgisi görünür. Bir hata olursa 30 dakika sonra bir kez daha dener. Eksik paketlerde önceki katalog korunur. Elle güncelleme haftalık otobüs işini tetiklemez.

Eklenti kaynağı `wordpress/mu-plugins/hizliulasim-open-transit.php`. WordPress eklentisi olarak kurulumda ZIP içindeki yol `hizliulasim-open-transit/hizliulasim-open-transit.php` olmalıdır. Görevler WordPress zamanlayıcısına bağlıdır.

* İzmir, İZBAN ve metro istasyonlarını, metro sıklıklarını, tramvay yön, durak ve sıklıklarını, aktif İZDENİZ iskelelerini kapsar. İZBAN ve vapur seferleri ayrıca /api/izmir/sefer üzerinden sorgulanır.
* İstanbul, İBB'nin deniz hatları ve iskele GeoJSON dosyalarını birlikte okur. Güzergâh sayısı ile farklı hat adı sayısı ayrı tutulur.
* Web uygulaması `/wp-json/hizliulasim/v1/open-transit/{izmir,istanbul}` yanıtını doğrular. Sayfa derlemesinde bir yedeğin kalıcı olarak sunulmasını önlemek için sayfalar istekte oluşturulur. Sunucu veri önbelleği 15 dakikada bir yenilenebilir. Kaynak zamanı ve yedek kullanımı sayfanın veri kaynakları bölümünde gösterilir. CMS önbellek anahtarındaki zaman dilimi, eski REST sonuçlarının dönmesini sınırlar.
* Metro İstanbul ekipmanları tarayıcıdan doğrudan sorgulanır. /api/metro/ekipman eksik grupları tamamlamak için CMS üzerindeki `/open-transit/equipment` yedeğini kullanır. Yedek ihtiyaç olduğunda 120 saniyede bir kontrol edilir. Altı dakikayı dolduran veriler yeni bir kontrol gibi sunulmaz. Eksik gruplar için İBB servisi ve Metro İstanbul arıza tablosu sırayla denenir.

Testler için `php wordpress/tests/open-transit.test.php` ve `node --experimental-strip-types --test src/lib/openTransit.test.ts` çalıştırın.

## Haftalık otobüs güncellemesi ve İstanbul

**Araçlar → Haftalık Otobüs Verisi** ekranı, pazar 00.00’da (Türkiye saati) başlayan ortak görevi ve her ilin son aktarımını gösterir. **Yalnız İstanbul’u güncelle** seçeneği aynı İETT sürecini diğer illeri sıraya almadan çalıştırır. Panelden başlatılan görevler haftalık çalışma saatini değiştirmez.

Eklenti ZIP’inin `hizliulasim-bus-weekly/` kökünde `mu-plugins/hizliulasim-bus-weekly.php` ve aynı isimli alt dizindeki `iett.php`, `iett-source.php` ve `iett-storage.php` birlikte bulunur. İstanbul için ayrıca CMS temasındaki `transit-data/` modülleri, özel çalışma dizini ve PHP CLI gerekir.

Aktarım yazma denetimi yapar. İBB’nin seçili GTFS dosyalarının her biri tekrar indirilir. Dosya kümesi, kaynak kimlikleri, boyutlar ve SHA-256 özetleri etkin paketle aynıysa ve tarife geçerliyse İETT durak kataloğu yeniden alınır ve otobüs paketi mevcut ağdan oluşturulur. GTFS değişirse tam ağ aktarımı çalışır. İndirme hatası eşleşme sayılmaz. İlk başlatma hataları 30 dakika arayla en fazla iki kez tekrar denenir.

**Ulaşım Verisi** ekranında son eşitleme zamanını ve otobüs paketini birlikte kontrol edin. GTFS aynı kaldığında otobüs kaynak tarihi korunur ve değişen resmi durak kataloğu paket kimliğindeki `_stops_` bölümünü değiştirir.

Kota için yalnızca kullanım dışı, en az 48 saatlik İstanbul paketleri arşivlenir. Etkin ve önceki paketlerin yanı sıra bunların bağlı olduğu ağ sürümleri korunur. Yayın kilidi altında, her ZIP parçasındaki dosya içeriği ve boyutu sürüm bildirimine göre doğrulanır. Sadece doğrulanmış dosyalar arşive taşınır. İlk ve son görev adımları bu bakımı yapar. Bakım zaman sınırına ulaşırsa aynı İstanbul görevi kaldığı yerden devam eder.

Geri yükleme gerektiğinde ilgili veri dizinindeki `archives/<sürüm>/` altındaki numaralı ZIP parçalarını boş bir çalışma dizinine açın. İlk parça `manifest.json` dosyasını içerir. Dosyaları doğruladıktan sonra temanın yayın sürecini kullanın. Arşivler aynı sunucuda yer tutar. Barındırma kotasını izlemeye devam edin.

## İzmir Otobüs Hatları

1. Canlı CMS’te modül **Eklentiler** ekranından kurulur. WordPress ZIP paketinin `hizliulasim-eshot/` klasörüne `mu-plugins/hizliulasim-eshot.php` dosyasını ve yanındaki `hizliulasim-eshot/` alt dizinini koyup paketi yükleyin ve etkinleştirin. Alternatif olarak bu iki öğeyi `wp-content/mu-plugins/` altına yerleştirebilirsiniz. Kurulum yöntemlerinden birini kullanın. Aktarım PHP `ZipArchive` uzantısını kullanır.
2. WordPress panelinde **İzmir Otobüs Hatları → ESHOT verisini güncelle** düğmesiyle ilk aktarımı sıraya alın. İş tamamlandığında panel hat sayısını ve hazırlanan tarife aralığını gösterir. Sonraki aktarımlar WP-Cron üzerinden günde iki kez çalışır.
3. `/wp-content/uploads/hizliulasim-eshot/current.json` dosyasının ve işaret ettiği paketin erişilebilir olduğunu doğrulayın. Web bu paketi `/otobus-hatlari/izmir` altında okur. Yerel geliştirmede `ESHOT_STATIC_STORAGE_PATH` ile aynı paketin bir kopyası kullanılabilir.

Duraklar, güzergâhlar ve kalkış saatleri [GTFS paketinden](https://acikveri.bizizmir.com/tr/dataset/toplu-ulasim-gtfs-verileri) alınır. [ESHOT’un açık hat servisi](https://acikveri.bizizmir.com/tr/dataset/eshot-otobus-hat-listesi) erişilebilir olduğunda hat adları ve uç duraklar bu servisle tamamlanır. Yeni aktarım başarısız olursa web son doğrulanmış paketi kullanmaya devam eder.

## Eskişehir Otobüs Hatları

1. `mu-plugins/hizliulasim-eskisehir.php` dosyasını ve yanındaki `mu-plugins/hizliulasim-eskisehir/` klasörünü CMS’te `wp-content/mu-plugins/` altına birlikte yükleyin. Aktarım PHP DOM uzantısını kullanır.
2. WordPress’te **Eskişehir Otobüs Hatları → Eskişehir verisini güncelle** seçeneğiyle ilk aktarımı başlatın. Günlük WP-Cron görevi ve **Haftalık Otobüs Verisi** eklentisinin pazar günü Türkiye saatiyle 00.00’da başlayan ortak kuyruğu aynı aktarımı kullanır. Panelde sıradaki iki çalışmanın zamanı, haritalı hat ve güzergâh sayıları ile eşleşmeyen hatlar görünür.
3. `/wp-content/uploads/hizliulasim-eskisehir/current.json` ve işaret ettiği paketin erişilebilir olduğunu doğrulayın. Web `/otobus-hatlari/eskisehir` altında bu paketi okur. Yerelde `ESKISEHIR_STATIC_STORAGE_PATH` ile doğrulanmış bir paket kullanılabilir.

Hat renkleri, yönlere göre planlı kalkışlar, güzergâhlar ve sefer notları [Eskişehir Büyükşehir Belediyesi’nin yayımladığı tablolardan](https://www.eskisehir.bel.tr/otobus-saatleri) alınır. Siyah 11 ve Kırmızı 11, sırasıyla `11-siyah` ve `11-kirmizi` adreslerinde açılır. Aktarım başarısız olursa son doğrulanmış paket kullanılır.

Duraklar ve güzergâh çizimleri [belediyenin yolcu haritasından](https://nimbus.wialon.com/locator/4d5af2578d1f42adabc3165aa4456953) aktarım başına bir kez alınır. `maps.php` durakların çizgi üzerindeki sırasını doğrular. Numara, renk ve kalkış yönüyle eşleşen güzergâhları her hattın kendi JSON dosyasındaki `mapRoutes` alanına yazar. Gece ringlerinin adları ve özel hat kodları ayrıca eşleştirilir. Eşleşme yoksa yazılı güzergâh ve tarife korunur. Yeni aktarımda bu hatlar da tekrar aranır. Eski paketlerde alan yoksa iki 11 hattı yerleşik haritalarla açılır.

## Konya Otobüs Hatları

1. WordPress’e `hizliulasim-konya/` kökünden başlayan ZIP paketi kurun ve etkinleştirin. ZIP köküne `mu-plugins/hizliulasim-konya.php` dosyasını koyun. `mu-plugins/hizliulasim-eshot/import.php` dosyasını ZIP içinde `hizliulasim-konya/import.php` alt yoluna kopyalayın. MU kurulumu için aynı iki yolu `wp-content/mu-plugins/` altında kullanın. Aktarım PHP `ZipArchive` uzantısını kullanır.
2. **Konya Otobüs Hatları → Konya verisini güncelle** seçeneğiyle ilk aktarımı başlatın. Eklenti Konya’yı her pazar Türkiye saatiyle 00.00’da başlayan mevcut haftalık otobüs görevine kaydeder. Panel, aktarım zamanı ile belediyenin paket tarihini ayrı gösterir.
3. `/wp-content/uploads/hizliulasim-konya/current.json` ve işaret ettiği paketin erişilebilir olduğunu doğrulayın. Web `/otobus-hatlari/konya` altında bu paketi okur. Yerel geliştirmede `KONYA_STATIC_STORAGE_PATH` ile aynı paket denenebilir.

[Konya Açık Veri kataloğundaki GTFS paketinden](https://acikveri.konya.bel.tr/tr/dataset/toplu-tasima-gtfs-verileri) 14 günlük planlı tarife, duraklar ve güzergâh hazırlanır. Aktarım hatasında son doğrulanmış paket kullanılır. Daha yeni hat değişiklikleri [ATUS](https://atus.konya.bel.tr/atus/line-and-route) üzerinden görülebilir.

## Gaziantep Otobüs Hatları

1. WordPress eklenti ZIP’inin `hizliulasim-gaziantep/` köküne `mu-plugins/hizliulasim-gaziantep.php` dosyasını ve yanındaki `hizliulasim-gaziantep/` alt klasörünü koyun. İzmir ve Konya ile ortak olan `mu-plugins/hizliulasim-eshot/import.php` dosyasını bu alt klasöre kopyalayın. PHP ZipArchive ve **Haftalık Otobüs Verisi** etkin olmalıdır.
2. İlk aktarım için **Gaziantep Otobüs Hatları → Gaziantep verisini güncelle** düğmesini kullanın. Sonraki aktarımlar her pazar Türkiye saatiyle 00.00’da başlayan ortak kuyruğa girer. **Araçlar → Haftalık Otobüs Verisi** ekranı görev durumunu gösterir. Kaynak ve son deneme tarihleri Gaziantep panelinde ayrı görünür.
3. [Belediyenin GTFS paketindeki](https://acikveri.gaziantep.bel.tr/dataset/toplu-ulasim-gtfs-verileri) otobüs, tramvay ve Gaziray hatları, durakları, güzergâhları ve haftalık kalkış saatleri doğrulanır. Geçersiz takvim, eksik paket veya daha eski bir yayın mevcut veriyi değiştirmez. Aynı veri ve yayın tarihi için yeni sürüm oluşturulmaz.
4. Web, Markdown ve site haritası `/wp-content/uploads/hizliulasim-gaziantep/current.json` üzerinden aynı kaynağı okur. Erişim veya doğrulama hatasında önce `previous.json`, ardından uygulamanın içindeki yedek kullanılır. Yerel geliştirmede `GAZIANTEP_STATIC_STORAGE_PATH` ile eşdeğer klasör denenebilir. `scripts/open-data/gaziantep.py` yalnızca uygulamaya gömülü yedeği yeniler.

## Adana Otobüs Hatları

1. `mu-plugins/hizliulasim-adana.php` dosyasını ve yanındaki `mu-plugins/hizliulasim-adana/` dizinini CMS’te `wp-content/mu-plugins/` içine birlikte yerleştirin. WordPress Eklentiler ekranından kurmak için aynı dosyayı ve dizini `hizliulasim-adana/` köklü tek bir ZIP’e alın ve etkinleştirin.
2. **Adana Otobüs Hatları → Adana verisini güncelle** düğmesi ilk aktarımı başlatır. Aktarım yönleri sırayla işler ve ilerleme panelde görünür. Sonraki aktarımlar mevcut **Haftalık Otobüs Verisi** göreviyle her pazar Türkiye saatiyle 00.00’da sıraya alınır.
3. `/wp-content/uploads/hizliulasim-adana/current.json` ve işaret ettiği paketin HTTPS üzerinden erişilebilir olduğunu doğrulayın. Web `/otobus-hatlari/adana` altında bu paketi okur. Yerel geliştirmede `ADANA_STATIC_STORAGE_PATH` ile paketin yerel kopyası kullanılabilir.

Hat yönleri, hafta içi ve hafta sonu kalkışları, koordinatlı duraklar, belediyenin çizdiği güzergâhlar ve yayınlanan sefer notları [Adana Büyükşehir Belediyesi Ulaşım Bilgi Sistemi](https://ulasimbilgi.adana.bel.tr/Otobusler) üzerinden alınır. Panelde görünen tarih son başarılı aktarım zamanıdır. API paket genelinde yürürlük tarihi vermediği için tarifeler belediyenin hafta günü gruplarıyla sunulur. Hatalı bir aktarım mevcut doğrulanmış paketi değiştirmez.

## Favori İETT duraklarında yaklaşma bildirimi

1. `mu-plugins/hizliulasim-stop-alerts.php` dosyasını WordPress eklentisi olarak kurup etkinleştirin veya doğrudan `wp-content/mu-plugins` dizinine yerleştirin. Mevcut `jwt-auth-v2.php` hesap ve favori işlevlerini sağlamalıdır. Tablo ilk yetkili istekte oluşturulur. Kuralları ve bildirim aboneliklerini içeren bu tabloya yalnızca sunucular erişmelidir.
2. Canlı yolculuk paylaşımında olduğu gibi CMS ve web, mevcut yenileme anahtarından bu hizmete özel ayrı bir imza anahtarı türetir. İstek gövdesi imzalanır ve imza 60 saniye geçerlidir. İsteğe bağlı olarak her iki sunucuda aynı `HU_STOP_ALERT_SECRET` tanımlanabilir. Ayrı bir `CRON_SECRET` Vercel projesinde bulunmalıdır. Daha önce kurulmuş zamanlayıcı anahtarını koruyun.
3. Bir kez güvenli bir ortamda `web-push` paketinin `generateVAPIDKeys()` işleviyle bir anahtar çifti üretin. Web sunucusunda `STOP_ALERT_VAPID_PUBLIC_KEY` ve `STOP_ALERT_VAPID_PRIVATE_KEY` olarak saklayın. Gizli değerleri kaynak denetimine, istemciye veya isteklere ait günlüklere yazmayın. Özel anahtarı değiştirmek mevcut aboneliklerin yenilenmesini gerektirir.
4. HTTPS üzerinde web yayını sonrası Vercel zamanlayıcısında `/api/cron/stop-alerts` işinin dakikada bir çalıştığını doğrulayın. İş en fazla 150 kural alır, durağı bir turda yalnız bir kez sorgular. `deferred` alanı teslimat için ayrılan 35 saniyede başlanamayan işleri gösterir. Düzenli olarak 150 kayda ulaşılırsa kapasiteyi değerlendirin. Zamanlayıcı sonucu kişisel veri içermez.
5. Giriş yapılmış bir test hesabında favori bir duraktaki zilden hat ve eşik seçin. Web Push destekleniyorsa izin vererek sayfa kapalıyken teslimatı ve bildirimin durağa döndüğünü kontrol edin. İzin verilmezse otomatik kayıt yapılmaz. Sunucu anahtarları eksikse veya Web Push desteği yoksa yalnızca açık ekranda uyarı seçeneği çalışır.

Hafta içi kuralı, İstanbul saatinde başlangıç dahil ve bitiş hariç olmak üzere her araçta tetiklenir. Saat aralığı bildirim anı için geçerlidir. Tek seferlik kural bir başarılı gönderimden sonra veya 24 saatin sonunda silinir. Canlı İETT yanıtında araç kimliği bulunmadığı için hat, yön ve tahmini varıştaki değişim eşleştirilir. Aynı dakikaya denk gelen araçları ayırt etmek her zaman mümkün değildir. Tarifeli seferler ve sinyal sorunu işaretli kayıtlar bildirim üretmez.

Tarayıcı aboneliği yalnızca ilgili hesap, cihaz, durak ve hat için tutulur. Favoriyi silmek tüm cihazlarda o durağın sunucu kurallarını kaldırır. Çıkış, o tarayıcının aboneliğini sonlandırır. Açık ekran uyarıları hesap kimliğine göre cihazda saklanır ve yalnızca ilgili hesapla giriş yapıldığında çalışır. Yerel doğrulama için `node --experimental-strip-types --test src/lib/transit/stop-alerts.test.ts` ve PDO SQLite etkin PHP ile `php wordpress/tests/stop-alerts.test.php` komutlarını kullanın.
