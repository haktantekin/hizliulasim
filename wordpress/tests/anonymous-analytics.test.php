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
    public bool $minuteSchemaVerified = true;
    public bool $failWrites = false;
    public bool $failReads = false;
    public bool $failMinuteReads = false;
    private bool $errorsSuppressed = false;
    public array $schemaQueries = [];
    public array $dailyCounts = [];
    public array $minuteCounts = [];
    public int $writes = 0;
    public array $lastReadParams = [];
    public int $minuteReads = 0;

    public function get_charset_collate(): string { return 'DEFAULT CHARACTER SET utf8mb4'; }
    public function esc_like(string $table): string { return addcslashes($table, '_%\\'); }
    public function prepare(string $sql, string|int ...$params): array { return [$sql, $params]; }
    public function suppress_errors(bool $suppress = true): bool
    {
        $previous = $this->errorsSuppressed;
        $this->errorsSuppressed = $suppress;
        return $previous;
    }

    public function get_var(array $statement): ?string
    {
        if ($statement === ['SHOW TABLES LIKE %s', ['test\\_hizliulasim\\_realtime\\_page\\_views']]) {
            return $this->minuteSchemaVerified ? 'test_hizliulasim_realtime_page_views' : null;
        }
        check($statement === ['SHOW TABLES LIKE %s', ['test\\_hizliulasim\\_daily\\_page\\_views']], 'checks the requested table with an escaped match');
        return $this->schemaVerified ? 'test_hizliulasim_daily_page_views' : null;
    }

    public function query(array $statement): int|false
    {
        [$sql, $params] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_realtime_page_views ')) {
            check($normalized === 'INSERT INTO test_hizliulasim_realtime_page_views (slot, epoch_minute, view_count) VALUES (%d, %d, 1) ON DUPLICATE KEY UPDATE view_count = CASE WHEN epoch_minute = %d THEN view_count + 1 WHEN epoch_minute < %d THEN 1 ELSE view_count END, epoch_minute = GREATEST(epoch_minute, %d)', 'the minute upsert increments a current slot and protects newer data');
            [$slot, $minute] = $params;
            check($params === [$minute % 30, $minute, $minute, $minute, $minute], 'minute update accepts only its slot and timestamp');
            $current = $this->minuteCounts[$slot] ?? null;
            if ($current === null || $current['epoch_minute'] < $minute) {
                $this->minuteCounts[$slot] = ['epoch_minute' => $minute, 'view_count' => 1];
            } elseif ($current['epoch_minute'] === $minute) {
                $this->minuteCounts[$slot]['view_count']++;
            }
            return 1;
        }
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
        [$sql, $params] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        $this->last_error = '';
        if (str_contains($normalized, 'FROM test_hizliulasim_realtime_page_views ')) {
            check($normalized === 'SELECT epoch_minute, view_count FROM test_hizliulasim_realtime_page_views WHERE epoch_minute BETWEEN %d AND %d ORDER BY epoch_minute ASC', 'realtime reads only minutes and view totals');
            $this->minuteReads++;
            if ($this->failMinuteReads) {
                $this->last_error = 'test minute read failure';
                return [];
            }
            [$from, $through] = $params;
            check($through - $from === 29, 'realtime reads a 30-minute inclusive range');
            $results = [];
            foreach ($this->minuteCounts as $record) {
                if ($record['epoch_minute'] >= $from && $record['epoch_minute'] <= $through) {
                    $results[] = (object) $record;
                }
            }
            return $results;
        }
        $this->lastReadParams = $params;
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
check(count($wpdb->schemaQueries) === 3 && $options === ['hizliulasim_analytics_schema_version' => '2'], 'successful schema migration stays installed');
check(preg_replace('/\s+/', ' ', trim($wpdb->schemaQueries[1])) === 'CREATE TABLE test_hizliulasim_daily_page_views ( view_date date NOT NULL, view_count bigint unsigned NOT NULL DEFAULT 0, PRIMARY KEY (view_date) ) DEFAULT CHARACTER SET utf8mb4;', 'schema contains no user, route, or request fields');
check(preg_replace('/\s+/', ' ', trim($wpdb->schemaQueries[2])) === 'CREATE TABLE test_hizliulasim_realtime_page_views ( slot tinyint unsigned NOT NULL, epoch_minute bigint unsigned NOT NULL, view_count bigint unsigned NOT NULL DEFAULT 0, PRIMARY KEY (slot) ) DEFAULT CHARACTER SET utf8mb4;', 'minute schema only contains a fixed slot, a time bucket and a count');
check(hizliulasim_analytics_realtime()['views'] === 2, 'successful page views also increment the minute total');

$options['hizliulasim_analytics_schema_version'] = '1';
$wpdb->minuteSchemaVerified = false;
check(dispatch(new WP_REST_Request($goodHeaders))->status === 204 && $wpdb->dailyCounts === [$todayKey => 3], 'an unavailable minute migration preserves the existing daily count');
check(is_wp_error(hizliulasim_analytics_realtime()), 'an unavailable minute migration never reports a fake zero');
check(count($wpdb->schemaQueries) === 5 && $wpdb->schemaQueries[2] === $wpdb->schemaQueries[3] && $wpdb->schemaQueries[3] === $wpdb->schemaQueries[4], 'version-one migration only retries the minute schema');
$wpdb->minuteSchemaVerified = true;
check(hizliulasim_analytics_realtime()['views'] === 2 && $options['hizliulasim_analytics_schema_version'] === '2', 'minute reads recover after migration while retaining previous counts');

$wpdb->failWrites = true;
check(dispatch(new WP_REST_Request($goodHeaders))->data['status'] === 503 && $wpdb->dailyCounts === [$todayKey => 3] && hizliulasim_analytics_realtime()['views'] === 2, 'failed daily write reports unavailable and does not increment minutes');
$wpdb->failWrites = false;

$actions['admin_menu']();
check(array_slice($menu, 0, 4) === ['Analytics', 'Analytics', 'manage_options', 'hizliulasim-analytics'], 'Analytics admin menu requires manage_options');
check(render_analytics() === '' && $wpdb->lastReadParams === [], 'unauthorized admin callback cannot read stats');
$canManageOptions = true;
$yesterday = $today->modify('-1 day');
$wpdb->dailyCounts[$yesterday->format('Y-m-d')] = 10;
$wpdb->dailyCounts[$today->modify('-7 days')->format('Y-m-d')] = 5;
$wpdb->dailyCounts[$today->modify('-30 days')->format('Y-m-d')] = 99;
$html = render_analytics();
check($wpdb->lastReadParams === [$today->modify('-29 days')->format('Y-m-d'), $todayKey], 'report is restricted to the last 30 days, inclusive');
check(str_contains($html, '<h2>Bugün</h2>') && str_contains($html, '<strong>3</strong> sayfa görüntülemesi'), 'admin renders today’s full count');
check(str_contains($html, '<h2>Son 30 gün</h2>') && str_contains($html, '<table') && str_contains($html, $today->format('d.m.Y')) && str_contains($html, '<td>10</td>') && !str_contains($html, '<td>99</td>'), 'history table displays in-range records only');
check(!str_contains($html, 'test-analytics-key'), 'admin output never renders the server key');
check(preg_match('/<h3>Son 7 gün<\/h3>\s*<p class="hu-analytics-metric-value">13<\/p>/', $html) === 1, 'seven-day total includes today and excludes the seventh prior date');
check(preg_match('/<h3>Son 30 gün<\/h3>\s*<p class="hu-analytics-metric-value">18<\/p>/', $html) === 1, '30-day total includes only the displayed days');
check(str_contains($html, 'Kayıt yok') && str_contains($html, 'data-views>2</p>') && !str_contains($html, 'Tekil kullanıcı'), 'dashboard labels anonymous page views and displays the realtime total');
check(substr_count($html, 'class="hu-analytics-bar') === 60 && str_contains($html, 'data-ajax-url='), 'dashboard renders both 30-point charts and same-origin refresh settings');

$wpdb->dailyCounts = [];
check(str_contains(render_analytics(), '<strong>0</strong> sayfa görüntülemesi'), 'shows zero for a day with no records');
$wpdb->failReads = true;
check(str_contains(render_analytics(), 'Görüntüleme sayıları şu anda alınamıyor.'), 'database read failure shows an unavailable state');

$minuteReadCount = $wpdb->minuteReads;
$readRealtime = $actions['wp_ajax_hizliulasim_analytics_realtime'];
$canManageOptions = false;
$validRealtimeNonce = true;
$readRealtime();
check($ajaxResponse === [403, ['error' => 'forbidden']] && $wpdb->minuteReads === $minuteReadCount, 'non-admin cannot call realtime reporting');
$canManageOptions = true;
$validRealtimeNonce = false;
$readRealtime();
check($ajaxResponse === [403, ['error' => 'forbidden']] && $wpdb->minuteReads === $minuteReadCount, 'missing nonce blocks realtime reporting');
$validRealtimeNonce = true;
$wpdb->failMinuteReads = true;
$readRealtime();
check($ajaxResponse === [503, ['error' => 'analytics_unavailable']], 'minute read failure is distinct from zero');
$wpdb->failMinuteReads = false;
$minute = intdiv(time(), 60);
$wpdb->minuteCounts = [
    ($minute - 29) % 30 => ['epoch_minute' => $minute - 29, 'view_count' => 4],
    ($minute - 2) % 30 => ['epoch_minute' => $minute - 2, 'view_count' => 6],
    $minute % 30 => ['epoch_minute' => $minute - 30, 'view_count' => 100],
];
$expectedMinutes = array_fill(0, 30, 0);
$expectedMinutes[0] = 4;
$expectedMinutes[27] = 6;
$readRealtime();
check($ajaxResponse === [200, ['views' => 10, 'minutes' => $expectedMinutes]], 'AJAX returns the sum and a zero-filled ordered series, excluding a stale slot');
check(dispatch(new WP_REST_Request($goodHeaders))->status === 204, 'a page view after rollover succeeds');
$readRealtime();
check($ajaxResponse[0] === 200 && $ajaxResponse[1]['views'] === 11 && count($wpdb->minuteCounts) === 3, 'a new minute replaces an expired slot without adding rows');

echo "PASS ({$assertions} anonymous analytics checks)\n";
