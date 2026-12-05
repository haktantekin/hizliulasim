# Nöbetçi Eczaneler CMS modülü

1. `nobetci-eczaneler.php` ve `nobetci-eczane-aktarimi.php` dosyalarını `wp-content/themes/cmshizliulasim/` dizinine yükleyin.
2. `mu-plugins/hizliulasim-duty-pharmacies.php` dosyasını `wp-content/mu-plugins/` dizinine en son yükleyin. Yükleyici iki modülü `cmshizliulasim` teması etkin olduğunda başlatır.
3. WordPress yönetim panelinde **Nöbetçi Eczaneler → Otomatik Aktarım → Şimdi Güncelle** işlemini çalıştırın. `GET /wp-json/hizliulasim/v1/duty-pharmacies` yanıtında `automaticStatus` değerini ve kayıt listesini doğrulayın.

Adres eşleştirme isteğe bağlıdır. Kullanılacaksa `HIZLIULASIM_PHARMACY_MAPBOX_TOKEN` değerini CMS sunucusunda tanımlayın.

Yerel PHP testi

```sh
php wordpress/tests/nobetci-eczaneler.test.php
```
