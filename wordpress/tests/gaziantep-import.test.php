<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('HOUR_IN_SECONDS', 3600);
define('DAY_IN_SECONDS', 86400);

const GAZIANTEP_TEST_LATEST_URL = 'https://acikveri.gaziantep.bel.tr/dataset/gaziantep/resource/current/download/gtfs_11_2026.zip';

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
    if ($url === HU_GAZIANTEP_CATALOG) {
        return ['status' => 200, 'body' => json_encode(['success' => true, 'result' => ['resources' => [
            ['format' => 'ZIP', 'url' => GAZIANTEP_TEST_LATEST_URL, 'last_modified' => $GLOBALS['sourceDate'], 'size' => filesize($GLOBALS['zipPath'])],
            ['format' => 'ZIP', 'url' => 'https://acikveri.gaziantep.bel.tr/dataset/gaziantep/resource/older/download/gtfs_11_2025.zip', 'last_modified' => '2025-11-18T06:00:00', 'size' => 1200],
        ]]], JSON_THROW_ON_ERROR)];
    }
    check($url === GAZIANTEP_TEST_LATEST_URL && ($options['stream'] ?? false) && ($options['redirection'] ?? null) === 0,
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

require __DIR__ . '/../mu-plugins/hizliulasim-gaziantep.php';
hu_gaziantep_load_parser();
require __DIR__ . '/../mu-plugins/hizliulasim-eshot.php';

$directory = sys_get_temp_dir() . '/gaziantep-test-' . bin2hex(random_bytes(8));
mkdir($directory, 0700);
try {
    $zipPath = $directory . '/official.zip';
    $sourceDate = '2026-08-20T06:41:09';
    $downloadFails = false;
    $source = hu_gaziantep_register_weekly_source([])['gaziantep'];
    check(is_callable($source['start']) && is_callable($source['status']), 'Missing weekly callbacks.');
    check(!hu_gaziantep_line_code('../test') && hu_gaziantep_line_code('M15-1'), 'Unsafe route path.');
    $root = $directory . '/' . HU_GAZIANTEP_SLUG;

    $zip = new ZipArchive();
    $zip->open($zipPath, ZipArchive::CREATE);
    $zip->addFromString('calendar.txt', "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
        . "0,1,1,1,1,1,0,0,20170510,21000510\n1,0,0,0,0,0,1,0,20170510,21000510\n2,0,0,0,0,0,0,1,20170510,21000510\n");
    $stops = "stop_id,stop_name,stop_lat,stop_lon\n";
    for ($i = 1; $i <= 3000; ++$i) {
        $stops .= "$i,Durak $i,37.1,37.2\n";
    }
    $zip->addFromString('stops.txt', $stops);
    $zip->addFromString('shapes.txt', "shape_id,shape_pt_sequence,shape_pt_lon,shape_pt_lat\ns,2,37.25,37.15\ns,1,37.2,37.1\n");
    $routes = "route_id,route_short_name,route_long_name,route_type\n";
    $trips = "trip_id,route_id,service_id,direction_id,shape_id\n";
    $times = "trip_id,stop_id,stop_sequence,departure_time,arrival_time\n";
    for ($i = 1; $i <= 150; ++$i) {
        $type = match ($i) { 1 => 2, 2 => 0, default => 3 };
        $code = $i === 1 ? 'Gr01' : "B$i";
        $routes .= "$i,$code,Hat $i,$type\n";
        for ($j = 0; $j < 180; ++$j) {
            $day = intdiv($j, 60);
            $direction = $j % 2;
            $time = sprintf('0%d:%02d:00', 6 + $day, $j % 60);
            $trips .= "$i-$j,$i,$day,$direction,s\n";
            $times .= "$i-$j,2,2,09:00:00,\n$i-$j,1,1,$time,\n";
        }
    }
    $zip->addFromString('routes.txt', $routes);
    $zip->addFromString('trips.txt', $trips);
    $zip->addFromString('stop_times.txt', $times);
    $zip->close();

    $source['start']();
    $active = hu_gaziantep_read_bundle($root, 'current');
    check($active && $source['status']()['state'] === 'complete', 'Missing verified publication.');
    $path = $root . '/versions/' . $active['pointer']['version'];
    $line = json_decode(file_get_contents($path . '/lines/GR01.json'), true);
    check($line['mode'] === 'Gaziray' && $line['code'] === 'Gr01', 'Keep original mixed-case line codes.');
    $direction = $line['directions'][0];
    check($direction['stops'][0]['code'] === '1' && $direction['shape'][0] === [37.2, 37.1], 'Ordered route data.');
    check(array_column($direction['week'], 0) === ['06:00', '07:00', '08:00'], 'Incorrect service day.');
    hu_gaziantep_sync();
    check(hu_gaziantep_read_bundle($root, 'current') === $active && !file_exists($root . '/previous.json'), 'No-op publication.');
    $sourceDate = '2026-08-21T06:41:09';
    hu_gaziantep_sync();
    $second = hu_gaziantep_read_bundle($root, 'current');
    check($second && $second !== $active && hu_gaziantep_read_bundle($root, 'previous') === $active, 'Keep verified version.');
    $downloadFails = true;
    hu_gaziantep_sync();
    check(hu_gaziantep_status()['state'] === 'failed' && hu_gaziantep_read_bundle($root, 'current') === $second, 'HTTP 503.');
    $downloadFails = false;
    $sourceDate = '2026-08-20T06:41:09';
    hu_gaziantep_sync();
    check(hu_gaziantep_status()['state'] === 'failed' && hu_gaziantep_read_bundle($root, 'current') === $second, 'Source rollback.');
    $sourceDate = '2026-08-22T06:41:09';
    $zip->open($zipPath);
    $zip->deleteName('trips.txt');
    $zip->close();
    clearstatcache();
    hu_gaziantep_sync();
    check(hu_gaziantep_status()['state'] === 'failed' && hu_gaziantep_read_bundle($root, 'current') === $second, 'Incomplete ZIP.');
    echo "Gaziantep import checks passed.\n";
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
