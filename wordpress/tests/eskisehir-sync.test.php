<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('MINUTE_IN_SECONDS', 60);
define('WEEK_IN_SECONDS', 604800);

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function wp_upload_dir(?string $time, bool $create): array
{
    return ['basedir' => $GLOBALS['testRoot']];
}

function wp_mkdir_p(string $path): bool
{
    return is_dir($path) || mkdir($path, 0755, true);
}

function get_option(string $name, mixed $default): mixed
{
    return $GLOBALS['testOptions'][$name] ?? $default;
}

function update_option(string $name, mixed $value, bool $autoload): bool
{
    $GLOBALS['testOptions'][$name] = $value;
    return true;
}

function wp_next_scheduled(string $hook): int|false
{
    return $GLOBALS['testSchedule'][$hook][0] ?? false;
}

function wp_schedule_single_event(int $time, string $hook, array $args, bool $wpError): bool
{
    $GLOBALS['testSchedule'][$hook] = [$time, null];
    return true;
}

function wp_schedule_event(int $time, string $period, string $hook): bool
{
    $GLOBALS['testSchedule'][$hook] = [$time, $period];
    return true;
}

function wp_clear_scheduled_hook(string $hook): void
{
    unset($GLOBALS['testSchedule'][$hook]);
}

function wp_delete_file(string $path): void
{
    unlink($path);
}

function hu_eskisehir_map_source(): string
{
    $GLOBALS['mapRequests']++;
    if ($GLOBALS['mapFailure'] ?? false) {
        throw new RuntimeException('Harita HTTP 503');
    }
    return 'municipal-map';
}

function hu_eskisehir_map_catalog(string $source): array
{
    return ['source' => $source];
}

function hu_eskisehir_line_maps(array $detail, array $catalog): array
{
    check($catalog['source'] === 'municipal-map', 'Every batch must use the verified passenger map');
    return $detail['color'] ? [['id' => $detail['id']]] : [];
}

function hizliulasim_eskisehir_source_page(?string $id = null): string
{
    if ($id !== null && $id === ($GLOBALS['testFailId'] ?? null)) {
        throw new RuntimeException('Belediye HTTP 503');
    }
    return $id ?? 'municipal-directory';
}

function hizliulasim_eskisehir_parse_directory(string $html): array
{
    if ($html === 'municipal-directory') {
        return $GLOBALS['testLines'];
    }
    check($html === $GLOBALS['testLines'][0]['id'], 'The same directory is also checked in the first detail');
    return $GLOBALS['testDetailLines'] ?? $GLOBALS['testLines'];
}

function hizliulasim_eskisehir_parse_detail(string $html, array $summary): array
{
    check($html === $summary['id'], 'Each municipal detail should be requested by ID');
    $GLOBALS['testDetailRequests'][] = $html;
    $time = $summary['slug'] === '11-kirmizi' ? '06:10' : '06:45';
    return $summary + [
        'updatedAt' => '2026-02-02',
        'notes' => ['Gece nöbeti'],
        'directions' => [
            ['id' => 'outbound', 'name' => 'Odunpazarı', 'route' => ['Alaeddin Caddesi'], 'schedules' => [
                ['label' => 'Hafta içi', 'departures' => [['time' => $time, 'note' => null]]],
            ]],
            ['id' => 'return', 'name' => 'Sazova', 'route' => ['Atatürk Bulvarı'], 'schedules' => [
                ['label' => 'Hafta içi', 'departures' => [['time' => '07:15', 'note' => null]]],
            ]],
        ],
    ];
}

require __DIR__ . '/../mu-plugins/hizliulasim-eskisehir/sync.php';

function fixture_line(string $id, string $code, string $slug, ?string $color): array
{
    return ['id' => $id, 'code' => $code, 'slug' => $slug, 'color' => $color, 'name' => 'Odunpazarı',
        'sourceUrl' => 'https://www.eskisehir.bel.tr/ulasim-hizmetleri-otobus-saatleri-dvm.php?otobus_hat_id=' . $id . '&menu_id=57'];
}

function run_queued_batch(): void
{
    wp_clear_scheduled_hook(HU_ESKISEHIR_BATCH);
    hu_eskisehir_run_batch();
}

function read_json(string $path): array
{
    return json_decode(file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
}

$GLOBALS['testRoot'] = sys_get_temp_dir() . '/hu-eskisehir-sync-' . bin2hex(random_bytes(8));
$GLOBALS['mapRequests'] = 0;
$GLOBALS['testLines'] = [fixture_line('14', '11', '11-kirmizi', 'Kırmızı'), fixture_line('15', '11', '11-siyah', 'Siyah')];
foreach (range(100, 109) as $id) {
    $GLOBALS['testLines'][] = fixture_line((string) $id, (string) $id, (string) $id, null);
}
try {
    hu_eskisehir_schedule();
    $schedule = $GLOBALS['testSchedule'][HU_ESKISEHIR_AUTO];
    hu_eskisehir_schedule();
    check($schedule === $GLOBALS['testSchedule'][HU_ESKISEHIR_AUTO] && $schedule[1] === 'daily', 'Daily update is scheduled once');

    hu_eskisehir_start_sync();
    $root = hu_eskisehir_storage_root();
    $firstJob = hu_eskisehir_job();
    check($firstJob['state'] === 'running' && $firstJob['cursor'] === 10, 'First batch must have a bounded number of source requests');
    check(!is_file($root . '/current.json') && wp_next_scheduled(HU_ESKISEHIR_BATCH) !== false, 'Partial package is queued and never public');
    run_queued_batch();
    $first = hu_eskisehir_read_pointer($root, 'current', true);
    check(($first['version'] ?? '') === $firstJob['version'] && hu_eskisehir_job()['state'] === 'complete', 'Complete package is published and verified');
    check(wp_next_scheduled(HU_ESKISEHIR_BATCH) === false, 'There is no leftover batch after publication');
    $firstPath = $root . '/versions/' . $first['version'];
    $manifest = read_json($firstPath . '/manifest.json');
    check($GLOBALS['mapRequests'] === 1 && !file_exists($firstPath . '/map-index.json'), 'One map download per job and no staging file after publication');
    check($manifest['mapLines'] === 2 && $manifest['mapRoutes'] === 2 && count($manifest['unmapped']) === 10, 'CMS reports unmapped lines separately');
    check(read_json($firstPath . '/lines/100.json')['mapRoutes'] === [], 'Unmapped lines keep timetable-only details');
    check(count($manifest['lineSha256']) === 12 && isset($manifest['lineSha256']['100']), 'The manifest includes every slug, including numeric filenames');
    $red = read_json($firstPath . '/lines/11-kirmizi.json');
    $black = read_json($firstPath . '/lines/11-siyah.json');
    check($red['id'] === '14' && $black['id'] === '15' && $red['code'] === $black['code'], 'Matching route numbers stay separate');
    check($red['mapRoutes'][0]['id'] === '14' && $black['mapRoutes'][0]['id'] === '15', 'Each line includes its own matching map');
    check($red['directions'][0]['schedules'][0]['departures'][0]['time'] === '06:10'
        && $black['directions'][0]['schedules'][0]['departures'][0]['time'] === '06:45', 'Independent timetables are published intact');

    $GLOBALS['mapFailure'] = true;
    hu_eskisehir_start_sync();
    run_queued_batch();
    run_queued_batch();
    check(hu_eskisehir_job()['state'] === 'failed' && hu_eskisehir_read_pointer($root, 'current', true) === $first,
        'A map outage must not replace the last complete package');
    unset($GLOBALS['mapFailure']);
    $GLOBALS['testFailId'] = '15';
    $GLOBALS['testDetailRequests'] = [];
    hu_eskisehir_start_sync();
    $failingJob = hu_eskisehir_job();
    check($failingJob['state'] === 'running' && $failingJob['cursor'] === 1 && $failingJob['attempts'] === 1, 'Transient failure preserves completed work and retries the current line');
    run_queued_batch();
    run_queued_batch();
    check(hu_eskisehir_job()['state'] === 'failed' && $GLOBALS['testDetailRequests'] === ['14'], 'Retries are bounded and do not fetch the previous line again');
    check(hu_eskisehir_read_pointer($root, 'current', true) === $first && !is_file($root . '/previous.json'), 'A failed update does not change the public pointers');

    unset($GLOBALS['testFailId']);
    hu_eskisehir_start_sync();
    run_queued_batch();
    $second = hu_eskisehir_read_pointer($root, 'current', true);
    check($second !== $first && hu_eskisehir_read_pointer($root, 'previous', true) === $first, 'A good replacement preserves the first complete version');

    $fullDirectory = $GLOBALS['testLines'];
    $GLOBALS['testDetailLines'] = $fullDirectory;
    $GLOBALS['testLines'] = [$fullDirectory[0]];
    hu_eskisehir_start_sync();
    run_queued_batch();
    run_queued_batch();
    check(hu_eskisehir_job()['state'] === 'failed' && hu_eskisehir_read_pointer($root, 'current', true) === $second,
        'A well-formed but incomplete directory cannot become the active package');
    unset($GLOBALS['testDetailLines']);
    $GLOBALS['testLines'] = $fullDirectory;

    $secondPath = $root . '/versions/' . $second['version'];
    file_put_contents($secondPath . '/lines/11-siyah.json', '{}');
    hu_eskisehir_start_sync();
    run_queued_batch();
    check(hu_eskisehir_read_pointer($root, 'previous', true) === $first, 'A corrupted current package cannot overwrite a verified fallback');

    $invalidLine = fixture_line('17', '11', '../outside', 'Siyah');
    array_unshift($GLOBALS['testLines'], $invalidLine);
    $GLOBALS['testDetailRequests'] = [];
    hu_eskisehir_start_sync();
    run_queued_batch();
    run_queued_batch();
    check($GLOBALS['testDetailRequests'] === [] && hu_eskisehir_job()['lines'] === [], 'An invalid catalogue is rejected on each attempt before requesting or storing any details');

    $GLOBALS['testLines'] = array_slice($fullDirectory, 0, 2);
    hu_eskisehir_start_sync();
    $reduced = hu_eskisehir_read_pointer($root, 'current', true);
    $reducedManifest = read_json($root . '/versions/' . $reduced['version'] . '/manifest.json');
    check(count($reducedManifest['lineSha256']) === 2, 'A consistent directory can remove routes without a hard-coded count threshold');
    echo "Eskişehir CMS schedule, bounded sync, separate variants, retries and atomic publication passed.\n";
} finally {
    if (is_dir($GLOBALS['testRoot'])) {
        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($GLOBALS['testRoot'], FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
        foreach ($files as $path) {
            $path->isDir() ? rmdir($path->getPathname()) : unlink($path->getPathname());
        }
        rmdir($GLOBALS['testRoot']);
    }
}
