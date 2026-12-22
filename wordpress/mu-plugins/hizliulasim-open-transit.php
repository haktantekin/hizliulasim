<?php
/**
 * Plugin Name: Hızlı Ulaşım – Açık Ulaşım Verileri
 * Description: Metro İstanbul ekipman yedeği, İzmir raylı sistem ve iskeleleri, İstanbul deniz ulaşımı.
 * Version: 1.0.0
 */
declare(strict_types=1);

namespace HizliUlasim\OpenTransit;

use RuntimeException;
use Throwable;
use WP_REST_Response;

if (!defined('ABSPATH')) {
    exit;
}

const KEY = 'hu_open_transit_';
const CATALOGS = ['izmir' => 'İzmir raylı sistemleri ve iskeleleri', 'istanbul' => 'İstanbul vapur hatları ve iskeleleri'];
const EQUIPMENT = ['Asansör', 'Yürüyen Merdiven'];

function ensure(bool $condition, string $message = 'Kaynak verisi eksik veya geçersiz.'): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function request(string $url, ?string $group = null): array
{
    $args = ['timeout' => $group === null ? 8 : 3, 'limit_response_size' => 4 * 1024 * 1024,
        'redirection' => 0, 'headers' => ['Accept' => 'application/json, application/geo+json']];
    if ($group !== null) {
        $args['headers']['Content-Type'] = 'application/json';
        $args['body'] = json_encode(['EquipmentGroupName' => $group], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        $response = wp_safe_remote_post($url, $args);
    } else {
        $response = wp_safe_remote_get($url, $args);
    }
    $source = basename(parse_url($url, PHP_URL_PATH));
    ensure(!is_wp_error($response), $source . ' bağlantısı kurulamadı.');
    $status = wp_remote_retrieve_response_code($response);
    ensure($status === 200, $source . ' HTTP ' . $status);
    $data = json_decode(wp_remote_retrieve_body($response), true, 40, JSON_THROW_ON_ERROR);
    ensure(is_array($data), $source . ' yanıtı geçersiz.');
    return $data;
}

function rows(array $list, int $min = 1, int $max = 5000): array
{
    ensure(array_is_list($list) && count($list) >= $min && count($list) <= $max, 'Beklenmeyen kayıt sayısı.');
    return $list;
}

function label(mixed $s): string
{
    ensure(is_string($s) && trim($s) !== '' && strlen($s) <= 512);
    return trim($s);
}

function number(mixed $id): int
{
    ensure(is_int($id) && $id > 0);
    return $id;
}

function acquire(string $key, int $ttl): bool
{
    $name = KEY . 'lock_' . $key;
    $until = (int) get_option($name, 0);
    if ($until > time()) {
        return false;
    }
    if ($until) {
        delete_option($name);
    }
    return add_option($name, time() + $ttl, '', false);
}

// Return only the public fields used by the site. Never expose asset identifiers.
function equipmentItems(array $payload, string $group): array
{
    ensure(($payload['Success'] ?? false) === true);
    $items = [];
    foreach (rows($payload['Data'][0]['Equipments'] ?? throw new RuntimeException('Ekipman listesi yok.'), 0) as $r) {
        ensure(($r['Group'] ?? null) === $group);
        $items[] = [
            'group' => $group, 'lineId' => number($r['LineId'] ?? null), 'line' => label($r['LineName'] ?? null),
            'stationId' => number($r['StationId'] ?? null), 'station' => label($r['StationName'] ?? null),
            'reason' => label($r['Type'] ?? null),
        ];
    }
    return $items;
}

function equipment(): WP_REST_Response
{
    $key = KEY . 'equipment';
    $cache = get_option($key, []);
    $now = time();
    // Keep the lease even after a failed request to throttle retries from concurrent visitors.
    if (($cache['next'] ?? 0) <= $now && acquire('equipment', 25)) {
        $retry = false;
        foreach (EQUIPMENT as $group) {
            if (($cache[$group]['time'] ?? 0) > $now - 110) {
                continue;
            }
            try {
                $payload = request('https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetFaultyEquipmentDetails', $group);
                $cache[$group] = ['items' => equipmentItems($payload, $group), 'time' => time()];
            } catch (Throwable $e) {
                $retry = true;
            }
        }
        $cache['next'] = time() + ($retry ? 30 : 120);
        update_option($key, $cache, false);
    }
    $items = $missing = [];
    $oldest = time();
    foreach (EQUIPMENT as $group) {
        if (($cache[$group]['time'] ?? 0) < time() - 360) {
            $missing[] = $group;
            continue;
        }
        $oldest = min($oldest, $cache[$group]['time']);
        array_push($items, ...$cache[$group]['items']);
    }
    return new WP_REST_Response(['items' => $items, 'unavailable' => $missing, 'checked' => gmdate('c', $oldest)],
        count($missing) === 2 ? 503 : 200, ['Cache-Control' => 'no-store']);
}

function izmirApi(string $path): array
{
    return request('https://openapi.izmir.bel.tr/api/' . $path);
}

function stops(array $data, string $kind, int $min): array
{
    $out = [];
    $izban = $kind === 'izban';
    $idKey = $kind === 'pier' ? 'IskeleId' : 'IstasyonId';
    $nameKey = $izban ? 'IstasyonAdi' : 'Adi';
    foreach (rows($data, $min) as $r) {
        if (in_array($kind, ['metro', 'pier'], true) && ($r['AktifMi'] ?? null) !== true) {
            continue;
        }
        $id = number($r[$idKey] ?? null);
        ensure(!isset($out[$id]));
        $x = $r['Boylam'] ?? null;
        $y = $r['Enlem'] ?? null;
        ensure(is_numeric($x) && is_numeric($y) && $x > 25 && $x < 29 && $y > 37 && $y < 40);
        $row = [$idKey => $id, $nameKey => label($r[$nameKey] ?? null),
            'Enlem' => $izban ? (string) $y : (float) $y, 'Boylam' => $izban ? (string) $x : (float) $x];
        if ($izban) {
            ensure(is_int($r['IstasyonSirasi'] ?? null));
            $row['IstasyonSirasi'] = $r['IstasyonSirasi'];
        } elseif ($kind === 'metro') {
            $row += ['AktifMi' => true, 'Sira' => number($r['Sira'] ?? null)];
        } elseif ($kind === 'pier') {
            ensure(is_bool($r['ArabaliVapurIskelesiMi'] ?? null));
            $row += ['AktifMi' => true, 'ArabaliVapurIskelesiMi' => $r['ArabaliVapurIskelesiMi']];
        }
        $out[$id] = $row;
    }
    if ($izban) {
        usort($out, fn($a, $b) => $b['IstasyonSirasi'] <=> $a['IstasyonSirasi']);
    } elseif ($kind === 'metro') {
        usort($out, fn($a, $b) => $a['Sira'] <=> $b['Sira']);
    }
    return rows(array_values($out), $min);
}

function frequencies(array $data, int $minimum): array
{
    $out = [];
    foreach (rows($data, $minimum) as $r) {
        $d = number($r['TarifeId'] ?? null);
        $n = number($r['Sira'] ?? null);
        ensure($d <= 3 && is_numeric($r['Aralik'] ?? null) && $r['Aralik'] > 0);
        $entry = ['Sira' => $n, 'TarifeId' => $d, 'Aralik' => (float) $r['Aralik'], 'SeferId' => number($r['SeferId'] ?? null)];
        foreach (['BaslangicSaati', 'BitisSaati'] as $k) {
            ensure(preg_match('/^[0-2]\d:[0-5]\d:[0-5]\d$/D', $r[$k] ?? '') === 1);
            $entry[$k] = $r[$k];
        }
        $out[] = $entry;
    }
    return $out;
}

function izmir(): array
{
    $izban = stops(izmirApi('izban/istasyonlar'), 'izban', 41);
    $metro = stops(izmirApi('metro/istasyonlar'), 'metro', 24);
    $service = frequencies(izmirApi('metro/sefersaatleri'), 3);
    $piers = stops(izmirApi('izdeniz/iskeleler'), 'pier', 11);
    $trams = [];
    foreach (rows(izmirApi('tramvay/hatlar'), 8, 32) as $line) {
        $id = number($line['HatId'] ?? null);
        ensure(!isset($trams[$id]));
        $trams[$id] = [
            'id' => $id, 'label' => label($line['Adi'] ?? null) . ' · ' . label($line['Aciklama'] ?? null),
            'stops' => stops(izmirApi('tramvay/istasyonlar/' . $id), 'tram', 2),
            'service' => frequencies(izmirApi('tramvay/seferler/' . $id), $id === 8 ? 0 : 1),
        ];
    }
    $trams = array_values($trams);
    return compact('izban', 'metro', 'service', 'piers', 'trams');
}

function features(string $name): array
{
    $meta = request('https://data.ibb.gov.tr/api/3/action/package_show?id=deniz-ulasim-' . $name . '-vektor-verisi');
    foreach ($meta['result']['resources'] ?? [] as $r) {
        if (strtolower($r['format'] ?? '') !== 'geojson') {
            continue;
        }
        $url = $r['url'] ?? '';
        ensure(preg_match('~^https://data\.ibb\.gov\.tr/dataset/[\da-f-]+/resource/[\da-f-]+/download/[\w.-]+\.geojson$~iD', $url) === 1);
        $geo = request($url);
        ensure(($geo['type'] ?? '') === 'FeatureCollection');
        return rows($geo['features'] ?? []);
    }
    throw new RuntimeException('İBB GeoJSON kaynağı bulunamadı.');
}

function coordinate(array $point): array
{
    [$x, $y] = $point + [null, null];
    ensure(is_numeric($x) && is_numeric($y) && $x > 27 && $x < 31 && $y > 40 && $y < 42);
    return [round((float) $x, 6), round((float) $y, 6)];
}

function istanbul(): array
{
    $lines = $piers = [];
    foreach (features('hatlari') as $f) {
        $p = $f['properties'] ?? [];
        $g = $f['geometry'] ?? [];
        ensure(($g['type'] ?? '') === 'LineString');
        $lines[] = [
            'name' => label($p['ISIM_HAT'] ?? null), 'route' => label($p['HAT_ROTA'] ?? null),
            'operator' => label($p['TUR_HAT'] ?? null), 'path' => array_map(__NAMESPACE__ . '\coordinate', rows($g['coordinates'] ?? [], 2, 50000)),
        ];
    }
    foreach (features('istasyonlari') as $f) {
        ensure(($f['geometry']['type'] ?? '') === 'Point');
        [$lng, $lat] = coordinate($f['geometry']['coordinates'] ?? []);
        $piers[] = ['name' => label($f['properties']['ISKELE_AD'] ?? null), 'lng' => $lng, 'lat' => $lat];
    }
    ensure(count($lines) >= 67 && count(array_unique(array_column($lines, 'name'))) >= 43
        && count(array_unique(array_column($piers, 'name'))) >= 98, 'İBB hat veya iskele kapsamı eksik.');
    return compact('lines', 'piers');
}

function validateChange(string $city, array $data, array $last): void
{
    foreach ($data as $key => $values) {
        ensure(count($values) >= 0.85 * count($last[$key] ?? []), 'Kapsam kaybı nedeniyle önceki sürüm korundu.');
    }
    if ($city === 'izmir') {
        $old = array_column($last['trams'] ?? [], null, 'id');
        foreach ($data['trams'] as $tram) {
            $previous = $old[$tram['id']] ?? [];
            ensure(count($tram['stops']) >= 0.85 * count($previous['stops'] ?? []));
            ensure(!$previous || !$previous['service'] || !empty($tram['service']));
        }
    }
}

function refresh(string $city): void
{
    if (!isset(CATALOGS[$city]) || !acquire($city, 240)) {
        return;
    }
    $key = KEY . $city;
    try {
        if (function_exists('set_time_limit')) {
            @set_time_limit(110);
        }
        $data = $city === 'izmir' ? izmir() : istanbul();
        validateChange($city, $data, get_option($key, []));
        $data['date'] = wp_date('Y-m-d', time(), new \DateTimeZone('Europe/Istanbul'));
        $data['checked'] = gmdate('c');
        $data['schema'] = 1;
        $data['city'] = $city;
        ensure(update_option($key, $data, false) || get_option($key) === $data, 'Katalog kaydedilemedi.');
        delete_option($key . '_error');
        wp_clear_scheduled_hook($key . '_retry');
    } catch (Throwable $error) {
        $message = $error instanceof RuntimeException ? $error->getMessage() : 'Kaynak biçimi doğrulanamadı.';
        update_option($key . '_error', $message, false);
        if (current_action() !== $key . '_retry' && !wp_next_scheduled($key . '_retry')) {
            wp_schedule_single_event(time() + 1800, $key . '_retry');
        }
    } finally {
        delete_option(KEY . 'lock_' . $city);
    }
}

foreach (array_keys(CATALOGS) as $city) {
    add_action(KEY . $city, static fn() => refresh($city));
    add_action(KEY . $city . '_retry', static fn() => refresh($city));
}

add_action('init', static function (): void {
    foreach (array_keys(CATALOGS) as $i => $city) {
        if (!wp_next_scheduled(KEY . $city)) {
            wp_schedule_event(time() + 60 + 300 * $i, 'twicedaily', KEY . $city);
        }
    }
});

register_deactivation_hook(__FILE__, static function (): void {
    foreach (array_keys(CATALOGS) as $city) {
        wp_clear_scheduled_hook(KEY . $city);
        wp_clear_scheduled_hook(KEY . $city . '_retry');
    }
});

add_action('rest_api_init', static function (): void {
    register_rest_route('hizliulasim/v1', '/open-transit/equipment', [
        'methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => __NAMESPACE__ . '\equipment',
    ]);
    foreach (array_keys(CATALOGS) as $city) {
        register_rest_route('hizliulasim/v1', '/open-transit/' . $city, [
            'methods' => 'GET', 'permission_callback' => '__return_true',
            'callback' => static function () use ($city) {
                $data = get_option(KEY . $city);
                return is_array($data)
                    ? new WP_REST_Response($data, 200, ['Cache-Control' => 'public, max-age=60'])
                    : new WP_REST_Response(['error' => 'NOT_READY'], 503, ['Cache-Control' => 'no-store']);
            },
        ]);
    }
});

add_action('admin_post_' . KEY . 'run', static function (): void {
    if (!current_user_can('manage_options')) {
        wp_die('Yetki yok.', '', ['response' => 403]);
    }
    check_admin_referer(KEY . 'run');
    refresh(sanitize_key((string) ($_POST['city'] ?? '')));
    wp_safe_redirect(admin_url('tools.php?page=hu-open-transit'));
    exit;
});

add_action('admin_menu', static function (): void {
    add_management_page('Açık Ulaşım Verileri', 'Açık Ulaşım Verileri', 'manage_options', 'hu-open-transit', static function (): void {
        $zone = new \DateTimeZone('Europe/Istanbul');
        $format = static fn($time) => $time ? wp_date('d.m.Y H:i:s', $time, $zone) : '—';
        echo '<div class="wrap"><h1>Açık Ulaşım Verileri</h1>';
        echo '<p>Metro İstanbul ekipman yedeği istek geldiğinde yenilenir. Kataloglar 12 saatte bir kontrol edilir. Saatler Türkiye saatidir.</p>';
        foreach (CATALOGS as $city => $title) {
            $key = KEY . $city;
            $data = get_option($key, []);
            $next = wp_next_scheduled($key);
            echo '<h2>' . esc_html($title) . '</h2>';
            echo '<p>Son başarılı aktarım ' . esc_html($format(strtotime($data['checked'] ?? ''))) .
                ' · Sonraki görev ' . esc_html($format($next)) . '</p>';
            if ($data) {
                echo '<p>' . esc_html($city === 'izmir'
                    ? sprintf('%d İZBAN istasyonu · %d metro istasyonu · %d tramvay yönü · %d iskele',
                        count($data['izban']), count($data['metro']), count($data['trams']), count($data['piers']))
                    : sprintf('%d hat · %d güzergâh · %d iskele',
                        count(array_unique(array_column($data['lines'], 'name'))), count($data['lines']), count($data['piers']))) . '</p>';
            }
            if ($error = get_option($key . '_error')) {
                echo '<p role="alert">' . esc_html($error . ' Yeniden deneme ' . $format(wp_next_scheduled($key . '_retry'))) . '</p>';
            }
            echo '<form action="' . esc_url(admin_url('admin-post.php')) . '" method="post">';
            wp_nonce_field(KEY . 'run');
            echo '<input type="hidden" name="action" value="' . esc_attr(KEY . 'run') . '">';
            echo '<input type="hidden" name="city" value="' . esc_attr($city) . '">';
            submit_button($city === 'izmir' ? 'İzmir verilerini güncelle' : 'İstanbul vapur verilerini güncelle', 'secondary');
            echo '</form>';
        }
        echo '</div>';
    });
});
