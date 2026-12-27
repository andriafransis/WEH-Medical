// Small .xlsx reader and template filler built on JSZip.
// Filling the ready-made template keeps its look (colours, drop-down lists, frozen header, right-to-left).
const JSZIP_URL = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
let loading;
export function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  return loading || (loading = new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = JSZIP_URL; s.onload = () => ok(window.JSZip); s.onerror = () => { loading = null; bad(new Error('Could not load the Excel library. Check the internet connection.')); };
    document.head.appendChild(s);
  }));
}

const xmlDoc = (txt) => new DOMParser().parseFromString(txt, 'application/xml');
const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const colName = (i) => { let s = ''; i += 1; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
export const xmlEsc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

// name → path of every sheet, in workbook order
async function sheetPaths(zip) {
  const wb = xmlDoc(await zip.file('xl/workbook.xml').async('string'));
  const rels = xmlDoc(await zip.file('xl/_rels/workbook.xml.rels').async('string'));
  const target = Object.fromEntries(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  return all(wb, 'sheet').map((s) => {
    const id = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let p = target[id] || ''; p = p.startsWith('/') ? p.slice(1) : 'xl/' + p.replace(/^\.\//, '');
    return { name: s.getAttribute('name'), path: p };
  });
}

// read every sheet as rows of values (text, numbers, true/false)
export async function readXlsx(buffer) {
  const JSZip = await loadJSZip();
  let zip;
  try { zip = await JSZip.loadAsync(buffer); } catch { throw new Error('XLSX_ONLY'); }
  if (!zip.file('xl/workbook.xml')) throw new Error('XLSX_ONLY');
  const ssFile = zip.file('xl/sharedStrings.xml');
  const shared = ssFile ? all(xmlDoc(await ssFile.async('string')), 'si').map((si) => all(si, 't').map((t) => t.textContent).join('')) : [];
  const out = [];
  for (const sh of await sheetPaths(zip)) {
    const f = zip.file(sh.path); if (!f) continue;
    const doc = xmlDoc(await f.async('string'));
    const rows = [];
    for (const row of all(doc, 'row')) {
      const r = (+row.getAttribute('r') || rows.length + 1) - 1;
      const vals = [];
      for (const c of all(row, 'c')) {
        const ref = c.getAttribute('r'); const i = ref ? colIndex(ref) : vals.length;
        const t = c.getAttribute('t'); const v = all(c, 'v')[0]?.textContent;
        let val = '';
        if (t === 's') val = shared[+v] ?? '';
        else if (t === 'inlineStr') val = all(c, 't').map((x) => x.textContent).join('');
        else if (t === 'str' || t === 'e') val = v ?? '';
        else if (t === 'b') val = v === '1';
        else if (v != null && v !== '') val = Number(v);
        vals[i] = val;
      }
      rows[r] = Array.from(vals, (x) => (x === undefined ? '' : x));
    }
    out.push({ name: sh.name, rows: Array.from(rows, (x) => x || []) });
  }
  return out;
}

// put rows into a sheet of the template, using the look of the template's first empty row
export async function fillTemplate(zip, sheetName, rows, { styleRow = 3, minRows = 3000 } = {}) {
  const sh = (await sheetPaths(zip)).find((s) => s.name === sheetName);
  if (!sh) throw new Error('Template sheet missing: ' + sheetName);
  let xml = await zip.file(sh.path).async('string');
  const head = (xml.match(/<row r="1"[\s\S]*?<\/row>/) || [''])[0];
  const sRow = (xml.match(new RegExp(`<row r="${styleRow}"[\\s\\S]*?</row>`)) || [''])[0];
  const styles = {}; for (const m of sRow.matchAll(/<c r="([A-Z]+)\d+"(?: s="(\d+)")?/g)) styles[m[1]] = m[2];
  const ncols = Math.max(Object.keys(styles).length, ...rows.map((r) => r.length), 1);
  const total = Math.max(minRows, rows.length + 300);
  const parts = [head];
  for (let r = 0; r < total - 1; r++) {
    const n = r + 2; const data = rows[r];
    let cells = '';
    for (let i = 0; i < ncols; i++) {
      const col = colName(i); const s = styles[col] ? ` s="${styles[col]}"` : '';
      const v = data ? data[i] : null;
      if (v === null || v === undefined || v === '') cells += `<c r="${col}${n}"${s}/>`;
      else if (typeof v === 'number' && isFinite(v)) cells += `<c r="${col}${n}"${s}><v>${v}</v></c>`;
      else cells += `<c r="${col}${n}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }
    parts.push(`<row r="${n}">${cells}</row>`);
  }
  const last = colName(ncols - 1);
  xml = xml.replace(/<sheetData>[\s\S]*<\/sheetData>|<sheetData\/>/, `<sheetData>${parts.join('')}</sheetData>`)
    .replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:${last}${total}"/>`)
    .replace(/<autoFilter ref="[^"]*"/, `<autoFilter ref="A1:${last}${total}"`);
  zip.file(sh.path, xml);
}

export async function openTemplate(url) {
  const JSZip = await loadJSZip();
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('Template not found');
  return JSZip.loadAsync(await res.arrayBuffer());
}

export async function download(zip, filename) {
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
