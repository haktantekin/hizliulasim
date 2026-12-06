<?php

declare(strict_types=1);

$fixtureRoot = sys_get_temp_dir() . '/hu-analytics-test-' . bin2hex(random_bytes(8));
$upgradeDirectory = $fixtureRoot . '/wp-admin/includes';
mkdir($upgradeDirectory, 0700, true);
file_put_contents($upgradeDirectory . '/upgrade.php', '<?php // dbDelta is supplied by the harness.');
register_shutdown_function(static function () use ($fixtureRoot, $upgradeDirectory): void {
    unlink($upgradeDirectory . '/upgrade.php');
    rmdir($upgradeDirectory);
    rmdir($fixtureRoot . '/wp-admin');
    rmdir($fixtureRoot);
});
define('ABSPATH', $fixtureRoot . '/');

$actions = $options = $menu = $route = [];
$analyticsTransients = $analyticsRequests = $analyticsResponses = [];
$validRealtimeNonce = false;
$ajaxResponse = [];
$canManageOptions = false;
$assertions = 0;

function check(bool $condition, string $message): void
{
    $GLOBALS['assertions']++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

class WP_Error
{
    public function __construct(public string $code, public string $message, public array $data = []) {}
    public function get_error_code(): string { return $this->code; }
    public function get_error_message(): string { return $this->message; }
}

class WP_REST_Request
{
    public function __construct(private array $headers = [], private string $body = '') {}
    public function get_header(string $name): ?string { return $this->headers[$name] ?? null; }
    public function get_body(): string { return $this->body; }
}

class WP_REST_Response
{
    public array $headers = [];
    public function __construct(public mixed $data, public int $status) {}
    public function header(string $name, string $value): void { $this->headers[$name] = $value; }
}

class WP_REST_Server
{
    public const CREATABLE = 'POST';
}

class TestAnalyticsWpdb
{
    public string $prefix = 'test_';
    public string $last_error = '';
    public bool $schemaVerified = true;
    public bool $failWrites = false;
    public bool $failReads = false;
    public array $schemaQueries = [];
    public array $dailyCounts = [];
    public int $writes = 0;
    public array $lastReadParams = [];

    public function get_charset_collate(): string { return 'DEFAULT CHARACTER SET utf8mb4'; }
    public function esc_like(string $table): string { return addcslashes($table, '_%\\'); }
    public function prepare(string $sql, string ...$params): array { return [$sql, $params]; }

    public function get_var(array $statement): ?string
    {
        check($statement === ['SHOW TABLES LIKE %s', ['test\\_hizliulasim\\_daily\\_page\\_views']], 'checks the requested table with an escaped match');
        return $this->schemaVerified ? 'test_hizliulasim_daily_page_views' : null;
    }

    public function query(array $statement): int|false
    {
        [$sql, $params] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        check($normalized === 'INSERT INTO test_hizliulasim_daily_page_views (view_date, view_count) VALUES (%s, 1) ON DUPLICATE KEY UPDATE view_count = view_count + 1', 'one atomic SQL statement updates a date and aggregate only');
        check(count($params) === 1 && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $params[0]) === 1, 'the day is the sole SQL parameter');
        if ($this->failWrites) {
            return false;
        }
        $day = $params[0];
        $this->dailyCounts[$day] = ($this->dailyCounts[$day] ?? 0) + 1;
        $this->writes++;
        return 1;
    }

    public function get_results(array $statement): array
    {
        [$sql, $this->lastReadParams] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        check($normalized === 'SELECT view_date, view_count FROM test_hizliulasim_daily_page_views WHERE view_date BETWEEN %s AND %s ORDER BY view_date DESC', 'admin selects only dates and daily aggregates');
        if ($this->failReads) {
            $this->last_error = 'test read failure';
            return [];
        }
        [$from, $through] = $this->lastReadParams;
        $rows = $this->dailyCounts;
        krsort($rows);
        $results = [];
        foreach ($rows as $day => $count) {
            if ($day >= $from && $day <= $through) {
                $results[] = (object) ['view_date' => $day, 'view_count' => $count];
            }
        }
        return $results;
    }
}

$wpdb = new TestAnalyticsWpdb();

function add_action(string $hook, callable $handler): void { $GLOBALS['actions'][$hook] = $handler; }
function register_rest_route(string $namespace, string $path, array $args): void { $GLOBALS['route'] = [$namespace, $path, $args]; }
function add_menu_page(mixed ...$args): void { $GLOBALS['menu'] = $args; }
function get_option(string $option): mixed { return $GLOBALS['options'][$option] ?? false; }
function update_option(string $option, mixed $value, bool $autoload): void { $GLOBALS['options'][$option] = $value; }
function dbDelta(string $sql): void { $GLOBALS['wpdb']->schemaQueries[] = $sql; }
function current_user_can(string $capability): bool { return $capability === 'manage_options' && $GLOBALS['canManageOptions']; }
function esc_html(string $text): string { return htmlspecialchars($text, ENT_QUOTES, 'UTF-8'); }
function esc_attr(string $text): string { return esc_html($text); }
function esc_url(string $url): string { return esc_html($url); }
function admin_url(string $path): string { return 'https://cms.example.com/wp-admin/' . $path; }
function wp_create_nonce(string $action): string { return 'test-' . $action; }
function wp_json_encode(mixed $value, int $flags = 0): string|false { return json_encode($value, $flags); }
function get_transient(string $key): mixed { return $GLOBALS['analyticsTransients'][$key]['value'] ?? false; }
function set_transient(string $key, mixed $value, int $expiration): void
{
    $GLOBALS['analyticsTransients'][$key] = ['value' => $value, 'expiration' => $expiration];
}
function wp_safe_remote_get(string $url, array $args): array|WP_Error
{
    $GLOBALS['analyticsRequests'][] = [$url, $args];
    return $GLOBALS['analyticsResponses'][$url] ?? ['status' => 503, 'body' => '{"error":"ga4_not_configured"}'];
}
function wp_remote_retrieve_response_code(array $response): int { return $response['status']; }
function wp_remote_retrieve_body(array $response): string { return $response['body']; }
function is_wp_error(mixed $value): bool { return $value instanceof WP_Error; }
function check_ajax_referer(string $action, string $field, bool $stop): bool { return $GLOBALS['validRealtimeNonce']; }
function wp_send_json_success(mixed $data): void { $GLOBALS['ajaxResponse'] = [200, $data]; }
function wp_send_json_error(mixed $data, int $status): void { $GLOBALS['ajaxResponse'] = [$status, $data]; }
function number_format_i18n(int $number): string { return number_format($number, 0, ',', '.'); }

require_once __DIR__ . '/../mu-plugins/hizliulasim-anonymous-analytics.php';

function dispatch(WP_REST_Request $request): WP_Error|WP_REST_Response
{
    $definition = $GLOBALS['route'][2];
    $allowed = $definition['permission_callback']($request);
    return $allowed === true ? $definition['callback']($request) : $allowed;
}

function render_analytics(): string
{
    ob_start();
    $GLOBALS['menu'][4]();
    return ob_get_clean();
}

$actions['rest_api_init']();
check($route[0] === 'hizliulasim/v1' && $route[1] === '/analytics/page-view' && $route[2]['methods'] === 'POST', 'registers the server-only POST endpoint');
putenv('ANONYMOUS_ANALYTICS_SECRET=');
check(dispatch(new WP_REST_Request())->data['status'] === 503, 'missing server secret disables writes');

$options['hizliulasim_revalidate_secret'] = 'fake-revalidation-key';
$derivedKey = '905f8707f0e31d8e3037b89f791a285756af7e90826b39cc8034235d624f0536';
check(hizliulasim_analytics_secret() === $derivedKey, 'CMS derives the same analytics-only key as web');
check(hizliulasim_analytics_authorize(new WP_REST_Request(['x-hizliulasim-analytics-key' => $derivedKey])) === true, 'accepts the derived key');
check(hizliulasim_analytics_authorize(new WP_REST_Request(['x-hizliulasim-analytics-key' => 'fake-revalidation-key']))->data['status'] === 403, 'never accepts the raw revalidation key');
putenv('ANONYMOUS_ANALYTICS_SECRET=test-analytics-key');
check(hizliulasim_analytics_secret() === 'test-analytics-key', 'a dedicated key takes priority over derivation');
unset($options['hizliulasim_revalidate_secret']);
$goodHeaders = ['x-hizliulasim-analytics-key' => 'test-analytics-key'];
check(dispatch(new WP_REST_Request())->data['status'] === 403, 'missing request key is forbidden');
check(dispatch(new WP_REST_Request(['x-hizliulasim-analytics-key' => 'wrong-key']))->data['status'] === 403, 'incorrect request key is forbidden');
check(dispatch(new WP_REST_Request($goodHeaders, '{}'))->data['status'] === 400, 'authorized requests with bodies are rejected');
check($wpdb->writes === 0 && $wpdb->schemaQueries === [] && $options === [], 'rejected requests do not touch storage');

$today = new DateTimeImmutable('today', new DateTimeZone('Europe/Istanbul'));
$todayKey = $today->format('Y-m-d');
$wpdb->schemaVerified = false;
check(dispatch(new WP_REST_Request($goodHeaders))->data['status'] === 503 && $wpdb->writes === 0 && $options === [], 'unverified schema blocks increments and remains retryable');
$wpdb->schemaVerified = true;

$first = dispatch(new WP_REST_Request($goodHeaders));
$second = dispatch(new WP_REST_Request($goodHeaders));
check($first->status === 204 && $first->data === null && $first->headers['Cache-Control'] === 'no-store', 'authorized empty-body write returns an empty, noncacheable 204');
check($second->status === 204 && $wpdb->dailyCounts === [$todayKey => 2], 'repeated writes aggregate into one Istanbul-date row');
check(count($wpdb->schemaQueries) === 2 && $options === ['hizliulasim_analytics_schema_version' => '1'], 'successful schema migration stays installed');
check(preg_replace('/\s+/', ' ', trim($wpdb->schemaQueries[1])) === 'CREATE TABLE test_hizliulasim_daily_page_views ( view_date date NOT NULL, view_count bigint unsigned NOT NULL DEFAULT 0, PRIMARY KEY (view_date) ) DEFAULT CHARACTER SET utf8mb4;', 'schema contains no user, route, or request fields');

$wpdb->failWrites = true;
check(dispatch(new WP_REST_Request($goodHeaders))->data['status'] === 503 && $wpdb->dailyCounts === [$todayKey => 2], 'failed write reports unavailable and does not invent a count');
$wpdb->failWrites = false;

$actions['admin_menu']();
check(array_slice($menu, 0, 4) === ['Analytics', 'Analytics', 'manage_options', 'hizliulasim-analytics'], 'Analytics admin menu requires manage_options');
check(render_analytics() === '' && $wpdb->lastReadParams === [], 'unauthorized admin callback cannot read stats');
$canManageOptions = true;
$yesterday = $today->modify('-1 day');
$wpdb->dailyCounts[$yesterday->format('Y-m-d')] = 10;
$wpdb->dailyCounts[$today->modify('-30 days')->format('Y-m-d')] = 99;
$html = render_analytics();
check($wpdb->lastReadParams === [$today->modify('-29 days')->format('Y-m-d'), $todayKey], 'report is restricted to the last 30 days, inclusive');
check(str_contains($html, '<h2>Bugün</h2>') && str_contains($html, '<strong>2</strong> sayfa görüntülemesi'), 'admin renders today’s full count');
check(str_contains($html, '<h2>Son 30 gün</h2>') && str_contains($html, '<table') && str_contains($html, $today->format('d.m.Y')) && str_contains($html, '<td>10</td>') && !str_contains($html, '<td>99</td>'), 'history table displays in-range records only');
check(!str_contains($html, 'test-analytics-key'), 'admin output never renders the server key');
check(str_contains($html, 'Kayıt yok') && str_contains($html, 'Google Analytics bağlantısı gerekli') && !str_contains($html, 'data-ajax-url='), 'daily chart works before GA4 setup and the disconnected realtime panel does not poll');

$wpdb->dailyCounts = [];
check(str_contains(render_analytics(), '<strong>0</strong> sayfa görüntülemesi'), 'shows zero for a day with no records');
$wpdb->failReads = true;
check(str_contains(render_analytics(), 'Görüntüleme sayıları şu anda alınamıyor.'), 'database read failure shows an unavailable state');

$analyticsRequests = [];
$readRealtime = $actions['wp_ajax_hizliulasim_analytics_realtime'];
$canManageOptions = false;
$validRealtimeNonce = true;
$readRealtime();
check($ajaxResponse === [403, ['error' => 'forbidden']] && $analyticsRequests === [], 'non-admin cannot call realtime reporting');
$canManageOptions = true;
$validRealtimeNonce = false;
$readRealtime();
check($ajaxResponse === [403, ['error' => 'forbidden']] && $analyticsRequests === [], 'missing nonce blocks realtime reporting');
$validRealtimeNonce = true;
$readRealtime();
check($ajaxResponse === [503, ['error' => 'ga4_not_configured']] && $analyticsTransients === [], 'unconfigured reports are distinct from zero and are not cached');

$analyticsBase = 'https://hizliulasim.com/api/analytics/summary?report=';
$analyticsResponses[$analyticsBase . 'history'] = ['status' => 200, 'body' => '{"users7d":0,"users30d":52}'];
$history = hizliulasim_analytics_get_report('history');
check($history === ['users7d' => 0, 'users30d' => 52], 'valid GA4 period totals are shown unchanged, including a real zero');
[$reportUrl, $reportArguments] = $analyticsRequests[array_key_last($analyticsRequests)];
check($reportUrl === $analyticsBase . 'history' && $reportArguments['redirection'] === 0, 'report connection uses the canonical HTTPS endpoint without redirects');
check($reportArguments['headers']['X-Hizliulasim-Analytics-Report-Key'] === hash_hmac('sha256', 'hizliulasim/analytics/summary/v1', 'test-analytics-key'), 'reports use a scoped key, not the page counter key');
$reportCalls = count($analyticsRequests);
check(hizliulasim_analytics_get_report('history') === $history && count($analyticsRequests) === $reportCalls, 'history cache avoids repeated reporting calls');

$analyticsResponses[$analyticsBase . 'realtime'] = ['status' => 200, 'body' => '{"activeUsers":2,"minutes":[2]}'];
$readRealtime();
check($ajaxResponse === [502, ['error' => 'ga4_unavailable']], 'malformed minutes do not replace a realtime count with zero');
$live = ['activeUsers' => 2, 'minutes' => array_fill(0, 30, 2)];
$analyticsResponses[$analyticsBase . 'realtime']['body'] = json_encode($live);
$readRealtime();
check($ajaxResponse === [200, $live], 'realtime returns the distinct 30-minute total, not the sum of per-minute counts');
check($analyticsTransients['hizliulasim_ga4_report_v1_realtime']['expiration'] === 20, 'realtime retains only a short-lived aggregate report');

$wpdb->failReads = false;
$wpdb->last_error = '';
$wpdb->dailyCounts = [$todayKey => 2, $yesterday->format('Y-m-d') => 10];
$connected = render_analytics();
check(str_contains($connected, '>Tekil kullanıcılar</h2>') && str_contains($connected, '>52</p>') && str_contains($connected, 'data-active>2</p>'), 'dashboard shows the separate period and distinct realtime totals');
check(substr_count($connected, 'class="hu-analytics-bar') === 60 && str_contains($connected, 'data-ajax-url='), 'connected admin renders both 30-point charts and same-origin refresh settings');

echo "PASS ({$assertions} anonymous analytics checks)\n";
