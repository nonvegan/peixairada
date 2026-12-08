// The car's controls (2026-12-07): the climate, the charge, the windows, the lock — each when it is pressed and never by
// itself, each group behind your switch in Settings › Tesla, Tesla's own tick for it and, on most cars, the app's key added
// to the car on your phone. Unlocking has a switch of its own, off until you turn it on; it and the windows are refused on
// the road (2026-12-08).
// A car that wants its commands signed (most: `held.fleet.signed`) gets them signed here (server/car/signed.mjs), a
// handshake first for each of its two subsystems; an older one Tesla's plain command. A sleeping car is woken only when
// the press says so (`wake`), or is for just that (`carWake`): it is the dearest call there is. What was asked is shown at
// once as expected, and the car read a few seconds on says what came of it. One at a time; a command that went out and had
// no answer is never sent again, and is said as one that may have been done. Each that went out is in the log (`noteAct`,
// 2026-12-08).
import { randomBytes } from 'node:crypto';
import {
  carPicked,
  carRead,
  controlsNow,
  held,
  lookAtFleet,
  MIN_MS,
  sayCar,
  setAwake,
  vehiclePath,
  vinNow,
} from './car.mjs';
import { noteAct } from './history.mjs';
import { carText, isDriving, windowsTo } from './said.mjs';
import {
  COMMANDS,
  commandRefused,
  FAULT,
  FAULT_SAID,
  helloMessage,
  openReply,
  ownKey,
  readReply,
  readSession,
  signCommand,
} from './signed.mjs';
import { allowed, failure, privateKey, publicKey, teslaAsk } from './tesla.mjs';

const ofSeconds = count => (count * MIN_MS) / 60; // read when asked: no module reads another’s binding at load
const WAKE_S = 60; // how long a sleeping car is waited for; most are up in half of it
const AFTER_S = 5; // the car's own word on what it did: not before it did it
const TRIES = 4;

const wait = seconds => new Promise(resolve => setTimeout(resolve, ofSeconds(seconds)));

const whole = (value, [least, most], words) => {
  const said = Math.round(Number(value));

  if (typeof value !== 'number' || !(said >= least && said <= most)) throw failure(400, 'value', words);
  return said;
};

const part = (name, change) => car => {
  if (car[name]) car[name] = { ...car[name], ...change, guess: true }; // its time kept: whatever the car says next is newer
};

const windows = (command, open) => ({
  group: 'windows',
  still: true,
  plain: 'window_control',
  // an older car shuts them only for one that says where it is
  body: () => ({ command, lat: held.now?.drive?.place?.lat ?? 0, lon: held.now?.drive?.place?.lon ?? 0 }),
  comes: () => car => {
    if (car.body) car.body = { ...windowsTo(car.body, open), guess: true };
  },
});

// what can be asked: its group in Settings, `still` not on the road, its arguments checked, the plain command of an older car, what it should come to
const ACTS = {
  climateOn: { group: 'climate', plain: 'auto_conditioning_start', comes: () => part('climate', { on: true }) },
  climateOff: { group: 'climate', plain: 'auto_conditioning_stop', comes: () => part('climate', { on: false }) },
  temperature: {
    group: 'climate',
    plain: 'set_temps',
    read({ celsius }) {
      const [least, most] = held.now?.climate?.range || [15, 28];
      const said = Math.round(Number(celsius) * 2) / 2;

      if (typeof celsius !== 'number' || !(said >= least && said <= most)) {
        throw failure(400, 'value', `a temperature from ${least} to ${most} °C`);
      }

      return { celsius: said };
    },
    body: ({ celsius }) => ({ driver_temp: celsius, passenger_temp: celsius }),
    comes: ({ celsius }) => part('climate', { set: celsius }),
  },
  chargeStart: { group: 'charging', plain: 'charge_start', comes: () => part('charge', { state: 'starting' }) },
  chargeStop: {
    group: 'charging',
    plain: 'charge_stop',
    comes() {
      held.stoppedHere = Date.now(); // your own stop is no news (`carAlerts`)
      return part('charge', { state: 'stopped', kw: 0, mins: null });
    },
  },
  chargeLimit: {
    group: 'charging',
    plain: 'set_charge_limit',
    read({ percent }) {
      const limits = held.now?.charge?.limits || [50, 100];

      return { percent: whole(percent, limits, `a limit from ${limits[0]} to ${limits[1]}%`) };
    },
    body: ({ percent }) => ({ percent }),
    comes: ({ percent }) => part('charge', { limit: percent }),
  },
  lock: { group: 'doors', plain: 'door_lock', comes: () => part('body', { locked: true }) },
  windowsVent: windows('vent', true),
  windowsClose: windows('close', false),
  unlock: { group: 'unlock', still: true, plain: 'door_unlock', comes: () => part('body', { locked: false }) },
};

const WHY = {
  hidden: ['off', 'off in Settings › Tesla'],
  off: ['off', 'off in Settings › Tesla'],
  signin: ['signin', 'not signed in to Tesla — Settings › Tesla'],
  scope: ['scope', 'your sign-in does not let the board do that — sign in again, with it ticked'],
  pair: ['pair', 'the car does not know the board’s key yet — Settings › Tesla'],
};

// ---- waking ---------------------------------------------------------------------------------------------------------------
const step = words => {
  held.doing = { ...held.doing, step: words };
  sayCar();
};

async function wake(vin) {
  step('waking');
  const until = Date.now() + ofSeconds(WAKE_S);
  let answer = await teslaAsk('POST', vehiclePath(vin, '/wake_up'), { kind: 'wake' }); // once: it is asked, not asked again

  while (answer?.state !== 'online') {
    if (Date.now() > until) throw failure(504, 'asleep', `the car did not wake within ${WAKE_S} s`);
    await wait(5);
    answer = await teslaAsk('GET', vehiclePath(vin));
  }

  setAwake(true);
}

// ---- signed ---------------------------------------------------------------------------------------------------------------
const sessions = new Map(); // `<vin>:<domain>:<the key's print>` → the session with that subsystem; none outlives the server

async function exchange(vin, bytes) {
  const answer = await teslaAsk('POST', vehiclePath(vin, '/signed_command'), {
    body: { routable_message: bytes.toString('base64') },
    kind: 'command',
  });

  if (typeof answer !== 'string') throw failure(502, 'tesla', 'Tesla sent nothing back from the car');

  try {
    return readReply(Buffer.from(answer, 'base64'));
  } catch {
    throw failure(502, 'tesla', 'Tesla sent something back that is not from the car');
  }
}

const unpaired = () => {
  held.fleet = { ...held.fleet, signed: true, paired: false, at: Date.now() };
  return failure(409, ...WHY.pair);
};

/** The fault of a reply as words, or the way on: `again` after a moment, `stale` with the session in it. */
function faultOf(reply) {
  if (FAULT.unknownKey.has(reply.fault)) throw unpaired();
  if (FAULT.busy.has(reply.fault)) return 'again';
  if (FAULT.stale.has(reply.fault)) return 'stale';
  if (reply.fault) throw failure(409, 'car', FAULT_SAID[reply.fault] || `the car refused it (${reply.fault})`);
  return reply.busy ? 'again' : null;
}

async function hello(vin, domain, own, from) {
  for (let tries = 1; ; tries++) {
    const uuid = randomBytes(16);
    const reply = await exchange(vin, helloMessage({ domain, own, uuid, from }));
    const session = readSession({ reply, own, vin, asked: uuid, now: Date.now() });

    if (session?.unknown) throw unpaired();
    if (session) return session;
    if (faultOf(reply) !== 'again' || tries === TRIES) throw failure(502, 'car', 'the car’s answer does not check out');
    await wait(1);
  }
}

async function sendSigned(vin, what, args) {
  const key = publicKey();

  if (!key) throw failure(409, 'key', 'the key to sign with is not here — Settings › Tesla');
  const own = ownKey(privateKey());
  const { domain, bytes: command } = COMMANDS[what](args);
  const name = `${vin}:${domain}:${key.print}`;
  const from = randomBytes(16);

  for (let tries = 1; ; tries++) {
    if (!sessions.has(name)) sessions.set(name, await hello(vin, domain, own, from));
    const session = sessions.get(name);
    const uuid = randomBytes(16);
    const now = Date.now();
    const nonce = randomBytes(12);
    const { bytes, request } = signCommand({ session, own, vin, domain, command, uuid, from, nonce, now });
    const reply = await exchange(vin, bytes);
    const fault = faultOf(reply);

    if (fault === 'stale') {
      // the car slept, or its clock began again: what it says of itself now, when it checks out, else a handshake
      const next = readSession({ reply, own, vin, asked: uuid, now: Date.now(), was: session });

      if (next?.unknown) throw unpaired();
      if (next) sessions.set(name, next);
      else sessions.delete(name);
    } else if (!fault) {
      let words;

      try {
        if (reply.domain !== domain) throw new Error('from another subsystem');
        words = commandRefused(domain, openReply({ reply, session, vin, request }));
      } catch {
        throw Object.assign(failure(502, 'car', 'the car’s answer does not check out'), { maybe: true });
      }

      held.fleet = { signed: true, paired: true, at: Date.now() };
      if (!words) return;
      if (words !== 'the car is busy') throw failure(409, 'car', `the car said no: ${words}`);
    }

    if (tries === TRIES) throw failure(409, 'car', 'the car is busy — again in a moment');
    if (fault !== 'stale') await wait(1);
  }
}

// ---- plain ----------------------------------------------------------------------------------------------------------------
async function sendPlain(vin, what, args) {
  const { plain, body } = ACTS[what];

  const answer = await teslaAsk('POST', vehiclePath(vin, `/command/${plain}`), {
    body: body?.(args) || {},
    kind: 'command',
  });

  if (answer?.result === true) return;
  throw failure(409, 'car', `the car said no: ${carText(answer?.reason, 200) || 'no reason given'}`);
}

/** The command the way this car takes it; one that turns out to take the other way is asked that way, once. */
async function send(vin, what, args) {
  if (!held.fleet) await lookAtFleet();
  const signed = held.fleet?.signed !== false;

  try {
    return await (signed ? sendSigned : sendPlain)(vin, what, args);
  } catch (error) {
    const other = signed ? error.answered === 422 : /protocol required/i.test(error.message);

    if (!other) throw error;
    held.fleet = { signed: !signed, paired: signed ? null : held.fleet.paired, at: Date.now() };
    return (signed ? sendPlain : sendSigned)(vin, what, args);
  }
}

// ---- a press --------------------------------------------------------------------------------------------------------------
/** `{do, …, wake}`: one of ACTS, done, or a throw that says why not. A sleeping car's, without `wake`, is a 409 `wake`. */
export async function carAct(body) {
  const what = body.do;

  if (!Object.hasOwn(ACTS, String(what))) throw failure(400, 'value', 'the car has no such control');
  const act = ACTS[what];
  const can = controlsNow()[act.group];
  const vin = vinNow();

  if (can !== 'on') throw failure(409, ...WHY[can]);
  if (!vin) throw failure(409, 'nocar', 'no car picked — Settings › Tesla');
  if (held.doing) throw failure(409, 'busy', 'the car is at something else — a moment');
  if (act.still && isDriving(held.now)) throw failure(409, 'driving', 'not while the car is on the road');
  const args = act.read?.(body) || {};
  const asleep = () => failure(409, 'wake', 'the car is asleep');

  if (held.awake === false && body.wake !== true) throw asleep();
  const at = Date.now();
  const value = args.celsius ?? args.percent ?? null;
  let woke = false;

  /** In the log, under the car it was asked of: another picked meanwhile has its own. */
  const log = (came, words) => vin === vinNow() && noteAct({ at, what, value, came, words, woke });

  const up = () => {
    woke = true;
    return wake(vin);
  };

  held.doing = { what, step: 'sending' };
  sayCar();

  try {
    await held.reading;
    if (held.awake === false) await up();
    step('sending');

    try {
      await send(vin, what, args);
    } catch (error) {
      if (error.why !== 'asleep') throw error;
      setAwake(false); // asleep since it was last read
      if (body.wake !== true) throw asleep();
      await up();
      step('sending');
      await send(vin, what, args);
    }

    if (vin === vinNow() && held.now) act.comes?.(args)?.(held.now);
    held.soonAt = Date.now() + ofSeconds(AFTER_S);
    log('done');
  } catch (error) {
    if (error.why !== 'wake') log(error.maybe ? 'unsure' : 'refused', error.maybe ? undefined : error.message); // asleep is a question
    if (!error.maybe) throw error;
    held.soonAt = Date.now() + ofSeconds(AFTER_S); // the car itself says which
    throw failure(error.status, 'maybe', 'no answer came back: it may have been done all the same');
  } finally {
    held.doing = null;
    sayCar();
  }
}

/** Woken for what it says of itself now (2026-12-08): the car up, then read. It wants no key on the car, only Tesla's tick
 *  for the commands. In the log, as what it costs is. */
export async function carWake() {
  const vin = carPicked();

  if (!allowed('cmds')) throw failure(409, ...WHY.scope);
  if (held.doing) throw failure(409, 'busy', 'the car is at something else — a moment');
  const at = Date.now();
  const log = (came, words) => vin === vinNow() && noteAct({ at, what: 'wake', came, words, woke: false });
  let up = false;

  held.doing = { what: 'wake', step: 'waking' };
  sayCar();

  try {
    await held.reading;
    await wake(vin);
    up = true;
    log('done');
    step('reading');
    held.pauseUntil = 0;

    // up a moment before it answers: a few looks, and what Tesla last had meanwhile
    for (let tries = 1; tries <= TRIES && vin === vinNow(); tries++) {
      await carRead('ask');
      if (held.error || held.awake) return;
      await wait(AFTER_S);
    }

    throw failure(504, 'asleep', 'the car woke, but has not answered yet — ↻ in a moment');
  } catch (error) {
    if (!up) log('refused', error.message);
    throw error;
  } finally {
    held.doing = null;
    sayCar();
  }
}

/** The key added to the car on your phone: whether it is known yet, asked of Tesla. */
export async function lookAtPairing() {
  await lookAtFleet();
  if (held.fleet?.paired) sessions.clear();
  sayCar();
}
