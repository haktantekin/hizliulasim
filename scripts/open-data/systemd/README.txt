Hızlı Ulaşım veri görevleri

VDS üzerinde bölgesel ulaşım her gün Türkiye saatiyle 04.37'de, minibüsler
05.12'de yenilenir. Saatlik ara çalıştırmalar sadece güncellemesi eksik
kaynaklara gider. Son geçerli dosya başarısız yanıtlarla değiştirilmez.
Takvimler il bazında birleştirilir. Kesinti 24 saat sürerse 15 dakikalık
kontrolde toplu e-posta gönderilir. İyileşme yeni uyarıya izin verir.
Aynı veri doğrulanmışsa değişiklik olmaması hata sayılmaz.

Sunucuda /opt/hu-transit/app altında scripts/open-data içindeki Python
dosyalarını ve wordpress/plugins/hizliulasim-regional/resources.json dosyasını
aynı dizin yapısıyla tutun. Bu dosyaları ve /opt/hu-transit/deps altındaki
regional-requirements.txt bağımlılıklarını yönetici yükler. Python 3.12,
curl ve flock gereklidir. Görevleri çalıştıran hutransit kullanıcısı program
dosyalarına yazamaz. Yeni kaynak eklerken ilgili kayıt listesini güncelleyin
ve bu dosyaları web dağıtımından ayrı olarak sunucuya kurun.

Yalnız bu görev için /opt/hu-transit/tls/issuers.pem içine sistem kökleriyle
openssl verify doğrulamasından geçen Sectigo Public Server Authentication
CA DV R36 ve GeoTrust TLS RSA CA G1 ara sertifikaları kurulur. Ubuntu curl
sistem CApath dizinini de kullanır. TLS doğrulamasını açık tutun.
Yalnız root tarafından okunabilen /etc/hu-transit/smtp.json dosyası
SMTP_HOST, SMTP_PORT (465 metni), SMTP_USER, SMTP_PASS ve CONTACT_TO
alanlarını içerir. systemd bu dosyayı sadece uyarı servisine sunar.

hutransit /var/lib/hu-transit/state (0700) ve /var/lib/hu-transit/data
altındaki regional-data ve minibus-data dizinlerine (0755) yazar. İlk
kurulumda son doğrulanmış .json.gz ve calendars.json dosyalarını yükleyin.
HU_BUILD_ON_VDS=1 olan web süreci bu dizinleri salt okunur kullanır.
Yerel testlerde HU_TRANSIT_DATA_DIR ile veri dizini seçilebilir.
GitHub iş akışları eski yedek dalları yalnızca elle yeniler.

systemd dosyalarını /etc/systemd/system/ altına kurduktan sonra
systemctl daemon-reload
systemctl enable --now hu-transit@regional.timer hu-transit@minibus.timer hu-transit-alert.timer
systemctl start hu-transit@regional.service hu-transit@minibus.service hu-transit-alert.service
systemctl list-timers 'hu-transit*'
journalctl -u hu-transit@regional -u hu-transit@minibus -u hu-transit-alert --since today
