// Funding speeds and the funding schedule (times of day accounting sends the day's fundings, ET).
export const SPEEDS = {
  run: { label: 'Next funding run', long: 'Regular: include it in the next scheduled ACH funding run.' },
  now: { label: 'Fund now (ACH, this deal only)', long: 'Fund this deal by itself as soon as it\'s ready: build an ACH file for it now, don\'t wait for the next run.' },
  wire: { label: 'Rush wire', long: 'Rush: send a wire now. Don\'t put it in an ACH file. Mark it funded with the wire reference when sent.' },
};
export const parseRuns = (s) => [...new Set(String(s || '').split(/[,;\s]+/).map((t) => t.match(/^(\d{1,2}):(\d{2})$/)).filter(Boolean)
  .map((m) => `${m[1].padStart(2, '0')}:${m[2]}`).filter((t) => t >= '00:00' && t <= '23:59'))].sort();
const nyNow = (d = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, wd: p.weekday }; };
const ampm = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
// "today 2:00 pm ET" or "next business day 10:00 am ET"
export function nextRun(runsText, d = new Date()) {
  const runs = parseRuns(runsText); if (!runs.length) return 'the next funding run';
  const { hm, wd } = nyNow(d); const biz = !['Sat', 'Sun'].includes(wd);
  const t = biz && runs.find((r) => r > hm);
  return t ? `today ${ampm(t)} ET` : `next business day ${ampm(runs[0])} ET`;
}
export const runsLabel = (runsText) => parseRuns(runsText).map(ampm).join(', ') || 'none set';
