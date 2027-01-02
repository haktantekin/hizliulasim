<?php
declare(strict_types=1);

use function HU\WalkReports\{decide, decisions, report};

define('ABSPATH', __DIR__ . '/');
define('HU_WALK_REPORT_DIR', sys_get_temp_dir() . '/hu-steps-' . bin2hex(random_bytes(8)));

function add_action(string $name, callable $callback): void {}
function wp_get_environment_type(): string { return 'local'; }
function wp_normalize_path(string $path): string { return str_replace('\\', '/', $path); }
function trailingslashit(string $path): string { return rtrim($path, '/') . '/'; }
function check(bool $condition, string $message): void {
    if (!$condition) throw new RuntimeException($message);
}

require __DIR__ . '/../plugins/hizliulasim-walk-reports/hizliulasim-walk-reports.php';

$dir = HU_WALK_REPORT_DIR;
$id = 'a8a7677f-e7c3-479d-81f0-d58122717cd8';
$file = "$dir/pending/$id.json";
$entry = ['status' => 'pending', 'receivedAt' => gmdate('c'), 'report' => [
    'id' => $id, 'profile' => 'stroller', 'street' => 'Sokak', 'note' => 'private',
    'coordinate' => [41.034394, 29.174959], 'sidewalk' => 'interrupted', 'ramp' => 'unknown',
]];
mkdir("$dir/pending", 0700, true);
try {
    file_put_contents($file, json_encode($entry));
    check(report('../wrong') === null && report($id)['street'] === 'Sokak', 'Read by UUID only');
    check(!decide($id, 'pending', 0) && !decide($id, 'invalid', 0), 'Invalid transition');
    check(decide($id, 'approved', 0), 'Approve');
    check(!decide($id, 'rejected', 0), 'Stale form');
    check(!decide($id, 'rejected', 1), 'Return to pending before changing status');
    $row = decisions()[$id];
    check($row['status'] === 'approved' && $row['revision'] === 1, 'Decision retained');
    check($row['coordinate'] === $entry['report']['coordinate'] && $row['sidewalk'] === 'interrupted', 'Use stored observation');
    check(!isset($row['note']) && !isset($row['profile']), 'No private details');
    check(decide($id, 'pending', 1) && decide($id, 'rejected', 2), 'Undo and reject');
    check(decisions()[$id]['status'] === 'rejected' && decisions()[$id]['revision'] === 3, 'Rejected');
    check(decide($id, 'pending', 3) && !decide($id, 'approved', 0), 'Reject replay despite same state');
    $entry['report']['coordinate'] = [0, 29];
    file_put_contents($file, json_encode($entry));
    check(report($id) === null && !decide($id, 'approved', 4), 'Malformed input');
    echo "WordPress walk moderation OK\n";
} finally {
    foreach ([$file, "$dir/decisions.json", "$dir/moderation.lock"] as $f) if (is_file($f)) unlink($f);
    rmdir("$dir/pending");
    rmdir($dir);
}
