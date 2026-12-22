<?php
/**
 * Plugin Name: Hızlı Ulaşım Harita Kotası
 * Description: Sunucular arasında aylık harita ve rota kullanımını sınırlar. Konum kaydetmez.
 * Version: 1.0.0
 */
defined('ABSPATH') || exit;

function hu_maps_authorize($request) {
    $secret = defined('HIZLIULASIM_MAP_QUOTA_SECRET') ? HIZLIULASIM_MAP_QUOTA_SECRET :
        (defined('HIZLIULASIM_GOOGLE_AUTH_BRIDGE_SECRET') ? HIZLIULASIM_GOOGLE_AUTH_BRIDGE_SECRET : '');
    $secret = trim((string) $secret);
    $raw = $request->get_body();
    if (strlen($secret) < 32 || strlen($raw) > 256) return false;
    $key = hash_hmac('sha256', 'hizliulasim/map-quota/v1', $secret, true);
    if (!hash_equals(hash_hmac('sha256', $raw, $key), (string) $request->get_header('x-hu-maps'))) return false;
    $data = json_decode($raw, true);
    return isset($data['time'], $data['kind'], $data['limit']) && is_int($data['time'])
        && abs(time() - $data['time']) <= 45 && in_array($data['kind'], array('maps', 'routes'), true)
        && is_int($data['limit']) && $data['limit'] > 0 && $data['limit'] <= 9000;
}

function hu_maps_reserve($request) {
    global $wpdb;
    $data = json_decode($request->get_body(), true);
    $month = (new DateTimeImmutable('now', new DateTimeZone('America/Los_Angeles')))->format('Ym');
    $name = 'hu_maps_quota_' . $data['kind'] . '_' . $month;
    // A unique option name and a conditional increment serialize concurrent workers.
    $insert = $wpdb->query($wpdb->prepare(
        "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, '0', 'no')", $name
    ));
    $allowed = $insert !== false && 1 === $wpdb->query($wpdb->prepare(
        "UPDATE {$wpdb->options} SET option_value = CAST(option_value AS UNSIGNED) + 1
         WHERE option_name = %s AND CAST(option_value AS UNSIGNED) < %d", $name, $data['limit']
    ));
    $response = new WP_REST_Response(array('allowed' => $allowed));
    $response->header('Cache-Control', 'private, no-store');
    return $response;
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/maps/reserve', array(
        'methods' => 'POST', 'permission_callback' => 'hu_maps_authorize', 'callback' => 'hu_maps_reserve',
    ));
});
