<?php
/**
 * Plugin Name: Hızlı Ulaşım – Türkiye Nöbetçi Eczaneleri
 * Description: İl bazında doğrulanmış nöbet çizelgelerini WordPress'te saklar. Veri: Eczane Adresi (CC BY 4.0).
 * Version: 1.0.0
 */
namespace HU\NationalPharmacies;

defined('ABSPATH') || exit;

const EVENT = 'hu_national_pharmacy_batch';
const PREFIX = 'hu_national_pharmacy_';
const CITIES = [
    'adana' => 'Adana', 'adiyaman' => 'Adıyaman', 'afyonkarahisar' => 'Afyonkarahisar', 'agri' => 'Ağrı',
    'aksaray' => 'Aksaray', 'amasya' => 'Amasya', 'ankara' => 'Ankara', 'antalya' => 'Antalya',
    'ardahan' => 'Ardahan', 'artvin' => 'Artvin', 'aydin' => 'Aydın', 'balikesir' => 'Balıkesir',
    'bartin' => 'Bartın', 'batman' => 'Batman', 'bayburt' => 'Bayburt', 'bilecik' => 'Bilecik',
    'bingol' => 'Bingöl', 'bitlis' => 'Bitlis', 'bolu' => 'Bolu', 'burdur' => 'Burdur',
    'bursa' => 'Bursa', 'canakkale' => 'Çanakkale', 'cankiri' => 'Çankırı', 'corum' => 'Çorum',
    'denizli' => 'Denizli', 'diyarbakir' => 'Diyarbakır', 'duzce' => 'Düzce', 'edirne' => 'Edirne',
    'elazig' => 'Elazığ', 'erzincan' => 'Erzincan', 'erzurum' => 'Erzurum', 'eskisehir' => 'Eskişehir',
    'gaziantep' => 'Gaziantep', 'giresun' => 'Giresun', 'gumushane' => 'Gümüşhane', 'hakkari' => 'Hakkari',
    'hatay' => 'Hatay', 'igdir' => 'Iğdır', 'isparta' => 'Isparta', 'istanbul' => 'İstanbul',
    'izmir' => 'İzmir', 'kahramanmaras' => 'Kahramanmaraş', 'karabuk' => 'Karabük', 'karaman' => 'Karaman',
    'kars' => 'Kars', 'kastamonu' => 'Kastamonu', 'kayseri' => 'Kayseri', 'kirikkale' => 'Kırıkkale',
    'kirklareli' => 'Kırklareli', 'kirsehir' => 'Kırşehir', 'kilis' => 'Kilis', 'kocaeli' => 'Kocaeli',
    'konya' => 'Konya', 'kutahya' => 'Kütahya', 'malatya' => 'Malatya', 'manisa' => 'Manisa',
    'mardin' => 'Mardin', 'mersin' => 'Mersin', 'mugla' => 'Muğla', 'mus' => 'Muş',
    'nevsehir' => 'Nevşehir', 'nigde' => 'Niğde', 'ordu' => 'Ordu', 'osmaniye' => 'Osmaniye',
    'rize' => 'Rize', 'sakarya' => 'Sakarya', 'samsun' => 'Samsun', 'siirt' => 'Siirt',
    'sinop' => 'Sinop', 'sivas' => 'Sivas', 'sanliurfa' => 'Şanlıurfa', 'sirnak' => 'Şırnak',
    'tekirdag' => 'Tekirdağ', 'tokat' => 'Tokat', 'trabzon' => 'Trabzon', 'tunceli' => 'Tunceli',
    'usak' => 'Uşak', 'van' => 'Van', 'yalova' => 'Yalova', 'yozgat' => 'Yozgat',
    'zonguldak' => 'Zonguldak',
];

function local_time($timestamp, $format = 'Y-m-d') {
    return (new \DateTimeImmutable('@' . $timestamp))->setTimezone(new \DateTimeZone('Europe/Istanbul'))->format($format);
}

function instant($value) {
    if (!is_string($value) || !preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/D', $value)) return false;
    $parts = date_parse($value);
    return ($parts['error_count'] || $parts['warning_count']) ? false : strtotime($value);
}

function normalize($slug, $data, $now) {
    $date = $data['date'] ?? '';
    $fetched = instant($data['dataSource']['fetchedAt'] ?? null);
    if (!isset(CITIES[$slug]) || ($data['query']['city'] ?? '') !== $slug ||
        !in_array($date, [local_time($now), local_time($now - 86400)], true) ||
        !$fetched || $fetched > $now + 300 || $fetched < $now - 3 * 86400 ||
        ($data['published'] ?? false) !== true || ($data['truncated'] ?? true) !== false ||
        !is_array($data['pharmacies'] ?? null) || count($data['pharmacies']) !== ($data['total'] ?? null)) return null;
    $empty = ($data['status'] ?? '') === 'official_empty' && !$data['total'];
    if (!$empty && ($data['status'] ?? '') !== 'ok') return null;
    $records = [];
    foreach ($data['pharmacies'] as $row) {
        if (!is_array($row) || ($row['city'] ?? '') !== CITIES[$slug] || !is_int($row['id'] ?? null)) continue;
        $from = instant($row['dutyStart'] ?? null);
        $until = instant($row['dutyEnd'] ?? null);
        if (($row['timePrecision'] ?? '') !== 'exact' || !$from || !$until || $until <= $from ||
            $until - $from > 48 * 3600 || local_time($from) > $date || local_time($until) < $date) continue;
        $text = static function ($key) use ($row) {
            return is_string($row[$key] ?? null) ? sanitize_text_field($row[$key]) : '';
        };
        $name = $text('name');
        $address = $text('address');
        $district = $text('district');
        if (!$name || !$address || !$district) continue;
        $lat = $row['lat'] ?? null;
        $lng = $row['lng'] ?? null;
        $mapped = ($row['coordPrecision'] ?? 'exact') === 'exact' && is_numeric($lat) && is_numeric($lng)
            && $lat >= 35.5 && $lat <= 42.5 && $lng >= 25.5 && $lng <= 45;
        $id = 'ea-' . $slug . '-' . abs($row['id']) . '-' . $from;
        $records[$id] = [
            'id' => $id, 'name' => $name, 'province' => CITIES[$slug], 'district' => $district,
            'address' => $address, 'phone' => $text('phoneE164') ?: ($text('phone') ?: null),
            'latitude' => $mapped ? (float) $lat : null, 'longitude' => $mapped ? (float) $lng : null,
            'opensAt' => local_time($from, 'H:i'), 'closesAt' => local_time($until, 'H:i'),
            'startsAt' => $from, 'endsAt' => $until,
        ];
    }
    if (!$records && !$empty) return null;
    return ['date' => $date, 'sourceTime' => $fetched, 'records' => $records, 'skipped' => $data['total'] - count($records)];
}

// Keep yesterday's still-running night shifts across the source's daily rollover.
function merge_day($old, $new, $now) {
    $days = $old['days'] ?? [];
    $date = $new['date'];
    if (($days[$date]['sourceTime'] ?? 0) > $new['sourceTime']) return $old;
    $days[$date] = $new;
    $days = array_intersect_key($days, array_flip([local_time($now), local_time($now - 86400)]));
    krsort($days);
    return ['checked' => $now, 'days' => $days, 'failed' => false];
}

function active_schedule($state, $now) {
    $rows = [];
    foreach ($state['days'] ?? [] as $day) {
        foreach ($day['records'] as $id => $row) {
            if ($row['endsAt'] <= $now || isset($rows[$id])) continue;
            $row['dutyStatus'] = $row['startsAt'] > $now ? 'upcoming' : 'active';
            $rows[$id] = $row;
        }
    }
    return $rows;
}

function refresh($slug) {
    if (!isset(CITIES[$slug])) return;
    $key = PREFIX . $slug;
    $old = get_option($key, []);
    $response = wp_safe_remote_get('https://eczaneadresi.com/api/public/v1/duty-pharmacies?city=' . $slug . '&limit=200', [
        'headers' => ['Accept' => 'application/json'], 'timeout' => 6, 'redirection' => 1,
        'limit_response_size' => 1024 * 1024, 'user-agent' => 'HizliUlasim/1.0 (https://hizliulasim.com/iletisim)',
    ]);
    $now = time();
    $data = wp_remote_retrieve_response_code($response) === 200 ? json_decode(wp_remote_retrieve_body($response), true) : null;
    $new = is_array($data) ? normalize($slug, $data, $now) : null;
    if ($new && $new['date'] === local_time($now)) {
        $state = merge_day($old, $new, $now);
    } else {
        $state = $old;
        $state['failed'] = true;
    }
    $state['attempt'] = $now;
    update_option($key, $state, false);
}

function states() {
    $keys = array_keys(CITIES);
    if (function_exists('wp_prime_option_caches')) {
        wp_prime_option_caches(array_map(static fn($slug) => PREFIX . $slug, $keys));
    }
    $all = [];
    foreach ($keys as $slug) $all[$slug] = get_option(PREFIX . $slug, []);
    return $all;
}

function batch() {
    $now = time();
    $lock = PREFIX . 'lock';
    if ((int) get_option($lock, 0) < $now - 120) delete_option($lock);
    if (!add_option($lock, $now, '', false)) return;
    try {
        $due = [];
        foreach (states() as $slug => $state) {
            $last = $state['attempt'] ?? 0;
            $today = isset($state['days'][local_time($now)]);
            $delay = !empty($state['failed']) ? 900 : ($today ? 7200 : 0);
            if ($now - $last >= $delay) $due[$slug] = $last;
        }
        asort($due);
        foreach (array_slice(array_keys($due), 0, 6) as $slug) {
            refresh($slug);
            if (time() - $now >= 15) break;
        }
    } finally {
        delete_option($lock);
    }
}

add_filter('cron_schedules', static function ($schedules) {
    $schedules[EVENT] = ['interval' => 120, 'display' => 'Nöbet listelerini sırayla kontrol et'];
    return $schedules;
});
add_action(EVENT, __NAMESPACE__ . '\batch');
add_action('init', static function () {
    if (!wp_next_scheduled(EVENT)) wp_schedule_event(time() + 15, EVENT, EVENT);
});
register_deactivation_hook(__FILE__, static function () { wp_clear_scheduled_hook(EVENT); });

// Optional, dated initial export for installation. Never read during public requests.
register_activation_hook(__FILE__, static function () {
    $file = __DIR__ . '/hu-pharmacy-start.json.gz';
    if (!is_file($file) || !function_exists('gzdecode')) return;
    $seed = json_decode(gzdecode(file_get_contents($file)), true);
    $now = time();
    foreach (CITIES as $slug => $name) {
        $day = normalize($slug, $seed[$slug] ?? [], $now);
        if ($day) update_option(PREFIX . $slug, merge_day(get_option(PREFIX . $slug, []), $day, $now), false);
    }
});

function collection() {
    $now = time();
    $rows = [];
    $covered = [];
    foreach (states() as $slug => $state) {
        $city = active_schedule($state, $now);
        if (!$city) continue;
        $covered[$slug] = true;
        $rows += $city;
    }
    // Keep the original endpoint and its manual editor intact. İBB remains Istanbul's fallback.
    $legacy = function_exists('hu_get_duty_pharmacies') ? hu_get_duty_pharmacies()->get_data() : [];
    $manual = [];
    $identities = [];
    foreach ($legacy['pharmacies'] ?? [] as $item) {
        if (str_starts_with($item['id'], 'ibb-') && isset($covered['istanbul'])) continue;
        $identities[hu_duty_pharmacy_identity($item)] = true;
        $manual[] = $item;
    }
    foreach ($rows as $id => $row) {
        if ($identities && isset($identities[hu_duty_pharmacy_identity($row)])) unset($rows[$id]);
    }
    $response = rest_ensure_response([
        'pharmacies' => array_merge($manual, array_values($rows)),
        'automaticStatus' => $rows || ($legacy['automaticStatus'] ?? '') === 'available' ? 'available' : 'unavailable',
        'provinces' => array_values(CITIES),
        'attribution' => 'Veri: Eczane Adresi (https://eczaneadresi.com) · CC BY 4.0 · Düzenlenmiş nöbet listesi',
    ]);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/national-duty-pharmacies', [
        'methods' => 'GET', 'callback' => __NAMESPACE__ . '\collection', 'permission_callback' => '__return_true',
    ]);
});

add_action('admin_menu', static function () {
    add_submenu_page('edit.php?post_type=hu_duty_pharmacy', 'Türkiye Nöbetçi Eczaneleri', 'Türkiye Aktarımı',
        'manage_options', 'hu-national-pharmacies', __NAMESPACE__ . '\dashboard');
});

function dashboard() {
    if (!current_user_can('manage_options')) return;
    if (isset($_POST['hu_city'])) {
        check_admin_referer(EVENT);
        refresh(sanitize_key($_POST['hu_city']));
    }
    $now = time();
    $states = states();
    $counts = [];
    foreach ($states as $slug => $state) $counts[$slug] = count(active_schedule($state, $now));
    $next = wp_next_scheduled(EVENT);
    ?>
    <div class="wrap"><h1>Türkiye Nöbetçi Eczaneleri</h1>
    <p><strong><?= count(array_filter($counts)) ?> / 81 il · <?= array_sum($counts) ?> devam eden veya planlanan nöbet</strong></p>
    <p>Veri: <a href="https://eczaneadresi.com/">Eczane Adresi</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
    · Saatler Türkiye saatine çevrilir. Adresi veya kesin nöbet aralığı olmayan kayıtlar atlanır.</p>
    <p>İller sırayla güncellenir. Sonraki görev <?= $next ? esc_html(local_time($next, 'd.m.Y H:i')) : 'henüz planlanmadı' ?>.
    Aktarım başarısız olursa yalnızca süresi dolmamış nöbetler korunur.</p>
    <form method="post"><?php wp_nonce_field(EVENT); ?>
    <table class="widefat striped"><thead><tr><th>İl</th><th>Nöbet</th><th>Liste tarihi</th><th>Kaynak zamanı</th>
    <th>CMS aktarımı</th><th>Atlanan</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>
    <?php foreach (CITIES as $slug => $city) :
        $state = $states[$slug];
        $day = $state['days'][local_time($now)] ?? null;
        ?>
        <tr><td><?= esc_html($city) ?></td><td><?= $counts[$slug] ?></td><td><?= esc_html($day['date'] ?? '—') ?></td>
        <td><?= $day ? esc_html(local_time($day['sourceTime'], 'd.m H:i')) : '—' ?></td>
        <td><?= !empty($state['checked']) ? esc_html(local_time($state['checked'], 'd.m H:i')) : '—' ?></td>
        <td><?= (int) ($day['skipped'] ?? 0) ?></td>
        <td><?= !empty($state['failed']) ? 'Tekrar denenecek' : ($day ? 'Aktarıldı' : 'Bekliyor') ?></td>
        <td><button class="button" name="hu_city" value="<?= esc_attr($slug) ?>">Güncelle</button></td></tr>
    <?php endforeach; ?></tbody></table></form></div>
    <?php
}
