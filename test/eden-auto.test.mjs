// Book for me and Keep trying (2026-12-15), against a fake Eden (scripts/fakes/fakeeden.mjs): every office day Eden has
// opened booked from your desks in order, none past its window, a day off or one that had a desk of yours never; Undo;
// a day with none free watched, booked when one frees, then switched to your first when that one does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { startFakeEden } from '../scripts/fakes/fakeeden.mjs';

const tmp = tmpDir('peix-test-');

process.env.STATE_FILE = join(tmp, 'state.json');
process.env.CLAUDE_DIR = join(tmp, 'claude');
process.env.USAGE = 'off';
process.env.NOTIFY = 'off';
const { cleanSetup, officeDays } = await import('../server.mjs');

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

  return srv.post('api/eden', { who: said.who, away: said.auto?.who, ...body });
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

async function signedIn(eden) {
  const srv = await startTestServer({ env: { EDEN_API: eden.url } });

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
      res = await press(srv, { act: 'cancel', id: res.body.days.find(day => day.date === letGo).mine.id });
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
      assert.equal(summary.days.find(day => day.date === first)?.mine?.desk ?? 'Spot 2', 'Spot 2');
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
      res = await press(srv, { act: 'off', date: shown.date, on: true, cancel: shown.mine.id });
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
