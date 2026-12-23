<?php
define('ABSPATH', __DIR__);
function add_action(...$args) {}
function add_filter(...$args) {}
function register_activation_hook($file, $handler) { $GLOBALS['activate'] = $handler; }
function register_deactivation_hook(...$args) {}
function sanitize_text_field($field) { return trim(strip_tags($field)); }
function get_option($key, $default) { return $GLOBALS['options'][$key] ?? $default; }
function update_option($key, $value, $autoload) { $GLOBALS['options'][$key] = $value; }
function rest_ensure_response($data) {
    return new class($data) {
        function __construct(public $data) {}
        function header(...$args) {}
    };
}
require dirname(__DIR__) . '/mu-plugins/hizliulasim-national-pharmacies.php';
use function HU\NationalPharmacies\{normalize, merge_day, active_schedule, collection};
function check($ok, $message) { if (!$ok) throw new Exception($message); }

$now = strtotime('2026-12-23T17:00:00+03:00');
$row = [
    'id' => -115, 'name' => 'Deneme', 'city' => 'Ankara', 'district' => 'Çankaya', 'address' => 'Deneme Cad.',
    'timePrecision' => 'exact', 'dutyStart' => '2026-12-23T16:00:00.000Z', 'dutyEnd' => '2026-12-24T05:30:00Z',
];
$payload = [
    'date' => '2026-12-23', 'query' => ['city'=>'ankara'], 'dataSource' => ['fetchedAt'=>'2026-12-23T05:00:00Z'],
    'published' => true, 'total' => 1, 'truncated' => false, 'status' => 'ok', 'pharmacies' => [$row],
];
$day = normalize('ankara', $payload, $now);
$state = merge_day([], $day, $now);
$first = array_values(active_schedule($state, $now))[0];
check($first['opensAt'] === '19:00' && $first['closesAt'] === '08:30' && $first['dutyStatus'] === 'upcoming', 'Turkey time');
check($first['latitude'] === null, 'No pin without coordinates');
$midnight = strtotime('2026-12-24T00:00:00+03:00');
$state = merge_day($state, ['date'=>'2026-12-24','sourceTime'=>$midnight,'records'=>[]], $midnight);
check(array_values(active_schedule($state, $midnight))[0]['dutyStatus'] === 'active', 'Midnight');
check(active_schedule($state, $first['endsAt']) === [], 'Expiry');
foreach ([['published'=>false], ['truncated'=>true], ['date'=>'2026-12-21'], ['total'=>2],
    ['pharmacies'=>[['dutyEnd'=>'2026-02-30T00:00:00Z'] + $row]], ['pharmacies'=>[['city'=>'Bursa'] + $row]],
    ['pharmacies'=>[['timePrecision'=>'unknown'] + $row]]] as $invalid) {
    check(normalize('ankara', $invalid + $payload, $now) === null, 'Invalid feed');
}
if (isset($argv[1])) {
    ($GLOBALS['activate'])();
    $rows = collection()->data['pharmacies'];
    $provinces = array_unique(array_column($rows, 'province'));
    printf("%d provinces, %d rows, %d mapped\n", count($provinces), count($rows), count(array_filter(array_column($rows, 'latitude'))));
    check(count($provinces) === 81 && count(array_unique(array_column($rows, 'id'))) === count($rows), 'Seed');
}
echo "OK\n";
