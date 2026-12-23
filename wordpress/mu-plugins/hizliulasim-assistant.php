<?php
/**
 * Plugin Name: Hızlı Ulaşım Asistan İstatistikleri
 * Description: Analytics panelinde tekil oturumları, sık sorulanları ve yanıtsız soruları gösterir.
 * Version: 1.1.0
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
    register_rest_route('hizliulasim/v1', '/analytics/assistant-question', [
        'methods' => WP_REST_Server::CREATABLE,
        'permission_callback' => 'hizliulasim_analytics_authorize',
        'callback' => 'hu_question_record',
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
    hu_question_panel($today, $day);
    echo '</section>';
});

function hu_question_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hu_assistant_questions';
}

function hu_question_install(): bool {
    global $wpdb;
    if (get_option('hu_question_schema') === '1') return true;
    $table = hu_question_table();
    if ($wpdb->query("CREATE TABLE IF NOT EXISTS {$table} (
        view_date date NOT NULL,
        question varchar(150) NOT NULL,
        result varchar(16) CHARACTER SET ascii NOT NULL,
        hits bigint unsigned NOT NULL DEFAULT 0,
        PRIMARY KEY (view_date, question, result)
    ) " . $wpdb->get_charset_collate()) === false) return false;
    update_option('hu_question_schema', '1', false);
    return true;
}

function hu_question_reasons(): array {
    return [
        'unknown' => 'Eşleşme bulunamadı',
        'empty' => 'Sonuç yok',
        'unsupported' => 'Bilgi desteklenmiyor',
        'location' => 'Konum alınamadı',
        'login' => 'Giriş gerekiyor',
        'error' => 'Veri alınamadı',
        'timeout' => 'Zaman aşımı',
    ];
}

// The authenticated proxy builds titles from a fixed dictionary. Never store a request body or visitor token.
function hu_question_record(WP_REST_Request $request) {
    global $wpdb;
    $json = $request->get_json_params();
    $title = $json['question'] ?? null;
    $status = $json['result'] ?? null;
    if (!is_array($json) || count($json) !== 2 || !is_string($title) || !is_string($status)
        || !preg_match('/^[\p{L}0-9 ·’\/?-]{1,150}$/uD', $title)
        || !in_array($status, array_merge(['ok','clarify'], array_keys(hu_question_reasons())), true)
        || hizliulasim_analytics_is_bot_event($request)) {
        return new WP_Error('hu_question_invalid', 'Geçersiz soru özeti.', ['status'=>400]);
    }
    if (!hu_question_install()) return new WP_Error('hu_question_storage', 'Rapor açılamadı.', ['status'=>503]);
    $table = hu_question_table();
    $written = $wpdb->query($wpdb->prepare(
        "INSERT INTO {$table} (view_date, question, result, hits) VALUES (%s, %s, %s, 1)
         ON DUPLICATE KEY UPDATE hits = hits + 1",
        hizliulasim_analytics_today()->format('Y-m-d'), $title, $status
    ));
    if ($written === false) return new WP_Error('hu_question_write', 'Sayılamadı.', ['status'=>503]);
    return new WP_REST_Response(null, 204, ['Cache-Control'=>'no-store']);
}

add_action('hizliulasim_analytics_cleanup_details', static function () {
    global $wpdb;
    if (!function_exists('hizliulasim_analytics_today') || get_option('hu_question_schema') !== '1') return;
    $table = hu_question_table();
    $wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE view_date < %s",
        hizliulasim_analytics_today()->modify('-29 days')->format('Y-m-d')));
});

function hu_question_report(string $from, string $to): ?array {
    global $wpdb;
    $table = hu_question_table();
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT question, result, SUM(hits) AS total FROM {$table}
         WHERE view_date BETWEEN %s AND %s GROUP BY question, result ORDER BY total DESC, question, result",
        $from, $to
    ), ARRAY_A);
    if ($wpdb->last_error || !is_array($rows)) return null;
    $popular = $missing = $reasons = [];
    $counts = ['ok'=>0, 'clarify'=>0, 'missing'=>0];
    $labels = hu_question_reasons();
    foreach ($rows as $row) {
        $q = $row['question'];
        $n = (int)$row['total'];
        $status = $row['result'];
        $popular[$q] = ($popular[$q] ?? 0) + $n;
        if (isset($labels[$status])) {
            $missing[$q] = ($missing[$q] ?? 0) + $n;
            $reasons[$q][] = $labels[$status] . ' (' . number_format_i18n($n) . ')';
            $counts['missing'] += $n;
        } else {
            $counts[$status] += $n;
        }
    }
    arsort($popular, SORT_NUMERIC);
    arsort($missing, SORT_NUMERIC);
    return compact('popular', 'missing', 'reasons', 'counts');
}

function hu_question_panel(DateTimeImmutable $today, string $day): void {
    $range = $_GET['hu_range'] ?? '7';
    if (!in_array($range, ['1','7','30'], true)) $range = '7';
    $end = $today->format('Y-m-d');
    $from = $range === '1' ? $day : $today->modify($range === '7' ? '-6 days' : '-29 days')->format('Y-m-d');
    $report = hu_question_install() ? hu_question_report($from, $range === '1' ? $day : $end) : null;
    echo '<div id="hu-questions" style="border-top:1px solid #e1e5eb;margin-top:14px;padding-top:12px">';
    echo '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="margin:0 12px 0 0">Asistan soruları</h3>';
    $date = $day === $end ? 'Bugün' : implode('.',array_reverse(explode('-', $day)));
    foreach (['1'=>$date, '7'=>'Son 7 gün', '30'=>'Son 30 gün'] as $value=>$label) {
        $active = (string)$value === $range;
        echo '<a class="button button-small' . ($active ? ' button-primary" aria-current="true' : '') . '" href="' .
            esc_url(add_query_arg('hu_range', $value)) . '#hu-questions">' . esc_html($label) . '</a>';
    }
    echo '</div>';
    if ($report === null) {
        echo '<p>Soru istatistikleri alınamadı.</p>';
    } else {
        $counts = $report['counts'];
        echo '<p style="display:flex;gap:20px;flex-wrap:wrap">';
        foreach (['Toplam soru'=>array_sum($counts),'Yanıt verilen'=>$counts['ok'],'Ek bilgi istendi'=>$counts['clarify'],'Yanıtsız'=>$counts['missing']] as $label=>$value) {
            echo '<span>' . esc_html($label) . ' <strong>' . esc_html(number_format_i18n($value)) . '</strong></span>';
        }
        echo '</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:16px">';
        foreach (['popular'=>'En çok sorulanlar','missing'=>'Yanıtsız kalan sorular'] as $key=>$heading) {
            echo '<div><h4 style="margin:0 0 8px">' . esc_html($heading) . '</h4>';
            if (!$report[$key]) {
                echo '<p>' . ($key === 'popular' ? 'Bu dönemde henüz soru kaydı yok.' : 'Bu dönemde yanıtsız soru yok.') . '</p></div>';
                continue;
            }
            echo '<div style="max-height:300px;overflow:auto"><table class="widefat striped"><thead><tr><th>Soru özeti</th><th style="width:64px;text-align:right">Adet</th></tr></thead><tbody>';
            foreach ($report[$key] as $title=>$count) {
                echo '<tr><td>' . esc_html($title);
                if ($key === 'missing') echo '<br><small>' . esc_html(implode(' · ', $report['reasons'][$title])) . '</small>';
                echo '</td><td style="text-align:right"><strong>' . esc_html(number_format_i18n($count)) . '</strong></td></tr>';
            }
            echo '</tbody></table></div></div>';
        }
        echo '</div>';
    }
    echo '<p class="description">Benzer sorular aynı başlıkta toplanır. Her tamamlanan soru bir kez sayılır. Ek bilgi istenenler yanıtsız sayılmaz. Sonuçlar asistanın yanıt türüne göre belirlenir.</p></div>';
}
