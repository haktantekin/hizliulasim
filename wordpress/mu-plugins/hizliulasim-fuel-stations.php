<?php
/**
 * Plugin Name: Hızlı Ulaşım Benzin İstasyonları
 * Description: Türkiye genelindeki akaryakıt istasyonlarını WordPress'te saklar ve günlük yeniler.
 * Version: 1.0.0
 * Requires PHP: 7.4
 */
namespace HizliUlasim\Fuel;
defined('ABSPATH') || exit;

const DATA = __DIR__.'/hizliulasim-fuel-stations';
const KEY = 'hu_fuel_snapshot_v1';
const EVENT = 'hu_fuel_refresh_daily';

function current_data() {
    $encoded = get_option(KEY, '');
    if (!$encoded || !function_exists('gzdecode')) return null;
    $json = gzdecode(base64_decode($encoded, true));
    return $json ? json_decode($json, true) : null;
}

function init_data() {
    if (!function_exists('gzdecode')) return;
    if (!get_option('hu_fuel_initialized')) {
        $seed = file_get_contents(DATA.'/stations.json.gz');
        $data = $seed ? json_decode(gzdecode($seed), true) : null;
        if (count($data['stations'] ?? []) >= 10000) {
            add_option(KEY, base64_encode($seed), '', false);
            if (get_option(KEY)) update_option('hu_fuel_initialized', 1);
        }
    }
    if (!wp_next_scheduled(EVENT)) wp_schedule_event(time()+DAY_IN_SECONDS, 'daily', EVENT);
}
register_activation_hook(__FILE__, __NAMESPACE__.'\init_data');
register_deactivation_hook(__FILE__, static function () { wp_clear_scheduled_hook(EVENT); });
add_action('init', __NAMESPACE__.'\init_data');

function save_refresh() {
    require_once DATA.'/import.php';
    $response = wp_remote_post('https://overpass-api.de/api/interpreter', [
        'timeout'=>155,'redirection'=>0,'limit_response_size'=>12582912,
        'user-agent'=>'HizliUlasim/1.0 (https://hizliulasim.com/iletisim)',
        'body'=>['data'=>QUERY],
    ]);
    if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) return false;
    $previous = current_data();
    $minimum = max(10000, (int)(count($previous['stations'] ?? []) * 0.90));
    $last = strtotime($previous['updatedAt'] ?? '');
    unset($previous);
    $raw = json_decode(wp_remote_retrieve_body($response), true);
    unset($response);
    $data = build($raw, $minimum);
    if (!$data || strtotime($data['updatedAt']) < $last || strtotime($data['updatedAt']) > time()+3600) return false;
    $json = wp_json_encode($data, JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
    if (!$json || strlen($json)>3800000) return false;
    $bytes = gzencode($json, 6);
    if (!$bytes) return false;
    $encoded = base64_encode($bytes);
    return update_option(KEY, $encoded, false) || get_option(KEY) === $encoded;
}

function refresh() {
    if (get_transient('hu_fuel_lock')) return;
    set_transient('hu_fuel_lock', 1, 300);
    try {
        $ok = save_refresh();
    } catch (\Throwable $error) {
        $ok = false;
    } finally {
        delete_transient('hu_fuel_lock');
    }
    update_option('hu_fuel_status', [time(),$ok], false);
}
add_action(EVENT, __NAMESPACE__.'\refresh');

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1', '/fuel-stations', [
        'methods'=>'GET','permission_callback'=>'__return_true',
        'callback'=>static function () {
            $data = current_data();
            if (empty($data['stations'])) return new \WP_Error('fuel_unavailable','İstasyonlar yüklenemedi.', ['status'=>503]);
            return new \WP_REST_Response($data,200,['Cache-Control'=>'public, max-age=900']);
        },
    ]);
});

add_action('admin_menu', static function () {
    add_menu_page('Benzin İstasyonları','Benzin İstasyonları','manage_options','hu-fuel',__NAMESPACE__.'\admin','dashicons-location-alt',58);
});
add_action('admin_post_hu_fuel_sync', static function () {
    if (!current_user_can('manage_options')) wp_die('Yetkisiz işlem.');
    check_admin_referer('hu_fuel_sync');
    if (!wp_next_scheduled('hu_fuel_run_once') && !get_transient('hu_fuel_lock')) {
        wp_schedule_single_event(time(), 'hu_fuel_run_once');
    }
    wp_safe_redirect(admin_url('admin.php?page=hu-fuel'));
    exit;
});
add_action('hu_fuel_run_once', __NAMESPACE__.'\refresh');

function admin() {
    if (!current_user_can('manage_options')) return;
    $data = current_data();
    $all = $data['stations'] ?? [];
    $cities = array_count_values(array_column($all,3));
    $search = sanitize_text_field(wp_unslash($_GET['s'] ?? ''));
    $city = sanitize_text_field(wp_unslash($_GET['city'] ?? ''));
    $match = array_filter($all, static function ($r) use ($search,$city) {
        return (!$city || $city === $r[3]) && (!$search || preg_match('/'.preg_quote($search,'/').'/iu',implode(' ',array_slice($r,3,6))));
    });
    $page = max(1, min(absint($_GET['paged'] ?? 1), (int)ceil(count($match)/50)));
    $status = get_option('hu_fuel_status');
    echo '<div class="wrap"><h1>Benzin İstasyonları</h1><p>'.count($cities).' il · '.count($all).' istasyon · Kaynak tarihi ';
    echo esc_html($all ? wp_date('d.m.Y H:i', strtotime($data['updatedAt'])) : 'Veri yok').'</p>';
    echo '<p>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap katkıcıları</a> · ODbL 1.0 · <a href="https://github.com/topografya/veri">İlçe sınırları</a> · <a href="'.esc_url(rest_url('hizliulasim/v1/fuel-stations')).'">JSON</a></p>';
    echo '<p>Günlük otomatik aktarım. ';
    if (wp_next_scheduled('hu_fuel_run_once') || get_transient('hu_fuel_lock')) echo 'Güncelleme bekleniyor…';
    elseif ($status) echo esc_html(wp_date('d.m.Y H:i', $status[0])).($status[1] ? ' başarılı.' : ' başarısız. Son liste korunuyor.');
    echo '</p><form method="post" action="'.esc_url(admin_url('admin-post.php')).'"><input type="hidden" name="action" value="hu_fuel_sync">';
    wp_nonce_field('hu_fuel_sync');
    submit_button('Şimdi güncelle','secondary','submit',false);
    echo '</form><hr><form method="get"><input type="hidden" name="page" value="hu-fuel"><select name="city"><option value="">Tüm iller</option>';
    ksort($cities);
    foreach ($cities as $name=>$count) {
        echo '<option value="'.esc_attr($name).'" '.selected($name,$city,false).'>'.esc_html($name).' ('.$count.')</option>';
    }
    echo '</select> <input type="search" name="s" placeholder="İlçe, marka, adres" value="'.esc_attr($search).'">';
    submit_button('Ara','primary','submit',false);
    echo '</form><p>'.count($match).' sonuç</p><table class="widefat striped"><thead><tr>';
    foreach (['İstasyon','İl / İlçe','Adres','Telefon','Saat','Yakıt','Kaynak'] as $label) echo '<th>'.$label.'</th>';
    echo '</tr></thead><tbody>';
    foreach (array_slice($match, ($page-1)*50, 50) as $r) {
        $fuels = [];
        foreach ([1=>'Benzin',2=>'Motorin',4=>'LPG'] as $flag=>$label) if ($r[10] & $flag) $fuels[]=$label;
        echo '<tr>';
        foreach ([$r[6] ?: $r[5],$r[3].' / '.$r[4],$r[7],$r[8],$r[9],implode(', ',$fuels)] as $text) echo '<td>'.esc_html($text ?: '—').'</td>';
        $url = 'https://www.openstreetmap.org/'.['n'=>'node','w'=>'way','r'=>'relation'][$r[0][0]].'/'.substr($r[0],1);
        echo '<td><a href="'.esc_url($url).'">'.esc_html($r[1].', '.$r[2]).'</a></td></tr>';
    }
    echo '</tbody></table><p>'.wp_kses_post(paginate_links(['base'=>add_query_arg('paged','%#%'),'format'=>'','current'=>$page,'total'=>ceil(count($match)/50)])).'</p></div>';
}
