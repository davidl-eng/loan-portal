import { redirect } from 'next/navigation';
import { staffOnly } from '../guard';

export default async function Accounting() {
  const { profile } = await staffOnly();
  if (!['owner', 'accounting'].includes(profile.role)) redirect('/admin');
  return (<div className="card" style={{ maxWidth: 760 }}>
    <h1>Accounting</h1>
    <p className="sub">Being moved over from the demo now. This tab will hold:</p>
    <ul className="sub">
      <li>Daily cash report (money in / money out by deal and by return code, for the 2:30 cut-off)</li>
      <li>Bank activity import: one spreadsheet of Deal ID + CLEARED or R-codes, posted to each deal's ledger</li>
      <li>ACH (NACHA) files for the day's debits, and bank account / voided check records</li>
      <li>Journal and GL exports to Excel</li>
    </ul>
  </div>);
}
