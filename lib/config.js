// Public values: the project URL and the publishable key are safe in the browser.
// Access is controlled by row level security in the database, not by hiding these.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://xvaicbnyqdbkjghrlsls.supabase.co';
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_fQv9iAa34zV4rkZWOAhO1Q_aaMgEZRG';
export const COMPANY = process.env.NEXT_PUBLIC_COMPANY_NAME || 'Trueline Capital';
export const STAFF = ['owner', 'accounting', 'underwriting', 'servicing'];

// Login emails are sent from the address set in Supabase (Authentication > Emails > SMTP).
// It is a temporary Retro Capital address until the Trueline domain is set up: switch it,
// then set this to false (see LAUNCH_CHECKLIST.md).
export const TEMP_EMAIL_SENDER = false;
export const ROLE_LABELS = { owner: 'Owner', accounting: 'Accounting', underwriting: 'Underwriting', servicing: 'Servicing', customer: 'Customer', syndicator: 'Syndicator', broker: 'Broker' };
