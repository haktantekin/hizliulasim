<?php

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/province-report.php';

const HIZLIULASIM_ANALYTICS_ATTRIBUTION_ARCHIVE_OPTION = 'hizliulasim_analytics_attribution_archive_version';

function hizliulasim_analytics_attribution_archive_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_attribution_totals';
}

function hizliulasim_analytics_attribution_column(string $kind): ?string {
    return match ($kind) {
        'country' => hizliulasim_analytics_has_country() ? 'country_code' : null,
        'source' => hizliulasim_analytics_has_source(HIZLIULASIM_ANALYTICS_PAGES_SCHEMA_OPTION) ? 'traffic_source' : null,
        default => null,
    };
}

function hizliulasim_analytics_attribution_group_sql(string $period, string $kind, string $condition): ?string {
    if ($kind === 'tr_il') {
        return hizliulasim_analytics_province_group_sql($period, $condition);
    }
    $column = hizliulasim_analytics_attribution_column($kind);
    if ($column === null) {
        return null;
    }
    $pages = hizliulasim_analytics_visitor_pages_sql();
    if ($period === 'day') {
        return "SELECT view_date AS period_start, {$column} AS bucket_key, COUNT(*) AS session_count FROM {$pages}
            WHERE page_path = '' AND {$column} <> '' AND {$condition} GROUP BY period_start, bucket_key";
    }

    // Each tab has at most one site-wide row per day. Take its first known category
    // within each month, then count the monthly tab rows.
    return "SELECT period_start, bucket_key, COUNT(*) AS session_count FROM (
        SELECT DATE_SUB(view_date, INTERVAL (DAYOFMONTH(view_date) - 1) DAY) AS period_start,
            SUBSTRING(MIN(CONCAT(view_date, '|', {$column})), 12) AS bucket_key FROM {$pages}
        WHERE page_path = '' AND {$column} <> '' AND {$condition} GROUP BY period_start, tab_hash
    ) AS tab_categories GROUP BY period_start, bucket_key";
}

function hizliulasim_analytics_archive_attribution(string $before): bool {
    global $wpdb;

    $groups = [];
    foreach ([['day', 'source'], ['month', 'source'], ['month', 'country'], ['day', 'tr_il'], ['month', 'tr_il']] as [$period, $kind]) {
        $sql = hizliulasim_analytics_attribution_group_sql($period, $kind, 'view_date < %s');
        if ($sql !== null) {
            $groups[] = [$period, $kind, $sql];
        }
    }
    if (!$groups) {
        return true;
    }

    $archive = hizliulasim_analytics_attribution_archive_table();
    if (!hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_ATTRIBUTION_ARCHIVE_OPTION,
        $archive,
        "\n            period_type varchar(5) NOT NULL,
            period_start date NOT NULL,
            dimension varchar(7) NOT NULL,
            bucket_key varchar(16) NOT NULL,
            session_count bigint unsigned NOT NULL,
            PRIMARY KEY  (period_type,period_start,dimension,bucket_key)\n        "
    )) {
        return false;
    }

    foreach ($groups as [$period, $kind, $sql]) {
        if ($wpdb->query($wpdb->prepare(
            "INSERT INTO {$archive} (period_type, period_start, dimension, bucket_key, session_count)
            SELECT %s, bucket.period_start, %s, bucket.bucket_key, bucket.session_count FROM ({$sql}) AS bucket
            ON DUPLICATE KEY UPDATE session_count = GREATEST({$archive}.session_count, bucket.session_count)",
            $period, $kind, $before
        )) === false) {
            return false;
        }
    }
    return true;
}

/** @return list<array{date: string, code: string, label: string, sessions: int}>|null */
function hizliulasim_analytics_attribution_between(string $period, string $kind, string $first, string $last): ?array {
    if (!hizliulasim_analytics_install_pages() || !hizliulasim_analytics_install_archive()) {
        return null;
    }
    $archive = hizliulasim_analytics_archive_table();
    $total_sql = hizliulasim_analytics_group_totals_sql($period, 'view_date BETWEEN %s AND %s');
    $queries = [
        "SELECT period_start, '' AS bucket_key, session_count FROM {$archive}
            WHERE period_type = %s AND period_start BETWEEN %s AND %s",
        "SELECT period_start, '' AS bucket_key, session_count FROM ({$total_sql}) AS live_totals",
    ];
    $params = [$period, $first, $last, $first, $last];
    $rows = hizliulasim_analytics_attribution_rows($period, $kind, $first, $last, $queries, $params);
    $labels = $kind === 'country' ? HIZLIULASIM_ANALYTICS_COUNTRY_LABELS + ['' => 'Ülke bilinmiyor'] : HIZLIULASIM_ANALYTICS_SOURCES;
    return $rows === null ? null : hizliulasim_analytics_format_attribution($rows, $labels, $period === 'month');
}

function hizliulasim_analytics_attribution_rows(string $period, string $kind, string $first, string $last, array $queries = [], array $params = []): ?array {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_ATTRIBUTION_ARCHIVE_OPTION) === '1') {
        $buckets = hizliulasim_analytics_attribution_archive_table();
        $queries[] = "SELECT period_start, bucket_key, session_count FROM {$buckets}
            WHERE period_type = %s AND dimension = %s AND period_start BETWEEN %s AND %s";
        array_push($params, $period, $kind, $first, $last);
    }
    $live = hizliulasim_analytics_attribution_group_sql($period, $kind, 'view_date BETWEEN %s AND %s');
    if ($live !== null) {
        $queries[] = $live;
        array_push($params, $first, $last);
    }
    if (!$queries) {
        return [];
    }
    $union = implode(' UNION ALL ', $queries);
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT period_start, bucket_key, MAX(session_count) AS session_count FROM ({$union}) AS attribution
            GROUP BY period_start, bucket_key ORDER BY period_start ASC, session_count DESC, bucket_key ASC",
            ...$params
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    return $rows;
}

/** Translate rows that include an overall total alongside the known categories. */
function hizliulasim_analytics_format_attribution(array $rows, array $labels, bool $month = false): array {
    $periods = [];
    foreach ($rows as $row) {
        $date = $month ? substr($row->period_start, 0, 7) : $row->period_start;
        $code = $row->bucket_key;
        $count = (int) $row->session_count;
        $periods[$date] ??= ['total' => 0, 'known' => []];
        if ($code === '') {
            $periods[$date]['total'] = $count;
        } elseif (isset($labels[$code])) {
            $periods[$date]['known'][$code] = $count;
        }
    }

    $report = [];
    foreach ($periods as $date => $groups) {
        foreach ($groups['known'] as $code => $count) {
            $report[] = ['date' => $date, 'code' => (string) $code, 'label' => $labels[$code], 'sessions' => $count];
        }
        $unknown = $groups['total'] - array_sum($groups['known']);
        if ($unknown > 0) {
            $report[] = ['date' => $date, 'code' => '', 'label' => $labels[''], 'sessions' => $unknown];
        }
    }
    return $report;
}
