// Zero-dependency Excel (.xlsx / SpreadsheetML .xls / .csv) Bulk Task Template & Parser

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder('utf-8');

const PRIORITY_VALUES = ['High', 'Medium', 'Low'];

// CRC32 table for valid ZIP / OOXML .xlsx packaging
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(colIdx) {
  let n = colIdx + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function colLetterToIndex(cellRef) {
  const match = /^([A-Za-z]+)/.exec(String(cellRef || ''));
  if (!match) return -1;
  const letters = match[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

async function compressDeflateRaw(data) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    writer.write(data);
    writer.close();
    const buf = await new Response(stream.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function decompressDeflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress .xlsx files. Please upload a CSV file.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  writer.write(data);
  writer.close();
  const buf = await new Response(stream.readable).arrayBuffer();
  return new Uint8Array(buf);
}

function writeUInt16LE(view, offset, value) {
  view.setUint16(offset, value & 0xffff, true);
}

function writeUInt32LE(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}

async function createZipBlob(entries) {
  const prepared = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = TEXT_ENCODER.encode(entry.name);
    const rawBytes = typeof entry.content === 'string' ? TEXT_ENCODER.encode(entry.content) : entry.content;
    const crc = crc32(rawBytes);
    const deflated = await compressDeflateRaw(rawBytes);
    const useDeflate = Boolean(deflated && deflated.length < rawBytes.length);
    const payload = useDeflate ? deflated : rawBytes;
    const method = useDeflate ? 8 : 0;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    writeUInt32LE(lv, 0, 0x04034b50);
    writeUInt16LE(lv, 4, 20);
    writeUInt16LE(lv, 6, 0x0800); // UTF-8 filename flag
    writeUInt16LE(lv, 8, method);
    writeUInt16LE(lv, 10, 0);
    writeUInt16LE(lv, 12, 0x5421);
    writeUInt32LE(lv, 14, crc);
    writeUInt32LE(lv, 18, payload.length);
    writeUInt32LE(lv, 22, rawBytes.length);
    writeUInt16LE(lv, 26, nameBytes.length);
    writeUInt16LE(lv, 28, 0);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    writeUInt32LE(cv, 0, 0x02014b50);
    writeUInt16LE(cv, 4, 20);
    writeUInt16LE(cv, 6, 20);
    writeUInt16LE(cv, 8, 0x0800);
    writeUInt16LE(cv, 10, method);
    writeUInt16LE(cv, 12, 0);
    writeUInt16LE(cv, 14, 0x5421);
    writeUInt32LE(cv, 16, crc);
    writeUInt32LE(cv, 20, payload.length);
    writeUInt32LE(cv, 24, rawBytes.length);
    writeUInt16LE(cv, 28, nameBytes.length);
    writeUInt16LE(cv, 30, 0);
    writeUInt16LE(cv, 32, 0);
    writeUInt16LE(cv, 34, 0);
    writeUInt16LE(cv, 36, 0);
    writeUInt32LE(cv, 38, 0);
    writeUInt32LE(cv, 42, offset);
    centralHeader.set(nameBytes, 46);

    prepared.push({ localHeader, payload, centralHeader });
    offset += localHeader.length + payload.length;
  }

  const centralSize = prepared.reduce((sum, p) => sum + p.centralHeader.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  writeUInt32LE(ev, 0, 0x06054b50);
  writeUInt16LE(ev, 4, 0);
  writeUInt16LE(ev, 6, 0);
  writeUInt16LE(ev, 8, prepared.length);
  writeUInt16LE(ev, 10, prepared.length);
  writeUInt32LE(ev, 12, centralSize);
  writeUInt32LE(ev, 16, offset);
  writeUInt16LE(ev, 20, 0);

  const parts = [];
  prepared.forEach((p) => parts.push(p.localHeader, p.payload));
  prepared.forEach((p) => parts.push(p.centralHeader));
  parts.push(eocd);

  return new Blob(parts, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

function buildWorksheetXml(rows, colWidths = [], styledHeader = true) {
  const colsXml = colWidths.length
    ? `<cols>${colWidths
        .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
        .join('')}</cols>`
    : '';

  const rowsXml = rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const isHeader = styledHeader && rIdx === 0;
      const cellsXml = row
        .map((val, cIdx) => {
          const text = String(val ?? '');
          if (!text && !isHeader) return '';
          const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
          const styleAttr = isHeader ? ' s="1"' : ' s="2"';
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      const ht = isHeader ? ' ht="24" customHeight="1"' : ' ht="20" customHeight="1"';
      return `<row r="${rowNum}"${ht}>${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

/**
 * Generates and downloads a valid .xlsx Excel template with two sheets:
 * 1) "Tasks Upload" (exact columns + 2 sample rows showing assigned and unassigned usage)
 * 2) "Reference Data" (active Projects, Employees, Priorities, and instructions)
 */
export async function downloadTaskBulkTemplate(projects = [], employees = [], options = {}) {
  const unassignedOnly = Boolean(options?.unassignedOnly);
  const activeProjects = (Array.isArray(projects) ? projects : []).filter(
    (p) => !p?.status || String(p.status).toLowerCase() === 'active'
  );
  const activeEmployees = (Array.isArray(employees) ? employees : []).filter(
    (e) => (!e?.status || String(e.status).toLowerCase() === 'active') && e?.id !== 'EMPC001'
  );

  const sampleProj1 = activeProjects[0] ? `${activeProjects[0].code} - ${activeProjects[0].name}` : 'PROJ001 - CHPL ERP';
  const sampleProj2 = activeProjects[1]
    ? `${activeProjects[1].code} - ${activeProjects[1].name}`
    : sampleProj1;
  const sampleEmp1 = activeEmployees[0]?.name || 'YOGA SUNDER S';

  const uploadSheetRows = unassignedOnly
    ? [
        ['Task Title *', 'Project *', 'Priority', 'Expected Time (HH:MM)', 'Task Instructions'],
        [
          'Verify Sales Invoice Flow',
          sampleProj1,
          'High',
          '2:00',
          'Validate GST tax calculation and print output'
        ],
        [
          'Prepare Monthly Stock Summary',
          sampleProj2,
          'Medium',
          '1:30',
          'Will be uploaded Unassigned for manual assignment'
        ]
      ]
    : [
        [
          'Task Title *',
          'Project *',
          'Employee Name',
          'Priority',
          'Expected Time (HH:MM)',
          'Task Instructions'
        ],
        [
          'Verify Sales Invoice Flow',
          sampleProj1,
          sampleEmp1,
          'High',
          '2:00',
          'Validate GST tax calculation and print output'
        ],
        [
          'Prepare Monthly Stock Summary',
          sampleProj2,
          '',
          'Medium',
          '1:30',
          'Leave Employee Name blank to upload as Unassigned'
        ]
      ];

  const refRows = unassignedOnly
    ? [
        ['UPLOAD TASKS ASSIGN GUIDE (UNASSIGNED TASKS)', '', '', ''],
        ['Column', 'Required', 'Format / Notes', 'Example'],
        ['Task Title *', 'Yes', 'Short clear task deliverable title', 'Verify Sales Invoice Flow'],
        ['Project *', 'Yes', 'Project Code (PROJ001), Project Name (CHPL ERP), or Code - Name', sampleProj1],
        ['Priority', 'No', 'High, Medium, or Low (defaults to Medium if blank)', 'High'],
        ['Expected Time (HH:MM)', 'No', 'Duration in HH:MM or hours (defaults to 1:00 if blank)', '2:30'],
        ['Task Instructions', 'No', 'Optional detailed notes (employees are assigned manually after upload)', 'Check module filters'],
        [''],
        ['AVAILABLE PROJECTS', 'Project Name', 'Department', 'Team Leader'],
        ...activeProjects.map((p) => [p.code || p.id, p.name || '', p.department || '', p.projectManagerName || ''])
      ]
    : [
        ['BULK TASK UPLOAD GUIDE', '', '', ''],
        ['Column', 'Required', 'Format / Notes', 'Example'],
        ['Task Title *', 'Yes', 'Short clear task deliverable title', 'Verify Sales Invoice Flow'],
        ['Project *', 'Yes', 'Project Code (PROJ001), Project Name (CHPL ERP), or Code - Name', sampleProj1],
        ['Employee Name', 'No', 'Exact Employee Name or Employee Code. Leave blank to upload Unassigned.', sampleEmp1],
        ['Priority', 'No', 'High, Medium, or Low (defaults to Medium if blank)', 'High'],
        ['Expected Time (HH:MM)', 'No', 'Duration in HH:MM or hours (defaults to 1:00 if blank)', '2:30'],
        ['Task Instructions', 'No', 'Optional detailed notes or instructions for the assignee', 'Check module filters'],
        [''],
        ['AVAILABLE PROJECTS', 'Project Name', 'Department', 'Team Leader'],
        ...activeProjects.map((p) => [p.code || p.id, p.name || '', p.department || '', p.projectManagerName || '']),
        [''],
        ['AVAILABLE EMPLOYEES', 'Employee Name', 'Designation', 'Department'],
        ...activeEmployees.map((e) => [e.code || e.id, e.name || '', e.designation || '', e.department || ''])
      ];

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Tasks Upload" sheetId="1" r:id="rId1"/>
    <sheet name="Reference Data" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const sheet1Xml = buildWorksheetXml(
    uploadSheetRows,
    unassignedOnly ? [36, 26, 14, 22, 42] : [34, 26, 24, 14, 22, 42],
    true
  );
  const sheet2Xml = buildWorksheetXml(refRows, [24, 30, 38, 26], false);

  const blob = await createZipBlob([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml }
  ]);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = unassignedOnly ? 'TaskOne_Upload_Tasks_Assign_Template.xlsx' : 'TaskOne_Bulk_Tasks_Template.xlsx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// ZIP & WORKSHEET PARSING
// ============================================================================
async function unzipOoxmlEntries(uint8) {
  const view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);

  // Locate End of Central Directory (PK\x05\x06) searching backwards
  let eocdOffset = -1;
  const minEocd = Math.max(0, uint8.length - 65557);
  for (let i = uint8.length - 22; i >= minEocd; i -= 1) {
    if (
      uint8[i] === 0x50 &&
      uint8[i + 1] === 0x4b &&
      uint8[i + 2] === 0x05 &&
      uint8[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid .xlsx file (missing ZIP directory).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const files = new Map();
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries && cursor + 46 <= uint8.length; i += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = TEXT_DECODER.decode(uint8.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 > uint8.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = uint8.subarray(dataStart, dataStart + compSize);

    let uncompressed;
    if (method === 0) {
      uncompressed = compressed;
    } else if (method === 8) {
      uncompressed = await decompressDeflateRaw(compressed);
    } else {
      continue;
    }
    files.set(name.replace(/^\/+/, ''), uncompressed);
  }

  return files;
}

function parseXmlDoc(xmlStr) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlStr, 'application/xml');
  if (doc.querySelector('parsererror')) return null;
  return doc;
}

function extractSharedStrings(xmlBytes) {
  if (!xmlBytes) return [];
  const doc = parseXmlDoc(TEXT_DECODER.decode(xmlBytes));
  if (!doc) return [];
  const items = Array.from(doc.getElementsByTagName('si'));
  return items.map((si) => {
    const texts = Array.from(si.getElementsByTagName('t'));
    return texts.map((t) => t.textContent || '').join('');
  });
}

function formatExcelFractionAsTime(num) {
  if (!Number.isFinite(num) || num <= 0) return '';
  // Excel stores duration/time < 1 day as fraction of 24 hours, or integer hours >= 1
  if (num < 1) {
    const totalMinutes = Math.round(num * 24 * 60);
    const hh = Math.floor(totalMinutes / 60);
    const mm = totalMinutes % 60;
    return `${hh}:${String(mm).padStart(2, '0')}`;
  }
  const totalMinutes = Math.round(num * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${hh}:${String(mm).padStart(2, '0')}`;
}

function extractRowsFromWorksheetXml(xmlBytes, sharedStrings) {
  const doc = parseXmlDoc(TEXT_DECODER.decode(xmlBytes));
  if (!doc) return [];
  const rowNodes = Array.from(doc.getElementsByTagName('row'));
  const rows = [];

  rowNodes.forEach((rowNode) => {
    const cells = Array.from(rowNode.getElementsByTagName('c'));
    const rowValues = [];
    let nextImplicitCol = 0;

    cells.forEach((c) => {
      const ref = c.getAttribute('r');
      const colIdx = ref ? colLetterToIndex(ref) : nextImplicitCol;
      const targetCol = colIdx >= 0 ? colIdx : nextImplicitCol;
      nextImplicitCol = targetCol + 1;

      const type = c.getAttribute('t') || 'n';
      let value = '';

      if (type === 's') {
        const vNode = c.getElementsByTagName('v')[0];
        const sIdx = vNode ? parseInt(vNode.textContent || '', 10) : -1;
        value = Number.isInteger(sIdx) && sIdx >= 0 ? sharedStrings[sIdx] || '' : '';
      } else if (type === 'inlineStr') {
        const tNodes = Array.from(c.getElementsByTagName('t'));
        value = tNodes.map((t) => t.textContent || '').join('');
      } else if (type === 'b') {
        const vNode = c.getElementsByTagName('v')[0];
        value = vNode?.textContent === '1' ? 'TRUE' : 'FALSE';
      } else {
        const vNode = c.getElementsByTagName('v')[0];
        value = vNode ? vNode.textContent || '' : '';
      }

      rowValues[targetCol] = String(value ?? '').trim();
    });

    for (let i = 0; i < rowValues.length; i += 1) {
      if (rowValues[i] === undefined) rowValues[i] = '';
    }
    rows.push(rowValues);
  });

  return rows;
}

async function parseXlsxMatrix(arrayBuffer) {
  const uint8 = new Uint8Array(arrayBuffer);
  const files = await unzipOoxmlEntries(uint8);

  const sharedStrings = extractSharedStrings(files.get('xl/sharedStrings.xml'));
  let targetSheetPath = '';

  const workbookBytes = files.get('xl/workbook.xml');
  const relsBytes = files.get('xl/_rels/workbook.xml.rels');

  if (workbookBytes && relsBytes) {
    const wbDoc = parseXmlDoc(TEXT_DECODER.decode(workbookBytes));
    const relDoc = parseXmlDoc(TEXT_DECODER.decode(relsBytes));
    if (wbDoc && relDoc) {
      const relMap = new Map();
      Array.from(relDoc.getElementsByTagName('Relationship')).forEach((rel) => {
        const id = rel.getAttribute('Id');
        const target = rel.getAttribute('Target') || '';
        if (id && target) {
          const normalized = target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target}`;
          relMap.set(id, normalized);
        }
      });

      const sheets = Array.from(wbDoc.getElementsByTagName('sheet')).map((s) => {
        const rId =
          s.getAttribute('r:id') ||
          s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
          '';
        return {
          name: s.getAttribute('name') || '',
          path: relMap.get(rId) || ''
        };
      });

      const preferred =
        sheets.find((s) => /task/i.test(s.name) && s.path && files.has(s.path)) ||
        sheets.find((s) => !/reference|guide|instruction/i.test(s.name) && s.path && files.has(s.path)) ||
        sheets.find((s) => s.path && files.has(s.path));
      if (preferred) targetSheetPath = preferred.path;
    }
  }

  if (!targetSheetPath) {
    const fallback = Array.from(files.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort()[0];
    targetSheetPath = fallback || '';
  }

  if (!targetSheetPath || !files.has(targetSheetPath)) {
    throw new Error('Could not find any worksheet inside the uploaded .xlsx file.');
  }

  return extractRowsFromWorksheetXml(files.get(targetSheetPath), sharedStrings);
}

function parseSpreadsheetMlRows(text) {
  const doc = parseXmlDoc(text);
  if (!doc) return [];
  const rowNodes = Array.from(doc.getElementsByTagName('Row'));
  return rowNodes.map((row) => {
    const out = [];
    let col = 0;
    Array.from(row.getElementsByTagName('Cell')).forEach((cell) => {
      const idxAttr = cell.getAttribute('ss:Index') || cell.getAttribute('Index');
      if (idxAttr) col = Math.max(0, parseInt(idxAttr, 10) - 1);
      const dataNode = cell.getElementsByTagName('Data')[0];
      out[col] = (dataNode?.textContent || '').trim();
      col += 1;
    });
    return out.map((v) => v || '');
  });
}

function parseCsvMatrix(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

// ============================================================================
// FIELD NORMALIZATION & MASTER DATA MATCHING
// ============================================================================
function normalizeKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function detectColumnMapping(rows) {
  const scanLimit = Math.min(rows.length, 10);
  for (let r = 0; r < scanLimit; r += 1) {
    const cells = rows[r] || [];
    const mapping = {};
    cells.forEach((rawHeader, idx) => {
      const h = normalizeKey(rawHeader);
      if (!h) return;
      if (
        mapping.title === undefined &&
        ['task title', 'title', 'task deliverable title', 'deliverable', 'task name', 'task', 'subject'].includes(h)
      ) {
        mapping.title = idx;
      } else if (
        mapping.project === undefined &&
        ['project', 'project name', 'project code', 'project id', 'proj'].includes(h)
      ) {
        mapping.project = idx;
      } else if (
        mapping.employee === undefined &&
        [
          'employee name',
          'employee',
          'assignee',
          'assignee name',
          'assigned to',
          'emp name',
          'employee code',
          'employee id',
          'staff'
        ].includes(h)
      ) {
        mapping.employee = idx;
      } else if (mapping.priority === undefined && ['priority', 'task priority'].includes(h)) {
        mapping.priority = idx;
      } else if (
        mapping.expectedTime === undefined &&
        [
          'expected time',
          'expected time hh mm',
          'expected',
          'estimated time',
          'duration',
          'hours',
          'expected hours',
          'time'
        ].includes(h)
      ) {
        mapping.expectedTime = idx;
      } else if (
        mapping.description === undefined &&
        ['task instructions', 'instructions', 'description', 'remarks', 'notes', 'details'].includes(h)
      ) {
        mapping.description = idx;
      }
    });

    if (
      mapping.title !== undefined &&
      (mapping.project !== undefined ||
        mapping.employee !== undefined ||
        mapping.priority !== undefined ||
        mapping.expectedTime !== undefined ||
        mapping.description !== undefined)
    ) {
      return { headerRowIndex: r, mapping };
    }
  }
  return null;
}

export function resolveProjectFromInput(rawProject, projects = []) {
  const input = String(rawProject || '').trim();
  if (!input) return null;
  const lower = input.toLowerCase();
  const safeProjects = Array.isArray(projects) ? projects : [];

  const exact = safeProjects.find(
    (p) =>
      String(p.id || '').toLowerCase() === lower ||
      String(p.code || '').toLowerCase() === lower ||
      String(p.name || '').toLowerCase() === lower
  );
  if (exact) return exact;

  // Handle combined format like "PROJ001 - CHPL ERP" or "PROJ001 • CHPL ERP"
  const parts = input
    .split(/\s*[•\-|:]\s*/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  for (const part of parts) {
    const byPart = safeProjects.find(
      (p) =>
        String(p.id || '').toLowerCase() === part ||
        String(p.code || '').toLowerCase() === part ||
        String(p.name || '').toLowerCase() === part
    );
    if (byPart) return byPart;
  }

  // Unique substring/normalized match
  const norm = normalizeKey(input);
  const normMatches = safeProjects.filter((p) => {
    const codeName = normalizeKey(`${p.code} ${p.name}`);
    const pName = normalizeKey(p.name);
    return pName === norm || codeName === norm || (norm.length >= 3 && pName.includes(norm));
  });
  return normMatches.length === 1 ? normMatches[0] : null;
}

export function resolveEmployeeFromInput(rawEmployee, employees = []) {
  const input = String(rawEmployee || '').trim();
  const lower = input.toLowerCase();
  if (!input || ['unassigned', 'none', 'n/a', '-', '—'].includes(lower)) {
    return { employee: null, isEmpty: true };
  }

  const safeEmployees = Array.isArray(employees) ? employees : [];
  const exact = safeEmployees.find(
    (e) =>
      String(e.name || '').trim().toLowerCase() === lower ||
      String(e.code || '').trim().toLowerCase() === lower ||
      String(e.id || '').trim().toLowerCase() === lower ||
      String(e.email || '').trim().toLowerCase() === lower
  );
  if (exact) return { employee: exact, isEmpty: false };

  // Handle combined format like "EMPC003 - YOGA SUNDER S"
  const parts = input
    .split(/\s*[•\-|:]\s*/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  for (const part of parts) {
    const byPart = safeEmployees.find(
      (e) =>
        String(e.id || '').trim().toLowerCase() === part ||
        String(e.code || '').trim().toLowerCase() === part ||
        String(e.name || '').trim().toLowerCase() === part
    );
    if (byPart) return { employee: byPart, isEmpty: false };
  }

  const norm = normalizeKey(input);
  if (norm) {
    const normExact = safeEmployees.filter((e) => normalizeKey(e.name) === norm);
    if (normExact.length === 1) return { employee: normExact[0], isEmpty: false };

    if (norm.length >= 3) {
      const prefixMatches = safeEmployees.filter((e) => {
        const empNorm = normalizeKey(e.name);
        return empNorm.startsWith(`${norm} `) || empNorm.split(' ')[0] === norm;
      });
      if (prefixMatches.length === 1) return { employee: prefixMatches[0], isEmpty: false };
    }
  }

  return { employee: null, isEmpty: false, rawName: input };
}

export function normalizePriorityValue(rawPriority) {
  const lower = String(rawPriority || '').trim().toLowerCase();
  if (!lower) return 'Medium';
  if (['high', 'urgent', 'critical', 'p1'].includes(lower)) return 'High';
  if (['low', 'p3'].includes(lower)) return 'Low';
  const exact = PRIORITY_VALUES.find((p) => p.toLowerCase() === lower);
  return exact || 'Medium';
}

export function normalizeExpectedTimeValue(rawTime) {
  const val = String(rawTime || '').trim();
  if (!val) return '1:00';

  if (/^\d{1,2}:\d{1,2}$/.test(val)) {
    const [h, m] = val.split(':').map((n) => parseInt(n, 10) || 0);
    return `${h}:${String(Math.min(59, Math.max(0, m))).padStart(2, '0')}`;
  }

  const minMatch = /^(\d+)\s*(m|min|mins|minute|minutes)$/i.exec(val);
  if (minMatch) {
    const mins = parseInt(minMatch[1], 10) || 0;
    return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
  }

  const num = Number(val.replace(/\s*(h|hr|hrs|hour|hours)$/i, ''));
  if (Number.isFinite(num) && num > 0) {
    return formatExcelFractionAsTime(num) || '1:00';
  }

  return '1:00';
}

/**
 * Parses an uploaded .xlsx, SpreadsheetML .xls, or .csv file into validated bulk task rows.
 */
export async function parseTaskUploadFile(file, projects = [], employees = [], options = {}) {
  const unassignedOnly = Boolean(options?.unassignedOnly);
  if (!file) throw new Error('Please choose a file to upload.');

  const lowerName = String(file.name || '').toLowerCase();
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Check file signatures
  const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isLegacyBiff =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  if (isLegacyBiff) {
    throw new Error(
      'Legacy binary .xls format (Excel 97-2003) is not supported. Please save the workbook as .xlsx or .csv and upload again.'
    );
  }

  let matrix = [];
  if (isZip || lowerName.endsWith('.xlsx')) {
    if (!isZip) {
      throw new Error('The uploaded .xlsx file does not appear to be a valid Excel workbook.');
    }
    matrix = await parseXlsxMatrix(buffer);
  } else {
    const text = TEXT_DECODER.decode(bytes);
    if (text.includes('<Workbook') && text.includes('<Row')) {
      matrix = parseSpreadsheetMlRows(text);
    } else if (text.includes('<tr') && text.includes('<td')) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, 'text/html');
      matrix = Array.from(doc.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th,td')).map((cell) => (cell.textContent || '').trim())
      );
    } else {
      matrix = parseCsvMatrix(text);
    }
  }

  const detected = detectColumnMapping(matrix);
  if (!detected) {
    throw new Error(
      'Could not find required header columns ("Task Title *" and "Project *"). Please download and use the Excel template.'
    );
  }

  const { headerRowIndex, mapping } = detected;
  const parsedRows = [];

  for (let i = headerRowIndex + 1; i < matrix.length; i += 1) {
    const row = matrix[i] || [];
    const hasAnyValue = row.some((cell) => String(cell || '').trim() !== '');
    if (!hasAnyValue) continue;

    const getCell = (colIdx) => (colIdx !== undefined ? String(row[colIdx] || '').trim() : '');

    const title = getCell(mapping.title);
    const rawProject = getCell(mapping.project);
    const rawEmployee = getCell(mapping.employee);
    const rawPriority = getCell(mapping.priority);
    const rawExpected = getCell(mapping.expectedTime);
    const description = getCell(mapping.description);

    const matchedProject = resolveProjectFromInput(rawProject, projects);
    const empResolution = unassignedOnly
      ? { employee: null, isEmpty: true }
      : resolveEmployeeFromInput(rawEmployee, employees);

    const issues = [];
    if (!title) issues.push('Missing Task Title');
    if (!matchedProject) {
      issues.push(rawProject ? `Unknown Project ("${rawProject}")` : 'Missing Project');
    }

    parsedRows.push({
      rowNumber: i + 1,
      title,
      rawProject,
      projectId: matchedProject?.id || '',
      rawEmployee: unassignedOnly ? '' : rawEmployee,
      assigneeId: empResolution.employee?.id || '',
      assigneeName: empResolution.employee?.name || 'Unassigned',
      employeeUnmatched: Boolean(!unassignedOnly && !empResolution.isEmpty && !empResolution.employee),
      priority: normalizePriorityValue(rawPriority),
      expectedTime: normalizeExpectedTimeValue(rawExpected),
      description,
      issues
    });
  }

  if (parsedRows.length === 0) {
    throw new Error('No task rows found below the header row in the uploaded file.');
  }

  return parsedRows;
}
