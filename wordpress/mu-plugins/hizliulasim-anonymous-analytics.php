<?php
/**
 * Plugin Name: Hızlı Ulaşım Analytics
 * Description: Hızlı Ulaşım için günlük anonim sayfa görüntülemelerini saklar.
 * Version: 1.0.0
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
    ?>
    <div class="wrap">
        <h1>Analytics</h1>
        <p>Günlük toplam sayfa görüntülemeleri Türkiye saatine göre gösterilir.</p>
        <?php if (hizliulasim_analytics_secret() === '') : ?>
            <div class="notice notice-warning inline"><p>Web sayacı bağlantısı henüz yapılandırılmadı.</p></div>
        <?php endif; ?>
        <?php if ($rows === null) : ?>
            <div class="notice notice-error inline"><p>Görüntüleme sayıları şu anda alınamıyor.</p></div>
        <?php else : ?>
            <h2>Bugün</h2>
            <?php $today_count = isset($rows[0]) && $rows[0]->view_date === $today_key ? (int) $rows[0]->view_count : 0; ?>
            <p><strong><?php echo esc_html(number_format_i18n($today_count)); ?></strong> sayfa görüntülemesi</p>

            <h2>Son 30 gün</h2>
            <?php if ($rows === []) : ?>
                <p>Henüz görüntüleme kaydedilmedi.</p>
            <?php else : ?>
                <table class="widefat striped">
                    <thead><tr><th scope="col">Tarih</th><th scope="col">Sayfa görüntülemeleri</th></tr></thead>
                    <tbody>
                        <?php foreach ($rows as $row) : ?>
                            <tr>
                                <td><?php echo esc_html((new DateTimeImmutable($row->view_date, $today->getTimezone()))->format('d.m.Y')); ?></td>
                                <td><?php echo esc_html(number_format_i18n((int) $row->view_count)); ?></td>
                            </tr>
                        <?php endforeach; ?>
                    </tbody>
                </table>
            <?php endif; ?>
        <?php endif; ?>
    </div>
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
