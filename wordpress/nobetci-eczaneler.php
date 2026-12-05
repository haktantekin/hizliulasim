<?php

if (!defined('ABSPATH')) {
    exit;
}

function hu_register_duty_pharmacy_post_type() {
    register_post_type('hu_duty_pharmacy', [
        'labels' => [
            'name' => 'Nöbetçi Eczaneler',
            'singular_name' => 'Nöbetçi Eczane',
            'add_new' => 'Eczane Ekle',
            'add_new_item' => 'Nöbetçi Eczane Ekle',
            'edit_item' => 'Nöbetçi Eczaneyi Düzenle',
            'all_items' => 'Tüm Nöbetçi Eczaneler',
            'not_found' => 'Nöbetçi eczane kaydı bulunamadı.',
        ],
        'public' => false,
        'publicly_queryable' => false,
        'exclude_from_search' => true,
        'show_ui' => true,
        'show_in_menu' => true,
        'show_in_nav_menus' => false,
        'show_in_admin_bar' => false,
        'show_in_rest' => false,
        'has_archive' => false,
        'rewrite' => false,
        'query_var' => false,
        'menu_icon' => 'dashicons-plus-alt',
        'map_meta_cap' => true,
        'supports' => ['title'],
    ]);
}
add_action('init', 'hu_register_duty_pharmacy_post_type');

add_filter('enter_title_here', function ($placeholder, $post) {
    return $post->post_type === 'hu_duty_pharmacy' ? 'Eczane adı' : $placeholder;
}, 10, 2);

function hu_duty_pharmacy_details($post_id) {
    $details = get_post_meta($post_id, '_hu_duty_pharmacy_details', true);
    return is_array($details) ? $details : [];
}

function hu_duty_pharmacy_text($value) {
    return is_string($value) ? sanitize_text_field($value) : '';
}

function hu_duty_pharmacy_time($value) {
    return is_string($value) && preg_match('/\A(?:[01][0-9]|2[0-3]):[0-5][0-9]\z/', $value) ? $value : null;
}

function hu_duty_pharmacy_date($value) {
    if (!is_string($value) || !preg_match('/\A([0-9]{4})-([0-9]{2})-([0-9]{2})\z/', $value, $parts)) {
        return null;
    }
    return checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]) ? $value : null;
}

function hu_duty_pharmacy_active($post, array $details, DateTimeImmutable $now) {
    $date = hu_duty_pharmacy_date($details['dutyDate'] ?? null);
    if ($date === null) {
        $published = get_post_datetime($post, 'date', 'gmt') ?: get_post_datetime($post);
        if ($published === false) {
            return false;
        }
        $date = $published->setTimezone($now->getTimezone())->format('Y-m-d');
    }

    $opens_at = hu_duty_pharmacy_time($details['opensAt'] ?? null);
    $closes_at = hu_duty_pharmacy_time($details['closesAt'] ?? null);
    $day = new DateTimeImmutable($date, $now->getTimezone());
    $start = $opens_at === null ? $day : new DateTimeImmutable($date . ' ' . $opens_at, $now->getTimezone());
    $end = $closes_at === null ? $day->modify('+1 day') : new DateTimeImmutable($date . ' ' . $closes_at, $now->getTimezone());
    if ($opens_at !== null && $closes_at !== null && $end <= $start) {
        $end = $end->modify('+1 day');
    }

    return $now >= $start && $now < $end;
}

function hu_duty_pharmacy_point($latitude, $longitude) {
    if (!is_numeric($latitude) || !is_numeric($longitude)) {
        return null;
    }

    $latitude = (float) $latitude;
    $longitude = (float) $longitude;
    if (!is_finite($latitude) || !is_finite($longitude) || $latitude < 35.5 || $latitude > 42.5 || $longitude < 25.5 || $longitude > 45) {
        return null;
    }

    return ['latitude' => $latitude, 'longitude' => $longitude];
}

function hu_duty_pharmacy_mapbox_token() {
    $token = defined('HIZLIULASIM_PHARMACY_MAPBOX_TOKEN')
        ? HIZLIULASIM_PHARMACY_MAPBOX_TOKEN
        : getenv('HIZLIULASIM_PHARMACY_MAPBOX_TOKEN');
    return is_string($token) ? trim($token) : '';
}

function hu_duty_pharmacy_location_name($name) {
    $name = strtolower(remove_accents(str_replace(['İ', 'ı'], ['I', 'i'], $name)));
    return preg_replace('/\s+(?:il|ili|ilcesi)$/', '', trim($name));
}

function hu_duty_pharmacy_find_mapbox_point(array $details, $token) {
    $query = implode(', ', [$details['address'], $details['district'], $details['province']]);
    $url = add_query_arg([
        'q' => rawurlencode($query),
        'country' => 'TR',
        'language' => 'tr',
        'types' => 'address',
        'autocomplete' => 'false',
        'limit' => 5,
        'permanent' => 'true',
        'access_token' => rawurlencode($token),
    ], 'https://api.mapbox.com/search/geocode/v6/forward');

    $response = wp_safe_remote_get($url, ['timeout' => 5, 'redirection' => 0, 'limit_response_size' => 100000]);
    if (is_wp_error($response) || (int) wp_remote_retrieve_response_code($response) !== 200) {
        return null;
    }

    $payload = json_decode(wp_remote_retrieve_body($response), true);
    if (($payload['type'] ?? null) !== 'FeatureCollection' || !is_array($payload['features'] ?? null)) {
        return null;
    }

    $point = null;
    $province = hu_duty_pharmacy_location_name($details['province']);
    $district = hu_duty_pharmacy_location_name($details['district']);
    foreach ($payload['features'] as $feature) {
        $properties = $feature['properties'] ?? [];
        $context = $properties['context'] ?? [];
        $match = $properties['match_code'] ?? [];
        if (($properties['feature_type'] ?? null) !== 'address'
            || ($feature['geometry']['type'] ?? null) !== 'Point'
            || !in_array($properties['coordinates']['accuracy'] ?? null, ['rooftop', 'parcel', 'point'], true)
            || !in_array($match['confidence'] ?? null, ['exact', 'high'], true)
            || ($match['address_number'] ?? null) !== 'matched'
            || ($match['street'] ?? null) !== 'matched'
            || ($match['region'] ?? null) !== 'matched'
            || strtoupper(hu_duty_pharmacy_text($context['country']['country_code'] ?? null)) !== 'TR'
            || hu_duty_pharmacy_location_name(hu_duty_pharmacy_text($context['region']['name'] ?? null)) !== $province
        ) {
            continue;
        }

        $district_names = array_map('hu_duty_pharmacy_location_name', [
            hu_duty_pharmacy_text($context['district']['name'] ?? null),
            hu_duty_pharmacy_text($context['place']['name'] ?? null),
            hu_duty_pharmacy_text($context['locality']['name'] ?? null),
        ]);
        if (!in_array($district, $district_names, true)) {
            continue;
        }

        $coordinates = $feature['geometry']['coordinates'] ?? [];
        $candidate = hu_duty_pharmacy_point($coordinates[1] ?? null, $coordinates[0] ?? null);
        if ($candidate !== null) {
            if ($point !== null && $point !== $candidate) {
                return null;
            }
            $point = $candidate;
        }
    }

    return $point;
}

function hu_duty_pharmacy_metabox($post) {
    $details = hu_duty_pharmacy_details($post->ID);
    wp_nonce_field('hu_duty_pharmacy_details_' . $post->ID, 'hu_duty_pharmacy_nonce');

    $fields = [
        'province' => ['İl', 'text'],
        'district' => ['İlçe', 'text'],
        'address' => ['Açık adres', 'text'],
        'phone' => ['Telefon (varsa)', 'tel'],
        'dutyDate' => ['Nöbet tarihi (isteğe bağlı)', 'date'],
        'opensAt' => ['Açılış saati', 'time'],
        'closesAt' => ['Kapanış saati', 'time'],
        'latitude' => ['Enlem', 'number'],
        'longitude' => ['Boylam', 'number'],
    ];
    foreach ($fields as $key => [$label, $type]) {
        $id = 'hu-duty-pharmacy-' . $key;
        printf(
            '<p><label for="%1$s"><strong>%2$s</strong></label><br><input class="regular-text" id="%1$s" name="hu_duty_pharmacy[%3$s]" type="%4$s" value="%5$s"%6$s></p>',
            esc_attr($id),
            esc_html($label),
            esc_attr($key),
            esc_attr($type),
            esc_attr($details[$key] ?? ''),
            $type === 'number' ? ' step="any"' : ''
        );
    }
    echo '<p class="description">İl, ilçe ve açık adresi girin. Nöbet tarihi boşsa İstanbul saatine göre yayın tarihi kullanılır. Kapanış saati açılışa eşit veya daha erkense nöbet ertesi gün biter. Kapanış saati boşsa nöbet seçilen günün sonunda biter.</p>';
    echo '<p><label><input type="checkbox" name="hu_duty_pharmacy[confirmPoint]" value="1"> Koordinatları bu adres için doğruladım.</label></p>';
    if (hu_duty_pharmacy_mapbox_token() !== '') {
        echo '<p><label><input type="checkbox" name="hu_duty_pharmacy[findPoint]" value="1"> Kaydederken adresi Mapbox ile bul.</label></p>';
    }

    $point = hu_duty_pharmacy_point($details['latitude'] ?? null, $details['longitude'] ?? null);
    if ($point === null) {
        echo '<p class="description">Harita konumu eklenene kadar eczane yalnızca listede görünür.</p>';
    }
}

add_action('add_meta_boxes_hu_duty_pharmacy', function () {
    add_meta_box('hu-duty-pharmacy-details', 'Eczane Bilgileri', 'hu_duty_pharmacy_metabox', 'hu_duty_pharmacy', 'normal', 'high');
});

function hu_save_duty_pharmacy_details($post_id) {
    $nonce = $_POST['hu_duty_pharmacy_nonce'] ?? null;
    $input = $_POST['hu_duty_pharmacy'] ?? null;
    if (!is_array($input) || !is_string($nonce) || wp_is_post_autosave($post_id) || wp_is_post_revision($post_id)
        || !current_user_can('edit_post', $post_id) || !wp_verify_nonce(wp_unslash($nonce), 'hu_duty_pharmacy_details_' . $post_id)
    ) {
        return;
    }

    $input = wp_unslash($input);
    $previous = hu_duty_pharmacy_details($post_id);
    $details = [];
    foreach (['province', 'district', 'address', 'phone'] as $key) {
        $details[$key] = hu_duty_pharmacy_text($input[$key] ?? null);
    }
    $details['dutyDate'] = hu_duty_pharmacy_date($input['dutyDate'] ?? null);
    $details['opensAt'] = hu_duty_pharmacy_time($input['opensAt'] ?? null);
    $details['closesAt'] = hu_duty_pharmacy_time($input['closesAt'] ?? null);

    $point = null;
    if ($details['province'] !== '' && $details['district'] !== '' && $details['address'] !== '') {
        if ($details['province'] === ($previous['province'] ?? null) && $details['district'] === ($previous['district'] ?? null)
            && $details['address'] === ($previous['address'] ?? null)
        ) {
            $point = hu_duty_pharmacy_point($previous['latitude'] ?? null, $previous['longitude'] ?? null);
        }
        if (($input['confirmPoint'] ?? null) === '1') {
            $latitude = hu_duty_pharmacy_text($input['latitude'] ?? null);
            $longitude = hu_duty_pharmacy_text($input['longitude'] ?? null);
            $point = ($latitude === '' && $longitude === '') ? null : (hu_duty_pharmacy_point($latitude, $longitude) ?? $point);
        } elseif (($input['findPoint'] ?? null) === '1') {
            $token = hu_duty_pharmacy_mapbox_token();
            if ($token !== '') {
                $point = hu_duty_pharmacy_find_mapbox_point($details, $token) ?? $point;
            }
        }
    }
    $details['latitude'] = $point['latitude'] ?? null;
    $details['longitude'] = $point['longitude'] ?? null;
    update_post_meta($post_id, '_hu_duty_pharmacy_details', wp_slash($details));
}
add_action('save_post_hu_duty_pharmacy', 'hu_save_duty_pharmacy_details');

function hu_duty_pharmacy_public_record(array $details) {
    $record = [];
    foreach (['id', 'name', 'province', 'district', 'address'] as $field) {
        $record[$field] = hu_duty_pharmacy_text($details[$field] ?? null);
        if ($record[$field] === '') {
            return null;
        }
    }

    $point = hu_duty_pharmacy_point($details['latitude'] ?? null, $details['longitude'] ?? null);
    $phone = hu_duty_pharmacy_text($details['phone'] ?? null);
    return $record + [
        'phone' => $phone !== '' ? $phone : null,
        'opensAt' => hu_duty_pharmacy_time($details['opensAt'] ?? null),
        'closesAt' => hu_duty_pharmacy_time($details['closesAt'] ?? null),
        'latitude' => $point['latitude'] ?? null,
        'longitude' => $point['longitude'] ?? null,
    ];
}

function hu_duty_pharmacy_identity(array $record) {
    return implode('|', array_map('hu_duty_pharmacy_location_name', [
        $record['name'], $record['province'], $record['district'], $record['address'],
    ]));
}

function hu_get_duty_pharmacies() {
    $posts = get_posts([
        'post_type' => 'hu_duty_pharmacy',
        'post_status' => 'publish',
        'posts_per_page' => -1,
        'orderby' => ['title' => 'ASC', 'ID' => 'ASC'],
        'update_post_term_cache' => false,
    ]);

    $pharmacies = [];
    $identities = [];
    $ids = [];
    $now = current_datetime()->setTimezone(new DateTimeZone('Europe/Istanbul'));
    foreach ($posts as $post) {
        if ($post->post_type !== 'hu_duty_pharmacy' || $post->post_status !== 'publish') {
            continue;
        }
        $details = hu_duty_pharmacy_details($post->ID);
        if (!hu_duty_pharmacy_active($post, $details, $now)) {
            continue;
        }
        $record = hu_duty_pharmacy_public_record([
            'id' => (string) $post->ID,
            'name' => $post->post_title,
        ] + $details);
        if ($record !== null) {
            $identities[hu_duty_pharmacy_identity($record)] = count($pharmacies);
            $pharmacies[] = $record;
            $ids[$record['id']] = true;
        }
    }

    // Importers provide only their current snapshot. Reading the public collection never synchronizes it.
    foreach ((array) apply_filters('hu_duty_pharmacy_imported_records', []) as $details) {
        $record = is_array($details) ? hu_duty_pharmacy_public_record($details) : null;
        if ($record === null || isset($ids[$record['id']])) {
            continue;
        }
        $identity = hu_duty_pharmacy_identity($record);
        if (isset($identities[$identity])) {
            $existing = $identities[$identity];
            if ($pharmacies[$existing]['latitude'] === null && $record['latitude'] !== null) {
                $pharmacies[$existing]['latitude'] = $record['latitude'];
                $pharmacies[$existing]['longitude'] = $record['longitude'];
            }
            continue;
        }
        $identities[$identity] = count($pharmacies);
        $pharmacies[] = $record;
        $ids[$record['id']] = true;
    }

    $response = rest_ensure_response([
        'pharmacies' => $pharmacies,
        'automaticStatus' => apply_filters('hu_duty_pharmacy_automatic_status', null),
    ]);
    $response->header('Cache-Control', 'no-store');
    return $response;
}

add_action('rest_api_init', function () {
    register_rest_route('hizliulasim/v1', '/duty-pharmacies', [
        'methods' => WP_REST_Server::READABLE,
        'callback' => 'hu_get_duty_pharmacies',
        'permission_callback' => '__return_true',
    ]);
});
