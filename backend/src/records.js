// A month's records as a PDF or an Excel file. Made here, without any library, so both apps give the same file
const enc = new TextEncoder(), r2 = n => Math.round(n * 100) / 100, sum = (l, f) => r2(l.reduce((a, x) => a + f(x), 0));
const money = n => (n < 0 ? '-' : '') + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function totals(data) {
  const own = new Set(data.not_spending), ins = data.items.filter(t => t.direction === 'in'), outs = data.items.filter(t => t.direction === 'out');
  const spent = outs.filter(t => !own.has(t.category)), amount = t => t.amount, cats = new Map();
  for (const t of data.items) { const k = t.category + '|' + t.direction, c = cats.get(k) || { name: t.category, in: 0, out: 0, n: 0 }; c[t.direction] = r2(c[t.direction] + t.amount); c.n++; cats.set(k, c); }
  const all = sum(ins, amount), cash = sum(ins.filter(t => t.kind === 'Cash'), amount), out = sum(spent, amount), fees = sum(data.items, t => t.fee);
  return { lines: [['Money in', all], ['  of which mobile money', r2(all - cash)], ['  of which cash sales', cash], ['Money out', out], ['Fees and tax', fees], ['Left after costs', r2(all - out - fees)], ['Cash withdrawn (not counted as spending)', sum(outs.filter(t => own.has(t.category)), amount)]],
    cats: [...cats.values()].sort((a, b) => b.in - a.in || b.out - a.out) };
}
const who = t => t.kind === 'Cash' ? [t.party, t.reference].filter(Boolean).join(': ') : t.party || 'Unknown';
const NOTE = 'Taken from the MoMo messages and cash sales recorded in Sika Watch. This is not a bank statement.';

// ---- Excel: a zip of small XML files
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), b = enc.encode(text), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46)), crc = crc32(b);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, b.length, true); h.setUint32(22, b.length, true); h.setUint16(26, n.length, true);
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(14, 0x21, true); d.setUint32(16, crc, true); d.setUint32(20, b.length, true); d.setUint32(24, b.length, true); d.setUint16(28, n.length, true); d.setUint32(42, at, true);
    parts.push(new Uint8Array(h.buffer), n, b); dir.push(new Uint8Array(d.buffer), n); at += 30 + n.length + b.length;
  }
  const size = dir.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)]);
}
const xml = s => String(s ?? '').replace(/[^\t\n\r\x20-\ud7ff\ue000-\ufffd]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Words are always written as words, so a name like "=1+1" never becomes a formula. Styles: 1 bold, 2 money, 3 date, 4 bold money
const text = (v, s = 0) => `<c t="inlineStr" s="${s}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`, num = (v, s = 2) => v === '' ? '<c/>' : `<c s="${s}"><v>${v}</v></c>`;
const serial = d => Date.parse(d) / 864e5 + 25569;
const sheet = (widths, rows, freeze) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : ''}<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map(r => `<row>${r}</row>`).join('')}</sheetData></worksheet>`;
function xlsx(shop, title, data) {
  const t = totals(data), head = l => l.map(x => text(x, 1)).join(''), M = 'http://schemas.openxmlformats.org/', X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', W = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${M}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${W}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${W}styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${W}worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${W}worksheet+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${M}package/2006/relationships"><Relationship Id="rId1" Type="${M}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}spreadsheetml/2006/main" xmlns:r="${M}officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Payments" sheetId="2" r:id="rId2"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${M}package/2006/relationships"><Relationship Id="rId1" Type="${M}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${M}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${M}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="${M}spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', sheet([44, 16, 16, 12], [text(shop, 1), text(`Mobile money and cash records, ${title}`), text(NOTE), '', head(['', 'GHS']), ...t.lines.map(([k, v]) => text(k) + num(v)), '', head(['Category', 'Money in', 'Money out', 'Payments']), ...t.cats.map(c => text(c.name) + num(c.in) + num(c.out) + num(c.n, 0))])],
    ['xl/worksheets/sheet2.xml', sheet([12, 8, 34, 22, 14, 14, 10, 30, 20], [head(['Date', 'Time', 'Who or what', 'Category', 'Money in', 'Money out', 'Fees', 'Reference', 'Transaction ID']),
      ...data.items.map(p => num(serial(p.date), 3) + text(p.time) + text(who(p)) + text(p.category) + num(p.direction === 'in' ? p.amount : '') + num(p.direction === 'out' ? p.amount : '') + num(p.fee || '') + text(p.kind === 'Cash' ? '' : p.reference) + text(p.id))], true)]
  ]);
}

// ---- PDF with the built-in Helvetica font
const WIDTH = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const wide = (s, size) => { let a = 0; for (let i = 0; i < s.length; i++) a += WIDTH[s.charCodeAt(i) - 32] ?? 600; return a * size / 1000; };
// The font has no Twi letters, so they are written with the nearest plain letter
const plain = s => /^[\x20-\x7e]*$/.test(s ??= '') ? String(s) : String(s).replace(/[Ɛɛ]/g, c => c === 'Ɛ' ? 'E' : 'e').replace(/[Ɔɔ]/g, c => c === 'Ɔ' ? 'O' : 'o').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').replace(/[^\x20-\x7e\xa1-\xff]/g, '?');
function cut(s, size, max) { s = plain(s); if (wide(s, size) <= max) return s; while (s && wide(s + '...', size) > max) s = s.slice(0, -1); return s + '...'; }
function pdf(shop, title, data) {
  const t = totals(data), pages = []; let ops, y;
  const put = (x, s, o = {}) => { const size = o.size || 9; s = o.right ? s : cut(s, size, o.max || 515); ops.push(`BT /${o.bold ? 'B' : 'F'} ${size} Tf ${o.soft ? '0.33 0.4 0.49' : '0.04 0.11 0.23'} rg ${(o.right ? x - wide(s, size) : x).toFixed(1)} ${y.toFixed(1)} Td (${/[\\()]/.test(s) ? s.replace(/[\\()]/g, '\\$&') : s}) Tj ET`); };
  const rule = () => ops.push(`0.8 0.84 0.89 RG 0.6 w 40 ${(y - 4).toFixed(1)} m 555 ${(y - 4).toFixed(1)} l S`);
  const page = () => { ops = []; pages.push(ops); y = 795; }, room = (n, head) => { if (y - n < 50) { page(); head?.(); } };
  page(); put(40, shop, { size: 18, bold: true }); y -= 20; put(40, `Mobile money and cash records, ${title}. All amounts in GHS.`, { size: 11 }); y -= 15; put(40, NOTE, { soft: true }); y -= 28;
  for (const [k, v] of t.lines) { const b = !k.startsWith(' ') && !k.startsWith('Cash'); put(k.startsWith(' ') ? 52 : 40, k.trim(), { size: 10, bold: b }); put(330, money(v), { size: 10, bold: b, right: true }); y -= 16; }
  y -= 14; const catHead = () => { put(40, 'Category', { bold: true }); put(330, 'Money in', { bold: true, right: true }); put(420, 'Money out', { bold: true, right: true }); put(500, 'Payments', { bold: true, right: true }); rule(); y -= 16; };
  catHead(); for (const c of t.cats) { room(14, catHead); put(40, c.name, { max: 200 }); put(330, c.in ? money(c.in) : '', { right: true }); put(420, c.out ? money(c.out) : '', { right: true }); put(500, String(c.n), { right: true }); y -= 14; }
  y -= 16; const payHead = () => { put(40, 'Date', { bold: true }); put(98, 'Time', { bold: true }); put(130, 'Who or what', { bold: true }); put(300, 'Category', { bold: true }); put(455, 'In', { bold: true, right: true }); put(515, 'Out', { bold: true, right: true }); put(555, 'Fees', { bold: true, right: true }); rule(); y -= 16; };
  room(40); payHead();
  for (const p of data.items) { room(13, payHead); put(40, p.date); put(98, p.time.slice(0, 5)); put(130, who(p), { max: 162 }); put(300, p.category, { max: 95 }); if (p.direction === 'in') put(455, money(p.amount), { right: true }); else put(515, money(p.amount), { right: true }); if (p.fee) put(555, money(p.fee), { right: true }); y -= 13; }
  pages.forEach((o, i) => { ops = o; y = 28; put(40, `${plain(shop)}, ${title}. Made with Sika Watch.`, { size: 8, soft: true, max: 400 }); put(555, `Page ${i + 1} of ${pages.length}`, { size: 8, soft: true, right: true }); });
  const obj = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`, ...['Helvetica', 'Helvetica-Bold'].map(f => `<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`)];
  pages.forEach((o, i) => { const s = o.join('\n'); obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F 3 0 R/B 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`); });
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const at = obj.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), end = out.length;
  out += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${end}\n%%EOF`;
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);   // every character here is one byte
  return new Blob([bytes]);
}

export function recordsFile(format, shop, month, data) {
  const title = new Date(month + '-15').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const file = (format === 'pdf' ? pdf : xlsx)(shop, title, data), name = `sika-watch-${(shop.toLowerCase().match(/[a-z0-9]+/g) || ['shop']).join('-').slice(0, 40)}-${month}.${format}`;
  return new Response(file, { headers: { 'content-type': format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${name}"` } });
}
