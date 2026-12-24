<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION = 'hizliulasim_analytics_traffic_check_schema_version';
const HIZLIULASIM_ANALYTICS_CHECK_VERDICTS = ['suspicious', 'verified', 'clear', 'unavailable'];

require_once __DIR__ . '/scan-detection.php';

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

function hizliulasim_analytics_install_checks(): bool {
    return hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION,
        hizliulasim_analytics_traffic_check_table(),
        "\n            view_date date NOT NULL,
            tab_hash char(64) NOT NULL,
            verdict varchar(11) CHARACTER SET ascii NOT NULL,
            PRIMARY KEY  (view_date,tab_hash)\n        "
    );
}

function hizliulasim_analytics_save_traffic_check(string $token, string $verdict): bool {
    global $wpdb;
    $table = hizliulasim_analytics_traffic_check_table();
    if (!hizliulasim_analytics_install_checks()) {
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

/** Only reporting queries use this source. Keep raw page rows for the BotID drill-down. */
function hizliulasim_analytics_visitor_pages_sql(bool $keep_periods = false): string {
    $pages = hizliulasim_analytics_pages_table();
    $joins = '';
    $rules = [];
    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) === '1') {
        $checks = hizliulasim_analytics_traffic_check_table();
        $joins .= " LEFT JOIN {$checks} AS excluded ON excluded.view_date = visit.view_date AND excluded.tab_hash = visit.tab_hash
            AND excluded.verdict IN ('suspicious', 'verified')";
        $rules[] = 'excluded.tab_hash IS NULL';
    }
    // Only the site marker has a country code. Match it to all pages of that
    // day's session, including those counted before the country log was added.
    if (hizliulasim_analytics_has_country()) {
        $codes = implode("', '", HIZLIULASIM_ANALYTICS_LOG_ONLY_COUNTRIES);
        $joins .= " LEFT JOIN {$pages} AS geo ON geo.view_date = visit.view_date AND geo.tab_hash = visit.tab_hash
            AND geo.page_path = '' AND geo.country_code IN ('{$codes}')";
        $rules[] = 'geo.tab_hash IS NULL';
    }
    if (!$rules) {
        return $pages;
    }
    $included = implode(' AND ', $rules);
    // For overall totals, a day/month with only excluded traffic must still have a zero row.
    $columns = $keep_periods
        ? "visit.view_date, visit.page_path, CASE WHEN {$included} THEN visit.tab_hash END AS tab_hash"
        : 'visit.*';
    $filter = $keep_periods ? '' : " WHERE {$included}";
    return "(SELECT {$columns} FROM {$pages} AS visit{$joins}{$filter}) AS visitors";
}

/** @return list<array{path: string, suspicious: int, verified: int}>|null */
function hizliulasim_analytics_excluded_pages(string $day): ?array {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) !== '1') {
        return [];
    }

    $checks = hizliulasim_analytics_traffic_check_table();
    $pages = hizliulasim_analytics_pages_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        // The pages primary key already deduplicates (date, session, path).
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT visit.page_path, SUM(checks.verdict = 'suspicious') AS suspicious,
                SUM(checks.verdict = 'verified') AS verified
            FROM {$checks} AS checks
            INNER JOIN {$pages} AS visit ON visit.view_date = checks.view_date AND visit.tab_hash = checks.tab_hash
            WHERE checks.view_date = %s AND checks.verdict IN ('suspicious', 'verified') AND visit.page_path <> ''
            GROUP BY visit.page_path ORDER BY COUNT(*) DESC, visit.page_path ASC",
            $day
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    $result = [];
    foreach ($rows as $row) {
        $path = hizliulasim_analytics_public_path($row->page_path);
        if ($path !== null) {
            $result[] = ['path' => $path, 'suspicious' => (int) $row->suspicious, 'verified' => (int) $row->verified];
        }
    }
    return $result;
}

function hizliulasim_analytics_cleanup_checks(string $oldest_day): void {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) !== '1') {
        return;
    }
    $table = hizliulasim_analytics_traffic_check_table();
    $pages = hizliulasim_analytics_pages_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        // Preserve exclusions through monthly archival, including a failed cleanup and retry.
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$table} WHERE view_date < %s AND (
                verdict NOT IN ('suspicious', 'verified') OR NOT EXISTS (
                    SELECT 1 FROM {$pages} AS marker WHERE marker.view_date = {$table}.view_date
                    AND marker.tab_hash = {$table}.tab_hash AND marker.page_path = ''
                )
            )",
            $oldest_day
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}
