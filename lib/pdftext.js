'use client';
// Reads a PDF in the browser into "lines" in reading order. Filled-in form fields become "Label: value" lines
// at their position on the page, so fillable and flat applications go through the same reader.
const meaningful = (n) => n && /[a-z]{3}/i.test(n) && !/^(text|field|fill|textfield|check ?box|untitled|topmostsubform|check|chk|cb|box|radio|button|group|option)[\s_.\[\]\d-]*$/i.test(n.split('.').pop());
const tidy = (n) => n.split('.').pop().replace(/\[\d+\]/g, '').replace(/[_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();

// Joins a wrapped value ("HESTER DIVERSIFIED" / "INVESTMENTS LLC") back onto its line. Exported for tests.
export function mergeWrap(prev, row) {
  if (!row.items.length || row.items.some((t) => t.s.includes(':')) || prev.y - row.y > 16) return;
  const text = row.items.map((t) => t.s).join(' ').trim();
  if (!text || text.length > 60) return;
  const x0 = row.items[0].x;
  // candidates: pieces with a label in them ("Label: value" or "Label:" followed by a separate value piece)
  const cands = [];
  prev.items.forEach((t, k) => {
    if (!t.s.includes(':')) return;
    const own = /:\s*\S/.test(t.s); const next = prev.items[k + 1] && !prev.items[k + 1].s.includes(':') ? prev.items[k + 1] : null;
    if (own) cands.push({ target: t, d: Math.abs(t.x - x0) });                 // wraps under the label
    if (next) cands.push({ target: next, d: Math.abs(next.x - x0) });          // wraps under a separate value
  });
  const best = cands.sort((a, b) => a.d - b.d)[0];
  if (!best || best.d > 40) return;
  best.target.s = best.target.s.replace(/\s+$/, '') + ' ' + text; best.target.w += 0;
  row.items = [];
}

export async function pdfLines(file, mod, maxPages = 12) {
  const pdfjs = mod || await import('pdfjs-dist');
  if (!mod) pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out = [], rows2 = []; let fields = 0;
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n);
    const items = (await page.getTextContent()).items.filter((t) => t.str && t.str.trim()).map((t) => ({ x: t.transform[4], y: t.transform[5], w: t.width, s: t.str }));
    const rows = [];
    for (const it of items.sort((a, b) => b.y - a.y || a.x - b.x)) { const r = rows.find((r) => Math.abs(r.y - it.y) < 3); r ? r.items.push(it) : rows.push({ y: it.y, items: [it] }); }
    rows.forEach((r) => r.items.sort((a, b) => a.x - b.x));
    for (let i = 1; i < rows.length; i++) mergeWrap(rows[i - 1], rows[i]);
    const entries = rows.filter((r) => r.items.length).map((r) => { const its = r.items; let s = ''; let end = null;
      const segs = []; for (const it of its) { const gap = end == null ? null : it.x - end; s += gap == null ? it.s : (gap > 12 ? '   ' : gap > 1.5 ? ' ' : '') + it.s;
        if (gap == null || gap > 12) segs.push({ x: it.x, s: it.s }); else segs[segs.length - 1].s += (gap > 1.5 ? ' ' : '') + it.s; end = it.x + it.w; }
      return { y: r.y, text: s, segs }; });
    for (const a of await page.getAnnotations()) {
      if (a.subtype !== 'Widget' || !a.fieldName) continue;
      const [x1, y1, , y2] = a.rect; const yMid = (y1 + y2) / 2;
      const on = a.checkBox || a.radioButton ? (a.fieldValue && a.fieldValue !== 'Off' && (a.radioButton ? a.fieldValue === a.buttonValue : true)) : false;
      const val = a.checkBox || a.radioButton ? null : Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : a.fieldValue;
      if (!on && !(val && String(val).trim())) continue;
      // label: the field's own name if it reads like one, else the nearest text to its left on the same row, else just above
      let label = meaningful(a.fieldName) ? tidy(a.fieldName) : '';
      const near = (cands) => cands.sort((p, q) => q.d - p.d)[0]?.s;
      const [, , x2] = a.rect;
      if (!label && (a.checkBox || a.radioButton)) label = near(items.filter((t) => Math.abs(t.y - yMid) < 8 && t.x >= x2 - 2 && t.x - x2 < 40).map((t) => ({ s: t.s, d: -t.x })));
      if (!label) label = near(items.filter((t) => Math.abs(t.y - yMid) < Math.max(6, (y2 - y1)) && t.x + t.w <= x1 + 4).map((t) => ({ s: t.s, d: t.x + t.w })))
        || near(items.filter((t) => t.y > y2 - 2 && t.y - y2 < 26 && Math.abs(t.x - x1) < 120).map((t) => ({ s: t.s, d: -t.y })));
      if (!label) continue; label = label.replace(/[:*]+\s*$/, '').trim(); fields++;
      const text = on ? (a.radioButton ? `${label}: ${a.buttonValue}` : `Entity Type: ${label}`) : `${label}: ${String(val).replace(/\s+/g, ' ')}`;
      // checked boxes: send the box's label as a candidate entity type; the reader ignores ones that aren't one
      entries.push({ y: yMid, text, segs: [{ x: x1, s: text }] });
    }
    for (const e of entries.sort((a, b) => b.y - a.y)) { out.push(e.text); rows2.push({ segs: e.segs }); }
  }
  return { lines: out, rows: rows2, pages: doc.numPages, fields };
}
