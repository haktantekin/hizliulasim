# Ortaköy 22 harita pilotu

Yerel Next.js sunucusunda `/harita/ortakoy` adresini aç. Bu pilot ana menüde ve site haritasında yer almaz. WebGL2 bulunan tarayıcılarda MapLibre GL JS ve Three.js, diğerlerinde Leaflet kullanılır. Harita katmanları uygulamayla birlikte gelir. Haritayı çizmek için harici bir karo sunucusu veya API anahtarı gerekmez.

## Yol Tarifi'nde İstanbul

[Planlayıcıyı aç](http://127.0.0.1:4295/yol-tarifi) veya [Bakkal'ı hedef seç](http://127.0.0.1:4295/yol-tarifi?d=40.97757,29.23764&dn=Bakkal). Yerel Next.js sunucusu yeterli. Ayrı önizleme sunucusuna ihtiyaç yok. Harita tercihi açıkken sağ üstteki menüden ilçe seçilebilir. Bakkal durağı 222491 üzerinden 11SA Uğur Mumcu yönü açılır. Canlı veriler oturum gerektirir.

- Yol Tarifi, sürümle birlikte gelen `data/istanbul-map` klasörünü okur. Alternatif konum için `HU_ISTANBUL_MAP_DIR` kullanılır. Paket yoksa geliştirme ortamı `.tmp/istanbul-test/mobile-opt` klasörünü dener. Eksik pakette planlayıcı mevcut diğer harita motorlarını kullanır.
- Paket `istanbul-base.pmtiles`, `istanbul-buildings.pmtiles`, `istanbul-details.bin` ve `iett/<iettVersion>/` altındaki durak, hat ve isteğe bağlı yol geometrisi dosyalarından oluşur. `groves.json` aynı paketin dizini olmalıdır. İlçe sınırları aynı komutla `district-borders.json` dosyasına yazılır. Bu dosya yalnızca ilçe sorgularında ve tam haritada kullanılır. Paket değiştirilirse sunucuyu yeniden başlat.
- `/harita-data` yalnızca gereken byte aralıklarını ve sürümlü İETT dosyalarını sunar. `/api/maps/autocomplete?istanbul=1` aramaya yerel sonuçları ekler. Toplu taşıma rotaları mevcut `TRANSIT_DATA_BASE_URL` veya `TRANSIT_DATA_STORAGE_PATH` üzerinden hesaplanır. Yürüyüş için mevcut `MAPBOX_PUBLIC_ACCESS_TOKEN` gerekir.
- Kontrol için `node --experimental-strip-types --test src/lib/maps/istanbul-archive.test.ts` çalıştır. Aşağıdaki pilot bayrağı yalnızca yerel demo sayfası içindir. Mobil çizim optimizasyonu üretimde de etkindir.

## İstanbul denemesi

Güncel [Kadıköy önizlemesini](http://127.0.0.1:4387/?view=kadikoy) veya [Ortaköy 22 pilotunu](http://127.0.0.1:4387/) aç. Görseller ve ölçümler `.tmp/istanbul-test/istanbul-durak-filtreleri.html` dosyasında.

Bu bilgisayarda proje kökünden `node --experimental-strip-types .tmp/istanbul-test/r11-preview.mjs 4387` ile önizleme başlar. Bağlantıların açılması için 4295 portunda yerel web uygulaması da çalışmalıdır. Test araçları, ölçümler ve yerel arşivler Git dışındadır.

Yerel test araçları, ham arşiv ve emülatör dosyaları Git dışında kalır. Web sürümünün yalnızca işlenmiş harita verisi `data/istanbul-map` konumundadır. Demo sayfası geliştirme ortamına özeldir. `NEXT_PUBLIC_ISTANBUL_PILOT=1` ile şehir paketi denenebilir.

[Protomaps Basemap v4](https://docs.protomaps.com/basemaps/downloads) için 27 Aralık 2026 OSM kesiti. Yerel dizinde çalıştırılan komut aşağıdadır. Günlük sürümler arşivden kaldırılabildiği için daha sonra listeden mevcut bir v4 dosyası seçilmelidir.

```sh
pmtiles extract https://build.protomaps.com/20261227.pmtiles istanbul.pmtiles --bbox=27.87,40.73,30.04,41.64 --minzoom=8 --maxzoom=15 --download-threads=4
pmtiles verify istanbul.pmtiles
```

Arşiv 84.672.006 bayt. SHA-256 değeri FF02341ECD9260E408414782543726C27A761F1E399A39B18EEBEF5E810C936C. Katmanlar OSM ve Natural Earth kaynaklıdır. Bina yüksekliği gelmediyse kimlikten türetilen temsili kat yüksekliği çizilir. 39 kısayol örnek merkezlerdir. İlçelerin idari sınırları gösterilmez. Mobilde görüş alanından çıkan işlenmiş karolar bellekte tutulmaz. Sıkıştırılmış arşiv satırlarının önbelleği taban için 1,5 MiB ve 192 kayıt, binalar için 2,5 MiB ve 384 kayıtla sınırlıdır. Yakın görünümde Ortaköy modeli ayrıca yüklenir. İlçeden çıkınca ya da 2B görünümde model kaldırılır.

## Yerel bellek denemesi

Derleyici, İstanbul kesitinden iki yeni PMTiles dosyası üretir. Node.js 22.24 ve pmtiles aracıyla proje kökünde aşağıdaki komut kullanıldı. Hedefte aynı adlarla arşiv varsa üzerine yazmaz. Kaynak dosyayı koru. Yeni üretim için boş bir hedef seç.

```sh
node scripts/harita/istanbul-tiles.mjs .tmp/istanbul-test/istanbul.pmtiles .tmp/istanbul-test/mobile .tmp/istanbul-test/tools/pmtiles.exe
```

Yollar, su, arazi ve etiketler z15'e kadar taban arşivinde kalır. Binalar z14 ve z15 katmanlarına ek olarak z16'da dört parçaya ayrılır. Bina kimliği, yükseklik, sınırları geçen poligonlar ve avlular korunur. Komşu karolardaki kopyalar nedeniyle ham özellik sayısı bina sayısı olarak kullanılamaz. 3B görünümde ekranın altından görünen çatıları korumak için 24 CSS piksel çizim payı ayrılır. Görünen alanın odak uzaklığı ve cihaz piksel oranı değişmez. Ek pay ekran dışında kırpılır.

Emülatörde `.tmp/istanbul-test/verified.sh` ve daha sık örnek alan `.tmp/istanbul-test/fast.sh` test uygulamasının kullandığı WebView işlemini Android servislerinden bulur ve ölçüm sonunda yeniden doğrular. Ek bellek, uygulama ve WebView işleyicisinin aynı örnekteki PSS toplamından aynı işlem çiftinin haritayı açmadan önceki boş WebView örneklerinin medyanı çıkarılarak hesaplanır. Android değerleri KiB cinsinden verir. 150 MB sınırı 150.000.000 bayt olarak uygulanır. `?view=inspect-all` bina kimliği ve yüksekliklerini yalnızca görünür alanda karşılaştırır. Bu denetim performans koşusundan ayrıdır.

`?view=paired`, 8,5 saniyelik boş WebView'in ardından aynı `stress` senaryosunu başlatır. `fast.sh paired 91` komutu iki işlemin PSS değerini yaklaşık 430 ms aralıklarla toplar. Harita açılmadan 4 saniye ile 300 ms önceki aralığın medyanı her koşu için ayrı hesaplanır. Uygulama ya da işleyici kimliği değişirse koşu geçersiz sayılır. Önceki ve sonraki sürümün ham ölçümleri ile ekran görüntüleri `.tmp/istanbul-test/` içinde yerel kalır. `python .tmp/istanbul-test/ram-report.py` aynı dizindeki `ram-raporu.html` dosyasını üretir.

## Mobil bağlantıda istek ve bellek denemesi

PMTiles dosyaları değişmeden kullanılır. Uygulama aynı arşiv ve aynı sürüm için 4 ms içinde gelen komşu veya örtüşen bayt aralıklarını en fazla 96 KiB olacak şekilde birleştirir. Arada istenmeyen boşluk varsa ayrı istek yollar. Gelen sıkıştırılmış parçalar bağımsız olarak saklanır. Tek bir karo iptal edildiğinde diğerleri aynı yanıttan yararlanabilir. Son alıcı da iptal ederse istek durur. Ortaköy'e dönüldüğünde 3B modelin koordinatları doğrudan Three.js tamponlarına yazılır.

Yerel test sunucusu 4297, karşılaştırma için saklanan önceki sürüm 4306 portunu kullanır. `.tmp/istanbul-test/net-control.mjs` önceki kodu, `.tmp/istanbul-test/net-proxy.mjs` yalnızca bu iki yerel adrese erişen deneme aracısını çalıştırır. Emülatörde 4297 portunu ADB reverse ile önceki sürüm için 4298'e, yeni sürüm için 4299'a yönlendir. Aracı, istek başlıklarını 2 Mbps, yanıtları toplam 10 Mbps ile sınırlar ve her yönde 40 ms gecikme ekler. Yerel işletim sistemi ve WebView'in kendi süreleri buna eklenir. Bu bir mobil ağ simülasyonudur.

Her ölçüm için aynı `paired` ekranı kullanılır. Önceki sürümde 165, yeni sürümde 134 adet veya daha fazla örnek al. Oturumun sonunda iki işlem kimliğinin eşleşmesini, 117 ziyaretin tamamlandığını ve 22 hattı panelinin açıldığını doğrula. Sunucu günlüğündeki PMTiles istekleri, gerçek bayt aralıkları ve WebView kaynak ölçümü karşılaştırılır. `net-results.py` bu denetimi verilen koşu adlarıyla çalıştırır. `net-report.py` kayıtlı ölçümleri, 39 merkezdeki bina denetimini ve dört ekran görüntüsünü `mobil-ag-raporu.html` içine aktarır. Bu araçlar ve ölçüm dosyaları sadece yerel `.tmp/istanbul-test/` klasöründedir.

## Hareket sırasında 3B ağaçlar

Ortaköy katmanı, kamera durduğunda tüm ağaçları özgün 34 üçgenli modelle gösterir. Hareket sırasında ekran dışında kalan ağaçlar çizime gönderilmez. Yakındaki ağaçlar aynı geometriyi korur. Uzakta bir metre 0,68 CSS pikselinden küçük göründüğünde 12 üçgenli model devreye girer. Yaklaşırken 0,78 piksele kadar bu model korunur. İki eşik arasındaki fark, ufak kamera hareketlerinde modelin sürekli değişmesini engeller. Renk, gövde yüksekliği, tepe genişliği ve gölge her iki modelde aynı veriden gelir.

Hareket sırasında görünen gövdeler ve yapraklar tek çizim çağrısında gönderilir. Konum, renk ve indeks dizileri ilk hareket sırasında ayrılır. Her karede yalnızca kullanılan kısmı güncellenir. MapLibre hareketi bitirdiğinde özgün ağaçlar geri gelir. Ayrı bir zamanlayıcı veya sürekli çalışan bir animasyon döngüsü yoktur.

Birim testlerini proje kökünde `node --experimental-strip-types --test src/app/harita/ortakoy/tree-lod.test.ts` ile çalıştır. Yerel Android ölçümleri için `.tmp/istanbul-test/` altındaki `weak-serve.mjs` ve `lod-network.mjs` kullanılır. Sabit zayıf ağ 4311, dalgalı ağ 4312 portunda çalışır. WebView'in 4297 portunu ADB reverse ile ilgili porta yönlendir. `weak.sh paired 650` boş ekran ve 117 geçişi, `weak.sh bench 650` ise hareketli kamerayı ölçer. İlçe seçimleri doğrudan konum değiştirdiğinden kamera FPS değerini ayrı ölç. `lod-memory.mjs 4315` ile ek senaryo, 117 geçişten sonra aynı oturumda üç Ortaköy hareketini çalıştırır. Yerel rapor `ortakoy-agac-raporu.html` içindedir.

## Düşük donanımda Ortaköy çizimi

Özel katman binalar, gölgeler, ağaçlar ve simge yapılar için MapLibre’ın WebGL2 alanında tek bir program kullanır. Three.js yalnızca koordinatlar, geometri ve renklerin hazırlanmasında kullanılır. Bina, gölge ve simge yapı geometrileri bu katmana aittir. İlk yüklemeden sonra statik köşe ve indeks dizileri bırakılır. Tekrar çizim için GPU tamponları ve görünürlük sınırları tutulur. Katman silinirken GL kaynakları bırakılır. Hareket sırasında değişen ağaç tamponları ayrı tutulur.

İstanbul pilotunda mobil cihazda Ortaköy modeli etkinken bir kareden uzun hareketlerde harita çizim yoğunluğu 1 olur. Son karede başlangıç değeri (en fazla 1,5) geri yüklenir. Duraklar ve diğer HTML bileşenleri bu ölçeklemeden etkilenmez. Harekette harita dokuları biraz yumuşayabilir. Bina modelleri, köprü, kıyı ve duraklar korunur. Etiket ölçümleri bütün işaretlerin konumu yazılmadan önce tek aşamada yapılır.

Kaynak yönetimi ve çizim sınırı testi için `node --experimental-strip-types --test src/app/harita/ortakoy/district-painter.test.ts src/app/harita/ortakoy/tree-lod.test.ts` çalıştırılabilir. Yerel Android ölçümlerinde `.tmp/istanbul-test/weak-serve.mjs`, `lean-network.mjs` ve `lod-memory.mjs 4327` kullanıldı. `lean-final-audit.mjs 4328` sabit görüntüleri ve hareket sonrası ayrıntı düzeyini denetler. Ham kayıtlar ve `lean-report.py` ile üretilen `ortakoy-performans.html` aynı yerel test dizinindedir. Ek bellek sınırı uygulama ve WebView işleyicisinin birlikte ölçülen PSS zirvesinden boş WebView medyanı çıkarılarak değerlendirilir. 130 MB hedefi henüz sağlanmadı.

## Mobil taban arşivi ve 130 MB ölçümü

`scripts/harita/istanbul-tiles.mjs` artık taban arşivini üretirken `city-style.ts` içindeki görünür türleri ve çizim için gereken alanları seçer. Özellik sırası, kimlikler ve koordinatlar korunur. Etiketler için varsa Türkçe ad kullanılır. Yeni bir tür veya ifade eklenirse `baseLayers` seçimini ve testini de güncelle. Mevcut arşivleri korumak için üretimde boş bir klasör kullan. Bu denemede çıktı dizini `.tmp/istanbul-test/mobile-opt` oldu. Aynı veriyle eski ve yeni dosyaları karşılaştırmak için yerel deney klasöründe `node r2-equality.mjs` çalıştırılabilir.

Bu bilgisayarda `node .tmp/istanbul-test/r2-preview.mjs 4340` komutu ile yeni taban dosyasının önizlemesi açılır. Önceki 4297 sürümü ayrı tutuldu. Yeni taban arşivi 40.358.170 bayt. Aynı kesitin 44.656.017 baytlık bina arşivi değişmedi. Sabit zayıf ağ ve dalgalı ağ testlerinde ilk turda 175 harita isteği ile 2.145.891 bayt alındı. Tekrar turlarında ek harita isteği olmadı.

Yerel test kayıtları `.tmp/istanbul-test/r2-*.log` içinde. `python .tmp/istanbul-test/r2-report.py` karşılaştırma raporunu `ortakoy-bellek-2.html` olarak üretir. Android Studio emülatöründe 39 ilçe ve üç turdan sonra aynı oturumda üç Ortaköy kamera hareketiyle ek bellek zirvesi iki ölçümde 137,47 ve 140,71 MB oldu. İki koşunun hareket medyanları 51,9 FPS. İlk hareket son koşuda 49,4 FPS ölçüldü. 130 MB hedefi karşılanmadı. Bu sonuçlar fiziksel telefon ölçümü içermez.

## Mobil harita motoru

Yeni motoru bu bilgisayarda `node .tmp/istanbul-test/r4-preview.mjs 4361` ile başlatıp http://127.0.0.1:4361/ adresinde açabilirsin. Yerel Next.js denemesinde `NEXT_PUBLIC_ISTANBUL_PILOT=1` açıkken Turbopack ve webpack tarayıcı paketleri için `scripts/harita/compact-maplibre.cjs` devreye girer. Bayrak kapalıyken bu dönüştürme yapılmaz.

MapLibre 5.24.1, paketinin başında ortak modülü, harita arayüzünü ve işçi modülünü ayrı olarak tanımlar. Dokunmatik birincil işaretçi bulunan cihazlarda pilot, aynı ortak modülü paylaşan bir karo ayrıştırıcısı oluşturur. İki MessagePort asenkron mesajları, iptal isteklerini ve aktarılabilir tamponları korur. Ayrı bir JavaScript ortamının maliyeti kalkar. Ayrıştırma ana iş parçacığını kullandığından art arda yoğun ilçe geçişlerinde bazı kare aralıkları uzayabilir. Paket dışında Worker davranışı değişmez. Fareli masaüstünde ve özel işçi URL’sinde standart işçi çalışır. Paket sürümü veya beklenen başlangıç kodu değişirse özgün paket kullanılır. MapLibre sürümünü değiştirirken uyumluluk testini ve 117 geçişi yeniden çalıştır.

Durak etiketleri yerleşim ölçülerini değiştirmeden translate ile taşınır. Çizim alanı, 3B model ve hareket sırasında uzak ağaçların ayrıntı eşikleri önceki sürümle aynıdır. Doğrulama için `node --test scripts/harita/compact-maplibre.test.mjs` çalıştır. İlk mobil denemenin ham ölçümleri ve raporu için `.tmp/istanbul-test/r3-*.log` ve `.tmp/istanbul-test/ortakoy-motor.html` dosyalarına bak. Grafiği yeniden üretmek için `python .tmp/istanbul-test/r3-report.py` kullan. Harita motorunun kamera çizim hızı ile Android ekran katmanının kare sayısı ayrı ölçümlerdir.

## Hızlı ilçe geçişleri

Dokunmatik cihazda İstanbul tabanı ve bina karoları bir işlem süresini paylaşıyor. İlk işlem sonrasında grup süreleri yaklaşık 5 ms’ye ulaştığında tarayıcıya sıra veriliyor. Yeni kare veya 4 ms zamanlayıcıdan önce geleni çalışmayı sürdürüyor. 14 ms sonra çalışan zamanlayıcı eski süre sınırını kaldırıyor. Böylece yeni bir istek boşta geçen süre sonrasında bir kare beklemiyor. Yüksek yakınlaştırmada ilçe değiştirilince MapLibre 5.24.1’in kaynak güncellemesi öne alınıyor. Çizim olağan karede yapılıyor. Başka bir sürümde bu hızlandırma devre dışı. Bir katman grubu tamamlanana kadar bölünmez. Bu nedenle hedef süre tek bir uzun grupta aşılabilir. Görünüm değiştiğinde tekrar işlenen karolar bekletilmez. Aynı karo için üst üste gelen iki işin aktardığı çakışma tamponları ayrıdır.

Mobilde kısa geri dönüşler için her kaynağın en fazla üç kullanılmayan karosu hazır tutulur. Bu sınır, görünür karolara ve ayrı sıkıştırılmış arşiv önbelleğine uygulanmaz. Model, çizim çözünürlüğü ve ağaç ayrıntı eşikleri değişmedi.

`node --test scripts/harita/compact-maplibre.test.mjs` zamanlamayı, masaüstü işçisini, eşzamanlı 2B ve 3B güncellemelerini ve sürüm uyumsuzluğunda geri dönüşü denetler. Adaptör yalnızca 5.24.1’in doğrulanan paket düzeniyle çalışır. Sürüm değiştirirken bu testi ve gerçek WebView ölçümünü yenile.

Bu bilgisayardaki `.tmp/istanbul-test/r4-report.py` dosyası ham Android kayıtlarından `istanbul-gecisler.html` raporunu üretir. Aynı cihazda 39 ilçe üç tur gezilir. Her ilçe için 47° kamera açısı ve görünen bina sayıları doğrulanır. 90 ms aralıklarla yapılan ek iptal denemesi farklı bir koşudur. Eski raporlar ve deneme sunucuları yerel çalışma dizinindedir.

## İlçe yükleme deneyi

Önceki ölçüm aracını `node .tmp/istanbul-test/r5-preview.mjs 4375` ile başlat. Önizleme http://127.0.0.1:4375/ adresinde yerel arşivleri kullanır. `.tmp/istanbul-test/r5-report.py` ham WebView günlüklerindeki uygulama ve işleyici kimliklerini, 117 seçimi, 47° eğimi, görünür bina sayılarını, ağaç ve kamera kontrollerini doğrular. Çıktısı `.tmp/istanbul-test/istanbul-hiz.html` dosyasıdır. Yükleme süresine ilçe seçimi, 50 ms sonraki ilk denetim, 40 ms arayla iki hazır durum kontrolü ve bina sorgusu dahildir. Medyan ile ilk tur, tekrar ve P95 değerlerini ayrı karşılaştır.

## Duraktan yön seçerek hat takibi

Doğrudan yerel örnekler [11SA Uğur Mumcu](http://127.0.0.1:4387/?view=bakkal&line=11SA), [11SA Yenidoğan](http://127.0.0.1:4387/?view=bakkal&stop=222492&line=11SA) ve [14KS Sultanbeyli](http://127.0.0.1:4387/?view=bakkal&line=14KS). Test görüntüleri `.tmp/istanbul-test/hat-takibi.html` dosyasında.

[Yerel Bakkal denemesinde](http://127.0.0.1:4387/?view=bakkal) 222491 kodlu durağı aç ve 11SA Uğur Mumcu yönünü seç. İETT hat çizgisinde Yenidoğan Peronlar başlangıç, Uğur Mumcu son duraktır. 222492 karşı yöndeki duraktır. Aynı noktadan 14KS Sultanbeyli Peronlar seçimi de denenebilir. Durak listesindeki satır ya da haritadaki işaret noktaya odaklanır. Sarı araç konumu ve GPS saati araç simgesinden açılır. Tüm hat düğmesi ilk kadraja, geri oku durak kartına döner. Saatler bağlantısı durak ve yönü hat sayfasına taşır.

- `scripts/harita/iett-boards.mjs` durak dosyalarıyla birlikte 760 hattın yön ve varyantlarını `iett/<sürüm>/routes/<hat>.json` altında üretir. 19V-1 için 19V paketindeki hastane deseni seçilir. Dosyalar yalnızca ilgili hat seçilince yüklenir.
- `scripts/harita/iett-roads.mjs` İETT hat detayındaki GetRoutePinV2 verisini ayrıştırır. Yerel önizleme `roads/<güzergâh>.json` dosyalarını istek üzerine oluşturup 24 saat saklar. Bu yardımcı sunucu yalnızca 127.0.0.1 adresinde çalışır. Yol Tarifi, paketlenmiş routes dizinini kullanır. Güncel yerel yol geometrisi yoksa sunucu isteğe göre İETT’den alır. Her iki veri kaynağındaki yön harfleri ters olabildiğinden seçilen durak, durak sırası ve uçlar denetlenir. Doğrulanan resmî çizgi varsa güncel harita durakları kullanılır. Çizgi yoksa yerel sıra kesikli ve yaklaşık olarak görünür.
- Canlı araçlar mevcut `/api/iett/konum` sözleşmesini kullanır. 60 saniyelik sorgu yalnızca görünür sekmede ve hat açıkken çalışır. İETT’nin bildirdiği GPS noktaları kullanılır. Üç dakikadan eski, gelecek tarihli, karşı yöndeki veya hattan uzaktaki araçlar gösterilmez. Üyelik denetimi uygulama için korunur. Yerel test sunucusu halka açık İETT araç servisini sadece dizindeki hatlarla sorgular. Geçici araç yanıtları diske yazılmaz.
- 29 Aralık 2026 denemesinde yaklaşık rota paketi 11SA Uğur Mumcu yönünde 47 durak içeriyordu. İETT yol çizgisi 46 durak içeriyordu ve Bakkal 21. sıradaydı. Karşı yönde 48 durak ve 26. sırada Bakkal görüldü. Yol çizgisi seçimi 11SA_D_D0 ve 11SA_G_D0 olarak doğrulandı. 11SA konum listesi boştu. 14KS’de dört aracın koordinatları bir dakika sonra değişti. Bunlar yalnızca deneme anının sonuçlarıdır.

## Durak kartı, rehber bağlantıları ve filtreler

[Tepe Nautilus](http://127.0.0.1:4387/?view=nautilus), [Bakkal](http://127.0.0.1:4387/?view=bakkal), [Rıhtım](http://127.0.0.1:4387/?view=rihtim) ve [Kadıköy](http://127.0.0.1:4387/?view=kadikoy) kısayolları yerel deneme içindir. `&guest=1` eklenirse canlı tahminler kapatılır. Haritada bir otobüs simgesine dokun. Yaklaşan otobüsler ve geçen hatlar aynı kartta ayrı bölümlerde görünür. Listenin içinde kaydırarak tüm yönleri görebilirsin.

- Otobüs pinleri için İETT dizinindeki kodlar ve koordinatlar kullanılır. 14 Aralık 2026 paketinde 15.198 durak, 760 hat, hatla eşleştirilmiş 13.386 durak var. Kalan 1.812 durak kaynakta planlı hatsız görünüyor. Yerel paket o güne ait bir kesittir. 19V hastane kolu 19V-1 olarak gösterilir. Aynı konumdaki farklı kodlar karttan seçilebilir.
- `stop-board.ts` yalnızca istenen durak koduna ait ve 90 saniyeden yeni tahminleri kabul eder. Kart açık ve sekme görünürken her dakika yenilenir. Normal uygulamada mevcut oturum ve `/api/transit/nearby-departures/live` üyelik denetimi korunur. Yerelde yalnızca 127.0.0.1 üzerinde çalışan test sunucusu, oturum kullanmadan İETT’nin halka açık durak verisini mevcut sunucu okuyucusuyla sorgular. Bu test sunucusu yayına verilmez.
- Başlangıçta Nasıl Gidilir, otobüs, raylı sistem ve iskele pinleri ile yol ve mahalle adları açıktır. Düzey 15'ten itibaren noktalar gösterilir. 25 nokta filtresi ve 2 yazı seçeneği vardır. Nöbetçi eczane filtresi yalnızca açıkken güncel nöbet listesini okur. Diğer veriler yerel arşivde yer alır. İlk görünümde Ortaköy’ün 22 hattı sahnesi korunur.
- 327 İstanbul rehberi kullanılır. 68 bağlantı bir mekân pinine aittir. Diğerleri bağımsız rehber pinleridir. Başlık son ekleri ile AVM yazım farkları sadeleştirilir. 300 metre içinde tek eşleşme aranır. Tepe Nautilus için adı, adres yolu ve alışveriş merkezi noktası doğrulanan tek istisna uygulanır. CMS’teki eski koordinat değiştirilmez.
- Yerel API kopyaları `.tmp/istanbul-test/r10-layers` içinde, sürüm ve dosya özetleriyle denetlenen İETT paketi `.tmp/istanbul-test/r9-iett` içindedir. Aşağıdaki komutla haritayı yeniden üretirken `groves.json`, `istanbul-details.bin` ve `iett/<sürüm>/*.json` çıktılarını birlikte kullan. Sürüm dizini yalnızca kart açılınca okunan hat bilgilerini taşır.


```sh
node --experimental-strip-types scripts/harita/district-groves.mjs .tmp/istanbul-test/mobile-opt src/app/harita/ortakoy/groves.json .tmp/istanbul-test/r9-iett .tmp/istanbul-test/r10-layers
```

Yerel ayrıntı arşivi 6.795.593 bayt. 117 geçişte Android emülatöründe ek PSS 126,5 MB (120,6 MiB), kare çağrıları ortalaması 53 FPS, medyan yükleme 230 ms, p95 370 ms ölçüldü. Ortaköy kamera hareketleri 54,4 / 57,3 / 58 FPS. Bu koşuda kart kapalıydı. Mobil dokunma ve İETT verisi ayrıca yerel tarayıcıda doğrulandı.

## Önceki ölçüm · 39 ilçede duraklar ve mekânlar

Bu bölüm eski OSM durak katmanı ve r8 denemesi içindir.

İlçe seçicisinden bir merkez aç. Yakınlaştırma düzeyi 15 ve üzerindeyken mavi otobüs durakları, mor istasyon ve iskeleler, yeşil parklar ve turuncu mekânlar seçilebilir. Düzey 17'de eczane, kafe ve restoranlar eklenir. Noktaya dokununca ad, kategori, konumdan yol tarifi ve varsa rehber bağlantısı açılır. Yerel önizleme bağlantılarını takip etmek için ayrıca 127.0.0.1 üzerinde 4295 portundaki web önizlemesi çalışmalıdır. Ortaköy modeli kendi durak ve cami kartlarını korur.

- 39.926 nokta içinde 14.819 OpenStreetMap otobüs durağı ve 289 Ulaşım Rehberi kaydı var. Durak noktalarını İETT koduyla eşleştirmedik. 55 isimsiz nokta “Otobüs durağı” olarak gösterilir. Ekranda çakışan pinler elenir.
- 3B modunda duvarlara pencere dokusu uygulanır. Ağaçlar ve pinler eğimli ekranın yerde kapladığı alana göre seçilir. Kenarda 56 piksel pay bırakılır. Hareket sırasında en çok 100 ms'de bir kontrol edilir. 32 pikselin altındaki değişikliklerde mevcut veriler kullanılır. Duruşta son görünüm tekrar kontrol edilir.
- Yalnızca gereken bölümler açılır. Kadraj değişince eski istekler iptal edilir ve açılmış bölümler bırakılır. Sıkıştırılmış son 64 bölüm için önbellek ayrılır. Yerel `istanbul-details.bin` arşivi 500 bölüm ve 6.507.664 bayttır. Mobilde 680 m içinde en fazla 1.100, büyük ekranda 1.020 m içinde en fazla 3.200 ağaç çizilir. 2B modunda pinler kalır.
- `.tmp/istanbul-test/r8-report.py` ölçüm günlüklerini denetler ve `.tmp/istanbul-test/istanbul-39-ilce.html` dosyasını üretir. İki yerel 117 geçişte 51,4 ve 52,2 ortalama FPS ile 127,8 ve 126,3 MB ek PSS ölçüldü. Medyan yükleme 242 ve 232 ms oldu. Her iki koşuda da ara sıra 50 ms'yi geçen kare aralıkları var. Android emülatörü ve ADB üzerinden yerel veri kullanıldı.

Üretim için `.tmp/istanbul-test/istanbul.pmtiles`, `.tmp/istanbul-test/mobile-opt` içindeki iki temel harita arşivi, `src/data/guide-points.snapshot.json` ve ilçe sınırları gerekir. Ağaçlar yeşil alan, yol ve bina geometrisine göre temsili olarak yerleştirilir. Kaynaklar yerel Protomaps karoları, [© OpenStreetMap katkıcıları](https://www.openstreetmap.org/copyright) ve projedeki [Topografya ilçe sınırları](https://github.com/topografya/veri) ([ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)).

## Veriler

- `line.json` İETT 22 seferinin Galatasaray Üniversitesi ile Şifa Yurdu arasındaki kısmını içerir. [İETT durakları](https://hizliulasim.com/api/iett/durak-detay?hatKodu=22) ile [İstinye yönündeki OSM çizgisi](https://www.openstreetmap.org/relation/12594283) ve [Kabataş yönündeki OSM çizgisi](https://www.openstreetmap.org/relation/17066295) birlikte kullanıldı. Kimliği 26696 olan cami pini Hızlı Ulaşım rehberinden alındı.
- `neighbourhood.json` 29 Aralık 2026 tarihli yerel örnek. Bina ve ağaç koordinatları 29.030240, 41.049361 merkezine göre metre cinsinden doğu ve güneydir. Bir boylam derecesi 83.960 m, enlem derecesi 111.070 m kabul edildi. Diğer katmanlar WGS84 boylam ve enlem çiftleridir. "buildings" satırları renk tohumu, bilinen yükseklik (0 ise yok), cami işareti ve köşe listesini içerir. Yükseklik, ağaçlar ve simge yapılar kısmen temsilidir. Girdiler [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) ve [Overture Maps Foundation, Microsoft Global ML Building Footprints](https://docs.overturemaps.org/attribution/) kaynaklıdır.
- `walks.json` sadece 112071 ve 112072 duraklarından cami yanındaki yaya alanına hazırlanan iki [OSRM / FOSSGIS](https://routing.openstreetmap.de/) yaya güzergâhını içerir. Gerçek yaya yolu başlangıcı durak koordinatından yaklaşık 24 m ve 3 m, bitiş cami merkezinden yaklaşık 31 m uzaktadır. [Haritayı düzelt](https://www.openstreetmap.org/fixthemap). OSM ve Overture tabanlı veriler [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) kapsamındadır. Kaynak atıflarını koruyun.
- Üç yerel dosya sabit bir pilot kesitidir. İstanbul modunda çevre haritası konuma ve yakınlaştırmaya bağlı vektör katmanlarından gelir.
- Canlı GPS, üyelik doğrulayan mevcut `/api/iett/konum?hatKodu=22` servisini kullanır. İki yöndeki araçlar birlikte görünür. Yön seçimi durakları, turuncu güzergâhı ve cami yürüyüşünü değiştirir. İETT saatleri İstanbul yerel saatidir. Üç dakikadan eski ve pilotun 110 m dışındaki araçlar gösterilmez. Ringteki araçların yönü sadece eşleşen durak koduna göre belirtilir.
- Yürüyüş için iki örnek pilot içinde çizilir. Güncel konumdan tam yol tarifi uygulamanın mevcut planlayıcısında hesaplanır. Planlayıcının kendi sağlayıcıları ve ücretleri geçerli olabilir.

## Doğrulama

`node --experimental-strip-types --test scripts/harita/istanbul-tiles.test.mjs src/app/harita/ortakoy/vehicles.test.ts src/app/harita/ortakoy/istanbul.test.ts src/app/api/iett/konum/route.test.ts`
