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

$actions = $options = $transients = $menu = $routes = [];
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
    public bool $botSchemaVerified = true;
    public bool $checkSchemaVerified = true;
    public bool $presenceSourceColumn = true;
    public bool $pagesSourceColumn = true;
    public bool $countryColumn = false;
    public bool $failCountryMigration = false;
    public bool $failWrites = false;
    public bool $failPresenceWrites = false;
    public bool $failPresenceReads = false;
    public bool $failUniqueWrites = false;
    public bool $failUniqueReads = false;
    public bool $failUniqueTotals = false;
    public bool $failBotWrites = false;
    public string $failBotRead = '';
    public bool $failCheckWrites = false;
    public string $failCheckRead = '';
    private bool $errorsSuppressed = false;
    public array $schemaQueries = [];
    public array $dailyCounts = [];
    public array $minuteCounts = [];
    public array $presenceRows = [];
    public array $uniqueRows = [];
    public array $dailySources = [];
    public array $dailyCountries = [];
    public array $archivedDailyTotals = [];
    public array $archivedDailyPages = [];
    public array $archivedMonthlyTotals = [];
    public array $archivedCountries = [];
    public array $archivedAttribution = [];
    public array $botRows = [];
    public int $botReads = 0;
    public array $trafficChecks = [];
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
        if (str_starts_with($statement[0], "SELECT COUNT(DISTINCT tab_hash) FROM test_hizliulasim_analytics_pages WHERE page_path = '' AND country_code = %s")) {
            [$code, $first, $last] = $statement[1];
            $keys = [];
            foreach ($this->dailyCountries as $day => $countries) {
                if ($day >= $first && $day <= $last) $keys += array_filter($countries, static fn($c) => $c === $code);
            }
            return (string) count($keys);
        }
        if ($statement[0] === 'SELECT verdict FROM test_hizliulasim_analytics_traffic_checks WHERE view_date = %s AND tab_hash = %s') {
            [$day, $hash] = $statement[1];
            return $this->trafficChecks[$day][$hash] ?? null;
        }
        if ($statement === ['SHOW COLUMNS FROM test_hizliulasim_analytics_pages LIKE %s', ['country\\_code']]) {
            return $this->countryColumn ? 'country_code' : null;
        }
        if ($statement === ['SHOW TABLES LIKE %s', [$this->esc_like('test_hizliulasim_analytics_bots')]]) {
            return $this->botSchemaVerified ? 'test_hizliulasim_analytics_bots' : null;
        }
        if ($statement === ['SHOW TABLES LIKE %s', [$this->esc_like('test_hizliulasim_analytics_traffic_checks')]]) {
            return $this->checkSchemaVerified ? 'test_hizliulasim_analytics_traffic_checks' : null;
        }
        foreach (['totals', 'page_totals', 'country_totals', 'attribution_totals'] as $suffix) {
            $name = 'test_hizliulasim_analytics_' . $suffix;
            if ($statement === ['SHOW TABLES LIKE %s', [$this->esc_like($name)]]) {
                return $name;
            }
        }
        if ($statement === ['SHOW COLUMNS FROM test_hizliulasim_analytics_presence LIKE %s', ['traffic\\_source']]) {
            return $this->presenceSourceColumn ? 'traffic_source' : null;
        }
        if ($statement === ['SHOW COLUMNS FROM test_hizliulasim_analytics_pages LIKE %s', ['traffic\\_source']]) {
            return $this->pagesSourceColumn ? 'traffic_source' : null;
        }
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

    public function query(array|string $statement): int|false
    {
        if (is_string($statement)) {
            check(str_contains($statement, "ADD country_code char(2) CHARACTER SET ascii NOT NULL DEFAULT ''"), 'country migration is additive');
            $this->countryColumn = !$this->failCountryMigration;
            return $this->countryColumn ? 1 : false;
        }
        [$sql, $params] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_traffic_checks ')) {
            check(str_contains($normalized, "(view_date, tab_hash, verdict) SELECT marker.view_date, marker.tab_hash, %s FROM test_hizliulasim_analytics_pages AS marker WHERE marker.view_date = %s AND marker.tab_hash = %s AND marker.page_path = '' ON DUPLICATE KEY UPDATE verdict")
                && count($params) === 3, 'a verdict can be attached only to an existing daily site-wide marker');
            [$verdict, $day, $hash] = $params;
            $priority = ['unavailable' => 0, 'clear' => 1, 'verified' => 2, 'suspicious' => 3];
            preg_match_all("~WHEN verdict = '([a-z]+)' OR VALUES\(verdict\) = '\\1' THEN '\\1'~", $normalized, $cases);
            check($cases[1] === ['suspicious', 'verified', 'clear'] && str_ends_with($normalized, "ELSE 'unavailable' END"),
                'duplicate checks preserve the strongest verdict regardless of arrival order');
            check(isset($priority[$verdict]) && preg_match('/^[a-f0-9]{64}$/D', $hash) === 1,
                'a traffic check receives a known verdict and hashed tab only');
            if ($this->failCheckWrites) return false;
            if (!isset($this->uniqueRows[$day][$hash][''])) return 0;
            $previous = $this->trafficChecks[$day][$hash] ?? null;
            if ($previous !== null && $priority[$previous] >= $priority[$verdict]) return 0;
            $this->trafficChecks[$day][$hash] = $verdict;
            return 1;
        }
        if (str_starts_with($normalized, 'DELETE FROM test_hizliulasim_analytics_traffic_checks WHERE view_date < %s')) {
            check(str_contains($normalized, "verdict NOT IN ('suspicious', 'verified') OR NOT EXISTS")
                && str_contains($normalized, 'marker.tab_hash = test_hizliulasim_analytics_traffic_checks.tab_hash'),
                'unarchived exclusions cannot expire while visitor details remain');
            foreach ($this->trafficChecks as $day => $checks) {
                if ($day >= $params[0]) continue;
                foreach ($checks as $hash => $verdict) {
                    if (!in_array($verdict, ['suspicious', 'verified'], true) || !isset($this->uniqueRows[$day][$hash][''])) {
                        unset($this->trafficChecks[$day][$hash]);
                    }
                }
                if (!$this->trafficChecks[$day]) unset($this->trafficChecks[$day]);
            }
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_bots ')) {
            check($normalized === 'INSERT INTO test_hizliulasim_analytics_bots (view_date, bot, page_path, request_count, last_seen) VALUES (%s, %s, %s, 1, %d) ON DUPLICATE KEY UPDATE request_count = request_count + 1, last_seen = GREATEST(last_seen, VALUES(last_seen))',
                'bot requests increment atomically and never move the most recent visit back in time');
            [$day, $bot, $path, $seen] = $params;
            $localDate = (new DateTimeImmutable('@' . $seen))->setTimezone(new DateTimeZone('Europe/Istanbul'));
            check(count($params) === 4 && $day === $localDate->format('Y-m-d') && isset(HIZLIULASIM_ANALYTICS_BOTS[$bot])
                && $path === hizliulasim_analytics_bot_path($path), 'only an Istanbul date, known bot, public path and timestamp reach bot storage');
            if ($this->failBotWrites) {
                return false;
            }
            $prior = $this->botRows[$day][$bot][$path] ?? ['request_count' => 0, 'last_seen' => 0];
            $this->botRows[$day][$bot][$path] = [
                'request_count' => $prior['request_count'] + 1,
                'last_seen' => max($prior['last_seen'], $seen),
            ];
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_presence ')) {
            $hasSource = str_contains($normalized, 'traffic_source');
            $columns = $hasSource ? ', traffic_source' : '';
            $values = $hasSource ? ', %s' : '';
            $update = $hasSource ? ", traffic_source = IF(traffic_source = '', %s, traffic_source)" : '';
            check($normalized === "INSERT INTO test_hizliulasim_analytics_presence (tab_hash, seen_at, page_path, page_sequence{$columns}) VALUES (%s, %d, %s, %d{$values}) ON DUPLICATE KEY UPDATE seen_at = IF(%d = 0 OR page_sequence <= %d, GREATEST(seen_at, %d), seen_at), page_path = IF(page_sequence < %d, %s, page_path), page_sequence = GREATEST(page_sequence, %d){$update}", 'presence updates compare against the stored sequence and preserve the first source');
            [$tabHash, $seenAt, $path, $sequence] = $params;
            $source = $hasSource ? $params[4] : '';
            $expectedParams = [$tabHash, $seenAt, $path, $sequence];
            if ($hasSource) {
                $expectedParams[] = $source;
            }
            array_push($expectedParams, $sequence, $sequence, $seenAt, $sequence, $path, $sequence);
            if ($hasSource) {
                $expectedParams[] = $source;
            }
            check(preg_match('/^[a-f0-9]{64}$/D', $tabHash) === 1
                && $params === $expectedParams && isset(HIZLIULASIM_ANALYTICS_SOURCES[$source]), 'presence receives only expected fields and a source category');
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
            if ($hasSource && ($current['traffic_source'] ?? '') === '') {
                $current['traffic_source'] = $source;
            }
            $this->presenceRows[$tabHash] = $current;
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_pages ')) {
            [$day, $tabHash, $sitePath] = $params;
            $hasSource = str_contains($normalized, 'page_path, traffic_source');
            $usesPresence = str_contains($normalized, 'SELECT traffic_source FROM test_hizliulasim_analytics_presence');
            $hasCountry = str_contains($normalized, ', country_code)');
            $sourceParamCount = $hasSource ? ($usesPresence ? 5 : 4) : 3;
            $overallParamCount = $sourceParamCount + (int) $hasCountry;
            $hasPath = count($params) > $overallParamCount;
            $columns = $hasSource ? ', traffic_source' : '';
            $values = $hasSource ? '(%s, %s, %s, %s)' : '(%s, %s, %s)';
            $source = $hasSource ? $params[$sourceParamCount - 1] : '';
            check(isset(HIZLIULASIM_ANALYTICS_SOURCES[$source]), 'daily writes receive a source category only');
            if ($usesPresence) {
                check($params[3] === $tabHash, 'daily attribution resolves the same tab hash inside its insert');
                $values = "(%s, %s, %s, COALESCE(NULLIF((SELECT traffic_source FROM test_hizliulasim_analytics_presence WHERE tab_hash = %s), ''), %s))";
                $source = ($this->presenceRows[$tabHash]['traffic_source'] ?? '') ?: $source;
            }
            $pathValues = $hasSource ? "(%s, %s, %s, '')" : '(%s, %s, %s)';
            $update = 'view_date = test_hizliulasim_analytics_pages.view_date';
            if ($hasCountry) {
                $columns .= ', country_code';
                $values = substr($values, 0, -1) . ', %s)';
                $pathValues = substr($pathValues, 0, -1) . ", '')";
                $update = "country_code = COALESCE(NULLIF(test_hizliulasim_analytics_pages.country_code, ''), VALUES(country_code))";
                check(isset(HIZLIULASIM_ANALYTICS_COUNTRY_LABELS[$params[$sourceParamCount]]), 'only a valid country code reaches the site-wide row');
            }
            if ($hasPath) {
                $values .= ', ' . $pathValues;
            }
            check($normalized === "INSERT INTO test_hizliulasim_analytics_pages (view_date, tab_hash, page_path{$columns}) VALUES {$values} ON DUPLICATE KEY UPDATE {$update}", 'daily writes remain idempotent and attribution is limited to the site-wide row');
            check($sitePath === '' && preg_match('/^[a-f0-9]{64}$/D', $tabHash) === 1
                && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $day) === 1, 'each visit writes a hashed site-wide session marker');
            if ($hasPath) {
                check(count($params) === $overallParamCount + 3 && $params[$overallParamCount] === $day
                    && $params[$overallParamCount + 1] === $tabHash && str_starts_with($params[$overallParamCount + 2], '/'), 'page details share the date and session, with a nonempty public path');
            }
            if ($this->failUniqueWrites) {
                return false;
            }
            if ($hasSource && !isset($this->uniqueRows[$day][$tabHash][''])) {
                $this->dailySources[$day][$tabHash] = $source;
            }
            if ($hasCountry && !isset($this->dailyCountries[$day][$tabHash])) {
                $this->dailyCountries[$day][$tabHash] = $params[$sourceParamCount];
            }
            $this->uniqueRows[$day][$tabHash][''] = true;
            if ($hasPath) {
                $this->uniqueRows[$day][$tabHash][$params[$overallParamCount + 2]] = true;
            }
            return 1;
        }
        if ($normalized === 'DELETE FROM test_hizliulasim_analytics_presence WHERE seen_at <= %d') {
            $this->presenceRows = array_filter($this->presenceRows, static fn(array $row): bool => $row['seen_at'] > $params[0]);
            return 1;
        }
        if ($normalized === 'DELETE FROM test_hizliulasim_analytics_pages WHERE view_date < %s') {
            $this->uniqueRows = array_filter($this->uniqueRows, static fn(string $date): bool => $date >= $params[0], ARRAY_FILTER_USE_KEY);
            $this->dailySources = array_filter($this->dailySources, static fn(string $date): bool => $date >= $params[0], ARRAY_FILTER_USE_KEY);
            $this->dailyCountries = array_filter($this->dailyCountries, static fn(string $date): bool => $date >= $params[0], ARRAY_FILTER_USE_KEY);
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_country_totals ')) {
            check(str_contains($normalized, "country_code <> '' GROUP BY view_date, country_code")
                && str_contains($normalized, 'ON DUPLICATE KEY UPDATE session_count = GREATEST('), 'country archive stores only idempotent daily aggregates');
            foreach ($this->dailyCountries as $day => $countryByTab) {
                if ($day >= $params[0]) continue;
                foreach (array_count_values($countryByTab) as $code => $count) {
                    $this->archivedCountries[$day][$code] = max($this->archivedCountries[$day][$code] ?? 0, $count);
                }
            }
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_totals ')) {
            if ($params[0] === 'day') {
                foreach ($this->uniqueRows as $day => $tabs) {
                    if ($day >= $params[1]) continue;
                    $count = count(array_filter($tabs, static fn (array $paths) => isset($paths[''])));
                    $this->archivedDailyTotals[$day] = max($this->archivedDailyTotals[$day] ?? 0, $count);
                }
            } elseif ($params[0] === 'month') {
                foreach ($this->sessionTotals('month', '0001-01-01', $params[1], false) as $month => $count) {
                    $this->archivedMonthlyTotals[$month] = max($this->archivedMonthlyTotals[$month] ?? 0, $count);
                }
            }
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_attribution_totals ')) {
            [$period, $kind, $before] = $params;
            check(str_contains($normalized, 'ON DUPLICATE KEY UPDATE session_count = GREATEST('),
                'archived daily and monthly categories are idempotent');
            foreach ($this->categoryTotals($period, $kind, '0001-01-01', $before, false) as $date => $counts) {
                foreach ($counts as $code => $count) {
                    $prior = $this->archivedAttribution[$period][$kind][$date][$code] ?? 0;
                    $this->archivedAttribution[$period][$kind][$date][$code] = max($prior, $count);
                }
            }
            return 1;
        }
        if (str_starts_with($normalized, 'INSERT INTO test_hizliulasim_analytics_page_totals ')) {
            if ($params[0] === 'day') {
                foreach ($this->uniqueRows as $day => $tabs) {
                    if ($day >= $params[1]) continue;
                    $counts = [];
                    foreach ($tabs as $paths) {
                        foreach ($paths as $path => $exists) {
                            if ($path !== '') $counts[$path] = ($counts[$path] ?? 0) + 1;
                        }
                    }
                    foreach ($counts as $path => $count) {
                        $this->archivedDailyPages[$day][$path] = max($this->archivedDailyPages[$day][$path] ?? 0, $count);
                    }
                }
            }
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

    private function visitorReport(array $statement, string $method): object|array|null
    {
        $copy = clone $this;
        foreach ($this->trafficChecks as $day => $checks) {
            foreach ($checks as $hash => $verdict) {
                if (in_array($verdict, ['suspicious', 'verified'], true)) {
                    unset($copy->uniqueRows[$day][$hash], $copy->dailySources[$day][$hash], $copy->dailyCountries[$day][$hash]);
                }
            }
        }
        if (get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION) === '1') {
            check(str_contains($statement[0], 'excluded.view_date = visit.view_date AND excluded.tab_hash = visit.tab_hash')
                && str_contains($statement[0], "excluded.verdict IN ('suspicious', 'verified')"), 'filter matches the session and the exact day');
        }
        if (hizliulasim_analytics_has_country()) {
            check(str_contains($statement[0], "geo.view_date = visit.view_date AND geo.tab_hash = visit.tab_hash")
                && str_contains($statement[0], "geo.page_path = '' AND geo.country_code IN ('HK', 'SG', 'US')"), 'country filter covers the whole session day');
            foreach ($copy->dailyCountries as $day => $countries) {
                foreach ($countries as $hash => $code) {
                    if (in_array($code, ['HK', 'SG', 'US'], true)) unset($copy->uniqueRows[$day][$hash], $copy->dailySources[$day][$hash], $copy->dailyCountries[$day][$hash]);
                }
            }
        }
        $statement[0] = str_replace([hizliulasim_analytics_visitor_pages_sql(), hizliulasim_analytics_visitor_pages_sql(true)],
            hizliulasim_analytics_pages_table(), $statement[0]);
        check(!str_contains($statement[0], 'AS visitors'), 'all filtered sources resolved');
        $result = $copy->$method($statement);
        $this->last_error = $copy->last_error;
        return $result;
    }

    public function get_row(array $statement): ?object
    {
        if (str_contains($statement[0], 'AS visitors')) return $this->visitorReport($statement, __FUNCTION__);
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
        if (str_contains($statement[0], 'AS visitors')) return $this->visitorReport($statement, __FUNCTION__);
        [$sql, $params] = $statement;
        $normalized = preg_replace('/\s+/', ' ', trim($sql));
        $this->last_error = '';
        if (str_contains($normalized, 'FROM test_hizliulasim_analytics_traffic_checks ')) {
            return $this->trafficCheckResults($normalized, $params);
        }
        if (str_contains($normalized, 'FROM test_hizliulasim_analytics_bots ')) {
            ++$this->botReads;
            return $this->botResults($normalized, $params);
        }
        if (str_contains($normalized, 'FROM test_hizliulasim_analytics_presence ')) {
            $hasSource = str_contains($normalized, 'traffic_source');
            $hasCountry = str_contains($normalized, 'AS report_country');
            $hasChecks = str_contains($normalized, 'AS report_verdict');
            if ($hasChecks) {
                [$today, $yesterday, $from, $through] = array_slice($params, -4);
                $currentDay = $today;
                $previousDay = $yesterday;
                check(str_contains($normalized, 'checked_today.tab_hash = presence.tab_hash')
                    && str_contains($normalized, 'checked_previous.tab_hash = presence.tab_hash')
                    && str_contains($normalized, 'checked_today.tab_hash IS NULL') && str_ends_with($normalized, ', report_verdict'),
                    'a single live query groups by verdict, preferring today before yesterday');
            } elseif ($hasCountry) {
                [$currentDay, $previousDay, $from, $through] = $params;
                check(str_contains($normalized, "current_day.view_date = %s AND current_day.page_path = ''")
                    && str_contains($normalized, "previous_day.view_date = %s AND previous_day.page_path = ''")
                    && str_contains($normalized, "AND presence.page_path <> ''")
                    && str_ends_with($normalized, 'GROUP BY presence.seen_at, presence.page_path' . ($hasSource ? ', presence.traffic_source' : '') . ', report_country'),
                    'live countries join at most one overall row per day and only include sessions with a public page');
            } else {
                [$from, $through] = $params;
                $column = $hasSource ? ', traffic_source' : '';
                check($normalized === "SELECT seen_at, page_path{$column}, COUNT(*) AS session_count FROM test_hizliulasim_analytics_presence WHERE seen_at > %d AND seen_at <= %d AND page_path <> '' GROUP BY seen_at, page_path{$column}", 'live report reads only presence with a public page, grouped once by its source');
            }
            $this->presenceReads++;
            if ($this->failPresenceReads) {
                $this->last_error = 'test presence read failure';
                return [];
            }
            check($through - $from === 1_800, 'live report uses a 30-minute window');
            $groups = [];
            foreach ($this->presenceRows as $hash => $record) {
                ['seen_at' => $seenAt, 'page_path' => $path] = $record;
                if ($seenAt > $from && $seenAt <= $through && $path !== '') {
                    $source = $hasSource ? ($record['traffic_source'] ?? '') : '';
                    $country = $hasCountry ? (($this->dailyCountries[$currentDay][$hash] ?? '')
                        ?: ($this->dailyCountries[$previousDay][$hash] ?? '')) : '';
                    $verdict = $hasChecks ? ($this->trafficChecks[$today][$hash] ?? $this->trafficChecks[$yesterday][$hash] ?? '') : '';
                    $groups[$seenAt][$path][$source][$country][$verdict] = ($groups[$seenAt][$path][$source][$country][$verdict] ?? 0) + 1;
                }
            }
            $results = [];
            foreach ($groups as $seenAt => $paths) {
                foreach ($paths as $path => $sources) {
                    foreach ($sources as $source => $countries) {
                        foreach ($countries as $country => $verdicts) {
                            foreach ($verdicts as $verdict => $count) {
                                $result = ['seen_at' => (string) $seenAt, 'page_path' => $path, 'session_count' => (string) $count];
                                if ($hasSource) $result['traffic_source'] = $source;
                                if ($hasCountry) $result['report_country'] = $country;
                                if ($hasChecks) $result['report_verdict'] = $verdict;
                                $results[] = (object) $result;
                            }
                        }
                    }
                }
            }
            return $results;
        }
        $this->uniqueReads++;
        if ($this->failUniqueReads) {
            $this->last_error = 'test unique history read failure';
            return [];
        }
        if (str_ends_with($normalized, 'AS page_history GROUP BY period_start')) {
            [$first, $last, $path] = $params;
            check($params === [$first, $last, $path, $path, $first, $last, $first, $last, $first, $last]
                && $path !== '' && str_contains($normalized, 'MAX(session_count)')
                && str_contains($normalized, "FROM test_hizliulasim_analytics_page_totals WHERE period_type = 'day' AND period_start BETWEEN %s AND %s AND page_path = %s")
                && str_contains($normalized, 'SELECT view_date, COUNT(*) FROM test_hizliulasim_analytics_pages WHERE page_path = %s AND view_date BETWEEN %s AND %s GROUP BY view_date')
                && str_contains($normalized, "FROM test_hizliulasim_analytics_totals WHERE period_type = 'day'")
                && str_contains($normalized, "WHERE page_path = '' AND view_date BETWEEN %s AND %s"),
                'URL history uses the same exact path and dates on both sides of archival, with coverage markers');
            $results = [];
            foreach ($this->archivedDailyTotals + $this->uniqueRows as $day => $_) {
                if ($day < $first || $day > $last) continue;
                $recent = count(array_filter($this->uniqueRows[$day] ?? [], static fn(array $paths) => isset($paths[$path])));
                $count = max($recent, $this->archivedDailyPages[$day][$path] ?? 0);
                $results[] = (object) ['period_start' => $day, 'session_count' => (string) $count];
            }
            return $results;
        }
        if (str_starts_with($normalized, 'SELECT period_start, MAX(session_count) AS session_count')) {
            return [];
        }
        if (str_starts_with($normalized, 'SELECT period_start, bucket_key, MAX(session_count) AS session_count')) {
            if (($params[1] ?? '') === 'tr_il') {
                // No province data predates the migration. The integration suite covers live and archived rows.
                check(!str_contains($normalized, 'province_code'), 'legacy report runs without a province column');
                return [];
            }
            [$period, $first, $last] = $params;
            $kind = str_contains($normalized, "country_code <> ''") || ($params[6] ?? '') === 'country'
                ? 'country' : 'source';
            $hasLive = str_contains($normalized, "country_code <> ''") || str_contains($normalized, "traffic_source <> ''");
            if ($period === 'month' && $hasLive) {
                check(str_contains($normalized, "SUBSTRING(MIN(CONCAT(view_date, '|', ")
                    && str_contains($normalized, 'GROUP BY period_start, tab_hash'),
                    'monthly country and source select the first known category for each distinct tab');
            }
            $storedTotals = $period === 'month' ? $this->archivedMonthlyTotals : $this->archivedDailyTotals;
            $liveTotals = $this->sessionTotals($period, $first, $last);
            $days = [];
            foreach ([$storedTotals, $liveTotals] as $periodTotals) {
                foreach ($periodTotals as $date => $count) {
                    $days[$date][''] = max($days[$date][''] ?? 0, $count);
                }
            }
            $liveCategories = $hasLive ? $this->categoryTotals($period, $kind, $first, $last) : [];
            foreach ([$this->archivedAttribution[$period][$kind] ?? [], $liveCategories] as $categoryRows) {
                foreach ($categoryRows as $date => $counts) {
                    foreach ($counts as $code => $count) {
                        $days[$date][$code] = max($days[$date][$code] ?? 0, $count);
                    }
                }
            }
            return $this->formatCategoryRows($days, $first, $last);
        }
        if (str_starts_with($normalized, 'SELECT view_date AS period_start, country_code AS bucket_key, MAX(session_count) AS session_count')) {
            [$first, $last] = $params;
            check(str_contains($normalized, "AND page_path = ''") && str_contains($normalized, 'GROUP BY view_date, country_code')
                && array_chunk($params, 2) === array_fill(0, intdiv(count($params), 2), [$first, $last]), 'countries are grouped by date and counted from site rows only');
            $days = [];
            foreach ($this->archivedDailyTotals as $day => $total) {
                $days[$day][''] = $total;
            }
            foreach ($this->uniqueRows as $day => $tabs) {
                $total = count(array_filter($tabs, static fn (array $paths) => isset($paths[''])));
                $days[$day][''] = max($days[$day][''] ?? 0, $total);
            }
            foreach ([$this->archivedCountries, array_map('array_count_values', $this->dailyCountries)] as $stored) {
                foreach ($stored as $day => $countries) {
                    foreach ($countries as $code => $count) {
                        $days[$day][$code] = max($days[$day][$code] ?? 0, $count);
                    }
                }
            }
            return $this->formatCategoryRows($days, $first, $last);
        }
        if (str_contains($normalized, 'AS session_count FROM test_hizliulasim_analytics_pages')) {
            $hasSource = str_starts_with($normalized, 'SELECT traffic_source');
            $column = $hasSource ? 'traffic_source' : "'' AS traffic_source";
            $group = $hasSource ? ' GROUP BY traffic_source' : '';
            check($normalized === "SELECT {$column}, COUNT(*) AS session_count FROM test_hizliulasim_analytics_pages WHERE view_date = %s AND page_path = ''{$group}", 'daily source attribution only counts the selected day’s site-wide rows');
            [$date] = $params;
            $counts = [];
            foreach ($this->uniqueRows[$date] ?? [] as $hash => $paths) {
                if (isset($paths[''])) {
                    $source = $hasSource ? ($this->dailySources[$date][$hash] ?? '') : '';
                    $counts[$source] = ($counts[$source] ?? 0) + 1;
                }
            }
            $results = [];
            foreach ($counts as $source => $count) {
                $results[] = (object) ['traffic_source' => $source, 'session_count' => (string) $count];
            }
            return $results;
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

    private function trafficCheckResults(string $sql, array $params): array
    {
        $daily = str_starts_with($sql, 'SELECT verdict,');
        if ($this->failCheckRead === ($daily ? 'daily' : 'pages')) {
            $this->last_error = 'test traffic check read failure';
            return [];
        }
        $checks = $this->trafficChecks[$params[0]] ?? [];
        $rows = [];
        if ($daily) {
            check($sql === 'SELECT verdict, COUNT(*) AS sessions FROM test_hizliulasim_analytics_traffic_checks WHERE view_date = %s GROUP BY verdict',
                'daily observation counts are grouped by verdict on a single selected day');
            foreach (array_count_values($checks) as $key => $count) {
                $rows[] = (object) ['verdict' => $key, 'sessions' => (string) $count];
            }
            return $rows;
        }
        check(str_contains($sql, 'visit.view_date = checks.view_date AND visit.tab_hash = checks.tab_hash')
            && str_contains($sql, "checks.view_date = %s AND checks.verdict IN ('suspicious', 'verified') AND visit.page_path <> ''")
            && str_ends_with($sql, 'GROUP BY visit.page_path ORDER BY COUNT(*) DESC, visit.page_path ASC'),
            'excluded pages are restricted to the session day and grouped by all distinct page paths');
        $totals = [];
        foreach ($checks as $hash => $verdict) {
            if (!in_array($verdict, ['suspicious', 'verified'], true)) continue;
            foreach ($this->uniqueRows[$params[0]][$hash] ?? [] as $path => $_) {
                if ($path === '') continue;
                $totals[$path] ??= ['suspicious' => 0, 'verified' => 0];
                $totals[$path][$verdict]++;
            }
        }
        ksort($totals);
        uasort($totals, static fn($a, $b) => array_sum($b) <=> array_sum($a));
        foreach ($totals as $path => $counts) $rows[] = (object) (['page_path' => $path] + $counts);
        return $rows;
    }

    private function botResults(string $sql, array $params): array
    {
        if (str_contains($sql, 'AND bot IN (')) {
            [$first, $last] = $params;
            $agents = array_slice($params, 2);
            $pages = str_starts_with($sql, 'SELECT page_path,');
            $out = [];
            foreach ($this->botRows as $day => $groups) {
                if ($day < $first || $day > $last) continue;
                foreach ($agents as $agent) {
                    foreach ($groups[$agent] ?? [] as $path => $row) {
                        $key = $pages ? $path : $agent;
                        $out[$key] ??= (object) ['bot' => $agent, 'page_path' => $path, 'requests' => 0, 'last_seen' => 0];
                        $out[$key]->requests += $row['request_count'];
                        $out[$key]->last_seen = max($row['last_seen'], $out[$key]->last_seen);
                    }
                }
            }
            usort($out, static fn($a, $b) => $b->requests <=> $a->requests);
            return array_slice($out, 0, $pages ? 10 : count($agents));
        }
        $recent = str_starts_with($sql, 'SELECT bot, page_path,');
        $field = $recent ? 'recent' : (str_starts_with($sql, 'SELECT bot,') ? 'bot' : 'page_path');
        if ($this->failBotRead === $field) {
            $this->last_error = 'test bot read failure';
            return [];
        }
        if ($recent) {
            check($sql === 'SELECT bot, page_path, MAX(last_seen) AS last_seen FROM test_hizliulasim_analytics_bots WHERE last_seen > %d AND last_seen <= %d GROUP BY bot, page_path ORDER BY last_seen DESC, bot ASC, page_path ASC LIMIT 10',
                'recent requests use the latest timestamp for each bot and path across days');
            [$from, $through] = $params;
            $latest = [];
            foreach ($this->botRows as $bots) {
                foreach ($bots as $bot => $paths) {
                    foreach ($paths as $path => $row) {
                        $seen = $row['last_seen'];
                        $key = $bot . ':' . $path;
                        if ($seen > $from && $seen <= $through && $seen > ($latest[$key]->last_seen ?? 0)) {
                            $latest[$key] = (object) ['bot' => $bot, 'page_path' => $path, 'last_seen' => $seen];
                        }
                    }
                }
            }
            usort($latest, static fn($a, $b) => [-$a->last_seen, $a->bot, $a->page_path] <=> [-$b->last_seen, $b->bot, $b->page_path]);
            return array_slice($latest, 0, 10);
        }
        $limit = $field === 'page_path' ? ' LIMIT 10' : '';
        check($sql === "SELECT {$field}, SUM(request_count) AS requests FROM test_hizliulasim_analytics_bots WHERE view_date = %s GROUP BY {$field} ORDER BY requests DESC, {$field} ASC{$limit}",
            'daily requests sum the selected date by bot or by page, limiting only the page list');
        $totals = [];
        foreach ($this->botRows[$params[0]] ?? [] as $bot => $paths) {
            foreach ($paths as $path => $row) {
                $name = $field === 'bot' ? $bot : $path;
                $totals[$name] = ($totals[$name] ?? 0) + $row['request_count'];
            }
        }
        ksort($totals);
        arsort($totals);
        $rows = [];
        foreach ($totals as $name => $count) {
            $rows[] = (object) [$field => $name, 'requests' => (string) $count];
        }
        return $limit ? array_slice($rows, 0, 10) : $rows;
    }

    private function sessionTotals(string $period, string $first, string $last, bool $inclusive = true): array
    {
        $unique = [];
        foreach ($this->uniqueRows as $day => $tabs) {
            if ($day < $first || ($inclusive ? $day > $last : $day >= $last)) continue;
            $date = $period === 'month' ? substr($day, 0, 7) . '-01' : $day;
            foreach ($tabs as $hash => $paths) {
                if (isset($paths[''])) $unique[$date][$hash] = true;
            }
        }
        return array_map('count', $unique);
    }

    private function categoryTotals(string $period, string $kind, string $first, string $last, bool $inclusive = true): array
    {
        $daily = $kind === 'country' ? $this->dailyCountries : $this->dailySources;
        ksort($daily);
        $unique = [];
        foreach ($daily as $day => $tabs) {
            if ($day < $first || ($inclusive ? $day > $last : $day >= $last)) continue;
            $date = $period === 'month' ? substr($day, 0, 7) . '-01' : $day;
            foreach ($tabs as $hash => $code) {
                if ($code !== '') $unique[$date][$hash] ??= $code;
            }
        }
        return array_map('array_count_values', $unique);
    }

    private function formatCategoryRows(array $days, string $first, string $last): array
    {
        ksort($days);
        $results = [];
        foreach ($days as $day => $counts) {
            if ($day < $first || $day > $last) continue;
            ksort($counts);
            arsort($counts);
            foreach ($counts as $code => $count) {
                $results[] = (object) ['period_start' => $day, 'bucket_key' => $code, 'session_count' => $count];
            }
        }
        return $results;
    }
}

$wpdb = new TestAnalyticsWpdb();

function add_action(string $hook, callable $handler): void { $GLOBALS['actions'][$hook] = $handler; }
function do_action(string $hook, mixed ...$args): void {
    if (isset($GLOBALS['actions'][$hook])) ($GLOBALS['actions'][$hook])(...$args);
}
function register_rest_route(string $namespace, string $path, array $args): void { $GLOBALS['routes'][$path] = [$namespace, $args]; }
function add_menu_page(mixed ...$args): void { $GLOBALS['menu'] = $args; }
function get_option(string $option): mixed { return $GLOBALS['options'][$option] ?? false; }
function update_option(string $option, mixed $value, bool $autoload): void { $GLOBALS['options'][$option] = $value; }
function get_transient(string $name): mixed { return $GLOBALS['transients'][$name] ?? false; }
function set_transient(string $name, mixed $value, int $expiration): void { $GLOBALS['transients'][$name] = $value; }
function dbDelta(string $sql): void { $GLOBALS['wpdb']->schemaQueries[] = $sql; }
function current_user_can(string $capability): bool { return $capability === 'manage_options' && $GLOBALS['canManageOptions']; }
function esc_html(string $text): string { return htmlspecialchars($text, ENT_QUOTES, 'UTF-8'); }
function esc_attr(string $text): string { return esc_html($text); }
function esc_url(string $url): string { return esc_html($url); }
function admin_url(string $path): string { return 'https://cms.example.com/wp-admin/' . $path; }
function plugins_url(string $path, string $plugin = ''): string { return 'https://cms.example.com/wp-content/plugins/' . basename(dirname($plugin)) . '/' . $path; }
function wp_create_nonce(string $action): string { return 'test-' . $action; }
function wp_json_encode(mixed $value, int $flags = 0): string|false { return json_encode($value, $flags); }
function is_wp_error(mixed $value): bool { return $value instanceof WP_Error; }
function check_ajax_referer(string $action, string $field, bool $stop): bool { return $GLOBALS['validRealtimeNonce']; }
function wp_send_json_success(mixed $data): void { $GLOBALS['ajaxResponse'] = [200, $data]; }
function wp_send_json_error(mixed $data, int $status): void { $GLOBALS['ajaxResponse'] = [$status, $data]; }
function number_format_i18n(int $number): string { return number_format($number, 0, ',', '.'); }

require_once __DIR__ . '/../mu-plugins/hizliulasim-anonymous-analytics.php';

$cpuStat = "cpu  40 10 20 200 15 2 3 10 12 4\ncpu0 20 5 10 100 8 1 1 5 6 2\n";
$memInfo = "MemTotal:       8388608 kB\nMemFree:         262144 kB\nMemAvailable:   5242880 kB\n";
$sample = hizliulasim_analytics_server_metrics($cpuStat, $memInfo);
check($sample['cpu'] === ['total' => 300, 'idle' => 215], 'CPU includes iowait in idle and does not double count guests or individual cores');
check($sample['ram'] === ['total' => 8388608, 'used' => 3145728], 'RAM counts reclaimable memory as available');
check(hizliulasim_analytics_server_metrics('', '') === ['cpu' => null, 'ram' => null], 'unavailable system counters are not zero usage');
check(hizliulasim_analytics_server_metrics('cpu0 1 2 3 4 5 6 7 8', $memInfo) === ['cpu' => null, 'ram' => $sample['ram']],
    'RAM still works if the aggregate CPU line is missing');
check(hizliulasim_analytics_server_metrics($cpuStat, "MemTotal: 400 kB\nMemAvailable: 401 kB") === ['cpu' => $sample['cpu'], 'ram' => null],
    'inconsistent memory values do not invalidate CPU');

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
check($emptyLive === [
    'presence' => ['now' => 0, 'last_5' => 0, 'last_30' => 0],
    'platforms' => array_fill_keys(['now', 'last_5', 'last_30'], ['web' => 0, 'mobile' => 0, 'android' => 0, 'ios' => 0, '' => 0]),
    'minutes' => array_fill(0, 30, 0),
    'pages' => [],
    'short_pages' => ['now' => [], 'last_5' => []],
    'sources' => [],
], 'old raw view data does not appear in a live unique report');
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
function session_request(array $auth, string $token, int $sequence, ?string $path = null, ?string $source = null): WP_REST_Request
{
    $headers = $auth + [
        'x-hizliulasim-analytics-tab' => $token,
        'x-hizliulasim-analytics-sequence' => (string) $sequence,
    ];
    if ($path !== null) {
        $headers['x-hizliulasim-analytics-path'] = $path;
    }
    if ($source !== null) {
        $headers['x-hizliulasim-analytics-source'] = $source;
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
check($options[$presenceOption] === '2' && $options[$pagesOption] === '2' && $options['hizliulasim_analytics_schema_version'] === $legacySchema, 'detail tables use independently verified v2 versions and leave legacy metadata intact');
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
check($live['presence'] === ['now' => 0, 'last_5' => 0, 'last_30' => 0]
    && array_sum($live['minutes']) === 0 && $live['sources'] === [] && $live['pages'] === []
    && $live['short_pages'] === ['now' => [], 'last_5' => []]
    && $wpdb->presenceRows[$tabAHash]['page_path'] === '', 'pathless transition clears the public page and is excluded from all live metrics');
check($wpdb->uniqueRows === $historyBeforePresence, 'a pathless heartbeat also leaves date history untouched');

check(dispatch(session_request($goodHeaders, $tabB, 1, $pageB))->status === 204, 'a new tab can visit the same public page');
check(dispatch(session_request($goodHeaders, $tabC, 1, '/profil/secret?token=fixture'))->status === 204, 'private path input can only produce a site-wide marker');
check($wpdb->uniqueRows[$todayKey][$tabCHash] === ['' => true]
    && $wpdb->presenceRows[$tabCHash]['page_path'] === '', 'private query or path data is never captured');
$live = hizliulasim_analytics_realtime();
check($live['presence'] === ['now' => 1, 'last_5' => 1, 'last_30' => 1]
    && $live['pages'] === [['path' => $pageB, 'sessions' => 1]], 'live totals and pages only include the current public tab locations');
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
$expiredMonth = $today->modify('-29 days')->modify('first day of this month')->modify('-1 day')->format('Y-m-d');
foreach ([
    [$tabA, $yesterday],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830c', $yesterday],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830c', $fromSeven],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830d', $outsideSeven],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830e', $fromThirty],
    ['e7f14b33-9408-452a-8d2c-87ac03ea830f', $outsideThirty],
    ['e7f14b33-9408-452a-8d2c-87ac03ea8310', $expiredMonth],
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
    [$bucketNow - 1_800, $pageA], [$bucketNow + 90, $pageA],
    [$bucketNow - 25, ''], [$bucketNow - 215, ''], [$bucketNow - 1_200, '']] as $index => [$seenAt, $path]) {
    $wpdb->presenceRows[hash('sha256', (string) $index)] = ['seen_at' => $seenAt, 'page_path' => $path, 'page_sequence' => 1];
}
$readRealtime();
$live = $ajaxResponse[1];
check(array_keys($live['server']) === ['cpu', 'ram'], 'authenticated visitor refresh includes CPU and RAM samples');
check($ajaxResponse[0] === 200 && $live['presence'] === ['now' => 1, 'last_5' => 2, 'last_30' => 3]
    && count($live['minutes']) === 30 && array_sum($live['minutes']) === 3, 'live windows exclude pathless, expired and future rows from the totals and graph');
check($live['pages'] === [['path' => $pageA, 'sessions' => 2], ['path' => $pageB, 'sessions' => 1]]
    && $live['short_pages'] === [
        'now' => [['path' => $pageA, 'sessions' => 1]],
        'last_5' => [['path' => $pageA, 'sessions' => 2]],
    ]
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

ob_start();
do_action('admin_head-toplevel_page_hizliulasim-analytics');
$theme = ob_get_clean();
check(str_contains($theme, 'hu-analytics-dark') && str_contains($theme, 'localStorage.getItem')
    && !isset($actions['admin_head']), 'only the Analytics screen initializes the theme before rendering');
add_action('hizliulasim_analytics_after_daily', static function (DateTimeImmutable $today, string $day): void {
    echo '<section id="assistant-test">' . esc_html($day) . '</section>';
});
$html = render_analytics();
check(preg_match('~id="hu-analytics-monthly-sources-heading".*id="hu-analytics-server".*CPU kullanımı.*RAM kullanımı.*</section>\s*</div>\s*<script>~s', $html) === 1,
    'server metrics are the last section of the visitor dashboard');
check(str_contains($html, 'renderServer(data.server)') && substr_count($html, 'window.setInterval(refresh, refreshInterval)') === 1,
    'server metrics share the live visitor poll');
check(str_contains($html, '<section id="assistant-test">' . $todayKey . '</section>')
    && substr_count($html, 'id="assistant-test"') === 1
    && preg_match('~id="hu-analytics-realtime".*id="hu-analytics-daily-countries-heading".*id="assistant-test".*id="hu-analytics-monthly-heading"~s', $html),
    'the assistant uses the selected day after daily reports and before monthly reports');
foreach (['Canlı site trafiği', 'Şu anda etkin sayfalar', 'Son 5 dakikada etkin sayfalar',
    'Son 30 dakikada etkin sayfalar', 'Günlük sayfa dökümü', $pageA, $pageB] as $label) {
    check(str_contains($html, $label), "admin renders {$label}");
}
check(preg_match('~class="hu-analytics-metrics hu-analytics-live-metrics".*?data-live-pages="now".*?data-live-pages="last_5".*?data-live-pages="last_30".*?</article>\s*</div>\s*<figure[^>]*>\s*<h3>Aktif oturumlar</h3>~s', $html) === 1,
    'the activity chart follows all three page tables outside the live grid');
foreach ([$tabAHash, $tabA, 'test-analytics-key', 'Tekil kullanıcı'] as $privateValue) {
    check(!str_contains($html, $privateValue), 'admin exposes only aggregate data and accurately labels the unit');
}

hizliulasim_analytics_cleanup_details();
check(!isset($wpdb->uniqueRows[$expiredMonth]) && isset($wpdb->uniqueRows[$fromThirty])
    && !isset($wpdb->presenceRows[hash('sha256', '3')]) && isset($wpdb->presenceRows[hash('sha256', '0')]), 'cleanup removes obsolete detail rows and preserves current data');
check($wpdb->dailyCounts[$todayKey] === $legacyViews[$todayKey] + 1, 'detail cleanup does not delete legacy aggregates');

$wpdb->presenceRows = $wpdb->uniqueRows = $wpdb->dailySources = [];
$options[$presenceOption] = $options[$pagesOption] = '1';
$wpdb->presenceSourceColumn = $wpdb->pagesSourceColumn = false;
$legacyAttribution = session_request($goodHeaders, $tabA, 1, $pageA, 'google');
check(dispatch($legacyAttribution)->status === 204, 'failed additive migrations preserve v1 page views and heartbeat storage');
check($options[$presenceOption] === '1' && $options[$pagesOption] === '1', 'schema versions stay at v1 until each new column is verified');
$unrecorded = [['source' => '', 'label' => 'Kaynak kaydedilmedi', 'sessions' => 1]];
check(hizliulasim_analytics_realtime()['sources'] === $unrecorded
    && hizliulasim_analytics_sources_by_day($todayKey) === $unrecorded, 'v1 reports preserve totals in the unrecorded group');
$ddlBeforeRetry = $wpdb->schemaQueries;
check(dispatch($legacyAttribution, $presencePath)->status === 204 && $wpdb->schemaQueries === $ddlBeforeRetry, 'v1 heartbeats continue without retrying failed DDL on each request');
check(hizliulasim_analytics_track_presence($tabC, time() - 1_800, $pageA, 1)
    && hizliulasim_analytics_track_day($tabC, $expiredMonth, $pageA), 'v1 cleanup fixtures are written through fallback statements');
hizliulasim_analytics_cleanup_details();
check(!isset($wpdb->presenceRows[$tabCHash]) && !isset($wpdb->uniqueRows[$expiredMonth])
    && isset($wpdb->presenceRows[$tabAHash], $wpdb->uniqueRows[$todayKey][$tabAHash]), 'cleanup still removes obsolete detail records on v1');

$wpdb->presenceSourceColumn = true;
unset($transients[$presenceOption . '_retry']);
check(dispatch($legacyAttribution, $presencePath)->status === 204
    && $options[$presenceOption] === '2' && $options[$pagesOption] === '1', 'source migration upgrades presence independently from history');
check($wpdb->presenceRows[$tabAHash]['traffic_source'] === 'google' && $wpdb->uniqueRows[$todayKey][$tabAHash] === ['' => true, $pageA => true], 'the first valid source fills blank presence without modifying day history');
check(dispatch(session_request($goodHeaders, $tabA, 2, $pageB, 'bing'), $presencePath)->status === 204
    && $wpdb->presenceRows[$tabAHash]['traffic_source'] === 'google' && $wpdb->presenceRows[$tabAHash]['page_path'] === $pageB, 'later source claims cannot replace an existing label as the live route changes');

$wpdb->pagesSourceColumn = true;
unset($transients[$pagesOption . '_retry']);
check(dispatch(session_request($goodHeaders, $tabB, 1, $pageB, 'openai'))->status === 204
    && $options[$pagesOption] === '2', 'history begins accepting attribution after verifying its own column');
check(dispatch(session_request($goodHeaders, $tabB, 2, $pageA, 'bing'))->status === 204
    && dispatch(session_request($goodHeaders, $tabB, 2, $pageA, 'bing'), $presencePath)->status === 204,
    'repeated page views and heartbeats keep one attributed session');
check(dispatch(session_request($goodHeaders, $tabC, 1, $pageA, 'https://chatgpt.com/private-test?search=fixture'))->status === 204
    && $wpdb->presenceRows[$tabCHash]['traffic_source'] === '' && $wpdb->dailySources[$todayKey][$tabCHash] === '', 'an accidental raw referrer is ignored instead of stored');
$directTab = 'f89d9bd8-e799-45e7-9f52-ac80d5288d69';
check(dispatch(session_request($goodHeaders, $directTab, 1, null, 'unattributed'))->status === 204,
    'a genuine unattributed category is accepted even without a public page label');
$liveSources = hizliulasim_analytics_realtime()['sources'];
check(array_column($liveSources, 'sessions', 'source') === ['google' => 1, 'openai' => 1, '' => 1],
    'live source grouping includes only public-page sessions and counts each once across page changes or heartbeats');
$dailySources = hizliulasim_analytics_sources_by_day($todayKey);
check(array_column($dailySources, 'sessions', 'source') === ['' => 2, 'openai' => 1, 'unattributed' => 1]
    && array_column($dailySources, 'label', 'source')['openai'] === 'OpenAI / ChatGPT', 'today’s grouping reads overall rows only and distinguishes unrecorded from unattributed');
check(hizliulasim_analytics_track_day($tabA, $yesterday, $pageB, 'bing')
    && hizliulasim_analytics_track_day($tabA, $yesterday, $pageA, 'other'), 'other-day tests write the same tab through the normal historic writer');
check(hizliulasim_analytics_sources_by_day($yesterday) === [['source' => 'google', 'label' => 'Google', 'sessions' => 1]],
    'a new reporting day uses the existing tab source and does not count additional page rows');
$readRealtime();
check($ajaxResponse[0] === 200 && $ajaxResponse[1]['sources'] === $liveSources
    && $ajaxResponse[1]['presence']['last_30'] === array_sum(array_column($liveSources, 'sessions')),
    'realtime AJAX includes attribution without adding any extra visits');
$_GET['analytics_day'] = $yesterday;
$sourceHtml = render_analytics();
unset($_GET['analytics_day']);
check(preg_match('~aria-labelledby="hu-analytics-daily-sources-heading"[^>]*>(.*?)</section>~s', $sourceHtml, $sourceSection) === 1
    && str_contains($sourceSection[1], 'Google') && !str_contains($sourceSection[1], 'OpenAI / ChatGPT'), 'daily source table follows the selected date rather than today’s data');
check(!str_contains($sourceHtml, 'data-live-sources') && !str_contains($sourceHtml, 'Son 30 dakikada trafik kaynakları')
    && str_contains($sourceHtml, 'renderRows(table, pages[table.dataset.livePages])')
    && str_contains($sourceHtml, 'const refreshInterval = 5000'), 'polling refreshes all page lists without rendering the live sources table');

$countryHeader = 'x-hizliulasim-analytics-country';
$countryHit = static fn (string $tab, string $code, string $path) => new WP_REST_Request($goodHeaders + [
    $tabHeader => $tab, $countryHeader => $code, 'x-hizliulasim-analytics-path' => $path,
]);
$wpdb->failCountryMigration = true;
check(dispatch($countryHit($tabA, 'TR', $pageA))->status === 204 && !hizliulasim_analytics_has_country(),
    'a missing optional country column preserves the existing session counter');
$wpdb->failCountryMigration = false;
unset($transients[HIZLIULASIM_ANALYTICS_COUNTRY_COLUMN_OPTION . '_retry']);
check(dispatch($countryHit($tabA, 'TR', $pageA))->status === 204
    && dispatch($countryHit($tabA, 'DE', $pageB))->status === 204
    && dispatch($countryHit($tabB, 'DE', $pageB))->status === 204
    && dispatch($countryHit($tabC, 'TR, US', $pageB))->status === 204,
    'first valid country is recorded without expanding the daily session count');
check(hizliulasim_analytics_has_country() && $wpdb->dailyCountries[$todayKey] === [$tabAHash => 'TR', $tabBHash => 'DE'],
    'unknown headers and subsequent country changes leave the existing country intact');
$countryRows = hizliulasim_analytics_countries_between($todayKey, $todayKey);
check(array_column($countryRows, 'sessions', 'code') === ['DE' => 1, 'TR' => 1, '' => 2],
    'the report counts one country per daily session and reconciles missing countries');
check(array_column($countryRows, 'label', 'code')['TR'] === 'Türkiye', 'reports use Turkish country names');
check(array_map('strval', array_keys(HIZLIULASIM_ANALYTICS_PROVINCES)) === array_map(static fn($i) => sprintf('%02d', $i), range(1, 81))
    && count(array_unique(HIZLIULASIM_ANALYTICS_PROVINCES)) === 81, 'province labels cover exactly 01 through 81');
check(hizliulasim_analytics_provinces_between('day', $todayKey, $todayKey, $countryRows) === [
    ['date' => $todayKey, 'code' => '', 'label' => 'İl bilinmiyor', 'sessions' => 1],
], 'only historical Turkish visits are missing a province');
check(hizliulasim_analytics_provinces_between('day', $todayKey, $todayKey, null) === null
    && hizliulasim_analytics_provinces_between('day', $todayKey, $todayKey, []) === [], 'empty and unavailable reports differ');
$beforeFlags = $wpdb->presenceRows;
$liveSeenAt = time();
$wpdb->presenceRows = [
    $tabAHash => ['seen_at' => $liveSeenAt, 'page_path' => $pageB, 'traffic_source' => 'google'],
    $tabBHash => ['seen_at' => $liveSeenAt - 180, 'page_path' => $pageB, 'traffic_source' => 'unattributed'],
    $tabCHash => ['seen_at' => $liveSeenAt - 480, 'page_path' => $pageB],
    'unknown-tab' => ['seen_at' => $liveSeenAt, 'page_path' => $pageA],
    'pathless-tab' => ['seen_at' => $liveSeenAt, 'page_path' => '', 'traffic_source' => 'google'],
];
$wpdb->dailyCountries[$yesterday][$tabAHash] = 'GB';
$wpdb->dailyCountries[$yesterday][$tabCHash] = 'TR';
$readRealtime();
$flagPages = array_column($ajaxResponse[1]['pages'], null, 'path');
check($ajaxResponse[0] === 200 && $ajaxResponse[1]['presence']['last_30'] === 4
    && $flagPages[$pageB]['sessions'] === 3 && !isset($flagPages[$pageA]['flags'])
    && array_column($flagPages[$pageB]['flags'], 'sessions', 'label') === ['Türkiye' => 2, 'Almanya' => 1]
    && !str_contains(json_encode($ajaxResponse[1]), $tabAHash),
    'live page payload keeps counts, prefers today, falls back to yesterday and omits tab identifiers');
$nowFlags = array_column($ajaxResponse[1]['short_pages']['now'], null, 'path');
$lastFiveFlags = array_column($ajaxResponse[1]['short_pages']['last_5'], null, 'path');
check($nowFlags[$pageB]['sessions'] === 1 && array_column($nowFlags[$pageB]['flags'], 'sessions', 'label') === ['Türkiye' => 1]
    && $lastFiveFlags[$pageB]['sessions'] === 2 && array_column($lastFiveFlags[$pageB]['flags'], 'sessions', 'label') === ['Almanya' => 1, 'Türkiye' => 1],
    'shorter windows count and label only countries attached to sessions in that window');
$wpdb->dailyCountries[$todayKey][$tabAHash] = 'SG';
$wpdb->dailyCountries[$todayKey][$tabBHash] = 'HK';
$wpdb->dailyCountries[$todayKey][$tabCHash] = 'US';
$filtered = hizliulasim_analytics_realtime($liveSeenAt);
check($filtered['presence'] === ['now' => 1, 'last_5' => 1, 'last_30' => 1]
    && array_sum($filtered['minutes']) === 1
    && array_sum(array_column($filtered['pages'], 'sessions')) === 1
    && array_column($filtered['short_pages']['last_5'], 'path') === [$pageA],
    'Singapore, Hong Kong and US disappear from all live windows, page rows and graph');
check(array_column(hizliulasim_analytics_countries_between($todayKey, $todayKey), 'sessions', 'code') === ['' => 1],
    'excluded countries do not reappear as unknown visitors');
$logHtml = render_analytics();
foreach (['Singapur', 'Hong Kong', 'Amerika Birleşik Devletleri'] as $countryLabel) {
    check(str_contains($logHtml, "Ülke kaydı · {$countryLabel}</strong> · 1 tekil oturum"),
        "separate country log for {$countryLabel}");
}
$wpdb->dailyCountries[$todayKey][$tabAHash] = 'TR';
$wpdb->dailyCountries[$todayKey][$tabBHash] = 'DE';
unset($wpdb->dailyCountries[$todayKey][$tabCHash]);
$countryHtml = render_analytics();
check(str_contains($countryHtml, 'Günlük iller') && str_contains($countryHtml, 'Aylık iller')
    && str_contains($countryHtml, 'İl bilinmiyor') && str_contains($countryHtml, 'İl kodu')
    && str_contains($logHtml, 'Bu dönemde Türkiye bağlantılı oturum yok.'), 'province panels distinguish missing provinces from no Turkish visits');
$wpdb->presenceRows = $beforeFlags;
unset($wpdb->dailyCountries[$yesterday][$tabAHash], $wpdb->dailyCountries[$yesterday][$tabCHash]);
$flagInfo = getimagesize(__DIR__ . '/../mu-plugins/hizliulasim-anonymous-analytics/flags.png');
check(preg_match('~data-live-pages="last_30"[^>]*>.*?aria-label="Türkiye · 2 oturum".*?aria-label="Almanya · 1 oturum".*?class="hu-analytics-page-url">' . preg_quote($pageB, '~') . '~s',
    $countryHtml) === 1 && str_contains($countryHtml, 'renderPage(name, entry)')
    && [$flagInfo[0], $flagInfo[1], $flagInfo[2], $flagInfo[3], $flagInfo['bits'], $flagInfo['mime']]
        === [768, 512, IMAGETYPE_PNG, 'width="768" height="512"', 8, 'image/png'],
    'initial markup and polling render the locally served flags before the URL');
check(substr_count($countryHtml, 'method="post" action="https://cms.example.com/wp-admin/admin-post.php"') === 2,
    'both Excel forms submit their parameters in the request body');
preg_match_all('~\bid="hu-analytics-(live-heading|daily-totals-heading|path-heading|daily-heading|export-day|daily-sources-heading|daily-countries-heading|monthly-heading|export-month|monthly-breakdown-heading)"~',
    $countryHtml, $reportOrder);
check($reportOrder[1] === ['live-heading', 'daily-totals-heading', 'path-heading', 'daily-heading', 'export-day', 'daily-sources-heading',
    'daily-countries-heading', 'monthly-heading', 'export-month', 'monthly-breakdown-heading'],
    'daily reports and their Excel export precede monthly reports and their export');
check(preg_match('~aria-labelledby="hu-analytics-daily-countries-heading"[^>]*>(.*?)</section>~s', $countryHtml, $countrySection) === 1
    && str_contains($countrySection[1], 'Türkiye') && str_contains($countrySection[1], 'Ülke bilinmiyor')
    && !str_contains($countrySection[1], $tabAHash), 'the admin table shows aggregated countries without a tab identifier');
check(hizliulasim_analytics_track_day($tabA, $expiredMonth, $pageA, '', 'DE'), 'archivable country fixture recorded');
hizliulasim_analytics_cleanup_details($today);
check(!isset($wpdb->dailyCountries[$expiredMonth])
    && array_column(hizliulasim_analytics_countries_between($expiredMonth, $expiredMonth), 'sessions', 'code')['DE'] === 1,
    'the archive preserves a country count after purging tab-level rows');

$monthFirst = '2025-10-01';
$monthNext = '2025-10-02';
$monthEnd = '2025-10-31';
$monthA = '308b715a-9bec-4605-8c38-f67f92088a79';
$monthB = '308b715a-9bec-4605-8c38-f67f92088a7a';
$monthUnknown = '308b715a-9bec-4605-8c38-f67f92088a7b';
check(hizliulasim_analytics_track_day($monthA, $monthFirst, $pageA, 'google', 'DE')
    && hizliulasim_analytics_track_day($monthA, $monthNext, $pageB, 'bing', 'TR')
    && hizliulasim_analytics_track_day($monthB, $monthFirst, $pageA)
    && hizliulasim_analytics_track_day($monthB, $monthNext, $pageB, 'openai', 'TR')
    && hizliulasim_analytics_track_day($monthUnknown, $monthNext, $pageA),
    'monthly fixture spans two days with changes, a later known value and one unknown tab');
$monthCountryBefore = hizliulasim_analytics_attribution_between('month', 'country', $monthFirst, $monthEnd);
$monthSourceBefore = hizliulasim_analytics_attribution_between('month', 'source', $monthFirst, $monthEnd);
$dailySourceBefore = hizliulasim_analytics_attribution_between('day', 'source', $monthFirst, $monthEnd);
check(array_column($monthCountryBefore, 'sessions', 'code') === ['DE' => 1, 'TR' => 1, '' => 1]
    && array_column($monthSourceBefore, 'sessions', 'code') === ['google' => 1, 'openai' => 1, '' => 1],
    'monthly country and source both deduplicate tabs and select the first known value');
check(count($dailySourceBefore) === 5 && array_sum(array_column($dailySourceBefore, 'sessions')) === 5,
    'daily source rows preserve attribution and counts for each day independently');
$reportStart = new DateTimeImmutable($monthFirst, $today->getTimezone());
$reportEnd = $reportStart->modify('+2 days');
$wpdb->archivedDailyPages[$monthFirst][$pageA] = 2;
$pageDays = hizliulasim_analytics_page_history($pageA, $reportStart, $reportEnd);
check(array_column($pageDays, 'count') === [null, 1, 2] && $pageDays[0]['date'] == $reportEnd,
    'newest day first, uncovered day unknown, overlapping detail and archive counted only once');
hizliulasim_analytics_cleanup_details($today);
check(array_column(hizliulasim_analytics_page_history($pageA, $reportStart, $reportEnd), 'count') === [null, 1, 2]
    && array_column(hizliulasim_analytics_page_history($pageB, $reportStart, $reportEnd), 'count') === [null, 2, 0],
    'daily URL totals survive cleanup and distinguish no page traffic from missing site data');
check(!isset($wpdb->uniqueRows[$monthFirst], $wpdb->uniqueRows[$monthNext])
    && hizliulasim_analytics_attribution_between('month', 'country', $monthFirst, $monthEnd) === $monthCountryBefore
    && hizliulasim_analytics_attribution_between('month', 'source', $monthFirst, $monthEnd) === $monthSourceBefore
    && hizliulasim_analytics_attribution_between('day', 'source', $monthFirst, $monthEnd) === $dailySourceBefore,
    'archiving keeps daily source and both monthly breakdowns after tab rows are purged');
$_GET['analytics_month'] = '2025-10';
$monthHtml = render_analytics();
unset($_GET['analytics_month']);
check(str_contains($monthHtml, 'Aylık trafik kaynakları') && str_contains($monthHtml, 'Aylık ülkeler')
    && str_contains($monthHtml, 'value="2025-10"'), 'monthly tables and Excel selector use the chosen reporting month');
foreach (['daily' => [$countryHtml, 'Günlük ülkeler'], 'monthly' => [$monthHtml, 'Aylık ülkeler']] as $period => [$html, $title]) {
    $heading = "hu-analytics-{$period}-countries-heading";
    check(preg_match('~aria-labelledby="' . $heading . '">\s*<details>\s*<summary><h3 id="' . $heading . '">'
        . $title . '</h3></summary>(.*?)</details>\s*</section>~s', $html, $countryPanel) === 1
        && str_contains($countryPanel[1], 'Ülke kodu') && str_contains($countryPanel[1], 'Türkiye')
        && !str_contains($countryPanel[1], 'Trafik kaynağı'),
        "{$period} country list starts collapsed with the selected period's data, separate from sources");
}

if (class_exists(ZipArchive::class)) {
    require_once __DIR__ . '/../mu-plugins/hizliulasim-anonymous-analytics/workbook.php';
    foreach (['Tarih' => $todayKey, 'Ay' => substr($todayKey, 0, 7)] as $period => $date) {
        $fixture = tempnam(sys_get_temp_dir(), 'hu-country-xlsx-');
        try {
            $breakdowns = ['daily_countries' => $countryRows, 'daily_sources' => $dailySourceBefore];
            $expectedSheets = ['Özet', 'Sayfalar', 'Günlük Ülkeler', 'Günlük Kaynaklar'];
            if ($period === 'Ay') {
                $breakdowns += ['monthly_countries' => $monthCountryBefore, 'monthly_sources' => $monthSourceBefore];
                array_push($expectedSheets, 'Aylık Ülkeler', 'Aylık Kaynaklar');
            }
            $breakdowns['daily_provinces'] = [['date' => $todayKey, 'code' => '06', 'label' => 'Ankara', 'sessions' => 1]];
            $expectedSheets[] = 'Günlük İller';
            if ($period === 'Ay') {
                $breakdowns['monthly_provinces'] = [['date' => $date, 'code' => '06', 'label' => 'Ankara', 'sessions' => 1]];
                $expectedSheets[] = 'Aylık İller';
            }
            check(hizliulasim_analytics_build_xlsx($fixture, $period, $date, 4,
                [(object) ['page_path' => '/yol-tarifi', 'session_count' => 2]], $breakdowns), 'country Excel opens as an XLSX file');
            $archive = new ZipArchive();
            check($archive->open($fixture) === true, 'XLSX has a valid ZIP directory');
            $workbook = simplexml_load_string($archive->getFromName('xl/workbook.xml'));
            $workbook->registerXPathNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
            check(array_map(static fn ($sheet) => (string) $sheet['name'], $workbook->xpath('//s:sheet'))
                === $expectedSheets, 'daily and monthly XLSX keep existing sheets and include their breakdown tabs');
            $il = simplexml_load_string($archive->getFromName('xl/worksheets/sheet' . count($expectedSheets) . '.xml'));
            $il->registerXPathNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
            check((string) $il->xpath('//s:c[@r="A2"]/s:is/s:t')[0] === $date
                && (string) $il->xpath('//s:c[@r="B2"]/s:is/s:t')[0] === '06'
                && (string) $il->xpath('//s:c[@r="C2"]/s:is/s:t')[0] === 'Ankara'
                && (string) $il->xpath('//s:c[@r="D2"]/s:v')[0] === '1', 'province export keeps leading zero and numeric counts');
            $sheet = simplexml_load_string($archive->getFromName('xl/worksheets/sheet3.xml'));
            $sheet->registerXPathNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
            check((string) $sheet->xpath('//s:c[@r="A2"]/s:is/s:t')[0] === $todayKey
                && (string) $sheet->xpath('//s:c[@r="C2"]/s:is/s:t')[0] === 'Almanya'
                && (string) $sheet->xpath('//s:c[@r="D2"]/s:v')[0] === '1'
                && (string) $sheet->xpath('//s:autoFilter')[0]['ref'] === 'A1:D4', 'workbook mirrors the first country row and numeric total');
            if ($period === 'Ay') {
                $sources = simplexml_load_string($archive->getFromName('xl/worksheets/sheet6.xml'));
                $sources->registerXPathNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
                check((string) $sources->xpath('//s:c[@r="A2"]/s:is/s:t')[0] === '2025-10'
                    && (string) $sources->xpath('//s:c[@r="B2"]/s:is/s:t')[0] === 'Google'
                    && (string) $sources->xpath('//s:c[@r="C2"]/s:v')[0] === '1', 'monthly source worksheet has a numeric deduplicated count');
            }
            $archive->close();
        } finally {
            unlink($fixture);
        }
    }
}
check(hizliulasim_analytics_report_path(' https://WWW.hizliulasim.com/otobus-hatlari/89M/?utm_source=test#section ') === $pageA
    && hizliulasim_analytics_report_path('hizliulasim.com') === '/'
    && hizliulasim_analytics_report_path('/YOL-TARIFI/') === '/yol-tarifi',
    'pasted URLs use the collector canonicalization without campaigns or fragments');
foreach (['', 'https://hizliulasim.com.evil.example/', '//evil.example/', 'https://hizliulasim.com@evil.example/',
    'javascript:alert(1)', '/wp-admin', '/hesabim', '/<script>', '/otobus-hatlari/%2f', ['foo']] as $invalid) {
    $filter = hizliulasim_analytics_page_filter(['analytics_path' => $invalid], $today);
    check($filter['error'] !== '' && $filter['params'] === [] && $filter['path'] === '',
        'invalid or untracked URLs never fall back to site totals');
}
foreach ([
    ['analytics_from' => '2025-02-29'], ['analytics_to' => ['not a date']],
    ['analytics_to' => $today->modify('+1 day')->format('Y-m-d')],
    ['analytics_from' => $todayKey, 'analytics_to' => $yesterday],
    ['analytics_from' => $today->modify('-366 days')->format('Y-m-d')],
] as $badRange) {
    $filter = hizliulasim_analytics_page_filter(['analytics_path' => '/'] + $badRange, $today);
    check($filter['error'] !== '' && $filter['params'] === [], 'invalid or excessive date ranges are rejected');
}
$filter = hizliulasim_analytics_page_filter(['analytics_path' => '/'], $today);
check($filter['params'] === ['analytics_path' => '/', 'analytics_from' => $fromThirty, 'analytics_to' => $todayKey],
    'default URL range covers the last 30 Istanbul dates including today');
check(hizliulasim_analytics_track_day($tabA, $todayKey, '/')
    && hizliulasim_analytics_track_day($tabA, $todayKey, '/')
    && hizliulasim_analytics_track_day($tabA, $yesterday, '/')
    && hizliulasim_analytics_track_day($tabB, $todayKey, '/otobus-hatlari/89m-1'),
    'repeated page, next day, and similar path fixtures use the collector');
check(array_column(hizliulasim_analytics_page_history('/', $today->modify('-1 day'), $today), 'count') === [1, 1],
    'home is distinct from the site marker and repeated sessions count once per day');
$expectedDayCounts = array_column(hizliulasim_analytics_pages_by_day($todayKey, 0), 'view_count', 'page_path');
foreach ($expectedDayCounts as $path => $count) {
    check(array_column(hizliulasim_analytics_page_history($path, $today, $today), 'count') === [(int) $count],
        'an exact URL matches its count in the daily page list');
}
check(str_contains($countryHtml, 'analytics_path=' . urlencode($pageB)) && str_contains($countryHtml, '#hu-analytics-page-history')
    && str_contains($countryHtml, "historyUrl.searchParams.set('analytics_path', entry.path)")
    && preg_match('~id="hu-analytics-daily-pages".*?<a href="[^"]*analytics_path=%2F[^"]*#hu-analytics-page-history"~s', $countryHtml),
    'initial and refreshed live pages and daily rows open URL history');
$_GET = [
    'analytics_path' => 'https://hizliulasim.com/otobus-hatlari/89M/?secret=omit-me#fragment',
    'analytics_from' => $monthFirst, 'analytics_to' => '2025-10-03',
    'analytics_day' => $yesterday, 'analytics_page' => '2', 'analytics_month' => '2025-10',
];
$pathHtml = render_analytics();
check(preg_match('~id="hu-analytics-page-history".*?</section>~s', $pathHtml, $section) === 1
    && str_contains($section[0], 'name="analytics_path" value="/otobus-hatlari/89m"')
    && str_contains($section[0], 'name="analytics_day" value="' . $yesterday . '"')
    && str_contains($section[0], 'name="analytics_page" value="2"')
    && str_contains($section[0], 'name="analytics_month" value="2025-10"')
    && preg_match('~03.10.2025</time>\s+Cuma.*?<td>—</td>.*?02.10.2025.*?<td>1</td>.*?01.10.2025.*?<td>2</td>~s', $section[0])
    && !str_contains($pathHtml, 'omit-me') && !str_contains($pathHtml, $tabAHash),
    'URL report displays dated counts and preserves unrelated filters without query data or identifiers');
check(substr_count($pathHtml, 'name="analytics_path" value="/otobus-hatlari/89m"') === 3
    && preg_match('~href="[^"]*analytics_page=1[^"]*analytics_path=%2Fotobus-hatlari%2F89m[^"]*#hu-analytics-daily-pages"~', $pathHtml),
    'daily, monthly and pagination controls preserve the active history filter');
$_GET['analytics_path'] = '/yol-tarifi';
$noTraffic = render_analytics();
check(str_contains($noTraffic, 'Bu sayfada seçilen dönemde kayıtlı oturum yok.')
    && str_contains($noTraffic, '<td>0</td>'), 'a missing latest day does not conceal measured zero days');
$_GET['analytics_from'] = '2025-10-03';
check(str_contains(render_analytics(), 'Bu tarih aralığında kayıtlı site verisi yok.'), 'no coverage is not a measured zero');
$wpdb->failUniqueReads = true;
check(str_contains(render_analytics(), 'Sayfanın günlük trafiği şu anda alınamıyor.'), 'URL read failure does not show zeros');
$wpdb->failUniqueReads = false;
$_GET = [];

// Exercise the separate bot endpoint against the existing visitor and archive fixtures.
(static function () use ($wpdb, $routes, $today, $todayKey, $goodHeaders, $pageA, $pageB, $tabA): void {
    [$namespace, $definition] = $routes['/analytics/bot'];
    check($namespace === 'hizliulasim/v1' && $definition['methods'] === 'POST'
        && $definition['callback'] === 'hizliulasim_analytics_record_bot'
        && $definition['permission_callback'] === 'hizliulasim_analytics_authorize', 'bot traffic has its own authenticated POST endpoint');
    $visitorData = static fn() => [
        $wpdb->dailyCounts, $wpdb->minuteCounts, $wpdb->presenceRows, $wpdb->uniqueRows, $wpdb->dailySources,
        $wpdb->dailyCountries, $wpdb->archivedDailyTotals, $wpdb->archivedDailyPages, $wpdb->archivedMonthlyTotals,
        $wpdb->archivedCountries, $wpdb->archivedAttribution,
    ];
    $visitorReports = static fn() => [
        hizliulasim_analytics_realtime(), hizliulasim_analytics_history($today),
        hizliulasim_analytics_sources_by_day($todayKey), hizliulasim_analytics_pages_by_day($todayKey, 0),
    ];
    $beforeData = $visitorData();
    $beforeReports = $visitorReports();
    $schemaCount = count($wpdb->schemaQueries);
    $empty = ['bots' => [], 'pages' => []];
    check(hizliulasim_analytics_bot_report($todayKey) === $empty && hizliulasim_analytics_recent_bots(time()) === []
        && count($wpdb->schemaQueries) === $schemaCount, 'empty dashboard reads never install the bot table');

    $post = static fn(array $headers, string $body = '') => dispatch(new WP_REST_Request($headers, $body), '/analytics/bot');
    $bot = 'x-hizliulasim-analytics-bot';
    $path = 'x-hizliulasim-analytics-path';
    $pair = [$bot => 'googlebot', $path => '/otobus-hatlari/89M/'];
    $valid = $goodHeaders + $pair;
    check($post($pair)->data['status'] === 403 && $post(['x-hizliulasim-analytics-key' => 'bad'] + $pair)->data['status'] === 403,
        'missing and incorrect server keys cannot record bots');
    foreach ([[$bot => 'googlebot'], [$path => $pageA], [$bot => 'Googlebot/2.1'] + $pair,
        [$path => '/wp-admin'] + $pair, [$path => $pageA . '?private=1'] + $pair] as $invalid) {
        check($post($goodHeaders + $invalid)->data['status'] === 400, 'only known bot codes and public paths are accepted');
    }
    check($post($valid, '{}')->data['status'] === 400 && !$wpdb->botRows && count($wpdb->schemaQueries) === $schemaCount,
        'invalid bot requests including nonempty bodies leave storage untouched');
    $wpdb->botSchemaVerified = false;
    check($post($valid)->data['status'] === 503 && !$wpdb->botRows && !get_option(HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION),
        'failed bot schema verification keeps the install retryable');
    $wpdb->botSchemaVerified = true;
    $wpdb->failBotWrites = true;
    check($post($valid)->data['status'] === 503 && !$wpdb->botRows, 'failed bot writes return unavailable without a fallback visitor write');
    $wpdb->failBotWrites = false;
    $headers = $valid + [
        'x-hizliulasim-analytics-tab' => $tabA, 'x-hizliulasim-analytics-sequence' => '999',
        'x-hizliulasim-analytics-source' => 'google', 'x-hizliulasim-analytics-country' => 'TR',
        'user-agent' => 'Googlebot/2.1', 'x-forwarded-for' => '192.0.2.1', 'referer' => 'https://example.org/?private=1',
    ];
    foreach ([$headers, [$path => $pageA] + $valid, [$path => $pageB] + $valid, [$bot => 'bing'] + $valid] as $input) {
        $response = $post($input);
        check($response->status === 204 && $response->data === null && $response->headers['Cache-Control'] === 'no-store',
            'valid bot requests return a noncacheable 204');
    }
    check(count($wpdb->schemaQueries) === $schemaCount + 2 && get_option(HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION) === '1'
        && preg_replace('/\s+/', ' ', trim(end($wpdb->schemaQueries))) === 'CREATE TABLE test_hizliulasim_analytics_bots ( view_date date NOT NULL, bot varchar(16) CHARACTER SET ascii NOT NULL, page_path varchar(240) CHARACTER SET ascii NOT NULL, request_count bigint unsigned NOT NULL, last_seen bigint unsigned NOT NULL, PRIMARY KEY (view_date,bot,page_path), KEY last_seen (last_seen) ) DEFAULT CHARACTER SET utf8mb4;',
        'the dedicated daily table has one key per bot and page, a recency index and no raw user, agent or referral fields');
    check($wpdb->botRows[$todayKey]['googlebot'][$pageA]['request_count'] === 2
        && hizliulasim_analytics_bot_report($todayKey) === [
            'bots' => [['label' => 'Googlebot', 'requests' => 3], ['label' => 'Bing', 'requests' => 1]],
            'pages' => [['path' => $pageA, 'requests' => 3], ['path' => $pageB, 'requests' => 1]],
        ], 'the same canonical path counts repeated requests while daily results aggregate by bot and by page');
    check(count(hizliulasim_analytics_recent_bots(time())) === 3, 'four requests produce just three recent bot and path pairs');
    foreach (['bot', 'page_path', 'recent'] as $field) {
        $wpdb->failBotRead = $field;
        check((hizliulasim_analytics_bot_report($todayKey) === null) === ($field !== 'recent')
            && (hizliulasim_analytics_recent_bots(time()) === null) === ($field === 'recent'),
            "a failed {$field} read makes only its own bot report unavailable");
    }
    $wpdb->failBotRead = '';
    check($visitorData() === $beforeData && $visitorReports() == $beforeReports,
        'bot requests and errors preserve live, daily, monthly, page, source, country and legacy visitor counts');

    $saved = $wpdb->botRows;
    $route = '/otobus-hatlari/gaziantep/t3';
    check($post($goodHeaders + [$bot => 'google', $path => $route])->status === 204
        && $wpdb->botRows[$todayKey]['google'][$route]['request_count'] === 1
        && $visitorData() === $beforeData && $visitorReports() == $beforeReports,
        'a Google crawler identified by network only appears in the bot report without changing any visitor window');
    $now = (new DateTimeImmutable('2024-01-02 00:05:00', new DateTimeZone('Europe/Istanbul')))->getTimestamp();
    $row = static fn(int $age) => ['request_count' => 1, 'last_seen' => $now - $age];
    $wpdb->botRows = [
        '2024-01-01' => ['googlebot' => [$pageA => $row(360), $pageB => $row(1799)], 'bing' => [$pageA => $row(1800)]],
        '2024-01-02' => ['googlebot' => [$pageA => $row(0)], 'bing' => [$pageB => $row(-1)]],
    ];
    check(hizliulasim_analytics_recent_bots($now) === [
        ['label' => 'Googlebot', 'path' => $pageA, 'time' => '00:05:00'],
        ['label' => 'Googlebot', 'path' => $pageB, 'time' => '23:35:01'],
    ], 'Istanbul midnight keeps the latest pair across days and excludes exactly 30 minutes old and future traffic');
    check(hizliulasim_analytics_bot_report('2024-01-01')['bots'][0]['requests'] === 2
        && hizliulasim_analytics_bot_report('2024-01-02')['bots'][0]['requests'] === 1,
        'recent pair deduplication does not merge daily totals across midnight');
    $wpdb->botRows = $saved;
})();

function render_bot_analytics(): string {
    $query = $_GET;
    try {
        $_GET['analytics_view'] = 'bots';
        return render_analytics();
    } finally {
        $_GET = $query;
    }
}

$botReads = $wpdb->botReads;
$visitorHtml = render_analytics();
check($wpdb->botReads === $botReads && str_contains($visitorHtml, 'analytics_view=bots')
    && str_contains($visitorHtml, 'Günlük yapay zekâ yönlendirmeleri') && str_contains($visitorHtml, 'Aylık yapay zekâ yönlendirmeleri')
    && !str_contains($visitorHtml, 'Googlebot') && !str_contains($visitorHtml, 'Bot isteği')
    && !str_contains($visitorHtml, 'id="hu-analytics-daily-bots"') && !str_contains($visitorHtml, 'id="hu-analytics-daily-checks"'),
    'the visitor dashboard renders both periods without reading any bot rows');
$botHtml = render_bot_analytics();
check(!str_contains($botHtml, 'id="assistant-test"') && str_contains($botHtml, 'id="hu-analytics-theme"')
    && str_contains($visitorHtml, 'id="hu-analytics-theme"'), 'both views share the theme but only visitors get the assistant');
check(str_contains($botHtml, 'name="analytics_view" value="bots"')
    && str_contains($botHtml, 'Günlük yapay zekâ botları') && str_contains($botHtml, 'Aylık yapay zekâ botları')
    && !str_contains($botHtml, 'Excel indir') && !str_contains($botHtml, 'Günlük toplamlar')
    && !str_contains($botHtml, 'Aylık toplamlar') && !str_contains($botHtml, 'hu-analytics-realtime" aria-labelledby'),
    'the dedicated bot tab keeps its date controls and contains no user reports');
check(preg_match('~<details class="[^"]*hu-analytics-bots".*?</details>~s', $botHtml, $liveBots) === 1
    && str_contains($liveBots[0], 'href="#hu-analytics-daily-bots"')
    && str_contains($liveBots[0], 'data-recent-bots') && substr_count($liveBots[0], 'Googlebot') === 2
    && str_contains($liveBots[0], 'Bing') && str_contains($botHtml, '(!recent && !flagged) || document.hidden') && str_contains($botHtml, 'renderBots(data?.recent_bots)'),
    'the live panel has a separate, refreshable list with the latest visit for each bot and path');
check(preg_match('~id="hu-analytics-daily-bots".*?</section>~s', $botHtml, $dayBots) === 1
    && str_contains($dayBots[0], '4 istek') && str_contains($dayBots[0], '<td>Googlebot</td><td>3</td>')
    && str_contains($dayBots[0], '<td>Bing</td><td>1</td>')
    && str_contains($dayBots[0], '<td>' . $pageA . '</td><td>3</td>')
    && str_contains($dayBots[0], '<td>' . $pageB . '</td><td>1</td>'),
    'the daily bot section presents request counts by bot and page');
$_GET = ['analytics_day' => $yesterday];
$otherDay = render_bot_analytics();
check(str_contains($otherDay, 'Bu gün için kayıtlı bot isteği yok.') && str_contains($otherDay, 'Googlebot'),
    'the selected day filters the bot totals independently from the last 30 minutes');
$_GET = [];
$botReads = $wpdb->botReads;
$readRealtime();
check($ajaxResponse[0] === 200 && !isset($ajaxResponse[1]['recent_bots']) && $wpdb->botReads === $botReads
    && !str_contains(wp_json_encode($ajaxResponse[1]['pages']), 'Googlebot'),
    'five-second visitor refresh never reads the bot table');
$beforeBotError = $ajaxResponse[1]['presence'];
$beforeBotRefresh = $wpdb->presenceReads;
$_POST['analytics_view'] = 'bots';
$_POST['recent'] = '1';
$readRealtime();
check($ajaxResponse[0] === 200 && array_keys($ajaxResponse[1]) === ['recent_bots']
    && count($ajaxResponse[1]['recent_bots']) === 3 && $wpdb->presenceReads === $beforeBotRefresh
    && $wpdb->botReads === $botReads + 1, 'bot refresh reads only recent bots and skips all user reports');
$wpdb->failBotRead = 'recent';
$readRealtime();
check($ajaxResponse === [200, ['recent_bots' => null]]
    && str_contains(render_bot_analytics(), '<td colspan="3">Son bot istekleri şu anda alınamıyor.</td>'),
    'a bot refresh error is reported in the separate bot tab');
unset($_POST['analytics_view'], $_POST['recent']);
$readRealtime();
check($ajaxResponse[1]['presence'] === $beforeBotError, 'bot read errors cannot disrupt user reports');
$wpdb->failBotRead = 'bot';
check(str_contains(render_bot_analytics(), 'Günlük bot trafiği şu anda alınamıyor.'),
    'daily bot read errors are distinct from a day without requests');
$wpdb->failBotRead = '';

// A traffic check annotates an already recorded session without creating or removing one.
(static function () use ($wpdb, $routes, $goodHeaders, $today, $todayKey, $pageA, $pageB, $tabHeader): void {
    $route = '/analytics/traffic-check';
    [$namespace, $definition] = $routes[$route];
    check($namespace === 'hizliulasim/v1' && $definition['methods'] === 'POST'
        && $definition['permission_callback'] === 'hizliulasim_analytics_authorize'
        && $definition['callback'] === 'hizliulasim_analytics_record_traffic_check',
        'only an authenticated server can submit a traffic verdict');
    $post = static fn(array $headers, string $body = '') => dispatch(new WP_REST_Request($headers, $body), $route);
    $verdict = 'x-hizliulasim-analytics-verdict';
    $tabs = array_map(static fn(int $n) => '518bb6d9-1aa6-4552-9177-9b2dc65db05' . $n, range(0, 3));
    $hash = hash('sha256', $tabs[0]);
    $headers = [$tabHeader => $tabs[0], $verdict => 'suspicious'];
    $valid = $goodHeaders + $headers;
    $schemaCount = count($wpdb->schemaQueries);
    $empty = ['suspicious' => 0, 'verified' => 0, 'clear' => 0, 'unavailable' => 0];
    check(hizliulasim_analytics_traffic_check_report($todayKey) === $empty && hizliulasim_analytics_excluded_pages($todayKey) === [],
        'reports start empty before the first authenticated check');
    check($post($headers)->data['status'] === 403 && $post(['x-hizliulasim-analytics-key' => 'bad'] + $headers)->data['status'] === 403,
        'traffic checks reject missing and invalid keys');
    foreach ([[$verdict => 'clear'], [$tabHeader => $tabs[0]], [$tabHeader => 'not-a-tab'] + $headers,
        [$verdict => 'unknown'] + $headers, [$verdict => 'Suspicious'] + $headers] as $invalid) {
        check($post($goodHeaders + $invalid)->data['status'] === 400, 'checks require a session token and an exact verdict');
    }
    check($post($valid, '{}')->data['status'] === 400 && count($wpdb->schemaQueries) === $schemaCount,
        'reading and invalid checks do not create any observation tables');
    $wpdb->checkSchemaVerified = false;
    check($post($valid)->data['status'] === 503 && !get_option(HIZLIULASIM_ANALYTICS_TRAFFIC_CHECK_SCHEMA_OPTION),
        'failed table installation stays retryable');
    $wpdb->checkSchemaVerified = true;
    check($post($valid)->status === 204 && !$wpdb->trafficChecks
        && !isset($wpdb->uniqueRows[$todayKey][$hash]) && !isset($wpdb->presenceRows[$hash]),
        'an unrecorded visitor cannot generate an observation or a visitor record');
    check(preg_replace('/\s+/', ' ', trim(end($wpdb->schemaQueries))) === 'CREATE TABLE test_hizliulasim_analytics_traffic_checks ( view_date date NOT NULL, tab_hash char(64) NOT NULL, verdict varchar(11) CHARACTER SET ascii NOT NULL, PRIMARY KEY (view_date,tab_hash) ) DEFAULT CHARACTER SET utf8mb4;',
        'observation storage contains only one verdict per day and hashed tab');
    foreach ($tabs as $tab) {
        check(dispatch(session_request($goodHeaders, $tab, 1, $pageB, 'google'))->status === 204, 'visitor fixture created via page view');
    }
    check(dispatch(session_request($goodHeaders, $tabs[0], 2, $pageA))->status === 204, 'a second page reuses the first session');
    $visitorData = static fn() => [$wpdb->uniqueRows, $wpdb->presenceRows, $wpdb->dailyCounts, $wpdb->minuteCounts,
        $wpdb->dailyCountries, $wpdb->dailySources, $wpdb->botRows];
    $before = $visitorData();
    $wpdb->failCheckWrites = true;
    check($post($valid)->data['status'] === 503 && !$wpdb->trafficChecks, 'write errors do not create observations');
    $wpdb->failCheckWrites = false;
    $private = ['x-hizliulasim-analytics-path' => '/profil', 'x-is-human' => 'fixture', 'x-forwarded-for' => '192.0.2.50'];
    $sequences = [
        ['clear', 'suspicious', 'suspicious', 'verified'],
        ['verified', 'clear'],
        ['unavailable', 'clear', 'unavailable'],
        ['unavailable'],
    ];
    foreach ($sequences as $index => $sequence) {
        foreach ($sequence as $label) {
            $result = $post($goodHeaders + $private + [$tabHeader => $tabs[$index], $verdict => $label]);
            check($result->status === 204 && $result->data === null && $result->headers['Cache-Control'] === 'no-store',
                'repeated observation requests do not expose a verdict in the response');
        }
    }
    check(hizliulasim_analytics_traffic_check_report($todayKey) === array_fill_keys(array_keys($empty), 1)
        && hizliulasim_analytics_traffic_check_report($today->modify('-1 day')->format('Y-m-d')) === $empty
        && hizliulasim_analytics_excluded_pages($todayKey) === [
            ['path' => $pageB, 'suspicious' => 1, 'verified' => 1],
            ['path' => $pageA, 'suspicious' => 1, 'verified' => 0],
        ], 'daily reports include all distinct paths, including those visited before classification');
    check(hizliulasim_analytics_history($today)['series'][29]['count'] === count($wpdb->uniqueRows[$todayKey]) - 2,
        'daily report removes exactly the suspicious and verified sessions');
    foreach (['pages', 'daily'] as $failure) {
        $wpdb->failCheckRead = $failure;
        check((hizliulasim_analytics_traffic_check_report($todayKey) === null) === ($failure === 'daily')
            && (hizliulasim_analytics_excluded_pages($todayKey) === null) === ($failure === 'pages'),
            'a failed traffic check query affects only its own report');
    }
    $wpdb->failCheckRead = '';
    check($before === $visitorData(), 'verdict updates, retries and errors leave visitor, source, country and crawler counts untouched');

    $saved = [$wpdb->presenceRows, $wpdb->trafficChecks];
    $now = (new DateTimeImmutable('2024-01-02 00:05:00', new DateTimeZone('Europe/Istanbul')))->getTimestamp();
    $row = static fn(int $age, string $path) => ['seen_at' => $now - $age, 'page_path' => $path];
    $wpdb->presenceRows = [$row(0, $pageB), $row(1799, $pageA), $row(60, $pageA), $row(1800, $pageB),
        $row(-1, $pageB), $row(1, ''), $row(1, '/profil'), $row(1, $pageB)];
    $wpdb->trafficChecks = [
        '2023-12-31' => [7 => 'suspicious'],
        '2024-01-01' => array_fill(0, 7, 'suspicious'),
        '2024-01-02' => [0 => 'suspicious', 2 => 'suspicious'],
    ];
    $midnight = hizliulasim_analytics_realtime($now, true);
    check($midnight['recent_suspects'] === [
        ['path' => $pageA, 'sessions' => 2, 'verdict' => 'suspicious'],
        ['path' => $pageB, 'sessions' => 1, 'verdict' => 'suspicious'],
    ] && $midnight['excluded'] === ['now' => 2, 'last_5' => 2, 'last_30' => 3] && hizliulasim_analytics_realtime($now)['presence']['last_30'] === 1,
        'Istanbul midnight preserves grouped active pages without duplicates, expired, future, private or stale records');
    hizliulasim_analytics_cleanup_checks('2024-01-01');
    check(array_keys($wpdb->trafficChecks) === ['2024-01-01', '2024-01-02'], 'cleanup retains the cutoff day and deletes older checks');
    [$wpdb->presenceRows, $wpdb->trafficChecks] = $saved;
})();

$visitorHtml = render_analytics();
check(!str_contains($visitorHtml, 'data-suspect-count') && !str_contains($visitorHtml, 'data-excluded')
    && !str_contains($visitorHtml, 'data-recent-bots') && !str_contains($visitorHtml, 'renderSuspects')
    && !str_contains($visitorHtml, 'Doğrulanmış bot'), 'the live visitor panel contains no bot or excluded-session widgets');
$observationHtml = render_bot_analytics();
check(preg_match('~<details class="hu-analytics-sources hu-analytics-suspects">(.*?)</details>~s', $observationHtml, $suspectPanel)
    && str_contains($suspectPanel[1], 'data-suspect-count>2</strong>')
    && str_contains($suspectPanel[1], '<td>' . $pageA . '</td><td>Şüpheli</td><td>1</td>')
    && str_contains($suspectPanel[1], '<td>' . $pageB . '</td><td>Doğrulanmış bot</td><td>1</td>')
    && str_contains($suspectPanel[1], 'ziyaretçi toplamlarına dahil edilmez')
    && str_contains($observationHtml, 'renderSuspects(data?.recent_suspects)'),
    'live panel separates both kinds of excluded sessions on their latest pages');
check(preg_match('~id="hu-analytics-daily-checks">(.*?)</details>~s', $observationHtml, $checkPanel)
    && str_contains($checkPanel[1], '2 oturum hariç')
    && str_contains($checkPanel[1], '<td>' . $pageB . '</td><td>1</td><td>1</td>')
    && str_contains($checkPanel[1], '<td>' . $pageA . '</td><td>1</td><td>0</td>')
    && str_contains($checkPanel[1], 'Şüpheli trafik</th><td>1</td>')
    && str_contains($checkPanel[1], 'Doğrulanmış bot</th><td>1</td>')
    && str_contains($checkPanel[1], 'Şüphe saptanmadı</th><td>1</td>')
    && str_contains($checkPanel[1], 'Kontrol sonuçlanmadı</th><td>1</td>')
    && str_contains($checkPanel[1], 'Kontrol kaydı yok</th><td>' . (count($wpdb->uniqueRows[$todayKey]) - 4) . '</td>'),
    'daily observation shows distinct outcomes and sessions without a check separately');
$_GET = ['analytics_day' => $yesterday];
$previousHtml = render_bot_analytics();
check(str_contains($previousHtml, 'Bu gün için trafik kontrolü kaydı yok.')
    && str_contains($previousHtml, 'data-suspect-count>2</strong>'),
    'visiting a day without results does not affect live observations or imply zero suspicious sessions that day');
$_GET = [];
$readRealtime();
check($ajaxResponse[0] === 200 && !isset($ajaxResponse[1]['excluded']) && !isset($ajaxResponse[1]['recent_suspects'])
    && array_sum($ajaxResponse[1]['minutes']) === $ajaxResponse[1]['presence']['last_30']
    && array_sum(array_column($ajaxResponse[1]['sources'], 'sessions')) === $ajaxResponse[1]['presence']['last_30']
    && array_sum(array_column($ajaxResponse[1]['pages'], 'sessions')) === $ajaxResponse[1]['presence']['last_30'],
    'the observation is separate from the rolling visitor totals');
$presenceBeforeFailure = $ajaxResponse[1]['presence'];
$_POST['analytics_view'] = 'bots';
$_POST['checks'] = '1';
$botReads = $wpdb->botReads;
$readRealtime();
check($ajaxResponse[0] === 200 && $ajaxResponse[1]['excluded'] === ['now' => 2, 'last_5' => 2, 'last_30' => 2]
    && array_sum(array_column($ajaxResponse[1]['recent_suspects'], 'sessions')) === 2 && $botReads === $wpdb->botReads
    && !isset($ajaxResponse[1]['presence']), 'only the open BotID panel gets excluded sessions');
unset($_POST['analytics_view'], $_POST['checks']);
$wpdb->failCheckRead = 'pages';
$readRealtime();
check($ajaxResponse[0] === 200 && !isset($ajaxResponse[1]['recent_suspects'])
    && $ajaxResponse[1]['presence'] === $presenceBeforeFailure
    && str_contains(render_bot_analytics(), 'Sayfa dökümü şu anda alınamıyor.'),
    'failed daily drilldown does not disrupt visitor metrics');
$wpdb->failCheckRead = 'daily';
check(str_contains(render_bot_analytics(), 'Günlük trafik kontrolü şu anda alınamıyor.'),
    'daily observation failures are not counted as clear visits');
$wpdb->failCheckRead = '';

check(hizliulasim_analytics_platform('other') === '' && hizliulasim_analytics_platform(null) === ''
    && hizliulasim_analytics_platform('android') === 'android', 'only allowlisted platforms can be stored');
foreach ($live['platforms'] as $key => $counts) {
    check($counts[''] === $live['presence'][$key], 'pre-upgrade traffic stays unclassified');
}
check(substr_count($html, 'data-platform="android"') === 3 && str_contains($html, 'data.platforms?.')
    && str_contains($html, 'Aylık platform trafiği') && str_contains($html, 'Günlük platform trafiği'),
    'all active windows refresh and both period selectors include platforms');
$options[HIZLIULASIM_ANALYTICS_PLATFORM_OPTION] = time();
ob_start();
hizliulasim_analytics_platform_table([
    ['code' => 'web', 'sessions' => 1, 'hits' => 3], ['code' => 'mobile', 'sessions' => 2, 'hits' => 4],
    ['code' => 'android', 'sessions' => 3, 'hits' => 5], ['code' => 'ios', 'sessions' => 4, 'hits' => 6],
    ['code' => '', 'sessions' => 5, 'hits' => null],
], 'Platformlar');
$tableText = preg_replace('/\s+/', ' ', strip_tags(ob_get_clean()));
check(str_contains($tableText, 'Web toplamı 7 3') && str_contains($tableText, 'Uygulama toplamı 11 7')
    && str_contains($tableText, 'Belirlenemedi — 5') && str_contains($tableText, 'Genel toplam 18 15'),
    'web and app subtotals separate hits from sessions and preserve unknown history');

$options[HIZLIULASIM_ANALYTICS_BOT_SCHEMA_OPTION] = '1';
$wpdb->botRows = [];
foreach (['claude_search','claude_user','perplexitybot','perplexity_user','gemini_notebook','gptbot','ai','googlebot'] as $agent) {
    $target = $agent === 'claude_user' ? '/llms.txt' : '/otobus-hatlari/500t.md';
    check(dispatch(new WP_REST_Request($goodHeaders + ['x-hizliulasim-analytics-bot' => 'ai', 'x-hizliulasim-analytics-agent' => $agent, 'x-hizliulasim-analytics-path' => $target]), '/analytics/bot')->status === 204, 'AI bot document accepted');
}
$day = hizliulasim_analytics_today()->format('Y-m-d');
$wpdb->botRows['2020-01-01']['claude_user']['/'] = ['request_count' => 10, 'last_seen' => 123];
check(hizliulasim_analytics_request_source(new WP_REST_Request([
    'x-hizliulasim-analytics-source' => 'other', 'x-hizliulasim-analytics-ai-source' => 'perplexity',
])) === 'perplexity', 'new AI source takes precedence over the compatibility category');
$grouped = hizliulasim_analytics_ai_bots($day, $day);
check(count($grouped['claude']['pages']) === 2 && count($grouped['perplexity']['pages']) === 1
    && $grouped['perplexity']['pages'][0]->requests === 2 && count($grouped['gemini']['bots']) === 1
    && count($grouped) === 4, 'AI providers isolate dates, legacy records and generic Google crawlers');
foreach ([false, true] as $monthly) {
    ob_start();
    hizliulasim_analytics_ai_referrals([[$monthly ? 'code' : 'source' => 'claude', 'sessions' => 345]], $monthly);
    $referrals = ob_get_clean();
    check(str_contains($referrals, '<td>Claude</td><td>345</td>') && !str_contains($referrals, 'Claude-SearchBot')
        && !str_contains($referrals, 'istek'), 'real visitor referrals are retained without crawler data');
    ob_start();
    hizliulasim_analytics_ai_bot_table($day, $day, $monthly);
    $ai = ob_get_clean();
    check(str_contains($ai, 'Claude-SearchBot') && str_contains($ai, 'Perplexity-User') && str_contains($ai, '/llms.txt')
        && !str_contains($ai, 'Yönlendirilen oturum') && str_contains($ai, 'Son istek'), 'AI crawler drilldown is isolated from referrals');
}
$writes = $wpdb->writes;
foreach (array_keys(HIZLIULASIM_ANALYTICS_BOTS) as $code) {
    foreach (['x-hizliulasim-analytics-agent', 'x-hizliulasim-analytics-bot'] as $marker) {
        $headers = $goodHeaders + [$marker => $code, 'x-hizliulasim-analytics-path' => $pageA];
        $withTab = new WP_REST_Request($headers + [$tabHeader => $tabA]);
        foreach ([dispatch(new WP_REST_Request($headers)), dispatch($withTab), dispatch($withTab, $presencePath)] as $response) {
            check($response instanceof WP_Error && $response->data['status'] === 400, 'bot notifications cannot enter any visitor counter');
        }
    }
}
check($wpdb->writes === $writes, 'rejected bot events make no writes');
$_GET = ['analytics_month' => '2020-01', 'analytics_day' => $day];
$filtered = render_bot_analytics();
check(str_contains($filtered, 'Aylık bot raporu · 01.2020') && str_contains($filtered, '10 istek')
    && str_contains($filtered, 'analytics_month=2020-01') && str_contains($filtered, 'analytics_day=' . $day)
    && !str_contains($filtered, 'Aylık platform trafiği'), 'the inspected day and month are independent and survive tab switches');
$_GET = [];
echo "PASS ({$assertions} anonymous analytics checks)\n";
