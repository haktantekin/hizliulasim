<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
require __DIR__ . '/../mu-plugins/hizliulasim-eskisehir/source.php';
require __DIR__ . '/../mu-plugins/hizliulasim-eskisehir/maps.php';

function check_map(bool $ok, string $message): void
{
    if (!$ok) {
        throw new RuntimeException($message);
    }
}

function map_line(string $slug, string $color, string $from, string $to): array
{
    return ['code' => explode('-', $slug)[0], 'slug' => $slug, 'color' => $color, 'directions' => [
        ['id' => 'outbound', 'name' => $from], ['id' => 'return', 'name' => $to],
    ]];
}

$pilot = json_decode(file_get_contents(__DIR__ . '/../../src/data/eskisehir-pilot-route-maps.json'), true, 32, JSON_THROW_ON_ERROR);
$data = ['stops' => [], 'routes' => []];
foreach ($pilot['stops'] as $stop) {
    $data['stops'][] = [
        'id' => (int) $stop['id'], 'n' => $stop['code'] ?? $stop['name'], 'd' => $stop['name'],
        'p' => [['y' => $stop['latitude'], 'x' => $stop['longitude']]],
    ];
}
foreach (array_reverse($pilot['routes'], true) as $id => $route) {
    $data['routes'][] = [
        'id' => $id, 'a' => true, 'tp' => 1, 'n' => in_array($id, [118215, 118216], true) ? '11S' : '11K',
        'd' => $route['origin'] . ' - ' . $route['destination'],
        's' => array_map('intval', $route['stopIds']), 'path' => $route['polyline'],
    ];
}
$fixture = $data['routes'][0];
foreach ([
    [1, '91S1', 'TERMİNAL - HAN Akdere'], [2, '91S2', 'HAN Gökçekuyu - TERMİNAL'],
    [3, '4K-NÖBET', 'YILDIZ-HIZIR BEY YURDU'], [4, 'ODPRİNG', 'ODUNPAZARI YÖNÜ GECE RİNG HATTI'],
    [5, 'ODP1RİNG', 'ŞEHİR HASTANESİ YÖNÜ GECE RİNG HATTI'], [6, 'OGÜEKS', 'ESOGÜ - ODUNPAZARI'],
    [7, '120S', 'MERKEZ - YENİ DURAK'], [8, '120S', 'YENİ DURAK - MERKEZ (İLAVE)'],
] as [$id, $key, $title]) {
    $data['routes'][] = ['id' => $id, 'n' => $key, 'd' => $title] + $fixture;
}
$data['routes'][] = ['id' => 9, 'a' => false] + $fixture;
$catalog = hu_eskisehir_map_catalog(json_encode($data, JSON_THROW_ON_ERROR));
$red = hu_eskisehir_line_maps(map_line('11-kirmizi', 'KIRMIZI', 'ODUNPAZARI', 'KARACAŞEHİR MH.'), $catalog);
$black = hu_eskisehir_line_maps(map_line('11-siyah', 'SİYAH', 'ODUNPAZARI', 'ÖMÜR'), $catalog);
check_map(array_column($red, 'id') === ['118219', '118217', '72790', '72791'], 'Red 11 branches must not depend on feed order');
check_map(array_column($red, 'variant') === ['Karacaşehir', 'Karacaşehir', 'Eşenkara', 'Eşenkara'], 'Keep the Eşenkara branch');
check_map(array_column($black, 'id') === ['118215', '118216'] && count($black[0]['stops']) === 35, 'Never mix colours');
check_map(array_column($black[0]['stops'], 'id') === $pilot['routes'][118215]['stopIds'], 'Stop sequence preserved');
check_map($black[0]['polyline'] === $pilot['routes'][118215]['polyline'], 'Use the full track');
check_map(hu_eskisehir_map_stop(['id' => 7, 'n' => 'KARACAŞEHİR', 'd' => '2508', 'p' => [['x' => 30, 'y' => 39]]])['code'] === '2508', 'Reverse code fields');
check_map(hu_eskisehir_map_stop(['id' => 8, 'n' => '1789', 'd' => '', 'p' => [['x' => 30, 'y' => 39]]])['name'] === 'Durak 1789', 'Code-only stops have no invented name');
foreach ([
    ['91-siyah', 'Siyah', 'OTOGAR', 'HAN', ['1','2']],
    ['4-kirmizi', 'Kırmızı', 'ESTÜ', 'SAKARYA 1 CD.', ['3']],
    ['998-siyah', 'Siyah', 'OTOGAR - ŞEHİR HASTANESİ YÖNÜ', 'OTOGAR - ODUNPAZARI YÖNÜ', ['5','4']],
    ['999-siyah', 'Siyah', 'OTOGAR - ŞEHİR HASTANESİ YÖNÜ', 'OTOGAR - ODUNPAZARI YÖNÜ', []],
    ['0-siyah', 'Siyah', 'ODUNPAZARI', 'ESOGÜ', ['6']],
    ['0', '', 'OTOGAR', 'OTOGAR', []],
    ['120-siyah', 'Siyah', 'MERKEZ', 'YENİ DURAK', ['7','8']],
    ['120-siyah-hat-7', 'Siyah', 'MERKEZ', 'YENİ DURAK', []],
] as [$slug, $color, $from, $to, $expected]) {
    $mapped = hu_eskisehir_line_maps(map_line($slug, $color, $from, $to), $catalog);
    check_map(array_column($mapped, 'id') === $expected, 'Wrong service match for ' . $slug);
}
foreach (['missing', 'reversed', 'truncated', 'coordinates', 'duplicate'] as $issue) {
    $broken = $data;
    switch ($issue) {
        case 'missing': $broken['routes'][0]['s'][0] = 123456789; break;
        case 'reversed': $broken['routes'][0]['s'] = array_reverse($fixture['s']); break;
        case 'truncated': $broken['routes'][0]['path'] = substr($fixture['path'], 0, -1); break;
        case 'coordinates': $broken['stops'][0]['p'][0]['x'] = 0; break;
        case 'duplicate': $broken['routes'][] = $fixture; break;
    }
    try {
        hu_eskisehir_map_catalog(json_encode($broken, JSON_THROW_ON_ERROR));
    } catch (RuntimeException) {
        continue;
    }
    throw new RuntimeException('Accepted broken map source: ' . $issue);
}
echo "Eskişehir map validation, route identities, ordered stops, alternatives and night services passed.\n";
