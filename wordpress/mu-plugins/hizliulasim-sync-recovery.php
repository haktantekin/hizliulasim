<?php
/**
 * Plugin Name: Hızlı Ulaşım – Yarım kalan otobüs aktarımlarını sürdür
 * Description: Ankara ve İzmir için kaybolan işler ve yarıda kesilen aktarımlar kontrol edilir.
 * Version: 1.0.0
 */
declare(strict_types=1);

namespace HU\SyncRecovery;

defined('ABSPATH') || exit;

const EVENT = 'hu_check_bus_import_progress';
const RETRIES = 'hu_bus_recovery_';

add_filter('cron_schedules', static function (array $schedules): array {
    $schedules[EVENT] = ['interval' => 300, 'display' => 'Otobüs veri aktarımını kontrol et'];
    return $schedules;
});
add_action('init', static function (): void {
    if (!wp_next_scheduled(EVENT)) wp_schedule_event(time() + 60, EVENT, EVENT);
});
add_action(EVENT, __NAMESPACE__ . '\check_imports');
register_deactivation_hook(__FILE__, static function (): void { wp_clear_scheduled_hook(EVENT); });

// WP-Cron removes a single event before it runs. A lost worker must not strand a batch.
// Use the importer's non-blocking file lock before re-queuing, never the admin start action.
function recover(string $city, string $root, string $event, string $checkpoint, int $now): void
{
    if (wp_next_scheduled($event) || !is_dir($root) || is_link($root) || is_link($root . '/.sync.lock')) return;
    $lock = @fopen($root . '/.sync.lock', 'c');
    if (!$lock) return;
    try {
        if (!flock($lock, LOCK_EX | LOCK_NB) || wp_next_scheduled($event)) return;
        $key = RETRIES . $city;
        $state = get_option($key, []);
        // İzmir updates 'time' on every attempt. Only a successful import or a fresh
        // 12-hour source cycle should reset its retry budget.
        if (($state['checkpoint'] ?? null) !== $checkpoint || $now - ($state['since'] ?? 0) >= 43200) {
            $state = ['checkpoint' => $checkpoint, 'since' => $now, 'attempts' => 0, 'next' => 0];
        }
        if ($state['attempts'] >= 3 || $state['next'] > $now) return;
        $scheduled = wp_schedule_single_event($now + 10, $event, [], true);
        if ($scheduled !== true) return;
        $state['next'] = $now + [600, 1800, 3600][$state['attempts']];
        $state['attempts']++;
        update_option($key, $state, false);
    } finally {
        fclose($lock);
    }
}

function check_imports(): void
{
    $now = time();
    if (defined('HIZLIULASIM_EGO_BATCH') && function_exists('hizliulasim_ego_job') && function_exists('hizliulasim_ego_directory')) {
        $job = hizliulasim_ego_job();
        if (($job['status'] ?? '') === 'running' && !empty($job['version'])) {
            recover('ankara', hizliulasim_ego_directory(), HIZLIULASIM_EGO_BATCH,
                $job['version'] . ':' . (int) ($job['cursor'] ?? 0), $now);
        } else {
            delete_option(RETRIES . 'ankara');
        }
    }
    if (!defined('HU_ESHOT_STATUS') || !defined('HU_ESHOT_MANUAL') || !function_exists('hu_eshot_upload_directory')) return;
    $job = get_option(HU_ESHOT_STATUS, []);
    $state = $job['state'] ?? '';
    $age = $now - (int) ($job['time'] ?? 0);
    if ($state === 'complete') {
        delete_option(RETRIES . 'izmir');
    } elseif (in_array($state, ['running','failed'], true) && !empty($job['time']) && $age >= 600) {
        if (defined('HU_ESHOT_AUTO')) {
            $regular = wp_next_scheduled(HU_ESHOT_AUTO);
            if ($regular && $regular <= $now + 300) return;
        }
        try {
            $root = hu_eshot_upload_directory();
        } catch (\RuntimeException $error) {
            // The importer cannot work without uploads. Do not abort unrelated WP-Cron jobs.
            return;
        }
        recover('izmir', $root, HU_ESHOT_MANUAL, 'eshot', $now);
    }
}
