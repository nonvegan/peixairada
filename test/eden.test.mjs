// Your desk at the office (2026-12-10): the setup's eden (cleanSetup), the parts read off Eden's answers, and end to end
// against a fake Eden (scripts/fakes/fakeeden.mjs) — the next office days, your usual desks, a desk booked and
// cancelled as Eden's client does it, the session renewed into its file and never handed to the page, a signed-out
// session said, the reminder once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { startFakeEden } from '../scripts/fakes/fakeeden.mjs';

const tmp = tmpDir('peix-test-');

process.env.STATE_FILE = join(tmp, 'state.json');
process.env.CLAUDE_DIR = join(tmp, 'claude');
process.env.USAGE = 'off';
process.env.NOTIFY = 'off';
const { cleanSetup, cookieFrom, dayKey, officeDays, signedOutIn, usualDesks } = await import('../server.mjs');

test('cleanSetup: an office by name, its days, a reminder at a time of day — or none', () => {
  assert.deepEqual(cleanSetup({ eden: { office: ' HQ ', days: [5, 1, 1, 3], remind: '17:30' } }, true).setup.eden, {
    office: 'HQ',
    days: [1, 3, 5],
    remind: '17:30',
  });

  assert.deepEqual(cleanSetup({ eden: {} }, true).setup.eden, {}, 'nothing set: the office your bookings are in');
  assert.equal(cleanSetup({ eden: null }, true).setup.eden, null);
  assert.deepEqual(cleanSetup({ eden: { on: false } }, true).setup.eden, { on: false });
  assert.match(cleanSetup({ eden: { remind: '25:00' } }, true).error, /HH:MM/);
  assert.match(cleanSetup({ eden: { days: [9] } }, true).error, /at least one office day/);
  assert.match(cleanSetup({ eden: 'HQ' }, true).error, /expected/);
  assert.equal(cleanSetup({ eden: 'HQ' }).setup.eden, undefined, 'a file read loosely drops what it cannot shape');
});

test("officeDays: the next ones from today, today too, on the office's weekdays", () => {
  const thursday = new Date(2026, 11, 10, 9).getTime(); // 2026-12-10

  assert.deepEqual(officeDays([1, 2, 3, 4, 5], thursday, 5), [
    '2026-12-10',
    '2026-12-11',
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
  ]);

  assert.deepEqual(officeDays([2, 4], thursday, 3), ['2026-12-10', '2026-12-15', '2026-12-17']);
});

test("cookieFrom and signedOutIn: Eden's renewed session, and its public schema's answer", () => {
  assert.equal(
    cookieFrom([
      'other=1; path=/',
      '_eden_session_production=abcdefghijklmnop%2Bq--r; domain=.eden.io; path=/; expires=Sat, 06 Feb 2027 10:00:00 GMT; secure; HttpOnly',
    ]),
    'abcdefghijklmnop%2Bq--r',
  );

  assert.equal(cookieFrom(['_eden_session_production=short; path=/']), null, 'not one that looks like a session');
  assert.equal(cookieFrom([]), null);

  assert.ok(
    signedOutIn({
      errors: [
        {
          message: "Field 'me' doesn't exist on type 'CustomerPublic_RootQuery'",
          extensions: { code: 'undefinedField' },
        },
      ],
    }),
  );

  assert.ok(signedOutIn({ errors: [{ message: 'x', extensions: { typeName: 'CustomerPublic_RootMutation' } }] }));
  assert.ok(!signedOutIn({ errors: [{ message: 'Location not found' }] }));
  assert.ok(!signedOutIn({ data: { me: { id: 'x' } } }));
});

test('usualDesks: the desks of your bookings in that office, most booked first, cancelled ones not', () => {
  const row = (title, start, office = 'loc-hq', extra = {}) => ({
    start_at: start,
    location: { title, location_type: 'desk', root_location: { id: office } },
    ...extra,
  });

  assert.deepEqual(
    usualDesks(
      [
        row('Spot 2 ', '2026-11-02'),
        row('Spot 3', '2026-11-03'),
        row('Spot 2', '2026-11-04'),
        row('Spot 4', '2026-11-05'),
        row('Spot 3', '2026-11-06', 'loc-hq', { is_cancelled: true }),
        row('Desk A', '2026-11-07', 'loc-harbour'),
        row('Room 1', '2026-11-08', 'loc-hq', {}),
      ].map((entry, index) =>
        index === 6 ? { ...entry, location: { ...entry.location, location_type: 'room' } } : entry,
      ),
      'loc-hq',
    ),
    [
      { desk: 'Spot 2', count: 2 },
      { desk: 'Spot 4', count: 1 },
      { desk: 'Spot 3', count: 1 },
    ],
    'a tie goes to the newest',
  );
});

test(
  'end to end: the days, a desk booked and cancelled, the session renewed and kept from the page',
  { timeout: 40_000 },
  async () => {
    const days = officeDays([1, 2, 3, 4, 5]);

    const eden = await startFakeEden({
      past: [
        { desk: 'Spot 3', date: '2026-11-02' },
        { desk: 'Spot 3', date: '2026-11-03' },
        { desk: 'Spot 3', date: '2026-11-04' },
        { desk: 'Spot 2', date: '2026-11-05' },
        { desk: 'Spot 2', date: '2026-11-06' },
        { desk: 'Desk A', date: '2026-11-09', office: 'loc-harbour' },
      ],
      taken: { [days[1]]: ['desk-hq-3', 'desk-hq-4'] },
    });

    const srv = await startTestServer({ env: { EDEN_API: eden.url } });
    const file = join(srv.dir, 'eden-session');

    try {
      let summary = (await srv.api('api/eden')).body;

      assert.equal(summary.set, false, 'no session yet');
      assert.deepEqual(summary.days, []);

      writeFileSync(file, `_eden_session_production=${eden.cookie}; path=/`, { mode: 0o600 }); // as pasted from the browser

      summary = await waitFor(
        async () => {
          const body = (await srv.api('api/eden')).body;

          return body.days?.length === 5 && body;
        },
        { what: 'the days' },
      );

      assert.equal(summary.set, true);
      assert.equal(summary.name, 'Me Myself');
      assert.equal(summary.office.name, 'HQ', 'the office your bookings are in');
      assert.deepEqual(summary.office.days, [1, 2, 3, 4, 5]);
      assert.deepEqual(summary.rules, { checkIn: false, release: true, hourly: false });

      assert.deepEqual(summary.usual, [
        { desk: 'Spot 3', count: 3 },
        { desk: 'Spot 2', count: 2 },
      ]);

      assert.deepEqual(
        summary.days.map(day => day.date),
        days,
      );

      const day = summary.days[1];

      assert.equal(day.mine, null);
      assert.deepEqual([day.booked, day.total], [2, 4]);

      assert.deepEqual(
        day.free.map(desk => desk.desk),
        ['Spot 1', 'Spot 2'],
        'trimmed',
      );

      assert.equal(day.pick.desk, 'Spot 2', 'your most booked is taken: the next of yours that is free');
      assert.equal(summary.days[2].pick.desk, 'Spot 3');

      // the page never sees the session, nor any cookie
      const text = JSON.stringify(summary);

      assert.ok(!text.includes('fake-eden-session') && !text.includes('cookie'), text);

      // renewed: the newest session back in its file, 0600
      await waitFor(() => readFileSync(file, 'utf8').startsWith(`${eden.cookie}-r`), { what: 'the renewed session' });

      // booked as Eden's client books a day ahead: the whole day, from 00:00
      const desk = day.free.find(entry => entry.desk === 'Spot 2');
      let res = await srv.post('api/eden', { act: 'book', date: day.date, desk: desk.id });

      assert.equal(res.status, 200, JSON.stringify(res.body));

      assert.deepEqual(res.body.days[1].mine && [res.body.days[1].mine.desk, res.body.days[1].mine.floor], [
        'Spot 2',
        '2nd Floor',
      ]);

      assert.deepEqual(eden.made[0], {
        op: 'book',
        input: {
          location_id: 'desk-hq-2',
          owner_id: 'cust-me',
          title: 'Spot 2 ',
          start_at_parts: { date: day.date, time: '00:00' },
          end_at_parts: { date: day.date, time: '23:59' },
        },
      });

      assert.ok(eden.cookies.at(-1).startsWith(`${eden.cookie}-r`), 'asked with the renewed session');

      res = await srv.post('api/eden', { act: 'book', date: day.date, desk: 'desk-hq-1' });
      assert.equal(res.status, 409, 'one desk a day');
      assert.match(res.body.error, /Spot 2 is yours/);

      // a desk someone took meanwhile: said, the day asked again
      eden.taken[days[2]] = ['desk-hq-1'];
      res = await srv.post('api/eden', { act: 'book', date: days[2], desk: 'desk-hq-1' });
      assert.equal(res.status, 409);
      assert.match(res.body.error, /not free any more/);
      assert.ok(!res.body.eden.days[2].free.some(entry => entry.id === 'desk-hq-1'));

      assert.equal((await srv.post('api/eden', { act: 'book', date: '2020-01-01', desk: 'desk-hq-1' })).status, 400);

      assert.equal(
        (await srv.post('api/eden', { act: 'cancel', id: 'res-999' })).status,
        404,
        'only a booking the board shows',
      );

      res = await srv.post('api/eden', { act: 'cancel', id: res.body.eden.days[1].mine.id });
      assert.equal(res.status, 200);
      assert.equal(res.body.days[1].mine, null);
      assert.equal(eden.made.at(-1).op, 'cancel');

      // the key, as every route
      assert.equal((await fetch(new URL('api/eden', srv.url))).status, 401);

      // signed out: said, nothing more asked till a new session comes
      eden.signOut();
      summary = (await srv.post('api/eden', { act: 'look' })).body;
      assert.equal(summary.signedOut, true);
      assert.equal(summary.error, null, 'no error: a state, the setup says what to do');
      assert.ok(!readFileSync(file, 'utf8').startsWith('anonymous'), "a signed-out answer's cookie is not kept");
      assert.equal((await srv.post('api/eden', { act: 'book', date: days[3], desk: 'desk-hq-1' })).status, 409);

      res = await srv.api('api/eden/session', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cookie: 'abc' }),
      });

      assert.equal(res.status, 400, 'not a session');

      res = await srv.api('api/eden/session', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cookie: 'some-other-session-of-nobody' }),
      });

      assert.equal(res.status, 401);
      assert.match(res.body.error, /did not take/);

      res = await srv.api('api/eden/session', { method: 'DELETE' });
      assert.equal(res.status, 200);
      assert.equal(res.body.set, false);
      assert.equal(existsSync(file), false);
    } finally {
      await srv.stop();
      await eden.close();
    }
  },
);

async function stream(srv) {
  const response = await fetch(`${srv.url}events?key=${srv.key}`);
  const dec = new TextDecoder();
  const reader = response.body.getReader();
  const feed = { text: '', close: () => reader.cancel().catch(() => {}) };

  (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }));

      if (done) return;
      feed.text += dec.decode(value, { stream: true });
    }
  })();

  return feed;
}

const alertsIn = text =>
  [...text.matchAll(/event: alert\ndata: (.*"kind":"desk".*)/g)].map(match => JSON.parse(match[1]));

test('the reminder: the next office day with no desk, once — a restart too', { timeout: 30_000 }, async () => {
  const days = officeDays([1, 2, 3, 4, 5]);
  const next = days.find(date => date > dayKey(Date.now())); // tomorrow's, a Friday's the Monday

  const eden = await startFakeEden({
    taken: { [next]: ['desk-hq-1', 'desk-hq-3'] },
    past: [{ desk: 'Spot 4', date: '2026-11-02' }],
  });

  const srv = await startTestServer({ env: { EDEN_API: eden.url } });
  let sse = await stream(srv);

  try {
    writeFileSync(join(srv.dir, 'eden-session'), eden.cookie, { mode: 0o600 });

    const put = await srv.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eden: { remind: '00:00' } }),
    });

    assert.equal(put.status, 200, JSON.stringify(put.body));
    await waitFor(() => alertsIn(sse.text).length, { what: 'the reminder' });

    const [alert] = alertsIn(sse.text);

    assert.equal(alert.date, next);
    assert.match(alert.title, /^No desk for \w+day$/);
    assert.equal(alert.snippet, '2 desks free — Spot 4, one of yours, is free');
    assert.match(sse.text, /event: eden\ndata: .*"days":\[\{"date"/, 'the days go to the page as they come');

    await new Promise(resolve => setTimeout(resolve, 1500)); // five ticks
    assert.equal(alertsIn(sse.text).length, 1, 'once');

    sse.close();
    await srv.restart();
    sse = await stream(srv);
    await waitFor(async () => (await srv.api('api/eden')).body.days?.length, { what: 'the days after a restart' });
    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.equal(alertsIn(sse.text).length, 0, 'not again after a restart');
  } finally {
    sse.close();
    await srv.stop();
    await eden.close();
  }
});
