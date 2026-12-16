// Book for me and Keep trying (2026-12-15), against a fake Eden (scripts/fakes/fakeeden.mjs): every office day Eden has
// opened booked from your desks in order, none past its window, a day off or one that had a desk of yours never; Undo;
// a day with none free watched, booked when one frees, then switched to your first when that one does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { startFakeEden } from '../scripts/fakes/fakeeden.mjs';

const tmp = tmpDir('peix-test-');

process.env.STATE_FILE = join(tmp, 'state.json');
process.env.CLAUDE_DIR = join(tmp, 'claude');
process.env.USAGE = 'off';
process.env.NOTIFY = 'off';
const { cleanSetup, dateOfStart, officeDays } = await import('../server.mjs');

const HOURS = 360;

const today = () => officeDays([0, 1, 2, 3, 4, 5, 6], Date.now(), 1)[0];

/** The office days Eden has opened, from tomorrow (today is never Book for me's): those whose 00:00 is at most HOURS
 *  ahead. */
const openDays = () =>
  officeDays([1, 2, 3, 4, 5], Date.now(), 40).filter(
    date => date > today() && new Date(`${date}T00:00:00`).getTime() - Date.now() <= HOURS * 3_600_000,
  );

/** A press as the page makes it: with whose desks and days off it shows. */
async function press(srv, body) {
  const said = (await srv.api('api/eden')).body;
  const mine = said.days.find(day => day.date === body.date)?.mine;

  const watch = body.act === 'watch' &&
    body.on && { office: said.office?.id, kind: mine ? 'better' : 'desk', id: mine?.id, seat: mine?.seat };

  return srv.post('api/eden', { who: said.who, away: said.auto?.who, ...watch, ...body });
}

test('cleanSetup: Book for me — on, your desks in order, your floor after them, Keep trying, tell me each', () => {
  assert.deepEqual(
    cleanSetup(
      {
        eden: {
          auto: { on: true, desks: ['desk-2', 'desk-1', 'desk-2', 7, ''], floor: true, watch: true, tell: 'each' },
        },
      },
      true,
    ).setup.eden,
    { auto: { on: true, desks: ['desk-2', 'desk-1'], floor: true, watch: true, tell: 'each' } },
  );

  assert.deepEqual(cleanSetup({ eden: { auto: { on: false, tell: 'loud' } } }, true).setup.eden, {}, 'off: nothing');
  assert.match(cleanSetup({ eden: { auto: [] } }, true).error, /auto: expected/);
});

async function signedIn(eden, env = {}) {
  const srv = await startTestServer({ env: { EDEN_API: eden.url, ...env } });

  writeFileSync(join(srv.dir, 'eden-session'), eden.cookie, { mode: 0o600 });
  await waitFor(async () => (await srv.api('api/eden')).body.days?.length > 5, { what: 'the days' });

  srv.auto = async auto => {
    const put = await srv.api('api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eden: { auto } }),
    });

    assert.equal(put.status, 200, JSON.stringify(put.body));
  };

  return srv;
}

const put = (srv, path, body) =>
  srv.api(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Settings of Eden's as the page puts them: with whose desks it shows. */
const set = async (srv, edenSet) => put(srv, 'api/config', { edenSet, who: (await saidBy(srv)).who });

const saidBy = async srv => (await srv.api('api/eden')).body;
const keptBy = srv => JSON.parse(readFileSync(join(srv.dir, 'eden-auto.json'), 'utf8'));
const onDay = (eden, date) => eden.bookings.filter(row => row.date === date && !row.cancelled).map(row => row.deskId);
const ALL = ['desk-hq-1', 'desk-hq-2', 'desk-hq-3', 'desk-hq-4'];

/** A board signed in to a fake of its own, both closed after. */
async function withEden({ env = {}, ...how }, run) {
  const eden = await startFakeEden({ window: HOURS, ...how });
  let srv = null;

  try {
    srv = await signedIn(eden, env);
    await run(srv, eden);
  } finally {
    await srv?.stop();
    await eden.close();
  }
}

const booksOf = eden => eden.made.filter(entry => entry.op === 'book');

test(
  'Book for me: each open office day from your desks, none past the window, a day off or let go never',
  {
    timeout: 60_000,
  },
  async () => {
    const open = openDays();
    const [first, letGo, dayOff, busy] = open;

    const eden = await startFakeEden({
      window: HOURS,
      taken: { [busy]: ['desk-hq-2'] },
      past: [
        { desk: 'Spot 3', date: '2026-11-02' },
        { desk: 'Spot 3', date: '2026-11-03' },
      ],
    });

    const srv = await signedIn(eden);

    try {
      // a day booked and let go here: it had a desk of yours
      let res = await press(srv, { act: 'book', date: letGo, desk: 'desk-hq-4' });

      assert.equal(res.status, 200, JSON.stringify(res.body));

      res = await press(srv, {
        act: 'cancel',
        id: res.body.days.find(day => day.date === letGo).mine.id,
        seat: 'desk-hq-4',
      });

      assert.equal(res.status, 200);

      res = await press(srv, { act: 'off', date: dayOff, on: true });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.auto.off, [dayOff]);
      assert.equal((await press(srv, { act: 'off', date: '2020-01-01', on: true })).status, 400);

      const before = eden.made.length;

      await sleep(1000);
      assert.equal(eden.made.length, before, 'off by default: nothing booked');

      await srv.auto({ on: true, desks: ['desk-hq-2', 'desk-hq-1'] });

      const want = open.filter(date => ![letGo, dayOff].includes(date));

      await waitFor(() => booksOf(eden).length - 1 === want.length, { what: 'every open day booked', timeout: 30_000 });
      await sleep(1500); // and no more

      const booked = booksOf(eden).slice(1);

      assert.deepEqual(
        booked.map(entry => entry.input.start_at_parts.date),
        want,
        'each open office day from tomorrow, in order, but the day off and the one let go — none past the window',
      );

      assert.deepEqual(
        booked.map(entry => entry.input.location_id),
        want.map(date => (date === busy ? 'desk-hq-1' : 'desk-hq-2')),
        'your first desk, the next where it is taken',
      );

      const summary = (await srv.api('api/eden')).body;

      assert.equal(summary.auto.on, true);

      assert.deepEqual(
        summary.auto.desks.map(desk => [desk.desk, desk.floor]),
        [
          ['Spot 2', '2nd Floor'],
          ['Spot 1', '2nd Floor'],
        ],
      );

      assert.deepEqual(Object.keys(summary.auto.booked).sort(), want);
      assert.equal(summary.auto.next.date > open.at(-1), true, 'the next day to open, past them');
      assert.equal(summary.days.find(day => day.date === first).mine.seat, 'desk-hq-2');
      assert.equal(statSync(join(srv.dir, 'eden-auto.json')).mode & 0o777, 0o600);

      // Undo: let go, and not booked again
      res = await press(srv, { act: 'undo', id: summary.auto.booked[first] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(eden.made.at(-1).op, 'cancel');
      assert.equal((await press(srv, { act: 'undo', id: 'res-999' })).status, 404);

      const count = booksOf(eden).length;

      await srv.auto({ on: true, desks: ['desk-hq-1'] }); // another pass at once
      await sleep(1500);
      assert.equal(booksOf(eden).length, count, 'a day undone is not booked again');

      // Not going, on a day the board booked: its desk let go, the day off, not booked again
      const shown = (await srv.api('api/eden')).body.days.find(entry => entry.mine && entry.date > first);

      assert.ok(shown, 'a day shown with a desk of yours');
      res = await press(srv, { act: 'off', date: shown.date, on: true, cancel: 'res-999' });
      assert.equal(res.status, 404, 'only the desk the board shows');
      res = await press(srv, { act: 'off', date: shown.date, on: true, cancel: shown.mine.id, seat: shown.mine.seat });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(eden.made.at(-1), { op: 'cancel', id: shown.mine.id });
      assert.ok(res.body.auto.off.includes(shown.date));
      assert.equal(res.body.days.find(entry => entry.date === shown.date).mine, null);
      assert.equal(res.body.auto.booked[shown.date], undefined);

      // booked by hand after all: going again
      res = await press(srv, { act: 'book', date: shown.date, desk: 'desk-hq-4' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.ok(!res.body.auto.off.includes(shown.date), 'a desk booked: going');

      const log = JSON.parse(readFileSync(join(srv.dir, 'eden-auto.json'), 'utf8')).log;

      assert.deepEqual(log.at(-1), { ...log.at(-1), date: first, what: 'undone' });
    } finally {
      await srv.stop();
      await eden.close();
    }
  },
);

test(
  'Keep trying: a full day watched, booked when a desk frees, then switched to your first',
  {
    timeout: 60_000,
  },
  async () => {
    const open = openDays();
    const day = open[1];
    const others = Object.fromEntries(open.filter(date => date !== day).map(date => [date, []]));

    const eden = await startFakeEden({
      window: HOURS,
      taken: { ...others, [day]: ['desk-hq-1', 'desk-hq-2', 'desk-hq-3', 'desk-hq-4'] },
    });

    const srv = await signedIn(eden);

    try {
      for (const date of open) if (date !== day) await press(srv, { act: 'off', date, on: true });
      await srv.auto({ on: true, desks: ['desk-hq-2', 'desk-hq-1'], watch: true });

      let summary = await waitFor(
        async () => {
          const body = (await srv.api('api/eden')).body;

          return body.auto.watching[day] === 'desk' && body;
        },
        { what: 'the full day watched' },
      );

      assert.deepEqual(
        summary.auto.log.map(entry => [entry.date, entry.what]),
        [[day, 'none']],
      );

      eden.taken[day] = ['desk-hq-2', 'desk-hq-3', 'desk-hq-4']; // Spot 1 freed

      summary = await waitFor(
        async () => {
          const body = (await srv.api('api/eden')).body;

          return body.auto.watching[day] === 'better' && body;
        },
        { what: 'Spot 1 booked, a better one watched for' },
      );

      assert.deepEqual(
        booksOf(eden).map(entry => entry.input.location_id),
        ['desk-hq-1'],
      );

      eden.taken[day] = ['desk-hq-3', 'desk-hq-4']; // Spot 2, your first, freed

      await waitFor(async () => !(await srv.api('api/eden')).body.auto.watching[day], { what: 'switched, done' });

      const edit = eden.made.find(entry => entry.op === 'edit');

      assert.equal(edit.input.location_id, 'desk-hq-2');
      assert.ok(!eden.made.some(entry => entry.op === 'cancel'), 'never let go to switch');
      assert.equal(eden.bookings.find(row => row.date === day && !row.cancelled).deskId, 'desk-hq-2');
      summary = (await srv.api('api/eden')).body;

      assert.deepEqual(
        summary.auto.log.map(entry => [entry.what, entry.desk ?? null, entry.from ?? null]),
        [
          ['none', null, null],
          ['book', 'Spot 1', null],
          ['switch', 'Spot 2', 'Spot 1'],
        ],
      );

      // your own watch, Book for me off: a day you settled on, switched as one frees
      await srv.auto({ desks: ['desk-hq-3'] });
      const next = open[2];

      eden.taken[next] = ['desk-hq-3'];
      await press(srv, { act: 'off', date: next, on: false });
      let res = await press(srv, { act: 'book', date: next, desk: 'desk-hq-4' });

      assert.equal(res.status, 200, JSON.stringify(res.body));
      res = await press(srv, { act: 'watch', date: next, on: true });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.auto.watching[next], 'better');
      eden.taken[next] = [];
      await waitFor(async () => !(await srv.api('api/eden')).body.auto.watching[next], { what: 'your watch, done' });
      assert.equal(eden.bookings.find(row => row.date === next && !row.cancelled).deskId, 'desk-hq-3');
    } finally {
      await srv.stop();
      await eden.close();
    }
  },
);

// ---- what it must never do ------------------------------------------------------------------------------------------

test('dateOfStart: the office’s day when it says its zone, this machine’s when it says UTC', () => {
  assert.equal(dateOfStart('2026-12-17T00:00:00+14:00'), '2026-12-17');
  assert.equal(dateOfStart('2026-12-17T00:00:00-11:00'), '2026-12-17');
  assert.equal(dateOfStart('2026-12-17T12:00:00Z'), '2026-12-17');
  assert.equal(dateOfStart('2026-12-17'), '2026-12-17');
  assert.equal(dateOfStart('soon'), '');
});

test('a watch ends with a desk of yours that came and went, or is in another office: nothing booked', async () => {
  const [gone, elsewhere, again] = openDays();

  await withEden({ taken: { [gone]: [...ALL], [elsewhere]: [...ALL], [again]: [...ALL] } }, async (srv, eden) => {
    await srv.auto({ desks: ['desk-hq-1'] });
    // a day that had one, let go: a watch pressed after that is a new wish
    eden.bookings.push({ id: 'old-1', deskId: 'desk-hq-4', date: again, cancelled: true });

    for (const date of [gone, elsewhere, again]) {
      const res = await press(srv, { act: 'watch', date, on: true });

      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.auto.watching[date], 'desk');
    }

    // in Eden itself, between two passes
    eden.bookings.push({ id: 'own-1', deskId: 'desk-hq-1', date: gone, cancelled: true });
    eden.bookings.push({ id: 'own-2', deskId: 'desk-hb-1', date: elsewhere, cancelled: false });
    eden.taken[gone] = eden.taken[elsewhere] = eden.taken[again] = [];

    await waitFor(async () => !Object.keys((await saidBy(srv)).auto.watching).length, { what: 'the watches over' });

    assert.deepEqual(
      booksOf(eden).map(entry => entry.input.start_at_parts.date),
      [again],
    );
  });
});

test('a watch is its office’s and its weekday’s: it waits while either is another, and can always be stopped', async () => {
  const [date, other] = openDays().slice(2);

  await withEden({ taken: { [date]: [...ALL], [other]: [...ALL] } }, async (srv, eden) => {
    const watches = async () => (await saidBy(srv)).auto.watches.map(one => [one.date, one.rests, one.office]);
    const weekday = new Date(`${date}T12:00:00`).getDay();

    await srv.auto({ desks: ['desk-hq-1', 'desk-hb-1'] });
    await press(srv, { act: 'watch', date, on: true });
    await press(srv, { act: 'watch', date: other, on: true });

    await put(srv, 'api/config', { edenSet: { office: 'Harbour' } });
    await waitFor(async () => (await saidBy(srv)).days.length > 5, { what: 'Harbour’s days' });

    assert.deepEqual(await watches(), [
      [date, 'office', 'HQ'],
      [other, 'office', 'HQ'],
    ]);

    assert.deepEqual((await saidBy(srv)).auto.watching, {}, 'none of them on Harbour’s card');
    await sleep(1200);
    assert.equal(eden.made.length, 0, 'nothing booked in the other office');
    assert.equal((await press(srv, { act: 'watch', date: other, on: false })).status, 200);

    const days = [1, 2, 3, 4, 5].filter(day => day !== weekday);

    await put(srv, 'api/config', { edenSet: { office: null, days } });
    eden.taken[date] = [];
    await waitFor(async () => (await saidBy(srv)).office.name === 'HQ', { what: 'HQ again' });
    await waitFor(async () => (await saidBy(srv)).days.length > 4, { what: 'its days' });
    await sleep(1200);
    assert.equal(eden.made.length, 0, 'nor on a weekday that is no office day');
    assert.deepEqual(await watches(), [[date, 'day', 'HQ']]);
    const res = await press(srv, { act: 'watch', date, on: false });

    assert.deepEqual([res.status, res.body.auto.watches], [200, []]);
  });
});

test('Keep trying: on late, it takes up a day found full; a watch stopped, or the setting off, books nothing', async () => {
  const [full, second] = openDays().slice(1);

  await withEden({ taken: { [full]: [...ALL], [second]: [...ALL] } }, async (srv, eden) => {
    await srv.auto({ on: true, desks: ['desk-hq-1'] });

    await waitFor(async () => (await saidBy(srv)).auto.log.filter(one => one.what === 'none').length === 2, {
      what: 'both full, said',
    });

    eden.taken[second] = [];
    await sleep(1500);
    assert.deepEqual(onDay(eden, second), [], 'looked at once, Keep trying off');
    eden.taken[second] = [...ALL];

    await put(srv, 'api/config', { edenSet: { auto: { watch: true } } });
    await waitFor(async () => Object.keys((await saidBy(srv)).auto.watching).length === 2, { what: 'both watched' });

    assert.equal((await press(srv, { act: 'watch', date: full, on: false })).status, 200);
    eden.taken[full] = [];
    await sleep(1500);
    assert.deepEqual(onDay(eden, full), [], 'stopped: left alone by Book for me too');

    await put(srv, 'api/config', { edenSet: { auto: { watch: null } } });
    assert.deepEqual(keptBy(srv).watch, {}, 'written down at once, for the next start');
    eden.taken[second] = [];
    await srv.restart();
    await sleep(2000);
    assert.deepEqual(onDay(eden, second), []);
  });
});

test('your own switch: the one shown or none; nothing better is watched for after it, and Undo is not its', async () => {
  const [date, next] = openDays().slice(1);

  await withEden({ taken: { [date]: ['desk-hq-1'], [next]: ['desk-hq-1'] } }, async (srv, eden) => {
    await srv.auto({ on: true, desks: ['desk-hq-1', 'desk-hq-2'], watch: true });

    const said = await waitFor(
      async () => {
        const body = await saidBy(srv);

        return body.auto.watching[date] === 'better' && body.auto.watching[next] === 'better' && body;
      },
      { what: 'a desk on each, a better one watched for' },
    );

    const mine = said.days.find(day => day.date === date).mine;
    const on = { id: mine.id, seat: mine.seat };
    let res = await press(srv, { act: 'move', date, desk: 'desk-hq-3', ...on });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.auto.watching[date], undefined);
    assert.equal(res.body.auto.booked[date], undefined, 'no Undo of a desk you chose');
    assert.equal((await press(srv, { act: 'undo', id: mine.id })).status, 404);

    // a page that still shows the first desk
    const made = eden.made.length;

    for (const act of ['move', 'cancel']) {
      res = await press(srv, { act, date, desk: 'desk-hq-4', ...on });
      assert.equal(res.status, 409, act);
      assert.match(res.body.error, /^Spot 3 is yours that day now/);
    }

    assert.equal(eden.made.length, made, 'neither asked of Eden');

    // the other one moved in Eden itself, before the first desk frees
    const row = eden.bookings.find(one => one.date === next && !one.cancelled);

    row.deskId = 'desk-hq-4';
    eden.taken[date] = eden.taken[next] = [];
    await waitFor(async () => !(await saidBy(srv)).auto.watching[next], { what: 'its watch over' });
    await sleep(1000);
    assert.deepEqual([onDay(eden, date), onDay(eden, next)], [['desk-hq-3'], ['desk-hq-4']]);
    res = await press(srv, { act: 'undo', id: row.id });
    assert.ok([404, 409].includes(res.status), 'nor is it the board’s to undo');
    assert.deepEqual(onDay(eden, next), ['desk-hq-4']);
  });
});

test('the setup changed while a desk is looked for: the order as it is now, and nothing once Eden is off', async () => {
  const date = openDays()[2];

  await withEden({}, async (srv, eden) => {
    for (const day of openDays()) if (day !== date) await press(srv, { act: 'off', date: day, on: true });
    let gate = eden.hold('CustomerColaReservationsHistoryQuery');
    const free = eden.hold('AvailableDesksQuery', date);

    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await gate.reached;
    gate.go();
    await free.reached;
    gate = eden.hold('CustomerColaReservationsHistoryQuery'); // the last thing asked before a booking
    free.go();
    await gate.reached;
    await put(srv, 'api/config', { edenSet: { auto: { desks: ['desk-hq-3'] } } });
    gate.go();
    await waitFor(() => onDay(eden, date).length, { what: 'the day booked' });
    assert.deepEqual(onDay(eden, date), ['desk-hq-3']);
  });

  await withEden({}, async (srv, eden) => {
    const gate = eden.hold('AvailableDesksQuery', date);

    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await gate.reached;
    await put(srv, 'api/config', { edenSet: { on: false } });
    const before = booksOf(eden).length;

    gate.go();
    await sleep(1200);
    assert.equal(booksOf(eden).length, before);
  });
});

test('one setting at a time: a page behind another does not switch Book for me on again', async () => {
  await withEden({}, async srv => {
    await srv.auto({ on: true, desks: ['desk-hq-1'], watch: true });
    await put(srv, 'api/config', { edenSet: { office: 'Harbour' } });
    await put(srv, 'api/config', { edenSet: { auto: { on: null } } });
    const res = await put(srv, 'api/config', { edenSet: { remind: '16:00', auto: { tell: 'each' } } });

    assert.deepEqual(res.body.config.eden, {
      office: 'Harbour',
      remind: '16:00',
      auto: { desks: ['desk-hq-1'], watch: true, tell: 'each' },
    });
  });
});

test('another account: Book for me is off till they switch it on, the first one back or not', async () => {
  const me = { id: 'cust-a', name: 'Ada Quill' };

  await withEden({ me, taken: Object.fromEntries(openDays().map(date => [date, [...ALL]])) }, async (srv, eden) => {
    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await waitFor(async () => (await saidBy(srv)).auto.log.length, { what: 'a pass' });
    assert.equal((await srv.api('api/eden/session', { method: 'DELETE' })).status, 200);
    Object.assign(me, { id: 'cust-b', name: 'Ben Reed' });
    for (const date of openDays()) eden.taken[date] = [];
    await srv.restart();
    let said = (await put(srv, 'api/eden/session', { cookie: eden.cookie })).body;

    assert.deepEqual([said.name, said.auto.on], ['Ben Reed', false]);
    assert.equal((await srv.api('api/config')).body.eden.auto.on, undefined);
    await sleep(1200);
    assert.equal(eden.made.length, 0);

    assert.equal(
      (await put(srv, 'api/config', { edenSet: { auto: { on: true } }, who: 'cust-a' })).status,
      409,
      'a press of the first one’s',
    );

    assert.equal((await set(srv, { auto: { on: true } })).status, 200);
    await waitFor(() => booksOf(eden).length, { what: 'switched on by them' });
    said = await saidBy(srv);
    assert.equal(said.auto.on, true);
  });
});

test('an answer not whole, or lost: nothing is taken for an empty day, and nothing done is said to have failed', async () => {
  const [date, next] = openDays().slice(1);
  const MINE = 'CustomerColaBrowseMyDesksQuery';
  const HISTORY = 'CustomerColaReservationsHistoryQuery';

  await withEden({}, async (srv, eden) => {
    for (const [op, how] of [
      [HISTORY, 'null'],
      [HISTORY, 'part'],
      [HISTORY, 'error'],
    ]) {
      eden.broken.set(op, how);
      await srv.auto({ on: true, desks: ['desk-hq-1'], ...(how === 'part' && { tell: 'each' }) });
      await sleep(900);
      assert.equal(eden.made.length, 0, `${op}: ${how}`);
      eden.broken.clear();
      await srv.auto({});
    }

    // lost on the way back, each of them, and the day not to be read whole again either
    eden.broken.set('ColaDayInfoQuery', 'error');
    eden.lose('CustomerColaReservationsBookDeskMutation');
    let res = await press(srv, { act: 'book', date, desk: 'desk-hq-1' });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    let { mine } = res.body.days.find(day => day.date === date);

    assert.equal(mine.seat, 'desk-hq-1');
    eden.lose('CustomerColaReservationsEditDeskMutation');
    res = await press(srv, { act: 'move', date, desk: 'desk-hq-2', id: mine.id, seat: mine.seat });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    ({ mine } = res.body.days.find(day => day.date === date));
    eden.lose('CustomerColaReservationsCancelDeskMutation');
    res = await press(srv, { act: 'cancel', id: mine.id, seat: mine.seat });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(onDay(eden, date), []);
    assert.equal(eden.made.length, 3, 'each asked once');

    // lost, and whether it was done not to be known: said so; pressed again, it is found
    const gate = eden.hold('CustomerColaReservationsBookDeskMutation');
    const pressed = press(srv, { act: 'book', date: next, desk: 'desk-hq-1' });

    await gate.reached;
    eden.lose('CustomerColaReservationsBookDeskMutation');
    eden.broken.set(MINE, 'null');
    gate.go();
    res = await pressed;
    assert.equal(res.status, 502);
    assert.match(res.body.error, /may have gone through/);
    eden.broken.clear();
    res = await press(srv, { act: 'book', date: next, desk: 'desk-hq-2' });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /^Spot 1 is yours that day already/);
    assert.deepEqual(onDay(eden, next), ['desk-hq-1']);
  });
});

test('every booking ahead is read, whatever the office’s zone: a day that had a desk is not booked', async () => {
  const open = openDays();
  const had = open[4];

  await withEden({ zone: '+14:00' }, async (srv, eden) => {
    // more than a page of them, the one that counts on the last
    for (let at = 0; at < 120; at++) {
      eden.bookings.push({ id: `far-${at}`, deskId: 'desk-hq-4', date: `2099-01-${(at % 28) + 1}`, cancelled: true });
    }

    eden.bookings.push({ id: 'had', deskId: 'desk-hb-1', date: had, cancelled: true });
    await srv.auto({ on: true, desks: ['desk-hq-1'] });

    await waitFor(() => booksOf(eden).length >= open.length - 1, { what: 'the open days booked', timeout: 30_000 });
    await sleep(800);

    assert.deepEqual(
      booksOf(eden).map(entry => entry.input.start_at_parts.date),
      open.filter(date => date !== had),
    );
  });
});

test('Not going as the board books that day: the desk is said, and let go by the next press', async () => {
  const date = openDays()[3];

  await withEden({}, async (srv, eden) => {
    const gate = eden.hold('CustomerColaReservationsBookDeskMutation', undefined);

    for (const day of openDays()) if (day !== date) await press(srv, { act: 'off', date: day, on: true });
    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await gate.reached;
    const pressed = press(srv, { act: 'off', date, on: true });

    await sleep(200);
    gate.go();
    let res = await pressed;

    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.match(res.body.error, /^Spot 1 is yours that day now/);
    assert.ok(!res.body.eden.auto.off.includes(date));
    const { mine } = res.body.eden.days.find(day => day.date === date);

    eden.fixed.add(date);
    res = await press(srv, { act: 'off', date, on: true, cancel: mine.id, seat: mine.seat });
    assert.equal(res.status, 409, 'one Eden does not let go');
    assert.ok(!eden.made.some(entry => entry.op === 'cancel'), 'not even asked');
    eden.fixed.clear();
    res = await press(srv, { act: 'off', date, on: true, cancel: mine.id, seat: mine.seat });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual([onDay(eden, date), res.body.auto.off.includes(date)], [[], true]);
  });
});

test('what you said cannot be written down: you are told, and nothing is booked unasked till it can', async () => {
  const date = openDays()[1];

  await withEden({}, async (srv, eden) => {
    const inTheWay = join(srv.dir, 'eden-auto.json.tmp');

    mkdirSync(inTheWay);
    const res = await press(srv, { act: 'off', date, on: true });

    assert.equal(res.status, 500);
    assert.match(res.body.error, /could not write it down/);
    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await sleep(1000);
    assert.equal(eden.made.length, 0);
    rmdirSync(inTheWay);
    await waitFor(() => booksOf(eden).length > 2, { what: 'Book for me, once it can' });
    assert.deepEqual(onDay(eden, date), [], 'what you said still holds');
    assert.ok(keptBy(srv).off.includes(date));
  });
});

test('a watch is for what the page showed: another office, a desk let go or come since, and none is begun', async () => {
  const [date, next] = openDays().slice(1);

  await withEden({}, async (srv, eden) => {
    let res = await press(srv, { act: 'book', date, desk: 'desk-hq-4' });
    const { mine } = res.body.days.find(day => day.date === date);

    // let go on one page, a better one than it asked for on the other
    assert.equal((await press(srv, { act: 'cancel', id: mine.id, seat: mine.seat })).status, 200);
    const better = { act: 'watch', date, on: true, kind: 'better', id: mine.id, seat: mine.seat };

    res = await press(srv, better);
    assert.equal(res.status, 409, JSON.stringify(res.body));
    res = await press(srv, { ...better, kind: 'desk', office: 'loc-harbour' });
    assert.equal(res.status, 409, 'pressed on another office');
    res = await press(srv, { ...better, kind: undefined });
    assert.equal(res.status, 409, 'for neither');

    // a day that got a desk since it was shown with none
    assert.equal((await press(srv, { act: 'book', date: next, desk: 'desk-hq-4' })).status, 200);
    res = await press(srv, { act: 'watch', date: next, on: true, kind: 'desk' });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /^Spot 4 is yours that day now/);
    await sleep(900);
    assert.deepEqual([onDay(eden, date), onDay(eden, next)], [[], ['desk-hq-4']]);
    assert.deepEqual((await saidBy(srv)).auto.watches, []);
  });
});

test('a better desk is for the booking it was asked for: another on the same desk stays where it is', async () => {
  const date = openDays()[1];

  await withEden({ taken: { [date]: ['desk-hq-1'] } }, async (srv, eden) => {
    await srv.auto({ desks: ['desk-hq-1', 'desk-hq-2'] });
    assert.equal((await press(srv, { act: 'book', date, desk: 'desk-hq-2' })).status, 200);
    assert.equal((await press(srv, { act: 'watch', date, on: true })).status, 200);
    const gate = eden.hold('CustomerColaBrowseMyDesksQuery', date);

    await gate.reached; // between two looks, in Eden: that one let go, and the same desk booked again
    eden.bookings.find(row => row.date === date).cancelled = true;
    eden.bookings.push({ id: 'again', deskId: 'desk-hq-2', date, cancelled: false });
    eden.taken[date] = [];
    gate.go();
    await waitFor(async () => !(await saidBy(srv)).auto.watches.length, { what: 'the watch over' });
    await sleep(600);
    assert.deepEqual(onDay(eden, date), ['desk-hq-2']);
    assert.ok(!eden.made.some(entry => entry.op === 'edit'));
  });
});

test('kept by an older board, not saying which office, booking or desk: neither watched nor undone', async () => {
  const [date, next, third] = openDays().slice(1);

  await withEden({}, async (srv, eden) => {
    assert.equal((await press(srv, { act: 'book', date: next, desk: 'desk-hq-4' })).status, 200);
    const row = eden.bookings.find(entry => entry.date === next);

    await srv.restart(() => {
      const file = join(srv.dir, 'eden-auto.json');
      const kept = JSON.parse(readFileSync(file, 'utf8'));

      writeFileSync(
        file,
        JSON.stringify({
          ...kept,
          watch: { [date]: { kind: 'desk', by: 'you', at: 0 }, [next]: { kind: 'better', by: 'you', at: 0 } },
          booked: { [next]: row.id, [third]: { id: row.id } },
        }),
      );
    });

    await waitFor(async () => (await saidBy(srv)).days?.length > 5, { what: 'the days' });
    const said = await saidBy(srv);

    assert.deepEqual([said.auto.watches, said.auto.booked], [[], {}]);
    assert.equal((await press(srv, { act: 'undo', id: row.id })).status, 404);
    await sleep(900);
    assert.deepEqual([onDay(eden, date), onDay(eden, next)], [[], ['desk-hq-4']]);
  });
});

test('letting desks go is not switched on before BambooHR has said whose days off they are', async () => {
  await withEden({}, async srv => {
    const { who } = await saidBy(srv);
    const res = await put(srv, 'api/config', { bambooSet: { desks: 'go' }, who, away: null });

    assert.equal(res.status, 409);
    assert.match(res.body.error, /BambooHR has not said who you are/);
    assert.equal((await srv.api('api/config')).body.bamboo?.desks, undefined);
  });
});

test('nothing said of whether it was done: looked for, and not taken for done', async () => {
  const date = openDays()[1];

  await withEden({}, async (srv, eden) => {
    eden.broken.set('CustomerColaReservationsBookDeskMutation', 'mute');
    let res = await press(srv, { act: 'book', date, desk: 'desk-hq-1' });

    assert.notEqual(res.status, 200);
    eden.broken.clear();
    res = await press(srv, { act: 'book', date, desk: 'desk-hq-1' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { mine } = res.body.days.find(day => day.date === date);

    eden.broken.set('CustomerColaReservationsEditDeskMutation', 'mute');
    eden.broken.set('CustomerColaReservationsCancelDeskMutation', 'mute');
    res = await press(srv, { act: 'move', date, desk: 'desk-hq-2', id: mine.id, seat: mine.seat });
    assert.notEqual(res.status, 200);
    res = await press(srv, { act: 'cancel', id: mine.id, seat: mine.seat });
    assert.notEqual(res.status, 200);
    assert.equal((await saidBy(srv)).days.find(day => day.date === date).mine.seat, 'desk-hq-1', 'yours still');
    assert.deepEqual(onDay(eden, date), ['desk-hq-1']);
  });
});

test('Not going while Eden does not say what you have: kept, and you are told to look', async () => {
  const date = openDays()[1];

  await withEden({}, async (srv, eden) => {
    eden.broken.set('CustomerColaBrowseMyDesksQuery', 'error');
    const res = await press(srv, { act: 'off', date, on: true });

    assert.equal(res.status, 502);
    assert.match(res.body.error, /did not say if a desk is yours/);
    assert.ok(res.body.eden.auto.off.includes(date));
    assert.ok(keptBy(srv).off.includes(date));
  });
});

test('a history that goes no further than its first page: nothing booked on the strength of it', async () => {
  await withEden({}, async (srv, eden) => {
    for (let at = 0; at < 80; at++) {
      eden.bookings.push({ id: `far-${at}`, deskId: 'desk-hq-4', date: `2099-01-${(at % 28) + 1}`, cancelled: true });
    }

    eden.broken.set('CustomerColaReservationsHistoryQuery', 'again');
    const asked = eden.calls.CustomerColaReservationsHistoryQuery;

    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await waitFor(() => eden.calls.CustomerColaReservationsHistoryQuery > asked + 1, { what: 'the history asked' });
    await sleep(900);
    assert.equal(eden.made.length, 0);
  });
});

test('a booking ahead that says neither which nor when: nothing booked on a history with that in it', async () => {
  await withEden({}, async (srv, eden) => {
    eden.broken.set('CustomerColaReservationsHistoryQuery', 'less');
    const asked = eden.calls.CustomerColaReservationsHistoryQuery;

    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await waitFor(() => eden.calls.CustomerColaReservationsHistoryQuery > asked, { what: 'the history asked' });
    await sleep(900);
    assert.equal(eden.made.length, 0);
  });
});

test('one day watched that Eden garbles does not hold up the others', async () => {
  const [bad, good] = openDays().slice(1);

  await withEden({ taken: { [bad]: [...ALL], [good]: [...ALL] } }, async (srv, eden) => {
    await srv.auto({ desks: ['desk-hq-1'] });
    for (const date of [bad, good]) assert.equal((await press(srv, { act: 'watch', date, on: true })).status, 200);
    eden.broken.set(`CustomerColaBrowseMyDesksQuery ${bad}`, 'error');
    eden.taken[good] = [];
    await waitFor(() => onDay(eden, good).length, { what: 'the other day booked' });
    assert.deepEqual(onDay(eden, bad), []);
  });

  // nor Book for me's: the days after it are booked in the same pass
  await withEden({}, async (srv, eden) => {
    eden.broken.set(`AvailableDesksQuery ${bad}`, 'error');
    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await waitFor(() => onDay(eden, good).length, { what: 'the day after it booked' });
    assert.deepEqual(onDay(eden, bad), []);
  });
});

test('another session while the board was down: nothing of the last one’s is shown till Eden says whose it is', async () => {
  const me = { id: 'cust-a', name: 'Ada Quill' };
  const date = openDays()[1];

  await withEden({ me }, async (srv, eden) => {
    assert.equal((await press(srv, { act: 'off', date, on: true })).status, 200);
    const gate = eden.hold('CustomerColaBrowseLocationsQuery');

    await srv.restart(() => {
      Object.assign(me, { id: 'cust-b', name: 'Ben Reed' });
      writeFileSync(join(srv.dir, 'eden-session'), `${eden.cookie}`, { mode: 0o600 });
    });

    await gate.reached;
    const before = await saidBy(srv);

    assert.deepEqual([before.who ?? null, before.auto], [null, null]);
    gate.go();
    const after = await waitFor(async () => (said => said.who && said)(await saidBy(srv)), { what: 'who it is' });

    assert.deepEqual([after.who, after.auto.off], ['cust-b', []]);
  });
});

test('an answer without its part renews no session', async () => {
  await withEden({ env: { EDEN_RENEW_MS: '0' } }, async (srv, eden) => {
    eden.broken.set('ColaDayInfoQuery', 'null');
    eden.broken.set('CustomerBusinessDeskSettingsQuery', 'null');
    assert.equal((await press(srv, { act: 'look' })).status, 200);
    assert.ok(eden.calls.CustomerBusinessDeskSettingsQuery > 1 && eden.calls.ColaDayInfoQuery > 5);
    assert.ok(!eden.cookies.some(cookie => cookie?.startsWith('broken-')));
    assert.ok(!readFileSync(join(srv.dir, 'eden-session'), 'utf8').startsWith('broken-'));
  });
});

test('history in shorter pages than asked for: still read to its end', async () => {
  const [date, next] = openDays().slice(1);

  await withEden({}, async (srv, eden) => {
    for (let at = 0; at < 30; at++) {
      eden.bookings.push({ id: `far-${at}`, deskId: 'desk-hq-4', date: `2099-01-${(at % 28) + 1}`, cancelled: true });
    }

    eden.bookings.push({ id: 'harbour', deskId: 'desk-hb-1', date, cancelled: false });
    eden.broken.set('CustomerColaReservationsHistoryQuery', 'short');
    await srv.auto({ on: true, desks: ['desk-hq-1'] });
    await waitFor(() => onDay(eden, next).length, { what: 'the day after' });
    assert.deepEqual(onDay(eden, date), ['desk-hb-1']);
  });
});

test('switched on where it cannot be written down whose it is: not on, so nor another’s after a restart', async () => {
  const me = { id: 'cust-a', name: 'Ada Quill' };

  await withEden({ me }, async (srv, eden) => {
    const inTheWay = join(srv.dir, 'eden-auto.json.tmp');

    mkdirSync(inTheWay);
    const res = await set(srv, { auto: { on: true, desks: ['desk-hq-1'] } });

    assert.equal(res.status, 500, JSON.stringify(res.body));
    assert.match(res.body.error, /^not switched on/);
    assert.equal((await srv.api('api/config')).body.eden?.auto?.on, undefined);

    await srv.restart(() => {
      Object.assign(me, { id: 'cust-b', name: 'Ben Reed' });
      rmdirSync(inTheWay);
    });

    await waitFor(async () => (await saidBy(srv)).auto, { what: 'theirs' });
    await sleep(1200);
    assert.equal(eden.made.length, 0);
  });
});

test('what was kept for one account is not shown to the next, however it came to be left there', async () => {
  const me = { id: 'cust-a', name: 'Ada Quill' };
  const date = openDays()[1];

  await withEden({ me, taken: Object.fromEntries(openDays().map(day => [day, [...ALL]])) }, async (srv, eden) => {
    assert.equal((await set(srv, { auto: { on: true, desks: ['desk-hq-1'] } })).status, 200);
    assert.equal((await press(srv, { act: 'off', date, on: true })).status, 200);

    // the next one signs in, and what the first one said cannot be written over
    const inTheWay = join(srv.dir, 'eden-auto.json.tmp');

    mkdirSync(inTheWay);
    Object.assign(me, { id: 'cust-b', name: 'Ben Reed' });
    assert.equal((await put(srv, 'api/eden/session', { cookie: eden.cookie })).status, 200);
    const gate = eden.hold('CustomerColaBrowseLocationsQuery');

    await srv.restart();
    await gate.reached;
    assert.deepEqual([keptBy(srv).me, keptBy(srv).off], ['cust-a', [date]], 'left there');
    let said = await saidBy(srv);

    assert.deepEqual([said.who, said.auto], ['cust-b', null]);
    rmdirSync(inTheWay);
    gate.go();
    said = await waitFor(async () => (now => now.auto && now)(await saidBy(srv)), { what: 'theirs' });
    assert.deepEqual([said.auto.off, said.auto.on], [[], false]);
  });
});
