<?php
/**
 * Plugin Name: Hızlı Ulaşım Analytics
 * Description: Hızlı Ulaşım için canlı, günlük ve aylık tekil oturum istatistikleri.
 * Version: 1.7.0
 */

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/hizliulasim-anonymous-analytics/country-report.php';

const HIZLIULASIM_ANALYTICS_SCHEMA_OPTION = 'hizliulasim_analytics_schema_version';
const HIZLIULASIM_ANALYTICS_SCHEMA_VERSION = '2';
const HIZLIULASIM_ANALYTICS_REALTIME_MINUTES = 30;
const HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION = 'hizliulasim_analytics_presence_schema_version';
const HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION = 'hizliulasim_analytics_pages_schema_version';
const HIZLIULASIM_ANALYTICS_DETAIL_SCHEMA_VERSION = '2';
const HIZLIULASIM_ANALYTICS_ARCHIVE_SCHEMA_OPTION = 'hizliulasim_analytics_archive_schema_version';
const HIZLIULASIM_ANALYTICS_PAGE_ARCHIVE_SCHEMA_OPTION = 'hizliulasim_analytics_page_archive_schema_version';
const HIZLIULASIM_ANALYTICS_SOURCES = [
    'google' => 'Google',
    'openai' => 'OpenAI / ChatGPT',
    'bing' => 'Bing',
    'other' => 'Diğer siteler',
    'unattributed' => 'Doğrudan / belirlenemedi',
    '' => 'Kaynak kaydedilmedi',
];

function hizliulasim_analytics_secret(): string {
    $dedicated = trim((string) (defined('HIZLIULASIM_ANONYMOUS_ANALYTICS_SECRET')
        ? HIZLIULASIM_ANONYMOUS_ANALYTICS_SECRET
        : getenv('ANONYMOUS_ANALYTICS_SECRET')));
    if ($dedicated !== '') {
        return $dedicated;
    }

    $revalidation = trim((string) (defined('HIZLIULASIM_REVALIDATE_SECRET')
        ? HIZLIULASIM_REVALIDATE_SECRET
        : get_option('hizliulasim_revalidate_secret', '')));

    return $revalidation === '' ? '' : hash_hmac('sha256', 'hizliulasim/analytics/page-view/v1', $revalidation);
}

function hizliulasim_analytics_today(): DateTimeImmutable {
    return new DateTimeImmutable('today', new DateTimeZone('Europe/Istanbul'));
}

function hizliulasim_analytics_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_daily_page_views';
}

function hizliulasim_analytics_minute_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_realtime_page_views';
}

function hizliulasim_analytics_presence_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_presence';
}

function hizliulasim_analytics_pages_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_pages';
}

function hizliulasim_analytics_archive_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_totals';
}

function hizliulasim_analytics_page_archive_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_page_totals';
}

function hizliulasim_analytics_install_archive_table(string $option, string $table, string $columns): bool {
    global $wpdb;

    if (get_option($option) === '1') {
        return true;
    }

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        dbDelta("CREATE TABLE {$table} ({$columns}) {$charset};");
        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
            return false;
        }
        update_option($option, '1', false);
        return true;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

function hizliulasim_analytics_install_archive(): bool {
    return hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_ARCHIVE_SCHEMA_OPTION,
        hizliulasim_analytics_archive_table(),
        "\n            period_type varchar(5) NOT NULL,
            period_start date NOT NULL,
            session_count bigint unsigned NOT NULL,
            PRIMARY KEY  (period_type,period_start)\n        "
    );
}

function hizliulasim_analytics_install_page_archive(): bool {
    return hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_PAGE_ARCHIVE_SCHEMA_OPTION,
        hizliulasim_analytics_page_archive_table(),
        "\n            period_type varchar(5) NOT NULL,
            period_start date NOT NULL,
            page_path varchar(240) CHARACTER SET ascii NOT NULL,
            session_count bigint unsigned NOT NULL,
            PRIMARY KEY  (period_type,period_start,page_path)\n        "
    );
}

function hizliulasim_analytics_install_detail_table(string $option, string $table, string $columns): bool {
    global $wpdb;

    $version = get_option($option);
    if ($version === HIZLIULASIM_ANALYTICS_DETAIL_SCHEMA_VERSION) {
        return true;
    }
    $retry_key = $option . '_retry';
    if ($version === '1' && get_transient($retry_key) !== false) {
        return true;
    }

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $table_ready = $version === '1';
        $column_query = $wpdb->prepare("SHOW COLUMNS FROM {$table} LIKE %s", $wpdb->esc_like('traffic_source'));
        if (!$table_ready || $wpdb->get_var($column_query) !== 'traffic_source') {
            dbDelta("CREATE TABLE {$table} ({$columns}) {$charset};");
        }
        if (!$table_ready && $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
            return false;
        }

        $has_source = $wpdb->get_var($column_query) === 'traffic_source';
        if ($has_source) {
            update_option($option, HIZLIULASIM_ANALYTICS_DETAIL_SCHEMA_VERSION, false);
        } else {
            update_option($option, '1', false);
            set_transient($retry_key, '1', 300);
        }
        return true;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

function hizliulasim_analytics_has_source(string $option): bool {
    return get_option($option) === HIZLIULASIM_ANALYTICS_DETAIL_SCHEMA_VERSION;
}

function hizliulasim_analytics_install_presence(): bool {
    return hizliulasim_analytics_install_detail_table(
        HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION,
        hizliulasim_analytics_presence_table(),
        "\n            tab_hash char(64) NOT NULL,
            seen_at bigint unsigned NOT NULL,
            page_path varchar(240) NOT NULL DEFAULT '',
            page_sequence int unsigned NOT NULL DEFAULT 0,
            traffic_source varchar(16) NOT NULL DEFAULT '',
            PRIMARY KEY  (tab_hash),
            KEY seen_at (seen_at)\n        "
    );
}

function hizliulasim_analytics_install_pages(): bool {
    return hizliulasim_analytics_install_detail_table(
        HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION,
        hizliulasim_analytics_pages_table(),
        "\n            view_date date NOT NULL,
            tab_hash char(64) CHARACTER SET ascii NOT NULL,
            page_path varchar(240) CHARACTER SET ascii NOT NULL,
            traffic_source varchar(16) NOT NULL DEFAULT '',
            PRIMARY KEY  (view_date,tab_hash,page_path),
            KEY page_day (page_path,view_date)\n        "
    );
}

function hizliulasim_analytics_install(): bool {
    global $wpdb;

    $version = get_option(HIZLIULASIM_ANALYTICS_SCHEMA_OPTION);
    if ($version === HIZLIULASIM_ANALYTICS_SCHEMA_VERSION) {
        return true;
    }

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();

    if ($version !== '1') {
        $table = hizliulasim_analytics_table();
        dbDelta("CREATE TABLE {$table} (
            view_date date NOT NULL,
            view_count bigint unsigned NOT NULL DEFAULT 0,
            PRIMARY KEY  (view_date)
        ) {$charset};");

        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
            return false;
        }
    }

    $minute_table = hizliulasim_analytics_minute_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        dbDelta("CREATE TABLE {$minute_table} (
            slot tinyint unsigned NOT NULL,
            epoch_minute bigint unsigned NOT NULL,
            view_count bigint unsigned NOT NULL DEFAULT 0,
            PRIMARY KEY  (slot)
        ) {$charset};");

        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($minute_table))) === $minute_table) {
            update_option(HIZLIULASIM_ANALYTICS_SCHEMA_OPTION, HIZLIULASIM_ANALYTICS_SCHEMA_VERSION, false);
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    // Daily reporting remains available while the new minute table is being installed.
    return true;
}

function hizliulasim_analytics_authorize(WP_REST_Request $request) {
    $secret = hizliulasim_analytics_secret();
    if ($secret === '') {
        return new WP_Error('analytics_unavailable', 'Görüntüleme sayacı kullanılamıyor.', ['status' => 503]);
    }

    $provided = $request->get_header('x-hizliulasim-analytics-key');
    if (!is_string($provided) || !hash_equals($secret, $provided)) {
        return new WP_Error('analytics_forbidden', 'Bu işlem için yetki gerekli.', ['status' => 403]);
    }

    return true;
}

function hizliulasim_analytics_request_tab(WP_REST_Request $request): ?string {
    $token = $request->get_header('x-hizliulasim-analytics-tab');
    return is_string($token) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/D', $token)
        ? $token
        : null;
}

function hizliulasim_analytics_request_sequence(WP_REST_Request $request): int {
    $sequence = $request->get_header('x-hizliulasim-analytics-sequence');
    return is_string($sequence) && preg_match('/^[1-9][0-9]{0,8}$/D', $sequence) ? (int) $sequence : 0;
}

function hizliulasim_analytics_request_source(WP_REST_Request $request): string {
    $source = $request->get_header('x-hizliulasim-analytics-source');
    return is_string($source) && isset(HIZLIULASIM_ANALYTICS_SOURCES[$source]) ? $source : '';
}

function hizliulasim_analytics_track_presence(string $token, int $now, string $path = '', int $sequence = 0, string $source = ''): bool {
    global $wpdb;

    if (!hizliulasim_analytics_install_presence()) {
        return false;
    }

    $table = hizliulasim_analytics_presence_table();
    $has_source = hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION);
    $columns = $has_source ? ', traffic_source' : '';
    $values = $has_source ? ', %s' : '';
    $source_update = $has_source ? ", traffic_source = IF(traffic_source = '', %s, traffic_source)" : '';
    $params = [hash('sha256', $token), $now, $path, $sequence];
    if ($has_source) {
        $params[] = $source;
    }
    array_push($params, $sequence, $sequence, $now, $sequence, $path, $sequence);
    if ($has_source) {
        $params[] = $source;
    }
    $was_suppressed = $wpdb->suppress_errors();
    try {
        return $wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (tab_hash, seen_at, page_path, page_sequence{$columns}) VALUES (%s, %d, %s, %d{$values})
            ON DUPLICATE KEY UPDATE
                seen_at = IF(%d = 0 OR page_sequence <= %d, GREATEST(seen_at, %d), seen_at),
                page_path = IF(page_sequence < %d, %s, page_path),
                page_sequence = GREATEST(page_sequence, %d){$source_update}",
            ...$params
        )) !== false;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

function hizliulasim_analytics_record_presence(WP_REST_Request $request) {
    $token = hizliulasim_analytics_request_tab($request);
    if ($request->get_body() !== '' || $token === null) {
        return new WP_Error('analytics_bad_request', 'Geçersiz sekme bildirimi.', ['status' => 400]);
    }

    if (!hizliulasim_analytics_track_presence(
        $token, time(), hizliulasim_analytics_request_path($request) ?? '', hizliulasim_analytics_request_sequence($request),
        hizliulasim_analytics_request_source($request)
    )) {
        return new WP_Error('analytics_presence_unavailable', 'Canlı sekme sayacı kullanılamıyor.', ['status' => 503]);
    }

    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

function hizliulasim_analytics_request_path(WP_REST_Request $request): ?string {
    $path = $request->get_header('x-hizliulasim-analytics-path');
    $segment = '[a-z0-9]+(?:-[a-z0-9]+)*';
    if (!is_string($path) || strlen($path) > 240
        || !preg_match("~^/(?:{$segment}(?:/{$segment})*/?)?$~iD", $path)) {
        return null;
    }

    $path = strtolower(rtrim($path, '/')) ?: '/';
    $public_pages = [
        '/', '/yol-tarifi', '/harita', '/gezi', '/kesfet', '/kategoriler', '/ulasim-durumu',
        '/ulasim-ucreti-hesaplama', '/nobetci-eczaneler', '/tuvaletler', '/sarj-istasyonlari',
        '/veri-kaynaklari', '/iletisim', '/kunye', '/gizlilik-politikasi', '/cerez-politikasi',
        '/kent-lokantalari', '/kent-lokantalari/istanbul', '/otopark-ucretleri', '/otopark-ucretleri/istanbul',
        '/engelsiz-erisim', '/engelsiz-erisim/engelsiz-mekanlar', '/engelsiz-erisim/engelsiz-otoparklar',
        '/engelsiz-erisim/engelsiz-rota',
    ];
    $public_groups = '(?:ulasim-rehberi|saat-bilgileri|ne-kadar-yakar|otobus-hatlari|minibus-hatlari)';
    if (in_array($path, $public_pages, true)
        || preg_match("~^/{$public_groups}(?:/{$segment}){0,2}$~D", $path)
        || preg_match("~^/(?:rayli-sistemler(?:/{$segment})?|otobus-duraklari/{$segment})$~D", $path)) {
        return $path;
    }

    return null;
}

function hizliulasim_analytics_track_day(string $token, string $day, ?string $path, string $source = '', string $country = ''): bool {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages()) {
        return false;
    }

    $table = hizliulasim_analytics_pages_table();
    $hash = hash('sha256', $token);
    // The empty path represents the entire site and counts the session once per day.
    $values = '(%s, %s, %s)';
    $page_values = $values;
    $columns = '';
    $update = "view_date = {$table}.view_date";
    $params = [$day, $hash, ''];
    if (hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION)) {
        $columns = ', traffic_source';
        $page_values = "(%s, %s, %s, '')";
        if (hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION)) {
            // Use the first source from the existing tab even when a new day starts.
            $presence_table = hizliulasim_analytics_presence_table();
            $values = "(%s, %s, %s, COALESCE(NULLIF((SELECT traffic_source FROM {$presence_table} WHERE tab_hash = %s), ''), %s))";
            $params[] = $hash;
        } else {
            $values = '(%s, %s, %s, %s)';
        }
        $params[] = $source;
    }
    if ($country !== '' && hizliulasim_analytics_install_country()) {
        $columns .= ', country_code';
        $values = substr($values, 0, -1) . ', %s)';
        $page_values = substr($page_values, 0, -1) . ", '')";
        $params[] = $country;
        $update = "country_code = COALESCE(NULLIF({$table}.country_code, ''), VALUES(country_code))";
    }
    if ($path !== null) {
        $values .= ', ' . $page_values;
        array_push($params, $day, $hash, $path);
    }

    $was_suppressed = $wpdb->suppress_errors();
    try {
        return $wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (view_date, tab_hash, page_path{$columns}) VALUES {$values}
            ON DUPLICATE KEY UPDATE {$update}",
            ...$params
        )) !== false;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

function hizliulasim_analytics_increment(WP_REST_Request $request) {
    global $wpdb;

    if ($request->get_body() !== '') {
        return new WP_Error('analytics_bad_request', 'Görüntüleme bildirimi boş olmalıdır.', ['status' => 400]);
    }

    $now = new DateTimeImmutable('now', new DateTimeZone('Europe/Istanbul'));
    $token = hizliulasim_analytics_request_tab($request);
    if ($token !== null) {
        $path = hizliulasim_analytics_request_path($request);
        $sequence = hizliulasim_analytics_request_sequence($request);
        $source = hizliulasim_analytics_request_source($request);
        $live_saved = hizliulasim_analytics_track_presence($token, $now->getTimestamp(), $path ?? '', $sequence, $source);
        $daily_saved = hizliulasim_analytics_track_day(
            $token, $now->format('Y-m-d'), $path, $source, hizliulasim_analytics_request_country($request)
        );
        if (!$daily_saved || !$live_saved) {
            return new WP_Error('analytics_unavailable', 'Oturum sayacı kullanılamıyor.', ['status' => 503]);
        }

        $response = new WP_REST_Response(null, 204);
        $response->header('Cache-Control', 'no-store');
        return $response;
    }

    // Earlier web clients still send aggregate page views without a session token.
    if (!hizliulasim_analytics_install()) {
        return new WP_Error('analytics_unavailable', 'Görüntüleme sayacı kullanılamıyor.', ['status' => 503]);
    }

    $table = hizliulasim_analytics_table();
    $day = $now->format('Y-m-d');
    $updated = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$table} (view_date, view_count) VALUES (%s, 1)
        ON DUPLICATE KEY UPDATE view_count = view_count + 1",
        $day
    ));

    if ($updated === false) {
        return new WP_Error('analytics_unavailable', 'Görüntüleme sayacı kullanılamıyor.', ['status' => 503]);
    }

    $timestamp = $now->getTimestamp();
    $minute = intdiv($timestamp, 60);
    if (get_option(HIZLIULASIM_ANALYTICS_SCHEMA_OPTION) === HIZLIULASIM_ANALYTICS_SCHEMA_VERSION) {
        $minute_table = hizliulasim_analytics_minute_table();
        $was_suppressed = $wpdb->suppress_errors();
        try {
            $wpdb->query($wpdb->prepare(
                "INSERT INTO {$minute_table} (slot, epoch_minute, view_count) VALUES (%d, %d, 1)
                ON DUPLICATE KEY UPDATE view_count = CASE
                    WHEN epoch_minute = %d THEN view_count + 1
                    WHEN epoch_minute < %d THEN 1
                    ELSE view_count
                END,
                epoch_minute = GREATEST(epoch_minute, %d)",
                $minute % HIZLIULASIM_ANALYTICS_REALTIME_MINUTES,
                $minute,
                $minute,
                $minute,
                $minute
            ));
        } finally {
            $wpdb->suppress_errors($was_suppressed);
        }
    }

    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/analytics/page-view', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hizliulasim_analytics_increment',
        'permission_callback' => 'hizliulasim_analytics_authorize',
    ]);
    register_rest_route('hizliulasim/v1', '/analytics/presence', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hizliulasim_analytics_record_presence',
        'permission_callback' => 'hizliulasim_analytics_authorize',
    ]);
});

/** @return array{presence: array, minutes: list<int>, pages: list<array>}|WP_Error */
function hizliulasim_analytics_realtime(): array|WP_Error {
    global $wpdb;

    if (!hizliulasim_analytics_install_presence()) {
        return new WP_Error('analytics_realtime_unavailable', 'Canlı oturumlar şu anda alınamıyor.', ['status' => 503]);
    }

    $now = time();
    $table = hizliulasim_analytics_presence_table();
    $source_column = hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION) ? ', traffic_source' : '';
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT seen_at, page_path{$source_column}, COUNT(*) AS session_count FROM {$table}
            WHERE seen_at > %d AND seen_at <= %d GROUP BY seen_at, page_path{$source_column}",
            $now - HIZLIULASIM_ANALYTICS_REALTIME_MINUTES * 60, $now
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    if (!is_array($rows) || $wpdb->last_error !== '') {
        return new WP_Error('analytics_realtime_unavailable', 'Canlı oturumlar şu anda alınamıyor.', ['status' => 503]);
    }

    $minutes = array_fill(0, HIZLIULASIM_ANALYTICS_REALTIME_MINUTES, 0);
    $pages = [];
    $sources = [];
    foreach ($rows as $row) {
        $count = (int) $row->session_count;
        $age = intdiv($now - (int) $row->seen_at, 60);
        $minutes[HIZLIULASIM_ANALYTICS_REALTIME_MINUTES - 1 - $age] += $count;
        $source = $row->traffic_source ?? '';
        $source = isset(HIZLIULASIM_ANALYTICS_SOURCES[$source]) ? $source : '';
        $sources[$source] = ($sources[$source] ?? 0) + $count;
        if ($row->page_path !== '') {
            $pages[$row->page_path] = ($pages[$row->page_path] ?? 0) + $count;
        }
    }
    ksort($pages, SORT_STRING);
    arsort($pages, SORT_NUMERIC);

    $page_list = [];
    foreach ($pages as $path => $count) {
        $page_list[] = ['path' => $path, 'sessions' => $count];
    }

    return [
        'presence' => [
            'now' => array_sum(array_slice($minutes, -2)),
            'last_5' => array_sum(array_slice($minutes, -5)),
            'last_30' => array_sum($minutes),
        ],
        'minutes' => $minutes,
        'pages' => $page_list,
        'sources' => hizliulasim_analytics_format_sources($sources),
    ];
}

function hizliulasim_analytics_group_totals_sql(string $period, string $date_condition, bool $by_page = false): string {
    $table = hizliulasim_analytics_pages_table();
    $date = $period === 'month' ? 'DATE_SUB(view_date, INTERVAL (DAYOFMONTH(view_date) - 1) DAY)' : 'view_date';
    $count = $period === 'month' ? 'COUNT(DISTINCT tab_hash)' : 'COUNT(*)';
    $path_column = $by_page ? ', page_path' : '';
    $path_match = $by_page ? '<>' : '=';
    return "SELECT {$date} AS period_start{$path_column}, {$count} AS session_count FROM {$table}
        WHERE page_path {$path_match} '' AND {$date_condition} GROUP BY period_start{$path_column}";
}

function hizliulasim_analytics_archive_totals(string $period, string $archive_before, bool $by_page): bool {
    global $wpdb;

    $archive = $by_page ? hizliulasim_analytics_page_archive_table() : hizliulasim_analytics_archive_table();
    $groups = hizliulasim_analytics_group_totals_sql($period, 'view_date < %s', $by_page);
    $path_column = $by_page ? ', page_path' : '';
    $path_value = $by_page ? ', bucket.page_path' : '';
    return $wpdb->query($wpdb->prepare(
        "INSERT INTO {$archive} (period_type, period_start{$path_column}, session_count)
        SELECT %s, bucket.period_start{$path_value}, bucket.session_count FROM ({$groups}) AS bucket
        ON DUPLICATE KEY UPDATE session_count = GREATEST({$archive}.session_count, bucket.session_count)",
        $period, $archive_before
    )) !== false;
}

function hizliulasim_analytics_cleanup_details(?DateTimeImmutable $today = null): void {
    global $wpdb;

    $now = time();
    if (in_array(get_option(HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION), ['1', HIZLIULASIM_ANALYTICS_DETAIL_SCHEMA_VERSION], true)) {
        $table = hizliulasim_analytics_presence_table();
        $wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE seen_at <= %d", $now - 1800));
    }
    if (!in_array(get_option(HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION), ['1', HIZLIULASIM_ANALYTICS_DETAIL_SCHEMA_VERSION], true)) {
        return;
    }

    if (!hizliulasim_analytics_install_archive() || !hizliulasim_analytics_install_page_archive()) {
        return;
    }

    // Keep whole calendar months until they fall outside the rolling 30-day report.
    $oldest_recent_day = ($today ?? hizliulasim_analytics_today())->modify('-29 days');
    $archive_before = $oldest_recent_day->modify('first day of this month')->format('Y-m-d');
    $table = hizliulasim_analytics_pages_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        foreach (['day', 'month'] as $period) {
            if (!hizliulasim_analytics_archive_totals($period, $archive_before, false)
                || !hizliulasim_analytics_archive_totals($period, $archive_before, true)) {
                return;
            }
        }
        if (!hizliulasim_analytics_archive_countries($archive_before)) {
            return;
        }

        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$table} WHERE view_date < %s",
            $archive_before
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

add_action('init', static function () {
    if (!wp_next_scheduled('hizliulasim_analytics_cleanup_details')) {
        wp_schedule_event(time() + HOUR_IN_SECONDS, 'hourly', 'hizliulasim_analytics_cleanup_details');
    }
});
add_action('hizliulasim_analytics_cleanup_details', 'hizliulasim_analytics_cleanup_details');

/** @return list<array{source: string, label: string, sessions: int}> */
function hizliulasim_analytics_format_sources(array $counts): array {
    $entries = [];
    foreach (HIZLIULASIM_ANALYTICS_SOURCES as $source => $label) {
        if (($counts[$source] ?? 0) > 0) {
            $entries[] = ['source' => $source, 'label' => $label, 'sessions' => $counts[$source]];
        }
    }
    usort($entries, static fn (array $left, array $right): int => $right['sessions'] <=> $left['sessions']);
    return $entries;
}

function hizliulasim_analytics_sources_by_day(string $day): ?array {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages()) {
        return null;
    }

    $table = hizliulasim_analytics_pages_table();
    $has_source = hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION);
    $column = $has_source ? 'traffic_source' : "'' AS traffic_source";
    $group = $has_source ? ' GROUP BY traffic_source' : '';
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT {$column}, COUNT(*) AS session_count FROM {$table} WHERE view_date = %s AND page_path = ''{$group}",
            $day
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
    if (!is_array($rows) || $wpdb->last_error !== '') {
        return null;
    }

    $counts = [];
    foreach ($rows as $row) {
        $source = isset(HIZLIULASIM_ANALYTICS_SOURCES[$row->traffic_source]) ? $row->traffic_source : '';
        $counts[$source] = ($counts[$source] ?? 0) + (int) $row->session_count;
    }
    return hizliulasim_analytics_format_sources($counts);
}

/** @return list<object>|null */
function hizliulasim_analytics_pages_by_day(string $day, int $offset): ?array {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages()) {
        return null;
    }

    $table = hizliulasim_analytics_pages_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT page_path, COUNT(*) AS view_count FROM {$table} WHERE view_date = %s AND page_path <> ''
            GROUP BY page_path ORDER BY view_count DESC, page_path ASC LIMIT 26 OFFSET %d",
            $day, $offset
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    return !is_array($rows) || $wpdb->last_error !== '' ? null : $rows;
}

/** @return array{series: list<array>, last_7: int, last_30: int}|null */
function hizliulasim_analytics_history(DateTimeImmutable $today): ?array {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages()) {
        return null;
    }

    $table = hizliulasim_analytics_pages_table();
    $first = $today->modify('-29 days');
    $start = $first->format('Y-m-d');
    $end = $today->format('Y-m-d');
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT view_date, COUNT(*) AS view_count FROM {$table}
            WHERE page_path = '' AND view_date BETWEEN %s AND %s GROUP BY view_date",
            $start, $end
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
        $totals = $wpdb->get_row($wpdb->prepare(
            "SELECT COUNT(DISTINCT IF(view_date >= %s, tab_hash, NULL)) AS last_7,
                COUNT(DISTINCT tab_hash) AS last_30 FROM {$table}
            WHERE page_path = '' AND view_date BETWEEN %s AND %s",
            $today->modify('-6 days')->format('Y-m-d'), $start, $end
        ));
        if ($totals === null || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    $counts = array_column($rows, 'view_count', 'view_date');
    $series = [];
    for ($date = $first; $date <= $today; $date = $date->modify('+1 day')) {
        $series[] = ['date' => $date, 'count' => (int) ($counts[$date->format('Y-m-d')] ?? 0)];
    }

    return ['series' => $series, 'last_7' => (int) $totals->last_7, 'last_30' => (int) $totals->last_30];
}

/** @return list<object{period_start: string, session_count: string}>|null */
function hizliulasim_analytics_totals(string $period, DateTimeImmutable $today): ?array {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages() || !hizliulasim_analytics_install_archive()) {
        return null;
    }

    $archive = hizliulasim_analytics_archive_table();
    $groups = hizliulasim_analytics_group_totals_sql($period, 'view_date <= %s');
    $end = $today->format('Y-m-d');
    $was_suppressed = $wpdb->suppress_errors();
    try {
        // A cleanup may have saved a period before it has removed the corresponding detail rows.
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT period_start, MAX(session_count) AS session_count FROM (
                SELECT period_start, session_count FROM {$archive} WHERE period_type = %s AND period_start <= %s
                UNION ALL
                {$groups}
            ) AS totals GROUP BY period_start ORDER BY period_start DESC",
            $period, $end, $end
        ));
        return is_array($rows) && $wpdb->last_error === '' ? $rows : null;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

/** @return array{total: int, pages: list<object{page_path: string, session_count: string}>}|null */
function hizliulasim_analytics_period_report(string $period, DateTimeImmutable $start, DateTimeImmutable $end): ?array {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages()
        || !hizliulasim_analytics_install_archive()
        || !hizliulasim_analytics_install_page_archive()) {
        return null;
    }

    $archive = hizliulasim_analytics_archive_table();
    $page_archive = hizliulasim_analytics_page_archive_table();
    $table = hizliulasim_analytics_pages_table();
    $first = $start->format('Y-m-d');
    $last = $end->format('Y-m-d');
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT page_path, MAX(session_count) AS session_count FROM (
                SELECT '' AS page_path, session_count FROM {$archive} WHERE period_type = %s AND period_start = %s
                UNION ALL
                SELECT page_path, session_count FROM {$page_archive} WHERE period_type = %s AND period_start = %s
                UNION ALL
                SELECT page_path, COUNT(DISTINCT tab_hash) AS session_count FROM {$table}
                WHERE view_date BETWEEN %s AND %s GROUP BY page_path
            ) AS totals GROUP BY page_path ORDER BY page_path = '' DESC, session_count DESC, page_path ASC",
            $period, $first, $period, $first, $first, $last
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
        $total = 0;
        if (($rows[0]->page_path ?? null) === '') {
            $total = (int) $rows[0]->session_count;
            array_shift($rows);
        }
        return ['total' => $total, 'pages' => $rows];
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

/** @param resource $stream */
function hizliulasim_analytics_write_csv($stream, string $period, array $rows): void {
    fwrite($stream, "\xEF\xBB\xBF");
    fputcsv($stream, [$period === 'month' ? 'Ay' : 'Tarih', 'Tekil oturum'], ';', '"', '');
    foreach ($rows as $row) {
        $date = $period === 'month' ? substr($row->period_start, 0, 7) : $row->period_start;
        fputcsv($stream, [$date, $row->session_count], ';', '"', '');
    }
}

add_action('admin_post_hizliulasim_analytics_export', static function () {
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer('hizliulasim_analytics_export');

    $period = $_GET['period'] ?? '';
    if (!in_array($period, ['day', 'month'], true)) {
        wp_die('Geçersiz rapor dönemi.', '', ['response' => 400]);
    }

    $rows = hizliulasim_analytics_totals($period, hizliulasim_analytics_today());
    if ($rows === null || ($stream = fopen('php://output', 'wb')) === false) {
        wp_die('Oturum arşivi şu anda indirilemiyor.', '', ['response' => 503]);
    }
    $filename = $period === 'month' ? 'hizliulasim-analytics-aylik.csv' : 'hizliulasim-analytics-gunluk.csv';
    nocache_headers();
    header('Content-Type: text/csv; charset=UTF-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    hizliulasim_analytics_write_csv($stream, $period, $rows);
    fclose($stream);
    exit;
});

add_action('admin_post_hizliulasim_analytics_export_excel', static function () {
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer('hizliulasim_analytics_export_excel');

    $period = $_GET['period'] ?? '';
    $date = $_GET['report_date'] ?? '';
    $format = match ($period) {
        'day' => 'Y-m-d',
        'month' => 'Y-m',
        default => null,
    };
    $today = hizliulasim_analytics_today();
    $pattern = $period === 'month' ? '/^\d{4}-\d{2}$/D' : '/^\d{4}-\d{2}-\d{2}$/D';
    $start = $format !== null && is_string($date) && preg_match($pattern, $date)
        ? DateTimeImmutable::createFromFormat('!' . $format, $date, $today->getTimezone())
        : false;
    if ($start === false || $start->format($format) !== $date || $start > $today) {
        wp_die('Geçerli bir rapor tarihi seçin.', '', ['response' => 400]);
    }

    $end = $period === 'month' ? min($today, $start->modify('last day of this month')) : $start;
    $report = hizliulasim_analytics_period_report($period, $start, $end);
    if ($report === null) {
        wp_die('Oturum arşivi şu anda alınamıyor.', '', ['response' => 503]);
    }
    $countries = hizliulasim_analytics_countries_between($start->format('Y-m-d'), $end->format('Y-m-d'));
    if ($countries === null) {
        wp_die('Ülke dökümü şu anda alınamıyor.', '', ['response' => 503]);
    }

    require_once __DIR__ . '/hizliulasim-anonymous-analytics/workbook.php';
    $filename = 'hizliulasim-analytics-' . $date . '.xlsx';
    $file = wp_tempnam($filename);
    if (!$file || !hizliulasim_analytics_build_xlsx(
        $file, $period === 'month' ? 'Ay' : 'Tarih', $date, $report['total'], $report['pages'], $countries
    )) {
        if ($file) {
            unlink($file);
        }
        wp_die('Excel dosyası şu anda oluşturulamıyor.', '', ['response' => 503]);
    }

    nocache_headers();
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    try {
        readfile($file);
    } finally {
        unlink($file);
    }
    exit;
});

function hizliulasim_analytics_sources_table(?array $sources, string $empty, bool $live = false): void {
    ?>
    <table class="widefat striped hu-analytics-table">
        <thead><tr><th scope="col">Kaynak</th><th scope="col">Tekil oturum</th></tr></thead>
        <tbody<?php echo $live ? ' data-live-sources' : ''; ?>>
            <?php if (!empty($sources)) : ?>
                <?php foreach ($sources as $entry) : ?>
                    <tr><td><?php echo esc_html($entry['label']); ?></td><td><?php echo esc_html(number_format_i18n($entry['sessions'])); ?></td></tr>
                <?php endforeach; ?>
            <?php else : ?>
                <tr><td colspan="2"><?php echo esc_html($empty); ?></td></tr>
            <?php endif; ?>
        </tbody>
    </table>
    <?php
}

function hizliulasim_analytics_admin_page(): void {
    if (!current_user_can('manage_options')) {
        return;
    }

    $today = hizliulasim_analytics_today();
    $today_key = $today->format('Y-m-d');
    $first_day = $today->modify('-29 days')->format('Y-m-d');
    $requested_day = $_GET['analytics_day'] ?? '';
    $selected_day = $today_key;
    if (is_string($requested_day) && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $requested_day)
        && $requested_day >= $first_day && $requested_day <= $today_key) {
        $parsed_day = DateTimeImmutable::createFromFormat('!Y-m-d', $requested_day, $today->getTimezone());
        if ($parsed_day !== false && $parsed_day->format('Y-m-d') === $requested_day) {
            $selected_day = $requested_day;
        }
    }

    $requested_page = $_GET['analytics_page'] ?? null;
    $page = filter_var($requested_page, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 100000]]) ?: 1;
    $page_size = 25;
    $daily_pages = hizliulasim_analytics_pages_by_day($selected_day, ($page - 1) * $page_size);
    $daily_sources = hizliulasim_analytics_sources_by_day($selected_day);
    $daily_countries = hizliulasim_analytics_countries_between($selected_day, $selected_day);
    $history = hizliulasim_analytics_history($today);
    $monthly_totals = hizliulasim_analytics_totals('month', $today);
    $realtime = hizliulasim_analytics_realtime();
    $live = is_wp_error($realtime) ? null : $realtime;
    $live_minutes = $live['minutes'] ?? [];
    $live_peak = max([1, ...$live_minutes]);
    $daily_peak = max([1, ...array_column($history['series'] ?? [], 'count')]);
    $live_error = 'Canlı veri şu anda alınamıyor.';
    $live_empty = 'Son 30 dakikada kayıtlı sayfa yok.';
    $live_sources_empty = 'Son 30 dakikada kayıtlı oturum yok.';
    $page_link = static fn (int $index) => admin_url('admin.php?' . http_build_query([
        'page' => 'hizliulasim-analytics', 'analytics_day' => $selected_day, 'analytics_page' => $index,
    ])) . '#hu-analytics-daily-pages';
    $format_count = static fn (?int $count): string => $count === null ? '—' : number_format_i18n($count);
    $export_nonce = wp_create_nonce('hizliulasim_analytics_export_excel');
    $today_month = $today->format('Y-m');
    $export_periods = [
        'day' => ['Gün', 'date', $selected_day, $today_key, 'Günlük Excel indir'],
        'month' => ['Ay', 'month', $today_month, $today_month, 'Aylık Excel indir'],
    ];
    ?>
    <style>
        .hu-analytics-dashboard { max-width: 1180px; }
        .hu-analytics-card { background: #fff; border: 1px solid #dcdcde; border-radius: 10px; margin-top: 16px; padding: 18px 20px; }
        .hu-analytics-card h2, .hu-analytics-card h3 { margin: 0; }
        .hu-analytics-header { align-items: baseline; display: flex; flex-wrap: wrap; gap: 8px 16px; justify-content: space-between; }
        .hu-analytics-header p { margin: 0; }
        .hu-analytics-live-status { color: #50575e; }
        .hu-analytics-live-status[data-error] { color: #b32d2e; }
        .hu-analytics-metrics { display: grid; gap: 10px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 16px 0; }
        .hu-analytics-metric { background: #f3f7fc; border: 1px solid #d9e6f3; border-radius: 8px; padding: 12px 14px; }
        .hu-analytics-metric h3 { font-size: 13px; }
        .hu-analytics-value { color: #143d61; font-size: 26px; font-weight: 600; line-height: 1.2; margin: 6px 0 0; }
        .hu-analytics-split-content { display: grid; gap: 18px; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); }
        .hu-analytics-figure { margin: 0; }
        .hu-analytics-figure figcaption { color: #50575e; margin-top: 7px; }
        .hu-analytics-graph { align-items: end; background: linear-gradient(to top, #e9edf2 1px, transparent 1px) 0 0 / 100% 25%; border-bottom: 1px solid #c3c4c7; display: grid; gap: clamp(2px, .45vw, 6px); grid-template-columns: repeat(30, minmax(0, 1fr)); height: 128px; margin-top: 10px; }
        .hu-analytics-bar { background: var(--wp-admin-theme-color, #2271b1); border-radius: 3px 3px 0 0; height: var(--bar-height); }
        .hu-analytics-axis { color: #50575e; display: flex; justify-content: space-between; margin-top: 4px; }
        .hu-analytics-table { margin-top: 8px; }
        .hu-analytics-scrollable-table { max-height: 300px; overflow: auto; }
        .hu-analytics-scrollable-table thead { background: #fff; position: sticky; top: 0; }
        .hu-analytics-table td:first-child { overflow-wrap: anywhere; }
        .hu-analytics-table th:last-child, .hu-analytics-table td:last-child { text-align: right; width: 90px; }
        .hu-analytics-table td[colspan] { text-align: left; }
        .hu-analytics-filter, .hu-analytics-pagination { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
        .hu-analytics-export-actions { display: flex; flex-wrap: wrap; gap: 0 22px; }
        .hu-analytics-sources { margin-top: 18px; }
        @media (max-width: 850px) { .hu-analytics-split-content { grid-template-columns: 1fr; } }
        @media (max-width: 480px) { .hu-analytics-card { padding: 12px; } .hu-analytics-metrics { gap: 4px; } .hu-analytics-metric { padding: 8px; } }
    </style>
    <div class="wrap hu-analytics-dashboard">
        <h1>Analytics</h1>
        <?php if (hizliulasim_analytics_secret() === '') : ?>
            <div class="notice notice-warning inline"><p>Web sayacı bağlantısı henüz yapılandırılmadı.</p></div>
        <?php endif; ?>
        <section class="hu-analytics-card" id="hu-analytics-realtime" aria-labelledby="hu-analytics-live-heading"
            data-ajax-url="<?php echo esc_url(admin_url('admin-ajax.php')); ?>"
            data-nonce="<?php echo esc_attr(wp_create_nonce('hizliulasim_analytics_realtime')); ?>"
            data-empty="<?php echo esc_attr($live_empty); ?>"
            data-empty-sources="<?php echo esc_attr($live_sources_empty); ?>"
            data-error="<?php echo esc_attr($live_error); ?>">
            <div class="hu-analytics-header">
                <h2 id="hu-analytics-live-heading">Canlı site trafiği</h2>
                <p class="hu-analytics-live-status" role="status" data-status<?php echo $live === null ? ' data-error' : ''; ?>><?php echo esc_html($live === null ? $live_error : '5 saniyede bir yenilenir'); ?></p>
            </div>
            <div class="hu-analytics-metrics">
                <?php foreach (['now' => 'Şu anda', 'last_5' => 'Son 5 dakika', 'last_30' => 'Son 30 dakika'] as $key => $label) : ?>
                    <article class="hu-analytics-metric">
                        <h3><?php echo esc_html($label); ?></h3>
                        <p class="hu-analytics-value" data-metric="<?php echo esc_attr($key); ?>"><?php echo esc_html($format_count($live['presence'][$key] ?? null)); ?></p>
                    </article>
                <?php endforeach; ?>
            </div>
            <div class="hu-analytics-split-content">
                <figure class="hu-analytics-figure">
                    <h3>Aktif oturumlar</h3>
                    <div class="hu-analytics-graph" data-bars aria-hidden="true">
                        <?php for ($index = 0; $index < HIZLIULASIM_ANALYTICS_REALTIME_MINUTES; $index++) : ?>
                            <?php $count = $live_minutes[$index] ?? 0; ?>
                            <span class="hu-analytics-bar"
                                style="--bar-height: <?php echo esc_attr((string) round(100 * $count / $live_peak, 2)); ?>%"
                                title="<?php echo esc_attr(sprintf('%d dk önce · %s oturum', 29 - $index, number_format_i18n($count))); ?>"></span>
                        <?php endfor; ?>
                    </div>
                    <div class="hu-analytics-axis" aria-hidden="true"><span>30 dk önce</span><span>Şimdi</span></div>
                    <figcaption>Her sekme son etkin olduğu dakikada bir kez görünür. Şu anda sayısı son 2 dakikayı kapsar.</figcaption>
                </figure>
                <div>
                    <h3>Son 30 dakikada etkin sayfalar</h3>
                    <div class="hu-analytics-scrollable-table">
                        <table class="widefat striped hu-analytics-table">
                            <thead><tr><th scope="col">Sayfa yolu</th><th scope="col">Oturum</th></tr></thead>
                            <tbody data-live-pages>
                                <?php if (!empty($live['pages'])) : ?>
                                    <?php foreach ($live['pages'] as $entry) : ?>
                                        <tr><td><?php echo esc_html($entry['path']); ?></td><td><?php echo esc_html(number_format_i18n($entry['sessions'])); ?></td></tr>
                                    <?php endforeach; ?>
                                <?php else : ?>
                                    <tr><td colspan="2"><?php echo esc_html($live === null ? $live_error : $live_empty); ?></td></tr>
                                <?php endif; ?>
                            </tbody>
                        </table>
                    </div>
                    <p class="description">Oturum, yalnızca en son açık olduğu sayfanın altında görünür.</p>
                </div>
            </div>
            <section class="hu-analytics-sources" aria-labelledby="hu-analytics-live-sources-heading">
                <h3 id="hu-analytics-live-sources-heading">Son 30 dakikada trafik kaynakları</h3>
                <?php hizliulasim_analytics_sources_table($live['sources'] ?? null, $live === null ? $live_error : $live_sources_empty, true); ?>
            </section>
        </section>

        <section class="hu-analytics-card" aria-labelledby="hu-analytics-history-heading">
            <h2 id="hu-analytics-history-heading">Tekil oturumlar</h2>
            <div class="hu-analytics-metrics">
                <?php foreach (['Bugün' => $history['series'][29]['count'] ?? null, 'Son 7 gün' => $history['last_7'] ?? null, 'Son 30 gün' => $history['last_30'] ?? null] as $label => $count) : ?>
                    <article class="hu-analytics-metric">
                        <h3><?php echo esc_html($label); ?></h3>
                        <p class="hu-analytics-value"><?php echo esc_html($format_count($count)); ?></p>
                    </article>
                <?php endforeach; ?>
            </div>
            <?php if ($history === null) : ?>
                <p class="description">Günlük oturumlar şu anda alınamıyor.</p>
            <?php else : ?>
                <div class="hu-analytics-split-content">
                    <figure class="hu-analytics-figure">
                        <h3>Günlük oturumlar</h3>
                        <div class="hu-analytics-graph" aria-hidden="true">
                            <?php foreach ($history['series'] as $point) : ?>
                                <span class="hu-analytics-bar"
                                    style="--bar-height: <?php echo esc_attr((string) round(100 * $point['count'] / $daily_peak, 2)); ?>%"
                                    title="<?php echo esc_attr($point['date']->format('d.m.Y') . ' · ' . number_format_i18n($point['count']) . ' oturum'); ?>"></span>
                            <?php endforeach; ?>
                        </div>
                        <div class="hu-analytics-axis" aria-hidden="true"><span><?php echo esc_html($history['series'][0]['date']->format('d.m.Y')); ?></span><span>Bugün</span></div>
                        <figcaption>Bir sekmenin site içi geçişleri tek oturum sayılır. Bu ölçüm yayına girdiği tarihten itibaren başlar.</figcaption>
                    </figure>
                    <div>
                        <h3 id="hu-analytics-daily-totals-heading">Günlük toplamlar</h3>
                        <div class="hu-analytics-scrollable-table" role="region" aria-labelledby="hu-analytics-daily-totals-heading" tabindex="0">
                            <table class="widefat striped hu-analytics-table" aria-label="Son 30 günlük tekil oturum sayıları">
                                <thead><tr><th scope="col">Tarih</th><th scope="col">Tekil oturum</th></tr></thead>
                                <tbody>
                                    <?php foreach (array_reverse($history['series']) as $point) : ?>
                                        <tr>
                                            <th scope="row"><time datetime="<?php echo esc_attr($point['date']->format('Y-m-d')); ?>"><?php echo esc_html($point['date']->format('d.m.Y')); ?></time></th>
                                            <td><?php echo esc_html(number_format_i18n($point['count'])); ?></td>
                                        </tr>
                                    <?php endforeach; ?>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            <?php endif; ?>
        </section>

        <section class="hu-analytics-card" aria-labelledby="hu-analytics-monthly-heading">
            <h2 id="hu-analytics-monthly-heading">Aylık toplamlar</h2>
            <div class="hu-analytics-export-actions">
                <?php foreach ($export_periods as $period => [$label, $type, $value, $max, $button]) : ?>
                    <form class="hu-analytics-filter" method="get" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
                        <input type="hidden" name="action" value="hizliulasim_analytics_export_excel">
                        <input type="hidden" name="_wpnonce" value="<?php echo esc_attr($export_nonce); ?>">
                        <input type="hidden" name="period" value="<?php echo esc_attr($period); ?>">
                        <label for="hu-analytics-export-<?php echo esc_attr($period); ?>"><?php echo esc_html($label); ?></label>
                        <input type="<?php echo esc_attr($type); ?>" id="hu-analytics-export-<?php echo esc_attr($period); ?>"
                            name="report_date" value="<?php echo esc_attr($value); ?>" max="<?php echo esc_attr($max); ?>" required>
                        <button type="submit" class="button"><?php echo esc_html($button); ?></button>
                    </form>
                <?php endforeach; ?>
            </div>
            <?php if ($monthly_totals === null) : ?>
                <p class="description">Oturum arşivi şu anda alınamıyor.</p>
            <?php elseif ($monthly_totals === []) : ?>
                <p class="description">Henüz arşivlenecek oturum kaydı yok.</p>
            <?php else : ?>
                <div class="hu-analytics-scrollable-table" role="region" aria-labelledby="hu-analytics-monthly-heading" tabindex="0">
                    <table class="widefat striped hu-analytics-table" aria-label="Aylık tekil oturum sayıları">
                        <thead><tr><th scope="col">Ay</th><th scope="col">Tekil oturum</th></tr></thead>
                        <tbody>
                            <?php foreach ($monthly_totals as $total) : ?>
                                <tr>
                                    <th scope="row"><time datetime="<?php echo esc_attr(substr($total->period_start, 0, 7)); ?>"><?php echo esc_html(substr($total->period_start, 5, 2) . '.' . substr($total->period_start, 0, 4)); ?></time></th>
                                    <td><?php echo esc_html(number_format_i18n((int) $total->session_count)); ?></td>
                                </tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                </div>
            <?php endif; ?>
            <p class="description">Excel dosyasında seçilen dönemin genel toplamı, sayfa istatistikleri ve günlük ülke dökümü yer alır.</p>
        </section>

        <section class="hu-analytics-card" id="hu-analytics-daily-pages" aria-labelledby="hu-analytics-daily-heading">
            <h2 id="hu-analytics-daily-heading">Günlük sayfa dökümü</h2>
            <form method="get" action="<?php echo esc_url(admin_url('admin.php')); ?>#hu-analytics-daily-pages" class="hu-analytics-filter">
                <input type="hidden" name="page" value="hizliulasim-analytics">
                <label for="hu-analytics-day">Tarih</label>
                <input type="date" id="hu-analytics-day" name="analytics_day" value="<?php echo esc_attr($selected_day); ?>"
                    min="<?php echo esc_attr($first_day); ?>" max="<?php echo esc_attr($today_key); ?>" required>
                <button type="submit" class="button">Göster</button>
            </form>
            <table class="widefat striped hu-analytics-table">
                <thead><tr><th scope="col">Sayfa yolu</th><th scope="col">Tekil oturum</th></tr></thead>
                <tbody>
                    <?php if (!empty($daily_pages)) : ?>
                        <?php foreach (array_slice($daily_pages, 0, $page_size) as $entry) : ?>
                            <tr><td><?php echo esc_html($entry->page_path); ?></td><td><?php echo esc_html(number_format_i18n((int) $entry->view_count)); ?></td></tr>
                        <?php endforeach; ?>
                    <?php else : ?>
                        <tr><td colspan="2"><?php echo esc_html($daily_pages === null ? 'Günlük sayfalar şu anda alınamıyor.' : 'Bu tarih için kayıtlı sayfa yok.'); ?></td></tr>
                    <?php endif; ?>
                </tbody>
            </table>
            <?php if ($page > 1 || count($daily_pages ?? []) > $page_size) : ?>
                <nav class="hu-analytics-pagination" aria-label="Günlük sayfa sonuçları">
                    <?php if ($page > 1) : ?>
                        <a class="button" href="<?php echo esc_url($page_link($page - 1)); ?>">Önceki</a>
                    <?php endif; ?>
                    <?php if (count($daily_pages ?? []) > $page_size) : ?>
                        <a class="button" href="<?php echo esc_url($page_link($page + 1)); ?>">Sonraki</a>
                    <?php endif; ?>
                </nav>
            <?php endif; ?>
            <p class="description">Bir oturum aynı gün her sayfada en fazla bir kez sayılır. Gün sınırı Türkiye saatine göredir.</p>
            <section class="hu-analytics-sources" aria-labelledby="hu-analytics-daily-sources-heading">
                <h3 id="hu-analytics-daily-sources-heading">Günlük trafik kaynakları</h3>
                <?php hizliulasim_analytics_sources_table($daily_sources, $daily_sources === null ? 'Günlük trafik kaynakları şu anda alınamıyor.' : 'Bu tarih için kayıtlı oturum yok.'); ?>
            </section>
            <section class="hu-analytics-sources" aria-labelledby="hu-analytics-daily-countries-heading">
                <h3 id="hu-analytics-daily-countries-heading">Günlük ülkeler</h3>
                <table class="widefat striped hu-analytics-table">
                    <thead><tr><th scope="col">Ülke</th><th scope="col">Ülke kodu</th><th scope="col">Tekil oturum</th></tr></thead>
                    <tbody>
                    <?php if ($daily_countries) : ?>
                        <?php foreach ($daily_countries as $country) : ?>
                            <tr>
                                <th scope="row"><?php echo esc_html($country['label']); ?></th>
                                <td><?php echo esc_html($country['code'] ?: '—'); ?></td>
                                <td><?php echo esc_html(number_format_i18n($country['sessions'])); ?></td>
                            </tr>
                        <?php endforeach; ?>
                    <?php else : ?>
                        <tr><td colspan="3"><?php echo esc_html($daily_countries === null
                            ? 'Günlük ülkeler şu anda alınamıyor.' : 'Bu tarih için kayıtlı oturum yok.'); ?></td></tr>
                    <?php endif; ?>
                    </tbody>
                </table>
                <p class="description">Ülke, ziyaretçinin bağlantısına göre tahmin edilir. Ülke bilgisi olmayan oturumlar ayrıca gösterilir.</p>
            </section>
        </section>
    </div>
    <script>
        (() => {
            const panel = document.getElementById('hu-analytics-realtime');
            const status = panel.querySelector('[data-status]');
            const metrics = panel.querySelectorAll('[data-metric]');
            const bars = panel.querySelector('[data-bars]');
            const pages = panel.querySelector('[data-live-pages]');
            const sources = panel.querySelector('[data-live-sources]');
            const formatter = new Intl.NumberFormat('tr-TR');
            const refreshInterval = 5000;
            const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;
            let lastRequest = Date.now();
            let pending = false;

            function renderRows(table, entries, label, empty) {
                const rows = entries.map((entry) => {
                    const row = document.createElement('tr');
                    row.insertCell().textContent = entry[label];
                    row.insertCell().textContent = formatter.format(entry.sessions);
                    return row;
                });
                if (rows.length === 0) {
                    const row = document.createElement('tr');
                    const cell = row.insertCell();
                    cell.colSpan = 2;
                    cell.textContent = empty;
                    rows.push(row);
                }
                table.replaceChildren(...rows);
            }

            async function refresh() {
                const now = Date.now();
                if (document.hidden || pending || now - lastRequest < refreshInterval - 250) return;
                lastRequest = now;
                pending = true;
                try {
                    const response = await fetch(panel.dataset.ajaxUrl, {
                        method: 'POST',
                        mode: 'same-origin',
                        credentials: 'same-origin',
                        cache: 'no-store',
                        signal: AbortSignal.timeout(10000),
                        body: new URLSearchParams({ action: 'hizliulasim_analytics_realtime', nonce: panel.dataset.nonce }),
                    });
                    const result = await response.json();
                    const data = result.data;
                    if (!response.ok || result.success !== true || !data?.presence
                        || !Array.from(metrics, (metric) => data.presence[metric.dataset.metric]).every(nonnegative)
                        || !Array.isArray(data.minutes) || data.minutes.length !== bars.children.length || !data.minutes.every(nonnegative)
                        || !Array.isArray(data.pages) || !data.pages.every((page) => typeof page?.path === 'string' && nonnegative(page.sessions))
                        || !Array.isArray(data.sources) || !data.sources.every((source) => typeof source?.label === 'string' && nonnegative(source.sessions))) {
                        throw new Error('Realtime unavailable');
                    }
                    for (const metric of metrics) {
                        metric.textContent = formatter.format(data.presence[metric.dataset.metric]);
                    }
                    const peak = Math.max(1, ...data.minutes);
                    data.minutes.forEach((count, index) => {
                        const bar = bars.children[index];
                        bar.style.setProperty('--bar-height', (100 * count / peak) + '%');
                        bar.title = (data.minutes.length - 1 - index) + ' dk önce · ' + formatter.format(count) + ' oturum';
                    });
                    renderRows(pages, data.pages, 'path', panel.dataset.empty);
                    renderRows(sources, data.sources, 'label', panel.dataset.emptySources);
                    status.textContent = '5 saniyede bir yenilenir';
                    status.removeAttribute('data-error');
                } catch {
                    status.textContent = panel.dataset.error;
                    status.setAttribute('data-error', '');
                } finally {
                    pending = false;
                }
            }

            window.setInterval(refresh, refreshInterval);
            document.addEventListener('visibilitychange', refresh);
        })();
    </script>
    <?php
}

add_action('admin_menu', static function () {
    add_menu_page(
        'Analytics',
        'Analytics',
        'manage_options',
        'hizliulasim-analytics',
        'hizliulasim_analytics_admin_page',
        'dashicons-chart-bar',
        33
    );
});

add_action('wp_ajax_hizliulasim_analytics_realtime', static function () {
    if (!current_user_can('manage_options') || !check_ajax_referer('hizliulasim_analytics_realtime', 'nonce', false)) {
        wp_send_json_error(['error' => 'forbidden'], 403);
        return;
    }

    $report = hizliulasim_analytics_realtime();
    if (is_wp_error($report)) {
        wp_send_json_error(['error' => 'analytics_unavailable'], 503);
        return;
    }

    wp_send_json_success($report);
});
