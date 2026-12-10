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

$actions = $options = $menu = $routes = [];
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
    public bool $presenceSchemaVerified = true;
    public bool $pagesSchemaVerified = true;
    public bool $failWrites = false;
    public bool $failPresenceWrites = false;
    public bool $failPresenceReads = false;
    public bool $failUniqueWrites = false;
    public bool $failUniqueReads = false;
    public bool $failUniqueTotals = false;
    private bool $errorsSuppressed = false;
    public array $schemaQueries = [];
    public array $dailyCounts = [];
    public array $minuteCounts = [];
    public array $presenceRows = [];
    public array $uniqueRows = [];
    public int $writes = 0;
    public int $presenceReads = 0;
    public int $uniqueReads = 0;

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
        if ($statement === ['SHOW TABLES LIKE %s', ['test\\_hizliulasim\\_analytics\\_presence']]) {
            return $this->presenceSchemaVerified ? 'test_hizliulasim_analytics_presence' : null;
        }
        if ($statement === ['SHOW TABLES LIKE %s', ['test\\_hizliulasim\\_analytics\\_pages']]) {
            return $this->pagesSchemaVerified ? 'test_hizliulasim_analytics_pages' : null;
        }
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
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_presence ')) {
            check($normalized === 'INSERT INTO test_hizliulasim_analytics_presence (tab_hash, seen_at, page_path, page_sequence) VALUES (%s, %d, %s, %d) ON DUPLICATE KEY UPDATE seen_at = IF(%d = 0 OR page_sequence <= %d, GREATEST(seen_at, %d), seen_at), page_path = IF(page_sequence < %d, %s, page_path), page_sequence = GREATEST(page_sequence, %d)', 'presence writes compare against the stored sequence before updating it');
            [$tabHash, $seenAt, $path, $sequence] = $params;
            check(preg_match('/^[a-f0-9]{64}$/D', $tabHash) === 1
                && $params === [$tabHash, $seenAt, $path, $sequence, $sequence, $sequence, $seenAt, $sequence, $path, $sequence], 'presence receives a hash, seconds, path and matching sequence checks');
            if ($this->failPresenceWrites) {
                return false;
            }
            $current = $this->presenceRows[$tabHash] ?? ['seen_at' => $seenAt, 'page_path' => $path, 'page_sequence' => $sequence];
            if ($sequence === 0 || $sequence >= $current['page_sequence']) {
                $current['seen_at'] = max($current['seen_at'], $seenAt);
            }
            if ($sequence > $current['page_sequence']) {
                $current['page_path'] = $path;
                $current['page_sequence'] = $sequence;
            }
            $this->presenceRows[$tabHash] = $current;
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_pages ')) {
            [$day, $tabHash, $sitePath] = $params;
            $values = count($params) === 3 ? '(%s, %s, %s)' : '(%s, %s, %s), (%s, %s, %s)';
            check($normalized === "INSERT INTO test_hizliulasim_analytics_pages (view_date, tab_hash, page_path) VALUES {$values} ON DUPLICATE KEY UPDATE view_date = test_hizliulasim_analytics_pages.view_date", 'daily writes are idempotent for the date, tab and page');
            check($sitePath === '' && preg_match('/^[a-f0-9]{64}$/D', $tabHash) === 1
                && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $day) === 1, 'each visit writes a hashed site-wide session marker');
            if (count($params) !== 3) {
                check(count($params) === 6 && $params[3] === $day && $params[4] === $tabHash && str_starts_with($params[5], '/'), 'page details share the date and session, with a nonempty public path');
            }
            if ($this->failUniqueWrites) {
                return false;
            }
            foreach (array_chunk($params, 3) as [$date, $hash, $path]) {
                $this->uniqueRows[$date][$hash][$path] = true;
            }
            return 1;
        }
        if ($normalized === 'DELETE FROM test_hizliulasim_analytics_presence WHERE seen_at <= %d') {
            $this->presenceRows = array_filter($this->presenceRows, static fn(array $row): bool => $row['seen_at'] > $params[0]);
            return 1;
        }
        if ($normalized === 'DELETE FROM test_hizliulasim_analytics_pages WHERE view_date < %s') {
            $this->uniqueRows = array_filter($this->uniqueRows, static fn(string $date): bool => $date >= $params[0], ARRAY_FILTER_USE_KEY);
            return 1;
        }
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

    public function get_row(array $statement): ?object
    {
        [$sql, $params] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        check($normalized === "SELECT COUNT(DISTINCT IF(view_date >= %s, tab_hash, NULL)) AS last_7, COUNT(DISTINCT tab_hash) AS last_30 FROM test_hizliulasim_analytics_pages WHERE page_path = '' AND view_date BETWEEN %s AND %s", 'period totals deduplicate the tab across dates and exclude page-specific rows');
        [$from7, $from30, $through] = $params;
        check($from7 === (new DateTimeImmutable($through))->modify('-6 days')->format('Y-m-d')
            && $from30 === (new DateTimeImmutable($through))->modify('-29 days')->format('Y-m-d'), 'period totals include today in both windows');
        $this->last_error = '';
        if ($this->failUniqueTotals) {
            $this->last_error = 'test unique totals read failure';
            return null;
        }
        $last7 = $last30 = [];
        foreach ($this->uniqueRows as $date => $tabs) {
            if ($date < $from30 || $date > $through) {
                continue;
            }
            foreach ($tabs as $hash => $paths) {
                if (isset($paths[''])) {
                    $last30[$hash] = true;
                    if ($date >= $from7) {
                        $last7[$hash] = true;
                    }
                }
            }
        }
        return (object) ['last_7' => (string) count($last7), 'last_30' => (string) count($last30)];
    }

    public function get_results(array $statement): array
    {
        [$sql, $params] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        $this->last_error = '';
        if (str_contains($normalized, 'FROM test_hizliulasim_analytics_presence ')) {
            check($normalized === 'SELECT seen_at, page_path, COUNT(*) AS session_count FROM test_hizliulasim_analytics_presence WHERE seen_at > %d AND seen_at <= %d GROUP BY seen_at, page_path', 'live report reads net presence only');
            $this->presenceReads++;
            if ($this->failPresenceReads) {
                $this->last_error = 'test presence read failure';
                return [];
            }
            [$from, $through] = $params;
            check($through - $from === 1_800, 'live report uses a 30-minute window');
            $groups = [];
            foreach ($this->presenceRows as $record) {
                ['seen_at' => $seenAt, 'page_path' => $path] = $record;
                if ($seenAt > $from && $seenAt <= $through) {
                    $groups[$seenAt][$path] = ($groups[$seenAt][$path] ?? 0) + 1;
                }
            }
            $results = [];
            foreach ($groups as $seenAt => $paths) {
                foreach ($paths as $path => $count) {
                    $results[] = (object) ['seen_at' => (string) $seenAt, 'page_path' => $path, 'session_count' => (string) $count];
                }
            }
            return $results;
        }
        $this->uniqueReads++;
        if ($this->failUniqueReads) {
            $this->last_error = 'test unique history read failure';
            return [];
        }
        if (str_starts_with($normalized, 'SELECT page_path, COUNT(*)')) {
            check($normalized === "SELECT page_path, COUNT(*) AS view_count FROM test_hizliulasim_analytics_pages WHERE view_date = %s AND page_path <> '' GROUP BY page_path ORDER BY view_count DESC, page_path ASC LIMIT 26 OFFSET %d", 'daily page report counts distinct tab rows and omits the site-wide marker');
            [$date, $offset] = $params;
            $counts = [];
            foreach ($this->uniqueRows[$date] ?? [] as $paths) {
                foreach ($paths as $path => $exists) {
                    if ($path !== '') {
                        $counts[$path] = ($counts[$path] ?? 0) + 1;
                    }
                }
            }
            ksort($counts, SORT_STRING);
            arsort($counts, SORT_NUMERIC);
            $results = [];
            foreach (array_slice($counts, $offset, 26, true) as $path => $count) {
                $results[] = (object) ['page_path' => $path, 'view_count' => (string) $count];
            }
            return $results;
        }
        check(preg_match("~^SELECT view_date, COUNT\\(\\*\\) AS view_count FROM test_hizliulasim_analytics_pages WHERE page_path = '' AND view_date BETWEEN %s AND %s GROUP BY view_date(?: ORDER BY view_date (?:ASC|DESC))?$~D", $normalized) === 1, 'daily history only reads deduplicated site-wide date buckets');
        [$from, $through] = $params;
        $results = [];
        foreach ($this->uniqueRows as $day => $tabs) {
            if ($day >= $from && $day <= $through) {
                $count = count(array_filter($tabs, static fn(array $paths): bool => isset($paths[''])));
                if ($count > 0) {
                    $results[] = (object) ['view_date' => $day, 'view_count' => (string) $count];
                }
            }
        }
        return $results;
    }
}

$wpdb = new TestAnalyticsWpdb();

function add_action(string $hook, callable $handler): void { $GLOBALS['actions'][$hook] = $handler; }
function register_rest_route(string $namespace, string $path, array $args): void { $GLOBALS['routes'][$path] = [$namespace, $args]; }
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

function dispatch(WP_REST_Request $request, string $path = '/analytics/page-view'): WP_Error|WP_REST_Response
{
    $definition = $GLOBALS['routes'][$path][1];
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
foreach (['/analytics/page-view', '/analytics/presence'] as $path) {
    [$namespace, $definition] = $routes[$path];
    check($namespace === 'hizliulasim/v1' && $definition['methods'] === 'POST', "registers the server-only POST endpoint {$path}");
}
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
$options['hizliulasim_analytics_schema_version'] = '1';
$wpdb->minuteSchemaVerified = false;
check(dispatch(new WP_REST_Request($goodHeaders))->status === 204 && $wpdb->dailyCounts === [$todayKey => 3], 'an unavailable legacy minute migration preserves the old daily total');
check($options['hizliulasim_analytics_schema_version'] === '1', 'failed legacy minute migration remains retryable');
$wpdb->minuteSchemaVerified = true;
$wpdb->failWrites = true;
check(dispatch(new WP_REST_Request($goodHeaders))->data['status'] === 503 && $wpdb->dailyCounts === [$todayKey => 3], 'failed legacy daily write reports unavailable');
$wpdb->failWrites = false;

$legacyViews = $wpdb->dailyCounts;
$legacyMinutes = $wpdb->minuteCounts;
$legacySchema = $options['hizliulasim_analytics_schema_version'];
$emptyLive = hizliulasim_analytics_realtime();
check($emptyLive === ['presence' => ['now' => 0, 'last_5' => 0, 'last_30' => 0], 'minutes' => array_fill(0, 30, 0), 'pages' => []], 'old raw view data does not appear in a live unique report');
$emptyHistory = hizliulasim_analytics_history($today);
check($emptyHistory['last_7'] === 0 && $emptyHistory['last_30'] === 0
    && array_sum(array_column($emptyHistory['series'], 'count')) === 0, 'old raw views do not populate unique date history');

$presencePath = '/analytics/presence';
$presenceOption = 'hizliulasim_analytics_presence_schema_version';
$pagesOption = 'hizliulasim_analytics_pages_schema_version';
$tabHeader = 'x-hizliulasim-analytics-tab';
$tabA = '8796da67-955c-41ba-88cd-3398d68950a1';
$tabB = 'db718df9-0c76-4e11-9c49-1bcd74c1c4d7';
$tabC = 'e1835241-2801-45e1-bab1-38964389943f';
$tabAHash = hash('sha256', $tabA);
$tabBHash = hash('sha256', $tabB);
$tabCHash = hash('sha256', $tabC);
$pageA = '/otobus-hatlari/89m';
$pageB = '/ulasim-rehberi';
function session_request(array $auth, string $token, int $sequence, ?string $path = null): WP_REST_Request
{
    $headers = $auth + [
        'x-hizliulasim-analytics-tab' => $token,
        'x-hizliulasim-analytics-sequence' => (string) $sequence,
    ];
    if ($path !== null) {
        $headers['x-hizliulasim-analytics-path'] = $path;
    }
    return new WP_REST_Request($headers);
}

check(dispatch(session_request([], $tabA, 1, $pageA), $presencePath)->data['status'] === 403, 'presence requires the same server key as a page view');
check(dispatch(new WP_REST_Request($goodHeaders + [$tabHeader => $tabA], '{}'), $presencePath)->data['status'] === 400, 'presence rejects a body');
check(dispatch(new WP_REST_Request($goodHeaders), $presencePath)->data['status'] === 400, 'presence requires a tab ID');
foreach ([strtoupper($tabA), '8796da67-955c-51ba-88cd-3398d68950a1', '8796da67-955c-41ba-78cd-3398d68950a1'] as $invalidTab) {
    check(dispatch(session_request($goodHeaders, $invalidTab, 1, $pageA), $presencePath)->data['status'] === 400, 'presence requires a lowercase UUIDv4 and the RFC variant');
}
check($wpdb->presenceRows === [] && $wpdb->uniqueRows === [], 'rejected heartbeats store nothing');

unset($options[$presenceOption]);
$wpdb->presenceSchemaVerified = false;
$firstTabRequest = session_request($goodHeaders, $tabA, 1, '/OTOBUS-HATLARI/89M/');
check(dispatch($firstTabRequest, $presencePath)->data['status'] === 503 && !isset($options[$presenceOption]), 'presence installation fails closed and remains retryable');
check(is_wp_error(hizliulasim_analytics_realtime()), 'missing presence schema never returns a misleading zero');
$wpdb->presenceSchemaVerified = true;
$firstView = dispatch($firstTabRequest);
check($firstView->status === 204 && $firstView->data === null && $firstView->headers['Cache-Control'] === 'no-store', 'a unique page view returns an empty noncacheable 204');
check($options[$presenceOption] === '1' && $options[$pagesOption] === '1' && $options['hizliulasim_analytics_schema_version'] === $legacySchema, 'new tables have independent versions and leave legacy metadata intact');
$detailDdl = preg_replace('/\s+/', ' ', implode(' ', $wpdb->schemaQueries));
check(str_contains($detailDdl, 'PRIMARY KEY (tab_hash), KEY seen_at (seen_at)')
    && str_contains($detailDdl, 'page_sequence int unsigned NOT NULL DEFAULT 0'), 'presence schema holds a single latest sequenced page per hashed tab');
check(str_contains($detailDdl, 'PRIMARY KEY (view_date,tab_hash,page_path)'), 'daily schema deduplicates a tab per day and page');
check($wpdb->uniqueRows === [$todayKey => [$tabAHash => ['' => true, $pageA => true]]], 'the initial page and site-wide marker use the same hash and canonical path');
check(array_keys($wpdb->presenceRows) === [$tabAHash] && $wpdb->presenceRows[$tabAHash]['page_path'] === $pageA, 'live storage uses the hash, never the submitted tab ID');

$secondTabRequest = session_request($goodHeaders, $tabA, 2, $pageB);
check(dispatch($secondTabRequest)->status === 204 && dispatch($secondTabRequest)->status === 204, 'repeated page views can be retried');
check($wpdb->uniqueRows[$todayKey][$tabAHash] === ['' => true, $pageA => true, $pageB => true]
    && count($wpdb->uniqueRows[$todayKey]) === 1, 'same tab visits two historical pages but is counted once per date and per page');
$live = hizliulasim_analytics_realtime();
check($live['presence'] === ['now' => 1, 'last_5' => 1, 'last_30' => 1]
    && array_sum($live['minutes']) === 1 && $live['pages'] === [['path' => $pageB, 'sessions' => 1]], 'A to B keeps exactly one live tab on its latest page');

$latest = $wpdb->presenceRows[$tabAHash];
check(hizliulasim_analytics_track_presence($tabA, $latest['seen_at'] + 15, $pageA, 1)
    && $wpdb->presenceRows[$tabAHash] === $latest, 'delayed A neither switches B nor refreshes B activity');
check(hizliulasim_analytics_track_presence($tabA, $latest['seen_at'] - 15, $pageB, 2)
    && $wpdb->presenceRows[$tabAHash] === $latest, 'same sequence with an older timestamp cannot make the tab stale');
$historyBeforePresence = $wpdb->uniqueRows;
$heartbeat = dispatch($secondTabRequest, $presencePath);
check($heartbeat->status === 204 && $heartbeat->data === null && $heartbeat->headers['Cache-Control'] === 'no-store'
    && $wpdb->uniqueRows === $historyBeforePresence, 'heartbeat never adds a historical view');
check(dispatch(session_request($goodHeaders, $tabA, 3), $presencePath)->status === 204, 'a pathless heartbeat can move the latest sequence');
$live = hizliulasim_analytics_realtime();
check($live['presence']['last_30'] === 1 && $live['pages'] === [] && $wpdb->presenceRows[$tabAHash]['page_path'] === '', 'pathless transition clears the old public label without dropping the tab');
check($wpdb->uniqueRows === $historyBeforePresence, 'a pathless heartbeat also leaves date history untouched');

check(dispatch(session_request($goodHeaders, $tabB, 1, $pageB))->status === 204, 'a new tab can visit the same public page');
check(dispatch(session_request($goodHeaders, $tabC, 1, '/profil/secret?token=fixture'))->status === 204, 'private path input can only produce a site-wide marker');
check($wpdb->uniqueRows[$todayKey][$tabCHash] === ['' => true]
    && $wpdb->presenceRows[$tabCHash]['page_path'] === '', 'private query or path data is never captured');
$live = hizliulasim_analytics_realtime();
check($live['presence']['last_30'] === 3 && $live['pages'] === [['path' => $pageB, 'sessions' => 1]], 'live page breakdown shows only current classified tab locations');
$dailyPages = hizliulasim_analytics_pages_by_day($todayKey, 0);
check(array_column($dailyPages, 'page_path') === [$pageB, $pageA]
    && array_map('intval', array_column($dailyPages, 'view_count')) === [2, 1], 'page breakdown counts unique tabs per page and sorts by count');
check(array_column(hizliulasim_analytics_pages_by_day($todayKey, 1), 'page_path') === [$pageA], 'daily page breakdown supports offsets');
check($wpdb->dailyCounts === $legacyViews && $wpdb->minuteCounts === $legacyMinutes, 'token-bearing requests leave old aggregate totals intact');
check(dispatch(new WP_REST_Request($goodHeaders + [$tabHeader => 'invalid']))->status === 204
    && $wpdb->dailyCounts[$todayKey] === $legacyViews[$todayKey] + 1 && count($wpdb->uniqueRows[$todayKey]) === 3, 'malformed optional tab header preserves legacy aggregate behavior without becoming a unique tab');

$wpdb->failPresenceWrites = true;
check(dispatch($secondTabRequest, $presencePath)->data['status'] === 503, 'presence storage failure reports unavailable');
check(dispatch($secondTabRequest)->data['status'] === 503 && count($wpdb->uniqueRows[$todayKey]) === 3, 'a partial unique view write reports unavailable and keeps deduplicated history');
$wpdb->failPresenceWrites = false;
$wpdb->failUniqueWrites = true;
check(dispatch($secondTabRequest)->data['status'] === 503 && count($wpdb->uniqueRows[$todayKey]) === 3, 'daily unique storage failure is surfaced');
$wpdb->failUniqueWrites = false;
check(dispatch($secondTabRequest)->status === 204 && count($wpdb->uniqueRows[$todayKey]) === 3, 'retry after a partial failure remains idempotent');

$yesterday = $today->modify('-1 day')->format('Y-m-d');
$fromSeven = $today->modify('-6 days')->format('Y-m-d');
$outsideSeven = $today->modify('-7 days')->format('Y-m-d');
$fromThirty = $today->modify('-29 days')->format('Y-m-d');
$outsideThirty = $today->modify('-30 days')->format('Y-m-d');
foreach ([
    [$tabA, $yesterday],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830c', $yesterday],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830c', $fromSeven],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830d', $outsideSeven],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830e', $fromThirty],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830f', $outsideThirty],
] as [$token, $date]) {
    check(hizliulasim_analytics_track_day($token, $date, $pageA), 'history date fixture is inserted through the real writer');
}
$history = hizliulasim_analytics_history($today);
check(count($history['series']) === 30 && $history['series'][0]['date']->format('Y-m-d') === $fromThirty
    && $history['series'][0]['count'] === 1 && $history['series'][28]['count'] === 2
    && $history['series'][29]['count'] === 3, 'date chart preserves individual date totals in the inclusive 30-day window');
check($history['last_7'] === 4 && $history['last_30'] === 6, '7 and 30 day totals count each hash once across dates and omit older records');

$readRealtime = $actions['wp_ajax_hizliulasim_analytics_realtime'];
$actions['admin_menu']();
check(array_slice($menu, 0, 4) === ['Analytics', 'Analytics', 'manage_options', 'hizliulasim-analytics'], 'admin page requires manage_options');
$readsBefore = [$wpdb->presenceReads, $wpdb->uniqueReads];
check(render_analytics() === '' && [$wpdb->presenceReads, $wpdb->uniqueReads] === $readsBefore, 'unauthorized dashboard cannot read metrics');
$validRealtimeNonce = true;
$readRealtime();
check($ajaxResponse === [403, ['error' => 'forbidden']] && $wpdb->presenceReads === $readsBefore[0], 'non-admin cannot access live AJAX');
$canManageOptions = true;
$validRealtimeNonce = false;
$readRealtime();
check($ajaxResponse === [403, ['error' => 'forbidden']] && $wpdb->presenceReads === $readsBefore[0], 'invalid nonce cannot access live AJAX');
$validRealtimeNonce = true;

$bucketNow = time();
$wpdb->presenceRows = [];
foreach ([[$bucketNow - 30, $pageA], [$bucketNow - 180, $pageA], [$bucketNow - 600, $pageB],
    [$bucketNow - 1_800, $pageA], [$bucketNow + 90, $pageA]] as $index => [$seenAt, $path]) {
    $wpdb->presenceRows[hash('sha256', (string) $index)] = ['seen_at' => $seenAt, 'page_path' => $path, 'page_sequence' => 1];
}
$readRealtime();
$live = $ajaxResponse[1];
check($ajaxResponse[0] === 200 && $live['presence'] === ['now' => 1, 'last_5' => 2, 'last_30' => 3]
    && count($live['minutes']) === 30 && array_sum($live['minutes']) === 3, 'live windows use the unique latest timestamps and exclude expired or future rows');
check($live['pages'] === [['path' => $pageA, 'sessions' => 2], ['path' => $pageB, 'sessions' => 1]]
    && !str_contains(wp_json_encode($ajaxResponse), $tabAHash), 'live AJAX returns only aggregate latest page counts');
$wpdb->failPresenceReads = true;
$readRealtime();
check($ajaxResponse === [503, ['error' => 'analytics_unavailable']], 'live read failure is distinct from an empty report');
check(hizliulasim_analytics_history($today)['last_30'] === 6, 'live failure does not alter daily totals');
check(str_contains(render_analytics(), 'Canlı veri şu anda alınamıyor.'), 'admin renders an unavailable state for failed live reads');
$wpdb->failPresenceReads = false;
$wpdb->failUniqueReads = true;
check(hizliulasim_analytics_history($today) === null && hizliulasim_analytics_pages_by_day($todayKey, 0) === null, 'unique history and page read failures never masquerade as zero');
check(str_contains(render_analytics(), 'Günlük oturumlar şu anda alınamıyor.'), 'admin renders an unavailable state for failed history');
$wpdb->failUniqueReads = false;
$wpdb->failUniqueTotals = true;
check(hizliulasim_analytics_history($today) === null, 'failed period totals do not display a fabricated zero');
$wpdb->failUniqueTotals = false;

$html = render_analytics();
foreach (['Canlı site trafiği', 'Son 30 dakikada etkin sayfalar', 'Günlük sayfa dökümü', $pageA, $pageB] as $label) {
    check(str_contains($html, $label), "admin renders {$label}");
}
foreach ([$tabAHash, $tabA, 'test-analytics-key', 'Tekil kullanıcı'] as $privateValue) {
    check(!str_contains($html, $privateValue), 'admin exposes only aggregate data and accurately labels the unit');
}

hizliulasim_analytics_cleanup_details();
check(!isset($wpdb->uniqueRows[$outsideThirty]) && isset($wpdb->uniqueRows[$fromThirty])
    && !isset($wpdb->presenceRows[hash('sha256', '3')]) && isset($wpdb->presenceRows[hash('sha256', '0')]), 'cleanup removes obsolete detail rows and preserves current data');
check($wpdb->dailyCounts[$todayKey] === $legacyViews[$todayKey] + 1, 'detail cleanup does not delete legacy aggregates');

echo "PASS ({$assertions} anonymous analytics checks)\n";
