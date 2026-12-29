<?php
define('ABSPATH', __DIR__);
function add_action($event, $callback) { $GLOBALS['actions'][$event] = $callback; }
function add_filter($event, $callback) { $GLOBALS['filters'][$event] = $callback; }
function wp_next_scheduled($event) { return $GLOBALS['scheduled'][$event] ?? false; }
function wp_schedule_event($time, $period, $event) { $GLOBALS['scheduled'][$event][] = $period; }
function wp_clear_scheduled_hook($event) { unset($GLOBALS['scheduled'][$event]); }
function register_activation_hook($file, $handler) { $GLOBALS['activate'] = $handler; }
function register_deactivation_hook($file, $handler) { $GLOBALS['deactivate'] = $handler; }
function sanitize_text_field($field) { return trim(strip_tags($field)); }
function get_option($key, $default) { return $GLOBALS['options'][$key] ?? $default; }
function update_option($key, $value, $autoload) { $GLOBALS['options'][$key] = $value; }
function add_option($key, $value, $unused, $autoload) {
    if (isset($GLOBALS['options'][$key])) return false;
    $GLOBALS['options'][$key] = $value;
    return true;
}
function delete_option($key) { unset($GLOBALS['options'][$key]); }
function hu_get_duty_pharmacies() {
    return new class { public function get_data() { return ['pharmacies' => $GLOBALS['legacy'] ?? []]; } };
}
function hu_duty_pharmacy_identity($row) {return $row['name'] . '|' . $row['address'];}
function wp_safe_remote_get($url, $args) {
    if (str_starts_with($url, HU\NationalPharmacies\TITCK_URL . '?harita=')) {
        check($args['redirection'] === 0 && !isset($args['body']) && $args['cookies'] === ['guest-session'], 'Map within same guest lookup');
        $GLOBALS['mapRequests'][] = $url;
        return $GLOBALS['mapHtml'];
    }
    if ($url === HU\NationalPharmacies\TITCK_URL) return $GLOBALS['form'] ?? '';
    if ($url === HU\NationalPharmacies\TITCK_URL . '?nobetci=Result') {
        check(!isset($args['body']) && $args['cookies'] === ['guest-session'], 'Only the guest cookies accompany GET');
        return $GLOBALS['official'];
    }
    if (str_starts_with($url, HU\NationalPharmacies\REFERENCE_URL)) {
        $GLOBALS['requests'][] = $url;
        return $GLOBALS['referenceHtml'];
    }
    return str_contains($url,'eczaneadresi.com') ? $GLOBALS['primary'] : $GLOBALS['backup'];
}
function wp_remote_retrieve_cookies($response) { return ['guest-session']; }
function wp_safe_remote_post($url, $args) {
    check($url === HU\NationalPharmacies\TITCK_URL . '?submit', 'Fixed public destination');
    check($args['cookies'] === ['guest-session'] && $args['body']['token'] === 'test-value', 'Uses the fresh public form');
    check($args['body']['ilkod-address-il'] === '34', 'İstanbul province code');
    return $GLOBALS['redirect'] ?? $GLOBALS['official'];
}
function wp_remote_retrieve_response_code($response) {return is_array($response) && isset($response['location']) ? 302 : ($response['http'] ?? 200);}
function wp_remote_retrieve_header($response, $name) {return $response[$name] ?? '';}
function wp_remote_retrieve_body($response) {return is_string($response) ? $response : json_encode($response);}
function rest_ensure_response($data) {
    return new class($data) {
        function __construct(public $data) {}
        function header(...$args) {}
        function get_data() { return $this->data; }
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
use function HU\NationalPharmacies\titck_day;
use const HU\NationalPharmacies\{CITIES,PROVINCE_CODES};
check(count(array_unique(PROVINCE_CODES))===81 && !array_diff_key(CITIES,PROVINCE_CODES), 'All province codes');
$when=time();
$date=local_time($when,'d/m/Y');
$next=local_time($when+86400,'d/m/Y');
$form='<form id="mainForm" action="/saglik-titck-nobetci-eczane-sorgulama?submit"><input name="token" value="test-value"><input name="nobetTarihi" value="'.$date.'"></form>';
$example='<tr><td>Adalar</td><td>Örnek</td><td>Adres</td><td>0 - (216) 123 - 4567 <td>19:00 '.$date.'<td>09:00 '.$next.'</td><td><span> Onaylanmış</span></td><td>Harita</td></tr>';
$official='<dl><dt>İl</dt><dd>İSTANBUL</dd><dt>Seçilen Tarih</dt><dd>'.$date.' <br>Gece nöbetleri</dd></dl>'.
    '<table data-paginate="20" id="searchTable"><caption>Nöbetçi Eczane Bilgileri</caption><tbody>'.$example.
    str_replace('Örnek','İkinci',$example).'</tbody></table>';
$day=titck_day('istanbul',$official,$when);
check(count($day['records'])===2 && reset($day['records'])['phone']==='02161234567','Dated table with implied cell endings');
check(!titck_day('izmir',$official,$when),'Wrong province');
check(!titck_day('istanbul',$official,$when+86400),'Wrong date');
check(!titck_day('istanbul',str_replace('19:00','25:00',$official),$when),'Invalid clock');
check(!titck_day('istanbul',str_replace('Onaylanmış','Beklemede',$official),$when),'Unapproved');
check(!titck_day('istanbul',str_replace('</table>','',$official),$when),'Truncated table');
check(!titck_day('istanbul',$form,$when),'A form or queue response is not a schedule');
check(!titck_day('istanbul',str_replace('Adalar','Çankaya',$official),$when),'Exclude a different province in the İstanbul table');
$redirect=['location'=>'https://example.org/saglik-titck-nobetci-eczane-sorgulama?nobetci=Result'];
check(!HU\NationalPharmacies\fetch_titck('istanbul',$when),'Reject external redirects');
$redirect=['location'=>'/saglik-titck-nobetci-eczane-sorgulama?nobetci=Result'];
$primary=['status'=>'pending'];
refresh('istanbul');
$legacy=[['id'=>'ibb-1','name'=>'Örnek','address'=>'Adres','latitude'=>40.88,'longitude'=>29.10]];
$public=collection()->data;
check(count($public['pharmacies'])===2 && $public['coveredProvinces']===['İstanbul'], 'Full İstanbul schedule');
check($public['pharmacies'][0]['latitude']===40.88 && $public['pharmacies'][1]['latitude']===null, 'Only matching pin');
check(str_contains($public['attribution'],'TİTCK'), 'Source attribution');
$official='';
refresh('istanbul');
check(count(collection()->data['pharmacies'])===2,'Network failure keeps valid timed records');
$refWhen=strtotime('2026-12-29T12:00:00+03:00');
$refDate=local_time($refWhen);
$refRow=['@type'=>'Pharmacy','name'=>'Örnek Eczanesi','telephone'=>'02161234567',
    'address'=>['streetAddress'=>'Adres', 'addressRegion'=>'İstanbul','addressLocality'=>'Adalar','addressCountry'=>'TR'],
    'geo'=>['latitude'=>40.88,'longitude'=>29.1],
    'openingHoursSpecification'=>['validFrom'=>$refDate,'validThrough'=>'2026-12-30','opens'=>'19:00','closes'=>'09:00']];
function reference_html($items) {
    $data=['@type'=>'ItemList','itemListElement'=>array_map(static fn($row)=>['item'=>$row],$items)];
    return '<html><link rel="canonical" href="https://www.nobetcieczaneler.org/nobetci-eczane/istanbul">'.
        '<header class="page-heading">29 Aralık 2026 — '.count($items).' nöbetçi</header>'.
        '<script type="application/ld+json">'.json_encode($data).'</script></html>';
}
use function HU\NationalPharmacies\{reference_day,refresh_reference,city_schedule};
use function HU\NationalPharmacies\same_address;
check(same_address('Hadımköy Mah. Göçmen Sok. No:22C','Hadımköy Mahallesi, Göçmen Sokak No: 22 / C Arnavutköy / İstanbul'),'Normalise street abbreviations');
check(!same_address('Göçmen Sok. No:22','Göçmen Sokak No: 22/A'),'Different door');
check(!same_address('Göçmen Sok. No:22','Göçmen Caddesi No: 22'),'Different street');
check(!same_address('Mahalle','Mahalle'),'Insufficient address');
$extra=$refRow;
$extra['name']='Farklı Eczanesi';
$extra['address']['addressLocality']='Esenyurt';
$extra['telephone']='02120000000';
$referenceHtml=reference_html([$refRow,$extra]);
check(!reference_day('istanbul',$referenceHtml,$refWhen+86400),'Reject stale reference day');
check(!reference_day('istanbul',str_replace('2 nöbetçi','3 nöbetçi',$referenceHtml),$refWhen),'Reject incomplete item list');
check(!reference_day('adana',$referenceHtml,$refWhen),'Reject wrong city reference');
check(!reference_day('istanbul',str_replace('09:00','24:95',$referenceHtml),$refWhen),'Reject malformed time');
$one=reset($day['records']);
$one['startsAt']=$refWhen+7*3600;
$one['endsAt']=$refWhen+21*3600;
$key=PREFIX.'istanbul';
$GLOBALS['options']=[$key=>['attempt'=>$refWhen, 'days'=>[$refDate=>['source'=>'titck','records'=>['a'=>$one]]]]];
$requests=[];
refresh_reference(['istanbul'=>$GLOBALS['options'][$key], 'adana'=>['attempt'=>$refWhen]],$refWhen);
$state=$GLOBALS['options'][$key];
refresh_reference(['adana'=>['attempt'=>$refWhen]],$refWhen+5);
refresh_reference(['istanbul'=>$state],$refWhen+120);
check(count($requests)===1 && str_ends_with($requests[0],'/istanbul'),'Prioritise İstanbul, respect cache');
$out=city_schedule($state,$refWhen);
check(count($out)===2 && $out['a']['pinSource']==='reference' && $out['a']['latitude']===40.88,'Attach pin and add missing district once');
check(count(city_schedule($state,$refWhen+13*3600))===2 && !city_schedule($state,$refWhen+21*3600),'Expire at exact overnight boundary');
$state['days'][$refDate]=['records'=>[]];
check(!city_schedule($state,$refWhen),'No additions on official empty day');
unset($extra['openingHoursSpecification']);
$list=reference_day('istanbul',reference_html([$extra]),$refWhen);
$dated=['reference'=>[$refDate=>$list]];
$out=city_schedule($dated,$refWhen);
check(count($out)===1 && !isset(reset($out)['dutyStatus']) && !city_schedule($dated,$refWhen+14401),'Date-only fallback has no implied hours and is rechecked');
$GLOBALS['options']=[];
$legacy=[];
use function HU\NationalPharmacies\verified_istanbul_pin;
$funda = [
    'id'=>'titck-istanbul-new-shift', 'province'=>'İstanbul', 'district'=>'Başakşehir', 'name'=>'FUNDA',
    'address'=>'Başakşehir Mah. Prof. Dr. Necmettin Erbakan Cad.Newista Life No: 5B', 'phone'=>'02124863836',
    'latitude'=>null, 'longitude'=>null, 'startsAt'=>time()-60, 'endsAt'=>time()+3600,
];
foreach ([
    ['name'=>'ÇİÇEK'], ['district'=>'Esenyurt'], ['province'=>'Ankara'], ['id'=>'ibb-123'],
    ['address'=>str_replace('5B','5A',$funda['address'])],
] as $change) check(!verified_istanbul_pin($change + $funda),'Exact TİTCK identity required');
$key=PREFIX.'istanbul';
$today=local_time(time());
$GLOBALS['options'][$key]['days'][$today]['records']=[$funda['id']=>$funda];
$mapped=collection()->data['pharmacies'][0];
check($mapped['latitude']===41.0994415 && $mapped['longitude']===28.7892189,'Use verified coordinates for an existing shift');
$GLOBALS['options'][$key]['days'][$today]['records'][$funda['id']]=['latitude'=>41.1,'longitude'=>28.8]+$funda;
check(collection()->data['pharmacies'][0]['latitude']===41.1, 'Keep a newer pin');
$GLOBALS['options'][$key]['days'][$today]['records'][$funda['id']]=['endsAt'=>time()-1]+$funda;
check(!collection()->data['pharmacies'], 'A verified pin never creates a duty');
$GLOBALS['options']=[];
require __DIR__ . '/national-pharmacy-pins.php';
if (isset($argv[1])) {
    ($GLOBALS['activate'])();
    $rows = collection()->data['pharmacies'];
    $provinces = array_unique(array_column($rows, 'province'));
    printf("%d provinces, %d rows, %d mapped\n", count($provinces), count($rows), count(array_filter(array_column($rows, 'latitude'))));
    check(count($provinces) === 81 && count(array_unique(array_column($rows, 'id'))) === count($rows), 'Seed');
}
echo "OK\n";
