'use client';
// Changing the sort reloads the list straight away (no Search click needed).
export default function SortSelect({ value, options }) {
  return <select name="sort" defaultValue={value} aria-label="Sort deals" style={{ width: 'auto' }} onChange={(e) => e.target.form?.requestSubmit()}>
    {options.map(([k, l]) => <option key={k} value={k}>Sort: {l}</option>)}</select>;
}
