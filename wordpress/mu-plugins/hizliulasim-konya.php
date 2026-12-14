<?php
/**
 * Plugin Name: Hızlı Ulaşım – Konya Otobüs Hatları
 * Description: Konya Açık Veri GTFS paketinden otobüs hatlarını, tarifeleri, durakları ve güzergâhları günceller.
 * Version: 1.0.0
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

const HU_KONYA_SLUG = 'hizliulasim-konya';
const HU_KONYA_CATALOG = 'https://acikveri.konya.bel.tr/api/3/action/package_show?id=toplu-tasima-gtfs-verileri';
const HU_KONYA_MANUAL = 'hu_konya_manual_sync';
const HU_KONYA_STATUS = 'hu_konya_sync_status';
const HU_KONYA_ZIP_LIMIT = 64 * 1024 * 1024;

function hu_konya_load_parser(): void
{
    if (function_exists('HizliUlasim\\DatedBusGtfs\\buildSnapshot')) {
        return;
    }
    // A standalone Konya ZIP includes the same parser that is shared in the source workspace.
    foreach ([__DIR__ . '/hizliulasim-konya/import.php', __DIR__ . '/hizliulasim-eshot/import.php'] as $path) {
        if (is_file($path)) {
            require_once $path;
            if (function_exists('HizliUlasim\\DatedBusGtfs\\buildSnapshot')) {
                return;
            }
        }
    }
    throw new RuntimeException('Konya GTFS ayrıştırıcısı bulunamadı.');
}

function hu_konya_line_code(string $code): bool
{
    return preg_match('/\A[0-9]{1,4}(?:-[A-Z]{1,3})?\z/', $code) === 1;
}

function hu_konya_get(string $url, array $options, string $failure): array
{
    $response = wp_safe_remote_get($url, $options + ['redirection' => 0, 'timeout' => 40]);
    if (is_wp_error($response)) {
        throw new RuntimeException($failure . ' ' . $response->get_error_message());
    }
    $code = wp_remote_retrieve_response_code($response);
    if ($code !== 200) {
        throw new RuntimeException($failure . ' HTTP ' . $code . '.');
    }
    return $response;
}

function hu_konya_latest_resource(): array
{
    $response = hu_konya_get(HU_KONYA_CATALOG, [
        'timeout' => 15,
        'limit_response_size' => 1024 * 1024,
        'headers' => ['Accept' => 'application/json'],
    ], 'Konya açık veri kataloğu okunamadı.');
    $data = json_decode(wp_remote_retrieve_body($response), true, 32, JSON_THROW_ON_ERROR);
    $resources = $data['result']['resources'] ?? null;
    if (($data['success'] ?? null) !== true || !is_array($resources)) {
        throw new RuntimeException('Konya açık veri kataloğu kaynak listesi döndürmedi.');
    }
    $latest = null;
    foreach ($resources as $record) {
        if (!is_array($record) || strtoupper((string) ($record['format'] ?? '')) !== 'ZIP') {
            continue;
        }
        $url = $record['url'] ?? null;
        if (!is_string($url) || preg_match('~\Ahttps://acikveri\.konya\.bel\.tr/dataset/[a-zA-Z0-9_-]+/resource/[a-zA-Z0-9_-]+/download/[a-zA-Z0-9_.-]+\.zip\z~i', $url) !== 1) {
            throw new RuntimeException('Konya GTFS indirme adresi geçersiz.');
        }
        $rawDate = ($record['last_modified'] ?? null) ?: ($record['created'] ?? null);
        if (!is_string($rawDate) || preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}[T ]/', $rawDate) !== 1) {
            throw new RuntimeException('Konya GTFS kaynağının yayın tarihi geçersiz.');
        }
        $date = new DateTimeImmutable($rawDate, new DateTimeZone('UTC'));
        if (!$latest || $date > $latest['date']) {
            $latest = ['url' => $url, 'date' => $date, 'size' => (int) ($record['size'] ?? 0)];
        }
    }
    if (!$latest || $latest['size'] > HU_KONYA_ZIP_LIMIT) {
        throw new RuntimeException('Konya kataloğunda indirilebilir GTFS ZIP paketi bulunamadı.');
    }
    return $latest;
}

function hu_konya_upload_directory(): string
{
    $uploads = wp_upload_dir(null, false);
    if (!empty($uploads['error']) || empty($uploads['basedir'])) {
        throw new RuntimeException('WordPress yükleme dizini bulunamadı.');
    }
    return rtrim($uploads['basedir'], '/\\') . '/' . HU_KONYA_SLUG;
}

function hu_konya_verified_file(string $path, mixed $hash): bool
{
    return is_string($hash) && preg_match('/\A[0-9a-f]{64}\z/', $hash) === 1
        && is_file($path) && !is_link($path) && hash_file('sha256', $path) === $hash;
}

/** Preserve a prior pointer only if its complete bundle is still readable. */
function hu_konya_read_bundle(string $root, string $slot): ?array
{
    $path = $root . '/' . $slot . '.json';
    if (!is_file($path) || is_link($path)) {
        return null;
    }
    $pointer = json_decode(file_get_contents($path) ?: '', true);
    $version = $pointer['version'] ?? null;
    if (!is_string($version) || preg_match('/\Akonya-[0-9a-f]{32}\z/', $version) !== 1) {
        return null;
    }
    $directory = $root . '/versions/' . $version;
    $manifestPath = $directory . '/manifest.json';
    if (is_link($directory) || is_link($directory . '/lines') || !hu_konya_verified_file($manifestPath, $pointer['manifestSha256'] ?? null)) {
        return null;
    }
    $manifest = json_decode(file_get_contents($manifestPath) ?: '', true);
    if (($manifest['version'] ?? '') !== $version || ($manifest['schemaVersion'] ?? null) !== 1
        || !hu_konya_verified_file($directory . '/directory.json', $manifest['directorySha256'] ?? null)
        || !is_array($manifest['lineSha256'] ?? null) || !$manifest['lineSha256']) {
        return null;
    }
    foreach ($manifest['lineSha256'] as $code => $hash) {
        if (!hu_konya_line_code((string) $code) || !hu_konya_verified_file($directory . '/lines/' . $code . '.json', $hash)) {
            return null;
        }
    }
    return ['pointer' => $pointer, 'manifest' => $manifest];
}

function hu_konya_remove_bundle(string $path): void
{
    if (is_link($path) || !is_dir($path) || preg_match('/\Akonya-[0-9a-f]{32}\z/', basename($path)) !== 1 || is_link($path . '/lines')) {
        return;
    }
    foreach (glob($path . '/lines/*.json') ?: [] as $line) {
        if (is_file($line) && !is_link($line) && hu_konya_line_code(pathinfo($line, PATHINFO_FILENAME))) {
            @unlink($line);
        }
    }
    foreach (['manifest.json', 'directory.json'] as $name) {
        if (is_file($path . '/' . $name) && !is_link($path . '/' . $name)) {
            @unlink($path . '/' . $name);
        }
    }
    if (is_dir($path . '/lines')) {
        @rmdir($path . '/lines');
    }
    @rmdir($path);
}

function hu_konya_prune_bundles(string $root, array $keep): void
{
    foreach (glob($root . '/versions/konya-*', GLOB_ONLYDIR) ?: [] as $path) {
        if (!in_array(basename($path), $keep, true) && filemtime($path) < time() - 48 * HOUR_IN_SECONDS) {
            hu_konya_remove_bundle($path);
        }
    }
}

function hu_konya_sync(): void
{
    $lock = null;
    $download = null;
    $staged = null;
    try {
        hu_konya_load_parser();
        if (!class_exists(ZipArchive::class)) {
            throw new RuntimeException('Konya aktarımı için PHP ZipArchive uzantısı gerekiyor.');
        }
        $root = hu_konya_upload_directory();
        HizliUlasim\DatedBusGtfs\makeDirectory($root, 'Konya');
        $lockPath = $root . '/.sync.lock';
        if (is_link($lockPath) || !($lock = fopen($lockPath, 'c'))) {
            throw new RuntimeException('Konya aktarım kilidi açılamadı.');
        }
        if (!flock($lock, LOCK_EX | LOCK_NB)) {
            return;
        }
        wp_raise_memory_limit('cron');
        if (function_exists('set_time_limit')) {
            @set_time_limit(120);
        }
        update_option(HU_KONYA_STATUS, ['state' => 'running', 'time' => time()], false);
        HizliUlasim\DatedBusGtfs\makeDirectory($root . '/versions', 'Konya');
        $resource = hu_konya_latest_resource();
        $download = tempnam(get_temp_dir(), '.konya-gtfs-');
        if ($download === false) {
            throw new RuntimeException('Geçici Konya indirme dosyası oluşturulamadı.');
        }
        hu_konya_get($resource['url'], [
            'stream' => true,
            'filename' => $download,
            'limit_response_size' => HU_KONYA_ZIP_LIMIT,
        ], 'Konya GTFS paketi indirilemedi.');
        $size = filesize($download);
        if (!$size || $size >= HU_KONYA_ZIP_LIMIT || ($resource['size'] > 0 && $size !== $resource['size'])) {
            throw new RuntimeException('Konya GTFS indirmesi eksik veya beklenenden büyük.');
        }
        $fresh = new DateTimeImmutable('now', new DateTimeZone('Europe/Istanbul'));
        $officialUpdate = $resource['date']->setTimezone(new DateTimeZone('UTC'))->format(DATE_ATOM);
        $current = hu_konya_read_bundle($root, 'current');
        if ($current && strcmp($officialUpdate, $current['manifest']['sourceUpdatedAt'] ?? '') < 0) {
            throw new RuntimeException('Konya kataloğundaki ZIP, yayındaki paketten daha eski.');
        }

        $version = 'konya-' . bin2hex(random_bytes(16));
        $staged = $root . '/versions/' . $version;
        $bundle = HizliUlasim\DatedBusGtfs\buildSnapshot(
            $download,
            $staged,
            'Konya',
            'hu_konya_line_code',
            now: $fresh,
            allowOtherTransportModes: true,
            allowCatalogOnlyRoutes: true,
            markSharedShapes: true,
        );
        $manifest = [
            'schemaVersion' => 1,
            'version' => $version,
            'updatedAt' => gmdate(DATE_ATOM),
            'sourceUpdatedAt' => $officialUpdate,
            'sourceUrl' => $resource['url'],
            'serviceStart' => $bundle['serviceStart'],
            'serviceEnd' => $bundle['serviceEnd'],
            'directorySha256' => $bundle['directorySha256'],
            'lineSha256' => (object) $bundle['lineSha256'],
        ];
        $pointer = [
            'version' => $version,
            'manifestSha256' => HizliUlasim\DatedBusGtfs\writeJson($staged . '/manifest.json', $manifest, 'Konya'),
        ];
        $previous = $current ?? hu_konya_read_bundle($root, 'previous');
        if ($current) {
            HizliUlasim\DatedBusGtfs\writeJson($root . '/previous.json', $current['pointer'], 'Konya');
        }
        HizliUlasim\DatedBusGtfs\writeJson($root . '/current.json', $pointer, 'Konya');
        $staged = null;
        update_option(HU_KONYA_STATUS, [
            'state' => 'complete', 'time' => time(), 'lines' => count($bundle['lineSha256']),
            'linesWithDirections' => $bundle['linesWithDirections'], 'sourceUpdatedAt' => $officialUpdate,
            'serviceStart' => $bundle['serviceStart'], 'serviceEnd' => $bundle['serviceEnd'],
        ], false);
        hu_konya_prune_bundles($root, [$version, $previous['pointer']['version'] ?? '']);
    } catch (Throwable $error) {
        update_option(HU_KONYA_STATUS, ['state' => 'failed', 'time' => time(), 'error' => $error->getMessage()], false);
    } finally {
        if ($staged !== null) {
            hu_konya_remove_bundle($staged);
        }
        if (is_string($download) && is_file($download)) {
            @unlink($download);
        }
        if (is_resource($lock)) {
            fclose($lock);
        }
    }
}

function hu_konya_status(): array
{
    $status = get_option(HU_KONYA_STATUS, []);
    return is_array($status) ? $status : [];
}

function hu_konya_register_weekly_source(array $sources): array
{
    $sources['konya'] = ['name' => 'Konya', 'start' => 'hu_konya_sync', 'status' => 'hu_konya_status'];
    return $sources;
}

function hu_konya_register_admin(): void
{
    add_menu_page('Konya Otobüs Hatları', 'Konya Otobüs Hatları', 'manage_options', HU_KONYA_SLUG, 'hu_konya_admin_page', 'dashicons-location-alt');
}

function hu_konya_handle_admin(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_KONYA_MANUAL);
    if (!wp_next_scheduled(HU_KONYA_MANUAL) && wp_schedule_single_event(time(), HU_KONYA_MANUAL)) {
        spawn_cron();
    }
    wp_safe_redirect(admin_url('admin.php?page=' . HU_KONYA_SLUG));
    exit;
}

function hu_konya_admin_page(): void
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $status = hu_konya_status();
    $state = $status['state'] ?? '';
    $timezone = new DateTimeZone('Europe/Istanbul');
    echo '<div class="wrap"><h1>Konya Otobüs Hatları</h1>';
    echo '<p>Konya Açık Veri GTFS kaynağı, haftalık otobüs verisi göreviyle güncellenir.</p>';
    if (wp_next_scheduled(HU_KONYA_MANUAL) || $state === 'running') {
        echo '<p>Veri aktarımı sırada veya devam ediyor.</p>';
    } elseif ($state === 'complete') {
        echo '<p>' . esc_html(sprintf('%d hat kaydedildi. %d hat için güzergâh ve durak bilgisi var. Tarife aralığı %s – %s.', $status['lines'], $status['linesWithDirections'], $status['serviceStart'], $status['serviceEnd'])) . '</p>';
        echo '<p>GTFS kaynak tarihi ' . esc_html(wp_date('d.m.Y H:i', strtotime($status['sourceUpdatedAt']), $timezone)) . '</p>';
    } elseif ($state === 'failed') {
        echo '<div class="notice notice-error"><p>' . esc_html($status['error']) . '</p></div>';
    }
    if (!empty($status['time'])) {
        echo '<p>Son aktarım denemesi ' . esc_html(wp_date('d.m.Y H:i', $status['time'], $timezone)) . '</p>';
    }
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
    echo '<input type="hidden" name="action" value="' . esc_attr(HU_KONYA_MANUAL) . '">';
    wp_nonce_field(HU_KONYA_MANUAL);
    submit_button('Konya verisini güncelle');
    echo '</form></div>';
}

if (function_exists('add_action')) {
    add_action(HU_KONYA_MANUAL, 'hu_konya_sync');
    add_action('admin_menu', 'hu_konya_register_admin', 20);
    add_action('admin_post_' . HU_KONYA_MANUAL, 'hu_konya_handle_admin');
    add_filter('hu_bus_weekly_sources', 'hu_konya_register_weekly_source');
}
