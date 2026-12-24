<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION = 'hizliulasim_analytics_bot_schema_version';
const HIZLIULASIM_ANALYTICS_BOTS = [
    'googlebot' => 'Googlebot',
    'google' => 'Diğer Google botları',
    'bing' => 'Bing',
    'yandex' => 'Yandex',
    'openai' => 'OpenAI (eski toplam)',
    'gptbot' => 'GPTBot · eğitim',
    'oai_search' => 'OAI-SearchBot · arama',
    'chatgpt_user' => 'ChatGPT-User · kullanıcı isteği',
    'claude_search' => 'Claude-SearchBot · arama',
    'claude_user' => 'Claude-User · kullanıcı isteği',
    'claude_agent' => 'Claude-Agent · tarayıcı',
    'claudebot' => 'ClaudeBot · eğitim',
    'claude_legacy' => 'Claude-Web / anthropic-ai',
    'perplexitybot' => 'PerplexityBot · arama',
    'perplexity_user' => 'Perplexity-User · kullanıcı isteği',
    'gemini_notebook' => 'Gemini Notebook · kullanıcı isteği',
    'google_agent' => 'Google-Agent · ürün belirsiz',
    'other_search' => 'Diğer arama motorları',
    'ai' => 'Diğer yapay zekâ botları',
    'preview' => 'Bağlantı önizlemeleri',
    'seo' => 'SEO botları',
    'other' => 'Diğer botlar',
];

function hizliulasim_analytics_bot_table(): string {
    global $wpdb;
    return $wpdb->prefix . 'hizliulasim_analytics_bots';
}

function hizliulasim_analytics_bot_path(?string $raw): ?string {
    $path = hizliulasim_analytics_public_path($raw);
    if ($raw === '/llms.txt') {
        $path = $raw;
    } elseif (is_string($raw) && strlen($raw) <= 240 && str_ends_with($raw, '.md')) {
        $base = hizliulasim_analytics_public_path(substr($raw, 0, -3));
        if ($base && preg_match('~^/(?:ulasim-rehberi|yuruyus-rotalari|saat-bilgileri|ne-kadar-yakar|otobus-hatlari|minibus-hatlari|rayli-sistemler)/~', $base)) {
            $path = $base . '.md';
        }
    }
    return $path;
}

// Reject both generations of bot headers on the visitor endpoints before any write.
function hizliulasim_analytics_is_bot_event(WP_REST_Request $request): bool {
    return $request->get_header('x-hizliulasim-analytics-bot') !== null
        || $request->get_header('x-hizliulasim-analytics-agent') !== null;
}

function hizliulasim_analytics_record_bot(WP_REST_Request $request): WP_REST_Response|WP_Error {
    $bot = $request->get_header('x-hizliulasim-analytics-agent')
        ?? $request->get_header('x-hizliulasim-analytics-bot');
    $path = hizliulasim_analytics_bot_path($request->get_header('x-hizliulasim-analytics-path'));
    if ($request->get_body() !== '' || !is_string($bot) || !isset(HIZLIULASIM_ANALYTICS_BOTS[$bot]) || $path === null) {
        return new WP_Error('analytics_bad_request', 'Geçersiz bot bildirimi.', ['status' => 400]);
    }

    if (!hizliulasim_analytics_track_bot($bot, $path)) {
        return new WP_Error('analytics_bot_unavailable', 'Bot sayacı kullanılamıyor.', ['status' => 503]);
    }

    $response = new WP_REST_Response(null, 204);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

function hizliulasim_analytics_track_bot(string $bot, string $path): bool {
    global $wpdb;

    // A bot contributes only to its own daily request bucket, never to a visitor session.
    $now = new DateTimeImmutable('now', new DateTimeZone('Europe/Istanbul'));
    $table = hizliulasim_analytics_bot_table();
    if (!hizliulasim_analytics_install_archive_table(
        HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION,
        $table,
        "\n            view_date date NOT NULL,
            bot varchar(16) CHARACTER SET ascii NOT NULL,
            page_path varchar(240) CHARACTER SET ascii NOT NULL,
            request_count bigint unsigned NOT NULL,
            last_seen bigint unsigned NOT NULL,
            PRIMARY KEY  (view_date,bot,page_path),
            KEY last_seen (last_seen)\n        "
    )) {
        return false;
    }

    $was_suppressed = $wpdb->suppress_errors();
    try {
        return $wpdb->query($wpdb->prepare(
            "INSERT INTO {$table} (view_date, bot, page_path, request_count, last_seen) VALUES (%s, %s, %s, 1, %d)
            ON DUPLICATE KEY UPDATE request_count = request_count + 1, last_seen = GREATEST(last_seen, VALUES(last_seen))",
            $now->format('Y-m-d'), $bot, $path, $now->getTimestamp()
        )) !== false;
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }
}

/** @return array{bots: list<array{label: string, requests: int}>, pages: list<array{path: string, requests: int}>}|null */
function hizliulasim_analytics_bot_report(string $day): ?array {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION) !== '1') {
        return ['bots' => [], 'pages' => []];
    }
    $table = hizliulasim_analytics_bot_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        $bots = $wpdb->get_results($wpdb->prepare(
            "SELECT bot, SUM(request_count) AS requests FROM {$table}
            WHERE view_date = %s GROUP BY bot ORDER BY requests DESC, bot ASC",
            $day
        ));
        if (!is_array($bots) || $wpdb->last_error !== '') {
            return null;
        }
        $pages = $wpdb->get_results($wpdb->prepare(
            "SELECT page_path, SUM(request_count) AS requests FROM {$table}
            WHERE view_date = %s GROUP BY page_path ORDER BY requests DESC, page_path ASC LIMIT 10",
            $day
        ));
        if (!is_array($pages) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    return [
        'bots' => array_map(static fn ($row) => [
            'label' => HIZLIULASIM_ANALYTICS_BOTS[$row->bot] ?? HIZLIULASIM_ANALYTICS_BOTS['other'],
            'requests' => (int) $row->requests,
        ], $bots),
        'pages' => array_map(static fn ($row) => [
            'path' => $row->page_path,
            'requests' => (int) $row->requests,
        ], $pages),
    ];
}

/** @return list<array{label: string, path: string, time: string}>|null */
function hizliulasim_analytics_recent_bots(int $now): ?array {
    global $wpdb;

    if (get_option(HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION) !== '1') {
        return [];
    }
    $table = hizliulasim_analytics_bot_table();
    $was_suppressed = $wpdb->suppress_errors();
    try {
        // The same pair can occur in two daily buckets across Istanbul midnight.
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT bot, page_path, MAX(last_seen) AS last_seen FROM {$table}
            WHERE last_seen > %d AND last_seen <= %d GROUP BY bot, page_path
            ORDER BY last_seen DESC, bot ASC, page_path ASC LIMIT 10",
            $now - HIZLIULASIM_ANALYTICS_REALTIME_MINUTES * 60, $now
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    $timezone = new DateTimeZone('Europe/Istanbul');
    return array_map(static fn ($row) => [
        'label' => HIZLIULASIM_ANALYTICS_BOTS[$row->bot] ?? HIZLIULASIM_ANALYTICS_BOTS['other'],
        'path' => $row->page_path,
        'time' => (new DateTimeImmutable('@' . $row->last_seen))->setTimezone($timezone)->format('H:i:s'),
    ], $rows);
}

const HIZLIULASIM_ANALYTICS_AI_GROUPS = [
    'openai' => ['oai_search', 'chatgpt_user', 'gptbot', 'openai'],
    'claude' => ['claude_search', 'claude_user', 'claude_agent', 'claudebot', 'claude_legacy'],
    'perplexity' => ['perplexitybot', 'perplexity_user'],
    'gemini' => ['gemini_notebook'],
];

// Run only on the admin report, never on the realtime polling endpoint.
// Bound the result set even for a month with millions of requests.
function hizliulasim_analytics_ai_bots(string $first, string $last): ?array {
    global $wpdb;
    if (get_option(HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION) !== '1') {
        return [];
    }
    $table = hizliulasim_analytics_bot_table();
    $codes = array_merge(...array_values(HIZLIULASIM_ANALYTICS_AI_GROUPS));
    $placeholders = implode(',', array_fill(0, count($codes), '%s'));
    $previous = $wpdb->suppress_errors();
    try {
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT bot, SUM(request_count) AS requests, MAX(last_seen) AS last_seen FROM {$table}
             WHERE view_date BETWEEN %s AND %s AND bot IN ({$placeholders}) GROUP BY bot",
            $first, $last, ...$codes
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
        $results = [];
        $by_bot = array_column($rows, null, 'bot');
        foreach (HIZLIULASIM_ANALYTICS_AI_GROUPS as $source => $agents) {
            $active = array_intersect_key($by_bot, array_flip($agents));
            if (!$active) {
                continue;
            }
            $placeholders = implode(',', array_fill(0, count($active), '%s'));
            $pages = $wpdb->get_results($wpdb->prepare(
                "SELECT page_path, SUM(request_count) AS requests FROM {$table}
                 WHERE view_date BETWEEN %s AND %s AND bot IN ({$placeholders})
                 GROUP BY page_path ORDER BY requests DESC, page_path ASC LIMIT 10",
                $first, $last, ...array_keys($active)
            ));
            if (!is_array($pages) || $wpdb->last_error !== '') {
                return null;
            }
            $results[$source] = ['bots' => $active, 'pages' => $pages];
        }
        return $results;
    } finally {
        $wpdb->suppress_errors($previous);
    }
}

function hizliulasim_analytics_ai_bot_table(string $first, string $last, bool $monthly): void {
    $traffic = hizliulasim_analytics_ai_bots($first, $last);
    $zone = new DateTimeZone('Europe/Istanbul');
    $heading = $monthly ? 'Aylık yapay zekâ botları' : 'Günlük yapay zekâ botları';
    $id = $monthly ? 'hu-analytics-monthly-ai' : 'hu-analytics-daily-ai';
    ?>
    <section class="hu-analytics-sources" id="<?php echo esc_attr($id); ?>" aria-labelledby="<?php echo esc_attr($id); ?>-heading">
        <h3 id="<?php echo esc_attr($id); ?>-heading"><?php echo esc_html($heading); ?></h3>
        <p class="description">Sağlayıcı adını açarak bot türlerini ve en çok istenen 10 sayfayı görebilirsiniz. Saatler Türkiye saatidir.</p>
        <?php if ($traffic === null) : ?>
            <p>Şu anda alınamayan veriler çizgiyle gösteriliyor.</p>
        <?php endif; ?>
        <table class="widefat striped hu-analytics-table" aria-label="<?php echo esc_attr($heading); ?>">
            <thead><tr><th scope="col">Sağlayıcı ve bot ayrıntıları</th><th scope="col">Bot isteği</th></tr></thead>
            <tbody>
            <?php foreach (HIZLIULASIM_ANALYTICS_AI_GROUPS as $source => $agents) :
                $bots = $traffic[$source]['bots'] ?? [];
                $pages = $traffic[$source]['pages'] ?? [];
                $total = array_sum(array_column($bots, 'requests'));
                ?>
                <tr>
                    <td><details>
                        <summary><?php echo esc_html(HIZLIULASIM_ANALYTICS_SOURCES[$source]); ?></summary>
                        <?php if ($traffic !== null) : ?>
                            <ul>
                            <?php foreach ($agents as $code) :
                                $row = $bots[$code] ?? null;
                                if ($row === null && in_array($code, ['openai', 'claude_legacy'], true)) {
                                    continue;
                                }
                                ?>
                                <li><strong><?php echo esc_html(HIZLIULASIM_ANALYTICS_BOTS[$code]); ?></strong>
                                    · <?php echo esc_html(number_format_i18n((int) ($row->requests ?? 0))); ?> istek
                                    <?php if ($row) : ?>
                                        · Son istek <?php echo esc_html((new DateTimeImmutable('@' . $row->last_seen))->setTimezone($zone)->format('d.m.Y H:i:s')); ?>
                                    <?php endif; ?>
                                </li>
                            <?php endforeach; ?>
                            </ul>
                            <?php if ($pages) : ?>
                                <strong>En çok istenen sayfalar</strong>
                                <ol>
                                <?php foreach ($pages as $page) : ?>
                                    <li><?php echo esc_html($page->page_path); ?> · <?php echo esc_html(number_format_i18n((int) $page->requests)); ?> istek</li>
                                <?php endforeach; ?>
                                </ol>
                            <?php endif; ?>
                        <?php else : ?>
                            <p>Bot verileri alınamadı.</p>
                        <?php endif; ?>
                    </details></td>
                    <td><?php echo $traffic === null ? '—' : esc_html(number_format_i18n((int) $total)); ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
        <p class="description">Gemini satırında yalnızca Gemini Notebook botu ayırt edilebilir. Eski ortak bot kayıtları sağlayıcılara dağıtılmadı.</p>
    </section>
    <?php
}

// Only requested on the admin audit screen. Never expose session or network keys.
function hizliulasim_analytics_scan_audit(string $day, string $first, string $last, int $now): ?array {
    global $wpdb;
    if (!hizliulasim_analytics_has_country() || get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) !== '1') {
        return null;
    }
    $pages = hizliulasim_analytics_pages_table();
    $checks = hizliulasim_analytics_traffic_check_table();
    $presence = hizliulasim_analytics_presence_table();
    $previous = $wpdb->suppress_errors();
    try {
        $raw = $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(*) FROM {$presence} WHERE seen_at > %d AND seen_at <= %d AND page_path <> ''",
            $now - HIZLIULASIM_ANALYTICS_REALTIME_MINUTES * 60, $now
        ));
        $live = hizliulasim_analytics_realtime($now);
        if ($raw === null || !isset($live['presence']['last_30'])) {
            return null;
        }
        $totals = ['Son 30 dakika' => [(int) $raw, $live['presence']['last_30']]];
        foreach (['day' => [$day, $day], 'month' => [$first, $last]] as $period => [$start, $end]) {
            // Use the very same period query as the visitor report, including monthly deduplication.
            $groups = hizliulasim_analytics_group_totals_sql($period, 'view_date BETWEEN %s AND %s');
            $counts = $wpdb->get_results($wpdb->prepare(
                "SELECT COUNT(DISTINCT tab_hash) AS before_filter, (SELECT session_count FROM ({$groups}) AS report) AS visitors
                 FROM {$pages} WHERE view_date BETWEEN %s AND %s AND page_path = ''",
                $start, $end, $start, $end
            ));
            if (!$counts || $wpdb->last_error !== '') {
                return null;
            }
            if ($counts[0]->visitors !== null) {
                $totals[$period === 'day' ? $day : substr($first, 0, 7)] = [(int) $counts[0]->before_filter, (int) $counts[0]->visitors];
            }
        }
        $network = '0';
        $join = '';
        $params = [];
        if (get_option(HIZLIULASIM_ANALYTICS_SCAN_SCHEMA) === '1') {
            $samples = hizliulasim_analytics_scan_table();
            $join = "LEFT JOIN {$samples} AS sample ON sample.view_date = p.view_date AND sample.tab_hash = p.tab_hash
                     AND sample.page_key = CONVERT(LEFT(SHA2(p.page_path, 256), 32) USING ascii)
                     AND sample.seen_at > %d AND sample.seen_at <= %d";
            $network = "SUM(CASE WHEN sample.host_key <> '' THEN 1 ELSE 0 END)";
            $params = [$now - HIZLIULASIM_ANALYTICS_SCAN_WINDOW, $now];
        }
        $params[] = $day;
        // Older page rows can still carry a verdict or a recent hosting sample.
        $log_only = implode("', '", HIZLIULASIM_ANALYTICS_LOG_ONLY_COUNTRIES);
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT marker.country_code, p.page_path, SUM(c.verdict = 'suspicious') AS suspicious,
                SUM(c.verdict = 'verified') AS verified, {$network} AS hosted
             FROM {$pages} AS p
             JOIN {$pages} AS marker ON marker.view_date = p.view_date AND marker.tab_hash = p.tab_hash AND marker.page_path = ''
             LEFT JOIN {$checks} AS c ON c.view_date = p.view_date AND c.tab_hash = p.tab_hash
             {$join}
             WHERE p.view_date = %s AND p.page_path <> ''
               AND marker.country_code NOT IN ('{$log_only}')
             GROUP BY marker.country_code, p.page_path
             HAVING suspicious > 0 OR verified > 0 OR hosted > 0
             ORDER BY hosted DESC, suspicious DESC, verified DESC, marker.country_code, p.page_path", ...$params
        ));
        return is_array($rows) && $wpdb->last_error === '' ? compact('totals', 'rows') : null;
    } finally {
        $wpdb->suppress_errors($previous);
    }
}

function hizliulasim_analytics_render_scan_audit(string $day, string $first, string $last, int $now): void {
    $audit = hizliulasim_analytics_scan_audit($day, $first, $last, $now);
    if ($audit === null) {
        echo '<p>Oturum kontrolü şu anda alınamıyor.</p>';
        return;
    }
    ?>
    <h3>Oturum kontrolü</h3>
    <p class="description">Sayfa açıldığı andaki değerlerdir. Hariç sütunu botları, şüpheli oturumları ve önceden sayılmış Hong Kong, Singapur ve ABD oturumlarını içerir. Bu ülkelerden gelen yeni oturumlar yalnızca ülke kaydında tutulur. Arşivlenen dönemler ve ayrı kaydedilen bot istekleri bu karşılaştırmaya girmez.</p>
    <table class="widefat striped" aria-label="Oturum kontrolü">
        <thead><tr><th>Dönem</th><th>Filtre öncesi</th><th>Hariç</th><th>Ziyaretçi</th></tr></thead>
        <tbody>
        <?php foreach ($audit['totals'] as $label => [$raw, $count]) : ?>
            <tr><td><?php echo esc_html($label); ?></td><td><?php echo (int) $raw; ?></td><td><?php echo (int) ($raw - $count); ?></td><td><?php echo (int) $count; ?></td></tr>
        <?php endforeach; ?>
        </tbody>
    </table>
    <h3>Ülke ve sayfa kontrolü</h3>
    <p class="description">İlk iki sayı seçili günün hariç tutulan oturumlarıdır. Son sütun o güne ait son 10 dakikadaki veri merkezi eşleşmelerini gösterir. Tek başına bu eşleşme filtreleme nedeni değildir. Aynı oturum birkaç sayfada görünebilir.</p>
    <div style="max-height:320px;overflow:auto">
    <table class="widefat striped" aria-label="Ülke ve sayfa kontrolü">
        <thead><tr><th>Ülke</th><th>Sayfa</th><th>Şüpheli</th><th>Doğrulanmış bot</th><th>Veri merkezi (10 dk)</th></tr></thead>
        <tbody>
        <?php if (!$audit['rows']) : ?><tr><td colspan="5">Bu tarih için eşleşme yok.</td></tr><?php endif; ?>
        <?php foreach ($audit['rows'] as $row) :
            $path = hizliulasim_analytics_public_path($row->page_path);
            if ($path === null) continue; ?>
            <tr><td><?php echo esc_html(HIZLIULASIM_ANALYTICS_COUNTRY_LABELS[$row->country_code] ?? 'Belirlenemedi'); ?></td>
                <td><?php echo esc_html($path); ?></td><td><?php echo (int) $row->suspicious; ?></td>
                <td><?php echo (int) $row->verified; ?></td><td><?php echo (int) $row->hosted; ?></td></tr>
        <?php endforeach; ?>
        </tbody>
    </table>
    </div>
    <?php
}

function hizliulasim_analytics_render_bot_dashboard(
    array $context, string $first_day, string $today, string $month_first, string $month_last
): void {
    $selected_day = $context['analytics_day'];
    $selected_day_label = implode('.', array_reverse(explode('-', $selected_day)));
    $selected_month = $context['analytics_month'];
    unset($context['analytics_day'], $context['analytics_month']);
    $daily_bots = hizliulasim_analytics_bot_report($selected_day);
    $recent_bots = hizliulasim_analytics_recent_bots(time());
    $bot_empty = 'Son 30 dakikada kayıtlı bot isteği yok.';
    $bot_error = 'Son bot istekleri şu anda alınamıyor.';
    $format_count = static fn (?int $count): string => $count === null ? '—' : number_format_i18n($count);
    $now = time();
    $observations = hizliulasim_analytics_realtime($now, true);
    $live = is_wp_error($observations) ? null : $observations;
    $recent_suspects = $live['recent_suspects'] ?? null;
    $suspect_empty = 'Son 30 dakikada hariç tutulan oturum yok.';
    $suspect_error = 'Şüpheli trafik şu anda alınamıyor.';
    $daily_checks = hizliulasim_analytics_traffic_check_report($selected_day);
    $daily_excluded = $daily_checks === null ? null : $daily_checks['suspicious'] + $daily_checks['verified'];
    $excluded_pages = $daily_excluded ? hizliulasim_analytics_excluded_pages($selected_day) : [];
    $checked_day_total = null;
    if ($daily_checks && array_sum($daily_checks)) {
        $counts = hizliulasim_analytics_day_counts($selected_day, $selected_day);
        $checked_day_total = $counts === null ? null : (int) ($counts[$selected_day] ?? 0);
    }
    ?>
        <section class="hu-analytics-card" aria-labelledby="hu-analytics-bot-title">
            <h2 id="hu-analytics-bot-title">Botlar ve şüpheli trafik</h2>
            <p class="description">Bot istekleri ayrı kaydedilir. Bir bot aynı sayfayı birden fazla kez isteyebilir.</p>
            <form method="get" action="<?php echo esc_url(admin_url('admin.php')); ?>" class="hu-analytics-filter" id="hu-analytics-bot-filter">
                <?php hizliulasim_analytics_hidden_filters(['analytics_view' => 'bots'] + $context); ?>
                <label for="hu-analytics-bot-day">Tarih</label>
                <input type="date" id="hu-analytics-bot-day" name="analytics_day" value="<?php echo esc_attr($selected_day); ?>"
                    min="<?php echo esc_attr($first_day); ?>" max="<?php echo esc_attr($today); ?>" required>
                <label for="hu-analytics-bot-month">Rapor ayı</label>
                <input type="month" id="hu-analytics-bot-month" name="analytics_month" value="<?php echo esc_attr($selected_month); ?>"
                    max="<?php echo esc_attr(substr($today, 0, 7)); ?>" required>
                <button type="submit" class="button">Göster</button>
                <button type="submit" name="analytics_audit" value="1" class="button">Ülke ve sayfa kontrolü</button>
            </form>
            <?php if (($_GET['analytics_audit'] ?? '') === '1') {
                hizliulasim_analytics_render_scan_audit($selected_day, $month_first, $month_last, $now);
            } ?>
            <details class="hu-analytics-sources hu-analytics-bots"
                data-ajax-url="<?php echo esc_url(admin_url('admin-ajax.php')); ?>"
                data-nonce="<?php echo esc_attr(wp_create_nonce('hizliulasim_analytics_realtime')); ?>">
                <summary>Son bot istekleri <span>Son 30 dakika · Açıkken 5 saniyede bir yenilenir</span></summary>
                <p class="description">Son istek saatine göre en güncel 10 bot ve sayfa eşleşmesi gösterilir. <a href="#hu-analytics-daily-bots">Günlük bot raporu</a></p>
                <table class="widefat striped hu-analytics-table" aria-label="Son 30 dakikadaki bot istekleri">
                    <thead><tr><th scope="col">Bot</th><th scope="col">Sayfa yolu</th><th scope="col">Son istek</th></tr></thead>
                    <tbody data-recent-bots data-empty="<?php echo esc_attr($bot_empty); ?>" data-error="<?php echo esc_attr($bot_error); ?>">
                        <?php if (!$recent_bots) : ?>
                            <tr><td colspan="3"><?php echo esc_html($recent_bots === null ? $bot_error : $bot_empty); ?></td></tr>
                        <?php else : ?>
                            <?php foreach ($recent_bots as $entry) : ?>
                                <tr>
                                    <td><?php echo esc_html($entry['label']); ?></td>
                                    <td><?php echo esc_html($entry['path']); ?></td>
                                    <td><?php echo esc_html($entry['time']); ?></td>
                                </tr>
                            <?php endforeach; ?>
                        <?php endif; ?>
                    </tbody>
                </table>
            </details>
            <details class="hu-analytics-sources hu-analytics-suspects">
                <summary>Şüpheli trafik <span>Son 30 dakika · <strong data-suspect-count><?php echo esc_html($format_count($live['excluded']['last_30'] ?? null)); ?></strong> oturum hariç</span></summary>
                <p class="description">Şüpheli oturumlar ve doğrulanmış botlar ziyaretçi toplamlarına dahil edilmez. Her oturum yalnızca son açık sayfasında görünür. <a href="#hu-analytics-daily-checks">Günlük sayfa dökümü</a></p>
                <p class="hu-analytics-live-counts">
                    <?php foreach (['now' => 'Şu anda', 'last_5' => 'Son 5 dakika', 'last_30' => 'Son 30 dakika'] as $key => $label) : ?>
                        <span class="hu-analytics-excluded"><?php echo esc_html($label); ?> · <strong data-excluded="<?php echo esc_attr($key); ?>"><?php echo esc_html($format_count($live['excluded'][$key] ?? null)); ?></strong> oturum hariç</span>
                    <?php endforeach; ?>
                </p>
                <div class="hu-analytics-scrollable-table" tabindex="0" role="region" aria-label="Hariç tutulan oturumların son sayfaları">
                    <table class="widefat striped hu-analytics-table hu-analytics-excluded-table">
                        <thead><tr><th scope="col">Son sayfa</th><th scope="col">Trafik kontrolü</th><th scope="col">Oturum</th></tr></thead>
                        <tbody data-suspect-pages data-empty="<?php echo esc_attr($suspect_empty); ?>" data-error="<?php echo esc_attr($suspect_error); ?>">
                            <?php if (!$recent_suspects) : ?>
                                <tr><td colspan="3"><?php echo esc_html($recent_suspects === null ? $suspect_error : $suspect_empty); ?></td></tr>
                            <?php else : ?>
                                <?php foreach ($recent_suspects as $entry) : ?>
                                    <tr><td><?php echo esc_html($entry['path']); ?></td><td><?php echo $entry['verdict'] === 'verified' ? 'Doğrulanmış bot' : 'Şüpheli'; ?></td><td><?php echo esc_html(number_format_i18n($entry['sessions'])); ?></td></tr>
                                <?php endforeach; ?>
                            <?php endif; ?>
                        </tbody>
                    </table>
                </div>
            </details>
            <section class="hu-analytics-sources" id="hu-analytics-daily-bots" aria-labelledby="hu-analytics-bot-heading">
                <div class="hu-analytics-header">
                    <h3 id="hu-analytics-bot-heading">Günlük bot trafiği</h3>
                    <a href="#hu-analytics-bot-filter"><?php echo esc_html($selected_day_label); ?> · Tarihi değiştir</a>
                </div>
                <p class="description">Kendini bot olarak tanıtan araçların ve Google’ın tarama IP’lerinden gelen isteklerin sayısı burada gösterilir. Bu istekler ziyaretçi oturumu oluşturmaz. Google aramasından gelen ziyaretçiler normal şekilde sayılır.</p>
                <?php if ($daily_bots === null) : ?>
                    <p>Günlük bot trafiği şu anda alınamıyor.</p>
                <?php elseif (!$daily_bots['bots']) : ?>
                    <p>Bu gün için kayıtlı bot isteği yok.</p>
                <?php else : ?>
                    <p class="hu-analytics-value"><?php echo esc_html(number_format_i18n(array_sum(array_column($daily_bots['bots'], 'requests')))); ?> istek</p>
                    <div class="hu-analytics-split-content">
                        <?php foreach (['pages' => ['En çok taranan 10 sayfa', 'path'], 'bots' => ['Bot', 'label']] as $key => [$title, $column]) : ?>
                            <div>
                                <table class="widefat striped hu-analytics-table" aria-label="<?php echo esc_attr($title); ?>">
                                    <thead><tr><th scope="col"><?php echo esc_html($title); ?></th><th scope="col">İstek</th></tr></thead>
                                    <tbody>
                                        <?php foreach ($daily_bots[$key] as $entry) : ?>
                                            <tr><td><?php echo esc_html($entry[$column]); ?></td><td><?php echo esc_html(number_format_i18n($entry['requests'])); ?></td></tr>
                                        <?php endforeach; ?>
                                    </tbody>
                                </table>
                            </div>
                        <?php endforeach; ?>
                    </div>
                <?php endif; ?>
            </section>
            <details class="hu-analytics-sources" id="hu-analytics-daily-checks">
                <summary>Günlük şüpheli trafik <span><?php echo esc_html($selected_day_label); ?><?php if ($daily_checks && array_sum($daily_checks)) : ?> · <?php echo esc_html($format_count($daily_excluded)); ?> oturum hariç<?php endif; ?></span></summary>
                <p class="description">BotID veya otomatik tarama kontrolünün şüpheli bulduğu oturumlar ve doğrulanmış botlar ziyaretçi raporlarına dahil edilmez. Ülke veya veri merkezi bağlantısı tek başına eleme nedeni değildir. <a href="#hu-analytics-bot-filter">Tarihi değiştir</a></p>
                <?php if ($daily_checks === null) : ?>
                    <p>Günlük trafik kontrolü şu anda alınamıyor.</p>
                <?php elseif (!array_sum($daily_checks)) : ?>
                    <p>Bu gün için trafik kontrolü kaydı yok.</p>
                <?php else : ?>
                    <?php
                    $check_labels = [
                        'suspicious' => 'Şüpheli trafik',
                        'verified' => 'Doğrulanmış bot',
                        'clear' => 'Şüphe saptanmadı',
                        'unavailable' => 'Kontrol sonuçlanmadı',
                    ];
                    if ($checked_day_total !== null) {
                        $check_labels['unchecked'] = 'Kontrol kaydı yok';
                        $daily_checks['unchecked'] = max(0, $checked_day_total - $daily_checks['clear'] - $daily_checks['unavailable']);
                    }
                    ?>
                    <table class="widefat striped hu-analytics-table" aria-label="Günlük trafik kontrolü sonuçları">
                        <thead><tr><th scope="col">Kontrol sonucu</th><th scope="col">Tekil oturum</th></tr></thead>
                        <tbody>
                            <?php foreach ($check_labels as $code => $label) : ?>
                                <tr><th scope="row"><?php echo esc_html($label); ?></th><td><?php echo esc_html($format_count($daily_checks[$code])); ?></td></tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                    <?php if ($daily_excluded) : ?>
                        <h4 id="hu-analytics-excluded-heading">Hariç tutulan oturumların ziyaret ettiği sayfalar</h4>
                        <?php if ($excluded_pages === null) : ?>
                            <p>Sayfa dökümü şu anda alınamıyor.</p>
                        <?php elseif (!$excluded_pages) : ?>
                            <p>Bu oturumlar için kayıtlı sayfa yok.</p>
                        <?php else : ?>
                            <p class="description">Bir oturum her sayfada bir kez sayılır. Birden fazla sayfa gezen oturumlar birden fazla satırda görünür.</p>
                            <div class="hu-analytics-scrollable-table" tabindex="0" role="region" aria-labelledby="hu-analytics-excluded-heading">
                                <table class="widefat striped hu-analytics-table hu-analytics-excluded-table">
                                    <thead><tr><th scope="col">Sayfa yolu</th><th scope="col">Şüpheli</th><th scope="col">Doğrulanmış bot</th></tr></thead>
                                    <tbody data-excluded-pages>
                                        <?php foreach ($excluded_pages as $entry) : ?>
                                            <tr><td><?php echo esc_html($entry['path']); ?></td><td><?php echo esc_html($format_count($entry['suspicious'])); ?></td><td><?php echo esc_html($format_count($entry['verified'])); ?></td></tr>
                                        <?php endforeach; ?>
                                    </tbody>
                                </table>
                            </div>
                        <?php endif; ?>
                    <?php endif; ?>
                <?php endif; ?>
            </details>
            <?php hizliulasim_analytics_ai_bot_table($selected_day, $selected_day, false); ?>
        </section>
        <section class="hu-analytics-card" aria-labelledby="hu-analytics-monthly-bot-title">
            <h2 id="hu-analytics-monthly-bot-title">Aylık bot raporu · <?php echo esc_html(implode('.', array_reverse(explode('-', $selected_month)))); ?></h2>
            <?php hizliulasim_analytics_ai_bot_table($month_first, $month_last, true); ?>
        </section>
        <script>
        (() => {
            const panel = document.querySelector('.hu-analytics-bots');
            const botTable = panel.querySelector('[data-recent-bots]');
            const checks = document.querySelector('.hu-analytics-suspects');
            const suspectTable = checks.querySelector('[data-suspect-pages]');
            const suspectCount = checks.querySelector('[data-suspect-count]');
            const excluded = checks.querySelectorAll('[data-excluded]');
            const formatter = new Intl.NumberFormat('tr-TR');
            const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;
            let pending = false;
            let lastRequest = 0;
            function renderBots(entries) {
                const valid = Array.isArray(entries) && entries.every(entry => typeof entry?.label === 'string'
                    && typeof entry.path === 'string' && typeof entry.time === 'string');
                if (!valid || !entries.length) {
                    const row = document.createElement('tr');
                    const cell = row.insertCell();
                    cell.colSpan = 3;
                    cell.textContent = valid ? botTable.dataset.empty : botTable.dataset.error;
                    botTable.replaceChildren(row);
                    return;
                }
                botTable.replaceChildren(...entries.map(({label, path, time}) => {
                    const row = document.createElement('tr');
                    for (const value of [label, path, time]) row.insertCell().textContent = value;
                    return row;
                }));
            }

            function renderSuspects(entries) {
                const valid = Array.isArray(entries)
                    && entries.every((page) => typeof page?.path === 'string' && nonnegative(page.sessions))
                    && entries.every(({verdict}) => verdict === 'suspicious' || verdict === 'verified');
                suspectCount.textContent = valid
                    ? formatter.format(entries.reduce((sum, entry) => sum + entry.sessions, 0)) : '—';
                if (!valid || !entries.length) {
                    const row = document.createElement('tr');
                    const cell = row.insertCell();
                    cell.colSpan = 3;
                    cell.textContent = valid ? suspectTable.dataset.empty : suspectTable.dataset.error;
                    suspectTable.replaceChildren(row);
                    return;
                }
                suspectTable.replaceChildren(...entries.map(({path, sessions, verdict}) => {
                    const row = document.createElement('tr');
                    row.insertCell().textContent = path;
                    row.insertCell().textContent = verdict === 'verified' ? 'Doğrulanmış bot' : 'Şüpheli';
                    row.insertCell().textContent = formatter.format(sessions);
                    return row;
                }));
            }

            async function refresh() {
                const recent = panel.open;
                const flagged = checks.open;
                if ((!recent && !flagged) || document.hidden || pending || Date.now() - lastRequest < 4750) return;
                lastRequest = Date.now();
                pending = true;
                let data;
                try {
                    const response = await fetch(panel.dataset.ajaxUrl, {
                        method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
                        signal: AbortSignal.timeout(10000),
                        body: new URLSearchParams({
                            action: 'hizliulasim_analytics_realtime', nonce: panel.dataset.nonce, analytics_view: 'bots',
                            recent: recent ? '1' : '0', checks: flagged ? '1' : '0',
                        }),
                    });
                    const result = await response.json();
                    if (response.ok && result.success) data = result.data;
                } catch {
                    data = null;
                } finally {
                    pending = false;
                }
                if (recent) renderBots(data?.recent_bots);
                if (flagged) {
                    renderSuspects(data?.recent_suspects);
                    for (const counter of excluded) {
                        const count = data?.excluded?.[counter.dataset.excluded];
                        counter.textContent = nonnegative(count) ? formatter.format(count) : '—';
                    }
                }
            }
            checks.addEventListener('toggle', refresh);
            panel.addEventListener('toggle', refresh);
            document.addEventListener('visibilitychange', refresh);
            window.setInterval(refresh, 5000);
        })();
        </script>
    <?php
}
