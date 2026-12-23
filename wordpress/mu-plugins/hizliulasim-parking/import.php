<?php
// District polygons from topografya/veri and parking locations © OpenStreetMap contributors (ODbL).
namespace HizliUlasim\Parking;

defined('ABSPATH') || exit;

const QUERY = '[out:json][timeout:180];area["ISO3166-1"="TR"][admin_level=2]->.tr;nwr["amenity"="parking"]["access"!~"^(private|no|military|permit|residents|delivery|employees)$"](area.tr);out center tags;';

function inside($rings, $x, $y) {
    $in = false;
    foreach ($rings as $ring) {
        $prev = end($ring);
        foreach ($ring as $p) {
            if (($p[1] > $y) !== ($prev[1] > $y)
                && $x < ($prev[0] - $p[0]) * ($y - $p[1]) / ($prev[1] - $p[1]) + $p[0]) {
                $in = !$in;
            }
            $prev = $p;
        }
    }
    return $in;
}

// Group points by degree so only one polygon needs to be decoded at a time.
function locate(&$points) {
    $grid = [];
    foreach ($points as $id => $row) {
        $grid[(int)$row[2]][(int)$row[1]][$id] = true;
    }
    $index = json_decode(file_get_contents(__DIR__.'/index.json'), true);
    $file = fopen(__DIR__.'/districts.bin', 'rb');
    if (!$file || !is_array($index)) return false;
    foreach ($index as [$west,$south,$east,$north,$city,$district,$offset,$size]) {
        $rings = null;
        for ($x = (int)$west; $x <= (int)$east; $x++) {
            for ($y = (int)$south; $y <= (int)$north; $y++) {
                foreach ($grid[$x][$y] ?? [] as $id => $_) {
                    [, $lat, $lon] = $points[$id];
                    if ($lon < $west || $lon > $east || $lat < $south || $lat > $north) continue;
                    if ($rings === null) {
                        fseek($file, $offset);
                        $rings = json_decode(gzdecode(fread($file, $size)), true);
                        if (!$rings) {
                            fclose($file);
                            return false;
                        }
                    }
                    if (inside($rings, $lon, $lat)) {
                        $points[$id][3] = $city;
                        $points[$id][4] = $district;
                        unset($grid[$x][$y][$id]);
                    }
                }
            }
        }
    }
    fclose($file);
    return true;
}

function label($value) {
    if (!is_string($value)) return '';
    $value = trim(strip_tags($value));
    return strlen($value) <= 350 ? $value : '';
}

function parking_type($tags) {
    $types = [
        'surface'=>'Açık', 'underground'=>'Yer altı', 'multi-storey'=>'Katlı',
        'street_side'=>'Yol üstü', 'lane'=>'Yol üstü', 'shoulder'=>'Yol üstü',
        'half_on_kerb'=>'Yol üstü', 'rooftop'=>'Çatı', 'layby'=>'Cep',
        'garage'=>'Kapalı', 'off_street_covered'=>'Kapalı', 'carports'=>'Üstü örtülü',
    ];
    $type = $types[$tags['parking'] ?? ''] ?? '';
    if (($tags['covered'] ?? '') === 'yes' && (!$type || $type === 'Açık')) return 'Üstü örtülü';
    return $type;
}

function parking_row($item) {
    $t = $item['tags'] ?? [];
    $c = $item['center'] ?? $item;
    if (($t['amenity'] ?? '') !== 'parking' || !isset($c['lat'],$c['lon'],$item['type'],$item['id'])
        || !is_numeric($c['lat']) || !is_numeric($c['lon']) || !in_array($item['type'], ['node','way','relation'], true)
        || !in_array($t['access'] ?? '', ['','yes','permissive','designated','unknown','customers','ücretli_otopark'], true)
        || in_array($t['opening_hours'] ?? '', ['closed','off'], true)
        || in_array($t['parking'] ?? '', ['truck','impound_lot','garage_boxes','garages'], true)
        || ($t['disused'] ?? '') === 'yes' || ($t['abandoned'] ?? '') === 'yes') return null;
    $access = $t['access'] ?? '';
    foreach (['vehicle','motor_vehicle','motorcar'] as $key) {
        if (in_array($t[$key] ?? '', ['private','no','military','permit','residents','delivery','employees','destination'], true)) return null;
        if (($t[$key] ?? '') === 'customers') $access = 'customers';
    }
    $name = label($t['name:tr'] ?? $t['name'] ?? '');
    if (preg_match('/personel|yediemin|[öÖ]ğrenci|lojman|resm[iİ] araç|otobüs|taksi durağı|t[ıiI]r park|kamyon park|site sakin|private parking|staff parking|motosiklet|bisiklet/iu', $name)) return null;
    $id = $item['type'][0].(int)$item['id'];
    $addr = label($t['addr:full'] ?? '') ?: implode(' ',array_filter([
        label($t['addr:neighbourhood'] ?? $t['addr:suburb'] ?? ''),
        label($t['addr:street'] ?? $t['addr:place'] ?? ''), label($t['addr:housenumber'] ?? ''),
    ]));
    $fee = isset($t['fee:conditional']) ? '' : (['yes'=>'Ücretli','no'=>'Ücretsiz'][$t['fee'] ?? ''] ?? '');
    $capacity = preg_match('/^[1-9][0-9]{0,4}$/D', $t['capacity'] ?? '') ? (int)$t['capacity'] : 0;
    $hours = label($t['opening_hours'] ?? '');
    $access = $access === 'customers' ? 'Müşterilere özel' : (in_array($access,['yes','permissive'],true) ? 'Genel kullanım' : '');
    return [$id,round($c['lat'],6),round($c['lon'],6),'','',$name,label($t['operator'] ?? ''),
        $addr,parking_type($t),$fee,$capacity,$hours,$access];
}

function build($raw, $minimum = 19000) {
    $stamp = $raw['osm3s']['timestamp_osm_base'] ?? '';
    if (isset($raw['remark']) || !is_string($stamp) || !strtotime($stamp) || !is_array($raw['elements'] ?? null)) return null;
    $points = [];
    foreach ($raw['elements'] as $item) {
        $row = parking_row($item);
        if ($row) $points[$row[0]] = $row;
    }
    if (count($points) < $minimum || !locate($points)) return null;
    $rows = [];
    foreach ($points as $row) {
        if (!$row[3]) continue;
        $key = $row[1].','.$row[2];
        if (!isset($rows[$key]) || count(array_filter($row)) > count(array_filter($rows[$key]))) $rows[$key] = $row;
    }
    if (count($rows) < $minimum || count(array_unique(array_column($rows,3))) !== 81) return null;
    return ['updatedAt'=>$stamp, 'license'=>'© OpenStreetMap contributors, ODbL 1.0 · github.com/topografya/veri',
        'parks'=>array_values($rows)];
}
