# Before the first real customer is invited

- [x] Email sender: portal@trueline.capital via Resend (trueline.capital verified; DNS on Netlify).
- [x] Publish the app at the main address (loan-portal-peach.vercel.app).
- [x] Connect a Trueline web address: https://portal.trueline.capital
- [ ] Remove the old demo at `/prototype/index.html`.
- [x] Supabase Pro plan.
- [ ] Two-factor sign-in on every Supabase, GitHub and Resend login (Vercel done).
- [x] Counsel review of the loan and MCA documents.
- [x] Live deals: only Hester (LOC-1003) moves to the portal; others stay where they are.
- [x] ACH file matches the bank's layout (12/15 file rebuilt byte for byte).

- [x] ACH settings and funder batches entered for Orange, Epic, Fantastic, Fundova, Montium.
- [x] Company IDs entered and every brand linked to its batch.
- [ ] Enter Hester's bank account, then send one small test file built by the portal to Bank United before live debits.
- [x] Morning bank reports read the bank's remittance and return reports (checked against 12/14).
- [ ] RESEND_API_KEY in Vercel so payment/paydown requests email accounting and underwriting.
- [ ] Wire and ACH instructions under Accounting -> ACH settings -> Customer payments.
- [ ] Delete test accounts LOC-1001 / LOC-1002 (or mark them closed) before launch.
