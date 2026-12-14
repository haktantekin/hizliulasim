<?php

declare(strict_types=1);

const HU_ADANA_SOURCE = 'https://ulasimbilgi.adana.bel.tr';

function hu_adana_request(string $resource): array
{
    if (!preg_match('~\A(?:stops|buses(?:/[1-9][0-9]{0,8})?)\z~', $resource)) {
        throw new InvalidArgumentException('Adana veri uç noktası geçersiz.');
    }
    $options = [
        'timeout' => 7, 'redirection' => 0,
        'limit_response_size' => 8 * 1024 * 1024,
        'headers' => ['Accept' => 'application/json', 'Content-Type' => 'application/json'],
    ];
    $url = HU_ADANA_SOURCE . '/api/' . $resource;
    if ($resource === 'stops') {
        $response = wp_safe_remote_get($url, $options);
    } else {
        // The public schedules UI uses a read-only POST with an empty body.
        $options['headers']['Content-Length'] = '0';
        $response = wp_safe_remote_post($url, $options);
    }
    if (is_wp_error($response)) {
        throw new RuntimeException('Adana belediye servisi okunamadı (' . $resource . '). ' . $response->get_error_message());
    }
    $status = (int) wp_remote_retrieve_response_code($response);
    if ($status !== 200) {
        throw new RuntimeException('Adana belediye servisi HTTP ' . $status . ' yanıtı verdi (' . $resource . ').', $status);
    }
    $data = json_decode(wp_remote_retrieve_body($response), true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($data)) {
        throw new RuntimeException('Adana belediye servisi geçerli veri döndürmedi (' . $resource . ').');
    }
    return $data;
}

function hu_adana_is_line_code(string $code): bool
{
    return preg_match('/\A[0-9]{1,4}(?:-[A-Z])?\z/', $code) === 1;
}

function hu_adana_clean_text(mixed $value): string
{
    return is_string($value) ? trim(preg_replace('/\s+/u', ' ', $value) ?? '') : '';
}

function hu_adana_stop_code(mixed $raw): string
{
    $code = is_int($raw) || is_string($raw) ? (string) $raw : '';
    if (preg_match('/\A[1-9][0-9]{0,8}\z/', $code) !== 1) {
        throw new RuntimeException('Adana servisi geçersiz güzergâh veya durak kodu döndürdü.');
    }
    return $code;
}

function hu_adana_stop_names(array $raw): array
{
    $names = [];
    foreach ($raw as $row) {
        if ((string) ($row['isDeleted'] ?? '') !== '0') {
            continue;
        }
        $name = hu_adana_clean_text($row['name'] ?? null);
        if ($name !== '') {
            $names[hu_adana_stop_code($row['id'] ?? null)] = $name;
        }
    }
    if (!array_is_list($raw) || !$names) {
        throw new RuntimeException('Adana durak kataloğu geçersiz veya boş.');
    }
    return $names;
}

function hu_adana_catalog(array $raw): array
{
    $groups = [];
    $ids = [];
    foreach ($raw as $record) {
        if (!is_array($record) || !isset($record['active'], $record['isDeleted'], $record['vehicleType'])) {
            throw new RuntimeException('Adana otobüs kataloğunda geçersiz kayıt bulundu.');
        }
        if ((string) $record['active'] !== '1' || (string) $record['isDeleted'] !== '0' || (string) $record['vehicleType'] !== '0') {
            continue;
        }
        $id = hu_adana_stop_code($record['id'] ?? null);
        $native = $record['routeCode'] ?? null;
        $number = $record['displayRouteCode'] ?? null;
        $name = hu_adana_clean_text($record['name'] ?? null);
        $direction = $record['direction'] ?? null;
        if (!is_string($native) || !preg_match('/\A[0-9]{1,9}\z/', $native) || !is_int($number)
            || !hu_adana_is_line_code((string) $number) || $name === '' || !in_array($direction, ['False', 'True'], true)
            || isset($ids[$id]) || (isset($groups[$native]) && $groups[$native]['number'] !== (string) $number)) {
            throw new RuntimeException('Adana otobüs kataloğundaki hat veya yön kimliği geçersiz (' . $id . ').');
        }
        $ids[$id] = true;
        $groups[$native]['number'] = (string) $number;

        // Only labels explicitly used in the municipality's direction names become suffixes.
        $prefix = '/\A(?:' . $number . '\s*-?\s*)?([A-Z])(?:\s*-\s*|\s+)(?=\S)/u';
        $variant = preg_match($prefix, $name, $matches) === 1 ? $matches[1] : '';
        if ($variant !== '') {
            $groups[$native]['variants'][$variant] = true;
        }
        $endpoints = preg_split('/\s*[-–]\s*/u', preg_replace($prefix, '', $name) ?? $name, -1, PREG_SPLIT_NO_EMPTY);
        $groups[$native]['directions'][] = [
            'id' => $id, 'name' => $name, 'native' => $native, 'direction' => $direction,
            'number' => (string) $number, 'origin' => $endpoints[0] ?? $name,
            'destination' => $endpoints ? $endpoints[count($endpoints) - 1] : $name,
            'departureStop' => hu_adana_stop_code($record['firstStopId'] ?? null),
        ];
    }
    if (!array_is_list($raw) || !$groups) {
        throw new RuntimeException('Adana otobüs kataloğu geçersiz veya boş.');
    }
    $lines = [];
    foreach ($groups as $group) {
        $variants = array_keys($group['variants'] ?? []);
        $code = $group['number'] . ($variants ? '-' . $variants[0] : '');
        if (count($variants) > 1 || isset($lines[$code])) {
            throw new RuntimeException('Adana servisinde aynı numaralı hatlar ayrıştırılamadı (' . $code . ').');
        }
        $directions = $group['directions'];
        usort($directions, static fn (array $a, array $b): int => [$a['direction'], (int) $a['id']] <=> [$b['direction'], (int) $b['id']]);
        $primary = $directions[0];
        $lines[$code] = [
            'code' => $code, 'name' => $primary['name'], 'origin' => $primary['origin'],
            'destination' => $primary['destination'], 'directions' => $directions,
        ];
    }
    uksort($lines, 'strnatcmp');
    return array_values($lines);
}

function hu_adana_coordinates(array $row): array
{
    $lat = $row['Lat'] ?? null;
    $lon = $row['Lon'] ?? null;
    if (!is_numeric($lat) || !is_numeric($lon) || !is_finite((float) $lat) || !is_finite((float) $lon)
        || abs((float) $lat) > 90 || abs((float) $lon) > 180 || ((float) $lat === 0.0 && (float) $lon === 0.0)) {
        throw new RuntimeException('Adana servisinde geçersiz durak veya güzergâh koordinatı bulundu.');
    }
    return [(float) $lon, (float) $lat];
}

function hu_adana_ordered_rows(array $raw): array
{
    if (!array_is_list($raw)) {
        throw new RuntimeException('Adana servisindeki durak veya güzergâh noktaları geçersiz.');
    }
    foreach ($raw as $row) {
        if (!is_array($row) || !is_int($row['SeqNo'] ?? null) || $row['SeqNo'] < 0) {
            throw new RuntimeException('Adana servisindeki durak veya güzergâh sırası geçersiz.');
        }
    }
    usort($raw, static fn (array $a, array $b): int => $a['SeqNo'] <=> $b['SeqNo']);
    return $raw;
}

function hu_adana_local_date(mixed $value): ?string
{
    if (!is_string($value) || !preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}(?:[ T][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?)?\z/', $value)) {
        return null;
    }
    try {
        $date = new DateTimeImmutable($value, new DateTimeZone('Europe/Istanbul'));
    } catch (Exception) {
        return null;
    }
    return $date->format('Y-m-d') === substr($value, 0, 10) ? $date->format(DATE_ATOM) : null;
}

function hu_adana_notice(mixed $value): ?array
{
    $title = hu_adana_clean_text($value['title'] ?? null);
    $description = hu_adana_clean_text($value['description'] ?? null);
    if ($description === '') {
        return null;
    }
    $notice = ['title' => $title !== '' ? $title : 'Belediye duyurusu', 'description' => $description];
    foreach (['startTime' => 'startsAt', 'finishTime' => 'endsAt'] as $field => $target) {
        $date = hu_adana_local_date($value[$field] ?? null);
        if ($date !== null) {
            $notice[$target] = $date;
        }
    }
    return $notice;
}

function hu_adana_departures(array $rows, array $source, array $stopNames): array
{
    if (!array_is_list($rows)) {
        throw new RuntimeException('Adana servisindeki kalkış tablosu geçersiz.');
    }
    $departures = [];
    $byStop = [];
    foreach ($rows as $row) {
        if (!is_array($row) || (string) ($row['busId'] ?? '') !== $source['id'] || !array_key_exists('isDeleted', $row)) {
            throw new RuntimeException('Adana servisindeki kalkış kaydı hat yönüyle eşleşmedi.');
        }
        if ((string) $row['isDeleted'] !== '0') {
            continue;
        }
        $passTime = $row['passTime'] ?? null;
        if (!is_string($passTime) || !preg_match('/\A[0-9]{2}:[0-5][0-9](?::[0-5][0-9](?:\.[0-9]+)?)?\z/', $passTime)) {
            throw new RuntimeException('Adana servisinde geçersiz kalkış saati bulundu.');
        }
        $stopCode = hu_adana_stop_code($row['stopId'] ?? null);
        $departure = ['time' => substr($passTime, 0, 5), 'stopCode' => $stopCode];
        $byStop[$stopCode] = true;
        if (isset($stopNames[$stopCode])) {
            $departure['stopName'] = $stopNames[$stopCode];
        }
        $color = ltrim(strtoupper((string) ($row['backColorHex'] ?? '')), '#');
        if (preg_match('/\A[0-9A-F]{6}\z/', $color) === 1 && $color !== 'FFFFFF') {
            $departure['color'] = '#' . $color;
            $departure['note'] = match ($color) {
                '00C000', '00FF00', '008000' => 'Yeşil işaretli sefer',
                'FFFF00', 'FFFF80' => 'Sarı işaretli sefer',
                '00FFFF' => 'Mavi işaretli sefer',
                default => 'Renkle işaretli sefer (#' . $color . ')',
            };
            $colorEndsAt = hu_adana_local_date($row['colorEndDate'] ?? null);
            if ($colorEndsAt !== null) {
                $departure['colorEndsAt'] = $colorEndsAt;
            }
        }
        $departures[] = $departure;
    }
    foreach ($departures as &$departure) {
        if (count($byStop) > 1 || $departure['stopCode'] !== $source['departureStop']) {
            $label = ($departure['stopName'] ?? 'Durak') . ' (' . $departure['stopCode'] . ')';
            $departure['note'] = $label . (isset($departure['note']) ? ' · ' . $departure['note'] : '');
        }
    }
    unset($departure);
    usort($departures, static fn (array $a, array $b): int => strcmp($a['time'], $b['time']));
    return $departures;
}

function hu_adana_parse_direction(array $raw, array $source, array $stopNames): array
{
    $id = $source['id'];
    if ((string) ($raw['id'] ?? '') !== $id || ($raw['routeCode'] ?? null) !== $source['native']
        || (string) ($raw['displayRouteCode'] ?? '') !== $source['number']
        || ($raw['direction'] ?? null) !== $source['direction'] || (string) ($raw['active'] ?? '') !== '1'
        || (string) ($raw['isDeleted'] ?? '') !== '0' || (string) ($raw['vehicleType'] ?? '') !== '0') {
        throw new RuntimeException('Adana güzergâh yanıtı katalogla eşleşmiyor (' . $id . ').');
    }
    foreach (['stops_bus', 'point_bus', 'stopTimes'] as $key) {
        if (!array_key_exists($key, $raw) || ($raw[$key] !== null && !is_array($raw[$key]))) {
            throw new RuntimeException('Adana servisindeki yön verisi eksik (' . $id . ', ' . $key . ').');
        }
    }
    $stops = [];
    $orderedStops = hu_adana_ordered_rows($raw['stops_bus'] ?? []);
    $offset = ($orderedStops[0]['SeqNo'] ?? 1) === 0 ? 1 : 0;
    foreach ($orderedStops as $row) {
        $code = hu_adana_stop_code($row['Id'] ?? null);
        $name = hu_adana_clean_text($row['Name'] ?? null);
        if ($name === '') {
            throw new RuntimeException('Adana servisinde adsız durak bulundu (' . $code . ').');
        }
        [$longitude, $latitude] = hu_adana_coordinates($row);
        $stops[] = ['code' => $code, 'name' => $name, 'latitude' => $latitude, 'longitude' => $longitude, 'order' => $row['SeqNo'] + $offset];
        $stopNames[$code] = $name;
    }
    $shape = array_map('hu_adana_coordinates', hu_adana_ordered_rows($raw['point_bus'] ?? []));
    $schedules = [];
    foreach (['weekday', 'saturday', 'sunday'] as $day) {
        if ($raw['stopTimes'] !== null && (!array_key_exists($day, $raw['stopTimes'])
            || ($raw['stopTimes'][$day] !== null && !is_array($raw['stopTimes'][$day])))) {
            throw new RuntimeException('Adana servisindeki kalkış tablosu eksik (' . $id . ').');
        }
        $schedules[$day] = hu_adana_departures($raw['stopTimes'][$day] ?? [], $source, $stopNames);
    }
    $detail = [
        'id' => $id, 'name' => $source['name'], 'origin' => $source['origin'], 'destination' => $source['destination'],
        'stops' => $stops, 'shape' => $shape, 'schedules' => $schedules,
    ];
    $notice = hu_adana_notice($raw['attention'] ?? null);
    if ($notice !== null) {
        $detail['notice'] = $notice;
    }
    return $detail;
}
