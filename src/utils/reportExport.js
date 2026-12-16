// Report date-range helpers and zero-dependency CSV / Excel / PDF exporters

function formatLocalDateISO(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getDateRangeFromPreset(preset) {
  const now = new Date();
  const today = formatLocalDateISO(now);
  if (preset === 'today') {
    return { fromDate: today, toDate: today };
  }
  if (preset === 'last7') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { fromDate: formatLocalDateISO(start), toDate: today };
  }
  if (preset === 'last30') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { fromDate: formatLocalDateISO(start), toDate: today };
  }
  if (preset === 'thisMonth') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { fromDate: formatLocalDateISO(start), toDate: today };
  }
  if (preset === 'thisQuarter') {
    const qMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), qMonth, 1);
    return { fromDate: formatLocalDateISO(start), toDate: today };
  }
  return { fromDate: '', toDate: '' };
}

export function isDateInRange(dateStr, fromDate, toDate) {
  if (!fromDate && !toDate) return true;
  if (!dateStr) return false;
  if (fromDate && dateStr < fromDate) return false;
  if (toDate && dateStr > toDate) return false;
  return true;
}

export function isSpanInRange(startDate, endDate, fromDate, toDate) {
  if (!fromDate && !toDate) return true;
  const s = startDate || endDate;
  const e = endDate || startDate;
  if (!s && !e) return false;
  if (fromDate && e && e < fromDate) return false;
  if (toDate && s && s > toDate) return false;
  return true;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportReportCsv(filename, headers, rows) {
  const escapeCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(','))
  ].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportReportExcel(filename, reportTitle, filterSummary, headers, rows) {
  const safeSheet = String(reportTitle || 'Report')
    .replace(/[\\/*?:[\]]/g, '')
    .slice(0, 31) || 'Report';
  const generatedLabel = `Generated: ${new Date().toLocaleString()} | Filters: ${filterSummary || 'All Records'} | Total Rows: ${rows.length}`;

  const colXml = headers
    .map((_, idx) => {
      const maxLen = Math.max(
        String(headers[idx] || '').length,
        ...rows.map((r) => String(r[idx] ?? '').length)
      );
      const width = Math.min(240, Math.max(75, Math.round(maxLen * 6.5) + 18));
      return `<Column ss:AutoFitWidth="0" ss:Width="${width}"/>`;
    })
    .join('');

  const headerRowXml = `<Row ss:Height="24">${headers
    .map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('')}</Row>`;

  const dataRowsXml =
    rows.length === 0
      ? `<Row><Cell ss:MergeAcross="${Math.max(0, headers.length - 1)}" ss:StyleID="Cell"><Data ss:Type="String">No matching records found for the selected filters.</Data></Cell></Row>`
      : rows
          .map((row, rIdx) => {
            const styleId = rIdx % 2 === 1 ? 'CellAlt' : 'Cell';
            const cells = headers
              .map((_, cIdx) => {
                const raw = row[cIdx];
                const isNumeric = typeof raw === 'number' && Number.isFinite(raw);
                return `<Cell ss:StyleID="${styleId}"><Data ss:Type="${isNumeric ? 'Number' : 'String'}">${escapeXml(raw ?? '—')}</Data></Cell>`;
              })
              .join('');
            return `<Row>${cells}</Row>`;
          })
          .join('');

  const mergeAcross = Math.max(0, headers.length - 1);
  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Title">
      <Font ss:Bold="1" ss:Size="13" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="Meta">
      <Font ss:Size="9" ss:Color="#475569"/>
      <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Size="10" ss:Color="#1E293B"/>
      <Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center" ss:WrapText="1"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
        <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
        <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
        <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
      </Borders>
    </Style>
    <Style ss:ID="Cell">
      <Font ss:Size="10" ss:Color="#0F172A"/>
      <Alignment ss:Vertical="Top" ss:WrapText="1"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
        <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
        <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
      </Borders>
    </Style>
    <Style ss:ID="CellAlt">
      <Font ss:Size="10" ss:Color="#0F172A"/>
      <Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Top" ss:WrapText="1"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
        <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
        <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
      </Borders>
    </Style>
  </Styles>
  <Worksheet ss:Name="${escapeXml(safeSheet)}">
    <Table>
      ${colXml}
      <Row ss:Height="26">
        <Cell ss:MergeAcross="${mergeAcross}" ss:StyleID="Title"><Data ss:Type="String">${escapeXml(reportTitle)}</Data></Cell>
      </Row>
      <Row ss:Height="20">
        <Cell ss:MergeAcross="${mergeAcross}" ss:StyleID="Meta"><Data ss:Type="String">${escapeXml(generatedLabel)}</Data></Cell>
      </Row>
      ${headerRowXml}
      ${dataRowsXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  triggerBlobDownload(blob, filename.endsWith('.xls') ? filename : `${filename}.xls`);
}

function toPdfAscii(text) {
  return String(text ?? '')
    .replace(/•/g, '-')
    .replace(/→/g, '->')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfString(text) {
  return toPdfAscii(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapPdfText(text, maxWidthPt, fontSize = 7.5) {
  const clean = toPdfAscii(text).replace(/\s+/g, ' ').trim();
  if (!clean) return ['-'];
  const approxCharWidth = fontSize * 0.52;
  const maxChars = Math.max(4, Math.floor((maxWidthPt - 8) / approxCharWidth));
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  words.forEach((word) => {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      return;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  });
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ['-'];
}

export function exportReportPdf(filename, reportTitle, filterSummary, headers, rows) {
  const pageWidth = 842;
  const pageHeight = 595;
  const marginX = 28;
  const marginTop = 28;
  const marginBottom = 34;
  const usableWidth = pageWidth - marginX * 2;

  const colWeights = headers.map((h, idx) => {
    const sampleLens = rows.slice(0, 40).map((r) => String(r[idx] ?? '').length);
    const avgLen = sampleLens.length
      ? sampleLens.reduce((a, b) => a + b, 0) / sampleLens.length
      : String(h || '').length;
    return Math.min(36, Math.max(8, Math.max(String(h || '').length + 2, avgLen)));
  });
  const totalWeight = colWeights.reduce((a, b) => a + b, 0) || 1;
  const colWidths = colWeights.map((w) => (w / totalWeight) * usableWidth);

  const pages = [];
  let cmds = [];
  let cursorY = pageHeight - marginTop;

  const drawPageHeader = (isFirstPage) => {
    cmds.push('0.09 0.14 0.28 rg');
    cmds.push(`${marginX} ${cursorY - 26} ${usableWidth} 26 re f`);
    cmds.push('1 1 1 rg');
    cmds.push(`BT /F2 11 Tf ${marginX + 10} ${cursorY - 17} Td (${escapePdfString(reportTitle)}) Tj ET`);
    cmds.push(`BT /F1 8 Tf ${pageWidth - marginX - 155} ${cursorY - 16} Td (Techconz Nexora Task One) Tj ET`);
    cursorY -= 32;

    if (isFirstPage) {
      const metaLine = `Generated: ${new Date().toLocaleString()} | Filters: ${filterSummary || 'All Records'} | Rows: ${rows.length}`;
      const metaLines = wrapPdfText(metaLine, usableWidth - 12, 7.5);
      const boxH = metaLines.length * 10 + 8;
      cmds.push('0.95 0.96 0.98 rg');
      cmds.push(`${marginX} ${cursorY - boxH} ${usableWidth} ${boxH} re f`);
      cmds.push('0.28 0.33 0.42 rg');
      metaLines.forEach((line, idx) => {
        cmds.push(`BT /F1 7.5 Tf ${marginX + 8} ${cursorY - 12 - idx * 10} Td (${escapePdfString(line)}) Tj ET`);
      });
      cursorY -= boxH + 6;
    }
  };

  const drawTableHeader = () => {
    const headerWrapped = headers.map((h, idx) => wrapPdfText(String(h).toUpperCase(), colWidths[idx], 7));
    const maxLines = Math.max(1, ...headerWrapped.map((l) => l.length));
    const rowH = maxLines * 9 + 10;

    cmds.push('0.89 0.91 0.95 rg');
    cmds.push(`${marginX} ${cursorY - rowH} ${usableWidth} ${rowH} re f`);
    cmds.push('0.78 0.82 0.88 RG 0.6 w');
    cmds.push(`${marginX} ${cursorY - rowH} ${usableWidth} ${rowH} re S`);

    let x = marginX;
    headers.forEach((_, idx) => {
      if (idx > 0) {
        cmds.push(`${x.toFixed(2)} ${cursorY} m ${x.toFixed(2)} ${cursorY - rowH} l S`);
      }
      cmds.push('0.12 0.16 0.23 rg');
      headerWrapped[idx].forEach((line, lIdx) => {
        const textY = cursorY - 11 - lIdx * 9;
        cmds.push(`BT /F2 7 Tf ${(x + 4).toFixed(2)} ${textY.toFixed(2)} Td (${escapePdfString(line)}) Tj ET`);
      });
      x += colWidths[idx];
    });
    cursorY -= rowH;
  };

  drawPageHeader(true);
  drawTableHeader();

  const safeRows = rows.length > 0 ? rows : [[ 'No matching records found for the selected filters.', ...new Array(Math.max(0, headers.length - 1)).fill('') ]];

  safeRows.forEach((row, rIdx) => {
    const wrappedCells = headers.map((_, cIdx) => wrapPdfText(row[cIdx] ?? '-', colWidths[cIdx], 7.5));
    const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
    const rowH = maxLines * 9.5 + 8;

    if (cursorY - rowH < marginBottom) {
      pages.push(cmds);
      cmds = [];
      cursorY = pageHeight - marginTop;
      drawPageHeader(false);
      drawTableHeader();
    }

    if (rIdx % 2 === 1) {
      cmds.push('0.98 0.985 0.995 rg');
      cmds.push(`${marginX} ${cursorY - rowH} ${usableWidth} ${rowH} re f`);
    }
    cmds.push('0.85 0.88 0.92 RG 0.45 w');
    cmds.push(`${marginX} ${cursorY - rowH} ${usableWidth} ${rowH} re S`);

    let x = marginX;
    headers.forEach((_, cIdx) => {
      if (cIdx > 0) {
        cmds.push(`${x.toFixed(2)} ${cursorY} m ${x.toFixed(2)} ${cursorY - rowH} l S`);
      }
      cmds.push('0.08 0.11 0.18 rg');
      wrappedCells[cIdx].forEach((line, lIdx) => {
        const textY = cursorY - 10.5 - lIdx * 9.5;
        cmds.push(`BT /F1 7.5 Tf ${(x + 4).toFixed(2)} ${textY.toFixed(2)} Td (${escapePdfString(line)}) Tj ET`);
      });
      x += colWidths[cIdx];
    });

    cursorY -= rowH;
  });

  pages.push(cmds);

  const totalPages = pages.length;
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pagesPlaceholderId = addObj('');
  const pageIds = [];

  pages.forEach((pageCmds, pIdx) => {
    const footerCmds = [
      '0.45 0.50 0.58 rg',
      `BT /F1 7.5 Tf ${marginX} 16 Td (Techconz Nexora Tasks Management System) Tj ET`,
      `BT /F1 7.5 Tf ${pageWidth - marginX - 65} 16 Td (Page ${pIdx + 1} of ${totalPages}) Tj ET`
    ];
    const streamStr = [...pageCmds, ...footerCmds].join('\n');
    const contentId = addObj(`<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[pagesPlaceholderId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderId} 0 R >>`);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, idx) => {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  triggerBlobDownload(blob, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
