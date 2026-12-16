'use client';
// Reads a PDF in the browser into "lines" in reading order. Filled-in form fields become "Label: value" lines
// at their position on the page, so fillable and flat applications go through the same reader.
const meaningful = (n) => n && /[a-z]{3}/i.test(n) && !/^(text|field|fill|textfield|check ?box|untitled|topmostsubform|check|chk|cb|box|radio|button|group|option)[\s_.\[\]\d-]*$/i.test(n.split('.').pop());
const tidy = (n) => n.split('.').pop().replace(/\[\d+\]/g, '').replace(/[_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();

export async function pdfLines(file) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out = []; let fields = 0;
  for (let n = 1; n <= Math.min(doc.numPages, 12); n++) {
    const page = await doc.getPage(n);
    const items = (await page.getTextContent()).items.filter((t) => t.str && t.str.trim()).map((t) => ({ x: t.transform[4], y: t.transform[5], w: t.width, s: t.str }));
    const rows = [];
    for (const it of items.sort((a, b) => b.y - a.y || a.x - b.x)) { const r = rows.find((r) => Math.abs(r.y - it.y) < 3); r ? r.items.push(it) : rows.push({ y: it.y, items: [it] }); }
    const entries = rows.map((r) => { const its = r.items.sort((a, b) => a.x - b.x); let s = ''; let end = null;
      for (const it of its) { s += end == null ? it.s : (it.x - end > 12 ? '   ' : it.x - end > 1.5 ? ' ' : '') + it.s; end = it.x + it.w; } return { y: r.y, text: s, items: its }; });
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
      entries.push({ y: yMid, text, items: [] });
    }
    for (const e of entries.sort((a, b) => b.y - a.y)) out.push(e.text);
  }
  return { lines: out, pages: doc.numPages, fields };
}
