// Your days off in BambooHR (2026-12-15; server/bamboo.mjs), against a fake one (scripts/fakes/fakebamboo.mjs): the key
// and its company, what is left, the requests, asking and cancelling, what is told — and what a refusal, a limit or a
// lost answer leaves standing. Then Eden's side of a day off (server/eden-auto.mjs), against a fake Eden too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { startFakeBamboo } from '../scripts/fakes/fakebamboo.mjs';
import { startFakeEden } from '../scripts/fakes/fakeeden.mjs';

const tmp = tmpDir('peix-test-');

process.env.STATE_FILE = join(tmp, 'state.json');
process.env.CLAUDE_DIR = join(tmp, 'claude');
process.env.USAGE = 'off';
process.env.NOTIFY = 'off';

const {
  aheadOf,
  askDays,
  cleanBamboo,
  companyOf,
  cookiesAfter,
  cookiesFor,
  cookiesIn,
  countryOf,
  dueOn,
  holidayMine,
  daysOff,
  officeDays,
  requestOf,
  requestRead,
  spanWords,
  takesAhead,
  usualKind,
  wholeDay,
} = await import('../server.mjs');

const WEEK = [0, 8, 8, 8, 8, 8, 0];
const today = () => officeDays([0, 1, 2, 3, 4, 5, 6], Date.now(), 1)[0];
/** The working days ahead, from tomorrow. */
const ahead = () => officeDays([1, 2, 3, 4, 5], Date.now(), 30).filter(date => date > today());
const json = { 'content-type': 'application/json' };

// ---- pure -----------------------------------------------------------------------------------------------------------

test('cleanBamboo: the defaults are left out, the rest shaped or refused', () => {
  assert.deepEqual(cleanBamboo({}), { bamboo: null });
  assert.deepEqual(cleanBamboo({ on: true, ask: 'yes', desks: 'ask', kind: '' }), { bamboo: null });

  assert.deepEqual(cleanBamboo({ on: false, ask: true, desks: 'go', kind: 78, check: '12-01', out: false }), {
    bamboo: { on: false, out: false, ask: true, kind: '78', desks: 'go', check: '12-01' },
  });

  assert.match(cleanBamboo({ desks: 'burn' }).error, /desks/);
  assert.match(cleanBamboo({ check: '13-01' }).error, /check/);
  assert.match(cleanBamboo([]).error, /expected/);

  for (const check of [['12-01'], '02-31', '04-31', 1201]) assert.match(cleanBamboo({ check }).error, /check/);
  assert.deepEqual(cleanBamboo({ check: '02-29' }), { bamboo: { check: '02-29' } });
});

test('dueOn: the yearly day for two weeks, over New Year too', () => {
  assert.equal(dueOn('12-01', '2026-11-30'), null);
  assert.equal(dueOn('12-01', '2026-12-01'), '2026-12-01');
  assert.equal(dueOn('12-01', '2026-12-16'), null);
  assert.equal(dueOn('12-28', '2027-01-02'), '2026-12-28', 'the board was off at the end of December');
  assert.equal(dueOn('12-28', '2027-01-12'), null);
});

test('companyOf: a name, its address or its URL; nothing that is another host', () => {
  for (const text of ['acme', ' Acme ', 'acme.bamboohr.com', 'https://acme.bamboohr.com/home']) {
    assert.equal(companyOf(text), 'acme', text);
  }

  for (const text of ['', 'acme.example.com', 'a b', 'evil.com/acme', 'acme@evil', '-acme']) {
    assert.equal(companyOf(text), null, text);
  }
});

test('cookies: a Cookie line or the session alone; what an answer sets, and ends', () => {
  const jar = { PHPSESSID: 'abc', 'x-y': 'a=b' };

  assert.deepEqual(cookiesIn(' Cookie: PHPSESSID=abc; x-y=a=b '), jar);
  assert.deepEqual(cookiesIn('f'.repeat(26)), { PHPSESSID: 'f'.repeat(26) });

  for (const text of ['', 'short', 'two words', 'a=1\r\nHost: evil', 'a=1; b', 'a=é', `a=${'x'.repeat(17_000)}`]) {
    assert.equal(cookiesIn(text), null, text.slice(0, 20));
  }

  assert.deepEqual(cookiesAfter(jar, ['PHPSESSID=new; path=/; HttpOnly', 'x-y=deleted; Max-Age=0', 'z=1; Secure']), {
    PHPSESSID: 'new',
    z: '1',
  });

  assert.deepEqual(cookiesAfter(jar, ['x-y=gone; expires=Thu, 01 Jan 1970 00:00:01 GMT']), { PHPSESSID: 'abc' });
  assert.deepEqual(cookiesAfter(jar), jar);

  // Max-Age over Expires; another path's or host's is not for these calls
  assert.equal(cookiesAfter(jar, ['x-y=2; Max-Age=60; expires=Thu, 01 Jan 1970 00:00:01 GMT'])['x-y'], '2');

  assert.deepEqual(
    cookiesAfter(
      jar,
      ['x-y=; path=/login; Max-Age=0', 'z=1; domain=evil.example', 'y=1; path=/ap'],
      'acme.bamboohr.com',
    ),
    jar,
  );

  assert.deepEqual(cookiesAfter(jar, ['z=1; domain=other.bamboohr.com'], 'acme.bamboohr.com'), jar);
  assert.equal(cookiesFor(cookiesAfter({}, ['z=1; path=/api; domain=.bamboohr.com']), '/api/v1/a'), 'z=1');

  // one for a part of the API: beside the session's own, sent first and only there, kept and ended as itself
  const part = cookiesAfter(jar, ['x-y=near; path=/api/v1/time_off/', 'q=1; path=/api/v1x']);

  assert.deepEqual(part, { ...jar, 'x-y /api/v1/time_off/': 'near' });
  assert.equal(cookiesFor(part, '/api/v1/time_off/requests'), 'x-y=near; PHPSESSID=abc; x-y=a=b');
  assert.equal(cookiesFor(part, '/api/v1/time_offs'), 'PHPSESSID=abc; x-y=a=b');
  assert.deepEqual(cookiesIn('PHPSESSID=abc; x-y=a=b; x-y /api/v1/time_off/=near'), part);
  assert.deepEqual(cookiesAfter(part, ['x-y=; path=/api/v1/time_off; Max-Age=0']), part, 'another path’s');
  assert.deepEqual(cookiesAfter(part, ['x-y=; path=/api/v1/time_off/; Max-Age=0']), jar);
  assert.equal(cookiesFor({ 'q /api/v1/time_off/requests/': '1' }, '/api/v1/time_off/requests'), '');

  // no path said: the call's own, its last part off — the session's own of that name stays
  const call = '/api/v1/time_off/requests';
  const near = cookiesAfter(jar, ['x-y=1'], 'acme.bamboohr.com', call);

  assert.deepEqual(near, { ...jar, 'x-y /api/v1/time_off': '1' });
  assert.deepEqual(cookiesAfter(near, ['x-y=; Max-Age=0'], 'acme.bamboohr.com', call), jar);
  assert.deepEqual(cookiesIn('a=1; constructor=2; a=3'), { a: '1', constructor: '2' }, 'the nearest path’s first');
});

test('requestRead: one with no state, dates or days said is not read; what is over or refused needs no days', () => {
  const row = {
    id: 1,
    status: { status: 'approved' },
    start: '2026-12-21',
    end: '2026-12-22',
    amount: { unit: 'days', amount: '2' },
    dates: { '2026-12-21': '1', '2026-12-22': 1 },
  };

  const read = change => requestRead({ ...row, ...change }, '2026-12-16');

  assert.ok(read({}));

  for (const change of [
    { id: null },
    { status: {} },
    { status: 'approved' },
    { start: 'soon' },
    { dates: undefined },
    { dates: {} },
    { dates: { '2026-12-21': 'one' } },
    { dates: { '2026-12-21': 0 } },
    { dates: { monday: 1 } },
    { dates: { '2026-12-21': 1, '2026-12-23': 1 } },
    { start: '2026-12-01', end: '2026-12-02', amount: { amount: 2 } },
    { dates: { '2026-12-21': 1, '2026-12-22': null } },
    { dates: { '2026-12-21': 1 } },
    { dates: { '2026-12-21': 3, '2026-12-22': -1 } },
    { status: { status: 'approved ' } },
    { amount: { amount: 2 } },
    { amount: { unit: 'weeks', amount: 2 } },
  ]) {
    assert.equal(read(change), false, JSON.stringify(change));
  }

  assert.ok(read({ status: { status: 'denied' }, dates: undefined }));
  assert.ok(read({ start: '2026-01-05', end: '2026-01-05', dates: undefined }));
  assert.ok(read({ dates: { '2026-12-21': 0 }, amount: { unit: 'days', amount: 0 } }), 'a day that is no working day');
});

test('holidays: another country’s, by the name it was given, is not yours', () => {
  assert.deepEqual(['Kenya', 'Czech Republic', 'Türkiye', 'KEN', 'PM', 'EU', 'constructor'].map(countryOf), [
    'KE',
    'CZ',
    'TR',
    'KE',
    null,
    null,
    null,
  ]);

  assert.deepEqual(['PT', 'UK', 'HUN', 'Germany', 'portugal', 'XX', 'TBC', 'day', ''].map(countryOf), [
    'PT',
    'GB',
    'HU',
    'DE',
    'PT',
    null,
    null,
    null,
    null,
  ]);

  for (const name of [
    'PT - Christmas Day',
    'Carnival (PT)',
    'Good Friday (UK/PT/ES)',
    'Founders’ Day',
    'Labour Day (TBC)',
    'Half-day - party',
    'Christmas Eve (PM)',
    'Reminder: office closed',
  ]) {
    assert.equal(holidayMine(name, 'Portugal'), true, name);
  }

  for (const name of [
    'HUN - Christmas Eve',
    'Germany - Boxing Day',
    'Thanksgiving (US)',
    'Spain: National Day',
    'Kenya - Jamhuri Day',
    'Armenia - Independence Day',
    'PAK - National Day',
    'NAM - Heroes’ Day',
    'BWA - Botswana Day',
    'Easter Monday (UK, DE and ES)',
  ]) {
    assert.equal(holidayMine(name, 'Portugal'), false, name);
    assert.equal(holidayMine(name, ''), true, 'a country not known: all of them');
  }
});

test('a request in days or in hours: a share of each day, whole when it is most of one', () => {
  const raw = {
    id: 5,
    start: '2026-12-21',
    end: '2026-12-22',
    status: { status: 'approved' },
    type: { id: '1', name: 'Vacation' },
    amount: { unit: 'hours', amount: 11.5 },
    dates: { '2026-12-21': 7.5, '2026-12-22': '4', '2026-12-26': 0 },
    actions: { cancel: true },
  };

  const request = requestOf(raw, WEEK);

  assert.deepEqual(request.days, { '2026-12-21': 0.9375, '2026-12-22': 0.5 });
  assert.deepEqual(request.amounts, { '2026-12-21': 7.5, '2026-12-22': 4 });

  assert.ok(
    requestOf({ ...raw, dates: { '2026-12-21': 7.99 } }, WEEK).days['2026-12-21'] < 1,
    'a minute short is not rounded up to the whole day',
  );

  assert.equal(wholeDay(0.94), true, 'seven and a half hours of eight is the day');
  assert.equal(wholeDay(0.75), false, 'six of eight are not: the desk may be wanted');
  assert.equal(wholeDay(0.5), false);
  const other = requestOf({ ...raw, id: 6, dates: { '2026-12-22': 4 }, status: { status: 'approved' } }, WEEK);

  assert.equal(daysOff([request, other])['2026-12-22'].approved, 1, 'two halves are a day');
  assert.deepEqual(daysOff([{ ...request, status: 'denied' }]), {});
});

test('askDays: weekends and holidays are no days, the ones off already clash', () => {
  const known = {
    hours: WEEK,
    holidays: [{ start: '2026-12-25', end: '2026-12-25' }],
    off: { '2026-12-28': { approved: 1, requested: 0 } },
  };

  assert.deepEqual(askDays('2026-12-24', '2026-12-29', known), {
    work: ['2026-12-24', '2026-12-28', '2026-12-29'],
    clash: ['2026-12-28'],
  });

  assert.deepEqual(askDays('2026-12-26', '2026-12-27', known).work, []);
});

test('the days booked ahead: this year’s apart from next year’s, today’s in neither', () => {
  const request = (dates, more = {}) => ({
    status: 'approved',
    kind: '1',
    amount: dates.length,
    days: Object.fromEntries(dates.map(date => [date, 1])),
    amounts: Object.fromEntries(dates.map(date => [date, 1])),
    ...more,
  });

  const requests = [
    request(['2026-12-15', '2026-12-16']),
    request(['2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05']),
    request(['2026-12-22'], { status: 'requested' }),
    request(['2026-12-23'], { kind: '2' }),
  ];

  assert.deepEqual(aheadOf(requests, '1', '2026-12-15'), {
    amount: 3,
    later: 2,
    spans: [
      { amount: 1, first: '2026-12-16', last: '2026-12-16' },
      { amount: 2, first: '2026-12-30', last: '2026-12-31' },
    ],
  });
});

test('days booked ahead in hours: each year its own, when the days are not of one length', () => {
  const request = requestOf(
    {
      id: 1,
      status: { status: 'approved' },
      type: { id: '1' },
      amount: { unit: 'hours', amount: 12 },
      dates: { '2026-12-31': 4, '2027-01-01': 8 },
    },
    [0, 8, 8, 8, 4, 8, 0],
  );

  assert.deepEqual(request.days, { '2026-12-31': 1, '2027-01-01': 1 });
  const { amount, later } = aheadOf([request], '1', '2026-12-15');

  assert.deepEqual([amount, later], [4, 8]);
});

test('what a balance has in it, the kind shown, a span in words', () => {
  assert.equal(takesAhead(10, 5, 5), true);
  assert.equal(takesAhead(10, 5.4, 5), true, 'some built up meanwhile');
  assert.equal(takesAhead(10, 10, 5), false);
  assert.equal(takesAhead(10, 3, 5), false, 'something else went too');
  assert.equal(takesAhead(10, 7, 5), false);
  assert.equal(takesAhead(undefined, undefined, 5), false);

  assert.equal(
    usualKind([
      { name: 'Sick', balance: 1 },
      { name: 'Férias', balance: 2 },
    ]).name,
    'Férias',
  );

  assert.equal(
    usualKind([
      { name: 'Vacation', balance: null },
      { name: 'Other', balance: 2 },
    ]).name,
    'Other',
  );

  assert.equal(usualKind([]), null);

  assert.equal(spanWords('2026-12-21', '2026-12-23'), '21–23 Dec');
  assert.equal(spanWords('2026-12-28', '2027-01-04'), '28 Dec – 4 Jan');
  assert.equal(spanWords('2027-01-08', '2027-01-08'), '8 Jan');
});

// ---- the server -----------------------------------------------------------------------------------------------------

async function board(bamboo, { env = {}, key = true, config = null, eden = null } = {}) {
  const srv = await startTestServer({
    env: { BAMBOO_API: bamboo.url, ...(eden && { EDEN_API: eden.url }), ...env },
  });

  srv.said = async () => (await srv.api('api/bamboo')).body;

  srv.act = async body => {
    const who = body.act === 'look' || 'who' in body ? {} : { who: (await srv.said()).who }; // as the page shows it

    const unit = body.act === 'ask' ? { unit: 'days' } : {};

    return srv.api('api/bamboo', { method: 'POST', headers: json, body: JSON.stringify({ ...who, ...unit, ...body }) });
  };

  srv.desk = async body => {
    const { who, auto, days } = (await srv.api('api/eden')).body; // as the page shows them
    const seatOf = date => days.find(day => day.date === date)?.mine?.seat;

    const seated = body.days && { days: body.days.map(entry => ({ seat: seatOf(entry.date), ...entry })) };

    return srv.api('api/eden', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ who, away: auto?.who, ...body, ...seated }),
    });
  };

  srv.config = async patch => {
    const put = await srv.api('api/config', { method: 'PUT', headers: json, body: JSON.stringify(patch) });

    assert.equal(put.status, 200, JSON.stringify(put.body));
  };

  if (config) await srv.config(config);

  if (key) {
    writeFileSync(join(srv.dir, 'bamboo-session'), `acme ${bamboo.cookie}\n`, { mode: 0o600 });
    await waitFor(async () => (await srv.said()).at > 0, { what: 'the first look' });
  }

  if (eden) {
    writeFileSync(join(srv.dir, 'eden-session'), eden.cookie, { mode: 0o600 });
    await waitFor(async () => (await srv.api('api/eden')).body.days?.length > 5, { what: 'the office days' });
  }

  srv.alerts = [];

  return srv;
}

/** What the board tells from now on. */
async function listen(srv) {
  const got = [];
  const stop = new AbortController();
  const response = await fetch(`${srv.url}/api/events`, { headers: { 'x-peix-key': srv.key }, signal: stop.signal });

  (async () => {
    let text = '';

    for await (const chunk of response.body) {
      text += Buffer.from(chunk).toString('utf8');
      const parts = text.split('\n\n');

      text = parts.pop();

      for (const entry of parts) {
        if (/^event: alert$/m.test(entry)) got.push(JSON.parse(entry.match(/^data: (.*)$/m)[1]));
      }
    }
  })().catch(() => {}); // aborted below

  return { got, stop: () => stop.abort() };
}

test('the session: pasted with its company, 0600, never handed back; renewed; one refused is asked once; forgotten', async () => {
  const bamboo = await startFakeBamboo();
  const srv = await board(bamboo, { key: false });
  const file = join(srv.dir, 'bamboo-session');
  const put = body => srv.api('api/bamboo/session', { method: 'PUT', headers: json, body: JSON.stringify(body) });

  try {
    assert.equal((await srv.said()).set, false);
    assert.equal((await put({ company: 'acme.example.com', cookie: bamboo.cookie })).status, 400, 'another host');
    assert.equal((await put({ company: 'acme', cookie: 'short' })).status, 400);

    const bad = await put({ company: 'acme', cookie: 'b'.repeat(40) });

    assert.equal(bad.status, 401);
    assert.equal(bad.body.refused, true);
    const asked = bamboo.calls.length;

    assert.equal(asked, 1, 'a refused session is tried once');
    await sleep(900);
    assert.equal(bamboo.calls.length, asked, 'nor by the clock');
    assert.equal((await srv.act({ act: 'look' })).status, 409, 'nor by a press');

    const good = await put({ company: 'https://acme.bamboohr.com/', cookie: bamboo.cookie });

    assert.equal(good.status, 200);
    assert.equal(good.body.name, 'Max');
    assert.equal(good.body.company, 'acme');
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(statSync(join(srv.dir, 'bamboo-look.json')).mode & 0o777, 0o600);
    assert.ok(!JSON.stringify(good.body).includes(bamboo.cookie.slice(10)), 'the page has no session');

    // another session set with an answer: kept, and the one asked with from then on
    bamboo.rotate = 'e'.repeat(40);
    await srv.act({ act: 'look' });
    const now = `PHPSESSID=${'e'.repeat(40)}; seen=1`;

    assert.equal(readFileSync(file, 'utf8'), `acme ${now}`);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal((await srv.act({ act: 'look' })).body.error, null);

    // signed out, by way of the sign-in page: what was read stays, nothing more is asked till another is pasted
    bamboo.login = true;
    await srv.act({ act: 'look' });
    const signedOut = await srv.said();

    assert.deepEqual([signedOut.refused, signedOut.set, signedOut.name], [true, true, 'Max']);
    const then = bamboo.calls.length;

    await sleep(900);
    assert.equal(bamboo.calls.length, then);
    bamboo.login = false;

    // written by hand, the cookies alone: they wait for the company
    writeFileSync(file, now);
    await waitFor(async () => (await srv.said()).half, { what: 'the cookies without a company' });
    assert.equal((await put({ company: 'acme' })).status, 200, 'the company alone completes it');
    assert.equal(readFileSync(file, 'utf8'), `acme ${now}`);

    const out = await srv.api('api/bamboo/session', { method: 'DELETE' });

    assert.equal(out.body.set, false);
    assert.equal(out.body.at, 0);
    assert.deepEqual([existsSync(file), existsSync(join(srv.dir, 'bamboo-look.json'))], [false, false]);
  } finally {
    await srv.stop();
    await bamboo.close();
  }
});

test('what is left: the days booked ahead taken off when the balance is known not to have them', async () => {
  const days = ahead();
  const requests = [{ start: days[4], end: days[4], status: 'approved' }, { start: days[6] }];
  const bamboo = await startFakeBamboo({ requests, holidays: [{ start: days[8], name: 'Founders’ Day' }] });
  const srv = await board(bamboo);

  try {
    await waitFor(async () => (await srv.said()).holidays.length, { what: 'the holidays' });
    let said = await srv.said();
    const kind = () => said.kinds.find(entry => entry.id === said.kind);

    assert.equal(kind().name, 'Vacation');
    const now = days[4].slice(0, 4) === today().slice(0, 4) ? 1 : 0; // late in December it is next year's

    assert.deepEqual([kind().balance, kind().ahead, kind().left, kind().sure], [10, now, 10 - now, true]);
    assert.equal(kind().later, 1 - now);
    assert.equal(said.outTill, `${Number(today().slice(0, 4)) + 1}-12-31`);
    assert.deepEqual(said.days[days[4]], { approved: 1, requested: 0 });
    assert.deepEqual(said.days[days[6]], { approved: 0, requested: 1 });
    assert.equal(said.requests.length, 2);

    // a balance that never has them: not the board's to take them off, as it cannot tell
    bamboo.takes = false;
    await srv.act({ act: 'look' });
    said = await srv.said();
    assert.deepEqual([kind().left, kind().sure, kind().ahead], [10, !now, now]);

    // holidays read no further than BambooHR says: the days checked are said
    bamboo.reach = days[8];
    await srv.act({ act: 'look' });
    said = await srv.said();
    assert.equal(said.holidays.length, 1);
    assert.ok(said.outTill >= days[8] && said.outTill < `${Number(today().slice(0, 4)) + 1}-12-31`);
  } finally {
    await srv.stop();
    await bamboo.close();
  }
});

test('a part refused leaves the rest; a failure, a limit or an empty list leaves your days off as they were', async () => {
  const days = ahead();
  const bamboo = await startFakeBamboo({ requests: [{ start: days[2], end: days[3], status: 'approved' }] });

  bamboo.shut.add('calculator');
  bamboo.shut.add('whos_out');
  const srv = await board(bamboo);

  try {
    let said = await waitFor(async () => (now => !now.busy && now)(await srv.said()), { what: 'the look' });

    assert.deepEqual(said.why, { balance: 'no', out: 'no' });
    assert.equal(said.kind, null);
    assert.equal(said.requests.length, 1);

    bamboo.blank = true;
    await srv.act({ act: 'look' });
    said = await srv.said();
    assert.equal(said.requests.length, 1, 'kept');
    assert.match(said.error, /none of your requests/);

    bamboo.blank = false;
    bamboo.limit = 120;
    await srv.act({ act: 'look' });
    const calls = bamboo.calls.length;

    await srv.act({ act: 'look' });
    assert.equal(bamboo.calls.length, calls, 'nothing asked while told to wait');
    said = await srv.said();
    assert.equal(said.requests.length, 1);
    assert.match(said.error, /wait 2 min/);
  } finally {
    await srv.stop();
    await bamboo.close();
  }
});

test('asking: off at first; days counted, never asked twice, a lost answer looked for; cancelling', async () => {
  const days = ahead();
  const monday = days.findIndex((date, at) => at > 2 && new Date(`${date}T12:00:00`).getDay() === 1);
  const [from, to] = [days[monday], days[monday + 2]];
  const bamboo = await startFakeBamboo({ holidays: [{ start: days[monday + 1], name: 'Founders’ Day' }] });
  const srv = await board(bamboo);

  try {
    await waitFor(async () => (await srv.said()).holidays.length, { what: 'the holidays' });
    assert.equal((await srv.act({ act: 'ask', kind: '78', from, to })).status, 403, 'off till the setup says so');
    await srv.config({ bamboo: { ask: true } });

    assert.equal((await srv.act({ act: 'ask', kind: '99', from, to })).status, 400);

    const tries = [
      { from: '2020-01-01', to, days: { [to]: 1 } },
      { from: '2027-02-29', to: '2027-03-01', days: { '2027-03-01': 1 } }, // no such day
      { from: '2031-03-03', to: '2031-03-03', days: { '2031-03-03': 1 } }, // further than anything is read
      { from, to }, // nothing shown
    ];

    for (const body of tries) assert.equal((await srv.act({ act: 'ask', kind: '78', ...body })).status, 400);

    // not the days the press showed, or half of two: nothing sent
    const shown = [
      { days: { [from]: 1, [days[monday + 1]]: 1, [to]: 1 } },
      { days: { [from]: 0.5, [to]: 0.5 }, half: true },
      { days: { [from]: 8, [to]: 8 } },
      { days: { [from]: 1, [to]: 1 }, unit: 'hours' },
      { days: [from, to] },
    ];

    for (const body of shown) {
      assert.equal((await srv.act({ act: 'ask', kind: '78', from, to, ...body })).status, 409);
    }

    assert.equal(
      (await srv.act({ act: 'ask', who: 'acme/9', kind: '78', from, to, days: { [from]: 1, [to]: 1 } })).status,
      409,
    );

    assert.equal(bamboo.sent.length, 0);

    const asked = await srv.act({
      act: 'ask',
      kind: '78',
      from,
      to,
      days: { [from]: 1, [to]: 1 },
      note: 'Away‮ with\u0007 family',
    });

    assert.equal(asked.status, 200, JSON.stringify(asked.body));

    assert.deepEqual(bamboo.sent, [
      {
        employeeId: 7,
        categoryId: 78,
        startDate: from,
        endDate: to,
        dailyAmounts: [
          { date: from, amount: 1 },
          { date: to, amount: 1 },
        ],
        employeeNote: 'Away  with  family',
      },
    ]);

    assert.equal(asked.body.days[from].requested, 1);
    const again = await srv.act({ act: 'ask', kind: '78', from, to, days: { [from]: 1, [to]: 1 } });

    assert.equal(again.status, 409);
    assert.match(again.body.error, /2 of those days are off or asked for already/);
    assert.equal(bamboo.sent.length, 1, 'nothing more was sent');

    // half a day, its answer lost: found among the requests, so it went through
    bamboo.lose = true;

    const half = await srv.act({
      act: 'ask',
      kind: '78',
      from: days[0],
      to: days[0],
      days: { [days[0]]: 0.5 },
      half: true,
    });

    assert.equal(half.status, 200, JSON.stringify(half.body));
    assert.equal(half.body.days[days[0]].requested, 0.5);
    assert.equal(bamboo.sent.length, 2);

    const gone = await srv.act({ act: 'cancel', id: half.body.made });

    assert.equal(gone.status, 200);
    assert.equal(gone.body.days[days[0]], undefined);
    assert.equal((await srv.act({ act: 'cancel', id: half.body.made })).status, 409, 'once');
    assert.equal((await srv.act({ act: 'cancel', id: '1' })).status, 404);

    // lost again, and the one listed is to another day, or says not whose it is: not known to be this one
    for (const [at, twist] of Object.entries([{ end: days[1] }, { employeeId: undefined }])) {
      const date = days[Number(at) * 2];

      Object.assign(bamboo, { lose: true, twist });
      const other = await srv.act({ act: 'ask', kind: '78', from: date, to: date, days: { [date]: 1 } });

      assert.equal(other.status, 502, JSON.stringify(twist));
      assert.match(other.body.error, /couldn’t confirm/);
      bamboo.list.pop();
    }
  } finally {
    await srv.stop();
    await bamboo.close();
  }
});

test('told: an answer to a request, once, with no kind or comment in it; nothing on the first look', async () => {
  const days = ahead();

  const bamboo = await startFakeBamboo({
    requests: [{ start: days[1], status: 'approved' }, { start: days[3] }, { start: days[5] }],
  });

  const srv = await board(bamboo, { key: false });
  const ear = await listen(srv);

  try {
    writeFileSync(join(srv.dir, 'bamboo-session'), `acme ${bamboo.cookie}\n`, { mode: 0o600 });
    await waitFor(async () => (now => now.at && !now.busy)(await srv.said()), { what: 'the first look' });
    await sleep(300);
    assert.deepEqual(ear.got, [], 'nothing is new on the first look');

    const [, yes, no] = bamboo.list.map(request => request.id);

    bamboo.decide(yes, 'approved');
    bamboo.decide(no, 'denied', 'Too many are out that week');
    await srv.act({ act: 'look' });
    await srv.act({ act: 'look' });
    await waitFor(() => ear.got.length >= 2, { what: 'two alerts' });
    await sleep(300);

    assert.deepEqual(
      ear.got.map(alert => [alert.kind, alert.title]),
      [
        ['bamboo', `${spanWords(days[3], days[3])} approved`],
        ['bamboo', `${spanWords(days[5], days[5])} wasn’t approved`],
      ],
    );

    assert.ok(!JSON.stringify(ear.got).match(/Vacation|Too many/));
    assert.equal((await srv.said()).requests.find(request => request.id === no).note, 'Too many are out that week');
  } finally {
    ear.stop();
    await srv.stop();
    await bamboo.close();
  }
});

// ---- Eden's side ----------------------------------------------------------------------------------------------------

const booked = (eden, date) =>
  eden.made.filter(entry => entry.op === 'book' && entry.input.start_at_parts.date === date).length;

test('Book for me skips a day off and a holiday, not a half day nor one only asked for; cancelled, it books', async () => {
  const days = ahead();
  const [off, half, asked, holiday] = days.slice(1, 5);

  const bamboo = await startFakeBamboo({
    requests: [{ start: off, status: 'approved' }, { start: half, status: 'approved', half: true }, { start: asked }],
    holidays: [{ start: holiday, name: 'Founders’ Day' }],
  });

  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date: '2026-01-05' }] });
  const srv = await board(bamboo, { eden });

  try {
    await waitFor(async () => (await srv.said()).holidays.length, { what: 'the holidays' });
    await srv.config({ eden: { auto: { on: true } } });
    await waitFor(() => booked(eden, half) && booked(eden, asked) && booked(eden, days[5]), { what: 'the other days' });
    await sleep(900);
    assert.deepEqual([booked(eden, off), booked(eden, holiday)], [0, 0]);

    const auto = (await srv.api('api/eden')).body.auto;

    assert.deepEqual(auto.away, { [off]: 'leave', [holiday]: 'holiday' });
    assert.deepEqual(auto.clash, []);

    // coming in on the holiday after all: a desk that day, the day off still none
    assert.equal((await srv.desk({ act: 'off', date: holiday, on: false })).status, 200);
    await waitFor(() => booked(eden, holiday) === 1, { what: 'a desk on the holiday' });
    assert.equal(booked(eden, off), 0);

    // the vacation cancelled in BambooHR: a day like the others
    bamboo.decide(bamboo.list[0].id, 'canceled');
    await srv.act({ act: 'look' });
    await waitFor(() => booked(eden, off) === 1, { what: 'a desk on the day off no more' });
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('Not going on a day you were coming in on: a desk booked meanwhile is said; the coming in alone taken back', async () => {
  const date = ahead()[2];
  const bamboo = await startFakeBamboo({ requests: [{ start: date, status: 'approved' }] });
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date: '2026-01-05' }] });
  const srv = await board(bamboo, { eden });
  const auto = async () => (await srv.api('api/eden')).body.auto;

  try {
    await waitFor(async () => (await auto()).away[date] === 'leave', { what: 'the day off' });
    assert.equal((await srv.desk({ act: 'off', date, on: false })).status, 200);
    assert.deepEqual((await auto()).going, [date]);
    eden.bookings.push({ id: 'elsewhere', deskId: 'desk-hq-4', date, cancelled: false });
    const left = await srv.desk({ act: 'off', date, on: true });

    assert.equal(left.status, 409, JSON.stringify(left.body));
    assert.match(left.body.error, /^Spot 4 is yours that day now/);

    for (const what of ['taken back', 'twice: not a Not going']) {
      assert.equal((await srv.desk({ act: 'off', date, on: true, back: true })).status, 200);
      assert.deepEqual([(await auto()).going, (await auto()).off], [[], []], what);
    }

    assert.equal(eden.made.length, 0);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('a desk on a day off: asked about, kept or let go; the day off cancelled, one found again by a press', async () => {
  const days = ahead();
  const [first, second] = days.slice(1, 3);
  const bamboo = await startFakeBamboo({ requests: [{ start: first, end: second }] });

  const eden = await startFakeEden({
    window: 360,
    past: [
      { desk: 'Spot 3', date: first },
      { desk: 'Spot 3', date: second },
    ],
  });

  const srv = await board(bamboo, { eden });
  const auto = async () => (await srv.api('api/eden')).body.auto;

  try {
    assert.deepEqual((await auto()).clash, [], 'only asked for: the desks stay');
    bamboo.decide(bamboo.list[0].id, 'approved');
    await srv.act({ act: 'look' });
    const { clash } = await auto();

    assert.deepEqual(
      clash.map(entry => [entry.date, entry.desk]),
      [
        [first, 'Spot 3'],
        [second, 'Spot 3'],
      ],
    );

    await sleep(900);
    assert.equal(eden.made.filter(entry => entry.op === 'cancel').length, 0, 'nothing let go unasked');
    assert.equal((await srv.desk({ act: 'keep', days: [{ date: second }] })).status, 200);
    assert.deepEqual([(await auto()).going, (await auto()).kept], [[], [second]], 'kept, and you are off still');
    assert.equal((await srv.desk({ act: 'free', days: [{ date: first, id: 'another' }] })).status, 409);
    assert.equal((await srv.desk({ act: 'free', days: [clash[0]] })).status, 200);
    let now = await auto();

    assert.deepEqual([now.clash, now.back, now.kept, now.away[second]], [[], [], [second], 'leave']);

    bamboo.decide(bamboo.list[0].id, 'canceled');
    await srv.act({ act: 'look' });
    now = await auto();

    assert.deepEqual(
      now.back.map(entry => [entry.date, entry.desk, entry.again?.desk]),
      [[first, 'Spot 3', 'Spot 3']],
    );

    assert.deepEqual([now.going, now.kept], [[], []], 'a day off no more has nothing to keep');

    const made = eden.made.filter(entry => entry.op === 'book').length;

    await srv.config({ eden: { auto: { on: true } } });
    await waitFor(() => eden.made.filter(entry => entry.op === 'book').length > made, { what: 'Book for me' });
    await sleep(900);
    assert.equal(booked(eden, first), 0, 'never again unasked, Book for me on or not');

    const other = (await srv.api('api/eden')).body.days
      .find(day => day.date === first)
      .free.find(desk => desk.desk !== 'Spot 3');

    assert.equal(
      (await srv.desk({ act: 'again', days: [{ date: first, desk: 'gone' }] })).status,
      409,
      'never another',
    );

    assert.equal(booked(eden, first), 0);
    assert.ok(other, 'though one was free');
    assert.equal((await srv.desk({ act: 'again', days: [{ date: first, desk: now.back[0].again.id }] })).status, 200);
    assert.equal(booked(eden, first), 1);
    assert.deepEqual((await auto()).back, []);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('desks: go — let go once approved, but not one booked since, nor on a day an hour short', async () => {
  const days = ahead();
  const date = days[2];
  const short = days[4];

  const bamboo = await startFakeBamboo({
    requests: [{ start: date }, { start: short, status: 'approved', days: { [short]: 0.94 } }],
  });

  const eden = await startFakeEden({
    window: 360,
    past: [
      { desk: 'Spot 3', date },
      { desk: 'Spot 3', date: short },
    ],
  });

  const srv = await board(bamboo, { eden, config: { bamboo: { desks: 'go' } } });
  const cancels = () => eden.made.filter(entry => entry.op === 'cancel').length;

  try {
    await sleep(900);
    assert.equal(cancels(), 0, 'not while it is only asked for');
    bamboo.decide(bamboo.list[0].id, 'approved');
    await srv.act({ act: 'look' });
    await waitFor(() => cancels() === 1, { what: 'the desk let go' });
    await sleep(900);
    assert.equal(cancels(), 1, 'seven and a half hours of eight is asked about, not let go');

    assert.deepEqual(
      (await srv.api('api/eden')).body.auto.clash.map(entry => entry.date),
      [short],
    );

    // booked again by you, from the card: you are coming in
    const said = (await srv.api('api/eden')).body;
    const free = said.days.find(day => day.date === date).free[0];

    assert.equal((await srv.desk({ act: 'book', date, desk: free.id })).status, 200);
    await sleep(900);
    assert.equal(cancels(), 1);
    assert.deepEqual((await srv.api('api/eden')).body.auto.going, [date]);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('approved while Book for me works: seen right before each booking; a restart with BambooHR away keeps it', async () => {
  const days = ahead();
  const [date, after, late] = days.slice(3, 6);
  const bamboo = await startFakeBamboo({ requests: [{ start: date }] });

  const eden = await startFakeEden({
    window: 360,
    past: [{ desk: 'Spot 3', date: '2026-01-05' }],
    taken: { [late]: ['desk-hq-3'] }, // none of yours free
  });

  const srv = await board(bamboo, { eden, env: { BAMBOO_FRESH_MS: '0' } });

  try {
    const gate = eden.hold('AvailableDesksQuery', date);

    await srv.config({ eden: { auto: { on: true, watch: true } } });
    await gate.reached; // Book for me has asked which desks are free that day…
    bamboo.decide(bamboo.list[0].id, 'approved'); // …and now it is a day off
    gate.go();
    await waitFor(() => booked(eden, after) === 1, { what: 'the day after' });
    assert.equal(booked(eden, date), 0);

    bamboo.refuse = true; // and from here BambooHR says nothing more: signed out
    await srv.restart();
    await waitFor(async () => (await srv.api('api/eden')).body.days?.length > 5, { what: 'the office days' });
    assert.equal((await srv.api('api/eden')).body.auto.away[date], 'leave');
    delete eden.taken[late];
    await waitFor(() => booked(eden, late) === 1, { what: 'a pass since the restart' });
    assert.equal(booked(eden, date), 0);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('approved as Eden books that very day: the card asks about the desk, as you did not choose it', async () => {
  const date = ahead()[3];
  const bamboo = await startFakeBamboo({ requests: [{ start: date }] });
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date: '2026-01-05' }] });
  const srv = await board(bamboo, { eden, env: { BAMBOO_FRESH_MS: '0' } });

  try {
    const gate = eden.hold('CustomerColaReservationsBookDeskMutation', date);

    await srv.config({ eden: { auto: { on: true } } });
    await gate.reached;
    bamboo.decide(bamboo.list[0].id, 'approved');
    await srv.act({ act: 'look' });
    await waitFor(async () => (await srv.api('api/eden')).body.auto.away[date] === 'leave', { what: 'the day off' });
    gate.go();

    const { auto } = await waitFor(
      async () => {
        const body = (await srv.api('api/eden')).body;

        return body.auto.clash.length && body;
      },
      { what: 'the desk asked about' },
    );

    await sleep(1000); // and not taken for a choice of yours at the next pass
    const later = (await srv.api('api/eden')).body.auto;

    assert.deepEqual([auto.clash[0].date, later.clash[0]?.date, later.going], [date, date, []]);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

// ---- two things at once ---------------------------------------------------------------------------------------------

test('BambooHR not answering: Book for me waits rather than book on old days off, and goes on once it does', async () => {
  const days = ahead();
  const bamboo = await startFakeBamboo();
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date: '2026-01-05' }] });
  const srv = await board(bamboo, { eden, env: { BAMBOO_FRESH_MS: '0' } });

  try {
    bamboo.add({ start: days[3], status: 'approved' });
    bamboo.down = true;
    await srv.act({ act: 'look' });
    await srv.config({ eden: { auto: { on: true } } });
    await sleep(1500);
    assert.equal(eden.made.length, 0);

    bamboo.down = false;
    await srv.act({ act: 'look' });
    await waitFor(() => booked(eden, days[4]) === 1, { what: 'a desk the day after' });
    assert.equal(booked(eden, days[3]), 0);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('a cancel on its way: no look beside it, and none with the days back after; nothing said is done too', async () => {
  const days = ahead();

  const bamboo = await startFakeBamboo({
    requests: [
      { start: days[2], status: 'approved' },
      { start: days[4], status: 'approved' },
    ],
  });

  const srv = await board(bamboo, { config: { bamboo: { ask: true } } });

  try {
    await waitFor(async () => !(await srv.said()).busy, { what: 'the first look over' });
    const [first, second] = bamboo.list.map(request => request.id);
    const gate = bamboo.hold('POST /time-off');
    const cancelled = srv.act({ act: 'cancel', id: first });

    await gate.reached;
    const asked = bamboo.calls.length;
    const looked = srv.act({ act: 'look' });

    await sleep(400);
    assert.equal(bamboo.calls.length, asked, 'the look waits its turn');
    gate.go();
    assert.equal((await cancelled).status, 200);
    await looked;
    assert.equal((await srv.said()).days[days[2]], undefined);

    // a 204: done, with nothing to read in it
    bamboo.bodyless = true;
    const bare = await srv.act({ act: 'cancel', id: second });

    assert.equal(bare.status, 200, JSON.stringify(bare.body));
    assert.equal(bare.body.days[days[4]], undefined);

    // asking switched off while the press waits behind a look: not sent
    const look = bamboo.hold('GET /employees/0');
    const slow = srv.act({ act: 'look' });

    await look.reached;
    const press = srv.act({ act: 'ask', kind: '78', from: days[2], to: days[2], days: { [days[2]]: 1 } });

    await sleep(200);
    await srv.config({ bamboo: null });
    look.go();
    assert.equal((await press).status, 403);
    await slow;
    assert.equal(bamboo.sent.length, 0);
  } finally {
    await srv.stop();
    await bamboo.close();
  }
});

test('another session in the file: nothing of the one before is kept, sent or let go for it', async () => {
  const days = ahead();
  const date = days[2];
  const bamboo = await startFakeBamboo({ requests: [{ start: date, status: 'approved' }] });
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden, config: { bamboo: { ask: true } } });
  const auto = async () => (await srv.api('api/eden')).body.auto;

  try {
    const { who } = await srv.said();

    assert.equal(who, 'acme/7');
    await waitFor(async () => (await auto()).clash.length === 1, { what: 'the desk asked about' });
    assert.equal((await srv.desk({ act: 'off', date, on: false })).status, 200);
    assert.deepEqual((await auto()).going, [date]);

    // a look with the first one's answers still on their way, and the second one's session is put in its place
    const gate = bamboo.hold('GET /time_off/requests');
    const slow = srv.act({ act: 'look' });

    await gate.reached;
    Object.assign(bamboo, { id: '8', session: 'c'.repeat(40) });
    writeFileSync(join(srv.dir, 'bamboo-session'), `acme PHPSESSID=${'c'.repeat(40)}`, { mode: 0o600 });
    await srv.config({ bamboo: { ask: true, desks: 'go' } });
    gate.go();
    await slow;
    const said = await waitFor(async () => (now => now.who && !now.busy && now)(await srv.said()), { what: 'theirs' });

    assert.equal(said.who, 'acme/8');
    await waitFor(async () => !(await auto()).going.length, { what: 'what the first one said of the day gone' });

    const press = { act: 'ask', kind: '78', from: days[5], to: days[5], days: { [days[5]]: 1 } };

    assert.equal((await srv.act({ ...press, who })).status, 409, 'a press on the first one’s card');
    assert.equal((await srv.act({ ...press, who: undefined })).status, 409, 'or on nobody’s');
    assert.equal(bamboo.sent.length, 0);
    assert.equal((await srv.act({ ...press, who: said.who })).status, 200);
    assert.equal(bamboo.sent[0].employeeId, 8);

    // two pasted at once: one, then the other, and the last is who the board is
    const put = cookie =>
      srv.api('api/bamboo/session', {
        method: 'PUT',
        headers: json,
        body: JSON.stringify({ company: 'acme', cookie }),
      });

    const [bad, good] = await Promise.all([put('b'.repeat(40)), sleep(20).then(() => put('c'.repeat(40)))]);

    assert.deepEqual([bad.status, good.status], [401, 200]);
    assert.deepEqual([good.body.refused, good.body.who], [false, 'acme/8']);

    // signed out while one pasted just before still waits its turn: signed out it is
    const turn = bamboo.hold('GET /employees/0');
    const busy = srv.act({ act: 'look' });

    await turn.reached;
    const late = put('c'.repeat(40));

    await sleep(150);
    const out = srv.api('api/bamboo/session', { method: 'DELETE' });

    await sleep(150);
    turn.go();
    await Promise.all([busy, late, out]);
    assert.equal((await srv.said()).set, false);
    assert.equal(existsSync(join(srv.dir, 'bamboo-session')), false);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('desks: go — Keep it pressed while the board is on it, a setup not saved, a booking Eden holds on to', async () => {
  const days = ahead();
  const [date, held] = days.slice(2, 4);
  const bamboo = await startFakeBamboo({ requests: [{ start: date, end: date }, { start: held }] });

  const eden = await startFakeEden({
    window: 360,
    past: [
      { desk: 'Spot 3', date },
      { desk: 'Spot 3', date: held },
    ],
  });

  eden.fixed.add(held);
  const srv = await board(bamboo, { eden });
  const auto = async () => (await srv.api('api/eden')).body.auto;
  const cancels = () => eden.made.filter(entry => entry.op === 'cancel').length;

  try {
    for (const request of bamboo.list) bamboo.decide(request.id, 'approved');
    await srv.act({ act: 'look' });

    assert.deepEqual(
      (await auto()).clash.map(entry => entry.date),
      [date],
      'one Eden does not let go is not offered',
    );

    const stuck = (await srv.api('api/eden')).body.days.find(day => day.date === held).mine;

    assert.equal((await srv.desk({ act: 'free', days: [{ date: held, id: stuck.id }] })).status, 409);

    // a config file that cannot be written over: the rule is not on either
    await srv.config({ bamboo: { ask: true } });
    const file = join(srv.dir, 'config.json');
    const was = readFileSync(file, 'utf8');

    writeFileSync(file, '{ oops');

    const put = await srv.api('api/config', {
      method: 'PUT',
      headers: json,
      body: JSON.stringify({ bamboo: { desks: 'go' } }),
    });

    assert.ok(put.status >= 400);
    assert.equal((await srv.said()).desks, 'ask');
    writeFileSync(file, was);
    await waitFor(async () => !(await srv.api('api/config')).body.error, { what: 'the file read again' });

    const gate = eden.hold('CustomerColaBrowseMyDesksQuery', date);

    await srv.config({ bamboo: { desks: 'go' } });
    await gate.reached; // the board has set about letting it go
    const keep = srv.desk({ act: 'keep', days: [{ date }] });

    await sleep(200);
    gate.go();
    assert.equal((await keep).status, 200);
    await sleep(1200);
    assert.equal(cancels(), 0);
    assert.deepEqual((await auto()).kept, [date]);

    // a new session of your own in Eden: what you said of your days is still yours
    const paste = cookie =>
      srv.api('api/eden/session', { method: 'PUT', headers: json, body: JSON.stringify({ cookie }) });

    assert.equal((await paste(eden.cookie)).status, 200);
    await sleep(1200);
    assert.deepEqual([cancels(), (await auto()).kept], [0, [date]]);

    // one setting changed from a page whose copy of the rest is old: the rest is the server's
    await srv.config({ bambooSet: { out: false } });
    assert.equal((await srv.said()).desks, 'go');
    await srv.config({ bambooSet: { out: null } });

    // the setup leaving days off alone for a while is not your word taken back
    await srv.config({ bamboo: { desks: 'go', skip: false } });
    await sleep(900);
    await srv.config({ bamboo: { desks: 'go' } });
    await sleep(1200);
    assert.equal(cancels(), 0, 'kept still');
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('letting desks go unasked is for whom it was switched on: not the next employee, the setup written or not', async () => {
  const days = ahead();
  const date = days[2];
  const bamboo = await startFakeBamboo({});
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden, config: { bamboo: { desks: 'go' } } });
  const auto = async () => (await srv.api('api/eden')).body.auto;
  const cancels = () => eden.made.filter(entry => entry.op === 'cancel').length;
  const file = join(srv.dir, 'config.json');

  try {
    await waitFor(async () => (await auto())?.who === 'acme/7', { what: 'whose days off they are' });
    const { who } = (await srv.api('api/eden')).body;

    writeFileSync(file, '{ oops'); // nothing is written over it, so the setup cannot be changed
    Object.assign(bamboo, { id: '8', session: 'c'.repeat(40) });
    bamboo.add({ start: date, status: 'approved' });

    const put = await srv.api('api/bamboo/session', {
      method: 'PUT',
      headers: json,
      body: JSON.stringify({ company: 'acme', cookie: 'c'.repeat(40) }),
    });

    assert.equal(put.body.who, 'acme/8');
    await waitFor(async () => (await auto()).clash.length, { what: 'asked about, not let go' });
    await sleep(900);
    assert.equal(cancels(), 0);

    // and a press from a page that still shows the first one switches it on for nobody
    writeFileSync(file, '{}');
    await waitFor(async () => !(await srv.api('api/config')).body.error, { what: 'the file read again' });

    const on = async away =>
      srv.api('api/config', {
        method: 'PUT',
        headers: json,
        body: JSON.stringify({ bambooSet: { desks: 'go' }, who, away }),
      });

    assert.equal((await on('acme/7')).status, 409);
    await sleep(600);
    assert.equal(cancels(), 0);
    assert.equal((await on('acme/8')).status, 200);
    await waitFor(() => cancels() === 1, { what: 'let go, at their word' });
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('another employee’s days off kept and nothing else: after a restart their desks are asked about, not let go', async () => {
  const date = ahead()[2];
  const bamboo = await startFakeBamboo({});
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden, config: { bamboo: { desks: 'go' } } });
  const auto = async () => (await srv.api('api/eden')).body.auto;
  const keptAuto = () => JSON.parse(readFileSync(join(srv.dir, 'eden-auto.json'), 'utf8'));
  const file = join(srv.dir, 'config.json');
  const was = readFileSync(file, 'utf8');

  try {
    await waitFor(() => existsSync(join(srv.dir, 'eden-auto.json')) && keptAuto().go?.who === 'acme/7', {
      what: 'whose word it is, kept',
    });

    // the next one signs in, and neither the setup nor what Eden's side keeps can be written
    const inTheWay = join(srv.dir, 'eden-auto.json.tmp');

    mkdirSync(inTheWay);
    writeFileSync(file, '{ oops');
    Object.assign(bamboo, { id: '8', session: 'c'.repeat(40) });
    bamboo.add({ start: date, status: 'approved' });

    const put = await srv.api('api/bamboo/session', {
      method: 'PUT',
      headers: json,
      body: JSON.stringify({ company: 'acme', cookie: 'c'.repeat(40) }),
    });

    assert.equal(put.body.who, 'acme/8');
    bamboo.shut.add('employee'); // and who they are is not answered after

    await srv.restart(() => {
      assert.equal(keptAuto().go.who, 'acme/7', 'left there');
      rmdirSync(inTheWay);
      writeFileSync(file, was);
    });

    await waitFor(async () => (await auto())?.clash.length, { what: 'asked about' });
    await sleep(1200);
    assert.equal(eden.made.filter(entry => entry.op === 'cancel').length, 0);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('the employee changed between who they are and their requests: none of those taken, no desk let go on them', async () => {
  const date = ahead()[2];
  const bamboo = await startFakeBamboo({});
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden, config: { bamboo: { desks: 'go' } } });
  const auto = async () => (await srv.api('api/eden')).body.auto;
  const cancels = () => eden.made.filter(entry => entry.op === 'cancel').length;

  try {
    await waitFor(async () => (await auto())?.frees === 'now', { what: 'let go for the first one' });
    const gate = bamboo.hold('/meta/time_off/types');
    const looking = srv.act({ act: 'look' });

    await gate.reached;
    bamboo.id = '8';
    bamboo.add({ start: date, status: 'approved' });
    gate.go();
    await looking;
    let said = await srv.said();

    assert.deepEqual([said.who, said.requests], ['acme/7', []]);
    await sleep(900);
    assert.equal(cancels(), 0);

    // asked again who it is: theirs, and asked about
    await srv.act({ act: 'look' });
    said = await srv.said();
    assert.deepEqual([said.who, said.requests.length], ['acme/8', 1]);
    await waitFor(async () => (await auto()).clash.length, { what: 'asked about' });
    assert.equal((await auto()).frees, null);
    await sleep(900);
    assert.equal(cancels(), 0);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('found to be another employee while a desk is being let go: it stays, after a restart too', async () => {
  const date = ahead()[2];
  const bamboo = await startFakeBamboo({});
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden, config: { bamboo: { desks: 'go' } } });
  const auto = async () => (await srv.api('api/eden')).body.auto;
  const cancels = () => eden.made.filter(entry => entry.op === 'cancel').length;

  try {
    await waitFor(async () => (await auto())?.frees === 'now', { what: 'let go for the first one' });
    const inTheWay = join(srv.dir, 'bamboo-look.json.tmp');
    const mine = eden.hold('CustomerColaBrowseMyDesksQuery', date);

    bamboo.add({ start: date, status: 'approved' });
    await srv.act({ act: 'look' });
    await mine.reached; // theirs, and about to be let go

    // the session is another's by the time the requests are asked for again
    const types = bamboo.hold('/meta/time_off/types');
    const looking = srv.act({ act: 'look' });

    await types.reached;
    mkdirSync(inTheWay); // and what this look found cannot be kept: the file has the last one
    bamboo.id = '8';
    types.go();
    await looking;
    bamboo.shut.add('employee'); // and who it is now is not answered
    mine.go();
    await sleep(900);
    assert.deepEqual([cancels(), (await auto()).frees], [0, 'wait']);

    await srv.restart(() => rmdirSync(inTheWay));
    await waitFor(async () => (await auto())?.clash.length, { what: 'asked about' });
    await sleep(900);
    assert.deepEqual([cancels(), (await auto()).frees], [0, 'wait']);

    // the first one's after all, their days off as they were: let go again
    bamboo.shut.clear();
    bamboo.id = '7';
    await srv.act({ act: 'look' });
    assert.equal((await auto()).frees, 'now');
    await waitFor(() => cancels() === 1, { what: 'let go' });
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('a desk booked elsewhere while BambooHR is asked: seen before the board books one of its own', async () => {
  const date = ahead()[3];
  const bamboo = await startFakeBamboo({});
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date: '2026-01-05' }] });
  const srv = await board(bamboo, { eden, env: { BAMBOO_FRESH_MS: '0' } });

  try {
    const free = eden.hold('AvailableDesksQuery', date);

    await srv.config({ eden: { auto: { on: true } } });
    await free.reached;
    const gate = bamboo.hold('GET /time_off/requests');

    free.go();
    await gate.reached;
    eden.bookings.push({ id: 'mine', deskId: 'desk-hb-1', date, cancelled: false });
    gate.go();
    await waitFor(() => booked(eden, ahead()[4]) === 1, { what: 'the day after' });

    assert.deepEqual(
      eden.bookings.filter(row => row.date === date).map(row => row.id),
      ['mine'],
    );
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('the same press from two pages: one desk let go, one booked again', async () => {
  const days = ahead();
  const date = days[2];
  const bamboo = await startFakeBamboo({ requests: [{ start: date, status: 'approved' }] });
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden });
  const auto = async () => (await srv.api('api/eden')).body.auto;

  try {
    const clash = await waitFor(async () => (await auto()).clash[0], { what: 'the desk asked about' });
    const free = { act: 'free', days: [{ date, id: clash.id }] };

    // two pages press at once: one lets it go, the other finds it gone
    const both = await Promise.all([srv.desk(free), srv.desk(free)]);

    assert.deepEqual(both.map(answer => answer.status).sort(), [200, 409]);
    assert.equal(eden.made.filter(entry => entry.op === 'cancel').length, 1);
    assert.deepEqual([(await auto()).clash, (await auto()).going], [[], []]);

    bamboo.decide(bamboo.list[0].id, 'canceled');
    await srv.act({ act: 'look' });
    const back = await waitFor(async () => (await auto()).back[0], { what: 'offered back' });
    const again = { act: 'again', days: [{ date, desk: back.again.id }] };
    const twice = await Promise.all([srv.desk(again), srv.desk(again)]);

    assert.deepEqual(twice.map(answer => answer.status).sort(), [200, 409]);
    assert.equal(booked(eden, date), 1);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('Not going pressed while Book for me is on that day; a day cancelled offers its desk again at once', async () => {
  const days = ahead();
  const [date, after, off] = days.slice(2, 5);
  const bamboo = await startFakeBamboo({ requests: [{ start: off, status: 'approved' }] });

  const eden = await startFakeEden({
    window: 360,
    past: [
      { desk: 'Spot 3', date: '2026-01-05' },
      { desk: 'Spot 3', date: off },
    ],
  });

  const srv = await board(bamboo, { eden, config: { bamboo: { ask: true } } });
  const auto = async () => (await srv.api('api/eden')).body.auto;

  try {
    const clash = await waitFor(async () => (await auto()).clash[0], { what: 'the desk asked about' });

    assert.equal((await srv.desk({ act: 'free', days: [{ date: off, id: clash.id }] })).status, 200);
    const gate = eden.hold('AvailableDesksQuery', date);

    await srv.config({ eden: { auto: { on: true } } });
    await gate.reached;
    const press = srv.desk({ act: 'off', date, on: true });

    await sleep(200);
    gate.go();
    assert.equal((await press).status, 200);
    await waitFor(() => booked(eden, after) === 1, { what: 'the day after' });
    assert.equal(booked(eden, date), 0);
    assert.deepEqual((await auto()).off, [date]);

    const gone = await srv.act({ act: 'cancel', id: bamboo.list[0].id });

    assert.equal(gone.status, 200, JSON.stringify(gone.body));

    assert.deepEqual(
      (await auto()).back.map(entry => entry.date),
      [off],
    );

    // rows that are no requests are not "none"
    bamboo.add({ start: days[6], status: 'approved' });
    await srv.act({ act: 'look' });

    for (const garbled of /** @type {(true | 'days')[]} */ ([true, 'days'])) {
      bamboo.garbled = garbled;
      await srv.act({ act: 'look' });
      const said = await srv.said();

      assert.equal(said.days[days[6]].approved, 1);
      assert.match(said.error, /not read/);
    }
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('a cancel BambooHR said nothing about, with the board about to let that desk go: kept', async () => {
  const date = ahead()[2];
  const bamboo = await startFakeBamboo({ requests: [{ start: date, status: 'approved' }] });
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden, config: { bamboo: { ask: true } } });

  try {
    await waitFor(async () => (await srv.api('api/eden')).body.auto.clash[0], { what: 'the desk asked about' });
    const asked = eden.hold('CustomerColaBrowseMyDesksQuery', date);

    await srv.config({ bamboo: { ask: true, desks: 'go' } });
    await asked.reached;

    // cancelled meanwhile, for all BambooHR says perhaps: its answer is lost, and the list is not to be had after
    const list = bamboo.hold('GET /time_off/requests');

    bamboo.lose = true;
    const press = srv.act({ act: 'cancel', id: bamboo.list[0].id });

    await list.reached;
    bamboo.down = true;
    list.go();
    assert.equal((await press).status, 502);

    asked.go();
    await sleep(1000);
    assert.equal(eden.made.length, 0);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('a press on another’s card, or with another’s days off by the time it is done: nothing let go, nor booked', async () => {
  const days = ahead();
  const [date, gone, both] = days.slice(2, 5);

  const bamboo = await startFakeBamboo({
    requests: [
      { start: date, status: 'approved' },
      { start: gone, status: 'approved' },
      { start: both, status: 'approved' },
    ],
  });

  const eden = await startFakeEden({
    window: 360,
    past: [
      { desk: 'Spot 3', date },
      { desk: 'Spot 3', date: gone },
      { desk: 'Spot 3', date: both },
    ],
  });

  const srv = await board(bamboo, { eden });
  const auto = async () => (await srv.api('api/eden')).body.auto;

  const swap = id => {
    Object.assign(bamboo, { id, session: id.repeat(40) });

    return srv.api('api/bamboo/session', {
      method: 'PUT',
      headers: json,
      body: JSON.stringify({ company: 'acme', cookie: id.repeat(40) }),
    });
  };

  try {
    const clash = await waitFor(async () => (now => now.length === 3 && now)((await auto()).clash), {
      what: 'all asked',
    });

    const free = { act: 'free', days: [clash.find(entry => entry.date === date)] };

    for (const stale of [{ who: 'someone' }, { who: undefined }, { away: 'acme/9' }, { away: undefined }]) {
      const answer = await srv.desk({ ...free, ...stale });

      assert.equal(answer.status, 409, JSON.stringify(stale));
      assert.ok(answer.body.eden, 'and what it is now');
      assert.equal((await srv.desk({ act: 'keep', days: free.days, ...stale })).status, 409);
    }

    assert.deepEqual([eden.made.length, (await auto()).kept], [0, []]);

    // one day's desk let go, and that day off cancelled: offered back
    assert.equal((await srv.desk({ act: 'free', days: [clash.find(entry => entry.date === gone)] })).status, 200);
    bamboo.decide(bamboo.list[1].id, 'canceled');
    await srv.act({ act: 'look' });
    const back = await waitFor(async () => (await auto()).back[0], { what: 'offered back' });
    const made = eden.made.length;

    // the second one is off that day too, and works the other: neither press is about theirs
    const asked = eden.hold('CustomerColaBrowseMyDesksQuery', date);
    const letting = srv.desk({ act: 'free', days: clash.filter(entry => entry.date !== gone) }); // two at one press

    await asked.reached;
    assert.equal((await swap('8')).status, 200);
    asked.go();
    assert.equal((await letting).status, 409);

    assert.equal((await swap('7')).status, 200);

    assert.deepEqual(
      [eden.made.length, (await auto()).back],
      [made, []],
      'what was the first one’s is offered no more',
    );

    assert.equal((await srv.desk({ act: 'again', days: [{ date: gone, desk: back.again.id }] })).status, 409);

    // there and back while it waits: still not the sign-in it was pressed on
    const held = eden.hold('CustomerColaBrowseMyDesksQuery', date);
    const twice = srv.desk({ act: 'free', days: clash.filter(entry => entry.date !== gone) });

    await held.reached;
    await swap('8');
    await swap('7');
    held.go();
    assert.equal((await twice).status, 409);

    // nor when all that happens while it waits behind another press
    const before = eden.hold('CustomerColaBrowseMyDesksQuery', date);
    const look = srv.desk({ act: 'look' });

    await before.reached;
    const queued = srv.desk({ act: 'free', days: clash.filter(entry => entry.date !== gone) });

    await sleep(200);
    await swap('8');
    await swap('7');
    before.go();
    await look;
    assert.equal((await queued).status, 409);

    // nor when the same session turns out to be another employee's
    const last = eden.hold('CustomerColaBrowseMyDesksQuery', date);
    const third = srv.desk({ act: 'free', days: clash.filter(entry => entry.date !== gone) });

    await last.reached;
    bamboo.id = '8';
    await srv.act({ act: 'look' });
    bamboo.id = '7';
    await srv.act({ act: 'look' });
    last.go();
    assert.equal((await third).status, 409);

    // nor pressed on the first one's card with the second one's sign-in there, not yet known to be theirs
    const naming = bamboo.hold('GET /employees/0');
    const connecting = swap('8');

    await naming.reached;
    const early = srv.desk({ act: 'free', days: clash.filter(entry => entry.date !== gone) });

    await sleep(300);
    naming.go();
    await connecting;
    assert.equal((await early).status, 409);
    assert.equal(eden.made.length, made);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});

test('booked again for a day off that is no more: not once the days off are another’s', async () => {
  const date = ahead()[2];
  const bamboo = await startFakeBamboo({ requests: [{ start: date, status: 'approved' }] });
  const eden = await startFakeEden({ window: 360, past: [{ desk: 'Spot 3', date }] });
  const srv = await board(bamboo, { eden });
  const auto = async () => (await srv.api('api/eden')).body.auto;

  try {
    const clash = await waitFor(async () => (await auto()).clash[0], { what: 'the desk asked about' });

    assert.equal((await srv.desk({ act: 'free', days: [{ date, id: clash.id }] })).status, 200);
    bamboo.decide(bamboo.list[0].id, 'canceled');
    await srv.act({ act: 'look' });
    const back = await waitFor(async () => (await auto()).back[0], { what: 'offered back' });
    const asked = eden.hold('AvailableDesksQuery', date);
    const press = srv.desk({ act: 'again', days: [{ date, desk: back.again.id }] });

    await asked.reached;
    Object.assign(bamboo, { id: '8', session: 'c'.repeat(40) });

    const put = await srv.api('api/bamboo/session', {
      method: 'PUT',
      headers: json,
      body: JSON.stringify({ company: 'acme', cookie: 'c'.repeat(40) }),
    });

    assert.equal(put.status, 200);
    asked.go();
    assert.equal((await press).status, 409);
    assert.equal(booked(eden, date), 0);
  } finally {
    await srv.stop();
    await bamboo.close();
    await eden.close();
  }
});
