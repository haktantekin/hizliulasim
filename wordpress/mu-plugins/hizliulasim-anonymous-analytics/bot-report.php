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

function hizliulasim_analytics_ai_table(string $first, string $last, ?array $sources, bool $monthly): void {
    $sessions = array_column($sources ?? [], 'sessions', $monthly ? 'code' : 'source');
    $traffic = hizliulasim_analytics_ai_bots($first, $last);
    $zone = new DateTimeZone('Europe/Istanbul');
    $heading = $monthly ? 'Aylık yapay zekâ trafiği' : 'Günlük yapay zekâ trafiği';
    $id = $monthly ? 'hu-analytics-monthly-ai' : 'hu-analytics-daily-ai';
    ?>
    <section class="hu-analytics-sources" id="<?php echo esc_attr($id); ?>" aria-labelledby="<?php echo esc_attr($id); ?>-heading">
        <h3 id="<?php echo esc_attr($id); ?>-heading"><?php echo esc_html($heading); ?></h3>
        <p class="description">Sağlayıcı adını açarak bot türlerini ve en çok istenen 10 sayfayı görebilirsiniz. Saatler Türkiye saatidir.</p>
        <?php if ($traffic === null || $sources === null) : ?>
            <p>Şu anda alınamayan veriler çizgiyle gösteriliyor.</p>
        <?php endif; ?>
        <table class="widefat striped hu-analytics-table" aria-label="<?php echo esc_attr($heading); ?>">
            <thead><tr><th scope="col">Sağlayıcı ve bot ayrıntıları</th><th scope="col">Yönlendirilen oturum</th><th scope="col">Bot isteği</th></tr></thead>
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
                    <td><?php echo $sources === null ? '—' : esc_html(number_format_i18n((int) ($sessions[$source] ?? 0))); ?></td>
                    <td><?php echo $traffic === null ? '—' : esc_html(number_format_i18n((int) $total)); ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
        <p class="description">Oturumlar yönlendiren site veya kampanya bilgisine dayanır. Botlar bildirdikleri adla sayılır ve oturumlara eklenmez.
            Gemini satırında yalnızca Gemini Notebook botu ayırt edilebilir. Eski ortak bot ve kaynak kayıtları sağlayıcılara dağıtılmadı.</p>
    </section>
    <?php
}
