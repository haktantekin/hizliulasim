<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');

$actions = [];
$meta = [];
$posts = [];
$imported = [];
$canEdit = true;
$isAutosave = false;
$requests = [];
$mapboxResponse = null;
$now = new DateTimeImmutable('2026-12-06 00:00:00+00:00');

class WP_REST_Server
{
    public const READABLE = 'GET';
}

class WP_REST_Response
{
    public array $headers = [];
    public function __construct(public array $data) {}
    public function header(string $name, string $value): void { $this->headers[$name] = $value; }
}

function add_action(string $hook, callable $callback): void { $GLOBALS['actions'][$hook] = $callback; }
function add_filter(string $hook, callable $callback, mixed ...$args): void { $GLOBALS['testFilters'][$hook][] = $callback; }
function register_post_type(string $type, array $args): void { $GLOBALS['postType'] = [$type, $args]; }
function register_rest_route(string $namespace, string $route, array $args): void { $GLOBALS['restRoute'] = [$namespace, $route, $args]; }
function get_post_meta(int $id, string $key, bool $single): mixed { return $GLOBALS['meta'][$id][$key] ?? null; }
function update_post_meta(int $id, string $key, mixed $value): void { $GLOBALS['meta'][$id][$key] = $value; }
function wp_unslash(mixed $value): mixed { return $value; }
function wp_slash(mixed $value): mixed { return $value; }
function wp_is_post_autosave(int $id): bool { return $GLOBALS['isAutosave']; }
function wp_is_post_revision(int $id): bool { return false; }
function current_user_can(string $capability, int $id): bool { return $capability === 'edit_post' && $GLOBALS['canEdit']; }
function wp_verify_nonce(string $nonce, string $action): bool { return $nonce === $action; }
function sanitize_text_field(string $value): string { return trim(strip_tags($value)); }
function remove_accents(string $input): string { return strtr($input, ['Ü' => 'U', 'ü' => 'u', 'Ş' => 'S', 'ş' => 's', 'Ç' => 'C', 'ç' => 'c']); }
function add_query_arg(array $args, string $url): string { return $url . '?' . http_build_query(array_map('rawurldecode', $args)); }
function wp_safe_remote_get(string $url, array $options): mixed
{
    $GLOBALS['requests'][] = [$url, $options];
    return $GLOBALS['mapboxResponse'];
}
function is_wp_error(mixed $response): bool { return $response === null; }
function wp_remote_retrieve_response_code(array $response): int { return $response['code']; }
function wp_remote_retrieve_body(array $response): string { return $response['body']; }
function get_posts(array $args): array { $GLOBALS['query'] = $args; return $GLOBALS['posts']; }
function current_datetime(): DateTimeImmutable { return $GLOBALS['now']; }
function get_post_datetime(object $post, string $field = 'date', string $source = 'local'): DateTimeImmutable|false
{
    return $source === 'gmt' && isset($post->publicationUtc) ? new DateTimeImmutable($post->publicationUtc) : false;
}
function apply_filters(string $hook, mixed $value): mixed
{
    if ($hook === 'hu_duty_pharmacy_imported_records') $value = $GLOBALS['imported'];
    foreach ($GLOBALS['testFilters'][$hook] ?? [] as $callback) $value = $callback($value);
    return $value;
}
function rest_ensure_response(array $value): WP_REST_Response { return new WP_REST_Response($value); }

$module = __DIR__ . '/nobetci-eczaneler.php';
require_once is_file($module) ? $module : __DIR__ . '/../nobetci-eczaneler.php';

$assertions = 0;
function check(bool $condition, string $message): void
{
    $GLOBALS['assertions']++;
    if (!$condition) {
        throw new RuntimeException('FAIL: ' . $message);
    }
}

function save_pharmacy(int $id, array $fields, ?string $nonce = null): array
{
    $_POST = ['hu_duty_pharmacy' => $fields, 'hu_duty_pharmacy_nonce' => $nonce ?? 'hu_duty_pharmacy_details_' . $id];
    $GLOBALS['actions']['save_post_hu_duty_pharmacy']($id);
    return hu_duty_pharmacy_details($id);
}

$actions['init']();
[$type, $typeArgs] = $postType;
check($type === 'hu_duty_pharmacy' && $typeArgs['show_ui'] && $typeArgs['show_in_menu'], 'pharmacies have a top-level admin menu');
foreach (['public', 'publicly_queryable', 'has_archive', 'rewrite', 'query_var', 'show_in_rest'] as $key) {
    check($typeArgs[$key] === false, 'post type hides ' . $key);
}
$actions['rest_api_init']();
check($restRoute[0] === 'hizliulasim/v1' && $restRoute[1] === '/duty-pharmacies' && $restRoute[2]['methods'] === 'GET', 'one public collection is registered');

$base = ['province' => 'İstanbul', 'district' => 'Üsküdar', 'address' => 'Baş Sokak No: 42', 'opensAt' => '18:00', 'closesAt' => '09:00'];
$entry = $base + ['confirmPoint' => '1', 'latitude' => '41.02', 'longitude' => '29.02'];
check(save_pharmacy(10, $entry, 'bad-nonce') === [], 'invalid nonce prevents metadata write');
$canEdit = false;
check(save_pharmacy(10, $entry) === [], 'user must have permission to edit this record');
$canEdit = true;
$isAutosave = true;
check(save_pharmacy(10, $entry) === [], 'autosave does not change pharmacy details');
$isAutosave = false;
$details = save_pharmacy(10, $entry);
check($details['opensAt'] === '18:00' && $details['closesAt'] === '09:00', 'next-day closing time is preserved');
check($details['latitude'] === 41.02 && $details['longitude'] === 29.02, 'manual verified point is saved');
check($requests === [], 'ordinary save never sends the address to the geocoder');

$onlyPhoneChanged = save_pharmacy(10, $base + ['phone' => '0212 111 22 33', 'latitude' => '41.20', 'longitude' => '29.20']);
check($onlyPhoneChanged['latitude'] === 41.02 && $onlyPhoneChanged['longitude'] === 29.02, 'same address keeps verified point without confirmation');
$moved = save_pharmacy(10, array_replace($base, ['address' => 'Baş Sokak No: 43']) + ['latitude' => '41.02', 'longitude' => '29.02']);
check($moved['latitude'] === null && $moved['longitude'] === null, 'changed address cannot retain old unconfirmed point');
$invalid = save_pharmacy(11, array_replace($base, ['opensAt' => '25:15']) + ['confirmPoint' => '1', 'latitude' => '90', 'longitude' => '29']);
check($invalid['opensAt'] === null && $invalid['closesAt'] === '09:00' && $invalid['latitude'] === null && $invalid['longitude'] === null, 'invalid time and coordinates are dropped individually and as a pair');
save_pharmacy(12, array_replace($base, ['district' => '']));
save_pharmacy(13, $base);
save_pharmacy(14, $base);

putenv('HIZLIULASIM_PHARMACY_MAPBOX_TOKEN=');
check(save_pharmacy(10, $base + ['findPoint' => '1'])['latitude'] === null && $requests === [], 'lookup needs a dedicated token');
putenv('HIZLIULASIM_PHARMACY_MAPBOX_TOKEN=testing-token');
check(save_pharmacy(10, $base)['latitude'] === null && $requests === [], 'a configured token does not enable implicit lookup');
$feature = [
    'geometry' => ['type' => 'Point', 'coordinates' => [29.03, 41.03]],
    'properties' => [
        'feature_type' => 'address',
        'coordinates' => ['accuracy' => 'rooftop'],
        'match_code' => ['confidence' => 'exact', 'address_number' => 'matched', 'street' => 'matched', 'region' => 'matched'],
        'context' => ['country' => ['country_code' => 'tr'], 'region' => ['name' => 'İstanbul'], 'place' => ['name' => 'Üsküdar İlçesi']],
    ],
];
$mapboxResponse = ['code' => 200, 'body' => json_encode(['type' => 'FeatureCollection', 'features' => [$feature]])];
$geocoded = save_pharmacy(10, $base + ['findPoint' => '1']);
check(count($requests) === 1 && $geocoded['latitude'] === 41.03 && $geocoded['longitude'] === 29.03, 'explicit lookup with token saves a single matching address point');
parse_str(parse_url($requests[0][0], PHP_URL_QUERY), $params);
check($params['permanent'] === 'true' && $params['country'] === 'TR' && $params['autocomplete'] === 'false', 'geocoding opts into permanent storage and a single-country address lookup');

$wrongDistrict = $feature;
$wrongDistrict['properties']['context']['place']['name'] = 'Başka ilçe';
$mapboxResponse['body'] = json_encode(['type' => 'FeatureCollection', 'features' => [$wrongDistrict]]);
check(save_pharmacy(10, $base + ['findPoint' => '1'])['latitude'] === 41.03, 'failed retry preserves the existing verified point for the same address');
check(save_pharmacy(10, array_replace($base, ['address' => 'Baş Sokak No: 44']) + ['findPoint' => '1'])['latitude'] === null, 'incorrect district result cannot pin the new address');
$ambiguous = $feature;
$ambiguous['geometry']['coordinates'] = [29.05, 41.05];
$mapboxResponse['body'] = json_encode(['type' => 'FeatureCollection', 'features' => [$feature, $ambiguous]]);
check(save_pharmacy(10, $base + ['findPoint' => '1'])['latitude'] === null, 'two distinct plausible address points are not saved');
$interpolated = $feature;
$interpolated['properties']['coordinates']['accuracy'] = 'interpolated';
$mapboxResponse['body'] = json_encode(['type' => 'FeatureCollection', 'features' => [$interpolated]]);
check(save_pharmacy(10, $base + ['findPoint' => '1'])['latitude'] === null, 'estimated locations do not create pins');
save_pharmacy(10, $entry + ['phone' => '0212 111 22 33']);

$posts = [
    (object) ['ID' => 10, 'post_title' => 'Şifa Eczanesi', 'post_status' => 'publish', 'post_type' => $type, 'publicationUtc' => '2026-12-05 16:00:00Z'],
    (object) ['ID' => 11, 'post_title' => 'Örnek Eczanesi', 'post_status' => 'publish', 'post_type' => $type, 'publicationUtc' => '2026-12-05 22:00:00Z'],
    (object) ['ID' => 12, 'post_title' => 'Eksik Eczane', 'post_status' => 'publish', 'post_type' => $type, 'publicationUtc' => '2026-12-05 16:00:00Z'],
    (object) ['ID' => 13, 'post_title' => 'Taslak Eczane', 'post_status' => 'draft', 'post_type' => $type, 'publicationUtc' => '2026-12-05 16:00:00Z'],
    (object) ['ID' => 14, 'post_title' => 'İlgisiz Yazı', 'post_status' => 'publish', 'post_type' => 'post', 'publicationUtc' => '2026-12-05 16:00:00Z'],
];
$imported = [
    $base + ['id' => 'ieo-100', 'name' => 'Sifa Eczanesi'],
    array_replace($base, ['address' => 'Baş Sokak No: 49']) + ['id' => 'ieo-101', 'name' => 'Baş Eczanesi', 'href' => 'https://example.test'],
    ['id' => 'ieo-102', 'name' => 'Eksik Resmi Kayıt'],
];
$manualPin = $meta[10]['_hu_duty_pharmacy_details'];
$meta[10]['_hu_duty_pharmacy_details'] = array_replace($manualPin, ['latitude' => null, 'longitude' => null]);
$imported[0] = array_replace($imported[0], ['latitude' => 41.03, 'longitude' => 28.97]);
$requestCount = count($requests);
$response = hu_get_duty_pharmacies();
$meta[10]['_hu_duty_pharmacy_details'] = $manualPin;
check($response->data['pharmacies'][0]['latitude'] === 41.03 && $response->data['pharmacies'][0]['longitude'] === 28.97, 'a matching official address supplies a missing manual pin');
check(count($requests) === $requestCount, 'reading public data does not make a geocoding request');
check($query['post_type'] === $type && $query['post_status'] === 'publish', 'query requests exclusively published pharmacy records');
$pharmacies = $response->data['pharmacies'];
check($response->headers['Cache-Control'] === 'no-store', 'expired duty entries cannot linger in REST caches');
check(array_column($pharmacies, 'id') === ['10', '11', 'ieo-101'], 'only published complete pharmacies and unique official records are returned');
check($pharmacies[0]['opensAt'] === '18:00' && $pharmacies[0]['closesAt'] === '09:00' && $pharmacies[0]['phone'] === '0212 111 22 33', 'public payload preserves phone and overnight hours');
check($pharmacies[1]['latitude'] === null && $pharmacies[1]['longitude'] === null && $pharmacies[1]['phone'] === null, 'complete pharmacy without coordinates or phone remains in the list');
check(!array_key_exists('href', $pharmacies[2]) && !array_key_exists('link', $pharmacies[0]), 'public payload contains no detail URLs');
check(!array_key_exists('dutyDate', $pharmacies[0]), 'internal duty dates do not change the public contract');

$now = new DateTimeImmutable('2026-12-06 06:00:00Z');
check(array_column(hu_get_duty_pharmacies()->data['pharmacies'], 'id') === ['ieo-100', 'ieo-101'], 'both manual pharmacies drop out precisely at closing time');
$timezone = new DateTimeZone('Europe/Istanbul');
$selectedDay = ['dutyDate' => '2026-12-07'];
check(save_pharmacy(10, $base + $selectedDay)['dutyDate'] === '2026-12-07', 'explicit local duty date is saved');
check(save_pharmacy(10, $base + ['dutyDate' => '2026-02-30'])['dutyDate'] === null, 'nonexistent dates are not accepted');
check(!hu_duty_pharmacy_active($posts[0], $selectedDay, new DateTimeImmutable('2026-12-06 23:59:59', $timezone)), 'future selected duty date is hidden');
check(hu_duty_pharmacy_active($posts[0], $selectedDay, new DateTimeImmutable('2026-12-07 00:00:00', $timezone)), 'without hours, explicit duty date starts at local midnight');
check(!hu_duty_pharmacy_active($posts[0], $selectedDay + ['opensAt' => '09:00'], new DateTimeImmutable('2026-12-07 08:59:59', $timezone)), 'opening time bounds the start when closing time is unknown');
check(!hu_duty_pharmacy_active($posts[0], $selectedDay + ['opensAt' => '09:00'], new DateTimeImmutable('2026-12-08 00:00:00', $timezone)), 'missing closing time expires at end of selected day');
check(hu_duty_pharmacy_active($posts[0], $selectedDay + ['opensAt' => '09:00', 'closesAt' => '09:00'], new DateTimeImmutable('2026-12-08 08:59:59', $timezone)), 'same opening and closing time allows a 24-hour duty');

$import_module = __DIR__ . '/nobetci-eczane-aktarimi.php';
define('MINUTE_IN_SECONDS', 60);
$options = [];
function get_option(string $name, mixed $default = false): mixed { return $GLOBALS['options'][$name] ?? $default; }
function add_option(string $name, mixed $value, string $unused, bool $autoload): bool
{
    if (array_key_exists($name, $GLOBALS['options'])) return false;
    $GLOBALS['options'][$name] = $value;
    return true;
}
function update_option(string $name, mixed $value, bool $autoload): void { $GLOBALS['options'][$name] = $value; }
function delete_option(string $name): void { unset($GLOBALS['options'][$name]); }
function wp_cache_delete(string $key, string $group): void {}
$wpdb = new class {
    public string $options = 'wp_options';
    public function prepare(string $statement, string $name, string $value): array { return [$name, $value]; }
    public function query(array $statement): void {
        [$key, $value] = $statement;
        if (get_option($key) === $value) delete_option($key);
    }
};
require_once is_file($import_module) ? $import_module : __DIR__ . '/../nobetci-eczane-aktarimi.php';

$sourcePharmacy = ['ADI' => 'Örnek Eczane', 'ADRES' => 'Örnek Sokak 1', 'ILCEADI' => 'ÜSKÜDAR', 'TELEFON' => '0216 555 00 00', 'LAT' => '41.018', 'LON' => '29.034'];
$invalidPoint = ['ADI' => 'Konumu Doğrulanmamış Eczane', 'LAT' => '36.2', 'LON' => '38.3'] + $sourcePharmacy;
$feed = ['ArrayOfAramaList' => ['AramaList' => [$sourcePharmacy, $sourcePharmacy, $invalidPoint, ['ADI' => 'Eksik']]]];
$records = hu_duty_pharmacy_ibb_records($feed);
check(count($records) === 2 && $records[0]['province'] === 'İstanbul', 'municipality roster decodes, deduplicates and rejects incomplete records');
check($records[0]['latitude'] === 41.018 && $records[0]['longitude'] === 29.034 && $records[0]['phone'] === '0216 555 00 00', 'valid coordinates and supplied phone are preserved');
check($records[0]['opensAt'] === null && $records[0]['closesAt'] === null, 'missing upstream hours are never inferred');
check($records[1]['latitude'] === null && $records[1]['longitude'] === null, 'implausible Istanbul coordinates never create a pin');

$mapboxResponse = ['code' => 200, 'body' => json_encode($feed)];
hu_sync_duty_pharmacies();
$snapshot = hu_current_duty_pharmacy_snapshot(time());
check($snapshot['records'] === $records && end($requests)[0] === HU_DUTY_PHARMACY_FEED, 'a scheduled refresh fetches the official source and publishes a snapshot');
check(hu_current_duty_pharmacy_snapshot($snapshot['fetchedAt'] + 30 * 60) === [], 'old automatic records expire');
check(hu_get_duty_pharmacies()->data['automaticStatus'] === 'available', 'REST marks a valid automatic snapshot as available');
update_option(HU_DUTY_PHARMACY_SNAPSHOT, ['fetchedAt' => time() - 1800, 'records' => $records], false);
check(hu_get_duty_pharmacies()->data['automaticStatus'] === 'unavailable', 'REST distinguishes an expired automatic snapshot from an empty list');
update_option(HU_DUTY_PHARMACY_SNAPSHOT, $snapshot, false);
$mapboxResponse = ['code' => 200, 'body' => '<!DOCTYPE html>'];
hu_sync_duty_pharmacies();
check(hu_current_duty_pharmacy_snapshot(time()) === $snapshot && get_option(HU_DUTY_PHARMACY_SYNC_ERROR) !== false, 'invalid refresh leaves the still-current snapshot intact and records failure');
check(get_option('hu_duty_pharmacy_sync_lock') === false, 'a failed refresh releases the lock');

echo "PASS ({$assertions} pharmacy checks)\n";
