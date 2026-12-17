// The car where things cross (2026-12-16), end to end against the fake Tesla: an answer lost after the car did it, a press
// overtaken by a switch, a reading or another car, two cars and two accounts kept apart, a sign-in let go of half way, a
// refresh whose setup moved on, the last dollar of the month, and what is yours said back in Tesla's errors.
import './env.mjs';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { carNow, press, setUpApp, signIn, withCar } from '../lib/testcar.mjs';
import { sleep, startTestServer, waitFor } from '../lib/testserver.mjs';
import { startFakeTesla, VIN } from '../scripts/fakes/faketesla.mjs';

const MIN = 200; // a minute of the board's, here
const QUIET = { poll: { open: 1440, shut: 1440, charging: 1440, driving: 1440 } }; // nothing read by itself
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

const until = (srv, test, what) =>
  waitFor(
    async () => {
      const car = await carNow(srv);

      return test(car) ? car : null;
    },
    { what, every: 30 },
  );

const total = tesla => Object.values(tesla.calls).reduce((sum, count) => sum + count, 0);
const calls = (tesla, name) => tesla.calls[name] || 0;
const acts = async srv => (await srv.api('/api/car/log')).body.acts;
const points = async srv => (await srv.api('/api/car/history?days=1')).body.points;

const put = (srv, body) =>
  srv.api('/api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Two cars on the account, the first one picked and read. */
async function twoCars() {
  const { tesla, srv } = await board({ cars: 2 });

  await setUpApp(srv, tesla, QUIET);
  await signIn(srv);
  const { app } = await until(srv, car => car.app.cars.length === 2, 'the cars');
  const [first, second] = app.cars;

  await srv.post('/api/car/pick', { id: first.id });
  await until(srv, car => car.state === 'ok' && !car.reading && car.app.fleet, 'the first one read');
  return { tesla, srv, first, second };
}

// ---- an answer lost ----------------------------------------------------------------------------------------------------------
test('done, and its answer lost or cut short: sent once, and said as one that may have been done', async () => {
  for (const signed of [true, false]) {
    const { tesla, srv } = await board();

    tesla.signed = signed;
    await withCar(srv, tesla, { ...QUIET, controls: { windows: 'use' } });
    assert.equal((await press(srv, 'climateOn')).status, 200); // the car's session is there

    for (const [what, change] of [
      ['lock', { lose: 1 }],
      ['climateOff', { garble: '{"response": {"resu' }],
      ['windowsVent', { garble: '{}' }],
      ['windowsClose', { garble: '{"response": null}' }],
    ]) {
      tesla.did.length = 0;
      Object.assign(tesla, change);
      const { status, body } = await press(srv, what);

      assert.equal(status, 502, `${what}, signed ${signed}`);
      assert.equal(body.why, 'maybe');
      assert.deepEqual(tesla.did, [what], 'once');
      assert.equal((await acts(srv))[0].came, 'unsure');
    }
  }
});

test('an answer to something else, or a failure with no reason, is no word on this one', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  let old;

  tesla.reply = bytes => (old = bytes);
  assert.equal((await press(srv, 'climateOn')).status, 200);
  tesla.did.length = 0;
  tesla.reply = () => old; // the answer before, again
  assert.equal((await press(srv, 'climateOff')).body.why, 'maybe');
  assert.deepEqual(tesla.did, ['climateOff']);
});

test('never left here: not done, and not counted', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  await press(srv, 'climateOn');
  const { month } = await carNow(srv);

  await tesla.close();
  const { status, body } = await press(srv, 'lock');

  assert.equal(status, 502);
  assert.equal(body.why, 'network');
  assert.equal((await acts(srv))[0].came, 'refused');
  assert.equal((await carNow(srv)).month.commands, month.commands);
});

// ---- a press, and what overtakes it ----------------------------------------------------------------------------------------------
test('a press waits for a reading under way, and is of its car, its switches and the road as they are by then', async () => {
  const { tesla, srv } = await board();
  const controls = { doors: 'use', unlock: true };

  await withCar(srv, tesla, { ...QUIET, controls });

  const during = async (what, change) => {
    const gate = tesla.hold('GET vehicle_data');
    const reading = srv.post('/api/car/read');

    await gate.reached;
    const pressed = press(srv, what);

    await until(srv, car => car.doing, 'the press waiting');
    await change();
    gate.go();
    await reading;
    return pressed;
  };

  // the switch off
  assert.equal((await during('unlock', () => put(srv, { carSet: { controls: { unlock: false } } }))).body.why, 'off');
  await put(srv, { carSet: { controls: { unlock: true } } });

  // the integration off
  const before = calls(tesla, 'POST signed_command');

  assert.equal((await during('lock', () => put(srv, { carSet: { off: true } }))).status, 409);
  await put(srv, { carSet: { off: null } });

  // on the road, says the reading
  const onRoad = { drive_state: { shift_state: 'D', speed: 30 } };

  assert.equal((await during('unlock', () => tesla.set(onRoad))).body.why, 'driving');
  tesla.set({ drive_state: { shift_state: 'P', speed: null } });
  await srv.post('/api/car/read');

  // asleep, says the reading: that is a question, not a wake
  const asleep = await during('lock', () => {
    tesla.asleep = true;
  });

  assert.equal(asleep.body.why, 'wake');
  assert.equal(calls(tesla, 'POST wake_up'), 0);
  assert.equal(calls(tesla, 'POST signed_command'), before);
  assert.deepEqual(tesla.did, []);
});

test('a press that comes late, of no car or in another shape does nothing', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { ...QUIET, controls: { doors: 'use', unlock: true } });
  const before = total(tesla);

  assert.equal((await press(srv, 'lock', { at: Date.now() - 60_000 })).body.why, 'late');
  assert.equal((await press(srv, 'lock', { car: undefined })).body.why, 'car');
  assert.equal((await press(srv, 'lock', { car: 'another' })).body.why, 'car');
  assert.equal((await press(srv, null, { car: 'another' })).body.why, 'car');
  assert.equal((await press(srv, ['unlock'])).status, 400);
  assert.equal(total(tesla), before);
});

test('unlocking is off till you turn it on, the doors usable and the key on the car', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { ...QUIET, controls: { doors: 'use' } });
  const before = total(tesla);

  assert.equal((await carNow(srv)).can.doors, 'on');
  assert.equal((await press(srv, 'unlock')).body.why, 'off');
  assert.equal(total(tesla), before);
});

test('woken once a press, whatever the car does after', async () => {
  const { tesla, srv } = await board({ asleep: true });

  tesla.naps = 1;
  await withCar(srv, tesla, QUIET);
  const gate = tesla.hold('POST signed_command');
  const pressed = press(srv, 'lock', { wake: true });

  await gate.reached;
  tesla.asleep = true; // up for a moment
  gate.go();
  await sleep(MIN / 4);
  tesla.asleep = false;
  await pressed;
  assert.equal(calls(tesla, 'POST wake_up'), 1);
  assert.equal((await carNow(srv)).month.wakes, 1);
});

test('↻ as Tesla’s copy is read has the car asked all the same', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { poll: { open: 1, shut: 1 } });
  const gate = tesla.hold('GET vehicle_data_cached');

  await gate.reached;
  const before = calls(tesla, 'GET vehicle_data');
  const asked = srv.post('/api/car/read');

  await sleep(MIN / 4);
  tesla.set({ charge_state: { battery_level: 64 } });
  gate.go();
  assert.equal((await asked).body.car.charge.pct, 64);
  assert.ok(calls(tesla, 'GET vehicle_data') > before);
});

// ---- which car, whose ----------------------------------------------------------------------------------------------------------
test('two cars: a press, a reading, the days and the log are one’s alone', async () => {
  const { tesla, srv, second } = await twoCars();
  const { pick } = await carNow(srv);

  await press(srv, 'climateOn');
  assert.equal((await acts(srv)).length, 1);
  assert.ok((await points(srv)).length);

  // the other one picked as this one is read
  const gate = tesla.hold('GET vehicle_data');
  const reading = srv.post('/api/car/read');

  await gate.reached;
  tesla.did.length = 0;
  const pressed = press(srv, 'lock'); // on this one, waiting for that reading

  await until(srv, car => car.doing, 'the press waiting');
  tesla.second.car.charge_state.battery_level = tesla.second.copy.car.charge_state.battery_level = 33;
  const next = tesla.hold('GET vehicle_data'); // the other's first reading, held back
  const picking = srv.post('/api/car/pick', { id: second.id });
  const picked = await until(srv, car => car.app.picked === second.id, 'the other');

  assert.notEqual(picked.pick, pick);
  assert.notEqual(picked.name, 'Sardinha');
  assert.deepEqual(await acts(srv), []);
  gate.go();
  await reading;
  await next.reached;
  await sleep(MIN / 4);
  assert.notEqual((await carNow(srv)).car?.charge.pct, 71, 'what the first one said is not this one’s');
  next.go();
  await picking;
  assert.equal((await pressed).body.why, 'car');
  assert.deepEqual([tesla.did, tesla.second.did], [[], []], 'locked neither');
  const car = await until(srv, one => one.state === 'ok' && !one.reading, 'the other read');

  assert.equal(car.name, 'Carapau');

  assert.deepEqual([...new Set((await points(srv)).map(({ pct }) => pct))], [33]);

  // a question asked of the first one, answered now
  tesla.did.length = 0;
  assert.equal((await srv.post('/api/car/act', { do: 'lock', car: pick, at: Date.now() })).body.why, 'car');
  assert.deepEqual([tesla.did, tesla.second.did], [[], []]);
  assert.equal((await press(srv, 'lock')).status, 200);
  assert.deepEqual([tesla.did, tesla.second.did], [[], ['lock']]);
});

test('another account: nothing of the one before; the same one again: all of it, once Tesla says the car is there', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  await srv.post('/api/car/home');
  await press(srv, 'climateOn');
  const kept = (await points(srv)).length;

  assert.ok(kept);

  // the same one, its cars not told yet
  tesla.broken.set('GET vehicles', { status: 500, text: '{}' });
  await signIn(srv);
  const waiting = await until(srv, car => car.error, 'the failed look');

  assert.equal(waiting.state, 'unknown');
  assert.equal(waiting.car, null);
  assert.equal(waiting.can.climate, 'wait');
  const before = total(tesla);

  assert.equal((await press(srv, 'lock')).body.why, 'wait');
  assert.equal(total(tesla), before);
  tesla.broken.clear();
  await srv.post('/api/car/cars');
  const back = await carNow(srv);

  assert.equal(back.state, 'ok');
  assert.equal(back.app.home, true);
  assert.ok((await points(srv)).length >= kept);
  assert.equal((await acts(srv)).length, 1);

  // and another's, its cars held back
  tesla.who = 'account-two';
  const gate = tesla.hold('GET vehicles');

  await signIn(srv);
  await gate.reached;
  const other = await carNow(srv);

  assert.equal(other.car, null);
  assert.equal(other.app.home, false);
  assert.deepEqual(await points(srv), []);
  assert.deepEqual(await acts(srv), []);
  gate.go();
  await until(srv, car => car.state === 'ok', 'its car');
});

test('a list of cars that does not read, or has yours no more, deletes nothing', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  const kept = (await points(srv)).length;

  for (const text of ['{"response": null}', '{"resp', '{}', '{"response": [{"vin": 7}]}', '{"response": {"0": 1}}']) {
    tesla.broken.set('GET vehicles', { status: 200, text });
    assert.equal((await srv.post('/api/car/cars')).status, 502, text);
    assert.equal((await carNow(srv)).state, 'ok');
  }

  tesla.broken.set('GET vehicles', { status: 200, text: '{"response": []}' });
  await srv.post('/api/car/cars');
  assert.equal((await carNow(srv)).state, 'nocar');
  assert.equal((await press(srv, 'lock')).body.why, 'nocar');
  tesla.broken.clear();
  await srv.post('/api/car/cars');
  assert.equal((await carNow(srv)).state, 'ok');
  assert.equal((await points(srv)).length, kept);
});

// ---- signing in --------------------------------------------------------------------------------------------------------------------
test('a sign-in let go of as its code is traded comes to nothing', async () => {
  const { tesla, srv } = await board();

  await setUpApp(srv, tesla, QUIET);

  for (const letGo of [
    () => srv.post('/api/car/logout'),
    () => put(srv, { carSet: { off: true } }),
    () => put(srv, { carSet: { region: 'na' } }),
  ]) {
    const gate = tesla.hold('POST token');
    const landed = signIn(srv);

    await gate.reached;
    await letGo();
    gate.go();
    assert.match(await landed, /let go of this sign-in/);
    await put(srv, { carSet: { off: null, region: 'eu' } });
    assert.equal((await carNow(srv)).state, 'signin');
  }
});

test('a refresh token spent as the setup moved on is not lost', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  const [spent] = tesla.refreshes.slice(-1);

  tesla.broken.set('GET vehicle_data', { status: 401, text: '{"error": "token expired"}' }); // a fresh token is asked for
  const gate = tesla.hold('POST token');
  const reading = srv.post('/api/car/read');

  await gate.reached;
  const file = JSON.parse(readFileSync(join(srv.dir, 'tesla-token'), 'utf8'));

  assert.equal(file.refresh, spent);
  await put(srv, { carSet: { region: 'na' } });
  assert.equal((await carNow(srv)).state, 'signin');
  gate.go();
  await reading;
  tesla.broken.clear();
  await put(srv, { carSet: { region: 'eu' } }); // back where the sign-in is of
  const [next] = tesla.refreshes.slice(-1);

  assert.notEqual(next, spent);
  assert.equal(JSON.parse(readFileSync(join(srv.dir, 'tesla-token'), 'utf8')).refresh, next);
  assert.equal((await srv.post('/api/car/read')).body.error, null);
});

test('off, nothing at all is asked of Tesla', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  const { app } = await carNow(srv);

  await put(srv, { carSet: { off: true } });
  const before = total(tesla);

  for (const [what, body] of [
    ['cars', {}],
    ['pair', {}],
    ['pick', { id: app.cars[0].id }],
    ['login', {}],
    ['register', {}],
    ['read', {}],
  ]) {
    await srv.post(`/api/car/${what}`, body);
  }

  assert.equal(total(tesla), before);
  assert.equal((await carNow(srv)).state, 'off');
  assert.equal((await srv.post('/api/car/logout')).body.app.signedIn, false, 'signed out of it all the same');
});

// ---- the month's money ----------------------------------------------------------------------------------------------------------------
/** The server's clock half an hour before the month ends: the pace lets nearly all of its money go. */
function monthsEnd() {
  const now = new Date();
  const shift = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - 30 * 60_000 - now.getTime();

  const code = `const Real = Date;
    globalThis.Date = class extends Real {
      constructor(...said) { if (said.length) super(...said); else super(Real.now() + ${shift}); }
      static now() { return Real.now() + ${shift}; }
    };`;

  return { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(code)}` };
}

test('the last reads of the month: each call by itself is held to what is left, not only the first', async () => {
  const { tesla, srv } = await board({}, monthsEnd());

  await withCar(srv, tesla, { ...QUIET, budget: 1 });
  const db = new DatabaseSync(join(srv.dir, 'db', 'board.db'));
  const meter = { month: new Date().toISOString().slice(0, 7), read: 499, command: 0, wake: 0, from: 1 };

  db.prepare('UPDATE kept SET value = ? WHERE name = ?').run(JSON.stringify(meter), 'car-meter');
  db.prepare('DELETE FROM kept WHERE name = ?').run('car'); // nothing known: the car itself, and as it sleeps Tesla’s copy
  db.close();
  tesla.asleep = true;
  await srv.restart();
  const copies = calls(tesla, 'GET vehicle_data_cached');

  await srv.post('/api/car/open');
  await until(srv, car => car.month.reads === 500 && !car.reading, 'the last one');
  await srv.post('/api/car/open');
  assert.equal((await carNow(srv)).month.reads, 500);
  assert.equal(calls(tesla, 'GET vehicle_data_cached'), copies);
  assert.equal((await srv.post('/api/car/read')).body.month.reads, 502, 'asked for by you, both');
});

// ---- what is yours ----------------------------------------------------------------------------------------------------------------------
test('what is yours in Tesla’s words reaches neither the page nor the log', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  const [refresh] = tesla.refreshes.slice(-1);
  const words = `No for ${VIN} with ${tesla.secret} and ${refresh} at 38.70711, -9.13655`;
  const text = JSON.stringify({ response: null, error: words, error_description: words });
  const seen = [];

  for (const status of [400, 403, 500]) {
    tesla.broken.set('GET vehicle_data', { status, text });
    tesla.broken.set('POST signed_command', { status, text });
    seen.push(await srv.post('/api/car/read'), await press(srv, 'lock'));
  }

  tesla.broken.clear();
  tesla.signed = false;
  tesla.refuse.lock = words;
  await srv.post('/api/car/pair');
  seen.push(await press(srv, 'lock'), await carNow(srv), await acts(srv));
  const all = JSON.stringify(seen);

  for (const mine of [VIN, tesla.secret, refresh, '38.707', '9.136']) assert.ok(!all.includes(mine), mine);
  assert.match(all, /Tesla answered 400/);
  assert.match(all, /the car said no/);
  assert.ok(!all.includes('No for'), 'none of its words, whatever is in them');
});

test('a private key put online is no match, and is said so', async () => {
  const { tesla, srv } = await board();

  await setUpApp(srv, tesla, QUIET);
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });

  for (const text of [pem, `${tesla.published}${pem}`]) {
    tesla.published = text;
    const { published } = (await srv.post('/api/car/key/look')).body.app;

    assert.equal(published.is, 'private');
    assert.match(published.words, /Take it down/);
  }
});

test('a page that fell behind turns nothing back on', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { ...QUIET, controls: { doors: 'show', windows: 'use' } });
  await put(srv, { carSet: { controls: { windows: 'hide' } } });
  const { body } = await put(srv, { carSet: { poll: { open: 7 } } }); // all it says is what it changed

  assert.deepEqual(body.config.car.controls, { doors: 'show', windows: 'hide' });
  assert.equal(body.config.car.poll.open, 7);
  assert.equal(body.config.car.poll.shut, 1440);
});

test('another app is not the one registered', async () => {
  const { tesla, srv } = await board();

  await setUpApp(srv, tesla, QUIET);
  assert.ok((await carNow(srv)).app.registered);
  const file = join(srv.dir, 'config.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));

  // changed by hand, the server not there to see it
  await srv.restart(() =>
    writeFileSync(file, JSON.stringify({ ...config, car: { ...config.car, clientId: 'another-client' } })),
  );

  assert.equal((await carNow(srv)).app.registered, null);
  await put(srv, { carSet: { clientId: tesla.clientId } });
  await put(srv, { carSet: { clientId: 'a-third' } });
  await put(srv, { carSet: { clientId: tesla.clientId } });
  assert.equal((await carNow(srv)).app.registered, null);
});

test('what was asked for is shown as asked, and is written down nowhere as read', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  tesla.set({ vehicle_state: { locked: false } });
  await srv.post('/api/car/read');
  tesla.broken.set('GET vehicle_data', { status: 503, text: '{}' });
  const { car } = (await press(srv, 'lock')).body;

  assert.equal(car.body.locked, true);
  assert.deepEqual(car.body.guess, ['locked']);
  const db = new DatabaseSync(join(srv.dir, 'db', 'board.db'), { readOnly: true });
  const kept = JSON.parse(String(db.prepare('SELECT value FROM kept WHERE name = ?').get('car').value));

  db.close();
  assert.equal((kept.now || kept).body.locked, false);
  tesla.broken.clear();
  tesla.set({ vehicle_state: { locked: false } }); // opened again on the phone: its own word wins
  await srv.post('/api/car/read');
  assert.equal((await carNow(srv)).car.body.locked, false);
});

// ---- what crosses a sign-in, a switch, a month ---------------------------------------------------------------------------------
test('whose the days are outlives the sign-in: run out, another account starts with nothing, the same one has it all', async () => {
  for (const same of [true, false]) {
    const { tesla, srv } = await board();

    await withCar(srv, tesla, QUIET);
    await srv.post('/api/car/home');
    await press(srv, 'climateOn');
    const kept = (await points(srv)).length;

    assert.ok(kept);
    tesla.revoke();
    await srv.post('/api/car/read');
    assert.equal((await carNow(srv)).state, 'signin');
    await srv.restart();
    if (!same) tesla.who = 'account-two';
    const gate = tesla.hold('GET vehicles');

    await signIn(srv);
    await gate.reached;
    const waiting = await carNow(srv);

    assert.deepEqual([waiting.car, waiting.app.home, waiting.last, waiting.readAt], [null, false, null, 0]);
    assert.deepEqual([await points(srv), await acts(srv)], [[], []], 'nothing of it is said before Tesla has spoken');
    gate.go();
    await until(srv, car => car.state === 'ok' && !car.reading, 'the car');
    assert.equal((await carNow(srv)).app.home, same);
    assert.equal((await acts(srv)).length, same ? 1 : 0);
    if (same) assert.ok((await points(srv)).length >= kept);
  }
});

test('a switch off and on again: what was pressed before it is let go', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { ...QUIET, controls: { doors: 'use' } });

  for (const [off, on] of [
    [{ controls: { doors: 'show' } }, { controls: { doors: 'use' } }],
    [{ off: true }, { off: null }],
  ]) {
    const gate = tesla.hold('GET vehicle_data');
    const reading = srv.post('/api/car/read');

    await gate.reached;
    const pressed = press(srv, 'lock');

    await until(srv, car => car.doing, 'the press waiting');
    await put(srv, { carSet: off });
    await put(srv, { carSet: on });
    gate.go();
    await reading;
    assert.equal((await pressed).status, 409);
    assert.deepEqual(tesla.did, []);
    await until(srv, car => !car.doing && !car.reading, 'it over');
  }

  assert.equal((await press(srv, 'lock')).status, 200, 'and a new one goes');
});

test('a press whose time ran out wakes nothing', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  tesla.asleep = true;
  await srv.post('/api/car/read');
  assert.equal((await carNow(srv)).awake, false);
  const gate = tesla.hold('GET vehicle_data');
  const reading = srv.post('/api/car/read');

  await gate.reached;
  const pressed = press(srv, 'lock', { wake: true });

  await sleep(3200); // longer than a press is good for (ACT_S)
  gate.go();
  await reading;
  assert.equal((await pressed).body.why, 'late');
  assert.equal(calls(tesla, 'POST wake_up'), 0);
});

test('↻ waiting for a reading is of its car: another one picked meanwhile is not asked for it', async () => {
  const { tesla, srv, second } = await twoCars();
  const gate = tesla.hold('GET vehicle_data');
  const opens = setInterval(() => srv.post('/api/car/open').catch(() => null), MIN / 2); // one by itself, as the card opens

  await gate.reached;
  clearInterval(opens);
  const queued = srv.post('/api/car/read');

  await sleep(MIN / 4);
  await srv.post('/api/car/pick', { id: second.id });
  await until(srv, car => car.state === 'ok' && !car.reading, 'the other read');
  const before = calls(tesla, 'GET vehicle_data');

  gate.go();
  await queued;
  await sleep(MIN / 4);
  assert.equal(calls(tesla, 'GET vehicle_data'), before);
});

test('a count that cannot be written down: nothing goes by itself, what you press does', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { poll: { open: 1, shut: 1 } });
  const db = new DatabaseSync(join(srv.dir, 'db', 'board.db'));

  db.exec('ALTER TABLE kept RENAME TO gone');
  db.close();
  await sleep(MIN);
  const before = total(tesla);

  await sleep(MIN * 4);
  assert.equal(total(tesla), before);
  await srv.post('/api/car/read');
  assert.ok(total(tesla) > before);
});

test('days that could not be deleted are another account’s to see at no time', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  await press(srv, 'climateOn');
  const at = join(srv.dir, 'db', 'board.db');
  let db = new DatabaseSync(at);

  db.exec("CREATE TRIGGER stuck BEFORE DELETE ON car_reads BEGIN SELECT RAISE(ABORT, 'stuck'); END");
  db.close();
  tesla.who = 'account-two';
  await signIn(srv);
  await until(srv, car => car.state === 'ok' && !car.reading, 'its car');
  assert.deepEqual([await points(srv), await acts(srv)], [[], []]);
  assert.equal(JSON.parse(readFileSync(join(srv.dir, 'state.json'), 'utf8')).car.owed, true);
  db = new DatabaseSync(at);
  db.exec('DROP TRIGGER stuck');
  db.close();
  await srv.restart();
  assert.deepEqual(await acts(srv), [], 'deleted at the next start');
  await srv.post('/api/car/read');
  assert.ok((await points(srv)).length, 'and its own are kept');
});

test('another’s sign-in written down as the board stopped: nothing of the last one’s at the next start', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  await srv.post('/api/car/home');
  await press(srv, 'climateOn');
  const { month } = await carNow(srv);
  const file = join(srv.dir, 'tesla-token');
  const gate = tesla.hold('GET vehicles');

  await srv.restart(() => {
    const token = JSON.parse(readFileSync(file, 'utf8'));

    tesla.who = 'account-two';
    writeFileSync(file, JSON.stringify({ ...token, who: 'f'.repeat(24) }));
  });

  await gate.reached;
  const car = await carNow(srv);

  assert.deepEqual([car.car, car.last, car.app.home, car.app.picked], [null, null, false, null]);
  assert.ok(car.month.reads > month.reads, 'what the month cost stays');
  assert.deepEqual([await points(srv), await acts(srv)], [[], []]);
  gate.go();
});

test('kept by a board from before it said whose: Tesla says first that the account has the car', async () => {
  for (const cars of [1, 0]) {
    const { tesla, srv } = await board();

    await withCar(srv, tesla, QUIET);
    await press(srv, 'climateOn');
    const gate = tesla.hold('GET vehicles');

    await srv.restart(() => {
      for (const [name, strip] of /** @type {[string, (kept: any) => void][]} */ ([
        ['tesla-token', kept => delete kept.who],
        ['state.json', kept => [delete kept.car.who, delete kept.car.login]],
      ])) {
        const kept = JSON.parse(readFileSync(join(srv.dir, name), 'utf8'));

        strip(kept);
        writeFileSync(join(srv.dir, name), JSON.stringify(kept));
      }
    });

    await gate.reached;
    assert.deepEqual([(await carNow(srv)).car, await acts(srv)], [null, []]);
    tesla.cars = cars;
    gate.go();
    await until(srv, car => car.state === (cars ? 'ok' : 'nocar'), 'its word');
    assert.equal((await acts(srv)).length, cars);
  }
});

test('a press that was on its way as the switches changed and changed back is none', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { ...QUIET, controls: { doors: 'use', unlock: true } });
  const { pick } = await carNow(srv);

  await put(srv, { carSet: { controls: { unlock: false } } });
  await put(srv, { carSet: { controls: { unlock: true } } });
  const late = await srv.post('/api/car/act', { do: 'unlock', car: pick, at: Date.now() });

  assert.deepEqual([late.status, late.body.why], [409, 'off']);
  assert.deepEqual(tesla.did, []);
  assert.equal((await press(srv, 'unlock')).status, 200);
});

test('found asleep on the road, and a copy that does not say when it is of: asleep still, and read as one that is', async () => {
  const { tesla, srv } = await board();

  tesla.set({ drive_state: { shift_state: 'D', speed: 50 } });
  await withCar(srv, tesla, { poll: { open: 1440, shut: 1440, charging: 1440, driving: 1 } });
  tesla.asleep = true;

  tesla.broken.set('GET vehicle_data_cached', {
    status: 200,
    text: JSON.stringify({ response: { charge_state: { battery_level: 60 } } }),
  });

  await until(srv, car => car.awake === false, 'found asleep');
  const before = calls(tesla, 'GET vehicle_data');

  await sleep(MIN * 5);
  assert.equal((await carNow(srv)).awake, false);
  assert.ok(calls(tesla, 'GET vehicle_data') <= before + 1, 'not once a minute');

  // up, says the copy, and on the road, not when: that is what it did before
  tesla.broken.set('GET vehicle_data_cached', {
    status: 200,
    text: JSON.stringify({ response: { state: 'online', drive_state: { shift_state: 'D', speed: 50 } } }),
  });

  await srv.post('/api/car/read');
  const after = calls(tesla, 'GET vehicle_data');

  await sleep(MIN * 5);
  assert.equal((await carNow(srv)).awake, true);
  assert.ok(calls(tesla, 'GET vehicle_data') <= after + 1, 'nor then');
});

test('a copy that does not say when it is of, after a sleep: charging by it is not asked after, its doors are believed', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { poll: { open: 5, shut: 5, charging: 1440, driving: 1440 } });
  tesla.asleep = true;
  await srv.post('/api/car/read');
  await until(srv, car => car.awake === false, 'found asleep');

  const copy = response =>
    tesla.broken.set('GET vehicle_data_cached', { status: 200, text: JSON.stringify({ response }) });

  const charge_state = { battery_level: 60, charging_state: 'Charging', battery_range: 50 };
  const drive_state = { shift_state: 'D', speed: 50 };
  const was = (await carNow(srv)).car;

  copy({ state: 'online', charge_state, drive_state, vehicle_state: { locked: false } });
  const before = calls(tesla, 'GET vehicle_data');

  await until(srv, car => car.car.body.locked === false, 'unlocked since');
  await sleep(MIN * 12);
  assert.equal(calls(tesla, 'GET vehicle_data'), before);
  const { car } = await carNow(srv);

  assert.deepEqual([car.charge, car.drive, car.driving, !!car.left], [was.charge, was.drive, false, true]);

  // nor after a restart, the car up and parked by its own word since
  tesla.asleep = false;
  await srv.post('/api/car/read');
  await srv.restart();
  await until(srv, one => one.state === 'ok', 'its car');
  const live = calls(tesla, 'GET vehicle_data');

  await sleep(MIN * 12);
  assert.equal(calls(tesla, 'GET vehicle_data'), live);
  assert.deepEqual([(await carNow(srv)).car.driving, !!(await carNow(srv)).car.left], [false, true]);

  // and where it says when, it is
  copy({ state: 'online', charge_state: { ...charge_state, timestamp: Date.now() + MIN * 60 } });
  await waitFor(() => calls(tesla, 'GET vehicle_data') > live, { what: 'the car itself asked' });
});

test('asleep, says the first copy, and on the road, not when: it is parked where it was; range gone before it slept is no drive', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { poll: { open: 5, shut: 5, charging: 1440, driving: 1440 } });
  await srv.post('/api/car/home');

  const copy = response =>
    tesla.broken.set('GET vehicle_data_cached', { status: 200, text: JSON.stringify({ response }) });

  copy({ state: 'asleep', drive_state: { shift_state: 'D', speed: 50 }, vehicle_state: { locked: false } });
  await until(srv, car => car.awake === false, 'asleep');
  const { car } = await carNow(srv);

  assert.deepEqual([car.driving, car.where.at, car.body.locked], [false, 'home', false]);

  // up, and 60 km gone: the car itself is asked, once, and it sleeps
  tesla.asleep = true;
  const before = calls(tesla, 'GET vehicle_data');
  const timestamp = Date.now() + 1000;

  copy({ state: 'online', charge_state: { battery_level: 60, battery_range: 50, timestamp }, vehicle_state: {} });
  await waitFor(() => calls(tesla, 'GET vehicle_data') > before, { what: 'the car itself asked' });
  copy({ state: 'online', charge_state: { battery_level: 60, battery_range: 50 }, vehicle_state: {} });
  await sleep(MIN * 14);
  assert.ok(calls(tesla, 'GET vehicle_data') <= before + 2, 'not at every look');
});

test('found asleep before it was ever read, and the board restarted: that is written down too', async () => {
  const { tesla, srv } = await board();
  const unread = { status: 500, text: '{}' };

  tesla.asleep = true;
  tesla.broken.set('GET vehicle_data_cached', unread);
  await setUpApp(srv, tesla, QUIET);
  await signIn(srv);
  await until(srv, car => car.awake === false, 'found asleep');
  await srv.restart();
  const { awake, car } = await carNow(srv);

  assert.deepEqual([awake, car], [false, null]);
});

test('found asleep, and the board restarted before another look: it is written down', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, { poll: { open: 10, shut: 10, charging: 1440, driving: 1440 } });
  tesla.asleep = true;
  tesla.broken.set('GET vehicle_data_cached', { status: 500, text: '{}' });
  await srv.post('/api/car/read');
  await until(srv, car => car.awake === false, 'found asleep');

  const copy = response =>
    tesla.broken.set('GET vehicle_data_cached', { status: 200, text: JSON.stringify({ response }) });

  copy({ state: 'online', drive_state: { shift_state: 'D', speed: 50 }, vehicle_state: { locked: false } });
  await srv.restart();
  await until(srv, one => one.car?.body.locked === false, 'the copy, by the clock');
  assert.equal((await carNow(srv)).car.driving, false);
});

test('the same account signed in anew as the board stopped: Tesla says first that it has the car still', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  await press(srv, 'climateOn');
  const file = join(srv.dir, 'tesla-token');
  const gate = tesla.hold('GET vehicles');

  await srv.restart(() => {
    const token = JSON.parse(readFileSync(file, 'utf8'));

    writeFileSync(file, JSON.stringify({ ...token, at: token.at + 1 }));
    tesla.cars = 0;
  });

  await gate.reached;
  assert.deepEqual([(await carNow(srv)).car, await acts(srv)], [null, []]);
  gate.go();
  await until(srv, car => car.state === 'nocar', 'its word');
  assert.deepEqual(await acts(srv), []);
});

test('another account with the same car, its sign-in cut short before the days were deleted: they go at the next start', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  await press(srv, 'climateOn');
  const file = join(srv.dir, 'state.json');
  const at = join(srv.dir, 'db', 'board.db');
  const db = new DatabaseSync(at);

  // what is written down before the days go: stopped by the disk, as a crash would
  db.exec("CREATE TRIGGER stuck BEFORE DELETE ON car_acts BEGIN SELECT RAISE(ABORT, 'stuck'); END");
  tesla.who = 'account-two';
  const gate = tesla.hold('GET vehicles');

  await signIn(srv);
  await gate.reached;
  const { car } = JSON.parse(readFileSync(file, 'utf8'));

  assert.deepEqual([car.vin, car.owed], [null, true]);
  db.exec('DROP TRIGGER stuck');
  db.close();
  await srv.restart();
  gate.go();
  await srv.post('/api/car/cars');
  await until(srv, one => one.state === 'ok', 'its car');
  assert.deepEqual(await acts(srv), []);
});

test('a command on its way is not another account’s to see', async () => {
  const { tesla, srv } = await board();

  await withCar(srv, tesla, QUIET);
  const gate = tesla.hold('POST signed_command');
  const pressed = press(srv, 'lock');

  await gate.reached;
  assert.equal((await carNow(srv)).doing.what, 'lock');
  tesla.who = 'account-two';
  const listed = tesla.hold('GET vehicles');

  await signIn(srv);
  await listed.reached;
  assert.equal((await carNow(srv)).doing, null);
  listed.go();
  await until(srv, car => car.state === 'ok', 'its car');
  assert.equal((await carNow(srv)).doing, null);
  gate.go();
  await pressed;
});
