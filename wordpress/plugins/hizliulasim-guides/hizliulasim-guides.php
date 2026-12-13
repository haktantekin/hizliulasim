<?php
/**
 * Plugin Name: Hızlı Ulaşım Rehber Haritası
 * Description: Yayımlanmış ulaşım rehberlerinin konumlarını tek bir statik JSON dosyasında tutar.
 * Version: 1.0.0
 * Requires PHP: 8.0
 */

namespace HizliUlasim\GuidePoints;

defined('ABSPATH') || exit;

const REFRESH = 'hizliulasim_guide_points_refresh';
const REPAIR = 'hizliulasim_guide_points_repair';
const LAT = '_hizliulasim_latitude';
const LNG = '_hizliulasim_longitude';
const SLUG = '(?:[a-z0-9_-]|%[0-9a-f]{2})+';

// Keep in sync with guideLocation.ts and transit/route-search-area.ts.
function in_area(int $id, float $lat, float $lng): bool
{
    if (!($lat >= 39.5 && $lat <= 42.5 && $lng >= 26 && $lng <= 31)) {
        return false;
    }
    return !in_array($id, [26667, 26678, 26670, 26673, 26681], true)
        || ($lat >= 40.7 && $lat <= 41.7 && $lng >= 27.8 && $lng <= 30);
}

function collect_points(): array
{
    global $wpdb;
    // One consistent read. A direct child beats the root, then the lowest
    // term ID wins. WordPress get_post_meta(..., true) uses the first value.
    $sql = "SELECT p.ID, p.post_name, p.post_title, cat.parent, t.slug,
                   lat.meta_value AS latitude, lng.meta_value AS longitude
            FROM {$wpdb->terms} root_term
            JOIN {$wpdb->term_taxonomy} root_cat ON root_cat.term_id = root_term.term_id
            JOIN {$wpdb->term_taxonomy} cat ON cat.taxonomy = 'category'
                AND (cat.term_id = root_cat.term_id OR cat.parent = root_cat.term_id)
            JOIN {$wpdb->terms} t ON t.term_id = cat.term_id
            JOIN {$wpdb->term_relationships} rel ON rel.term_taxonomy_id = cat.term_taxonomy_id
            JOIN {$wpdb->posts} p ON p.ID = rel.object_id
            JOIN {$wpdb->postmeta} lat ON lat.post_id = p.ID AND lat.meta_key = '_hizliulasim_latitude'
            JOIN {$wpdb->postmeta} lng ON lng.post_id = p.ID AND lng.meta_key = '_hizliulasim_longitude'
            WHERE root_term.slug = 'ulasim-rehberi' AND root_cat.taxonomy = 'category'
              AND root_cat.parent = 0 AND p.post_type = 'post'
              AND p.post_status = 'publish' AND p.post_password = ''
            ORDER BY p.ID, cat.parent DESC, cat.term_id, lat.meta_id, lng.meta_id";
    $rows = $wpdb->get_results($sql, ARRAY_A);
    if ($wpdb->last_error || !is_array($rows)) {
        throw new \RuntimeException('query');
    }
    $points = [];
    $last = 0;
    foreach ($rows as $row) {
        $id = (int) $row['ID'];
        if ($id <= $last) {
            continue;
        }
        $last = $id;
        $slug = $row['post_name'];
        $category = (int) $row['parent'] ? $row['slug'] . '/' : '';
        if (!is_numeric($row['latitude']) || !is_numeric($row['longitude'])
            || !preg_match('~^' . SLUG . '$~iD', $slug)
            || ($category && !preg_match('~^' . SLUG . '/$~iD', $category))) {
            continue;
        }
        $lat = (float) $row['latitude'];
        $lng = (float) $row['longitude'];
        if (!in_area($id, $lat, $lng)) {
            continue;
        }
        $title = wptexturize($row['post_title']);
        $name = trim(html_entity_decode(str_replace('&nbsp;', ' ', strip_tags($title)), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if ($name !== '') {
            $points[] = [
                'id' => (string) $id, 'name' => $name, 'latitude' => $lat, 'longitude' => $lng,
                'href' => '/ulasim-rehberi/' . $category . $slug,
            ];
        }
    }
    return $points;
}

// Never promote a damaged current file to the last known good backup.
function snapshot(string $bytes): ?array
{
    $doc = json_decode($bytes, true);
    if (($doc['version'] ?? null) !== 1 || !is_array($doc['points'] ?? null)
        || !$doc['points'] || ($doc['count'] ?? null) !== count($doc['points'])
        || !is_string($doc['generatedAt'] ?? null)
        || !preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/D', $doc['generatedAt'])) {
        return null;
    }
    $last = 0;
    foreach ($doc['points'] as $p) {
        if (!is_string($p['id'] ?? null) || (string) (int) $p['id'] !== $p['id'] || (int) $p['id'] <= $last
            || !is_string($p['name'] ?? null) || trim($p['name']) === ''
            || !is_string($p['href'] ?? null)
            || !preg_match('~^/ulasim-rehberi/(?:' . SLUG . '/)?' . SLUG . '$~iD', $p['href'])
            || !(is_float($p['latitude'] ?? null) || is_int($p['latitude'] ?? null))
            || !(is_float($p['longitude'] ?? null) || is_int($p['longitude'] ?? null))
            || !in_area((int) $p['id'], $p['latitude'], $p['longitude'])) {
            return null;
        }
        $last = (int) $p['id'];
    }
    return $doc;
}

function replace_json(string $path, string $bytes): void
{
    $dir = dirname($path);
    $tmp = @tempnam($dir, '.guides-');
    if (!$tmp) {
        throw new \RuntimeException('temporary');
    }
    try {
        if (realpath(dirname($tmp)) !== realpath($dir) || is_link($path)
            || @file_put_contents($tmp, $bytes, LOCK_EX) !== strlen($bytes)
            || !@chmod($tmp, 0644) || !@rename($tmp, $path)) {
            throw new \RuntimeException('publish');
        }
    } finally {
        if (is_file($tmp)) {
            @unlink($tmp);
        }
    }
}

function publish(): void
{
    $uploads = wp_upload_dir(null, false);
    if (empty($uploads['basedir']) || !empty($uploads['error'])) {
        throw new \RuntimeException('uploads');
    }
    $dir = rtrim($uploads['basedir'], '/\\') . '/hizliulasim-guides';
    $path = $dir . '/points.json';
    $previous = $dir . '/previous.json';
    $lock = $dir . '/.publish.lock';
    if (is_link($dir) || !wp_mkdir_p($dir) || is_link($lock) || is_link($path) || is_link($previous)) {
        throw new \RuntimeException('directory');
    }
    $handle = @fopen($lock, 'c');
    if (!$handle) {
        throw new \RuntimeException('open');
    }
    try {
        if (!@flock($handle, LOCK_EX | LOCK_NB)) {
            throw new \RuntimeException('busy');
        }
        $points = collect_points();
        $bytes = json_encode([
            'version' => 1, 'generatedAt' => gmdate('Y-m-d\TH:i:s\Z'),
            'count' => count($points), 'points' => $points,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $new = snapshot($bytes);
        if (!$new) {
            throw new \RuntimeException('empty');
        }
        $oldBytes = is_file($path) ? @file_get_contents($path) : '';
        if ($oldBytes === false) {
            throw new \RuntimeException('read');
        }
        $old = snapshot($oldBytes);
        if ($old && $old['points'] === $new['points']) {
            return;
        }
        if ($old) {
            replace_json($previous, $oldBytes);
        } elseif (!is_file($previous)) {
            replace_json($previous, $bytes);
        }
        replace_json($path, $bytes);
    } finally {
        fclose($handle);
    }
}

function refresh(): void
{
    try {
        publish();
    } catch (\Throwable $failure) {
        // A concurrent editor, temporary storage problem or failed read must
        // not break post saves. Retry once per minute at most, without PII.
        if (!wp_next_scheduled(REFRESH)) {
            wp_schedule_single_event(time() + 60, REFRESH);
        }
    }
}

function activate(): void
{
    if (!wp_next_scheduled(REPAIR)) {
        wp_schedule_event(time() + HOUR_IN_SECONDS, 'hourly', REPAIR);
    }
    refresh();
}

function deactivate(): void
{
    wp_clear_scheduled_hook(REFRESH);
    wp_clear_scheduled_hook(REPAIR);
}

// One rebuild at the end of the request, after both taxonomy and meta saves.
function changed(): void
{
    static $pending = false;
    if (!$pending) {
        $pending = true;
        add_action('shutdown', __NAMESPACE__ . '\\refresh', PHP_INT_MAX, 0);
    }
}

register_activation_hook(__FILE__, __NAMESPACE__ . '\\activate');
register_deactivation_hook(__FILE__, __NAMESPACE__ . '\\deactivate');
add_action(REFRESH, __NAMESPACE__ . '\\refresh');
add_action(REPAIR, __NAMESPACE__ . '\\refresh');
add_action('transition_post_status', static function ($new, $old, $post) {
    if ($post->post_type === 'post' && ($new === 'publish' || $old === 'publish')) {
        changed();
    }
}, 99, 3);
add_action('deleted_post', static function ($id, $post) {
    if ($post->post_type === 'post' && $post->post_status === 'publish') {
        changed();
    }
}, 10, 2);
foreach (['added_post_meta', 'updated_post_meta', 'deleted_post_meta'] as $event) {
    add_action($event, static function ($meta, $id, $key) {
        if (($key === LAT || $key === LNG) && get_post_status($id) === 'publish') {
            changed();
        }
    }, 10, 3);
}
foreach (['added_term_relationship', 'deleted_term_relationships'] as $event) {
    add_action($event, static function ($id, $term, $taxonomy) {
        if ($taxonomy === 'category' && get_post_status($id) === 'publish') {
            changed();
        }
    }, 10, 3);
}
foreach (['created_category', 'edited_category', 'delete_category'] as $event) {
    add_action($event, __NAMESPACE__ . '\\changed', 10, 0);
}
