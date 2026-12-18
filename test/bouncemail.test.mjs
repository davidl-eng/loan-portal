import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoutes, splitBounces } from '../lib/bouncemail.mjs';

const rows = [
  { id: 'LOC-1001', name: 'Jordans', funder: 'Trueline', company: 'Trueline Capital', amount: 3750 },
  { id: '30412', name: 'Valley Plumbing', funder: 'Epic', company: 'Epic Advance', amount: 410 },
  { id: '30588', name: 'Sun Deli', funder: 'Orange', company: 'Orange Advance', amount: 225 },
  { id: '30601', name: 'Mesa Tire', funder: 'Epic', company: 'Epic Advance', amount: 300 }];

test('routes parse "Funder: emails" lines and skip junk', () => {
  assert.deepEqual(parseRoutes('Epic: A@x.com, b@y.com\nnot a route\nOrange:c@z.com'), [{ name: 'epic', to: ['a@x.com', 'b@y.com'] }, { name: 'orange', to: ['c@z.com'] }]);
});

test('each underwriter gets only their deals; the full list is not duplicated', () => {
  const { per } = splitBounces(rows, { full: ['acct@t.com'], accts: [{ deal_id: 'LOC-1001', underwriter_email: 'uw1@t.com' }],
    routes: parseRoutes('Epic: jordan@e.com\nOrange: acct@t.com, ora@o.com') });
  assert.deepEqual(per['uw1@t.com'].map((r) => r.id), ['LOC-1001']);
  assert.deepEqual(per['jordan@e.com'].map((r) => r.id), ['30412', '30601']);
  assert.deepEqual(per['ora@o.com'].map((r) => r.id), ['30588']);
  assert.equal(per['acct@t.com'], undefined);
});
