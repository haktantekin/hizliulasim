<?php
/**
 * Plugin Name: Hızlı Ulaşım Analytics
 * Description: Hızlı Ulaşım için platform bazında canlı oturumlar, günlük ve aylık görüntüleme ve oturum istatistikleri.
 * Version: 1.16.0
 */

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/hizliulasim-anonymous-analytics/country-report.php';
require_once __DIR__ . '/hizliulasim-anonymous-analytics/platform-report.php';
require_once __DIR__ . '/hizliulasim-anonymous-analytics/attribution-report.php';
require_once __DIR__ . '/hizliulasim-anonymous-analytics/page-history.php';
require_once __DIR__ . '/hizliulasim-anonymous-analytics/bot-report.php';
require_once __DIR__ . '/hizliulasim-anonymous-analytics/traffic-check.php';

const HIZLIULASIM_ANALYTICS_SCHEMA_OPTION = 'hizliulasim_analytics_schema_version';
const HIZLIULASIM_ANALYTICS_SCHEMA_VERSION = '2';
const HIZLIULASIM_ANALYTICS_REALTIME_MINUTES = 30;
const HIZLIULASIM_ANALYTICS_LIVE_WINDOWS = ['now' => 2, 'last_5' => 5, 'last_30' => HIZLIULASIM_ANALYTICS_REALTIME_MINUTES];
const HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION = 'hizliulasim_analytics_presence_schema_version';
const HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION = 'hizliulasim_analytics_pages_schema_version';
const HIZLIULASIM_ANALYTICS_DETAIL_SCHEMA_VERSION = '2';
const HIZLIULASIM_ANALYTICS_ARCHIVE_SCHEMA_OPTION = 'hizliulasim_analytics_archive_schema_version';
const HIZLIULASIM_ANALYTICS_PAGE_ARCHIVE_SCHEMA_OPTION = 'hizliulasim_analytics_page_archive_schema_version';
const HIZLIULASIM_ANALYTICS_SOURCES = [
    'google' => 'Google',
    'openai' => 'OpenAI / ChatGPT',
    'claude' => 'Claude',
    'perplexity' => 'Perplexity',
    'gemini' => 'Gemini',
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
    $source = $request->get_header('x-hizliulasim-analytics-ai-source')
        ?? $request->get_header('x-hizliulasim-analytics-source');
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
    return hizliulasim_analytics_public_path($request->get_header('x-hizliulasim-analytics-path'));
}

function hizliulasim_analytics_public_path(?string $path): ?string {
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
    $public_groups = '(?:ulasim-rehberi|yuruyus-rotalari|saat-bilgileri|ne-kadar-yakar|otobus-hatlari|minibus-hatlari)';
    if (in_array($path, $public_pages, true)
        || preg_match("~^/{$public_groups}(?:/{$segment}){0,2}$~D", $path)
        || preg_match("~^/(?:rayli-sistemler(?:/{$segment})?|otobus-duraklari/{$segment})$~D", $path)) {
        return $path;
    }

    return null;
}

function hizliulasim_analytics_track_day(string $token, string $day, ?string $path, string $source = '', string $country = '', ?string $platform = null): bool {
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
    if (($platform !== null || get_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION)) && hizliulasim_analytics_install_platform()) {
        $columns .= ', client_platform, platform_hits';
        $values = substr($values, 0, -1) . ', %s, 1)';
        $page_values = substr($page_values, 0, -1) . ", '', NULL)";
        $params[] = hizliulasim_analytics_platform($platform);
        $update .= ", client_platform = COALESCE(NULLIF({$table}.client_platform, ''), VALUES(client_platform)),
            platform_hits = IF(VALUES(platform_hits) IS NULL, NULL, COALESCE({$table}.platform_hits, 0) + 1)";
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
            $token, $now->format('Y-m-d'), $path, $source, hizliulasim_analytics_request_country($request),
            $request->get_header('x-hizliulasim-analytics-platform')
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
    register_rest_route('hizliulasim/v1', '/analytics/bot', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hizliulasim_analytics_record_bot',
        'permission_callback' => 'hizliulasim_analytics_authorize',
    ]);
    register_rest_route('hizliulasim/v1', '/analytics/traffic-check', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hizliulasim_analytics_record_traffic_check',
        'permission_callback' => 'hizliulasim_analytics_authorize',
    ]);
});

/** @return array{presence: array, minutes: list<int>, pages: list<array>, short_pages: array, sources: list<array>, excluded: array, recent_suspects: list<array>}|WP_Error */
function hizliulasim_analytics_realtime(?int $now = null): array|WP_Error {
    global $wpdb;

    if (!hizliulasim_analytics_install_presence()) {
        return new WP_Error('analytics_realtime_unavailable', 'Canlı oturumlar şu anda alınamıyor.', ['status' => 503]);
    }

    $now ??= time();
    $table = hizliulasim_analytics_presence_table();
    $has_source = hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PRESENCE_SCHEMA_OPTION);
    $prefix = '';
    $from = $table;
    $country_column = '';
    $country_group = '';
    $verdict_column = '';
    $verdict_group = '';
    $params = [];
    $day = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone('Europe/Istanbul'));
    $dates = [$day->format('Y-m-d'), $day->modify('-1 day')->format('Y-m-d')];
    $has_platform = (bool) get_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION);
    $platform_column = $platform_group = '';
    if (hizliulasim_analytics_has_country() || $has_platform) {
        $daily = hizliulasim_analytics_pages_table();
        $prefix = 'presence.';
        // An active tab can stay open across midnight without writing another daily entry.
        $from = "{$table} AS presence
            LEFT JOIN {$daily} AS current_day ON current_day.tab_hash = presence.tab_hash
                AND current_day.view_date = %s AND current_day.page_path = ''
            LEFT JOIN {$daily} AS previous_day ON previous_day.tab_hash = presence.tab_hash
                AND previous_day.view_date = %s AND previous_day.page_path = ''";
        if (hizliulasim_analytics_has_country()) {
            $country_column = ", COALESCE(NULLIF(current_day.country_code, ''), NULLIF(previous_day.country_code, ''), '') AS report_country";
            $country_group = ', report_country';
        }
        if ($has_platform) {
            $platform_column = ", COALESCE(NULLIF(current_day.client_platform, ''), previous_day.client_platform, '') AS report_platform";
            $platform_group = ', report_platform';
        }
        $params = $dates;
    }
    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) === '1') {
        // Read each session once, so a result arriving during polling cannot put it in both lists.
        $checks = hizliulasim_analytics_traffic_check_table();
        if ($prefix === '') {
            $prefix = 'presence.';
            $from .= ' AS presence';
        }
        $from .= " LEFT JOIN {$checks} AS checked_today ON checked_today.tab_hash = presence.tab_hash
                AND checked_today.view_date = %s
            LEFT JOIN {$checks} AS checked_previous ON checked_previous.tab_hash = presence.tab_hash
                AND checked_previous.view_date = %s AND checked_today.tab_hash IS NULL";
        $verdict_column = ", COALESCE(checked_today.verdict, checked_previous.verdict, '') AS report_verdict";
        $verdict_group = ', report_verdict';
        array_push($params, ...$dates);
    }
    $source_column = $has_source ? ", {$prefix}traffic_source" : '';
    array_push($params, $now - HIZLIULASIM_ANALYTICS_REALTIME_MINUTES * 60, $now);
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT {$prefix}seen_at, {$prefix}page_path{$source_column}{$country_column}{$platform_column}{$verdict_column}, COUNT(*) AS session_count FROM {$from}
            WHERE {$prefix}seen_at > %d AND {$prefix}seen_at <= %d AND {$prefix}page_path <> ''
            GROUP BY {$prefix}seen_at, {$prefix}page_path{$source_column}{$country_group}{$platform_group}{$verdict_group}",
            ...$params
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    if (!is_array($rows) || $wpdb->last_error !== '') {
        return new WP_Error('analytics_realtime_unavailable', 'Canlı oturumlar şu anda alınamıyor.', ['status' => 503]);
    }

    $minutes = array_fill(0, HIZLIULASIM_ANALYTICS_REALTIME_MINUTES, 0);
    $pages = array_fill_keys(array_keys(HIZLIULASIM_ANALYTICS_LIVE_WINDOWS), []);
    $page_countries = $pages;
    $platforms = array_fill_keys(array_keys($pages), array_fill_keys(array_keys(HIZLIULASIM_ANALYTICS_PLATFORMS), 0));
    $sources = [];
    $excluded = array_fill_keys(array_keys(HIZLIULASIM_ANALYTICS_LIVE_WINDOWS), 0);
    $flagged = [];
    foreach ($rows as $row) {
        $count = (int) $row->session_count;
        $age = intdiv($now - (int) $row->seen_at, 60);
        $path = hizliulasim_analytics_public_path($row->page_path);
        if ($path === null) {
            continue;
        }
        $verdict = $row->report_verdict ?? '';
        if ($verdict === 'suspicious' || $verdict === 'verified') {
            foreach (HIZLIULASIM_ANALYTICS_LIVE_WINDOWS as $key => $window) {
                if ($age < $window) {
                    $excluded[$key] += $count;
                }
            }
            $flagged[$verdict][$path] = ($flagged[$verdict][$path] ?? 0) + $count;
            continue;
        }
        $minutes[HIZLIULASIM_ANALYTICS_REALTIME_MINUTES - 1 - $age] += $count;
        $source = $row->traffic_source ?? '';
        $source = isset(HIZLIULASIM_ANALYTICS_SOURCES[$source]) ? $source : '';
        $sources[$source] = ($sources[$source] ?? 0) + $count;
        $country = $row->report_country ?? '';
        $platform = hizliulasim_analytics_platform($row->report_platform ?? '');
        foreach (HIZLIULASIM_ANALYTICS_LIVE_WINDOWS as $key => $window) {
            if ($age >= $window) {
                continue;
            }
            $platforms[$key][$platform] += $count;
            $pages[$key][$path] = ($pages[$key][$path] ?? 0) + $count;
            if (isset(HIZLIULASIM_ANALYTICS_COUNTRY_LABELS[$country])) {
                $page_countries[$key][$path][$country] = ($page_countries[$key][$path][$country] ?? 0) + $count;
            }
        }
    }

    $excluded_pages = [];
    foreach ($flagged as $verdict => $paths) {
        foreach ($paths as $path => $count) {
            $excluded_pages[] = ['path' => $path, 'sessions' => $count, 'verdict' => $verdict];
        }
    }
    usort($excluded_pages, static fn(array $a, array $b): int =>
        $b['sessions'] <=> $a['sessions'] ?: strcmp($a['path'], $b['path']) ?: strcmp($a['verdict'], $b['verdict']));
    $presence = [];
    $page_lists = [];
    foreach (HIZLIULASIM_ANALYTICS_LIVE_WINDOWS as $key => $window) {
        $presence[$key] = array_sum(array_slice($minutes, -$window));
        $counts = $pages[$key];
        ksort($counts, SORT_STRING);
        arsort($counts, SORT_NUMERIC);
        $page_lists[$key] = [];
        foreach ($counts as $path => $count) {
            $item = ['path' => $path, 'sessions' => $count];
            if (isset($page_countries[$key][$path])) {
                $item['flags'] = hizliulasim_analytics_live_flags($page_countries[$key][$path]);
            }
            $page_lists[$key][] = $item;
        }
    }

    return [
        'presence' => $presence,
        'platforms' => $platforms,
        'excluded' => $excluded,
        'recent_suspects' => $excluded_pages,
        'minutes' => $minutes,
        'pages' => $page_lists['last_30'],
        'short_pages' => ['now' => $page_lists['now'], 'last_5' => $page_lists['last_5']],
        // Earlier versions of the open admin screen still read this field while polling.
        'sources' => hizliulasim_analytics_format_sources($sources),
    ];
}

function hizliulasim_analytics_group_totals_sql(string $period, string $date_condition, bool $by_page = false): string {
    $table = hizliulasim_analytics_visitor_pages_sql(!$by_page);
    $date = $period === 'month' ? 'DATE_SUB(view_date, INTERVAL (DAYOFMONTH(view_date) - 1) DAY)' : 'view_date';
    $count = $period === 'month' ? 'COUNT(DISTINCT tab_hash)' : 'COUNT(tab_hash)';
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

    $oldest_recent_day = ($today ?? hizliulasim_analytics_today())->modify('-29 days');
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
        if (!hizliulasim_analytics_archive_countries($archive_before) || !hizliulasim_analytics_archive_attribution($archive_before)
            || !hizliulasim_analytics_archive_platforms($archive_before)) {
            return;
        }

        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$table} WHERE view_date < %s",
            $archive_before
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
        hizliulasim_analytics_cleanup_checks($oldest_recent_day->format('Y-m-d'));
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

    $table = hizliulasim_analytics_visitor_pages_sql();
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

    $table = hizliulasim_analytics_visitor_pages_sql();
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

    $table = hizliulasim_analytics_visitor_pages_sql();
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
    $table = hizliulasim_analytics_visitor_pages_sql();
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

    $request = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' ? $_POST : $_GET;
    $period = $request['period'] ?? '';
    $date = $request['report_date'] ?? '';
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
    $first = $start->format('Y-m-d');
    $last = $end->format('Y-m-d');
    $breakdowns = [
        'daily_countries' => hizliulasim_analytics_countries_between($first, $last),
        'daily_platforms' => hizliulasim_analytics_platforms_between('day', $first, $last),
        'daily_sources' => hizliulasim_analytics_attribution_between('day', 'source', $first, $last),
    ];
    if ($period === 'month') {
        $breakdowns['monthly_platforms'] = hizliulasim_analytics_platforms_between('month', $first, $last);
        $breakdowns['monthly_countries'] = hizliulasim_analytics_attribution_between('month', 'country', $first, $last);
        $breakdowns['monthly_sources'] = hizliulasim_analytics_attribution_between('month', 'source', $first, $last);
    }
    if (in_array(null, $breakdowns, true)) {
        wp_die('Platform, ülke veya kaynak dökümü şu anda alınamıyor.', '', ['response' => 503]);
    }

    require_once __DIR__ . '/hizliulasim-anonymous-analytics/workbook.php';
    $filename = 'hizliulasim-analytics-' . $date . '.xlsx';
    $file = wp_tempnam($filename);
    if (!$file || !hizliulasim_analytics_build_xlsx(
        $file, $period === 'month' ? 'Ay' : 'Tarih', $date, $report['total'], $report['pages'], $breakdowns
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

function hizliulasim_analytics_sources_table(?array $sources, string $empty): void {
    ?>
    <table class="widefat striped hu-analytics-table">
        <thead><tr><th scope="col">Kaynak</th><th scope="col">Tekil oturum</th></tr></thead>
        <tbody>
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

function hizliulasim_analytics_attribution_table(?array $rows, bool $country): void {
    ?>
    <table class="widefat striped hu-analytics-table">
        <thead><tr>
            <th scope="col"><?php echo $country ? 'Ülke' : 'Trafik kaynağı'; ?></th>
            <?php if ($country) : ?><th scope="col">Ülke kodu</th><?php endif; ?>
            <th scope="col">Tekil oturum</th>
        </tr></thead>
        <tbody>
        <?php if ($rows) : ?>
            <?php foreach ($rows as $entry) : ?>
                <tr>
                    <th scope="row"><?php echo esc_html($entry['label']); ?></th>
                    <?php if ($country) : ?><td><?php echo esc_html($entry['code'] ?: '—'); ?></td><?php endif; ?>
                    <td><?php echo esc_html(number_format_i18n($entry['sessions'])); ?></td>
                </tr>
            <?php endforeach; ?>
        <?php else : ?>
            <tr><td colspan="<?php echo $country ? 3 : 2; ?>"><?php echo esc_html(
                $rows === null ? 'Döküm şu anda alınamıyor.' : 'Bu dönem için kayıtlı oturum yok.'
            ); ?></td></tr>
        <?php endif; ?>
        </tbody>
    </table>
    <?php
}

function hizliulasim_analytics_live_page_label(array $entry, string $history_url): void {
    ?>
    <span class="hu-analytics-live-page">
        <span class="hu-analytics-page-flags">
        <?php if (empty($entry['flags'])) : ?>
            <span class="hu-analytics-flag-placeholder" role="img" aria-label="Ülke bilinmiyor" title="Ülke bilinmiyor">—</span>
        <?php else : ?>
            <?php foreach ($entry['flags'] as $flag) :
                $label = sprintf('%s · %s oturum', $flag['label'], number_format_i18n($flag['sessions']));
                ?>
                <span class="hu-analytics-country-flag" role="img" aria-label="<?php echo esc_attr($label); ?>"
                    title="<?php echo esc_attr($label); ?>" style="background-position: <?php echo (int) $flag['x']; ?>px <?php echo (int) $flag['y']; ?>px"></span>
            <?php endforeach; ?>
        <?php endif; ?>
        </span>
        <a href="<?php echo esc_url($history_url); ?>" title="Günlük trafiği göster" class="hu-analytics-page-url"><?php echo esc_html($entry['path']); ?></a>
    </span>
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
    $requested_month = $_GET['analytics_month'] ?? '';
    $month_start = $today->modify('first day of this month');
    if (is_string($requested_month) && preg_match('/^\d{4}-\d{2}$/D', $requested_month)) {
        $parsed_month = DateTimeImmutable::createFromFormat('!Y-m', $requested_month, $today->getTimezone());
        if ($parsed_month !== false && $parsed_month->format('Y-m') === $requested_month && $parsed_month <= $today) {
            $month_start = $parsed_month;
        }
    }
    $month_first = $month_start->format('Y-m-d');
    $month_last = min($today, $month_start->modify('last day of this month'))->format('Y-m-d');
    $monthly_countries = hizliulasim_analytics_attribution_between('month', 'country', $month_first, $month_last);
    $monthly_sources = hizliulasim_analytics_attribution_between('month', 'source', $month_first, $month_last);
    $realtime = hizliulasim_analytics_realtime();
    $live = is_wp_error($realtime) ? null : $realtime;
    $live_minutes = $live['minutes'] ?? [];
    $live_peak = max([1, ...$live_minutes]);
    $daily_peak = max([1, ...array_column($history['series'] ?? [], 'count')]);
    $live_error = 'Canlı veri şu anda alınamıyor.';
    $live_empty = 'Bu aralıkta kayıtlı sayfa yok.';
    $live_pages = [
        'now' => ['Şu anda', 'Şu anda etkin sayfalar', $live['short_pages']['now'] ?? []],
        'last_5' => ['Son 5 dakika', 'Son 5 dakikada etkin sayfalar', $live['short_pages']['last_5'] ?? []],
        'last_30' => ['Son 30 dakika', 'Son 30 dakikada etkin sayfalar', $live['pages'] ?? []],
    ];
    $report_context = [
        'page' => 'hizliulasim-analytics', 'analytics_day' => $selected_day, 'analytics_page' => $page,
        'analytics_month' => $month_start->format('Y-m'),
    ];
    $url_report = hizliulasim_analytics_page_filter($_GET, $today);
    $url_params = $url_report['params'];
    $daily_bots = hizliulasim_analytics_bot_report($selected_day);
    $report_time = time();
    $recent_bots = hizliulasim_analytics_recent_bots($report_time);
    $recent_suspects = $live['recent_suspects'] ?? null;
    $suspect_empty = 'Son 30 dakikada hariç tutulan oturum yok.';
    $suspect_error = 'Şüpheli trafik şu anda alınamıyor.';
    $daily_checks = hizliulasim_analytics_traffic_check_report($selected_day);
    $daily_excluded = $daily_checks === null ? null : $daily_checks['suspicious'] + $daily_checks['verified'];
    $excluded_pages = $daily_excluded ? hizliulasim_analytics_excluded_pages($selected_day) : [];
    $checked_day_total = null;
    foreach ($history['series'] ?? [] as $day_row) {
        if ($day_row['date']->format('Y-m-d') === $selected_day) {
            $checked_day_total = $day_row['count'];
            break;
        }
    }
    $selected_day_label = implode('.', array_reverse(explode('-', $selected_day)));
    $bot_empty = 'Son 30 dakikada kayıtlı bot isteği yok.';
    $bot_error = 'Son bot istekleri şu anda alınamıyor.';
    $history_link = static fn (string $path) => admin_url('admin.php?' . http_build_query(
        ['analytics_path' => $path] + $url_params + $report_context
    )) . '#hu-analytics-page-history';
    $page_link = static fn (int $index) => admin_url('admin.php?' . http_build_query(
        ['analytics_page' => $index] + $report_context + $url_params
    )) . '#hu-analytics-daily-pages';
    $format_count = static fn (?int $count): string => $count === null ? '—' : number_format_i18n($count);
    $export_nonce = wp_create_nonce('hizliulasim_analytics_export_excel');
    $today_month = $today->format('Y-m');
    $export_periods = [
        'day' => ['Excel günü', 'date', $selected_day, $today_key, 'Günlük Excel indir'],
        'month' => ['Ay', 'month', $month_start->format('Y-m'), $today_month, 'Aylık Excel indir'],
    ];
    $render_export_form = static function (string $period) use ($export_periods, $export_nonce): void {
        [$label, $type, $value, $max, $button] = $export_periods[$period];
        ?>
        <form class="hu-analytics-filter" method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
            <input type="hidden" name="action" value="hizliulasim_analytics_export_excel">
            <input type="hidden" name="_wpnonce" value="<?php echo esc_attr($export_nonce); ?>">
            <input type="hidden" name="period" value="<?php echo esc_attr($period); ?>">
            <label for="hu-analytics-export-<?php echo esc_attr($period); ?>"><?php echo esc_html($label); ?></label>
            <input type="<?php echo esc_attr($type); ?>" id="hu-analytics-export-<?php echo esc_attr($period); ?>"
                name="report_date" value="<?php echo esc_attr($value); ?>" max="<?php echo esc_attr($max); ?>" required>
            <button type="submit" class="button"><?php echo esc_html($button); ?></button>
        </form>
        <?php
    };
    ?>
    <style>
        .hu-analytics-live-page { display: inline-flex; align-items: flex-start; gap: 6px; }
        .hu-analytics-page-flags { display: inline-flex; gap: 4px; flex-wrap: wrap; flex-shrink: 0; min-width: 24px; max-width: 108px; }
        .hu-analytics-country-flag, .hu-analytics-flag-placeholder { display: inline-block; width: 24px; height: 16px; }
        .hu-analytics-country-flag { background: url('<?php echo esc_url(plugins_url('hizliulasim-anonymous-analytics/flags.png', __FILE__)); ?>') no-repeat; background-size: 384px 256px; }
        .hu-analytics-flag-placeholder { color: #646970; text-align: center; }
        .hu-analytics-page-url { overflow-wrap: anywhere; min-width: 0; }
        .hu-analytics-dashboard { max-width: 1180px; }
        .hu-analytics-card { background: #fff; border: 1px solid #dcdcde; border-radius: 10px; margin-top: 16px; padding: 18px 20px; }
        .hu-analytics-card h2, .hu-analytics-card h3 { margin: 0; }
        .hu-analytics-header { align-items: baseline; display: flex; flex-wrap: wrap; gap: 8px 16px; justify-content: space-between; }
        .hu-analytics-header p { margin: 0; }
        .hu-analytics-live-status { color: #50575e; }
        .hu-analytics-live-status[data-error] { color: #b32d2e; }
        .hu-analytics-metrics { display: grid; gap: 10px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 16px 0; }
        .hu-analytics-live-metrics { grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); }
        .hu-analytics-metric { background: #f3f7fc; border: 1px solid #d9e6f3; border-radius: 8px; padding: 12px 14px; }
        .hu-analytics-metric h3 { font-size: 13px; }
        .hu-analytics-value { color: #143d61; font-size: 26px; font-weight: 600; line-height: 1.2; margin: 6px 0 0; }
        .hu-analytics-live-counts { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 8px; margin-top: 6px; }
        .hu-analytics-live-counts .hu-analytics-value { margin: 0; }
        .hu-analytics-excluded { background: #fff4db; color: #76490c; border-radius: 6px; padding: 3px 8px; font-size: 12px; }
        .hu-analytics-excluded-table :is(th, td):nth-child(2) { width: 8rem; }
        #hu-analytics-daily-checks .hu-analytics-excluded-table :is(th, td):nth-child(2) { width: 7ch; text-align: right; }
        #hu-analytics-daily-checks h4 { margin: 16px 0 4px; }
        .hu-analytics-split-content { display: grid; gap: 18px; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); }
        .hu-analytics-figure { margin: 0; }
        .hu-analytics-figure figcaption { color: #50575e; margin-top: 7px; }
        .hu-analytics-graph { align-items: end; background: linear-gradient(to top, #e9edf2 1px, transparent 1px) 0 0 / 100% 25%; border-bottom: 1px solid #c3c4c7; display: grid; gap: clamp(2px, .45vw, 6px); grid-template-columns: repeat(30, minmax(0, 1fr)); height: 128px; margin-top: 10px; }
        .hu-analytics-bar { background: var(--wp-admin-theme-color, #2271b1); border-radius: 3px 3px 0 0; height: var(--bar-height); }
        .hu-analytics-axis { color: #50575e; display: flex; justify-content: space-between; margin-top: 4px; }
        .hu-analytics-table { margin-top: 8px; }
        .hu-analytics-scrollable-table { max-height: 300px; overflow: auto; }
        .hu-analytics-live-metrics .hu-analytics-scrollable-table { max-height: 240px; margin-top: 10px; }
        .hu-analytics-live-metrics .hu-analytics-table { margin-top: 0; }
        .hu-analytics-live-metrics .hu-analytics-table th:last-child, .hu-analytics-live-metrics .hu-analytics-table td:last-child { width: 7ch; }
        .hu-analytics-live-metrics .hu-analytics-table td[colspan] { width: auto; text-align: left; }
        #hu-analytics-realtime .hu-analytics-graph { height: clamp(128px, 13vw, 220px); }
        .hu-analytics-scrollable-table thead { background: #fff; position: sticky; top: 0; }
        .hu-analytics-table td:first-child { overflow-wrap: anywhere; }
        .hu-analytics-table th:last-child, .hu-analytics-table td:last-child { text-align: right; width: 90px; }
        .hu-analytics-table td[colspan] { text-align: left; }
        .hu-analytics-filter, .hu-analytics-pagination { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
        .hu-analytics-report-actions { display: flex; flex-wrap: wrap; gap: 0 22px; }
        #hu-analytics-page-history { scroll-margin-top: 48px; }
        .hu-analytics-path-filter { align-items: flex-end; }
        .hu-analytics-path-filter label { display: grid; gap: 4px; }
        .hu-analytics-path-filter label:first-of-type { flex: 1 1 300px; min-width: 0; }
        .hu-analytics-path-filter input { margin: 0; min-width: 0; width: 100%; }
        .hu-analytics-path-history { max-height: 420px; margin-top: 12px; }
        .hu-analytics-path-history table { margin: 0; }
        .hu-analytics-path-history th:first-child { width: 175px; }
        .hu-analytics-path-history time { font-variant-numeric: tabular-nums; }
        .hu-analytics-path-history .hu-analytics-bar { display: block; height: 10px; border-radius: 3px; min-width: 2px; }
        @media (max-width: 600px) {
            .hu-analytics-path-history th:first-child { width: 85px; }
            .hu-analytics-path-filter label:not(:first-of-type) { flex: 1 1 130px; min-width: 0; }
        }
        .hu-analytics-sources { margin-top: 18px; }
        .hu-live-platforms { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px 12px; margin-top: 8px; font-size: 12px; color: #38536b; }
        .hu-live-platforms span { display: flex; justify-content: space-between; gap: 4px; }
        .hu-live-platforms strong { font-variant-numeric: tabular-nums; }
        .hu-platform-table :is(th,td):nth-child(2) { width: 100px; text-align: right; }
        .hu-platform-table .hu-platform-total > * { background: #edf5fc; font-weight: 600; color: #143d61; }
        @media (max-width: 480px) {
            .hu-platform-table :is(th,td) { padding: 6px 4px; font-size: 12px; }
            .hu-platform-table :is(th,td):nth-child(n+2) { width: 30%; }
        }
        .hu-analytics-sources summary { cursor: pointer; color: #143d61; font-size: 14px; font-weight: 600; }
        .hu-analytics-sources summary h3 { display: inline; color: inherit; font: inherit; }
        .hu-analytics-sources summary span { color: #50575e; font-size: 13px; font-weight: 400; margin-left: 6px; }
        .hu-analytics-bots td { overflow-wrap: anywhere; }
        .hu-analytics-bots th:first-child { width: 20%; }
        #hu-analytics-daily-bots, #hu-analytics-daily-checks { scroll-margin-top: 48px; }
        @media (max-width: 850px) { .hu-analytics-split-content { grid-template-columns: 1fr; } }
        @media (max-width: 480px) { .hu-analytics-card { padding: 12px; } .hu-analytics-metrics { gap: 4px; } .hu-analytics-metric { padding: 8px; } }
    </style>
    <div class="wrap hu-analytics-dashboard">
        <h1>Analytics</h1>
        <?php if (hizliulasim_analytics_secret() === '') : ?>
            <div class="notice notice-warning inline"><p>Web sayacı bağlantısı henüz yapılandırılmadı.</p></div>
        <?php endif; ?>
        <section class="hu-analytics-card" id="hu-analytics-realtime" aria-labelledby="hu-analytics-live-heading"
            data-history-url="<?php echo esc_url($history_link('/')); ?>"
            data-ajax-url="<?php echo esc_url(admin_url('admin-ajax.php')); ?>"
            data-nonce="<?php echo esc_attr(wp_create_nonce('hizliulasim_analytics_realtime')); ?>"
            data-empty="<?php echo esc_attr($live_empty); ?>"
            data-error="<?php echo esc_attr($live_error); ?>">
            <div class="hu-analytics-header">
                <h2 id="hu-analytics-live-heading">Canlı site trafiği</h2>
                <p class="hu-analytics-live-status" role="status" data-status<?php echo $live === null ? ' data-error' : ''; ?>><?php echo esc_html($live === null ? $live_error : '5 saniyede bir yenilenir'); ?></p>
            </div>
            <div class="hu-analytics-metrics hu-analytics-live-metrics">
                <?php foreach ($live_pages as $key => [$label, $caption, $entries]) : ?>
                    <article class="hu-analytics-metric" aria-labelledby="hu-analytics-<?php echo esc_attr($key); ?>">
                        <h3 id="hu-analytics-<?php echo esc_attr($key); ?>"><?php echo esc_html($label); ?></h3>
                        <div class="hu-analytics-live-counts">
                            <p class="hu-analytics-value" data-metric="<?php echo esc_attr($key); ?>"><?php echo esc_html($format_count($live['presence'][$key] ?? null)); ?></p>
                            <span class="hu-analytics-excluded">BotID · <strong data-excluded="<?php echo esc_attr($key); ?>"><?php echo esc_html($format_count($live['excluded'][$key] ?? null)); ?></strong> oturum hariç</span>
                        </div>
                        <div class="hu-live-platforms">
                            <?php foreach (['web' => 'Masaüstü web', 'mobile' => 'Mobil web', 'android' => 'Android', 'ios' => 'iOS', '' => 'Belirlenemedi'] as $code => $name) : ?>
                                <span><?php echo esc_html($name); ?>
                                    <strong data-window="<?php echo esc_attr($key); ?>" data-platform="<?php echo esc_attr($code); ?>"><?php echo esc_html($format_count($live['platforms'][$key][$code] ?? null)); ?></strong>
                                </span>
                            <?php endforeach; ?>
                        </div>
                        <div class="hu-analytics-scrollable-table" tabindex="0" role="region" aria-label="<?php echo esc_attr($caption); ?>">
                            <table class="widefat striped hu-analytics-table" aria-label="<?php echo esc_attr($caption); ?>">
                                <thead><tr><th scope="col">Sayfa yolu</th><th scope="col">Oturum</th></tr></thead>
                                <tbody data-live-pages="<?php echo esc_attr($key); ?>">
                                    <?php if ($entries) : ?>
                                        <?php foreach ($entries as $entry) : ?>
                                            <tr><td><?php hizliulasim_analytics_live_page_label($entry, $history_link($entry['path'])); ?></td><td><?php echo esc_html(number_format_i18n($entry['sessions'])); ?></td></tr>
                                        <?php endforeach; ?>
                                    <?php else : ?>
                                        <tr><td colspan="2"><?php echo esc_html($live === null ? $live_error : $live_empty); ?></td></tr>
                                    <?php endif; ?>
                                </tbody>
                            </table>
                        </div>
                    </article>
                <?php endforeach; ?>
            </div>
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
                <figcaption>Her oturum son etkin olduğu herkese açık sayfada ve dakikada bir kez sayılır. Şu anda sayısı son 2 dakikayı kapsar.</figcaption>
            </figure>
            <details class="hu-analytics-sources hu-analytics-bots">
                <summary>Bot trafiği <span>Son 30 dakika · Oturumlara dahil edilmez</span></summary>
                <p class="description">Son istek saatine göre en güncel 10 bot ve sayfa eşleşmesi gösterilir. <a href="#hu-analytics-daily-bots">Günlük bot raporu</a></p>
                <table class="widefat striped hu-analytics-table" aria-label="Son 30 dakikadaki bot istekleri">
                    <thead><tr><th scope="col">Bot</th><th scope="col">Sayfa yolu</th><th scope="col">Son istek</th></tr></thead>
                    <tbody data-recent-bots data-empty="<?php echo esc_attr($bot_empty); ?>" data-error="<?php echo esc_attr($bot_error); ?>">
                        <?php if (!$recent_bots) : ?>
                            <tr><td colspan="3"><?php echo esc_html($recent_bots === null ? $bot_error : $bot_empty); ?></td></tr>
                        <?php else : ?>
                            <?php foreach ($recent_bots as $entry) : ?>
                                <tr>
                                    <td><?php echo esc_html($entry['label']); ?></td>
                                    <td><?php echo esc_html($entry['path']); ?></td>
                                    <td><?php echo esc_html($entry['time']); ?></td>
                                </tr>
                            <?php endforeach; ?>
                        <?php endif; ?>
                    </tbody>
                </table>
            </details>
            <details class="hu-analytics-sources hu-analytics-suspects">
                <summary>Şüpheli trafik <span>Son 30 dakika · <strong data-suspect-count><?php echo esc_html($format_count($live['excluded']['last_30'] ?? null)); ?></strong> oturum hariç</span></summary>
                <p class="description">Şüpheli oturumlar ve doğrulanmış botlar ziyaretçi toplamlarına dahil edilmez. Her oturum yalnızca son açık sayfasında görünür. <a href="#hu-analytics-daily-checks">Günlük sayfa dökümü</a></p>
                <div class="hu-analytics-scrollable-table" tabindex="0" role="region" aria-label="Hariç tutulan oturumların son sayfaları">
                    <table class="widefat striped hu-analytics-table hu-analytics-excluded-table">
                        <thead><tr><th scope="col">Son sayfa</th><th scope="col">BotID sonucu</th><th scope="col">Oturum</th></tr></thead>
                        <tbody data-suspect-pages data-empty="<?php echo esc_attr($suspect_empty); ?>" data-error="<?php echo esc_attr($suspect_error); ?>">
                            <?php if (!$recent_suspects) : ?>
                                <tr><td colspan="3"><?php echo esc_html($recent_suspects === null ? $suspect_error : $suspect_empty); ?></td></tr>
                            <?php else : ?>
                                <?php foreach ($recent_suspects as $entry) : ?>
                                    <tr><td><?php echo esc_html($entry['path']); ?></td><td><?php echo $entry['verdict'] === 'verified' ? 'Doğrulanmış bot' : 'Şüpheli'; ?></td><td><?php echo esc_html(number_format_i18n($entry['sessions'])); ?></td></tr>
                                <?php endforeach; ?>
                            <?php endif; ?>
                        </tbody>
                    </table>
                </div>
            </details>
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
                        <figcaption>Desteklenen tarayıcılarda sitenin açık sekmeleri bir oturum sayılır. Bu ölçüm yayına girdiği tarihten itibaren başlar.</figcaption>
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

        <?php hizliulasim_analytics_render_page_history($url_report, $report_context, $today_key); ?>

        <section class="hu-analytics-card" id="hu-analytics-daily-pages" aria-labelledby="hu-analytics-daily-heading">
            <h2 id="hu-analytics-daily-heading">Günlük sayfa dökümü</h2>
            <div class="hu-analytics-report-actions">
                <form method="get" action="<?php echo esc_url(admin_url('admin.php')); ?>#hu-analytics-daily-pages" class="hu-analytics-filter">
                    <input type="hidden" name="page" value="hizliulasim-analytics">
                    <input type="hidden" name="analytics_month" value="<?php echo esc_attr($month_start->format('Y-m')); ?>">
                    <?php hizliulasim_analytics_hidden_filters($url_params); ?>
                    <label for="hu-analytics-day">Tarih</label>
                    <input type="date" id="hu-analytics-day" name="analytics_day" value="<?php echo esc_attr($selected_day); ?>"
                        min="<?php echo esc_attr($first_day); ?>" max="<?php echo esc_attr($today_key); ?>" required>
                    <button type="submit" class="button">Göster</button>
                </form>
                <?php $render_export_form('day'); ?>
            </div>
            <?php hizliulasim_analytics_platform_table(hizliulasim_analytics_platforms_between('day', $selected_day, $selected_day), 'Günlük platform trafiği'); ?>
            <h3 class="hu-analytics-sources">Sayfalara göre oturumlar</h3>
            <table class="widefat striped hu-analytics-table">
                <thead><tr><th scope="col">Sayfa yolu</th><th scope="col">Tekil oturum</th></tr></thead>
                <tbody>
                    <?php if (!empty($daily_pages)) : ?>
                        <?php foreach (array_slice($daily_pages, 0, $page_size) as $entry) : ?>
                            <tr>
                                <td><a href="<?php echo esc_url($history_link($entry->page_path)); ?>" title="Günlük trafiği göster"><?php echo esc_html($entry->page_path); ?></a></td>
                                <td><?php echo esc_html(number_format_i18n((int) $entry->view_count)); ?></td>
                            </tr>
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
            <?php hizliulasim_analytics_ai_table($selected_day, $selected_day, $daily_sources, false); ?>
            <section class="hu-analytics-sources" aria-labelledby="hu-analytics-daily-countries-heading">
                <details>
                    <summary><h3 id="hu-analytics-daily-countries-heading">Günlük ülkeler</h3></summary>
                    <?php hizliulasim_analytics_attribution_table($daily_countries, true); ?>
                    <p class="description">Ülke, ziyaretçinin bağlantısına göre tahmin edilir. Ülke bilgisi olmayan oturumlar ayrıca gösterilir.</p>
                </details>
            </section>
            <section class="hu-analytics-sources" id="hu-analytics-daily-bots" aria-labelledby="hu-analytics-bot-heading">
                <div class="hu-analytics-header">
                    <h3 id="hu-analytics-bot-heading">Günlük bot trafiği</h3>
                    <a href="#hu-analytics-daily-pages"><?php echo esc_html($selected_day_label); ?> · Tarihi değiştir</a>
                </div>
                <p class="description">Kendini bot olarak tanıtan araçların sayfa istekleri ayrı sayılır. Bu istekler tekil oturumlara eklenmez.</p>
                <?php if ($daily_bots === null) : ?>
                    <p>Günlük bot trafiği şu anda alınamıyor.</p>
                <?php elseif (!$daily_bots['bots']) : ?>
                    <p>Bu gün için kayıtlı bot isteği yok.</p>
                <?php else : ?>
                    <p class="hu-analytics-value"><?php echo esc_html(number_format_i18n(array_sum(array_column($daily_bots['bots'], 'requests')))); ?> istek</p>
                    <div class="hu-analytics-split-content">
                        <?php foreach (['pages' => ['En çok taranan 10 sayfa', 'path'], 'bots' => ['Bot', 'label']] as $key => [$title, $column]) : ?>
                            <div>
                                <table class="widefat striped hu-analytics-table" aria-label="<?php echo esc_attr($title); ?>">
                                    <thead><tr><th scope="col"><?php echo esc_html($title); ?></th><th scope="col">İstek</th></tr></thead>
                                    <tbody>
                                        <?php foreach ($daily_bots[$key] as $entry) : ?>
                                            <tr><td><?php echo esc_html($entry[$column]); ?></td><td><?php echo esc_html(number_format_i18n($entry['requests'])); ?></td></tr>
                                        <?php endforeach; ?>
                                    </tbody>
                                </table>
                            </div>
                        <?php endforeach; ?>
                    </div>
                <?php endif; ?>
            </section>
            <details class="hu-analytics-sources" id="hu-analytics-daily-checks">
                <summary>Günlük şüpheli trafik <span><?php echo esc_html($selected_day_label); ?><?php if ($daily_checks && array_sum($daily_checks)) : ?> · <?php echo esc_html($format_count($daily_excluded)); ?> oturum hariç<?php endif; ?></span></summary>
                <p class="description">Şüpheli oturumlar ve doğrulanmış botlar günlük ve aylık ziyaretçi toplamlarına dahil edilmez. Kontrol sonucu alınamayan oturumlar ziyaretçi olarak sayılır. <a href="#hu-analytics-daily-pages">Tarihi değiştir</a></p>
                <?php if ($daily_checks === null) : ?>
                    <p>Günlük trafik kontrolü şu anda alınamıyor.</p>
                <?php elseif (!array_sum($daily_checks)) : ?>
                    <p>Bu gün için trafik kontrolü kaydı yok.</p>
                <?php else : ?>
                    <?php
                    $check_labels = [
                        'suspicious' => 'Şüpheli trafik',
                        'verified' => 'Doğrulanmış bot',
                        'clear' => 'Şüphe saptanmadı',
                        'unavailable' => 'Kontrol sonuçlanmadı',
                    ];
                    if ($checked_day_total !== null) {
                        $check_labels['unchecked'] = 'Kontrol kaydı yok';
                        $daily_checks['unchecked'] = max(0, $checked_day_total - $daily_checks['clear'] - $daily_checks['unavailable']);
                    }
                    ?>
                    <table class="widefat striped hu-analytics-table" aria-label="Günlük BotID Basic sonuçları">
                        <thead><tr><th scope="col">Kontrol sonucu</th><th scope="col">Tekil oturum</th></tr></thead>
                        <tbody>
                            <?php foreach ($check_labels as $code => $label) : ?>
                                <tr><th scope="row"><?php echo esc_html($label); ?></th><td><?php echo esc_html($format_count($daily_checks[$code])); ?></td></tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                    <?php if ($daily_excluded) : ?>
                        <h4 id="hu-analytics-excluded-heading">Hariç tutulan oturumların ziyaret ettiği sayfalar</h4>
                        <?php if ($excluded_pages === null) : ?>
                            <p>Sayfa dökümü şu anda alınamıyor.</p>
                        <?php elseif (!$excluded_pages) : ?>
                            <p>Bu oturumlar için kayıtlı sayfa yok.</p>
                        <?php else : ?>
                            <p class="description">Bir oturum her sayfada bir kez sayılır. Birden fazla sayfa gezen oturumlar birden fazla satırda görünür.</p>
                            <div class="hu-analytics-scrollable-table" tabindex="0" role="region" aria-labelledby="hu-analytics-excluded-heading">
                                <table class="widefat striped hu-analytics-table hu-analytics-excluded-table">
                                    <thead><tr><th scope="col">Sayfa yolu</th><th scope="col">Şüpheli</th><th scope="col">Doğrulanmış bot</th></tr></thead>
                                    <tbody data-excluded-pages>
                                        <?php foreach ($excluded_pages as $entry) : ?>
                                            <tr><td><?php echo esc_html($entry['path']); ?></td><td><?php echo esc_html($format_count($entry['suspicious'])); ?></td><td><?php echo esc_html($format_count($entry['verified'])); ?></td></tr>
                                        <?php endforeach; ?>
                                    </tbody>
                                </table>
                            </div>
                        <?php endif; ?>
                    <?php endif; ?>
                <?php endif; ?>
            </details>
        </section>

        <section class="hu-analytics-card" aria-labelledby="hu-analytics-monthly-heading">
            <h2 id="hu-analytics-monthly-heading">Aylık toplamlar</h2>
            <?php $render_export_form('month'); ?>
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
            <p class="description">Excel dosyası ülke ve trafik kaynağı dökümlerini de içerir. Aylık Excel’de günlük satırlar ve aylık tekil oturum toplamları ayrı sayfalarda yer alır.</p>
        </section>

        <section class="hu-analytics-card" id="hu-analytics-monthly-breakdown" aria-labelledby="hu-analytics-monthly-breakdown-heading">
            <h2 id="hu-analytics-monthly-breakdown-heading">Aylık platform, ülke ve trafik kaynağı</h2>
            <form method="get" action="<?php echo esc_url(admin_url('admin.php')); ?>#hu-analytics-monthly-breakdown" class="hu-analytics-filter">
                <input type="hidden" name="page" value="hizliulasim-analytics">
                <input type="hidden" name="analytics_day" value="<?php echo esc_attr($selected_day); ?>">
                <?php hizliulasim_analytics_hidden_filters($url_params); ?>
                <label for="hu-analytics-month">Rapor ayı</label>
                <input type="month" id="hu-analytics-month" name="analytics_month"
                    value="<?php echo esc_attr($month_start->format('Y-m')); ?>" max="<?php echo esc_attr($today_month); ?>" required>
                <button type="submit" class="button">Ayı göster</button>
            </form>
            <?php hizliulasim_analytics_platform_table(hizliulasim_analytics_platforms_between('month', $month_first, $month_last), 'Aylık platform trafiği'); ?>
            <section class="hu-analytics-sources" aria-labelledby="hu-analytics-monthly-countries-heading">
                <details>
                    <summary><h3 id="hu-analytics-monthly-countries-heading">Aylık ülkeler</h3></summary>
                    <?php hizliulasim_analytics_attribution_table($monthly_countries, true); ?>
                </details>
            </section>
            <section class="hu-analytics-sources" aria-labelledby="hu-analytics-monthly-sources-heading">
                <h3 id="hu-analytics-monthly-sources-heading">Aylık trafik kaynakları</h3>
                <?php hizliulasim_analytics_attribution_table($monthly_sources, false); ?>
            </section>
            <?php hizliulasim_analytics_ai_table($month_first, $month_last, $monthly_sources, true); ?>
            <p class="description">Her oturum ay içinde bir kez ve ayın ilk bilinen ülke ve trafik kaynağı bilgileriyle sayılır.</p>
        </section>
    </div>
    <script>
        (() => {
            document.querySelector('.hu-analytics-path-filter').addEventListener('formdata', ({ formData }) => {
                // Keep campaign parameters and fragments out of the admin URL.
                formData.set('analytics_path', formData.get('analytics_path').trim().split(/[?#]/, 1)[0]);
            });
            const panel = document.getElementById('hu-analytics-realtime');
            const status = panel.querySelector('[data-status]');
            const metrics = panel.querySelectorAll('[data-metric]');
            const excluded = panel.querySelectorAll('[data-excluded]');
            const platforms = panel.querySelectorAll('[data-platform]');
            const bars = panel.querySelector('[data-bars]');
            const pageTables = Array.from(panel.querySelectorAll('[data-live-pages]'));
            const botTable = panel.querySelector('[data-recent-bots]');
            const suspectTable = panel.querySelector('[data-suspect-pages]');
            const suspectCount = panel.querySelector('[data-suspect-count]');
            const formatter = new Intl.NumberFormat('tr-TR');
            const refreshInterval = 5000;
            const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;
            const validPages = (entries) => Array.isArray(entries)
                && entries.every((page) => typeof page?.path === 'string' && nonnegative(page.sessions));
            let lastRequest = Date.now();
            let pending = false;

            function renderPage(label, entry) {
                const page = document.createElement('span');
                page.className = 'hu-analytics-live-page';
                const flags = document.createElement('span');
                flags.className = 'hu-analytics-page-flags';
                const items = Array.isArray(entry.flags) ? entry.flags : [];
                for (const item of items) {
                    if (typeof item?.label !== 'string' || !nonnegative(item.sessions)
                        || !Number.isInteger(item.x) || item.x > 0 || item.x < -360
                        || !Number.isInteger(item.y) || item.y > 0 || item.y < -240) continue;
                    const flag = document.createElement('span');
                    flag.className = 'hu-analytics-country-flag';
                    flag.style.backgroundPosition = item.x + 'px ' + item.y + 'px';
                    flag.title = item.label + ' · ' + formatter.format(item.sessions) + ' oturum';
                    flag.setAttribute('role', 'img');
                    flag.setAttribute('aria-label', flag.title);
                    flags.append(flag);
                }
                if (!flags.hasChildNodes()) {
                    const placeholder = document.createElement('span');
                    placeholder.className = 'hu-analytics-flag-placeholder';
                    placeholder.title = 'Ülke bilinmiyor';
                    placeholder.setAttribute('role', 'img');
                    placeholder.setAttribute('aria-label', placeholder.title);
                    placeholder.textContent = '—';
                    flags.append(placeholder);
                }
                const url = document.createElement('a');
                const historyUrl = new URL(panel.dataset.historyUrl, location.href);
                historyUrl.searchParams.set('analytics_path', entry.path);
                url.href = historyUrl.href;
                url.title = 'Günlük trafiği göster';
                url.className = 'hu-analytics-page-url';
                url.textContent = entry.path;
                page.append(flags, url);
                label.append(page);
            }

            function renderRows(table, entries) {
                const rows = entries.map((entry) => {
                    const row = document.createElement('tr');
                    const name = row.insertCell();
                    renderPage(name, entry);
                    row.insertCell().textContent = formatter.format(entry.sessions);
                    return row;
                });
                if (rows.length === 0) {
                    const row = document.createElement('tr');
                    const cell = row.insertCell();
                    cell.colSpan = 2;
                    cell.textContent = panel.dataset.empty;
                    rows.push(row);
                }
                table.replaceChildren(...rows);
            }

            function renderSuspects(entries) {
                const valid = validPages(entries)
                    && entries.every(({verdict}) => verdict === 'suspicious' || verdict === 'verified');
                suspectCount.textContent = valid
                    ? formatter.format(entries.reduce((sum, entry) => sum + entry.sessions, 0)) : '—';
                if (!valid || !entries.length) {
                    const row = document.createElement('tr');
                    const cell = row.insertCell();
                    cell.colSpan = 3;
                    cell.textContent = valid ? suspectTable.dataset.empty : suspectTable.dataset.error;
                    suspectTable.replaceChildren(row);
                    return;
                }
                suspectTable.replaceChildren(...entries.map(({path, sessions, verdict}) => {
                    const row = document.createElement('tr');
                    row.insertCell().textContent = path;
                    row.insertCell().textContent = verdict === 'verified' ? 'Doğrulanmış bot' : 'Şüpheli';
                    row.insertCell().textContent = formatter.format(sessions);
                    return row;
                }));
            }

            function renderBots(entries) {
                const valid = Array.isArray(entries) && entries.every(entry => typeof entry?.label === 'string'
                    && typeof entry.path === 'string' && typeof entry.time === 'string');
                if (!valid || !entries.length) {
                    const row = document.createElement('tr');
                    const cell = row.insertCell();
                    cell.colSpan = 3;
                    cell.textContent = valid ? botTable.dataset.empty : botTable.dataset.error;
                    botTable.replaceChildren(row);
                    return;
                }
                botTable.replaceChildren(...entries.map(({label, path, time}) => {
                    const row = document.createElement('tr');
                    for (const value of [label, path, time]) row.insertCell().textContent = value;
                    return row;
                }));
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
                    const pages = { ...data?.short_pages, last_30: data?.pages };
                    if (!response.ok || result.success !== true || !data?.presence
                        || !Array.from(metrics, (metric) => data.presence[metric.dataset.metric]).every(nonnegative)
                        || !Array.isArray(data.minutes) || data.minutes.length !== bars.children.length || !data.minutes.every(nonnegative)
                        || !pageTables.every((table) => validPages(pages[table.dataset.livePages]))) {
                        throw new Error('Realtime unavailable');
                    }
                    for (const metric of metrics) {
                        metric.textContent = formatter.format(data.presence[metric.dataset.metric]);
                    }
                    for (const counter of platforms) {
                        const count = data.platforms?.[counter.dataset.window]?.[counter.dataset.platform];
                        counter.textContent = nonnegative(count) ? formatter.format(count) : '—';
                    }
                    for (const counter of excluded) {
                        const count = data.excluded?.[counter.dataset.excluded];
                        counter.textContent = nonnegative(count) ? formatter.format(count) : '—';
                    }
                    const peak = Math.max(1, ...data.minutes);
                    data.minutes.forEach((count, index) => {
                        const bar = bars.children[index];
                        bar.style.setProperty('--bar-height', (100 * count / peak) + '%');
                        bar.title = (data.minutes.length - 1 - index) + ' dk önce · ' + formatter.format(count) + ' oturum';
                    });
                    for (const table of pageTables) {
                        renderRows(table, pages[table.dataset.livePages]);
                    }
                    renderBots(data.recent_bots);
                    renderSuspects(data.recent_suspects);
                    status.textContent = '5 saniyede bir yenilenir';
                    status.removeAttribute('data-error');
                } catch {
                    renderBots(null);
                    renderSuspects(null);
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

    $now = time();
    $report['recent_bots'] = hizliulasim_analytics_recent_bots($now);
    wp_send_json_success($report);
});
