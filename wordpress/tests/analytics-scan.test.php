<?php
// Optional integration suite for an isolated local MariaDB instance. Never use the CMS database.
declare(strict_types=1);

if (PHP_SAPI !== 'cli' || !getenv('HU_SCAN_TEST_PORT') || !getenv('HU_SCAN_TEST_PASSWORD')) {
    exit("SKIP: set HU_SCAN_TEST_PORT and HU_SCAN_TEST_PASSWORD for a local MariaDB test instance.\n");
}

mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$db = new mysqli('127.0.0.1', 'root', getenv('HU_SCAN_TEST_PASSWORD'), null, (int) getenv('HU_SCAN_TEST_PORT'));
$db->set_charset('utf8mb4');
$database = 'hu_scan_test_' . bin2hex(random_bytes(6));
$db->query("CREATE DATABASE {$database}");
$db->select_db($database);
register_shutdown_function(static fn() => $db->query("DROP DATABASE {$database}"));

// Implement just the WordPress calls needed by the real schema and report queries.
$fixture = sys_get_temp_dir() . '/'. $database . '/';
mkdir($fixture . 'wp-admin/includes', 0700, true);
file_put_contents($fixture . 'wp-admin/includes/upgrade.php', '<?php');
register_shutdown_function(static function () use ($fixture) {
    unlink($fixture . 'wp-admin/includes/upgrade.php');
    rmdir($fixture . 'wp-admin/includes');
    rmdir($fixture . 'wp-admin');
    rmdir($fixture);
});
define('ABSPATH', $fixture);
function add_action(...$args) {}
function get_option($key) { return $GLOBALS['options'][$key] ?? false; }
function update_option($key, $value, ...$args) { $GLOBALS['options'][$key] = $value; }
function get_transient($key) { return false; }
function dbDelta($sql) { $GLOBALS['wpdb']->query($sql); }
class WP_REST_Request {
    public function __construct(private array $headers) {}
    public function get_body() { return ''; }
    public function get_header($key) { return $this->headers[$key] ?? null; }
}
class WP_REST_Response {
    public array $headers = [];
    public function __construct($data, public int $status) {}
    public function header($key, $value) { $this->headers[$key] = $value; }
}
$wpdb = new class($db) {
    public string $prefix = 'test_';
    public string $last_error = '';
    public function __construct(private mysqli $db) {}
    public function get_charset_collate() { return 'DEFAULT CHARACTER SET utf8mb4'; }
    public function esc_like($text) { return addcslashes($text, '_%\\'); }
    public function suppress_errors($value = true) { return false; }
    public function prepare($sql, ...$args) {
        $result = preg_replace_callback('/%[sd%]/', function ($m) use (&$args) {
            if ($m[0] === '%%') return '%';
            if (!$args) throw new RuntimeException('Missing SQL argument');
            $arg = array_shift($args);
            return $m[0] === '%d' ? (string)(int)$arg : "'" . $this->db->real_escape_string((string)$arg) . "'";
        }, $sql);
        if ($args) throw new RuntimeException('Extra SQL arguments');
        return $result;
    }
    public function query($sql) { return $this->db->query($sql); }
    public function get_results($sql) { return array_map(fn($row) => (object)$row, $this->query($sql)->fetch_all(MYSQLI_ASSOC)); }
    public function get_var($sql) { return $this->query($sql)->fetch_row()[0] ?? null; }
    public function get_row($sql) { return $this->query($sql)->fetch_object(); }
};
require dirname(__DIR__) . '/mu-plugins/hizliulasim-anonymous-analytics.php';

$assertions = 0;
function expect_scan(bool $ok, string $message): void {
    $GLOBALS['assertions']++;
    if (!$ok) throw new RuntimeException($message);
}
function tab(int $i): string { return sprintf('00000000-0000-4000-8000-%012d', $i); }
function visit(int $i, int $seq, string $path, string $network, string $source = 'unattributed', string $country = 'DE', string $province = ''): bool {
    $response = hizliulasim_analytics_increment(new WP_REST_Request([
        'x-hizliulasim-analytics-tab' => tab($i), 'x-hizliulasim-analytics-path' => $path,
        'x-hizliulasim-analytics-sequence' => (string)$seq, 'x-hizliulasim-analytics-network' => $network,
        'x-hizliulasim-analytics-country' => $country, 'x-hizliulasim-analytics-source' => $source,
        'x-hizliulasim-analytics-province' => $province,
        'x-hizliulasim-analytics-platform' => 'web',
    ]));
    expect_scan($response->status === 204, 'analytics request completes normally');
    return ($response->headers['X-Hizliulasim-Analytics-Events'] ?? '') === 'omit';
}
$today = hizliulasim_analytics_today();
$day = $today->format('Y-m-d');
$network = 'hosting-' . str_repeat('a', 32);
$other = 'hosting-' . str_repeat('b', 32);
$stop = '/otobus-duraklari/durak-';
expect_scan(!visit(1, 1, $stop . '1', $network, 'google'), 'search referral on shared IP');
expect_scan(!visit(2, 1, $stop . '2', $other), 'other IP');
expect_scan(!visit(3, 1, $stop . '3', $network), 'normal navigation');
expect_scan(!visit(3, 2, '/yol-tarifi', $network), 'second page');
for ($i = 4; $i <= 8; $i++) {
    expect_scan(visit($i, 1, $stop . $i, $network) === ($i === 8), 'five distinct one-shot direct views');
    if ($i === 4) hizliulasim_analytics_save_traffic_check(tab($i), 'clear');
}
hizliulasim_analytics_save_traffic_check(tab(8), 'clear');
expect_scan(hizliulasim_analytics_traffic_check_report($day)['suspicious'] === 5, 'earlier and later clear cannot undo scan');
$heartbeat = hizliulasim_analytics_record_presence(new WP_REST_Request([
    'x-hizliulasim-analytics-tab' => tab(4), 'x-hizliulasim-analytics-path' => $stop . '4',
    'x-hizliulasim-analytics-sequence' => '1',
]));
expect_scan(isset($heartbeat->headers['X-Hizliulasim-Analytics-Events']), 'prior session stops secondary events');
foreach ([[9, 'ordinary', 12], [10, $other, 6]] as [$session, $networkKey, $limit]) {
    for ($n = 1; $n <= $limit; $n++) {
        expect_scan(visit($session, $n, $stop . (100 + $n), $networkKey, 'unattributed', 'TR') === ($n === $limit), 'distinct path burst');
    }
}
$live = hizliulasim_analytics_realtime();
$audit = hizliulasim_analytics_scan_audit($day, substr($day, 0, 8) . '01', $day, time());
expect_scan(array_values($audit['totals']) === [[10, 3], [10, 3], [10, 3]], 'audit reconciles live, daily and monthly visitors');
$de = array_filter($audit['rows'], fn($row) => $row->country_code === 'DE' && str_starts_with($row->page_path, $stop));
expect_scan(array_sum(array_column($de, 'suspicious')) === 5 && array_sum(array_column($de, 'hosted')) === 8, 'other countries distinguish hosting and confirmed exclusions');
expect_scan(!str_contains(json_encode($audit), str_repeat('a', 32)), 'audit never exposes network keys');
expect_scan($live['presence'] === ['now'=>3, 'last_5'=>3, 'last_30'=>3], 'live visitors');
expect_scan(array_sum($live['minutes']) === 3 && array_sum(array_column($live['pages'], 'sessions')) === 3, 'graph and last pages');
expect_scan(hizliulasim_analytics_realtime(null, true)['excluded']['last_30'] === 7, 'separate suspicious list');
$history = hizliulasim_analytics_history($today);
expect_scan($history['last_7'] === 3 && $history['last_30'] === 3 && $history['series'][29]['count'] === 3, 'daily and rolling');
expect_scan(hizliulasim_analytics_page_history($stop . '4', $today, $today)[0]['count'] === 0, 'excluded URL');
foreach (['day', 'month'] as $period) {
    $start = $period === 'day' ? $today : $today->modify('first day of this month');
    $end = $period === 'day' ? $today : $today->modify('last day of this month');
    $report = hizliulasim_analytics_period_report($period, $start, $end);
    expect_scan($report['total'] === 3 && count($report['pages']) === 4, 'Excel totals and pages ' . $period);
    $platform = hizliulasim_analytics_platforms_between($period, $day, $day);
    expect_scan(array_sum(array_column($platform, 'hits')) === 4 && array_sum(array_column($platform, 'sessions')) === 3, 'platform ' . $period);
    foreach (['source', 'country'] as $dimension) {
        $report = hizliulasim_analytics_attribution_between($period, $dimension, $day, $day);
        expect_scan(array_sum(array_column($report, 'sessions')) === 3, $period . ' ' . $dimension);
    }
}
for ($n = 1; $n <= 15; $n++) {
    expect_scan(!visit(11, $n, '/', $network, 'unattributed', 'JP'), 'repeated refresh is not a scan');
}
hizliulasim_analytics_cleanup_scans(time() + 601);
$audit = hizliulasim_analytics_scan_audit($day, substr($day, 0, 8) . '01', $day, time());
expect_scan(array_sum(array_column($audit['rows'], 'hosted')) === 0 && count(array_filter($audit['rows'], fn($row) => $row->country_code === 'DE')) === 5, 'country audit remains after network expiry');
expect_scan((int)$wpdb->get_var('SELECT COUNT(*) FROM ' . hizliulasim_analytics_scan_table()) === 0, 'expiring samples');
expect_scan(hizliulasim_analytics_traffic_check_report($day)['suspicious'] === 7, 'exclusions survive sample expiry');
// Existing HK, SG and US sessions leave reports immediately. Subsequent visits write only
// a country marker, independent of referrer, network ranges and bot checks.
$first = substr($day, 0, 8) . '01';
$last = $today->modify('last day of this month')->format('Y-m-d');
$otherDay = $day === $first ? $last : $first;
$logOnlyTabs = ['HK' => 40, 'SG' => 50, 'US' => 60];
foreach ($logOnlyTabs as $code => $id) {
    hizliulasim_analytics_track_day(tab($id), $day, $stop . $id, 'google', $code, 'web');
    hizliulasim_analytics_track_presence(tab($id), time(), $stop . $id, 1, 'google');
    expect_scan(hizliulasim_analytics_country_log_count('day', $day, $day, $code) === 1, "legacy {$code} available before installing log");
}
foreach ($logOnlyTabs as $code => $id) {
    $new = $id + 1;
    expect_scan(visit($id, 2, $stop . $new, 'ordinary', 'google', $code), "returning {$code} session omits events");
    expect_scan(visit($new, 1, $stop . ($id + 2), $network, 'unattributed', $code), "new {$code} session omits events");
    expect_scan(visit($new, 2, $stop . ($id + 3), $network, 'unattributed', $code), "{$code} second page");
    hizliulasim_analytics_log_country(tab($new), $otherDay, $code);
    hizliulasim_analytics_record_presence(new WP_REST_Request(['x-hizliulasim-analytics-tab'=>tab($new), 'x-hizliulasim-analytics-country'=>$code, 'x-hizliulasim-analytics-path'=>$stop . ($id + 2)]));
    foreach ([hizliulasim_analytics_pages_table(), hizliulasim_analytics_presence_table(), hizliulasim_analytics_scan_table(), hizliulasim_analytics_traffic_check_table()] as $table) {
        expect_scan((int)$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$table} WHERE tab_hash = %s", hash('sha256', tab($new)))) === 0, "no {$code} entry in {$table}");
    }
    expect_scan(hizliulasim_analytics_page_history($stop . $id, $today, $today)[0]['count'] === 0, "legacy {$code} URL excluded");
}
hizliulasim_analytics_log_country(tab(42), $otherDay, 'HK');
expect_scan(visit(52, 1, '/otobus-hatlari/ankara/217', 'ordinary', 'google', 'SG'), 'additional Singapore visit');
$checkLogs = static function () use ($day, $first, $last): void {
    foreach (['HK' => [2, 3], 'SG' => [3, 3], 'US' => [2, 2]] as $code => [$daily, $monthly]) {
        expect_scan(hizliulasim_analytics_country_log_count('day', $day, $day, $code) === $daily, "{$code} separate day");
        expect_scan(hizliulasim_analytics_country_log_count('month', $first, $last, $code) === $monthly, "{$code} monthly distinct");
    }
};
$checkLogs();
expect_scan(hizliulasim_analytics_realtime()['presence'] === ['now'=>4, 'last_5'=>4, 'last_30'=>4], 'no old or new country-only presence');
expect_scan(hizliulasim_analytics_realtime(null, true)['excluded']['last_30'] === 7, 'country is not a bot verdict');
// Pre-filter sessions may already have a BotID verdict. Do not expose their URLs in the country audit.
expect_scan(hizliulasim_analytics_save_traffic_check(tab(40), 'verified'), 'historical HK check');
expect_scan(hizliulasim_analytics_save_traffic_check(tab(50), 'suspicious'), 'historical SG check');
expect_scan(hizliulasim_analytics_save_traffic_check(tab(60), 'suspicious'), 'historical US check');
$audit = hizliulasim_analytics_scan_audit($day, $first, $last, time());
expect_scan($audit !== null && !array_intersect(array_keys($logOnlyTabs), array_column($audit['rows'], 'country_code')), 'no country-only URLs in the audit');
expect_scan(in_array('DE', array_column($audit['rows'], 'country_code'), true), 'other country checks remain visible');
$checkLogs();
expect_scan(hizliulasim_analytics_history($today)['last_30'] === 4, 'no country-only rolling visits');
expect_scan(array_column(hizliulasim_analytics_countries_between($day, $day), 'sessions', 'code') == ['DE'=>3, 'JP'=>1], 'countries before archive');
hizliulasim_analytics_cleanup_details($today->modify('+3 months'));
expect_scan((int)$wpdb->get_var('SELECT COUNT(*) FROM ' . hizliulasim_analytics_pages_table()) === 0, 'raw tests have been archived');
expect_scan(array_column(hizliulasim_analytics_countries_between($day, $day), 'sessions', 'code') == ['DE'=>3, 'JP'=>1], 'countries after archive');
$checkLogs();
expect_scan((int)$wpdb->get_var("SELECT COUNT(*) FROM ".hizliulasim_analytics_country_log_table()." WHERE tab_hash <> ''") === 0, 'no key left in archive');
foreach (['day', 'month'] as $period) {
    $start = $period === 'day' ? $today : $today->modify('first day of this month');
    $end = $period === 'day' ? $today : $today->modify('last day of this month');
    $report = hizliulasim_analytics_period_report($period, $start, $end);
    expect_scan($report['total'] === 4 && count($report['pages']) === 5, 'archive retains visitor-only pages ' . $period);
    $platform = hizliulasim_analytics_platforms_between($period, $start->format('Y-m-d'), $end->format('Y-m-d'));
    expect_scan(array_sum(array_column($platform, 'hits')) === 19 && array_sum(array_column($platform, 'sessions')) === 4, 'archive platform ' . $period);
}
// Isolate an additional cohort after the archive, using a fresh hour's network code.
$fresh = 'hosting-' . str_repeat('c', 32);
$now = time();
for ($id = 20; $id <= 25; $id++) {
    $seen = $now - 40 - ($id === 20 ? 601 : 0);
    $path = $stop . $id;
    hizliulasim_analytics_track_day(tab($id), $day, $path, 'unattributed', 'TR', 'web');
    hizliulasim_analytics_track_presence(tab($id), $seen, $path, 1, 'unattributed');
    hizliulasim_analytics_detect_scan(tab($id), $day, $path, $fresh, $seen);
    if ($id === 21) hizliulasim_analytics_track_presence(tab($id), $now, $path, 1, 'unattributed');
}
expect_scan(hizliulasim_analytics_traffic_check_report($day)['suspicious'] === 0, 'expired sample and heartbeat do not contribute');
expect_scan(visit(26, 1, $stop . '26', $fresh, 'unattributed', 'TR'), 'same policy in Turkey');
expect_scan(hizliulasim_analytics_traffic_check_report($day)['suspicious'] === 5, 'only five candidates were excluded');

// Add province tracking to an existing database. Check the write and the visitor filter together.
$provinceReport = static function (string $period, string $first, string $last): array {
    $countries = $period === 'day' ? hizliulasim_analytics_countries_between($first, $last)
        : hizliulasim_analytics_attribution_between('month', 'country', $first, $last);
    return hizliulasim_analytics_provinces_between($period, $first, $last, $countries);
};
foreach (['82', '34,06', 'Ankara', '6', '00'] as $invalid) {
    visit(80, 1, '/', 'ordinary', 'google', 'TR', $invalid);
}
visit(81, 1, '/', 'ordinary', 'google', 'DE', '34');
expect_scan(!get_option(HIZLIULASIM_ANALYTICS_PROVINCE_OPTION), 'invalid and foreign regions never trigger a migration');
visit(80, 2, '/yol-tarifi', 'ordinary', 'google', 'TR', '06');
visit(80, 3, '/', 'ordinary', 'google', 'TR', '34');
visit(81, 2, '/', 'ordinary', 'google', 'TR', '34');
visit(82, 1, '/', 'ordinary', 'google', 'TR', '81');
hizliulasim_analytics_save_traffic_check(tab(82), 'suspicious');
$pagesTable = hizliulasim_analytics_pages_table();
expect_scan((int)$wpdb->get_var("SELECT COUNT(*) FROM {$pagesTable} WHERE province_code <> ''
    AND (country_code <> 'TR' OR page_path <> '')") === 0, 'only Turkish site markers store a province');
expect_scan((int)$wpdb->get_var("SELECT COUNT(*) FROM {$pagesTable} WHERE province_code <> ''") === 2,
    'changing country cannot overwrite a foreign session');
$todayProvinces = array_column($provinceReport('day', $day, $day), 'sessions', 'code');
expect_scan(($todayProvinces['06'] ?? 0) === 1 && !isset($todayProvinces['34'], $todayProvinces['81'])
    && count($todayProvinces) === 2 && isset($todayProvinces['']), 'first province wins, old TR sessions unknown, suspicious session absent');

$first = '2023-03-01';
$second = '2023-03-02';
$end = '2023-03-31';
foreach ([
    [100, $first, 'TR', '34'], [100, $second, 'TR', '35'],
    [101, $first, 'DE', ''], [101, $second, 'TR', '06'],
    [102, $first, 'TR', ''], [102, $second, 'TR', '01'],
    [103, $first, 'TR', ''], [103, $second, 'DE', ''],
    [104, $first, 'TR', '34'], [105, $first, '', ''],
] as [$id, $date, $country, $province]) {
    expect_scan(hizliulasim_analytics_track_day(tab($id), $date, '/', 'google', $country, 'web', $province), 'province fixture');
}
$dailyProvinces = $provinceReport('day', $first, $end);
$monthlyProvinces = $provinceReport('month', $first, $end);
expect_scan(array_column($dailyProvinces, 'sessions', 'code') == ['34'=>2, ''=>2, '35'=>1, '06'=>1, '01'=>1],
    'daily export groups just the Turkish sessions of each day');
expect_scan(array_column($monthlyProvinces, 'sessions', 'code') === [34=>2, '01'=>1, ''=>1]
    && $monthlyProvinces[0]['code'] === '34' && $monthlyProvinces[1]['label'] === 'Adana',
    'first monthly country and first known province agree across days');
expect_scan(hizliulasim_analytics_archive_attribution('2023-04-01'), 'archive first pass');
expect_scan($provinceReport('month', $first, $end) === $monthlyProvinces, 'overlapping aggregates never double count');
hizliulasim_analytics_cleanup_details(new DateTimeImmutable('2023-06-01'));
expect_scan((int)$wpdb->get_var("SELECT COUNT(*) FROM {$pagesTable} WHERE view_date BETWEEN '2023-03-01' AND '2023-03-31'") === 0
    && $provinceReport('day', $first, $end) === $dailyProvinces && $provinceReport('month', $first, $end) === $monthlyProvinces,
    'daily and monthly province aggregates survive deletion of the session markers');
echo "PASS ({$assertions} MariaDB scan checks)\n";
