<?php
/**
 * Plugin Name: Hızlı Ulaşım Kent Lokantaları
 * Description: İBB Kent Lokantaları listesini düzenli olarak günceller.
 * Version: 1.0.0
 */

if (!defined('ABSPATH')) {
    exit;
}

const HU_CITY_RESTAURANTS_ORIGIN = 'https://tesislerimiz.ibb.istanbul';
const HU_CITY_RESTAURANTS_DIRECTORY = HU_CITY_RESTAURANTS_ORIGIN . '/kentlokantalari';
const HU_CITY_RESTAURANTS_SNAPSHOT = 'hu_city_restaurants_snapshot';
const HU_CITY_RESTAURANTS_FAILURE = 'hu_city_restaurants_last_failure';
const HU_CITY_RESTAURANTS_SYNC = 'hu_city_restaurants_sync';
const HU_CITY_RESTAURANTS_LOCK = 'hu_city_restaurants_sync_lock';

function hu_city_restaurants_document(string $url, float $deadline): DOMXPath|WP_Error {
    $remaining = $deadline - microtime(true);
    if ($remaining < 1) {
        return new WP_Error('city_restaurants_timeout', 'İBB kaynak listesinin tüm sayfaları zamanında alınamadı.');
    }

    $response = wp_safe_remote_get($url, [
        'timeout' => min(5, $remaining),
        'redirection' => 0,
        'limit_response_size' => 768 * 1024,
        'headers' => ['Accept' => 'text/html', 'Cache-Control' => 'no-cache'],
    ]);
    if (is_wp_error($response)) {
        return new WP_Error('city_restaurants_upstream', 'İBB kaynağına ulaşılamadı.');
    }

    $status = (int) wp_remote_retrieve_response_code($response);
    if ($status !== 200) {
        return new WP_Error('city_restaurants_upstream', sprintf('İBB kaynağı HTTP %d yanıtı verdi.', $status));
    }

    $html = wp_remote_retrieve_body($response);
    $document = new DOMDocument();
    if (!preg_match('~</html>\s*\z~i', $html)
        || !$document->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING)) {
        return new WP_Error('city_restaurants_parse', 'İBB kaynak sayfası okunamadı.');
    }

    return new DOMXPath($document);
}

function hu_city_restaurants_source_parts(string $url): array {
    $parts = wp_parse_url($url);
    if (!is_array($parts) || isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])
        || (isset($parts['host']) && $parts['host'] !== 'tesislerimiz.ibb.istanbul')
        || (isset($parts['scheme']) && !in_array($parts['scheme'], ['https', 'http'], true))) {
        return [];
    }

    return $parts;
}

function hu_city_restaurants_page_query(string $url, int $page): bool {
    $parts = hu_city_restaurants_source_parts($url);
    return ($parts['path'] ?? '') === '/kentlokantalari' && ($parts['query'] ?? '') === 'page=' . $page;
}

function hu_city_restaurants_last_page(DOMXPath $xpath, int $page): int {
    $pagination = $xpath->query('//ul[contains(concat(" ", normalize-space(@class), " "), " pagination ")]')->item(0);
    if (!$pagination) {
        return $page === 1 ? 1 : 0;
    }

    $current = 0;
    $numbers = [];
    foreach ($xpath->query('.//a[@href]', $pagination) as $link) {
        $label = trim($link->textContent);
        if (!ctype_digit($label)) {
            continue;
        }
        $number = (int) $label;
        if (preg_match('/(?:^|\s)active(?:\s|$)/', $link->getAttribute('class'))) {
            $current = $number;
        } elseif (!hu_city_restaurants_page_query($link->getAttribute('href'), $number)) {
            return 0;
        }
        $numbers[] = $number;
    }

    sort($numbers, SORT_NUMERIC);
    $last = $numbers ? max($numbers) : 0;
    $next_link = $xpath->query('.//a[@rel="next" and @href]/@href', $pagination)->item(0);
    if ($current !== $page || $last < $page || $last > 10 || $numbers !== range(1, $last)
        || ($page === $last ? $next_link !== null : (!$next_link || !hu_city_restaurants_page_query($next_link->nodeValue, $page + 1)))) {
        return 0;
    }

    return $last;
}

function hu_city_restaurants_text(string $value): string {
    return trim(preg_replace('/\s+/u', ' ', $value) ?? '');
}

function hu_city_restaurants_map_url(string $url): ?string {
    $parts = wp_parse_url($url);
    if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || ($parts['host'] ?? '') !== 'harita.istanbul'
        || isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])
        || !preg_match('~\A/2d/embed/[0-9]+\z~', $parts['path'] ?? '')) {
        return null;
    }

    parse_str($parts['query'] ?? '', $query);
    if (!is_string($query['duk'] ?? null) || !preg_match('/\A([0-9]+\.[0-9]+),([0-9]+\.[0-9]+)\z/', $query['duk'], $point)
        || (float) $point[1] < 40.75 || (float) $point[1] > 41.65 || (float) $point[2] < 27.95 || (float) $point[2] > 30.15) {
        return null;
    }

    return $url;
}

function hu_city_restaurants_detail(DOMXPath $xpath, string $slug, string $source_url): array|WP_Error {
    $details = '//*[contains(concat(" ", normalize-space(@class), " "), " etkinlik-bilgi-item ")]';
    $name = hu_city_restaurants_text($xpath->evaluate('string(//h1)'));
    $address = hu_city_restaurants_text($xpath->evaluate('string(' . $details
        . '[.//strong[normalize-space(.)="Adres"]]//p[contains(concat(" ", normalize-space(@class), " "), " text-muted ")])'));

    // The İBB locations dataset and İBB news give Çapa's street address. Çırpıcı's official facility page gives the park entrance.
    $official_fallbacks = [
        'capa-kent-lokantasi' => ['Şehremini Mahallesi, Turgut Özal Millet Caddesi, No:109/A, Fatih', 'Fatih'],
        'cirpici-kent-lokantasi' => ['Çırpıcı Parkı girişi, Zeytinburnu', 'Zeytinburnu'],
    ];
    if ($address === '' && isset($official_fallbacks[$slug])) {
        [$address, $district] = $official_fallbacks[$slug];
    } else {
        preg_match('~(?:^|[\s,])([\p{L}]+)\s*[/,]\s*(?:İstanbul|Istanbul)\z~iu', $address, $district_match);
        $district = $district_match[1] ?? '';
    }

    if (!preg_match('/Kent\s+Lokantas[ıi](?:\s|$)/iu', $name) || $address === '' || $district === '') {
        return new WP_Error('city_restaurants_missing_detail', $slug . ' · İBB tesis sayfasında ad, ilçe veya adres doğrulanamadı.');
    }

    $phone = hu_city_restaurants_text($xpath->evaluate('string(' . $details . '[.//strong[normalize-space(.)="Telefon"]]//p)'));
    $hours = hu_city_restaurants_text($xpath->evaluate('string(' . $details
        . '[.//strong[normalize-space(.)="Çalışma Saatleri" or normalize-space(.)="Hizmet Saatleri"]]//p)'));
    $map = hu_city_restaurants_text($xpath->evaluate('string(//*[contains(concat(" ", normalize-space(@class), " "), " etkinlik-harita ")]//iframe/@src)'));

    return [
        'id' => $slug,
        'name' => $name,
        'district' => $district,
        'address' => $address,
        'sourceUrl' => $source_url,
        'mapUrl' => hu_city_restaurants_map_url($map),
        'phone' => preg_match('/\A\+?[0-9(). -]{7,30}\z/', $phone) ? $phone : null,
        'hours' => $hours !== '' ? $hours : null,
    ];
}

function hu_city_restaurants_fetch_source(): array|WP_Error {
    if (!class_exists('DOMDocument')) {
        return new WP_Error('city_restaurants_dom', 'İBB listesini okumak için PHP DOM uzantısı gerekli.');
    }

    $slugs = [];
    $deadline = microtime(true) + 38;
    $page_size = 0;
    $page_count = 1;
    for ($page = 1; $page <= $page_count; $page++) {
        $url = HU_CITY_RESTAURANTS_DIRECTORY . ($page === 1 ? '' : '?page=' . $page);
        $xpath = hu_city_restaurants_document($url, $deadline);
        if (is_wp_error($xpath)) {
            return $xpath;
        }

        $last_page = hu_city_restaurants_last_page($xpath, $page);
        if ($last_page === 0 || ($page > 1 && $last_page !== $page_count)) {
            return new WP_Error('city_restaurants_bad_pagination', 'İBB dizinindeki tüm sayfalar doğrulanamadı.');
        }
        $page_count = $last_page;
        $cards = $xpath->query('//*[contains(concat(" ", normalize-space(@class), " "), " tesis-list-item ")]');
        $card_count = $cards->length;
        $page_size = $page_size ?: $card_count;
        if ($card_count === 0 || $card_count > $page_size || ($page !== $page_count && $card_count !== $page_size)) {
            return new WP_Error('city_restaurants_missing_cards', sprintf('İBB dizininin %d. sayfasındaki liste eksik.', $page));
        }

        foreach ($cards as $card) {
            $href = $xpath->evaluate('string(.//*[contains(concat(" ", normalize-space(@class), " "), " tesis-item-content ")]/h3/a/@href)', $card);
            $parts = hu_city_restaurants_source_parts($href);
            if (!preg_match('~\A/tesis/([a-z0-9-]+-kent-lokantasi(?:-[0-9]+)?)/?\z~', $parts['path'] ?? '', $match)
                || isset($slugs[$match[1]])) {
                return new WP_Error('city_restaurants_invalid_link', sprintf('İBB dizininin %d. sayfasında eksik veya yinelenen lokanta bağlantısı var.', $page));
            }
            $slugs[$match[1]] = true;
        }

    }

    $restaurants = [];
    foreach (array_keys($slugs) as $slug) {
        $source_url = HU_CITY_RESTAURANTS_ORIGIN . '/tesis/' . $slug;
        $xpath = hu_city_restaurants_document($source_url, $deadline);
        if (is_wp_error($xpath)) {
            return new WP_Error('city_restaurants_detail_unavailable', $slug . ' · ' . $xpath->get_error_message());
        }
        $restaurant = hu_city_restaurants_detail($xpath, $slug, $source_url);
        if (is_wp_error($restaurant)) {
            return $restaurant;
        }
        $restaurants[] = $restaurant;
    }

    usort($restaurants, static function (array $left, array $right): int {
        return strnatcasecmp(remove_accents($left['name']), remove_accents($right['name'])) ?: strcmp($left['id'], $right['id']);
    });

    return $restaurants;
}

function hu_city_restaurants_snapshot(): array {
    $snapshot = get_option(HU_CITY_RESTAURANTS_SNAPSHOT);
    if (!is_array($snapshot) || !is_string($snapshot['updatedAt'] ?? null)
        || !is_array($snapshot['restaurants'] ?? null) || !$snapshot['restaurants']) {
        return ['updatedAt' => null, 'restaurants' => []];
    }

    return ['updatedAt' => $snapshot['updatedAt'], 'restaurants' => $snapshot['restaurants']];
}

function hu_city_restaurants_sync(): string {
    global $wpdb;

    $now = time();
    $token = $now . ':' . wp_generate_uuid4();
    // The unique option name serializes manual and scheduled updates without relying on cache atomicity.
    $wpdb->query($wpdb->prepare(
        "DELETE FROM {$wpdb->options} WHERE option_name = %s AND CAST(SUBSTRING_INDEX(option_value, ':', 1) AS UNSIGNED) < %d",
        HU_CITY_RESTAURANTS_LOCK,
        $now - 120
    ));
    $locked = $wpdb->query($wpdb->prepare(
        "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')",
        HU_CITY_RESTAURANTS_LOCK,
        $token
    ));
    if ($locked === 0) {
        return 'busy';
    }
    if ($locked !== 1) {
        hu_city_restaurants_save_failure('Güncelleme başlatılamadı.');
        return 'failed';
    }

    try {
        $restaurants = hu_city_restaurants_fetch_source();
        if (is_wp_error($restaurants)) {
            hu_city_restaurants_save_failure($restaurants->get_error_message());
            return 'failed';
        }

        $snapshot = ['updatedAt' => gmdate(DATE_ATOM), 'restaurants' => $restaurants];
        if (!update_option(HU_CITY_RESTAURANTS_SNAPSHOT, $snapshot, false) && $snapshot !== hu_city_restaurants_snapshot()) {
            hu_city_restaurants_save_failure('Yeni liste CMS’e kaydedilemedi.');
            return 'failed';
        }

        delete_option(HU_CITY_RESTAURANTS_FAILURE);
        return 'updated';
    } finally {
        $wpdb->query($wpdb->prepare(
            "DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value = %s",
            HU_CITY_RESTAURANTS_LOCK,
            $token
        ));
    }
}

function hu_city_restaurants_save_failure(string $message): void {
    update_option(HU_CITY_RESTAURANTS_FAILURE, ['time' => time(), 'message' => $message], false);
}

add_action(HU_CITY_RESTAURANTS_SYNC, 'hu_city_restaurants_sync');

add_action('init', static function () {
    if (!wp_next_scheduled(HU_CITY_RESTAURANTS_SYNC)) {
        wp_schedule_event(intdiv(time(), 60) * 60, 'twicedaily', HU_CITY_RESTAURANTS_SYNC);
    }
});

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/city-restaurants', [
        'methods' => WP_REST_Server::READABLE,
        'permission_callback' => '__return_true',
        'callback' => static function () {
            $response = rest_ensure_response([
                'province' => 'istanbul',
                'sourceUrl' => HU_CITY_RESTAURANTS_DIRECTORY,
            ] + hu_city_restaurants_snapshot());
            $response->header('Cache-Control', 'no-store');
            return $response;
        },
    ]);
});

add_action('admin_menu', static function () {
    add_menu_page('Kent Lokantaları', 'Kent Lokantaları', 'manage_options', 'hu-city-restaurants',
        'hu_city_restaurants_admin_page', 'dashicons-food');
});

add_action('admin_post_' . HU_CITY_RESTAURANTS_SYNC, static function () {
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        wp_die('Bu işlem gönderim gerektirir.', '', ['response' => 405]);
    }
    check_admin_referer(HU_CITY_RESTAURANTS_SYNC);
    $result = hu_city_restaurants_sync();
    wp_safe_redirect(admin_url('admin.php?page=hu-city-restaurants&sync=' . $result));
    exit;
});

function hu_city_restaurants_admin_page(): void {
    if (!current_user_can('manage_options')) {
        return;
    }

    $snapshot = hu_city_restaurants_snapshot();
    $restaurants = $snapshot['restaurants'];
    $last_failure = get_option(HU_CITY_RESTAURANTS_FAILURE);
    $timezone = new DateTimeZone('Europe/Istanbul');
    ?>
    <div class="wrap">
        <h1>Kent Lokantaları</h1>
        <p><a href="<?php echo esc_url(HU_CITY_RESTAURANTS_DIRECTORY); ?>">İBB Kent Lokantaları</a> verisi günde iki kez güncellenir.</p>
        <?php if ($snapshot['updatedAt'] !== null) : ?>
            <p><?php echo esc_html(sprintf('Son başarılı güncelleme %s · %d lokanta',
                wp_date('d.m.Y H:i', strtotime($snapshot['updatedAt']), $timezone), count($restaurants))); ?></p>
        <?php else : ?>
            <p>Henüz doğrulanmış liste yok.</p>
        <?php endif; ?>
        <?php if (is_array($last_failure)) : ?>
            <div class="notice notice-warning inline"><p><?php echo esc_html(sprintf('Son deneme %s · %s',
                wp_date('d.m.Y H:i', (int) $last_failure['time'], $timezone), $last_failure['message'])); ?></p>
                <?php if ($restaurants) : ?><p>Son doğrulanmış liste korunuyor.</p><?php endif; ?>
            </div>
        <?php endif; ?>
        <?php if (($_GET['sync'] ?? '') === 'busy') : ?>
            <div class="notice notice-info inline"><p>Bir güncelleme zaten sürüyor.</p></div>
        <?php endif; ?>

        <form action="<?php echo esc_url(admin_url('admin-post.php')); ?>" method="post">
            <?php wp_nonce_field(HU_CITY_RESTAURANTS_SYNC); ?>
            <input type="hidden" name="action" value="<?php echo esc_attr(HU_CITY_RESTAURANTS_SYNC); ?>">
            <?php submit_button('Şimdi Güncelle'); ?>
        </form>

        <?php if ($restaurants) : ?>
            <table class="widefat striped">
                <thead><tr><th scope="col">Lokanta</th><th scope="col">İlçe</th><th scope="col">Adres</th><th scope="col">Kaynak</th></tr></thead>
                <tbody>
                    <?php foreach ($restaurants as $restaurant) : ?>
                        <tr>
                            <th scope="row"><?php echo esc_html($restaurant['name']); ?></th>
                            <td><?php echo esc_html($restaurant['district']); ?></td>
                            <td><?php echo esc_html($restaurant['address']); ?></td>
                            <td><a href="<?php echo esc_url($restaurant['sourceUrl']); ?>">İBB kaydı</a></td>
                        </tr>
                    <?php endforeach; ?>
                </tbody>
            </table>
        <?php endif; ?>
    </div>
    <?php
}
