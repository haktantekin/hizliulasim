<?php

declare(strict_types=1);

namespace HizliUlasim\DatedBusGtfs;

use DateTimeImmutable;
use DateTimeZone;
use Generator;
use RuntimeException;
use ZipArchive;

if (!defined('ABSPATH')) {
    exit;
}

function readCsv(ZipArchive $zip, string $file, array $required, string $source, bool $optional = false): Generator
{
    $entry = $zip->statName($file) ?: $zip->statName('GtfsFiles/' . $file);
    if (!$entry && $optional) {
        return;
    }
    if (!$entry || $entry['size'] <= 0 || $entry['size'] > 256 * 1024 * 1024) {
        throw new RuntimeException("{$source} arşivindeki {$file} geçersiz.");
    }
    $stream = $zip->getStream($entry['name']);
    if (!is_resource($stream)) {
        throw new RuntimeException("{$source} arşivindeki {$file} açılamadı.");
    }
    try {
        $header = fgetcsv($stream, 16384, ',', '"', '');
        if (!$header) {
            throw new RuntimeException("{$source} arşivindeki {$file} başlıksız.");
        }
        $header[0] = str_starts_with($header[0], "\xEF\xBB\xBF") ? substr($header[0], 3) : $header[0];
        if (count($header) !== count(array_unique($header)) || array_diff($required, $header)) {
            throw new RuntimeException("{$source} arşivindeki {$file} alanları eksik.");
        }
        $indices = array_flip($header);
        while (($row = fgetcsv($stream, 16384, ',', '"', '')) !== false) {
            if ($row === [null]) {
                continue;
            }
            if (count($row) !== count($header)) {
                throw new RuntimeException("{$source} arşivindeki {$file} satırı geçersiz.");
            }
            $values = [];
            foreach ($required as $field) {
                $values[] = $row[$indices[$field]];
            }
            yield $values;
        }
        if (!feof($stream)) {
            throw new RuntimeException("{$source} arşivindeki {$file} tamamlanamadı.");
        }
    } finally {
        fclose($stream);
    }
}

function parseDate(string $raw, string $source): string
{
    $value = DateTimeImmutable::createFromFormat('!Ymd', $raw, new DateTimeZone('Europe/Istanbul'));
    if (!$value || $value->format('Ymd') !== $raw) {
        throw new RuntimeException("{$source} tarife tarihi geçersiz.");
    }
    return $value->format('Y-m-d');
}

/** Derive actual service dates, including exceptions when the feed supplies them. */
function servicePeriod(ZipArchive $zip, DateTimeImmutable $now, string $source): array
{
    $calendar = [];
    $exceptions = [];
    $bounds = [];
    $days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    foreach (readCsv($zip, 'calendar.txt', ['service_id', 'start_date', 'end_date', ...$days], $source, true) as $record) {
        [$id, $from, $to] = $record;
        $active = array_slice($record, 3);
        $start = parseDate($from, $source);
        $end = parseDate($to, $source);
        if ($id === '' || isset($calendar[$id]) || $start > $end || array_diff($active, ['0', '1'])) {
            throw new RuntimeException("{$source} servis takvimi geçersiz.");
        }
        $calendar[$id] = [$start, $end, $active];
        $bounds[] = $start;
        $bounds[] = $end;
    }
    foreach (readCsv($zip, 'calendar_dates.txt', ['service_id', 'date', 'exception_type'], $source, true) as [$id, $rawDay, $type]) {
        $day = parseDate($rawDay, $source);
        if ($id === '' || !in_array($type, ['1', '2'], true) || isset($exceptions[$id][$day])) {
            throw new RuntimeException("{$source} servis takvimi istisnası geçersiz.");
        }
        $exceptions[$id][$day] = $type === '1';
        if ($type === '1') {
            $bounds[] = $day;
        }
    }
    $today = $now->setTimezone(new DateTimeZone('Europe/Istanbul'))->setTime(0, 0);
    $from = $today->format('Y-m-d');
    $to = $today->modify('+13 days')->format('Y-m-d');
    if (!$bounds || max($bounds) < $from || min($bounds) > $to) {
        throw new RuntimeException("{$source} arşivinde güncel servis takvimi yok.");
    }
    $from = max($from, min($bounds));
    $to = min($to, max($bounds));
    $dates = [];
    $serviceDates = [];
    $start = new DateTimeImmutable($from, $today->getTimezone());
    for ($date = $start; ($day = $date->format('Y-m-d')) <= $to; $date = $date->modify('+1 day')) {
        $dates[] = $day;
        $index = (int) $date->format('N') - 1;
        foreach ($calendar as $id => [$serviceStart, $serviceEnd, $active]) {
            if ($day >= $serviceStart && $day <= $serviceEnd && $active[$index] === '1') {
                $serviceDates[$id][$day] = true;
            }
        }
        foreach ($exceptions as $id => $changes) {
            if (array_key_exists($day, $changes)) {
                $serviceDates[$id][$day] = $changes[$day];
            }
        }
    }
    return [$dates, $serviceDates, $calendar + $exceptions];
}

function groupTrips(
    ZipArchive $zip,
    array $routes,
    array $stops,
    array $knownServices,
    array $excludedRoutes,
    string $source,
    bool $allowCatalogOnlyRoutes,
): array
{
    $trips = [];
    $excludedTrips = [];
    foreach (readCsv($zip, 'trips.txt', ['trip_id', 'route_id', 'service_id', 'direction_id', 'shape_id'], $source) as [$id, $route, $service, $direction, $shape]) {
        if ($id === '' || isset($trips[$id]) || isset($excludedTrips[$id])) {
            throw new RuntimeException("{$source} sefer kimliği geçersiz veya yineleniyor.");
        }
        if (isset($excludedRoutes[$route])) {
            $excludedTrips[$id] = true;
            continue;
        }
        if (!isset($routes[$route], $knownServices[$service])
            || !in_array($direction, ['0', '1', ''], true) || $shape === '') {
            throw new RuntimeException("{$source} seferi geçersiz.");
        }
        $trips[$id] = [$route, $service, $direction === '' ? '0' : $direction, $shape];
    }
    $groups = [];
    $current = null;
    $sequence = [];
    $recordTrip = static function () use (&$current, &$trips, &$sequence, &$groups, $source): void {
        if ($current === null) {
            return;
        }
        [$route, $service, $direction, $shape] = $trips[$current];
        unset($trips[$current]);
        ksort($sequence, SORT_NUMERIC);
        $first = reset($sequence);
        if (count($sequence) < 2 || !$first || !preg_match('/\A([0-9]{1,2}):([0-5][0-9]):[0-5][0-9]\z/', $first[1], $clock)) {
            throw new RuntimeException("{$source} seferinin ilk hareket saati veya durakları geçersiz.");
        }
        $stopIds = array_column($sequence, 0);
        $id = $direction . '-' . substr(hash('sha256', $shape . '|' . implode('|', $stopIds)), 0, 16);
        $groups[$route][$id] ??= ['shape' => $shape, 'stops' => $stopIds, 'times' => []];
        $groups[$route][$id]['times'][$service][str_pad($clock[1], 2, '0', STR_PAD_LEFT) . ':' . $clock[2]] = true;
        $sequence = [];
    };
    foreach (readCsv($zip, 'stop_times.txt', ['trip_id', 'stop_id', 'stop_sequence', 'departure_time', 'arrival_time'], $source) as [$id, $stop, $order, $departure, $arrival]) {
        if (isset($excludedTrips[$id])) {
            continue;
        }
        if ($id !== $current) {
            $recordTrip();
            if (!isset($trips[$id])) {
                throw new RuntimeException("{$source} durak saatleri sefer bazında sıralı değil veya sefer kaydı eksik.");
            }
            $current = $id;
        }
        if (!isset($stops[$stop]) || !ctype_digit($order) || isset($sequence[(int) $order])) {
            throw new RuntimeException("{$source} seferinde geçersiz durak sırası var.");
        }
        $sequence[(int) $order] = [$stop, $departure !== '' ? $departure : $arrival];
    }
    $recordTrip();
    if ($trips || (!$allowCatalogOnlyRoutes && count($groups) !== count($routes))) {
        throw new RuntimeException("{$source} arşivinde durak sırası eksik hatlar veya seferler var.");
    }
    return $groups;
}

function readShapes(ZipArchive $zip, string $source): array
{
    $points = [];
    foreach (readCsv($zip, 'shapes.txt', ['shape_id', 'shape_pt_sequence', 'shape_pt_lon', 'shape_pt_lat'], $source) as [$id, $order, $longitude, $latitude]) {
        if ($id === '' || !ctype_digit($order) || !is_numeric($longitude) || !is_numeric($latitude)
            || abs((float) $longitude) > 180 || abs((float) $latitude) > 90 || isset($points[$id][(int) $order])) {
            throw new RuntimeException("{$source} güzergâh koordinatı geçersiz.");
        }
        $points[$id][(int) $order] = pack('e2', (float) $longitude, (float) $latitude);
    }
    return $points;
}

function writeJson(string $path, array $value, string $source): string
{
    $bytes = json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $temporary = tempnam(dirname($path), '.bus-gtfs-');
    if ($temporary === false) {
        throw new RuntimeException("{$source} veri dosyası oluşturulamadı.");
    }
    try {
        if (realpath(dirname($temporary)) !== realpath(dirname($path)) || file_put_contents($temporary, $bytes, LOCK_EX) !== strlen($bytes)
            || !chmod($temporary, 0644) || !rename($temporary, $path)) {
            throw new RuntimeException("{$source} veri dosyası kaydedilemedi.");
        }
        return hash('sha256', $bytes);
    } finally {
        if (is_file($temporary)) {
            unlink($temporary);
        }
    }
}

function makeDirectory(string $path, string $source): void
{
    if (is_link($path) || (!is_dir($path) && !mkdir($path, 0755, true) && !is_dir($path))) {
        throw new RuntimeException("{$source} veri dizini oluşturulamadı.");
    }
}

/** Build a complete, date-specific bundle without loading the large stop times table into memory. */
function buildSnapshot(
    string $zipPath,
    string $targetDirectory,
    string $source,
    callable $isLineCode,
    array $lineMetadata = [],
    ?DateTimeImmutable $now = null,
    bool $allowOtherTransportModes = false,
    bool $allowCatalogOnlyRoutes = false,
    bool $markSharedShapes = false,
): array {
    if (!class_exists(ZipArchive::class)) {
        throw new RuntimeException("{$source} aktarması için PHP ZipArchive uzantısı gerekiyor.");
    }
    $zip = new ZipArchive();
    if ($zip->open($zipPath, ZipArchive::RDONLY) !== true) {
        throw new RuntimeException("{$source} GTFS arşivi açılamadı.");
    }
    try {
        $routes = [];
        $excludedRoutes = [];
        $seenCodes = [];
        $stops = [];
        [$dates, $serviceDates, $knownServices] = servicePeriod($zip, $now ?? new DateTimeImmutable(), $source);
        foreach (readCsv($zip, 'routes.txt', ['route_id', 'route_short_name', 'route_long_name', 'route_type'], $source) as [$id, $code, $name, $type]) {
            if ($id === '' || isset($routes[$id]) || isset($excludedRoutes[$id])) {
                throw new RuntimeException("{$source} hat kimliği geçersiz veya yineleniyor.");
            }
            if ($type !== '3' && $allowOtherTransportModes) {
                $excludedRoutes[$id] = true;
                continue;
            }
            if ($type !== '3' || !$isLineCode($code) || trim($name) === '' || isset($seenCodes[$code])) {
                throw new RuntimeException("{$source} hat kaydı geçersiz veya yineleniyor.");
            }
            $routes[$id] = [$code, trim($name)];
            $seenCodes[$code] = true;
        }
        foreach (readCsv($zip, 'stops.txt', ['stop_id', 'stop_name', 'stop_lat', 'stop_lon'], $source) as [$id, $name, $latitude, $longitude]) {
            if ($id === '' || trim($name) === '' || isset($stops[$id]) || !is_numeric($latitude) || !is_numeric($longitude)
                || abs((float) $latitude) > 90 || abs((float) $longitude) > 180) {
                throw new RuntimeException("{$source} durak kaydı geçersiz veya yineleniyor.");
            }
            $stops[$id] = [trim($name), (float) $latitude, (float) $longitude];
        }
        if (!$routes || !$stops) {
            throw new RuntimeException("{$source} hat veya durak listesi boş.");
        }
        $groups = groupTrips($zip, $routes, $stops, $knownServices, $excludedRoutes, $source, $allowCatalogOnlyRoutes);
        $shapes = readShapes($zip, $source);
    } finally {
        $zip->close();
    }

    uasort($routes, static fn (array $a, array $b): int => strnatcmp($a[0], $b[0]));
    makeDirectory($targetDirectory . '/lines', $source);
    $directory = [];
    $hashes = [];
    $hasDepartures = false;
    foreach ($routes as $routeId => [$code, $name]) {
        $lineGroups = $groups[$routeId] ?? [];
        ksort($lineGroups, SORT_STRING);
        $shapeOccurrences = $markSharedShapes ? array_count_values(array_column($lineGroups, 'shape')) : [];
        $directions = [];
        foreach ($lineGroups as $id => $group) {
            $sequence = $group['stops'];
            $orderedStops = [];
            foreach ($sequence as $index => $stopId) {
                [$stopName, $latitude, $longitude] = $stops[$stopId];
                $orderedStops[] = ['code' => $stopId, 'name' => $stopName, 'latitude' => $latitude, 'longitude' => $longitude, 'order' => $index + 1];
            }
            $shape = $shapes[$group['shape']] ?? [];
            if (count($shape) < 2) {
                throw new RuntimeException("{$source} {$code} hattının güzergâhı eksik.");
            }
            ksort($shape, SORT_NUMERIC);
            $departures = array_fill_keys($dates, []);
            foreach ($group['times'] as $service => $times) {
                foreach ($serviceDates[$service] ?? [] as $day => $active) {
                    if ($active) {
                        $departures[$day] += $times;
                        $hasDepartures = true;
                    }
                }
            }
            foreach ($departures as $day => $times) {
                $clocks = array_keys($times);
                sort($clocks, SORT_STRING);
                $departures[$day] = $clocks;
            }
            $direction = [
                'id' => $id,
                'origin' => $orderedStops[0]['name'],
                'destination' => $orderedStops[array_key_last($orderedStops)]['name'],
                'stops' => $orderedStops,
                'shape' => array_values(array_map(static fn (string $point): array => array_values(unpack('e2', $point)), $shape)),
                'departures' => $departures,
            ];
            if (($shapeOccurrences[$group['shape']] ?? 0) > 1) {
                $direction['sharedShape'] = true;
            }
            $directions[] = $direction;
        }
        $row = $lineMetadata[$code] ?? [];
        [$nameOrigin, $nameDestination] = array_pad(explode(' - ', $name, 2), 2, $name);
        $line = [
            'code' => $code,
            'name' => trim((string) ($row['name'] ?? '')) ?: $name,
            'origin' => trim((string) ($row['origin'] ?? '')) ?: ($directions[0]['origin'] ?? $nameOrigin),
            'destination' => trim((string) ($row['destination'] ?? '')) ?: ($directions[0]['destination'] ?? $nameDestination),
        ];
        $directory[] = $line;
        $hashes[$code] = writeJson($targetDirectory . '/lines/' . $code . '.json', $line + ['directions' => $directions], $source);
    }
    if (!$hasDepartures) {
        throw new RuntimeException("{$source} arşivinde bu tarihler için hareket saati yok.");
    }
    return [
        'directorySha256' => writeJson($targetDirectory . '/directory.json', $directory, $source),
        'lineSha256' => $hashes,
        'linesWithDirections' => count($groups),
        'serviceStart' => $dates[0],
        'serviceEnd' => $dates[array_key_last($dates)],
    ];
}
