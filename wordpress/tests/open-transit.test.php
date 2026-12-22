<?php

declare(strict_types=1);

use HizliUlasim\OpenTransit as Transit;

define('ABSPATH', __DIR__ . '/');
$hooks = $events = $options = $fixtures = [];

function add_action($name, $handler): void { global $hooks; $hooks[$name] = $handler; }
function register_deactivation_hook($file, $handler): void { global $hooks; $hooks['stop'] = $handler; }
function wp_next_scheduled($key) { global $events; return $events[$key] ?? false; }
function wp_schedule_event($at, $schedule, $key): void { global $events; $events[$key] = $schedule; }
function wp_schedule_single_event($at, $key): void { global $events; $events[$key] = 'once'; }
function wp_clear_scheduled_hook($key): void { global $events; unset($events[$key]); }
function get_option($key, $default = false) { global $options; return $options[$key] ?? $default; }
function add_option($key, $value): bool { global $options; if (isset($options[$key])) return false; return update_option($key, $value); }
function update_option($key, $value): bool { global $options; $options[$key] = $value; return true; }
function delete_option($key): void { global $options; unset($options[$key]); }
function current_action(): string { return 'test'; }
function is_wp_error($res): bool { return $res === false; }
function wp_remote_retrieve_response_code($res): int { return 200; }
function wp_remote_retrieve_body($res): string { return json_encode($res, JSON_THROW_ON_ERROR); }
function wp_safe_remote_get($url, $args) { return false; }
function wp_safe_remote_post($url, $args) {
    global $fixtures;
    return $fixtures[json_decode($args['body'], true)['EquipmentGroupName']] ?? false;
}
class WP_REST_Response {
    public function __construct(public array $data, public int $status, public array $headers) {}
}
require __DIR__ . '/../mu-plugins/hizliulasim-open-transit.php';

function check($condition): void {
    if (!$condition) throw new RuntimeException('Open transit check failed at ' . debug_backtrace()[0]['line']);
}
function rejects(callable $callback): void {
    try { $callback(); } catch (Throwable) { return; }
    throw new RuntimeException('Invalid snapshot accepted');
}

$hooks['init']();
$hooks['init']();
check(array_values($events) === ['twicedaily', 'twicedaily']);
foreach (Transit\CATALOGS as $city => $_) {
    $key = Transit\KEY . $city;
    $options[$key] = ['old' => 1];
    $hooks[$key]();
    check($options[$key] === ['old' => 1] && $events[$key . '_retry'] === 'once');
    check(!empty($options[$key . '_error']));
}
$hooks['stop']();
check(!$events);

$line = ['Group' => 'Asansör', 'LineId' => 1, 'StationId' => 2, 'LineName' => 'M2',
    'StationName' => 'Taksim', 'Type' => 'Arıza', 'code' => 'not-public'];
$fixtures['Asansör'] = ['Success' => true, 'Data' => [['Equipments' => [$line]]]];
$report = Transit\equipment();
check($report->status === 200 && count($report->data['items']) === 1);
check($report->data['unavailable'] === ['Yürüyen Merdiven'] && !isset($report->data['items'][0]['code']));
rejects(fn() => Transit\equipmentItems(['Success' => true], 'Asansör'));
rejects(fn() => Transit\equipmentItems($fixtures['Asansör'], 'Yürüyen Merdiven'));
check(Transit\equipmentItems(['Success' => true, 'Data' => [['Equipments' => []]]], 'Asansör') === []);
$options[Transit\KEY . 'equipment']['Asansör']['time'] = time() - 361;
check(Transit\equipment()->status === 503);

$station = ['IstasyonId' => 1, 'IstasyonAdi' => 'Aliağa', 'IstasyonSirasi' => 2, 'Enlem' => '38.79', 'Boylam' => '26.97'];
$second = array_merge($station, ['IstasyonId' => 2, 'IstasyonSirasi' => 1]);
check(Transit\stops([$second, $station], 'izban', 2)[0]['IstasyonId'] === 1);
rejects(fn() => Transit\stops([$station, $station], 'izban', 2));
rejects(fn() => Transit\frequencies([['Sira' => 1, 'TarifeId' => 1, 'Aralik' => -1]], 1));
rejects(fn() => Transit\coordinate([41, 29]));
check(Transit\coordinate([29.12345678, 41.15]) === [29.123457, 41.15]);
rejects(fn() => Transit\validateChange('istanbul', ['lines' => [1]], ['lines' => [1, 2, 3]]));
echo "Open transit scheduling, retries, partial equipment, validation and rollback passed.\n";
