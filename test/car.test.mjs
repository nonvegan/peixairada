// The car end to end against a fake Tesla (2026-12-07; scripts/fakes/faketesla.mjs, whose car checks what is signed for
// it): the app set up and registered, its key made once, the secrets 0600 and in no other file; the sign-in on a listener
// of its own; what is read when — the copy of a parked car, the car itself charging or driving, a sleeping one never woken
// by a look —; the alerts; the controls signed, sealed, retried, refused and held back by your switch, Tesla's tick, the
// key and a car asleep; the month's budget; what the page never gets.
import './env.mjs';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { carNow, setUpApp, signIn, withCar } from '../lib/testcar.mjs';
import { sleep, startTestServer, waitFor } from '../lib/testserver.mjs';
import { startFakeTesla, VIN } from '../scripts/fakes/faketesla.mjs';

const MIN = 200; // a minute of the board's, here
const stops = [];

after(async () => {
  for (const stop of stops.reverse()) await stop();
});

async function board(options = {}, env = {}) {
  const tesla = await startFakeTesla(options);

  stops.push(() => tesla.close());
  const srv = await startTestServer({ env: { ...tesla.env, CAR_MIN_MS: String(MIN), ...env } });

  stops.push(() => srv.stop());
  return { tesla, srv };
}

/** The board's stream, its `alert`s and `car`s gathered; a page listening is also what makes the polls quicker. */
async function listen(srv) {
  const ctrl = new AbortController();
  const heard = { alerts: [], cars: 0, text: '' };
  const response = await fetch(`${srv.url}events`, { headers: { 'x-peix-key': srv.key }, signal: ctrl.signal });

  stops.push(() => ctrl.abort());

  (async () => {
    let rest = '';

    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      heard.text += chunk;
      rest += chunk;
      const events = rest.split('\n\n');

      rest = events.pop();

      for (const event of events) {
        if (event.startsWith('event: alert')) heard.alerts.push(JSON.parse(event.split('data: ')[1]));
        if (event.startsWith('event: car')) heard.cars++;
      }
    }
  })().catch(error => ctrl.signal.aborted || console.error(error));

  return heard;
}

const until = (srv, test, what) =>
  waitFor(
    async () => {
      const car = await carNow(srv);

      return test(car) ? car : null;
    },
    { what, every: 50 },
  );

const total = tesla => Object.values(tesla.calls).reduce((sum, count) => sum + count, 0);

test('the key made before anything else is set up is said', async () => {
  const { srv } = await board();

  assert.equal((await carNow(srv)).app.key, null);
  const made = (await srv.post('/api/car/key')).body;

  assert.equal(made.state, 'unset');
  assert.match(made.app.key.print, /^[0-9a-f]{12}$/);
  assert.equal((await carNow(srv)).app.key.print, made.app.key.print);
});

test('setting up: the key made once, published, registered; nothing secret outside its own 0600 file', async () => {
  const { tesla, srv } = await board();

  assert.equal((await carNow(srv)).state, 'unset');
  assert.equal(total(tesla), 0, 'a board with no car asks Tesla nothing');
  assert.equal((await srv.post('/api/car/secret', { secret: 'early' })).body.why, 'clientId');
  assert.equal((await srv.post('/api/car/login')).body.why, 'secret');

  await srv.api('/api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ car: { region: 'eu', clientId: tesla.clientId, domain: 'car.example.dev' } }),
  });

  await srv.post('/api/car/secret', { secret: tesla.secret });
  const { app } = (await srv.post('/api/car/key')).body;

  assert.match(app.key.pem, /^-----BEGIN PUBLIC KEY-----/);
  assert.equal((await srv.post('/api/car/key')).body.app.key.print, app.key.print, 'never made over');

  // the key's address: not there, another's, this computer's
  assert.equal((await srv.post('/api/car/key/look')).body.app.published.is, 'missing');
  assert.equal((await srv.post('/api/car/register')).body.why, 'key');

  tesla.published = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEsra8aMLaBmXOZWgVWUmWxiOU7di+
qQX+eBp1T+aoRacUMwkC8iXpJp1GbgWzSZgf2p2FzCPG+0RKpztikQXcbg==
-----END PUBLIC KEY-----
`;

  assert.equal((await srv.post('/api/car/key/look')).body.app.published.is, 'differs');
  tesla.published = app.key.pem;
  const registered = (await srv.post('/api/car/register')).body;

  assert.ok(registered.app.registered.at);
  assert.equal(tesla.registered.domain, 'car.example.dev');

  assert.match(await signIn(srv), /Signed in to Tesla/);
  const car = await until(srv, one => one.state === 'ok' && !one.reading, 'the car');

  assert.equal(car.name, 'Sardinha');
  assert.equal(car.model, 'Model 3');
  assert.equal(car.car.charge.pct, 71);

  const asked = tesla.asked[0];

  assert.equal(
    asked.scope,
    'openid offline_access vehicle_device_data vehicle_location vehicle_cmds vehicle_charging_cmds',
  );

  assert.match(asked.redirect_uri, /^http:\/\/localhost:\d+\/callback$/);

  for (const file of ['tesla-app', 'tesla-token', 'tesla-private.pem']) {
    assert.equal(statSync(join(srv.dir, file)).mode & 0o777, 0o600, file);
  }

  for (const file of readdirSync(srv.dir, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || ['tesla-app', 'tesla-token', 'tesla-private.pem'].includes(file.name)) continue;
    const text = readFileSync(join(file.parentPath, file.name), 'latin1');

    for (const secret of [tesla.secret, tesla.refreshes[0], 'PRIVATE KEY']) {
      assert.ok(!text.includes(secret), `${file.name} has a secret in it`);
    }
  }
});

test('a landing that is no sign-in’s, one you said no to, and a secret that is wrong', async () => {
  const { tesla, srv } = await board();

  await setUpApp(srv, tesla);
  const { url } = (await srv.post('/api/car/login')).body;
  const back = new URL(new URL(url).searchParams.get('redirect_uri'));

  back.search = '?state=guessed&code=x';
  assert.equal((await fetch(back)).status, 400);
  assert.equal((await carNow(srv)).app.login.waiting, true, 'and the sign-in still waits');

  tesla.deny = true;
  assert.match(await (await fetch(url)).text(), /Not signed in/);
  let car = await carNow(srv);

  assert.equal(car.state, 'signin');
  assert.equal(car.app.login.error, 'you said no on Tesla’s page');

  tesla.deny = false;
  await srv.post('/api/car/secret', { secret: 'wrong' });
  assert.match(await signIn(srv), /refused/);
  car = await carNow(srv);
  assert.match(car.app.login.error, /client secret is not this app/);
});

/** What a knock on a port of this computer's finds: `open`, or why not. */
const knock = port =>
  new Promise(resolve => {
    const socket = connect(port, '127.0.0.1');

    socket.on('connect', () => {
      socket.destroy();
      resolve('open');
    });

    socket.on('error', error => resolve(/** @type {NodeJS.ErrnoException} */ (error).code));
  });

test('the sign-in’s listener is there while one waits, and at no other time', async () => {
  const other = createServer();

  await /** @type {Promise<void>} */ (new Promise(resolve => other.listen(0, '127.0.0.1', resolve)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (other.address());
  const { tesla, srv } = await board({}, { TESLA_REDIRECT_PORT: String(port) });

  await setUpApp(srv, tesla);
  const login = async () => (await carNow(srv)).app.login;

  // something else on its port: said, and no sign-in begun
  assert.equal((await srv.post('/api/car/login')).body.why, 'port');
  assert.deepEqual([(await login()).waiting, (await login()).taken], [false, true]);
  await new Promise(resolve => other.close(resolve));
  assert.equal(await knock(port), 'ECONNREFUSED');

  const { url } = (await srv.post('/api/car/login')).body;

  assert.equal(await knock(port), 'open');

  assert.deepEqual(await login(), {
    waiting: true,
    taken: false,
    error: null,
    redirect: `http://localhost:${port}/callback`,
  });

  await (await fetch(url)).text();
  assert.equal(await knock(port), 'ECONNREFUSED', 'signed in');
  assert.equal((await login()).waiting, false);

  await srv.post('/api/car/login');
  assert.equal(await knock(port), 'open');
  await srv.post('/api/car/logout');
  assert.equal(await knock(port), 'ECONNREFUSED', 'let go of half way');
});

test('the page gets no VIN, no place, no token', async () => {
  const { tesla, srv } = await board();
  const heard = await listen(srv);

  tesla.set({ drive_state: { latitude: 12.345678, longitude: 23.456789 } });
  await withCar(srv, tesla);
  await srv.post('/api/car/home');
  const said = heard.text + JSON.stringify(await carNow(srv));

  for (const word of [VIN, '12.345', '23.456', tesla.refreshes[0], tesla.secret]) assert.ok(!said.includes(word), word);
  assert.equal((await carNow(srv)).car.where.at, 'home');
  assert.ok(heard.cars > 0);
});

test('parked: the copy, and the car itself only for what changed; asleep, never woken by a look', async () => {
  const { tesla, srv } = await board();

  await listen(srv);
  await withCar(srv, tesla, { poll: { open: 1, shut: 1 } });
  const lives = () => tesla.calls['GET vehicle_data'] || 0;
  const before = lives();

  tesla.asleep = true;
  tesla.report(Date.now() - 3600_000);
  const { asleepAt } = await until(srv, car => car.awake === false, 'the car asleep');

  assert.ok(asleepAt > 0 && asleepAt <= Date.now(), 'since it was last known to be up');
  const copies = tesla.calls['GET vehicle_data_cached'];

  await waitFor(() => tesla.calls['GET vehicle_data_cached'] > copies + 3, { what: 'the copy read on' });
  assert.equal(lives(), before, 'a parked car’s copy says enough');
  assert.equal(tesla.calls['POST wake_up'], undefined);

  // ↻ asks the car itself, and an asleep one is left so
  const asked = await srv.post('/api/car/read');

  assert.equal(asked.status, 200);
  assert.equal(lives(), before + 1);
  assert.equal(asked.body.awake, false);
  assert.equal(asked.body.error, null, 'asleep is no failure');
  assert.equal(asked.body.asleepAt, asleepAt, 'and has been since the same moment');
  assert.equal(tesla.calls['POST wake_up'], undefined);

  // the copy says it charges: the car is asked, and on
  tesla.asleep = false;
  tesla.set({ charge_state: { charging_state: 'Charging', charger_power: 11, minutes_to_full_charge: 38 } });
  tesla.report();
  const car = await until(srv, one => one.car.charging && one.src === 'car', 'the car itself, charging');

  assert.equal(car.asleepAt, 0);
  assert.equal(car.car.charge.kw, 11);
  assert.equal(car.car.charge.mins, 38);
});

test('what the copy of a real car does not say is what it was, and a drive has the car asked', async () => {
  const { tesla, srv } = await board();

  await listen(srv);
  const first = await withCar(srv, tesla, { poll: { open: 1, shut: 1 }, controls: { windows: 'use' } });
  const lives = () => tesla.calls['GET vehicle_data'] || 0;
  const copied = car => car.src === 'copy' && !car.reading;
  const before = lives();

  assert.equal(first.car.body.windows, false);
  tesla.report();
  const { car } = await until(srv, copied, 'the copy');

  assert.deepEqual([car.body.windows, car.body.odoKm, car.body.tyres.length], [false, 41_230, 4], 'not gone with it');

  // a km of range is lost standing; three may have been driven, and its odometer says
  tesla.set({ charge_state: { battery_range: 380 / 1.609344 } });
  tesla.report();
  await until(srv, one => copied(one) && one.car.charge.rangeKm === 380, 'a little less');
  assert.equal(lives(), before);

  tesla.set({
    charge_state: { battery_range: 375 / 1.609344, battery_level: 70 },
    vehicle_state: { odometer: 41_235 / 1.609344 },
  });

  tesla.report();
  await until(srv, one => one.car.body.odoKm === 41_235, 'the odometer, of the car itself');
  const { drives, km } = (await srv.api('/api/car/history?days=1')).body;

  assert.equal(km, 5);

  assert.deepEqual(
    drives.map(drive => [drive.seen, drive.km, drive.pctFrom, drive.pctTo]),
    [[false, 5, 71, 70]],
  );

  // vented: only the car can say they were shut since, and it is let be for half an hour
  await srv.post('/api/car/act', { do: 'windowsVent' });
  await until(srv, one => copied(one) && one.car.body.windows, 'open, by the copy too');
  const open = lives();
  const since = Date.now();

  tesla.set({ vehicle_state: { fd_window: 0, fp_window: 0, rd_window: 0, rp_window: 0 } });

  await until(
    srv,
    one => {
      tesla.report(); // up, and saying so
      return one.car.body.windows === false;
    },
    'shut from the phone',
  );

  assert.ok(Date.now() - since > 20 * MIN, 'not at the first look');
  assert.equal(lives(), open + 1);

  // somebody in it: about to go
  const asked = lives();

  tesla.set({ vehicle_state: { is_user_present: true } });
  tesla.report();
  await waitFor(() => lives() > asked, { what: 'the car asked' });
});

test('a reading keeps what has a history of its own, and not twice what it was told once', async () => {
  const { tesla, srv } = await board();

  await listen(srv);

  tesla.set({
    charge_state: {
      charging_state: 'Charging',
      charger_power: 11,
      charge_energy_added: 12.4,
      charge_miles_added_rated: 55,
    },
  });

  await withCar(srv, tesla, { poll: { open: 1, shut: 1 } });
  tesla.set({ charge_state: { charging_state: 'Disconnected', charger_power: 0 } });
  await srv.post('/api/car/read');
  tesla.report();
  await until(srv, car => car.src === 'copy' && !car.reading, 'the copy');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(srv.dir, 'db', 'board.db'), { readOnly: true });
  const rows = db.prepare('SELECT * FROM car_reads ORDER BY at').all();

  db.close();
  const { at, inside, outside, ...charging } = rows[0];

  assert.ok(at && inside && outside);

  assert.deepEqual(charging, {
    pct: 71,
    doing: 'charge',
    added: 12.4,
    odo: 41_230,
    range_km: 381,
    added_km: 88.5,
    kw: 11,
    tyre_fl: 2.9,
    tyre_fr: 2.9,
    tyre_rl: 2.9,
    tyre_rr: 2.8,
    version: '2026.38.5',
  });

  const { odo, kw, tyre_fl: tyre, version } = rows.at(-1);

  assert.deepEqual([odo, kw, tyre, version], [null, null, null, '2026.38.5'], 'the copy’s own words alone');
});

test('the sign-in’s scopes hold: no place, no controls, and each says so', async () => {
  const { tesla, srv } = await board({ grant: ['openid', 'offline_access', 'vehicle_device_data'] });
  const car = await withCar(srv, tesla);

  assert.deepEqual(car.app.scopes, { data: true, place: false, cmds: false, charging: false });
  assert.deepEqual(car.can, { climate: 'scope', charging: 'scope', windows: 'off', doors: 'scope', unlock: 'off' });
  assert.equal(car.car.where.at, null);
  assert.equal((await srv.post('/api/car/home')).body.why, 'scope');
  assert.equal((await srv.post('/api/car/act', { do: 'lock' })).body.why, 'scope');
  assert.equal((await srv.post('/api/car/wake')).body.why, 'scope');
  assert.equal(tesla.calls['POST signed_command'], undefined);
  assert.equal(tesla.calls['POST wake_up'], undefined);
});

test('the controls, signed and checked by the car: sealed or not, and what it says no to', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { controls: { windows: 'use', unlock: true } });
  const act = body => srv.post('/api/car/act', body);

  tesla.set({ vehicle_state: { locked: false }, charge_state: { charging_state: 'Stopped' } });

  for (const newer of [true, false]) {
    tesla.detached = tesla.sealed = newer;
    tesla.reboot(); // and what was signed for the epoch before is stale: taken from the car's own answer, and again
    tesla.did = [];

    for (const body of [
      { do: 'climateOn' },
      { do: 'temperature', celsius: 22.5 },
      { do: 'climateOff' },
      { do: 'chargeLimit', percent: 90 },
      { do: 'chargeStart' },
      { do: 'chargeStop' },
      { do: 'windowsVent' },
      { do: 'windowsClose' },
      { do: 'lock' },
      { do: 'unlock' },
    ]) {
      const { status, body: said } = await act(body);

      assert.equal(status, 200, `${body.do}: ${JSON.stringify(said.error)}`);
    }

    assert.deepEqual(tesla.did, [
      'climateOn',
      'temperature 22.5',
      'climateOff',
      'chargeLimit 90',
      'chargeStart',
      'chargeStop',
      'windowsVent',
      'windowsClose',
      'lock',
      'unlock',
    ]);
  }

  // shown at once, and then read
  const on = (await act({ do: 'climateOn' })).body;

  assert.equal(on.car.climate.on, true);
  const aired = (await act({ do: 'windowsVent' })).body.car.body;

  assert.deepEqual([aired.windows, aired.open], [true, ['all four windows']]);
  await until(srv, car => car.car.climate.on && !car.car.climate.guess, 'the car’s own word');

  tesla.refuse.climateOn = 'too_cold';
  const no = await act({ do: 'climateOn' });

  assert.equal(no.status, 409);
  assert.equal(no.body.error, 'the car said no: too_cold');

  tesla.set({ drive_state: { shift_state: 'D', speed: 20 } });
  await srv.post('/api/car/read');
  assert.equal((await act({ do: 'unlock' })).body.why, 'driving', 'never unlocked on the road');
  assert.equal((await act({ do: 'windowsClose' })).body.why, 'driving', 'nor its windows moved');
  tesla.set({ drive_state: { shift_state: null, speed: null } });
  await srv.post('/api/car/read');
  tesla.refuse = { lock: 'open' };
  assert.equal((await act({ do: 'lock' })).body.error, 'the car said no: something is open');

  // busy twice, then done; its clock begun again, done; a key it does not know, said
  tesla.refuse = {};
  tesla.did = [];
  tesla.faults = [1, 2];
  assert.equal((await act({ do: 'lock' })).status, 200);
  tesla.faults = [17];
  assert.equal((await act({ do: 'lock' })).status, 200);
  assert.deepEqual(tesla.did, ['lock', 'lock']);
  tesla.faults = [21];
  assert.match((await act({ do: 'lock' })).body.error, /remote access is off/);
  tesla.paired = false;
  assert.equal((await act({ do: 'lock' })).body.why, 'pair');

  // the log: what went out, the newest first, and what came of it — the unlock refused on the road never did
  const { acts } = (await srv.api('/api/car/log')).body;

  assert.deepEqual(
    acts.slice(0, 9).map(({ what, value, came, words }) => [what, value, came, words]),
    [
      ['lock', null, 'refused', 'the car does not know the board’s key yet — Settings › Tesla'],
      ['lock', null, 'refused', acts[1].words],
      ['lock', null, 'done', null],
      ['lock', null, 'done', null],
      ['lock', null, 'refused', 'the car said no: something is open'],
      ['climateOn', null, 'refused', 'the car said no: too_cold'],
      ['windowsVent', null, 'done', null],
      ['climateOn', null, 'done', null],
      ['unlock', null, 'done', null],
    ],
  );

  assert.match(acts[1].words, /remote access is off/);

  assert.deepEqual(
    acts.filter(({ value }) => value > 1).map(({ what, value }) => `${what} ${value}`),
    ['chargeLimit 90', 'temperature 22.5', 'chargeLimit 90', 'temperature 22.5'],
  );

  assert.deepEqual((await carNow(srv)).last, acts[0]);
  assert.equal((await carNow(srv)).can.doors, 'pair');
  tesla.paired = true;
  await srv.post('/api/car/pair');
  assert.equal((await carNow(srv)).can.doors, 'on');
});

test('what cannot be asked: no unlock till you turn it on, no value past the car’s own, nothing your switch has off', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { controls: { doors: 'show', unlock: true } });
  const act = body => srv.post('/api/car/act', body);

  for (const name of ['trunk', 'constructor', '__proto__', undefined, 'honk']) {
    assert.equal((await act({ do: name })).status, 400, String(name));
  }

  assert.equal((await act({ do: 'temperature', celsius: 40 })).status, 400);
  assert.equal((await act({ do: 'temperature', celsius: '21' })).status, 400);
  assert.equal((await act({ do: 'chargeLimit', percent: 20 })).status, 400);
  assert.equal((await act({ do: 'lock' })).body.why, 'off');
  assert.equal((await act({ do: 'unlock' })).body.why, 'off', 'off to begin with');
  assert.equal((await carNow(srv)).can.doors, 'off');
  assert.deepEqual(tesla.did, []);
});

test('an older car’s plain commands, and a car whose way was not known', async () => {
  const { tesla, srv } = await board();

  tesla.signed = false;
  const car = await withCar(srv, tesla, { controls: { windows: 'use' } });

  assert.equal(car.app.fleet.signed, false);
  assert.equal((await srv.post('/api/car/act', { do: 'climateOn' })).status, 200);
  assert.equal((await srv.post('/api/car/act', { do: 'windowsVent' })).status, 200);
  assert.equal((await srv.post('/api/car/act', { do: 'windowsClose' })).status, 200);
  assert.deepEqual(tesla.did.splice(1), ['windowsVent', 'windowsClose']);
  assert.deepEqual(tesla.did, ['climateOn']);
  assert.equal(tesla.calls['POST signed_command'], undefined);

  // its software updated: it wants them signed from now on
  tesla.signed = true;
  assert.equal((await srv.post('/api/car/act', { do: 'climateOff' })).status, 200);
  assert.deepEqual(tesla.did, ['climateOn', 'climateOff']);
  assert.equal((await carNow(srv)).app.fleet.signed, true);
});

test('a sleeping car: woken only by a press that says so, once', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla);
  tesla.asleep = true;
  const first = await srv.post('/api/car/act', { do: 'climateOn' });

  assert.equal(first.body.why, 'wake', 'asleep since it was read');
  assert.equal(tesla.calls['POST wake_up'], undefined);
  tesla.naps = 2;
  const { status, body } = await srv.post('/api/car/act', { do: 'climateOn', wake: true });

  assert.equal(status, 200);
  assert.equal(tesla.calls['POST wake_up'], 1);
  assert.deepEqual(tesla.did, ['climateOn']);
  assert.equal(body.awake, true);
  assert.equal(body.month.wakes, 1);

  // in the log once: asleep was a question
  const { acts } = (await srv.api('/api/car/log')).body;

  assert.deepEqual(
    acts.map(({ what, came, woke }) => [what, came, woke]),
    [['climateOn', 'done', true]],
  );
});

test('woken by a press for just that, its key not on the car: up, read, in the log', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla);
  tesla.paired = false; // a car that is only shown: waking it wants no key
  await srv.post('/api/car/pair');
  tesla.asleep = true;
  await srv.post('/api/car/read');
  assert.equal((await carNow(srv)).awake, false);
  tesla.naps = 2;
  tesla.set({ charge_state: { battery_level: 58 } });
  const heard = await listen(srv);
  const { status, body } = await srv.post('/api/car/wake');

  assert.equal(status, 200);
  assert.equal(tesla.calls['POST wake_up'], 1, 'asked once');
  assert.equal(body.awake, true);
  assert.equal(body.src, 'car', 'and it is the car that says it');
  assert.equal(body.car.charge.pct, 58);
  assert.equal(body.doing, null);
  assert.equal(body.month.wakes, 1);

  await waitFor(() => heard.text.includes('"doing":{"what":"wake","step":"waking"}'), {
    what: 'the page hearing that it is under way',
  });

  const { acts } = (await srv.api('/api/car/log')).body;

  assert.deepEqual(
    acts.map(({ what, came }) => [what, came]),
    [['wake', 'done']],
  );

  // one that does not come up is said so, and is in the log as refused
  tesla.asleep = true;
  tesla.naps = 10_000;
  const late = await srv.post('/api/car/wake');

  assert.equal(late.status, 504);
  assert.match(late.body.error, /did not wake/);
  assert.equal((await srv.api('/api/car/log')).body.acts[0].came, 'refused');
  assert.equal((await carNow(srv)).doing, null);
});

test('no answer: said as one that may have been done, never sent again', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla);
  tesla.down = true;
  const { status, body } = await srv.post('/api/car/act', { do: 'lock' });

  assert.equal(status, 502);
  assert.equal(body.why, 'network');
  assert.equal((await srv.api('/api/car/log')).body.acts[0].came, 'refused');
  assert.equal((await carNow(srv)).doing, null);
});

test('the alerts: charged, and below your level; quiet with notifications off', async () => {
  const { tesla, srv } = await board();
  const heard = await listen(srv);

  tesla.set({ charge_state: { charging_state: 'Charging', battery_level: 78 } });
  await withCar(srv, tesla, { poll: { open: 1, charging: 1, driving: 1 }, alerts: { low: true, lowAt: 30 } });
  tesla.set({ charge_state: { charging_state: 'Complete', battery_level: 80 } });
  await waitFor(() => heard.alerts.length, { what: 'the alert' });
  const [alert] = heard.alerts;

  assert.equal(alert.kind, 'car');
  assert.equal(alert.heading, 'Sardinha · charged');
  assert.equal(alert.sessionId, null);
  assert.equal(alert.quiet, false);

  await srv.api('/api/notifications', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ on: false }),
  });

  tesla.set({ charge_state: { charging_state: 'Disconnected', battery_level: 29 } });
  tesla.report();
  await waitFor(() => heard.alerts.length > 1, { what: 'the next' });
  assert.equal(heard.alerts[1].heading, 'Sardinha · 29%');
  assert.equal(heard.alerts[1].quiet, true);
  await sleep(5 * MIN);
  assert.equal(heard.alerts.length, 2, 'each once');
});

test('the month’s budget: spent, the board reads only when you ask', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { poll: { open: 1, shut: 1440 }, budget: 1 }); // no page open: nothing is asked while its count is set
  const { month } = await carNow(srv);

  assert.ok(month.reads >= 3);
  assert.equal(month.budget, 1);

  // what a month's reading came to, as the last server left it
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(srv.dir, 'db', 'board.db'));

  db.prepare('UPDATE kept SET value = ? WHERE name = ?').run(
    JSON.stringify({
      month: new Date().toISOString().slice(0, 7),
      read: 500,
      command: 0,
      wake: 0,
      from: Date.now() - 3600_000,
    }),
    'car-meter',
  );

  db.close();
  await srv.restart();
  await listen(srv);
  const car = await carNow(srv);

  assert.equal(car.car.charge.pct, 71, 'what was known is known');
  assert.equal(car.month.held, 'spent');
  const before = total(tesla);

  await sleep(8 * MIN);
  assert.equal(total(tesla), before);
  assert.equal((await srv.post('/api/car/read')).status, 200);
  assert.ok(total(tesla) > before);
});

test('Tesla asks to wait, lets the sign-in go, wants paying: each said, none asked over and over', async () => {
  const { tesla, srv } = await board();

  await listen(srv);
  await withCar(srv, tesla, { poll: { open: 1 } });
  tesla.limit(30);
  await until(srv, car => car.error?.why === 'rate', 'the wait');
  const before = total(tesla);

  await sleep(6 * MIN);
  assert.equal(total(tesla), before, 'and it waits');

  tesla.billing = false;
  assert.equal((await srv.post('/api/car/read')).body.error.why, 'billing');
  tesla.billing = true;
  assert.equal((await srv.post('/api/car/read')).body.error, null);

  tesla.revoke();
  await srv.post('/api/car/read');
  const car = await until(srv, one => one.state === 'signin', 'signed out');

  assert.equal(car.car, null);
  assert.equal(car.name, 'Sardinha');
});

test('two cars: none till you pick, and another’s days are not this one’s', async () => {
  const { tesla, srv } = await board({ cars: 2 });

  await setUpApp(srv, tesla);
  await signIn(srv);
  const none = await until(srv, car => car.app.cars.length === 2, 'the cars');

  assert.equal(none.state, 'nocar');

  assert.deepEqual(
    none.app.cars.map(({ name, model }) => `${name}, ${model}`),
    ['Sardinha, Model 3', 'Carapau, Model Y'],
  );

  await srv.post('/api/car/pick', { id: none.app.cars[0].id });
  await until(srv, car => car.state === 'ok' && !car.reading, 'the car picked');
  const { points } = (await srv.api('/api/car/history?days=1')).body;

  assert.ok(points.length);
  assert.equal(points[0].pct, 71);
  assert.equal((await srv.post('/api/car/pick', { id: 'nobody' })).status, 404);
  await srv.post('/api/car/pick', { id: none.app.cars[1].id });
  assert.ok((await carNow(srv)).app.picked === none.app.cars[1].id);
});

test('signed out: the sign-in, the car, its days and your home go; off, nothing is asked; taken off, the secret too', async () => {
  const { tesla, srv } = await board();
  const heard = await listen(srv);

  await withCar(srv, tesla, { poll: { open: 1 } });
  await srv.post('/api/car/home');
  await srv.post('/api/car/act', { do: 'lock' });
  assert.equal((await srv.api('/api/car/log')).body.acts.length, 1);

  const put = car =>
    srv.api('/api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ car }),
    });

  const setup = { region: 'eu', clientId: tesla.clientId, domain: 'car.example.dev', poll: { open: 1 } };

  await put({ ...setup, off: true });
  await sleep(MIN);
  const before = total(tesla);

  await sleep(5 * MIN);
  assert.equal(total(tesla), before);
  assert.equal((await carNow(srv)).state, 'off');
  assert.equal((await srv.post('/api/car/act', { do: 'lock' })).body.why, 'off', 'a page left open sends nothing');
  assert.equal(total(tesla), before);
  await put(setup);
  assert.equal((await carNow(srv)).state, 'ok', 'on again, as it was');

  const out = (await srv.post('/api/car/logout')).body;

  assert.equal(out.state, 'signin');
  assert.equal(out.app.home, false);
  assert.deepEqual((await srv.api('/api/car/history?days=7')).body.points, []);
  assert.deepEqual((await srv.api('/api/car/log')).body.acts, []);
  assert.ok(!readdirSync(srv.dir).includes('tesla-token'));
  assert.ok(readdirSync(srv.dir).includes('tesla-app'));
  await put(null);
  assert.ok(!readdirSync(srv.dir).includes('tesla-app'));
  assert.ok(readdirSync(srv.dir).includes('tesla-private.pem'), 'the car may know this key');
  assert.equal(heard.alerts.length, 0);
});

test('a key others can read is not used', async () => {
  const { tesla, srv } = await board();

  await setUpApp(srv, tesla);
  writeFileSync(join(srv.dir, 'loose'), readFileSync(join(srv.dir, 'tesla-private.pem')), { mode: 0o600 });
  const { chmodSync } = await import('node:fs');

  chmodSync(join(srv.dir, 'tesla-private.pem'), 0o644);
  assert.equal((await carNow(srv)).app.key, null);
  assert.equal((await srv.post('/api/car/key')).status, 409);
});
