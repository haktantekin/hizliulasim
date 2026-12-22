<?php

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/iett-source.php';

const HU_BUS_WEEKLY_IETT_BATCH = 'hu_bus_weekly_iett_batch';
// The existing full GTFS producer measured about 8.3 GB of staging space with the municipal feed.
const HU_BUS_WEEKLY_IETT_MIN_FREE_BYTES = 8_300_000_000;

add_action(HU_BUS_WEEKLY_IETT_BATCH, 'hu_bus_weekly_iett_run_batch');

function hu_bus_weekly_iett_load(): void
{
    if (!function_exists('hizliulasim_transit_storage_root')) {
        throw new RuntimeException('İETT veri aktarımı için Ulaşım Verisi modülü bulunamadı.');
    }

    // The theme loads these files only on admin requests. Cron needs the same producer and checkpoints.
    $directory = get_template_directory() . '/transit-data';
    foreach ([
        'source', 'iett-static-source', 'iett-static-materializer', 'snapshot-builder', 'publisher',
        'iett-static-publisher', 'iett-static-worker', 'sync-admin',
    ] as $module) {
        $path = $directory . '/' . $module . '.php';
        if (!is_readable($path)) {
            throw new RuntimeException('İETT veri aktarımı bileşeni eksik: ' . $module);
        }
        require_once $path;
    }

    if (!function_exists('hizliulasim_transit_sync_step') || !hizliulasim_iett_static_sync_enabled()) {
        throw new RuntimeException('İETT durak, saat ve güzergâh üreticisi kullanılamıyor.');
    }
}

function hu_bus_weekly_iett_with_lock(callable $operation): bool
{
    // Use the same persistent inode as the manual CMS producer and its CLI worker.
    $root = hizliulasim_transit_sync_work_root();
    if ($root === '' || is_link($root) || (!is_dir($root) && !@mkdir($root, 0700, true) && !is_dir($root))) {
        throw new RuntimeException('İETT geçici çalışma dizini hazırlanamadı.');
    }
    $permissions = @fileperms($root);
    if (PHP_OS_FAMILY !== 'Windows' && ($permissions === false || ($permissions & 0077) !== 0)) {
        throw new RuntimeException('İETT geçici çalışma dizini sahibine özel olmalıdır (0700).');
    }

    $lockPath = $root . '/.batch.lock';
    $lock = !is_link($lockPath) ? @fopen($lockPath, PHP_OS_FAMILY === 'Windows' ? 'c' : 'ce') : false;
    if (!is_resource($lock)) {
        throw new RuntimeException('İETT eşitleme kilidi açılamadı.');
    }
    try {
        if (!flock($lock, LOCK_EX | LOCK_NB)) {
            return false;
        }
        $operation($root, hizliulasim_transit_sync_job());
        return true;
    } finally {
        fclose($lock);
    }
}

function hu_bus_weekly_iett_queue(): void
{
    if (!wp_next_scheduled(HU_BUS_WEEKLY_IETT_BATCH)) {
        $result = wp_schedule_single_event(time() + 30, HU_BUS_WEEKLY_IETT_BATCH, [], true);
        if ($result instanceof WP_Error || $result === false) {
            throw new RuntimeException('İETT eşitlemesinin sonraki adımı zamanlanamadı.');
        }
    }
}

function hu_bus_weekly_iett_own_new_job(callable $operation): mixed
{
    // Set ownership in the same option write as job creation, including a restart after cleanup.
    $hook = 'pre_update_option_' . HIZLIULASIM_TRANSIT_SYNC_OPTION;
    $ownDiscovery = static function (array $job): array {
        if (($job['phase'] ?? '') === 'discover') {
            $job['busWeekly'] = true;
        }
        return $job;
    };
    add_filter($hook, $ownDiscovery);
    try {
        return $operation();
    } finally {
        remove_filter($hook, $ownDiscovery);
    }
}

function hu_bus_weekly_iett_start(): void
{
    hu_bus_weekly_iett_load();
    $started = hu_bus_weekly_iett_with_lock(static function (string $root, array $job): void {
        if (hizliulasim_transit_sync_active($job)) {
            if (($job['busWeekly'] ?? false) !== true) {
                throw new RuntimeException('CMS’de bir İETT eşitlemesi zaten çalışıyor.');
            }
            hu_bus_weekly_iett_queue();
            return;
        }

        // Confirm an event is durably queued before creating a job which depends on it.
        hu_bus_weekly_iett_queue();
        if (in_array($job['phase'] ?? '', ['complete', 'failed', 'cancelled'], true) && is_dir($root . '/' . $job['id'])) {
            $job['busWeekly'] = true;
            hizliulasim_transit_sync_finish($job, $job['phase'], null, true);
            return;
        }

        if (function_exists('wp_raise_memory_limit')) {
            wp_raise_memory_limit('cron');
        }
        if (function_exists('set_time_limit')) {
            @set_time_limit(120);
        }
        // Check that the actual shard writer can install a file on the private work volume.
        if (function_exists('hizliulasim_transit_write_gzip_json')) {
            $probe = $root . '/.write-check-' . bin2hex(random_bytes(12)) . '.json.gz';
            try {
                $written = hizliulasim_transit_write_gzip_json($probe, ['ok' => true]);
                if ($written instanceof WP_Error || !is_file($probe) || hash_file('sha256', $probe) !== $written['sha256']) {
                    throw new RuntimeException($written instanceof WP_Error ? $written->get_error_message() : 'İETT yazma denetimi başarısız.');
                }
            } finally {
                if (is_file($probe)) {
                    @unlink($probe);
                }
            }
        }
        // Only superseded versions can be archived. Maintenance never changes a live pointer.
        hu_bus_weekly_iett_maintenance();
        $network = hu_bus_weekly_iett_reusable_network($root);
        if ($network !== null) {
            hu_bus_weekly_iett_begin_bus($root, $network);
            return;
        }
        $freeBytes = @disk_free_space($root);
        if ($freeBytes !== false && $freeBytes < HU_BUS_WEEKLY_IETT_MIN_FREE_BYTES) {
            throw new RuntimeException('İETT verisinin hazırlanması için sunucuda en az 8,3 GB boş alan gerekiyor.');
        }

        // A changed resource still requires discovery and the full network builder.
        $error = hu_bus_weekly_iett_own_new_job(static fn() => hizliulasim_transit_sync_begin($root));
        if ($error instanceof WP_Error) {
            throw new RuntimeException($error->get_error_message());
        }
    });
    if (!$started) {
        throw new RuntimeException('İETT aktarım kilidi başka bir işlem tarafından kullanılıyor.');
    }
}

/** Give slow storage several small windows. Never block a publication on optional archival. */
function hu_bus_weekly_iett_maintenance(): bool
{
    if (!function_exists('hu_bus_weekly_archive')) {
        return false;
    }
    try {
        $pending = hu_bus_weekly_archive(12);
        update_option(HU_BUS_STORAGE_ACTION . '_error', '', false);
        return $pending;
    } catch (Throwable $error) {
        update_option(HU_BUS_STORAGE_ACTION . '_error', $error->getMessage(), false);
        return false;
    }
}

function hu_bus_weekly_iett_run_batch(): void
{
    try {
        hu_bus_weekly_iett_load();
        $deadline = hizliulasim_transit_sync_deadline();
        $locked = hu_bus_weekly_iett_with_lock(static function (string $root, array $job) use ($deadline): void {
            if (($job['busWeekly'] ?? false) !== true) {
                return;
            }
            if (!hizliulasim_transit_sync_active($job)) {
                // The final poll after a successful publication can compact the newly retired version.
                if (($job['phase'] ?? '') === 'complete' && (int) ($job['finishedAt'] ?? 0) > time() - 3600
                    && hu_bus_weekly_iett_maintenance()) {
                    hu_bus_weekly_iett_queue();
                }
                return;
            }
            // A PHP timeout or worker interruption still leaves the next poll scheduled.
            hu_bus_weekly_iett_queue();

            if ($job['phase'] === 'cleanup') {
                $error = hu_bus_weekly_iett_own_new_job(
                    static fn() => hizliulasim_transit_sync_cleanup_batch($root, $job, $deadline)
                );
                if ($error instanceof WP_Error) {
                    throw new RuntimeException($error->get_error_message());
                }
                return;
            }
            if ($deadline - microtime(true) < 1) {
                return;
            }

            $job['updatedAt'] = time();
            hizliulasim_transit_sync_save($job);
            try {
                $result = hizliulasim_transit_sync_step($job, $root . '/' . $job['id'], $deadline);
            } catch (Throwable $error) {
                $result = new WP_Error('hizliulasim_transit_sync_step', $error->getMessage());
            }

            if ($result instanceof WP_Error) {
                if ($result->get_error_code() !== 'hizliulasim_transit_source_deadline') {
                    hizliulasim_transit_sync_finish($job, 'failed', $result);
                }
                return;
            }
            if ($job['phase'] === 'complete') {
                $package = hizliulasim_iett_static_package_status($job);
                $expected = $job['id'] . '_stops_';
                $version = $package['iettStaticVersion'] ?? '';
                if (($job['iettStaticPhase'] ?? '') !== 'complete' || !str_starts_with($version, $expected)) {
                    hizliulasim_transit_sync_finish($job, 'failed', new WP_Error(
                        'hu_bus_weekly_iett_publication', 'Güncel İETT tarifesi ve durak paketinin yayımlandığı doğrulanamadı.'
                    ));
                    return;
                }
                hizliulasim_transit_sync_finish($job, 'complete');
                return;
            }
            hizliulasim_transit_sync_save($job);
        });
        if (!$locked) {
            hu_bus_weekly_iett_queue();
        }
    } catch (Throwable $error) {
        error_log('Hızlı Ulaşım İETT eşitlemesi: ' . $error->getMessage());
    }
}

function hu_bus_weekly_iett_status(): array
{
    try {
        hu_bus_weekly_iett_load();
        $job = hizliulasim_transit_sync_job();
        $package = hizliulasim_iett_static_package_status($job);
        $phase = $job['phase'] ?? null;
        return [
            'state' => hizliulasim_transit_sync_active($job) ? 'running' : ($phase ?? 'idle'),
            'phase' => $phase,
            'jobId' => $job['id'] ?? null,
            'updatedAt' => $job['updatedAt'] ?? null,
            'error' => $job['error']['message'] ?? null,
            'version' => $package['iettStaticVersion'] ?? null,
            'counts' => $package['iettStaticCounts'] ?? null,
            'verifiedNetwork' => $job['verifiedNetwork'] ?? null,
        ];
    } catch (Throwable $error) {
        return ['state' => 'failed', 'error' => $error->getMessage()];
    }
}
