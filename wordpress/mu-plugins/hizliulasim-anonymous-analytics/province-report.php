<?php

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ANALYTICS_PROVINCE_OPTION = 'hizliulasim_analytics_province_column_version';
// Turkish ISO 3166-2 subdivision suffixes. Keep the two digits in exports.
const HIZLIULASIM_ANALYTICS_PROVINCES = [
    '01' => 'Adana', '02' => 'Adıyaman', '03' => 'Afyonkarahisar', '04' => 'Ağrı',
    '05' => 'Amasya', '06' => 'Ankara', '07' => 'Antalya', '08' => 'Artvin',
    '09' => 'Aydın', '10' => 'Balıkesir', '11' => 'Bilecik', '12' => 'Bingöl',
    '13' => 'Bitlis', '14' => 'Bolu', '15' => 'Burdur', '16' => 'Bursa',
    '17' => 'Çanakkale', '18' => 'Çankırı', '19' => 'Çorum', '20' => 'Denizli',
    '21' => 'Diyarbakır', '22' => 'Edirne', '23' => 'Elazığ', '24' => 'Erzincan',
    '25' => 'Erzurum', '26' => 'Eskişehir', '27' => 'Gaziantep', '28' => 'Giresun',
    '29' => 'Gümüşhane', '30' => 'Hakkari', '31' => 'Hatay', '32' => 'Isparta',
    '33' => 'Mersin', '34' => 'İstanbul', '35' => 'İzmir', '36' => 'Kars',
    '37' => 'Kastamonu', '38' => 'Kayseri', '39' => 'Kırklareli', '40' => 'Kırşehir',
    '41' => 'Kocaeli', '42' => 'Konya', '43' => 'Kütahya', '44' => 'Malatya',
    '45' => 'Manisa', '46' => 'Kahramanmaraş', '47' => 'Mardin', '48' => 'Muğla',
    '49' => 'Muş', '50' => 'Nevşehir', '51' => 'Niğde', '52' => 'Ordu',
    '53' => 'Rize', '54' => 'Sakarya', '55' => 'Samsun', '56' => 'Siirt',
    '57' => 'Sinop', '58' => 'Sivas', '59' => 'Tekirdağ', '60' => 'Tokat',
    '61' => 'Trabzon', '62' => 'Tunceli', '63' => 'Şanlıurfa', '64' => 'Uşak',
    '65' => 'Van', '66' => 'Yozgat', '67' => 'Zonguldak', '68' => 'Aksaray',
    '69' => 'Bayburt', '70' => 'Karaman', '71' => 'Kırıkkale', '72' => 'Batman',
    '73' => 'Şırnak', '74' => 'Bartın', '75' => 'Ardahan', '76' => 'Iğdır',
    '77' => 'Yalova', '78' => 'Karabük', '79' => 'Kilis', '80' => 'Osmaniye',
    '81' => 'Düzce',
];

function hizliulasim_analytics_province_group_sql(string $period, string $condition): ?string {
    if (!hizliulasim_analytics_has_country() || get_option(HIZLIULASIM_ANALYTICS_PROVINCE_OPTION) !== '1') {
        return null;
    }
    $pages = hizliulasim_analytics_visitor_pages_sql();
    if ($period === 'day') {
        return "SELECT view_date AS period_start, province_code AS bucket_key, COUNT(*) AS session_count FROM {$pages}
            WHERE page_path = '' AND country_code = 'TR' AND province_code <> '' AND {$condition}
            GROUP BY period_start, bucket_key";
    }

    // Attribute only sessions whose first known country that month was TR.
    // The first known province can arrive later than the country.
    return "SELECT period_start, bucket_key, COUNT(*) AS session_count FROM (
        SELECT DATE_SUB(view_date, INTERVAL (DAYOFMONTH(view_date) - 1) DAY) AS period_start,
            SUBSTRING(MIN(CASE WHEN country_code = 'TR' AND province_code <> ''
                THEN CONCAT(view_date, '|', province_code) END), 12) AS bucket_key
        FROM {$pages} WHERE page_path = '' AND country_code <> '' AND {$condition}
        GROUP BY period_start, tab_hash
        HAVING SUBSTRING(MIN(CONCAT(view_date, '|', country_code)), 12) = 'TR'
    ) AS tab_provinces WHERE bucket_key IS NOT NULL GROUP BY period_start, bucket_key";
}

/** Use the existing TR totals, including days archived before province collection began. */
function hizliulasim_analytics_provinces_between(string $period, string $first, string $last, ?array $countries): ?array {
    if ($countries === null) {
        return null;
    }
    $totals = [];
    foreach ($countries as $country) {
        if ($country['code'] === 'TR') {
            $totals[] = (object) ['period_start' => $country['date'], 'bucket_key' => '', 'session_count' => $country['sessions']];
        }
    }
    if (!$totals) {
        return [];
    }
    $rows = hizliulasim_analytics_attribution_rows($period, 'tr_il', $first, $last);
    return $rows === null ? null : hizliulasim_analytics_format_attribution(
        array_merge($totals, $rows), HIZLIULASIM_ANALYTICS_PROVINCES + ['' => 'İl bilinmiyor'], $period === 'month'
    );
}

function hizliulasim_analytics_province_panel(string $period, ?array $rows): void {
    $id = $period === 'day' ? 'hu-analytics-daily-provinces' : 'hu-analytics-monthly-provinces';
    $title = $period === 'day' ? 'Günlük iller' : 'Aylık iller';
    $known = array_filter($rows ?? [], static fn(array $row): bool => $row['code'] !== '');
    ?>
    <section class="hu-analytics-sources" aria-labelledby="<?php echo esc_attr($id); ?>">
        <details>
            <summary><h3 id="<?php echo esc_attr($id); ?>"><?php echo esc_html($title); ?></h3>
                <?php if ($rows) : ?><span><?php echo esc_html(count($known) . ' il · ' . number_format_i18n(array_sum(array_column($rows, 'sessions'))) . ' Türkiye oturumu'); ?></span><?php endif; ?>
            </summary>
            <p class="description">İl, Türkiye bağlantılarından tahmin edilir. Her oturum dönemde ilk bilinen ilinde bir kez sayılır. İl kodu bulunmayan eski ve yeni oturumlar “İl bilinmiyor” satırındadır.</p>
            <div class="hu-analytics-scrollable-table" role="region" aria-labelledby="<?php echo esc_attr($id); ?>" tabindex="0">
                <?php hizliulasim_analytics_attribution_table($rows, 'province'); ?>
            </div>
        </details>
    </section>
    <?php
}
