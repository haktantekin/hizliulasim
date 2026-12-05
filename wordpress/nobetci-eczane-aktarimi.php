<?php

if (!defined('ABSPATH')) {
    exit;
}

const HU_DUTY_PHARMACY_FEED = 'https://cbsproxy.ibb.gov.tr/?eczanews&ilceID=all';
const HU_DUTY_PHARMACY_SYNC_HOOK = 'hu_duty_pharmacy_sync';
const HU_DUTY_PHARMACY_SNAPSHOT = 'hu_duty_pharmacy_snapshot';
const HU_DUTY_PHARMACY_SYNC_ERROR = 'hu_duty_pharmacy_sync_failed';

function hu_duty_pharmacy_ibb_records($payload) {
    $rows = $payload['ArrayOfAramaList']['AramaList'] ?? null;
    if (!is_array($rows) || !array_is_list($rows) || !$rows) {
        return [];
    }

    $records = [];
    foreach ($rows as $row) {
        if (!is_array($row)) {
            continue;
        }

        $district = hu_duty_pharmacy_text($row['ILCEADI'] ?? null);
        $name = hu_duty_pharmacy_text($row['ADI'] ?? null);
        $address = hu_duty_pharmacy_text($row['ADRES'] ?? null);
        if ($district === '' || $name === '' || $address === '') {
            continue;
        }

        $record = hu_duty_pharmacy_public_record([
            'id' => 'ibb-' . substr(hash('sha256', hu_duty_pharmacy_location_name($district . '|' . $name . '|' . $address)), 0, 24),
            'name' => $name,
            'province' => 'İstanbul',
            'district' => $district,
            'address' => $address,
            'phone' => $row['TELEFON'] ?? null,
            'latitude' => $row['LAT'] ?? null,
            'longitude' => $row['LON'] ?? null,
        ]);
        // Coordinates in this feed should be within Istanbul. Keep usable address records without a pin.
        if ($record['latitude'] !== null && ($record['latitude'] < 40.75 || $record['latitude'] > 41.65
            || $record['longitude'] < 27.95 || $record['longitude'] > 30.1)) {
            $record['latitude'] = $record['longitude'] = null;
        }
        $records[$record['id']] = $record;
    }
    return array_values($records);
}

function hu_sync_duty_pharmacies() {
    global $wpdb;
    $now = time();
    $lock_key = 'hu_duty_pharmacy_sync_lock';
    $previous_lock = get_option($lock_key, false);
    if ($previous_lock !== false && (int) $previous_lock < $now - MINUTE_IN_SECONDS) {
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value = %s", $lock_key, $previous_lock));
        wp_cache_delete($lock_key, 'options');
    }
    if (!add_option($lock_key, (string) $now, '', false)) {
        return;
    }

    try {
        $response = wp_safe_remote_get(HU_DUTY_PHARMACY_FEED, [
            'timeout' => 8,
            'redirection' => 0,
            'limit_response_size' => 512 * 1024,
            'headers' => ['Accept' => 'application/json', 'Cache-Control' => 'no-cache'],
        ]);
        $records = is_wp_error($response) || (int) wp_remote_retrieve_response_code($response) !== 200
            ? []
            : hu_duty_pharmacy_ibb_records(json_decode(wp_remote_retrieve_body($response), true));
        if (!$records) {
            update_option(HU_DUTY_PHARMACY_SYNC_ERROR, $now, false);
            return;
        }
        update_option(HU_DUTY_PHARMACY_SNAPSHOT, ['fetchedAt' => $now, 'records' => $records], false);
        delete_option(HU_DUTY_PHARMACY_SYNC_ERROR);
    } finally {
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value = %s", $lock_key, (string) $now));
        wp_cache_delete($lock_key, 'options');
    }
}
add_action(HU_DUTY_PHARMACY_SYNC_HOOK, 'hu_sync_duty_pharmacies');

function hu_current_duty_pharmacy_snapshot($now) {
    $snapshot = get_option(HU_DUTY_PHARMACY_SNAPSHOT, []);
    $fetched_at = (int) ($snapshot['fetchedAt'] ?? 0);
    if ($fetched_at > $now || $now - $fetched_at >= 30 * MINUTE_IN_SECONDS || !is_array($snapshot['records'] ?? null)) {
        return [];
    }
    return $snapshot;
}

add_filter('hu_duty_pharmacy_imported_records', function ($records) {
    $snapshot = hu_current_duty_pharmacy_snapshot(time());
    return array_merge($records, $snapshot['records'] ?? []);
});

add_filter('hu_duty_pharmacy_automatic_status', function () {
    return hu_current_duty_pharmacy_snapshot(time()) ? 'available' : 'unavailable';
});

add_filter('cron_schedules', function ($schedules) {
    $schedules[HU_DUTY_PHARMACY_SYNC_HOOK] = ['interval' => 15 * MINUTE_IN_SECONDS, 'display' => '15 dakikada bir'];
    return $schedules;
});

add_action('init', function () {
    if (!wp_next_scheduled(HU_DUTY_PHARMACY_SYNC_HOOK)) {
        wp_schedule_event(time(), HU_DUTY_PHARMACY_SYNC_HOOK, HU_DUTY_PHARMACY_SYNC_HOOK);
    }
});

add_action('switch_theme', function () {
    wp_clear_scheduled_hook(HU_DUTY_PHARMACY_SYNC_HOOK);
});

add_action('admin_menu', function () {
    add_submenu_page('edit.php?post_type=hu_duty_pharmacy', 'Otomatik Aktarım', 'Otomatik Aktarım', 'manage_options',
        'hu-duty-pharmacy-sync', 'hu_duty_pharmacy_sync_page');
});

function hu_duty_pharmacy_sync_page() {
    $snapshot = hu_current_duty_pharmacy_snapshot(time());
    $failure = get_option(HU_DUTY_PHARMACY_SYNC_ERROR, false);
    ?>
    <div class="wrap">
        <h1>Otomatik Aktarım</h1>
        <p>İstanbul Eczacı Odası verisi, İBB Şehir Haritası üzerinden 15 dakikada bir alınır. Elle yayımlanan kayıtlar korunur.</p>
        <?php if ($snapshot) : ?>
            <p><?php echo esc_html(sprintf('Son başarılı aktarım %s · %d kayıt',
                wp_date('d.m.Y H:i', $snapshot['fetchedAt'], new DateTimeZone('Europe/Istanbul')), count($snapshot['records']))); ?></p>
        <?php else : ?>
            <p>Şu anda geçerli bir otomatik kayıt listesi yok.</p>
        <?php endif; ?>
        <?php if ($failure) : ?>
            <p>Son aktarımda kaynak yanıtı alınamadı. Bir sonraki zamanlanmış aktarımda tekrar denenecek.</p>
        <?php endif; ?>
        <form action="<?php echo esc_url(admin_url('admin-post.php')); ?>" method="post">
            <?php wp_nonce_field(HU_DUTY_PHARMACY_SYNC_HOOK); ?>
            <input type="hidden" name="action" value="<?php echo esc_attr(HU_DUTY_PHARMACY_SYNC_HOOK); ?>">
            <?php submit_button('Şimdi Güncelle'); ?>
        </form>
    </div>
    <?php
}

add_action('admin_post_' . HU_DUTY_PHARMACY_SYNC_HOOK, function () {
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_DUTY_PHARMACY_SYNC_HOOK);
    hu_sync_duty_pharmacies();
    wp_safe_redirect(admin_url('edit.php?post_type=hu_duty_pharmacy&page=hu-duty-pharmacy-sync'));
    exit;
});
