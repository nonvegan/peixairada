// Your desk at the office (2026-12-10): the setup's eden (cleanSetup), the parts read off Eden's answers, and end to end
// against a fake Eden (scripts/fakes/fakeeden.mjs) — the next office days, your usual desks, a desk booked, swapped
// and cancelled as Eden's client does it, the session renewed into its file and never handed to the page, a signed-out
// session said, the reminder once; the map — each floor's desks placed, who sits where, the plans made small and the
// faces fetched by the server, never an address of Eden's handed to the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { pngChunks, pngHeader } from '../lib/png.mjs';
import { startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { BIG_HQ, startFakeEden } from '../scripts/fakes/fakeeden.mjs';

const tmp = tmpDir('peix-test-');

process.env.STATE_FILE = join(tmp, 'state.json');
process.env.CLAUDE_DIR = join(tmp, 'claude');
process.env.USAGE = 'off';
process.env.NOTIFY = 'off';

const { cleanSetup, cookieFrom, dayKey, floorOf, imageUrl, officeDays, shownDays, signedOutIn, usualDesks } =
  await import('../server.mjs');

/** A press as the page makes it: with whose desks and days off it shows. */
async function press(srv, body) {
  const said = (await srv.api('api/eden')).body;

  return srv.post('api/eden', { who: said.who, away: said.auto?.who, ...body });
}

test('cleanSetup: an office by name, your floor, its days, a reminder at a time of day — or none', () => {
  assert.deepEqual(
    cleanSetup({ eden: { office: ' HQ ', floor: ' 3rd Floor ', days: [5, 1, 1, 3], remind: '17:30' } }, true).setup
      .eden,
    { office: 'HQ', floor: '3rd Floor', days: [1, 3, 5], remind: '17:30' },
  );

  assert.deepEqual(cleanSetup({ eden: { floor: 3 } }, true).setup.eden, {}, 'a floor is a name');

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

test('shownDays: every office day through the last Eden takes bookings for, five at least', () => {
  const thursday = new Date(2026, 11, 10, 9).getTime(); // 2026-12-10
  const office = ahead => ({ days: [1, 2, 3, 4, 5], ahead });

  // 360 hours: through the 25th, 9:00 + 15 days
  assert.deepEqual(shownDays(office(360), thursday).at(-1), '2026-12-25');
  assert.equal(shownDays(office(360), thursday).length, 12);
  assert.equal(shownDays(office(24), thursday).length, 5, 'a short window: five all the same');
  assert.equal(shownDays(office(null), thursday).length, 5, 'no window known');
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

test('usualDesks: the desks of your bookings in that office, most booked first, cancelled ones not — by id', () => {
  const floorOfDesk = { 'Spot 2': '2nd Floor', 'Spot 3': '2nd Floor', 'Spot 4': '3rd Floor' };

  const row = (title, start, office = 'loc-hq', extra = {}) => ({
    start_at: start,
    location: {
      id: `id-${title.trim()}`,
      title,
      location_type: 'desk',
      root_location: { id: office },
      parent_floor_location: floorOfDesk[title.trim()] ? { title: floorOfDesk[title.trim()] } : null,
    },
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
      { id: 'id-Spot 2', desk: 'Spot 2', floor: '2nd Floor', count: 2 },
      { id: 'id-Spot 4', desk: 'Spot 4', floor: '3rd Floor', count: 1 },
      { id: 'id-Spot 3', desk: 'Spot 3', floor: '2nd Floor', count: 1 },
    ],
    'a tie goes to the newest',
  );

  // every floor has its own Spot 23: two desks, not one
  const at = (id, floor, start) => ({
    start_at: start,
    location: {
      id,
      title: 'Spot 23',
      location_type: 'desk',
      root_location: { id: 'loc-hq' },
      parent_floor_location: { title: floor },
    },
  });

  assert.deepEqual(
    usualDesks(
      [
        at('d-2', '2nd Floor', '2026-11-02'),
        at('d-3', '3rd Floor', '2026-11-03'),
        at('d-2', '2nd Floor', '2026-11-04'),
      ],
      'loc-hq',
    ),
    [
      { id: 'd-2', desk: 'Spot 23', floor: '2nd Floor', count: 2 },
      { id: 'd-3', desk: 'Spot 23', floor: '3rd Floor', count: 1 },
    ],
  );
});

test('floorOf: the box round a floor’s desks, each one’s place in it, turned as the plan is', () => {
  const desk = (id, east, north) => ({
    id,
    title: `Spot ${id} `,
    cola_floor_plan_element: { position_x: east, position_y: north },
  });

  const floor = {
    id: 'f',
    title: ' 2nd Floor ',
    cola_floor_plan: { pixels_per_m: 100, rotation: 0, image: { image_url: 'https://plans.cloudfront.net/plan.png' } },
  };

  let out = floorOf(floor, [desk(10, 4, 1), desk(2, -4, -1)]);

  assert.equal(out.name, '2nd Floor');
  assert.equal(out.ar, 12 / 6, 'eight metres by two, and two to spare all round');

  assert.deepEqual(
    out.seats,
    [
      { id: 2, desk: 'Spot 2', x: Number((2 / 12).toFixed(4)), y: Number((4 / 6).toFixed(4)) },
      { id: 10, desk: 'Spot 10', x: Number((10 / 12).toFixed(4)), y: Number((2 / 6).toFixed(4)) },
    ],
    'in the order of their numbers; north is up',
  );

  assert.match(out.source.key, /^[0-9a-f]{24}$/);
  assert.deepEqual(out.source.box, { x0: -6, y0: -3, x1: 6, y1: 3 });

  // a plan Eden turns a quarter: a desk east of the middle sits north of it on the image as drawn
  out = floorOf({ ...floor, cola_floor_plan: { ...floor.cola_floor_plan, rotation: 90 } }, [
    desk(1, 4, 0),
    desk(3, 0, 0),
  ]);

  assert.ok(
    out.seats[0].y < out.seats[1].y && Math.abs(out.seats[0].x - out.seats[1].x) < 1e-3,
    JSON.stringify(out.seats),
  );

  out = floorOf({ id: 'g', title: '', cola_floor_plan: null }, [desk(1, 0, 0)]);
  assert.deepEqual([out.name, out.source, out.ar], ['Floor', null, 1], 'no plan: the desks alone');
});

test(
  'the map: each floor’s seats, who sits where, the plans made small and the faces, all through the board',
  { timeout: 40_000 },
  async () => {
    const days = officeDays([1, 2, 3, 4, 5]);
    const next = days.find(date => date > dayKey(Date.now()));
    const eden = await startFakeEden({ offices: [BIG_HQ], taken: { [next]: ['desk-hq-1', 'desk-hq-3', 'desk-hq-4'] } });
    const srv = await startTestServer({ env: { EDEN_API: eden.url } });

    const image = async path => {
      const response = await fetch(`${srv.url}${path.slice(1)}`, { headers: { 'x-peix-key': srv.key } });

      return {
        status: response.status,
        type: response.headers.get('content-type'),
        body: Buffer.from(await response.arrayBuffer()),
      };
    };

    try {
      writeFileSync(join(srv.dir, 'eden-session'), eden.cookie, { mode: 0o600 });

      let summary = await waitFor(
        async () => {
          const body = (await srv.api('api/eden')).body;

          return body.days?.length > 5 && body.floors?.length === 2 && body.floors.every(floor => floor.plan) && body;
        },
        { what: 'the floors, their plans made' },
      );

      const [second, third] = summary.floors;

      assert.deepEqual(
        [second.name, second.seats.length, third.name, third.seats.length],
        ['2nd Floor', 10, '3rd Floor', 4],
      );

      assert.deepEqual(
        second.seats.slice(0, 3).map(seat => seat.desk),
        ['Spot 1', 'Spot 2', 'Spot 3'],
      );

      assert.ok(
        second.seats.every(seat => seat.x > 0 && seat.x < 1 && seat.y > 0 && seat.y < 1),
        'inside the box',
      );

      assert.equal(second.ar, Number((13.6 / 7).toFixed(4)), 'ten desks across 9.6 m and 3 m, 2 m to spare');
      assert.equal(third.seats.find(seat => seat.desk === 'Spot 14').owner, 'cust-2', 'Spot 14: Kim Poe’s for good');

      const day = summary.days.find(entry => entry.date === next);

      assert.deepEqual(day.taken, { 'desk-hq-1': 'cust-0', 'desk-hq-3': 'cust-2', 'desk-hq-4': 'cust-3' });
      assert.equal(summary.people['cust-0'].name, 'Alex Doe');
      assert.match(summary.people['cust-0'].pic, /^[0-9a-f]{16}$/, 'a picture, by a hash of its address');
      assert.equal(summary.people['cust-3'].pic, null, 'none: initials');

      assert.ok(
        !JSON.stringify(summary).includes(eden.url.replace('/customer', '')),
        'no address of Eden’s goes to the page',
      );

      // the plan: the box round the desks, its walls and desks in its ink, from the server
      let got = await image(`/api/eden/plan/${second.plan}`);

      assert.deepEqual([got.status, got.type], [200, 'image/png']);
      const { width, height } = pngHeader(got.body);

      assert.deepEqual([width, height], [816, 420], '13.6 m by 7 m at 60 px a metre');

      const raw = inflateSync(
        Buffer.concat(
          pngChunks(got.body)
            .filter(chunk => chunk.type === 'IDAT')
            .map(chunk => chunk.data),
        ),
      );

      const alpha = (px, py) => raw[py * (1 + width * 2) + 1 + px * 2 + 1];
      const seat = second.seats[0];
      const [cx, cy] = [Math.round(seat.x * width), Math.round(seat.y * height)];

      assert.equal(alpha(cx, cy), 0, 'inside the desk’s box: clear');
      assert.ok(alpha(cx + 21, cy) > 100 || alpha(cx - 21, cy) > 100, 'its box drawn round it, where the seat is');

      const files = readdirSync(join(srv.dir, 'eden-plans'));

      assert.deepEqual(files.sort(), [`${second.plan}.png`, `${third.plan}.png`].sort());
      assert.equal(statSync(join(srv.dir, 'eden-plans', files[0])).mode & 0o777, 0o600);

      // a face, fetched by the server; one it was not told of, nothing
      got = await image(`/api/eden/pic/${summary.people['cust-0'].pic}`);
      assert.deepEqual([got.status, got.type, got.body.length > 50], [200, 'image/png', true]);
      assert.equal((await image(`/api/eden/pic/0123456789abcdef`)).status, 404);
      assert.equal((await image(`/api/eden/plan/../eden-session`)).status, 404);
      assert.equal((await fetch(`${srv.url}api/eden/plan/${second.plan}`)).status, 401, 'the key, as every route');
      await image(`/api/eden/pic/${summary.people['cust-0'].pic}`);
      assert.equal(eden.calls['GET /pic'], 1, 'fetched once');

      // the look kept for the next start (2026-12-10): 0600, never the cookie; restarted, it is the first thing said —
      // the days, the floors, the faces — while Eden is asked again
      const kept = join(srv.dir, 'eden-look.json');

      assert.equal(statSync(kept).mode & 0o777, 0o600);
      assert.ok(!readFileSync(kept, 'utf8').includes('fake-eden-session'), 'no cookie in it');
      eden.slow(1500);
      await srv.restart();
      const first = (await srv.api('api/eden')).body;

      assert.deepEqual(
        [first.at, first.days, first.floors, first.people, first.usual, first.office],
        [summary.at, summary.days, summary.floors, summary.people, summary.usual, summary.office],
      );

      got = await image(`/api/eden/pic/${summary.people['cust-0'].pic}`);
      assert.deepEqual([got.status, got.type], [200, 'image/png'], 'a face kept, fetched again');
      eden.slow(0);

      summary = await waitFor(
        async () => {
          const body = (await srv.api('api/eden')).body;

          return !body.busy && body.at > first.at && body;
        },
        { what: 'the first look after the restart' },
      );

      // booked: your seat, and your face on it
      const res = await press(srv, { act: 'book', date: next, desk: 'desk-hq-2' });

      assert.equal(res.status, 200, JSON.stringify(res.body));
      summary = res.body;
      const booked = summary.days.find(entry => entry.date === next);

      assert.equal(booked.mine.seat, 'desk-hq-2');
      assert.equal(booked.taken['desk-hq-2'], 'cust-me');
      assert.match(summary.people['cust-me'].pic, /^[0-9a-f]{16}$/);
      assert.equal(eden.calls['GET /plan'], 2, 'each plan made once');
    } finally {
      await srv.stop();
      await eden.close();
    }
  },
);

test(
  'end to end: the days, a desk booked, swapped and cancelled, the session renewed and kept from the page',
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

          return body.days?.length > 5 && body;
        },
        { what: 'the days' },
      );

      assert.equal(summary.set, true);
      assert.equal(summary.name, 'Me Myself');
      assert.equal(summary.office.name, 'HQ', 'the office your bookings are in');
      assert.deepEqual(summary.office.days, [1, 2, 3, 4, 5]);
      assert.deepEqual(summary.rules, { checkIn: false, release: true, hourly: false });

      assert.deepEqual(summary.usual, [
        { id: 'desk-hq-3', desk: 'Spot 3', floor: '3rd Floor', count: 3 },
        { id: 'desk-hq-2', desk: 'Spot 2', floor: '2nd Floor', count: 2 },
      ]);

      assert.deepEqual([summary.office.floors, summary.office.floor], [['2nd Floor', '3rd Floor'], null]);

      // every office day through Eden's window, the fake's 15 days
      assert.deepEqual(
        summary.days.map(day => day.date),
        shownDays({ days: [1, 2, 3, 4, 5], ahead: 360 }),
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

      // your floor: the pick one of yours on it, or none — and Eden not asked again for it
      const asked = JSON.stringify(eden.calls);

      const setFloor = async floor => {
        const put = await srv.api('api/config', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ eden: floor ? { floor } : {} }),
        });

        assert.equal(put.status, 200, JSON.stringify(put.body));

        return waitFor(
          async () => {
            const body = (await srv.api('api/eden')).body;

            return body.office.floor === (floor && floor !== 'Roof' ? floor : null) && body;
          },
          { what: `the floor: ${floor}` },
        );
      };

      const saidBefore = summary.n;

      summary = await setFloor('2nd Floor');
      assert.ok(summary.n > saidBefore, 'each summary numbered past the one before: an answer in flight is not taken');
      assert.deepEqual([summary.days[1].pick?.desk, summary.days[2].pick?.desk], ['Spot 2', 'Spot 2']);
      summary = await setFloor('3rd Floor');

      assert.deepEqual(
        [summary.days[1].pick, summary.days[2].pick?.desk],
        [null, 'Spot 3'],
        'none of yours free on it',
      );

      summary = await setFloor('Roof');
      assert.equal(summary.days[2].pick.desk, 'Spot 3', 'a floor the office lacks is none');
      await setFloor(null);
      assert.equal(JSON.stringify(eden.calls), asked, 'nothing asked of Eden');

      // the page never sees the session, nor any cookie
      const text = JSON.stringify(summary);

      assert.ok(!text.includes('fake-eden-session') && !text.includes('cookie'), text);

      // renewed: the newest session back in its file, 0600
      await waitFor(() => readFileSync(file, 'utf8').startsWith(`${eden.cookie}-r`), { what: 'the renewed session' });

      // booked as Eden's client books a day ahead: the whole day, from 00:00
      const desk = day.free.find(entry => entry.desk === 'Spot 2');
      let res = await press(srv, { act: 'book', date: day.date, desk: desk.id });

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

      res = await press(srv, { act: 'book', date: day.date, desk: 'desk-hq-1' });
      assert.equal(res.status, 409, 'one desk a day');
      assert.match(res.body.error, /Spot 2 is yours/);

      // swapped: the same booking on another desk, by Eden's edit — never cancelled and booked again
      const booking = (await srv.api('api/eden')).body.days[1].mine.id;
      const before = eden.made.length;
      const on = { id: booking, seat: 'desk-hq-2' };

      res = await press(srv, { act: 'move', date: day.date, desk: 'desk-hq-3', ...on });
      assert.equal(res.status, 409, 'a desk someone has');
      assert.match(res.body.error, /not free any more/);
      res = await press(srv, { act: 'move', date: day.date, desk: 'desk-hq-2', ...on });
      assert.equal(res.status, 409, 'the desk you have');
      res = await press(srv, { act: 'move', date: days[2], desk: 'desk-hq-1', ...on });
      assert.equal(res.status, 409, 'a day with no desk of yours');
      assert.match(res.body.error, /book one/);
      assert.equal(eden.made.length, before, 'none of them asked of Eden');

      res = await press(srv, { act: 'move', date: day.date, desk: 'desk-hq-1', ...on });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual([res.body.days[1].mine.desk, res.body.days[1].mine.id], ['Spot 1', booking]);

      assert.ok(
        res.body.days[1].free.some(entry => entry.id === 'desk-hq-2'),
        'the desk let go is free again',
      );

      assert.deepEqual(eden.made.slice(before), [
        { op: 'edit', input: { reservation_id: booking, location_id: 'desk-hq-1', title: 'Spot 1' } },
      ]);

      // a desk someone took meanwhile: said, the day asked again
      eden.taken[days[2]] = ['desk-hq-1'];
      res = await press(srv, { act: 'book', date: days[2], desk: 'desk-hq-1' });
      assert.equal(res.status, 409);
      assert.match(res.body.error, /not free any more/);
      assert.ok(!res.body.eden.days[2].free.some(entry => entry.id === 'desk-hq-1'));

      assert.equal((await press(srv, { act: 'book', date: '2020-01-01', desk: 'desk-hq-1' })).status, 400);

      assert.equal((await press(srv, { act: 'cancel', id: 'res-999' })).status, 404, 'only a booking the board shows');

      const held = res.body.eden.days[1].mine;

      assert.equal((await press(srv, { act: 'cancel', id: held.id })).status, 409, 'nor one whose desk is not said');
      res = await press(srv, { act: 'cancel', id: held.id, seat: held.seat });
      assert.equal(res.status, 200);
      assert.equal(res.body.days[1].mine, null);
      assert.equal(eden.made.at(-1).op, 'cancel');

      // the key, as every route
      assert.equal((await fetch(new URL('api/eden', srv.url))).status, 401);

      // signed out: said, nothing more asked till a new session comes
      eden.signOut();
      summary = (await press(srv, { act: 'look' })).body;
      assert.equal(summary.signedOut, true);
      assert.equal(summary.error, null, 'no error: a state, the setup says what to do');
      assert.ok(!readFileSync(file, 'utf8').startsWith('anonymous'), "a signed-out answer's cookie is not kept");
      assert.equal((await press(srv, { act: 'book', date: days[3], desk: 'desk-hq-1' })).status, 409);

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
      assert.equal(existsSync(join(srv.dir, 'eden-look.json')), false, 'what it knew, forgotten');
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
      const { value, done } = await reader.read().catch(() => ({ done: true, value: undefined }));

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

    // its first look held till the page is there to hear: nothing is said before it, and nothing again after
    sse.close();
    const gate = eden.hold('CustomerColaBrowseLocationsQuery');
    const { at } = (await srv.api('api/eden')).body;

    await srv.restart();
    sse = await stream(srv);
    await gate.reached;
    gate.go();

    await waitFor(
      async () => {
        const body = (await srv.api('api/eden')).body;

        return !body.busy && body.at > at;
      },
      { what: 'the first look after a restart' },
    );

    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.equal(alertsIn(sse.text).length, 0, 'not again after a restart');
  } finally {
    sse.close();
    await srv.stop();
    await eden.close();
  }
});

test(
  'signed out while a look is under way: what it brings is neither shown nor kept',
  { timeout: 30_000 },
  async () => {
    const eden = await startFakeEden();
    const srv = await startTestServer({ env: { EDEN_API: eden.url } });

    try {
      const res = await srv.api('api/eden/session', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cookie: eden.cookie }),
      });

      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.ok(res.body.days.length > 0);
      const sse = await stream(srv);
      const day = eden.hold('CustomerColaBrowseMapQuery'); // one day's answer out, the rest of it in
      const look = press(srv, { act: 'look' });

      await day.reached;
      const signedOut = srv.api('api/eden/session', { method: 'DELETE' });

      await waitFor(() => !existsSync(join(srv.dir, 'eden-session')), { what: 'the session gone' });

      day.go();
      const out = await signedOut;

      await look;
      assert.equal(out.status, 200);
      const heard = () => [...sse.text.matchAll(/event: eden\ndata: (.*)\n/g)].map(one => JSON.parse(one[1]));

      const last = await waitFor(() => heard().at(-1)?.set === false && heard().at(-1), { what: 'the pages told' });

      sse.close();
      assert.deepEqual([last.people, last.name], [{}, null], 'nor anyone, in what the pages hear');
      assert.equal(existsSync(join(srv.dir, 'eden-plans')), false, 'the plans gone too');
      const after = (await srv.api('api/eden')).body;

      assert.equal(after.set, false);
      assert.deepEqual([after.name, after.offices], [null, []], 'the look under way did not put you back');
      assert.deepEqual(after.days, [], 'nor the days');
      assert.equal(existsSync(join(srv.dir, 'eden-look.json')), false, 'nor wrote them down');
    } finally {
      await srv.stop();
      await eden.close();
    }
  },
);

test(
  'another office picked while a look is on its way: its days alone are shown, after a restart too',
  { timeout: 30_000 },
  async () => {
    const eden = await startFakeEden();
    const srv = await startTestServer({ env: { EDEN_API: eden.url } });
    const said = async () => (await srv.api('api/eden')).body;

    const put = (path, body) =>
      srv.api(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    const ids = body => [...new Set(body.days.flatMap(day => day.free.map(desk => desk.id.split('-')[1])))];

    try {
      assert.equal((await put('api/eden/session', { cookie: eden.cookie })).status, 200);
      const first = await said();

      assert.deepEqual([first.office.name, ids(first)], ['HQ', ['hq']]);
      const gate = eden.hold('AvailableDesksQuery');
      const look = press(srv, { act: 'look' });

      await gate.reached;
      assert.equal((await put('api/config', { eden: { office: 'Harbour' } })).status, 200);

      assert.deepEqual(
        [(await said()).office.name, (await said()).days],
        ['Harbour', []],
        'none of the other’s meanwhile',
      );

      gate.go();
      await look;
      assert.deepEqual(ids(await said()), ['hb']);

      // there and back while it is on its way: what it read of the other in between is not put under this one's name
      const pick = async office => assert.equal((await put('api/config', { eden: { office } })).status, 200);

      const where = eden.hold('CustomerColaBrowseLocationsQuery');
      const slow = press(srv, { act: 'look' });

      await where.reached;
      await pick('HQ');
      const theirs = eden.hold('AvailableDesksQuery');

      where.go();
      await theirs.reached;
      await pick('Harbour');
      theirs.go();
      await slow;
      assert.deepEqual([(await said()).office.name, ids(await said())], ['Harbour', ['hb']]);

      // picked, and the board gone before it could look: the days kept are not this office's
      const [one, two] = [eden.hold('CustomerColaBrowseLocationsQuery'), eden.hold('CustomerColaBrowseLocationsQuery')];

      assert.equal((await put('api/config', { eden: { office: 'HQ' } })).status, 200);
      await one.reached;
      await srv.restart();
      one.go();
      await two.reached;
      assert.deepEqual([(await said()).office.name, (await said()).days], ['HQ', []]);
      two.go();
      await waitFor(async () => ids(await said())[0] === 'hq', { what: 'its own days' });
    } finally {
      await srv.stop();
      await eden.close();
    }
  },
);

test('imageUrl: Eden’s own hosts over https, nothing of this network', () => {
  assert.equal(imageUrl('https://d1.cloudfront.net/a.png'), true);
  assert.equal(imageUrl('https://files.eden.io/a.png?size=96'), true);

  for (const url of [
    'http://d1.cloudfront.net/a.png',
    'https://127.0.0.1/a.png',
    'https://d1.cloudfront.net:8443/a.png',
    'https://cloudfront.net.evil.example/a.png',
    'https://someone@files.eden.io/a.png',
    'file:///etc/hosts',
    '',
  ]) {
    assert.equal(imageUrl(url), false, url);
  }
});

test('planInk: a PNG that says it is enormous is not made room for', async () => {
  const { pngWrite, planInk } = await import('../lib/png.mjs');
  const png = pngWrite({ width: 2, height: 2, type: 4, raw: Buffer.alloc(2 * 5) });

  png.writeUInt32BE(2_000_000_000, 16); // the width its header gives
  await assert.rejects(planInk(png, { x0: 0, y0: 0, x1: 2, y1: 2 }), /a PNG of 2000000000/);
});

test('another session in the file while the board was off: nothing of the one before is shown', async () => {
  const eden = await startFakeEden();
  const srv = await startTestServer({ env: { EDEN_API: eden.url } });
  const file = join(srv.dir, 'eden-session');
  const said = async () => (await srv.api('api/eden')).body;

  try {
    // a refusal that says nothing of who you are sets no cookie of ours
    eden.broken.set('CustomerColaBrowseLocationsQuery', 'error');
    writeFileSync(file, eden.cookie, { mode: 0o600 });
    await waitFor(async () => (await said()).error, { what: 'Eden’s error' });
    assert.equal(readFileSync(file, 'utf8'), eden.cookie);
    eden.broken.clear();
    await press(srv, { act: 'look' });
    assert.ok((await said()).days.length > 5);

    // the same one: what it showed, at once
    let gate = eden.hold('CustomerColaBrowseLocationsQuery');

    await srv.restart();
    await gate.reached;
    assert.ok((await said()).days.length > 5);
    gate.go();
    await waitFor(async () => !(await said()).busy, { what: 'the look' });

    gate = eden.hold('CustomerColaBrowseLocationsQuery');
    const other = `${eden.cookie}-r1`; // one the fake takes, as another's would be

    await srv.restart(() => writeFileSync(file, other, { mode: 0o600 }));
    await gate.reached;
    const first = await said();

    assert.deepEqual([first.who, first.name, first.days, first.people], [null, null, [], {}]);
    gate.go();
  } finally {
    await srv.stop();
    await eden.close();
  }
});

test('a part of the card Eden does not answer leaves the rest; the office you go to changed, its days alone', async () => {
  const eden = await startFakeEden({ past: [{ desk: 'Spot 3', date: '2026-01-05' }] });
  const srv = await startTestServer({ env: { EDEN_API: eden.url } });
  const said = async () => (await srv.api('api/eden')).body;

  try {
    eden.broken.set('ColaDayInfoQuery', 'error');
    eden.broken.set('CustomerColaBrowseMapQuery', 'null');
    writeFileSync(join(srv.dir, 'eden-session'), eden.cookie, { mode: 0o600 });
    const body = await waitFor(async () => (await said()).days.length > 5 && said(), { what: 'the days' });

    assert.deepEqual([body.error, body.days[0].total, body.office.name], [null, null, 'HQ']);
    eden.broken.clear();

    for (let day = 10; day < 14; day++) {
      eden.bookings.push({ id: `hb-${day}`, deskId: 'desk-hb-1', date: `2026-02-${day}`, cancelled: false });
    }

    const gate = eden.hold('AvailableDesksQuery');
    const look = press(srv, { act: 'look' });

    await gate.reached;
    const mid = await said();

    assert.deepEqual([mid.office.name, mid.days], ['Harbour', []], 'none of HQ’s under its name');
    gate.go();
    await look;
    assert.ok((await said()).days.every(day => day.free.every(desk => desk.id.startsWith('desk-hb'))));
  } finally {
    await srv.stop();
    await eden.close();
  }
});

test(
  'the reminder looks at the day first, and is yours: another account has its own',
  { timeout: 30_000 },
  async () => {
    const next = officeDays([1, 2, 3, 4, 5]).find(date => date > dayKey(Date.now()));
    const me = { id: 'cust-a', name: 'Ada Quill' };
    const eden = await startFakeEden({ me });
    const srv = await startTestServer({ env: { EDEN_API: eden.url } });
    const sse = await stream(srv);

    const put = (path, body) =>
      srv.api(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    try {
      assert.equal((await put('api/eden/session', { cookie: eden.cookie })).status, 200);
      const row = { id: 'own', deskId: 'desk-hq-1', date: next, cancelled: false };

      eden.bookings.push(row); // in Eden itself, since the look
      await put('api/config', { edenSet: { remind: '00:00' } });

      await waitFor(async () => (await srv.api('api/eden')).body.days.find(day => day.date === next)?.mine, {
        what: 'the day looked at again',
      });

      await new Promise(resolve => setTimeout(resolve, 900));
      assert.equal(alertsIn(sse.text).length, 0, 'it has a desk');

      row.cancelled = true;
      await press(srv, { act: 'look' });
      await waitFor(() => alertsIn(sse.text).length === 1, { what: 'the reminder' });
      Object.assign(me, { id: 'cust-b', name: 'Ben Reed' });
      await press(srv, { act: 'look' });
      await waitFor(() => alertsIn(sse.text).length === 2, { what: 'the other’s' });
      Object.assign(me, { id: 'cust-a', name: 'Ada Quill' });
      await press(srv, { act: 'look' });
      await new Promise(resolve => setTimeout(resolve, 900));
      assert.equal(alertsIn(sse.text).length, 2, 'told already');
    } finally {
      sse.close();
      await srv.stop();
      await eden.close();
    }
  },
);
