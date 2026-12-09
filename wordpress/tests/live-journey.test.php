<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
define('HIZLIULASIM_REVALIDATE_SECRET', 'fixture-revalidation-key');
putenv('LIVE_JOURNEY_SECRET');

class WP_Error {
    public function __construct(public string $code, public string $message, public array $data) {}
}

class WP_REST_Request {
    public function __construct(private string $body, private ?string $signature) {}
    public function get_header(string $name): ?string { return $this->signature; }
    public function get_body(): string { return $this->body; }
    public function get_route(): string { return '/hizliulasim/v1/live-journey'; }
}

class WP_REST_Response {
    public array $headers = [];
    public function __construct(public ?array $data, public int $status) {}
    public function header(string $name, string $value): void { $this->headers[$name] = $value; }
}

class WP_REST_Server {
    public const CREATABLE = 'POST';
}

class LiveJourneyTestDatabase {
    public string $prefix = 'test_';
    public string $last_error = '';
    public bool $suppressed = false;
    public int|false $affected = 1;
    public ?stdClass $row = null;
    public array $queries = [];

    public function prepare(string $sql, mixed ...$parameters): array {
        return [preg_replace('/\s+/', ' ', trim($sql)), $parameters];
    }

    public function query(array $statement): int|false {
        $this->queries[] = $statement;
        return $this->affected;
    }

    public function get_row(array $statement): ?stdClass {
        $this->queries[] = $statement;
        return $this->row;
    }

    public function suppress_errors(bool $suppress = true): bool {
        $previous = $this->suppressed;
        $this->suppressed = $suppress;
        return $previous;
    }
}

function add_action(string $hook, callable $callback): void { $GLOBALS['actions'][$hook] = $callback; }
function add_filter(string $hook, callable $callback): void { $GLOBALS['filters'][$hook] = $callback; }
function get_option(string $name, mixed $default = false): mixed { return $name === 'hizliulasim_live_journey_schema_version' ? '1' : $default; }
function is_wp_error(mixed $value): bool { return $value instanceof WP_Error; }
function wp_json_encode(mixed $value, int $flags = 0): string|false { return json_encode($value, $flags); }
function wp_next_scheduled(string $hook): int|false { return $GLOBALS['schedule'][$hook][0] ?? false; }
function wp_schedule_event(int $when, string $recurrence, string $hook): void { $GLOBALS['schedule'][$hook] = [$when, $recurrence]; }
function register_rest_route(string $namespace, string $route, array $arguments): void { $GLOBALS['route'][$namespace . $route] = $arguments; }

function check(bool $condition, string $message): void {
    $GLOBALS['assertions']++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function request(array $payload, ?string $key = null): WP_REST_Request {
    $body = json_encode($payload, JSON_THROW_ON_ERROR);
    return new WP_REST_Request($body, hash_hmac('sha256', $body, $key ?? $GLOBALS['derived']));
}

function dispatch(WP_REST_Request $request): WP_REST_Response|WP_Error {
    $route = $GLOBALS['route']['hizliulasim/v1/live-journey'];
    $permissions = $route['permission_callback']($request);
    return $permissions === true ? $route['callback']($request) : $permissions;
}

require __DIR__ . '/../mu-plugins/hizliulasim-live-journey.php';

$assertions = 0;
$wpdb = new LiveJourneyTestDatabase();
$derived = hash_hmac('sha256', 'hizliulasim/transit/live-journey/v1', HIZLIULASIM_REVALIDATE_SECRET);
$issuedAt = hizliulasim_live_journey_now();
$reader = str_repeat('a', 64);
$writer = str_repeat('b', 64);
$snapshot = (object) ['stop' => 'Şişli', 'remaining' => (object) []];
$payload = ['operation' => 'create', 'issuedAt' => $issuedAt, 'key' => $reader, 'writer' => $writer, 'snapshot' => $snapshot];

$actions['rest_api_init']();
check($route['hizliulasim/v1/live-journey']['methods'] === 'POST', 'signed endpoint accepts POST');
check(hizliulasim_live_journey_secret() === $derived, 'revalidation fallback is purpose-derived');
putenv('LIVE_JOURNEY_SECRET=fixture-dedicated-key');
check(hizliulasim_live_journey_secret() === 'fixture-dedicated-key', 'dedicated secret takes priority');
putenv('LIVE_JOURNEY_SECRET');
check(dispatch(request($payload, 'wrong-key'))->data['status'] === 403, 'incorrect request signature is forbidden');
$signed = request($payload);
check(hizliulasim_live_journey_authorize(new WP_REST_Request($signed->get_body() . ' ', $signed->get_header('')))->data['status'] === 403, 'the signature covers exact body bytes');
check(dispatch(new WP_REST_Request(str_repeat(' ', 96 * 1024 + 1), null))->data['status'] === 400, 'oversize body is rejected');
check(dispatch(request(array_replace($payload, ['issuedAt' => $issuedAt - 60_001])))->data['status'] === 400, 'stale request is rejected');
check(dispatch(request(array_replace($payload, ['issuedAt' => $issuedAt + 61_000])))->data['status'] === 400, 'future request is bounded');
check(dispatch(request(array_replace($payload, ['snapshot' => []])))->data['status'] === 400, 'snapshot must be a JSON object');
check(dispatch(request(array_replace($payload, ['writer' => 'raw-token'])))->data['status'] === 400, 'owner token digest is required');
check($wpdb->queries === [], 'invalid requests avoid storage');

$wpdb->row = (object) [
    'snapshot_json' => json_encode($snapshot, JSON_UNESCAPED_UNICODE),
    'request_at' => $issuedAt,
    'updated_at' => $issuedAt,
    'expires_at' => $issuedAt + 120_000,
];
$created = dispatch(request($payload));
check($created->status === 201 && $created->data['snapshot']->stop === 'Şişli', 'create returns the current view');
check($created->data['snapshot']->remaining instanceof stdClass, 'snapshot object types are preserved');
check(array_keys($created->data) === ['snapshot', 'updatedAt', 'expiresAt'], 'view omits token digests and storage metadata');
[$insertSql, $insertParameters] = $wpdb->queries[0];
check(str_contains($insertSql, 'ON DUPLICATE KEY UPDATE share_key = share_key'), 'duplicate creates leave the record untouched');
check($insertParameters[0] === $reader && $insertParameters[1] === $writer, 'write stores token digests');
check($insertParameters[5] - $insertParameters[4] === 120_000, 'initial idle expiry is two minutes');
check($insertParameters[6] - $insertParameters[4] === 14_400_000, 'hard expiry is four hours');

$read = request(['operation' => 'read', 'issuedAt' => $issuedAt, 'key' => $reader]);
$readView = dispatch($read);
check($readView->status === 200 && $readView->data['expiresAt'] === $created->data['expiresAt'], 'read does not extend share lifetime');
check($filters['rest_post_dispatch']($readView, null, $read)->headers['Cache-Control'] === 'private, no-store', 'read response is private and uncached');
check(str_contains(end($wpdb->queries)[0], 'expires_at > %d AND writer_key IS NOT NULL'), 'read omits expired/ended records');

$update = request(array_replace($payload, ['operation' => 'update', 'issuedAt' => $issuedAt + 1]));
$wpdb->affected = 0;
$limited = dispatch($update);
check($limited->status === 429 && $limited->headers['Retry-After'] === '3', 'retry delay is explicit for a throttled update');
[$updateSql, $updateParameters] = $wpdb->queries[count($wpdb->queries) - 2];
check(str_contains($updateSql, 'expires_at = LEAST(hard_expires_at, %d)'), 'refresh cannot exceed the hard expiry');
check(str_contains($updateSql, 'WHERE share_key = %s AND writer_key = %s AND expires_at > %d AND request_at < %d AND updated_at <= %d'), 'owner, expiry, order and write interval are checked by the same update');
check($updateParameters[6] - $updateParameters[8] === 3000, 'accepted update interval is three seconds');
check(dispatch(request(array_replace($payload, ['operation' => 'update'])))->status === 200, 'an exact signed update retry returns the current view');
$wpdb->row = null;
check(dispatch($update)->code === 'live_journey_missing', 'missing owner/expiry uses the agreed error code');

$wpdb->affected = 1;
$end = request(array_replace($payload, ['operation' => 'end']));
check(dispatch($end)->status === 204, 'owner ends the share');
check(str_contains(end($wpdb->queries)[0], 'writer_key = NULL, snapshot_json = NULL') && str_contains(end($wpdb->queries)[0], 'writer_key = %s AND expires_at > %d'), 'end erases snapshot and owner digest in an owner-and-expiry-checked statement');
check(dispatch($read)->data['status'] === 404, 'ended shares cannot be read');
check(dispatch($update)->data['status'] === 404, 'ended shares cannot be updated');

$actions['init']();
check($schedule[HIZLIULASIM_LIVE_JOURNEY_CLEANUP_HOOK][1] === 'hourly', 'cleanup is scheduled independently of API traffic');
$actions[HIZLIULASIM_LIVE_JOURNEY_CLEANUP_HOOK]();
[$cleanupSql, $cleanupParameters] = end($wpdb->queries);
check($cleanupSql === 'DELETE FROM test_hizliulasim_live_journeys WHERE expires_at < %d', 'cleanup uses the indexed expiry');
check($cleanupParameters[0] <= hizliulasim_live_journey_now() - 120_000, 'cleanup respects the signed request replay window');
check(!$wpdb->suppressed, 'database error suppression is restored');

echo "{$assertions} live journey assertions passed.\n";
