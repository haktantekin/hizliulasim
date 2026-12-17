<?php

if (!defined('ABSPATH')) {
    exit;
}

function hizliulasim_analytics_report_path(string $input): ?string {
    $address = preg_split('/[?#]/', trim($input), 2)[0];
    if (preg_match('~^(?:https?://)?(?:www\.)?hizliulasim\.com(/.*)?$~iD', $address, $match)) {
        $address = $match[1] ?? '/';
    }
    return hizliulasim_analytics_public_path($address);
}

function hizliulasim_analytics_page_filter(array $query, DateTimeImmutable $today): array {
    $first = $today->modify('-29 days');
    $filter = ['path' => '', 'from' => $first, 'to' => $today, 'params' => [], 'error' => ''];
    if (!isset($query['analytics_path'])) {
        return $filter;
    }

    $input = $query['analytics_path'];
    $path = is_string($input) ? hizliulasim_analytics_report_path($input) : null;
    if ($path === null) {
        $filter['error'] = 'Hızlı Ulaşım’da ölçülen bir sayfanın adresini veya / ile başlayan sayfa yolunu girin.';
        return $filter;
    }
    $filter['path'] = $path;
    foreach (['from', 'to'] as $key) {
        $value = $query['analytics_' . $key] ?? $filter[$key]->format('Y-m-d');
        $date = is_string($value) && preg_match('/^[1-9]\d{3}-\d{2}-\d{2}$/D', $value)
            ? DateTimeImmutable::createFromFormat('!Y-m-d', $value, $today->getTimezone()) : false;
        if (!$date || $date->format('Y-m-d') !== $value || $date > $today) {
            $filter['error'] = 'Bugün veya öncesine ait geçerli tarihler seçin.';
            return $filter;
        }
        $filter[$key] = $date;
    }
    if ($filter['from'] > $filter['to'] || $filter['from']->diff($filter['to'])->days >= 366) {
        $filter['error'] = 'Başlangıç bitişten sonra olamaz. Tek seferde en fazla 366 gün seçebilirsiniz.';
        return $filter;
    }
    $filter['params'] = [
        'analytics_path' => $path,
        'analytics_from' => $filter['from']->format('Y-m-d'),
        'analytics_to' => $filter['to']->format('Y-m-d'),
    ];
    return $filter;
}

/** @return list<array{date: DateTimeImmutable, count: ?int}>|null */
function hizliulasim_analytics_page_history(string $path, DateTimeImmutable $from, DateTimeImmutable $to): ?array {
    global $wpdb;

    if (!hizliulasim_analytics_install_pages() || !hizliulasim_analytics_install_archive()
        || !hizliulasim_analytics_install_page_archive()) {
        return null;
    }
    $pages = hizliulasim_analytics_pages_table();
    $visitors = hizliulasim_analytics_visitor_pages_sql();
    $archive = hizliulasim_analytics_page_archive_table();
    $totals = hizliulasim_analytics_archive_table();
    $first = $from->format('Y-m-d');
    $last = $to->format('Y-m-d');
    $was_suppressed = $wpdb->suppress_errors();
    try {
        // Each (day, session, path) is unique. MAX avoids counting the same day
        // twice during cleanup. Site-wide markers distinguish zero from no data.
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT period_start, MAX(session_count) AS session_count FROM (
                SELECT period_start, session_count FROM {$archive}
                WHERE period_type = 'day' AND period_start BETWEEN %s AND %s AND page_path = %s
                UNION ALL
                SELECT view_date, COUNT(*) FROM {$visitors}
                WHERE page_path = %s AND view_date BETWEEN %s AND %s GROUP BY view_date
                UNION ALL
                SELECT period_start, 0 FROM {$totals}
                WHERE period_type = 'day' AND period_start BETWEEN %s AND %s
                UNION ALL
                SELECT DISTINCT view_date, 0 FROM {$pages}
                WHERE page_path = '' AND view_date BETWEEN %s AND %s
            ) AS page_history GROUP BY period_start",
            $first, $last, $path, $path, $first, $last, $first, $last, $first, $last
        ));
        if (!is_array($rows) || $wpdb->last_error !== '') {
            return null;
        }
    } finally {
        $wpdb->suppress_errors($was_suppressed);
    }

    $counts = array_column($rows, 'session_count', 'period_start');
    $series = [];
    for ($day = $to; $day >= $from; $day = $day->modify('-1 day')) {
        $key = $day->format('Y-m-d');
        $series[] = ['date' => $day, 'count' => isset($counts[$key]) ? (int) $counts[$key] : null];
    }
    return $series;
}

function hizliulasim_analytics_hidden_filters(array $fields): void {
    foreach ($fields as $name => $value) {
        printf('<input type="hidden" name="%s" value="%s">', esc_attr($name), esc_attr((string) $value));
    }
}

function hizliulasim_analytics_render_page_history(array $filter, array $context, string $today): void {
    ?>
    <section class="hu-analytics-card" id="hu-analytics-page-history" aria-labelledby="hu-analytics-path-heading">
        <div class="hu-analytics-header">
            <h2 id="hu-analytics-path-heading">URL bazında günlük trafik</h2>
            <?php if ($filter['path'] !== '' || $filter['error'] !== '') : ?>
                <a href="<?php echo esc_url(admin_url('admin.php?' . http_build_query($context))); ?>#hu-analytics-page-history">Temizle</a>
            <?php endif; ?>
        </div>
        <form method="get" action="<?php echo esc_url(admin_url('admin.php')); ?>#hu-analytics-page-history" class="hu-analytics-filter hu-analytics-path-filter">
            <?php hizliulasim_analytics_hidden_filters($context); ?>
            <label>Sayfa adresi veya yolu
                <input type="search" name="analytics_path" value="<?php echo esc_attr($filter['path']); ?>"
                    placeholder="/otobus-hatlari/89m" required>
            </label>
            <label>Başlangıç
                <input type="date" name="analytics_from" value="<?php echo esc_attr($filter['from']->format('Y-m-d')); ?>" max="<?php echo esc_attr($today); ?>" required>
            </label>
            <label>Bitiş
                <input type="date" name="analytics_to" value="<?php echo esc_attr($filter['to']->format('Y-m-d')); ?>" max="<?php echo esc_attr($today); ?>" required>
            </label>
            <button type="submit" class="button button-primary">Gün gün göster</button>
        </form>
        <?php if ($filter['error'] !== '') : ?>
            <p role="alert"><?php echo esc_html($filter['error']); ?></p>
        <?php elseif ($filter['path'] === '') : ?>
            <p class="description">Bir adres yapıştırın veya canlı trafik ve günlük sayfa dökümündeki bir bağlantıya tıklayın. Ana sayfa için / yazın.</p>
        <?php else : ?>
            <?php hizliulasim_analytics_render_page_days($filter['path'], $filter['from'], $filter['to']); ?>
        <?php endif; ?>
    </section>
    <?php
}

function hizliulasim_analytics_render_page_days(string $path, DateTimeImmutable $from, DateTimeImmutable $to): void {
    $series = hizliulasim_analytics_page_history($path, $from, $to);
    if ($series === null) {
        echo '<p role="alert">Sayfanın günlük trafiği şu anda alınamıyor.</p>';
        return;
    }
    $known = array_filter(array_column($series, 'count'), 'is_int');
    $peak = $known ? max($known) : null;
    $weekdays = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
    ?>
    <p><strong class="hu-analytics-page-url"><?php echo esc_html($path); ?></strong>
        · <?php echo esc_html($from->format('d.m.Y') . ' – ' . $to->format('d.m.Y')); ?></p>
    <?php if ($peak === null) : ?>
        <p>Bu tarih aralığında kayıtlı site verisi yok.</p>
    <?php else : ?>
        <?php if ($peak === 0) : ?>
            <p>Bu sayfada seçilen dönemde kayıtlı oturum yok.</p>
        <?php endif; ?>
        <div class="hu-analytics-scrollable-table hu-analytics-path-history" role="region" aria-labelledby="hu-analytics-path-heading" tabindex="0">
            <table class="widefat striped hu-analytics-table" aria-label="Sayfanın günlük tekil oturumları">
                <thead><tr><th scope="col">Tarih</th><th aria-hidden="true"></th><th scope="col">Tekil oturum</th></tr></thead>
                <tbody>
                    <?php foreach ($series as ['date' => $day, 'count' => $count]) : ?>
                        <tr>
                            <th scope="row">
                                <time datetime="<?php echo esc_attr($day->format('Y-m-d')); ?>"><?php echo esc_html($day->format('d.m.Y')); ?></time>
                                <?php echo esc_html($weekdays[(int) $day->format('w')]); ?>
                            </th>
                            <td aria-hidden="true">
                                <?php if ($count > 0) : ?>
                                    <span class="hu-analytics-bar" style="width: <?php echo esc_attr((string) round(100 * $count / $peak, 2)); ?>%"></span>
                                <?php endif; ?>
                            </td>
                            <td><?php echo $count === null ? '—' : esc_html(number_format_i18n($count)); ?></td>
                        </tr>
                    <?php endforeach; ?>
                </tbody>
            </table>
        </div>
        <p class="description">Her oturum bu sayfada Türkiye saatine göre günde bir kez sayılır. Ziyaret almayan günler 0 ile, site verisi olmayan günler çizgiyle (—) gösterilir.</p>
    <?php endif; ?>
    <?php
}
