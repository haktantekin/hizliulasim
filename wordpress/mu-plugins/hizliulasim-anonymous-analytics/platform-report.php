<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_PLATFORM_OPTION = 'hizliulasim_analytics_platform_since';
const HIZLIULASIM_ANALYTICS_PLATFORM_ARCHIVE = 'hizliulasim_analytics_platform_archive_version';
const HIZLIULASIM_ANALYTICS_PLATFORMS = [
    'web' => 'Masaüstü web',
    'mobile' => 'Mobil web',
    'android' => 'Android uygulaması',
    'ios' => 'iOS uygulaması',
    '' => 'Belirlenemedi',
];

function hizliulasim_analytics_platform(?string $value): string {
    return isset(HIZLIULASIM_ANALYTICS_PLATFORMS[$value]) ? (string) $value : '';
}

// Only the site-wide daily marker stores a count. NULL preserves the distinction
// between historical sessions and zero views. A failed migration leaves counting intact.
function hizliulasim_analytics_install_platform(): bool {
    global $wpdb;
    if (get_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION)) {
        return true;
    }
    $retry = HIZLIULASIM_ANALYTICS_PLATFORM_OPTION . '_retry';
    if (get_transient($retry) !== false) {
        return false;
    }
    $table = hizliulasim_analytics_pages_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $columns = [
            'client_platform' => "varchar(8) CHARACTER SET ascii NOT NULL DEFAULT ''",
            'platform_hits' => 'bigint unsigned DEFAULT NULL',
        ];
        $queries = $changes = [];
        foreach ($columns as $column => $definition) {
            $queries[$column] = $wpdb->prepare("SHOW COLUMNS FROM {$table} LIKE %s", $wpdb->esc_like($column));
            if ($wpdb->get_var($queries[$column]) !== $column) {
                $changes[] = "ADD {$column} {$definition}";
            }
        }
        if ($changes) {
            $wpdb->query("ALTER TABLE {$table} " . implode(', ', $changes));
        }
        foreach ($queries as $column => $sql) {
            if ($wpdb->get_var($sql) !== $column) {
                set_transient($retry, '1', 300);
                return false;
            }
        }
        update_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION, time(), false);
        return true;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

function hizliulasim_analytics_platform_sql(string $period, string $condition): string {
    $pages = hizliulasim_analytics_visitor_pages_sql();
    if ($period === 'day') {
        return "SELECT view_date AS period_start, client_platform, COUNT(*) AS session_count, SUM(platform_hits) AS hits
            FROM {$pages} WHERE page_path = '' AND {$condition} GROUP BY view_date, client_platform";
    }
    // Allocate a session to its first known platform once per month, including across midnight.
    return "SELECT period_start, client_platform, COUNT(*) AS session_count, SUM(views) AS hits FROM (
        SELECT DATE_SUB(view_date, INTERVAL (DAYOFMONTH(view_date) - 1) DAY) AS period_start,
            COALESCE(SUBSTRING(MIN(CONCAT(view_date, '|', NULLIF(client_platform, ''))), 12), '') AS client_platform,
            SUM(platform_hits) AS views
        FROM {$pages} WHERE page_path = '' AND {$condition} GROUP BY period_start, tab_hash
    ) AS monthly_visits GROUP BY period_start, client_platform";
}

function hizliulasim_analytics_platform_archive_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_platform_totals';
}

function hizliulasim_analytics_archive_platforms(string $before): bool {
    global $wpdb;
    if (!get_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION)) {
        return true;
    }
    $archive = hizliulasim_analytics_platform_archive_table();
    if (!hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_PLATFORM_ARCHIVE, $archive,
        "\n            period_type varchar(5) NOT NULL,
            period_start date NOT NULL,
            client_platform varchar(8) CHARACTER SET ascii NOT NULL,
            session_count bigint unsigned NOT NULL,
            hits bigint unsigned DEFAULT NULL,
            PRIMARY KEY  (period_type,period_start,client_platform)\n        "
    )) {
        return false;
    }
    foreach (['day', 'month'] as $period) {
        $sql = hizliulasim_analytics_platform_sql($period, 'view_date < %s');
        if ($wpdb->query($wpdb->prepare(
            "INSERT INTO {$archive} (period_type, period_start, client_platform, session_count, hits)
            SELECT %s, bucket.period_start, bucket.client_platform, bucket.session_count, bucket.hits FROM ({$sql}) AS bucket
            ON DUPLICATE KEY UPDATE session_count = VALUES(session_count), hits = VALUES(hits)",
            $period, $before
        )) === false) {
            return false;
        }
    }
    return true;
}

/** @return list<array{date:string,code:string,label:string,sessions:int,hits:?int}>|null */
function hizliulasim_analytics_platforms_between(string $period, string $first, string $last): ?array {
    global $wpdb;
    if (!get_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION)) {
        return [];
    }
    $totals = hizliulasim_analytics_archive_table();
    $sql = hizliulasim_analytics_platform_sql($period, 'view_date BETWEEN %s AND %s');
    $params = [$first, $last];
    // Old archives have only session totals. Show them as unclassified, with no fabricated hit count.
    if (get_option(HIZLIULASIM_ANALYTICS_PLATFORM_ARCHIVE) === '1') {
        $archive = hizliulasim_analytics_platform_archive_table();
        $sql .= " UNION ALL SELECT period_start, client_platform, session_count, hits FROM {$archive}
            WHERE period_type = %s AND period_start BETWEEN %s AND %s";
        array_push($params, $period, $first, $last);
    }
    if (get_option(HIZLIULASIM_ANALYTICS_ARCHIVE_SCHEMA_OPTION) === '1') {
        $sql .= " UNION ALL SELECT period_start, NULL, session_count, NULL FROM {$totals}
            WHERE period_type = %s AND period_start BETWEEN %s AND %s";
        array_push($params, $period, $first, $last);
    }
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT period_start, client_platform, MAX(session_count) AS sessions, MAX(hits) AS hits FROM ({$sql}) AS platforms
            GROUP BY period_start, client_platform ORDER BY period_start, client_platform IS NULL, client_platform",
            ...$params
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    $result = [];
    $last_period = null;
    foreach ($rows as $row) {
        // The legacy total comes last. Ignore it when raw or archived platform rows exist.
        if ($row->client_platform === null && $row->period_start === $last_period) {
            continue;
        }
        $last_period = $row->period_start;
        $code = hizliulasim_analytics_platform($row->client_platform);
        $result[] = [
            'date' => $period === 'month' ? substr($row->period_start, 0, 7) : $row->period_start,
            'code' => $code, 'label' => HIZLIULASIM_ANALYTICS_PLATFORMS[$code],
            'sessions' => (int) $row->sessions, 'hits' => $row->hits === null ? null : (int) $row->hits,
        ];
    }
    return $result;
}

function hizliulasim_analytics_platform_table(?array $rows, string $title): void {
    $since = (int) get_option(HIZLIULASIM_ANALYTICS_PLATFORM_OPTION);
    ?>
    <section class="hu-analytics-sources">
        <h3><?php echo esc_html($title); ?></h3>
        <?php if ($rows === null || !$since) : ?>
            <p><?php echo esc_html($rows === null ? 'Platform verileri alınamadı.' : 'İlk platform bildirimi bekleniyor.'); ?></p>
        </section>
        <?php return; endif;
        $start = (new DateTimeImmutable('@' . $since))->setTimezone(new DateTimeZone('Europe/Istanbul'));
        $counts = array_column($rows, null, 'code');
        $sessions = $hits = 0;
        $measured = count(array_filter($rows, static fn($row) => $row['hits'] !== null)) > 0;
        ?>
        <table class="widefat striped hu-analytics-table hu-platform-table" aria-label="<?php echo esc_attr($title); ?>">
            <thead><tr><th scope="col">Platform</th><th scope="col">Görüntüleme</th><th scope="col">Tekil oturum</th></tr></thead>
            <tbody>
            <?php foreach (['Web' => ['web', 'mobile'], 'Uygulama' => ['android', 'ios'], '' => ['']] as $group => $codes) :
                $group_hits = $group_sessions = 0;
                foreach ($codes as $code) :
                    $row = $counts[$code] ?? ['sessions' => 0, 'hits' => $measured ? 0 : null];
                    $group_sessions += $row['sessions'];
                    $group_hits += $row['hits'] ?? 0;
                    if ($code === '' && !$row['sessions']) continue;
                    ?>
                    <tr><th scope="row"><?php echo esc_html(HIZLIULASIM_ANALYTICS_PLATFORMS[$code]); ?></th>
                        <td><?php echo esc_html($row['hits'] === null ? '—' : number_format_i18n($row['hits'])); ?></td>
                        <td><?php echo esc_html(number_format_i18n($row['sessions'])); ?></td></tr>
                <?php endforeach;
                $sessions += $group_sessions;
                $hits += $group_hits;
                if ($group !== '') : ?>
                    <tr class="hu-platform-total"><th scope="row"><?php echo esc_html($group); ?> toplamı</th>
                        <td><?php echo esc_html($measured ? number_format_i18n($group_hits) : '—'); ?></td>
                        <td><?php echo esc_html(number_format_i18n($group_sessions)); ?></td></tr>
                <?php endif;
            endforeach; ?>
            </tbody>
            <tfoot><tr class="hu-platform-total"><th scope="row">Genel toplam</th>
                <td><?php echo esc_html($measured ? number_format_i18n($hits) : '—'); ?></td>
                <td><?php echo esc_html(number_format_i18n($sessions)); ?></td></tr></tfoot>
        </table>
        <p class="description">Her sayfa veya ekran açılışı bir görüntülemedir. Aynı oturum dönem içinde bir kez sayılır.
            Ölçüm <?php echo esc_html($start->format('d.m.Y H:i')); ?> itibarıyla başladı.
            Önceki görüntülemeler bilinmiyor. Platformu saptanamayan oturumlar “Belirlenemedi” satırında yer alır.</p>
    </section>
    <?php
}
