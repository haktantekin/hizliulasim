<?php
/**
 * Plugin Name: Hızlı Ulaşım – Eskişehir Otobüs Hatları
 * Description: Eskişehir Büyükşehir Belediyesi’nin hatlarını, tarifelerini ve güzergâhlarını web için eşitler.
 * Version: 1.1.0
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/hizliulasim-eskisehir/source.php';
require_once __DIR__ . '/hizliulasim-eskisehir/maps.php';
require_once __DIR__ . '/hizliulasim-eskisehir/sync.php';

add_action('init', 'hu_eskisehir_schedule');
add_action(HU_ESKISEHIR_AUTO, 'hu_eskisehir_start_sync');
add_action(HU_ESKISEHIR_BATCH, 'hu_eskisehir_run_batch');
add_action('admin_menu', 'hu_eskisehir_register_admin', 20);
add_action('admin_post_' . HU_ESKISEHIR_MANUAL, 'hu_eskisehir_handle_admin');
