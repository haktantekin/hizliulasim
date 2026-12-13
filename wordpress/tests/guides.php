<?php
// php -d extension=sqlite3 tests/guides.php
use HizliUlasim\GuidePoints as GP;

if (PHP_SAPI !== 'cli') {
    exit;
}
const ABSPATH = __DIR__;
const ARRAY_A = 'ARRAY_A';
const HOUR_IN_SECONDS = 3600;
$root = __DIR__ . '/test-' . bin2hex(random_bytes(6));
$dir = $root . '/hizliulasim-guides';
$path = $dir . '/points.json';
$previous = $dir . '/previous.json';
$events = $actions = [];
$checks = 0;
function check($ok, $message) {
    if (!$ok) {
        throw new RuntimeException($message);
    }
    ++$GLOBALS['checks'];
}
function wp_upload_dir(...$args) { return ['basedir' => $GLOBALS['root']]; }
function wp_mkdir_p($path) { return is_dir($path) || mkdir($path, 0755, true); }
function wptexturize($text) { return $text; }
function wp_next_scheduled($event) { return $GLOBALS['events'][$event] ?? false; }
function wp_schedule_event($time, $frequency, $event) { $GLOBALS['events'][$event] = $frequency; }
function wp_schedule_single_event($time, $event) { $GLOBALS['events'][$event] = $time; }
function wp_clear_scheduled_hook($event) { unset($GLOBALS['events'][$event]); }
function register_activation_hook($file, $fn) { $GLOBALS['activate'] = $fn; }
function register_deactivation_hook($file, $fn) { $GLOBALS['deactivate'] = $fn; }
function add_action($event, $fn, $priority = 10, $args = 1) { $GLOBALS['actions'][$event][] = $fn; }
function trigger($event, ...$args) {
    foreach ($GLOBALS['actions'][$event] ?? [] as $fn) {
        $fn(...$args);
    }
}
function get_post_status($id) { return $GLOBALS['wpdb']->db->querySingle("SELECT post_status FROM posts WHERE ID = " . (int) $id); }
$wpdb = new class {
    public $terms = 'terms', $term_taxonomy = 'taxonomy', $term_relationships = 'rels',
        $posts = 'posts', $postmeta = 'meta', $last_error = '', $reads = 0;
    public SQLite3 $db;
    public function __construct() {
        $this->db = new SQLite3(':memory:');
        $this->db->enableExceptions(true);
    }
    public function get_results($sql, $format) {
        ++$this->reads;
        $rs = $this->db->query($sql);
        $rows = [];
        while ($row = $rs->fetchArray(SQLITE3_ASSOC)) {
            $rows[] = $row;
        }
        return $rows;
    }
};
$db = $wpdb->db;
$db->exec("CREATE TABLE terms (term_id INT, slug TEXT);
CREATE TABLE taxonomy (term_taxonomy_id INT, term_id INT, taxonomy TEXT, parent INT);
CREATE TABLE rels (object_id INT, term_taxonomy_id INT);
CREATE TABLE posts (ID INT, post_name TEXT, post_title TEXT, post_status TEXT, post_type TEXT, post_password TEXT);
CREATE TABLE meta (meta_id INTEGER PRIMARY KEY, post_id INT, meta_key TEXT, meta_value TEXT);
INSERT INTO terms VALUES (10,'ulasim-rehberi'),(8,'saglik'),(12,'diger'),(15,'ilgisiz'),(17,'alt');
INSERT INTO taxonomy VALUES (101,10,'category',0),(102,8,'category',10),(103,12,'category',10),
  (104,15,'category',0),(105,17,'category',12),(106,8,'post_tag',10);
INSERT INTO posts VALUES
 (4,'istanbul','<b>Şehir</b> &amp; İlçe','publish','post',''),
 (2,'yer-%c3%a7','Yer','publish','post',''),(6,'sifre','A','publish','post','foo'),
 (7,'taslak','A','draft','post',''),(8,'page','A','publish','page',''),
 (9,'disarida','A','publish','post',''),(10,'yanlis','A','publish','post',''),
 (11,'../x','A','publish','post',''),(12,'alt','A','publish','post',''),
 (13,'tag','A','publish','post',''),(14,'bozuk','A','publish','post',''),
 (15,'bos',' ','publish','post',''), (26667,'istisna','A','publish','post',''),
 (26673,'dogru','Doğru','publish','post','');
INSERT INTO rels VALUES (2,101),(4,103),(4,101),(4,102),(6,102),(7,102),(8,102),(9,104),
 (10,102),(11,102),(12,105),(13,106),(14,102),(15,101),(26667,101),(26673,103);
INSERT INTO meta (post_id, meta_key, meta_value)
 SELECT ID, '_hizliulasim_latitude', CASE ID WHEN 10 THEN '45' WHEN 14 THEN 'xx' WHEN 26667 THEN '39.7' ELSE '41.01' END FROM posts;
INSERT INTO meta (post_id, meta_key, meta_value) SELECT ID, '_hizliulasim_longitude', '29' FROM posts;
INSERT INTO meta (post_id, meta_key, meta_value) VALUES (4, '_hizliulasim_longitude', '30');");
require dirname(__DIR__) . '/plugins/hizliulasim-guides/hizliulasim-guides.php';
try {
    $activate();
    check($wpdb->reads === 1 && wp_next_scheduled(GP\REPAIR) === 'hourly', 'initial generation and repair');
    $first = file_get_contents($path);
    $doc = GP\snapshot($first);
    check($doc && $doc['count'] === 3, 'public post filters');
    check(array_column($doc['points'], 'id') === ['2','4','26673'], 'numeric ID order');
    check($doc['points'][1] === ['id'=>'4','name'=>'Şehir & İlçe','latitude'=>41.01,'longitude'=>29,
        'href'=>'/ulasim-rehberi/saglik/istanbul'], 'lowest child term and first meta');
    check($doc['points'][0]['href'] === '/ulasim-rehberi/yer-%c3%a7', 'root and encoded slug');
    check(file_get_contents($previous) === $first, 'initial backup');
    trigger('updated_post_meta', 5, 4, 'irrelevant');
    trigger('transition_post_status', 'draft', 'draft', (object)['post_type'=>'post']);
    check(empty($actions['shutdown']), 'unrelated edits ignored');
    trigger('updated_post_meta', 5, 4, GP\LAT);
    check(count($actions['shutdown']) === 1, 'location hook');
    trigger('transition_post_status','publish','publish',(object)['post_type'=>'post']);
    trigger('edited_category', 8);
    trigger('deleted_term_relationships', 4, [102], 'category');
    check(count($actions['shutdown']) === 1, 'single refresh per request');
    $db->exec("UPDATE posts SET post_status='draft' WHERE ID=2; DELETE FROM rels WHERE object_id=4 AND term_taxonomy_id=102;");
    trigger('shutdown');
    $second = file_get_contents($path);
    check(GP\snapshot($second)['points'][0]['href'] === '/ulasim-rehberi/diger/istanbul', 'unpublish and category move');
    check(file_get_contents($previous) === $first, 'backup of prior version');
    trigger(GP\REPAIR);
    check(file_get_contents($previous) === $first && file_get_contents($path) === $second, 'unchanged snapshot');
    $wpdb->last_error = 'test';
    GP\refresh();
    check(file_get_contents($path) === $second && wp_next_scheduled(GP\REFRESH), 'DB error retains current and retries');
    $wpdb->last_error = '';
    $db->exec('BEGIN; DELETE FROM posts;');
    GP\refresh();
    check(file_get_contents($path) === $second && file_get_contents($previous) === $first, 'empty input preserves both');
    $db->exec('ROLLBACK;');
    file_put_contents($path, '{invalid');
    GP\refresh();
    check(GP\snapshot(file_get_contents($path)) !== null && file_get_contents($previous) === $first, 'repair context');
    $lock = fopen($dir . '/.publish.lock', 'c');
    check(flock($lock, LOCK_EX | LOCK_NB), 'test lock');
    $reads = $wpdb->reads;
    GP\refresh();
    check($wpdb->reads === $reads, 'busy worker skips DB');
    fclose($lock);
    $deactivate();
    check(!$events, 'remove scheduled jobs');
    echo "$checks checks passed\n";
} finally {
    foreach ([$path, $previous, $dir . '/.publish.lock'] as $file) {
        if (is_file($file)) {
            unlink($file);
        }
    }
    if (is_dir($dir)) rmdir($dir);
    if (is_dir($root)) rmdir($root);
}
