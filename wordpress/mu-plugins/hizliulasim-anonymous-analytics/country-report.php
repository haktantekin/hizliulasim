<?php

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/countries.php';

const HIZLIULASIM_ANALYTICS_COUNTRY_COLUMN_OPTION = 'hizliulasim_analytics_country_column_version';
const HIZLIULASIM_ANALYTICS_COUNTRY_ARCHIVE_OPTION = 'hizliulasim_analytics_country_archive_version';

function hizliulasim_analytics_request_country(WP_REST_Request $request): string {
    $code = $request->get_header('x-hizliulasim-analytics-country');
    return is_string($code) && isset(HIZLIULASIM_ANALYTICS_COUNTRY_LABELS[$code]) ? $code : '';
}

function hizliulasim_analytics_has_country(): bool {
    return get_option(HIZLIULASIM_ANALYTICS_COUNTRY_COLUMN_OPTION) === '1';
}

/** @return list<array{label: string, sessions: int, x: int, y: int}> */
function hizliulasim_analytics_live_flags(array $counts): array {
    static $flag_indexes = null;
    if ($flag_indexes === null) {
        $codes = array_keys(HIZLIULASIM_ANALYTICS_COUNTRY_LABELS);
        sort($codes, SORT_STRING);
        $flag_indexes = array_flip($codes);
    }
    ksort($counts, SORT_STRING);
    arsort($counts, SORT_NUMERIC);
    $flags = [];
    foreach ($counts as $code => $count) {
        if (!isset($flag_indexes[$code])) {
            continue;
        }
        // The locally served Flagpedia sheet has 16 columns in ISO code order.
        $index = $flag_indexes[$code];
        $flags[] = [
            'label' => HIZLIULASIM_ANALYTICS_COUNTRY_LABELS[$code],
            'sessions' => $count,
            'x' => -24 * ($index % 16),
            'y' => -16 * intdiv($index, 16),
        ];
    }
    return $flags;
}

function hizliulasim_analytics_install_country(): bool {
    return hizliulasim_analytics_install_geo_column('country_code', HIZLIULASIM_ANALYTICS_COUNTRY_COLUMN_OPTION);
}

function hizliulasim_analytics_install_geo_column(string $name, string $option): bool {
    global $wpdb;

    if (!in_array($name, ['country_code', 'province_code'], true)) {
        return false;
    }
    if (get_option($option) === '1') {
        return true;
    }
    $retry_key = $option . '_retry';
    if (get_transient($retry_key) !== false) {
        return false;
    }

    $table = hizliulasim_analytics_pages_table();
    $column = $wpdb->prepare("SHOW COLUMNS FROM {$table} LIKE %s", $wpdb->esc_like($name));
    $was_suppressed = $wpdb->suppress_errors();
    try {
        if ($wpdb->get_var($column) !== $name) {
            $wpdb->query("ALTER TABLE {$table} ADD {$name} char(2) CHARACTER SET ascii NOT NULL DEFAULT ''");
        }
        if ($wpdb->get_var($column) !== $name) {
            set_transient($retry_key, '1', 300);
            return false;
        }
        update_option($option, '1', false);
        return true;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

function hizliulasim_analytics_country_archive_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_country_totals';
}

function hizliulasim_analytics_archive_countries(string $before): bool {
    global $wpdb;

    if (!hizliulasim_analytics_has_country()) {
        return true;
    }
    $archive = hizliulasim_analytics_country_archive_table();
    if (!hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_COUNTRY_ARCHIVE_OPTION,
        $archive,
        "\n            view_date date NOT NULL,
            country_code char(2) CHARACTER SET ascii NOT NULL,
            session_count bigint unsigned NOT NULL,
            PRIMARY KEY  (view_date,country_code)\n        "
    )) {
        return false;
    }
    $pages = hizliulasim_analytics_visitor_pages_sql();
    return $wpdb->query($wpdb->prepare(
        "INSERT INTO {$archive} (view_date, country_code, session_count)
        SELECT bucket.view_date, bucket.country_code, bucket.session_count FROM (
            SELECT view_date, country_code, COUNT(*) AS session_count FROM {$pages}
            WHERE view_date < %s AND page_path = '' AND country_code <> '' GROUP BY view_date, country_code
        ) AS bucket
        ON DUPLICATE KEY UPDATE session_count = GREATEST({$archive}.session_count, bucket.session_count)",
        $before
    )) !== false;
}

/** @return list<array{date: string, code: string, label: string, sessions: int}>|null */
function hizliulasim_analytics_countries_between(string $first, string $last): ?array {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages() || !hizliulasim_analytics_install_archive()) {
        return null;
    }
    $pages = hizliulasim_analytics_visitor_pages_sql();
    $totals = hizliulasim_analytics_archive_table();

    // An empty country denotes the daily site total in this query. The difference between that
    // total and the known country counts covers pre-upgrade records as well as missing geo headers.
    $queries = [
        "SELECT period_start AS view_date, '' AS country_code, session_count FROM {$totals}
            WHERE period_type = 'day' AND period_start BETWEEN %s AND %s",
        "SELECT view_date, '' AS country_code, COUNT(*) AS session_count FROM {$pages}
            WHERE view_date BETWEEN %s AND %s AND page_path = '' GROUP BY view_date",
    ];
    if (get_option(HIZLIULASIM_ANALYTICS_COUNTRY_ARCHIVE_OPTION) === '1') {
        $archive = hizliulasim_analytics_country_archive_table();
        $queries[] = "SELECT view_date, country_code, session_count FROM {$archive} WHERE view_date BETWEEN %s AND %s";
    }
    if (hizliulasim_analytics_has_country()) {
        $queries[] = "SELECT view_date, country_code, COUNT(*) AS session_count FROM {$pages}
            WHERE view_date BETWEEN %s AND %s AND page_path = '' AND country_code <> ''
            GROUP BY view_date, country_code";
    }
    $params = [];
    foreach ($queries as $_query) {
        array_push($params, $first, $last);
    }
    $union = implode(' UNION ALL ', $queries);
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT view_date AS period_start, country_code AS bucket_key, MAX(session_count) AS session_count FROM ({$union}) AS totals
            GROUP BY view_date, country_code ORDER BY view_date ASC, session_count DESC, country_code ASC",
            ...$params
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    return hizliulasim_analytics_format_attribution($rows, HIZLIULASIM_ANALYTICS_COUNTRY_LABELS + ['' => 'Ülke bilinmiyor']);
}
