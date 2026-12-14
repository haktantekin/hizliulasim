<?php

declare(strict_types=1);

define('ABSPATH', __DIR__);
const HIZLIULASIM_TRANSIT_SYNC_OPTION = 'test_transit_sync';

final class WP_Error
{
    public function __construct(private string $code, private string $message) {}
    public function get_error_code(): string { return $this->code; }
    public function get_error_message(): string { return $this->message; }
}

$root = sys_get_temp_dir() . '/hu-iett-cron-test-' . bin2hex(random_bytes(6));
$moduleNames = ['source', 'iett-static-source', 'iett-static-materializer', 'snapshot-builder', 'publisher',
    'iett-static-publisher', 'iett-static-worker', 'sync-admin'];
mkdir($root . '/transit-data', 0700, true);
foreach ($moduleNames as $module) {
    file_put_contents($root . '/transit-data/' . $module . '.php', '<?php');
}

$job = [];
$events = [];
$filters = [];
$actions = [];
$sourceResult = true;
$publishedVersion = null;
$startCount = 0;

function add_action(string $hook, callable $callback): void { $GLOBALS['actions'][$hook] = $callback; }
function add_filter(string $hook, callable $callback): void { $GLOBALS['filters'][$hook] = $callback; }
function remove_filter(string $hook, callable $callback): void { unset($GLOBALS['filters'][$hook]); }
function wp_next_scheduled(string $hook): int|false { return $GLOBALS['events'][$hook] ?? false; }
function wp_schedule_single_event(int $at, string $hook, array $args, bool $returnError): bool
{
    $GLOBALS['events'][$hook] = $at;
    return true;
}

function get_template_directory(): string { return $GLOBALS['root']; }
function hizliulasim_transit_storage_root(): string { return $GLOBALS['root']; }
function hizliulasim_iett_static_sync_enabled(): bool { return true; }
function hizliulasim_transit_sync_work_root(): string { return $GLOBALS['root'] . '/work'; }
function hizliulasim_transit_sync_job(): array { return $GLOBALS['job']; }
function hizliulasim_transit_sync_active(array $job): bool
{
    return in_array($job['phase'] ?? '', ['discover', 'iett_static', 'cleanup'], true);
}
function hizliulasim_transit_sync_deadline(): float { return microtime(true) + 15; }
function hizliulasim_transit_sync_save(array $job): void
{
    $filter = $GLOBALS['filters']['pre_update_option_' . HIZLIULASIM_TRANSIT_SYNC_OPTION] ?? null;
    $GLOBALS['job'] = $filter ? $filter($job) : $job;
}
function hizliulasim_transit_sync_begin(string $root): ?WP_Error
{
    test_expect(wp_next_scheduled(HU_BUS_WEEKLY_IETT_BATCH) !== false, 'The continuation is scheduled before starting a job.');
    $sequence = ++$GLOBALS['startCount'];
    hizliulasim_transit_sync_save(['id' => 'job-' . $sequence, 'phase' => 'discover', 'updatedAt' => time()]);
    return null;
}
function hizliulasim_iett_static_package_status(array $job): array
{
    return ['iettStaticVersion' => $GLOBALS['publishedVersion'], 'iettStaticCounts' => ['lines' => 779]];
}
function hizliulasim_transit_sync_finish(array $job, string $outcome, ?WP_Error $error = null, bool $restart = false): void
{
    $job['phase'] = 'cleanup';
    $job['outcome'] = $outcome;
    $job['restartAfterCleanup'] = $restart;
    $job['error'] = $error ? ['message' => $error->get_error_message()] : null;
    hizliulasim_transit_sync_save($job);
}
function hizliulasim_transit_sync_cleanup_batch(string $root, array $job, float $deadline): ?WP_Error
{
    if ($job['restartAfterCleanup']) {
        return hizliulasim_transit_sync_begin($root);
    }
    $job['phase'] = $job['outcome'];
    hizliulasim_transit_sync_save($job);
    return null;
}
function hizliulasim_transit_sync_step(array &$job, string $directory, float $deadline): true|WP_Error
{
    test_expect(wp_next_scheduled(HU_BUS_WEEKLY_IETT_BATCH) !== false, 'The next poll survives a failed process.');
    if ($GLOBALS['sourceResult'] instanceof WP_Error) {
        return $GLOBALS['sourceResult'];
    }
    if ($job['phase'] === 'discover') {
        $job['phase'] = 'iett_static';
    } else {
        $job['phase'] = 'complete';
        $job['iettStaticPhase'] = 'complete';
    }
    return true;
}

function test_expect(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function tick_iett_batch(): void
{
    unset($GLOBALS['events'][HU_BUS_WEEKLY_IETT_BATCH]);
    $GLOBALS['actions'][HU_BUS_WEEKLY_IETT_BATCH]();
}

require __DIR__ . '/../mu-plugins/hizliulasim-bus-weekly/iett.php';

try {
    $job = ['id' => 'manual-job', 'phase' => 'discover'];
    try {
        hu_bus_weekly_iett_start();
        throw new LogicException('An existing manual job must be left alone.');
    } catch (RuntimeException $error) {
        test_expect(str_contains($error->getMessage(), 'zaten çalışıyor'), 'A manual job reports busy.');
        test_expect($job['id'] === 'manual-job' && $events === [], 'The manual job and cron queue are unchanged.');
    }

    $job = [];
    hu_bus_weekly_iett_start();
    hu_bus_weekly_iett_start();
    test_expect($startCount === 1 && $job['busWeekly'] === true, 'Starting twice resumes the same owned job.');
    test_expect($filters === [], 'Job ownership does not leak into subsequent manual jobs.');
    $publishedVersion = 'job-0_stops_previous';
    tick_iett_batch();
    test_expect($job['phase'] === 'iett_static', 'Source preparation proceeds to static package generation.');
    tick_iett_batch();
    tick_iett_batch();
    test_expect(hu_bus_weekly_iett_status()['state'] === 'failed', 'A stale package cannot count as a weekly publication.');
    test_expect(hu_bus_weekly_iett_status()['version'] === $publishedVersion, 'The previous package remains available.');

    hu_bus_weekly_iett_start();
    $sourceResult = new WP_Error('hizliulasim_transit_source_deadline', 'Source request reached a time budget.');
    tick_iett_batch();
    test_expect($job['phase'] === 'discover' && count($events) === 1, 'A source deadline waits for the next poll.');
    $sourceResult = true;
    tick_iett_batch();
    $publishedVersion = 'job-2_stops_verified';
    tick_iett_batch();
    tick_iett_batch();
    test_expect(hu_bus_weekly_iett_status()['state'] === 'complete', 'A matching IETT package completes the job.');
    tick_iett_batch();
    test_expect($events === [], 'A terminal job schedules no further polls.');
    echo "IETT weekly cron tests passed.\n";
} finally {
    foreach ($moduleNames as $module) {
        unlink($root . '/transit-data/' . $module . '.php');
    }
    unlink($root . '/work/.batch.lock');
    rmdir($root . '/work');
    rmdir($root . '/transit-data');
    rmdir($root);
}
