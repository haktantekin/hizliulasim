<?php
/**
 * Plugin Name: Hızlı Ulaşım Analytics
 * Description: Hızlı Ulaşım için günlük anonim sayfa görüntülemelerini ve GA4 raporlarını gösterir.
 * Version: 1.1.0
 */

if (!defined('ABSPATH')) {
    exit;
}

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

function hizliulasim_analytics_install(): bool {
    global $wpdb;

    $option = 'hizliulasim_analytics_schema_version';
    if (get_option($option) === '1') {
        return true;
    }

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $table = hizliulasim_analytics_table();
    $charset = $wpdb->get_charset_collate();

    dbDelta("CREATE TABLE {$table} (
        view_date date NOT NULL,
        view_count bigint unsigned NOT NULL DEFAULT 0,
        PRIMARY KEY  (view_date)
    ) {$charset};");

    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
        return false;
    }

    update_option($option, '1', false);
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

    $table = hizliulasim_analytics_table();
    $day = hizliulasim_analytics_today()->format('Y-m-d');
    $updated = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$table} (view_date, view_count) VALUES (%s, 1)
        ON DUPLICATE KEY UPDATE view_count = view_count + 1",
        $day
    ));

    if ($updated === false) {
        return new WP_Error('analytics_unavailable', 'Görüntüleme sayacı kullanılamıyor.', ['status' => 503]);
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

    $history = hizliulasim_analytics_get_report('history');
    $realtime = hizliulasim_analytics_get_report('realtime');
    $history_error = $history instanceof WP_Error ? $history->get_error_code() : '';
    $realtime_error = $realtime instanceof WP_Error ? $realtime->get_error_code() : '';
    $refresh_realtime = $realtime_error !== 'ga4_not_configured';
    $realtime_fallback = 'Canlı kullanıcı bilgisi şu anda alınamıyor.';
    $realtime_disconnected = 'Canlı kullanıcı sayısı için Google Analytics bağlantısı gerekli.';
    $realtime_message = $realtime_error === 'ga4_not_configured'
        ? $realtime_disconnected
        : ($realtime_error !== '' ? $realtime_fallback : '');
    $realtime_minutes = $realtime_error === '' ? $realtime['minutes'] : [];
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
        <section aria-labelledby="hu-analytics-users-heading">
            <h2 id="hu-analytics-users-heading">Tekil kullanıcılar</h2>
            <p class="description">7 ve 30 günlük toplamlar bugün hariç tamamlanmış günleri kapsar.</p>
            <div class="hu-analytics-metrics">
                <article class="hu-analytics-metric">
                    <h3>Son 7 gün</h3>
                    <p class="hu-analytics-metric-value"><?php echo $history_error === '' ? esc_html(number_format_i18n($history['users7d'])) : '—'; ?></p>
                </article>
                <article class="hu-analytics-metric">
                    <h3>Son 30 gün</h3>
                    <p class="hu-analytics-metric-value"><?php echo $history_error === '' ? esc_html(number_format_i18n($history['users30d'])) : '—'; ?></p>
                </article>
                <article class="hu-analytics-metric" id="hu-analytics-realtime"<?php if ($refresh_realtime) : ?>
                    data-ajax-url="<?php echo esc_url(admin_url('admin-ajax.php')); ?>"
                    data-nonce="<?php echo esc_attr(wp_create_nonce('hizliulasim_analytics_realtime')); ?>"
                    data-error="<?php echo esc_attr($realtime_fallback); ?>"
                    data-disconnected="<?php echo esc_attr($realtime_disconnected); ?>"<?php endif; ?>>
                    <h3>Canlı kullanıcılar</h3>
                    <p class="hu-analytics-metric-value" data-active><?php echo $realtime_error === '' ? esc_html(number_format_i18n($realtime['activeUsers'])) : '—'; ?></p>
                    <p>Son 30 dakikadaki tekil aktif kullanıcılar</p>
                    <?php if ($refresh_realtime) : ?>
                        <div class="hu-analytics-graph hu-analytics-spark" data-spark aria-hidden="true"<?php echo $realtime_minutes === [] ? ' hidden' : ''; ?>>
                            <?php for ($index = 0; $index < 30; $index++) : ?>
                                <?php $active = $realtime_minutes[$index] ?? 0; ?>
                                <span class="hu-analytics-bar" style="--bar-height: <?php echo esc_attr((string) round(100 * $active / $realtime_peak, 2)); ?>%"
                                    title="<?php echo esc_attr(sprintf('%d dk önce · %s aktif kullanıcı', 29 - $index, number_format_i18n($active))); ?>"></span>
                            <?php endfor; ?>
                        </div>
                    <?php endif; ?>
                    <p role="status" class="description" data-status<?php echo $realtime_message === '' ? ' hidden' : ''; ?>><?php echo esc_html($realtime_message); ?></p>
                </article>
            </div>
            <?php if ($history_error !== '') : ?>
                <p class="description"><?php echo $history_error === 'ga4_not_configured'
                    ? '7 ve 30 günlük kullanıcı toplamları için Google Analytics bağlantısı gerekli.'
                    : '7 ve 30 günlük kullanıcı toplamları şu anda alınamıyor.'; ?></p>
            <?php endif; ?>
        </section>

        <?php if (hizliulasim_analytics_secret() === '') : ?>
            <div class="notice notice-warning inline"><p>Web sayacı bağlantısı henüz yapılandırılmadı.</p></div>
        <?php endif; ?>
        <?php if ($rows === null) : ?>
            <div class="notice notice-error inline"><p>Görüntüleme sayıları şu anda alınamıyor.</p></div>
        <?php else : ?>
            <?php
            $series = hizliulasim_analytics_daily_series($today, $rows);
            $today_count = $series[29]['count'];
            $peak = max([1, ...array_column($series, 'count')]);
            ?>
            <section class="hu-analytics-views" aria-labelledby="hu-analytics-views-heading">
                <h2 id="hu-analytics-views-heading">Sayfa görüntülemeleri</h2>
                <p class="description">Günlük toplamlar Türkiye saatine göre gösterilir.</p>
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
    <?php if ($refresh_realtime) : ?>
        <script>
            (() => {
                const card = document.getElementById('hu-analytics-realtime');
                const active = card.querySelector('[data-active]');
                const spark = card.querySelector('[data-spark]');
                const status = card.querySelector('[data-status]');
                const format = new Intl.NumberFormat('tr-TR');
                const refreshInterval = 30000;
                let lastRequest = Date.now();
                let pending = false;
                let disconnected = false;

                async function refresh() {
                    const now = Date.now();
                    if (document.hidden || pending || disconnected || now - lastRequest < refreshInterval - 500) return;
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
                        disconnected = data?.error === 'ga4_not_configured';
                        if (!response.ok || result.success !== true || !data || !Number.isSafeInteger(data.activeUsers)
                            || data.activeUsers < 0 || !Array.isArray(data.minutes) || data.minutes.length !== 30
                            || data.minutes.some((count) => !Number.isSafeInteger(count) || count < 0)) {
                            throw new Error('Realtime unavailable');
                        }
                        active.textContent = format.format(data.activeUsers);
                        const peak = Math.max(1, ...data.minutes);
                        data.minutes.forEach((count, index) => {
                            const bar = spark.children[index];
                            bar.style.setProperty('--bar-height', `${100 * count / peak}%`);
                            bar.title = `${29 - index} dk önce · ${format.format(count)} aktif kullanıcı`;
                        });
                        spark.hidden = false;
                        status.textContent = '';
                        status.hidden = true;
                    } catch {
                        active.textContent = '—';
                        spark.hidden = true;
                        status.textContent = disconnected ? card.dataset.disconnected : card.dataset.error;
                        status.hidden = false;
                    } finally {
                        pending = false;
                    }
                }

                window.setInterval(refresh, refreshInterval);
                document.addEventListener('visibilitychange', refresh);
            })();
        </script>
    <?php endif; ?>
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

function hizliulasim_analytics_get_report(string $report) {
    $lifetimes = ['history' => 600, 'realtime' => 20];
    $secret = hizliulasim_analytics_secret();
    if (!isset($lifetimes[$report]) || $secret === '') {
        return new WP_Error('ga4_not_configured', 'GA4 rapor bağlantısı henüz yapılandırılmadı.');
    }

    $cache_key = 'hizliulasim_ga4_report_v1_' . $report;
    $cached = get_transient($cache_key);
    if (is_array($cached)) {
        return $cached;
    }

    $response = wp_safe_remote_get('https://hizliulasim.com/api/analytics/summary?report=' . $report, [
        'timeout' => 7,
        'redirection' => 0,
        'headers' => [
            'Accept' => 'application/json',
            'X-Hizliulasim-Analytics-Report-Key' => hash_hmac('sha256', 'hizliulasim/analytics/summary/v1', $secret),
        ],
    ]);
    if (is_wp_error($response)) {
        return new WP_Error('ga4_unavailable', 'GA4 verisi şu anda alınamıyor.');
    }

    $status = wp_remote_retrieve_response_code($response);
    $payload = json_decode(wp_remote_retrieve_body($response), true);
    if ($status === 503 && ($payload['error'] ?? null) === 'ga4_not_configured') {
        return new WP_Error('ga4_not_configured', 'GA4 rapor bağlantısı henüz yapılandırılmadı.');
    }
    if ($status !== 200 || !is_array($payload)) {
        return new WP_Error('ga4_unavailable', 'GA4 verisi şu anda alınamıyor.');
    }

    $fields = $report === 'history' ? ['users7d', 'users30d'] : ['activeUsers'];
    $data = [];
    foreach ($fields as $field) {
        $value = $payload[$field] ?? null;
        if (!is_int($value) || $value < 0) {
            return new WP_Error('ga4_unavailable', 'GA4 verisi şu anda alınamıyor.');
        }
        $data[$field] = $value;
    }

    if ($report === 'realtime') {
        $minutes = $payload['minutes'] ?? null;
        if (!is_array($minutes) || array_keys($minutes) !== range(0, 29)) {
            return new WP_Error('ga4_unavailable', 'GA4 verisi şu anda alınamıyor.');
        }
        foreach ($minutes as $value) {
            if (!is_int($value) || $value < 0) {
                return new WP_Error('ga4_unavailable', 'GA4 verisi şu anda alınamıyor.');
            }
        }
        $data['minutes'] = $minutes;
    }

    set_transient($cache_key, $data, $lifetimes[$report]);
    return $data;
}

add_action('wp_ajax_hizliulasim_analytics_realtime', static function () {
    if (!current_user_can('manage_options') || !check_ajax_referer('hizliulasim_analytics_realtime', 'nonce', false)) {
        wp_send_json_error(['error' => 'forbidden'], 403);
        return;
    }

    $report = hizliulasim_analytics_get_report('realtime');
    if (is_wp_error($report)) {
        $code = $report->get_error_code();
        wp_send_json_error(['error' => $code], $code === 'ga4_not_configured' ? 503 : 502);
        return;
    }

    wp_send_json_success($report);
});
