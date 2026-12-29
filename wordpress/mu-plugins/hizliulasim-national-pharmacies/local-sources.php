<?php
namespace HU\NationalPharmacies;

defined('ABSPATH') || exit;

// Local lists name a duty date, not an opening interval. Do not invent hours.
function listed_record($slug, $date, $name, $district, $address, $phone, $lat, $lng, $note = '') {
    $clean = static fn($s) => is_string($s) ? sanitize_text_field($s) : '';
    $name = $clean($name);
    $address = $clean($address);
    $district = $clean($district);
    $phone = $clean($phone);
    if (!$name || !$district || !$address) return null;
    $bounds = $slug === 'ankara' ? [38.4, 40.9, 30.7, 34.2] : [37.7, 39.5, 26.0, 28.6];
    $mapped = is_numeric($lat) && is_numeric($lng) && $lat >= $bounds[0] && $lat <= $bounds[1]
        && $lng >= $bounds[2] && $lng <= $bounds[3];
    $id = 'local-' . $slug . '-' . substr(hash('sha256', implode('|', [$date,$name,$district,$address])), 0, 24);
    return [
        'id'=>$id, 'name'=>$name, 'province'=>CITIES[$slug], 'district'=>$district, 'address'=>$address,
        'phone'=>$phone ?: null, 'latitude'=>$mapped ? (float) $lat : null, 'longitude'=>$mapped ? (float) $lng : null,
        'opensAt'=>null, 'closesAt'=>null, 'dutyDate'=>$date, 'dutyNote'=>$clean($note),
    ];
}

function local_records($slug, $date, $data) {
    $records = [];
    if (!is_array($data)) return [];
    if ($slug === 'izmir') {
        foreach ($data as $row) {
            if (!is_array($row) || !is_string($row['Tarih'] ?? null)
                || !preg_match('/^' . preg_quote($date, '/') . 'T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?$/D', $row['Tarih'])) continue;
            $record = listed_record($slug, $date, $row['Adi'] ?? '', $row['Bolge'] ?? '', $row['Adres'] ?? '',
                $row['Telefon'] ?? '', $row['LokasyonX'] ?? null, $row['LokasyonY'] ?? null, $row['BolgeAciklama'] ?? '');
            if ($record) $records[$record['id']] = $record;
        }
    }
    if ($slug === 'ankara' && ($data['status'] ?? '') === 'success' && ($data['date'] ?? '') === $date
        && is_string($data['html'] ?? null)
        && class_exists(\DOMDocument::class)) {
        $doc = new \DOMDocument();
        if (!@$doc->loadHTML('<meta charset="utf-8">' . $data['html'], LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING)) return [];
        $xpath = new \DOMXPath($doc);
        foreach ($xpath->query('//div[@data-name and @data-district]') as $item) {
            $address = $xpath->query('.//p', $item)->item(0);
            if (!$address) continue;
            $tel = $xpath->query('.//a[starts-with(@href,"tel:")]', $item)->item(0);
            $phone = $tel ? substr($tel->getAttribute('href'), 4) : '';
            $url = $xpath->query('.//a[starts-with(@href,"https://www.google.com/maps/")]', $item)->item(0);
            preg_match('/[?&]query=(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:&|$)/', $url ? $url->getAttribute('href') : '', $match);
            $lines = [];
            foreach ($address->childNodes as $node) {
                if ($node->nodeType === XML_TEXT_NODE && trim($node->textContent) !== '') $lines[] = trim($node->textContent);
            }
            $record = listed_record($slug, $date, $xpath->evaluate('string(.//h4)', $item), $item->getAttribute('data-district'),
                implode(' · ', $lines), $phone, $match[1] ?? null, $match[2] ?? null);
            if ($record) $records[$record['id']] = $record;
        }
    }
    return $records;
}

function update_local($slug, $now, $state) {
    $date = local_time($now);
    $url = match ($slug) {
        'ankara' => 'https://www.aeo.org.tr/getPharmacies/' . $date,
        'izmir' => 'https://openapi.izmir.bel.tr/api/ibb/nobetcieczaneler',
        default => null,
    };
    if (!$url) return $state;
    if (($state['local']['date'] ?? '') !== $date) unset($state['local']);
    $response = wp_safe_remote_get($url, ['timeout'=>6, 'redirection'=>0, 'limit_response_size'=>1024*1024,
        'headers'=>['Accept'=>'application/json'], 'user-agent'=>'HizliUlasim/1.0 (https://hizliulasim.com/iletisim)']);
    $data = wp_remote_retrieve_response_code($response) === 200 ? json_decode(wp_remote_retrieve_body($response), true) : null;
    $records = local_records($slug, $date, $data);
    if ($records) $state['local'] = ['date'=>$date,'checked'=>$now,'records'=>$records];
    return $state;
}

function usable_local($state, $now) {
    $list = $state['local'] ?? [];
    $checked = $list['checked'] ?? null;
    if (($list['date'] ?? '') !== local_time($now) || !is_int($checked) || $checked < $now - 3600 || $checked > $now) return [];
    return is_array($list['records'] ?? null) ? $list['records'] : [];
}
