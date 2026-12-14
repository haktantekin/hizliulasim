<?php

declare(strict_types=1);

define('ABSPATH', __DIR__);
define('WEEK_IN_SECONDS', 604800);

function verify(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function wp_mkdir_p(string $path): bool { return is_dir($path) || mkdir($path, 0777, true); }
function wp_upload_dir(mixed $time, bool $create): array { return ['basedir' => $GLOBALS['adanaTestRoot']]; }
function get_option(string $key, mixed $default = null): mixed { return $GLOBALS['adanaTestOptions'][$key] ?? $default; }
function update_option(string $key, mixed $value, mixed $autoload): bool { $GLOBALS['adanaTestOptions'][$key] = $value; return true; }
function wp_next_scheduled(string $hook): int|false { return $GLOBALS['adanaTestEvents'][$hook] ?? false; }
function wp_schedule_single_event(int $time, string $hook, array $args, bool $errors): bool { $GLOBALS['adanaTestEvents'][$hook] = $time; return true; }
function wp_clear_scheduled_hook(string $hook): void { unset($GLOBALS['adanaTestEvents'][$hook]); }
function wp_delete_file(string $path): void { unlink($path); }
function add_action(string $hook, string $action, int $priority = 10): void { $GLOBALS['adanaTestActions'][$hook] = $action; }
function add_filter(string $hook, string $action): void { $GLOBALS['adanaTestFilters'][$hook] = $action; }
function is_wp_error(mixed $value): bool { return false; }
function wp_remote_retrieve_response_code(array $response): int { return $response['status']; }
function wp_remote_retrieve_body(array $response): string { return $response['body']; }

function wp_safe_remote_get(string $url, array $options): array
{
    verify($url === HU_ADANA_SOURCE . '/api/stops' && $options['redirection'] === 0, 'Only query the known municipal stop endpoint.');
    return ['status' => 200, 'body' => json_encode($GLOBALS['adanaTestStops'], JSON_THROW_ON_ERROR)];
}

function wp_safe_remote_post(string $url, array $options): array
{
    verify($options['headers']['Content-Length'] === '0' && $options['redirection'] === 0, 'Use the public read-only empty POST.');
    if ($url === HU_ADANA_SOURCE . '/api/buses') {
        return ['status' => 200, 'body' => json_encode($GLOBALS['adanaTestCatalog'], JSON_THROW_ON_ERROR)];
    }
    $id = basename($url);
    verify($url === HU_ADANA_SOURCE . '/api/buses/' . $id && isset($GLOBALS['adanaTestDetails'][$id]), 'Only access source catalog direction IDs.');
    $status = $GLOBALS['adanaTestFailure'][$id] ?? 200;
    return ['status' => $status, 'body' => json_encode($GLOBALS['adanaTestDetails'][$id], JSON_THROW_ON_ERROR)];
}

function runAdanaBatch(): void
{
    verify(wp_next_scheduled(HU_ADANA_BATCH) !== false, 'A continuation must be scheduled before running a batch.');
    wp_clear_scheduled_hook(HU_ADANA_BATCH);
    ($GLOBALS['adanaTestActions'][HU_ADANA_BATCH])();
}

require __DIR__ . '/../mu-plugins/hizliulasim-adana.php';

$adanaTestRoot = sys_get_temp_dir() . '/adana-import-' . bin2hex(random_bytes(8));
verify(mkdir($adanaTestRoot, 0700), 'Test directory must be created.');
try {
    $record = ['active' => '1', 'isDeleted' => '0', 'vehicleType' => '0', 'displayRouteCode' => 114, 'firstStopId' => '300', 'direction' => 'False'];
    $a = ['id' => 21, 'routeCode' => '00114', 'name' => '114 A - OPTİMUM - REAL'] + $record;
    $b = ['id' => 333, 'routeCode' => '00206', 'name' => '114 B - OPTİMUM - REAL'] + $record;
    $inactive = ['active' => '0', 'id' => 40, 'displayRouteCode' => 999, 'routeCode' => '00999', 'name' => 'Kapalı hat'] + $record;
    $adanaTestCatalog = [$a, $b, $inactive];
    $adanaTestStops = [
        ['id' => 300, 'name' => 'Optimum', 'isDeleted' => '0'],
        ['id' => 301, 'name' => 'Real', 'isDeleted' => '0'],
        ['id' => 302, 'name' => 'Başka Peron', 'isDeleted' => '0'],
    ];
    $aTrip = ['busId' => '21', 'passTime' => '07:30:00', 'stopId' => '300', 'isDeleted' => '0'];
    $bTrip = ['busId' => '333', 'passTime' => '07:45:00', 'stopId' => '300', 'isDeleted' => '0'];
    $adanaTestDetails = [
        '21' => $a + [
            'stopTimes' => [
                'weekday' => [
                    ['backColorHex' => '00C000', 'colorEndDate' => '2027-01-01 00:00:00.000'] + $aTrip,
                    ['stopId' => '302', 'backColorHex' => 'FFFFFF'] + $aTrip,
                    ['isDeleted' => '1', 'passTime' => '07:55:00'] + $aTrip,
                ], 'saturday' => [], 'sunday' => null,
            ],
            'stops_bus' => [
                ['Id' => 301, 'Name' => 'Real', 'Lat' => '37.02', 'Lon' => '35.31', 'SeqNo' => 2],
                ['Id' => 300, 'Name' => 'Optimum', 'Lat' => '36.98', 'Lon' => '35.34', 'SeqNo' => 1],
            ],
            'point_bus' => [['Lat' => '37.02', 'Lon' => '35.31', 'SeqNo' => 1], ['Lat' => '36.98', 'Lon' => '35.34', 'SeqNo' => 0]],
            'attention' => ['title' => 'Ek servis', 'description' => "Yeşil renk.\n07:30 Optimum'dan.", 'startTime' => '2026-09-14 00:00:00.000', 'finishTime' => '2027-01-01 00:00:00.000'],
        ],
        '333' => $b + ['stopTimes' => ['weekday' => [$bTrip], 'saturday' => [], 'sunday' => []], 'stops_bus' => [], 'point_bus' => null],
    ];
    $sources = ($adanaTestFilters['hu_bus_weekly_sources'])(['konya' => ['name' => 'Konya']]);
    verify(isset($sources['konya']) && $sources['adana']['name'] === 'Adana', 'Adana must join the weekly task without replacing other providers.');
    $sources['adana']['start']();
    $root = hu_adana_storage_root();
    verify(!is_file($root . '/current.json') && $sources['adana']['status']()['state'] === 'running', 'An unfinished job cannot publish a pointer.');
    runAdanaBatch();
    $first = hu_adana_read_pointer($root, 'current', true);
    verify($sources['adana']['status']()['state'] === 'complete' && $first && !wp_next_scheduled(HU_ADANA_BATCH), 'A complete batch publishes and clears its continuation.');
    $directory = $root . '/versions/' . $first['version'];
    $getJson = static fn (string $file): array => json_decode(file_get_contents($directory . '/' . $file), true, 32, JSON_THROW_ON_ERROR);
    verify(array_column($getJson('directory.json'), 'code') === ['114-A', '114-B'], 'Published variants are distinct and inactive records are excluded.');
    $direction = $getJson('lines/114-A.json')['directions'][0];
    verify($direction['shape'] === [[35.34, 36.98], [35.31, 37.02]] && array_column($direction['stops'], 'code') === ['300', '301'], 'Published geometry and stops follow the real direction sequence.');
    $departures = $direction['schedules']['weekday'];
    verify(count($departures) === 2 && $departures[0]['color'] === '#00C000' && $departures[0]['colorEndsAt'] === '2027-01-01T00:00:00+03:00'
        && str_contains($departures[1]['note'], 'Başka Peron') && !isset($departures[1]['color']), 'Keep simultaneous departures at different stops, with original special colour and validity.');
    verify($direction['notice']['startsAt'] === '2026-09-14T00:00:00+03:00' && $direction['schedules']['sunday'] === [], 'Retain notice dates independently of the real day groups.');
    verify($getJson('lines/114-B.json')['directions'][0]['shape'] === [], 'Missing official geometry stays empty.');

    $adanaTestFailure['333'] = 429;
    $sources['adana']['start']();
    runAdanaBatch();
    verify(wp_next_scheduled(HU_ADANA_BATCH) >= time() + 170, 'A rate-limited API response must back off.');
    runAdanaBatch();
    runAdanaBatch();
    verify(hu_adana_job()['state'] === 'failed' && hu_adana_read_pointer($root, 'current', true) === $first,
        'Failed detail refreshes cannot replace the existing verified package.');
    unset($adanaTestFailure['333']);
    $sources['adana']['start']();
    runAdanaBatch();
    verify(hu_adana_read_pointer($root, 'previous', true) === $first && hu_adana_read_pointer($root, 'current', true) !== $first,
        'The next successful import retains the last verified package as a fallback.');
} finally {
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($adanaTestRoot, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($iterator as $file) {
        $file->isDir() ? rmdir($file->getPathname()) : unlink($file->getPathname());
    }
    rmdir($adanaTestRoot);
}

echo "Adana import checks passed.\n";
