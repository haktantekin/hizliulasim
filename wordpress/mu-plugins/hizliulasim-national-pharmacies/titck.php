<?php
namespace HU\NationalPharmacies;

defined('ABSPATH') || exit;

const TITCK_URL = 'https://www.turkiye.gov.tr/saglik-titck-nobetci-eczane-sorgulama';
// The public table can contain an out-of-province row (e.g. Çankaya in İstanbul).
const ISTANBUL_DISTRICTS = [
    'adalar','arnavutkoy','atasehir','avcilar','bagcilar','bahcelievler','bakirkoy','basaksehir','bayrampasa',
    'besiktas','beykoz','beylikduzu','beyoglu','buyukcekmece','catalca','cekmekoy','esenler','esenyurt',
    'eyupsultan','fatih','gaziosmanpasa','gungoren','kadikoy','kagithane','kartal','kucukcekmece','maltepe',
    'pendik','sancaktepe','sariyer','silivri','sultanbeyli','sultangazi','sile','sisli','tuzla','umraniye',
    'uskudar','zeytinburnu',
];
const PROVINCE_CODES = [
    'adana'=>1, 'adiyaman'=>2, 'afyonkarahisar'=>3, 'agri'=>4, 'amasya'=>5, 'ankara'=>6, 'antalya'=>7,
    'artvin'=>8, 'aydin'=>9, 'balikesir'=>10, 'bilecik'=>11, 'bingol'=>12, 'bitlis'=>13, 'bolu'=>14,
    'burdur'=>15, 'bursa'=>16, 'canakkale'=>17, 'cankiri'=>18, 'corum'=>19, 'denizli'=>20, 'diyarbakir'=>21,
    'edirne'=>22, 'elazig'=>23, 'erzincan'=>24, 'erzurum'=>25, 'eskisehir'=>26, 'gaziantep'=>27,
    'giresun'=>28, 'gumushane'=>29, 'hakkari'=>30, 'hatay'=>31, 'isparta'=>32, 'mersin'=>33, 'istanbul'=>34,
    'izmir'=>35, 'kars'=>36, 'kastamonu'=>37, 'kayseri'=>38, 'kirklareli'=>39, 'kirsehir'=>40, 'kocaeli'=>41,
    'konya'=>42, 'kutahya'=>43, 'malatya'=>44, 'manisa'=>45, 'kahramanmaras'=>46, 'mardin'=>47, 'mugla'=>48,
    'mus'=>49, 'nevsehir'=>50, 'nigde'=>51, 'ordu'=>52, 'rize'=>53, 'sakarya'=>54, 'samsun'=>55, 'siirt'=>56,
    'sinop'=>57, 'sivas'=>58, 'tekirdag'=>59, 'tokat'=>60, 'trabzon'=>61, 'tunceli'=>62, 'sanliurfa'=>63,
    'usak'=>64, 'van'=>65, 'yozgat'=>66, 'zonguldak'=>67, 'aksaray'=>68, 'bayburt'=>69, 'karaman'=>70,
    'kirikkale'=>71, 'batman'=>72, 'sirnak'=>73, 'bartin'=>74, 'ardahan'=>75, 'igdir'=>76, 'yalova'=>77,
    'karabuk'=>78, 'kilis'=>79, 'osmaniye'=>80, 'duzce'=>81,
];

function titck_xpath($html) {
    if (!$html || !class_exists(\DOMDocument::class)) return null;
    $doc = new \DOMDocument();
    if (!@$doc->loadHTML('<meta charset="utf-8">' . $html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING)) return null;
    return new \DOMXPath($doc);
}

function titck_time($text) {
    $dt = \DateTimeImmutable::createFromFormat('!H:i d/m/Y', $text, new \DateTimeZone('Europe/Istanbul'));
    return $dt && $dt->format('H:i d/m/Y') === $text ? $dt->getTimestamp() : null;
}

function titck_day($slug, $html, $now, &$links = null) {
    $links = [];
    if (!isset(PROVINCE_CODES[$slug]) || !str_contains($html, '</table>')) return null;
    $xpath = titck_xpath($html);
    if (!$xpath) return null;
    $date = local_time($now, 'd/m/Y');
    $selected = $xpath->evaluate('normalize-space(//dt[normalize-space(.)="Seçilen Tarih"]/following-sibling::dd[1])');
    if (!preg_match('~^' . preg_quote($date, '~') . '(?:\s|$)~u', $selected)) return null;
    $province = $xpath->evaluate('normalize-space(//dt[normalize-space(.)="İl"]/following-sibling::dd[1])');
    if ($province !== '' && titck_text_key($province) !== titck_text_key(CITIES[$slug])) return null;
    $table = '//table[@id="searchTable" and normalize-space(caption)="Nöbetçi Eczane Bilgileri"]';
    $records = [];
    // The public table already contains all pages, including rows hidden by the pager.
    $rows = $xpath->query($table . '/tbody/tr');
    foreach ($rows as $tr) {
        $cells = [];
        foreach ($xpath->query('./td', $tr) as $cell) {
            $cells[] = sanitize_text_field(trim(preg_replace('/\s+/u', ' ', $cell->textContent)));
        }
        if (count($cells) !== 8 || $cells[6] !== 'Onaylanmış') continue;
        [$district, $name, $address, $phone, $start, $end] = $cells;
        if ($slug === 'istanbul' && !in_array(titck_text_key($district), ISTANBUL_DISTRICTS, true)) continue;
        $from = titck_time($start);
        $until = titck_time($end);
        if (!$district || !$name || !$address || !$from || !$until || $until <= $from
            || $until - $from > 48 * 3600 || local_time($from, 'd/m/Y') !== $date) continue;
        $digits = preg_replace('/\D/', '', $phone);
        $id = 'titck-' . $slug . '-' . substr(hash('sha256', implode('|', [$district,$name,$address,$from,$until,$digits])), 0, 24);
        $records[$id] = [
            'id'=>$id, 'name'=>$name, 'district'=>$district, 'province'=>CITIES[$slug], 'address'=>$address,
            'phone'=>preg_match('/^0?[2-5]\d{9}$/D', $digits) ? $digits : null,
            'startsAt'=>$from, 'endsAt'=>$until, 'opensAt'=>local_time($from, 'H:i'), 'closesAt'=>local_time($until, 'H:i'),
            'latitude'=>null, 'longitude'=>null,
        ];
        // The map index belongs to this response, not to the pharmacy or its position after filtering.
        $href = $xpath->evaluate('string(./td[8]/a/@href)', $tr);
        if (preg_match('~^/saglik-titck-nobetci-eczane-sorgulama\?harita=Goster&index=(\d{1,5})$~D', $href, $m)) {
            $links[$id] = $m[1];
        }
    }
    if (!$records) return null;
    return ['date'=>local_time($now), 'sourceTime'=>$now, 'source'=>'titck', 'records'=>$records, 'skipped'=>$rows->length-count($records)];
}

function titck_text_key($text) {
    return preg_replace('/[^a-z0-9]/', '', strtolower(strtr($text, [
        'İ'=>'i','ı'=>'i','ü'=>'u','Ü'=>'u','ş'=>'s','Ş'=>'s','ö'=>'o','Ö'=>'o','ğ'=>'g','Ğ'=>'g','ç'=>'c','Ç'=>'c',
        'â'=>'a','Â'=>'a','î'=>'i','Î'=>'i','û'=>'u','Û'=>'u',
    ])));
}

// Public guest form. Use its own short-lived session only for this query.
function fetch_titck($slug, $now, &$lookup = null) {
    $lookup = [];
    if (!isset(PROVINCE_CODES[$slug])) return null;
    $args = ['timeout'=>5, 'redirection'=>0, 'limit_response_size'=>1024*1024,
        'headers'=>['Accept'=>'text/html'], 'user-agent'=>'HizliUlasim/1.0 (https://hizliulasim.com/iletisim)'];
    $form = wp_safe_remote_get(TITCK_URL, $args);
    if (wp_remote_retrieve_response_code($form) !== 200) {
        $lookup['failure'] = $form;
        return null;
    }
    $xpath = titck_xpath(wp_remote_retrieve_body($form));
    if (!$xpath) return null;
    $path = '//form[@id="mainForm" and @action="/saglik-titck-nobetci-eczane-sorgulama?submit"]';
    $token = $xpath->evaluate('string(' . $path . '//input[@name="token"]/@value)');
    $date = $xpath->evaluate('string(' . $path . '//input[@name="nobetTarihi"]/@value)');
    if (!$token || $date !== local_time($now, 'd/m/Y')) return null;
    $args['cookies'] = wp_remote_retrieve_cookies($form);
    $args['body'] = ['ilkod-address-il'=>(string)PROVINCE_CODES[$slug], 'nobetTarihi'=>$date, 'token'=>$token, 'btn'=>'Sorgula'];
    $result = wp_safe_remote_post(TITCK_URL . '?submit', $args);
    // The public service uses POST/Redirect/GET. Only follow its own result
    // path, keeping the guest cookies on the same host and not replaying POST.
    if (in_array(wp_remote_retrieve_response_code($result), [302,303], true)) {
        $location = wp_remote_retrieve_header($result, 'location');
        if (!is_string($location) || !preg_match('~^(?:https://www\.turkiye\.gov\.tr)?/saglik-titck-nobetci-eczane-sorgulama\?nobetci=([a-zA-Z0-9_-]{1,64})$~D', $location, $match)) return null;
        unset($args['body']);
        $result = wp_safe_remote_get(TITCK_URL . '?nobetci=' . $match[1], $args);
    }
    if (wp_remote_retrieve_response_code($result) !== 200) {
        $lookup['failure'] = $result;
        return null;
    }
    unset($args['body']);
    $day = titck_day($slug, wp_remote_retrieve_body($result), $now, $links);
    if ($day) $lookup = ['links'=>$links, 'args'=>$args];
    return $day;
}
