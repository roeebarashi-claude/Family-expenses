'use strict';
const VERSION = 'v2.10';
const DEFAULT_CFG = {groups: [['כללי', ['מזון', 'בית', 'תחבורה', 'בריאות', 'בילויים', 'אחר']]], recur: [], coverStart: '', remap: []};
let CFG = DEFAULT_CFG;
try { const c = JSON.parse(localStorage.getItem('appcfg') || 'null'); if (c && c.groups) CFG = c; } catch (e) {}
let GROUPS = CFG.groups, RECUR = CFG.recur || [], COVER_START = CFG.coverStart || '2000-01-01';
function applyCfg(c) { CFG = c; GROUPS = c.groups; RECUR = c.recur || []; COVER_START = c.coverStart || '2000-01-01'; localStorage.setItem('appcfg', JSON.stringify(c)); }
const MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const c2 = (x) => Math.round(x * 100) / 100;
const nf = new Intl.NumberFormat('he-IL', {maximumFractionDigits: 0}), nf2 = new Intl.NumberFormat('he-IL', {maximumFractionDigits: 2});
const money = (n) => nf.format(Math.round(n)) + ' ₪', money2 = (n) => nf2.format(n) + ' ₪';
const mlabel = (k) => MONTHS[+k.slice(5) - 1] + ' ' + k.slice(0, 4);
const dm = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const hash = (s) => { let h1 = 5381, h2 = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = ((h1 * 33) ^ c) >>> 0; h2 = ((h2 * 31) + c) >>> 0; } return 'a' + h1.toString(16) + h2.toString(16); };
const tokKey = (s) => String(s).replace(/[-–]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ').toLowerCase();
const isoD = (s) => s.slice(6, 10) + '-' + s.slice(3, 5) + '-' + s.slice(0, 2);
const BITRE = /BIT|PAYBOX|ביט|פייבוקס|פיי בוקס/i;
const cardLabel = (c) => (/^\d+$/.test(String(c)) ? 'כרטיס ' + c : String(c));
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// ---------- state ----------
const S = {cfg: null, rows: [], loaded: false, err: '', month: '', acct: '', cat: '', tab: 'sum', open: new Set(), q: '', pref: {ff: 'heebo', fs: 16}, plan: null, pqv: {}, qs: [], log: [], busy: false, edit: false, modal: null, msg: ''};
try { S.cfg = JSON.parse(localStorage.getItem('cfg') || 'null'); S.rows = JSON.parse(localStorage.getItem('rows') || '[]'); S.loaded = S.rows.length > 0; } catch (e) {}
try { const pc = JSON.parse(localStorage.getItem('plan') || 'null'); if (pc && pc.base) S.plan = pc; } catch (e) {}
try { Object.assign(S.pref, JSON.parse(localStorage.getItem('pref') || '{}')); } catch (e) {}
const eff = (r) => (r.net === '' || r.net === null || r.net === undefined ? r.amount : r.net);
const mergeItems = (arr, loose) => { const m = new Map(); arr.forEach((i) => { const k = loose ? [i.k, i.c, i.a, String(i.l).replace(/[^\p{L}\p{N}]/gu, ''), i.n || '', i.mo || ''].join('|') : [i.k, i.c, i.l, i.a, i.d, i.n || '', i.mo || ''].join('|'); const o = m.get(k); if (o) o.x += i.x; else m.set(k, Object.assign({}, i)); }); return [...m.values()]; };
const mapCat = (c) => ((CFG.merge || {})[c] || c);
const fixCat = (r) => { const c0 = mapCat(String(r.category)); r = Object.assign({}, r, {category: c0}); for (const f of CFG.force || []) if (String(r.merchant).startsWith(f.m)) return f.to; for (const m of CFG.remap || []) if (String(r.category) === m.cat) return String(r.merchant).includes(m.contains) ? m.to : m.otherwise; return String(r.category); };
const norm = (r) => ({id: String(r.id), card: String(r.card), account: String(r.account), date: String(r.date).slice(0, 10), month: String(r.month).slice(0, 7), merchant: String(r.merchant), category: fixCat(r), amount: Number(r.amount), net: r.net === '' || r.net === null || r.net === undefined ? '' : Number(r.net), bill: String(r.bill || ''), kind: String(r.kind || 'credit'), note: String(r.note || '')});

// ---------- api ----------
async function api(action, body) {
  if (!S.cfg) throw new Error('config');
  if (S.cfg.local) {
    let L = []; try { L = JSON.parse(localStorage.getItem('lrows') || '[]'); } catch (e) {}
    if (action === 'list') return {ok: true, rows: L, edit: true};
    if (action === 'upsert') { const m = new Map(L.map((r) => [r.id, r])); (body.rows || []).forEach((r) => m.set(r.id, r)); localStorage.setItem('lrows', JSON.stringify([...m.values()])); return {ok: true}; }
    if (action === 'delete') { const d = new Set(body.ids || []); localStorage.setItem('lrows', JSON.stringify(L.filter((r) => !d.has(r.id)))); return {ok: true}; }
    throw new Error('local');
  }
  const res = await fetch(S.cfg.url, {method: 'POST', body: JSON.stringify(Object.assign({token: S.cfg.token, action}, body || {}))});
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || 'api');
  return j;
}
async function refresh() {
  if (!S.cfg) return;
  try {
    const j = await api('list');
    const cr = j.rows.find((r) => r.kind === 'config'); if (cr) { try { applyCfg(JSON.parse(cr.note)); } catch (e) {} }
    const pr = j.rows.find((r) => r.kind === 'plan'); if (pr) { try { S.plan = JSON.parse(pr.note); } catch (e) {} }
    if (S.plan) { S.plan.base.forEach((i) => { i.c = mapCat(i.c); }); S.plan.base = mergeItems(S.plan.base); Object.values(S.plan.snaps).forEach((a) => a.forEach((i) => { i.c = mapCat(i.c); })); Object.keys(S.plan.snaps).forEach((m) => { S.plan.snaps[m] = mergeItems(S.plan.snaps[m]); }); }
    S.rows = j.rows.filter((r) => r.kind !== 'config' && r.kind !== 'plan').map(norm); S.edit = !!j.edit; S.err = ''; S.fresh = true;
    S.loaded = true; localStorage.setItem('rows', JSON.stringify(S.rows));
    const cfg = Object.assign({}, S.cfg, {edit: S.edit}); localStorage.setItem('cfg', JSON.stringify(cfg)); S.cfg = cfg;
  } catch (e) { S.err = e.message === 'auth' ? 'הקוד לא תקין. הגדירו מחדש.' : 'אין חיבור לשרת. מוצגים נתונים שמורים.'; }
  if (!S.month) S.month = curYM();
  render();
}
async function save(rows) {
  await api('upsert', {rows});
  const m = new Map(S.rows.map((r) => [r.id, r]));
  rows.forEach((r) => m.set(r.id, norm(r)));
  S.rows = [...m.values()]; localStorage.setItem('rows', JSON.stringify(S.rows));
}
const curYM = () => todayISO().slice(0, 7);
const months = () => [...new Set(S.rows.map((r) => r.month).concat([curYM()]))].sort();
const canEdit = () => !!(S.cfg && S.cfg.edit !== false && S.edit !== false);

// ---------- statements ----------
let pdfReady = null;
const loadPdf = () => pdfReady || (pdfReady = new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'pdf.min.js';
  s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js'; res(); };
  s.onerror = () => { pdfReady = null; rej(new Error('pdfjs')); };
  document.head.appendChild(s);
}));
async function readPdf(buf) {
  await loadPdf();
  const doc = await window.pdfjsLib.getDocument({data: new Uint8Array(buf)}).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) { const tc = await (await doc.getPage(p)).getTextContent(); pages.push(tc.items.map((i) => ({s: i.str, x: i.transform[4], y: i.transform[5]}))); }
  return parseStatement(pages);
}
async function processFiles(files) {
  S.busy = true; S.log = []; S.msg = ''; render();
  const known = new Map(), hist = new Map();
  for (const r of S.rows) {
    if (r.kind !== 'credit') continue;
    const k = r.card + '|' + r.date + '|' + r.amount.toFixed(2); known.set(k, (known.get(k) || 0) + 1);
    const t = tokKey(r.merchant), h = hist.get(t) || {cats: new Map(), amts: []};
    h.cats.set(r.category, (h.cats.get(r.category) || 0) + 1); h.amts.push(r.amount); hist.set(t, h);
  }
  for (const f of files) {
    let r;
    try { r = await readPdf(f.buf); } catch (e) { S.log.push({ok: false, t: f.name + ': לא הצלחתי לקרוא את הקובץ.'}); continue; }
    const sum = c2(r.rows.reduce((s, x) => s + x.amount, 0)), label = 'כרטיס ' + (r.card || '?') + ' · חיוב ' + (r.bill || '?');
    if (!r.card || !r.account || r.printed === null || Math.abs(sum - r.printed) > 0.05 || !r.rows.length) {
      S.log.push({ok: false, t: label + ': הסכום שנקרא (' + money2(sum) + ') לא תואם לסכום שבדף (' + (r.printed === null ? 'לא נמצא' : money2(r.printed)) + '). הקובץ לא נקלט.'}); continue;
    }
    const idx = new Map(), auto = [], qs = [], nk = [];
    let dup = 0;
    for (const x of r.rows) {
      const iso = isoD(x.date), mon = x.inst ? isoD(r.bill).slice(0, 7) : iso.slice(0, 7), k = r.card + '|' + iso + '|' + x.amount.toFixed(2);
      if ((known.get(k) || 0) > 0) { known.set(k, known.get(k) - 1); dup++; continue; }
      nk.push(k); const n = (idx.get(k) || 0) + 1; idx.set(k, n);
      const row = {id: hash(k + '#' + n + '|' + r.bill + '|' + tokKey(x.merchant)), card: r.card, account: r.account, date: iso, month: mon, merchant: x.merchant, category: '', amount: x.amount, net: '', bill: r.bill, kind: 'credit', note: ''};
      const h = hist.get(tokKey(x.merchant)); let top = '', tn = 0;
      if (h) for (const [c, v] of h.cats) if (v > tn) { top = c; tn = v; }
      const bit = BITRE.test(x.merchant), big = x.amount >= 1000 && !(h && h.amts.some((a) => Math.abs(a - x.amount) <= x.amount * 0.1));
      if (bit || !top || big) qs.push({kind: 'q', reason: bit ? 'bit' : (!top ? 'unknown' : 'big'), row, cat: bit ? '' : top, net: ''});
      else { row.category = top; auto.push(row); }
    }
    try { for (let i = 0; i < auto.length; i += 100) await save(auto.slice(i, i + 100)); }
    catch (e) { S.log.push({ok: false, t: label + ': השמירה נכשלה (' + (e.message === 'readonly' ? 'אין הרשאת עריכה' : 'בעיית חיבור') + ').'}); continue; }
    nk.forEach((k) => known.set(k, (known.get(k) || 0) + 1));
    S.qs.push(...qs);
    (r.usd || []).forEach((u) => { const iso = isoD(u.date); if (S.rows.some((e) => e.card === r.card && e.date === iso && e.amount >= u.amount * 2.5 && e.amount <= u.amount * 4.5)) return; S.qs.push({kind: 'usd', row: {id: hash('usd|' + r.card + '|' + iso + '|' + u.amount + '|' + u.merchant), card: r.card, account: r.account, date: iso, month: iso.slice(0, 7), merchant: u.merchant, category: '', amount: 0, net: '', bill: r.bill, kind: 'credit', note: ''}, usd: u.amount, cat: '', rate: ''}); });
    S.log.push({ok: true, t: label + ': ' + r.rows.length + ' עסקאות, הסכום תואם לדף (' + money2(r.printed) + '). נוספו ' + (auto.length + qs.length) + (dup ? ', ' + dup + ' כבר היו קיימות' : '') + (qs.length ? ', ' + qs.length + ' ממתינות לתשובה' : '') + '.'});
  }
  S.busy = false; render(); fillRates();
}
async function fillRates() {
  for (const q of S.qs) if (q.kind === 'usd' && q.rate === '' && !q.tried) {
    q.tried = true;
    try { const j = await api('rate', {date: q.row.date}); if (j.rate) { q.rate = String(j.rate); q.rateNote = 'שער יציג ' + j.on; if (S.qs[0] === q) render(); } } catch (e) {}
  }
}
async function answer(q, cat, net) {
  const row = Object.assign({}, q.row, {category: cat});
  if (q.kind === 'usd') { row.amount = c2(q.usd * Number(q.rate)); row.note = q.usd + '$ × ' + q.rate; }
  else if (net !== null) row.net = net;
  try { await save([row]); S.qs = S.qs.filter((z) => z !== q); S.msg = ''; } catch (e) { S.msg = 'לא נשמר: ' + (e.message === 'readonly' ? 'אין הרשאת עריכה' : 'בעיית חיבור'); }
  render();
}
async function takeShared() {
  if (!/[?&]shared=1/.test(location.search)) return;
  history.replaceState(null, '', location.pathname);
  try {
    const c = await caches.open('shared'), files = [];
    for (const k of await c.keys()) { const r = await c.match(k); files.push({name: decodeURIComponent(k.url.split('/').pop()), buf: await r.arrayBuffer()}); await c.delete(k); }
    if (files.length) { S.tab = 'add'; render(); await processFiles(files); }
  } catch (e) { S.log = [{ok: false, t: 'לא הצלחתי לקבל את הקובץ ששותף.'}]; S.tab = 'add'; render(); }
}

// ---------- export ----------
const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], cen = [], u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data), sz = data.length;
    const lh = Uint8Array.from([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0)]);
    parts.push(lh, nm, data);
    cen.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
    off += lh.length + nm.length + sz;
  }
  let cs = 0; for (const c of cen) cs += c.length;
  const end = Uint8Array.from([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cs), ...u32(off), ...u16(0)]);
  return new Blob([...parts, ...cen, end], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const colName = (i) => { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const xcell = (ref, c) => { const v = Array.isArray(c) ? c[0] : c, st = Array.isArray(c) ? c[1] : 0, sa = st ? ' s="' + st + '"' : ''; if (v === '' || v === null || v === undefined) return ''; if (typeof v === 'number') return '<c r="' + ref + '"' + sa + '><v>' + v + '</v></c>'; return '<c r="' + ref + '"' + sa + ' t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>'; };
const sheetXml = (rows, widths) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols><sheetData>' + rows.map((r, i) => '<row r="' + (i + 1) + '">' + r.map((c, j) => xcell(colName(j) + (i + 1), c)).join('') + '</row>').join('') + '</sheetData></worksheet>';
function buildXlsx() {
  const rows = S.rows.slice(), ms = months();
  const cats = [...new Set(GROUPS.flatMap((g) => g[1]).concat(rows.map((r) => r.category)))];
  const sum = new Map(); rows.forEach((r) => { const k = r.month + '|' + r.category; sum.set(k, (sum.get(k) || 0) + eff(r)); });
  const s1 = [[['סוג הוצאה', 1]].concat(ms.map((m) => [mlabel(m), 1]))];
  cats.forEach((c) => s1.push([c].concat(ms.map((m) => [c2(sum.get(m + '|' + c) || 0), 2]))));
  s1.push([['סה"כ', 1]].concat(ms.map((m) => [c2(cats.reduce((s, c) => s + (sum.get(m + '|' + c) || 0), 0)), 2])));
  const s2 = [['תאריך', 'בית עסק', 'כרטיס / מקור', 'סוג הוצאה', 'סכום (₪)', 'סכום מקורי (₪)', 'חודש', 'חשבון', 'הערה'].map((h) => [h, 1])];
  rows.sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((r) => s2.push([r.date, r.merchant, r.kind === 'credit' ? 'כרטיס ' + r.card : r.card, r.category, [c2(eff(r)), 2], r.net === '' ? '' : [c2(r.amount), 2], r.month, r.account, r.note]));
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>';
  return zipStore([
    {name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + T + 'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + T + 'worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="' + T + 'worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="' + T + 'styles+xml"/></Types>'},
    {name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
    {name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="סיכום חודשי" sheetId="1" r:id="rId1"/><sheet name="עסקאות" sheetId="2" r:id="rId2"/></sheets></workbook>'},
    {name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
    {name: 'xl/styles.xml', text: styles},
    {name: 'xl/worksheets/sheet1.xml', text: sheetXml(s1, [34].concat(ms.map(() => 16)))},
    {name: 'xl/worksheets/sheet2.xml', text: sheetXml(s2, [12, 30, 16, 30, 13, 15, 10, 10, 24])}
  ]);
}
function exportXlsx() {
  const a = document.createElement('a'); a.href = URL.createObjectURL(buildXlsx()); a.download = 'הוצאות_' + todayISO() + '.xlsx';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}


// ---------- forecast (end of current month) ----------
function forecastFn(tx, month, baseMode) {
  const [y, m] = month.split('-').map(Number), daysIn = new Date(y, m, 0).getDate();
  const mi = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7));
  const ruleOf = (r) => RECUR.find((x) => (r.manual ? (x.src && x.c === r.category) : x.m === r.merchant));
  const credit = tx.filter((r) => !r.manual);
  const inMonth = credit.filter((r) => r.month === month && r.date.slice(0, 7) === month);
  const lastDay = inMonth.length ? Math.max(...inMonth.map((r) => Number(r.date.slice(8, 10)))) : 0;
  const remDays = baseMode ? 30 : daysIn - lastDay;
  const groups = new Map();
  for (const r of tx) {
    const ru = ruleOf(r);
    if (!ru || (ru.t !== 'monthly' && ru.t !== 'bimonthly')) continue;
    const k = (r.manual ? 'M' : r.merchant) + '|' + r.category;
    const g = groups.get(k) || {rule: ru, merchant: r.manual ? r.category : r.merchant, category: r.category, months: new Map()};
    g.account = r.account; g.card = String(r.card); g.months.set(r.month, (g.months.get(r.month) || 0) + r.amount); groups.set(k, g);
  }
  const rows = [];
  for (const g of groups.values()) {
    const ms = [...g.months.keys()].sort(), last = ms[ms.length - 1];
    if (!baseMode && g.months.has(month)) continue;
    const diff = mi(month) - mi(last);
    if (diff <= 0) continue;
    const amt = g.rule.amt || g.months.get(last), base = {last, label: g.merchant, sub: g.category, category: g.category, account: g.account, card: g.card, amount: c2(amt)};
    if (g.rule.t === 'monthly' && diff <= (baseMode ? 6 : 3)) rows.push(Object.assign({kind: 'monthly'}, base));
    if (g.rule.t === 'bimonthly' && (baseMode ? diff <= 12 : diff >= 2 && diff <= 6)) rows.push(Object.assign({kind: 'bimonthly'}, base));
  }
  const dates = credit.map((r) => r.date).sort(), end = dates[dates.length - 1] || todayISO();
  const endMs = Date.parse(end + 'T00:00:00Z'), startMs = Math.max(Date.parse(COVER_START + 'T00:00:00Z'), endMs - 90 * 86400000);
  const days = Math.round((endMs - startMs) / 86400000) + 1, cat = new Map();
  for (const r of credit) {
    if (ruleOf(r) || r.amount >= 1000) continue;
    const ms = Date.parse(r.date + 'T00:00:00Z');
    if (ms < startMs || ms > endMs) continue;
    const ck = r.category + '|' + r.account + '|' + r.card; cat.set(ck, (cat.get(ck) || 0) + r.amount);
  }
  for (const [ck, s] of cat) { const a = s / days * remDays, p = ck.split('|'); if (a >= 1) rows.push({kind: 'variable', label: p[0], sub: 'לפי קצב של ' + Math.round(s / days) + ' ₪ ליום', category: p[0], account: p[1], card: p[2], amount: Math.round(a)}); }
  const order = {monthly: 0, bimonthly: 1, variable: 2};
  rows.sort((x, z) => order[x.kind] - order[z.kind] || z.amount - x.amount);
  return {rows, remDays, rem: c2(rows.reduce((s, r) => s + r.amount, 0))};
}
// ---------- fixed monthly estimate (plan) ----------
const miOf = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7));
const prevMonthOf = (k) => prevM(k);
const prevM = (k) => { const n = miOf(k) - 2; return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0'); };
const planFrom = () => (S.plan && S.plan.from) || '9999-99';
function txForPlan(before) { return S.rows.filter((r) => !before || r.month < before).map((r) => Object.assign({}, r, {amount: eff(r), manual: r.kind === 'manual'})); }
function ensurePlan() {
  if (S.plan || !S.fresh || !canEdit() || !S.rows.length) return;
  const cur = curYM(), f = forecastFn(txForPlan(cur), cur, true);
  const cs = (COVER_START || '').slice(0, 7), from = cs > '2000' ? nextM(cs) : cur;
  S.plan = {from, base: f.rows.map((r) => ({k: r.kind[0], l: r.label, c: r.category, a: r.account, d: String(r.card), x: Math.round(r.amount), n: r.last})), snaps: {}, asked: {}};
  savePlan();
}
const nextM = (k) => { const n = miOf(k); return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0'); };
let planTimer = null;
async function checkUpdate() {
  try {
    const t = await (await fetch('app.js?v=' + Date.now(), {cache: 'no-store'})).text();
    const m = t.match(/const VERSION = '([^']+)'/);
    if (!m || m[1] === VERSION || document.getElementById('upd')) return;
    const b = document.createElement('button'); b.id = 'upd'; b.textContent = 'יש גרסה חדשה (' + m[1] + ') · לחצו לעדכון';
    b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:100;padding:.8rem;background:#1f3864;color:#fff;font-weight:700;border:0;font-size:1rem';
    b.onclick = async () => { try { for (const k of await caches.keys()) await caches.delete(k); const rg = await navigator.serviceWorker.getRegistrations(); for (const r of rg) await r.unregister(); } catch (e) {} location.reload(); };
    document.body.appendChild(b);
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
setTimeout(checkUpdate, 2500);
let toastT;
function toast(t) { let e = document.getElementById('toast'); if (!e) { e = document.createElement('div'); e.id = 'toast'; document.body.appendChild(e); } e.textContent = t; e.className = 'show'; clearTimeout(toastT); toastT = setTimeout(() => { e.className = ''; }, 2500); }
function savePlan() {
  clearTimeout(planTimer);
  planTimer = setTimeout(async () => {
    if (!S.plan || !canEdit()) return;
    const keys = Object.keys(S.plan.snaps).sort(); while (keys.length > 12) delete S.plan.snaps[keys.shift()];
    try { await api('upsert', {rows: [{id: 'plan', card: '', account: '', date: '2026-01-01', month: '2026-01', merchant: 'plan', category: 'plan', amount: 0, net: '', bill: '', kind: 'plan', note: JSON.stringify(S.plan)}]}); localStorage.setItem('plan', JSON.stringify(S.plan)); } catch (e) {}
  }, 400);
}
function planApplies(b, month) {
  if (b.k === 'y') return Number(month.slice(5, 7)) === b.mo;
  if (b.k === 'b') return (((miOf(month) - miOf(b.n || month)) % 2) + 2) % 2 === 0;
  return true;
}
// change the billing cycle of a category: m monthly, b bimonthly, y yearly (mo = month 1-12)
function setCycle(c, k, mo) {
  const mine = S.plan.base.filter((i) => i.c === c);
  if (!mine.length) return;
  const rs = S.rows.filter((r) => r.category === c && r.kind !== 'config' && r.kind !== 'plan').sort((a, b) => (a.date < b.date ? 1 : -1));
  const lastMonth = rs.length ? rs[0].month : curYM();
  const lastTotal = rs.length ? Math.round(rs.filter((r) => r.month === lastMonth).reduce((t, r) => t + eff(r), 0)) : 0;
  const first = mine[0], rest = mine.slice(1);
  S.plan.base = S.plan.base.filter((i) => i === first || i.c !== c);
  first.k = k; first.l = c;
  if (k === 'b') { first.n = lastMonth; delete first.mo; }
  else if (k === 'y') { first.mo = mo || Number(lastMonth.slice(5, 7)); delete first.n; }
  else { delete first.n; delete first.mo; }
  if (rest.length) first.x = mine.reduce((t, i) => t + i.x, 0);
  if ((k === 'b' || k === 'y') && lastTotal > 0 && !mo) first.x = lastTotal;
  Object.keys(S.plan.snaps).forEach((m) => { S.plan.snaps[m] = S.plan.snaps[m].filter((i) => i.c !== c).concat(S.plan.base.filter((i) => i.c === c && planApplies(i, m)).map((i) => Object.assign({}, i))); });
}
function getPlan(month) {
  ensurePlan();
  if (!S.plan || month < S.plan.from) return null;
  const fresh = () => S.plan.base.filter((b) => planApplies(b, month)).map((b) => Object.assign({}, b));
  let items = S.plan.snaps[month];
  if (month >= curYM()) { // the current and future months always follow the latest settings
    items = fresh();
    if (month === curYM() && canEdit() && JSON.stringify(items) !== JSON.stringify(S.plan.snaps[month])) { S.plan.snaps[month] = items; savePlan(); }
  } else if (!items) {
    items = fresh();
    if (canEdit()) { S.plan.snaps[month] = items; savePlan(); }
  }
  return {items, total: items.reduce((t, i) => t + i.x, 0)};
}
function planQuestions() {
  const out = [], cur = curYM();
  if (!S.plan || !canEdit()) return out;
  const m1 = prevM(cur), m2 = prevM(m1);
  if (m2 < S.plan.from) return out;
  const p1 = getPlan(m1), p2 = getPlan(m2);
  if (!p1 || !p2) return out;
  const cats = new Set([...p1.items, ...p2.items, ...S.rows.filter((r) => r.month === m1 || r.month === m2)].map((r) => r.category || r.c));
  cats.forEach((c) => {
    if ((S.plan.asked[c] || '') >= m1 || c === 'plan') return;
    const act = (m) => S.rows.filter((r) => r.month === m && r.category === c).reduce((t, r) => t + eff(r), 0), pl = (p) => p.items.filter((i) => i.c === c).reduce((t, i) => t + i.x, 0);
    const a1 = act(m1), a2 = act(m2), q1 = pl(p1), q2 = pl(p2), d1 = a1 - q1, d2 = a2 - q2;
    const thr = Math.max(150, 0.25 * Math.max(q1, q2));
    if (Math.abs(d1) > thr && Math.abs(d2) > thr && Math.sign(d1) === Math.sign(d2)) out.push({c, m1, m2, a1, a2, q: q1, prop: Math.round((a1 + a2) / 2 / 10) * 10});
  });
  return out;
}
function applyEstimate(c, total) {
  const scale = (items) => { const mine = items.filter((i) => i.c === c), sum = mine.reduce((t, i) => t + i.x, 0); if (mine.length && sum > 0) { mine.forEach((i) => { i.x = Math.round(i.x * total / sum); }); const d = Math.round(total) - mine.reduce((t, i) => t + i.x, 0); if (d) mine.sort((a, b) => b.x - a.x)[0].x += d; } return mine.length > 0 && sum > 0; };
  if (!scale(S.plan.base)) {
    const rs = S.rows.filter((r) => r.category === c).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10);
    S.plan.base = S.plan.base.filter((i) => i.c !== c);
    if (total > 0) S.plan.base.push({k: 'v', l: c, c, a: rs[0] ? rs[0].account : '', d: rs[0] ? String(rs[0].card) : '', x: Math.round(total)});
  }
  delete S.plan.snaps[curYM()]; // the current month picks up the new estimate
}

// ---------- views ----------
const PAL = ['#2f6fed', '#f5a524', '#e5484d', '#17a673', '#8e4ec6', '#0ea5b7', '#e0668c', '#7c8a3a', '#d9731f', '#5b6ad0', '#3aa0d8', '#b5651d'];
const ALLCATS = GROUPS.flatMap((g) => g[1]);
const colorOf = (c) => { let i = ALLCATS.indexOf(c); if (i < 0) { i = 0; for (const ch of c) i = (i * 31 + ch.charCodeAt(0)) % PAL.length; } return PAL[i % PAL.length]; };
const gOf = (c) => (GROUPS.find((g) => g[1].includes(c)) || ['אחר'])[0];
const catOptions = (sel) => '<option value="">בחירת סוג הוצאה</option>' + GROUPS.map((g) => '<optgroup label="' + esc(g[0]) + '">' + g[1].map((c) => '<option' + (c === sel ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</optgroup>').join('');
const fcSpan = (v) => (v > 0 ? ' <span class="fc num">(' + money(v) + ')</span>' : '');
const AC = ['#2f6fed', '#17a673', '#f5a524', '#8e4ec6'];
const accts = () => [...new Set(S.rows.map((r) => r.account).filter(Boolean))].sort();
const acol = (a) => AC[Math.max(0, accts().indexOf(a)) % AC.length];
const acctSeg = () => '<div class="seg">' + [['', 'כל החשבונות']].concat(accts().map((a) => [a, a])).map((a) => '<button data-act="acct" data-v="' + a[0] + '" aria-pressed="' + (S.acct === a[0]) + '">' + a[1] + '</button>').join('') + '</div>';
function monthBar() {
  return '<div class="monthbar" id="monthbar"><div class="chips">' + months().map((m) => '<button class="chip" data-act="month" data-v="' + m + '" aria-pressed="' + (m === S.month) + '">' + mlabel(m) + '</button>').join('') + '</div></div>';
}
function sumView() {
  const all = S.rows.filter((r) => r.month === S.month), rows = all.filter((r) => !S.acct || r.account === S.acct);
  const pl = getPlan(S.month), fc = !!pl, frows = pl ? pl.items.filter((i) => !S.acct || i.a === S.acct) : [];
  const sp = (f) => all.filter(f).reduce((s, r) => s + eff(r), 0), fr = (f) => frows.filter(f).reduce((s, i) => s + i.x, 0);
  const tot = rows.reduce((s, r) => s + eff(r), 0), ac = accts().map((a) => ({a, v: sp((r) => r.account === a), f: pl ? pl.items.filter((i) => i.a === a).reduce((t, i) => t + i.x, 0) : 0}));
  const totAll = ac.reduce((t, x) => t + x.v, 0), planAll = pl ? pl.total : 0;
  const cat = new Map(); rows.forEach((r) => cat.set(r.category, (cat.get(r.category) || 0) + eff(r)));
  const cats = new Set([...cat.keys(), ...frows.map((i) => i.c)]);
  const list = [...cats].map((c) => ({c, v: cat.get(c) || 0, f: fr((i) => i.c === c), g: gOf(c)}));
  const max = Math.max(1, ...list.map((x) => x.v));
  const pctOf = (v, f, share) => (fc ? (f > 0 ? Math.round(v / f * 100) + '%' : '—') : Math.round(share) + '%');
  const barW = (v, f, share) => (fc ? (f > 0 ? Math.min(100, v / f * 100) : (v > 0 ? 100 : 0)) : share);
  const over = (v, f) => (fc && f > 0 && v > f * 1.0001 ? ' over' : '');
  const groups = new Map(); list.forEach((x) => { if (!groups.has(x.g)) groups.set(x.g, []); groups.get(x.g).push(x); });
  const order = GROUPS.map((g) => g[0]);
  let catHtml = '';
  [...groups].sort((a, b) => ((order.indexOf(a[0]) + 99) % 99) - ((order.indexOf(b[0]) + 99) % 99)).forEach(([g, items]) => {
    const gv = items.reduce((s, i) => s + i.v, 0), gf = items.reduce((s, i) => s + i.f, 0), op = S.open.has('g:' + g);
    catHtml += '<button class="grp" data-act="grp" data-v="g:' + esc(g) + '"><span class="car">' + (op ? '▾' : '◂') + '</span><span class="gn">' + esc(g) + '</span><span class="num">' + money(gv) + '</span>' + fcSpan(gf) + '<span class="pct num' + over(gv, gf) + '">' + pctOf(gv, gf, tot ? gv / tot * 100 : 0) + '</span></button>';
    if (op) items.sort((a, b) => b.v - a.v).forEach((i) => { catHtml += '<button class="catrow" data-act="cat" data-v="' + esc(i.c) + '"><div class="catline"><span class="dot" style="background:' + colorOf(i.c) + '"></span><span class="cn">' + esc(i.c) + '</span><span class="num">' + money(i.v) + '</span>' + fcSpan(i.f) + '<span class="pct num' + over(i.v, i.f) + '">' + pctOf(i.v, i.f, tot ? i.v / tot * 100 : 0) + '</span></div><div class="track"><b style="width:' + barW(i.v, i.f, i.v > 0 ? Math.max(2, i.v / max * 100) : 0) + '%;background:' + (over(i.v, i.f) ? 'var(--bad)' : colorOf(i.c)) + '"></b></div></button>'; });
  });
  const kn = {m: 'חיובים חודשיים קבועים', b: 'חיובים דו-חודשיים', y: 'חיובים שנתיים', v: 'הוצאות משתנות (לפי קצב ממוצע)'};
  const fcList = fc && S.open.has('__fc') ? ['m', 'b', 'y', 'v'].map((k) => { const rs = mergeItems(pl.items.filter((r) => r.k === k), true).sort((a, b) => b.x - a.x); return rs.length ? '<div class="note" style="margin-top:10px"><b>' + kn[k] + '</b></div>' + rs.map((r) => '<div class="mrow"><div class="t">' + esc(r.l) + '<small>' + esc(r.c) + ' · ' + (k === 'v' ? '' : 'חשבון ') + esc(r.a) + '</small></div><div class="num">' + money(r.x) + '</div></div>').join('') : ''; }).join('') : '';
  const split = totAll ? '<div class="split">' + ac.map((x) => '<i style="width:' + x.v / totAll * 100 + '%;background:' + acol(x.a) + '"></i>').join('') + '</div>' : '';
  const dl = S.month === curYM() ? (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate(); })() : null;
  return monthBar() + pqHtml() +
    '<section class="hero"><div class="lbl">סה"כ הוצאות ב' + mlabel(S.month) + (fc ? ' · בסוגריים: הצפי החודשי הקבוע' : '') + '</div><div class="bigrow"><div class="big num">' + money(totAll) + '</div>' + (fc ? '<div class="bigfc num">(' + money(planAll) + ')</div>' : '') + '</div>' + split +
    '<div class="accts">' + ac.map((x) => '<div class="acct" style="border-color:' + acol(x.a) + '"><div class="lbl">חשבון ' + x.a + '</div><b class="num">' + money(x.v) + '</b>' + fcSpan(x.f) + '</div>').join('') + '</div>' +
    '<p class="lbl">' + all.length + ' עסקאות' + (dl !== null ? ' · ' + dl + ' ימים נותרו בחודש' : '') + (fc ? ' · ' + (planAll > 0 ? Math.round(totAll / planAll * 100) + '% מהצפי' : '') : '') + '</p>' + (fc ? '<button class="ghost small" data-act="grp" data-v="__fc">' + (S.open.has('__fc') ? 'הסתרת פירוט הצפי' : 'מה כלול בצפי?') + '</button>' + fcList : '') + '</section>' +
    '<section class="card"><h2>לאן הכסף הולך</h2><p class="note">לחיצה על סוג מציגה את העסקאות שלו' + (fc ? ' · בסוגריים: הצפי · האחוז והפס: ההוצאה בפועל מתוך הצפי (באדום: חריגה)' : '') + '</p>' + acctSeg() + (catHtml || '<p class="note">אין עסקאות בחודש הזה.</p>') + '</section>' ;
}
function pqHtml() {
  const qs = planQuestions();
  if (!qs.length) return '';
  const q = qs[0], v = S.pqv[q.c] !== undefined ? S.pqv[q.c] : q.prop;
  return '<section class="card q"><div class="note">שאלה על הצפי (' + qs.length + ')</div><div class="qm">' + esc(q.c) + '</div><div class="note">ב' + mlabel(q.m2) + ' הוצאת ' + money(q.a2) + ' וב' + mlabel(q.m1) + ' ' + money(q.a1) + ', לעומת צפי של ' + money(q.q) + ' לחודש. נראה ששינוי בדפוס ההוצאה.</div>' +
    '<label>צפי חודשי חדש (₪)<input id="pq-v" type="number" inputmode="numeric" value="' + v + '" data-c="' + esc(q.c) + '"></label><button class="primary" data-act="pqyes" data-v="' + esc(q.c) + '">עדכון הצפי</button><button class="ghost" data-act="pqno" data-v="' + esc(q.c) + '">להשאיר את הצפי הקיים</button></section>';
}
const cg = (c) => (/^\d+$/.test(String(c)) ? String(c) : 'העברה בנקאית');
function cardsHtml() {
  const all = S.rows.filter((r) => r.month === S.month), pl = getPlan(S.month), fc = !!pl;
  const over = (v, f) => (fc && f > 0 && v > f * 1.0001 ? ' over' : '');
  const pctOf = (v, f, share) => (fc ? (f > 0 ? Math.round(v / f * 100) + '%' : '—') : Math.round(share) + '%');
  const barW = (v, f, share) => (fc ? (f > 0 ? Math.min(100, v / f * 100) : (v > 0 ? 100 : 0)) : share);
  const filt = !!(S.q || S.cat);
  const txOf = (x) => {
    let rs = all.filter((r) => r.account === x.a && cg(r.card) === String(x.c));
    if (S.cat) rs = rs.filter((r) => r.category === S.cat);
    if (S.q) rs = rs.filter((r) => (r.merchant + ' ' + r.category + ' ' + r.card).toLowerCase().includes(S.q.toLowerCase()));
    return rs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.amount - a.amount));
  };
  const cm = new Map(); all.forEach((r) => { const k = r.account + '|' + cg(r.card); const o = cm.get(k) || {a: r.account, c: cg(r.card), v: 0, n: 0}; o.v += eff(r); o.n += 1; cm.set(k, o); });
  (pl ? pl.items : []).forEach((i) => { const k = i.a + '|' + cg(i.d); if (!cm.has(k)) cm.set(k, {a: i.a, c: cg(i.d), v: 0, n: 0}); });
  const isNum = (c) => /^\d+$/.test(String(c));
  const clAll = [...cm.values()];
  const cl = clAll.filter((x) => !filt || txOf(x).length).sort((x, z) => (x.a < z.a ? -1 : x.a > z.a ? 1 : (isNum(x.c) !== isNum(z.c) ? (isNum(x.c) ? -1 : 1) : (x.c < z.c ? -1 : 1))));
  const cmax = Math.max(1, ...cl.map((x) => x.v));
  let cardHtml = '';
  cl.forEach((x, i) => {
    if (!filt && (i === 0 || cl[i - 1].a !== x.a)) { const av = clAll.filter((z) => z.a === x.a).reduce((s, z) => s + z.v, 0), af = pl ? pl.items.filter((t) => t.a === x.a).reduce((t, it) => t + it.x, 0) : 0; cardHtml += '<div class="grp static acc" style="margin-top:1.6rem;border-radius:.6rem;padding:.7rem .7rem;background:' + acol(x.a) + '22;border-inline-start:6px solid ' + acol(x.a) + '"><span class="gn">חשבון בנק ' + x.a + '</span><span class="num">' + money(av) + '</span>' + fcSpan(af) + '<span class="pct num' + over(av, af) + '">' + pctOf(av, af, 0) + '</span></div>'; }
    const key = 'c:' + x.a + '|' + x.c, mine = txOf(x), op = filt || S.open.has(key);
    const f = !filt && pl ? pl.items.filter((t) => t.a === x.a && cg(t.d) === String(x.c)).reduce((t, it) => t + it.x, 0) : 0;
    if (filt) { x.v = mine.reduce((t, r) => t + eff(r), 0); x.n = mine.length; }
    cardHtml += '<button class="catrow" data-act="grp" data-v="' + esc(key) + '"><div class="catline"><span class="car">' + (op ? '▾' : '◂') + '</span>' + (filt ? '' : '<span class="dot" style="background:' + acol(x.a) + '"></span>') + '<span class="cn"' + (filt ? ' style="font-weight:700"' : '') + '>' + esc(cardLabel(x.c)) + '</span><span class="num"' + (filt ? ' style="font-weight:700"' : '') + '>' + money(x.v) + '</span>' + fcSpan(f) + '<span class="pct num' + over(x.v, f) + '">' + (fc && !filt ? pctOf(x.v, f, 0) : '') + '</span></div>' + (filt ? '' : '<div class="track"><b style="width:' + barW(x.v, f, Math.max(2, x.v / cmax * 100)) + '%;background:' + (over(x.v, f) ? 'var(--bad)' : acol(x.a)) + '"></b></div>') + '</button>' + (op ? mine.map((r) => '<button class="mrow" data-act="edit" data-v="' + esc(r.id) + '"><span class="d num">' + dm(r.date) + '</span><span class="t">' + esc(r.merchant) + '<small>' + esc(r.category) + '</small></span><span class="v num">' + money2(eff(r)) + (r.net !== '' ? '<small>מקור ' + money2(r.amount) + '</small>' : '') + '</span></button>').join('') : '');
  });
  return cardHtml || '<p class="note">אין עסקאות בחודש הזה.</p>';
}
function txView() {
  const all = S.rows.filter((r) => r.month === S.month), pl = getPlan(S.month);
  return monthBar() + '<section class="card"><h2>עסקאות לפי כרטיס</h2>' +
    '<input id="q" type="search" placeholder="חיפוש בית עסק…" value="' + esc(S.q) + '">' +
    (S.cat ? '<button class="ghost" data-act="backsum">→ חזרה להוצאות</button><button class="pill" data-act="clearcat">' + esc(S.cat) + ' ✕</button>' : '') +
    '<p class="note">לחיצה על כרטיס פותחת את העסקאות שלו, מהחדשה לישנה' + (pl ? ' · בסוגריים: הצפי · האחוז והפס: ההוצאה בפועל מתוך הצפי' : '') + '</p>' + cardsHtml() + '</section>';
}
function qHtml() {
  const q = S.qs[0]; if (!q) return '';
  const head = '<div class="note">שאלה 1 מתוך ' + S.qs.length + '</div>';
  if (q.kind === 'usd') {
    const sh = q.rate ? c2(q.usd * Number(q.rate)) : 0;
    return '<section class="card q">' + head + '<div class="note">חיוב בדולרים</div><div class="qm">' + esc(q.row.merchant) + '</div><div class="note">' + dm(q.row.date) + ' · ' + esc(cardLabel(q.row.card)) + ' · <span class="num">' + q.usd + '$</span></div>' +
      '<label>שער הדולר ליום הרכישה' + (q.rateNote ? ' (' + esc(q.rateNote) + ')' : '') + '<input id="q-rate" type="number" step="0.001" inputmode="decimal" value="' + esc(q.rate) + '"></label><div class="note" id="q-sh">' + (sh ? 'בשקלים: ' + money2(sh) : '') + '</div>' +
      '<label>סוג הוצאה<select id="q-cat">' + catOptions(q.cat) + '</select></label><button class="primary" data-act="qsave">שמירה</button><button class="ghost" data-act="qskip">דילוג</button>' + (S.msg ? '<div class="note badmsg">' + esc(S.msg) + '</div>' : '') + '</section>';
  }
  const why = {bit: 'העברת BIT / PAYBOX. על מה זה היה?', unknown: 'בית עסק שלא מוכר. לאיזה סוג הוצאה לשייך?', big: 'חיוב גבוה או חריג. לאשר סוג, ולבדוק אם חלק יוחזר'}[q.reason];
  return '<section class="card q">' + head + '<div class="note">' + why + '</div><div class="qm">' + esc(q.row.merchant) + '</div><div class="note">' + dm(q.row.date) + ' · ' + esc(cardLabel(q.row.card)) + ' · <span class="num">' + money2(q.row.amount) + '</span></div>' +
    '<label>סוג הוצאה<select id="q-cat">' + catOptions(q.cat) + '</select></label><label>אם הוחזר חלק: סכום נטו (לא חובה)<input id="q-net" type="number" step="0.01" inputmode="decimal" value="' + esc(q.net) + '"></label>' +
    '<button class="primary" data-act="qsave">שמירה</button><button class="ghost" data-act="qzero">הוחזר במלואו / לא להוציא (0 ₪)</button><button class="ghost" data-act="qskip">דילוג (יישאל שוב בהעלאה הבאה)</button>' + (S.msg ? '<div class="note badmsg">' + esc(S.msg) + '</div>' : '') + '</section>';
}
function addView() {
  if (!canEdit()) return '<section class="card"><h2>הזנת הוצאות</h2><p class="note">בגרסת הצפייה אי אפשר להעלות קבצים או להזין הוצאות.</p></section>';
  return '<section class="card"><h2>העלאת דפי פירוט</h2><label class="primary upbtn">בחירת קבצי PDF<input id="files" type="file" accept="application/pdf,.pdf" multiple hidden></label>' +
    '<p class="note">אפשר גם לשתף PDF ישירות לאפליקציה מתפריט "שתף" בטלפון.</p>' + (S.busy ? '<p class="note">קורא את הקבצים…</p>' : '') +
    S.log.map((l) => '<p class="note ' + (l.ok ? 'okmsg' : 'badmsg') + '">' + (l.ok ? '✓ ' : '✗ ') + esc(l.t) + '</p>').join('') + '</section>' + qHtml() +
    '<section class="card"><h2>הוצאה ידנית</h2><p class="note">מזומן, הוראת קבע, העברה ועוד</p><form id="mf" class="form"><label>תאריך<input name="date" type="date" value="' + todayISO() + '" max="' + todayISO() + '" required></label><label>סכום (₪)<input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" required></label><label>מקור<input name="source" type="text" list="srcs" placeholder="מזומן" required></label><datalist id="srcs"><option>מזומן<option>הוראת קבע<option>העברה בנקאית' + accts().map((a) => '<option>חשבון בנק ' + a).join('') + '</datalist><label>סוג הוצאה<select name="cat" required>' + catOptions('') + '</select></label><label>חשבון בנק<select name="acct">' + accts().map((a) => '<option>' + a + '</option>').join('') + '</select></label><label>הערה (לא חובה)<input name="note" type="text"></label><button class="primary">הוספת הוצאה</button></form>' + (S.msg ? '<p class="note ' + (S.msg[0] === '✓' ? 'okmsg' : 'badmsg') + '">' + esc(S.msg) + '</p>' : '') + '</section>';
}
function pieHtml() {
  const rows = S.rows.filter((r) => r.month === S.month), cm = new Map();
  rows.forEach((r) => cm.set(r.category, (cm.get(r.category) || 0) + eff(r)));
  let l = [...cm].filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const tot = l.reduce((s, x) => s + x[1], 0);
  if (!tot) return '<section class="card"><h2>פילוג הוצאות ב' + mlabel(S.month) + '</h2><p class="note">אין הוצאות בחודש הזה.</p></section>';
  if (l.length > 9) { const o = l.slice(8).reduce((s, x) => s + x[1], 0); l = l.slice(0, 8).concat([['אחר', o]]); }
  let a0 = -Math.PI / 2, paths = '';
  const pc = (x) => (x[0] === 'אחר' ? '#98a2b3' : PAL[l.indexOf(x) % PAL.length]);
  l.forEach((x) => {
    const f = x[1] / tot, a1 = a0 + f * 2 * Math.PI, col = pc(x);
    if (f > 0.9999) paths += '<circle cx="100" cy="100" r="90" fill="' + col + '"/>';
    else paths += '<path d="M100 100 L' + (100 + 90 * Math.cos(a0)) + ' ' + (100 + 90 * Math.sin(a0)) + ' A90 90 0 ' + (f > 0.5 ? 1 : 0) + ' 1 ' + (100 + 90 * Math.cos(a1)) + ' ' + (100 + 90 * Math.sin(a1)) + ' Z" fill="' + col + '" stroke="var(--panel)" stroke-width="2"/>';
    a0 = a1;
  });
  const leg = l.map((x) => '<div class="catline" style="padding:.3rem 0"><span class="dot" style="background:' + pc(x) + '"></span><span class="cn">' + esc(x[0]) + '</span><span class="num">' + money(x[1]) + '</span><span class="pct num">' + Math.round(x[1] / tot * 100) + '%</span></div>').join('');
  return '<section class="card"><h2>פילוג הוצאות ב' + mlabel(S.month) + '</h2><svg viewBox="0 0 200 200" role="img" aria-label="פילוג הוצאות" style="width:min(70%,260px);align-self:center">' + paths + '</svg>' + leg + '<p class="note">סה"כ ' + money(tot) + '</p></section>';
}
function cmpView() {
  const ms = months().filter((m) => S.rows.some((r) => r.month === m) || m === curYM());
  const tot = (m, a) => S.rows.filter((r) => r.month === m && (!a || r.account === a)).reduce((s, r) => s + eff(r), 0);
  const W = 340, H = 220, top = 22, bot = 36, bw = Math.min(46, (W - 12) / ms.length * 0.7), step = (W - 12) / ms.length;
  const mx = Math.max(1, ...ms.map((m) => tot(m)));
  const y = (v) => H - bot - (H - bot - top) * v / mx;
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="הוצאות לפי חודש" style="width:100%;direction:ltr"><line x1="0" x2="' + W + '" y1="' + (H - bot) + '" y2="' + (H - bot) + '" stroke="var(--line)"/>';
  ms.forEach((m, i) => {
    const x = 6 + i * step + (step - bw) / 2, sel = m === S.month, vs = accts().map((a) => tot(m, a)), sum = vs.reduce((t, v) => t + v, 0);
    let acc = 0, rects = '';
    vs.forEach((v, k) => { rects += '<rect x="' + x + '" y="' + y(acc + v) + '" width="' + bw + '" height="' + Math.max(0, y(acc) - y(acc + v)) + '" rx="3" fill="' + AC[k % AC.length] + '"/>'; acc += v; });
    svg += '<g data-act="month2" data-v="' + m + '" style="cursor:pointer">' + rects + '<text x="' + (x + bw / 2) + '" y="' + (y(sum) - 5) + '" text-anchor="middle" font-size="10" font-weight="' + (sel ? 700 : 400) + '" fill="currentColor">' + nf.format(Math.round(sum)) + '</text><text x="' + (x + bw / 2) + '" y="' + (H - bot + 15) + '" text-anchor="middle" font-size="11" font-weight="' + (sel ? 700 : 400) + '" fill="currentColor">' + MONTHS[+m.slice(5) - 1].slice(0, 4) + ' ' + m.slice(2, 4) + '</text>' + (sel ? '<rect x="' + x + '" y="' + (H - 6) + '" width="' + bw + '" height="3" rx="1.5" fill="currentColor"/>' : '') + '</g>';
  });
  svg += '</svg>';
  const n = 2, endM = S.month >= curYM() ? prevMonthOf(S.month) : S.month, idx = ms.indexOf(endM), cols = ms.slice(Math.max(0, idx - n + 1), idx + 1);
  const cs = new Map();
  S.rows.filter((r) => cols.includes(r.month)).forEach((r) => { const o = cs.get(r.category) || {}; o[r.month] = (o[r.month] || 0) + eff(r); cs.set(r.category, o); });
  const lastM = cols[cols.length - 1], prevM = cols[cols.length - 2];
  const pl = getPlan(S.month), pm = {}; (pl ? pl.items : []).forEach((i) => { pm[i.c] = (pm[i.c] || 0) + i.x; if (!cs.has(i.c)) cs.set(i.c, {}); });
  const pcell = (v) => '<td class="num est">' + (pl ? (v ? nf.format(Math.round(v)) : '–') : '') + '</td>';
  const chg = (a, b) => { const d = a - b; return '<td class="num ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (Math.round(d) ? (d > 0 ? '▲ ' : '▼ ') + nf.format(Math.abs(Math.round(d))) : '–') + '</td>'; };
  const head = '<tr><th>סוג הוצאה</th>' + cols.map((m) => '<th class="num">' + MONTHS[+m.slice(5) - 1].slice(0, 3) + ' ' + m.slice(2, 4) + '</th>').join('') + (prevM ? '<th class="num">שינוי</th>' : '') + '<th class="num est">צפי</th></tr>';
  const gm = new Map(); [...cs].forEach(([c, o]) => { const g = gOf(c); if (!gm.has(g)) gm.set(g, []); gm.get(g).push({c, o}); });
  const gorder = GROUPS.map((g) => g[0]);
  let body = '';
  [...gm].sort((a, b) => ((gorder.indexOf(a[0]) + 99) % 99) - ((gorder.indexOf(b[0]) + 99) % 99)).forEach(([g, items]) => {
    const gs = (m) => items.reduce((t, x) => t + (x.o[m] || 0), 0), op = S.open.has('g:' + g);
    body += '<tr class="gr" data-act="grp" data-v="g:' + esc(g) + '"><td>' + (op ? '▾ ' : '◂ ') + esc(g) + '</td>' + cols.map((m) => '<td class="num">' + (gs(m) ? nf.format(Math.round(gs(m))) : '–') + '</td>').join('') + (prevM ? chg(gs(lastM), gs(prevM)) : '') + pcell(items.reduce((t, x) => t + (pm[x.c] || 0), 0)) + '</tr>';
    if (op) items.sort((a, b) => (b.o[lastM] || 0) - (a.o[lastM] || 0)).forEach((l) => { body += '<tr><td class="sub">' + esc(l.c) + '</td>' + cols.map((m) => '<td class="num">' + (l.o[m] ? nf.format(Math.round(l.o[m])) : '–') + '</td>').join('') + (prevM ? chg(l.o[lastM] || 0, l.o[prevM] || 0) : '') + pcell(pm[l.c] || 0) + '</tr>'; });
  });
  const foot = '<tr class="tot"><td>סה"כ</td>' + cols.map((m) => '<td class="num">' + nf.format(Math.round(tot(m))) + '</td>').join('') + (prevM ? '<td class="num">' + (tot(lastM) - tot(prevM) ? (tot(lastM) > tot(prevM) ? '▲ ' : '▼ ') + nf.format(Math.abs(Math.round(tot(lastM) - tot(prevM)))) : '–') + '</td>' : '') + pcell(pl ? pl.total : 0) + '</tr>';
  return monthBar() + pieHtml() + '<section class="card"><h2>הוצאות לפי חודש</h2><div class="legend">' + accts().map((a, k) => '<span><i style="background:' + AC[k % AC.length] + '"></i>חשבון ' + a + '</span>').join('') + '</div>' + svg + '<p class="note">לחיצה על עמודה בוחרת את החודש להשוואה.</p></section>' +
    '<section class="card"><h2>השוואה לפי סוג הוצאה</h2><p class="note">שני החודשים המלאים האחרונים (עד ' + mlabel(endM) + '), והצפי ל' + mlabel(S.month) + '. הסכומים בשקלים.</p><div class="scroll"><table class="cmp">' + head + body + foot + '</table></div></section>';
}
const FONTS = {heebo: ['Heebo', 'Heebo'], assistant: ['Assistant', 'Assistant'], rubik: ['Rubik', 'Rubik'], system: ['גופן המערכת', 'system-ui'], serif: ['עם סריפים', 'Frank Ruhl Libre']};
const SIZES = [[14, 'קטן'], [16, 'רגיל'], [18, 'גדול'], [20, 'גדול מאוד']];
function applyPref() {
  const f = FONTS[S.pref.ff] || FONTS.heebo, r = document.documentElement;
  r.style.setProperty('--ff', "'" + f[1] + "', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"); r.style.fontSize = S.pref.fs + 'px';
}
function planSettings() {
  if (!canEdit()) return '';
  if (!S.plan) return '<section class="card"><h2>צפי חודשי</h2><p class="note">הצפי ייווצר אוטומטית אחרי טעינת הנתונים.</p></section>';
  if (!S.open.has('__ps')) return '<section class="card"><button class="ghost" data-act="grp" data-v="__ps" style="justify-content:space-between"><b>צפי חודשי · עדכון</b><span>◂</span></button></section>';
  const sums = new Map(), kk = new Map(); S.plan.base.forEach((i) => { sums.set(i.c, (sums.get(i.c) || 0) + i.x); if (!kk.has(i.c)) kk.set(i.c, i); });
  const CY = [['m', 'חודשי'], ['b', 'דו-חודשי'], ['y', 'שנתי']];
  const rows = [...sums].sort((a, b) => b[1] - a[1]).map(([c, v]) => { const it = kk.get(c), cy = it.k === 'b' || it.k === 'y' ? it.k : 'm';
    return '<div style="border-top:1px solid var(--grid);padding:.5rem 0"><label style="flex-direction:row;align-items:center;gap:.6rem"><span style="flex:1;color:var(--fg);font-size:.9rem">' + esc(c) + '</span><input class="pe" data-c="' + esc(c) + '" data-o="' + v + '" type="number" inputmode="numeric" value="' + v + '" style="width:6.5rem"></label>' +
      '<div style="display:flex;gap:.5rem;margin-top:.35rem;align-items:center"><span class="note" style="flex:1;margin:0">מחזור חיוב</span><select class="pc" data-c="' + esc(c) + '" data-o="' + cy + '">' + CY.map((o) => '<option value="' + o[0] + '"' + (o[0] === cy ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>' +
      (cy === 'y' ? '<select class="pm" data-c="' + esc(c) + '" data-o="' + it.mo + '">' + MONTHS.map((n, k) => '<option value="' + (k + 1) + '"' + (k + 1 === it.mo ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>' : '') + '</div></div>'; }).join('');
  return '<section class="card"><button class="ghost" data-act="grp" data-v="__ps" style="justify-content:space-between"><b>צפי חודשי · עדכון</b><span>▾</span></button><p class="note">הצפי לכל סוג הוצאה, לפי סכום לחיוב ומחזור חיוב (חודשי, דו-חודשי או שנתי). שינוי סכום חל מהחודש הנוכחי. שינוי מחזור חל גם על חודשים שעברו.</p>' + rows +
    '<button class="primary" data-act="plansave">שמירת השינויים</button>' + (S.msg && S.msgK === 'save' ? '<p class="note okmsg" style="font-size:1rem;font-weight:700">' + esc(S.msg) + '</p>' : '') +
    '<h2 style="margin-top:.6rem">הוספת צפי לסוג הוצאה</h2><label>סוג הוצאה<select id="pa-c">' + catOptions('') + '</select></label><label>סכום לחיוב (₪)<input id="pa-v" type="number" inputmode="numeric"></label><label>מחזור חיוב<select id="pa-k"><option value="m">חודשי</option><option value="b">דו-חודשי</option><option value="y">שנתי</option></select></label><button class="ghost" data-act="planadd">הוספה</button>' +
    '<button class="ghost" data-act="planrebuild">' + (S.rb ? 'לחץ שוב לאישור: בניית צפי חדש מהנתונים' : 'בניית הצפי מחדש מהנתונים') + '</button>' + (S.rb ? '<p class="note badmsg">זה מוחק את הצפי הנוכחי ואת הצפי ששמור לחודשים שעברו, ובונה אותם מחדש.</p>' : '') + (S.msg && S.msgK !== 'save' ? '<p class="note okmsg">' + esc(S.msg) + '</p>' : '') + '</section>';
}
function setView() {
  const edit = canEdit();
  return planSettings() + '<section class="card"><h2>דוח</h2><button class="primary" data-act="export">ייצוא לאקסל</button></section>' +
    (edit && !S.cfg.local ? '<section class="card"><h2>שיתוף לצפייה</h2><p class="note">קישור שפותח את האפליקציה בקריאה בלבד, בלי חשבון Claude.</p><button class="ghost" data-act="sharelink">העתקת קישור צפייה</button>' + (S.msg ? '<p class="note okmsg">' + esc(S.msg) + '</p>' : '') + '</section>' +
      '<section class="card"><h2>ייבוא נתונים קיימים</h2><p class="note">קובץ seed.json. מייבאים פעם אחת בלבד.</p><label class="ghost upbtn">בחירת קובץ ייבוא<input id="seed" type="file" accept=".json,application/json,text/plain,*/*" hidden></label>' + (S.msg ? '<p class="note ' + (S.msg[0] === '✓' ? 'okmsg' : 'badmsg') + '">' + esc(S.msg) + '</p>' : '') + '</section>' : '') +
    (S.open.has('__font') ? '<section class="card"><button class="ghost" data-act="grp" data-v="__font" style="justify-content:space-between"><b>גופן</b><span>▾</span></button><label>סוג גופן<div class="seg wrap">' + Object.entries(FONTS).map(([k, v]) => '<button data-act="ff" data-v="' + k + '" aria-pressed="' + (S.pref.ff === k) + '" style="font-family:\'' + v[1] + '\'">' + v[0] + '</button>').join('') + '</div></label><label>גודל טקסט<div class="seg">' + SIZES.map((z) => '<button data-act="fs" data-v="' + z[0] + '" aria-pressed="' + (S.pref.fs === z[0]) + '">' + z[1] + '</button>').join('') + '</div></label><p class="note">ההעדפות נשמרות במכשיר הזה.</p></section>' : '<section class="card"><button class="ghost" data-act="grp" data-v="__font" style="justify-content:space-between"><b>גופן</b><span>◂</span></button></section>') +
    '<section class="card"><h2>חיבור</h2><p class="note">גרסת האפליקציה: ' + VERSION + '</p><p class="note">' + (S.err ? esc(S.err) : (edit ? 'מחובר במצב עריכה.' : 'מחובר במצב צפייה.')) + '</p><button class="ghost" data-act="logout">התנתקות / הגדרה מחדש</button></section>';
}
function setupView() {
  return '<section class="card"><h1>הוצאות המשפחה</h1><p class="note">הדביקו את כתובת השרת וקוד הגישה, או פתחו קישור שיתוף שקיבלתם.</p><form id="cf" class="form"><label>כתובת השרת (Apps Script)<input name="url" type="url" required></label><label>קוד עריכה (או קוד צפייה)<input name="token" type="password" required></label><label>קוד צפייה לשיתוף (לא חובה)<input name="vt" type="password"></label><button class="primary">חיבור</button></form></section><section class="card"><h2>בלי שרת</h2><p class="note">להתחלה מהירה: הנתונים נשמרים רק במכשיר הזה, בלי שיתוף עם מכשיר אחר.</p><button class="ghost" data-act="local">שימוש במכשיר הזה בלבד</button></section>';
}
function render() {
  const app = $('app'), nav = $('nav'), sy = window.scrollY;
  if (!S.cfg) {
    app.innerHTML = setupView(); nav.innerHTML = '';
    const f0 = $('cf');
    if (f0) f0.onsubmit = (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f0)); S.cfg = {url: d.url.trim(), token: d.token.trim(), viewToken: (d.vt || '').trim()}; localStorage.setItem('cfg', JSON.stringify(S.cfg)); S.err = ''; render(); refresh(); };
    return;
  }
  if (!S.month) S.month = curYM();
  const v = {sum: sumView, tx: txView, add: addView, cmp: cmpView, set: setView}[S.tab]();
  app.innerHTML = '<h1>הוצאות המשפחה</h1>' + (S.err ? '<p class="note badmsg">' + esc(S.err) + '</p>' : '') + (S.loaded ? v : '<p class="note">טוען…</p>');
  nav.innerHTML = [['sum', '📊', 'סיכום'], ['tx', '🧾', 'עסקאות'], ['cmp', '📈', 'השוואה'], ['add', '➕', 'הזנה' + (S.qs.length ? ' (' + S.qs.length + ')' : '')], ['set', '⚙️', 'הגדרות']].map((t) => '<button data-act="tab" data-v="' + t[0] + '" aria-pressed="' + (S.tab === t[0]) + '"><span>' + t[1] + '</span>' + t[2] + '</button>').join('');
  window.scrollTo(0, S.restoreY != null ? S.restoreY : sy);
  const on = document.querySelector('#monthbar .chip[aria-pressed=true]'); if (on && on.scrollIntoView) on.scrollIntoView({inline: 'center', block: 'nearest'});
  window.scrollTo(0, S.restoreY != null ? S.restoreY : sy); S.restoreY = null;
  const m = $('modal');
  if (S.modal) {
    const r = S.rows.find((x) => x.id === S.modal), ed = canEdit();
    m.innerHTML = r ? '<div class="sheet" data-act="closem"><div onclick="event.stopPropagation()"><h2>' + esc(r.merchant) + '</h2><div class="note">' + dm(r.date) + ' · ' + esc(cardLabel(r.card)) + ' · מקור ' + money2(r.amount) + '</div>' +
      (ed ? '<label>סוג הוצאה<select id="m-cat">' + catOptions(r.category) + '</select></label><label>סכום נטו אחרי החזר (ריק = הסכום המלא)<input id="m-net" type="number" step="0.01" inputmode="decimal" value="' + (r.net === '' ? '' : r.net) + '"></label><button class="primary" data-act="msave">שמירה</button>' + (r.kind === 'manual' ? '<button class="ghost" data-act="mdel">מחיקת ההוצאה</button>' : '') : '<div class="note">' + esc(r.category) + '</div>') +
      '<button class="ghost" data-act="closem">סגירה</button></div></div>' : '';
  } else m.innerHTML = '';
  const f = $('files'); if (f) f.onchange = async () => { const fs = []; for (const x of f.files) fs.push({name: x.name, buf: await x.arrayBuffer()}); f.value = ''; if (fs.length) processFiles(fs).catch(() => { S.busy = false; S.log = [{ok: false, t: 'הקריאה נכשלה. נסו שוב.'}]; render(); }); };
  const sd = $('seed'); if (sd) sd.onchange = async () => { const t = await sd.files[0].text(); try { const rows = JSON.parse(t); for (let i = 0; i < rows.length; i += 150) await save(rows.slice(i, i + 150)); await refresh(); S.msg = '✓ יובאו ' + rows.length + ' שורות'; } catch (e) { S.msg = 'הייבוא נכשל: ' + (e && e.message ? e.message : ''); } render(); };
  const rt = $('q-rate'); if (rt) rt.oninput = () => { S.qs[0].rate = rt.value; const sh = $('q-sh'); if (sh) sh.textContent = rt.value ? 'בשקלים: ' + money2(c2(S.qs[0].usd * Number(rt.value))) : ''; };
  const qc = $('q-cat'); if (qc) qc.onchange = () => { S.qs[0].cat = qc.value; };
  const qn = $('q-net'); if (qn) qn.oninput = () => { S.qs[0].net = qn.value; };
  const pv = $('pq-v'); if (pv) pv.oninput = () => { S.pqv[pv.dataset.c] = pv.value; };
  const qq = $('q'); if (qq) qq.onchange = () => { S.q = qq.value.trim(); render(); };
  const mf = $('mf'); if (mf) mf.onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(mf)), amt = c2(Number(d.amount));
    if (!d.date || !(amt > 0) || !d.source.trim() || /^\d+$/.test(d.source.trim()) || !d.cat) { S.msg = 'צריך למלא תאריך, סכום, מקור וסוג הוצאה.'; render(); return; }
    try { await save([{id: hash('man|' + Date.now() + '|' + Math.random()), card: d.source.trim(), account: d.acct, date: d.date, month: d.date.slice(0, 7), merchant: d.note || d.source.trim(), category: d.cat, amount: amt, net: '', bill: '', kind: 'manual', note: d.note}]); S.msg = '✓ ההוצאה נוספה'; S.month = d.date.slice(0, 7); } catch (er) { S.msg = 'לא נשמר'; }
    render();
  };
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'tab') { S.tab = v; S.msg = ''; S.rb = false; window.scrollTo(0, 0); }
  else if (a === 'month' || a === 'month2') S.month = v;
  else if (a === 'acct') S.acct = v;
  else if (a === 'grp') { if (S.open.has(v)) S.open.delete(v); else S.open.add(v); }
  else if (a === 'cat') { S.backY = window.scrollY; S.cat = v; S.tab = 'tx'; window.scrollTo(0, 0); }
  else if (a === 'clearcat') S.cat = '';
  else if (a === 'backsum') { S.cat = ''; S.tab = 'sum'; S.restoreY = S.backY || 0; }
  else if (a === 'ff') { S.pref.ff = v; localStorage.setItem('pref', JSON.stringify(S.pref)); applyPref(); }
  else if (a === 'fs') { S.pref.fs = Number(v); localStorage.setItem('pref', JSON.stringify(S.pref)); applyPref(); }
  else if (a === 'edit') S.modal = v;
  else if (a === 'closem') S.modal = null;
  else if (a === 'msave') { const r = S.rows.find((x) => x.id === S.modal), n = $('m-net').value; try { await save([Object.assign({}, r, {category: $('m-cat').value || r.category, net: n === '' ? '' : c2(Number(n))})]); S.modal = null; toast('✓ נשמר'); } catch (er) { S.err = 'לא נשמר. בדקו חיבור והרשאה.'; } }
  else if (a === 'mdel') { try { await api('delete', {ids: [S.modal]}); S.rows = S.rows.filter((x) => x.id !== S.modal); localStorage.setItem('rows', JSON.stringify(S.rows)); S.modal = null; toast('✓ נמחק'); } catch (er) { S.err = 'המחיקה נכשלה.'; } }
  else if (a === 'qsave') { const q = S.qs[0]; if (q) { if (!q.cat) { S.msg = 'צריך לבחור סוג הוצאה.'; } else if (q.kind === 'usd' && !(Number(q.rate) > 0)) { S.msg = 'צריך להזין שער דולר.'; } else { const n = q.net === '' || q.net === undefined ? null : c2(Number(q.net)); if (n !== null && !(n >= 0)) S.msg = 'סכום נטו לא תקין.'; else { await answer(q, q.cat, n); return; } } } }
  else if (a === 'qzero') { const q = S.qs[0]; if (q && !q.cat) S.msg = 'בחרו סוג הוצאה (גם להוצאה שלא נספרת).'; else if (q) { await answer(q, q.cat, 0); return; } }
  else if (a === 'pqyes') { const q = planQuestions().find((x) => x.c === v), n = Number($('pq-v').value); if (q && n >= 0) { applyEstimate(v, n); S.plan.asked[v] = q.m1; savePlan(); toast('✓ הצפי עודכן'); } }
  else if (a === 'pqno') { const q = planQuestions().find((x) => x.c === v); if (q) { S.plan.asked[v] = q.m1; savePlan(); } }
  else if (a === 'plansave') { let n = 0; document.querySelectorAll('.pc').forEach((el) => { const pm = document.querySelector('.pm[data-c="' + CSS.escape(el.dataset.c) + '"]'); const mo = pm ? Number(pm.value) : 0; if (el.value !== el.dataset.o || (pm && String(mo) !== pm.dataset.o)) { setCycle(el.dataset.c, el.value, el.value === 'y' && pm ? mo : 0); n++; } }); document.querySelectorAll('.pe').forEach((el) => { const x = Number(el.value); if (el.value !== '' && x >= 0 && x !== Number(el.dataset.o)) { applyEstimate(el.dataset.c, x); n++; } }); if (n) savePlan(); if (n) toast('✓ נשמר'); S.msgK = 'save'; S.msg = n ? '✓ נשמר (' + n + ' שינויים)' : 'לא היו שינויים לשמירה'; setTimeout(() => { if (S.msgK === 'save') { S.msg = ''; render(); } }, 4000); }
  else if (a === 'planadd') { S.msgK = 'add'; const c = $('pa-c').value, x = Number($('pa-v').value); if (c && x >= 0 && $('pa-v').value !== '') { const k = $('pa-k').value; applyEstimate(c, x); if (k !== 'm') { setCycle(c, k, 0); applyEstimate(c, x); } savePlan(); S.msg = '✓ נוסף צפי ל' + c; toast('✓ נוסף'); } else S.msg = 'צריך לבחור סוג הוצאה ולהזין סכום'; }
  else if (a === 'planrebuild') { S.msgK = 'rb'; if (!S.rb) S.rb = true; else { S.rb = false; S.plan = null; ensurePlan(); S.msg = '✓ הצפי נבנה מחדש'; } }
  else if (a === 'qskip') { S.qs.shift(); S.msg = ''; }
  else if (a === 'export') exportXlsx();
  else if (a === 'sharelink') { try { await navigator.clipboard.writeText(location.origin + location.pathname + '#u=' + encodeURIComponent(S.cfg.url) + '&t=' + encodeURIComponent(S.cfg.viewToken || '')); S.msg = '✓ הקישור הועתק'; } catch (er) { S.msg = 'לא הצלחתי להעתיק'; } }
  else if (a === 'local') { S.cfg = {local: true, url: '', token: ''}; localStorage.setItem('cfg', JSON.stringify(S.cfg)); S.err = ''; render(); refresh(); return; }
  else if (a === 'logout') { localStorage.removeItem('cfg'); localStorage.removeItem('rows'); S.cfg = null; S.rows = []; S.loaded = false; }
  render();
});
(function () {
  const m = /[#&]u=([^&]+)&t=([^&]+)/.exec(location.hash);
  if (m) { S.cfg = {url: decodeURIComponent(m[1]), token: decodeURIComponent(m[2])}; localStorage.setItem('cfg', JSON.stringify(S.cfg)); history.replaceState(null, '', location.pathname); }
})();
applyPref();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render(); refresh().then(takeShared);
