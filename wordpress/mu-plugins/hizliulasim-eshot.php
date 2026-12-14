<?php
/**
 * Plugin Name: Hızlı Ulaşım – İzmir ESHOT
 * Description: İzmir otobüs hatlarını ESHOT açık verisinden alır ve web için doğrulanmış paketler yayımlar.
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

if (!function_exists('HizliUlasim\\DatedBusGtfs\\buildSnapshot')) {
    require_once __DIR__ . '/hizliulasim-eshot/import.php';
}

const HU_ESHOT_FEED = 'https://www.eshot.gov.tr/gtfs/bus-eshot-gtfs.zip';
const HU_ESHOT_LINES = 'https://acikveriwapi.izmir.bel.tr/AcikVeriEshot/Hatlar/HatlariGetir';
const HU_ESHOT_SLUG = 'hizliulasim-eshot';
const HU_ESHOT_AUTO = 'hu_eshot_daily_sync';
const HU_ESHOT_MANUAL = 'hu_eshot_manual_sync';
const HU_ESHOT_STATUS = 'hu_eshot_sync_status';

function hu_eshot_line_code(string $code): bool
{
    return preg_match('/\A[0-9]{1,4}\z/', $code) === 1;
}

function hu_eshot_make_directory(string $path): void
{
    HizliUlasim\DatedBusGtfs\makeDirectory($path, 'ESHOT');
}

function hu_eshot_write_json(string $path, array $value): string
{
    return HizliUlasim\DatedBusGtfs\writeJson($path, $value, 'ESHOT');
}

function hu_eshot_build_snapshot(string $zipPath, string $targetDirectory, array $lineRecords = [], ?DateTimeImmutable $now = null): array
{
    $metadata = [];
    foreach ($lineRecords as $record) {
        if (is_array($record) && is_string($record['HatNo'] ?? null) && hu_eshot_line_code($record['HatNo'])) {
            $metadata[$record['HatNo']] = [
                'name' => $record['HatAdi'] ?? '',
                'origin' => $record['HatBaslangic'] ?? '',
                'destination' => $record['HatBitis'] ?? '',
            ];
        }
    }
    $bundle = HizliUlasim\DatedBusGtfs\buildSnapshot($zipPath, $targetDirectory, 'ESHOT', 'hu_eshot_line_code', $metadata, $now);
    unset($bundle['linesWithDirections']);
    return $bundle;
}

function hu_eshot_upload_directory(): string
{
    $uploads = wp_upload_dir(null, false);
    if (!empty($uploads['error']) || empty($uploads['basedir'])) {
        throw new RuntimeException('WordPress yükleme dizini bulunamadı.');
    }
    return rtrim($uploads['basedir'], '/\\') . '/' . HU_ESHOT_SLUG;
}

function hu_eshot_download_feed(): string
{
    $file = tempnam(get_temp_dir(), '.eshot-gtfs-');
    if ($file === false) {
        throw new RuntimeException('Geçici ESHOT indirme dosyası oluşturulamadı.');
    }
    try {
        $response = wp_safe_remote_get(HU_ESHOT_FEED, [
            'timeout' => 40,
            'redirection' => 2,
            'stream' => true,
            'filename' => $file,
            'limit_response_size' => 64 * 1024 * 1024,
        ]);
        if (is_wp_error($response)) {
            throw new RuntimeException('ESHOT GTFS indirilemedi. ' . $response->get_error_message());
        }
        if (wp_remote_retrieve_response_code($response) !== 200) {
            throw new RuntimeException('ESHOT GTFS yanıtı geçersiz (HTTP ' . wp_remote_retrieve_response_code($response) . ').');
        }
        return $file;
    } catch (Throwable $error) {
        unlink($file);
        throw $error;
    }
}

function hu_eshot_fetch_line_records(): array
{
    $response = wp_safe_remote_get(HU_ESHOT_LINES, [
        'timeout' => 15,
        'redirection' => 2,
        'limit_response_size' => 2 * 1024 * 1024,
        'headers' => ['Accept' => 'application/json'],
    ]);
    if (is_wp_error($response)) {
        throw new RuntimeException('ESHOT hat API’si yanıt vermedi. ' . $response->get_error_message());
    }
    if (wp_remote_retrieve_response_code($response) !== 200) {
        throw new RuntimeException('ESHOT hat API’si yanıtı geçersiz (HTTP ' . wp_remote_retrieve_response_code($response) . ').');
    }
    $data = json_decode(wp_remote_retrieve_body($response), true, 16, JSON_THROW_ON_ERROR);
    $records = $data['Data'] ?? null;
    if (!is_array($records) || !$records || !array_is_list($records)
        || (array_key_exists('DataKayitSayisi', $data) && (int) $data['DataKayitSayisi'] !== count($records))) {
        throw new RuntimeException('ESHOT hat API’si eksik veya boş liste gönderdi.');
    }
    foreach ($records as $row) {
        if (!is_array($row) || !is_string($row['HatNo'] ?? null) || trim($row['HatNo']) === ''
            || !is_string($row['HatAdi'] ?? null) || trim($row['HatAdi']) === '') {
            throw new RuntimeException('ESHOT hat API’si geçersiz hat bilgisi gönderdi.');
        }
    }
    return $records;
}

function hu_eshot_read_pointer(string $root, string $name): array
{
    $path = $root . '/' . $name . '.json';
    if (!is_file($path) || is_link($path)) {
        return [];
    }
    $pointer = json_decode(file_get_contents($path) ?: '', true);
    if (!is_array($pointer) || !is_string($pointer['version'] ?? null) || !preg_match('/\Aeshot-[0-9a-f]{32}\z/', $pointer['version'])
        || !is_string($pointer['manifestSha256'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/', $pointer['manifestSha256'])) {
        return [];
    }
    $manifest = $root . '/versions/' . $pointer['version'] . '/manifest.json';
    return is_file($manifest) && !is_link($manifest) && hash_file('sha256', $manifest) === $pointer['manifestSha256'] ? $pointer : [];
}

/** Delete only files belonging to a generated ESHOT bundle. */
function hu_eshot_remove_bundle(string $path): void
{
    if (is_link($path) || !is_dir($path) || !preg_match('/\Aeshot-[0-9a-f]{32}\z/', basename($path)) || is_link($path . '/lines')) {
        return;
    }
    foreach (glob($path . '/lines/*.json') ?: [] as $line) {
        if (is_file($line) && !is_link($line) && hu_eshot_line_code(pathinfo($line, PATHINFO_FILENAME))) {
            unlink($line);
        }
    }
    foreach (['manifest.json', 'directory.json'] as $name) {
        if (is_file($path . '/' . $name) && !is_link($path . '/' . $name)) {
            unlink($path . '/' . $name);
        }
    }
    if (is_dir($path . '/lines')) {
        @rmdir($path . '/lines');
    }
    @rmdir($path);
}

function hu_eshot_prune_bundles(string $root): void
{
    $keep = [
        hu_eshot_read_pointer($root, 'current')['version'] ?? '',
        hu_eshot_read_pointer($root, 'previous')['version'] ?? '',
    ];
    foreach (glob($root . '/versions/eshot-*', GLOB_ONLYDIR) ?: [] as $path) {
        if (!in_array(basename($path), $keep, true) && filemtime($path) < time() - 48 * HOUR_IN_SECONDS) {
            hu_eshot_remove_bundle($path);
        }
    }
}

function hu_eshot_sync(): void
{
    $lock = null;
    $ownsLock = false;
    $file = null;
    $unpublishedPath = null;
    try {
        if (!class_exists(ZipArchive::class)) {
            throw new RuntimeException('ESHOT aktarması için PHP ZipArchive uzantısı gerekiyor.');
        }
        $root = hu_eshot_upload_directory();
        hu_eshot_make_directory($root);
        if (is_link($root . '/.sync.lock')) {
            throw new RuntimeException('ESHOT aktarma kilidi geçersiz.');
        }
        $lock = fopen($root . '/.sync.lock', 'c');
        if ($lock === false) {
            throw new RuntimeException('ESHOT aktarma kilidi açılamadı.');
        }
        if (!flock($lock, LOCK_EX | LOCK_NB)) {
            return;
        }
        $ownsLock = true;
        wp_raise_memory_limit('cron');
        if (function_exists('set_time_limit')) {
            @set_time_limit(120);
        }
        update_option(HU_ESHOT_STATUS, ['state' => 'running', 'time' => time()], false);
        hu_eshot_make_directory($root . '/versions');
        $version = 'eshot-' . bin2hex(random_bytes(16));
        $unpublishedPath = $root . '/versions/' . $version;
        $records = [];
        $usedGtfsLineNames = false;
        try {
            $records = hu_eshot_fetch_line_records();
        } catch (Throwable) {
            $usedGtfsLineNames = true;
        }
        $file = hu_eshot_download_feed();
        $bundle = hu_eshot_build_snapshot($file, $unpublishedPath, $records);
        $updatedAt = gmdate('c');
        $manifest = [
            'schemaVersion' => 1,
            'version' => $version,
            'updatedAt' => $updatedAt,
            'serviceStart' => $bundle['serviceStart'],
            'serviceEnd' => $bundle['serviceEnd'],
            'directorySha256' => $bundle['directorySha256'],
            'lineSha256' => (object) $bundle['lineSha256'],
        ];
        $pointer = [
            'version' => $version,
            'manifestSha256' => hu_eshot_write_json($unpublishedPath . '/manifest.json', $manifest),
        ];
        $current = hu_eshot_read_pointer($root, 'current');
        hu_eshot_write_json($root . '/current.json', $pointer);
        $unpublishedPath = null;
        $status = [
            'state' => 'complete', 'time' => time(), 'lines' => count($bundle['lineSha256']),
            'serviceStart' => $bundle['serviceStart'], 'serviceEnd' => $bundle['serviceEnd'],
            'usedGtfsLineNames' => $usedGtfsLineNames,
        ];
        try {
            if ($current) {
                hu_eshot_write_json($root . '/previous.json', $current);
            }
            hu_eshot_prune_bundles($root);
        } catch (Throwable $error) {
            $status['warning'] = $error->getMessage();
        }
        update_option(HU_ESHOT_STATUS, $status, false);
    } catch (Throwable $error) {
        update_option(HU_ESHOT_STATUS, ['state' => 'failed', 'time' => time(), 'error' => $error->getMessage()], false);
    } finally {
        if ($unpublishedPath !== null) {
            hu_eshot_remove_bundle($unpublishedPath);
        }
        if ($file !== null && is_file($file)) {
            unlink($file);
        }
        if (is_resource($lock)) {
            if ($ownsLock) {
                flock($lock, LOCK_UN);
            }
            fclose($lock);
        }
    }
}

function hu_eshot_schedule(): void
{
    if (!wp_next_scheduled(HU_ESHOT_AUTO)) {
        wp_schedule_event(intdiv(time(), 60) * 60 + 5 * MINUTE_IN_SECONDS, 'twicedaily', HU_ESHOT_AUTO);
    }
}

function hu_eshot_register_admin(): void
{
    add_menu_page('İzmir Otobüs Hatları', 'İzmir Otobüs Hatları', 'manage_options', HU_ESHOT_SLUG, 'hu_eshot_admin_page', 'dashicons-location-alt');
}

function hu_eshot_handle_admin(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_ESHOT_MANUAL);
    if (!wp_next_scheduled(HU_ESHOT_MANUAL) && wp_schedule_single_event(time(), HU_ESHOT_MANUAL)) {
        // The request finishing now gives WordPress a chance to trigger a loopback worker.
        spawn_cron();
    }
    wp_safe_redirect(admin_url('admin.php?page=' . HU_ESHOT_SLUG));
    exit;
}

function hu_eshot_admin_page(): void
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $status = get_option(HU_ESHOT_STATUS, []);
    $state = is_array($status) ? ($status['state'] ?? '') : '';
    $pending = wp_next_scheduled(HU_ESHOT_MANUAL);
    echo '<div class="wrap"><h1>İzmir Otobüs Hatları</h1>';
    echo '<p>ESHOT hatları, sıralı duraklar, güzergâh ve planlanan kalkış saatleri günde iki kez aktarılır.</p>';
    if ($pending || $state === 'running') {
        echo '<p>Veri aktarımı sırada veya devam ediyor.</p>';
    } elseif ($state === 'complete') {
        echo '<p>' . esc_html(sprintf('%d hat kaydedildi. Tarife aralığı %s – %s.', $status['lines'], $status['serviceStart'], $status['serviceEnd'])) . '</p>';
        if (!empty($status['usedGtfsLineNames'])) {
            echo '<p>Hat listesi API’sine ulaşılamadı. Hat adları ve uç duraklar GTFS paketinden alındı.</p>';
        }
        if (!empty($status['warning'])) {
            echo '<div class="notice notice-warning"><p>' . esc_html($status['warning']) . '</p></div>';
        }
    } elseif ($state === 'failed') {
        echo '<div class="notice notice-error"><p>' . esc_html($status['error']) . '</p></div>';
    }
    if (!empty($status['time'])) {
        echo '<p>Son aktarım denemesi ' . esc_html(wp_date('d.m.Y H:i', $status['time'], new DateTimeZone('Europe/Istanbul'))) . '</p>';
    }
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
    echo '<input type="hidden" name="action" value="' . esc_attr(HU_ESHOT_MANUAL) . '">';
    wp_nonce_field(HU_ESHOT_MANUAL);
    submit_button('ESHOT verisini güncelle');
    echo '</form></div>';
}

if (function_exists('add_action')) {
    add_action('init', 'hu_eshot_schedule');
    add_action(HU_ESHOT_AUTO, 'hu_eshot_sync');
    add_action(HU_ESHOT_MANUAL, 'hu_eshot_sync');
    add_action('admin_menu', 'hu_eshot_register_admin', 20);
    add_action('admin_post_' . HU_ESHOT_MANUAL, 'hu_eshot_handle_admin');
}
