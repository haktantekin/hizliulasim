<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_COUNTRY_LOG_OPTION = 'hizliulasim_analytics_country_log_version';
const HIZLIULASIM_ANALYTICS_LOG_ONLY_COUNTRIES = ['HK', 'SG', 'US'];

function hizliulasim_analytics_country_is_log_only(string $code): bool {
    return in_array($code, HIZLIULASIM_ANALYTICS_LOG_ONLY_COUNTRIES, true);
}

function hizliulasim_analytics_country_log_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_country_log';
}

// Session rows expire with other detail records. Archived rows have no session key.
function hizliulasim_analytics_install_country_log(): bool {
    return hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_COUNTRY_LOG_OPTION, hizliulasim_analytics_country_log_table(),
        "\n            kind varchar(7) CHARACTER SET ascii NOT NULL,
            period_start date NOT NULL,
            country_code char(2) CHARACTER SET ascii NOT NULL,
            tab_hash char(64) CHARACTER SET ascii NOT NULL DEFAULT '',
            sessions bigint unsigned NOT NULL DEFAULT 1,
            PRIMARY KEY  (kind,period_start,country_code,tab_hash)\n        "
    );
}

function hizliulasim_analytics_log_country(?string $token, string $day, string $code): WP_REST_Response {
    global $wpdb;
    $ok = true;
    if ($token !== null) {
        $table = hizliulasim_analytics_country_log_table();
        $ok = hizliulasim_analytics_install_country_log() && $wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (kind, period_start, country_code, tab_hash) VALUES ('session', %s, %s, %s)
             ON DUPLICATE KEY UPDATE sessions = 1", $day, $code, hash('sha256', $token)
        )) !== false;
    }
    $response = new WP_REST_Response(null, $ok ? 204 : 503);
    $response->header('Cache-Control', 'no-store');
    $response->header('X-Hizliulasim-Analytics-Events', 'omit');
    return $response;
}

// Union pre-release session markers with the country-only log. A session straddling
// the deployment or midnight still counts only once per requested period.
function hizliulasim_analytics_country_log_sql(string $condition): string {
    $log = hizliulasim_analytics_country_log_table();
    $sql = "SELECT period_start, tab_hash FROM {$log} WHERE kind = 'session' AND country_code = %s AND period_start {$condition}";
    if (hizliulasim_analytics_has_country()) {
        $pages = hizliulasim_analytics_pages_table();
        $sql .= " UNION ALL SELECT view_date, tab_hash FROM {$pages} WHERE page_path = '' AND country_code = %s AND view_date {$condition}";
    }
    return $sql;
}

function hizliulasim_analytics_country_log_count(string $period, string $first, string $last, string $code): ?int {
    global $wpdb;
    if (get_option(HIZLIULASIM_ANALYTICS_COUNTRY_LOG_OPTION) !== '1') {
        if (!hizliulasim_analytics_has_country()) {
            return 0;
        }
        $pages = hizliulasim_analytics_pages_table();
        $count = $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(DISTINCT tab_hash) FROM {$pages} WHERE page_path = '' AND country_code = %s AND view_date BETWEEN %s AND %s",
            $code, $first, $last
        ));
        return $count === null ? null : (int) $count;
    }
    $table = hizliulasim_analytics_country_log_table();
    $sql = hizliulasim_analytics_country_log_sql('BETWEEN %s AND %s');
    $args = [$code, $first, $last];
    if (hizliulasim_analytics_has_country()) {
        $args = array_merge($args, $args);
    }
    $count = $wpdb->get_var($wpdb->prepare(
        "SELECT MAX(total) FROM (
            SELECT sessions AS total FROM {$table} WHERE kind = %s AND period_start = %s AND country_code = %s
            UNION ALL SELECT COUNT(DISTINCT tab_hash) AS total FROM ({$sql}) AS visits
         ) AS totals", $period, $first, $code, ...$args
    ));
    return $count === null ? null : (int) $count;
}

function hizliulasim_analytics_archive_country_log(string $before): bool {
    global $wpdb;
    // Keep the detail rows until every country's day and month totals are safe.
    foreach (HIZLIULASIM_ANALYTICS_LOG_ONLY_COUNTRIES as $code) {
        if (!hizliulasim_analytics_archive_log_country($before, $code)) {
            return false;
        }
    }
    if (get_option(HIZLIULASIM_ANALYTICS_COUNTRY_LOG_OPTION) !== '1') {
        return true;
    }
    $table = hizliulasim_analytics_country_log_table();
    return $wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE kind = 'session' AND period_start < %s", $before)) !== false;
}

function hizliulasim_analytics_archive_log_country(string $before, string $code): bool {
    global $wpdb;
    if (get_option(HIZLIULASIM_ANALYTICS_COUNTRY_LOG_OPTION) !== '1') {
        // A country may have older markers but no new log-only visits yet.
        $legacy = hizliulasim_analytics_country_log_count('month', '1970-01-01', $before, $code);
        if ($legacy === 0) {
            return true;
        }
        if ($legacy === null || !hizliulasim_analytics_install_country_log()) {
            return false;
        }
    }
    $table = hizliulasim_analytics_country_log_table();
    $sql = hizliulasim_analytics_country_log_sql('< %s');
    $args = hizliulasim_analytics_has_country() ? [$code, $before, $code, $before] : [$code, $before];
    foreach (['day' => 'period_start', 'month' => 'DATE_SUB(period_start, INTERVAL (DAYOFMONTH(period_start) - 1) DAY)'] as $period => $date) {
        if ($wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (kind, period_start, country_code, sessions)
             SELECT %s, {$date} AS bucket, %s, COUNT(DISTINCT tab_hash) FROM ({$sql}) AS visits GROUP BY bucket
             ON DUPLICATE KEY UPDATE sessions = GREATEST({$table}.sessions, VALUES(sessions))",
            $period, $code, ...$args
        )) === false) {
            return false;
        }
    }
    return true;
}

function hizliulasim_analytics_render_country_log(string $period, string $first, string $last): void {
    foreach (HIZLIULASIM_ANALYTICS_LOG_ONLY_COUNTRIES as $code) {
        $count = hizliulasim_analytics_country_log_count($period, $first, $last, $code);
        $label = HIZLIULASIM_ANALYTICS_COUNTRY_LABELS[$code];
        ?>
        <p><strong>Ülke kaydı · <?php echo esc_html($label); ?></strong> · <?php echo esc_html($count === null ? '—' : number_format_i18n($count)); ?> tekil oturum</p>
        <?php
    }
    ?>
    <p class="description">Bu kayıtlar ziyaretçi toplamlarına ve sayfa dökümlerine dahil edilmez. Ülke bilgisi tek başına bot tespiti için kullanılmaz.</p>
    <?php
}
