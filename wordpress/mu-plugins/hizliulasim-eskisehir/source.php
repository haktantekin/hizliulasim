<?php

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

const HIZLIULASIM_ESKISEHIR_DIRECTORY_URL = 'https://www.eskisehir.bel.tr/otobus-saatleri';
const HIZLIULASIM_ESKISEHIR_DETAIL_PATH = 'ulasim-hizmetleri-otobus-saatleri-dvm.php';
const HIZLIULASIM_ESKISEHIR_SOURCE_LIMIT = 1500000;

function hizliulasim_eskisehir_source_url(?string $id): string
{
    if ($id === null) {
        return HIZLIULASIM_ESKISEHIR_DIRECTORY_URL;
    }
    if (!preg_match('/\A[0-9]{1,9}\z/', $id)) {
        throw new InvalidArgumentException('Eskişehir belediye hat kimliği geçersiz.');
    }
    return 'https://www.eskisehir.bel.tr/' . HIZLIULASIM_ESKISEHIR_DETAIL_PATH . '?otobus_hat_id=' . $id . '&menu_id=57';
}

function hizliulasim_eskisehir_source_page(?string $id = null): string
{
    $response = wp_safe_remote_get(hizliulasim_eskisehir_source_url($id), [
        'timeout' => 7,
        'redirection' => 0,
        'limit_response_size' => HIZLIULASIM_ESKISEHIR_SOURCE_LIMIT,
        'headers' => ['Accept' => 'text/html'],
    ]);
    if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
        throw new RuntimeException('Eskişehir belediye verisi alınamadı (' . ($id ?? 'hat listesi') . ').');
    }
    return wp_remote_retrieve_body($response);
}

function hizliulasim_eskisehir_xpath(string $html): DOMXPath
{
    if (strlen($html) >= HIZLIULASIM_ESKISEHIR_SOURCE_LIMIT || !preg_match('~</html\s*>\s*\z~i', rtrim($html))) {
        throw new RuntimeException('Eskişehir belediye sayfası eksik geldi.');
    }
    if (!preg_match('//u', $html)) {
        // Browsers decode the municipality's ISO-8859-9 declaration as Windows-1254.
        $html = iconv('Windows-1254', 'UTF-8', $html);
        if ($html === false) {
            throw new RuntimeException('Eskişehir belediye sayfasının karakterleri okunamadı.');
        }
    }
    // The original charset can also be declared in the second HTML head of detail pages.
    $html = preg_replace('/<meta\b(?=[^>]*\bcharset\b)[^>]*>/i', '', $html) ?? '';
    $html = preg_replace('~<br\s*/?>~i', ' ', $html) ?? '';
    $document = new DOMDocument();
    if (!@$document->loadHTML('<?xml encoding="UTF-8"?>' . $html, LIBXML_NONET)) {
        throw new RuntimeException('Eskişehir belediye sayfası okunamadı.');
    }
    return new DOMXPath($document);
}

function hizliulasim_eskisehir_text(?DOMNode $node): string
{
    return trim(preg_replace('/\s+/u', ' ', $node?->textContent ?? '') ?? '');
}

function hizliulasim_eskisehir_slug(string $text): string
{
    $text = strtr($text, ['Ç' => 'C', 'Ğ' => 'G', 'İ' => 'I', 'Ö' => 'O', 'Ş' => 'S', 'Ü' => 'U', 'ç' => 'c', 'ğ' => 'g', 'ı' => 'i', 'ö' => 'o', 'ş' => 's', 'ü' => 'u']);
    return trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($text)) ?? '', '-');
}

function hizliulasim_eskisehir_parse_directory(string $html): array
{
    $xpath = hizliulasim_eskisehir_xpath($html);
    $lines = [];
    $slugCounts = [];
    $path = preg_quote(HIZLIULASIM_ESKISEHIR_DETAIL_PATH, '~');
    foreach ($xpath->query('//select/option[contains(@value, "otobus_hat_id=")]') as $option) {
        $value = $option->getAttribute('value');
        $title = hizliulasim_eskisehir_text($option);
        if ($title === '' && $value === HIZLIULASIM_ESKISEHIR_DETAIL_PATH . '?otobus_hat_id=&menu_id=57') {
            continue;
        }
        if (!preg_match('~\A' . $path . '\?otobus_hat_id=([0-9]{1,9})&menu_id=57\z~', $value, $link)
            || !preg_match('/\A([0-9]{1,4})\s*-\s*(.*?)\s*-\s*(.+)\z/u', $title, $parts)
            || isset($lines[$link[1]])) {
            throw new RuntimeException('Eskişehir belediye hat listesinde doğrulanamayan kayıt var.');
        }
        $id = $link[1];
        [, $code, $color, $name] = $parts;
        $colorSlug = hizliulasim_eskisehir_slug($color);
        if ($color !== '' && ($colorSlug === '' || strlen($colorSlug) > 40)) {
            throw new RuntimeException('Eskişehir hat rengi doğrulanamadı (' . $id . ').');
        }
        $slug = $colorSlug !== '' ? $code . '-' . $colorSlug : $code;
        $slugCounts[$slug] = ($slugCounts[$slug] ?? 0) + 1;
        $lines[$id] = [
            'id' => $id,
            'code' => $code,
            'slug' => $slug,
            'color' => $color !== '' ? $color : null,
            'name' => $name,
            'sourceUrl' => hizliulasim_eskisehir_source_url($id),
        ];
    }
    if (!$lines) {
        throw new RuntimeException('Eskişehir belediye hat listesi boş.');
    }
    foreach ($lines as &$line) {
        if ($slugCounts[$line['slug']] > 1) {
            $line['slug'] .= '-hat-' . $line['id'];
        }
    }
    unset($line);
    if (count(array_unique(array_column($lines, 'slug'))) !== count($lines)) {
        throw new RuntimeException('Eskişehir hat adresleri çakışıyor.');
    }
    return array_values($lines);
}

/** @return array{0: ?string, 1: string[], 2: array<string, string[]>} */
function hizliulasim_eskisehir_notes(DOMXPath $xpath, DOMElement $content): array
{
    $notes = [];
    $byColor = [];
    $date = null;
    foreach ($xpath->query('./table[thead/tr/th[contains(., "HAT NOTLARI")]]/tbody/tr', $content) as $row) {
        $cells = $xpath->query('./td', $row);
        $note = hizliulasim_eskisehir_text($cells->item(1));
        if ($note === '') {
            continue;
        }
        if (preg_match('/\A(?:OTOBÜS SEFERLERİ ÇALIŞMA SAATİ )?GÜNCELLEME TARİHİ\s*:\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\z/u', $note, $match)
            && checkdate((int) $match[2], (int) $match[1], (int) $match[3])) {
            $date = sprintf('%04d-%02d-%02d', (int) $match[3], (int) $match[2], (int) $match[1]);
            continue;
        }
        $notes[] = $note;
        $color = strtolower($cells->item(0)->getAttribute('bgcolor'));
        if (preg_match('/\A#[a-f0-9]{6}\z/', $color) && $color !== '#000000') {
            $byColor[$color][] = $note;
        }
    }
    return [$date, array_values(array_unique($notes)), $byColor];
}

function hizliulasim_eskisehir_timetable(DOMXPath $xpath, DOMElement $table, array $notesByColor): array
{
    $name = hizliulasim_eskisehir_text($xpath->query('./thead/tr/th[contains(concat(" ", @class, " "), " baslik_icerik ")]', $table)->item(0));
    $labels = [];
    foreach ($xpath->query('./thead/tr[th[1][normalize-space(.) = "SAAT"]]/th[position() > 1]', $table) as $header) {
        $label = hizliulasim_eskisehir_text($header);
        if ($label === '') {
            throw new RuntimeException('Eskişehir tarife sütunu etiketi boş.');
        }
        $labels[] = $label === 'DAKİKA' ? 'Planlanan kalkışlar' : $label;
    }
    if (!$labels || count($labels) !== count(array_unique($labels))) {
        throw new RuntimeException('Eskişehir tarife sütunları doğrulanamadı.');
    }

    $departures = array_fill(0, count($labels), []);
    $unconfirmed = [];
    foreach ($xpath->query('./tbody/tr[td]', $table) as $row) {
        $cells = $xpath->query('./td', $row);
        if ($cells->length !== count($labels) + 1) {
            throw new RuntimeException('Eskişehir tarife satırı eksik.');
        }
        $hour = hizliulasim_eskisehir_text($cells->item(0));
        $minuteCells = $xpath->query('./td[position() > 1]', $row);
        $minuteText = array_map('hizliulasim_eskisehir_text', iterator_to_array($minuteCells));
        if (!array_filter($minuteText, static fn(string $text): bool => $text !== '')) {
            continue;
        }
        // The municipality sometimes prints minutes under an undecodable "Se" hour.
        // Keep an explanation for those departures without assigning a time to them.
        if ($hour === 'Se') {
            foreach ($minuteText as $day => $text) {
                if ($text !== '') {
                    $unconfirmed[] = $labels[$day] . ' (' . $hour . ' ' . $text . ')';
                }
            }
            continue;
        }
        if (!preg_match('/\A(?:[0-3]?[0-9]|4[0-7])\z/', $hour)) {
            throw new RuntimeException('Eskişehir kalkış saati doğrulanamadı (' . $hour . ').');
        }

        foreach ($minuteCells as $day => $cell) {
            $minutes = $xpath->query('./span', $cell);
            $values = array_map('hizliulasim_eskisehir_text', iterator_to_array($minutes));
            if (preg_replace('/\s+/u', '', $minuteText[$day]) !== implode('', $values)) {
                throw new RuntimeException('Eskişehir kalkış dakikaları eksik okunuyor.');
            }
            foreach ($minutes as $index => $minute) {
                $value = $values[$index];
                if ($value === '') {
                    continue;
                }
                if (!preg_match('/\A[0-5]?[0-9]\z/', $value)) {
                    throw new RuntimeException('Eskişehir kalkış dakikası doğrulanamadı (' . $value . ').');
                }
                preg_match('/(?:\A|;)\s*color\s*:\s*(#[a-f0-9]{6})\b/i', $minute->getAttribute('style'), $color);
                $notes = $notesByColor[strtolower($color[1] ?? '')] ?? [];
                $departures[$day][] = [
                    'time' => sprintf('%02d:%02d', (int) $hour, (int) $value),
                    'note' => $notes ? implode(' ', array_unique($notes)) : null,
                ];
            }
        }
    }
    $schedules = [];
    foreach ($labels as $day => $label) {
        if ($departures[$day]) {
            $schedules[] = ['label' => $label, 'departures' => $departures[$day]];
        }
    }
    return [$name, $schedules, $unconfirmed];
}

function hizliulasim_eskisehir_parse_detail(string $html, array $summary): array
{
    $xpath = hizliulasim_eskisehir_xpath($html);
    $content = $xpath->query('//div[contains(concat(" ", normalize-space(@class), " "), " blog_block ")]');
    if ($content->length !== 1) {
        throw new RuntimeException('Eskişehir hat detayında içerik bulunamadı (' . $summary['id'] . ').');
    }
    $content = $content->item(0);
    $header = $xpath->query('./div[1]', $content)->item(0);
    if (!$header) {
        throw new RuntimeException('Eskişehir hat detayı başlığı eksik (' . $summary['id'] . ').');
    }
    $code = hizliulasim_eskisehir_text($xpath->query('.//h2', $header)->item(0));
    $icon = $xpath->query('.//img[contains(@src, "/otobus_")]', $header)->item(0);
    $color = hizliulasim_eskisehir_slug($summary['color'] ?? '');
    if ((($color !== '' || $code !== '') && $code !== $summary['code'])
        || ($icon && basename($icon->getAttribute('src')) !== 'otobus_' . $color . '.png')) {
        throw new RuntimeException('Eskişehir hat numarası veya rengi eşleşmedi (' . $summary['id'] . ').');
    }
    [$updatedAt, $notes, $notesByColor] = hizliulasim_eskisehir_notes($xpath, $content);
    $directions = [];
    $timetableDirections = [];
    $direction = null;
    foreach ($xpath->query('./div', $content) as $section) {
        $heading = $xpath->query('.//td[contains(concat(" ", normalize-space(@class), " "), " beyazbaslik ")]', $section)->item(0);
        if ($heading) {
            $arrow = $xpath->query('../td/img', $heading)->item(0);
            $direction = match ($arrow ? basename($arrow->getAttribute('src')) : '') {
                'otobus_gidis_ok.png' => 'outbound',
                'otobus_donus_ok.png' => 'return',
                default => null,
            };
            $route = preg_split('/\s*\*\s*/u', hizliulasim_eskisehir_text($xpath->query('.//p', $section)->item(0)), -1, PREG_SPLIT_NO_EMPTY);
            if ($direction === null || !$route || isset($directions[$direction])) {
                throw new RuntimeException('Eskişehir gidiş veya dönüş güzergâhı doğrulanamadı (' . $summary['id'] . ').');
            }
            $title = hizliulasim_eskisehir_text($heading);
            $regularHeading = $direction === 'outbound' ? 'GİDİŞ GÜZERGAHI' : 'DÖNÜŞ GÜZERGAHI';
            $directions[$direction] = [
                'id' => $direction,
                'name' => $title === $regularHeading ? $route[0] : $title,
                'route' => $route,
                'schedules' => [],
            ];
        }
        foreach ($xpath->query('.//table[contains(concat(" ", normalize-space(@class), " "), " tableee_saat ")]', $section) as $table) {
            if ($direction === null || isset($timetableDirections[$direction])) {
                throw new RuntimeException('Eskişehir tarifesinin yönü doğrulanamadı (' . $summary['id'] . ').');
            }
            $timetableDirections[$direction] = true;
            [$name, $schedules, $unconfirmed] = hizliulasim_eskisehir_timetable($xpath, $table, $notesByColor);
            if ($name !== '') {
                $directions[$direction]['name'] = $name;
            }
            $directions[$direction]['schedules'] = $schedules;
            if ($unconfirmed) {
                $notes[] = $directions[$direction]['name'] . ' için belediye tablosundaki bazı kalkış saatleri doğrulanamadı. ' . implode(', ', $unconfirmed);
            }
        }
    }
    if (!isset($directions['outbound'], $directions['return'])
        || (!$directions['outbound']['schedules'] && !$directions['return']['schedules'] && !$notes)) {
        throw new RuntimeException('Eskişehir hat yönleri veya tarifesi eksik (' . $summary['id'] . ').');
    }
    return $summary + [
        'updatedAt' => $updatedAt,
        'notes' => $notes,
        'directions' => [$directions['outbound'], $directions['return']],
    ];
}
