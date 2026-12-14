export const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fdate = (d) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');
export const pct = (n, dp = 2) => ((+n || 0) * 100).toFixed(dp) + '%';
// Today's date in New York, as YYYY-MM-DD (the servers run in UTC).
export const todayNY = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
