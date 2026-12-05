<?php
/**
 * Plugin Name: Hızlı Ulaşım Nöbetçi Eczaneler
 * Description: Hızlı Ulaşım temasının nöbetçi eczane modüllerini yükler.
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('after_setup_theme', static function () {
    if (get_template() !== 'cmshizliulasim') {
        return;
    }
    $directory = get_template_directory();
    $manual = $directory . '/nobetci-eczaneler.php';
    $sync = $directory . '/nobetci-eczane-aktarimi.php';
    if (is_readable($manual) && is_readable($sync)) {
        require_once $manual;
        require_once $sync;
    }
}, 0);