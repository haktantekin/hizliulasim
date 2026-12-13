<?php

if (!defined('ABSPATH')) {
    exit;
}

const HU_AGGREGATE_GROUPS = ['home', 'directions', 'stops', 'lines', 'schedules', 'guides', 'maps', 'other'];

function hu_aggregate_install(): bool {
    global $wpdb;
    if (get_option('hu_aggregate_schema') === '1') {
        return true;
    }
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $table = $wpdb->prefix . 'hu_activity_aggregate';
    $charset = $wpdb->get_charset_collate();
    dbDelta("CREATE TABLE {$table} (
        day_key date NOT NULL,
        page_group varchar(16) NOT NULL,
        samples bigint unsigned NOT NULL DEFAULT 0,
        clicks bigint unsigned NOT NULL DEFAULT 0,
        routes bigint unsigned NOT NULL DEFAULT 0,
        depth_total bigint unsigned NOT NULL DEFAULT 0,
        active_seconds bigint unsigned NOT NULL DEFAULT 0,
        idle_seconds bigint unsigned NOT NULL DEFAULT 0,
        engaged bigint unsigned NOT NULL DEFAULT 0,
        PRIMARY KEY  (day_key,page_group)
    ) {$charset};");
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
        return false;
    }
    update_option('hu_aggregate_schema', '1', false);
    return true;
}

add_action('hu_activity_cleanup', static function () {
    global $wpdb;
    if (get_option('hu_aggregate_schema') === '1') {
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$wpdb->prefix}hu_activity_aggregate WHERE day_key < %s",
            hu_activity_day(time() - 29 * DAY_IN_SECONDS)
        ));
    }
});

function hu_aggregate_parse(string $raw): ?array {
    // Each allowed key has one colon. No valid value contains one. Reject duplicates before json_decode collapses them.
    if (strlen($raw) > 512 || substr_count($raw, ':') !== 7) {
        return null;
    }
    $data = json_decode($raw, true, 2);
    if (!is_array($data) || count($data) !== 7
        || !in_array($data['group'] ?? null, HU_AGGREGATE_GROUPS, true)
        || !hu_activity_int($data['clicks'] ?? null, 20)
        || !hu_activity_int($data['routes'] ?? null, 20)
        || !in_array($data['depth'] ?? null, [0, 25, 50, 75, 100], true)
        || !hu_activity_int($data['active'] ?? null, 1800)
        || !hu_activity_int($data['idle'] ?? null, 1800)
        || $data['active'] % 5 || $data['idle'] % 5 || $data['active'] + $data['idle'] > 1800
        || !hu_activity_int($data['engaged'] ?? null, 1)
        || (!$data['engaged'] && ($data['clicks'] || $data['routes'] || $data['depth']))) {
        return null;
    }
    return $data;
}

function hu_aggregate_record(WP_REST_Request $request): WP_REST_Response|WP_Error {
    global $wpdb;
    $data = $request->is_json_content_type() ? hu_aggregate_parse($request->get_body()) : null;
    if (!$data) {
        return new WP_Error('hu_aggregate_invalid', 'Geçersiz etkileşim özeti.', ['status' => 400]);
    }
    if (!hu_aggregate_install()) {
        return hu_activity_unavailable();
    }

    // The only storage key is a calendar day and a broad page group. Never persist individual reports.
    $totals = [$data['clicks'], $data['routes'], $data['depth'], $data['active'], $data['idle'], $data['engaged']];
    $result = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$wpdb->prefix}hu_activity_aggregate
         (day_key, page_group, samples, clicks, routes, depth_total, active_seconds, idle_seconds, engaged)
         VALUES (%s, %s, 1, %d, %d, %d, %d, %d, %d)
         ON DUPLICATE KEY UPDATE samples = samples + 1, clicks = clicks + %d, routes = routes + %d,
           depth_total = depth_total + %d, active_seconds = active_seconds + %d,
           idle_seconds = idle_seconds + %d, engaged = engaged + %d",
        hu_activity_day(time()), $data['group'], ...$totals, ...$totals
    ));
    if ($result === false) {
        return hu_activity_unavailable();
    }
    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

function hu_aggregate_guide_map_click(WP_REST_Request $request): WP_REST_Response|WP_Error {
    global $wpdb;
    $raw = $request->get_body();
    $body = $request->is_json_content_type() && strlen($raw) <= 32 && substr_count($raw, ':') === 1
        ? json_decode($raw, true) : null;
    $provider = is_array($body) ? ($body['provider'] ?? null) : null;
    if (!in_array($provider, ['google', 'yandex'], true)) {
        return new WP_Error('hu_guide_map_invalid', 'Geçersiz harita sağlayıcısı.', ['status' => 400]);
    }
    if (!hu_aggregate_install()) {
        return hu_activity_unavailable();
    }

    // Provider counters use their own keys, leaving the page sample count at zero.
    // The same cleanup hook applies without adding a table or retaining events.
    $result = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$wpdb->prefix}hu_activity_aggregate (day_key, page_group, clicks)
         VALUES (%s, %s, 1) ON DUPLICATE KEY UPDATE clicks = clicks + 1",
        hu_activity_day(time()), 'guide_' . $provider
    ));
    if ($result === false) {
        return hu_activity_unavailable();
    }
    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/analytics/aggregate', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hu_aggregate_record',
        'permission_callback' => 'hu_activity_authorize',
    ]);
    register_rest_route('hizliulasim/v1', '/analytics/guide-map-click', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hu_aggregate_guide_map_click',
        'permission_callback' => 'hu_activity_authorize',
    ]);
});

function hu_aggregate_guide_map_report(): array|WP_Error {
    global $wpdb;
    if (!hu_aggregate_install()) {
        return hu_activity_unavailable();
    }
    $now = time();
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT day_key AS `day`,
                SUM(CASE WHEN page_group = 'guide_google' THEN clicks ELSE 0 END) AS google,
                SUM(CASE WHEN page_group = 'guide_yandex' THEN clicks ELSE 0 END) AS yandex
         FROM {$wpdb->prefix}hu_activity_aggregate
         WHERE day_key BETWEEN %s AND %s AND page_group IN ('guide_google', 'guide_yandex')
         GROUP BY day_key ORDER BY day_key DESC",
        hu_activity_day($now - 29 * DAY_IN_SECONDS), hu_activity_day($now)
    ), ARRAY_A);
    return !is_array($rows) || $wpdb->last_error !== '' ? hu_activity_unavailable() : $rows;
}

/** Up to 30 Istanbul calendar days. All metrics, including depth, are sums of completed page samples. */
function hu_aggregate_report(): array|WP_Error {
    global $wpdb;
    if (!hu_aggregate_install()) {
        return hu_activity_unavailable();
    }
    $now = time();
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT day_key AS `day`, page_group AS `group`, samples, clicks, routes, depth_total AS depth,
                active_seconds AS active, idle_seconds AS idle, engaged
         FROM {$wpdb->prefix}hu_activity_aggregate
         WHERE day_key BETWEEN %s AND %s AND samples >= 5 ORDER BY day_key DESC, page_group ASC",
        hu_activity_day($now - 29 * DAY_IN_SECONDS), hu_activity_day($now)
    ), ARRAY_A);
    if (!is_array($rows) || $wpdb->last_error !== '') {
        return hu_activity_unavailable();
    }
    foreach ($rows as $i => $row) {
        foreach (['samples', 'clicks', 'routes', 'depth', 'active', 'idle', 'engaged'] as $metric) {
            $rows[$i][$metric] = (int) $row[$metric];
        }
    }
    return $rows;
}
