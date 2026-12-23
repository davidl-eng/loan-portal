// Renders a draw confirmation (built by lib/drawconfirm.mjs, or a saved copy of one). No hooks: works on the server and in the browser.
export default function DrawConfirmDoc({ d, signed }) {
  if (!d) return null;
  const cell = { padding: '5px 8px', borderBottom: '1px solid var(--line)', verticalAlign: 'top' };
  return (<div className="confirm-doc" style={{ fontSize: 13.5, lineHeight: 1.45 }}>
    <div style={{ textAlign: 'center', marginBottom: 10 }}>{d.heading.map((h, i) => <div key={i} style={{ fontWeight: i < 3 ? 700 : 400, fontSize: i === 0 ? 15 : 13.5 }}>{h}</div>)}</div>
    <p>{d.intro}</p>
    {d.parts.map((p) => <div key={p.h} style={{ marginTop: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>{p.h}</div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>{p.rows.map(([l, v]) => <tr key={l}><td style={{ ...cell, width: '58%' }}>{l}</td><td style={{ ...cell, fontWeight: 600 }}>{v || '—'}</td></tr>)}</tbody></table>
      {p.after && <p style={{ marginTop: 8 }}>{p.after}</p>}</div>)}
    {d.ackTitle && <div style={{ fontWeight: 700, marginTop: 14 }}>{d.ackTitle}</div>}
    {d.ack.map(([h, t], i) => <p key={i} style={{ marginTop: 6 }}>{h && <b>{h} </b>}{t}</p>)}
    {d.acceptTitle && <div style={{ fontWeight: 700, marginTop: 14 }}>{d.acceptTitle}</div>}
    {signed && <table style={{ borderCollapse: 'collapse', marginTop: 8 }}><tbody>{d.accept.map(([l, v]) => <tr key={l}><td style={{ ...cell, paddingLeft: 0 }}>{l}:</td><td style={{ ...cell, fontWeight: 600 }}>{v || '—'}</td></tr>)}</tbody></table>}
    {d.footer && <p className="sub small" style={{ marginTop: 8 }}>{d.footer}</p>}
  </div>);
}

// The record kept with an accepted confirmation: who, when, from where, and a fingerprint of the exact text.
export function AcceptanceRecord({ x }) {
  const s = x?.signed; if (!s) return null;
  return (<div className="card" style={{ marginTop: 12, fontSize: 13 }}><h3 style={{ marginTop: 0 }}>Electronic acceptance record</h3>
    <table className="tight"><tbody>
      <tr><td>Accepted by</td><td><b>{s.name}</b>{s.title ? `, ${s.title}` : ''}</td></tr>
      <tr><td>Portal login</td><td>{s.email}</td></tr>
      <tr><td>Accepted at</td><td>{new Date(s.at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'long' })}</td></tr>
      <tr><td>IP address</td><td>{s.ip || '—'}</td></tr>
      <tr><td>Browser</td><td className="small">{s.ua || '—'}</td></tr>
      <tr><td>Document fingerprint (SHA-256)</td><td className="small" style={{ wordBreak: 'break-all' }}>{s.sha256}</td></tr>
    </tbody></table></div>);
}
