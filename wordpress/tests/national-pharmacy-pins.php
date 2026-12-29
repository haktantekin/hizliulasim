<?php
// Included by national-pharmacies.test.php with its WordPress stubs.
use const HU\NationalPharmacies\{CITIES, EVENT, PIN_EVENT, PIN_BATCH_SIZE, PREFIX, TITCK_URL};
use function HU\NationalPharmacies\{collection, local_time, pin_batch, pin_key, pin_match, pin_queue, titck_day, titck_pin};

$actions['init']();
$actions['init']();
check($filters['cron_schedules']([])[PIN_EVENT]['interval'] === 60 && $scheduled[PIN_EVENT] === [PIN_EVENT], 'One per-minute map worker');
check($scheduled[EVENT] === [EVENT], 'Original import remains scheduled');
$deactivate();
check(!$scheduled, 'Clear both schedules');

$href = '/saglik-titck-nobetci-eczane-sorgulama?harita=Goster&index=0';
$link = '<a href="'.$href.'">Haritada Göster</a>';
$official = '<dl><dt>Seçilen Tarih</dt><dd>'.$date.'</dd></dl>'.
    '<table id="searchTable"><caption>Nöbetçi Eczane Bilgileri</caption><tbody>'.
    str_replace('Harita', $link, $example).'</tbody></table>';
$testDay = titck_day('istanbul', $official, $when, $links);
$item = reset($testDay['records']);
check($links === [$item['id']=>'0'] && !isset($item['index']), 'Session-only map link, including index zero');
titck_day('istanbul', str_replace($href, 'https://example.com'.$href, $official), $when, $links);
check(!$links, 'No external map links');
$mapHtml = '<dl><dt>Eczane Adı</dt><dd>Örnek</dd><dt>Eczane Adresi</dt><dd>Adres</dd>'.
    '<dt>Eczane Telefon Numarası</dt><dd>0 - (216) 123 - 4567</dd>'.
    '<dt>Eczane Nöbet Başlangıç Zamanı</dt><dd>19:00 '.$date.'</dd>'.
    '<dt>Eczane Nöbet Bitiş Zamanı</dt><dd>09:00 '.$next.'</dd></dl>'.
    '<div id="mapid"></div><script>var latti = parseFloat(40.88); var longi = parseFloat(29.1);</script>';
check(titck_pin($item, $mapHtml) === [40.88,29.1], 'Detail matches shift');
foreach (['Örnek'=>'Diğer', 'Adres</dd>'=>'Adres 2/37</dd>', '4567'=>'4568', '19:00'=>'18:00', '09:00'=>'08:00',
          '40.88'=>'', '29.1'=>'44.3', 'parseFloat(40.88)'=>'parseFloat(40.88 + 1)'] as $from=>$to) {
    check(titck_pin($item, str_replace($from, $to, $mapHtml)) === null, 'Reject conflicting detail: '.$from);
}
$alt = ['id'=>'ea-istanbul-5', 'name'=>'Örnek Eczanesi', 'phone'=>'+902161234567'] + $item;
check(pin_match($alt, [$item]) === $item, 'Other source with same name, district, address, phone and interval');
foreach (['address'=>'Adres 2', 'district'=>'Kadıköy', 'province'=>'İzmir', 'phone'=>'555', 'endsAt'=>$item['endsAt']+60] as $key=>$value) {
    check(!pin_match([$key=>$value]+$alt, [$item]), 'Cross-source mismatch: '.$key);
}
unset($alt['startsAt'], $alt['endsAt']);
$alt['dutyDate'] = local_time($when);
check(pin_match($alt, [$item]) && !pin_match($alt, [$item, $item]), 'Only unique matches on date-only lists');
$testRows = [];
foreach (CITIES as $slug=>$province) {
    $testRows[] = ['id'=>'ea-'.$slug.'-1', 'province'=>$province] + $item;
    check(pin_queue([end($testRows)], [], $when)[0] === $slug, 'Province coverage '.$slug);
}
check(pin_queue($testRows, ['last'=>['adana'=>$when]], $when)[0] === 'adiyaman', 'Rotate provinces');
check(!pin_queue([['id'=>'12']+$item, ['id'=>'ibb-1']+$item, ['latitude'=>41,'longitude'=>29]+$item], [], $when), 'Leave manual and geocoded records alone');
$many = array_map(static fn($n)=>['id'=>'ea-istanbul-'.$n]+$item, range(0,20));
check(count(pin_queue($many, [], $when)[1]) === PIN_BATCH_SIZE, 'Bound each lookup');

$mapRequests = [];
$options = [PREFIX.'istanbul'=>['days'=>[$today=>$testDay]]];
check(collection()->data['pharmacies'][0]['latitude'] === null && !$mapRequests, 'No HTTP on collection');
$options[PREFIX.'pins_lock'] = time();
pin_batch();
check(!$mapRequests, 'Concurrent worker skipped');
unset($options[PREFIX.'pins_lock']);
$actions[PIN_EVENT]();
$result = collection()->data['pharmacies'];
check(count($result) === 1 && $result[0]['pinSource'] === 'titck' && $result[0]['longitude'] === 29.1, 'Verified pin in public collection');
check(!str_contains(serialize($options), 'guest-session') && !str_contains(serialize($options), 'test-value'), 'Never store the session');
unset($options[PREFIX.'pins']['ran']);
pin_batch();
check($mapRequests === ['https://www.turkiye.gov.tr'.$href], 'Cached shift is not fetched twice');
$entry = $options[PREFIX.'pins']['entries'][pin_key($item)];
check($entry['until'] === $item['endsAt'], 'Keep overnight pins until shift ends');
$record = &$options[PREFIX.'istanbul']['days'][$today]['records'][$item['id']];
$record['address'] = 'Adres 2';
check(collection()->data['pharmacies'][0]['latitude'] === null, 'Retry changed identity without reusing a pin');
$record = ['latitude'=>41.2,'longitude'=>29.2] + $item;
check(collection()->data['pharmacies'][0]['latitude'] === 41.2, 'Prefer a new source coordinate');
$record = $item;
unset($record);
$options[PREFIX.'pins']['entries'][pin_key($item)]['until'] = $when-1;
$mapHtml = str_replace('40.88', '', $mapHtml);
pin_batch();
$retryAt = $options[PREFIX.'pins']['entries'][pin_key($item)]['until'];
check(!pin_queue([$item], $options[PREFIX.'pins'], $when) && $retryAt >= $when+10800, 'Retry incomplete details with delay');
$tomorrow = ['startsAt'=>$item['startsAt']+86400, 'endsAt'=>$item['endsAt']+86400] + $item;
check(pin_queue([$item, $tomorrow], $options[PREFIX.'pins'], $when+86400)[1] === [pin_key($tomorrow)=>$tomorrow], 'New day checks the new shift only');
check(collection()->data['pharmacies'][0]['longitude'] === null, 'Empty details do not hide the shift or create a pin');
unset($options[PREFIX.'pins']);
$mapHtml = ['http'=>429,'retry-after'=>'3600'];
pin_batch();
check($options[PREFIX.'pins']['pause'] >= $when+3600 && !isset($options[PREFIX.'pins_lock']), 'Respect Retry-After and release lock');
$options = [];
