<?php
/**
 * Plugin Name: Hızlı Ulaşım – Canlı Hareketler
 * Description: Hızlı Ulaşım Analytics ile birlikte çalışır. İzinli sekmelerin hareketlerini, tercih sayılarını ve ayrı bir raporda anonim günlük etkileşimleri gösterir.
 * Version: 1.3.1
 * Requires PHP: 8.1
 */

if (!defined('ABSPATH')) {
    exit;
}

const HU_ACTIVITY_WINDOW = 1800;
const HU_ACTIVITY_MAX_EVENTS = 64;
const HU_ACTIVITY_REVOKED = 1000000000;
const HU_ACTIVITY_KINDS = [
    'view', 'link', 'external', 'scroll', 'idle', 'resume', 'route_search', 'route_result',
    'map_open', 'stop', 'line', 'schedule', 'favorite', 'guide_read', 'hidden',
];

function hu_activity_install(): bool {
    global $wpdb;
    if (get_option('hu_activity_schema') === '1') {
        return true;
    }
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();
    $sessions = $wpdb->prefix . 'hu_activity_sessions';
    $choices = $wpdb->prefix . 'hu_activity_choices';
    dbDelta("CREATE TABLE {$sessions} (
        tab_hash char(64) CHARACTER SET ascii NOT NULL,
        batch_seq int unsigned NOT NULL,
        seen_at bigint unsigned NOT NULL,
        payload mediumtext NOT NULL,
        PRIMARY KEY  (tab_hash),
        KEY seen_at (seen_at)
    ) {$charset};");
    dbDelta("CREATE TABLE {$choices} (
        day_key date NOT NULL,
        accepted bigint unsigned NOT NULL DEFAULT 0,
        rejected bigint unsigned NOT NULL DEFAULT 0,
        map_accepted bigint unsigned NOT NULL DEFAULT 0,
        map_rejected bigint unsigned NOT NULL DEFAULT 0,
        PRIMARY KEY  (day_key)
    ) {$charset};");
    foreach ([$sessions, $choices] as $table) {
        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
            return false;
        }
    }
    update_option('hu_activity_schema', '1', false);
    return true;
}

function hu_activity_day(int $now): string {
    return (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone('Europe/Istanbul'))->format('Y-m-d');
}

function hu_activity_cleanup(): void {
    global $wpdb;
    if (get_option('hu_activity_schema') !== '1') {
        return;
    }
    $now = time();
    $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->prefix}hu_activity_sessions WHERE seen_at < %d", $now - HU_ACTIVITY_WINDOW));
    $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->prefix}hu_activity_choices WHERE day_key < %s", hu_activity_day($now - 29 * DAY_IN_SECONDS)));
}

add_filter('cron_schedules', static function (array $schedules): array {
    $schedules['hu_activity_cleanup_interval'] = ['interval' => 300, 'display' => 'Canlı hareketleri temizle'];
    return $schedules;
});
add_action('hu_activity_cleanup', 'hu_activity_cleanup');
add_action('init', static function () {
    if (!wp_next_scheduled('hu_activity_cleanup')) {
        wp_schedule_event(time() + 300, 'hu_activity_cleanup_interval', 'hu_activity_cleanup');
    }
});
register_deactivation_hook(__FILE__, static function () {
    wp_clear_scheduled_hook('hu_activity_cleanup');
});

function hu_activity_unavailable(): WP_Error {
    return new WP_Error('hu_activity_unavailable', 'Canlı hareketler şu anda kullanılamıyor.', ['status' => 503]);
}

function hu_activity_authorize(WP_REST_Request $request) {
    if (!function_exists('hizliulasim_analytics_authorize') || !function_exists('hizliulasim_analytics_request_path')) {
        return hu_activity_unavailable();
    }
    return hizliulasim_analytics_authorize($request);
}

function hu_activity_public_path($path): bool {
    if (!is_string($path) || $path === '' || strlen($path) > 240) {
        return false;
    }
    // The primary counter owns the public route allowlist, including exclusions for private links.
    $probe = new WP_REST_Request();
    $probe->set_header('x-hizliulasim-analytics-path', $path);
    return hizliulasim_analytics_request_path($probe) === $path;
}

function hu_activity_int($value, int $max): bool {
    return is_int($value) && $value >= 0 && $value <= $max;
}

/** Reject arbitrary fields, URLs, labels, coordinates and form values before any database write. */
function hu_activity_parse(string $raw): ?array {
    if (strlen($raw) > 8192) {
        return null;
    }
    $body = json_decode($raw, false, 5);
    if (!is_object($body)) {
        return null;
    }
    $data = (array) $body;
    $type = $data['type'] ?? null;
    if ($type === 'choice') {
        $allowed = ['accepted', 'rejected'];
        return count($data) === 3 && in_array($data['choice'] ?? null, $allowed, true)
            && in_array($data['map'] ?? null, $allowed, true) ? $data : null;
    }
    if (!is_string($data['tab'] ?? null)
        || !preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D', $data['tab'])) {
        return null;
    }
    $data['tab'] = hash('sha256', 'hu-activity:' . $data['tab']);
    if ($type === 'forget') {
        return count($data) === 2 ? $data : null;
    }
    if ($type !== 'activity' || count($data) !== 10
        || !hu_activity_int($data['seq'] ?? null, HU_ACTIVITY_REVOKED - 1) || !$data['seq']
        || !hu_activity_public_path($data['path'] ?? null)
        || !in_array($data['source'] ?? null, ['google', 'openai', 'bing', 'other', 'unattributed'], true)
        || !hu_activity_int($data['active'] ?? null, 86400) || !hu_activity_int($data['idle'] ?? null, 86400)
        || !hu_activity_int($data['idleFor'] ?? null, 86400) || !hu_activity_int($data['scroll'] ?? null, 100)
        || !is_array($data['events'] ?? null) || count($data['events']) > 12) {
        return null;
    }
    foreach ($data['events'] as $i => $event) {
        if (!is_object($event) || !in_array($event->kind ?? null, HU_ACTIVITY_KINDS, true)
            || !hu_activity_int($event->ago ?? null, 60)) {
            return null;
        }
        $fields = (array) $event;
        if (count($fields) !== 2 && !(count($fields) === 3 && $event->kind === 'link'
            && hu_activity_public_path($fields['target'] ?? null))) {
            return null;
        }
        $data['events'][$i] = $fields;
    }
    return $data;
}

function hu_activity_recent(array $events, int $now): array {
    return array_values(array_filter($events, static fn ($entry) => $entry['at'] >= $now - HU_ACTIVITY_WINDOW));
}

function hu_activity_payload(array $data, array $previous, int $now): string {
    $events = hu_activity_recent($previous, $now);
    foreach ($data['events'] as $event) {
        $events[] = ['kind' => $event['kind'], 'at' => $now - $event['ago'], 'path' => $data['path']]
            + (isset($event['target']) ? ['target' => $event['target']] : []);
    }
    if ($data['events']) {
        usort($events, static fn ($a, $b) => $a['at'] <=> $b['at']);
    }
    unset($data['type'], $data['tab'], $data['seq']);
    $data['events'] = array_slice($events, -HU_ACTIVITY_MAX_EVENTS);
    return json_encode($data, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
}

function hu_activity_save(array $data, int $now): bool {
    global $wpdb;
    $table = $wpdb->prefix . 'hu_activity_sessions';
    if ($data['type'] === 'choice') {
        $accepted = (int) ($data['choice'] === 'accepted');
        $map = (int) ($data['map'] === 'accepted');
        return $wpdb->query($wpdb->prepare(
            "INSERT INTO {$wpdb->prefix}hu_activity_choices (day_key, accepted, rejected, map_accepted, map_rejected)
             VALUES (%s, %d, %d, %d, %d)
             ON DUPLICATE KEY UPDATE accepted = accepted + %d, rejected = rejected + %d,
               map_accepted = map_accepted + %d, map_rejected = map_rejected + %d",
            hu_activity_day($now), $accepted, 1 - $accepted, $map, 1 - $map, $accepted, 1 - $accepted, $map, 1 - $map
        )) !== false;
    }
    $hash = $data['tab'];
    if ($data['type'] === 'forget') {
        // An empty row with an unreachable sequence blocks packets already in flight.
        return $wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (tab_hash, batch_seq, seen_at, payload) VALUES (%s, %d, %d, '')
             ON DUPLICATE KEY UPDATE batch_seq = %d, seen_at = %d, payload = ''",
            $hash, HU_ACTIVITY_REVOKED, $now, HU_ACTIVITY_REVOKED, $now
        )) !== false;
    }

    // Compare-and-swap avoids holding a transaction open and keeps retries idempotent.
    for ($attempt = 0; $attempt < 3; $attempt++) {
        $row = $wpdb->get_row($wpdb->prepare(
            "SELECT batch_seq, payload FROM {$table} WHERE tab_hash = %s", $hash
        ), ARRAY_A);
        if ($wpdb->last_error !== '') {
            return false;
        }
        if ($row && (int) $row['batch_seq'] >= $data['seq']) {
            return true;
        }
        $previous = $row ? json_decode($row['payload'], true) : [];
        $payload = hu_activity_payload($data, $previous['events'] ?? [], $now);
        if (!$row) {
            $changed = $wpdb->query($wpdb->prepare(
                "INSERT IGNORE INTO {$table} (tab_hash, batch_seq, seen_at, payload) VALUES (%s, %d, %d, %s)",
                $hash, $data['seq'], $now, $payload
            ));
        } else {
            $changed = $wpdb->query($wpdb->prepare(
                "UPDATE {$table} SET batch_seq = %d, seen_at = GREATEST(seen_at, %d), payload = %s
                 WHERE tab_hash = %s AND batch_seq = %d",
                $data['seq'], $now, $payload, $hash, (int) $row['batch_seq']
            ));
        }
        if ($changed !== 0) {
            return $changed !== false;
        }
    }
    return false;
}

function hu_activity_record(WP_REST_Request $request) {
    $data = $request->is_json_content_type() ? hu_activity_parse($request->get_body()) : null;
    if (!$data) {
        return new WP_Error('hu_activity_invalid', 'Geçersiz hareket bildirimi.', ['status' => 400]);
    }
    if (!hu_activity_install() || !hu_activity_save($data, time())) {
        return hu_activity_unavailable();
    }
    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/analytics/activity', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hu_activity_record',
        'permission_callback' => 'hu_activity_authorize',
    ]);
});

function hu_activity_snapshot(): array|WP_Error {
    global $wpdb;
    if (!hu_activity_install()) {
        return hu_activity_unavailable();
    }
    $now = time();
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT LEFT(tab_hash, 10) AS short_id, seen_at, payload FROM {$wpdb->prefix}hu_activity_sessions
         WHERE seen_at >= %d AND batch_seq < %d ORDER BY seen_at DESC LIMIT 80",
        $now - HU_ACTIVITY_WINDOW, HU_ACTIVITY_REVOKED
    ), ARRAY_A);
    if (!is_array($rows) || $wpdb->last_error !== '') {
        return hu_activity_unavailable();
    }
    $choices = $wpdb->get_row($wpdb->prepare(
        "SELECT accepted, rejected, map_accepted, map_rejected FROM {$wpdb->prefix}hu_activity_choices WHERE day_key = %s",
        hu_activity_day($now)
    ), ARRAY_A);
    if ($wpdb->last_error !== '') {
        return hu_activity_unavailable();
    }
    $sessions = [];
    foreach ($rows as $row) {
        $item = json_decode($row['payload'], true);
        if (!is_array($item) || !is_array($item['events'] ?? null)) {
            continue;
        }
        $item['events'] = hu_activity_recent($item['events'], $now);
        $sessions[] = ['id' => $row['short_id'], 'seen' => (int) $row['seen_at']] + $item;
    }
    return [
        'now' => $now,
        'sessions' => $sessions,
        'choices' => [
            'accepted' => (int) ($choices['accepted'] ?? 0),
            'rejected' => (int) ($choices['rejected'] ?? 0),
            'mapAccepted' => (int) ($choices['map_accepted'] ?? 0),
            'mapRejected' => (int) ($choices['map_rejected'] ?? 0),
        ],
    ];
}

require_once __DIR__ . '/aggregate.php';

if (is_file(__DIR__ . '/admin.php')) {
    require_once __DIR__ . '/admin.php';
}
