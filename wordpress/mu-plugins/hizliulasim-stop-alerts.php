<?php
/**
 * Plugin Name: Hızlı Ulaşım – Favori durak bildirimleri
 * Version: 1.1.0
 * Description: Cihaza özel yaklaşma kuralları ve dakika bazlı iş kuyruğu.
 */
defined('ABSPATH') || exit;

function hu_sa_allowed($request) {
    $signature = (string) $request->get_header('X-HU-Stop-Signature');
    if (!preg_match('/\A[a-f0-9]{64}\z/', $signature)) return false;
    $secret = trim((string) (defined('HU_STOP_ALERT_SECRET') ? HU_STOP_ALERT_SECRET : getenv('HU_STOP_ALERT_SECRET')));
    if ($secret === '') {
        $key = trim((string) (defined('HIZLIULASIM_REVALIDATE_SECRET')
            ? HIZLIULASIM_REVALIDATE_SECRET : get_option('hizliulasim_revalidate_secret', '')));
        if ($key === '') return false;
        $secret = hash_hmac('sha256', 'hizliulasim/transit/stop-alerts/v1', $key);
    }
    if (strlen($secret) < 32 || !hash_equals(hash_hmac('sha256', $request->get_body(), $secret), $signature)) return false;
    $body = $request->get_json_params();
    return is_int($body['issuedAt'] ?? null) && abs(microtime(true) * 1000 - $body['issuedAt']) < 60000;
}

function hu_sa_table() {
    global $wpdb;
    $table = $wpdb->prefix . 'hu_stop_alerts';
    if (get_option('hu_sa_version') !== '2') {
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        dbDelta("CREATE TABLE $table (
            id bigint unsigned NOT NULL AUTO_INCREMENT,
            uid bigint unsigned NOT NULL,
            device char(64) NOT NULL,
            favorite varchar(120) NOT NULL,
            stop_code varchar(12) NOT NULL,
            line varchar(32) NOT NULL,
            stop_name varchar(200) NOT NULL,
            subscription text NOT NULL,
            settings text NOT NULL,
            tracks mediumtext NOT NULL,
            day_mask tinyint unsigned NOT NULL DEFAULT 31,
            starts smallint NOT NULL DEFAULT -1,
            ends smallint NOT NULL DEFAULT -1,
            expires bigint unsigned NOT NULL DEFAULT 0,
            due bigint unsigned NOT NULL DEFAULT 0,
            lease char(36) NOT NULL DEFAULT '',
            PRIMARY KEY  (id),
            UNIQUE KEY favorite_line (device,favorite,line),
            KEY owner (uid,favorite),
            KEY expiry (expires),
            KEY queue (due)
        ) " . $wpdb->get_charset_collate() . ';');
        if ($wpdb->last_error) return false;
        // v1 only allowed one rule per stop and line. Keep existing rules and their weekday default.
        if (!$wpdb->get_var("SHOW INDEX FROM $table WHERE Key_name='favorite_line'")) return false;
        if ($wpdb->get_var("SHOW INDEX FROM $table WHERE Key_name='one_line'") &&
            $wpdb->query("ALTER TABLE $table DROP INDEX one_line") === false) return false;
        update_option('hu_sa_version', '2', false);
    }
    return $table;
}

function hu_sa_reply($data) {
    $response = new WP_REST_Response($data);
    $response->header('Cache-Control', 'private, no-store');
    return $response;
}

function hu_sa_error($status = 400) {
    return new WP_Error('stop_alerts', 'Durak bildirimi işlenemedi.', array('status' => $status));
}

function hu_sa_minute($value) {
    if (!is_string($value) || !preg_match('/\A([01]\d|2[0-3]):([0-5]\d)\z/', $value, $match)) return -1;
    return (int) $match[1] * 60 + (int) $match[2];
}

function hu_sa_day_mask($days) {
    if (!is_array($days) || !$days || count($days) > 7) return 0;
    $mask = 0;
    foreach ($days as $day) {
        if (!is_int($day) || $day < 1 || $day > 7 || ($mask & (1 << ($day - 1)))) return 0;
        $mask |= 1 << ($day - 1);
    }
    return $mask;
}

// A lease protects overlapping cron runs. Replacing a rule creates a new id,
// so a late result can never overwrite a user's edit.
function hu_sa_claim($table, $now) {
    global $wpdb;
    $local = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone('Europe/Istanbul'));
    $day = 1 << ((int) $local->format('N') - 1);
    $minute = (int) $local->format('G') * 60 + (int) $local->format('i');
    $lease = wp_generate_uuid4();
    $count = $wpdb->query($wpdb->prepare(
        "UPDATE $table SET lease=%s, due=%d WHERE due<=%d AND (expires=0 OR expires>%d)
         AND (starts=-1 OR ((day_mask & %d)<>0 AND starts<=%d AND ends>%d)) ORDER BY due,id LIMIT 150",
        $lease, max($now + 52, $now - $now % 60 + 60), $now, $now, $day, $minute, $minute
    ));
    if ($count === false) return hu_sa_error(503);
    $jobs = array();
    if ($count) {
        $rows = $wpdb->get_results($wpdb->prepare("SELECT * FROM $table WHERE lease=%s", $lease));
        foreach ($rows as $row) {
            if (!get_user_meta($row->uid, $row->favorite, true)) {
                $wpdb->delete($table, array('id' => $row->id, 'lease' => $lease));
                continue;
            }
            $jobs[] = array('id' => (int) $row->id, 'name' => $row->stop_name,
                'subscription' => json_decode($row->subscription), 'rule' => json_decode($row->settings),
                'tracks' => json_decode($row->tracks));
        }
    }
    return hu_sa_reply(compact('lease', 'jobs'));
}

function hu_sa_finish($table, $body) {
    global $wpdb;
    $lease = $body['lease'] ?? '';
    if (!wp_is_uuid($lease) || !is_array($body['results'] ?? null)) return hu_sa_error();
    foreach ($body['results'] as $result) {
        $where = array('id' => (int) $result['id'], 'lease' => $lease);
        if (!empty($result['expired'])) {
            $device = $wpdb->get_var($wpdb->prepare("SELECT device FROM $table WHERE id=%d AND lease=%s", $where['id'], $lease));
            if ($device && $wpdb->delete($table, array('device' => $device)) === false) return hu_sa_error(503);
        } elseif (!empty($result['remove'])) {
            if ($wpdb->delete($table, $where) === false) return hu_sa_error(503);
        } elseif (is_array($result['tracks'] ?? null)) {
            if ($wpdb->update($table, array('tracks' => wp_json_encode($result['tracks']), 'lease' => ''), $where) === false) return hu_sa_error(503);
        }
    }
    return hu_sa_reply(array('ok' => true));
}

function hu_sa_request($request) {
    global $wpdb;
    $body = $request->get_json_params();
    $action = $body['action'] ?? '';
    $table = hu_sa_table();
    if (!$table) return hu_sa_error(503);
    $now = time();
    if ($action === 'finish') return hu_sa_finish($table, $body);
    $wpdb->query($wpdb->prepare("DELETE FROM $table WHERE expires>0 AND expires<=%d", $now));
    if ($action === 'claim') return hu_sa_claim($table, $now);

    if (!function_exists('hizliulasim_get_user_from_token') || !function_exists('hizliulasim_saved_transit_stop_key')) return hu_sa_error(503);
    $user = hizliulasim_get_user_from_token($request);
    if (is_wp_error($user)) return hu_sa_error(401);
    $uid = (int) $user->ID;
    if ($uid !== ($body['userId'] ?? null)) return hu_sa_error(403);
    $device = $body['device'] ?? '';
    if (!preg_match('/\A[a-f0-9]{64}\z/', $device)) return hu_sa_error();
    if ($action === 'disconnect') {
        if ($wpdb->delete($table, array('uid' => $uid, 'device' => $device)) === false) return hu_sa_error(503);
        return hu_sa_reply(array('ok' => true));
    }
    $code = $body['stopCode'] ?? '';
    $line = $body['lineCode'] ?? '';
    if (!preg_match('/\A\d{1,12}\z/', $code)) return hu_sa_error();
    if ($action !== 'list' && !preg_match('/\A[0-9A-ZÇĞİÖŞÜ-]{1,32}\z/u', $line)) return hu_sa_error();
    $direction = $body['direction'] ?? '';
    if (!is_string($direction) || ($direction !== '' && (!preg_match('/\A[^\p{Cc}]{1,140}\z/u', $direction) || trim($direction) !== $direction))) return hu_sa_error();
    $favorite = $direction === '' ? 'code:' . $code : 'bus:' . $code . ':' . $line . ':' . $direction;
    $key = hizliulasim_saved_transit_stop_key($favorite);
    $where = array('uid' => $uid, 'device' => $device, 'stop_code' => $code, 'line' => $line, 'favorite' => $key);

    if ($action === 'remove') {
        if ($wpdb->delete($table, $where) === false) return hu_sa_error(503);
    } elseif ($action === 'save') {
        $stop = get_user_meta($uid, $key, true);
        if (!is_array($stop) || ($stop['stopCode'] ?? '') !== $code) return hu_sa_error(409);
        $rule = $body['rule'] ?? array();
        $subscription = $body['subscription'] ?? array();
        if (($rule['direction'] ?? '') !== $direction || ($rule['stopCode'] ?? '') !== $code || ($rule['lineCode'] ?? '') !== $line ||
            !in_array($rule['minutes'] ?? 0, array(5, 10, 15), true) || !array_key_exists('weekdays', $rule) ||
            empty($subscription['endpoint']) || hash('sha256', $subscription['endpoint']) !== $device ||
            empty($body['name'])) return hu_sa_error();
        $start = $end = -1;
        $mask = 31;
        if ($rule['weekdays'] !== null) {
            if (!is_array($rule['weekdays'])) return hu_sa_error();
            if (array_key_exists('days', $rule['weekdays'])) {
                $mask = hu_sa_day_mask($rule['weekdays']['days']);
                if (!$mask) return hu_sa_error();
            }
            $start = hu_sa_minute($rule['weekdays']['start'] ?? '');
            $end = hu_sa_minute($rule['weekdays']['end'] ?? '');
            if ($start < 0 || $start >= $end) return hu_sa_error();
        }
        $count = $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $table WHERE uid=%d AND NOT (device=%s AND favorite=%s AND line=%s)", $uid, $device, $key, $line));
        if ($count >= 30) return hu_sa_error(429);
        // Shared browsers must not receive the previous account's notifications.
        $wpdb->query($wpdb->prepare("DELETE FROM $table WHERE device=%s AND uid<>%d", $device, $uid));
        $saved = $wpdb->replace($table, $where + array(
            'day_mask' => $mask, 'stop_name' => sanitize_text_field($body['name']),
            'subscription' => wp_json_encode($subscription), 'settings' => wp_json_encode($rule),
            'tracks' => '[]', 'starts' => $start, 'ends' => $end, 'expires' => $start === -1 ? $now + DAY_IN_SECONDS : 0,
        ));
        if (!$saved) return hu_sa_error(503);
    } elseif ($action !== 'list') return hu_sa_error();

    $settings = $wpdb->get_col($wpdb->prepare(
        "SELECT settings FROM $table WHERE uid=%d AND device=%s AND stop_code=%s ORDER BY line", $uid, $device, $code));
    if ($wpdb->last_error) return hu_sa_error(503);
    return hu_sa_reply(array('rules' => array_map('json_decode', $settings)));
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/stop-alerts', array(
        'methods' => 'POST', 'callback' => 'hu_sa_request', 'permission_callback' => 'hu_sa_allowed',
    ));
});
add_action('deleted_user_meta', static function ($ids, $uid, $key) {
    global $wpdb;
    if (strpos($key, '_hizliulasim_saved_transit_stop_') === 0 && get_option('hu_sa_version')) {
        $wpdb->delete($wpdb->prefix . 'hu_stop_alerts', array('uid' => $uid, 'favorite' => $key));
    }
}, 10, 3);
add_action('deleted_user', static function ($uid) {
    global $wpdb;
    if (get_option('hu_sa_version')) $wpdb->delete($wpdb->prefix . 'hu_stop_alerts', array('uid' => $uid));
});
