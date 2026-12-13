<?php
if (!defined('ABSPATH')) {
    exit;
}

add_action('admin_menu', static function () {
    $aggregate = add_submenu_page('hizliulasim-analytics', 'Toplu Etkileşimler', 'Toplu Etkileşimler',
        'manage_options', 'hizliulasim-aggregate', 'hu_aggregate_admin_page');
    if ($aggregate) {
        add_action('load-' . $aggregate, static function () {
            nocache_headers();
            wp_enqueue_style('hu-activity', plugins_url('admin.css', __FILE__), [], '1.1.0');
        });
    }
    $hook = add_submenu_page('hizliulasim-analytics', 'Canlı Hareketler', 'Canlı Hareketler',
        'manage_options', 'hizliulasim-activity', 'hu_activity_admin_page');
    if (!$hook) {
        return;
    }
    add_action('load-' . $hook, static function () {
        wp_enqueue_style('hu-activity', plugins_url('admin.css', __FILE__), [], '1.1.0');
        wp_enqueue_script('hu-activity', plugins_url('admin.js', __FILE__), [], '1.0.0', true);
    });
}, 25);

add_action('admin_notices', static function () {
    if (current_user_can('manage_options') && get_current_screen()->id === 'toplevel_page_hizliulasim-analytics') {
        printf('<div class="notice notice-info"><p><a href="%s">Canlı hareketler</a> · İzin veren sekmelerin son 30 dakikası &nbsp; | &nbsp; <a href="%s">Toplu etkileşimler</a> · Hareket izni kapalıyken oluşan günlük toplamlar</p></div>',
            esc_url(admin_url('admin.php?page=hizliulasim-activity')),
            esc_url(admin_url('admin.php?page=hizliulasim-aggregate')));
    }
});

add_action('wp_ajax_hu_activity_snapshot', static function () {
    if (!current_user_can('manage_options') || !check_ajax_referer('hu_activity_panel', 'nonce', false)) {
        wp_send_json_error(['error' => 'forbidden'], 403);
        return;
    }
    $report = hu_activity_snapshot();
    if (is_wp_error($report)) {
        wp_send_json_error(['error' => 'unavailable'], 503);
        return;
    }
    nocache_headers();
    wp_send_json_success($report);
});

function hu_activity_admin_page(): void {
    if (!current_user_can('manage_options')) {
        return;
    }
    ?>
    <div class="wrap hu-motion" id="hu-motion" data-nonce="<?php echo esc_attr(wp_create_nonce('hu_activity_panel')); ?>"
        data-url="<?php echo esc_url(admin_url('admin-ajax.php')); ?>">
        <header>
            <div>
                <a href="<?php echo esc_url(admin_url('admin.php?page=hizliulasim-analytics')); ?>">← Analytics</a>
                · <a href="<?php echo esc_url(admin_url('admin.php?page=hizliulasim-aggregate')); ?>">Toplu etkileşimler</a>
                <h1>Canlı hareketler</h1>
                <p>Son 30 dakika · Yalnızca hareket ölçümüne izin veren sekmeler</p>
            </div>
            <div class="hm-update">
                <span data-status role="status">Yükleniyor…</span>
                <button class="button" id="hm-pause" type="button">Duraklat</button>
            </div>
        </header>
        <section class="hm-cards" aria-label="Listelenen sekmeler">
            <div><span>Listelenen sekme</span><strong data-count="all">–</strong></div>
            <div><span>Etkin</span><strong data-count="active">–</strong></div>
            <div><span>Hareketsiz</span><strong data-count="idle">–</strong></div>
            <div><span>Arka planda veya eski</span><strong data-count="away">–</strong></div>
        </section>
        <section class="hm-panel">
            <div class="hm-controls">
                <h2>Oturumlar</h2>
                <label>Durum
                    <select id="hm-filter">
                        <option value="all">Tümü</option>
                        <option value="active">Etkin</option>
                        <option value="idle">Hareketsiz</option>
                        <option value="away">Arka planda veya eski</option>
                        <option value="quiet">Etkileşim görünmeyen</option>
                    </select>
                </label>
            </div>
            <div class="hm-list">
                <table>
                    <thead><tr>
                        <th scope="col">Sekme / Kaynak</th><th scope="col">Son sayfa</th>
                        <th scope="col">Etkin süre</th><th scope="col">Bekleme</th>
                        <th scope="col">Kaydırma</th><th scope="col">Son hareket</th>
                    </tr></thead>
                    <tbody id="hm-sessions"></tbody>
                </table>
            </div>
            <p class="hm-note">Geçmiş için sekme koduna tıklayın. Süreler son sayfanın görünür kaldığı zamanı gösterir. 30 saniye etkileşim olmazsa bekleme süresi başlar. Etkileşim görülmemesi tek başına bot kanıtı değildir.</p>
        </section>
        <section class="hm-panel">
            <h2>Bugünkü tercihler</h2>
            <div id="hm-choices"></div>
            <p class="hm-note">Türkiye saatiyle bugün kaydedilen tercih bildirimleri sayılır. Aynı kişi yeni bir seçim yaparsa birden fazla kez sayılabilir. Tercihler sekme geçmişine bağlanmaz.</p>
        </section>
        <details class="hm-explain">
            <summary>Bu veriler nasıl hesaplanıyor?</summary>
            <p>En son bildirim gönderen 80 sekme ve her sekmenin son 64 hareketi listelenir. Sayfa açıkken hareketler yaklaşık 10 saniyede bir, beklemede daha seyrek iletilir. Panel 5 saniyede bir güncellenir.</p>
            <p>Kaydırma, sayfanın kaydırılabilir bölümünde ulaşılan en yüksek orandır. Rehberde %75 derinlik ve 30 saniye etkin süre birlikte görülürse okuma eşiği işaretlenir. Bu, metnin okunduğunu kanıtlamaz.</p>
            <p>Son bildirimin üzerinden 90 saniye geçtiğinde sekme eski kabul edilir. Sekme kodu geçicidir. Özel yolculuklar, form içerikleri, konum ve bağlantı parametreleri bu raporda yer almaz.</p>
        </details>
    </div>
    <?php
}

function hu_aggregate_guide_map_section(): void {
    $report = hu_aggregate_guide_map_report();
    ?>
    <section class="hm-panel">
        <h2>Rehberlerden harita tıklamaları</h2>
        <p class="hm-note">Çerez tercihinden bağımsız günlük tıklama toplamları. Her tıklama yalnızca gün ve harita sağlayıcısına göre sayılır.</p>
        <?php if (is_wp_error($report)) : ?>
            <p>Harita tıklamaları alınamadı.</p>
        <?php elseif (!$report) : ?>
            <p class="hm-pending">Henüz harita tıklaması kaydedilmedi.</p>
        <?php else : ?>
            <div class="hm-totals">
                <table>
                    <thead><tr>
                        <th scope="col">Gün</th>
                        <th scope="col">Google Maps</th>
                        <th scope="col">Yandex Maps</th>
                    </tr></thead>
                    <tbody>
                    <?php foreach ($report as $row) : ?>
                        <tr>
                            <td data-label="Gün"><?php echo esc_html(implode('.', array_reverse(explode('-', $row['day'])))); ?></td>
                            <td data-label="Google Maps"><?php echo esc_html(number_format_i18n((int) $row['google'])); ?></td>
                            <td data-label="Yandex Maps"><?php echo esc_html(number_format_i18n((int) $row['yandex'])); ?></td>
                        </tr>
                    <?php endforeach; ?>
                    </tbody>
                </table>
            </div>
        <?php endif; ?>
    </section>
    <?php
}

function hu_aggregate_admin_page(): void {
    if (!current_user_can('manage_options')) {
        return;
    }
    $report = hu_aggregate_report();
    $groups = [
        'home' => 'Ana sayfa', 'directions' => 'Yol tarifi', 'stops' => 'Duraklar',
        'lines' => 'Hatlar', 'schedules' => 'Saat bilgileri', 'guides' => 'Ulaşım rehberi',
        'maps' => 'Harita', 'other' => 'Diğer sayfalar',
    ];
    $columns = ['Gün', 'Sayfa türü', 'Özet', 'Bağlantı tıklaması', 'Rota araması',
        'Ort. kaydırma', 'Ort. etkin süre', 'Ort. bekleme', 'Etkileşimsiz'];
    $percent = static fn(float $ratio): string => '%' . number_format_i18n($ratio, 1);
    $duration = static fn(float $seconds): string => number_format_i18n($seconds, 1) . ' sn';
    ?>
    <div class="wrap hu-motion">
        <header>
            <div>
                <a href="<?php echo esc_url(admin_url('admin.php?page=hizliulasim-analytics')); ?>">← Analytics</a>
                · <a href="<?php echo esc_url(admin_url('admin.php?page=hizliulasim-activity')); ?>">Canlı hareketler</a>
                <h1>Toplu etkileşimler</h1>
                <p>Son 30 gün · Türkiye saati</p>
            </div>
            <a class="button" href="<?php echo esc_url(admin_url('admin.php?page=hizliulasim-aggregate')); ?>">Yenile</a>
        </header>
        <?php if (is_wp_error($report)) : ?>
            <div class="notice notice-error"><p>Günlük toplamlar alınamadı. Lütfen tekrar deneyin.</p></div>
        <?php else : ?>
            <section class="hm-panel">
                <h2>Günlük toplamlar</h2>
                <p class="hm-note">Sekme bazlı hareket izni kapalı olan ziyaretler. Her satır aynı gün ve sayfa türünde en az 5 özet birikince görünür. Bir ziyaretçi birden fazla sayfaya katkıda bulunabilir.</p>
                <?php if (!$report) : ?>
                    <p class="hm-pending">Henüz gösterim eşiğine ulaşan bir sayfa türü yok.</p>
                <?php else : ?>
                    <div class="hm-totals">
                        <table>
                            <thead><tr>
                            <?php foreach ($columns as $column) : ?>
                                <th scope="col"><?php echo esc_html($column); ?></th>
                            <?php endforeach; ?>
                            </tr></thead>
                            <tbody>
                            <?php foreach ($report as $row) :
                                $count = $row['samples'];
                                $cells = [
                                    implode('.', array_reverse(explode('-', $row['day']))), $groups[$row['group']] ?? 'Diğer',
                                    number_format_i18n($count), number_format_i18n($row['clicks']), number_format_i18n($row['routes']),
                                    $percent($row['depth'] / $count), $duration($row['active'] / $count),
                                    $duration($row['idle'] / $count), $percent(100 * ($count - $row['engaged']) / $count),
                                ];
                                ?>
                                <tr>
                                <?php foreach ($cells as $index => $cell) : ?>
                                    <td data-label="<?php echo esc_attr($columns[$index]); ?>"><?php echo esc_html($cell); ?></td>
                                <?php endforeach; ?>
                                </tr>
                            <?php endforeach; ?>
                            </tbody>
                        </table>
                    </div>
                <?php endif; ?>
            </section>
        <?php endif; ?>
        <?php hu_aggregate_guide_map_section(); ?>
        <details class="hm-explain">
            <summary>Bu sayılar nasıl hesaplanıyor?</summary>
            <p>Bir özet, herkese açık bir sayfanın ilk görünür dönemini kapsar. Sayfa değiştiğinde veya ilk kez gizlendiğinde gönderilir. Günü, özetin alındığı saat belirler. Aynı sekmedeki özetler birbirine bağlanmaz. Teslim edilemeyen özetler tekrar gönderilmez.</p>
            <p>Bağlantı tıklamaları ve rota aramaları ayrı ayrı sayılır. Her biri sayfa başına en fazla 20 olabilir. Kaydırma, ulaşılan en derin %25’lik basamağın ortalamasıdır. Kaydırılmayan sayfalar da ortalamaya katılır.</p>
            <p>Süreler ilk 30 dakika ile sınırlıdır ve 5 saniyeye yuvarlanır. İlk 30 saniye ve her etkileşimden sonraki 30 saniye etkin süreye, kalan görünür süre beklemeye eklenir.</p>
            <p>Etkileşimsiz oranı, hiçbir etkileşim algılanmayan özetlerin payıdır. Bu oran ziyaretçinin sayfayı okumadığını veya bot olduğunu göstermez. Sayfa adresleri, arama içerikleri ve sekme kodları bu rapora gönderilmez.</p>
        </details>
    </div>
    <?php
}
