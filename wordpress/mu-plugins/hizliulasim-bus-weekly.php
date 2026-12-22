<?php
/**
 * Plugin Name: Hızlı Ulaşım – Haftalık Otobüs Verisi
 * Description: Otobüs hatlarını, tarifeleri ve güzergâhları her pazar Türkiye saatiyle 00.00'da eşitleme sırasına alır.
 * Version: 1.3.1
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

const HU_BUS_WEEKLY_RUN = 'hu_bus_weekly_run';
const HU_BUS_WEEKLY_CITY = 'hu_bus_weekly_city';
const HU_BUS_WEEKLY_ADMIN = 'hizliulasim-bus-weekly';
const HU_BUS_WEEKLY_MANUAL = 'hu_bus_weekly_manual';

require_once __DIR__ . '/hizliulasim-bus-weekly/iett.php';
require_once __DIR__ . '/hizliulasim-bus-weekly/iett-storage.php';

/** Each new bus feed registers its name, start callback, and optional status reader on this filter. */
function hu_bus_weekly_sources(): array
{
    return apply_filters('hu_bus_weekly_sources', [
        'istanbul' => [
            'name' => 'İstanbul', 'start' => 'hu_bus_weekly_iett_start', 'status' => 'hu_bus_weekly_iett_status',
        ],
        'ankara' => [
            'name' => 'Ankara', 'start' => 'hizliulasim_ego_begin_sync', 'status' => 'hizliulasim_ego_job',
        ],
        'eskisehir' => [
            'name' => 'Eskişehir', 'start' => 'hu_eskisehir_start_sync', 'status' => 'hu_eskisehir_job',
        ],
        'izmir' => [
            'name' => 'İzmir', 'start' => 'hu_eshot_sync', 'status' => 'hu_bus_weekly_izmir_status',
        ],
    ]);
}

function hu_bus_weekly_izmir_status(): array
{
    return defined('HU_ESHOT_STATUS') ? (array) get_option(HU_ESHOT_STATUS, []) : [];
}

function hu_bus_weekly_next_sunday(int $timestamp): int
{
    return (new DateTimeImmutable('@' . $timestamp))
        ->setTimezone(new DateTimeZone('Europe/Istanbul'))
        ->modify('next sunday')->setTime(0, 0)->getTimestamp();
}

function hu_bus_weekly_schedule(): void
{
    if (!wp_next_scheduled(HU_BUS_WEEKLY_RUN)) {
        wp_schedule_event(hu_bus_weekly_next_sunday(time()), 'weekly', HU_BUS_WEEKLY_RUN, [], true);
    }
}

function hu_bus_weekly_city_key(string $city): string
{
    return 'hu_bus_weekly_latest_' . $city;
}

function hu_bus_weekly_enqueue(string $city, int $cycle, int $attempt, int $at): bool
{
    $args = [$city, $cycle, $attempt];
    return wp_next_scheduled(HU_BUS_WEEKLY_CITY, $args)
        || wp_schedule_single_event($at, HU_BUS_WEEKLY_CITY, $args, true) === true
        || wp_next_scheduled(HU_BUS_WEEKLY_CITY, $args);
}

function hu_bus_weekly_dispatch(?int $cycle = null): void
{
    $now = time();
    $cycle ??= hu_bus_weekly_next_sunday($now) - WEEK_IN_SECONDS;
    foreach (array_keys(hu_bus_weekly_sources()) as $city) {
        if (!is_string($city) || !preg_match('/\A[a-z0-9-]{1,48}\z/', $city)) {
            continue;
        }
        $key = hu_bus_weekly_city_key($city);
        $last = get_option($key, []);
        if (($last['cycle'] ?? 0) >= $cycle) {
            continue;
        }
        $queued = hu_bus_weekly_enqueue($city, $cycle, 1, $now);
        update_option($key, [
            'cycle' => $cycle, 'time' => $now, 'state' => $queued ? 'queued' : 'failed',
            'error' => $queued ? '' : 'İl için aktarım görevi zamanlanamadı.',
        ], false);
    }
}

function hu_bus_weekly_run_city(string $city, int $cycle, int $attempt): void
{
    $key = hu_bus_weekly_city_key($city);
    $last = get_option($key, []);
    if (($last['cycle'] ?? 0) > $cycle || (($last['cycle'] ?? 0) === $cycle && ($last['state'] ?? '') === 'started')) {
        return;
    }
    $source = hu_bus_weekly_sources()[$city] ?? null;
    $record = ['cycle' => $cycle, 'time' => time(), 'attempt' => $attempt];
    try {
        if (!is_callable($source['start'] ?? null)) {
            throw new RuntimeException('İlin otobüs aktarım modülü yüklenmemiş.');
        }
        ($source['start'])();
        $status = is_callable($source['status'] ?? null) ? ($source['status'])() : [];
        if (($status['state'] ?? $status['status'] ?? '') === 'failed') {
            throw new RuntimeException(($status['error'] ?? '') ?: 'İlin veri kaynağı güncellenemedi.');
        }
        update_option($key, $record + ['state' => 'started'], false);
    } catch (Throwable $error) {
        $retry = $attempt < 3 && hu_bus_weekly_enqueue($city, $cycle, $attempt + 1, time() + 30 * MINUTE_IN_SECONDS);
        update_option($key, $record + ['state' => $retry ? 'retry' : 'failed', 'error' => $error->getMessage()], false);
    }
}

function hu_bus_weekly_admin_menu(): void
{
    add_submenu_page('tools.php', 'Haftalık Otobüs Verisi', 'Haftalık Otobüs Verisi',
        'manage_options', HU_BUS_WEEKLY_ADMIN, 'hu_bus_weekly_admin_page');
}

function hu_bus_weekly_run_now(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('Bu aktarımı başlatma yetkiniz yok.', '', ['response' => 403]);
    }
    check_admin_referer(HU_BUS_WEEKLY_MANUAL);

    // Replaying the same form in the same minute must not enqueue a second copy.
    $cycle = intdiv(time(), MINUTE_IN_SECONDS) * MINUTE_IN_SECONDS;
    $only = $_POST['city'] ?? '';
    if ($only === 'istanbul') {
        $key = hu_bus_weekly_city_key('istanbul');
        $last = get_option($key, []);
        if (($last['cycle'] ?? 0) < $cycle) {
            $queued = hu_bus_weekly_enqueue('istanbul', $cycle, 1, time());
            update_option($key, [
                'cycle' => $cycle, 'time' => time(), 'state' => $queued ? 'queued' : 'failed',
                'error' => $queued ? '' : 'İstanbul görevi zamanlanamadı.',
            ], false);
        }
    } elseif ($only === '') {
        hu_bus_weekly_dispatch($cycle);
    } else {
        wp_die('Geçersiz il.', '', ['response' => 400]);
    }
    spawn_cron();
    wp_safe_redirect(add_query_arg('page', HU_BUS_WEEKLY_ADMIN, admin_url('tools.php')));
    exit;
}

function hu_bus_weekly_admin_page(): void
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $format = static fn (int $time): string => $time
        ? wp_date('d.m.Y H:i:s', $time, new DateTimeZone('Europe/Istanbul')) : '—';
    $labels = [
        'queued' => 'Sırada', 'started' => 'Aktarıcı çağrıldı', 'retry' => 'Yeniden denenecek',
        'failed' => 'Başarısız', 'running' => 'Sürüyor', 'complete' => 'Tamamlandı', 'cancelled' => 'İptal edildi',
    ];
    ?>
    <div class="wrap">
        <h1>Haftalık Otobüs Verisi</h1>
        <p>Her pazar 00.00 · Türkiye saati. Etkin belediye kaynaklarından hat listeleri, planlanan saatler ve güzergâhlar eşitlenir.</p>
        <p>Sonraki haftalık görev <strong><?php echo esc_html($format((int) wp_next_scheduled(HU_BUS_WEEKLY_RUN))); ?></strong></p>
        <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
            <input type="hidden" name="action" value="<?php echo esc_attr(HU_BUS_WEEKLY_MANUAL); ?>">
            <?php wp_nonce_field(HU_BUS_WEEKLY_MANUAL); ?>
            <?php submit_button('Tüm illeri şimdi güncelle', 'primary', 'submit', false); ?>
            <button class="button" name="city" type="submit" value="istanbul">Yalnız İstanbul’u güncelle</button>
        </form>
        <table class="widefat striped">
            <thead><tr><th>İl</th><th>Son toplu görev</th><th>Görev durumu</th><th>Aktarıcının son durumu</th></tr></thead>
            <tbody>
                <?php foreach (hu_bus_weekly_sources() as $city => $source):
                    $entry = get_option(hu_bus_weekly_city_key($city), []);
                    $available = is_callable($source['start'] ?? null);
                    $status = is_callable($source['status'] ?? null) ? ($source['status'])() : [];
                    $state = $status['state'] ?? $status['status'] ?? '';
                    ?>
                    <tr>
                        <th scope="row"><?php echo esc_html($source['name'] ?? $city); ?></th>
                        <td><?php echo esc_html($format((int) ($entry['time'] ?? 0))); ?></td>
                        <td><?php echo esc_html($labels[$entry['state'] ?? ''] ?? '—'); ?>
                            <?php if (!empty($entry['error'])): ?><br><?php echo esc_html($entry['error']); ?><?php endif; ?>
                        </td>
                        <td><?php echo esc_html($available ? ($labels[$state] ?? '—') : 'Modül yüklenmemiş'); ?>
                            <?php if (!empty($status['verifiedNetwork']['checkedAt'])): ?>
                                <br><?php echo esc_html(sprintf('%s · %d GTFS dosyası aynı. Durak kataloğu ayrıca işlenir.',
                                    $format((int) $status['verifiedNetwork']['checkedAt']), $status['verifiedNetwork']['files'])); ?>
                            <?php endif; ?>
                            <?php if (!empty($status['error'])): ?><br><?php echo esc_html($status['error']); ?><?php endif; ?>
                        </td>
                    </tr>
                <?php endforeach; ?>
            </tbody>
        </table>
        <?php hu_bus_weekly_storage_panel(); ?>
    </div>
    <?php
}

function hu_bus_weekly_deactivate(): void
{
    wp_clear_scheduled_hook(HU_BUS_WEEKLY_RUN);
    wp_unschedule_hook(HU_BUS_WEEKLY_CITY);
    wp_clear_scheduled_hook(HU_BUS_WEEKLY_IETT_BATCH);
}

add_action('init', 'hu_bus_weekly_schedule');
add_action('admin_menu', 'hu_bus_weekly_admin_menu');
add_action('admin_post_' . HU_BUS_WEEKLY_MANUAL, 'hu_bus_weekly_run_now');
add_action(HU_BUS_WEEKLY_RUN, 'hu_bus_weekly_dispatch');
add_action(HU_BUS_WEEKLY_CITY, 'hu_bus_weekly_run_city', 10, 3);
register_deactivation_hook(__FILE__, 'hu_bus_weekly_deactivate');
