<?php
namespace HU\NationalPharmacies;

defined('ABSPATH') || exit;

const REFERENCE_URL = 'https://www.nobetcieczaneler.org/nobetci-eczane/';

// Read the public, dated provincial ItemList only. No individual pharmacy requests.
function reference_day($slug, $html, $now) {
    if (!isset(CITIES[$slug]) || !is_string($html) || !str_contains($html, '</html>')) return null;
    $xpath = titck_xpath($html);
    if (!$xpath || $xpath->evaluate('string(//link[@rel="canonical"]/@href)') !== REFERENCE_URL . $slug) return null;
    $months = [1=>'Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
    $title = $xpath->evaluate('normalize-space(//header[@class="page-heading"])');
    $label = local_time($now,'j') . ' ' . $months[local_time($now,'n')] . ' ' . local_time($now,'Y');
    if (!preg_match('~\b0?' . $label . '\s+—\s+(\d+)\s+nöbetçi\b~u', $title, $count)) return null;
    $date = local_time($now);
    $records = [];
    $clean = static fn($v) => is_string($v) ? sanitize_text_field($v) : '';
    foreach ($xpath->query('//script[@type="application/ld+json"]') as $script) {
        $list = json_decode($script->textContent, true, 32);
        if (($list['@type'] ?? '') !== 'ItemList') continue;
        $items = $list['itemListElement'] ?? null;
        if (!is_array($items) || count($items) !== (int)$count[1]) return null;
        foreach ($items as $entry) {
            $item = $entry['item'] ?? [];
            $address = $item['address'] ?? [];
            $name = $clean($item['name'] ?? '');
            $district = $clean($address['addressLocality'] ?? '');
            $street = $clean($address['streetAddress'] ?? '');
            if (($item['@type'] ?? '') !== 'Pharmacy' || !$name || !$district || !$street ||
                ($address['addressCountry'] ?? '') !== 'TR' ||
                titck_text_key($clean($address['addressRegion'] ?? '')) !== titck_text_key(CITIES[$slug])) continue;
            if ($slug === 'istanbul' && !in_array(titck_text_key($district), ISTANBUL_DISTRICTS, true)) continue;
            $phone = preg_replace('/\D/', '', $clean($item['telephone'] ?? ''));
            $lat = $item['geo']['latitude'] ?? null;
            $lng = $item['geo']['longitude'] ?? null;
            $mapped = is_numeric($lat) && is_numeric($lng) && $lat >= 35.5 && $lat <= 42.5 && $lng >= 25.5 && $lng <= 45
                && ($slug !== 'istanbul' || ($lat >= 40.7 && $lat <= 41.65 && $lng >= 27.9 && $lng <= 30));
            $id = 'ref-' . $slug . '-' . substr(hash('sha256', implode('|', [$date,$district,$name,$street])), 0, 24);
            $row = [
                'id'=>$id, 'name'=>$name, 'province'=>CITIES[$slug], 'district'=>$district, 'address'=>$street,
                'phone'=>preg_match('/^0?[2-5]\d{9}$/D', $phone) ? $phone : null,
                'latitude'=>$mapped ? (float)$lat : null, 'longitude'=>$mapped ? (float)$lng : null,
            ];
            $hours = $item['openingHoursSpecification'] ?? null;
            if ($hours === null) {
                $row += ['dutyDate'=>$date,'opensAt'=>null,'closesAt'=>null];
            } else {
                if (($hours['validFrom'] ?? '') !== $date || !in_array($hours['validThrough'] ?? '', [$date,local_time($now+86400)], true)) continue;
                $from = titck_time($clean($hours['opens'] ?? '') . ' ' . local_time($now,'d/m/Y'));
                $until = titck_time($clean($hours['closes'] ?? '') . ' ' . local_time($hours['validThrough'] === $date ? $now : $now+86400,'d/m/Y'));
                if (!$from || !$until || $until <= $from || $until-$from > 36*3600) continue;
                $row += ['startsAt'=>$from,'endsAt'=>$until,'opensAt'=>$hours['opens'],'closesAt'=>$hours['closes']];
            }
            $records[$id] = $row;
        }
        break;
    }
    return $records ? ['date'=>$date, 'checked'=>$now, 'records'=>$records] : null;
}

// One request per scheduled batch, prioritising missing schedules over missing pins.
function refresh_reference($states, $now) {
    if ((int)get_option(PREFIX . 'reference_last', 0) > $now-12) return;
    $today = local_time($now);
    $queue = [];
    foreach ($states as $slug => $state) {
        if (empty($state['attempt']) || local_time($state['attempt']) !== $today) continue;
        $day = $state['days'][$today] ?? null;
        if (($day && ($day['source'] ?? '') !== 'titck') || usable_local($state,$now)) continue;
        $last = $state['referenceAttempt'] ?? 0;
        $hasList = isset($state['reference'][$today]);
        if ($last && local_time($last) === $today && $now-$last < ($hasList ? 10800 : 1800)) continue;
        $queue[$slug] = [$hasList ? 3 : ($slug === 'istanbul' ? 0 : ($day ? 2 : 1)), $last];
    }
    if (!$queue) return;
    asort($queue);
    $slug = array_key_first($queue);
    update_option(PREFIX . 'reference_last', $now, false);
    $response = wp_safe_remote_get(REFERENCE_URL . $slug, ['timeout'=>6, 'redirection'=>0, 'limit_response_size'=>2*1024*1024,
        'headers'=>['Accept'=>'text/html'], 'user-agent'=>'HizliUlasim/1.0 (https://hizliulasim.com/iletisim)']);
    $list = wp_remote_retrieve_response_code($response) === 200
        ? reference_day($slug, wp_remote_retrieve_body($response), $now) : null;
    $state = get_option(PREFIX . $slug, []);
    $state['referenceAttempt'] = $now;
    if ($list) $state['reference'][$today] = $list;
    $state['reference'] = array_intersect_key($state['reference'] ?? [], array_flip([$today,local_time($now-86400)]));
    update_option(PREFIX . $slug, $state, false);
}

function reference_key($row) {
    return titck_text_key($row['district']) . '|' . preg_replace('/^eczane|eczanesi$|eczane$/', '', titck_text_key($row['name']));
}

// Called only after matching name and district. Compare the actual street
// and building number, ignoring formatting and text about shops or floors.
function street_address_key($value) {
    $street = preg_replace('~^.*?\bmah(?:alle(?:si)?)?\b[.,\s]*~iu', '', $value);
    if (!preg_match('~^(.+?)\b(cad(?:desi)?|sok(?:ak)?|bulvarı)\b~iu', $street, $match)) return null;
    if (!preg_match('~\bno\s*[:.]?\s*(\d+(?:\s*[-/]\s*\d+)*(?:\s*[-/]\s*[a-z]{1,3}\b|[a-z]{1,3}\b)?)~iu', $street, $door)) return null;
    $name = titck_text_key($match[1]);
    if (!$name) return null;
    $number = preg_replace('~\s*[-/]\s*~', '/', strtolower($door[1]));
    return $name . '|' . substr(titck_text_key($match[2]), 0, 3) . '|' . preg_replace('~/([a-z]+)$~', '$1', $number);
}

function same_address($a, $b) {
    $left = street_address_key($a);
    return $left !== null && $left === street_address_key($b);
}

function add_reference($city, $state, $now) {
    foreach ($state['reference'] ?? [] as $date => $list) {
        $day = $state['days'][$date] ?? null;
        if ($day && ($day['source'] ?? '') !== 'titck') continue;
        $original = $phones = [];
        foreach ($day['records'] ?? [] as $id => $row) {
            $original[reference_key($row)][] = $id;
            if ($row['phone']) $phones[substr($row['phone'],-10)] = true;
        }
        foreach ($list['records'] as $id => $row) {
            $matches = $original[reference_key($row)] ?? [];
            if ($matches) {
                foreach ($matches as $match) {
                    if (!isset($city[$match], $row['latitude'], $row['longitude'])) continue;
                    $target = $city[$match];
                    if (($row['phone'] && substr($row['phone'],-10) === substr((string)$target['phone'],-10))
                        || same_address($target['address'],$row['address'])) {
                        $city[$match]['latitude'] = $row['latitude'];
                        $city[$match]['longitude'] = $row['longitude'];
                        $city[$match]['pinSource'] = 'reference';
                    }
                }
                continue;
            }
            // A different name for the same phone must not become a second duty.
            if ($row['phone'] && isset($phones[substr($row['phone'],-10)])) continue;
            if ($day && ($row['province'] !== 'İstanbul' || !isset($row['startsAt']))) continue;
            if (isset($row['dutyDate'])) {
                if ($date !== local_time($now) || $now-$list['checked'] > 14400) continue;
            } else {
                if ($row['endsAt'] <= $now) continue;
                $row['dutyStatus'] = $row['startsAt'] > $now ? 'upcoming' : 'active';
            }
            $city[$id] = $row;
        }
    }
    return $city;
}
