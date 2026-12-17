<?php

if (!defined('ABSPATH')) {
    exit;
}

// A separate table keeps the original primary key, old clients and provider counters intact.
const HU_READY_BOUNDS = [0, 1, 2, 3, 4, 5, 7, 10, 15, 30, 60, 1800];
const HU_SCREEN_METRICS = [
    'clicks', 'routes', 'results', 'depth_total', 'active_seconds', 'idle_seconds', 'engaged',
    'schedule_views', 'guide_routes', 'guide_maps', 'short_quiet',
    'stop_ready', 'stop_empty', 'stop_error', 'stop_pending',
    'wait_ready', 'wait_empty', 'wait_error', 'wait_pending',
    'guide_sections', 'guide_section_samples',
];

function hu_screen_metrics(): array {
    return [...HU_SCREEN_METRICS, ...array_map(static fn(int $bound): string => 'ready_to_' . $bound, HU_READY_BOUNDS)];
}

// Histogram counts are non-cumulative. Prior rows have zero bucket counts, even
// when they already have stop_ready totals. Never estimate from those totals.
function hu_ready_distribution(array $row): array {
    $total = 0;
    foreach (HU_READY_BOUNDS as $bound) {
        $total += (int) ($row['ready_to_' . $bound] ?? 0);
    }
    if ($total < 5) {
        return ['—', '—', '—'];
    }
    $result = [number_format_i18n($total)];
    foreach ([50, 75] as $percent) {
        $rank = (int) ceil($total * $percent / 100);
        $low = 0;
        foreach (HU_READY_BOUNDS as $high) {
            $rank -= (int) ($row['ready_to_' . $high] ?? 0);
            if ($rank <= 0) {
                $result[] = ($low === $high ? (string) $high : "{$low}–{$high}") . ' sn';
                break;
            }
            $low = $high + 1;
        }
    }
    return $result;
}

function hu_screen_install(): bool {
    global $wpdb;
    if (get_option('hu_screen_schema') === '2') {
        return true;
    }
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $table = $wpdb->prefix . 'hu_activity_aggregate_screen';
    $charset = $wpdb->get_charset_collate();
    $metrics = implode(",\n        ", array_map(
        static fn(string $field): string => $field . ' bigint unsigned NOT NULL DEFAULT 0', hu_screen_metrics()
    ));
    dbDelta("CREATE TABLE {$table} (
        day_key date NOT NULL,
        page_group varchar(16) NOT NULL,
        device varchar(8) NOT NULL,
        resumed tinyint unsigned NOT NULL,
        samples bigint unsigned NOT NULL DEFAULT 0,
        {$metrics},
        PRIMARY KEY  (day_key,page_group,device,resumed)
    ) {$charset};");
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
        return false;
    }
    // dbDelta can add only some columns if a schema upgrade is interrupted.
    $installed = $wpdb->get_col("SHOW COLUMNS FROM {$table}");
    if (!is_array($installed) || array_diff(hu_screen_metrics(), $installed)) {
        return false;
    }
    update_option('hu_screen_schema', '2', false);
    return true;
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
    if (in_array(get_option('hu_screen_schema'), ['1', '2'], true)) {
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$wpdb->prefix}hu_activity_aggregate_screen WHERE day_key < %s",
            hu_activity_day(time() - 29 * DAY_IN_SECONDS)
        ));
    }
    if (get_option('hu_aggregate_schema') === '1') {
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$wpdb->prefix}hu_activity_aggregate WHERE day_key < %s",
            hu_activity_day(time() - 29 * DAY_IN_SECONDS)
        ));
    }
});

function hu_aggregate_parse(string $raw): ?array {
    if (strlen($raw) > 512) {
        return null;
    }
    $data = json_decode($raw, true, 2);
    // No keys or values may contain colons. Also reject duplicate JSON keys.
    if (!is_array($data) || substr_count($raw, ':') !== count($data)) {
        return null;
    }
    $legacy = count($data) === 7;
    $groups = $legacy ? HU_AGGREGATE_GROUPS : [...HU_AGGREGATE_GROUPS, 'walks', 'directories'];
    $hasSection = array_key_exists('guideSection', $data);
    if ((!$legacy && count($data) !== ($hasSection ? 16 : 15)) || !in_array($data['group'] ?? null, $groups, true)
        || !hu_activity_int($data['clicks'] ?? null, 20)
        || !hu_activity_int($data['routes'] ?? null, 20)
        || !hu_activity_int($data['depth'] ?? null, 100) || $data['depth'] % ($legacy ? 25 : 5)
        || !hu_activity_int($data['active'] ?? null, 1800)
        || !hu_activity_int($data['idle'] ?? null, 1800)
        || ($legacy && ($data['active'] % 5 || $data['idle'] % 5))
        || $data['active'] + $data['idle'] > 1800
        || !hu_activity_int($data['engaged'] ?? null, 1)
        || (!$data['engaged'] && ($data['clicks'] || $data['routes'] || $data['depth']))) {
        return null;
    }
    if ($legacy) {
        return $data;
    }
    $seconds = $data['active'] + $data['idle'];
    if (!in_array($data['device'] ?? null, ['mobile', 'desktop'], true)
        || !hu_activity_int($data['resumed'] ?? null, 1)
        || !hu_activity_int($data['results'] ?? null, $data['routes'])
        || !hu_activity_int($data['schedule'] ?? null, 1)
        || !hu_activity_int($data['guideRoute'] ?? null, 1)
        || !hu_activity_int($data['guideMap'] ?? null, 1)
        || ($hasSection && (!hu_activity_int($data['guideSection'], 1)
            || !in_array($data['group'], ['guides', 'walks'], true) || ($data['guideSection'] && !$data['engaged'])))
        || (($data['guideRoute'] || $data['guideMap']) && (!$data['engaged'] || !in_array($data['group'], ['guides', 'walks'], true)))
        || !hu_activity_int($data['wait'] ?? null, $seconds)
        || !in_array($data['stop'] ?? null, ['none', 'ready', 'empty', 'error', 'pending'], true)
        || ($data['stop'] === 'none' ? $data['wait'] !== 0 : $data['group'] !== 'stops')
        || ($data['stop'] === 'pending' && $data['wait'] !== $seconds)) {
        return null;
    }
    return $data;
}

function hu_screen_record(array $data): bool {
    global $wpdb;
    if (!hu_screen_install()) {
        return false;
    }
    $short = $data['active'] + $data['idle'] < 5 && !$data['engaged'];
    $totals = [
        $data['clicks'], $data['routes'], $data['results'], $data['depth'], $data['active'], $data['idle'], $data['engaged'],
        $data['schedule'], $data['guideRoute'], $data['guideMap'], (int) $short,
    ];
    $waits = [];
    foreach (['ready', 'empty', 'error', 'pending'] as $status) {
        $totals[] = (int) ($status === $data['stop']);
        $waits[] = $status === $data['stop'] ? $data['wait'] : 0;
    }
    $totals = [...$totals, ...$waits, $data['guideSection'] ?? 0, (int) isset($data['guideSection'])];
    $ready = $data['stop'] === 'ready';
    foreach (HU_READY_BOUNDS as $bound) {
        $matches = $ready && $data['wait'] <= $bound;
        $totals[] = (int) $matches;
        if ($matches) {
            $ready = false;
        }
    }
    // All identifiers come from the fixed schema, all values use placeholders.
    $fields = implode(', ', hu_screen_metrics());
    $values = implode(', ', array_fill(0, count(hu_screen_metrics()), '%d'));
    $increments = implode(', ', array_map(static fn(string $name): string => "{$name} = {$name} + %d", hu_screen_metrics()));
    return $wpdb->query($wpdb->prepare(
        "INSERT INTO {$wpdb->prefix}hu_activity_aggregate_screen
         (day_key, page_group, device, resumed, samples, {$fields})
         VALUES (%s, %s, %s, %d, 1, {$values})
         ON DUPLICATE KEY UPDATE samples = samples + 1, {$increments}",
        hu_activity_day(time()), $data['group'], $data['device'], $data['resumed'], ...$totals, ...$totals
    )) !== false;
}

function hu_screen_report(): array|WP_Error {
    global $wpdb;
    if (!hu_screen_install()) {
        return hu_activity_unavailable();
    }
    $now = time();
    $metrics = implode(', ', hu_screen_metrics());
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT day_key AS `day`, page_group AS `group`, device, resumed, samples, {$metrics}
         FROM {$wpdb->prefix}hu_activity_aggregate_screen
         WHERE day_key BETWEEN %s AND %s AND samples >= 5 ORDER BY day_key DESC, resumed ASC, page_group ASC, device DESC",
        hu_activity_day($now - 29 * DAY_IN_SECONDS), hu_activity_day($now)
    ), ARRAY_A);
    if (!is_array($rows) || $wpdb->last_error !== '') {
        return hu_activity_unavailable();
    }
    foreach ($rows as $i => $row) {
        foreach (['samples', 'resumed', ...hu_screen_metrics()] as $metric) {
            $rows[$i][$metric] = (int) $row[$metric];
        }
    }
    return $rows;
}

function hu_aggregate_record(WP_REST_Request $request): WP_REST_Response|WP_Error {
    global $wpdb;
    $data = $request->is_json_content_type() ? hu_aggregate_parse($request->get_body()) : null;
    if (!$data) {
        return new WP_Error('hu_aggregate_invalid', 'Geçersiz etkileşim özeti.', ['status' => 400]);
    }
    if (isset($data['device'])) {
        if (!hu_screen_record($data)) {
            return hu_activity_unavailable();
        }
        $response = new WP_REST_Response(null, 204);
        $response->header('Cache-Control', 'no-store');
        return $response;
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
