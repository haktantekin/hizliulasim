<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');
const MINUTE_IN_SECONDS = 60;
const WEEK_IN_SECONDS = 604800;

$weeklyTestEvents = [];
$weeklyTestActions = [];
$weeklyTestOptions = [];
$weeklyTestStarts = [];
$weeklyTestSources = null;

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function add_action(string $hook, callable $callback, int $priority = 10, int $acceptedArgs = 1): void
{
    $GLOBALS['weeklyTestActions'][$hook] = $callback;
}

function register_deactivation_hook(string $file, callable $callback): void {}

function apply_filters(string $hook, mixed $value): mixed
{
    $filter = $GLOBALS['weeklyTestSources'];
    return $hook === 'hu_bus_weekly_sources' && $filter !== null ? $filter($value) : $value;
}

function get_option(string $key, mixed $default = false): mixed
{
    return $GLOBALS['weeklyTestOptions'][$key] ?? $default;
}

function update_option(string $key, mixed $value, bool $autoload = false): bool
{
    $GLOBALS['weeklyTestOptions'][$key] = $value;
    return true;
}

function event_key(string $hook, array $args): string
{
    return serialize([$hook, $args]);
}

function wp_next_scheduled(string $hook, array $args = []): int|false
{
    return $GLOBALS['weeklyTestEvents'][event_key($hook, $args)]['at'] ?? false;
}

function wp_schedule_event(int $timestamp, string $period, string $hook, array $args = [], bool $wpError = false): bool
{
    $key = event_key($hook, $args);
    check(!isset($GLOBALS['weeklyTestEvents'][$key]), 'A cron event must not be scheduled twice.');
    $GLOBALS['weeklyTestEvents'][$key] = ['at' => $timestamp, 'period' => $period, 'hook' => $hook, 'args' => $args];
    return true;
}

function wp_schedule_single_event(int $timestamp, string $hook, array $args = [], bool $wpError = false): bool
{
    return wp_schedule_event($timestamp, '', $hook, $args, $wpError);
}

function take_city_event(string $city, int $cycle, int $attempt): void
{
    $args = [$city, $cycle, $attempt];
    $key = event_key(HU_BUS_WEEKLY_CITY, $args);
    check(isset($GLOBALS['weeklyTestEvents'][$key]), 'The city attempt should have a scheduled cron event.');
    unset($GLOBALS['weeklyTestEvents'][$key]);
    ($GLOBALS['weeklyTestActions'][HU_BUS_WEEKLY_CITY])(...$args);
}

require __DIR__ . '/../mu-plugins/hizliulasim-bus-weekly.php';

$before = strtotime('2026-12-19 20:59:59 UTC');
$boundary = strtotime('2026-12-19 21:00:00 UTC');
$following = strtotime('2026-12-26 21:00:00 UTC');
check(hu_bus_weekly_next_sunday($before) === $boundary, 'Saturday at 21:00 UTC is Sunday at midnight in Istanbul.');
check(hu_bus_weekly_next_sunday($boundary) === $following, 'The next Sunday after the boundary is one week later.');
check(hu_bus_weekly_next_sunday($boundary + 60 * MINUTE_IN_SECONDS) === $following, 'A late Sunday tick stays on the same calendar cycle.');

($weeklyTestActions['init'])();
($weeklyTestActions['init'])();
$scheduled = $weeklyTestEvents[event_key(HU_BUS_WEEKLY_RUN, [])];
$turkeyTime = (new DateTimeImmutable('@' . $scheduled['at']))->setTimezone(new DateTimeZone('Europe/Istanbul'));
check($scheduled['period'] === 'weekly' && count($weeklyTestEvents) === 1, 'The shared weekly event is registered once.');
check($turkeyTime->format('N H:i:s') === '7 00:00:00', 'The shared event runs on Sunday at midnight in Turkey.');

$cities = ['istanbul', 'ankara', 'eskisehir', 'izmir', 'bursa'];
$weeklyTestSources = static function (array $sources): array {
    check(array_keys($sources) === ['istanbul', 'ankara', 'eskisehir', 'izmir'], 'All current bus feeds have adapters.');
    $sources['bursa'] = ['name' => 'Bursa'];
    foreach ($sources as $slug => &$source) {
        $source['start'] = static function () use ($slug): void {
            $starts = ($GLOBALS['weeklyTestStarts'][$slug] ?? 0) + 1;
            $GLOBALS['weeklyTestStarts'][$slug] = $starts;
            if ($slug === 'izmir' && $starts === 1) {
                throw new RuntimeException('Temporary source error.');
            }
        };
        $source['status'] = static fn (): array => ['status' => 'complete'];
    }
    return $sources;
};

($weeklyTestActions[HU_BUS_WEEKLY_RUN])();
$cycle = get_option(hu_bus_weekly_city_key('istanbul'))['cycle'];
($weeklyTestActions[HU_BUS_WEEKLY_RUN])();
check(count($weeklyTestEvents) === count($cities) + 1, 'A repeated weekly dispatch queues each registered city only once.');
foreach ($cities as $city) {
    check(get_option(hu_bus_weekly_city_key($city))['state'] === 'queued', 'Each registered city, including Bursa, is queued.');
    take_city_event($city, $cycle, 1);
}

$retryAt = wp_next_scheduled(HU_BUS_WEEKLY_CITY, ['izmir', $cycle, 2]);
check($retryAt !== false && $retryAt >= time() + 30 * MINUTE_IN_SECONDS - 2, 'A failing provider is retried after 30 minutes.');
check(get_option(hu_bus_weekly_city_key('izmir'))['state'] === 'retry', 'The reported error is isolated to the failed city.');
check(get_option(hu_bus_weekly_city_key('bursa'))['state'] === 'started', 'A following city runs despite the previous city failure.');
check(count($weeklyTestEvents) === 2, 'No successful city is enqueued for retry.');

take_city_event('izmir', $cycle, 2);
check(count($weeklyTestEvents) === 1 && get_option(hu_bus_weekly_city_key('izmir'))['state'] === 'started', 'A successful retry does not schedule further attempts.');
($weeklyTestActions[HU_BUS_WEEKLY_RUN])();
($weeklyTestActions[HU_BUS_WEEKLY_CITY])('izmir', $cycle, 2);
check(count($weeklyTestEvents) === 1, 'A later dispatch cannot requeue a completed weekly cycle.');
check($weeklyTestStarts === ['istanbul' => 1, 'ankara' => 1, 'eskisehir' => 1, 'izmir' => 2, 'bursa' => 1], 'A duplicate worker cannot restart a completed city.');

$manualCycle = $cycle + MINUTE_IN_SECONDS;
hu_bus_weekly_dispatch($manualCycle);
hu_bus_weekly_dispatch($manualCycle);
check(count($weeklyTestEvents) === count($cities) + 1, 'The manual cycle queues each city once.');
check(wp_next_scheduled(HU_BUS_WEEKLY_RUN) === $scheduled['at'], 'The manual cycle preserves the Sunday event.');
foreach ($cities as $city) {
    take_city_event($city, $manualCycle, 1);
}
check(count($weeklyTestEvents) === 1, 'Successful manual updates leave only the recurring event.');

echo "Weekly bus cron tests passed.\n";
