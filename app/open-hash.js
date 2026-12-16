'use client';
import { useEffect } from 'react';
// Opens the folded section that holds the #link target (e.g. #bank, #syndication), then scrolls to it.
export default function OpenHash() {
  useEffect(() => {
    const go = () => { const id = location.hash.slice(1); const el = id && document.getElementById(id); if (!el) return;
      let d = el.closest('details'); while (d) { d.open = true; d = d.parentElement?.closest('details'); } el.scrollIntoView({ block: 'start' }); };
    go(); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go);
  }, []);
  return null;
}
