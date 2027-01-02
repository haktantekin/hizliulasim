# Yaya Bildirimleri · Yerel WordPress

1. Web projesinde bağımlılıklar kurulduktan sonra `node scripts/harita/prepare-walk-cms.mjs` çalıştırın.
   Komut kurulu Leaflet dosyaları ve lisansıyla birlikte eklentiyi
   `.tmp/walk-cms/hizliulasim-walk-reports` altına hazırlar. Bildirimleri pakete eklemez.
2. Hazırlanan eklenti klasörünü yerel WordPress kurulumunun `wp-content/plugins` klasörüne kopyalayın.
3. Yerel `wp-config.php` içinde WordPress yüklenmeden önce aşağıdaki değerleri ayarlayın.
   Örnek yolu çalışan Next.js projesinin mutlak yoluyla değiştirin.

```php
define('WP_ENVIRONMENT_TYPE', 'local');
define('HU_WALK_REPORT_DIR', 'D:/proje/.tmp/walk-reports');
```

4. Her iki sunucuyu yalnızca geri döngü adresinde çalıştırın. Veri klasörünü WordPress ve
   diğer web sunucularının belge köklerinin dışında tutun. Yalnızca Next.js ve PHP
   kullanıcılarına okuma ve yazma izni verin. PHP 8.1+ ile eklentiyi etkinleştirin.
5. Güncel İstanbul yaya ağı olan geliştirme sunucusunda Yol Tarifi ekranından
   bir soru işaretini açın ve gözlemi kaydedin. Yönetici hesabıyla **Yaya Bildirimleri**
   menüsünü açın. Bekleyen noktayı seçip kararı kaydedin. Harita zemini tarayıcıdan
   OpenStreetMap karolarını ister. Not ve kararlar yerel diskte kalır.

## Kararlar

`pending/<uuid>.json` ilk kaydı saklar. `decisions.json` son durumu ve sürümü tutar.
Yalnızca panelden karar verin. Eski sekmedeki bir kayıt güncel kararın üzerine yazamaz.
Kararı değiştirmek için **İncelemeye geri al** seçeneğiyle bildirimi beklemeye alın.

Yeni rota hesapları aynı konum ve sokak için onaylanan engelleri iki profilde de dışlar.
Çelişkide engel önceliklidir. Uygunluk bildirimi tek noktayı destekler, yaya ağındaki
eksik kaldırım kanıtını veya eğim kısıtlarını kaldırmaz. Bekleyen ve reddedilenler
hesaba katılmaz. Kullanıcı notları rota yanıtına aktarılmaz.

## Hızlı Ulaşım VDS

Canlı web servisi `HU_BUILD_ON_VDS=1` ile çalışır. WordPress yükleyicisinde
`HU_WALK_REPORT_DIR` değeri `/var/lib/hu-walk` olmalıdır. Klasörler yayınların
ve belge köklerinin dışında kalır. `pending` dizini huweb:www-data 2750,
`moderation` dizini www-data:huweb 2750 olmalıdır. Web servisinin yazma izni
yalnızca gelen bildirimler için açılır. CMS kararları `moderation/decisions.json`
dosyasına atomik olarak kaydeder. Harita verisi `graph/current.json` ve işaret ettiği
ağ dosyasından gelir. `hu-walk-refresh.timer` etkin sürümün veri denetimini çalıştırır.
Geçersiz veya süresi dolmuş ağ navigasyon yetkisi vermez.

Üretim denemesinde istemci, bildirim ve rota POST isteklerinde aynı rastgele
32 baytlık değeri onaltılık biçimde `X-HU-Walk-Preview` başlığında gönderir.
CMS yalnızca özetini tutar ve bildirimi Test olarak işaretler. Panel onayı gerekir.
Bu onay normal yolcuları etkilemez. Yeni hesapta test başlığı olmadan da sonucu
kontrol edin ve deneme sonunda panelden kararı geri alın.
