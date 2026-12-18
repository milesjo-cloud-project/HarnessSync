// Run with: npm test (Node's built-in test runner; no React Native needed).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AuthError, OfflineError, RejectedError, parseDeviceLink, sync } from '../src/lib/api.ts';
import {
  bestGrade, earnedStamps, entryProblem, formatDay, pyramid, sendStyles, shiftDate, totals, withQueued,
} from '../src/lib/climbing.ts';
import { sampleSnapshot } from '../src/lib/sample.ts';
import type { Entry } from '../src/lib/types.ts';

const TODAY = '2026-12-17';
const entry = (over: Partial<Entry> = {}): Entry => ({
  discipline: 'Boulder', grade: 'V4', status: 'Flash', date: TODAY, route_name: '', location: '',
  environment: 'Gym', angle: 'Overhang', hold_type: 'Crimps', notes: '', ...over,
});

test('reads the device link the web app shows', () => {
  const token = 'a'.repeat(43);
  assert.deepEqual(parseDeviceLink(`https://harnesssync.onrender.com/offline/?lang=en#device=${token}`),
    { server: 'https://harnesssync.onrender.com', token });
  assert.equal(parseDeviceLink(`http://evil.example/offline/#device=${token}`), null, 'plain http only for local dev');
  assert.deepEqual(parseDeviceLink(`http://127.0.0.1:8501/offline/#device=${token}`)?.server, 'http://127.0.0.1:8501');
  assert.equal(parseDeviceLink('https://harnesssync.onrender.com/offline/#device=short'), null);
  assert.equal(parseDeviceLink('not a link'), null);
});

test('checks entries the way the server does', () => {
  assert.equal(entryProblem(entry(), TODAY), null);
  assert.match(entryProblem(entry({ grade: '5.10a' }), TODAY)!, /grade/);
  assert.match(entryProblem(entry({ angle: 'Cave' }), TODAY)!, /angle/);
  assert.match(entryProblem(entry({ date: '2026-02-30' }), TODAY)!, /not valid/);
  assert.equal(entryProblem(entry({ date: shiftDate(TODAY, 1) }), TODAY), null, 'server allows one day ahead');
  assert.match(entryProblem(entry({ date: shiftDate(TODAY, 2) }), TODAY)!, /hasn't happened/);
  assert.match(entryProblem(entry({ route_name: 'x'.repeat(81) }), TODAY)!, /route name/);
});

test('progress counts sends only', () => {
  const { climbs } = sampleSnapshot(TODAY);
  const withTry = [...climbs, { ...climbs[0], id: 999, grade: 'V9', status: 'Attempt' }];
  assert.equal(bestGrade(withTry, 'Boulder'), 'V5');
  assert.equal(bestGrade(withTry, 'Rope'), '5.11a');
  assert.deepEqual(pyramid(withTry, 'Boulder').map((r) => r.grade), ['V0', 'V1', 'V2', 'V3', 'V4', 'V5']);
  assert.equal(pyramid(withTry, 'Boulder').find((r) => r.grade === 'V4')!.count, 2);
  assert.deepEqual(pyramid([], 'Rope'), []);
  assert.deepEqual(totals(withTry), { sends: 13, days: 7 });
  assert.equal(sendStyles(climbs).find((s) => s.status === 'Flash')!.count, 4);
});

test('stamps are dated by the first climb in each state', () => {
  const stamps = earnedStamps([
    { state: 'ut', date: '2026-11-01' }, { state: 'UT', date: '2026-10-01' },
    { state: 'ID', date: '2026-12-01' }, { state: '', date: '2026-12-01' },
    { state: 'XX', date: '2026-12-01' }, { state: 'WA', date: '2027-01-01' },
  ], TODAY);
  assert.deepEqual(stamps.map((s) => [s.code, s.earnedOn]), [['UT', '2026-10-01'], ['ID', '2026-12-01']]);
  assert.equal(stamps[0].name, 'Utah');
});

test('queued entries show up as pending climbs or projects', () => {
  const shown = withQueued([], [], [
    { id: 'q1', entry: entry(), queuedAt: '' },
    { id: 'q2', entry: entry({ status: 'Project', grade: 'V7' }), queuedAt: '' },
  ]);
  assert.equal(shown.climbs.length, 1);
  assert.equal(shown.climbs[0].pending, true);
  assert.equal(shown.projects[0].grade, 'V7');
  assert.equal(shown.projects[0].attempts, 1);
  assert.equal('status' in shown.projects[0], false);
});

test('friendly day labels', () => {
  assert.equal(formatDay(TODAY, TODAY), 'Today');
  assert.equal(formatDay('2026-12-16', TODAY), 'Yesterday');
  assert.equal(formatDay('2026-03-05', TODAY), 'Mar 5');
  assert.equal(formatDay('2025-03-05', TODAY), 'Mar 5, 2025');
});

const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const connection = { server: 'https://example.test', token: 't'.repeat(30) };

test('sync sends the queued entries and returns the snapshot', async () => {
  let sent: any;
  const result = await sync(connection, [{ id: 'q1', entry: entry(), queuedAt: '' }], {
    fetchImpl: (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify({ acknowledged: ['q1'], snapshot: { downloaded_at: 'x', climbs: [], projects: [] } }));
    }) as typeof fetch,
  });
  assert.equal(sent.url, 'https://example.test/offline/api/sync');
  assert.equal(sent.init.headers.Authorization, `Bearer ${connection.token}`);
  assert.deepEqual(Object.keys(JSON.parse(sent.init.body)), ['operations']);
  assert.deepEqual(JSON.parse(sent.init.body).operations[0], { id: 'q1', entry: entry() });
  assert.deepEqual(result.acknowledged, ['q1']);
});

test('sync turns server answers into clear errors', async () => {
  await assert.rejects(sync(connection, [], { fetchImpl: reply(401, { error: 'expired' }) as typeof fetch }), AuthError);
  await assert.rejects(sync(connection, [], { fetchImpl: reply(400, { error: 'Invalid grade.' }) as typeof fetch }), RejectedError);
  await assert.rejects(sync(connection, [], { fetchImpl: reply(503, { error: 'down' }) as typeof fetch }), OfflineError);
  await assert.rejects(sync(connection, [], {
    fetchImpl: (async () => { throw new TypeError('network'); }) as typeof fetch,
  }), OfflineError);
});
