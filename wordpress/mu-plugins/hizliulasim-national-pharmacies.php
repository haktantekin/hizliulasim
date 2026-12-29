<?php
/**
 * Plugin Name: Hızlı Ulaşım – Türkiye Nöbetçi Eczaneleri
 * Description: İl bazında doğrulanmış nöbet çizelgelerini WordPress'te saklar. Veri: Eczane Adresi (CC BY 4.0).
 * Version: 1.3.0
 */
namespace HU\NationalPharmacies;

defined('ABSPATH') || exit;

require_once __DIR__ . '/hizliulasim-national-pharmacies/local-sources.php';
require_once __DIR__ . '/hizliulasim-national-pharmacies/titck.php';
require_once __DIR__ . '/hizliulasim-national-pharmacies/reference.php';
require_once __DIR__ . '/hizliulasim-national-pharmacies/pins.php';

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
    // A complete geocoded primary list can supersede the guest lookup even if
    // the primary service collected it before our fallback request.
    if (($days[$date]['source'] ?? 'ea') === ($new['source'] ?? 'ea')
        && ($days[$date]['sourceTime'] ?? 0) > $new['sourceTime']) return $old;
    $days[$date] = $new;
    $days = array_intersect_key($days, array_flip([local_time($now), local_time($now - 86400)]));
    krsort($days);
    return ['checked' => $now, 'days' => $days, 'failed' => false]
        + array_intersect_key($old, ['reference'=>true, 'referenceAttempt'=>true]);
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
        $today = $old['days'][local_time($now)] ?? null;
        // A dated local list must never overwrite an exact interval or an official empty day.
        if (!$today) $state = update_local($slug, $now, $state);
        $needs_schedule = !$today || ($today['source'] ?? '') === 'titck';
        $official = $needs_schedule && !usable_local($state, $now) ? fetch_titck($slug, $now) : null;
        if ($official) {
            $state = merge_day($old, $official, $now);
        } else {
            $state['failed'] = true;
            $state['reason'] = ($data['status'] ?? '') === 'pending' ? 'pending' :
                (is_array($data) ? 'invalid' : 'network');
        }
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
        $states = states();
        foreach ($states as $slug => $state) {
            $last = $state['attempt'] ?? 0;
            $today = isset($state['days'][local_time($now)]);
            $delay = !empty($state['failed']) ? 900 : ($today ? 7200 : 0);
            if (local_time($last) !== local_time($now) || $now - $last >= $delay) $due[$slug] = $last;
        }
        asort($due);
        if (isset($due['istanbul']) && !isset($states['istanbul']['days'][local_time($now)])) {
            $due = ['istanbul'=>$due['istanbul']] + $due;
        }
        foreach (array_slice(array_keys($due), 0, 6) as $slug) {
            refresh($slug);
            if (time() - $now >= 15) break;
        }
        if (time() - $now < 20) refresh_reference(states(), time());
    } finally {
        delete_option($lock);
    }
}

add_filter('cron_schedules', static function ($schedules) {
    $schedules[EVENT] = ['interval' => 120, 'display' => 'Nöbet listelerini sırayla kontrol et'];
    $schedules[PIN_EVENT] = ['interval' => 60, 'display' => 'Eksik eczane konumlarını TİTCK ile doğrula'];
    return $schedules;
});
add_action(EVENT, __NAMESPACE__ . '\batch');
add_action(PIN_EVENT, __NAMESPACE__ . '\pin_batch');
add_action('init', static function () {
    if (!wp_next_scheduled(EVENT)) wp_schedule_event(time() + 15, EVENT, EVENT);
    if (!wp_next_scheduled(PIN_EVENT)) wp_schedule_event(time() + 45, PIN_EVENT, PIN_EVENT);
});
register_deactivation_hook(__FILE__, static function () {
    wp_clear_scheduled_hook(EVENT);
    wp_clear_scheduled_hook(PIN_EVENT);
});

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

function pharmacy_key($item) {
    if (function_exists('hu_duty_pharmacy_identity')) return hu_duty_pharmacy_identity($item);
    return implode('|', [$item['name'], $item['province'], $item['district'], $item['address']]);
}

function city_schedule($state, $now) {
    $city = active_schedule($state, $now);
    $local = !isset($state['days'][local_time($now)]) ? usable_local($state, $now) : [];
    if (!$local) return add_reference($city, $state, $now);
    $exact = [];
    foreach ($city as $row) $exact[pharmacy_key($row)] = true;
    foreach ($local as $id => $row) {
        if (!isset($exact[pharmacy_key($row)])) $city[$id] = $row;
    }
    return $city;
}

// TİTCK / e-Devlet "Haritada Göster", verified 2026-12-29 against the
// corresponding name, address, phone and duty interval. Never infer a pin
// from a shared phone number or strip building/unit separators from addresses.
function verified_istanbul_pin($row) {
    if ($row['province'] !== 'İstanbul' || !str_starts_with($row['id'], 'titck-istanbul-')) return null;
    return match ([$row['district'], $row['name'], $row['address']]) {
        ['Başakşehir', 'FUNDA', 'Başakşehir Mah. Prof. Dr. Necmettin Erbakan Cad.Newista Life No: 5B']
            => [41.0994415, 28.7892189],
        ['Beylikdüzü', 'NALAN', 'Adnan Kahveci Mah. Yavuz Sultan Selim Bulvarı No:16/2']
            => [41.0042000, 28.6252766],
        ['Beylikdüzü', 'YALÇIN', 'Adnan Kahveci Mah. Alemdağ Cad.No:2/2/37']
            => [41.0146942, 28.6266556],
        ['Beyoğlu', 'GALATA PALAS', 'KEMANKEŞ KARAMUSTAFA PAŞA MAHALLESİ KEMANKEŞ CADDESİ NO:41']
            => [41.0236626, 28.9786377],
        ['Sancaktepe', 'EVRE', 'Abdurrahmangazi Mah. Ebubekir Cad. No: 46 G']
            => [40.9957962, 29.2334957],
        default => null,
    };
}

function collection() {
    $now = time();
    $rows = [];
    $covered = [];
    $hasIstanbulSchedule = false;
    foreach (states() as $slug => $state) {
        $city = city_schedule($state, $now);
        if (!$city) continue;
        $covered[$slug] = true;
        // A single overnight shift does not replace today's entire İBB list.
        if ($slug === 'istanbul') {
            foreach ($city as $item) {
                if (($item['dutyDate'] ?? local_time($item['startsAt'])) === local_time($now)) {
                    $hasIstanbulSchedule = true;
                    break;
                }
            }
        }
        $rows += $city;
    }
    // Keep the original endpoint and its manual editor intact. İBB remains Istanbul's fallback.
    $legacy = function_exists('hu_get_duty_pharmacies') ? hu_get_duty_pharmacies()->get_data() : [];
    $manual = [];
    $identities = [];
    $pins = [];
    foreach ($legacy['pharmacies'] ?? [] as $item) {
        if (str_starts_with($item['id'], 'ibb-') && $hasIstanbulSchedule) {
            $pins[pharmacy_key($item)] = $item;
            continue;
        }
        if (str_starts_with($item['id'], 'ibb-')) $covered['istanbul'] = true;
        $identities[pharmacy_key($item)] = true;
        $manual[] = $item;
    }
    $sources = [];
    $verifiedPins = get_option(PREFIX . 'pins', [])['entries'] ?? [];
    foreach ($rows as $id => $row) {
        if ($identities && isset($identities[pharmacy_key($row)])) {
            unset($rows[$id]);
            continue;
        } elseif (str_starts_with($id, 'ea-')) {
            $sources['ea'] = 'Veri: Eczane Adresi (https://eczaneadresi.com) · CC BY 4.0 · Düzenlenmiş nöbet listesi';
        } elseif (str_starts_with($id, 'titck-')) {
            $sources['titck'] = 'TİTCK (e-Devlet)';
            $pin = $pins[pharmacy_key($row)] ?? null;
            if (isset($pin['latitude'], $pin['longitude'])) {
                $rows[$id]['latitude'] = $pin['latitude'];
                $rows[$id]['longitude'] = $pin['longitude'];
                $rows[$id]['pinSource'] = 'ibb';
            } elseif (!isset($row['latitude'], $row['longitude'])) {
                $verified = verified_istanbul_pin($row);
                if ($verified) [$rows[$id]['latitude'], $rows[$id]['longitude']] = $verified;
            }
        } elseif (str_starts_with($id, 'local-')) {
            $sources[$row['province']] = $row['province'] === 'Ankara' ? 'Ankara Eczacı Odası' : 'İzmir Büyükşehir Belediyesi';
        }
        if (str_starts_with($id, 'ref-') || ($row['pinSource'] ?? '') === 'reference') {
            $sources['ref'] = 'Nöbetçi Eczaneler (https://www.nobetcieczaneler.org/)';
        }
        if ($verifiedPins && !isset($rows[$id]['latitude'], $rows[$id]['longitude'])) {
            $entry = $verifiedPins[pin_key($row)] ?? null;
            if (isset($entry['pin']) && $entry['until'] > $now) {
                [$rows[$id]['latitude'], $rows[$id]['longitude']] = $entry['pin'];
                $rows[$id]['pinSource'] = 'titck';
                $sources['titck'] = 'TİTCK (e-Devlet)';
            }
        }
    }
    $response = rest_ensure_response([
        'pharmacies' => array_merge($manual, array_values($rows)),
        'automaticStatus' => !$covered ? 'unavailable' : (count($covered) < count(CITIES) ? 'partial' : 'available'),
        'coveredProvinces' => array_values(array_intersect_key(CITIES, $covered)),
        'provinces' => array_values(CITIES),
        'attribution' => implode(' · ', $sources),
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
    foreach ($states as $slug => $state) $counts[$slug] = count(city_schedule($state, $now));
    $next = wp_next_scheduled(EVENT);
    ?>
    <div class="wrap"><h1>Türkiye Nöbetçi Eczaneleri</h1>
    <p><strong><?= count(array_filter($counts)) ?> / 81 il · <?= array_sum($counts) ?> nöbet kaydı</strong></p>
    <p>Ana liste gecikirse tarihli yerel listeler ve <a href="<?= esc_url(TITCK_URL) ?>">TİTCK</a> kontrol edilir.
    Eksik iller, İstanbul ve harita konumları için <a href="https://www.nobetcieczaneler.org/">Nöbetçi Eczaneler</a> kullanılır.
    Eksik konumlar arka planda TİTCK haritasından kontrol edilir. Doğrulanamayan eczaneler yalnızca listede gösterilir.
    Yalnızca tarih veren yerel listelerde nöbetin başladığı varsayılmaz. İstanbul’un İBB yedeği ayrı aktarılır.</p>
    <p>Veri: <a href="https://eczaneadresi.com/">Eczane Adresi</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
    · Saatler Türkiye saatine çevrilir. Ulusal listede yalnızca adresi ve kesin nöbet aralığı olan kayıtlar alınır.</p>
    <p>İller sırayla güncellenir. Sonraki görev <?= $next ? esc_html(local_time($next, 'd.m.Y H:i')) : 'henüz planlanmadı' ?>.
    Aktarım başarısız olursa yalnızca süresi dolmamış nöbetler korunur.</p>
    <form method="post"><?php wp_nonce_field(EVENT); ?>
    <table class="widefat striped"><thead><tr><th>İl</th><th>Nöbet</th><th>Liste tarihi</th><th>Kaynak zamanı</th>
    <th>Son başarılı aktarım</th><th>Son deneme</th><th>Atlanan</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>
    <?php foreach (CITIES as $slug => $city) :
        $state = $states[$slug];
        $day = $state['days'][local_time($now)] ?? null;
        $local = usable_local($state, $now);
        $reference = $state['reference'][local_time($now)] ?? null;
        $backup = !$day && !$local && $reference && $counts[$slug];
        $checked = $backup ? $reference['checked'] : ($local ? $state['local']['checked'] : ($state['checked'] ?? null));
        $reason = ['pending'=>'Kaynak henüz yayımlamadı', 'invalid'=>'Veri doğrulanamadı', 'network'=>'Kaynağa ulaşılamadı'];
        ?>
        <tr><td><?= esc_html($city) ?></td><td><?= $counts[$slug] ?></td><td><?= esc_html($day['date'] ?? ($local ? $state['local']['date'] : ($backup ? $reference['date'] : '—'))) ?></td>
        <td><?= $day ? esc_html(local_time($day['sourceTime'], 'd.m H:i')) : '—' ?></td>
        <td><?= $checked ? esc_html(local_time($checked, 'd.m H:i')) : '—' ?></td>
        <td><?= !empty($state['attempt']) ? esc_html(local_time($state['attempt'], 'd.m H:i')) : '—' ?></td>
        <td><?= (int) ($day['skipped'] ?? 0) ?></td>
        <td><?= esc_html((($day['source'] ?? '') === 'titck' ? 'TİTCK · ' : ($local ? 'Yerel liste · ' : ($backup ? 'Yedek liste · ' : ''))) . (!empty($state['failed']) ? ($reason[$state['reason'] ?? ''] ?? 'Tekrar denenecek') : ($day ? 'Aktarıldı' : 'Bekliyor'))) ?></td>
        <td><button class="button" name="hu_city" value="<?= esc_attr($slug) ?>">Güncelle</button></td></tr>
    <?php endforeach; ?></tbody></table></form></div>
    <?php
}
