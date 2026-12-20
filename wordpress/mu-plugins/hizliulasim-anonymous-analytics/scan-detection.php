<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_SCAN_SCHEMA = 'hizliulasim_analytics_scan_schema';
const HIZLIULASIM_ANALYTICS_SCAN_WINDOW = 600;

function hizliulasim_analytics_scan_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_scan_samples';
}

function hizliulasim_analytics_install_scans(): bool {
    return hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_SCAN_SCHEMA,
        hizliulasim_analytics_scan_table(),
        "\n            view_date date NOT NULL,
            tab_hash char(64) CHARACTER SET ascii NOT NULL,
            page_key char(32) CHARACTER SET ascii NOT NULL,
            host_key char(32) CHARACTER SET ascii NOT NULL,
            family varchar(32) CHARACTER SET ascii NOT NULL,
            seen_at bigint unsigned NOT NULL,
            PRIMARY KEY  (view_date,tab_hash,page_key),
            KEY network_window (host_key,family,seen_at),
            KEY expired (seen_at)\n        "
    );
}

function hizliulasim_analytics_cleanup_scans(int $now): void {
    global $wpdb;
    if (get_option(HIZLIULASIM_ANALYTICS_SCAN_SCHEMA) === '1') {
        $samples = hizliulasim_analytics_scan_table();
        $wpdb->query($wpdb->prepare("DELETE FROM {$samples} WHERE seen_at <= %d", $now - HIZLIULASIM_ANALYTICS_SCAN_WINDOW));
    }
}

// The existing visitor queries and archive jobs all exclude these verdicts.
// Update the entire matching burst, including the visits preceding the threshold.
function hizliulasim_analytics_mark_scan(string $day, array $hashes): bool {
    global $wpdb;
    if (!$hashes || !hizliulasim_analytics_install_checks()) {
        return false;
    }
    $checks = hizliulasim_analytics_traffic_check_table();
    $pages = hizliulasim_analytics_pages_table();
    $slots = implode(',', array_fill(0, count($hashes), '%s'));
    return $wpdb->query($wpdb->prepare(
        "INSERT INTO {$checks} (view_date, tab_hash, verdict)
         SELECT marker.view_date, marker.tab_hash, 'suspicious' FROM {$pages} AS marker
         WHERE marker.view_date = %s AND marker.page_path = '' AND marker.tab_hash IN ({$slots})
         ON DUPLICATE KEY UPDATE verdict = CASE WHEN verdict = 'verified' THEN 'verified' ELSE 'suspicious' END",
        $day, ...$hashes
    )) !== false;
}

// Only group direct, single-page sessions without a later heartbeat at the same hosting address.
function hizliulasim_analytics_scan_burst(string $day, string $host, string $family, int $now): array {
    global $wpdb;
    $samples = hizliulasim_analytics_scan_table();
    $pages = hizliulasim_analytics_pages_table();
    $presence = hizliulasim_analytics_presence_table();
    $single_hit = get_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION) ? ' AND marker.platform_hits = 1' : '';
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT s.tab_hash, s.page_key FROM {$samples} AS s
         INNER JOIN {$pages} AS marker ON marker.view_date = s.view_date AND marker.tab_hash = s.tab_hash
             AND marker.page_path = '' AND marker.traffic_source IN ('', 'unattributed'){$single_hit}
         INNER JOIN {$presence} AS active ON active.tab_hash = s.tab_hash AND active.seen_at <= s.seen_at + 30
         WHERE s.host_key = %s AND s.family = %s AND s.view_date = %s AND s.seen_at > %d AND s.seen_at <= %d
             AND NOT EXISTS (SELECT 1 FROM {$pages} AS p WHERE p.view_date = s.view_date
                  AND p.tab_hash = s.tab_hash AND p.page_path <> '' AND p.page_path <> active.page_path)
         ORDER BY s.seen_at DESC LIMIT 128",
        $host, $family, $day, $now - HIZLIULASIM_ANALYTICS_SCAN_WINDOW, $now
    ));
    if (!is_array($rows) || count(array_unique(array_column($rows, 'page_key'))) < 5) {
        return [];
    }
    return array_values(array_unique(array_column($rows, 'tab_hash')));
}

// Called only after the authenticated page-view write. Heartbeats never count as views.
function hizliulasim_analytics_detect_scan(string $token, string $day, string $path, string $network, int $now): void {
    global $wpdb;
    if ($network !== 'ordinary' && !preg_match('/^hosting-([a-f0-9]{32})$/D', $network, $match)) {
        return;
    }
    $host = $match[1] ?? '';
    $hash = hash('sha256', $token);
    $family = substr_count($path, '/') >= 2 ? explode('/', $path, 3)[1] : '';
    $samples = hizliulasim_analytics_scan_table();
    $previous = $wpdb->suppress_errors();
    try {
        if (!hizliulasim_analytics_install_scans()) {
            return;
        }
        if ($wpdb->query($wpdb->prepare(
            "INSERT INTO {$samples} (view_date, tab_hash, page_key, host_key, family, seen_at)
             VALUES (%s, %s, %s, %s, %s, %d)
             ON DUPLICATE KEY UPDATE host_key = VALUES(host_key), seen_at = VALUES(seen_at)",
            $day, $hash, substr(hash('sha256', $path), 0, 32), $host, $family, $now
        )) === false) {
            return;
        }

        // The primary key prevents refreshes of the same URL inflating the rate.
        $distinct = $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(*) FROM {$samples} WHERE view_date = %s AND tab_hash = %s AND seen_at > %d AND seen_at <= %d",
            $day, $hash, $now - 60, $now
        ));
        if ((int) $distinct >= ($host !== '' ? 6 : 12)) {
            hizliulasim_analytics_mark_scan($day, [$hash]);
        } elseif ($host !== '' && $family !== '' && hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION)) {
            $burst = hizliulasim_analytics_scan_burst($day, $host, $family, $now);
            if (in_array($hash, $burst, true)) {
                hizliulasim_analytics_mark_scan($day, $burst);
            }
        }
    } finally {
        $wpdb->suppress_errors($previous);
    }
}

function hizliulasim_analytics_apply_event_filter(WP_REST_Response $response, string $token, string $day): void {
    global $wpdb;
    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) !== '1') {
        return;
    }
    $checks = hizliulasim_analytics_traffic_check_table();
    $previous = $wpdb->suppress_errors();
    try {
        $verdict = $wpdb->get_var($wpdb->prepare(
            "SELECT verdict FROM {$checks} WHERE view_date = %s AND tab_hash = %s",
            $day, hash('sha256', $token)
        ));
        if (in_array($verdict, ['suspicious', 'verified'], true)) {
            $response->header('X-Hizliulasim-Analytics-Events', 'omit');
        }
    } finally {
        $wpdb->suppress_errors($previous);
    }
}
