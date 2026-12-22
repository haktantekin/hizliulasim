<?php

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

/** An unchanged CKAN date or resource id is insufficient. Compare all selected official files. */
function hu_bus_weekly_iett_sources_match(array $published, array $selected, callable $read): bool
{
    if (!$published || count($published) !== count($selected)) {
        return false;
    }
    foreach ($selected as $name => $resource) {
        $saved = $published[$name] ?? [];
        if (!is_string($resource['resourceUrl'] ?? null)
            || ($saved['resourceUrl'] ?? null) !== $resource['resourceUrl']
            || ($saved['resourceId'] ?? null) !== ($resource['resourceId'] ?? null)
            || !is_int($saved['bytes'] ?? null) || $saved['bytes'] < 1
            || !is_string($saved['sha256'] ?? null) || !preg_match('/\A[a-f0-9]{64}\z/', $saved['sha256'])) {
            return false;
        }
    }
    foreach ($selected as $name => $resource) {
        $saved = $published[$name];
        $download = $read($resource['resourceUrl'], $saved['bytes']);
        if (($download['bytes'] ?? 0) !== $saved['bytes'] || !hash_equals($saved['sha256'], $download['sha256'] ?? '')) {
            return false;
        }
    }
    return true;
}

/** Use the theme's HTTPS allowlist, redirect checks and byte accounting. Keep only one file at a time. */
function hu_bus_weekly_iett_compare_file(string $root, string $url, int $bytes, float $deadline): array
{
    $path = $root . '/.compare-' . bin2hex(random_bytes(12));
    $stream = @fopen($path, 'xb');
    if (!$stream) {
        throw new RuntimeException('İETT kaynak karşılaştırma dosyası oluşturulamadı.');
    }
    fclose($stream);
    try {
        $response = hizliulasim_transit_request_source($url, [
            'timeout' => 25, 'limit_response_size' => min($bytes, HIZLIULASIM_TRANSIT_DOWNLOAD_MAX_BYTES) + 1,
            'stream' => true, 'filename' => $path,
        ], $deadline);
        if ($response instanceof WP_Error) {
            if ($response->get_error_code() === 'hizliulasim_transit_download_too_large') {
                return []; // A larger file requires the normal full import.
            }
            throw new RuntimeException($response->get_error_message());
        }
        clearstatcache(true, $path);
        $size = filesize($path);
        if (!$size || $size !== $response['receivedBytes']) {
            throw new RuntimeException('İETT kaynak dosyası eksik indirildi.');
        }
        return ['bytes' => $size, 'sha256' => hash_file('sha256', $path)];
    } finally {
        @unlink($path);
    }
}

/** Only a verified network manifest, in service today, is eligible for the stop-only rebuild. */
function hu_bus_weekly_iett_reusable_network(string $root): ?array
{
    if (!function_exists('hizliulasim_iett_static_worker_transit_snapshot')) {
        return null;
    }
    $storage = hizliulasim_transit_storage_root();
    $current = hizliulasim_transit_read_pointer($storage, 'current.json');
    if (!is_array($current) || !is_array(hizliulasim_transit_validate_pointer($current))) {
        return null;
    }
    try {
        $snapshot = hizliulasim_iett_static_worker_transit_snapshot($current['version']);
    } catch (Throwable) {
        return null;
    }
    $manifest = $snapshot['manifest'];
    $today = (new DateTimeImmutable('now', new DateTimeZone('Europe/Istanbul')))->format('Y-m-d');
    if (($manifest['serviceDateRange']['start'] ?? '9999') > $today
        || ($manifest['serviceDateRange']['end'] ?? '') < $today || ($manifest['source']['provenanceVersion'] ?? null) !== 2) {
        return null;
    }
    $deadline = microtime(true) + 50;
    $package = hizliulasim_transit_fetch_package_metadata($deadline);
    if ($package instanceof WP_Error) {
        throw new RuntimeException($package->get_error_message());
    }
    $selected = hizliulasim_transit_discover_gtfs_resources($package);
    if ($selected instanceof WP_Error) {
        throw new RuntimeException($selected->get_error_message());
    }
    $matches = hu_bus_weekly_iett_sources_match($manifest['source']['resources'] ?? [], $selected,
        static fn(string $url, int $bytes) => hu_bus_weekly_iett_compare_file($root, $url, $bytes, $deadline));
    if (!$matches || hizliulasim_transit_read_pointer($storage, 'current.json') !== $current) {
        return null;
    }
    return [
        'version' => $current['version'], 'sourceVersion' => (string) ($package['metadata_modified'] ?? ''),
        'files' => count($selected), 'checkedAt' => time(),
    ];
}

/** Equivalent to the CMS bus-only action after checking the entire GTFS input. SOAP stops are always fetched anew. */
function hu_bus_weekly_iett_begin_bus(string $root, array $network): void
{
    $worker = hizliulasim_transit_sync_worker_command();
    if ($worker instanceof WP_Error) {
        throw new RuntimeException($worker->get_error_message());
    }
    $directory = $root . '/' . $network['version'];
    if (!hizliulasim_transit_sync_same_device($root) || file_exists($directory) || is_link($directory) || !@mkdir($directory, 0700)) {
        throw new RuntimeException('İETT otobüs paketi için ayrı çalışma dizini oluşturulamadı.');
    }
    $job = [
        'id' => $network['version'], 'phase' => 'complete', 'cursor' => 0, 'busWeekly' => true,
        'startedAt' => time(), 'updatedAt' => time(), 'sourceVersion' => $network['sourceVersion'],
        'buildPhase' => '', 'progress' => [], 'warnings' => [], 'providerProgress' => [],
        'verifiedNetwork' => $network,
    ];
    $started = hizliulasim_iett_static_sync_begin($directory, $job);
    if ($started instanceof WP_Error) {
        hizliulasim_transit_sync_finish($job, 'failed', $started);
        throw new RuntimeException($started->get_error_message());
    }
    hizliulasim_transit_sync_save($job);
}
