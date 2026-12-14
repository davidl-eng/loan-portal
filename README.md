# Trueline Capital line of credit portal

- `app/` – the web app (Next.js): staff admin at `/admin`, customer portal at `/portal`.
- `lib/engine.mjs` – the payment math (draw schedules, payment application, RTR, payoff, paydowns), ported from the tested prototype.
- `supabase/migrations/` – database tables and access rules. Staff need two-factor sign-in; customers see only their own account; bank account numbers are limited to owner and accounting; every change is written to an audit log.
- `public/prototype/index.html` – the original single-file demo (sample data only), at `/prototype/index.html`.

## Run

```
npm install
npm test        # payment math checks against the spreadsheet figures
npm run dev
```

Production runs on Vercel; the database and logins are on Supabase.
