<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('HOUR_IN_SECONDS', 3600);

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function wp_upload_dir(?string $time, bool $create): array
{
    return ['basedir' => $GLOBALS['testDirectory']];
}

function get_temp_dir(): string
{
    return $GLOBALS['testDirectory'];
}

function wp_raise_memory_limit(string $context): bool
{
    return false;
}

function wp_safe_remote_get(string $url, array $options): array
{
    if ($url === HU_ESHOT_LINES) {
        if (!empty($GLOBALS['eshotTestLineApiUnavailable'])) {
            return ['status' => 503, 'body' => ''];
        }
        return ['status' => 200, 'body' => json_encode([
            'Data' => [['HatNo' => '72', 'HatAdi' => 'İşçievleri – Konak', 'HatBaslangic' => 'İşçievleri', 'HatBitis' => 'Konak']],
            'DataKayitSayisi' => 1,
        ], JSON_THROW_ON_ERROR)];
    }
    check($url === HU_ESHOT_FEED && ($options['stream'] ?? null) === true, 'Sync must stream the official ZIP URL');
    copy($GLOBALS['nextFeed'], $options['filename']);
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

function zip_fixture(string $path, DateTimeImmutable $today, bool $corrupt = false): void
{
    $zip = new ZipArchive();
    check($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) === true, 'Fixture must open');
    $date = $today->format('Ymd');
    $tomorrow = $today->modify('+1 day')->format('Ymd');
    $end = $today->modify('+20 days')->format('Ymd');
    $zip->addFromString('GtfsFiles/calendar.txt',
        "service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday\n"
        . "normal,{$date},{$end},1,1,1,1,1,1,1\n");
    $zip->addFromString('GtfsFiles/calendar_dates.txt',
        "service_id,date,exception_type\nnormal,{$tomorrow},2\nreplacement,{$tomorrow},1\n");
    $zip->addFromString('GtfsFiles/routes.txt', "route_id,route_short_name,route_long_name,route_type\n1,72,İşçievleri – Konak,3\n");
    $zip->addFromString('GtfsFiles/stops.txt',
        "stop_id,stop_name,stop_lat,stop_lon\n01001,Başlangıç,38.40,27.10\n01002,Orta,38.42,27.11\n01003,Varış,38.45,27.12\n");
    $zip->addFromString('GtfsFiles/trips.txt',
        "trip_id,route_id,service_id,direction_id,shape_id\na,1,normal,0,out\nb,1,replacement,0,out\nc,1,normal,1,in\n");
    $zip->addFromString('GtfsFiles/stop_times.txt',
        "trip_id,stop_id,stop_sequence,departure_time,arrival_time\n"
        . "a,01002,20,07:06:00,07:05:00\na,01001,10,07:00:00,07:00:00\na,01003,30,07:10:00,07:10:00\n"
        . "b,01001,10,25:05:00,25:05:00\nb,01002,20,25:09:00,25:09:00\nb,01003,30,25:15:00,25:15:00\n"
        . "c,01003,10,14:30:00,14:30:00\nc,01001,20,14:55:00,14:55:00\n");
    $zip->addFromString('GtfsFiles/shapes.txt',
        "shape_id,shape_pt_sequence,shape_pt_lon,shape_pt_lat\nout,20,27.12,38.45\nout,10,27.10,38.40\nin,10,27.12,38.45\n"
        . ($corrupt ? 'in,20,not-a-coordinate,38.4' : 'in,20,27.10,38.40') . "\n");
    check($zip->close(), 'Fixture ZIP must close');
}

require __DIR__ . '/../mu-plugins/hizliulasim-eshot.php';

$testDirectory = sys_get_temp_dir() . '/eshot-test-' . bin2hex(random_bytes(8));
mkdir($testDirectory, 0700);
try {
    $today = new DateTimeImmutable('today', new DateTimeZone('Europe/Istanbul'));
    $day = $today->format('Y-m-d');
    $nextDay = $today->modify('+1 day')->format('Y-m-d');
    $sampleFeed = $testDirectory . '/valid.zip';
    $badFeed = $testDirectory . '/corrupt.zip';
    zip_fixture($sampleFeed, $today);
    zip_fixture($badFeed, $today, true);
    $nextFeed = $sampleFeed;
    hu_eshot_sync();
    $root = $testDirectory . '/' . HU_ESHOT_SLUG;
    $pointer = hu_eshot_read_pointer($root, 'current');
    check($options[HU_ESHOT_STATUS]['state'] === 'complete' && $pointer, 'A complete revision must publish');
    $snapshot = $root . '/versions/' . $pointer['version'];
    $manifest = json_decode(file_get_contents($snapshot . '/manifest.json'), true, 32, JSON_THROW_ON_ERROR);
    $linePath = $snapshot . '/lines/72.json';
    $line = json_decode(file_get_contents($linePath), true, 32, JSON_THROW_ON_ERROR);
    [$out, $in] = $line['directions'];
    check($manifest['serviceStart'] === $day && count($out['departures']) === 14, 'Build uses fourteen Istanbul dates');
    check($manifest['lineSha256'][72] === hash_file('sha256', $linePath), 'Manifest authenticates the line file');
    check($line['origin'] === 'İşçievleri', 'The official line API supplies the origin');
    check(array_column($out['stops'], 'code') === ['01001', '01002', '01003'], 'Stop sequence is respected and leading zeros are preserved');
    check($out['shape'] === [[27.1, 38.4], [27.12, 38.45]], 'Shape coordinates are longitude-first with source order respected');
    check($out['departures'][$day] === ['07:00'] && $out['departures'][$nextDay] === ['25:05'] && $in['departures'][$nextDay] === [], 'Service additions and removals preserve overnight times');
    hu_eshot_sync();
    $second = hu_eshot_read_pointer($root, 'current');
    check($second && $second !== $pointer && hu_eshot_read_pointer($root, 'previous') === $pointer, 'Publishing preserves the prior verified revision');
    $nextFeed = $badFeed;
    hu_eshot_sync();
    check($options[HU_ESHOT_STATUS]['state'] === 'failed', 'Invalid geometry must reject a refresh');
    check(hu_eshot_read_pointer($root, 'current') === $second, 'Rejected refresh preserves the active bundle');
    check(count(glob($root . '/versions/*', GLOB_ONLYDIR)) === 2, 'Invalid bundle must not leave a published revision');
    $nextFeed = $sampleFeed;
    $eshotTestLineApiUnavailable = true;
    hu_eshot_sync();
    $degraded = hu_eshot_read_pointer($root, 'current');
    check($degraded && $degraded !== $second && $options[HU_ESHOT_STATUS]['state'] === 'complete', 'GTFS alone can publish the schedule');
    check($options[HU_ESHOT_STATUS]['usedGtfsLineNames'] === true, 'The CMS reports the metadata fallback');
    echo "ESHOT import checks passed.\n";
} finally {
    $files = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($testDirectory, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($files as $file) {
        $file->isDir() ? rmdir($file->getPathname()) : unlink($file->getPathname());
    }
    rmdir($testDirectory);
}
