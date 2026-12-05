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
