<?php

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

// The public passenger map linked by the municipality's stop QR codes.
const HU_ESKISEHIR_MAP_URL = 'https://nimbus.wialon.com/api/locator/4d5af2578d1f42adabc3165aa4456953/data';
const HU_ESKISEHIR_MAP_LIMIT = 8388608;

function hu_eskisehir_map_source(): string
{
    $response = wp_safe_remote_get(HU_ESKISEHIR_MAP_URL, [
        'timeout' => 12, 'redirection' => 0, 'headers' => ['Accept' => 'application/json'],
        'limit_response_size' => HU_ESKISEHIR_MAP_LIMIT,
    ]);
    if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
        throw new RuntimeException('Eskişehir durak ve güzergâh verisi alınamadı.');
    }
    return wp_remote_retrieve_body($response);
}

function hu_eskisehir_map_text(mixed $text): string
{
    return is_string($text) ? trim(preg_replace('/\s+/u', ' ', $text) ?? '') : '';
}

function hu_eskisehir_map_stop(array $stop): array
{
    // For polygon stops the first vertex is the point on the published route.
    $point = $stop['p'][0] ?? [];
    $lat = $point['y'] ?? null;
    $lng = $point['x'] ?? null;
    $number = hu_eskisehir_map_text($stop['n'] ?? null);
    $description = hu_eskisehir_map_text($stop['d'] ?? null);
    if (!is_numeric($lat) || !is_numeric($lng) || $lat < 38.5 || $lat > 40.6 || $lng < 29 || $lng > 33
        || ($number === '' && $description === '')) {
        throw new RuntimeException('Eskişehir durak adı veya konumu geçersiz.');
    }
    // Terminal records often put the number in d and the name in n.
    $code = ctype_digit($number) ? $number : (ctype_digit($description) ? $description : '');
    $name = $description !== '' && !ctype_digit($description) ? $description : $number;
    if ($code !== '' && str_starts_with($name, $code . ' ')) {
        $name = substr($name, strlen($code) + 1);
    }
    if ($name === '' || ctype_digit($name)) {
        $name = 'Durak ' . $code;
    }
    return ['id' => (string) $stop['id'], 'name' => $name, 'latitude' => (float) $lat, 'longitude' => (float) $lng]
        + ($code !== '' ? ['code' => $code] : []);
}

function hu_eskisehir_map_delta(string $path, int &$offset): int
{
    $value = 0;
    for ($shift = 0; $shift <= 25 && isset($path[$offset]); $shift += 5) {
        $byte = ord($path[$offset++]) - 63;
        if ($byte < 0 || $byte > 63) {
            break;
        }
        $value |= ($byte & 31) << $shift;
        if ($byte < 32) {
            return $value & 1 ? ~($value >> 1) : $value >> 1;
        }
    }
    throw new RuntimeException('Eskişehir güzergâh çizgisi okunamadı.');
}

/** Check the encoded track against its ordered stops before publishing a new snapshot. */
function hu_eskisehir_validate_track(string $path, array $ids, array $stops): void
{
    $offset = $lat = $lng = $next = $count = 0;
    while (isset($path[$offset])) {
        $lat += hu_eskisehir_map_delta($path, $offset);
        $lng += hu_eskisehir_map_delta($path, $offset);
        if (++$count > 20000 || $lat < 3850000 || $lat > 4060000 || $lng < 2900000 || $lng > 3300000) {
            throw new RuntimeException('Eskişehir güzergâh koordinatları geçersiz.');
        }
        $stop = $stops[$ids[$next] ?? ''] ?? null;
        if ($stop && abs($stop['latitude'] * 1e5 - $lat) <= 1 && abs($stop['longitude'] * 1e5 - $lng) <= 1) {
            $next++;
        }
    }
    if ($count < 2 || $next !== count($ids)) {
        throw new RuntimeException('Eskişehir güzergâh çizgisi ile durak sırası eşleşmedi.');
    }
}

function hu_eskisehir_map_catalog(string $bytes): array
{
    if (strlen($bytes) >= HU_ESKISEHIR_MAP_LIMIT) {
        throw new RuntimeException('Eskişehir harita paketi boyut sınırını aştı.');
    }
    $data = json_decode($bytes, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($data['stops'] ?? null) || !is_array($data['routes'] ?? null)) {
        throw new RuntimeException('Eskişehir harita paketi eksik.');
    }
    $stops = $routes = $seen = $terminals = [];
    foreach ($data['stops'] as $stop) {
        $id = $stop['id'] ?? null;
        if (!is_int($id) || $id <= 0 || isset($stops[$id])) {
            throw new RuntimeException('Eskişehir durak kimliği geçersiz veya tekrarlı.');
        }
        $stops[$id] = hu_eskisehir_map_stop($stop);
        $name = hu_eskisehir_map_text($stop['n'] ?? null);
        if ($name !== '' && !ctype_digit($name)) {
            $terminals[$id] = $name;
        }
    }
    foreach ($data['routes'] as $route) {
        if (($route['tp'] ?? null) !== 1 || ($route['a'] ?? null) !== true) {
            continue;
        }
        $id = $route['id'] ?? null;
        $key = hizliulasim_eskisehir_slug(hu_eskisehir_map_text($route['n'] ?? null));
        $ids = $route['s'] ?? null;
        $path = $route['path'] ?? null;
        if (!is_int($id) || $id <= 0 || isset($seen[$id]) || $key === '' || !is_string($path)
            || !is_array($ids) || !array_is_list($ids) || count($ids) < 2 || count($ids) > 1000) {
            throw new RuntimeException('Eskişehir harita güzergâhı geçersiz veya tekrarlı.');
        }
        $seen[$id] = true;
        hu_eskisehir_validate_track($path, $ids, $stops);
        $title = hu_eskisehir_map_text($route['d'] ?? null);
        if ($title === '') {
            // Some routes (e.g. 12M) are named only through their terminal records.
            $terminal = static fn(int $id) => $terminals[$id] ?? $stops[$id]['name'];
            $title = $terminal($ids[0]) . ' - ' . $terminal(end($ids));
        }
        $routes[$key][] = ['id' => (string) $id, 'title' => $title, 'polyline' => $path, 'ids' => $ids];
    }
    if (!$routes) {
        throw new RuntimeException('Eskişehir yolcu haritasında etkin hat bulunamadı.');
    }
    return ['routes' => $routes, 'stops' => $stops];
}

function hu_eskisehir_map_keys(array $line): array
{
    // Never cross colours or assign a shared code to two different municipal services.
    if (str_contains($line['slug'], '-hat-')) {
        return [];
    }
    $suffix = match (hizliulasim_eskisehir_slug($line['color'] ?? '')) {
        'siyah' => 's', 'kirmizi' => 'k', 'mavi' => 'm', 'beyaz' => 'b', '' => '',
        default => null,
    };
    if ($suffix === null) {
        return [];
    }
    $key = $line['code'] . $suffix;
    // 999 is a separate night service. Only 998 matches the Odunpazarı ring.
    $special = match ($line['slug']) {
        '0' => ['otobes26'],
        '0-siyah' => ['ogueks'],
        '91-siyah' => ['91s1', '91s2'],
        '997-siyah' => ['tbp1ring', 'tpb-ring'],
        '998-siyah' => ['odp1ring', 'odpring'],
        default => [],
    };
    return array_merge([$key, $key . '-nobet'], $special);
}

function hu_eskisehir_terminal(string $text): string
{
    $name = hizliulasim_eskisehir_slug($text);
    $name = preg_replace('/-(mh|mah|mahallesi)$/', '', $name);
    return match ($name) {
        'terminal' => 'otogar',
        'odp' => 'odunpazari',
        'yunus-emre-devlet-hastanesi-eski-s-s-k', 's-s-k' => 'ssk',
        'esk-tek-univ-iki-eylul-kampusu', 'e-s-t-u' => 'estu',
        'eskisehir-osmangazi-universitesi', 'osmangazi-uni' => 'esogu',
        'anadolu-unv-yunusemre-kamp' => 'akademi',
        'hizir-bey-kyk-yurdu' => 'hizirbeyyurdu',
        'tepebasi-bld' => 'tepebasibelediyesi',
        'kapali-cezaevi' => 'cezaevi',
        'asri-mezarlik-seyitgazi-yolu' => 'mezarlik',
        'tren-gari-istasyon' => 'istasyon',
        'gulpinar-mamuca' => 'mamuca',
        default => str_replace('-', '', $name),
    };
}

/** Departure headings specify the origin, not the destination. Never infer direction from feed order. */
function hu_eskisehir_route_match(array $line, string $origin, string $destination): array
{
    $from = hu_eskisehir_terminal($origin);
    $to = hu_eskisehir_terminal($destination);
    $ends = [];
    foreach ($line['directions'] as $direction) {
        $ends[$direction['id']] = hu_eskisehir_terminal($direction['name']);
    }
    $out = $ends['outbound'] ?? '';
    $back = $ends['return'] ?? '';
    $score = (int) ($from === $out) + (int) ($to === $back) - (int) ($from === $back) - (int) ($to === $out);
    if ($score !== 0) {
        return [$score > 0 ? 'outbound' : 'return', abs($score)];
    }
    // Short workings whose termini both differ from the regular daytime service.
    $anchor = match ($line['slug']) {
        '4-kirmizi', '4-mavi' => 'hizirbeyyurdu',
        '8-kirmizi', '18-siyah' => 'odunpazari',
        '44-siyah' => 'yildiz',
        default => null,
    };
    if ($anchor === $from || $anchor === $to) {
        return [$anchor === $from ? 'outbound' : 'return', 1];
    }
    return [null, 0];
}

/** Ring services share a terminus. Use the published heading rather than the first or last stop. */
function hu_eskisehir_ring_direction(array $line, string $title): ?string
{
    $title = hizliulasim_eskisehir_slug($title);
    foreach ($line['directions'] as $direction) {
        $heading = hizliulasim_eskisehir_slug($direction['name']);
        if (preg_match('/^(?:otogar-)?(.+?-yonu)(?:-|$)/', $heading, $match)
            && str_contains('-' . $title . '-', '-' . $match[1] . '-')) {
            return $direction['id'];
        }
    }
    return null;
}

function hu_eskisehir_line_maps(array $line, array $catalog): array
{
    $results = [];
    foreach (hu_eskisehir_map_keys($line) as $key) {
        foreach ($catalog['routes'][$key] ?? [] as $raw) {
            $stops = array_map(static fn(int $id): array => $catalog['stops'][$id], $raw['ids']);
            $title = $raw['title'];
            $variant = str_ends_with($key, '-nobet') ? 'Gece nöbeti' : '';
            if (preg_match('/\s*\(([^()]+)\)$/u', $title, $note)) {
                $variant = trim($note[1]);
                $title = trim(substr($title, 0, -strlen($note[0])));
            }
            if (in_array($line['slug'], ['0', '997-siyah', '998-siyah', '999-siyah'], true)) {
                $direction = hu_eskisehir_ring_direction($line, $title);
                if (!$direction) {
                    continue;
                }
                $origin = $line['directions'][0]['route'][0] ?? $stops[0]['name'];
                $destination = $title;
                $score = 2;
            } else {
                $parts = preg_split('/\s*[-–→]\s*/u', $title, 2);
                [$origin, $destination] = count($parts) === 2 ? $parts : [$stops[0]['name'], end($stops)['name']];
                [$direction, $score] = hu_eskisehir_route_match($line, $origin, $destination);
                if ($direction === null) {
                    continue;
                }
            }
            $priority = ($variant === '' ? 0 : 3) - $score;
            if ($line['slug'] === '11-kirmizi' && $variant === '') {
                $variant = match (hu_eskisehir_terminal($direction === 'outbound' ? $destination : $origin)) {
                    'esenkara' => 'Eşenkara', 'karacasehir' => 'Karacaşehir', default => '',
                };
            }
            $results[] = [
                'id' => $raw['id'], 'direction' => $direction, 'origin' => $origin, 'destination' => $destination,
                'variant' => $variant, 'stops' => $stops, 'polyline' => $raw['polyline'], 'priority' => $priority,
            ];
        }
    }
    usort($results, static fn($a, $b) => [$a['priority'], $a['direction'], $a['id']] <=> [$b['priority'], $b['direction'], $b['id']]);
    foreach ($results as &$result) {
        unset($result['priority']);
    }
    return $results;
}
