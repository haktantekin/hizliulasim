<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');

$hooks = $options = $requests = $pages = [];
$fixtureDirectory = ($argv[1] ?? '') === '--source-html' ? ($argv[2] ?? '') : null;
$event = null;
$canManage = false;
$validNonce = false;
$checks = 0;

class WP_Error
{
    public function __construct(public string $code, public string $message) {}
    public function get_error_message(): string { return $this->message; }
}

class WP_REST_Server { public const READABLE = 'GET'; }

class WP_REST_Response
{
    public array $headers = [];
    public function __construct(public array $data) {}
    public function header(string $name, string $value): void { $this->headers[$name] = $value; }
}

class TestStop extends RuntimeException {}

class TestWpdb
{
    public string $options = 'wp_options';
    public ?string $lock = null;
    public function prepare(string $sql, mixed ...$args): array { return [$sql, $args]; }
    public function query(array $prepared): int
    {
        [$sql, $args] = $prepared;
        if (str_starts_with($sql, 'INSERT IGNORE')) {
            if ($this->lock !== null) return 0;
            $this->lock = $args[1];
            return 1;
        }
        if ($this->lock !== null && ((str_contains($sql, 'CAST(') && (int) $this->lock < $args[1]) || $this->lock === $args[1])) {
            $this->lock = null;
            return 1;
        }
        return 0;
    }
}

$wpdb = new TestWpdb();

function add_action(string $name, callable $callback): void { $GLOBALS['hooks'][$name] = $callback; }
function add_menu_page(mixed ...$args): void { $GLOBALS['menu'] = $args; }
function register_rest_route(string $namespace, string $path, array $args): void { $GLOBALS['route'] = [$namespace, $path, $args]; }
function rest_ensure_response(array $data): WP_REST_Response { return new WP_REST_Response($data); }
function get_option(string $key): mixed { return $GLOBALS['options'][$key] ?? false; }
function update_option(string $key, mixed $value, bool $autoload): bool { $GLOBALS['options'][$key] = $value; return true; }
function delete_option(string $key): void { unset($GLOBALS['options'][$key]); }
function wp_generate_uuid4(): string { return '00000000-0000-4000-8000-111111111111'; }
function wp_parse_url(string $url): array|false { return parse_url($url); }
function remove_accents(string $name): string { return iconv('UTF-8', 'ASCII//TRANSLIT', $name) ?: $name; }
function is_wp_error(mixed $value): bool { return $value instanceof WP_Error; }
function wp_remote_retrieve_response_code(array $response): int { return $response['status']; }
function wp_remote_retrieve_body(array $response): string { return $response['body']; }
function wp_next_scheduled(string $name): int|false { return $GLOBALS['event'][0] ?? false; }
function wp_schedule_event(int $timestamp, string $interval, string $name): void
{
    check($GLOBALS['event'] === null, 'schedule is registered once');
    $GLOBALS['event'] = [$timestamp, $interval, $name];
}
function current_user_can(string $capability): bool { return $capability === 'manage_options' && $GLOBALS['canManage']; }
function wp_die(string $message, string $title, array $options): never { throw new TestStop($message, $options['response']); }
function check_admin_referer(string $action): void
{
    if (!$GLOBALS['validNonce'] || $action !== HU_CITY_RESTAURANTS_SYNC) throw new TestStop('invalid nonce', 403);
}
function esc_html(string $text): string { return htmlspecialchars($text, ENT_QUOTES, 'UTF-8'); }
function esc_attr(string $text): string { return esc_html($text); }
function esc_url(string $text): string { return esc_html($text); }
function admin_url(string $path): string { return 'https://cms.example.test/wp-admin/' . $path; }
function wp_date(string $format, int $timestamp, DateTimeZone $timezone): string
{
    return (new DateTimeImmutable('@' . $timestamp))->setTimezone($timezone)->format($format);
}
function wp_nonce_field(string $action): void { echo esc_html($action); }
function submit_button(string $text): void { echo esc_html($text); }

function wp_safe_remote_get(string $url, array $options): array|WP_Error
{
    $GLOBALS['requests'][] = [$url, $options];
    $fixture = $GLOBALS['fixtureDirectory'];
    if ($fixture !== null) {
        $parts = parse_url($url);
        $path = $parts['path'] ?? '';
        $page = str_starts_with($parts['query'] ?? '', 'page=') ? (int) substr($parts['query'], 5) : 1;
        $filename = $path === '/kentlokantalari' ? 'index-' . $page : basename($path);
        $file = $fixture . DIRECTORY_SEPARATOR . $filename . '.html';
        return is_file($file) ? ['status' => 200, 'body' => file_get_contents($file)] : new WP_Error('missing', $file);
    }
    return $GLOBALS['pages'][$url] ?? new WP_Error('missing', 'fixture absent');
}

function check(bool $condition, string $name): void
{
    $GLOBALS['checks']++;
    if (!$condition) throw new RuntimeException($name);
}

require_once __DIR__ . '/../mu-plugins/hizliulasim-city-restaurants.php';

if ($fixtureDirectory !== null) {
    if (!is_dir($fixtureDirectory)) throw new RuntimeException('Provide the directory with the official HTML fixtures');
    $data = hu_city_restaurants_fetch_source();
    if (is_wp_error($data)) throw new RuntimeException($data->get_error_message());
    echo json_encode([
        'province' => 'istanbul',
        'sourceUrl' => HU_CITY_RESTAURANTS_DIRECTORY,
        'updatedAt' => gmdate(DATE_ATOM),
        'restaurants' => $data,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR), PHP_EOL;
    exit;
}

function index_page(array $slugs, string $pager = ''): array
{
    $cards = '';
    foreach ($slugs as $slug) {
        $cards .= '<div class="tesis-list-item"><div class="tesis-item-content"><h3><a href="/tesis/' . $slug . '">Lokanta</a></h3></div></div>';
    }
    return ['status' => 200, 'body' => '<!doctype html><html><body>' . $cards . $pager . '</body></html>'];
}

function detail_page(string $name, string $address, string $map = 'https://harita.istanbul/2d/embed/0001?duk=41.02,28.98'): array
{
    return ['status' => 200, 'body' => '<!doctype html><html><body><h1>' . $name . '</h1>'
        . '<div class="etkinlik-bilgi-item"><strong>Adres</strong><p class="text-muted small">' . $address . '</p></div>'
        . '<div class="etkinlik-bilgi-item"><strong>Telefon</strong><p>444 1 034</p></div>'
        . '<div class="etkinlik-harita"><iframe src="' . $map . '"></iframe></div></body></html>'];
}

$hooks['init']();
$hooks['init']();
check($event[1] === 'twicedaily' && $event[2] === HU_CITY_RESTAURANTS_SYNC, 'one twice-daily cron event is scheduled');
$hooks['admin_menu']();
check(array_slice($menu, 0, 4) === ['Kent Lokantaları', 'Kent Lokantaları', 'manage_options', 'hu-city-restaurants'], 'left menu is restricted');
$hooks['rest_api_init']();
check($route[0] === 'hizliulasim/v1' && $route[1] === '/city-restaurants' && $route[2]['methods'] === 'GET', 'registers read-only public REST collection');
$read = $route[2]['callback'];
check($read()->data === ['province' => 'istanbul', 'sourceUrl' => HU_CITY_RESTAURANTS_DIRECTORY, 'updatedAt' => null, 'restaurants' => []], 'uninitialized REST collection is empty');
check($requests === [], 'public reads never request upstream');

$adminSync = $hooks['admin_post_' . HU_CITY_RESTAURANTS_SYNC];
try { $adminSync(); } catch (TestStop $denied) { check($denied->getCode() === 403, 'manual sync requires manage_options'); }
$canManage = true;
$_SERVER['REQUEST_METHOD'] = 'GET';
try { $adminSync(); } catch (TestStop $wrongMethod) { check($wrongMethod->getCode() === 405, 'manual sync is POST-only'); }
$_SERVER['REQUEST_METHOD'] = 'POST';
try { $adminSync(); } catch (TestStop $missingNonce) { check($missingNonce->getCode() === 403, 'manual sync requires its nonce'); }
check(isset($denied, $wrongMethod, $missingNonce) && $requests === [], 'invalid manual requests never fetch');

$pendik = 'pendik-kent-lokantasi';
$uskudar = 'uskudar-kent-lokantasi';
$pageUrl = HU_CITY_RESTAURANTS_DIRECTORY . '?page=2';
$pages[HU_CITY_RESTAURANTS_DIRECTORY] = index_page([$pendik], '<ul class="pagination"><li><a class="active" href="javascript:void(0)">1</a></li><li><a href="' . $pageUrl . '">2</a></li><li><a rel="next" href="' . $pageUrl . '">→</a></li></ul>');
$pages[$pageUrl] = index_page([$uskudar], '<ul class="pagination"><li><a href="' . HU_CITY_RESTAURANTS_DIRECTORY . '?page=1">1</a></li><li><a class="active" href="javascript:void(0)">2</a></li></ul>');
$pages[HU_CITY_RESTAURANTS_ORIGIN . '/tesis/' . $pendik] = detail_page('Pendik Kent Lokantası', 'Batı, Sabri Taşkın Cd. No:19/A, 34890 Pendik/İstanbul');
$pages[HU_CITY_RESTAURANTS_ORIGIN . '/tesis/' . $uskudar] = detail_page('Üsküdar Kent Lokantası', 'Mimar Sinan, Hakimiyeti Milliye Cd., 34672 Üsküdar/İstanbul', 'https://example.test/2d/embed/0001?duk=41.02,28.98');

check(hu_city_restaurants_sync() === 'updated', 'complete pagination and details replace snapshot');
$saved = $read();
check($saved->headers['Cache-Control'] === 'no-store' && (bool) strtotime($saved->data['updatedAt']), 'REST returns update time and refreshes on a new snapshot');
$records = array_column($saved->data['restaurants'], null, 'id');
check(count($records) === 2 && $records[$pendik]['district'] === 'Pendik', 'source address identifies district');
check($records[$pendik]['mapUrl'] !== null && $records[$uskudar]['mapUrl'] === null, 'only official map origin is accepted');
check($records[$pendik]['phone'] === '444 1 034' && $records[$pendik]['hours'] === null, 'available phone is copied and hours remain unknown');
check(count($requests) === 4 && !array_filter($requests, static fn ($request) => $request[1]['redirection'] !== 0), 'sync follows fixed HTTPS URLs without redirects');

$requests = [];
$wpdb->lock = time() . ':active';
check(hu_city_restaurants_sync() === 'busy' && $requests === [], 'an overlapping sync does not make HTTP calls');
$wpdb->lock = (time() - 121) . ':expired';
$pages[$pageUrl]['body'] = str_replace('class="active" href="javascript:void(0)">2', 'class="active" href="javascript:void(0)">1', $pages[$pageUrl]['body']);
check(hu_city_restaurants_sync() === 'failed' && $read()->data === $saved->data && $wpdb->lock === null, 'wrong page marker preserves the previous snapshot and releases the lock');
check(isset($options[HU_CITY_RESTAURANTS_FAILURE]), 'failure diagnosis is kept for the admin');

ob_start();
hu_city_restaurants_admin_page();
$html = ob_get_clean();
check(str_contains($html, 'Şimdi Güncelle') && str_contains($html, 'Son başarılı güncelleme') && str_contains($html, 'Son doğrulanmış liste korunuyor.'), 'admin shows sync control, last good update and error state');

$pages[HU_CITY_RESTAURANTS_DIRECTORY] = index_page([]);
check(hu_city_restaurants_sync() === 'failed' && $read()->data === $saved->data, 'unexpected empty listing does not erase good data');
$pages[HU_CITY_RESTAURANTS_DIRECTORY] = index_page([$pendik]);
$pages[HU_CITY_RESTAURANTS_ORIGIN . '/tesis/' . $pendik]['status'] = 502;
check(hu_city_restaurants_sync() === 'failed' && $read()->data === $saved->data, 'detail failure does not publish a partial list');
$pages[HU_CITY_RESTAURANTS_ORIGIN . '/tesis/' . $pendik]['status'] = 200;
check(hu_city_restaurants_sync() === 'updated' && count($read()->data['restaurants']) === 1 && !isset($options[HU_CITY_RESTAURANTS_FAILURE]), 'a complete smaller source replaces earlier records');

echo "PASS ({$checks} city restaurant checks)\n";
