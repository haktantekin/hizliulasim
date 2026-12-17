<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION = 'hizliulasim_analytics_bot_schema_version';
const HIZLIULASIM_ANALYTICS_BOTS = [
    'googlebot' => 'Googlebot',
    'google' => 'Diğer Google botları',
    'bing' => 'Bing',
    'yandex' => 'Yandex',
    'openai' => 'OpenAI',
    'other_search' => 'Diğer arama motorları',
    'ai' => 'Diğer yapay zekâ botları',
    'preview' => 'Bağlantı önizlemeleri',
    'seo' => 'SEO botları',
    'other' => 'Diğer botlar',
];

function hizliulasim_analytics_bot_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_bots';
}

function hizliulasim_analytics_record_bot(WP_REST_Request $request): WP_REST_Response|WP_Error {
    $bot = $request->get_header('x-hizliulasim-analytics-bot');
    $path = hizliulasim_analytics_request_path($request);
    if ($request->get_body() !== '' || !is_string($bot) || !isset(HIZLIULASIM_ANALYTICS_BOTS[$bot]) || $path === null) {
        return new WP_Error('analytics_bad_request', 'Geçersiz bot bildirimi.', ['status' => 400]);
    }

    if (!hizliulasim_analytics_track_bot($bot, $path)) {
        return new WP_Error('analytics_bot_unavailable', 'Bot sayacı kullanılamıyor.', ['status' => 503]);
    }

    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

function hizliulasim_analytics_track_bot(string $bot, string $path): bool {
    global $wpdb;

    // A bot contributes only to its own daily request bucket, never to a visitor session.
    $now = new DateTimeImmutable('now', new DateTimeZone('Europe/Istanbul'));
    $table = hizliulasim_analytics_bot_table();
    if (!hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION,
        $table,
        "\n            view_date date NOT NULL,
            bot varchar(16) CHARACTER SET ascii NOT NULL,
            page_path varchar(240) CHARACTER SET ascii NOT NULL,
            request_count bigint unsigned NOT NULL,
            last_seen bigint unsigned NOT NULL,
            PRIMARY KEY  (view_date,bot,page_path),
            KEY last_seen (last_seen)\n        "
    )) {
        return false;
    }

    $was_suppressed = $wpdb->suppress_errors();
    try {
        return $wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (view_date, bot, page_path, request_count, last_seen) VALUES (%s, %s, %s, 1, %d)
            ON DUPLICATE KEY UPDATE request_count = request_count + 1, last_seen = GREATEST(last_seen, VALUES(last_seen))",
            $now->format('Y-m-d'), $bot, $path, $now->getTimestamp()
        )) !== false;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

/** @return array{bots: list<array{label: string, requests: int}>, pages: list<array{path: string, requests: int}>}|null */
function hizliulasim_analytics_bot_report(string $day): ?array {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION) !== '1') {
        return ['bots' => [], 'pages' => []];
    }
    $table = hizliulasim_analytics_bot_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $bots = $wpdb->get_results($wpdb->prepare(
            "SELECT bot, SUM(request_count) AS requests FROM {$table}
            WHERE view_date = %s GROUP BY bot ORDER BY requests DESC, bot ASC",
            $day
        ));
        if (!is_array($bots) || $wpdb->last_error !== '') {
            return null;
        }
        $pages = $wpdb->get_results($wpdb->prepare(
            "SELECT page_path, SUM(request_count) AS requests FROM {$table}
            WHERE view_date = %s GROUP BY page_path ORDER BY requests DESC, page_path ASC LIMIT 10",
            $day
        ));
        if (!is_array($pages) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    return [
        'bots' => array_map(static fn ($row) => [
            'label' => HIZLIULASIM_ANALYTICS_BOTS[$row->bot] ?? HIZLIULASIM_ANALYTICS_BOTS['other'],
            'requests' => (int) $row->requests,
        ], $bots),
        'pages' => array_map(static fn ($row) => [
            'path' => $row->page_path,
            'requests' => (int) $row->requests,
        ], $pages),
    ];
}

/** @return list<array{label: string, path: string, time: string}>|null */
function hizliulasim_analytics_recent_bots(int $now): ?array {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION) !== '1') {
        return [];
    }
    $table = hizliulasim_analytics_bot_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        // The same pair can occur in two daily buckets across Istanbul midnight.
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT bot, page_path, MAX(last_seen) AS last_seen FROM {$table}
            WHERE last_seen > %d AND last_seen <= %d GROUP BY bot, page_path
            ORDER BY last_seen DESC, bot ASC, page_path ASC LIMIT 10",
            $now - HIZLIULASIM_ANALYTICS_REALTIME_MINUTES * 60, $now
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    $timezone = new DateTimeZone('Europe/Istanbul');
    return array_map(static fn ($row) => [
        'label' => HIZLIULASIM_ANALYTICS_BOTS[$row->bot] ?? HIZLIULASIM_ANALYTICS_BOTS['other'],
        'path' => $row->page_path,
        'time' => (new DateTimeImmutable('@' . $row->last_seen))->setTimezone($timezone)->format('H:i:s'),
    ], $rows);
}
