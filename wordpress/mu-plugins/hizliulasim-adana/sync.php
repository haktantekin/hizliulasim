<?php

declare(strict_types=1);

const HU_ADANA_SLUG = 'hizliulasim-adana';
const HU_ADANA_JOB = 'hu_adana_sync_job';
const HU_ADANA_BATCH = 'hu_adana_sync_batch';
const HU_ADANA_MANUAL = 'hu_adana_manual_sync';

function hu_adana_storage_root(): string
{
    $uploads = wp_upload_dir(null, false);
    if (!empty($uploads['error']) || empty($uploads['basedir'])) {
        throw new RuntimeException('WordPress yükleme dizini bulunamadı.');
    }
    return rtrim($uploads['basedir'], '/\\') . '/' . HU_ADANA_SLUG;
}

function hu_adana_with_lock(callable $operation): void
{
    $root = hu_adana_storage_root();
    hu_adana_make_directory($root);
    $path = $root . '/.sync.lock';
    $lock = !is_link($path) ? fopen($path, 'c') : false;
    if ($lock === false) {
        throw new RuntimeException('Adana aktarım kilidi açılamadı.');
    }
    try {
        if (flock($lock, LOCK_EX | LOCK_NB)) {
            $operation($root);
        }
    } finally {
        fclose($lock);
    }
}

function hu_adana_job(): array
{
    $job = get_option(HU_ADANA_JOB, []);
    return is_array($job) ? $job : [];
}

function hu_adana_save_job(array $job): void
{
    $job['time'] = time();
    if (!update_option(HU_ADANA_JOB, $job, false) && hu_adana_job() !== $job) {
        throw new RuntimeException('Adana aktarım ilerlemesi kaydedilemedi.');
    }
}

function hu_adana_queue_batch(int $delay = 45): void
{
    if (!wp_next_scheduled(HU_ADANA_BATCH) && wp_schedule_single_event(time() + $delay, HU_ADANA_BATCH, [], true) !== true
        && !wp_next_scheduled(HU_ADANA_BATCH)) {
        throw new RuntimeException('Adana aktarımı WordPress zamanlayıcısına kaydedilemedi.');
    }
}

function hu_adana_process_batch(string $root, array &$job): void
{
    if (!$job['lines']) {
        $lines = hu_adana_catalog(hu_adana_request('buses'));
        $job['stopNames'] = hu_adana_stop_names(hu_adana_request('stops'));
        $job['lines'] = $lines;
    }
    $directory = $root . '/versions/' . $job['version'];
    hu_adana_make_directory($root . '/versions');
    hu_adana_make_directory($directory);
    hu_adana_make_directory($directory . '/lines');
    $deadline = microtime(true) + 10;
    $requests = 0;
    while ($job['cursor'] < count($job['lines']) && $requests < 10 && microtime(true) < $deadline) {
        $line = $job['lines'][$job['cursor']];
        $direction = $line['directions'][count($job['directions'])];
        $directions = $job['directions'];
        $directions[] = hu_adana_parse_direction(hu_adana_request('buses/' . $direction['id']), $direction, $job['stopNames']);
        $requests++;
        if (count($directions) === count($line['directions'])) {
            $details = $line;
            $details['directions'] = $directions;
            $job['hashes'][$line['code']] = hu_adana_write_json($directory . '/lines/' . $line['code'] . '.json', $details);
            $job['directions'] = [];
            $job['cursor']++;
        } else {
            $job['directions'] = $directions;
        }
        $job['attempts'] = 0;
        if ($requests < 10 && $job['cursor'] < count($job['lines'])) {
            usleep(250000);
        }
    }
    if ($job['cursor'] === count($job['lines'])) {
        hu_adana_publish($root, $directory, $job);
        $job['state'] = 'complete';
        hu_adana_prune_versions($root);
    }
}

function hu_adana_run_batch(): void
{
    hu_adana_with_lock(static function (string $root): void {
        $job = hu_adana_job();
        if (($job['state'] ?? '') !== 'running' || !hu_adana_is_version($job['version'] ?? null)) {
            return;
        }
        try {
            // Leave a scheduled continuation before contacting the source in case a worker is interrupted.
            hu_adana_queue_batch();
            if ((hu_adana_read_pointer($root, 'current')['version'] ?? '') === $job['version']) {
                $job['state'] = 'complete';
                $job['cursor'] = count($job['lines']);
            } else {
                hu_adana_process_batch($root, $job);
            }
            $job['error'] = '';
        } catch (Throwable $error) {
            $job['error'] = $error->getMessage();
            $job['attempts']++;
            if ($error->getCode() === 429 && $job['attempts'] < 3) {
                // Give the municipality a longer interval after a rate-limit response.
                wp_clear_scheduled_hook(HU_ADANA_BATCH);
                try {
                    hu_adana_queue_batch(180);
                } catch (RuntimeException $scheduleError) {
                    $job['error'] = $scheduleError->getMessage();
                }
            }
            if ($job['attempts'] >= 3 || !wp_next_scheduled(HU_ADANA_BATCH)) {
                $job['state'] = 'failed';
            }
        }
        if ($job['state'] !== 'running') {
            unset($job['stopNames']);
        }
        hu_adana_save_job($job);
        if ($job['state'] !== 'running') {
            wp_clear_scheduled_hook(HU_ADANA_BATCH);
        }
    });
}

function hu_adana_start_sync(): void
{
    try {
        hu_adana_with_lock(static function (): void {
            $job = hu_adana_job();
            if (($job['state'] ?? '') !== 'running' || !hu_adana_is_version($job['version'] ?? null)) {
                hu_adana_save_job([
                    'version' => 'adana-' . bin2hex(random_bytes(16)),
                    'state' => 'running', 'lines' => [], 'hashes' => [], 'directions' => [],
                    'cursor' => 0, 'attempts' => 0, 'error' => '',
                ]);
            }
            hu_adana_queue_batch(0);
        });
    } catch (Throwable $error) {
        hu_adana_save_job(array_replace(hu_adana_job(), ['state' => 'failed', 'error' => $error->getMessage()]));
    }
}

function hu_adana_register_weekly_source(array $sources): array
{
    $sources['adana'] = ['name' => 'Adana', 'start' => 'hu_adana_start_sync', 'status' => 'hu_adana_job'];
    return $sources;
}

function hu_adana_register_admin(): void
{
    add_menu_page('Adana Otobüs Hatları', 'Adana Otobüs Hatları', 'manage_options', HU_ADANA_SLUG,
        'hu_adana_admin_page', 'dashicons-location-alt');
}

function hu_adana_handle_admin(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('Bu işlem için yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_ADANA_MANUAL);
    hu_adana_start_sync();
    spawn_cron();
    wp_safe_redirect(admin_url('admin.php?page=' . HU_ADANA_SLUG));
    exit;
}

function hu_adana_admin_page(): void
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $job = hu_adana_job();
    $labels = ['running' => 'Sırada veya sürüyor', 'failed' => 'Başarısız', 'complete' => 'Tamamlandı'];
    $state = $job['state'] ?? '';
    $root = hu_adana_storage_root();
    $current = hu_adana_read_pointer($root, 'current');
    $modified = $current ? filemtime($root . '/current.json') : false;
    ?>
    <div class="wrap">
        <h1>Adana Otobüs Hatları</h1>
        <p>Adana Büyükşehir Belediyesi’nin tarifeleri, durakları ve güzergâhları haftalık otobüs göreviyle aktarılır.</p>
        <table class="widefat striped">
            <tbody>
            <tr><th scope="row">Durum</th><td><?php echo esc_html($labels[$state] ?? 'Henüz başlamadı'); ?></td></tr>
            <tr><th scope="row">İşlenen hat</th><td><?php echo esc_html(($job['cursor'] ?? 0) . ' / ' . count($job['lines'] ?? [])); ?></td></tr>
            <tr><th scope="row">Etkin veri paketi</th><td><code><?php echo esc_html($current['version'] ?? '—'); ?></code></td></tr>
            <tr><th scope="row">Son başarılı aktarım</th><td><?php echo esc_html($modified ? wp_date('d.m.Y H:i', $modified, new DateTimeZone('Europe/Istanbul')) : '—'); ?></td></tr>
            <?php if (!empty($job['error'])) : ?>
                <tr><th scope="row">Son hata</th><td><?php echo esc_html($job['error']); ?></td></tr>
            <?php endif; ?>
            </tbody>
        </table>
        <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
            <input type="hidden" name="action" value="<?php echo esc_attr(HU_ADANA_MANUAL); ?>">
            <?php wp_nonce_field(HU_ADANA_MANUAL); ?>
            <?php submit_button($state === 'running' ? 'Aktarımı sürdür' : 'Adana verisini güncelle'); ?>
        </form>
    </div>
    <?php
}
