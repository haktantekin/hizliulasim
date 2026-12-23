<?php
/**
 * Plugin Name: Hızlı Ulaşım – Bölgesel Açık Veri Önbelleği
 * Description: Sabit belediye veri dosyalarını günlük içe aktarma işlemi için sıkıştırarak önbelleğe alır.
 * Version: 1.0.6
 */
namespace HizliUlasim\Regional;

if (!defined('ABSPATH')) {
    exit;
}

// The request can only select a published resource, never supply a destination.
function resolve_resource(string $id): ?string {
    $resources = json_decode(file_get_contents(__DIR__.'/resources.json'), true);
    foreach ($resources as $url) {
        if (hash('sha256', $url) === $id) {
            return $url;
        }
    }
    return null;
}

function serve(\WP_REST_Request $request) {
    $id = $request->get_url_params()['id'];
    $url = resolve_resource($id);
    if (!$url) {
        return new \WP_Error('unknown_resource', 'Bilinmeyen kaynak', ['status'=>404]);
    }
    $dir = wp_upload_dir()['basedir'].'/hu-regional/';
    if (!wp_mkdir_p($dir)) {
        return new \WP_Error('cache_error', 'Önbellek kullanılamıyor', ['status'=>503]);
    }
    $file = $dir.$id.'.gz';
    if (!is_file($file) || time()-filemtime($file)>18*HOUR_IN_SECONDS) {
        $key = 'hu_region_sync_'.substr($id,0,24);
        if (get_transient($key)) {
            return new \WP_Error('retry', 'Daha sonra tekrar deneyin', ['status'=>503]);
        }
        set_transient($key, 1, 300);
        require_once ABSPATH.'wp-admin/includes/file.php';
        $tmp = wp_tempnam('regional.bin');
        if (!$tmp) {
            return new \WP_Error('tempfile', 'Geçici dosya oluşturulamadı', ['status'=>503]);
        }
        $limit = str_ends_with($url,'/stop_times.txt') ? 145000000 : 18000000;
        try {
            $options = [
                'stream'=>true, 'filename'=>$tmp, 'timeout'=>75, 'redirection'=>0,
                'headers'=>['Accept-Encoding'=>'identity'], 'limit_response_size'=>$limit,
            ];
            $start = time();
            for ($attempt = 0; $attempt < 3; $attempt++) {
                $response = wp_safe_remote_get($url, $options);
                if (!is_wp_error($response) || time() - $start > 10) {
                    break;
                }
                usleep(600000 * ($attempt+1));
            }
            if (is_wp_error($response) || wp_remote_retrieve_response_code($response)!==200) {
                $reason = is_wp_error($response) ? $response->get_error_code() : wp_remote_retrieve_response_code($response);
                if (is_wp_error($response) && preg_match('/cURL error (\d+)/', $response->get_error_message(), $match)) {
                    $reason = 'curl_'.$match[1];
                }
                return new \WP_Error('upstream', 'Kaynak kullanılamıyor', ['status'=>502,'reason'=>$reason]);
            }
            clearstatcache(true,$tmp);
            // Only the two public line selectors, street descriptions and map links.
            if (str_starts_with($url, 'https://eskisehir.bel.tr/')) {
                $markup = file_get_contents($tmp,false,null,0,2000000);
                if (!preg_match('//u', $markup)) {
                    $markup = function_exists('iconv') ? iconv('ISO-8859-9','UTF-8//IGNORE',$markup) : '';
                }
                $index = str_ends_with($url, '/minibus-guzergahlari');
                $pattern = $index
                    ? '~<select\b[^>]*name="otobus_hat_renk"[^>]*>.*?</select>~is'
                    : '~<div class="guzergah-body"[^>]*>.*?</div>|<img\b[^>]*class="hat-resmi"[^>]*>~is';
                preg_match_all($pattern, $markup, $parts);
                $body = wp_kses(implode("\n",$parts[0]), [
                    'select'=>[], 'option'=>['value'=>true], 'div'=>['class'=>true],
                    'img'=>['class'=>true,'src'=>true], 'br'=>[],
                ], ['https']);
                if (!$body || !file_put_contents($tmp,$body)) {
                    return new \WP_Error('empty','Eskişehir minibüs verisi alınamadı',['status'=>502]);
                }
                clearstatcache(true,$tmp);
            }
            // Keep Aydin's public route table and timetable cells, never whole pages.
            if (str_starts_with($url, 'https://aydin.bel.tr/detail/')) {
                $markup = file_get_contents($tmp,false,null,0,2000000);
                preg_match_all('~<table\b[^>]*>.*?</table>~is', $markup, $tables);
                $cells = ['colspan'=>true, 'rowspan'=>true];
                $body = wp_kses(implode("\n", $tables[0]), [
                    'table'=>[], 'tr'=>[], 'thead'=>[], 'tbody'=>[], 'th'=>$cells,
                    'td'=>$cells, 'br'=>[], 'a'=>['href'=>true], 'p'=>[], 'strong'=>[],
                ], ['https','http']);
                if (!$body && str_contains($markup, 'ring atmak')) {
                    $body = '<p>Ring seferlerinde saat bilgisi için belediyenin ilgili hat sayfasını kontrol edin.</p>';
                }
                if (!$body || !file_put_contents($tmp,$body)) {
                    return new \WP_Error('empty', 'Aydın tablosu alınamadı', ['status'=>502]);
                }
                clearstatcache(true,$tmp);
            }
            // For the three fixed BURULAS pages retain only the public text
            // links and rail options required by the directory parser.
            if (str_starts_with($url, 'https://www.burulas.com.tr/')) {
                if (filesize($tmp) >= 2000000) {
                    return new \WP_Error('too_large', 'Beklenmeyen boyut', ['status'=>502]);
                }
                $page = file_get_contents($tmp);
                $pattern = '~<a\b[^>]*href="(https://www\.burulas\.com\.tr/(?:duyuru-detay/|hizmetler/bursaray/burtram/hareket-saatleri/)[^"]+)"[^>]*>(.*?)</a>|<option value="(\d+)">(\(\d+\)[^<]+)</option>~is';
                preg_match_all($pattern, $page, $matches, PREG_SET_ORDER);
                $rows = [];
                foreach ($matches as $match) {
                    if (!empty($match[3])) {
                        $rows[] = '<option value="'.$match[3].'">'.esc_html($match[4]).'</option>';
                    } else {
                        $rows[] = '<a href="'.esc_url($match[1]).'">'.esc_html(wp_strip_all_tags($match[2])).'</a>';
                    }
                }
                if (!$rows || !file_put_contents($tmp, implode("\n", array_unique($rows)))) {
                    return new \WP_Error('empty', 'BURULAŞ verisi alınamadı', ['status'=>502]);
                }
                clearstatcache(true,$tmp);
            }
            $prefix = file_get_contents($tmp,false,null,0,260);
            if (filesize($tmp)>=$limit || filesize($tmp)<80 || preg_match('~<(?:!DOCTYPE\s+html|html)\b~i',$prefix)) {
                return new \WP_Error('bad_data','Beklenmeyen veri', ['status'=>502]);
            }
            $in = fopen($tmp,'rb');
            $out = gzopen($file.'.part','wb3');
            if (!$in || !$out) {
                return new \WP_Error('io_error','Dosya açılamadı', ['status'=>503]);
            }
            while (!feof($in)) {
                $block = fread($in,131072);
                if ($block === false || gzwrite($out,$block)!==strlen($block)) {
                    return new \WP_Error('io_error','Yazma hatası', ['status'=>503]);
                }
            }
            fclose($in);
            gzclose($out);
            if (!rename($file.'.part',$file)) {
                return new \WP_Error('cache_error','Önbellek kullanılamıyor', ['status'=>503]);
            }
            delete_transient($key);
        } finally {
            if ($tmp && is_file($tmp)) {
                unlink($tmp);
            }
        }
    }
    header('Content-Type: application/gzip');
    header('Content-Disposition: attachment; filename="transport.gz"');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: public, max-age=3600');
    header('Content-Length: '.filesize($file));
    readfile($file);
    exit;
}
// Only public schedule and stop fields from the municipal passenger form.
function mersin_form(array $form, array $fields): ?array {
    $response = wp_safe_remote_post('https://ulasim.mersin.bel.tr/ajax/bilgi.php', [
        'body'=>$form, 'timeout'=>9, 'redirection'=>0, 'limit_response_size'=>1500000,
    ]);
    if (is_wp_error($response) || wp_remote_retrieve_response_code($response)!==200) return null;
    $rows = json_decode(wp_remote_retrieve_body($response), true);
    if ($rows === 0 || $rows === '0') return [];
    if (!is_array($rows)) return null;
    $out = [];
    foreach ($rows as $row) {
        $entry = [];
        foreach ($fields as $field) {
            $value = $row[$field][0] ?? '';
            if (is_scalar($value)) $entry[$field] = [sanitize_text_field((string)$value)];
        }
        $out[] = $entry;
    }
    return $out;
}

function mersin_public(\WP_REST_Request $request) {
    $error = new \WP_Error('unavailable','Belediye verisi alınamadı', ['status'=>503]);
    $lines = get_transient('hu_mersin_lines_v1');
    if (!$lines) {
        $lines = mersin_form(['aranan'=>'TUM','tipi'=>'hatbilgisi'], ['hat_no','hat_yon','hat_adi','bolge']);
        if (!$lines || count($lines)<195) return $error;
        set_transient('hu_mersin_lines_v1',$lines,6*HOUR_IN_SECONDS);
    }
    $id = $request->get_url_params()['id'];
    if ($id === 'lines') return rest_ensure_response($lines);
    $valid = false;
    foreach ($lines as $row) {
        if ($id === $row['hat_no'][0].'-'.$row['hat_yon'][0]) {
            $valid = true;
            break;
        }
    }
    if (!$valid) return new \WP_Error('unknown_line','Hat bulunamadı',['status'=>404]);
    $key = 'hu_mersin_v1_'.$id;
    $entry = get_transient($key);
    if (!$entry) {
        $times = mersin_form(['hat_no'=>$id,'tipi'=>'tarifeler'],
            ['tarife_gun','saat','durum','baslik','aciklama','tarife_turu','tarife_not']);
        $stops = mersin_form(['hatno'=>$id,'tipi'=>'hatdurak'],['enlem','boylam','durak_no','durak_adi']);
        if ($times===null || $stops===null) return $error;
        $entry = ['times'=>$times,'stops'=>$stops];
        set_transient($key,$entry,6*HOUR_IN_SECONDS);
    }
    return rest_ensure_response($entry);
}

add_action('rest_api_init', static function () {
    register_rest_route('hizliulasim/v1','/regional-mersin/(?P<id>lines|[A-Z0-9-]{1,14}-[GD])',[
        'methods'=>'GET','permission_callback'=>'__return_true','callback'=>__NAMESPACE__.'\\mersin_public'
    ]);
    register_rest_route('hizliulasim/v1','/regional-file/(?P<id>[a-f0-9]{64})',[
        'methods'=>'GET','permission_callback'=>'__return_true','callback'=>__NAMESPACE__.'\\serve'
    ]);
});
