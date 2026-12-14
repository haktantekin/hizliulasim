<?php
/**
 * Plugin Name: Hızlı Ulaşım – Adana Otobüs Hatları
 * Description: Adana Büyükşehir Belediyesi’nin yayımladığı hatları, tarifeleri, durakları ve güzergâhları eşitler.
 * Version: 1.0.0
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/hizliulasim-adana/source.php';
require_once __DIR__ . '/hizliulasim-adana/snapshot.php';
require_once __DIR__ . '/hizliulasim-adana/sync.php';

add_action(HU_ADANA_BATCH, 'hu_adana_run_batch');
add_action('admin_menu', 'hu_adana_register_admin', 20);
add_action('admin_post_' . HU_ADANA_MANUAL, 'hu_adana_handle_admin');
add_filter('hu_bus_weekly_sources', 'hu_adana_register_weekly_source');
