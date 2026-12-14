<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
require __DIR__ . '/../mu-plugins/hizliulasim-eskisehir/source.php';

function check(bool $ok, string $message): void
{
    if (!$ok) {
        throw new RuntimeException($message);
    }
}

function rejects(callable $test, string $message): void
{
    try {
        $test();
    } catch (RuntimeException) {
        return;
    }
    throw new RuntimeException($message);
}

function fixture(string $body): string
{
    return iconv('UTF-8', 'Windows-1254', '<html><head><meta charset="iso-8859-9"></head><body>' . $body . '</body></html>');
}

$directory = fixture(<<<'HTML'
<select>
  <option value="ulasim-hizmetleri-otobus-saatleri-dvm.php?otobus_hat_id=&amp;menu_id=57"></option>
  <option value="ulasim-hizmetleri-otobus-saatleri-dvm.php?otobus_hat_id=14&amp;menu_id=57">11 - KIRMIZI - ŞİRİN MAHALLE - MERKEZ</option>
  <option value="ulasim-hizmetleri-otobus-saatleri-dvm.php?otobus_hat_id=15&amp;menu_id=57">11 - SİYAH - YENİ MAHALLE - MERKEZ</option>
</select>
HTML);
[$red, $black] = hizliulasim_eskisehir_parse_directory($directory);
check($red['slug'] === '11-kirmizi' && $black['slug'] === '11-siyah', 'Hat rengine göre ayrı adres oluşmalı.');
check($red['name'] === 'ŞİRİN MAHALLE - MERKEZ' && $red['id'] === '14', 'Belediyenin kimliği ve Türkçe hat adı korunmalı.');
rejects(fn() => hizliulasim_eskisehir_parse_directory(substr($directory, 0, -7)), 'Kesilmiş sayfa kabul edilmemeli.');

$details = <<<'HTML'
<div class="blog_block">
  <div><img src="/img_genel/otobus_kirmizi.png"><h2>11</h2></div>
  <table class="tableee_saat">
    <thead><tr><th><span>HAT NOTLARI</span></th></tr></thead>
    <tbody>
      <tr><td bgcolor=""></td><td>OTOBÜS SEFERLERİ ÇALIŞMA SAATİ GÜNCELLEME TARİHİ: 02.02.2026</td></tr>
      <tr><td bgcolor="#FF0000"></td><td>Gece Merkez’e uğrar.</td></tr>
    </tbody>
  </table>
  <div><table><tr><td><img src="/img_genel/otobus_gidis_ok.png"></td><td class="beyazbaslik">GİDİŞ GÜZERGAHI</td></tr></table>
    <p>MERKEZ * YENİ CADDE * ŞİRİN MAHALLE</p>
  </div>
  <div><table class="tableee_saat">
    <thead><tr><th colspan="3" class="baslik_icerik">MERKEZ</th></tr>
      <tr><th>SAAT</th><th>DAKİKA</th><th>PAZAR VE<br>RESMİ TATİLLER</th></tr></thead>
    <tbody>
      <tr><td>06</td><td><span>10</span><span>25</span></td><td><span>45</span></td></tr>
      <tr><td>00</td><td><span style="color:#FF0000">00</span></td><td></td></tr>
      <tr><td>Se</td><td><span>05</span></td><td></td></tr>
    </tbody>
  </table></div>
  <div><table><tr><td><img src="/img_genel/otobus_donus_ok.png"></td><td class="beyazbaslik">DÖNÜŞ GÜZERGAHI</td></tr></table>
    <p>ŞİRİN MAHALLE * MERKEZ</p>
  </div>
</div>
HTML;
$detail = hizliulasim_eskisehir_parse_detail(fixture($details), $red);
[$outbound, $return] = $detail['directions'];
check($detail['updatedAt'] === '2026-02-02', 'Tarife tarihi ayrı tutulmalı.');
check($outbound['route'] === ['MERKEZ', 'YENİ CADDE', 'ŞİRİN MAHALLE'], 'Güzergâh sırası korunmalı.');
check(array_column($outbound['schedules'][0]['departures'], 'time') === ['06:10', '06:25', '00:00'], 'Gece seferi korunmalı ve eksik saatten sefer üretilmemeli.');
check($outbound['schedules'][0]['departures'][2]['note'] === 'Gece Merkez’e uğrar.', 'Renk açıklaması ilgili kalkışa bağlanmalı.');
check($outbound['schedules'][1]['label'] === 'PAZAR VE RESMİ TATİLLER' && $outbound['schedules'][1]['departures'][0]['time'] === '06:45', 'Pazar ve tatil saatleri kendi grubunda gösterilmeli.');
check($return['name'] === 'ŞİRİN MAHALLE' && $return['schedules'] === [], 'Belediye dönüşü saat vermeden yayımladıysa saat üretilmemeli.');
check(str_contains($detail['notes'][1], 'Se 05'), 'Kaynakta belirsiz kalkış not olarak kalmalı.');
rejects(fn() => hizliulasim_eskisehir_parse_detail(fixture($details), $black), 'Yanlış renkteki belediye detay sayfası kabul edilmemeli.');
rejects(fn() => hizliulasim_eskisehir_parse_detail(fixture(str_replace('<td><span>45</span></td>', '', $details)), $red), 'Eksik tarife sütunu kabul edilmemeli.');

echo "Eskişehir kaynak kontrolleri geçti.\n";
