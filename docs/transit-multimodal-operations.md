# Çok modlu toplu taşıma işletim notları

Bu belge Hızlı Ulaşım'ın yerel snapshot tabanlı yol tarifi akışını işletmek içindir. Kaynakların indirilmesi, snapshot'ın başarıyla oluşturulması, CMS tarafından yayınlanması, frontend'in paketi okuması ve tarayıcı kabulü birbirinden ayrı aşamalardır. Bir aşamanın başarılı olması sonraki aşamanın tamamlandığı anlamına gelmez.

## Güncel üretim durumu

- Yayındaki `current.json` hâlen şema v1 İETT snapshot'ını gösterebilir. Bu paket otobüs rotalarını sunar ve korunmalıdır.
- Frontend şema v1 ve v2 paketlerini birlikte okuyabilir. v1 aktifken `Tümü` filtresi mevcut İETT verisiyle otobüs rotası üretir; raylı sistem, Marmaray, vapur, minibüs ve teleferik varmış gibi gösterilmez.
- Şema v2 sözleşmesi, sağlayıcı kapsamı, transfer grafiği, karma rota araması, renkli harita ve sonuç sunumu uygulanmıştır.
- CMS'teki üretim eşitlemesi bugün yalnızca İETT sağlayıcısını `download`, `validate`, `normalize`, `merge` aşamalarından geçirir. Metro İstanbul, Marmaray, Şehir Hatları ve minibüs satırları, gerçek üretim girdileri kurulup doğrulanana kadar `pending` kalır.
- Eksik sağlayıcılarla kısmi veya sentetik v2 paket yayınlanmaz. Mevcut v1 pointer bu nedenle değiştirilmez.

## M2 ve A31 pilotu

Şimdi çık araması, v1 İETT paketinin yanında isteğe bağlı `routing-pilot.json` dosyasını okuyabilir. Dosya, `current.json` ile aynı yayın dizininde bulunur. Dağıtılacak kaynak `src/data/transit/routing-pilot.json` dosyasıdır. Pilot yayını mevcut İETT manifestini ve sürüm işaretçilerini değiştirmez. Pilot dosyası eksik, geçersiz veya süresi dolmuşsa İETT rotaları çalışmaya devam eder.

- M2 pilotu Yenikapı ile Hacıosman arasındaki ana hattı ve Hacıosman'da doğrulanmış İETT aktarmalarını kapsar. Kalkışlar resmî tarifeden alınır, ara durak süreleri tahminidir.
- A31 pilotu Bakırköy ile İkitelli'deki doğrulanmış uç duraklarda biniş ve iniş sunar. Kalkışlar ve iki yönün geometrisi resmî veriden gelir.
- Paket `validThrough` tarihine kadar görünür. Yeni dönem için yönlere göre kalkışları, uç durakları ve aktarma kanıtlarını yeniden doğrulayın. Yeni dosyayı yayınladıktan sonra hash'i ve gerçek rota isteklerini denetleyin.

## Kaynaklar ve kapsam

| Sağlayıcı | Kullanılan/verilecek kaynak | Beklenen modlar | Güncel üretim durumu |
| --- | --- | --- | --- |
| İETT | İBB Açık Veri Portalı `iett-gtfs-verisi` | Otobüs | Üretim eşitlemesine bağlı |
| Metro İstanbul | `GetLines` ve `GetStations` resmi mobil API uçları | Metro, tramvay, füniküler, teleferik | Normalizer hazır; üretim eşitlemesine bağlanması bekleniyor |
| TCDD Taşımacılık | [Marmaray Nereden Nereye](https://www.tcddtasimacilik.gov.tr/marmaray/tr/neredennereye) ve operatörce gözden geçirilen katalog | Marmaray | Gözden geçirilen ilk katalog hazır; üretim girdisi kurulması bekleniyor |
| Şehir Hatları | [Resmî sefer sayfaları](https://sehirhatlari.istanbul/tr/seferler/ic-hatlar/istanbul-ici-hatlar/uskudar-eminonu-164) ve operatörce gözden geçirilen katalog | Vapur | Gözden geçirilen ilk katalog hazır; üretim girdisi kurulması bekleniyor |
| Minibüs | Doğrulanmış yerel katalog | Minibüs | Normalizer hazır; tam gerçek katalog ve üretim girdisi bekleniyor |

Metro kaynaklarında `IsActive: null`, çalışan eski istasyonlarda görülebilir. Normalizer yalnızca açıkça `false` olan kaydı devre dışı kabul eder; alanın yokluğu veya geçersiz tipi hata üretir. Kaynağın anlamı yeniden değişirse bu kural canlı veri örneğiyle tekrar doğrulanmalıdır.

## Frontend yapılandırması

Sunucu ortamında aşağıdaki değişkenlerden biri kullanılmalıdır:

- `TRANSIT_DATA_STORAGE_PATH`: frontend sunucusunun aynı dosya sistemindeki snapshot kökünü okuması için. İstemci ortamına verilmez.
- `TRANSIT_DATA_BASE_URL`: snapshot kökünü HTTPS üzerinden okumak için.

Kökte `current.json`, isteğe bağlı `previous.json` ve `versions/<version>/manifest.json` bulunur. Frontend pointer ve manifest SHA-256 değerlerini doğrular. Current paket veya önceden gereken shard doğrulanamazsa previous paketi dener; iki paket de kullanılamazsa rota API'si kullanılabilir veri olmadığını bildirir. `GET /api/transit/status` aktif sürümü, fallback kullanımını ve manifest kapsamını gösterir.

Mutable pointer'lara kısa süreli veya `no-cache`, değişmez `versions/<version>/...` dosyalarına uzun süreli immutable cache uygulanmalıdır. Sunucu gzip shard'larını yeniden sıkıştırıp envanter baytlarını değiştirmemelidir.

## Manuel yenileme ve yayınlama

1. WordPress yönetimindeki **Ulaşım Verisi** ekranından eşitlemeyi başlatın. Sağlayıcı tablosunda her gerçek aşamanın ilerlediğini izleyin; `pending` sağlayıcıyı tamamlanmış saymayın.
2. Kaynak kimliklerini, byte ve SHA-256 değerlerini; durak, hat, sefer, bağlantı ve transfer sayılarını; hizmet tarih aralığını ve toplam paket boyutunu kaydedin.
3. v2 adayı için beş canonical sağlayıcının tamamını ve beklenen modlarını manifest `providerCoverage` alanında doğrulayın. `stale` sağlayıcı ancak son doğrulanmış, bütünlüğü geçen girdiden geliyorsa kabul edilebilir ve kullanıcıya bildirilir.
4. Transferler yalnızca izlenebilir `source`, `cms` veya `manual` kanıtıyla eklenir. Yakın koordinat tek başına aktarma kanıtı değildir; yönün tersi ayrıca doğrulanır.
5. Temsilî istasyon/iskele koordinatlarını, hat sırasını ve bağlantı sürelerini resmî kaynaklarla elle karşılaştırın. Tahmini süreleri `durationSecondsEstimated` olarak işaretleyin.
6. Adayın bütün envanteri doğrulanmadan atomik publisher'ı çağırmayın. Bir sağlayıcı, dosya veya uygunluk kapısı başarısızsa `current.json` değişmeden kalmalıdır.
7. Yayından sonra `current.json`, `previous.json`, iki manifest ve temsilî shard'ları gerçek HTTP adresinden okuyup hash, byte, cache ve CORS başlıklarını kontrol edin.

## Frontend kabulü

Gerçek v2 yayınlandıktan ve frontend ortam değişkenleri doğru kökü gösterdikten sonra port 3000 üzerinde en az şu senaryolar denenmelidir:

1. Esenler → Capitol için otobüs ve raylı sistem içeren rota.
2. Kadıköy → Avrupa Yakası için vapurun kazandığı rota.
3. Marmaray veya minibüs kullanabilen temsilî rota.

Her senaryoda `Tümü`, Yürüme, Otobüs, Metro, Vapur, Marmaray ve Minibüs filtreleri; yalnız binilecek/inilecek durakların linkleri; mod renkleri; sade harita çizgileri; tahmini/stale uyarıları ve mobil yerleşim kontrol edilir. Linki doğrulanmamış durak veya hat tıklanabilir yapılmamalıdır.

## Hata, stale veri ve geri dönüş

- Kaynak indirilemezse son doğrulanmış snapshot kullanılmaya devam eder; başarısız indirme aktif paketi silmez.
- v2 manifestindeki bir sağlayıcı son doğrulanmış fakat güncel değilse `stale` işaretlenir. Frontend yalnızca rota üzerinde kullanılan stale modlar için uyarı gösterir.
- Current doğrulaması frontend'de başarısızsa previous otomatik fallback olabilir. Bu durum `/api/transit/status` ve rota metadata'sında görünür.
- Operatör geri dönüşü CMS publisher kilidi altında, doğrulanmış `previous.json` pointer'ını current olarak atomik yazmakla yapılır. Dosyalar elle taşınmaz ve yayınlanmış orijinaller bozulmaz.
- Geri dönüşten sonra frontend cache/revalidation yapılır; `/api/transit/status` ve temsilî rota tekrar doğrulanır.

## İstanbul genelinde yerel yaya kontrolü

Yol Tarifi, İstanbul il sınırındaki yaya ağında her sorguyu seçilen başlangıç, hedef ve tercihle hesaplar. Google Maps ve Hızlı Ulaşım 3B aynı sonuçları kullanır. Bebek arabası ve tekerlekli sandalye için her alternatifin yaya bağlantıları ayrı incelenir. Toplu taşımada durağa gidiş, aktarma ve duraktan hedefe yürüyüş de aynı veri sürümünü kullanır. Birbirine yakın yollar arasında kayıtsız bir geçiş oluşturulmaz.

- Yerel kurulum için Node 22.15+, Python, osmium, numpy ve Shapely 2 gerekir. Örnek kurulum komutu `python -m pip install --target .tmp/istanbul-walks/python osmium numpy "shapely>=2"`. Özel yorumlayıcı için `HU_WALK_PYTHON` kullanılabilir.
- `npm run dev` açılışta ve 15 dakikada bir kontrol zamanına bakar. Altı saatte bir İBB geçit ve yayalaştırma kayıtlarını ve [Geofabrik Türkiye](https://download.geofabrik.de/europe/turkey.html) güncelleme sırasını kontrol eder. İlk çalışmada Türkiye dosyasını indirir. Sonraki çalışmalarda günlük değişiklikleri sırayla uygular ve TR-34 sınırında yol ve engel verisini üretir. Bu işlem kullanıcı konumunu kaynaklara göndermez.
- `npm run walk:check` hemen karşılaştırır. `npm run walk:check -- --force` veriler aynı kalsa da ağı ve test sonuçlarını yeniden hesaplar. `HU_WALK_REVIEW=off` arka plan kontrolünü durdurur. CI, üretim derlemesi ve üretim sunucusu bu görevi çalıştırmaz.
- `.tmp/istanbul-walks/` içinde güncel ağ dosyası tamamlandıktan sonra `current.json` değişir. Sunucu her istekte durumu denetler, yeni ağı yüklerken dosya özetini doğrular. Özel rota sorguları bu dosyalara yazılmaz. `durum.md` içindeki 39 ilçe örneği ve yedi ek hedef yalnızca otomatik testlerdir. Kurallar veya veri biçimi değiştiğinde `reviewVersion` artırılır.
- Yönlendirme için yolun tamamında tercihe uygun bağlantılar, eğim ve engel kontrolü, uçlarda en fazla iki metre sapma ve kesintisiz adım bilgisi gerekir. İBB işareti tek başına kaldırım veya rampa kanıtı sayılmaz. Belirsiz kaldırım bağlantıları yalnızca yürüyüş önizlemesinde gösterilir. Önizleme ile navigasyon başlatılamaz. Harita kayıtları sahadaki anlık koşulları garanti etmez.
- Yaya yolunun son bölümünde yalnızca taşıt bariyeri kayıtlıysa yönlendirme o bariyerin yaklaşım tarafındaki bir hedefte bitebilir. Bariyerin üzerindeki ya da ötesindeki hedefe bu bağlantıdan ulaşılamaz. Bu son bölüm otobüs durağına erişim veya aktarma için kullanılmaz. Rota kartı ve son talimat bariyeri belirtir.
- Doğrulanmış bir yürüyüş bulunamazsa ikinci arama, belirsiz kaldırım mesafesini azaltmayı dener. Önizlemenin değişmesi için dik bölüm artmamalı ve ek yol hem 300 metreyi hem de ilk uzunluğun %40’ını aşmamalıdır. Bu karşılaştırma yönlendirmeyi açmaz.
- Kaynak hatasında yeni onay verilmez, bir saat sonra yeniden denenir. Son başarılı kontrolün üzerinden yedi saat geçtiğinde veya günlük OSM verisi 36 saatlik olduğunda yeni yönlendirmeler kapanır. Geliştirme sunucusu kapalıyken kaçan kontrol ilk açılışta yapılır.

## Dağıtım kontrol listesi

- Frontend transit testleri, TypeScript, hedefli ESLint, `git diff --check` ve production build geçmeli.
- CMS'te bütün `tests/transit-data-*.test.php` dosyaları ve değişen PHP dosyalarının lintleri geçmeli.
- CMS dosyalarının sunucuya kopyalanması kodun etkin olduğu anlamına gelmez; admin ekranı ve gerçek CLI worker ayrıca doğrulanmalı.
- Frontend kodunun ana dala alınması snapshot yayınlamaz. Ortam değişkeni, deploy, cache yenileme ve port 3000/canlı kabul ayrı kaydedilmeli.
- Gerçek v2 kurulmadan yalnızca v1 fallback kabul edilebilir; karma mod kabulü tamamlandı diye raporlanmamalıdır.
