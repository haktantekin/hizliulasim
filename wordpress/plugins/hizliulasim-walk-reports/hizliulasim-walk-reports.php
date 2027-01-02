<?php
/**
 * Plugin Name: Hızlı Ulaşım • Yaya Bildirimleri
 * Description: Kaldırım ve rampa bildirimlerini haritada inceleyin.
 * Version: 1.0.0
 */
namespace HU\WalkReports;
defined('ABSPATH') || exit;

const PAGE = 'hu-walk-reports';
const GROUPS = ['pending' => 'Bekleyen', 'approved' => 'Onaylanan', 'rejected' => 'Reddedilen'];
const ANSWERS = ['present' => 'Var', 'absent' => 'Yok', 'interrupted' => 'Kesintili',
    'damaged' => 'Hasarlı', 'unknown' => 'Emin değil'];

if (!defined('HU_WALK_REPORT_DIR')) return;
if (wp_get_environment_type() !== 'local' && HU_WALK_REPORT_DIR !== '/var/lib/hu-walk') return;

function directory(): string {
    $dir = realpath(HU_WALK_REPORT_DIR);
    if (!$dir || !is_dir($dir) || str_starts_with(wp_normalize_path($dir) . '/', trailingslashit(wp_normalize_path(ABSPATH)))) {
        throw new \RuntimeException('Bildirim klasörü ayarlanmamış.');
    }
    return $dir;
}

function report(string $id): ?array {
    if (!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D', $id)) return null;
    $path = directory() . '/pending/' . $id . '.json';
    if (!is_file($path) || is_link($path) || filesize($path) > 8192) return null;
    $row = json_decode((string) file_get_contents($path), true);
    $r = $row['report'] ?? null;
    if (($row['status'] ?? '') !== 'pending' || ($r['id'] ?? '') !== $id ||
        !is_string($row['receivedAt'] ?? null) || !strtotime($row['receivedAt']) ||
        !is_string($r['street'] ?? null) || !trim($r['street']) || !is_string($r['note'] ?? null) ||
        !in_array($r['profile'] ?? '', ['wheelchair', 'stroller'], true) ||
        !in_array($r['sidewalk'] ?? '', ['present','absent','unknown','interrupted'], true) ||
        !in_array($r['ramp'] ?? '', ['present','absent','unknown','damaged'], true) ||
        ($r['sidewalk'] === 'unknown' && $r['ramp'] === 'unknown')) return null;
    $p = $r['coordinate'] ?? [];
    if (!is_array($p) || count($p) !== 2 || !(is_float($p[0] ?? null) || is_int($p[0] ?? null)) ||
        !(is_float($p[1] ?? null) || is_int($p[1] ?? null)) ||
        $p[0] < 40.73 || $p[0] > 41.64 || $p[1] < 27.87 || $p[1] > 30.04) return null;
    $scope = $row['scope'] ?? null;
    if ($scope !== null && (!is_string($scope) || !preg_match('/^[a-f0-9]{64}$/D', $scope))) return null;
    return ['receivedAt' => $row['receivedAt'], 'scope' => $scope] + $r;
}

function moderation(): string {
    return directory() . (HU_WALK_REPORT_DIR === '/var/lib/hu-walk' ? '/moderation' : '');
}

function blocked(array $r): bool {
    return in_array($r['sidewalk'], ['absent','interrupted'], true) || in_array($r['ramp'], ['absent','damaged'], true);
}

function decisions(): array {
    $path = moderation() . '/decisions.json';
    if (!is_file($path)) return [];
    $data = json_decode((string) file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($data)) throw new \RuntimeException('Kararlar okunamadı.');
    return $data;
}

// The list is shared with the local router. Never put notes or the reporter in it.
function decide(string $id, string $next, int $revision): bool {
    $dir = moderation();
    $lock = fopen($dir . '/moderation.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new \RuntimeException('Kilit alınamadı.');
    try {
        $all = decisions();
        $item = report($id);
        $previous = $all[$id] ?? ['revision' => 0, 'status' => 'pending'];
        if (!$item || !isset(GROUPS[$next]) || $previous['revision'] !== $revision ||
            ($previous['status'] === 'pending') === ($next === 'pending')) return false;
        $all[$id] = [
            'status' => $next, 'revision' => $revision + 1, 'updatedAt' => gmdate('c'),
            'coordinate' => $item['coordinate'], 'street' => $item['street'],
            'sidewalk' => $item['sidewalk'], 'ramp' => $item['ramp'],
        ];
        if ($item['scope'] !== null) $all[$id]['scope'] = $item['scope'];
        $tmp = $dir . '/decisions-' . bin2hex(random_bytes(8)) . '.tmp';
        $json = json_encode($all, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        if (file_put_contents($tmp, $json) !== strlen($json) ||
            (PHP_OS_FAMILY !== 'Windows' && !chmod($tmp, 0640)) || !rename($tmp, $dir . '/decisions.json')) {
            throw new \RuntimeException('Karar kaydedilemedi.');
        }
        return true;
    } finally {
        if (isset($tmp) && is_file($tmp)) unlink($tmp);
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function url(string $group, string $id = ''): string {
    return add_query_arg(array_filter(['page' => PAGE, 'group' => $group, 'item' => $id]), admin_url('admin.php'));
}

add_action('admin_post_hu_walk_decide', static function () {
    if (!current_user_can('manage_options')) wp_die('Yetkiniz yok.', '', ['response' => 403]);
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') wp_die('POST gerekli.', '', ['response' => 405]);
    $id = sanitize_key($_POST['item'] ?? '');
    $revision = (int) ($_POST['revision'] ?? -1);
    $next = sanitize_key($_POST['decision'] ?? '');
    check_admin_referer(PAGE . '-' . $id . '-' . $revision);
    try {
        $saved = decide($id, $next, $revision);
    } catch (\Throwable $e) {
        wp_die('Karar kaydedilemedi. Klasör erişimini kontrol edin.', '', ['response' => 503]);
    }
    if (!$saved) wp_die('Bildirim veya durum değişti. Listeyi yenileyin.', '', ['response' => 409]);
    wp_safe_redirect(add_query_arg('saved', 1, url($next, $id)), 303);
    exit;
});

add_action('admin_menu', static function () {
    $hook = add_menu_page('Yaya Bildirimleri', 'Yaya Bildirimleri', 'manage_options', PAGE,
        __NAMESPACE__ . '\\render', 'dashicons-location-alt');
    if (!$hook) return;
    add_action('load-' . $hook, static function () {
        nocache_headers();
        $assets = plugin_dir_url(__FILE__);
        wp_enqueue_style('hu-walk-leaflet', $assets . 'vendor/leaflet.css', [], '1.9.4');
        wp_enqueue_script('hu-walk-leaflet', $assets . 'vendor/leaflet.js', [], '1.9.4', true);
        wp_enqueue_style('hu-walk-admin', $assets . 'admin.css', ['hu-walk-leaflet'], '0.1');
        wp_enqueue_script('hu-walk-admin', $assets . 'admin.js', ['hu-walk-leaflet'], '0.1', true);
    });
});

function render(): void {
    if (!current_user_can('manage_options')) return;
    try {
        $decisions = decisions();
        $groups = array_fill_keys(array_keys(GROUPS), []);
        foreach (glob(directory() . '/pending/*.json') ?: [] as $file) {
            $id = basename($file, '.json');
            $r = report($id);
            if (!$r) continue;
            $state = $decisions[$id]['status'] ?? 'pending';
            $groups[$state][$id] = $r;
        }
    } catch (\Throwable $e) {
        echo '<div class="notice notice-error"><p>Bildirimler okunamadı. Veri klasörünü kontrol edin.</p></div>';
        return;
    }
    $group = sanitize_key($_GET['group'] ?? '');
    if (!isset(GROUPS[$group])) $group = 'pending';
    $rows = $groups[$group];
    uasort($rows, static fn($a, $b) => strcmp($b['receivedAt'], $a['receivedAt']));
    $selected = sanitize_key($_GET['item'] ?? '');
    if (!isset($rows[$selected])) $selected = array_key_first($rows);
    $item = $rows[$selected] ?? null;
    $revision = $decisions[$selected]['revision'] ?? 0;
    $related = [];
    if ($item) {
        foreach ($groups as $key => $entries) {
            if ($key === 'rejected') continue;
            foreach ($entries as $id => $entry) {
                if ($id !== $selected && $entry['coordinate'] == $item['coordinate'] && $entry['street'] === $item['street']) {
                    $related[] = [$key, $id, $entry];
                }
            }
        }
    }
    require __DIR__ . '/panel.php';
}
