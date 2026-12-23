<?php
// php build.php tr.json path/to/hizliulasim-parking
define('ABSPATH', __DIR__);
require $argv[2].'/import.php';
$raw = json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);
$snapshot = \HizliUlasim\Parking\build($raw);
if (!$snapshot) throw new RuntimeException("Incomplete parking dataset");
$rows = $snapshot['parks'];
$json = json_encode($snapshot,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
file_put_contents($argv[2].'/parks.json.gz',gzencode($json,9));
printf("%d points, %d cities, %d districts, %d names, %d bytes, peak %d\n",
    count($rows),count(array_unique(array_column($rows,3))),
    count(array_unique(array_map(fn($r)=>$r[3].'/'.$r[4],$rows))),
    count(array_unique(array_filter(array_column($rows,5)))),strlen($json),memory_get_peak_usage());
