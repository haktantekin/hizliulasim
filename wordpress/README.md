# Nöbetçi Eczaneler CMS modülü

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
4. WordPress yönetim menüsünde **Analytics** sayfasını açın. Bugünün sayfa görüntülemeleri ve son 30 günün grafiği Türkiye saatine göre gösterilir.

CMS tablosu yalnızca tarih ve günlük görüntüleme toplamını yazar. Kayıtlar ilk geçerli bildirimden itibaren oluşur.

### GA4 tekil kullanıcı raporları

1. Google Cloud projesinde Google Analytics Data API'yi etkinleştirin ve hizmet hesabına Hızlı Ulaşım GA4 mülkünde görüntüleyici erişimi verin. [Google Analytics Data API kurulumu](https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart)
2. Web sunucusuna sayısal `GA4_PROPERTY_ID` değerini ve hizmet hesabının JSON içeriğini `GA4_REPORTING_CREDENTIALS_JSON` olarak ekleyin. Bunlar sunucu ayarlarıdır.
3. GA4 rapor rotasını içeren web sürümü yayımlandıktan sonra güncel CMS eklentisini etkinleştirin. 7 ve 30 günlük tekil sayıları bugünü hariç bırakan iki ayrı GA4 raporundan gelir. Son 30 dakikanın tekil sayısı ve dakika grafiği GA4 gerçek zamanlı raporlarından alınır.

CMS yalnızca toplu raporları geçici olarak önbelleğe alır. GA4 bağlantısı kurulana kadar günlük anonim grafik çalışmaya devam eder.
