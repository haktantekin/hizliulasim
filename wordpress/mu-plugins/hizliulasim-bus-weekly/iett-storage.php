<?php

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

const HU_BUS_STORAGE_ACTION = 'hu_bus_weekly_iett_storage';

/** Verify each archived byte against the original manifest, including on a resumed move. */
function hu_bus_verify_archive(string $path, array $entries): void
{
    $zip = new ZipArchive();
    if (is_link($path) || $zip->open($path, ZipArchive::RDONLY) !== true) {
        throw new RuntimeException('İstanbul arşivi açılamadı.');
    }
    try {
        if ($zip->numFiles !== count($entries)) {
            throw new RuntimeException('İstanbul arşivinin dosya sayısı uyuşmuyor.');
        }
        foreach ($entries as $name => $expected) {
            $stream = $zip->getStream($name);
            if (!$stream) {
                throw new RuntimeException('İstanbul arşivi eksik.');
            }
            try {
                $hash = hash_init('sha256');
                if (hash_update_stream($hash, $stream) !== $expected['bytes']
                    || hash_final($hash) !== $expected['sha256']) {
                    throw new RuntimeException('Arşiv içeriği kaynak özetiyle uyuşmuyor.');
                }
            } finally {
                fclose($stream);
            }
        }
    } finally {
        $zip->close();
    }
}

/** Each part is a standalone ZIP. A retry can finish a partially moved part without replacing its archive. */
function hu_bus_archive_part(string $source, string $path, array $entries): void
{
    foreach ($entries as $relative => $metadata) {
        $file = $source . '/' . $relative;
        if (($relative !== 'manifest.json' && !preg_match('~\A(?:[A-Za-z0-9_-]+/)?[A-Za-z0-9_-]+\.json\.gz\z~D', $relative))
            || is_link($source) || is_link(dirname($file)) || is_link($file)
            || (!is_file($file) && !is_file($path))) {
            throw new RuntimeException('İstanbul paketinde eksik veya beklenmeyen dosya yolu.');
        }
    }
    if (is_link($path)) {
        throw new RuntimeException('İstanbul arşiv yolu geçersiz.');
    }
    if (!is_file($path)) {
        $temp = $path . '.' . bin2hex(random_bytes(8)) . '.tmp';
        $zip = new ZipArchive();
        if ($zip->open($temp, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
            throw new RuntimeException('İstanbul arşivi oluşturulamadı.');
        }
        try {
            foreach ($entries as $relative => $metadata) {
                if (!$zip->addFile($source . '/' . $relative, $relative)
                    || ($relative !== 'manifest.json' && !$zip->setCompressionName($relative, ZipArchive::CM_STORE))) {
                    throw new RuntimeException('Arşive dosya eklenemedi.');
                }
            }
            if (!@$zip->close()) {
                throw new RuntimeException('Arşiv için boş alan yetersiz.');
            }
            hu_bus_verify_archive($temp, $entries);
            if (file_exists($path) || !@rename($temp, $path)) {
                throw new RuntimeException('İstanbul arşivi kaydedilemedi.');
            }
        } finally {
            unset($zip);
            if (is_file($temp)) {
                @unlink($temp);
            }
        }
    } else {
        hu_bus_verify_archive($path, $entries);
    }

    // Only move files with a verified equivalent copy. Keep the manifest in place until the final part.
    foreach ($entries as $relative => $expected) {
        $file = $source . '/' . $relative;
        if ($relative !== 'manifest.json' && is_file($file)) {
            if (is_link($file) || is_link(dirname($file)) || hash_file('sha256', $file) !== $expected['sha256']
                || !@unlink($file)) {
                throw new RuntimeException('Arşivlenen dosya değişti veya taşınamadı.');
            }
        }
    }
}

function hu_bus_archive_groups(array $files): Generator
{
    $part = [];
    $size = 0;
    foreach ($files as $name => $item) {
        if ($part && (count($part) >= 1000 || $size + $item['bytes'] > 32 * 1024 * 1024)) {
            yield $part;
            $part = [];
            $size = 0;
        }
        $part[$name] = $item;
        $size += $item['bytes'];
    }
    if ($part) {
        yield $part;
    }
}

/** Refuse to archive anything unless BOTH protected pointers and their manifests agree. */
function hu_bus_retained_versions(string $root, bool $bus): array
{
    if (!$root || is_link($root . '/versions')) {
        return [];
    }
    $keep = [];
    foreach (['current', 'previous'] as $slot) {
        $p = $bus ? hizliulasim_iett_static_read_pointer($root, $slot) : hizliulasim_transit_read_pointer($root, $slot . '.json');
        if (!is_array($p) || !is_array($bus ? hizliulasim_iett_static_validate_pointer($p) : hizliulasim_transit_validate_pointer($p))) {
            return [];
        }
        $directory = $root . '/versions/' . $p['version'];
        $file = $directory . '/manifest.json';
        if (is_link($directory) || is_link($file) || !is_file($file) || hash_file('sha256', $file) !== $p['manifestSha256']) {
            return [];
        }
        $metadata = json_decode(file_get_contents($file), true, 32, JSON_THROW_ON_ERROR);
        if (($metadata['version'] ?? null) !== $p['version']) {
            return [];
        }
        $keep[$p['version']] = $metadata['source']['transit']['version'] ?? true;
    }
    return count($keep) === 2 ? $keep : [];
}

/** Caller holds the city job lock AND the corresponding publication lock. */
function hu_bus_archive_old(string $root, bool $bus, float $deadline): void
{
    $keep = hu_bus_retained_versions($root, $bus);
    if (!$keep) {
        return;
    }
    if (!$bus) {
        $pinned = hu_bus_retained_versions(hizliulasim_iett_static_storage_root(), true);
        if (!$pinned) {
            return;
        }
        foreach ($pinned as $version) {
            if (is_string($version)) {
                $keep[$version] = true;
            }
        }
    }
    $key = HU_BUS_STORAGE_ACTION . ($bus ? '_bus' : '_network');
    foreach (glob($root . '/versions/*', GLOB_ONLYDIR) ?: [] as $source) {
        $version = basename($source);
        $file = $source . '/manifest.json';
        if (isset($keep[$version]) || !preg_match('/\A[A-Za-z0-9][A-Za-z0-9_-]{0,120}\z/', $version)
            || is_link($source) || is_link($file) || !is_file($file) || filemtime($file) > time() - 2 * DAY_IN_SECONDS
            || microtime(true) >= $deadline) {
            continue;
        }
        $bytes = file_get_contents($file);
        $manifest = json_decode($bytes, true, 64, JSON_THROW_ON_ERROR);
        if (!is_array($manifest) || ($manifest['version'] ?? '') !== $version || empty($manifest['files'])
            || !is_array($bus ? hizliulasim_iett_static_validate_manifest($manifest) : hizliulasim_transit_validate_manifest($manifest))) {
            throw new RuntimeException('Eski İstanbul sürümü doğrulanamadı. Dosyalar korundu.');
        }
        $hash = hash('sha256', $bytes);
        $destination = $root . '/archives/' . $version;
        foreach ([$root . '/archives', $destination] as $folder) {
            if (is_link($folder) || (!is_dir($folder) && !@mkdir($folder, 0700))) {
                throw new RuntimeException('İstanbul arşiv dizini oluşturulamadı.');
            }
        }
        $info = ['manifest.json' => ['bytes' => strlen($bytes), 'sha256' => $hash]];
        $summary = get_option($key, []);
        if (($summary['hash'] ?? '') !== $hash) {
            $summary = ['hash' => $hash, 'name' => $version, 'part' => 0, 'count' => 0, 'total' => count($manifest['files'])];
        }
        foreach (hu_bus_archive_groups($manifest['files']) as $i => $part) {
            if ($i < $summary['part']) {
                continue;
            }
            if (microtime(true) >= $deadline) {
                return;
            }
            hu_bus_archive_part($source, $destination . '/' . sprintf('%04d.zip', $i), $i === 0 ? $info + $part : $part);
            $summary['count'] += count($part);
            $summary['part'] = $i + 1;
            update_option($key, $summary, false);
        }
        if ($summary['count'] !== $summary['total'] || hash_file('sha256', $file) !== $hash) {
            throw new RuntimeException('Arşivde beklenen dosya sayısı uyuşmuyor.');
        }
        foreach (hu_bus_archive_groups($manifest['files']) as $i => $part) {
            $stored = $destination . '/' . sprintf('%04d.zip', $i);
            if (!is_file($stored) || is_link($stored)) {
                throw new RuntimeException('İstanbul arşiv parçası eksik.');
            }
            if ($i === 0) {
                hu_bus_verify_archive($stored, $info + $part);
            }
        }
        // Only declared directories, and only if empty. Never recurse into unexpected files.
        foreach (array_unique(array_map('dirname', array_keys($manifest['files']))) as $sub) {
            if (preg_match('/\A[a-zA-Z0-9_-]+\z/', $sub) && !is_link($source . '/' . $sub)) {
                @rmdir($source . '/' . $sub);
            }
        }
        if (!@unlink($file)) {
            throw new RuntimeException('Arşiv aktarımı tamamlanamadı.');
        }
        @rmdir($source);
    }
}

function hu_bus_weekly_archive(int $seconds): bool
{
    if (!class_exists(ZipArchive::class)) {
        throw new RuntimeException('Sunucuda ZIP desteği kullanılamıyor.');
    }
    $deadline = microtime(true) + $seconds;
    foreach ([true, false] as $bus) {
        if (microtime(true) >= $deadline) {
            break;
        }
        $lock = $bus ? 'hizliulasim_iett_static_with_lock' : 'hizliulasim_transit_with_publish_lock';
        $result = $lock(static function (string $root) use ($bus, $deadline): void {
            hu_bus_archive_old($root, $bus, $deadline);
        });
        if ($result instanceof WP_Error) {
            throw new RuntimeException($result->get_error_message());
        }
    }
    return microtime(true) >= $deadline;
}

function hu_bus_weekly_storage_action(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('Yetki yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_BUS_STORAGE_ACTION);
    try {
        hu_bus_weekly_iett_load();
        wp_raise_memory_limit('admin');
        $locked = hu_bus_weekly_iett_with_lock(static function (string $root, array $job): void {
            if (hizliulasim_transit_sync_active($job)) {
                throw new RuntimeException('Önce İstanbul aktarımının bitmesini bekleyin.');
            }
            hu_bus_weekly_archive(18);
        });
        if (!$locked) {
            throw new RuntimeException('İstanbul aktarımı çalışıyor.');
        }
        update_option(HU_BUS_STORAGE_ACTION . '_error', '', false);
    } catch (Throwable $error) {
        update_option(HU_BUS_STORAGE_ACTION . '_error', $error->getMessage(), false);
    }
    wp_safe_redirect(admin_url('tools.php?page=' . HU_BUS_WEEKLY_ADMIN));
    exit;
}

function hu_bus_weekly_storage_panel(): void
{
    if (!function_exists('hizliulasim_iett_static_storage_root') || !function_exists('hizliulasim_transit_storage_root')) {
        return;
    }
    echo '<h2>İstanbul paketleri</h2>';
    foreach (['network' => hizliulasim_transit_storage_root(), 'bus' => hizliulasim_iett_static_storage_root()] as $type => $root) {
        $values = get_option(HU_BUS_STORAGE_ACTION . '_' . $type, []);
        $label = $type === 'bus' ? 'Otobüs' : 'Ulaşım ağı';
        $count = count(glob($root . '/versions/*', GLOB_ONLYDIR) ?: []);
        echo '<p>' . esc_html(sprintf('%s · %d açık sürüm · %d / %d dosya arşivlendi · %s',
            $label, $count, $values['count'] ?? 0, $values['total'] ?? 0, $values['name'] ?? '')) . '</p>';
    }
    echo '<p>Etkin ve önceki sürümler korunur. Daha eski paketler, ZIP içeriği doğrulanarak arşivlenir.</p>';
    echo '<p>' . esc_html(get_option(HU_BUS_STORAGE_ACTION . '_error', '')) . '</p>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
    wp_nonce_field(HU_BUS_STORAGE_ACTION);
    echo '<input type="hidden" name="action" value="' . esc_attr(HU_BUS_STORAGE_ACTION) . '">';
    submit_button('Eski İstanbul sürümlerini arşivle', 'secondary');
    echo '</form>';
}

add_action('admin_post_' . HU_BUS_STORAGE_ACTION, 'hu_bus_weekly_storage_action');
