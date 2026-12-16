// The car, the pure parts (2026-12-07): Tesla's answer shaped (its miles and its missing words), a reading over another,
// where the car is without saying where, what calls you and how often, the month's money, the charges and the drives in a
// day, and the setup's `car`.
import './env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargesIn, drivesIn } from '../server/car/history.mjs';
import {
  carAlerts,
  carModel,
  isCharging,
  isDriving,
  leftOpen,
  mergeCar,
  metresApart,
  monthAhead,
  paceWait,
  PRICES,
  readCar,
  spentOf,
  whereIs,
  windowsTo,
} from '../server/car/said.mjs';

const { cleanCar, cleanSetup } = await import('../server.mjs');

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 7, 12);
const HOME = { lat: 10, lon: 10 };

const answer = (change = {}, at = NOW) => {
  const said = {
    charge_state: { battery_level: 71, battery_range: 236.7, charge_limit_soc: 80, charging_state: 'Disconnected' },
    climate_state: { inside_temp: 14.23, outside_temp: 9, is_climate_on: false, driver_temp_setting: 21 },
    vehicle_state: { vehicle_name: 'Sardinha', locked: true, df: 0, rt: 0, fd_window: 0, odometer: 25_619.1 },
    drive_state: { shift_state: null, speed: null, latitude: 10, longitude: 10 },
    gui_settings: { gui_distance_units: 'km/hr', gui_temperature_units: 'C', gui_tirepressure_units: 'Bar' },
  };

  for (const [block, fields] of Object.entries(change)) said[block] = fields && { ...said[block], ...fields };
  for (const block of Object.values(said)) if (block) block.timestamp = at;
  return said;
};

const car = (change, at = NOW) => mergeCar(null, readCar(answer(change, at), at));

test('Tesla’s answer: miles into km, its parts dated, what it does not say null', () => {
  const read = readCar(answer(), NOW);

  assert.equal(read.name, 'Sardinha');
  assert.equal(read.charge.pct, 71);
  assert.equal(read.charge.rangeKm, 380.9);
  assert.equal(read.charge.state, 'unplugged');
  assert.equal(read.climate.inside, 14.2);
  assert.equal(read.body.odoKm, 41_229.9);
  assert.equal(read.body.tyres, null);
  assert.equal(read.drive.gear, 'P', 'a parked car says no gear');
  assert.equal(read.charge.at, NOW);

  const copy = readCar({ state: 'asleep', charge_state: answer().charge_state }, NOW);

  assert.equal(copy.state, 'asleep');
  assert.equal(copy.climate, null);
  assert.equal(copy.drive, null);
});

test('what is not an answer is nothing, and no text of it is longer or stranger than a name', () => {
  for (const odd of [null, 'text', [], { charge_state: 'x' }, { charge_state: { battery_level: 900 } }]) {
    const read = readCar(odd, NOW);

    assert.equal(read.charge, null);
    assert.equal(read.drive, null);
  }

  const read = readCar(
    answer({
      vehicle_state: { vehicle_name: `a‮b\nc${'x'.repeat(200)}`, locked: 'yes' },
      charge_state: { battery_range: 'far', charging_state: '<b>' },
    }),
    NOW,
  );

  assert.match(read.name, /^a b cx+$/);
  assert.equal(read.name.length, 40);
  assert.equal(read.body.locked, null);
  assert.equal(read.charge.rangeKm, null);
  assert.equal(read.charge.state, null);
  assert.equal(readCar(answer({}, NOW + 99 * MIN), NOW).charge.at, NOW, 'never from after now');
});

test('a reading over another: the newer of each part, the place kept where none is said', () => {
  const live = car();
  const copy = readCar({ charge_state: { ...answer().charge_state, battery_level: 60, timestamp: NOW - MIN } }, NOW);

  assert.equal(mergeCar(live, copy).charge.pct, 71, 'an older copy takes nothing back');
  copy.charge.at = NOW + MIN;
  assert.equal(mergeCar(live, copy).charge.pct, 60);
  const hidden = readCar(answer({ drive_state: { latitude: undefined } }, NOW + MIN), NOW + MIN);

  assert.deepEqual(mergeCar(live, hidden).drive.place, HOME);

  // a copy that says the locks alone: the odometer and the pressures are what they were, the locks are the copy's
  const tyres = [2.9, 2.9, 2.8, 2.9];
  const locks = readCar({ vehicle_state: { locked: false, timestamp: NOW + MIN } }, NOW + MIN);
  const { body } = mergeCar({ ...live, body: { ...live.body, tyres } }, locks);

  assert.deepEqual([body.locked, body.odoKm, body.tyres], [false, 41_229.9, tyres]);
  assert.deepEqual([body.odoAt, body.tyresAt], [NOW, NOW], 'and when they were read');
  assert.equal(live.body.odoAt, undefined);

  // nor does it say the windows: shut they stay shut, open they stay open, beside what it does say of the doors
  assert.equal(body.windows, false);
  const vented = { ...live, body: windowsTo(live.body, true) };
  const doors = at => readCar({ vehicle_state: { locked: true, df: 1, rt: 0, timestamp: at } }, at);
  const still = mergeCar(mergeCar(vented, doors(NOW + MIN)), doors(NOW + 2 * MIN));

  assert.deepEqual(still.body.open, ['driver’s door', 'all four windows']);
  assert.deepEqual([still.body.windows, still.body.windowsAt], [true, NOW]);
  const shut = mergeCar(still, readCar(answer({}, NOW + 3 * MIN), NOW + 3 * MIN));

  assert.deepEqual([shut.body.windows, shut.body.windowsAt, shut.body.open], [false, undefined, []]);

  // a car just up measures no temperature yet: the last ones, and when they were read, till it does
  const blank = at => readCar(answer({ climate_state: { inside_temp: null, outside_temp: null } }, at), at);
  const up = mergeCar(mergeCar(live, blank(NOW + MIN)), blank(NOW + 2 * MIN));

  assert.deepEqual([up.climate.inside, up.climate.tempAt], [14.2, live.climate.at]);
  assert.equal(up.climate.at, NOW + 2 * MIN);
  const warm = readCar(answer({ climate_state: { inside_temp: 18 } }, NOW + 3 * MIN), NOW + 3 * MIN);

  assert.deepEqual([mergeCar(up, warm).climate.inside, mergeCar(up, warm).climate.tempAt], [18, undefined]);
});

test('where it is: home, away, the road, not known — never the place', () => {
  assert.deepEqual(whereIs(car(), HOME), { at: 'home', km: 0 });
  assert.deepEqual(whereIs(car({ drive_state: { latitude: 10.1 } }), HOME), { at: 'away', km: 11.1 });
  assert.equal(whereIs(car({ drive_state: { shift_state: 'D', speed: 54 } }), HOME).at, 'road');
  assert.equal(whereIs(car(), null).at, null, 'no home set');
  assert.ok(Math.abs(metresApart(HOME, { lat: 10.001, lon: 10 }) - 111) < 1);

  // Tesla's copy says the odometer and never the place: once it went on, the place known is not where it is
  const moved = readCar(
    { vehicle_state: { ...answer().vehicle_state, odometer: 25_700, timestamp: NOW + MIN } },
    NOW + MIN,
  );

  assert.equal(whereIs(mergeCar(car(), moved), HOME).at, null);
});

test('what it does, and what was left open', () => {
  assert.equal(isCharging(car({ charge_state: { charging_state: 'Charging' } })), true);
  assert.equal(isDriving(car({ drive_state: { shift_state: 'R' } })), true);
  assert.equal(leftOpen(car()), null);

  assert.deepEqual(leftOpen(car({ vehicle_state: { locked: false, fd_window: 1 } })), [
    'unlocked',
    'driver’s window open',
  ]);

  const aired = { fd_window: 2, fp_window: 2, rd_window: 2, rp_window: 2 };

  assert.deepEqual(leftOpen(car({ vehicle_state: aired })), ['all four windows open']);
  assert.deepEqual(car({ vehicle_state: { ...aired, rt: 1 } }).body.open, ['trunk', 'all four windows']);
  assert.equal(car({ vehicle_state: { ...aired, rp_window: 0 } }).body.open.length, 3);
  assert.equal(car({ vehicle_state: aired }).body.windows, true);
  assert.equal(car().body.windows, false);
  assert.equal(car({ vehicle_state: { fd_window: undefined } }).body.windows, null, 'not said');

  // what a command should come to: the windows alone
  const { body } = car({ vehicle_state: { rt: 1, fd_window: 1 } });

  assert.deepEqual(windowsTo(body, false).open, ['trunk']);
  assert.deepEqual(windowsTo(body, true).open, ['trunk', 'all four windows']);
  assert.equal(leftOpen(car({ vehicle_state: { locked: false, is_user_present: true } })), null, 'somebody is in it');
  assert.equal(carModel('5YJ3E7EB0FF000000'), 'Model 3');
  assert.equal(carModel('nonsense'), 'Tesla');
});

const RULES = { done: true, stopped: true, low: true, open: true, lowAt: 20, openFor: 10 };

const alerts = (was, next, { marks = {}, at = next.charge.at, home = HOME, rules = RULES, stoppedHere = 0 } = {}) =>
  carAlerts({ was, car: next, rules, marks, home, now: at, stoppedHere });

test('charged: once, at the limit, not for one unplugged by hand', () => {
  const charging = car({ charge_state: { charging_state: 'Charging', battery_level: 78 } });

  const full = car(
    { charge_state: { charging_state: 'Complete', battery_level: 80, charge_energy_added: 18.2 } },
    NOW + MIN,
  );

  const [said] = alerts(charging, full);

  assert.deepEqual(said, {
    what: 'done',
    heading: 'Sardinha · charged',
    title: '80% · 381 km',
    snippet: '+18.2 kWh',
  });

  assert.deepEqual(
    alerts(full, car({ charge_state: { charging_state: 'Complete', battery_level: 80 } }, NOW + 2 * MIN)),
    [],
  );

  assert.deepEqual(alerts(charging, car({ charge_state: { battery_level: 78 } }, NOW + MIN)), [], 'unplugged');
  assert.deepEqual(alerts(null, full), [], 'the first reading is no news');
  assert.deepEqual(alerts(charging, full, { rules: { ...RULES, done: false } }), []);
});

test('charging stopped early: not by your own press, nor at the limit', () => {
  const charging = car({ charge_state: { charging_state: 'Charging', battery_level: 50 } });
  const stopped = car({ charge_state: { charging_state: 'Stopped', battery_level: 52 } }, NOW + MIN);
  const [said] = alerts(charging, stopped);

  assert.equal(said.heading, 'Sardinha · charging stopped');
  assert.equal(said.title, 'At 52%, below the 80% limit');
  assert.deepEqual(alerts(charging, stopped, { stoppedHere: NOW }), []);

  assert.equal(
    alerts(charging, car({ charge_state: { charging_state: 'NoPower', battery_level: 52 } }, NOW + MIN)).length,
    1,
  );
});

test('below your level: once a crossing, again only after it was charged past it', () => {
  const at = (pct, minutes, state = 'Disconnected') =>
    car({ charge_state: { battery_level: pct, charging_state: state } }, NOW + minutes * MIN);

  const marks = {};
  const heads = (was, next) => alerts(was, next, { marks }).map(one => one.heading);

  assert.deepEqual(heads(at(21, 0), at(19, 1)), ['Sardinha · 19%']);
  assert.deepEqual(heads(at(19, 1), at(18, 2)), []);
  assert.deepEqual(heads(at(18, 2), at(21, 3)), [], 'a point over is no charge');
  assert.deepEqual(heads(at(21, 3), at(19, 4)), []);
  assert.deepEqual(heads(at(19, 4), at(40, 5)), []);
  assert.deepEqual(heads(at(40, 5), at(19, 6)), ['Sardinha · 19%']);
  assert.deepEqual(alerts(at(30, 0), at(19, 1, 'Charging')), [], 'it charges already');
});

test('left unlocked or open away from home: after your minutes, once, and never at home', () => {
  const open = minutes =>
    car({ vehicle_state: { locked: false }, drive_state: { latitude: 10.1 } }, NOW + minutes * MIN);

  const marks = {};

  assert.deepEqual(alerts(car(), open(1), { marks }), []);
  assert.deepEqual(alerts(open(1), open(9), { marks }), []);
  const [said] = alerts(open(9), open(11), { marks });

  assert.equal(said.heading, 'Sardinha · unlocked');
  assert.equal(said.title, 'For 10 min, 11 km from home');
  assert.equal(said.snippet, 'unlocked');
  assert.deepEqual(alerts(open(11), open(30), { marks }), []);

  // locked again: the next time is another
  alerts(open(30), car({ drive_state: { latitude: 10.1 } }, NOW + 31 * MIN), { marks });
  assert.equal(marks.openSince, 0);

  const athome = minutes => car({ vehicle_state: { locked: false } }, NOW + minutes * MIN);
  const homeMarks = {};

  alerts(car(), athome(1), { marks: homeMarks });
  assert.deepEqual(alerts(athome(1), athome(60), { marks: homeMarks }), []);

  assert.deepEqual(
    alerts(open(1), open(60), { marks: { openSince: NOW }, home: null }),
    [],
    'no home: nowhere is away',
  );
});

test('the month’s money: along its line, a tenth ahead, never past the budget', () => {
  const first = Date.UTC(2026, 11, 1);
  const month = 31 * 86_400_000;
  const reads = dollars => ({ read: dollars / PRICES.read });

  assert.equal(paceWait({}, 10, first), 0, 'the month’s first');
  assert.equal(paceWait(reads(0.9), 10, first + 1000), 0);
  assert.ok(paceWait(reads(1.5), 10, first) > 0, 'ahead of the line');
  const wait = paceWait(reads(1.5), 10, first);

  assert.equal(paceWait(reads(1.5), 10, first + wait), 0, 'and then it is there');
  assert.ok(wait < month / 10);
  assert.equal(paceWait(reads(10), 10, first + month - 1000), Infinity);
  assert.equal(spentOf({ read: 500, command: 1000, wake: 50 }), 3);
  assert.equal(monthAhead({ from: first, read: 500 }, first + 1000), null, 'too soon to say');
  assert.ok(Math.abs(monthAhead({ from: first, read: 500 }, first + month / 2) - 2) < 1e-9);
});

test('a day’s charges: one a plug, across its readings, one seen only by what it left', () => {
  const row = (minutes, pct, doing = '', added = null) => ({ at: NOW + minutes * MIN, pct, doing, added });

  const charges = chargesIn([
    row(0, 60),
    row(5, 60, 'charge', 0),
    row(10, 62, 'charge', 1.6),
    row(40, 70, 'charge', 8),
    row(45, 71, '', 8.4),
    row(100, 71),
    row(130, 65, 'drive'),
    row(600, 90), // ten hours on: charged somewhere between
  ]);

  assert.deepEqual(
    charges.map(({ pctFrom, pctTo, kwh }) => [pctFrom, pctTo, kwh]),
    [
      [60, 71, 8.4],
      [65, 90, null],
    ],
  );
});

test('a charge that pauses: what it took since, not all of it twice; its last count, the percent unmoved', () => {
  const row = (minutes, pct, doing = '', added = null, odo = 100) => ({
    at: NOW + minutes * MIN,
    pct,
    doing,
    added,
    odo,
  });

  const told = rows => chargesIn(rows).map(({ pctFrom, pctTo, kwh }) => [pctFrom, pctTo, kwh]);
  const first = [row(0, 50), row(5, 50, 'charge', 0), row(30, 58, 'charge', 5)];

  assert.deepEqual(
    told([...first, row(35, 58, '', 5), row(50, 58, '', 5), row(55, 58, 'charge', 5), row(80, 64, 'charge', 9)]),
    [
      [50, 58, 5],
      [58, 64, 4],
    ],
  );

  assert.deepEqual(told([...first, row(35, 58, '', 5.4)]), [[50, 58, 5.4]], 'its last tenths');

  // unplugged between: driven, or its count begun again
  const later = [row(120, 56, 'charge', 0.5, 130), row(150, 62, 'charge', 6, 130)];

  assert.deepEqual(told([...first, row(35, 58, '', 5), row(60, 55, 'drive', 5, 120), ...later]).at(-1)[2], 6);
  assert.deepEqual(told([...first, row(35, 58, '', 5), ...later]).at(-1)[2], 6);
});

const run = (minutes, pct, odo, doing = '', more = {}) => ({
  at: NOW + minutes * MIN,
  pct,
  odo,
  doing,
  range_km: pct * 5,
  added: null,
  ...more,
});

const brief = drives =>
  drives.map(({ from, to, seen, km, pctFrom, pctTo }) => [
    (from - NOW) / MIN,
    (to - NOW) / MIN,
    seen ? 'seen' : 'unseen',
    km,
    `${pctFrom}-${pctTo}`,
  ]);

test('a drive on the road: from the first reading that saw it to the first one parked, a stop at a light no end of it', () => {
  const rows = [
    run(0, 80, 100),
    run(9, 79, 104, 'drive'),
    run(11, 79, 104, 'drive'), // at a light
    run(13, 78, 108, 'drive'),
    run(15, 77, 110.04),
    run(30, 77, 110.04),
    run(40, 77, 110.04, 'drive'), // in gear, not gone yet
    run(42, 76, 113, 'drive'),
    run(44, 76, 113.1), // moved over
    run(46, 76, 113.2),
  ];

  const drives = drivesIn(rows, 0.15);

  assert.deepEqual(brief(drives), [
    [9, 15, 'seen', 10, '80-77'],
    [40, 44, 'seen', 3.1, '77-76'],
  ]);

  assert.deepEqual(
    drives.map(drive => drive.kwh),
    [2.25, 0.75],
    '15 km of range, at 0.15 kWh each',
  );

  assert.equal(drivesIn(rows)[0].kwh, null, 'not known what a km of range is');
  assert.equal(drives[1].on, false);
  assert.equal(drivesIn(rows.slice(0, 4))[0].on, true, 'still at it');
});

test('a drive nobody saw: by what it left, where the battery lost it, with no odometer between', () => {
  const rows = [run(0, 80, 100), run(30, 80, null), run(60, 79, null), run(80, 72, null), run(110, 72, 125)];

  assert.deepEqual(brief(drivesIn(rows)), [[60, 80, 'unseen', 25, '79-72']]);
  assert.equal(drivesIn(rows, 0.15)[0].kwh, 5.25);

  // hours between the two: what it lost standing would be in it
  const far = [run(0, 80, 100), run(400, 60, 150)];

  assert.deepEqual(brief(drivesIn(far)), [[0, 400, 'unseen', 50, '80-60']]);
  assert.equal(drivesIn(far, 0.15)[0].kwh, null);

  // on the charger since: it stood there from the charge's first reading, whatever the copy's odometer was then
  const plugged = [
    run(0, 71, 100),
    run(8, 70, 100, 'charge', { added: 0 }),
    run(10, 70, 104.2, 'charge', { added: 0.1 }),
    run(40, 75, 104.2, 'charge', { added: 4 }),
  ];

  assert.deepEqual(brief(drivesIn(plugged)), [[0, 8, 'unseen', 4.2, '71-70']]);
  assert.deepEqual(drivesIn([run(0, 80, null), run(9, 79, null)]), [], 'no odometer, no drives');
  assert.deepEqual(drivesIn([]), []);
});

test('the setup’s car: what Tesla takes, its defaults unwritten, the rest refused by name', () => {
  const clean = input => cleanSetup({ car: input }, true);

  assert.deepEqual(
    clean({ region: 'eu', clientId: ' a1b2c3d4-0000 ', domain: 'https://Car.Example.dev/x' }).setup.car,
    {
      region: 'eu',
      clientId: 'a1b2c3d4-0000',
      domain: 'car.example.dev',
    },
  );

  assert.deepEqual(
    clean({
      poll: { open: 10, shut: 30, charging: 5, driving: 2 },
      alerts: { done: true, lowAt: 20, openFor: 10 },
      controls: { climate: 'use', windows: 'show', unlock: false },
      budget: 10,
    }).setup.car,
    {},
  );

  assert.deepEqual(
    clean({ poll: { open: 15 }, alerts: { low: false, lowAt: 30 }, controls: { doors: 'show' } }).setup.car,
    {
      poll: { open: 15 },
      alerts: { low: false, lowAt: 30 },
      controls: { doors: 'show' },
    },
  );

  assert.equal(clean(null).setup.car, null);
  assert.match(clean({ region: 'mars' }).error, /not a region/);
  assert.match(clean({ domain: 'my-tesla.example.dev' }).error, /its own name/);
  assert.match(clean({ domain: 'not an address' }).error, /not a web address/);
  assert.match(clean({ poll: { open: 0 } }).error, /from 1 to 1440/);
  assert.match(clean({ alerts: { done: 'yes' } }).error, /on or off/);
  assert.match(clean({ controls: { doors: true } }).error, /hide, show, use/);

  assert.deepEqual(
    cleanCar({ region: 'mars', budget: 20 }, false),
    { car: { budget: 20 } },
    'a file: what reads of it',
  );
});
