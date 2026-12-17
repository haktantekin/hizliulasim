<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION = 'hizliulasim_analytics_traffic_check_schema_version';
const HIZLIULASIM_ANALYTICS_CHECK_VERDICTS = ['suspicious', 'verified', 'clear', 'unavailable'];

function hizliulasim_analytics_traffic_check_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_traffic_checks';
}

function hizliulasim_analytics_record_traffic_check(WP_REST_Request $request): WP_REST_Response|WP_Error {
    $token = hizliulasim_analytics_request_tab($request);
    $verdict = $request->get_header('x-hizliulasim-analytics-verdict');
    if ($request->get_body() !== '' || $token === null || !in_array($verdict, HIZLIULASIM_ANALYTICS_CHECK_VERDICTS, true)) {
        return new WP_Error('analytics_bad_request', 'Geçersiz trafik kontrolü bildirimi.', ['status' => 400]);
    }

    if (!hizliulasim_analytics_save_traffic_check($token, $verdict)) {
        return new WP_Error('analytics_check_unavailable', 'Trafik kontrolü kaydedilemedi.', ['status' => 503]);
    }

    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

function hizliulasim_analytics_save_traffic_check(string $token, string $verdict): bool {
    global $wpdb;

    $table = hizliulasim_analytics_traffic_check_table();
    if (!hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION,
        $table,
        "\n            view_date date NOT NULL,
            tab_hash char(64) NOT NULL,
            verdict varchar(11) CHARACTER SET ascii NOT NULL,
            PRIMARY KEY  (view_date,tab_hash)\n        "
    )) {
        return false;
    }

    // A check can only annotate a counted session. Repeated checks keep its strongest signal.
    $pages = hizliulasim_analytics_pages_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        return $wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (view_date, tab_hash, verdict)
            SELECT marker.view_date, marker.tab_hash, %s FROM {$pages} AS marker
            WHERE marker.view_date = %s AND marker.tab_hash = %s AND marker.page_path = ''
            ON DUPLICATE KEY UPDATE verdict = CASE
                WHEN verdict = 'suspicious' OR VALUES(verdict) = 'suspicious' THEN 'suspicious'
                WHEN verdict = 'verified' OR VALUES(verdict) = 'verified' THEN 'verified'
                WHEN verdict = 'clear' OR VALUES(verdict) = 'clear' THEN 'clear'
                ELSE 'unavailable' END",
            $verdict, hizliulasim_analytics_today()->format('Y-m-d'), hash('sha256', $token)
        )) !== false;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

/** @return array{suspicious: int, verified: int, clear: int, unavailable: int}|null */
function hizliulasim_analytics_traffic_check_report(string $day): ?array {
    global $wpdb;

    $counts = array_fill_keys(HIZLIULASIM_ANALYTICS_CHECK_VERDICTS, 0);
    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) !== '1') {
        return $counts;
    }
    $table = hizliulasim_analytics_traffic_check_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT verdict, COUNT(*) AS sessions FROM {$table} WHERE view_date = %s GROUP BY verdict",
            $day
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    foreach ($rows as $row) {
        if (isset($counts[$row->verdict])) {
            $counts[$row->verdict] = (int) $row->sessions;
        }
    }
    return $counts;
}

/** @return list<array{path: string, sessions: int}>|null */
function hizliulasim_analytics_recent_suspects(int $now): ?array {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) !== '1') {
        return [];
    }
    $table = hizliulasim_analytics_traffic_check_table();
    $presence = hizliulasim_analytics_presence_table();
    $today = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone('Europe/Istanbul'));
    $was_suppressed = $wpdb->suppress_errors();
    try {
        // A tab can stay active across midnight. EXISTS keeps one latest page even with two daily checks.
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT presence.page_path, COUNT(*) AS sessions FROM {$presence} AS presence
            WHERE presence.seen_at > %d AND presence.seen_at <= %d AND presence.page_path <> ''
                AND EXISTS (
                    SELECT 1 FROM {$table} AS checks WHERE checks.tab_hash = presence.tab_hash
                        AND checks.view_date IN (%s, %s) AND checks.verdict = 'suspicious'
                )
            GROUP BY presence.page_path ORDER BY sessions DESC, presence.page_path ASC",
            $now - HIZLIULASIM_ANALYTICS_REALTIME_MINUTES * 60, $now,
            $today->format('Y-m-d'), $today->modify('-1 day')->format('Y-m-d')
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    $pages = [];
    foreach ($rows as $row) {
        $path = hizliulasim_analytics_public_path($row->page_path);
        if ($path !== null) {
            $pages[] = ['path' => $path, 'sessions' => (int) $row->sessions];
        }
    }
    return $pages;
}

function hizliulasim_analytics_cleanup_checks(string $oldest_day): void {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) !== '1') {
        return;
    }
    $table = hizliulasim_analytics_traffic_check_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE view_date < %s", $oldest_day));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}
