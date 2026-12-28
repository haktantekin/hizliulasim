<?php
define('ABSPATH', __DIR__);
function add_action() {}
function is_wp_error($r) { return false; }
function wp_remote_get($url, $args) {
    global $responses, $count;
    $count++;
    if (!str_starts_with($url, 'https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndex') || $args['redirection'] !== 0) throw new Exception('Endpoint');
    return array_shift($responses);
}
function wp_remote_retrieve_response_code($r) { return $r === null ? 503 : 200; }
function wp_remote_retrieve_body($r) { return $r; }
function get_transient($key) { global $cache; return $cache[$key] ?? false; }
function set_transient($key, $data, $ttl) { global $cache; $cache[$key] = $data; }
class WP_REST_Response {
    function __construct(public $data, public $status) {}
    function header($name, $value) {}
}
class WP_Error {}
require __DIR__ . '/../mu-plugins/hizliulasim-traffic-index.php';
$count = 0;
$responses = array('<ResponseTrafficIndex><Result>58</Result></ResponseTrafficIndex>',
    '<ResponseTrafficIndexHistory><TrafficIndex>54</TrafficIndex><TrafficIndexDate>2026-12-28T14:00:00</TrafficIndexDate></ResponseTrafficIndexHistory>');
$r = hu_traffic_snapshot();
if ($r->data['current'] !== 58 || $r->data['history'][0]['TrafficIndex'] !== 54) throw new Exception('XML');
hu_traffic_snapshot();
if ($count !== 2) throw new Exception('cache miss');
$cache['hu_traffic_index_v1']['at'] -= 601;
if (hu_traffic_snapshot()->data['current'] !== null) throw new Exception('stale');
$cache = array();
$responses = array('{"Result":120}', '[]');
if (!(hu_traffic_snapshot() instanceof WP_Error)) throw new Exception('invalid');
$cache = array();
$responses = array('{"TrafficIndex":40}', null);
if (hu_traffic_snapshot()->data['current'] !== 40) throw new Exception('partial');
echo "Traffic snapshot tests passed\n";
