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
function hizliulasim_analytics_build_xlsx(string $path, string $period_label, string $period_value, int $total, array $pages, array $countries): bool {
    if (!class_exists(ZipArchive::class) || max(count($pages), count($countries)) >= 1048576) {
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
    $country_rows = [['Tarih', 'Ülke kodu', 'Ülke', 'Tekil oturum']];
    foreach ($countries as $country) {
        $country_rows[] = [$country['date'], $country['code'], $country['label'], $country['sessions']];
    }

    $contents = <<<'XML'
    <?xml version="1.0" encoding="UTF-8"?>
    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
    </Types>
    XML;

    $root_relationships = <<<'XML'
    <?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
    </Relationships>
    XML;

    $workbook = <<<'XML'
    <?xml version="1.0" encoding="UTF-8"?>
    <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <bookViews><workbookView activeTab="0"/></bookViews>
      <sheets>
        <sheet name="Özet" sheetId="1" r:id="rId1"/>
        <sheet name="Sayfalar" sheetId="2" r:id="rId2"/>
        <sheet name="Günlük Ülkeler" sheetId="3" r:id="rId4"/>
      </sheets>
    </workbook>
    XML;

    $workbook_relationships = <<<'XML'
    <?xml version="1.0" encoding="UTF-8"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
      <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
      <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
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
        'xl/worksheets/sheet1.xml' => hizliulasim_analytics_worksheet_xml($summary, [32, 22]),
        'xl/worksheets/sheet2.xml' => hizliulasim_analytics_worksheet_xml($page_rows, [96, 22], true),
        'xl/worksheets/sheet3.xml' => hizliulasim_analytics_worksheet_xml($country_rows, [16, 15, 45, 18], true),
    ];

    foreach ($entries as $name => $xml) {
        if (!$archive->addFromString($name, $xml)) {
            $archive->close();
            return false;
        }
    }

    return $archive->close();
}
