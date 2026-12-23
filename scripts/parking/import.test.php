<?php
define('ABSPATH',__DIR__);
require __DIR__.'/../../wordpress/mu-plugins/hizliulasim-parking/import.php';
function check_row($tags) {
    return \HizliUlasim\Parking\parking_row(['type'=>'node','id'=>42,'lat'=>40.1,'lon'=>29,'tags'=>['amenity'=>'parking']+$tags]);
}
foreach ([['access'=>'private'],['motorcar'=>'no'],['access'=>'permit'],['name'=>'Personel Otoparkı'],['parking'=>'impound_lot']] as $tags) {
    if (check_row($tags) !== null) throw new Exception('Restricted parking included');
}
if (check_row(['fee'=>'no'])[9] !== 'Ücretsiz' || check_row(['fee'=>'no','fee:conditional'=>'yes @ (Mo)'])[9] !== ''
    || check_row(['access'=>'customers'])[12] !== 'Müşterilere özel' || check_row([])[9] !== '') throw new Exception('Incorrect parking metadata');
if (\HizliUlasim\Parking\build(['remark'=>'timeout']) !== null) throw new Exception('Incomplete dataset');
echo "Parking importer checks passed\n";
