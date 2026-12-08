// The car on the board (2026-12-07): how full it is, what it does, how warm it is and whether it is shut — read from
// Tesla (server/car/tesla.mjs) under your own app, never by waking it. Two ways of reading: Tesla's copy, the last the
// car reported, which costs the car nothing and may be hours old; and the car itself, which only answers awake, and
// which asked over and over would be kept from sleeping. So parked, the board reads the copy — every 10 minutes with a
// page open, every 30 without —; charging or driving, when it is up anyway and things change, the car, every 5 and
// every 2: each yours to set. What the copy says of a charge begun or a road gone has the car asked at once (the copy
// never says where it is). A press of ↻ asks the car, asleep or not, and an asleep one is left so.
// The month's calls are counted against what Tesla takes off the bill ($10) and held to the month's line (`paceWait`);
// at its end the board reads only when you ask.
// Kept: the car you picked and your home in the state file, the last reading, what was said and the month's count in the
// database — none of it in the setup file. The page gets neither the VIN nor a place: *home*, *away*, how far.
import { dropValue, keepValue, keptValue } from '../db.mjs';
import { nativeNotify } from '../notify.mjs';
import { setup } from '../setup.mjs';
import { broadcast, sseClients } from '../sse.mjs';
import { carKept, notificationsOn, saveState, setCarKept } from '../state.mjs';
import { forgetReads, lastAct, noteRead } from './history.mjs';
import {
  CAR_PARTS,
  carAlerts,
  carModel,
  carText,
  isCharging,
  isDriving,
  leftOpen,
  mergeCar,
  monthAhead,
  monthOf,
  movedSince,
  paceWait,
  PRICES,
  readCar,
  spentOf,
  VIN_RE,
  whereIs,
} from './said.mjs';
import {
  allowed,
  CLIENT_ID_RE,
  consentUrl,
  failure,
  forgetSecret,
  hasSecret,
  loginState,
  lookAtKey,
  publicKey,
  register,
  REGIONS,
  signedIn,
  teslaAsk,
  teslaHears,
  teslaLogout,
  teslaReset,
} from './tesla.mjs';

export const MIN_MS = Number(process.env.CAR_MIN_MS || 60_000); // a minute, for the intervals set in them (the tests' is short)

export const CAR_TICK_MS = Math.min(5000, MIN_MS);

const FRESH_MIN = 15; // a part of the copy this new is of a car still up
const NAP_MIN = 20; // and one with nothing newer than this is taken for asleep, when Tesla does not say
const OPEN_MIN = 1; // the card opened asks again what is older than this
const GONE_KM = 3; // range lost since the car itself was asked: it may have been driven
const COPYLESS_MIN = 30; // what only the car can say, awake and parked: never asked more often, or it would not sleep

// ---- the setup ------------------------------------------------------------------------------------------------------------
export const POLL = { open: 10, shut: 30, charging: 5, driving: 2 }; // minutes
export const ALERTS = { done: true, stopped: true, low: true, open: true, lowAt: 20, openFor: 10 };
// each button of the card's (2026-12-08): `hide`, `show` how things stand, `use` it too; doors: to lock them, `unlock` theirs as well
export const CONTROLS = { climate: 'use', charging: 'use', windows: 'show', doors: 'use', unlock: false };
const STOPS = ['hide', 'show', 'use'];

export const BUDGET = 10; // dollars a month: what Tesla takes off the bill
export const UNITS = { distance: 'car', temperature: 'car' }; // what the numbers are said in: as the car's own screen has them
const UNIT_OF = { distance: ['car', 'km', 'mi'], temperature: ['car', 'C', 'F'] };

const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

/** A key address as a host: no scheme, no path, no *tesla* in it (Tesla takes none). */
function hostOf(value) {
  const said = String(value)
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();

  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(said) ? said : null;
}

/** The setup's `car`: `{region, clientId, domain, off, poll, budget, alerts, controls, units}`, each default left unwritten.
 *  `{error}` for what none of it can be; not `strict` (a file read), a bad part is left out. */
export function cleanCar(input, strict = true) {
  if (!isObject(input)) return { error: 'expected {region, clientId, domain}' };
  const errors = [];
  const car = {};

  const bad = words => {
    errors.push(words);
    return undefined;
  };

  if (input.region) {
    if (Object.hasOwn(REGIONS, String(input.region))) car.region = input.region;
    else bad(`"${input.region}" is not a region — ${Object.keys(REGIONS).join(', ')}`);
  }

  if (input.clientId) {
    const clientId = String(input.clientId).trim();

    if (CLIENT_ID_RE.test(clientId)) car.clientId = clientId;
    else bad('that is not a client ID — from your app’s page on developer.tesla.com');
  }

  if (input.domain) {
    const domain = hostOf(input.domain);

    if (!domain) bad(`"${String(input.domain).slice(0, 100)}" is not a web address`);
    else if (domain.includes('tesla')) bad('Tesla takes no address with its own name in it');
    else car.domain = domain;
  }

  if (input.off === true) car.off = true;

  const number = (value, least, most, words) => {
    const said = Number(value);

    if (value !== '' && value !== null && Number.isFinite(said) && said >= least && said <= most) {
      return Math.round(said);
    }

    return bad(`${words}: from ${least} to ${most}`);
  };

  /** A part's own keys, the ones not the default. */
  const part = (name, defaults, read) => {
    if (input[name] === undefined) return;
    if (!isObject(input[name])) return bad(`${name} is not a set of them`);
    const out = {};

    for (const [key, byDefault] of Object.entries(defaults)) {
      if (input[name][key] === undefined) continue;
      const value = read(key, input[name][key]);

      if (value !== undefined && value !== byDefault) out[key] = value;
    }

    if (Object.keys(out).length) car[name] = out;
  };

  part('poll', POLL, (key, value) => number(value, 1, 1440, 'minutes'));

  part('alerts', ALERTS, (key, value) => {
    if (key === 'lowAt') return number(value, 5, 95, 'a battery level');
    if (key === 'openFor') return number(value, 1, 1440, 'minutes');
    return typeof value === 'boolean' ? value : bad(`${key} is on or off`);
  });

  part('controls', CONTROLS, (key, value) => {
    if (key === 'unlock') return typeof value === 'boolean' ? value : bad(`${key} is on or off`);
    return STOPS.includes(value) ? value : bad(`${key} is one of ${STOPS.join(', ')}`);
  });

  part('units', UNITS, (key, value) =>
    UNIT_OF[key].includes(value) ? value : bad(`${key} is in one of ${UNIT_OF[key].join(', ')}`),
  );

  if (input.budget !== undefined) {
    const budget = number(input.budget, 1, 1000, 'dollars a month');

    if (budget !== undefined && budget !== BUDGET) car.budget = budget;
  }

  return strict && errors.length ? { error: errors[0] } : { car };
}

export const pollOf = () => ({ ...POLL, ...setup.car?.poll });
const rulesOf = () => ({ ...ALERTS, ...setup.car?.alerts });
const controlsOf = () => ({ ...CONTROLS, ...setup.car?.controls });

/** What the numbers are said in (2026-12-08): the setup's, else the car's own. They are kept in km and °C whatever it is. */
function unitsOf(car) {
  const { distance, temperature } = { ...UNITS, ...setup.car?.units };

  return {
    miles: distance === 'car' ? !!car.units?.miles : distance === 'mi',
    fahrenheit: temperature === 'car' ? !!car.units?.fahrenheit : temperature === 'F',
  };
}

const budgetOf = () => setup.car?.budget ?? BUDGET;

// ---- what is held ---------------------------------------------------------------------------------------------------------
export const held = {
  now: null, // the car as last known (`mergeCar`)
  src: null, // who said it last: car · copy
  readAt: 0, // the last answer
  triedAt: 0, // the last ask
  liveAt: 0, // the last answer of the car's own
  liveKm: null, // the range it gave then
  awake: null, // true · false · null, not known
  upAt: 0, // when it was last known to be up
  parkedAt: 0, // when it was last seen to stop
  reading: null, // the one reading in flight
  soonAt: 0, // one asked for ahead of its time: after a command
  noCopy: false, // Tesla keeps none for this car
  error: null, // {why, words}
  fails: 0,
  pauseUntil: 0,
  meter: { month: '' },
  marks: {}, // what was said already (`carAlerts`)
  cars: null, // the account's: [{vin, name}]
  fleet: null, // {vin, signed, paired, at}: whether this car wants signed commands, and knows the app's key
  published: null, // the key's address as last looked at: {is, words}
  stoppedHere: 0, // the board's own stop of a charge
  doing: null, // a control under way: {what, step}
  said: '',
};

const FRESH = {
  now: null,
  src: null,
  readAt: 0,
  triedAt: 0,
  liveAt: 0,
  liveKm: null,
  awake: null,
  upAt: 0,
  parkedAt: 0,
  soonAt: 0,
  noCopy: false,
  error: null,
  fails: 0,
  pauseUntil: 0,
  fleet: null,
  stoppedHere: 0,
};

const forget = () => Object.assign(held, FRESH, { marks: {} });

const isOn = () => !!setup.car && !setup.car.off;

/** The car picked, if it is this account's. */
export const vinNow = () => (VIN_RE.test(carKept.vin || '') ? carKept.vin : null);

const ready = () => isOn() && !!signedIn() && !!vinNow();

const keepCar = () => {
  const { now, src, readAt, liveAt, liveKm, awake, upAt, parkedAt, marks, fleet } = held;

  keepValue(
    'car',
    JSON.stringify({ vin: vinNow(), now, src, readAt, liveAt, liveKm, awake, upAt, parkedAt, marks, fleet }),
  );
};

function meterNow(now = Date.now()) {
  const month = monthOf(now);

  if (held.meter.month !== month) held.meter = { month, read: 0, command: 0, wake: 0, from: 0 };
  return held.meter;
}

/** The last server's car and the month's count, at the boot, after the state file and the database. */
export function carBoot() {
  teslaHears({
    onSpend(kind) {
      const meter = meterNow();

      meter[kind] = (meter[kind] || 0) + 1;
      meter.from ||= Date.now();
      keepValue('car-meter', JSON.stringify(meter));
    },
    onChange(what) {
      if (what === 'in') signInCame();
      sayCar();
    },
  });

  const read = name => {
    try {
      return JSON.parse(keptValue(name)?.value || 'null');
    } catch {
      return null;
    }
  };

  const car = read('car');
  const meter = read('car-meter');

  if (isObject(meter) && typeof meter.month === 'string') held.meter = meter;
  if (!isObject(car) || car.vin !== vinNow() || !isObject(car.now)) return;
  const { now, src, readAt, liveAt, liveKm = null, awake, upAt, parkedAt, marks, fleet } = car;

  Object.assign(held, {
    now,
    src,
    readAt,
    liveAt,
    liveKm,
    awake,
    upAt: upAt || 0,
    parkedAt,
    marks: marks || {},
    fleet,
  });

  held.triedAt = readAt || 0; // a restart asks nothing ahead of its time
}

// ---- reading --------------------------------------------------------------------------------------------------------------
const PARTS_ASKED = ['charge_state', 'climate_state', 'drive_state', 'gui_settings', 'vehicle_state'];

export const vehiclePath = (vin, more = '') => `/api/1/vehicles/${encodeURIComponent(vin)}${more}`;

const newestOf = car => Math.max(0, ...CAR_PARTS.map(part => car?.[part]?.at || 0));

/** Up, asleep (false) or not known (null), as just heard. */
export function setAwake(is) {
  held.awake = is;
  if (is) held.upAt = Date.now();
}

/** Since when it sleeps, near enough (2026-12-08): it was up at its last word, or when it was last seen to be, and has not
 *  been since. 0 while it does not. */
const asleepAt = () => (held.awake === false ? Math.max(held.upAt, newestOf(held.now)) : 0);

/** A reading taken in: what calls you, the day's curve, the pages told. */
function take(read, src) {
  const now = Date.now();
  const was = held.now;
  const car = mergeCar(was, read);

  if (was && isDriving(was) && !isDriving(car)) held.parkedAt = car.drive.at;

  held.now = car;
  held.src = src;
  held.readAt = now;

  if (src === 'car') {
    held.liveAt = now;
    held.liveKm = car.charge?.rangeKm ?? null;
  }

  for (const alert of carAlerts({
    was,
    car: { ...car, units: unitsOf(car) },
    rules: rulesOf(),
    marks: held.marks,
    home: carKept.home,
    now,
    stoppedHere: held.stoppedHere,
    minute: MIN_MS,
  })) {
    carAlert(alert);
  }

  noteRead(car, now);
  keepCar();
}

function carAlert({ heading, title, snippet }) {
  const alert = {
    kind: 'car',
    sessionId: null,
    heading,
    title,
    snippet,
    ts: new Date().toISOString(),
    quiet: !notificationsOn,
  };

  broadcast('alert', alert);
  if (notificationsOn) nativeNotify(heading, title, snippet);
}

/** The car itself. Asleep, it says nothing and is left so: false. */
async function readLive(vin) {
  const parts = [...PARTS_ASKED, ...(allowed('place') ? ['location_data'] : [])];

  try {
    const answer = await teslaAsk(
      'GET',
      vehiclePath(vin, `/vehicle_data?endpoints=${encodeURIComponent(parts.join(';'))}`),
    );

    if (vin !== vinNow()) return true; // another car picked meanwhile
    setAwake(true);
    take(readCar(answer), 'car');
    return true;
  } catch (error) {
    if (error.why !== 'asleep') throw error;
    if (vin === vinNow()) setAwake(false);
    return false;
  }
}

/** Tesla's copy. False when it keeps none. */
async function readCopy(vin) {
  let answer;

  try {
    answer = await teslaAsk('GET', vehiclePath(vin, '/vehicle_data_cached'));
  } catch (error) {
    if (error.why !== 'none') throw error;
    held.noCopy = true;
    return false;
  }

  if (vin !== vinNow()) return true;
  held.noCopy = false;
  const read = readCar(answer);

  if (read.state) setAwake(read.state === 'online');
  else setAwake(Date.now() - newestOf(read) < NAP_MIN * MIN_MS ? null : false);

  take(read, 'copy');
  return true;
}

/** No copy at Tesla: whether the car is up, and then the car — not so often that it stays up for it. */
async function readCopyless(vin) {
  const answer = await teslaAsk('GET', vehiclePath(vin));

  if (vin !== vinNow()) return;
  setAwake(answer?.state === 'online');
  if (held.awake && Date.now() - held.liveAt >= COPYLESS_MIN * MIN_MS) await readLive(vin);
}

/** What Tesla's copy just said of a car that is up: it charges, or it goes or has been somewhere, and only it says the rest.
 *  A real car's copy has no odometer (2026-12-08): somebody in it and range gone are what a drive shows there. */
function worthAsking(was) {
  const car = held.now;
  const fresh = part => !!car[part] && Date.now() - car[part].at < FRESH_MIN * MIN_MS;

  if (held.awake === false) return false;
  if (isCharging(car) && fresh('charge')) return true;
  if (!fresh('body')) return false;
  if (car.body.inside) return true;
  if (fresh('charge') && held.liveKm != null && held.liveKm - car.charge.rangeKm >= GONE_KM) return true;
  // open when the car last said, and only it can say they were shut since
  if (car.body.windows && car.body.windowsAt && Date.now() - held.liveAt >= COPYLESS_MIN * MIN_MS) return true;
  const rolled = was?.body?.odoKm != null && car.body.odoKm != null && car.body.odoKm > was.body.odoKm + 0.1;

  return rolled || (allowed('place') && (!car.drive?.place || movedSince(car)));
}

/** One reading: `auto` by the clock, `open` the card opened, `ask` ↻ pressed, `after` a command. One at a time. */
export function carRead(how) {
  if (!ready()) return Promise.resolve();
  if (held.reading) return held.reading;
  const vin = vinNow();
  const was = held.now;

  held.triedAt = Date.now();
  held.soonAt = 0;

  held.reading = (async () => {
    try {
      const up = isDriving(was) || isCharging(was);
      const live = how === 'ask' || how === 'after' || up || (how === 'open' && held.awake !== false);

      if (!live || !(await readLive(vin))) {
        if (!held.noCopy || how !== 'auto') await readCopy(vin);

        if (held.noCopy && !live) await readCopyless(vin);
        else if (!live && held.now && worthAsking(was)) await readLive(vin);
      }

      held.error = null;
      held.fails = 0;
      held.pauseUntil = 0;
    } catch (error) {
      readFailed(error);
    } finally {
      held.reading = null;
      sayCar();
    }
  })();

  sayCar();
  return held.reading;
}

// what time alone does not mend: asked again in an hour, or once the setup or the sign-in moves
const STUCK = new Set(['scope', 'region', 'register', 'billing']);

function readFailed(error) {
  if (!error.why) console.error('[peixairada] the car:', error);
  held.error = { why: error.why || 'board', words: error.why ? error.message : 'the board failed here' };
  held.fails++;

  const wait = error.wait
    ? error.wait * 1000
    : STUCK.has(error.why)
      ? 60 * MIN_MS
      : Math.min(MIN_MS * 2 ** (held.fails - 1), 30 * MIN_MS);

  held.pauseUntil = Date.now() + wait;
}

/** How long between two readings as things stand, in ms. */
function everyMs() {
  const poll = pollOf();

  if (isDriving(held.now) && held.awake !== false) return poll.driving * MIN_MS;
  if (isCharging(held.now) && held.awake !== false) return poll.charging * MIN_MS;
  return (sseClients.size ? poll.open : poll.shut) * MIN_MS;
}

/** When the next one is due, the month's money aside. */
function dueAt() {
  let due = held.triedAt + everyMs();
  const { openSince, openSaid } = held.marks;
  const rules = rulesOf();

  // left open away from home: looked at again as your minutes are up, not at the next look after them
  if (rules.open && openSince && !openSaid && whereIs(held.now, carKept.home).at === 'away') {
    due = Math.min(due, Math.max(openSince + rules.openFor * MIN_MS, held.triedAt + MIN_MS));
  }

  return held.soonAt ? Math.min(due, held.soonAt) : due;
}

export function carTick(now = Date.now()) {
  if (!ready() || held.reading || held.doing || now < held.pauseUntil || now < dueAt()) return;
  if (!held.soonAt && paceWait(meterNow(now), budgetOf(), now) > 0) return; // after a command, the reading is the command's
  carRead(held.soonAt ? 'after' : 'auto');
}

/** The card opened: what is older than a minute asked again — a sleeping car's copy as by the clock. */
export async function carOpened() {
  if (!ready() || Date.now() < held.pauseUntil) return;
  const old = Date.now() - held.triedAt;

  if (
    old < (held.awake === false ? pollOf().open : OPEN_MIN) * MIN_MS ||
    paceWait(meterNow(), budgetOf(), Date.now())
  ) {
    return;
  }

  await carRead('open');
}

/** The car asked for by a press, or a throw that says what is missing. */
export function carPicked() {
  if (!isOn()) throw failure(409, 'off', 'the car is off on the board — Settings › Tesla');
  if (!signedIn()) throw failure(409, 'signin', 'not signed in to Tesla — Settings › Tesla');
  if (!vinNow()) throw failure(409, 'nocar', 'no car picked — Settings › Tesla');
  return vinNow();
}

export async function carAsk() {
  carPicked();
  held.pauseUntil = 0;
  await carRead('ask');
}

// ---- the account's cars ---------------------------------------------------------------------------------------------------
/** The cars the account has; the only one is the one, unless another was picked. */
export async function loadCars() {
  const answer = await teslaAsk('GET', '/api/1/vehicles');

  held.cars = (Array.isArray(answer) ? answer : [])
    .filter(car => VIN_RE.test(car?.vin || ''))
    .slice(0, 50)
    .map(car => ({ vin: car.vin, name: carText(car.display_name, 40) || null }));

  if (!held.cars.some(car => car.vin === vinNow())) pickCar(held.cars.length === 1 ? held.cars[0].vin : null);
}

const idOf = vin => vin.slice(-6); // enough to tell two cars apart on the page, and no more

function pickCar(vin) {
  if (vin === vinNow()) return;
  const had = !!vinNow();

  setCarKept({ ...carKept, vin });
  saveState();
  forget();
  if (had) forgetReads(); // another car's days are not this one's
  if (vin) held.now = null;
}

export async function chooseCar(id) {
  if (!held.cars) await loadCars();
  const car = held.cars.find(one => idOf(one.vin) === id);

  if (!car) throw failure(404, 'nocar', 'that car is not in your account');
  pickCar(car.vin);
  sayCar();
  lookAtFleet().then(sayCar, () => {});
  carRead('auto');
}

/** Whether this car wants its commands signed, and whether it knows the app's key. */
export async function lookAtFleet() {
  const vin = vinNow();

  if (!vin) return;
  const answer = await teslaAsk('POST', '/api/1/vehicles/fleet_status', { body: { vins: [vin] } });

  if (vin !== vinNow()) return;
  const has = name => Array.isArray(answer?.[name]) && answer[name].includes(vin);
  const info = isObject(answer?.vehicle_info) ? answer.vehicle_info[vin] : null;

  held.fleet = {
    signed: info?.vehicle_command_protocol_required !== false, // most cars; one that does not says so, or refuses
    paired: has('key_paired_vins') ? true : has('unpaired_vins') ? false : null,
    at: Date.now(),
  };

  keepCar();
}

/** Signed in: the cars, and the first look. */
async function signInCame() {
  held.error = null;
  held.pauseUntil = 0;
  held.fails = 0;

  try {
    await loadCars();

    if (vinNow()) {
      await carRead('ask'); // the car itself where it is up: where it is, its units
      await lookAtFleet();
    }
  } catch (error) {
    readFailed(error);
  }

  sayCar();
}

// ---- your home ------------------------------------------------------------------------------------------------------------
export function homeHere() {
  const place = held.now?.drive?.place;

  if (!allowed('place')) throw failure(409, 'scope', 'your sign-in does not say where the car is');

  if (!place || movedSince(held.now)) {
    throw failure(409, 'place', 'the car has not said where it is yet — ↻ while it is awake');
  }

  if (isDriving(held.now)) throw failure(409, 'place', 'the car is on the road');
  setCarKept({ ...carKept, home: { lat: place.lat, lon: place.lon } });
  saveState();
  sayCar();
}

export function homeGone() {
  setCarKept({ ...carKept, home: null });
  saveState();
  sayCar();
}

// ---- what the page gets ---------------------------------------------------------------------------------------------------
/** What each group of controls wants, and why it is not there: `hidden` and `off` your switch, `scope` Tesla's tick, `pair`
 *  the key. Unlocking is the doors' own: not without them. */
export function controlsNow() {
  const on = controlsOf();

  const scope = {
    climate: allowed('cmds'),
    charging: allowed('charging') || allowed('cmds'),
    windows: allowed('cmds'),
    doors: allowed('cmds'),
    unlock: allowed('cmds'),
  };

  const unpaired = held.fleet?.signed !== false && (held.fleet?.paired === false || !publicKey());

  return Object.fromEntries(
    Object.keys(CONTROLS).map(group => [
      group,
      on[group] === 'hide'
        ? 'hidden'
        : on[group] === 'show' || !on[group] || (group === 'unlock' && on.doors !== 'use')
          ? 'off'
          : !signedIn()
            ? 'signin'
            : !scope[group]
              ? 'scope'
              : unpaired
                ? 'pair'
                : 'on',
    ]),
  );
}

function stateNow() {
  if (!setup.car) return 'unset';
  if (setup.car.off) return 'off';
  if (!signedIn()) return 'signin';
  if (!vinNow()) return 'nocar';
  return held.now ? 'ok' : 'unknown';
}

/** The car as a page draws it: no VIN, no place, no token. */
function carOut() {
  const car = held.now;

  if (!car) return null;
  const { drive, placeOdoKm: _odo, ...rest } = car;
  const { place: _place, placeAt: _at, ...road } = drive || {};
  const open = leftOpen(car);
  const rules = rulesOf();

  return {
    ...rest,
    units: unitsOf(car),
    ownUnits: car.units || null,
    drive: drive ? road : null,
    driving: isDriving(car),
    charging: isCharging(car),
    where: whereIs(car, carKept.home),
    left: open, // unlocked or open, with nobody in it
    isLow: !!car.charge && !isCharging(car) && car.charge.pct < rules.lowAt, // marked whether or not it calls you
  };
}

let turn = Date.now(); // which word on the car is the later one, over a restart too

export function carSummary() {
  const now = Date.now();
  const meter = meterNow(now);
  const budget = budgetOf();
  const state = stateNow();
  const shown = state === 'ok' || state === 'unknown';
  const wait = shown ? paceWait(meter, budget, now) : 0;
  const key = publicKey(); // with nothing set up too (2026-12-08): the key can be the first thing made
  const spent = spentOf(meter);
  const ahead = monthAhead(meter, now);
  const picked = held.cars?.find(car => car.vin === vinNow());

  return {
    turn: ++turn, // an answer can come after an event that was said after it (2026-12-08)
    state,
    name: held.now?.name || picked?.name || null,
    model: vinNow() ? carModel(vinNow()) : null,
    car: shown ? carOut() : null,
    src: held.src,
    readAt: held.readAt,
    awake: held.awake,
    asleepAt: asleepAt(),
    parkedAt: held.parkedAt,
    reading: !!held.reading,
    doing: held.doing,
    last: shown ? lastAct() : null, // the command before, and what came of it
    error: shown ? held.error : null,
    can: controlsNow(),
    month: {
      reads: meter.read || 0,
      perRead: PRICES.read,
      commands: meter.command || 0,
      wakes: meter.wake || 0,
      spent: Math.round(spent * 1000) / 1000,
      budget,
      ahead: ahead == null ? null : Math.round(ahead * 100) / 100,
      held: wait === Infinity ? 'spent' : wait > 0 ? 'paced' : null,
    },
    app: {
      secret: hasSecret(),
      key: key && { print: key.print, pem: key.pem },
      published: held.published,
      registered: registeredNow(key),
      login: loginState(),
      signedIn: !!signedIn(),
      consent: signedIn() ? consentUrl() : null,
      scopes: Object.fromEntries(['data', 'place', 'cmds', 'charging'].map(what => [what, allowed(what)])),
      cars: (held.cars || []).map(car => ({ id: idOf(car.vin), name: car.name, model: carModel(car.vin) })),
      picked: vinNow() ? idOf(vinNow()) : null,
      fleet: held.fleet && { signed: held.fleet.signed, paired: held.fleet.paired },
      home: !!carKept.home,
      place: !!held.now?.drive?.place && !movedSince(held.now),
    },
    defaults: { poll: POLL, alerts: ALERTS, controls: CONTROLS, units: UNITS, budget: BUDGET },
  };
}

export function sayCar() {
  const summary = carSummary();
  const said = JSON.stringify({ ...summary, turn: 0 });

  if (said === held.said) return;
  held.said = said;
  broadcast('car', summary);
}

// ---- Settings › Tesla -------------------------------------------------------------------------------------------------------
const registeredNow = key => {
  const { registered } = carKept;

  return registered && registered.region === setup.car?.region && registered.domain === setup.car?.domain && key
    ? registered.print === key.print
      ? { at: registered.at }
      : null
    : null;
};

/** The key's address looked at: is it there, is it this computer's. */
export async function lookAtPublished() {
  held.published = null;
  held.published = await lookAtKey();
  sayCar();
}

export async function registerApp() {
  const done = await register();

  setCarKept({ ...carKept, registered: { ...done, at: Date.now() } });
  saveState();
  held.published = { is: 'match', words: 'Published, and it is this computer’s' };
  held.error = null;
  held.pauseUntil = 0;
  sayCar();
}

/** Signed out: the sign-in, the car, its days and your home, gone from this computer. The app's own setup stays. */
export function carLogout() {
  teslaLogout();
  held.cars = null;
  setCarKept({ ...carKept, vin: null, home: null });
  saveState();
  forget();
  forgetReads();
  dropValue('car');
  sayCar();
}

/** The setup's car changed (`was` its JSON before): another app, region or address is another sign-in. */
export function carSetupChanged(was = 'null') {
  let before = null;

  try {
    before = JSON.parse(was);
  } catch {}

  const now = setup.car;

  if (before && !now) {
    carLogout(); // taken off the board: everything of it goes but the key pair, which the car may know
    forgetSecret();
    return;
  }

  if (before?.domain !== now?.domain) held.published = null;

  if (before?.clientId !== now?.clientId || before?.region !== now?.region) {
    teslaReset();
    held.cars = null;
    held.error = null;
    held.pauseUntil = 0;
  }

  sayCar();
}
