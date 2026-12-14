# Line of Credit Portal

Servicing platform for revolving lines of credit and merchant cash advances:
lender (admin) side, customer portal, syndicator portal and broker portal.

## What's here

- `prototype/index.html` — the working single-file demo that defines the
  screens, wording and payment math. It runs in any browser with made-up
  sample data stored in that browser only. Open the file to try it.

## Production build (next)

The hosted version will replace the demo's browser storage with a shared
database, real logins with two-factor sign-in and staff roles, and an audit
log of every change. The demo's calculation engine is the reference the
production code is tested against.

Never commit real customer data, bank details or keys to this repository.
