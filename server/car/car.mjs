// The car on the board (2026-12-07): how full it is, what it does, how warm it is and whether it is shut — read from
// Tesla (server/car/tesla.mjs) under your own app, never by waking it. Two ways of reading: Tesla's copy, the last the
// car reported, which costs the car nothing and may be hours old; and the car itself, which only answers awake, and
// which asked over and over would be kept from sleeping. So parked, the board reads the copy — every 10 minutes with a
// page open, every 30 without —; charging or driving, when it is up anyway and things change, the car, every 5 and
// every 2: each yours to set. What the copy says of a charge begun or a road gone has the car asked at once (the copy
// never says where it is). A press of ↻ asks the car, asleep or not, and an asleep one is left so.
// The month's calls are counted against what Tesla takes off the bill ($10) and held to the month's line (`paceWait`);
// at its end the board reads only when you ask, and so it does while it cannot write that count down.
// What is picked has a name of its own (`held.pick`), another at every sign-in and every pick: a press says which it was
// of, and an answer of one before is nobody's. Signed in anew, nothing is read or asked of the car till Tesla has said
// that this account has it (`carKept.proof`); another account's starts with nothing of the last one's.
// Kept: the car you picked and your home in the state file, the last reading, what was said and the month's count in the
// database — none of it in the setup file. The page gets neither the VIN nor where the car is: *home*, *away*, how far, and
// the name of where you told it to take you.
import { createHmac, randomBytes } from 'node:crypto';
import { dbOpen, keepValue, keptValue } from '../db.mjs';
import { nativeNotify } from '../notify.mjs';
import { setup } from '../setup.mjs';
import { broadcast, sseClients } from '../sse.mjs';
import { carKept, notificationsOn, saveState, setCarKept } from '../state.mjs';
import { forgetReads, lastAct, noteRead, ownReads, pruneCar } from './history.mjs';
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
  placeless,
  PRICES,
  readCar,
  spentOf,
  stood,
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
  teslaStop,
} from './tesla.mjs';

export const MIN_MS = Number(process.env.CAR_MIN_MS || 60_000); // a minute, for the intervals set in them (the tests' is short)

export const CAR_TICK_MS = Math.min(5000, MIN_MS);

const FRESH_MIN = 15; // a part of the copy this new is of a car still up
const NAP_MIN = 20; // and one with nothing newer than this is taken for asleep, when Tesla does not say
const OPEN_MIN = 1; // the card opened asks again what is older than this
const GONE_KM = 3; // range lost since the car itself was asked: it may have been driven
const WISH_MIN = 10; // what a command should have come to is shown so long without the car's own word
const DAY_MS = 86_400_000;
const COPYLESS_MIN = 30; // what only the car can say, awake and parked: never asked more often, or it would not sleep

// ---- the setup ------------------------------------------------------------------------------------------------------------
export const POLL = { open: 10, shut: 30, charging: 5, driving: 2 }; // minutes
export const ALERTS = { done: true, stopped: true, low: true, open: true, lowAt: 20, openFor: 10 };
// each button of the card's (2026-12-08): `hide`, `show` how things stand, `use` it too; doors: to lock them, `unlock` theirs as well
export const CONTROLS = { climate: 'use', charging: 'use', windows: 'show', doors: 'use', unlock: false };
const STOPS = ['hide', 'show', 'use'];

export const BUDGET = 10; // dollars a month: what Tesla takes off the bill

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

/** The setup's `car`: `{region, clientId, domain, off, poll, budget, alerts, controls}`, each default left unwritten.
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

  if (input.budget !== undefined) {
    const budget = number(input.budget, 1, 1000, 'dollars a month');

    if (budget !== undefined && budget !== BUDGET) car.budget = budget;
  }

  return strict && errors.length ? { error: errors[0] } : { car };
}

export const pollOf = () => ({ ...POLL, ...setup.car?.poll });
const rulesOf = () => ({ ...ALERTS, ...setup.car?.alerts });
const controlsOf = () => ({ ...CONTROLS, ...setup.car?.controls });

const budgetOf = () => setup.car?.budget ?? BUDGET;

// ---- what is held ---------------------------------------------------------------------------------------------------------
const newPick = () => randomBytes(8).toString('hex');

export const held = {
  pick: newPick(), // what is picked, as the page says it back with a press
  wishes: [], // what the commands done should come to, till the car says so: {part, says, change, at, until}
  now: null, // the car as last known (`mergeCar`)
  src: null, // who said it last: car · copy
  readAt: 0, // the last answer
  triedAt: 0, // the last ask
  liveAt: 0, // the last answer of the car's own
  liveKm: null, // the range it gave then
  awake: null, // true · false · null, not known
  upAt: 0, // when it was last known to be up
  downAt: 0, // and when it was last found asleep
  parkedAt: 0, // when it was last seen to stop
  reading: null, // the one reading in flight
  readingHow: '', // and what it is for
  proving: false, // the account asked whether the car picked is its own
  uncounted: false, // the month's count could not be written down
  prunedAt: 0,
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
  switched: 0, // moves with each change of what may be pressed: one under way is of the switches it was pressed under
  doing: null, // a control under way: {what, step}
  said: '',
};

const FRESH = {
  wishes: [],
  reading: null, // another's: it ends by itself, and says nothing
  readingHow: '',
  now: null,
  src: null,
  readAt: 0,
  triedAt: 0,
  liveAt: 0,
  liveKm: null,
  awake: null,
  upAt: 0,
  downAt: 0,
  parkedAt: 0,
  soonAt: 0,
  noCopy: false,
  error: null,
  fails: 0,
  pauseUntil: 0,
  fleet: null,
  stoppedHere: 0,
};

const forget = () => Object.assign(held, FRESH, { wishes: [], marks: {}, pick: newPick() });

const isOn = () => !!setup.car && !setup.car.off;

/** The car picked, if it is this account's. */
export const vinNow = () => (VIN_RE.test(carKept.vin || '') ? carKept.vin : null);

/** Whether this sign-in's account is the one it was picked by, and known to have it. */
function proven() {
  const login = signedIn();

  return !!login && !!vinNow() && !carKept.proof && login.at === carKept.login && (login.who ?? null) === carKept.who;
}

/** Whether what is kept of it (its days, the log, your home) is the one's who is signed in, for all Tesla has said. */
export const keptIsYours = () => proven();

/** What a press has to say back: the car picked, and the switches as they were drawn. */
export const pickSaid = () => `${held.pick}.${held.switched}`;

const ready = () => isOn() && keptIsYours();

const keepCar = () => {
  const { now, src, readAt, liveAt, liveKm, awake, upAt, downAt, parkedAt, marks, fleet } = held;

  keepValue(
    'car',
    JSON.stringify({ vin: vinNow(), now, src, readAt, liveAt, liveKm, awake, upAt, downAt, parkedAt, marks, fleet }),
  );
};

function meterNow(now = Date.now()) {
  const month = monthOf(now);

  if (held.meter.month !== month) held.meter = { month, read: 0, command: 0, wake: 0, from: 0 };
  return held.meter;
}

/** The count written down; false when it could not be, and then nothing is asked by itself. */
function keepMeter() {
  try {
    keepValue('car-meter', JSON.stringify(held.meter));
    held.uncounted = !dbOpen();
  } catch (error) {
    if (!held.uncounted) console.error('[peixairada] the car: the month’s count was not kept —', error.message);
    held.uncounted = true;
  }

  return !held.uncounted;
}

/** The days deleted, now or as soon as they can be. */
function dropDays() {
  const owed = !forgetReads();

  if (owed !== !!carKept.owed) {
    setCarKept({ ...carKept, owed });
    saveState();
  }
}

/** The last server's car and the month's count, at the boot, after the state file and the database. */
export function carBoot() {
  teslaHears({
    onSpend(kind, auto = false) {
      const meter = meterNow();

      meter[kind] = (meter[kind] || 0) + 1;
      meter.from ||= Date.now();

      const back = () => {
        meter[kind] = Math.max(0, meter[kind] - 1);
        keepMeter();
      };

      if (!keepMeter() && auto) {
        back();
        throw failure(409, 'held', 'the month’s count cannot be written down');
      }

      return back;
    },
    mayRead: () => !held.uncounted && spentOf(meterNow()) + PRICES.read <= budgetOf() + 1e-9,
    onChange(what, who) {
      if (what === 'in') signInCame(who);
      if (what === 'who' && who && !carKept.who) nowOf(who);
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

  held.uncounted = !dbOpen();
  if (carKept.owed) dropDays();
  const meter = read('car-meter');

  if (isObject(meter) && typeof meter.month === 'string') held.meter = meter;
  const login = signedIn();

  // another's sign-in, written down as the board stopped: before anything of the last one's is read
  if (login && carKept.who && login.who !== carKept.who) return signInCame(login.who);

  // all of it kept by a board from before it said whose: Tesla has to say that this account has the car
  if (login?.who && !carKept.who) nowOf(login.who);
  // nor is a sign-in made as the board stopped one that Tesla has said has the car
  if (login && vinNow() && login.at !== carKept.login) setProof('wait');

  ownReads(vinNow());
  pruneCar();
  held.prunedAt = Date.now();
  const car = read('car');

  if (!isObject(car) || car.vin !== vinNow()) return;
  const { now, src, readAt, liveAt, liveKm = null, awake, upAt, downAt, parkedAt, marks, fleet } = car;

  Object.assign(held, {
    now: isObject(now) ? now : null, // found asleep before it was ever read: that alone
    src,
    readAt: readAt || 0,
    liveAt: liveAt || 0,
    liveKm,
    awake,
    upAt: upAt || 0,
    downAt: downAt || (awake === false && readAt) || 0,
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
  const slept = is === false && held.awake !== false;

  held.awake = is;
  if (is) held.upAt = Date.now();
  if (is === false) held.downAt = Date.now();
  if (slept) keepCar(); // over a restart too, whether or not there is a reading after it
}

/** Since when it sleeps, near enough (2026-12-08): it was up at its last word, or when it was last seen to be, and has not
 *  been since. 0 while it does not. */
const asleepAt = () =>
  held.awake === false ? Math.min(held.downAt || Infinity, Math.max(held.upAt, newestOf(held.now))) : 0;

/** A wish the car has spoken on since: done or not, it is as it says. */
const answered = (wish, read) => read[wish.part]?.at >= wish.at && read[wish.part][wish.says] != null;

/** The car as it should be by now, after what was asked of it; what the car has not said yet is in its part's `guess`. */
function asWished(car) {
  const now = Date.now();
  const out = { ...car };

  for (const { part, says, change, until } of held.wishes) {
    if (!out[part] || now >= until) continue;
    out[part] = { ...out[part], ...change(out[part]), guess: [...(out[part].guess || []), says] };
  }

  return out;
}

/** What a command done should come to: {part, says: the word of it the car has to say, change: the part → what changes}. */
export function wish(one) {
  const now = Date.now();

  held.wishes = held.wishes.filter(other => other.part !== one.part || other.says !== one.says);
  held.wishes.push({ ...one, at: now, until: now + WISH_MIN * MIN_MS });
}

/** A reading taken in: what calls you, the day's curve, the pages told. */
function take(said, src) {
  const now = Date.now();
  const shown = allowed('place'); // a sign-in that does not say it any more: what it said before goes too
  const read = shown ? said : placeless(said);
  const was = shown ? held.now : placeless(held.now);
  const merged = mergeCar(was, read);
  const car = held.awake === false && isDriving(merged) ? stood(merged) : merged;

  held.wishes = held.wishes.filter(one => now < one.until && !answered(one, read));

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
    car,
    rules: rulesOf(),
    marks: held.marks,
    home: carKept.home,
    now,
    stoppedHere: held.stoppedHere,
    minute: MIN_MS,
  })) {
    carAlert(alert);
  }

  // what is not written down is not lost sight of either: the car is as it was read
  try {
    noteRead(read, car, now);
    keepCar();
  } catch (error) {
    console.error('[peixairada] the car: a reading was not kept —', error.message);
  }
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

/** The car itself. Asleep, it says nothing and is left so: false. `mine`: whether it is still the one picked; `auto`: read
 *  by the board itself, for the month's money. */
async function readLive({ vin, mine, auto }) {
  const parts = [...PARTS_ASKED, ...(allowed('place') ? ['location_data'] : [])];

  try {
    const answer = await teslaAsk(
      'GET',
      vehiclePath(vin, `/vehicle_data?endpoints=${encodeURIComponent(parts.join(';'))}`),
      { auto, check: () => checkMine(mine) },
    );

    if (!mine()) return true; // another car picked meanwhile
    setAwake(true);
    take(readCar(answer), 'car');
    return true;
  } catch (error) {
    if (error.why !== 'asleep') throw error;
    if (mine()) setAwake(false);
    return false;
  }
}

function checkMine(mine) {
  if (!mine()) throw failure(409, 'late', 'another car was picked meanwhile');
}

/** Tesla's copy. False when it keeps none. */
async function readCopy({ vin, mine, auto }) {
  let answer;

  try {
    answer = await teslaAsk('GET', vehiclePath(vin, '/vehicle_data_cached'), { auto, check: () => checkMine(mine) });
  } catch (error) {
    if (error.why !== 'none') throw error;
    if (mine()) held.noCopy = true;
    return false;
  }

  if (!mine()) return true;
  held.noCopy = false;
  const read = readCar(answer);

  // found asleep once, or by this very copy: where it does not say when it charged or drove, that may be before it slept,
  // and what is known stays
  const slept = !!held.downAt || (!!read.state && read.state !== 'online');

  if (slept && read.undated.charge) read.charge = null;
  if (slept && read.undated.drive) read.drive = null;

  if (read.state) setAwake(read.state === 'online');
  // found asleep, and nothing in the copy says that it is of after that: asleep still, whatever it was at
  else if (held.awake !== false || read.toldAt > held.downAt) {
    setAwake(Date.now() - newestOf(read) < NAP_MIN * MIN_MS ? null : false);
  }

  take(read, 'copy');
  return true;
}

/** No copy at Tesla: whether the car is up, and then the car — not so often that it stays up for it. */
async function readCopyless(of) {
  const answer = await teslaAsk('GET', vehiclePath(of.vin), { auto: of.auto, check: () => checkMine(of.mine) });

  if (!of.mine()) return;
  setAwake(answer?.state === 'online');
  if (held.awake && Date.now() - held.liveAt >= COPYLESS_MIN * MIN_MS) await readLive(of);
}

/** What Tesla's copy just said of a car that is up: it charges, or it goes or has been somewhere, and only it says the rest.
 *  A real car's copy has no odometer (2026-12-08): somebody in it and range gone are what a drive shows there. */
function worthAsking(was) {
  const car = held.now;
  const fresh = part => !!car[part] && Date.now() - car[part].at < FRESH_MIN * MIN_MS;

  if (held.awake === false) return false;
  if (chargesNow(car) && fresh('charge')) return true;
  if (!fresh('body')) return false;
  if (car.body.inside) return true;
  const gone = held.liveKm == null || car.charge?.rangeKm == null ? 0 : held.liveKm - car.charge.rangeKm;

  if (fresh('charge') && car.charge.at > held.downAt && gone >= GONE_KM) return true;
  // open when the car last said, and only it can say they were shut since
  if (car.body.windows && car.body.windowsAt && Date.now() - held.liveAt >= COPYLESS_MIN * MIN_MS) return true;
  const rolled = was?.body?.odoKm != null && car.body.odoKm != null && car.body.odoKm > was.body.odoKm + 0.1;

  return rolled || (allowed('place') && (!car.drive?.place || movedSince(car)));
}

/** One reading: `auto` by the clock, `open` the card opened, `ask` ↻ pressed, `after` a command. One at a time; one that has
 *  to be the car's own word comes after a look at the copy that is under way, not instead of it. */
export function carRead(how) {
  if (!ready()) return Promise.resolve();
  const { pick } = held;

  if (held.reading) {
    return forPress(how) && !forPress(held.readingHow)
      ? held.reading.then(() => pick === held.pick && carRead(how))
      : held.reading;
  }

  const was = held.now;
  const of = { vin: vinNow(), mine: () => pick === held.pick, auto: !forPress(how) };

  held.triedAt = Date.now();
  held.readingHow = how;
  if (forPress(how)) held.soonAt = 0;

  const reading = (async () => {
    await null; // `held.reading` is this one by then

    try {
      const up = held.awake !== false && (goesNow(was) || chargesNow(was));
      const live = forPress(how) || up || (how === 'open' && held.awake !== false);

      if (!live || !(await readLive(of))) {
        if (!held.noCopy || how !== 'auto') await readCopy(of);

        if (of.mine()) {
          if (held.noCopy && !live) await readCopyless(of);
          else if (!live && held.now && worthAsking(was)) await readLive(of);
        }
      }

      if (of.mine()) Object.assign(held, { error: null, fails: 0, pauseUntil: 0 });
    } catch (error) {
      if (of.mine()) readFailed(error, how);
    } finally {
      if (held.reading === reading) held.reading = null;
      sayCar();
    }
  })();

  held.reading = reading;
  sayCar();
  return reading;
}

// what time alone does not mend: asked again in an hour, or once the setup or the sign-in moves
const STUCK = new Set(['scope', 'region', 'register', 'billing']);

function readFailed(error, how = '') {
  if (['off', 'late', 'held'].includes(error.why)) return; // nothing went wrong: it was not to be asked any more
  if (!error.why) console.error('[peixairada] the car:', error);
  held.error = { why: error.why || 'board', words: error.why ? error.message : 'the board failed here' };
  held.fails++;

  const wait = error.wait
    ? error.wait * 1000
    : STUCK.has(error.why)
      ? 60 * MIN_MS
      : Math.min(MIN_MS * 2 ** (held.fails - 1), 30 * MIN_MS);

  held.pauseUntil = Date.now() + wait;
  if (how === 'after' && held.fails < 4) held.soonAt = held.pauseUntil; // what the command came to is still to be read
}

// at it by its own word, said since it was last found asleep: what it did before that is over
const goesNow = car => isDriving(car) && car.drive.at > held.downAt;
const chargesNow = car => isCharging(car) && car.charge.at > held.downAt;

/** How long between two readings as things stand, in ms. */
function everyMs() {
  const poll = pollOf();

  if (held.awake !== false && goesNow(held.now)) return poll.driving * MIN_MS;
  if (held.awake !== false && chargesNow(held.now)) return poll.charging * MIN_MS;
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

/** What a press wants, or a command's end: the car itself, whatever the month has left. */
const forPress = how => how === 'ask' || how === 'after';

export function carTick(now = Date.now()) {
  if (now - held.prunedAt > DAY_MS) {
    held.prunedAt = now;
    pruneCar(now);
  }

  const proves = isOn() && signedIn() && vinNow() && carKept.proof === 'wait' && now >= held.pauseUntil;

  if (proves && !(held.uncounted && !keepMeter()) && spentOf(meterNow(now)) < budgetOf()) prove(true);
  if (!ready() || held.reading || held.doing || now < held.pauseUntil || now < dueAt()) return;
  const after = !!held.soonAt && now >= held.soonAt; // the reading is the command's

  if (!after && ((held.uncounted && !keepMeter()) || paceWait(meterNow(now), budgetOf(), now) > 0)) return;
  carRead(after ? 'after' : 'auto');
}

/** The card opened: what is older than a minute asked again — a sleeping car's copy as by the clock. */
export async function carOpened() {
  if (!ready() || Date.now() < held.pauseUntil) return;
  const old = Date.now() - held.triedAt;

  if (
    old < (held.awake === false ? pollOf().open : OPEN_MIN) * MIN_MS ||
    held.uncounted ||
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
  if (!vinNow() || carKept.proof === 'gone') throw failure(409, 'nocar', 'no car picked — Settings › Tesla');
  if (!proven()) throw failure(409, 'wait', 'Tesla has not said yet that this account has the car — a moment');
  return vinNow();
}

export async function carAsk() {
  carPicked();
  held.pauseUntil = 0;
  await carRead('ask');
}

// ---- the account's cars ---------------------------------------------------------------------------------------------------
/** The cars the account has; the only one is the one, unless one was picked: that one gone from the list, nothing is read
 *  or deleted till you pick another, or it is back. */
export async function loadCars({ auto = false } = {}) {
  const login = signedIn()?.at;
  const answer = await teslaAsk('GET', '/api/1/vehicles', { auto });

  if (signedIn()?.at !== login) return; // another account's by now

  if (!Array.isArray(answer) || answer.some(car => !VIN_RE.test(car?.vin || ''))) {
    throw failure(502, 'tesla', 'Tesla’s list of your cars does not read');
  }

  held.cars = answer.slice(0, 50).map(car => ({ vin: car.vin, name: carText(car.display_name, 40) || null }));
  if (vinNow()) setProof(held.cars.some(car => car.vin === vinNow()) ? null : 'gone');
  else if (held.cars.length === 1) pickCar(held.cars[0].vin);
}

/** `null`: Tesla has said that this very sign-in has the car. */
function setProof(proof) {
  const login = proof ? null : (signedIn()?.at ?? null);

  if ((carKept.proof ?? null) === proof && carKept.login === login) return;
  setCarKept({ ...carKept, proof, login });
  saveState();
  held.pick = newPick();
}

const ID_KEY = randomBytes(16);

/** A car's name on the page: it tells two of them apart, and says nothing of the VIN. */
const idOf = vin => createHmac('sha256', ID_KEY).update(vin).digest('hex').slice(0, 16);

function pickCar(vin) {
  if (vin === vinNow()) return;
  const had = !!vinNow();

  // another car's days are not this one's: owed from the very moment it is another
  setCarKept({ ...carKept, vin, proof: null, login: signedIn()?.at ?? null, owed: had || carKept.owed });
  saveState();
  forget();
  if (carKept.owed) dropDays();
  ownReads(vin);
}

export async function chooseCar(id) {
  if (!isOn()) throw failure(409, 'off', 'the car is off on the board — Settings › Tesla');
  if (!held.cars) await loadCars();
  const car = (held.cars || []).find(one => idOf(one.vin) === id);

  if (!car) throw failure(404, 'nocar', 'that car is not in your account');
  pickCar(car.vin);
  sayCar();
  lookAtFleet().then(sayCar, () => {});
  carRead('auto');
}

/** Whether this car wants its commands signed, and whether it knows the app's key. */
export async function lookAtFleet({ auto = false } = {}) {
  const vin = vinNow();
  const { pick } = held;

  if (!proven()) return;
  const check = () => checkMine(() => pick === held.pick);
  const answer = await teslaAsk('POST', '/api/1/vehicles/fleet_status', { body: { vins: [vin] }, auto, check });

  if (pick !== held.pick) return;
  const has = name => Array.isArray(answer?.[name]) && answer[name].includes(vin);
  const info = isObject(answer?.vehicle_info) ? answer.vehicle_info[vin] : null;

  held.fleet = {
    signed: info?.vehicle_command_protocol_required !== false, // most cars; one that does not says so, or refuses
    paired: has('key_paired_vins') ? true : has('unpaired_vins') ? false : null,
    at: Date.now(),
  };

  keepCar();
}

/** Whose the car, its home and its days are: an account's print, which stays when its sign-in runs out. */
function nowOf(who) {
  setCarKept({ ...carKept, who });
  saveState();
}

/** Signed in, as `who`. The very account that was there has the car picked still, once Tesla has said that it is there;
 *  another's, or one nobody can tell from another's, starts with nothing of the last one's. */
function signInCame(who) {
  if (!who || who !== carKept.who) {
    setCarKept({ ...carKept, vin: null, home: null, proof: null, login: null, who: who || null, owed: true });
    saveState();
    forget();
    dropDays();
  } else {
    Object.assign(held, { pick: newPick(), reading: null, error: null, pauseUntil: 0, fails: 0 });
    if (vinNow()) setProof('wait');
  }

  held.cars = null;
  prove();
}

/** The account's cars, and the first look: at a sign-in, or (`auto`) by itself where that came to nothing, and then for the
 *  month's money. */
async function prove(auto = false) {
  if (held.proving) return;
  const login = signedIn()?.at;

  held.proving = true;

  try {
    await loadCars({ auto });

    if (ready()) {
      await carRead(auto ? 'open' : 'ask'); // the car itself where it is up: where it is, its units
      await lookAtFleet({ auto });
    }
  } catch (error) {
    if (signedIn()?.at === login) readFailed(error);
  } finally {
    held.proving = false;
  }

  if (signedIn() && signedIn().at !== login) prove(); // signed in anew as this one was asked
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
/** What each group of controls wants, and why it is not there: `hidden` and `off` your switch (the car's own too, so no
 *  command goes from a page left open), `scope` Tesla's tick, `pair` the key. Unlocking is the doors' own: not without
 *  them. */
export function controlsNow() {
  const on = controlsOf();

  if (!isOn()) return Object.fromEntries(Object.keys(CONTROLS).map(group => [group, 'off']));

  const scope = {
    climate: allowed('cmds'),
    charging: allowed('charging') || allowed('cmds'),
    windows: allowed('cmds'),
    doors: allowed('cmds'),
    unlock: allowed('cmds'),
  };

  if (!proven()) return Object.fromEntries(Object.keys(CONTROLS).map(group => [group, 'wait']));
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
  if (!vinNow() || carKept.proof === 'gone') return 'nocar';
  if (!proven()) return 'unknown';
  return held.now ? 'ok' : 'unknown';
}

/** The car as a page draws it: no VIN, no place, no token. */
function carOut() {
  if (!held.now) return null;
  const car = asWished(allowed('place') ? held.now : placeless(held.now));
  const { drive, placeOdoKm: _odo, ...rest } = car;
  const { place: _place, placeAt: _at, ...road } = drive || {};

  return {
    ...rest,
    drive: drive ? road : null,
    driving: isDriving(car),
    charging: isCharging(car),
    where: whereIs(car, carKept.home),
    left: leftOpen(car), // unlocked or open, with nobody in it
  };
}

let turn = Date.now(); // which word on the car is the later one, over a restart too

export function carSummary() {
  const now = Date.now();
  const meter = meterNow(now);
  const budget = budgetOf();
  const state = stateNow();
  const shown = state === 'ok' || state === 'unknown';
  const yours = shown && keptIsYours();
  const wait = shown ? paceWait(meter, budget, now) : 0;
  const key = publicKey(); // with nothing set up too (2026-12-08): the key can be the first thing made
  const spent = spentOf(meter);
  const ahead = monthAhead(meter, now);
  const picked = held.cars?.find(car => car.vin === vinNow());

  return {
    turn: ++turn, // an answer can come after an event that was said after it (2026-12-08)
    state,
    pick: pickSaid(), // a press says it back: it is of this car and these switches, and of no other
    name: (proven() && held.now?.name) || picked?.name || null,
    model: proven() ? carModel(vinNow()) : null,
    car: state === 'ok' ? carOut() : null,
    src: yours ? held.src : null,
    readAt: yours ? held.readAt : 0,
    awake: yours ? held.awake : null,
    asleepAt: yours ? asleepAt() : 0,
    parkedAt: yours ? held.parkedAt : 0,
    reading: !!held.reading,
    doing: yours && held.doing?.pick === held.pick ? { what: held.doing.what, step: held.doing.step } : null,
    last: yours ? lastAct() : null, // the command before, and what came of it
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
      held: shown && held.uncounted ? 'uncounted' : wait === Infinity ? 'spent' : wait > 0 ? 'paced' : null,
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
      picked: vinNow() && carKept.proof !== 'gone' ? idOf(vinNow()) : null,
      fleet: yours && held.fleet && { signed: held.fleet.signed, paired: held.fleet.paired },
      home: !!carKept.home && keptIsYours(),
      place: yours && !!held.now?.drive?.place && !movedSince(held.now),
    },
    defaults: { poll: POLL, alerts: ALERTS, controls: CONTROLS, budget: BUDGET },
  };
}

/** The pages told, when what they draw changed. It is called from what nobody waits for: it never throws. */
export function sayCar() {
  try {
    const summary = carSummary();
    const said = JSON.stringify({ ...summary, turn: 0 });

    if (said === held.said) return;
    held.said = said;
    broadcast('car', summary);
  } catch (error) {
    console.error('[peixairada] the car was not said:', error);
  }
}

// ---- Settings › Tesla -------------------------------------------------------------------------------------------------------
const registeredNow = key => {
  const { registered } = carKept;

  return registered &&
    (registered.clientId ?? setup.car?.clientId) === setup.car?.clientId && // kept by a board from before it was said
    registered.region === setup.car?.region &&
    registered.domain === setup.car?.domain &&
    key
    ? registered.print === key.print
      ? { at: registered.at }
      : null
    : null;
};

/** The key's address looked at: is it there, is it this computer's. */
export async function lookAtPublished() {
  const of = () => `${setup.car?.domain} ${publicKey()?.print}`;
  const asked = of();

  held.published = null;
  const look = await lookAtKey();

  if (of() === asked) held.published = look; // else of another address, or another key
  sayCar();
}

export async function registerApp() {
  const done = await register();

  setCarKept({ ...carKept, registered: { ...done, clientId: setup.car?.clientId, at: Date.now() } });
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
  setCarKept({ ...carKept, vin: null, home: null, proof: null, login: null, who: null, owed: true });
  saveState();
  forget();
  dropDays();
  sayCar();
}

/** The setup's car changed (`was` its JSON before): another app, region or address is another sign-in. */
export function carSetupChanged(was = 'null') {
  let before = null;

  try {
    before = JSON.parse(was);
  } catch {
    // not JSON: no setup before, as at the first
  }

  const now = setup.car;

  if (before && !now) {
    carLogout(); // taken off the board: everything of it goes but the key pair, which the car may know
    forgetSecret();
    return;
  }

  const switches = car => JSON.stringify([!!car?.off, { ...CONTROLS, ...car?.controls }]);

  if (switches(before) !== switches(now)) held.switched++;
  if (before?.domain !== now?.domain) held.published = null;
  if (now?.off && !before?.off) teslaStop(); // a sign-in half way is let go of too

  if (before?.clientId && before.clientId !== now?.clientId && carKept.registered) {
    setCarKept({ ...carKept, registered: null }); // it was the other app that is registered
    saveState();
  }

  if (before?.clientId !== now?.clientId || before?.region !== now?.region) {
    teslaReset();
    Object.assign(held, { cars: null, reading: null, error: null, pauseUntil: 0, pick: newPick() });
  }

  sayCar();
}
