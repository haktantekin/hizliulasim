<?php

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

const HU_ESKISEHIR_SLUG = 'hizliulasim-eskisehir';
const HU_ESKISEHIR_JOB = 'hu_eskisehir_sync_job';
const HU_ESKISEHIR_AUTO = 'hu_eskisehir_daily_sync';
const HU_ESKISEHIR_BATCH = 'hu_eskisehir_sync_batch';
const HU_ESKISEHIR_MANUAL = 'hu_eskisehir_manual_sync';

function hu_eskisehir_storage_root(): string
{
    $uploads = wp_upload_dir(null, false);
    if (!empty($uploads['error']) || empty($uploads['basedir'])) {
        throw new RuntimeException('WordPress yükleme dizini bulunamadı.');
    }
    return rtrim($uploads['basedir'], '/\\') . '/' . HU_ESKISEHIR_SLUG;
}

function hu_eskisehir_make_directory(string $path): void
{
    if (is_link($path) || !wp_mkdir_p($path)) {
        throw new RuntimeException('Eskişehir veri dizini hazırlanamadı.');
    }
}

function hu_eskisehir_locked(callable $operation): void
{
    $root = hu_eskisehir_storage_root();
    hu_eskisehir_make_directory($root);
    $path = $root . '/.sync.lock';
    $lock = !is_link($path) ? fopen($path, 'c') : false;
    if ($lock === false) {
        throw new RuntimeException('Eskişehir veri aktarımı kilidi açılamadı.');
    }
    try {
        if (flock($lock, LOCK_EX | LOCK_NB)) {
            $operation($root);
        }
    } finally {
        fclose($lock);
    }
}

function hu_eskisehir_job(): array
{
    $job = get_option(HU_ESKISEHIR_JOB, []);
    return is_array($job) ? $job : [];
}

function hu_eskisehir_save_job(array $job): void
{
    $job['updatedAt'] = time();
    if (!update_option(HU_ESKISEHIR_JOB, $job, false) && hu_eskisehir_job() !== $job) {
        throw new RuntimeException('Eskişehir veri aktarımının ilerlemesi kaydedilemedi.');
    }
}

function hu_eskisehir_valid_version(mixed $version): bool
{
    return is_string($version) && preg_match('/\Aeskisehir-[a-f0-9]{32}\z/D', $version) === 1;
}

function hu_eskisehir_valid_slug(mixed $slug): bool
{
    return is_string($slug) && strlen($slug) <= 64 && preg_match('/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/D', $slug) === 1;
}

function hu_eskisehir_valid_hash(mixed $hash): bool
{
    return is_string($hash) && preg_match('/\A[a-f0-9]{64}\z/D', $hash) === 1;
}

function hu_eskisehir_write_json(string $path, array $value): string
{
    $bytes = json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $directory = dirname($path);
    $temporary = tempnam($directory, '.eskisehir-');
    if ($temporary === false) {
        throw new RuntimeException('Eskişehir veri dosyası hazırlanamadı.');
    }
    try {
        if (is_link($path) || realpath(dirname($temporary)) !== realpath($directory)
            || file_put_contents($temporary, $bytes, LOCK_EX) !== strlen($bytes)
            || !chmod($temporary, 0644) || !rename($temporary, $path)) {
            throw new RuntimeException('Eskişehir veri dosyası kaydedilemedi.');
        }
    } finally {
        if (is_file($temporary)) {
            unlink($temporary);
        }
    }
    return hash('sha256', $bytes);
}

function hu_eskisehir_file_matches(string $path, mixed $hash): bool
{
    return hu_eskisehir_valid_hash($hash) && !is_link($path) && is_file($path) && hash_file('sha256', $path) === $hash;
}

function hu_eskisehir_read_pointer(string $root, string $slot, bool $checkFiles = false): array
{
    $path = $root . '/' . $slot . '.json';
    $bytes = !is_link($path) && is_file($path) ? file_get_contents($path, false, null, 0, 4097) : false;
    $pointer = is_string($bytes) && strlen($bytes) <= 4096 ? json_decode($bytes, true) : null;
    if (!is_array($pointer) || !hu_eskisehir_valid_version($pointer['version'] ?? null) || is_link($root . '/versions')) {
        return [];
    }
    $directory = $root . '/versions/' . $pointer['version'];
    $manifestPath = $directory . '/manifest.json';
    if (is_link($directory) || !hu_eskisehir_file_matches($manifestPath, $pointer['manifestSha256'] ?? null)) {
        return [];
    }
    if (!$checkFiles) {
        return $pointer;
    }
    $manifestBytes = file_get_contents($manifestPath, false, null, 0, 1048577);
    $manifest = is_string($manifestBytes) && strlen($manifestBytes) <= 1048576 ? json_decode($manifestBytes, true) : null;
    if (!is_array($manifest) || ($manifest['schemaVersion'] ?? null) !== 1 || ($manifest['version'] ?? null) !== $pointer['version']
        || !hu_eskisehir_file_matches($directory . '/directory.json', $manifest['directorySha256'] ?? null)
        || !is_array($manifest['lineSha256'] ?? null) || !$manifest['lineSha256'] || is_link($directory . '/lines')) {
        return [];
    }
    foreach ($manifest['lineSha256'] as $slug => $hash) {
        if (!hu_eskisehir_valid_slug((string) $slug) || !hu_eskisehir_file_matches($directory . '/lines/' . $slug . '.json', $hash)) {
            return [];
        }
    }
    return $pointer;
}

function hu_eskisehir_validate_directory(array $lines): void
{
    if (!$lines || !array_is_list($lines)) {
        throw new RuntimeException('Belediyenin Eskişehir hat listesi boş veya geçersiz.');
    }
    $ids = [];
    $slugs = [];
    foreach ($lines as $line) {
        $id = $line['id'] ?? null;
        $slug = $line['slug'] ?? null;
        if (!is_string($id) || !preg_match('/\A[0-9]{1,9}\z/D', $id) || !hu_eskisehir_valid_slug($slug)
            || isset($ids[$id]) || isset($slugs[$slug])) {
            throw new RuntimeException('Eskişehir hat kataloğunda geçersiz veya tekrarlanan hat bulundu.');
        }
        $ids[$id] = true;
        $slugs[$slug] = true;
    }
}

function hu_eskisehir_publish(string $root, string $directory, array $job): void
{
    if (count($job['lines']) !== count($job['hashes'])) {
        throw new RuntimeException('Eskişehir veri paketi eksik.');
    }
    if (empty($job['mapLines']) || $job['mapLines'] + count($job['unmapped']) !== count($job['lines'])) {
        throw new RuntimeException('Eskişehir yolcu haritası ile tarife eşleştirilemedi.');
    }
    foreach ($job['lines'] as $line) {
        $slug = $line['slug'];
        if (!hu_eskisehir_file_matches($directory . '/lines/' . $slug . '.json', $job['hashes'][$slug] ?? null)) {
            throw new RuntimeException('Eskişehir hat dosyası doğrulanamadı (' . $slug . ').');
        }
    }
    $manifest = [
        'schemaVersion' => 1,
        'version' => $job['version'],
        'generatedAt' => gmdate('c'),
        'mapLines' => $job['mapLines'],
        'mapRoutes' => $job['mapRoutes'],
        'unmapped' => $job['unmapped'],
        'directorySha256' => hu_eskisehir_write_json($directory . '/directory.json', $job['lines']),
        'lineSha256' => (object) $job['hashes'],
    ];
    $pointer = [
        'version' => $job['version'],
        'manifestSha256' => hu_eskisehir_write_json($directory . '/manifest.json', $manifest),
    ];
    $current = hu_eskisehir_read_pointer($root, 'current', true);
    if ($current && $current['version'] !== $pointer['version']) {
        hu_eskisehir_write_json($root . '/previous.json', $current);
    }
    hu_eskisehir_write_json($root . '/current.json', $pointer);
}

function hu_eskisehir_prune_versions(string $root): void
{
    $keep = [
        hu_eskisehir_read_pointer($root, 'current')['version'] ?? '',
        hu_eskisehir_read_pointer($root, 'previous')['version'] ?? '',
    ];
    foreach (glob($root . '/versions/eskisehir-*', GLOB_ONLYDIR) ?: [] as $directory) {
        $version = basename($directory);
        if (!hu_eskisehir_valid_version($version) || in_array($version, $keep, true) || is_link($directory)
            || is_link($directory . '/lines') || filemtime($directory) > time() - WEEK_IN_SECONDS) {
            continue;
        }
        foreach (glob($directory . '/lines/*.json') ?: [] as $line) {
            if (!is_link($line) && is_file($line) && hu_eskisehir_valid_slug(pathinfo($line, PATHINFO_FILENAME))) {
                wp_delete_file($line);
            }
        }
        foreach (['manifest.json', 'directory.json', 'map-index.json'] as $file) {
            $path = $directory . '/' . $file;
            if (!is_link($path) && is_file($path)) {
                wp_delete_file($path);
            }
        }
        @rmdir($directory . '/lines');
        @rmdir($directory);
    }
}

// All batches in a given import must use exactly the same passenger map.
// Store the index with the staging files, never in an autoloaded WordPress option.
function hu_eskisehir_batch_maps(string $directory, array &$job): array
{
    $path = $directory . '/map-index.json';
    if (!isset($job['mapHash'])) {
        $catalog = hu_eskisehir_map_catalog(hu_eskisehir_map_source());
        $job['mapHash'] = hu_eskisehir_write_json($path, $catalog);
        // A deployment may have interrupted a timetable-only job.
        $job['cursor'] = $job['mapLines'] = $job['mapRoutes'] = 0;
        $job['hashes'] = $job['unmapped'] = [];
        return $catalog;
    }
    if (!hu_eskisehir_file_matches($path, $job['mapHash'])) {
        unset($job['mapHash']);
        throw new RuntimeException('Eskişehir harita paketi doğrulanamadı. Aktarım yeniden başlatılacak.');
    }
    return json_decode(file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
}

function hu_eskisehir_queue_batch(): void
{
    if (wp_next_scheduled(HU_ESKISEHIR_BATCH)) {
        return;
    }
    $scheduled = wp_schedule_single_event(time() + 45, HU_ESKISEHIR_BATCH, [], true);
    if ($scheduled !== true && !wp_next_scheduled(HU_ESKISEHIR_BATCH)) {
        throw new RuntimeException('Eskişehir aktarımının sıradaki adımı WordPress Cron’a kaydedilemedi.');
    }
}

function hu_eskisehir_build_batch(string $root, array &$job): void
{
    $deadline = microtime(true) + 12;
    $firstDetail = null;
    if (!$job['lines']) {
        $lines = hizliulasim_eskisehir_parse_directory(hizliulasim_eskisehir_source_page());
        hu_eskisehir_validate_directory($lines);
        // The detail pages repeat the catalogue. Check that the main page did not return a partial list.
        $firstDetail = hizliulasim_eskisehir_source_page($lines[0]['id']);
        $ids = array_column($lines, 'id');
        $detailIds = array_column(hizliulasim_eskisehir_parse_directory($firstDetail), 'id');
        sort($ids, SORT_STRING);
        sort($detailIds, SORT_STRING);
        if ($ids !== $detailIds) {
            throw new RuntimeException('Belediyenin hat listesi ile hat detayındaki liste eşleşmedi.');
        }
        $job['lines'] = $lines;
    }
    $directory = $root . '/versions/' . $job['version'];
    hu_eskisehir_make_directory($root . '/versions');
    hu_eskisehir_make_directory($directory);
    hu_eskisehir_make_directory($directory . '/lines');
    $catalog = hu_eskisehir_batch_maps($directory, $job);
    $end = min($job['cursor'] + 10, count($job['lines']));
    while ($job['cursor'] < $end && microtime(true) < $deadline) {
        $line = $job['lines'][$job['cursor']];
        $html = $firstDetail ?? hizliulasim_eskisehir_source_page($line['id']);
        $firstDetail = null;
        $detail = hizliulasim_eskisehir_parse_detail($html, $line);
        foreach ($line as $field => $value) {
            if (!array_key_exists($field, $detail) || $detail[$field] !== $value) {
                throw new RuntimeException('Eskişehir hat detayı katalogla eşleşmiyor (' . $line['slug'] . ').');
            }
        }
        $detail['mapRoutes'] = hu_eskisehir_line_maps($detail, $catalog);
        $job['hashes'][$line['slug']] = hu_eskisehir_write_json($directory . '/lines/' . $line['slug'] . '.json', $detail);
        if ($detail['mapRoutes']) {
            $job['mapLines']++;
            $job['mapRoutes'] += count($detail['mapRoutes']);
        } else {
            $job['unmapped'][] = $line['slug'];
        }
        $job['cursor']++;
        $job['attempts'] = 0;
    }
    if ($job['cursor'] === count($job['lines'])) {
        hu_eskisehir_publish($root, $directory, $job);
        $job['state'] = 'complete';
        wp_delete_file($directory . '/map-index.json');
        hu_eskisehir_prune_versions($root);
    }
}

function hu_eskisehir_run_batch(): void
{
    hu_eskisehir_locked(static function (string $root): void {
        $job = hu_eskisehir_job();
        if (($job['state'] ?? '') !== 'running' || !hu_eskisehir_valid_version($job['version'] ?? null)) {
            return;
        }
        try {
            // Queue recovery before contacting the source so an interrupted worker can resume.
            hu_eskisehir_queue_batch();
            $current = hu_eskisehir_read_pointer($root, 'current');
            if (($current['version'] ?? '') === $job['version']) {
                $job['state'] = 'complete';
                $job['cursor'] = count($job['lines']);
            } else {
                hu_eskisehir_build_batch($root, $job);
            }
            $job['error'] = '';
        } catch (Throwable $error) {
            $job['error'] = $error->getMessage();
            $job['attempts']++;
            if ($job['attempts'] >= 3) {
                $job['state'] = 'failed';
            }
        }
        hu_eskisehir_save_job($job);
        if ($job['state'] !== 'running') {
            wp_clear_scheduled_hook(HU_ESKISEHIR_BATCH);
        }
    });
}

function hu_eskisehir_begin_sync(): void
{
    hu_eskisehir_locked(static function (): void {
        $job = hu_eskisehir_job();
        if (($job['state'] ?? '') === 'running' && hu_eskisehir_valid_version($job['version'] ?? null)) {
            return;
        }
        hu_eskisehir_save_job([
            'version' => 'eskisehir-' . bin2hex(random_bytes(16)),
            'state' => 'running',
            'lines' => [],
            'hashes' => [],
            'cursor' => 0,
            'attempts' => 0,
            'error' => '',
        ]);
    });
}

function hu_eskisehir_start_sync(): void
{
    try {
        hu_eskisehir_begin_sync();
        hu_eskisehir_run_batch();
    } catch (Throwable $error) {
        update_option(HU_ESKISEHIR_JOB, array_replace(hu_eskisehir_job(), [
            'state' => 'failed', 'updatedAt' => time(), 'error' => $error->getMessage(),
        ]), false);
    }
}

function hu_eskisehir_schedule(): void
{
    if (!wp_next_scheduled(HU_ESKISEHIR_AUTO)) {
        wp_schedule_event(intdiv(time(), 60) * 60 + 5 * MINUTE_IN_SECONDS, 'daily', HU_ESKISEHIR_AUTO);
    }
}

function hu_eskisehir_register_admin(): void
{
    add_menu_page('Eskişehir Otobüs Hatları', 'Eskişehir Otobüs Hatları', 'manage_options', HU_ESKISEHIR_SLUG,
        'hu_eskisehir_admin_page', 'dashicons-location-alt');
}

function hu_eskisehir_handle_admin(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_ESKISEHIR_MANUAL);
    hu_eskisehir_start_sync();
    wp_safe_redirect(admin_url('admin.php?page=' . HU_ESKISEHIR_SLUG));
    exit;
}

function hu_eskisehir_admin_page(): void
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $job = hu_eskisehir_job();
    $labels = ['running' => 'Sürüyor', 'failed' => 'Başarısız', 'complete' => 'Tamamlandı'];
    $state = $job['state'] ?? '';
    $timezone = new DateTimeZone('Europe/Istanbul');
    $daily = wp_next_scheduled(HU_ESKISEHIR_AUTO);
    $weekly = defined('HU_BUS_WEEKLY_RUN') ? wp_next_scheduled(HU_BUS_WEEKLY_RUN) : false;
    $current = [];
    $modified = null;
    try {
        $root = hu_eskisehir_storage_root();
        $current = hu_eskisehir_read_pointer($root, 'current');
        $modified = $current ? filemtime($root . '/current.json') : null;
    } catch (RuntimeException $error) {
        $job['error'] = $error->getMessage();
    }
    ?>
    <div class="wrap">
        <h1>Eskişehir Otobüs Hatları</h1>
        <p>Hatlar ve tarifeler belediyeden, duraklar ve yönlere göre çizimler yolcu haritasından birlikte güncellenir.</p>
        <table class="widefat striped">
            <tbody>
            <tr><th scope="row">Durum</th><td><?php echo esc_html($labels[$state] ?? 'Henüz başlamadı'); ?></td></tr>
            <tr><th scope="row">İşlenen hat</th><td><?php echo esc_html(($job['cursor'] ?? 0) . ' / ' . count($job['lines'] ?? [])); ?></td></tr>
            <?php if (isset($job['mapLines'])) : ?>
                <tr><th scope="row">Haritalı hatlar</th><td><?php echo esc_html($job['mapLines'] . ' hat · ' . $job['mapRoutes'] . ' yön ve güzergâh'); ?></td></tr>
                <?php if ($job['unmapped']) : ?>
                    <tr><th scope="row">Harita eşleşmesi bulunmayan hatlar</th><td><?php echo esc_html(implode(', ', $job['unmapped'])); ?></td></tr>
                <?php endif; ?>
            <?php endif; ?>
            <tr><th scope="row">Etkin veri paketi</th><td><code><?php echo esc_html($current['version'] ?? '—'); ?></code></td></tr>
            <tr><th scope="row">Son başarılı yayın</th><td><?php echo esc_html($modified ? wp_date('d.m.Y H:i', $modified, $timezone) : '—'); ?></td></tr>
            <tr><th scope="row">Sıradaki günlük aktarım</th><td><?php echo esc_html($daily ? wp_date('d.m.Y H:i', $daily, $timezone) : 'Zamanlanmadı'); ?></td></tr>
            <tr><th scope="row">Haftalık otobüs güncellemesi</th><td><?php echo esc_html($weekly ? wp_date('d.m.Y H:i', $weekly, $timezone) : 'Zamanlanmadı'); ?></td></tr>
            <?php if (!empty($job['error'])) : ?>
                <tr><th scope="row">Son hata</th><td><?php echo esc_html($job['error']); ?></td></tr>
            <?php endif; ?>
            </tbody>
        </table>
        <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
            <input type="hidden" name="action" value="<?php echo esc_attr(HU_ESKISEHIR_MANUAL); ?>" />
            <?php wp_nonce_field(HU_ESKISEHIR_MANUAL); ?>
            <p>
                <button class="button button-primary"><?php echo esc_html($state === 'running' ? 'Aktarımı sürdür' : 'Eskişehir verisini güncelle'); ?></button>
                <a class="button" href="<?php echo esc_url(admin_url('admin.php?page=' . HU_ESKISEHIR_SLUG)); ?>">Durumu yenile</a>
            </p>
        </form>
    </div>
    <?php
}
