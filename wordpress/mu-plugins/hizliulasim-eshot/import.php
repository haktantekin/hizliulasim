<?php

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

function hu_eshot_line_code(string $code): bool
{
    return preg_match('/\A[0-9]{1,4}\z/', $code) === 1;
}

function hu_eshot_csv(ZipArchive $zip, string $file, array $required, bool $optional = false): Generator
{
    $entry = $zip->statName($file) ?: $zip->statName('GtfsFiles/' . $file);
    if (!$entry && $optional) {
        return;
    }
    if (!$entry || $entry['size'] <= 0 || $entry['size'] > 256 * 1024 * 1024) {
        throw new RuntimeException("ESHOT arşivindeki {$file} geçersiz.");
    }
    $stream = $zip->getStream($entry['name']);
    if (!is_resource($stream)) {
        throw new RuntimeException("ESHOT arşivindeki {$file} açılamadı.");
    }
    try {
        $header = fgetcsv($stream, 16384, ',', '"', '');
        if (!$header) {
            throw new RuntimeException("ESHOT arşivindeki {$file} başlıksız.");
        }
        $header[0] = str_starts_with($header[0], "\xEF\xBB\xBF") ? substr($header[0], 3) : $header[0];
        if (count($header) !== count(array_unique($header)) || array_diff($required, $header)) {
            throw new RuntimeException("ESHOT arşivindeki {$file} alanları eksik.");
        }
        $indices = array_flip($header);
        while (($row = fgetcsv($stream, 16384, ',', '"', '')) !== false) {
            if ($row === [null]) {
                continue;
            }
            if (count($row) !== count($header)) {
                throw new RuntimeException("ESHOT arşivindeki {$file} satırı geçersiz.");
            }
            $values = [];
            foreach ($required as $field) {
                $values[] = $row[$indices[$field]];
            }
            yield $values;
        }
        if (!feof($stream)) {
            throw new RuntimeException("ESHOT arşivindeki {$file} tamamlanamadı.");
        }
    } finally {
        fclose($stream);
    }
}

function hu_eshot_date(string $raw): string
{
    $value = DateTimeImmutable::createFromFormat('!Ymd', $raw, new DateTimeZone('Europe/Istanbul'));
    if (!$value || $value->format('Ymd') !== $raw) {
        throw new RuntimeException('ESHOT tarife tarihi geçersiz.');
    }
    return $value->format('Y-m-d');
}

/** Derive actual service dates, including exceptions when the feed supplies them. */
function hu_eshot_period(ZipArchive $zip, DateTimeImmutable $now): array
{
    $calendar = [];
    $exceptions = [];
    $bounds = [];
    $days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    foreach (hu_eshot_csv($zip, 'calendar.txt', ['service_id', 'start_date', 'end_date', ...$days], true) as $record) {
        [$id, $from, $to] = $record;
        $active = array_slice($record, 3);
        $start = hu_eshot_date($from);
        $end = hu_eshot_date($to);
        if ($id === '' || isset($calendar[$id]) || $start > $end || array_diff($active, ['0', '1'])) {
            throw new RuntimeException('ESHOT servis takvimi geçersiz.');
        }
        $calendar[$id] = [$start, $end, $active];
        $bounds[] = $start;
        $bounds[] = $end;
    }
    foreach (hu_eshot_csv($zip, 'calendar_dates.txt', ['service_id', 'date', 'exception_type'], true) as [$id, $rawDay, $type]) {
        $day = hu_eshot_date($rawDay);
        if ($id === '' || !in_array($type, ['1', '2'], true) || isset($exceptions[$id][$day])) {
            throw new RuntimeException('ESHOT servis takvimi istisnası geçersiz.');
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
        throw new RuntimeException('ESHOT arşivinde güncel servis takvimi yok.');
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

function hu_eshot_group_trips(ZipArchive $zip, array $routes, array $stops, array $knownServices): array
{
    $trips = [];
    foreach (hu_eshot_csv($zip, 'trips.txt', ['trip_id', 'route_id', 'service_id', 'direction_id', 'shape_id']) as [$id, $route, $service, $direction, $shape]) {
        if ($id === '' || isset($trips[$id]) || !isset($routes[$route], $knownServices[$service])
            || !in_array($direction, ['0', '1', ''], true) || $shape === '') {
            throw new RuntimeException('ESHOT seferi geçersiz.');
        }
        $trips[$id] = [$route, $service, $direction === '' ? '0' : $direction, $shape];
    }
    $groups = [];
    $current = null;
    $sequence = [];
    $recordTrip = static function () use (&$current, &$trips, &$sequence, &$groups): void {
        if ($current === null) {
            return;
        }
        [$route, $service, $direction, $shape] = $trips[$current];
        unset($trips[$current]);
        ksort($sequence, SORT_NUMERIC);
        $first = reset($sequence);
        if (count($sequence) < 2 || !$first || !preg_match('/\A([0-9]{1,2}):([0-5][0-9]):[0-5][0-9]\z/', $first[1], $clock)) {
            throw new RuntimeException('ESHOT seferinin ilk hareket saati veya durakları geçersiz.');
        }
        $stopIds = array_column($sequence, 0);
        $id = $direction . '-' . substr(hash('sha256', $shape . '|' . implode('|', $stopIds)), 0, 16);
        $groups[$route][$id] ??= ['shape' => $shape, 'stops' => $stopIds, 'times' => []];
        $groups[$route][$id]['times'][$service][str_pad($clock[1], 2, '0', STR_PAD_LEFT) . ':' . $clock[2]] = true;
        $sequence = [];
    };
    foreach (hu_eshot_csv($zip, 'stop_times.txt', ['trip_id', 'stop_id', 'stop_sequence', 'departure_time', 'arrival_time']) as [$id, $stop, $order, $departure, $arrival]) {
        if ($id !== $current) {
            $recordTrip();
            if (!isset($trips[$id])) {
                throw new RuntimeException('ESHOT durak saatleri sefer bazında sıralı değil veya sefer kaydı eksik.');
            }
            $current = $id;
        }
        if (!isset($stops[$stop]) || !ctype_digit($order) || isset($sequence[(int) $order])) {
            throw new RuntimeException('ESHOT seferinde geçersiz durak sırası var.');
        }
        $sequence[(int) $order] = [$stop, $departure !== '' ? $departure : $arrival];
    }
    $recordTrip();
    if ($trips || count($groups) !== count($routes)) {
        throw new RuntimeException('ESHOT arşivinde durak sırası eksik hatlar veya seferler var.');
    }
    return $groups;
}

function hu_eshot_shapes(ZipArchive $zip): array
{
    $points = [];
    foreach (hu_eshot_csv($zip, 'shapes.txt', ['shape_id', 'shape_pt_sequence', 'shape_pt_lon', 'shape_pt_lat']) as [$id, $order, $longitude, $latitude]) {
        if ($id === '' || !ctype_digit($order) || !is_numeric($longitude) || !is_numeric($latitude)
            || abs((float) $longitude) > 180 || abs((float) $latitude) > 90 || isset($points[$id][(int) $order])) {
            throw new RuntimeException('ESHOT güzergâh koordinatı geçersiz.');
        }
        $points[$id][(int) $order] = pack('e2', (float) $longitude, (float) $latitude);
    }
    return $points;
}

function hu_eshot_write_json(string $path, array $value): string
{
    $bytes = json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $temporary = tempnam(dirname($path), '.eshot-');
    if ($temporary === false) {
        throw new RuntimeException('ESHOT veri dosyası oluşturulamadı.');
    }
    try {
        if (realpath(dirname($temporary)) !== realpath(dirname($path)) || file_put_contents($temporary, $bytes, LOCK_EX) !== strlen($bytes)
            || !chmod($temporary, 0644) || !rename($temporary, $path)) {
            throw new RuntimeException('ESHOT veri dosyası kaydedilemedi.');
        }
        return hash('sha256', $bytes);
    } finally {
        if (is_file($temporary)) {
            unlink($temporary);
        }
    }
}

function hu_eshot_make_directory(string $path): void
{
    if (is_link($path) || (!is_dir($path) && !mkdir($path, 0755, true) && !is_dir($path))) {
        throw new RuntimeException('ESHOT veri dizini oluşturulamadı.');
    }
}

/** Build a complete, date-specific bundle without loading the large stop times table into memory. */
function hu_eshot_build_snapshot(string $zipPath, string $targetDirectory, array $lineRecords = [], ?DateTimeImmutable $now = null): array
{
    if (!class_exists(ZipArchive::class)) {
        throw new RuntimeException('ESHOT aktarması için PHP ZipArchive uzantısı gerekiyor.');
    }
    $zip = new ZipArchive();
    if ($zip->open($zipPath, ZipArchive::RDONLY) !== true) {
        throw new RuntimeException('ESHOT GTFS arşivi açılamadı.');
    }
    try {
        $routes = [];
        $seenCodes = [];
        $stops = [];
        [$dates, $serviceDates, $knownServices] = hu_eshot_period($zip, $now ?? new DateTimeImmutable());
        foreach (hu_eshot_csv($zip, 'routes.txt', ['route_id', 'route_short_name', 'route_long_name', 'route_type']) as [$id, $code, $name, $type]) {
            if ($id === '' || $type !== '3' || !hu_eshot_line_code($code) || trim($name) === ''
                || isset($routes[$id]) || isset($seenCodes[$code])) {
                throw new RuntimeException('ESHOT hat kaydı geçersiz veya yineleniyor.');
            }
            $routes[$id] = [$code, trim($name)];
            $seenCodes[$code] = true;
        }
        foreach (hu_eshot_csv($zip, 'stops.txt', ['stop_id', 'stop_name', 'stop_lat', 'stop_lon']) as [$id, $name, $latitude, $longitude]) {
            if ($id === '' || trim($name) === '' || isset($stops[$id]) || !is_numeric($latitude) || !is_numeric($longitude)
                || abs((float) $latitude) > 90 || abs((float) $longitude) > 180) {
                throw new RuntimeException('ESHOT durak kaydı geçersiz veya yineleniyor.');
            }
            $stops[$id] = [trim($name), (float) $latitude, (float) $longitude];
        }
        if (!$routes || !$stops) {
            throw new RuntimeException('ESHOT hat veya durak listesi boş.');
        }
        $groups = hu_eshot_group_trips($zip, $routes, $stops, $knownServices);
        $shapes = hu_eshot_shapes($zip);
    } finally {
        $zip->close();
    }

    $metadata = [];
    foreach ($lineRecords as $record) {
        if (is_array($record) && is_string($record['HatNo'] ?? null) && hu_eshot_line_code($record['HatNo'])) {
            $metadata[$record['HatNo']] = $record;
        }
    }
    uasort($routes, static fn (array $a, array $b): int => strnatcmp($a[0], $b[0]));
    hu_eshot_make_directory($targetDirectory . '/lines');
    $directory = [];
    $hashes = [];
    $hasDepartures = false;
    foreach ($routes as $routeId => [$code, $name]) {
        $lineGroups = $groups[$routeId];
        ksort($lineGroups, SORT_STRING);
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
                throw new RuntimeException("ESHOT {$code} hattının güzergâhı eksik.");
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
            $directions[] = [
                'id' => $id,
                'origin' => $orderedStops[0]['name'],
                'destination' => $orderedStops[array_key_last($orderedStops)]['name'],
                'stops' => $orderedStops,
                'shape' => array_values(array_map(static fn (string $point): array => array_values(unpack('e2', $point)), $shape)),
                'departures' => $departures,
            ];
        }
        $row = $metadata[$code] ?? [];
        $line = [
            'code' => $code,
            'name' => trim((string) ($row['HatAdi'] ?? '')) ?: $name,
            'origin' => trim((string) ($row['HatBaslangic'] ?? '')) ?: $directions[0]['origin'],
            'destination' => trim((string) ($row['HatBitis'] ?? '')) ?: $directions[0]['destination'],
        ];
        $directory[] = $line;
        $hashes[$code] = hu_eshot_write_json($targetDirectory . '/lines/' . $code . '.json', $line + ['directions' => $directions]);
    }
    if (!$hasDepartures) {
        throw new RuntimeException('ESHOT arşivinde bu tarihler için hareket saati yok.');
    }
    return [
        'directorySha256' => hu_eshot_write_json($targetDirectory . '/directory.json', $directory),
        'lineSha256' => $hashes,
        'serviceStart' => $dates[0],
        'serviceEnd' => $dates[array_key_last($dates)],
    ];
}
