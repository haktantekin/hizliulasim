<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('ARRAY_A', 'ARRAY_A');
define('DAY_IN_SECONDS', 86400);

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
function get_option(string $name, $default = false) { return $name === 'hu_aggregate_schema' ? '1' : $default; }
class WP_Error {
    public function __construct(public string $code, public string $message, public array $data = []) {}
}
class WP_REST_Server {
    public const CREATABLE = 'POST';
}
class WP_REST_Request {
    public function __construct(private string $body = '', private bool $json = true, public bool $authorized = true) {}
    public function is_json_content_type(): bool { return $this->json; }
    public function get_body(): string { return $this->body; }
}
class WP_REST_Response {
    public array $headers = [];
    public function __construct(public mixed $body, public int $status) {}
    public function header(string $key, string $value): void { $this->headers[$key] = $value; }
}

// Stub the external counter, keeping this test independent of the deployed mu-plugin.
function hizliulasim_analytics_authorize(WP_REST_Request $request) {
    return $request->authorized ? true : new WP_Error('forbidden', 'Forbidden', ['status' => 403]);
}
function hizliulasim_analytics_request_path(WP_REST_Request $request): string {
    throw new RuntimeException('Aggregate requests must not resolve paths');
}

class AggregateDatabase {
    public string $prefix = 'wp_';
    public string $last_error = '';
    public array $totals = [];

    public function prepare(string $sql, ...$args): array {
        check(preg_match_all('/%[sd]/', $sql) === count($args), 'placeholder count');
        check(str_contains($sql, 'wp_hu_activity_aggregate') && !preg_match('/join|seen_at|payload|session|hash|url|path/i', $sql),
            'only aggregate table and fields');
        return [$sql, $args];
    }

    public function query(array $query): int|false {
        [$sql, $args] = $query;
        if ($this->last_error !== '') {
            return false;
        }
        if (str_starts_with($sql, 'DELETE FROM')) {
            check(str_contains($sql, 'WHERE day_key < %s'), 'purge only expired days');
            $this->totals = array_filter($this->totals, fn ($day) => $day >= $args[0], ARRAY_FILTER_USE_KEY);
            return 1;
        }
        if (str_contains($sql, 'ON DUPLICATE KEY UPDATE clicks = clicks + 1')) {
            check(str_starts_with($sql, 'INSERT INTO') && count($args) === 2, 'atomic provider click increment');
            [$day, $group] = $args;
            $row = $this->totals[$day][$group] ?? ['day' => $day, 'group' => $group, 'samples' => 0, 'clicks' => 0];
            $row['clicks']++;
            $this->totals[$day][$group] = $row;
            return 1;
        }
        check(str_starts_with($sql, 'INSERT INTO') && str_contains($sql, 'ON DUPLICATE KEY UPDATE samples = samples + 1'),
            'atomic upsert');
        check(count($args) === 14 && array_slice($args, 2, 6) === array_slice($args, 8), 'same increments on update');
        [$day, $group] = $args;
        $row = $this->totals[$day][$group] ?? ['day' => $day, 'group' => $group, 'samples' => 0];
        $row['samples']++;
        foreach (['clicks', 'routes', 'depth', 'active', 'idle', 'engaged'] as $i => $field) {
            $row[$field] = ($row[$field] ?? 0) + $args[$i + 2];
        }
        $this->totals[$day][$group] = $row;
        return 1;
    }

    public function get_results(array $query, string $format): array {
        [$sql, [$start, $end]] = $query;
        if (str_contains($sql, 'GROUP BY day_key')) {
            check($format === ARRAY_A && str_contains($sql, "page_group IN ('guide_google', 'guide_yandex')")
                && str_contains($sql, 'day_key BETWEEN %s AND %s'), 'daily provider totals only');
            $rows = [];
            krsort($this->totals);
            foreach ($this->totals as $day => $groups) {
                if ($start <= $day && $day <= $end && (isset($groups['guide_google']) || isset($groups['guide_yandex']))) {
                    $rows[] = ['day' => $day, 'google' => $groups['guide_google']['clicks'] ?? 0,
                        'yandex' => $groups['guide_yandex']['clicks'] ?? 0];
                }
            }
            return $rows;
        }
        check($format === ARRAY_A && str_contains($sql, 'day_key BETWEEN %s AND %s AND samples >= 5')
            && str_contains($sql, 'ORDER BY day_key DESC'), 'SQL threshold and date window');
        $rows = [];
        krsort($this->totals);
        foreach ($this->totals as $day => $groups) {
            ksort($groups);
            foreach ($groups as $row) {
                if ($start <= $day && $day <= $end && $row['samples'] >= 5) {
                    $rows[] = array_map('strval', $row);
                }
            }
        }
        return $rows;
    }
}

$wpdb = new AggregateDatabase();
require dirname(__DIR__) . '/plugins/hizliulasim-activity/hizliulasim-activity.php';
foreach ($actions['rest_api_init'] as $register) {
    $register();
}
$route = $routes['hizliulasim/v1/analytics/aggregate'];
check($route['methods'] === 'POST' && $route['permission_callback'] === 'hu_activity_authorize', 'protected POST');
check($route['permission_callback'](new WP_REST_Request('', true, false))->data['status'] === 403, 'reject unauthenticated');
check($route['permission_callback'](new WP_REST_Request()) === true, 'authorized');

$empty = ['group' => 'home', 'clicks' => 0, 'routes' => 0, 'depth' => 0, 'active' => 0, 'idle' => 0, 'engaged' => 0];
$sample = ['group' => 'home', 'clicks' => 2, 'routes' => 1, 'depth' => 75, 'active' => 25, 'idle' => 10, 'engaged' => 1];
$raw = json_encode($sample);
foreach (['home', 'directions', 'stops', 'lines', 'schedules', 'guides', 'maps', 'other'] as $group) {
    check(hu_aggregate_parse(json_encode(['group' => $group] + $empty))['group'] === $group, 'allowed ' . $group);
}
foreach ([0, 25, 50, 75, 100] as $depth) {
    $max = ['clicks' => 20, 'routes' => 20, 'active' => 1800, 'idle' => 0, 'depth' => $depth] + $sample;
    check(hu_aggregate_parse(json_encode($max)) === $max, 'allowed depth and maxima');
}
foreach ([
    ['group' => 'account'], ['group' => '/yol-tarifi'], ['id' => 1], ['path' => '/'], ['name' => 'abc'],
    ['tab' => 'abc'], ['key' => 'secret'], ['day' => '2001-01-01'], ['source' => 'google'],
    ['clicks' => -1], ['clicks' => 21], ['routes' => 21], ['routes' => -1], ['routes' => true],
    ['depth' => 10], ['depth' => '25'], ['active' => 6], ['idle' => 4], ['active' => 1800, 'idle' => 5],
    ['active' => -5], ['idle' => 1805], ['idle' => null], ['engaged' => 2], ['engaged' => false],
    ['clicks' => 1], ['routes' => 1], ['depth' => 25], ['group' => ['home']],
] as $invalid) {
    $error = $route['callback'](new WP_REST_Request(json_encode($invalid + $empty)));
    check($error instanceof WP_Error && $error->data['status'] === 400, 'reject ' . array_key_first($invalid));
}
check(hu_aggregate_parse(str_pad($raw, 512)) === $sample, '512 bytes accepted');
foreach (['', '{', '[]', str_pad($raw, 513), '{"group":"home",' . substr($raw, 1),
    str_replace('"clicks":2', '"clicks":2.0', $raw), json_encode(array_slice($sample, 0, 6))] as $invalid) {
    check(hu_aggregate_parse($invalid) === null, 'invalid JSON, type, size or shape');
}
check($route['callback'](new WP_REST_Request($raw, false))->data['status'] === 400, 'require JSON');
check(!$wpdb->totals, 'no invalid writes');

$record = static fn ($data) => $route['callback'](new WP_REST_Request(json_encode($data)));
for ($i = 0; $i < 4; $i++) {
    $response = $record($sample);
    check($response->status === 204 && $response->body === null && $response->headers['Cache-Control'] === 'no-store', '204');
}
$record(['group' => 'lines'] + $sample);
check(hu_aggregate_report() === [], 'different groups do not combine to meet threshold');
$record($empty);
$today = hu_activity_day(time());
$oldest = hu_activity_day(time() - 29 * DAY_IN_SECONDS);
$expired = hu_activity_day(time() - 30 * DAY_IN_SECONDS);
$expected = ['day' => $today, 'group' => 'home', 'samples' => 5, 'clicks' => 8, 'routes' => 4,
    'depth' => 300, 'active' => 100, 'idle' => 40, 'engaged' => 4];
check(hu_aggregate_report() === [$expected], 'one completed sample per submission and integer sums only');
$mapClick = $routes['hizliulasim/v1/analytics/guide-map-click'];
check($mapClick['methods'] === 'POST' && $mapClick['permission_callback'] === 'hu_activity_authorize', 'provider count protected');
foreach (['{"provider":"x"}', '{"provider":"google","d":1}', '{"provider":"google","provider":"yandex"}', '["google"]'] as $invalid) {
    check($mapClick['callback'](new WP_REST_Request($invalid))->data['status'] === 400, 'invalid provider click');
}
check(hu_aggregate_guide_map_report() === [], 'unrelated page clicks do not count as map clicks');
foreach (['google', 'yandex', 'google'] as $provider) {
    $response = $mapClick['callback'](new WP_REST_Request(json_encode(['provider' => $provider])));
    check($response->status === 204 && $response->headers['Cache-Control'] === 'no-store', 'map click counted');
}
check(hu_aggregate_guide_map_report() === [['day' => $today, 'google' => 2, 'yandex' => 1]], 'provider counts separated');
check(hu_aggregate_report() === [$expected], 'provider count does not change page sample counts');
function esc_html(string $value): string { return htmlspecialchars($value); }
function esc_attr(string $value): string { return htmlspecialchars($value); }
function admin_url(string $url): string { return '/admin/' . $url; }
function esc_url(string $value): string { return htmlspecialchars($value); }
function is_wp_error($value): bool { return $value instanceof WP_Error; }
function current_user_can(string $cap): bool { return $cap === 'manage_options' && $GLOBALS['isAdmin']; }
function number_format_i18n($value, int $places = 0): string { return number_format($value, $places, ',', '.'); }
function render_totals(bool $admin): string {
    $GLOBALS['isAdmin'] = $admin;
    ob_start();
    hu_aggregate_admin_page();
    return ob_get_clean();
}
check(render_totals(false) === '', 'admin rights required');
$html = render_totals(true);
foreach (['Ana sayfa', '>5<', '>8<', '>4<', '>%60,0<', '>20,0 sn<', '>8,0 sn<', '>%20,0<'] as $label) {
    check(str_contains($html, $label), 'report metric ' . $label);
}
check(!str_contains($html, 'Hatlar'), 'small groups absent from HTML');
check(str_contains($html, 'data-label="Google Maps">2<') && str_contains($html, 'data-label="Yandex Maps">1<'), 'provider counts rendered');
foreach ([$oldest, $expired] as $day) {
    $wpdb->totals[$day]['home'] = ['day' => $day] + $expected;
}
check(array_column(hu_aggregate_report(), 'day') === [$today, $oldest], 'newest first, hide expired before cron');
foreach ($actions['hu_activity_cleanup'] as $cleanup) {
    $cleanup();
}
check(isset($wpdb->totals[$oldest]) && !isset($wpdb->totals[$expired]), '30 calendar days retained');
$wpdb->last_error = 'simulated database failure';
check($record($sample)->data['status'] === 503 && hu_aggregate_report() instanceof WP_Error, 'fail closed');
echo "Aggregate checks passed: {$assertions}\n";
