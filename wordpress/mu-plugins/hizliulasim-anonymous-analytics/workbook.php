<?php

/** @param list<list<int|string>> $rows */
function hizliulasim_analytics_worksheet_xml(array $rows, array $widths, bool $filter = false): string {
    $xml = '<?xml version="1.0" encoding="UTF-8"?>'
        . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<sheetViews><sheetView workbookViewId="0">'
        . ($filter ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
            . '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '')
        . '</sheetView></sheetViews><cols>';
    foreach ($widths as $index => $width) {
        $column = $index + 1;
        $xml .= '<col min="' . $column . '" max="' . $column . '" width="' . $width . '" customWidth="1"/>';
    }
    $xml .= '</cols><sheetData>';

    foreach ($rows as $index => $cells) {
        $row = $index + 1;
        $xml .= '<row r="' . $row . '">';
        foreach ($cells as $column => $value) {
            $reference = chr(65 + $column) . $row;
            if (is_int($value)) {
                $xml .= '<c r="' . $reference . '" s="2"><v>' . $value . '</v></c>';
            } else {
                $style = $index === 0 ? 1 : ($filter && $column === 0 ? 3 : 0);
                $text = htmlspecialchars($value, ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE, 'UTF-8');
                $xml .= '<c r="' . $reference . '" t="inlineStr" s="' . $style . '"><is><t xml:space="preserve">'
                    . $text . '</t></is></c>';
            }
        }
        $xml .= '</row>';
    }

    $xml .= '</sheetData>';
    if ($filter) {
        $xml .= '<autoFilter ref="A1:' . chr(64 + count($widths)) . count($rows) . '"/>';
    }
    return $xml . '</worksheet>';
}

/** @param list<object{page_path: string, session_count: int|string}> $pages */
function hizliulasim_analytics_build_xlsx(string $path, string $period_label, string $period_value, int $total, array $pages, array $breakdowns): bool {
    if (!class_exists(ZipArchive::class) || max([count($pages), ...array_values(array_map('count', $breakdowns))]) >= 1048576) {
        return false;
    }

    $archive = new ZipArchive();
    if ($archive->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        return false;
    }

    $summary = [
        ['Ölçüm', 'Değer'],
        [$period_label, $period_value],
        ['Genel tekil oturum', $total],
    ];
    $page_rows = [['Sayfa yolu', 'Tekil oturum']];
    foreach ($pages as $page) {
        $page_rows[] = [$page->page_path, (int) $page->session_count];
    }
    $sheets = [
        'Özet' => hizliulasim_analytics_worksheet_xml($summary, [32, 22]),
        'Sayfalar' => hizliulasim_analytics_worksheet_xml($page_rows, [96, 22], true),
    ];
    foreach ([
        'daily_countries' => ['Günlük Ülkeler', 'Tarih', 'Ülke'],
        'daily_sources' => ['Günlük Kaynaklar', 'Tarih', null],
        'monthly_countries' => ['Aylık Ülkeler', 'Ay', 'Ülke'],
        'monthly_sources' => ['Aylık Kaynaklar', 'Ay', null],
        'daily_provinces' => ['Günlük İller', 'Tarih', 'İl'],
        'monthly_provinces' => ['Aylık İller', 'Ay', 'İl'],
    ] as $key => [$name, $time_label, $geo_label]) {
        if (!array_key_exists($key, $breakdowns)) {
            continue;
        }
        $rows = [$geo_label
            ? [$time_label, $geo_label . ' kodu', $geo_label, 'Tekil oturum']
            : [$time_label, 'Trafik kaynağı', 'Tekil oturum']];
        foreach ($breakdowns[$key] as $row) {
            $rows[] = $geo_label
                ? [$row['date'], $row['code'], $row['label'], $row['sessions']]
                : [$row['date'], $row['label'], $row['sessions']];
        }
        $sheets[$name] = hizliulasim_analytics_worksheet_xml($rows, $geo_label ? [16, 15, 45, 18] : [16, 45, 18], true);
    }

    foreach (['daily_platforms' => ['Günlük Platformlar', 'Tarih'], 'monthly_platforms' => ['Aylık Platformlar', 'Ay']] as $key => [$name, $time_label]) {
        if (!isset($breakdowns[$key])) {
            continue;
        }
        $rows = [[$time_label, 'Platform', 'Görüntüleme', 'Tekil oturum']];
        foreach ($breakdowns[$key] as $row) {
            $rows[] = [$row['date'], $row['label'], $row['hits'] ?? '—', $row['sessions']];
        }
        $sheets[$name] = hizliulasim_analytics_worksheet_xml($rows, [16, 28, 18, 18], true);
    }

    $sheet_types = $sheet_declarations = $sheet_links = '';
    $sheet_parts = [];
    $index = 0;
    foreach ($sheets as $name => $xml) {
        $index++;
        $sheet_path = "worksheets/sheet{$index}.xml";
        $part = 'xl/' . $sheet_path;
        $rel = 'rIdSheet' . $index;
        $escaped_name = htmlspecialchars($name, ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE, 'UTF-8');
        $sheet_types .= "<Override PartName=\"/{$part}\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>";
        $sheet_declarations .= "<sheet name=\"{$escaped_name}\" sheetId=\"{$index}\" r:id=\"{$rel}\"/>";
        $sheet_links .= "<Relationship Id=\"{$rel}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"{$sheet_path}\"/>";
        $sheet_parts[$part] = $xml;
    }

    $contents = <<<XML
    <?xml version="1.0" encoding="UTF-8"?>
    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      {$sheet_types}
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
    </Types>
    XML;

    $root_relationships = <<<'XML'
    <?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
    </Relationships>
    XML;

    $workbook = <<<XML
    <?xml version="1.0" encoding="UTF-8"?>
    <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <bookViews><workbookView activeTab="0"/></bookViews>
      <sheets>
        {$sheet_declarations}
      </sheets>
    </workbook>
    XML;

    $workbook_relationships = <<<XML
    <?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
      {$sheet_links}
    </Relationships>
    XML;

    $styles = <<<'XML'
    <?xml version="1.0" encoding="UTF-8"?>
    <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <fonts count="2">
        <font><sz val="10"/><name val="Calibri"/></font>
        <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
      </fonts>
      <fills count="3">
        <fill><patternFill patternType="none"/></fill>
        <fill><patternFill patternType="gray125"/></fill>
        <fill><patternFill patternType="solid"><fgColor rgb="FF2271B1"/><bgColor indexed="64"/></patternFill></fill>
      </fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="4">
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
        <xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">
          <alignment vertical="top" wrapText="1"/>
        </xf>
      </cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>
    XML;

    $entries = [
        '[Content_Types].xml' => $contents,
        '_rels/.rels' => $root_relationships,
        'xl/workbook.xml' => $workbook,
        'xl/_rels/workbook.xml.rels' => $workbook_relationships,
        'xl/styles.xml' => $styles,
    ] + $sheet_parts;

    foreach ($entries as $name => $xml) {
        if (!$archive->addFromString($name, $xml)) {
            $archive->close();
            return false;
        }
    }

    return $archive->close();
}
