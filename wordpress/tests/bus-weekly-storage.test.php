<?php

declare(strict_types=1);

define('ABSPATH', __DIR__);
function add_action(string $hook, callable $callback): void {}
function get_option(string $name, mixed $default): mixed { return $GLOBALS['options'][$name] ?? $default; }
function update_option(string $name, mixed $value, bool $autoload): void { $GLOBALS['options'][$name] = $value; }
function hizliulasim_transit_read_pointer(string $root, string $slot): array { return $GLOBALS['pointers'][$slot]; }
function hizliulasim_transit_validate_pointer(array $pointer): array { return $pointer; }
function hizliulasim_transit_validate_manifest(array $manifest): array { return $manifest; }
function check(bool $ok): void { if (!$ok) throw new RuntimeException('Unexpected immutable file result.'); }
require __DIR__ . '/../mu-plugins/hizliulasim-bus-weekly/iett-storage.php';


const DAY_IN_SECONDS = 86400;
function hizliulasim_iett_static_read_pointer(string $root, string $slot): ?array { return $GLOBALS['pointers'][$slot] ?? null; }
function hizliulasim_iett_static_validate_pointer(array $p): array { return $p; }
function hizliulasim_iett_static_validate_manifest(array $m): array { return $m; }

$root = sys_get_temp_dir() . '/hu-archive-' . bin2hex(random_bytes(8));
$files = ['lines/one.json.gz' => 'one', 'lines/two.json.gz' => 'two'];
try {
    foreach (['live', 'previous', 'old', 'recent'] as $version) {
        $dir = $root . '/versions/' . $version;
        mkdir($dir . '/lines', 0700, true);
        $metadata = [];
        foreach ($files as $file => $value) {
            $metadata[$file] = ['bytes' => strlen($value), 'sha256' => hash('sha256', $value)];
            file_put_contents($dir . '/' . $file, $value);
        }
        $bytes = json_encode(['version' => $version, 'files' => $metadata], JSON_THROW_ON_ERROR);
        file_put_contents($dir . '/manifest.json', $bytes);
        if ($version !== 'recent') touch($dir . '/manifest.json', time() - 3 * DAY_IN_SECONDS);
        $records[$version] = ['version' => $version, 'manifestSha256' => hash('sha256', $bytes)];
    }
    $pointers = ['current' => $records['live']];
    $old = $root . '/versions/old';
    $first = $old . '/lines/one.json.gz';
    hu_bus_archive_old($root, true, microtime(true) + 5);
    check(is_file($first));
    $pointers['previous'] = $records['previous'];
    hu_bus_archive_old($root, true, microtime(true) - 1);
    check(is_file($first));
    file_put_contents($first, 'bad');
    try {
        hu_bus_archive_old($root, true, microtime(true) + 5);
        throw new LogicException('Damaged input must fail archive verification.');
    } catch (RuntimeException $error) {
        check(is_file($first) && is_file($old . '/lines/two.json.gz'));
    }
    file_put_contents($first, 'one');
    $archive = $root . '/archives/old/0000.zip';
    $entries = ['manifest.json' => ['bytes' => filesize($old . '/manifest.json'), 'sha256' => $records['old']['manifestSha256']]] + $metadata;
    file_put_contents($archive, 'corrupt');
    try {
        hu_bus_archive_part($old, $archive, $entries);
        throw new LogicException('A broken archive must not displace an original.');
    } catch (RuntimeException $error) {
        check(is_file($first));
    }
    unlink($archive);
    hu_bus_archive_part($old, $archive, $entries);
    check(!file_exists($first));
    file_put_contents($first, 'one');
    hu_bus_archive_old($root, true, microtime(true) + 5);
    hu_bus_verify_archive($archive, $entries);
    check(!file_exists($old));
    foreach (['live', 'previous', 'recent'] as $protected) {
        check(file_get_contents($root . '/versions/' . $protected . '/lines/one.json.gz') === 'one');
    }
    check(count(iterator_to_array(hu_bus_archive_groups(array_fill(0, 1001, ['bytes' => 100])))) === 2);
    echo "Weekly archive integrity, interruption and retention checks passed.\n";
} finally {
    $tree = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($tree as $item) {
        $item->isDir() ? rmdir($item->getPathname()) : unlink($item->getPathname());
    }
    rmdir($root);
}
