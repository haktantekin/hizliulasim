<?php

declare(strict_types=1);

function hu_adana_make_directory(string $path): void
{
    if (is_link($path) || !wp_mkdir_p($path)) {
        throw new RuntimeException('Adana veri dizini hazırlanamadı.');
    }
}

function hu_adana_write_json(string $path, array $value): string
{
    $bytes = json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $directory = dirname($path);
    $temporary = tempnam($directory, '.adana-');
    if ($temporary === false) {
        throw new RuntimeException('Adana geçici veri dosyası açılamadı.');
    }
    try {
        if (is_link($path) || realpath(dirname($temporary)) !== realpath($directory)
            || file_put_contents($temporary, $bytes, LOCK_EX) !== strlen($bytes)
            || !chmod($temporary, 0644) || !rename($temporary, $path)) {
            throw new RuntimeException('Adana veri dosyası kaydedilemedi.');
        }
    } finally {
        if (is_file($temporary)) {
            unlink($temporary);
        }
    }
    return hash('sha256', $bytes);
}

function hu_adana_is_version(mixed $value): bool
{
    return is_string($value) && preg_match('/\Aadana-[a-f0-9]{32}\z/', $value) === 1;
}

function hu_adana_file_matches(string $path, mixed $hash): bool
{
    return is_string($hash) && preg_match('/\A[a-f0-9]{64}\z/', $hash) === 1
        && !is_link($path) && is_file($path) && hash_file('sha256', $path) === $hash;
}

function hu_adana_read_pointer(string $root, string $slot, bool $verify = false): array
{
    $path = $root . '/' . $slot . '.json';
    if (!is_file($path) || is_link($path) || is_link($root . '/versions')) {
        return [];
    }
    $pointer = json_decode(file_get_contents($path, false, null, 0, 4096) ?: '', true);
    if (!is_array($pointer) || !hu_adana_is_version($pointer['version'] ?? null)) {
        return [];
    }
    $version = $pointer['version'];
    $directory = $root . '/versions/' . $version;
    $manifestPath = $directory . '/manifest.json';
    if (is_link($directory) || !hu_adana_file_matches($manifestPath, $pointer['manifestSha256'] ?? null)) {
        return [];
    }
    if (!$verify) {
        return $pointer;
    }
    $manifest = json_decode(file_get_contents($manifestPath, false, null, 0, 1048576) ?: '', true);
    if (($manifest['schemaVersion'] ?? null) !== 1 || ($manifest['version'] ?? null) !== $version
        || !hu_adana_file_matches($directory . '/directory.json', $manifest['directorySha256'] ?? null)
        || empty($manifest['lineSha256']) || !is_array($manifest['lineSha256']) || is_link($directory . '/lines')) {
        return [];
    }
    foreach ($manifest['lineSha256'] as $code => $hash) {
        if (!hu_adana_is_line_code((string) $code) || !hu_adana_file_matches($directory . '/lines/' . $code . '.json', $hash)) {
            return [];
        }
    }
    return $pointer;
}

function hu_adana_publish(string $root, string $directory, array $job): void
{
    if (!$job['lines'] || count($job['lines']) !== count($job['hashes'])) {
        throw new RuntimeException('Adana veri paketi eksik.');
    }
    $lines = [];
    foreach ($job['lines'] as $line) {
        $code = $line['code'];
        if (!hu_adana_file_matches($directory . '/lines/' . $code . '.json', $job['hashes'][$code] ?? null)) {
            throw new RuntimeException('Adana hat dosyası doğrulanamadı (' . $code . ').');
        }
        unset($line['directions']);
        $lines[] = $line;
    }
    $manifest = [
        'schemaVersion' => 1,
        'version' => $job['version'],
        'updatedAt' => gmdate(DATE_ATOM),
        'directorySha256' => hu_adana_write_json($directory . '/directory.json', $lines),
        'lineSha256' => (object) $job['hashes'],
    ];
    $pointer = [
        'version' => $job['version'],
        'manifestSha256' => hu_adana_write_json($directory . '/manifest.json', $manifest),
    ];
    $current = hu_adana_read_pointer($root, 'current', true);
    if ($current && $current['version'] !== $pointer['version']) {
        hu_adana_write_json($root . '/previous.json', $current);
    }
    hu_adana_write_json($root . '/current.json', $pointer);
}

function hu_adana_prune_versions(string $root): void
{
    $keep = [hu_adana_read_pointer($root, 'current')['version'] ?? '', hu_adana_read_pointer($root, 'previous')['version'] ?? ''];
    foreach (glob($root . '/versions/adana-*', GLOB_ONLYDIR) ?: [] as $directory) {
        $version = basename($directory);
        if (!hu_adana_is_version($version) || in_array($version, $keep, true) || is_link($directory)
            || is_link($directory . '/lines') || filemtime($directory) > time() - WEEK_IN_SECONDS) {
            continue;
        }
        foreach (glob($directory . '/lines/*.json') ?: [] as $line) {
            if (!is_link($line) && is_file($line) && hu_adana_is_line_code(pathinfo($line, PATHINFO_FILENAME))) {
                wp_delete_file($line);
            }
        }
        foreach (['manifest.json', 'directory.json'] as $file) {
            $path = $directory . '/' . $file;
            if (is_file($path) && !is_link($path)) {
                wp_delete_file($path);
            }
        }
        @rmdir($directory . '/lines');
        @rmdir($directory);
    }
}
