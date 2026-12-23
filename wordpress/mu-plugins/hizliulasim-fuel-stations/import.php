<?php
// District polygons from topografya/veri and station points © OpenStreetMap contributors (ODbL).
namespace HizliUlasim\Fuel;

defined('ABSPATH') || exit;

const QUERY = '[out:json][timeout:140];area["ISO3166-1"="TR"][admin_level=2]->.tr;nwr["amenity"="fuel"](area.tr);out center tags;';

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

function brand($tag, $name) {
    static $brands = null;
    $key = static function ($s) {
        return strtolower(strtr($s, ['İ'=>'i','ı'=>'i','Ü'=>'ü','Ş'=>'ş',' '=>'','.'=>'','-'=>'']));
    };
    if ($brands === null) {
        $brands = ['po'=>'Petrol Ofisi','tp'=>'Türkiye Petrolleri','total'=>'TotalEnergies','7kita'=>'7 Kıta','sahh'=>'Şahh'];
        foreach (explode('|','Petrol Ofisi|Opet|Shell|Aytemiz|BP|TotalEnergies|Türkiye Petrolleri|Lukoil|Alpet|Sunpet|Kadoil|Moil|Termo|Soil|Teco|Energy|Bpet|Aygaz|Best|Petline|Hypco|Milangaz|Memoil|7 Kıta|GO|Class|Starpet|Sanoil|Parkoil|Euroil|SOCAR|Hazar|Turkuaz|Best Oil|Eses|Long|Akpet|Şahh|Pacific|İpragaz|Gulf|Jetpet|Fox|Petroturk|Turkish Oil|Güvenal Gaz|Welloil') as $brand) {
            $brands[$key($brand)] = $brand;
        }
    }
    return $brands[$key($tag ?: $name)] ?? $tag;
}

function build($raw, $minimum = 10000) {
    $stamp = $raw['osm3s']['timestamp_osm_base'] ?? '';
    if (isset($raw['remark']) || !is_string($stamp) || !strtotime($stamp) || !is_array($raw['elements'] ?? null)) return null;
    $points = [];
    foreach ($raw['elements'] as $item) {
        $t = $item['tags'] ?? [];
        $c = $item['center'] ?? $item;
        if (($t['amenity'] ?? '') !== 'fuel' || !isset($c['lat'],$c['lon'],$item['type'],$item['id'])
            || !is_numeric($c['lat']) || !is_numeric($c['lon']) || !in_array($item['type'], ['node','way','relation'], true)
            || in_array($t['access'] ?? '', ['private','no','military'], true)
            || in_array($t['motor_vehicle'] ?? '', ['private','no'], true)
            || in_array($t['opening_hours'] ?? '', ['closed','off'], true)
            || ($t['disused'] ?? '') === 'yes' || ($t['abandoned'] ?? '') === 'yes'
            || ($t['boat'] ?? '') === 'yes' || ($t['seamark:type'] ?? '') === 'small_craft_facility') continue;

        $id = $item['type'][0].(int)$item['id'];
        $name = label($t['name:tr'] ?? $t['name'] ?? '');
        $brand = brand(label($t['brand'] ?? ''), $name);
        $addr = label($t['addr:full'] ?? '') ?: implode(' ', array_filter([
            label($t['addr:neighbourhood'] ?? $t['addr:suburb'] ?? ''),
            label($t['addr:street'] ?? $t['addr:place'] ?? ''), label($t['addr:housenumber'] ?? ''),
        ]));
        $flags = 0;
        foreach ($t as $key => $value) {
            if ($value !== 'yes') continue;
            if (preg_match('/^fuel:(octane_\d+|gasoline|petrol)$/D', $key)) $flags |= 1;
            if ($key === 'fuel:diesel') $flags |= 2;
            if ($key === 'fuel:lpg') $flags |= 4;
        }
        $hours = label($t['opening_hours'] ?? '');
        if (preg_match('/^(?:PH,)?Mo-Su(?:,PH)? 00:00-24:00$/D', $hours)) $hours = '24/7';
        $points[$id] = [$id,round($c['lat'],6),round($c['lon'],6),'','',$brand,$name === $brand ? '' : $name,
            $addr,label($t['phone'] ?? $t['contact:phone'] ?? ''),$hours,$flags];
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
        'stations'=>array_values($rows)];
}
