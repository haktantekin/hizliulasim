<?php
/**
 * Plugin Name: Hızlı Ulaşım – Gaziantep Otobüs Hatları
 * Description: Gaziantep Açık Veri GTFS paketinden otobüs, tramvay ve Gaziray hatlarını, tarifeleri, durakları ve güzergâhları günceller.
 * Version: 1.0.0
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

const HU_GAZIANTEP_SLUG = 'hizliulasim-gaziantep';
const HU_GAZIANTEP_CATALOG = 'https://acikveri.gaziantep.bel.tr/api/3/action/package_show?id=toplu-ulasim-gtfs-verileri';
const HU_GAZIANTEP_MANUAL = 'hu_gaziantep_manual_sync';
const HU_GAZIANTEP_STATUS = 'hu_gaziantep_sync_status';
const HU_GAZIANTEP_ZIP_LIMIT = 64 * 1024 * 1024;

function hu_gaziantep_load_parser(): void
{
    require_once __DIR__ . '/hizliulasim-gaziantep/weekly.php';
    if (function_exists('HizliUlasim\\DatedBusGtfs\\buildSnapshot')) {
        return;
    }
    foreach ([__DIR__ . '/hizliulasim-gaziantep/import.php', __DIR__ . '/hizliulasim-eshot/import.php'] as $path) {
        if (is_file($path)) {
            require_once $path;
            if (function_exists('HizliUlasim\\DatedBusGtfs\\buildSnapshot')) {
                return;
            }
        }
    }
    throw new RuntimeException('Gaziantep GTFS ayrıştırıcısı bulunamadı.');
}

function hu_gaziantep_line_code(string $code): bool
{
    return preg_match('/\A[A-Z0-9][A-Z0-9-]{0,31}\z/', $code) === 1;
}

function hu_gaziantep_get(string $url, array $options, string $failure): array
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

function hu_gaziantep_latest_resource(): array
{
    $response = hu_gaziantep_get(HU_GAZIANTEP_CATALOG, [
        'timeout' => 15,
        'limit_response_size' => 1024 * 1024,
        'headers' => ['Accept' => 'application/json'],
    ], 'Gaziantep açık veri kataloğu okunamadı.');
    $data = json_decode(wp_remote_retrieve_body($response), true, 32, JSON_THROW_ON_ERROR);
    $resources = $data['result']['resources'] ?? null;
    if (($data['success'] ?? null) !== true || !is_array($resources)) {
        throw new RuntimeException('Gaziantep açık veri kataloğu kaynak listesi döndürmedi.');
    }
    $latest = null;
    foreach ($resources as $record) {
        if (!is_array($record) || strtoupper((string) ($record['format'] ?? '')) !== 'ZIP') {
            continue;
        }
        $url = $record['url'] ?? null;
        if (!is_string($url) || preg_match('~\Ahttps://acikveri\.gaziantep\.bel\.tr/dataset/[a-zA-Z0-9_-]+/resource/[a-zA-Z0-9_-]+/download/[a-zA-Z0-9_.-]+\.zip\z~i', $url) !== 1) {
            throw new RuntimeException('Gaziantep GTFS indirme adresi geçersiz.');
        }
        $rawDate = ($record['last_modified'] ?? null) ?: ($record['created'] ?? null);
        if (!is_string($rawDate) || preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}[T ]/', $rawDate) !== 1) {
            throw new RuntimeException('Gaziantep GTFS kaynağının yayın tarihi geçersiz.');
        }
        $date = new DateTimeImmutable($rawDate, new DateTimeZone('UTC'));
        if (!$latest || $date > $latest['date']) {
            $latest = ['url' => $url, 'date' => $date, 'size' => (int) ($record['size'] ?? 0)];
        }
    }
    if (!$latest || $latest['size'] > HU_GAZIANTEP_ZIP_LIMIT) {
        throw new RuntimeException('Gaziantep kataloğunda indirilebilir GTFS ZIP paketi bulunamadı.');
    }
    return $latest;
}

function hu_gaziantep_upload_directory(): string
{
    $uploads = wp_upload_dir(null, false);
    if (!empty($uploads['error']) || empty($uploads['basedir'])) {
        throw new RuntimeException('WordPress yükleme dizini bulunamadı.');
    }
    return rtrim($uploads['basedir'], '/\\') . '/' . HU_GAZIANTEP_SLUG;
}

function hu_gaziantep_verified_file(string $path, mixed $hash): bool
{
    return is_string($hash) && preg_match('/\A[0-9a-f]{64}\z/', $hash) === 1
        && is_file($path) && !is_link($path) && hash_file('sha256', $path) === $hash;
}

/** Preserve a prior pointer only if its complete bundle is still readable. */
function hu_gaziantep_read_bundle(string $root, string $slot): ?array
{
    $path = $root . '/' . $slot . '.json';
    if (!is_file($path) || is_link($path)) {
        return null;
    }
    $pointer = json_decode(file_get_contents($path) ?: '', true);
    $version = $pointer['version'] ?? null;
    if (!is_string($version) || preg_match('/\Agaziantep-[0-9a-f]{32}\z/', $version) !== 1) {
        return null;
    }
    $directory = $root . '/versions/' . $version;
    $manifestPath = $directory . '/manifest.json';
    if (is_link($directory) || is_link($directory . '/lines') || !hu_gaziantep_verified_file($manifestPath, $pointer['manifestSha256'] ?? null)) {
        return null;
    }
    $manifest = json_decode(file_get_contents($manifestPath) ?: '', true);
    if (($manifest['version'] ?? '') !== $version || ($manifest['schemaVersion'] ?? null) !== 1
        || !hu_gaziantep_verified_file($directory . '/directory.json', $manifest['directorySha256'] ?? null)
        || !is_array($manifest['lineSha256'] ?? null) || !$manifest['lineSha256']) {
        return null;
    }
    foreach ($manifest['lineSha256'] as $code => $hash) {
        if (!hu_gaziantep_line_code((string) $code) || !hu_gaziantep_verified_file($directory . '/lines/' . $code . '.json', $hash)) {
            return null;
        }
    }
    return ['pointer' => $pointer, 'manifest' => $manifest];
}

function hu_gaziantep_remove_bundle(string $path): void
{
    if (is_link($path) || !is_dir($path) || preg_match('/\Agaziantep-[0-9a-f]{32}\z/', basename($path)) !== 1 || is_link($path . '/lines')) {
        return;
    }
    foreach (glob($path . '/lines/*.json') ?: [] as $line) {
        if (is_file($line) && !is_link($line) && hu_gaziantep_line_code(pathinfo($line, PATHINFO_FILENAME))) {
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

function hu_gaziantep_prune_bundles(string $root, array $keep): void
{
    foreach (glob($root . '/versions/gaziantep-*', GLOB_ONLYDIR) ?: [] as $path) {
        if (!in_array(basename($path), $keep, true) && filemtime($path) < time() - 48 * HOUR_IN_SECONDS) {
            hu_gaziantep_remove_bundle($path);
        }
    }
}

function hu_gaziantep_sync(): void
{
    $lock = null;
    $download = null;
    $staged = null;
    try {
        hu_gaziantep_load_parser();
        if (!class_exists(ZipArchive::class)) {
            throw new RuntimeException('Gaziantep aktarımı için PHP ZipArchive uzantısı gerekiyor.');
        }
        $root = hu_gaziantep_upload_directory();
        HizliUlasim\DatedBusGtfs\makeDirectory($root, 'Gaziantep');
        $lockPath = $root . '/.sync.lock';
        if (is_link($lockPath) || !($lock = fopen($lockPath, 'c'))) {
            throw new RuntimeException('Gaziantep aktarım kilidi açılamadı.');
        }
        if (!flock($lock, LOCK_EX | LOCK_NB)) {
            return;
        }
        wp_raise_memory_limit('cron');
        if (function_exists('set_time_limit')) {
            @set_time_limit(120);
        }
        update_option(HU_GAZIANTEP_STATUS, ['state' => 'running', 'time' => time()], false);
        HizliUlasim\DatedBusGtfs\makeDirectory($root . '/versions', 'Gaziantep');
        $resource = hu_gaziantep_latest_resource();
        if ($resource['date']->getTimestamp() > time() + DAY_IN_SECONDS) {
            throw new RuntimeException('Gaziantep kaynak tarihi gelecekte.');
        }
        $download = tempnam(get_temp_dir(), '.gaziantep-gtfs-');
        if ($download === false) {
            throw new RuntimeException('Geçici Gaziantep indirme dosyası oluşturulamadı.');
        }
        hu_gaziantep_get($resource['url'], [
            'stream' => true,
            'filename' => $download,
            'limit_response_size' => HU_GAZIANTEP_ZIP_LIMIT,
        ], 'Gaziantep GTFS paketi indirilemedi.');
        $size = filesize($download);
        if (!$size || $size >= HU_GAZIANTEP_ZIP_LIMIT || ($resource['size'] > 0 && $size !== $resource['size'])) {
            throw new RuntimeException('Gaziantep GTFS indirmesi eksik veya beklenenden büyük.');
        }
        $fresh = new DateTimeImmutable('now', new DateTimeZone('Europe/Istanbul'));
        $officialUpdate = $resource['date']->setTimezone(new DateTimeZone('UTC'))->format(DATE_ATOM);
        $current = hu_gaziantep_read_bundle($root, 'current');
        $previous = $current ?? hu_gaziantep_read_bundle($root, 'previous');
        $last = $previous['manifest'] ?? [];
        if (strcmp($officialUpdate, $last['sourceUpdatedAt'] ?? '2026-08-20T00:00:00+00:00') < 0) {
            throw new RuntimeException('Gaziantep kataloğundaki ZIP, yayındaki paketten daha eski.');
        }

        $version = 'gaziantep-' . bin2hex(random_bytes(16));
        $staged = $root . '/versions/' . $version;
        $bundle = HizliUlasim\Gaziantep\buildWeekly($download, $staged, $fresh->format('Y-m-d'));
        foreach (['lines', 'directions', 'departures'] as $field) {
            if ($bundle[$field] < 0.8 * ($last[$field] ?? 0)) {
                throw new RuntimeException('Gaziantep paketi yayındaki veriye göre önemli ölçüde eksik.');
            }
        }
        $status = [
            'state' => 'complete', 'time' => time(), 'lines' => $bundle['lines'],
            'directions' => $bundle['directions'], 'departures' => $bundle['departures'],
            'sourceUpdatedAt' => $officialUpdate,
        ];
        if ($current && $officialUpdate === ($last['sourceUpdatedAt'] ?? null)
            && $last['directorySha256'] === $bundle['directorySha256']
            && $last['lineSha256'] === (array) $bundle['lineSha256']) {
            update_option(HU_GAZIANTEP_STATUS, $status, false);
            return;
        }

        $manifest = $bundle + [
            'schemaVersion' => 1, 'version' => $version, 'updatedAt' => gmdate(DATE_ATOM),
            'sourceUpdatedAt' => $officialUpdate, 'sourceUrl' => $resource['url'],
        ];
        $pointer = [
            'version' => $version,
            'manifestSha256' => HizliUlasim\DatedBusGtfs\writeJson($staged . '/manifest.json', $manifest, 'Gaziantep'),
        ];
        if ($current) {
            HizliUlasim\DatedBusGtfs\writeJson($root . '/previous.json', $current['pointer'], 'Gaziantep');
        }
        HizliUlasim\DatedBusGtfs\writeJson($root . '/current.json', $pointer, 'Gaziantep');
        $staged = null;
        update_option(HU_GAZIANTEP_STATUS, $status, false);
        hu_gaziantep_prune_bundles($root, [$version, $previous['pointer']['version'] ?? '']);
    } catch (Throwable $error) {
        update_option(HU_GAZIANTEP_STATUS, ['state' => 'failed', 'time' => time(), 'error' => $error->getMessage()], false);
    } finally {
        if ($staged !== null) {
            hu_gaziantep_remove_bundle($staged);
        }
        if (is_string($download) && is_file($download)) {
            @unlink($download);
        }
        if (is_resource($lock)) {
            fclose($lock);
        }
    }
}

function hu_gaziantep_status(): array
{
    $status = get_option(HU_GAZIANTEP_STATUS, []);
    return is_array($status) ? $status : [];
}

function hu_gaziantep_register_weekly_source(array $sources): array
{
    $sources['gaziantep'] = ['name' => 'Gaziantep', 'start' => 'hu_gaziantep_sync', 'status' => 'hu_gaziantep_status'];
    return $sources;
}

function hu_gaziantep_register_admin(): void
{
    add_menu_page('Gaziantep Otobüs Hatları', 'Gaziantep Otobüs Hatları', 'manage_options', HU_GAZIANTEP_SLUG, 'hu_gaziantep_admin_page', 'dashicons-location-alt');
}

function hu_gaziantep_handle_admin(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_GAZIANTEP_MANUAL);
    if (!wp_next_scheduled(HU_GAZIANTEP_MANUAL) && wp_schedule_single_event(time(), HU_GAZIANTEP_MANUAL)) {
        spawn_cron();
    }
    wp_safe_redirect(admin_url('admin.php?page=' . HU_GAZIANTEP_SLUG));
    exit;
}

function hu_gaziantep_admin_page(): void
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $status = hu_gaziantep_status();
    $state = $status['state'] ?? '';
    $timezone = new DateTimeZone('Europe/Istanbul');
    echo '<div class="wrap"><h1>Gaziantep Otobüs Hatları</h1>';
    echo '<p>Otobüs, tramvay ve Gaziray tarifeleri her pazar 00.00’da başlayan haftalık görevle güncellenir.</p>';
    if ($next = wp_next_scheduled('hu_bus_weekly_run')) {
        echo '<p>Sonraki haftalık görev ' . esc_html(wp_date('d.m.Y H:i', $next, $timezone)) . '</p>';
    } else {
        echo '<p>Haftalık Otobüs Verisi görevi zamanlanmamış.</p>';
    }
    if (wp_next_scheduled(HU_GAZIANTEP_MANUAL) || $state === 'running') {
        echo '<p>Veri aktarımı sırada veya devam ediyor.</p>';
    } elseif ($state === 'complete') {
        echo '<p>' . esc_html(sprintf('%d hat, %d yön ve %d farklı kalkış saati doğrulandı.', $status['lines'], $status['directions'], $status['departures'])) . '</p>';
        echo '<p>GTFS kaynak tarihi ' . esc_html(wp_date('d.m.Y H:i', strtotime($status['sourceUpdatedAt']), $timezone)) . '</p>';
    } elseif ($state === 'failed') {
        echo '<div class="notice notice-error"><p>' . esc_html($status['error']) . '</p></div>';
    }
    if (!empty($status['time'])) {
        echo '<p>Son aktarım denemesi ' . esc_html(wp_date('d.m.Y H:i', $status['time'], $timezone)) . '</p>';
    }
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
    echo '<input type="hidden" name="action" value="' . esc_attr(HU_GAZIANTEP_MANUAL) . '">';
    wp_nonce_field(HU_GAZIANTEP_MANUAL);
    submit_button('Gaziantep verisini güncelle');
    echo '</form></div>';
}

if (function_exists('add_action')) {
    add_action(HU_GAZIANTEP_MANUAL, 'hu_gaziantep_sync');
    add_action('admin_menu', 'hu_gaziantep_register_admin', 20);
    add_action('admin_post_' . HU_GAZIANTEP_MANUAL, 'hu_gaziantep_handle_admin');
    add_filter('hu_bus_weekly_sources', 'hu_gaziantep_register_weekly_source');
}
