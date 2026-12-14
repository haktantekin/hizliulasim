<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('HOUR_IN_SECONDS', 3600);

const KONYA_TEST_LATEST_URL = 'https://acikveri.konya.bel.tr/dataset/konya/resource/current/download/gtfs_11_2026.zip';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function wp_upload_dir(?string $time, bool $create): array
{
    return ['basedir' => $GLOBALS['directory']];
}

function get_temp_dir(): string
{
    return $GLOBALS['directory'];
}

function wp_raise_memory_limit(string $context): bool
{
    return false;
}

function wp_safe_remote_get(string $url, array $options): array
{
    if ($url === HU_KONYA_CATALOG) {
        return ['status' => 200, 'body' => json_encode(['success' => true, 'result' => ['resources' => [
            ['format' => 'ZIP', 'url' => KONYA_TEST_LATEST_URL, 'last_modified' => $GLOBALS['sourceDate'], 'size' => filesize($GLOBALS['zipPath'])],
            ['format' => 'ZIP', 'url' => 'https://acikveri.konya.bel.tr/dataset/konya/resource/older/download/gtfs_11_2025.zip', 'last_modified' => '2025-11-18T06:00:00', 'size' => 1200],
        ]]], JSON_THROW_ON_ERROR)];
    }
    check($url === KONYA_TEST_LATEST_URL && ($options['stream'] ?? false) && ($options['redirection'] ?? null) === 0,
        'The sync must stream the newest official archive.');
    if ($GLOBALS['downloadFails']) {
        return ['status' => 503, 'body' => ''];
    }
    copy($GLOBALS['zipPath'], $options['filename']);
    return ['status' => 200, 'body' => ''];
}

function is_wp_error(mixed $value): bool
{
    return false;
}

function wp_remote_retrieve_response_code(array $response): int
{
    return $response['status'];
}

function wp_remote_retrieve_body(array $response): string
{
    return $response['body'];
}

function update_option(string $name, mixed $value, bool $autoload): bool
{
    $GLOBALS['options'][$name] = $value;
    return true;
}

function get_option(string $name, mixed $default): mixed
{
    return $GLOBALS['options'][$name] ?? $default;
}

require __DIR__ . '/../mu-plugins/hizliulasim-konya.php';
hu_konya_load_parser();
require __DIR__ . '/../mu-plugins/hizliulasim-eshot.php';

$directory = sys_get_temp_dir() . '/konya-test-' . bin2hex(random_bytes(8));
mkdir($directory, 0700);
try {
    $zipPath = $directory . '/official.zip';
    $sourceDate = '2026-11-18T06:23:46.768982';
    $downloadFails = false;
    $today = (new DateTimeImmutable('today', new DateTimeZone('Europe/Istanbul')))->format('Y-m-d');
    $zip = new ZipArchive();
    check($zip->open($zipPath, ZipArchive::CREATE) === true, 'Fixture ZIP must open.');
    $zip->addFromString('calendar.txt', "service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday\nnormal,20200101,20991231,1,1,1,1,1,1,1\n");
    $zip->addFromString('routes.txt', "route_id,route_short_name,route_long_name,route_type\nroute,1-A,A - B,3\ncatalog,104-E,C - D,3\ntram,T1,Tramvay,0\n");
    $zip->addFromString('stops.txt', "stop_id,stop_name,stop_lat,stop_lon\n01,A,37.88,32.49\n02,B,37.86,32.51\n");
    $zip->addFromString('trips.txt', "trip_id,route_id,service_id,direction_id,shape_id\nout,route,normal,0,shared\nin,route,normal,1,shared\nrail,tram,normal,0,rail-shape\n");
    $zip->addFromString('stop_times.txt', "trip_id,stop_id,stop_sequence,departure_time,arrival_time\nout,01,1,08:00:00,08:00:00\nout,02,2,08:10:00,08:10:00\nin,02,1,25:20:00,25:20:00\nin,01,2,25:30:00,25:30:00\nrail,01,1,10:00:00,10:00:00\nrail,02,2,10:10:00,10:10:00\n");
    $zip->addFromString('shapes.txt', "shape_id,shape_pt_sequence,shape_pt_lon,shape_pt_lat\nshared,1,32.49,37.88\nshared,2,32.51,37.86\nshared,3,32.49,37.88\n");
    check($zip->close(), 'Fixture ZIP must close.');

    $cron = hu_konya_register_weekly_source(['izmir' => ['name' => 'İzmir']]);
    check(isset($cron['izmir']) && $cron['konya']['name'] === 'Konya' && is_callable($cron['konya']['start']), 'Konya registers without altering İzmir.');
    $cron['konya']['start']();
    $root = $directory . '/' . HU_KONYA_SLUG;
    $active = hu_konya_read_bundle($root, 'current');
    check($cron['konya']['status']()['state'] === 'complete' && $active, 'The cron callback must publish a verified package.');
    $manifest = $active['manifest'];
    check(array_keys($manifest['lineSha256']) === ['1-A', '104-E'], 'The tram is excluded and the catalog-only bus line is retained.');
    check($manifest['sourceUrl'] === KONYA_TEST_LATEST_URL && $manifest['sourceUpdatedAt'] === '2026-11-18T06:23:46+00:00', 'Only the latest official resource supplies source metadata.');
    $snapshot = $root . '/versions/' . $active['pointer']['version'];
    $line = json_decode(file_get_contents($snapshot . '/lines/1-A.json'), true, 32, JSON_THROW_ON_ERROR);
    [$out, $in] = $line['directions'];
    check($out['departures'][$today] === ['08:00'] && $in['departures'][$today] === ['25:20'], 'The cron preserves both directions and after-midnight service-day departures.');
    check($out['sharedShape'] && $in['sharedShape'] && $out['shape'] === [[32.49,37.88],[32.51,37.86],[32.49,37.88]], 'Keep the original route geometry and mark its shared shape.');
    check(array_column($in['stops'], 'code') === ['02', '01'], 'Preserve return stop order and leading zeroes.');
    $catalog = json_decode(file_get_contents($snapshot . '/lines/104-E.json'), true, 32, JSON_THROW_ON_ERROR);
    check($catalog['directions'] === [], 'An unscheduled route must not gain departure or geometry data.');

    hu_konya_sync();
    $second = hu_konya_read_bundle($root, 'current');
    check($second && $second !== $active && hu_konya_read_bundle($root, 'previous') === $active, 'Publishing retains the prior verified bundle.');
    $downloadFails = true;
    hu_konya_sync();
    check(hu_konya_status()['state'] === 'failed' && hu_konya_read_bundle($root, 'current') === $second, 'A download failure leaves active data in place.');
    $sourceDate = '2025-12-18T06:23:46';
    $downloadFails = false;
    hu_konya_sync();
    check(hu_konya_status()['state'] === 'failed' && hu_konya_read_bundle($root, 'current') === $second, 'A source rollback leaves active data in place.');
    echo "Konya import checks passed.\n";
} finally {
    $files = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($directory, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST,
    );
    foreach ($files as $file) {
        $file->isDir() ? rmdir($file->getPathname()) : unlink($file->getPathname());
    }
    rmdir($directory);
}
