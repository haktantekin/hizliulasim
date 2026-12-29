<?php
declare(strict_types=1);
define('ABSPATH', __DIR__);
const HIZLIULASIM_EGO_BATCH = 'ego_batch';
const HU_ESHOT_STATUS = 'eshot_status';
const HU_ESHOT_MANUAL = 'eshot_manual';
const HU_ESHOT_AUTO = 'eshot_daily';
$root = sys_get_temp_dir() . '/hu-sync-recovery-' . bin2hex(random_bytes(8));
mkdir($root);
register_shutdown_function(static function () use ($root) {
    if (file_exists($root . '/.sync.lock')) unlink($root . '/.sync.lock');
    rmdir($root);
});
function add_action(...$args) {}
function add_filter(...$args) {}
function register_deactivation_hook(...$args) {}
function get_option($key, $default) {return $GLOBALS['options'][$key] ?? $default;}
function update_option($key, $value, $autoload) {$GLOBALS['options'][$key] = $value;}
function delete_option($key) {unset($GLOBALS['options'][$key]);}
function wp_next_scheduled($hook) {return $GLOBALS['events'][$hook] ?? false;}
function wp_schedule_single_event($at, $hook, $args, $error) {
    if (!empty($GLOBALS['reject'])) return false;
    if (wp_next_scheduled($hook)) throw new Exception('Duplicate event');
    $GLOBALS['events'][$hook] = $at;
    return true;
}
function hizliulasim_ego_job() {return $GLOBALS['ego'];}
function hizliulasim_ego_directory() {return $GLOBALS['root'];}
function hu_eshot_upload_directory() {
    if (!empty($GLOBALS['missingUploads'])) throw new RuntimeException('Uploads unavailable');
    return $GLOBALS['root'];
}
function check($condition, $label) {if (!$condition) throw new Exception($label);}
require dirname(__DIR__) . '/mu-plugins/hizliulasim-sync-recovery.php';
use function HU\SyncRecovery\{check_imports,recover};
$ego = ['version'=>'ego-v1','cursor'=>576,'status'=>'running'];
$options[HU_ESHOT_STATUS] = ['state'=>'running','time'=>time()];
$events = [];
$locked = fopen($root . '/.sync.lock', 'c');
flock($locked,LOCK_EX);
check_imports();
check(!$events,'Never interrupt a busy importer');
fclose($locked);
check_imports();
check_imports();
check(array_keys($events)===[HIZLIULASIM_EGO_BATCH] && $ego['cursor']===576,'Resume with no reset and do not retry fresh ESHOT');
$events = [];
check_imports();
check(!$events,'Cooldown when stalled at same cursor');
$ego['cursor']++;
check_imports();
check(isset($events[HIZLIULASIM_EGO_BATCH]),'Normal progress clears old retry limit');
$events=[];
$ego['status']='cancelled';
$options[HU_ESHOT_STATUS]['time']=time()-3600;
$events[HU_ESHOT_AUTO]=time()+60;
check_imports();
check(count($events)===1,'Do not race scheduled importer or resume cancelled EGO');
$events=[];
$missingUploads=true;
check_imports();
check(!$events,'Do not interrupt WP-Cron or queue a job if uploads are unavailable');
$missingUploads=false;
$reject=true;
check_imports();
check(!$events && !isset($options['hu_bus_recovery_izmir']),'Queue failure does not spend a retry');
$reject=false;
check_imports();
check(array_keys($events)===[HU_ESHOT_MANUAL],'Stale ESHOT queued');
foreach ([700,2600,7000] as $delay) {
    $events=[];
    recover('izmir',$root,HU_ESHOT_MANUAL,'eshot',time()+$delay);
    check((bool)$events===($delay!==7000),'Bounded retries');
}
$options[HU_ESHOT_STATUS]['state']='complete';
check_imports();
check(!isset($options['hu_bus_recovery_izmir']),'Completed import clears retry state');
echo "Recovery checks passed\n";
