<?php
/**
 * Plugin Name: Hızlı Ulaşım Analytics
 * Description: Hızlı Ulaşım için günlük ve anlık anonim sayfa görüntülemelerini gösterir.
 * Version: 1.2.0
 */

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_SCHEMA_OPTION = 'hizliulasim_analytics_schema_version';
const HIZLIULASIM_ANALYTICS_SCHEMA_VERSION = '2';
const HIZLIULASIM_ANALYTICS_REALTIME_MINUTES = 30;

function hizliulasim_analytics_secret(): string {
    $dedicated = trim((string) (defined('HIZLIULASIM_ANONYMOUS_ANALYTICS_SECRET')
        ? HIZLIULASIM_ANONYMOUS_ANALYTICS_SECRET
        : getenv('ANONYMOUS_ANALYTICS_SECRET')));
    if ($dedicated !== '') {
        return $dedicated;
    }

    $revalidation = trim((string) (defined('HIZLIULASIM_REVALIDATE_SECRET')
        ? HIZLIULASIM_REVALIDATE_SECRET
        : get_option('hizliulasim_revalidate_secret', '')));

    return $revalidation === '' ? '' : hash_hmac('sha256', 'hizliulasim/analytics/page-view/v1', $revalidation);
}

function hizliulasim_analytics_today(): DateTimeImmutable {
    return new DateTimeImmutable('today', new DateTimeZone('Europe/Istanbul'));
}

function hizliulasim_analytics_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_daily_page_views';
}

function hizliulasim_analytics_minute_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_realtime_page_views';
}

function hizliulasim_analytics_install(): bool {
    global $wpdb;

    $version = get_option(HIZLIULASIM_ANALYTICS_SCHEMA_OPTION);
    if ($version === HIZLIULASIM_ANALYTICS_SCHEMA_VERSION) {
        return true;
    }

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();

    if ($version !== '1') {
        $table = hizliulasim_analytics_table();
        dbDelta("CREATE TABLE {$table} (
            view_date date NOT NULL,
            view_count bigint unsigned NOT NULL DEFAULT 0,
            PRIMARY KEY  (view_date)
        ) {$charset};");

        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
            return false;
        }
    }

    $minute_table = hizliulasim_analytics_minute_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        dbDelta("CREATE TABLE {$minute_table} (
            slot tinyint unsigned NOT NULL,
            epoch_minute bigint unsigned NOT NULL,
            view_count bigint unsigned NOT NULL DEFAULT 0,
            PRIMARY KEY  (slot)
        ) {$charset};");

        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($minute_table))) === $minute_table) {
            update_option(HIZLIULASIM_ANALYTICS_SCHEMA_OPTION, HIZLIULASIM_ANALYTICS_SCHEMA_VERSION, false);
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    // Daily reporting remains available while the new minute table is being installed.
    return true;
}

function hizliulasim_analytics_authorize(WP_REST_Request $request) {
    $secret = hizliulasim_analytics_secret();
    if ($secret === '') {
        return new WP_Error('analytics_unavailable', 'Görüntüleme sayacı kullanılamıyor.', ['status' => 503]);
    }

    $provided = $request->get_header('x-hizliulasim-analytics-key');
    if (!is_string($provided) || !hash_equals($secret, $provided)) {
        return new WP_Error('analytics_forbidden', 'Bu işlem için yetki gerekli.', ['status' => 403]);
    }

    return true;
}

function hizliulasim_analytics_increment(WP_REST_Request $request) {
    global $wpdb;

    if ($request->get_body() !== '') {
        return new WP_Error('analytics_bad_request', 'Görüntüleme bildirimi boş olmalıdır.', ['status' => 400]);
    }

    if (!hizliulasim_analytics_install()) {
        return new WP_Error('analytics_unavailable', 'Görüntüleme sayacı kullanılamıyor.', ['status' => 503]);
    }

    $now = new DateTimeImmutable('now', new DateTimeZone('Europe/Istanbul'));
    $table = hizliulasim_analytics_table();
    $day = $now->format('Y-m-d');
    $updated = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$table} (view_date, view_count) VALUES (%s, 1)
        ON DUPLICATE KEY UPDATE view_count = view_count + 1",
        $day
    ));

    if ($updated === false) {
        return new WP_Error('analytics_unavailable', 'Görüntüleme sayacı kullanılamıyor.', ['status' => 503]);
    }

    if (get_option(HIZLIULASIM_ANALYTICS_SCHEMA_OPTION) === HIZLIULASIM_ANALYTICS_SCHEMA_VERSION) {
        $minute = intdiv($now->getTimestamp(), 60);
        $minute_table = hizliulasim_analytics_minute_table();
        $was_suppressed = $wpdb->suppress_errors();
        try {
            $wpdb->query($wpdb->prepare(
                "INSERT INTO {$minute_table} (slot, epoch_minute, view_count) VALUES (%d, %d, 1)
                ON DUPLICATE KEY UPDATE view_count = CASE
                    WHEN epoch_minute = %d THEN view_count + 1
                    WHEN epoch_minute < %d THEN 1
                    ELSE view_count
                END,
                epoch_minute = GREATEST(epoch_minute, %d)",
                $minute % HIZLIULASIM_ANALYTICS_REALTIME_MINUTES,
                $minute,
                $minute,
                $minute,
                $minute
            ));
        } finally {
            $wpdb->suppress_errors($was_suppressed);
        }
    }

    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/analytics/page-view', [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => 'hizliulasim_analytics_increment',
        'permission_callback' => 'hizliulasim_analytics_authorize',
    ]);
});

/** @return array{views: int, minutes: list<int>}|WP_Error */
function hizliulasim_analytics_realtime(): array|WP_Error {
    global $wpdb;

    if (!hizliulasim_analytics_install()
        || get_option(HIZLIULASIM_ANALYTICS_SCHEMA_OPTION) !== HIZLIULASIM_ANALYTICS_SCHEMA_VERSION) {
        return new WP_Error('analytics_realtime_unavailable', 'Anlık görüntülemeler şu anda alınamıyor.', ['status' => 503]);
    }

    $minute_table = hizliulasim_analytics_minute_table();
    $current_minute = intdiv(time(), 60);
    $first_minute = $current_minute - HIZLIULASIM_ANALYTICS_REALTIME_MINUTES + 1;
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT epoch_minute, view_count FROM {$minute_table}
            WHERE epoch_minute BETWEEN %d AND %d ORDER BY epoch_minute ASC",
            $first_minute,
            $current_minute
        ));
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    if (!is_array($rows) || $wpdb->last_error !== '') {
        return new WP_Error('analytics_realtime_unavailable', 'Anlık görüntülemeler şu anda alınamıyor.', ['status' => 503]);
    }

    $minutes = array_fill(0, HIZLIULASIM_ANALYTICS_REALTIME_MINUTES, 0);
    foreach ($rows as $row) {
        $minutes[(int) $row->epoch_minute - $first_minute] = (int) $row->view_count;
    }

    return ['views' => array_sum($minutes), 'minutes' => $minutes];
}

function hizliulasim_analytics_daily_series(DateTimeImmutable $today, array $rows): array {
    $counts = array_column($rows, 'view_count', 'view_date');
    $series = [];
    for ($offset = 29; $offset >= 0; $offset--) {
        $date = $today->modify("-{$offset} days");
        $count = $counts[$date->format('Y-m-d')] ?? null;
        $series[] = ['date' => $date, 'count' => $count === null ? null : (int) $count];
    }
    return $series;
}

function hizliulasim_analytics_admin_page(): void {
    if (!current_user_can('manage_options')) {
        return;
    }

    global $wpdb;
    $today = hizliulasim_analytics_today();
    $today_key = $today->format('Y-m-d');
    $rows = null;

    if (hizliulasim_analytics_install()) {
        $table = hizliulasim_analytics_table();
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT view_date, view_count FROM {$table}
            WHERE view_date BETWEEN %s AND %s ORDER BY view_date DESC",
            $today->modify('-29 days')->format('Y-m-d'),
            $today_key
        ));
        if ($wpdb->last_error !== '') {
            $rows = null;
        }
    }

    $series = $rows === null ? [] : hizliulasim_analytics_daily_series($today, $rows);
    $daily_counts = array_column($series, 'count');
    $realtime = hizliulasim_analytics_realtime();
    $realtime_available = !is_wp_error($realtime);
    $realtime_fallback = 'Son 30 dakikanın görüntülemeleri şu anda alınamıyor.';
    $realtime_minutes = $realtime_available ? $realtime['minutes'] : [];
    $realtime_peak = max([1, ...$realtime_minutes]);
    ?>
    <style>
        .hu-analytics-dashboard { max-width: 1140px; }
        .hu-analytics-metrics { display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .hu-analytics-metric, .hu-analytics-views { background: #fff; border: 1px solid #dcdcde; border-radius: 8px; padding: 16px 20px; }
        .hu-analytics-metric h3, .hu-analytics-views > h2 { margin: 0 0 8px; }
        .hu-analytics-metric-value { font-size: 28px; font-weight: 600; line-height: 1.2; margin: 0; }
        .hu-analytics-metric p:last-child, .hu-analytics-views p:last-child { margin-bottom: 0; }
        .hu-analytics-views { margin-top: 16px; }
        .hu-analytics-figure { margin: 14px 0 0; }
        .hu-analytics-plot { display: grid; gap: 0 6px; grid-template-columns: max-content minmax(0, 1fr); }
        .hu-analytics-scale { color: #50575e; display: flex; flex-direction: column; justify-content: space-between; text-align: right; }
        .hu-analytics-graph { align-items: end; background: linear-gradient(to top, #f6f7f7 1px, transparent 1px) 0 0 / 100% 25%; border-bottom: 1px solid #c3c4c7; display: grid; gap: clamp(2px, .5vw, 8px); grid-template-columns: repeat(30, minmax(0, 1fr)); height: 136px; }
        .hu-analytics-bar { background: var(--wp-admin-theme-color, #2271b1); border-radius: 3px 3px 0 0; display: block; height: max(3px, var(--bar-height)); }
        .hu-analytics-bar.is-empty { background: #a7aaad; }
        .hu-analytics-dates { color: #50575e; display: flex; grid-column: 2; justify-content: space-between; margin-top: 4px; }
        .hu-analytics-spark { gap: 2px; height: 30px; margin-top: 8px; }
        .hu-analytics-spark[hidden] { display: none; }
        .hu-analytics-table { margin-top: 14px; }
        .hu-analytics-table summary { cursor: pointer; }
        .hu-analytics-table table { margin-top: 7px; }
        @media (max-width: 720px) { .hu-analytics-metrics { grid-template-columns: minmax(0, 1fr); } }
    </style>
    <div class="wrap hu-analytics-dashboard">
        <h1>Analytics</h1>
        <section aria-labelledby="hu-analytics-overview-heading">
            <h2 id="hu-analytics-overview-heading">Kaydedilen sayfa görüntülemeleri</h2>
            <p class="description">7 ve 30 günlük toplamlar bugünü içerir. Gün sınırı Türkiye saatine göre belirlenir.</p>
            <div class="hu-analytics-metrics">
                <article class="hu-analytics-metric">
                    <h3>Son 7 gün</h3>
                    <p class="hu-analytics-metric-value"><?php echo $rows === null ? '—' : esc_html(number_format_i18n(array_sum(array_slice($daily_counts, -7)))); ?></p>
                </article>
                <article class="hu-analytics-metric">
                    <h3>Son 30 gün</h3>
                    <p class="hu-analytics-metric-value"><?php echo $rows === null ? '—' : esc_html(number_format_i18n(array_sum($daily_counts))); ?></p>
                </article>
                <article class="hu-analytics-metric" id="hu-analytics-realtime"
                    data-ajax-url="<?php echo esc_url(admin_url('admin-ajax.php')); ?>"
                    data-nonce="<?php echo esc_attr(wp_create_nonce('hizliulasim_analytics_realtime')); ?>"
                    data-error="<?php echo esc_attr($realtime_fallback); ?>">
                    <h3>Son 30 dakika</h3>
                    <p class="hu-analytics-metric-value" data-views><?php echo $realtime_available ? esc_html(number_format_i18n($realtime['views'])) : '—'; ?></p>
                    <div class="hu-analytics-graph hu-analytics-spark" data-spark aria-hidden="true"<?php echo $realtime_available ? '' : ' hidden'; ?>>
                        <?php for ($index = 0; $index < 30; $index++) : ?>
                            <?php $views = $realtime_minutes[$index] ?? 0; ?>
                            <span class="hu-analytics-bar" style="--bar-height: <?php echo esc_attr((string) round(100 * $views / $realtime_peak, 2)); ?>%"<?php if ($realtime_available) : ?>
                                title="<?php echo esc_attr(sprintf('%d dk önce · %s görüntüleme', 29 - $index, number_format_i18n($views))); ?>"<?php endif; ?>></span>
                        <?php endfor; ?>
                    </div>
                    <p role="status" class="description" data-status<?php echo $realtime_available ? ' hidden' : ''; ?>><?php echo $realtime_available ? '' : esc_html($realtime_fallback); ?></p>
                </article>
            </div>
        </section>

        <?php if (hizliulasim_analytics_secret() === '') : ?>
            <div class="notice notice-warning inline"><p>Web sayacı bağlantısı henüz yapılandırılmadı.</p></div>
        <?php endif; ?>
        <?php if ($rows === null) : ?>
            <div class="notice notice-error inline"><p>Görüntüleme sayıları şu anda alınamıyor.</p></div>
        <?php else : ?>
            <?php
            $today_count = $series[29]['count'];
            $peak = max([1, ...$daily_counts]);
            ?>
            <section class="hu-analytics-views" aria-labelledby="hu-analytics-views-heading">
                <h2 id="hu-analytics-views-heading">Sayfa görüntülemeleri</h2>
                <h2>Bugün</h2>
                <p><strong><?php echo esc_html(number_format_i18n($today_count ?? 0)); ?></strong> sayfa görüntülemesi</p>
                <?php if ($today_count === null) : ?>
                    <p class="description">Bugün için henüz kayıt yok.</p>
                <?php endif; ?>

                <h2>Son 30 gün</h2>
                <figure class="hu-analytics-figure">
                    <div class="hu-analytics-plot" aria-hidden="true">
                        <div class="hu-analytics-scale"><span><?php echo esc_html(number_format_i18n($peak)); ?></span><span>0</span></div>
                        <div class="hu-analytics-graph">
                            <?php foreach ($series as $point) : ?>
                                <span class="hu-analytics-bar<?php echo $point['count'] === null ? ' is-empty' : ''; ?>"
                                    style="--bar-height: <?php echo esc_attr((string) round(100 * ($point['count'] ?? 0) / $peak, 2)); ?>%"
                                    title="<?php echo esc_attr($point['date']->format('d.m.Y') . ' · ' . ($point['count'] === null ? 'Kayıt yok' : number_format_i18n($point['count']))); ?>"></span>
                            <?php endforeach; ?>
                        </div>
                        <div class="hu-analytics-dates">
                            <span><?php echo esc_html($series[0]['date']->format('d.m.Y')); ?></span>
                            <span><?php echo esc_html($today->format('d.m.Y')); ?></span>
                        </div>
                    </div>
                    <figcaption class="description">Gri işaretler o gün için kayıt bulunmadığını gösterir.</figcaption>
                </figure>
                <details class="hu-analytics-table">
                    <summary>Günlük görüntüleme tablosu</summary>
                    <table class="widefat striped">
                        <thead><tr><th scope="col">Tarih</th><th scope="col">Sayfa görüntülemeleri</th></tr></thead>
                        <tbody>
                            <?php foreach (array_reverse($series) as $point) : ?>
                                <tr>
                                    <td><?php echo esc_html($point['date']->format('d.m.Y')); ?></td>
                                    <td><?php echo $point['count'] === null ? 'Kayıt yok' : esc_html(number_format_i18n($point['count'])); ?></td>
                                </tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                </details>
            </section>
        <?php endif; ?>
    </div>
    <script>
        (() => {
            const card = document.getElementById('hu-analytics-realtime');
            const views = card.querySelector('[data-views]');
            const spark = card.querySelector('[data-spark]');
            const status = card.querySelector('[data-status]');
            const format = new Intl.NumberFormat('tr-TR');
            const refreshInterval = 30000;
            let lastRequest = Date.now();
            let pending = false;

            async function refresh() {
                const now = Date.now();
                if (document.hidden || pending || now - lastRequest < refreshInterval - 500) return;
                lastRequest = now;
                pending = true;
                try {
                    const response = await fetch(card.dataset.ajaxUrl, {
                        method: 'POST',
                        mode: 'same-origin',
                        credentials: 'same-origin',
                        signal: AbortSignal.timeout(15000),
                        body: new URLSearchParams({ action: 'hizliulasim_analytics_realtime', nonce: card.dataset.nonce }),
                    });
                    const result = await response.json();
                    const data = result.data;
                    if (!response.ok || result.success !== true || !data || !Number.isSafeInteger(data.views)
                        || data.views < 0 || !Array.isArray(data.minutes) || data.minutes.length !== 30
                        || data.minutes.some((count) => !Number.isSafeInteger(count) || count < 0)) {
                        throw new Error('Realtime unavailable');
                    }
                    views.textContent = format.format(data.views);
                    const peak = Math.max(1, ...data.minutes);
                    data.minutes.forEach((count, index) => {
                        const bar = spark.children[index];
                        bar.style.setProperty('--bar-height', `${100 * count / peak}%`);
                        bar.title = `${29 - index} dk önce · ${format.format(count)} görüntüleme`;
                    });
                    spark.hidden = false;
                    status.textContent = '';
                    status.hidden = true;
                } catch {
                    views.textContent = '—';
                    spark.hidden = true;
                    status.textContent = card.dataset.error;
                    status.hidden = false;
                } finally {
                    pending = false;
                }
            }

            window.setInterval(refresh, refreshInterval);
            document.addEventListener('visibilitychange', refresh);
        })();
    </script>
    <?php
}

add_action('admin_menu', static function () {
    add_menu_page(
        'Analytics',
        'Analytics',
        'manage_options',
        'hizliulasim-analytics',
        'hizliulasim_analytics_admin_page',
        'dashicons-chart-bar',
        33
    );
});

add_action('wp_ajax_hizliulasim_analytics_realtime', static function () {
    if (!current_user_can('manage_options') || !check_ajax_referer('hizliulasim_analytics_realtime', 'nonce', false)) {
        wp_send_json_error(['error' => 'forbidden'], 403);
        return;
    }

    $report = hizliulasim_analytics_realtime();
    if (is_wp_error($report)) {
        wp_send_json_error(['error' => 'analytics_unavailable'], 503);
        return;
    }

    wp_send_json_success($report);
});
