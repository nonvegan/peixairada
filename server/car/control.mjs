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
// A press is of the car it was pressed on (`held.pick`), and of its moment: whatever it waits for — a reading, a wake, a
// handshake —, all that lets it is looked at again right before anything leaves (`mayGo`), and one that has waited too
// long is let go. It wakes the car once at most.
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
  wish,
} from './car.mjs';
import { noteAct } from './history.mjs';
import { isDriving, reasonOf, windowsTo } from './said.mjs';
import {
  answersTo,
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
const PRESS_MS = 20_000; // a press older than this as it comes is not what you want any more
const ACT_S = 30; // and what it waits for, its waking aside, is waited for so long
const actMs = () => Math.max(ofSeconds(ACT_S), 3000);

const wait = seconds => new Promise(resolve => setTimeout(resolve, ofSeconds(seconds)));

const whole = (value, [least, most], words) => {
  const said = Math.round(Number(value));

  if (typeof value !== 'number' || !(said >= least && said <= most)) throw failure(400, 'value', words);
  return said;
};

/** What a command should come to: a part of the car, the word of it the car has to say, what changes. */
const part = (name, says, change) => ({ part: name, says, change: () => change });

const windows = (command, open) => ({
  group: 'windows',
  still: true,
  plain: 'window_control',
  // an older car shuts them only for one that says where it is
  body: () => ({ command, lat: held.now?.drive?.place?.lat ?? 0, lon: held.now?.drive?.place?.lon ?? 0 }),
  comes: () => ({ part: 'body', says: 'windows', change: body => windowsTo(body, open) }),
});

// what can be asked: its group in Settings, `still` not on the road, its arguments checked, the plain command of an older car, what it should come to
const ACTS = {
  climateOn: { group: 'climate', plain: 'auto_conditioning_start', comes: () => part('climate', 'on', { on: true }) },
  climateOff: { group: 'climate', plain: 'auto_conditioning_stop', comes: () => part('climate', 'on', { on: false }) },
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
    comes: ({ celsius }) => part('climate', 'set', { set: celsius }),
  },
  chargeStart: {
    group: 'charging',
    plain: 'charge_start',
    comes: () => part('charge', 'state', { state: 'starting' }),
  },
  chargeStop: {
    group: 'charging',
    plain: 'charge_stop',
    comes() {
      held.stoppedHere = Date.now(); // your own stop is no news (`carAlerts`)
      return part('charge', 'state', { state: 'stopped', kw: 0, mins: null });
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
    comes: ({ percent }) => part('charge', 'limit', { limit: percent }),
  },
  lock: { group: 'doors', plain: 'door_lock', comes: () => part('body', 'locked', { locked: true }) },
  windowsVent: windows('vent', true),
  windowsClose: windows('close', false),
  unlock: {
    group: 'unlock',
    still: true,
    plain: 'door_unlock',
    comes: () => part('body', 'locked', { locked: false }),
  },
};

const WHY = {
  hidden: ['off', 'off in Settings › Tesla'],
  off: ['off', 'off in Settings › Tesla'],
  signin: ['signin', 'not signed in to Tesla — Settings › Tesla'],
  scope: ['scope', 'your sign-in does not let the board do that — sign in again, with it ticked'],
  pair: ['pair', 'the car does not know the board’s key yet — Settings › Tesla'],
  wait: ['wait', 'Tesla has not said yet that this account has the car — a moment'],
};

// ---- a press, from its moment on --------------------------------------------------------------------------------------------
/** A press as it comes: which car it is of, and when. `{what, group, still, wake, pick, vin, at, switched, until, end,
 *  woke}`. */
function pressed(body, what, act = {}) {
  const vin = carPicked();

  const [car, switched] = String(body.car).split('.');

  if (car === held.pick && switched !== String(held.switched)) {
    throw failure(409, 'off', 'its switches in Settings › Tesla changed meanwhile: press it again');
  }

  if (car !== held.pick) {
    throw failure(409, 'car', 'the car on the board is not the one this was pressed for: look again');
  }

  const at = Date.now();

  if (typeof body.at === 'number' && at - body.at > PRESS_MS) {
    throw failure(409, 'late', 'that was pressed a while ago, and did not get here: press it again');
  }

  const op = {
    what,
    group: act.group || null,
    still: !!act.still,
    wake: body.wake === true,
    pick: held.pick,
    vin,
    at,
    switched: held.switched,
    until: at + actMs(),
    end: at + 2 * actMs() + ofSeconds(WAKE_S), // the last of it, a waking and every second go in it
    woke: false,
  };

  mayGo(op);
  if (held.doing) throw failure(409, 'busy', 'the car is at something else — a moment');
  return op;
}

/** Whether it may go still, asked right before each thing it sends: the car it was of, your switch, Tesla's tick, the key,
 *  the road, its time. Throws why not. */
function mayGo(op) {
  if (op.pick !== held.pick) throw failure(409, 'car', 'another car was picked meanwhile: nothing sent');
  const can = op.group ? controlsNow()[op.group] : allowed('cmds') ? 'on' : 'scope';

  if (can !== 'on') throw failure(409, ...WHY[can]);

  if (op.switched !== held.switched) {
    throw failure(409, 'off', 'its switches in Settings › Tesla changed meanwhile: nothing sent');
  }

  if (op.still && isDriving(held.now)) throw failure(409, 'driving', 'not while the car is on the road');

  if (Date.now() > op.until) {
    throw failure(409, 'late', 'the car took too long to answer: it was not asked. Press it again');
  }
}

const ask = (op, method, path, more = {}) => teslaAsk(method, path, { ...more, check: () => mayGo(op) });

/** What was learnt of the car on the way, while it is still the one picked. */
const learnt = (op, change) => {
  if (op.pick === held.pick) Object.assign(held, change);
};

/** In the log, under the car it was asked of; one that cannot be written is still what it was. */
function log(op, came, { value = null, words } = /** @type {{ value?: number | null, words?: string }} */ ({})) {
  if (op.pick !== held.pick) return;

  try {
    noteAct({ at: op.at, what: op.what, value, came, words, woke: op.what !== 'wake' && op.woke });
  } catch (error) {
    console.error('[peixairada] the car: a command was not written down —', error.message);
  }
}

// ---- waking ---------------------------------------------------------------------------------------------------------------
const step = words => {
  held.doing = { ...held.doing, step: words };
  sayCar();
};

/** Up, asked once whatever comes: a second look at a car that fell asleep again only waits for it. */
async function wake(op) {
  mayGo(op); // what it waited for before may have taken all its time
  step('waking');
  const until = Math.min(Date.now() + ofSeconds(WAKE_S), op.end);
  let answer = null;

  op.until = op.end; // this wait is a longer one

  if (!op.woke) {
    try {
      answer = await ask(op, 'POST', vehiclePath(op.vin, '/wake_up'), { kind: 'wake' });
    } catch (error) {
      if (!error.maybe) throw error; // else asked, for all anybody knows
    }

    op.woke = true;
  }

  while (answer?.state !== 'online') {
    if (Date.now() > until) throw failure(504, 'asleep', `the car did not wake within ${WAKE_S} s`);
    await wait(5);
    answer = await ask(op, 'GET', vehiclePath(op.vin));
  }

  op.until = Math.min(Date.now() + actMs(), op.end);
  if (op.pick === held.pick) setAwake(true);
}

// ---- signed ---------------------------------------------------------------------------------------------------------------
const sessions = new Map(); // `<vin>:<domain>:<the key's print>` → the session with that subsystem; none outlives the server

/** A message to the car and its reply, when it is one to that message. No such thing back says nothing of what the car did. */
async function exchange(op, bytes, of) {
  const answer = await ask(op, 'POST', vehiclePath(op.vin, '/signed_command'), {
    body: { routable_message: bytes.toString('base64') },
    kind: 'command',
  });

  const unsure = words => Object.assign(failure(502, 'tesla', words), { maybe: true });

  if (typeof answer !== 'string') throw unsure('Tesla sent nothing back from the car');
  let reply;

  try {
    reply = readReply(Buffer.from(answer, 'base64'));
  } catch {
    throw unsure('Tesla sent something back that is not from the car');
  }

  if (!answersTo(reply, of)) throw unsure('Tesla sent back an answer to something else');
  return reply;
}

const unpaired = op => {
  learnt(op, { fleet: { ...held.fleet, signed: true, paired: false, at: Date.now() } });
  return failure(409, ...WHY.pair);
};

/** The fault of a reply as words, or the way on: `again` after a moment, `stale` with the session in it. */
function faultOf(op, reply) {
  if (FAULT.unknownKey.has(reply.fault)) throw unpaired(op);
  if (FAULT.busy.has(reply.fault)) return 'again';
  if (FAULT.stale.has(reply.fault)) return 'stale';

  if (reply.fault) {
    throw Object.assign(failure(409, 'car', FAULT_SAID[reply.fault] || `the car refused it (${reply.fault})`), {
      maybe: FAULT.unsure.has(reply.fault),
    });
  }

  return reply.busy ? 'again' : null;
}

async function hello(op, domain, own) {
  for (let tries = 1; ; tries++) {
    const [uuid, from] = [randomBytes(16), randomBytes(16)];
    let reply;

    try {
      reply = await exchange(op, helloMessage({ domain, own, uuid, from }), { uuid, from, domain });
    } catch (error) {
      error.maybe = false; // a question, not the command: lost, nothing was done
      throw error;
    }

    const session = readSession({ reply, own, vin: op.vin, asked: uuid, now: Date.now() });

    if (session?.unknown) throw unpaired(op);
    if (session) return session;

    if (faultOf(op, reply) !== 'again' || tries === TRIES) {
      throw failure(502, 'car', 'the car’s answer does not check out');
    }

    await wait(1);
  }
}

async function sendSigned(op, args) {
  const key = publicKey();

  if (!key) throw failure(409, 'key', 'the key to sign with is not here — Settings › Tesla');
  const { vin } = op;
  const own = ownKey(privateKey());
  const { domain, bytes: command } = COMMANDS[op.what](args);
  const name = `${vin}:${domain}:${key.print}`;

  for (let tries = 1; ; tries++) {
    if (!sessions.has(name)) sessions.set(name, await hello(op, domain, own));
    const session = sessions.get(name);
    const [uuid, from] = [randomBytes(16), randomBytes(16)];
    const now = Date.now();
    const nonce = randomBytes(12);
    const { bytes, request } = signCommand({ session, own, vin, domain, command, uuid, from, nonce, now });
    const reply = await exchange(op, bytes, { uuid, from, domain });
    const fault = faultOf(op, reply);

    if (fault === 'stale') {
      // the car slept, or its clock began again: what it says of itself now, when it checks out, else a handshake
      const anew = FAULT.clock.has(reply.fault);
      const next = readSession({ reply, own, vin, asked: uuid, now: Date.now(), was: session, anew });

      if (next?.unknown) throw unpaired(op);
      if (next) sessions.set(name, next);
      else sessions.delete(name);
    } else if (!fault) {
      let words;

      try {
        // failed with no reason, or a session where the car's word on the command should be
        if (reply.failed || (reply.session && !reply.said)) throw new Error('no word on the command');
        if (reply.domain !== domain) throw new Error('from another subsystem');
        words = commandRefused(domain, openReply({ reply, session, vin, request }));
      } catch {
        throw Object.assign(failure(502, 'car', 'the car’s answer does not check out'), { maybe: true });
      }

      learnt(op, { fleet: { signed: true, paired: true, at: Date.now() } });
      if (!words) return;
      if (words !== 'the car is busy') throw failure(409, 'car', `the car said no: ${words}`);
    }

    if (tries === TRIES) throw failure(409, 'car', 'the car is busy — again in a moment');
    if (fault !== 'stale') await wait(1);
  }
}

// ---- plain ----------------------------------------------------------------------------------------------------------------
async function sendPlain(op, args) {
  const { plain, body } = ACTS[op.what];

  const answer = await ask(op, 'POST', vehiclePath(op.vin, `/command/${plain}`), {
    body: body?.(args) || {},
    kind: 'command',
  });

  if (answer?.result === true) return;

  if (answer?.result !== false) {
    throw Object.assign(failure(502, 'tesla', 'Tesla did not say whether the car did it'), { maybe: true });
  }

  throw failure(409, 'car', `the car said no: ${reasonOf(answer.reason) || 'no reason the board can repeat'}`);
}

/** The command the way this car takes it; one that turns out to take the other way is asked that way, once. */
async function send(op, args) {
  if (!held.fleet) await lookAtFleet();
  const signed = held.fleet?.signed !== false;

  try {
    return await (signed ? sendSigned : sendPlain)(op, args);
  } catch (error) {
    const other = signed ? error.answered === 422 : error.wantsSigned;

    if (!other) throw error;
    learnt(op, { fleet: { signed: !signed, paired: signed ? null : (held.fleet?.paired ?? null), at: Date.now() } });
    return (signed ? sendPlain : sendSigned)(op, args);
  }
}

// ---- a press --------------------------------------------------------------------------------------------------------------
/** `{car, do, …, wake, at}`: one of ACTS, done on the car of that name (`held.pick`), or a throw that says why not. A
 *  sleeping car's, without `wake`, is a 409 `wake`. */
export async function carAct(body) {
  const what = body.do;

  if (typeof what !== 'string' || !Object.hasOwn(ACTS, what)) {
    throw failure(400, 'value', 'the car has no such control');
  }

  const act = ACTS[what];
  const op = pressed(body, what, act);
  const args = act.read?.(body) || {};
  const value = args.celsius ?? args.percent ?? null;
  const asleep = () => failure(409, 'wake', 'the car is asleep');

  if (held.awake === false && !op.wake) throw asleep();
  const doing = { what, step: 'sending', pick: op.pick };

  held.doing = doing;
  sayCar();

  try {
    await held.reading;

    for (let tries = 1; ; tries++) {
      if (op.pick === held.pick && held.awake === false) {
        if (!op.wake) throw asleep(); // it fell asleep as this waited: the question first
        await wake(op);
      }

      step('sending');

      try {
        await send(op, args);
        break;
      } catch (error) {
        if (error.why !== 'asleep') throw error;
        if (op.pick === held.pick) setAwake(false); // asleep since it was last read
        if (!op.wake) throw asleep();
        if (tries === TRIES) throw failure(504, 'asleep', 'the car woke, and does not answer: it was not done');
      }
    }

    if (op.pick === held.pick) {
      const comes = act.comes?.(args);

      if (comes) wish(comes);
      held.soonAt = Date.now() + ofSeconds(AFTER_S);
    }

    log(op, 'done', { value });
  } catch (error) {
    if (error.why !== 'wake') {
      log(op, error.maybe ? 'unsure' : 'refused', { value, words: error.maybe ? undefined : error.message }); // asleep is a question
    }

    if (!error.maybe) throw error;
    if (op.pick === held.pick) held.soonAt = Date.now() + ofSeconds(AFTER_S); // the car itself says which
    throw failure(502, 'maybe', 'no answer came back: it may have been done all the same');
  } finally {
    held.doing = null;
    sayCar();
  }
}

/** Woken for what it says of itself now (2026-12-08): the car up, then read. It wants no key on the car, only Tesla's tick
 *  for the commands. In the log, as what it costs is. */
export async function carWake(body) {
  const op = pressed({ ...body, wake: true }, 'wake');
  let up = false;

  held.doing = { what: 'wake', step: 'waking', pick: op.pick };
  sayCar();

  try {
    await held.reading;
    await wake(op);
    up = true;
    log(op, 'done');
    step('reading');
    held.pauseUntil = 0;

    // up a moment before it answers: a few looks, and what Tesla last had meanwhile
    for (let tries = 1; tries <= TRIES && op.pick === held.pick; tries++) {
      await carRead('ask');
      if (held.error || held.awake) return;
      await wait(AFTER_S);
    }

    if (op.pick !== held.pick) return;
    throw failure(504, 'asleep', 'the car woke, but has not answered yet — ↻ in a moment');
  } catch (error) {
    if (!up) log(op, 'refused', { words: error.message });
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
