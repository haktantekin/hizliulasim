<?php
/**
 * Plugin Name: Hızlı Ulaşım – İstanbul trafik yoğunluğu
 * Version: 1.0.0
 * Description: İBB trafik endeksini ve saatlik ölçümleri kısa süreli önbellekle sunar.
 */
defined('ABSPATH') || exit;

// No request parameter is forwarded. The two public resources are fixed.
function hu_traffic_read($history) {
    $url = 'https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndex' . ($history ? 'History/24/H' : '');
    $res = wp_remote_get($url, array(
        'timeout' => 3, 'redirection' => 0, 'limit_response_size' => 65536,
        'headers' => array('Accept' => 'application/xml, application/json'),
    ));
    if (is_wp_error($res) || wp_remote_retrieve_response_code($res) !== 200) return null;
    $body = wp_remote_retrieve_body($res);
    $data = json_decode($body, true);
    if (!$history) {
        $value = $data['Result'] ?? $data['TrafficIndex'] ?? null;
        if ($value === null && preg_match('~<(?:Result|TrafficIndex)>(\d{1,3})</(?:Result|TrafficIndex)>~', $body, $m)) $value = $m[1];
        return is_numeric($value) && $value >= 0 && $value <= 100 ? (int) $value : null;
    }
    if (!is_array($data)) {
        preg_match_all('~<ResponseTrafficIndexHistory>\s*<TrafficIndex>(\d{1,3})</TrafficIndex>\s*<TrafficIndexDate>([^<]{10,40})</TrafficIndexDate>\s*</ResponseTrafficIndexHistory>~', $body, $matches, PREG_SET_ORDER);
        $data = array();
        foreach ($matches as $m) $data[] = array('TrafficIndex' => $m[1], 'TrafficIndexDate' => $m[2]);
    }
    $rows = array();
    foreach (array_slice($data, 0, 24) as $item) {
        $value = $item['TrafficIndex'] ?? null;
        $date = $item['TrafficIndexDate'] ?? null;
        if (is_numeric($value) && $value >= 0 && $value <= 100 && is_string($date)
            && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?$/D', $date)) {
            $rows[] = array('TrafficIndex' => (int) $value, 'TrafficIndexDate' => $date);
        }
    }
    return $rows ?: null;
}

function hu_traffic_snapshot() {
    $now = time();
    $key = 'hu_traffic_index_v1';
    $data = get_transient($key);
    if (!is_array($data)) $data = array('current' => null, 'at' => 0, 'history' => array(), 'hourlyAt' => 0);
    // A short lock also throttles retries after an İBB outage.
    if ($now - $data['at'] >= 180 && !get_transient('hu_traffic_cooldown')) {
        set_transient('hu_traffic_cooldown', 1, 45);
        $value = hu_traffic_read(false);
        if ($value !== null) {
            $data['current'] = $value;
            $data['at'] = $now;
        }
        if ($now - $data['hourlyAt'] >= 600) {
            $rows = hu_traffic_read(true);
            if ($rows) {
                $data['history'] = $rows;
                $data['hourlyAt'] = $now;
            }
        }
        set_transient($key, $data, 5400);
    }
    if ($now - $data['at'] > 600) $data['current'] = null;
    if ($now - $data['hourlyAt'] > 5400) $data['history'] = array();
    if ($data['current'] === null && !$data['history']) return new WP_Error('traffic_unavailable', 'Trafik verisi alınamadı.', array('status' => 503));
    $response = new WP_REST_Response($data, 200);
    $response->header('Cache-Control', 'public, max-age=60');
    return $response;
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/traffic-index', array(
        'methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => 'hu_traffic_snapshot',
    ));
});
