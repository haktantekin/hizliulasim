<?php

declare(strict_types=1);

namespace HizliUlasim\Gaziantep;

use RuntimeException;
use ZipArchive;
use function HizliUlasim\DatedBusGtfs\{groupTrips, makeDirectory, parseDate, readCsv, readShapes, writeJson};

if (!defined('ABSPATH')) {
    exit;
}

const CITY = 'Gaziantep';

function label(string $value): string
{
    $value = trim((string) preg_replace('/\s+/u', ' ', str_replace("i\u{0307}", 'i', $value)));
    if ($value === '') {
        throw new RuntimeException('Gaziantep hat veya durak adı eksik.');
    }
    return $value;
}

function checkPoint(float $lon, float $lat): void
{
    if ($lon < 35 || $lon > 40 || $lat < 35 || $lat > 39) {
        throw new RuntimeException('Gaziantep koordinatı geçersiz.');
    }
}

/** A weekly UI can represent exactly these three service days. Never combine seasonal or exceptional schedules. */
function serviceSlots(ZipArchive $zip, string $today): array
{
    $days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    $slots = [];
    $fields = ['service_id', 'start_date', 'end_date', ...$days];
    foreach (readCsv($zip, 'calendar.txt', $fields, CITY) as $record) {
        [$id, $start, $end] = $record;
        $slot = array_search(implode('', array_slice($record, 3)), ['1111100', '0000010', '0000001'], true);
        if ($id === '' || isset($slots[$id]) || $slot === false || in_array($slot, $slots, true)
            || parseDate($start, CITY) > $today || parseDate($end, CITY) < $today) {
            throw new RuntimeException('Gaziantep haftalık hizmet takvimi geçersiz veya değişti.');
        }
        $slots[$id] = $slot;
    }
    if (count($slots) !== 3 || $zip->locateName('calendar_dates.txt', ZipArchive::FL_NODIR) !== false) {
        throw new RuntimeException('Gaziantep tarife günleri değişti. Haftalık planı kontrol edin.');
    }
    return $slots;
}

function buildWeekly(string $archive, string $target, string $today): array
{
    $zip = new ZipArchive();
    if ($zip->open($archive, ZipArchive::RDONLY) !== true) {
        throw new RuntimeException('Gaziantep GTFS paketi açılamadı.');
    }
    try {
        $slots = serviceSlots($zip, $today);
        $routes = $codes = $stops = [];
        $modes = ['3' => 'Otobüs', '0' => 'Tramvay', '2' => 'Gaziray'];
        $fields = ['route_id', 'route_short_name', 'route_long_name', 'route_type'];
        foreach (readCsv($zip, 'routes.txt', $fields, CITY) as [$id, $code, $name, $type]) {
            $key = strtoupper($code);
            if ($id === '' || isset($routes[$id]) || !hu_gaziantep_line_code($key) || isset($codes[$key]) || !isset($modes[$type])) {
                throw new RuntimeException('Gaziantep hat bilgileri geçersiz veya yineleniyor.');
            }
            $routes[$id] = ['code' => $code, 'name' => label($name), 'mode' => $modes[$type]];
            $codes[$key] = true;
        }
        $fields = ['stop_id', 'stop_name', 'stop_lat', 'stop_lon'];
        foreach (readCsv($zip, 'stops.txt', $fields, CITY) as [$id, $name, $lat, $lon]) {
            if (!preg_match('/\A[a-zA-Z0-9_-]{1,48}\z/', $id) || isset($stops[$id]) || !is_numeric($lat) || !is_numeric($lon)) {
                throw new RuntimeException('Gaziantep durak bilgileri geçersiz veya yineleniyor.');
            }
            checkPoint((float) $lon, (float) $lat);
            $stops[$id] = ['code' => $id, 'name' => label($name), 'latitude' => (float) $lat, 'longitude' => (float) $lon];
        }
        $counts = array_count_values(array_column($routes, 'mode'));
        if (count($routes) < 150 || count($stops) < 3000 || count($counts) !== count($modes)) {
            throw new RuntimeException('Gaziantep hat, ulaşım türü veya durak listesi eksik.');
        }
        // Reuse the streaming İzmir/Konya parser. It keeps only one trip's stop_times in memory.
        $groups = groupTrips($zip, $routes, $stops, $slots, [], CITY, false);
        $shapes = readShapes($zip, CITY);
    } finally {
        $zip->close();
    }

    makeDirectory($target . '/lines', CITY);
    uasort($routes, static fn ($a, $b) => strcmp($a['code'], $b['code']));
    $directory = $hashes = [];
    $totals = [0, 0, 0];
    $directionCount = 0;
    foreach ($routes as $id => $line) {
        $key = strtoupper($line['code']);
        $directions = [];
        ksort($groups[$id], SORT_STRING);
        foreach ($groups[$id] as $group) {
            $sequence = [];
            foreach ($group['stops'] as $i => $stop) {
                $sequence[] = $stops[$stop] + ['order' => $i + 1];
            }
            $points = $shapes[$group['shape']] ?? [];
            if (count($points) < 2) {
                throw new RuntimeException("Gaziantep {$key} güzergâhı eksik.");
            }
            ksort($points, SORT_NUMERIC);
            $shape = [];
            foreach ($points as $bytes) {
                [$lon, $lat] = array_values(unpack('e2', $bytes));
                checkPoint($lon, $lat);
                $shape[] = [$lon, $lat];
            }
            $week = [[], [], []];
            foreach ($group['times'] as $service => $times) {
                $slot = $slots[$service];
                $week[$slot] = array_keys($times);
                sort($week[$slot], SORT_STRING);
                $totals[$slot] += count($times);
            }
            $directions[] = ['stops' => $sequence, 'shape' => $shape, 'week' => $week];
            ++$directionCount;
        }
        $first = $directions[0]['stops'];
        $line += ['origin' => $first[0]['name'], 'destination' => end($first)['name']];
        $directory[] = $line;
        $hashes[$key] = writeJson($target . '/lines/' . $key . '.json', $line + ['directions' => $directions], CITY);
    }
    if (min($totals) === 0 || array_sum($totals) < 25000 || $directionCount < 280) {
        throw new RuntimeException('Gaziantep yön veya sefer verisi eksik.');
    }
    return [
        'directorySha256' => writeJson($target . '/directory.json', $directory, CITY),
        'lineSha256' => (object) $hashes,
        'lines' => count($directory), 'directions' => $directionCount, 'departures' => array_sum($totals),
    ];
}
