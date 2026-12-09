<?php
/**
 * Plugin Name: Hızlı Ulaşım Canlı Yolculuk Paylaşımı
 * Description: Süreli yolculuk paylaşımlarının son durumunu saklar.
 * Version: 1.0.0
 */

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_LIVE_JOURNEY_SCHEMA_OPTION = 'hizliulasim_live_journey_schema_version';
const HIZLIULASIM_LIVE_JOURNEY_SCHEMA_VERSION = '1';
const HIZLIULASIM_LIVE_JOURNEY_CLEANUP_HOOK = 'hizliulasim_live_journey_cleanup';
const HIZLIULASIM_LIVE_JOURNEY_BODY_LIMIT = 96 * 1024;
const HIZLIULASIM_LIVE_JOURNEY_SIGNATURE_WINDOW = 60_000;
const HIZLIULASIM_LIVE_JOURNEY_IDLE_LIMIT = 120_000;
const HIZLIULASIM_LIVE_JOURNEY_HARD_LIMIT = 4 * 60 * 60 * 1000;
const HIZLIULASIM_LIVE_JOURNEY_UPDATE_INTERVAL = 3_000;

function hizliulasim_live_journey_secret(): string {
    $dedicated = trim((string) (defined('HIZLIULASIM_LIVE_JOURNEY_SECRET')
        ? HIZLIULASIM_LIVE_JOURNEY_SECRET
        : getenv('LIVE_JOURNEY_SECRET')));
    if ($dedicated !== '') {
        return $dedicated;
    }

    $revalidation = trim((string) (defined('HIZLIULASIM_REVALIDATE_SECRET')
        ? HIZLIULASIM_REVALIDATE_SECRET
        : get_option('hizliulasim_revalidate_secret', '')));

    return $revalidation === '' ? '' : hash_hmac('sha256', 'hizliulasim/transit/live-journey/v1', $revalidation);
}

function hizliulasim_live_journey_now(): int {
    return (int) floor(microtime(true) * 1000);
}

function hizliulasim_live_journey_table(): string {
    global $wpdb;

    return $wpdb->prefix . 'hizliulasim_live_journeys';
}

function hizliulasim_live_journey_install(): bool {
    global $wpdb;

    if (get_option(HIZLIULASIM_LIVE_JOURNEY_SCHEMA_OPTION) === HIZLIULASIM_LIVE_JOURNEY_SCHEMA_VERSION) {
        return true;
    }

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $table = hizliulasim_live_journey_table();
    $charset = $wpdb->get_charset_collate();
    dbDelta("CREATE TABLE {$table} (
        share_key char(64) NOT NULL,
        writer_key char(64) DEFAULT NULL,
        snapshot_json mediumtext,
        request_at bigint unsigned NOT NULL,
        updated_at bigint unsigned NOT NULL,
        expires_at bigint unsigned NOT NULL,
        hard_expires_at bigint unsigned NOT NULL,
        PRIMARY KEY  (share_key),
        KEY expires_at (expires_at)
    ) {$charset};");

    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
        return false;
    }

    update_option(HIZLIULASIM_LIVE_JOURNEY_SCHEMA_OPTION, HIZLIULASIM_LIVE_JOURNEY_SCHEMA_VERSION, false);
    return true;
}

function hizliulasim_live_journey_is_hash($value): bool {
    return is_string($value) && preg_match('/\A[0-9a-f]{64}\z/i', $value) === 1;
}

function hizliulasim_live_journey_error(string $code): WP_Error {
    [$message, $status] = match ($code) {
        'invalid' => ['Yolculuk paylaşımı isteği geçersiz.', 400],
        'forbidden' => ['Bu işlem için yetki gerekli.', 403],
        'missing' => ['Yolculuk paylaşımı bulunamadı veya süresi doldu.', 404],
        default => ['Canlı yolculuk paylaşımı şu anda kullanılamıyor.', 503],
    };

    return new WP_Error('live_journey_' . $code, $message, ['status' => $status]);
}

function hizliulasim_live_journey_authorize(WP_REST_Request $request): bool|WP_Error {
    $body = $request->get_body();
    if (strlen($body) > HIZLIULASIM_LIVE_JOURNEY_BODY_LIMIT) {
        return hizliulasim_live_journey_error('invalid');
    }

    $secret = hizliulasim_live_journey_secret();
    if ($secret === '') {
        return hizliulasim_live_journey_error('unavailable');
    }

    $signature = $request->get_header('x-hizliulasim-journey-signature');
    if (!hizliulasim_live_journey_is_hash($signature)
        || !hash_equals(hash_hmac('sha256', $body, $secret), strtolower($signature))) {
        return hizliulasim_live_journey_error('forbidden');
    }

    return true;
}

function hizliulasim_live_journey_get(string $key, int $now, ?string $writer = null): stdClass|WP_Error {
    global $wpdb;

    $table = hizliulasim_live_journey_table();
    $query = "SELECT snapshot_json, request_at, updated_at, expires_at FROM {$table}
        WHERE share_key = %s AND expires_at > %d AND writer_key IS NOT NULL";
    $values = [$key, $now];
    if ($writer !== null) {
        $query .= ' AND writer_key = %s';
        $values[] = $writer;
    }
    $row = $wpdb->get_row($wpdb->prepare($query, ...$values));

    if ($wpdb->last_error !== '') {
        return hizliulasim_live_journey_error('unavailable');
    }

    return $row ?? hizliulasim_live_journey_error('missing');
}

function hizliulasim_live_journey_view(stdClass|WP_Error $row, int $status = 200): WP_REST_Response|WP_Error {
    if (is_wp_error($row)) {
        return $row;
    }

    $snapshot = json_decode((string) $row->snapshot_json);
    if (!$snapshot instanceof stdClass) {
        return hizliulasim_live_journey_error('unavailable');
    }

    return new WP_REST_Response([
        'snapshot' => $snapshot,
        'updatedAt' => (int) $row->updated_at,
        'expiresAt' => (int) $row->expires_at,
    ], $status);
}

function hizliulasim_live_journey_create(string $key, string $writer, string $snapshot, int $issued_at, int $now): WP_REST_Response|WP_Error {
    global $wpdb;

    $table = hizliulasim_live_journey_table();
    $result = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$table} (share_key, writer_key, snapshot_json, request_at, updated_at, expires_at, hard_expires_at)
        VALUES (%s, %s, %s, %d, %d, %d, %d)
        ON DUPLICATE KEY UPDATE share_key = share_key",
        $key,
        $writer,
        $snapshot,
        $issued_at,
        $now,
        $now + HIZLIULASIM_LIVE_JOURNEY_IDLE_LIMIT,
        $now + HIZLIULASIM_LIVE_JOURNEY_HARD_LIMIT
    ));
    if ($result === false) {
        return hizliulasim_live_journey_error('unavailable');
    }

    return hizliulasim_live_journey_view(hizliulasim_live_journey_get($key, $now, $writer), 201);
}

function hizliulasim_live_journey_update(string $key, string $writer, string $snapshot, int $issued_at, int $now): WP_REST_Response|WP_Error {
    global $wpdb;

    $table = hizliulasim_live_journey_table();
    $result = $wpdb->query($wpdb->prepare(
        "UPDATE {$table} SET snapshot_json = %s, request_at = %d, updated_at = %d,
            expires_at = LEAST(hard_expires_at, %d)
        WHERE share_key = %s AND writer_key = %s AND expires_at > %d
            AND request_at < %d AND updated_at <= %d",
        $snapshot,
        $issued_at,
        $now,
        $now + HIZLIULASIM_LIVE_JOURNEY_IDLE_LIMIT,
        $key,
        $writer,
        $now,
        $issued_at,
        $now - HIZLIULASIM_LIVE_JOURNEY_UPDATE_INTERVAL
    ));
    if ($result === false) {
        return hizliulasim_live_journey_error('unavailable');
    }

    $row = hizliulasim_live_journey_get($key, $now, $writer);
    if ($result > 0 || is_wp_error($row) || ((int) $row->request_at === $issued_at && $row->snapshot_json === $snapshot)) {
        return hizliulasim_live_journey_view($row);
    }

    $response = new WP_REST_Response([
        'code' => 'live_journey_update_limited',
        'message' => 'Yolculuk paylaşımını güncellemek için biraz bekleyin.',
    ], 429);
    $response->header('Retry-After', '3');
    return $response;
}

function hizliulasim_live_journey_end(string $key, string $writer, int $now): WP_REST_Response|WP_Error {
    global $wpdb;

    $table = hizliulasim_live_journey_table();
    // Keep the reader hash through the signature window to reject a repeated create.
    $result = $wpdb->query($wpdb->prepare(
        "UPDATE {$table} SET writer_key = NULL, snapshot_json = NULL, expires_at = %d
        WHERE share_key = %s AND writer_key = %s AND expires_at > %d",
        $now,
        $key,
        $writer,
        $now
    ));

    return match ($result) {
        false => hizliulasim_live_journey_error('unavailable'),
        0 => hizliulasim_live_journey_error('missing'),
        default => new WP_REST_Response(null, 204),
    };
}

function hizliulasim_live_journey_dispatch(WP_REST_Request $request): WP_REST_Response|WP_Error {
    global $wpdb;

    $payload = json_decode($request->get_body(), false, 64);
    $now = hizliulasim_live_journey_now();
    if (!$payload instanceof stdClass
        || !in_array($payload->operation ?? null, ['create', 'read', 'update', 'end'], true)
        || !hizliulasim_live_journey_is_hash($payload->key ?? null)
        || !is_int($payload->issuedAt ?? null)
        || $payload->issuedAt < $now - HIZLIULASIM_LIVE_JOURNEY_SIGNATURE_WINDOW
        || $payload->issuedAt > $now + HIZLIULASIM_LIVE_JOURNEY_SIGNATURE_WINDOW) {
        return hizliulasim_live_journey_error('invalid');
    }

    $operation = $payload->operation;
    $key = strtolower($payload->key);
    $writer = '';
    $snapshot = '';
    if ($operation !== 'read') {
        if (!hizliulasim_live_journey_is_hash($payload->writer ?? null)) {
            return hizliulasim_live_journey_error('invalid');
        }
        $writer = strtolower($payload->writer);
    }
    if ($operation === 'create' || $operation === 'update') {
        if (!(($payload->snapshot ?? null) instanceof stdClass)) {
            return hizliulasim_live_journey_error('invalid');
        }
        $snapshot = wp_json_encode($payload->snapshot, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (!is_string($snapshot)) {
            return hizliulasim_live_journey_error('invalid');
        }
    }

    // A database failure must not log the snapshot or the share hashes.
    $was_suppressed = $wpdb->suppress_errors();
    try {
        if (!hizliulasim_live_journey_install()) {
            return hizliulasim_live_journey_error('unavailable');
        }
        $now = hizliulasim_live_journey_now();

        return match ($operation) {
            'create' => hizliulasim_live_journey_create($key, $writer, $snapshot, $payload->issuedAt, $now),
            'read' => hizliulasim_live_journey_view(hizliulasim_live_journey_get($key, $now)),
            'update' => hizliulasim_live_journey_update($key, $writer, $snapshot, $payload->issuedAt, $now),
            'end' => hizliulasim_live_journey_end($key, $writer, $now),
        };
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

function hizliulasim_live_journey_cleanup(): void {
    global $wpdb;

    if (get_option(HIZLIULASIM_LIVE_JOURNEY_SCHEMA_OPTION) !== HIZLIULASIM_LIVE_JOURNEY_SCHEMA_VERSION) {
        return;
    }

    $table = hizliulasim_live_journey_table();
    $replay_cutoff = hizliulasim_live_journey_now() - 2 * HIZLIULASIM_LIVE_JOURNEY_SIGNATURE_WINDOW;
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE expires_at < %d", $replay_cutoff));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

add_action('rest_api_init', static function (): void {
    register_rest_route('hizliulasim/v1', '/live-journey', [
        'methods' => WP_REST_Server::CREATABLE,
        'permission_callback' => 'hizliulasim_live_journey_authorize',
        'callback' => 'hizliulasim_live_journey_dispatch',
    ]);
});

add_filter('rest_post_dispatch', static function ($response, $server, WP_REST_Request $request) {
    if ($request->get_route() === '/hizliulasim/v1/live-journey') {
        $response->header('Cache-Control', 'private, no-store');
    }
    return $response;
}, 10, 3);

add_action('init', static function (): void {
    if (!wp_next_scheduled(HIZLIULASIM_LIVE_JOURNEY_CLEANUP_HOOK)) {
        wp_schedule_event(intdiv(time(), 60) * 60 + 60, 'hourly', HIZLIULASIM_LIVE_JOURNEY_CLEANUP_HOOK);
    }
});
add_action(HIZLIULASIM_LIVE_JOURNEY_CLEANUP_HOOK, 'hizliulasim_live_journey_cleanup');
