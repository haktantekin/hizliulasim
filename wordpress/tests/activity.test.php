<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('ARRAY_A', 'ARRAY_A');
define('DAY_IN_SECONDS', 86400);
define('HIZLIULASIM_ANONYMOUS_ANALYTICS_SECRET', 'activity-test-key');
$actions = $routes = [];
$assertions = 0;

function check(bool $condition, string $message): void {
    if (!$condition) {
        throw new RuntimeException($message);
    }
    $GLOBALS['assertions']++;
}

function add_action(string $name, callable $callback): void { $GLOBALS['actions'][$name][] = $callback; }
function add_filter(string $name, callable $callback): void {}
function register_deactivation_hook(string $file, callable $callback): void {}
function register_rest_route(string $namespace, string $route, array $args): void {
    $GLOBALS['routes'][$namespace . $route] = $args;
}
function get_option(string $name, $default = false) { return $name === 'hu_activity_schema' ? '1' : $default; }
function is_admin(): bool { return false; }
class WP_Error {
    public function __construct(public string $code, public string $message, public array $data = []) {}
}
class WP_REST_Server {
    public const CREATABLE = 'POST';
}
class WP_REST_Request {
    public function __construct(private array $headers = [], private string $body = '', private bool $json = true) {}
    public function set_header(string $key, string $value): void { $this->headers[$key] = $value; }
    public function get_header(string $key): ?string { return $this->headers[$key] ?? null; }
    public function is_json_content_type(): bool { return $this->json; }
    public function get_body(): string { return $this->body; }
}
class WP_REST_Response {
    public array $headers = [];
    public function __construct(public mixed $body, public int $status) {}
    public function header(string $key, string $value): void { $this->headers[$key] = $value; }
}

// Simulate the database's unique keys and compare-and-swap for concurrent requests.
class ActivityDatabase {
    public string $prefix = 'wp_';
    public string $last_error = '';
    public array $tabs = [];
    public array $totals = [];
    public bool $revokeBeforeUpdate = false;
    public function prepare(string $sql, ...$values): array {
        check(preg_match_all('/%[sd]/', $sql) === count($values), 'SQL placeholders');
        return [$sql, $values];
    }
    public function get_row(array $query, string $format): ?array {
        [$sql, [$key]] = $query;
        return str_contains($sql, 'hu_activity_choices') ? ($this->totals[$key] ?? null) : ($this->tabs[$key] ?? null);
    }
    public function get_results(array $query, string $format): array {
        [$sql, [$cutoff, $revoked]] = $query;
        check(str_contains($sql, 'ORDER BY seen_at DESC LIMIT 80'), 'bounded snapshot');
        $rows = [];
        foreach ($this->tabs as $hash => $row) {
            if ($row['seen_at'] >= $cutoff && $row['batch_seq'] < $revoked) {
                $rows[] = ['short_id' => substr($hash, 0, 10)] + $row;
            }
        }
        return $rows;
    }
    public function query(array $query): int {
        [$sql, $v] = $query;
        if (str_starts_with($sql, 'DELETE FROM')) {
            if (str_contains($sql, 'hu_activity_choices')) {
                $this->totals = array_filter($this->totals, fn ($day) => $day >= $v[0], ARRAY_FILTER_USE_KEY);
            } else {
                $this->tabs = array_filter($this->tabs, fn ($row) => $row['seen_at'] >= $v[0]);
            }
            return 1;
        }
        if (str_contains($sql, 'hu_activity_choices')) {
            check(count($v) === 9 && array_slice($v, 1, 4) === array_slice($v, 5), 'only atomic counters');
            foreach (['accepted', 'rejected', 'map_accepted', 'map_rejected'] as $i => $field) {
                $this->totals[$v[0]][$field] = ($this->totals[$v[0]][$field] ?? 0) + $v[1 + $i];
            }
            return 1;
        }
        if (str_starts_with($sql, 'UPDATE')) {
            [$seq, $now, $payload, $hash, $old] = $v;
            if ($this->revokeBeforeUpdate) {
                $this->revokeBeforeUpdate = false;
                hu_activity_save(['type' => 'forget', 'tab' => $hash], $now);
            }
            if ($this->tabs[$hash]['batch_seq'] !== $old) {
                return 0;
            }
        } else {
            [$hash, $seq, $now] = $v;
            $payload = $seq === HU_ACTIVITY_REVOKED ? '' : $v[3];
            if ($payload !== '' && isset($this->tabs[$hash])) {
                return 0;
            }
        }
        $this->tabs[$hash] = ['batch_seq' => $seq, 'seen_at' => $now, 'payload' => $payload];
        return 1;
    }
}

$wpdb = new ActivityDatabase();
require dirname(__DIR__) . '/mu-plugins/hizliulasim-anonymous-analytics.php';
require dirname(__DIR__) . '/plugins/hizliulasim-activity/hizliulasim-activity.php';
foreach ($actions['rest_api_init'] as $register) {
    $register();
}
$route = $routes['hizliulasim/v1/analytics/activity'];
check($route['methods'] === 'POST' && $route['callback'] === 'hu_activity_record', 'POST route');
$headers = ['x-hizliulasim-analytics-key' => HIZLIULASIM_ANONYMOUS_ANALYTICS_SECRET];
check($route['permission_callback'](new WP_REST_Request())->data['status'] === 403, 'reject missing key');
check($route['permission_callback'](new WP_REST_Request($headers)) === true, 'accept known key');
$tab = '3528d65b-9586-436b-b075-e7812d064b70';
$batch = [
    'type' => 'activity', 'tab' => $tab, 'seq' => 1, 'path' => '/yol-tarifi', 'source' => 'google',
    'active' => 10, 'idle' => 1, 'idleFor' => 2, 'scroll' => 75,
    'events' => [['kind' => 'view', 'ago' => 4], ['kind' => 'link', 'ago' => 2, 'target' => '/otobus-hatlari/500t']],
];
$choice = ['type' => 'choice', 'choice' => 'accepted', 'map' => 'rejected'];
$forget = ['type' => 'forget', 'tab' => $tab];
foreach ([
    ['seq' => 0], ['seq' => HU_ACTIVITY_REVOKED], ['seq' => '1'], ['tab' => 'uid'], ['source' => 'unknown'],
    ['active' => 86401], ['idle' => 0.5], ['idleFor' => -1], ['scroll' => 101], ['id' => 9],
    ['path' => '/canli-yolculuk'], ['path' => '/yol-tarifi?d=41,28'], ['path' => '/profil'],
    ['events' => array_fill(0, 13, ['kind' => 'view', 'ago' => 0])], ['events' => new stdClass()],
    ['events' => [['kind' => 'click', 'ago' => 2]]], ['events' => [['kind' => 'view', 'ago' => 61]]],
    ['events' => [['kind' => 'link', 'ago' => 1, 'text' => 'private']]],
    ['events' => [['kind' => 'link', 'ago' => 1, 'target' => '/profil']]],
    ['events' => [['kind' => 'external', 'ago' => 1, 'target' => '/']]],
    ['events' => [['kind' => 'link', 'ago' => 1, 'target' => '/yol-tarifi?o=41,29']]],
] as $invalid) {
    check(hu_activity_parse(json_encode($invalid + $batch)) === null, 'invalid ' . array_key_first($invalid));
}
check(hu_activity_parse(json_encode($choice + ['tab' => $tab])) === null, 'no choice identifier');
check(hu_activity_parse(json_encode($forget + ['path' => '/'])) === null, 'no extra path in forget');
check(hu_activity_parse(str_repeat(' ', 8192) . json_encode($choice)) === null, 'body size bound');
check(hu_activity_record(new WP_REST_Request($headers, json_encode($batch), false))->data['status'] === 400, 'require JSON');
check(hu_activity_day(strtotime('2026-12-13 21:01 UTC')) === '2026-12-14', 'Istanbul midnight');

$record = static fn (array $packet) => hu_activity_record(new WP_REST_Request($headers, json_encode($packet)));
$response = $record($batch);
check($response->status === 204 && $response->headers['Cache-Control'] === 'no-store', 'response');
check(!str_contains(json_encode($wpdb->tabs), $tab), 'no raw tab persisted');
$next = ['path' => '/otobus-hatlari/500t', 'seq' => 2, 'events' => [['kind' => 'schedule', 'ago' => 0]]] + $batch;
$record($next);
$record($batch);
$record($next);
$session = hu_activity_snapshot()['sessions'][0];
check($session['path'] === $next['path'] && strlen($session['id']) === 10, 'last approved path only');
check(array_column($session['events'], 'kind') === ['view', 'link', 'schedule'], 'no replay or rollback');
check($session['events'][1]['path'] === '/yol-tarifi' && $session['events'][1]['target'] === $next['path'], 'link source and target');
$record($choice);
$record(['choice' => 'rejected'] + $choice);
check(hu_activity_snapshot()['choices'] === ['accepted' => 1, 'rejected' => 1, 'mapAccepted' => 0, 'mapRejected' => 2], 'choice totals');
check(!str_contains(json_encode($wpdb->totals), $tab), 'only aggregates');
$now = time();
$parsed = hu_activity_parse(json_encode($batch));
$previous = array_fill(0, 70, ['at' => $now, 'path' => '/', 'kind' => 'view']);
check(count(json_decode(hu_activity_payload($parsed, $previous, $now), true)['events']) === 64, 'timeline bounded');
check(hu_activity_recent($previous, $now + 1801) === [], 'stale events hidden');
$wpdb->revokeBeforeUpdate = true;
$record(['seq' => 3] + $next);
$record(['seq' => 4] + $next);
check(hu_activity_snapshot()['sessions'] === [] && reset($wpdb->tabs)['payload'] === '', 'concurrent revoke wins and erases payload');
check($record($forget)->status === 204, 'idempotent revoke');
$wpdb->tabs[$parsed['tab']]['seen_at'] -= 1801;
$wpdb->totals[hu_activity_day($now - 30 * DAY_IN_SECONDS)] = [];
hu_activity_cleanup();
check(!$wpdb->tabs && count($wpdb->totals) === 1, 'stale data purged');
$wpdb->last_error = 'simulated database failure';
check(hu_activity_snapshot() instanceof WP_Error, 'database failure');
echo "Activity checks passed: {$assertions}\n";
