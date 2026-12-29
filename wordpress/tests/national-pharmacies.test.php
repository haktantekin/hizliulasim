<?php
define('ABSPATH', __DIR__);
function add_action(...$args) {}
function add_filter(...$args) {}
function register_activation_hook($file, $handler) { $GLOBALS['activate'] = $handler; }
function register_deactivation_hook(...$args) {}
function sanitize_text_field($field) { return trim(strip_tags($field)); }
function get_option($key, $default) { return $GLOBALS['options'][$key] ?? $default; }
function update_option($key, $value, $autoload) { $GLOBALS['options'][$key] = $value; }
function hu_get_duty_pharmacies() {
    return new class { public function get_data() { return ['pharmacies' => $GLOBALS['legacy'] ?? []]; } };
}
function hu_duty_pharmacy_identity($row) {return $row['name'] . '|' . $row['address'];}
function wp_safe_remote_get($url, $args) { return str_contains($url,'eczaneadresi.com') ? $GLOBALS['primary'] : $GLOBALS['backup']; }
function wp_remote_retrieve_response_code($response) {return 200;}
function wp_remote_retrieve_body($response) {return json_encode($response);}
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
use function HU\NationalPharmacies\{local_records,usable_local,refresh,local_time};
use const HU\NationalPharmacies\PREFIX;
$ankara = ['status'=>'success','date'=>'2026-12-29','html'=>'<div class="inline-box" data-name="TEST" data-district="Çankaya"><h4>Örnek Eczane</h4>
<p>Başkent Caddesi<br>Durak yanı <span>03120000000</span></p><a href="tel:03120000000"></a>
<a href="https://www.google.com/maps/search/?api=1&amp;query=39.92,32.86"></a></div>'];
$izmir = ['Tarih'=>'2026-12-29T08:00:00','Bolge'=>'Konak','Adi'=>'Örnek','Adres'=>'Cadde','LokasyonX'=>'38.4',
    'LokasyonY'=>'27.1','BolgeAciklama'=>'İcap nöbeti'];
$list = local_records('izmir','2026-12-29',[$izmir,$izmir]);
check(count($list)===1 && reset($list)['dutyNote']==='İcap nöbeti' && reset($list)['opensAt']===null, 'Local date is not a start time');
check(!local_records('izmir','2026-12-28',[$izmir]), 'Only the requested date');
check(!local_records('izmir','2026-12-29',[['Tarih'=>'2026-12-29T25:00:00'] + $izmir]), 'Invalid municipal timestamp');
check(!local_records('ankara','2026-12-29',['status'=>'error']+$ankara), 'Ignore upstream error');
check(!local_records('ankara','2026-12-30',$ankara), 'Reject cached Ankara list from another day');
$record = array_values(local_records('ankara','2026-12-29',$ankara))[0];
check($record['name']==='Örnek Eczane' && $record['phone']==='03120000000' && $record['longitude']===32.86, 'Ankara contact and pin');
$primary=['published'=>false, 'status'=>'pending'];
$backup=['date'=>local_time(time())] + $ankara;
refresh('ankara');
$public=collection()->data;
check(count($public['pharmacies'])===1 && $public['automaticStatus']==='partial', 'Fallback coverage');
$saved=$GLOBALS['options'][PREFIX.'ankara'];
check(str_contains($public['attribution'], 'Ankara Eczacı Odası'), 'Include actual local source');
$overnight = reset($saved['local']['records']);
$overnight['startsAt'] = time()-3600;
$overnight['endsAt'] = time()+1200;
$previous = ['days'=>[local_time(time()-86400)=>['records'=>['ea-test'=>$overnight]]]];
check(array_keys(HU\NationalPharmacies\city_schedule($previous + $saved,time())) === ['ea-test'], 'Overnight duplicate keeps exact times');
check(!HU\NationalPharmacies\city_schedule(['days'=>[local_time(time())=>['records'=>[]]]] + $saved,time()), 'Official empty day takes priority');
check(!usable_local($saved,time()+3601), 'Do not indefinitely keep unconfirmed lists');
check(!usable_local(['local'=>['date'=>'2001-01-01','checked'=>time(),'records'=>[$record]]],time()), 'Day rollover');
$backup=[];
refresh('ankara');
check(count(collection()->data['pharmacies'])===1,'Preserve recent backup during transient failure');
$primary=['date'=>local_time(time()),'dataSource'=>['fetchedAt'=>gmdate('c',time()-10)],
    'pharmacies'=>[['dutyStart'=>gmdate('c',time()-20),'dutyEnd'=>gmdate('c',time()+3600)] + $row]]+$payload;
refresh('ankara');
check(count(collection()->data['pharmacies'])===1 && str_starts_with(collection()->data['pharmacies'][0]['id'],'ea-'), 'Prefer exact data');
$GLOBALS['options']=[];
$legacy=[['id'=>'ibb-1','name'=>'Test 1','address'=>'Adres 1'],['id'=>'ibb-2','name'=>'Test 2','address'=>'Adres 2']];
check(count(collection()->data['pharmacies'])===2, 'Preserve all IBB rows');
$legacy=[];
check(collection()->data['automaticStatus']==='unavailable','Empty service');
if (isset($argv[1])) {
    ($GLOBALS['activate'])();
    $rows = collection()->data['pharmacies'];
    $provinces = array_unique(array_column($rows, 'province'));
    printf("%d provinces, %d rows, %d mapped\n", count($provinces), count($rows), count(array_filter(array_column($rows, 'latitude'))));
    check(count($provinces) === 81 && count(array_unique(array_column($rows, 'id'))) === count($rows), 'Seed');
}
echo "OK\n";
