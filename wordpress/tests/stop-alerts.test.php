<?php
declare(strict_types=1);

// Run with the pdo_sqlite extension. No WordPress instance or network required.
define('ABSPATH', __DIR__);
define('DAY_IN_SECONDS', 86400);
define('HU_STOP_ALERT_SECRET', str_repeat('x', 32));
class WP_Error {
    function __construct(public $code, public $message, public $data) {}
}
class WP_REST_Response {
    public array $headers = [];
    function __construct(public $data) {}
    function header($k, $v) { $this->headers[$k] = $v; }
}
class AlertRequest {
    function __construct(public array $data, public string $secret = HU_STOP_ALERT_SECRET) {}
    function get_json_params() { return $this->data; }
    function get_body() { return json_encode($this->data); }
    function get_header($name) {
        return $name === 'X-HU-Stop-Signature' ? hash_hmac('sha256', $this->get_body(), $this->secret) : '';
    }
}
function add_action($name, $callback) { $GLOBALS['hooks'][$name] = $callback; }
function wp_generate_uuid4() { return '00000000-0000-4000-8000-' . bin2hex(random_bytes(6)); }
function wp_is_uuid($v) { return strlen($v) === 36; }
function get_option($key) { return '2'; }
function sanitize_text_field($v) { return $v; }
function wp_json_encode($v) { return json_encode($v); }
function is_wp_error($v) { return $v instanceof WP_Error; }
function hizliulasim_get_user_from_token($request) { return (object) ['ID' => 379]; }
function hizliulasim_saved_transit_stop_key($id) { return '_hizliulasim_saved_transit_stop_' . hash('sha256', $id); }
function get_user_meta($uid, $key, $single) {
    if ((int)$uid !== 379) return null;
    foreach (['code:222491', 'bus:222491:11SA:Uğur Mumcu'] as $id) {
        if ($key === hizliulasim_saved_transit_stop_key($id)) return ['id'=>$id, 'stopCode'=>'222491'];
    }
    return null;
}
class AlertTestDB {
    public $prefix = 'test_';
    public $last_error = '';
    public PDO $db;
    function __construct() {
        $this->db = new PDO('sqlite::memory:');
        $this->db->exec("CREATE TABLE test_hu_stop_alerts (id INTEGER PRIMARY KEY AUTOINCREMENT,
            uid INTEGER, device TEXT, favorite TEXT, stop_code TEXT, line TEXT, stop_name, subscription, settings, tracks,
            day_mask INTEGER DEFAULT 31, starts INTEGER, ends INTEGER, expires INTEGER, due INTEGER DEFAULT 0, lease TEXT DEFAULT '',
            UNIQUE (device,favorite,line))");
    }
    function prepare($sql, ...$params) {
        return preg_replace_callback('/%[sd]/', function ($token) use (&$params) {
            $v = array_shift($params);
            return $token[0] === '%d' ? (string)(int)$v : $this->db->quote($v);
        }, $sql);
    }
    function query($sql) {
        // SQLite builds without UPDATE ... LIMIT use the equivalent subquery.
        $sql = preg_replace('/WHERE (.*ORDER BY due,id LIMIT 150)$/s', 'WHERE id IN (SELECT id FROM test_hu_stop_alerts WHERE $1)', $sql);
        return $this->db->exec($sql);
    }
    function get_var($sql) { return $this->db->query($sql)->fetchColumn(); }
    function get_col($sql) { return $this->db->query($sql)->fetchAll(PDO::FETCH_COLUMN); }
    function get_results($sql) { return $this->db->query($sql)->fetchAll(PDO::FETCH_OBJ); }
    function replace($table, $row) {
        $q = $this->db->prepare("REPLACE INTO $table (" . implode(',', array_keys($row)) . ') VALUES (' . implode(',', array_fill(0, count($row), '?')) . ')');
        return $q->execute(array_values($row));
    }
    function clause($row, $separator) { return implode($separator, array_map(fn($key) => "$key=?", array_keys($row))); }
    function delete($table, $where) {
        return $this->db->prepare("DELETE FROM $table WHERE " . $this->clause($where, ' AND '))->execute(array_values($where));
    }
    function update($table, $row, $where) {
        return $this->db->prepare("UPDATE $table SET " . $this->clause($row, ',') . ' WHERE ' . $this->clause($where, ' AND '))
            ->execute(array_merge(array_values($row), array_values($where)));
    }
}
function expect($ok, $why) { if (!$ok) throw new Exception($why); }
require __DIR__ . '/../mu-plugins/hizliulasim-stop-alerts.php';
$wpdb = new AlertTestDB();
$endpoint = 'https://fcm.googleapis.com/fcm/send/test';
$base = ['userId' => 379, 'device' => hash('sha256', $endpoint), 'stopCode' => '222491', 'lineCode' => '11SA'];
$rule = ['stopCode' => '222491', 'lineCode' => '11SA', 'minutes' => 5, 'weekdays' => ['start' => '07:00', 'end' => '09:00']];
$save = ['action' => 'save', 'name' => 'Bakkal', 'subscription' => ['endpoint' => $endpoint], 'rule' => $rule] + $base;
$table = hu_sa_table();
$run = fn($data) => hu_sa_request(new AlertRequest($data));
$fresh = ['issuedAt' => (int)(microtime(true)*1000)];
expect(!hu_sa_allowed(new AlertRequest($fresh, 'bad')) && hu_sa_allowed(new AlertRequest($fresh)), 'signed request');
expect(!hu_sa_allowed(new AlertRequest(['issuedAt' => $fresh['issuedAt'] - 120000])), 'expired signature');
expect($run(['userId' => 1] + $save)->data['status'] === 403, 'other user');
expect($run(['stopCode' => '123'] + $save)->data['status'] === 409, 'not a favorite');
expect($run(['rule' => ['minutes' => 8] + $rule] + $save)->data['status'] === 400, 'invalid threshold');
$reply = $run($save);
expect(count($reply->data['rules']) === 1 && !str_contains(json_encode($reply), 'fcm.googleapis.com'), 'no subscription returned');
expect($reply->headers['Cache-Control'] === 'private, no-store', 'no cache');
expect(count($run(['action'=>'list', 'device'=>str_repeat('a', 64)] + $base)->data['rules']) === 0, 'device isolation');
$claim = fn($time) => hu_sa_claim($table, strtotime($time . '+03:00'))->data;
expect(!$claim('2026-12-27 08:00')['jobs'], 'weekend');
expect(!$claim('2026-12-28 06:59')['jobs'], 'before start');
$batch = $claim('2026-12-28 07:00');
expect(count($batch['jobs']) === 1 && !$claim('2026-12-28 07:00')['jobs'], 'exclusive lease');
$finish = fn($batch, $result) => hu_sa_finish($table, ['lease'=>$batch['lease'], 'results'=>[['id'=>$batch['jobs'][0]['id']] + $result]]);
$finish($batch, ['tracks'=>[['sent'=>true]]]);
$batch = $claim('2026-12-28 07:01');
expect($batch['jobs'][0]['tracks'][0]->sent, 'track retained');
expect(count($run($save)->data['rules']) === 1, 'upsert');
$finish($batch, ['remove'=>true]);
expect(count($run(['action'=>'list'] + $base)->data['rules']) === 1, 'stale acknowledgement');
expect(!$claim('2026-12-28 09:00')['jobs'], 'exclusive end');
expect(count($run(['action'=>'remove'] + $base)->data['rules']) === 0, 'remove');
$run(['rule'=>['weekdays'=>null] + $rule] + $save);
$batch = hu_sa_claim($table, time())->data;
expect(count($batch['jobs']) === 1, 'one-time');
$finish($batch, ['remove'=>true]);
expect(!$run(['action'=>'list'] + $base)->data['rules'], 'one-time consumed');
$run($save);
$hooks['deleted_user_meta']([], 379, hizliulasim_saved_transit_stop_key('code:222491'));
expect(!$run(['action'=>'list'] + $base)->data['rules'], 'unfavorite');
$run($save);
$run(['action'=>'disconnect'] + $base);
expect(!$run(['action'=>'list'] + $base)->data['rules'], 'device logout');
$run($save);
$hooks['deleted_user'](379);
expect(!$run(['action'=>'list'] + $base)->data['rules'], 'delete user');
// A directional favorite coexists with the previous generic alert, including on the same device.
$run($save);
$weekend = ['start'=>'08:00', 'end'=>'10:00', 'days'=>[6,7]];
$busRule = ['direction'=>'Uğur Mumcu', 'weekdays'=>$weekend] + $rule;
$busSave = ['direction'=>'Uğur Mumcu', 'rule'=>$busRule] + $save;
foreach ([[],[0],[8],[1,1],['1'],null] as $badDays) {
    $badRule = ['weekdays'=>['days'=>$badDays] + $weekend] + $busRule;
    expect($run(['rule'=>$badRule] + $busSave)->data['status'] === 400, 'invalid days');
}
expect($run(['direction'=>'Kadıköy'] + $busSave)->data['status'] === 409, 'wrong direction');
expect(count($run($busSave)->data['rules']) === 2, 'directional rule isolation');
expect(count($claim('2027-01-02 08:00')['jobs']) === 1, 'Saturday start');
expect(!$claim('2027-01-02 10:00')['jobs'], 'Saturday end');
expect($claim('2027-01-03 09:00')['jobs'][0]['rule']->direction === 'Uğur Mumcu', 'Sunday direction');
expect(count($claim('2027-01-04 08:01')['jobs']) === 1, 'previous weekday alert only');
expect(count($run(['action'=>'remove'] + $busSave)->data['rules']) === 1, 'remove only exact rule');
echo "Stop alert CMS tests passed\n";
