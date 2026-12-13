<?php
if (!defined('ABSPATH')) {
    exit;
}

add_action('admin_menu', static function () {
    $hook = add_submenu_page('hizliulasim-analytics', 'Canlı Hareketler', 'Canlı Hareketler',
        'manage_options', 'hizliulasim-activity', 'hu_activity_admin_page');
    if (!$hook) {
        return;
    }
    add_action('load-' . $hook, static function () {
        wp_enqueue_style('hu-activity', plugins_url('admin.css', __FILE__), [], '1.0.0');
        wp_enqueue_script('hu-activity', plugins_url('admin.js', __FILE__), [], '1.0.0', true);
    });
}, 25);

add_action('admin_notices', static function () {
    if (current_user_can('manage_options') && get_current_screen()->id === 'toplevel_page_hizliulasim-analytics') {
        printf('<div class="notice notice-info"><p><a href="%s">Canlı hareketleri aç</a> · İzin veren sekmelerin son 30 dakikadaki hareketlerini inceleyin.</p></div>',
            esc_url(admin_url('admin.php?page=hizliulasim-activity')));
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
