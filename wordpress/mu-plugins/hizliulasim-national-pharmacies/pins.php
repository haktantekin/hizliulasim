<?php
namespace HU\NationalPharmacies;

defined('ABSPATH') || exit;

const PIN_EVENT = 'hu_national_pharmacy_coordinates';
const PIN_BATCH_SIZE = 8;

// Bind results to a single duty, including changes to a provider's existing ID.
function pin_key($row) {
    return hash('sha256', serialize([
        $row['id'], $row['province'], $row['district'], $row['name'], $row['address'], $row['phone'] ?? null,
        $row['startsAt'] ?? null, $row['endsAt'] ?? null, $row['dutyDate'] ?? null,
    ]));
}

function pin_phone($phone) {
    return preg_replace('/^(?:90|0)(?=\d{10}$)/', '', preg_replace('/\D/', '', (string)$phone));
}

function pin_match($row, $records) {
    // A fresh TİTCK ID already includes the full address, phone and both timestamps.
    if (str_starts_with($row['id'], 'titck-')) {
        $source = $records[$row['id']] ?? null;
        return $source && pin_key($source) === pin_key($row) ? $source : null;
    }
    $match = null;
    foreach ($records as $source) {
        if ($row['province'] !== $source['province'] || reference_key($row) !== reference_key($source)
            || $row['address'] !== $source['address']) continue;
        if (!empty($row['phone']) && pin_phone($row['phone']) !== pin_phone($source['phone'])) continue;
        if (isset($row['dutyDate'])) {
            if ($row['dutyDate'] !== local_time($source['startsAt'])) continue;
        } elseif ($row['startsAt'] !== $source['startsAt'] || $row['endsAt'] !== $source['endsAt']) continue;
        if ($match) return null;
        $match = $source;
    }
    return $match;
}

function titck_pin($source, $html) {
    $xpath = titck_xpath($html);
    if (!$xpath) return null;
    $field = static function ($label) use ($xpath) {
        $values = $xpath->query('//dt[normalize-space(.)="' . $label . '"]/following-sibling::*[1][self::dd]');
        return $values->length === 1 ? sanitize_text_field(trim(preg_replace('/\s+/u', ' ', $values[0]->textContent))) : '';
    };
    if ($field('Eczane Adı') !== $source['name'] || $field('Eczane Adresi') !== $source['address']
        || titck_time($field('Eczane Nöbet Başlangıç Zamanı')) !== $source['startsAt']
        || titck_time($field('Eczane Nöbet Bitiş Zamanı')) !== $source['endsAt']
        || ($source['phone'] && pin_phone($field('Eczane Telefon Numarası')) !== pin_phone($source['phone']))) return null;

    // Read two numeric literals only. No evaluation of the remote map script.
    $script = $xpath->query('//*[@id="mapid"]/following-sibling::script[1]');
    if ($script->length !== 1 || !preg_match(
        '~^\s*var\s+latti\s*=\s*parseFloat\(\s*(\d{1,2}(?:\.\d+)?)\s*\)\s*;\s*var\s+longi\s*=\s*parseFloat\(\s*(\d{1,2}(?:\.\d+)?)\s*\)\s*;~D',
        $script[0]->textContent, $m)) return null;
    $lat = (float)$m[1];
    $lng = (float)$m[2];
    [$south, $north, $west, $east] = match ($source['province']) {
        'İstanbul' => [40.7, 41.65, 27.9, 30],
        'Ankara' => [38.4, 40.9, 30.7, 34.2],
        'İzmir' => [37.7, 39.5, 26.0, 28.6],
        default => [35.5, 42.5, 25.5, 45],
    };
    if ($lat < $south || $lat > $north || $lng < $west || $lng > $east) return null;
    return [$lat, $lng];
}

function pin_queue($rows, $cache, $now) {
    $queue = $priority = [];
    $today = local_time($now);
    $slugs = array_flip(CITIES);
    foreach ($rows as $row) {
        if (isset($row['latitude'], $row['longitude']) || !preg_match('/^(?:ea|local|ref|titck)-/', $row['id'])) continue;
        $slug = $slugs[$row['province']] ?? null;
        if (!$slug || ($cache['retry'][$slug] ?? 0) > $now) continue;
        // The public guest form can only check today's list. Cached overnight
        // results stay valid until the exact end time.
        if (($row['dutyDate'] ?? local_time($row['startsAt'])) !== $today || ($row['endsAt'] ?? PHP_INT_MAX) <= $now) continue;
        $key = pin_key($row);
        if (($cache['entries'][$key]['until'] ?? 0) > $now) continue;
        $queue[$slug][$key] = $row;
        $priority[$slug] = $cache['last'][$slug] ?? 0;
    }
    asort($priority);
    $slug = array_key_first($priority);
    return $slug ? [$slug, array_slice($queue[$slug], 0, PIN_BATCH_SIZE, true)] : null;
}

function pin_backoff(&$cache, $slug, $response, $now) {
    $cache['retry'][$slug] = $now + 900;
    if (!$response) return;
    $status = wp_remote_retrieve_response_code($response);
    $retry = wp_remote_retrieve_header($response, 'retry-after');
    if (in_array($status, [403, 429, 503], true) || $retry) {
        $until = is_numeric($retry) ? $now + (int)$retry : strtotime((string)$retry);
        $cache['pause'] = max($now + 900, $until);
    }
}

// Update a separate, non-autoloaded option. An import that finishes during
// verification cannot have its newer schedule replaced by this worker.
function verify_pins(&$cache, $slug, $rows, $now) {
    $cache['last'][$slug] = $now;
    $day = fetch_titck($slug, $now, $lookup);
    if (!$day) {
        pin_backoff($cache, $slug, $lookup['failure'] ?? null, $now);
        return;
    }
    foreach ($rows as $key => $row) {
        if (time() - $now >= 12) break;
        $source = pin_match($row, $day['records']);
        $index = $source && $source['endsAt'] > $now ? ($lookup['links'][$source['id']] ?? null) : null;
        $pin = null;
        if ($index !== null) {
            usleep(300000);
            $response = wp_safe_remote_get(TITCK_URL . '?harita=Goster&index=' . $index, $lookup['args']);
            if (wp_remote_retrieve_response_code($response) !== 200) {
                pin_backoff($cache, $slug, $response, $now);
                break;
            }
            $pin = titck_pin($source, wp_remote_retrieve_body($response));
        }
        // Missing or conflicting details stay off the map. Check again later.
        $until = $row['endsAt'] ?? strtotime($row['dutyDate'] . ' 00:00:00 Europe/Istanbul') + 86400;
        $cache['entries'][$key] = $pin
            ? ['until'=>min($until, $source['endsAt']), 'pin'=>$pin]
            : ['until'=>min($until, $now + 10800)];
    }
}

function pin_batch() {
    $now = time();
    $lock = PREFIX . 'pins_lock';
    $held = (int)get_option($lock, 0);
    if ($held && $held < $now - 120) delete_option($lock);
    if (!add_option($lock, $now, '', false)) return;
    try {
        $cache = get_option(PREFIX . 'pins', []);
        if (($cache['pause'] ?? 0) > $now || ($cache['ran'] ?? 0) > $now - 45) return;
        $cache['entries'] = array_filter($cache['entries'] ?? [], static fn($entry) => $entry['until'] > $now);
        $work = pin_queue(collection()->get_data()['pharmacies'], $cache, $now);
        if ($work) {
            $cache['ran'] = $now;
            verify_pins($cache, $work[0], $work[1], $now);
        }
        update_option(PREFIX . 'pins', $cache, false);
    } finally {
        delete_option($lock);
    }
}
