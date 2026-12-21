// Run with: npm test (Node's built-in test runner; no React Native needed).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  AuthError, OfflineError, RejectedError, cleanCode, cleanEmailCode, createProfile, looksLikeEmail, parseDeviceLink,
  signInWithApple, signInWithCode, signInWithGoogle, signInWithPassword, startEmailSignIn, sync, toOperation, verifyEmailCode,
} from '../src/lib/api.ts';
import {
  bestGrade, describeChange, earnedStamps, entryProblem, formatDay, isSynced, pyramid, sendStyles, shiftDate, totals,
  withQueued,
} from '../src/lib/climbing.ts';
import { sampleSnapshot } from '../src/lib/sample.ts';
import type { Entry, Project } from '../src/lib/types.ts';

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
  assert.equal(sent.url, 'https://example.test/api/v1/sync');
  assert.equal(sent.init.headers.Authorization, `Bearer ${connection.token}`);
  assert.deepEqual(Object.keys(JSON.parse(sent.init.body)), ['operations']);
  assert.deepEqual(JSON.parse(sent.init.body).operations[0], { id: 'q1', type: 'climb', entry: entry() });
  assert.deepEqual(result.acknowledged, ['q1']);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.alerts, []);
});

test('sync turns server answers into clear errors', async () => {
  await assert.rejects(sync(connection, [], { fetchImpl: reply(401, { error: 'expired' }) as typeof fetch }), AuthError);
  await assert.rejects(sync(connection, [], { fetchImpl: reply(400, { error: 'Invalid grade.' }) as typeof fetch }), RejectedError);
  await assert.rejects(sync(connection, [], { fetchImpl: reply(503, { error: 'down' }) as typeof fetch }), OfflineError);
  await assert.rejects(sync(connection, [], {
    fetchImpl: (async () => { throw new TypeError('network'); }) as typeof fetch,
  }), OfflineError);
});

const project = (over: Partial<Project> = {}): Project => ({
  ...entry({ grade: 'V6' }), id: 7, attempts: 2, state: '', ...over,
} as Project);

test('sign-in codes ignore case, spaces and dashes', () => {
  assert.equal(cleanCode('abcd-2345'), 'ABCD2345');
  assert.equal(cleanCode(' ABCD 2345 '), 'ABCD2345');
  assert.equal(cleanCode('ABC-234'), null);
  assert.equal(cleanCode('ABCD-2345-X'), null);
});

test('a sign-in code is swapped for a token', async () => {
  let sent: any;
  const token = 'k'.repeat(43);
  const result = await signInWithCode('https://example.test', 'abcd-2345', {
    fetchImpl: (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify({ token, expires_at: '2027-03-18', account: { display_name: 'Miles' } }));
    }) as typeof fetch,
  });
  assert.equal(sent.url, 'https://example.test/api/v1/auth/code');
  assert.deepEqual(JSON.parse(sent.init.body), { code: 'ABCD2345' });
  assert.equal(result.token, token);
  await assert.rejects(signInWithCode('https://example.test', 'ABCD-2345', {
    fetchImpl: reply(401, { error: 'expired' }) as typeof fetch,
  }), AuthError);
  await assert.rejects(signInWithCode('https://example.test', 'nope'), AuthError, 'checked before any request');
});

test('queued tries and sends become the operations the server expects', () => {
  assert.deepEqual(toOperation({ id: 't1', type: 'try', project_id: 7, date: TODAY, high_point: 'Halfway', queuedAt: 'x' }),
    { id: 't1', type: 'try', project_id: 7, date: TODAY, high_point: 'Halfway' });
  assert.deepEqual(toOperation({ id: 's1', type: 'send', project_id: 7, date: TODAY, status: 'Redpoint', queuedAt: 'x' }),
    { id: 's1', type: 'send', project_id: 7, date: TODAY, status: 'Redpoint' });
  // Climbs queued before this version have no type.
  assert.deepEqual(toOperation({ id: 'c1', entry: entry(), queuedAt: 'x' }), { id: 'c1', type: 'climb', entry: entry() });
});

test('queued tries add to a project and a send moves it to the log', () => {
  const projects = [project(), project({ id: 8, grade: 'V3', route_name: 'Blue arete' })];
  const shown = withQueued([], projects, [
    { id: 't1', type: 'try', project_id: 7, date: TODAY, high_point: '', queuedAt: '' },
    { id: 't2', type: 'try', project_id: 7, date: TODAY, high_point: 'Last move', queuedAt: '' },
    { id: 's1', type: 'send', project_id: 8, date: TODAY, status: 'Redpoint', queuedAt: '' },
  ]);
  assert.equal(shown.projects.length, 1);
  assert.equal(shown.projects[0].attempts, 4);
  assert.equal(shown.projects[0].pending, true);
  assert.equal(shown.climbs[0].route_name, 'Blue arete');
  assert.equal(shown.climbs[0].status, 'Redpoint');
  assert.equal('attempts' in shown.climbs[0], false);
  assert.equal(isSynced(projects[0]), true);
  assert.equal(isSynced({ id: -1 }), false);
  assert.equal(describeChange({ id: 's1', type: 'send', project_id: 8, date: TODAY, status: 'Redpoint', queuedAt: '' }, projects),
    'Blue arete sent (redpoint)');
  assert.equal(describeChange({ id: 't2', type: 'try', project_id: 7, date: TODAY, high_point: 'Last move', queuedAt: '' }, projects),
    'Try on V6 (last move)');
});

test('sync passes on skipped changes and project alerts', async () => {
  const result = await sync(connection, [], {
    fetchImpl: reply(200, {
      acknowledged: ['s1'], skipped: [{ id: 's1', reason: 'That project is gone.' }], alerts: ['New high point!'],
      snapshot: { downloaded_at: 'x', climbs: [], projects: [] },
    }) as typeof fetch,
  });
  assert.deepEqual(result.skipped, [{ id: 's1', reason: 'That project is gone.' }]);
  assert.deepEqual(result.alerts, ['New high point!']);
  await assert.rejects(sync(connection, [], { fetchImpl: reply(409, { error: 'Finish your profile.' }) as typeof fetch }), RejectedError);
});

test('email sign-in: codes are 8 digits and the answer can ask for a name', async () => {
  assert.equal(cleanEmailCode(' 1234 5678 '), '12345678');
  assert.equal(cleanEmailCode('1234-5678'), '12345678');
  assert.equal(cleanEmailCode('ABCD2345'), null);
  assert.equal(looksLikeEmail('climber@example.test'), true);
  assert.equal(looksLikeEmail('climber@'), false);
  await assert.rejects(startEmailSignIn('https://example.test', 'nope'), RejectedError, 'checked before any request');

  const calls: any[] = [];
  const token = 'k'.repeat(43);
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    if (url.endsWith('/start')) return new Response(JSON.stringify({ sent: true }));
    return new Response(JSON.stringify({ token, expires_at: '2027-03-18', account: null, needs_profile: true, suggested_name: '' }));
  }) as typeof fetch;
  await startEmailSignIn('https://example.test', ' new@example.test ', { fetchImpl });
  const result = await verifyEmailCode('https://example.test', 'new@example.test', '1234 5678', { fetchImpl });
  assert.deepEqual(calls.map((c) => c.url), ['https://example.test/api/v1/auth/email/start', 'https://example.test/api/v1/auth/email/verify']);
  assert.deepEqual(calls[1].body, { email: 'new@example.test', code: '12345678' });
  assert.equal(result.needs_profile, true);
  assert.equal(result.account, null);
  await assert.rejects(verifyEmailCode('https://example.test', 'new@example.test', '1234 5678', {
    fetchImpl: reply(401, { error: 'wrong' }) as typeof fetch,
  }), AuthError);
  await assert.rejects(startEmailSignIn('https://example.test', 'new@example.test', {
    fetchImpl: reply(400, { error: 'Wait a minute before requesting another code.' }) as typeof fetch,
  }), RejectedError);
});

test('Google and Apple tokens go to the server, and a new account picks a name', async () => {
  const calls: any[] = [];
  const token = 'k'.repeat(43);
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), auth: (init.headers as any).Authorization });
    if (url.endsWith('/profile')) return new Response(JSON.stringify({ account: { display_name: 'Robin', language: 'en', show_on_leaderboard: false } }));
    return new Response(JSON.stringify({ token, expires_at: '2027-03-18', account: { display_name: 'Alex' }, needs_profile: false }));
  }) as typeof fetch;
  assert.equal((await signInWithGoogle('https://example.test', 'google-token', { fetchImpl })).account?.display_name, 'Alex');
  await signInWithApple('https://example.test', 'apple-token', 'raw-nonce', 'Robin', { fetchImpl });
  assert.deepEqual(calls[1].body, { identity_token: 'apple-token', nonce: 'raw-nonce', given_name: 'Robin' });
  const account = await createProfile(connection, ' Robin ', false, { fetchImpl });
  assert.equal(account.display_name, 'Robin');
  assert.deepEqual(calls[2].body, { display_name: 'Robin', show_on_leaderboard: false });
  assert.equal(calls[2].auth, `Bearer ${connection.token}`);
  await assert.rejects(signInWithGoogle('https://example.test', 'x', {
    fetchImpl: reply(404, { error: 'Google sign-in isn’t set up yet.' }) as typeof fetch,
  }), RejectedError);
  await assert.rejects(createProfile(connection, 'Taken', false, {
    fetchImpl: reply(400, { error: 'That name is taken.' }) as typeof fetch,
  }), RejectedError);
});

test('password sign-in uses the same accounts as the website', async () => {
  let sent: any;
  const token = 'k'.repeat(43);
  const result = await signInWithPassword('https://example.test', ' alex@example.test ', 'a long password', {
    fetchImpl: (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ token, expires_at: '2027-03-18', account: { display_name: 'Alex' }, needs_profile: false }));
    }) as typeof fetch,
  });
  assert.equal(sent.url, 'https://example.test/api/v1/auth/password');
  assert.deepEqual(sent.body, { email: 'alex@example.test', password: 'a long password' });
  assert.equal(result.account?.display_name, 'Alex');
  await assert.rejects(signInWithPassword('https://example.test', 'alex@example.test', 'wrong', {
    fetchImpl: reply(401, { error: 'Email or password is incorrect.' }) as typeof fetch,
  }), AuthError);
  await assert.rejects(signInWithPassword('https://example.test', 'alex@example.test', 'x', {
    fetchImpl: reply(404, { error: 'Email and password sign-in isn’t turned on.' }) as typeof fetch,
  }), RejectedError);
  await assert.rejects(signInWithPassword('https://example.test', 'alex@example.test', ''), RejectedError, 'checked before any request');
});
