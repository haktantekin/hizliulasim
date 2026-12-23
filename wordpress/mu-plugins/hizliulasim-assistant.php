<?php
/**
 * Plugin Name: Hızlı Ulaşım Asistan İstatistikleri
 * Description: Analytics ziyaretçi panelinde soru gönderen tekil oturumları gösterir.
 * Version: 1.0.0
 */
defined('ABSPATH') || exit;

function hu_chat_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hu_assistant_sessions';
}

function hu_chat_install(): bool {
    global $wpdb;
    if (get_option('hu_assistant_schema') === '1') return true;
    $table = hu_chat_table();
    $ok = $wpdb->query("CREATE TABLE IF NOT EXISTS {$table} (
        view_date date NOT NULL,
        tab_hash char(64) CHARACTER SET ascii NOT NULL,
        PRIMARY KEY (view_date, tab_hash)
    ) " . $wpdb->get_charset_collate());
    if ($ok === false) return false;
    update_option('hu_assistant_schema', '1', false);
    return true;
}

add_action('rest_api_init', static function () {
    if (!function_exists('hizliulasim_analytics_authorize')) return;
    register_rest_route('hizliulasim/v1', '/analytics/assistant', [
        'methods' => WP_REST_Server::CREATABLE,
        'permission_callback' => 'hizliulasim_analytics_authorize',
        'callback' => 'hu_chat_record',
    ]);
});

function hu_chat_record(WP_REST_Request $request) {
    global $wpdb;
    $token = hizliulasim_analytics_request_tab($request);
    if (!$token || $request->get_body() !== '' || hizliulasim_analytics_is_bot_event($request)) {
        return new WP_Error('hu_chat_invalid', 'Geçersiz istek.', ['status' => 400]);
    }
    if (!hu_chat_install()) return new WP_Error('hu_chat_storage', 'Kayıt açılamadı.', ['status' => 503]);
    $table = hu_chat_table();
    $result = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$table} (view_date, tab_hash) VALUES (%s, %s) ON DUPLICATE KEY UPDATE tab_hash = VALUES(tab_hash)",
        hizliulasim_analytics_today()->format('Y-m-d'), hash('sha256', $token)
    ));
    if ($result === false) return new WP_Error('hu_chat_write', 'Kayıt yapılamadı.', ['status' => 503]);
    return new WP_REST_Response(null, 204, ['Cache-Control' => 'no-store']);
}

function hu_chat_counts(DateTimeImmutable $today, string $day): ?array {
    global $wpdb;
    $table = hu_chat_table();
    // Match the site marker at read time so a later traffic verdict applies retroactively.
    $pages = hizliulasim_analytics_visitor_pages_sql();
    $first = $today->modify('-29 days')->format('Y-m-d');
    $end = $today->format('Y-m-d');
    $wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE view_date < %s LIMIT 5000", $first));
    return $wpdb->get_row($wpdb->prepare(
        "SELECT COUNT(DISTINCT CASE WHEN c.view_date = %s THEN c.tab_hash END) AS selected_day,
         COUNT(DISTINCT CASE WHEN c.view_date >= %s THEN c.tab_hash END) AS week_total,
         COUNT(DISTINCT c.tab_hash) AS month_total
         FROM {$table} c JOIN (SELECT view_date, tab_hash FROM {$pages}
              WHERE page_path = '' AND view_date BETWEEN %s AND %s) AS eligible
         ON c.view_date = eligible.view_date AND c.tab_hash = eligible.tab_hash
         WHERE c.view_date BETWEEN %s AND %s",
        $day, $today->modify('-6 days')->format('Y-m-d'), $first, $end, $first, $end
    ), ARRAY_A);
}

add_action('admin_notices', static function () {
    if (($_GET['page'] ?? '') !== 'hizliulasim-analytics' || ($_GET['analytics_view'] ?? '') === 'bots'
        || !current_user_can('manage_options') || !function_exists('hizliulasim_analytics_visitor_pages_sql')) return;
    $today = hizliulasim_analytics_today();
    $day = $_GET['analytics_day'] ?? '';
    if (!is_string($day) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $day)
        || $day < $today->modify('-29 days')->format('Y-m-d') || $day > $today->format('Y-m-d')) {
        $day = $today->format('Y-m-d');
    }
    $counts = hu_chat_install() ? hu_chat_counts($today, $day) : null;
    echo '<section style="margin:16px 20px 0 0;padding:14px 18px;background:white;border:1px solid #ccd5df;border-left:4px solid #f26101;border-radius:8px">';
    echo '<h2 style="margin:0 0 12px">Ulaşım asistanını deneyen tekil oturumlar</h2>';
    if ($counts === null) {
        echo '<p>Asistan istatistikleri şu anda alınamıyor.</p>';
    } else {
        $label = $day === $today->format('Y-m-d') ? 'Bugün' : implode('.', array_reverse(explode('-', $day)));
        echo '<div style="display:flex;gap:32px;flex-wrap:wrap">';
        foreach ([$label => 'selected_day', 'Son 7 gün' => 'week_total', 'Son 30 gün' => 'month_total'] as $name => $key) {
            echo '<div>' . esc_html($name) . ' <strong style="font-size:20px">' .
                esc_html(number_format_i18n((int) $counts[$key])) . '</strong></div>';
        }
        echo '</div><p class="description">En az bir soru gönderen ziyaretçi oturumları her dönemde bir kez sayılır. Yalnızca pencereyi açanlar sayılmaz. Mesaj ve konum kaydedilmez.</p>';
    }
    echo '</section>';
});
