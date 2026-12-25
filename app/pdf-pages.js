'use client';
import { useEffect, useRef, useState } from 'react';

// Draws a PDF's pages on the page itself (no browser PDF viewer, which some browsers block inside a frame).
export default function PdfPages({ url, height = 560 }) {
  const box = useRef(null), [err, setErr] = useState('');
  useEffect(() => {
    let dead = false; const el = box.current; if (!el || !url) return;
    el.innerHTML = ''; setErr('');
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await (await fetch(url)).arrayBuffer()) }).promise;
        const width = Math.max(280, el.clientWidth - 40), ratio = window.devicePixelRatio || 1;
        for (let n = 1; n <= doc.numPages && !dead; n++) {
          const page = await doc.getPage(n), v0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: (width / v0.width) * ratio });
          const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
          Object.assign(c.style, { width: '100%', maxWidth: width + 'px', height: 'auto', display: 'block', margin: '0 auto 10px', boxShadow: '0 1px 4px rgba(0,0,0,.18)', background: '#fff' });
          el.appendChild(c);
          await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        }
      } catch (e) { if (!dead) setErr(String(e.message || e)); }
    })();
    return () => { dead = true; };
  }, [url]);
  return (<div>
    {err && <div className="msg err small">The preview couldn’t be drawn ({err}). Use “Download” to open it.</div>}
    <div ref={box} style={{ height, overflowY: 'auto', overflowX: 'hidden', padding: 12, background: '#eef0f3', border: '1px solid var(--line, #ddd)', borderRadius: 6, marginTop: 6 }} />
  </div>);
}
