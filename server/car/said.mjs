// What Tesla says of the car, as the board keeps it (2026-12-07), and what follows from it — pure, every number checked
// and every text cut, as nothing here is the board's own. Tesla's numbers are in miles and °C whatever the car shows;
// the board keeps km and °C and the car's own units for the page to say them in. Four parts, each with its own time,
// since Tesla's copy (`vehicle_data_cached`) has some of them, hours old at times, and never the last:
//   charge  the battery, its limit, what the charger does
//   climate the cabin, the air outside
//   body    locks, doors, windows, tyres, the odometer, the software
//   drive   the gear, the speed, where it is — from the car alone
// `mergeCar` puts a reading over the one held part by part, the newer of each; `carAlerts` says what in it is worth a
// banner; `paceWait` how long the month's money has the board wait.
const KM = 1.609344;
const DAY_MS = 86_400_000;

const MODELS = { S: 'Model S', 3: 'Model 3', X: 'Model X', Y: 'Model Y', C: 'Cybertruck', R: 'Roadster', T: 'Semi' };

export const carText = (value, most = 80) =>
  typeof value === 'string'
    ? value
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
        .trim()
        .slice(0, most)
    : '';

const REASONS = {
  __proto__: null,
  already_set: 'it is so already',
  already_on: 'it is on already',
  already_off: 'it is off already',
  charging: 'it is charging already',
  is_charging: 'it is charging already',
  not_charging: 'it is not charging',
  complete: 'the battery is at its limit',
  disconnected: 'it is not plugged in',
  no_power: 'the charger gives no power',
  user_present: 'somebody is in it',
  vehicle_unavailable: 'it is out of reach',
};

/** Why Tesla or the car said no, fit to be shown and kept: a reason the board knows, or its code as it is (`too_cold`).
 *  Anything else they say may have an address, a place or a secret in it, and is not repeated: ''. */
export const reasonOf = value => {
  const said = carText(value, 2000);

  return REASONS[said] || (/^(?=.{3,60}$)[a-z]+(_[a-z]+)+$/.test(said) ? said : '');
};

const num = (value, least = -1e9, most = 1e9) =>
  typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most ? value : null;

const times = (value, by, digits = 0) => (value == null ? null : Number((value * by).toFixed(digits)));
const flag = value => (typeof value === 'boolean' ? value : null);

/** A block's own time: Tesla's `timestamp`, in ms — never one ahead of this clock, which would hold off every later one. */
const saysWhen = block => num(block?.timestamp, 1e12, 1e14);
const timeOf = (block, now) => Math.min(saysWhen(block) ?? now, now);

export const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

export const carModel = vin => MODELS[VIN_RE.test(vin || '') ? vin[3] : ''] || 'Tesla';

const CHARGING = {
  charging: 'charging',
  starting: 'starting',
  calibrating: 'starting',
  complete: 'complete',
  stopped: 'stopped',
  nopower: 'nopower',
  disconnected: 'unplugged',
};

/** The charger takes or is about to take charge. */
export const isCharging = car => ['charging', 'starting'].includes(car?.charge?.state);
/** In gear, or moving. */
export const isDriving = car => ['D', 'R', 'N'].includes(car?.drive?.gear) || (car?.drive?.kmh || 0) > 0;

function chargeOf(block, now) {
  if (!block || num(block.battery_level, 0, 100) == null) return null;
  const state = CHARGING[carText(block.charging_state).toLowerCase()] || null;
  const least = num(block.charge_limit_soc_min, 0, 100) ?? 50;
  const most = num(block.charge_limit_soc_max, 0, 100) ?? 100;

  const toFull = num(block.minutes_to_full_charge, 0, 100_000) ?? times(num(block.time_to_full_charge, 0, 2000), 60);

  return {
    at: timeOf(block, now),
    pct: Math.round(block.battery_level),
    rangeKm: times(num(block.battery_range, 0, 2000), KM, 1),
    limit: num(block.charge_limit_soc, 0, 100),
    limits: [Math.min(least, most), Math.max(least, most)],
    state,
    kw: num(block.charger_power, 0, 2000),
    mins: state === 'charging' ? toFull : null,
    addedKwh: times(num(block.charge_energy_added, 0, 1000), 1, 1),
    addedKm: times(num(block.charge_miles_added_rated, 0, 2000), KM, 1),
  };
}

function climateOf(block, now) {
  if (!block) return null;

  const climate = {
    inside: times(num(block.inside_temp, -60, 100), 1, 1),
    outside: times(num(block.outside_temp, -80, 80), 1, 1),
    on: flag(block.is_climate_on),
    set: num(block.driver_temp_setting, 10, 35),
    range: [num(block.min_avail_temp, 10, 35) ?? 15, num(block.max_avail_temp, 10, 35) ?? 28],
  };

  return climate.inside == null && climate.outside == null && climate.on == null
    ? null
    : { at: timeOf(block, now), ...climate };
}

// what can be open, in the order it is said
const OPENINGS = [
  ['df', 'driver’s door'],
  ['pf', 'front passenger’s door'],
  ['dr', 'door behind the driver'],
  ['pr', 'door behind the passenger'],
  ['ft', 'front trunk'],
  ['rt', 'trunk'],
  ['fd_window', 'driver’s window'],
  ['fp_window', 'front passenger’s window'],
  ['rd_window', 'window behind the driver'],
  ['rp_window', 'window behind the passenger'],
];

/** What is open, in words; the four windows, opened together more often than one by one, as one. */
function openIn(block) {
  const open = OPENINGS.filter(([name]) => (num(block[name], 0, 1e6) || 0) > 0);
  const windows = open.filter(([name]) => name.endsWith('_window'));

  if (windows.length < 4) return open.map(([, words]) => words);
  return [...open.filter(one => !windows.includes(one)).map(([, words]) => words), 'all four windows'];
}

const WINDOWS = OPENINGS.map(([name]) => name).filter(name => name.endsWith('_window'));

/** The body with its windows vented or shut, as they should be once they were told to. */
export const windowsTo = (body, windows) => ({
  ...body,
  windows,
  open: [...body.open.filter(words => !words.includes('window')), ...(windows ? ['all four windows'] : [])],
});

const TYRES = ['fl', 'fr', 'rl', 'rr']; // front left, front right, back left, back right

function bodyOf(block, now) {
  if (!block) return null;

  const tyres = TYRES.map(tyre => times(num(block[`tpms_pressure_${tyre}`], 0.1, 10), 1, 2));

  const body = {
    locked: flag(block.locked),
    open: openIn(block),
    windows: WINDOWS.some(name => num(block[name]) != null) ? WINDOWS.some(name => num(block[name]) > 0) : null, // any open
    known: OPENINGS.some(([name]) => num(block[name]) != null), // nothing open, or nothing said
    odoKm: times(num(block.odometer, 0, 5e6), KM, 1),
    tyres: tyres.some(bar => bar != null) ? tyres : null,
    low: TYRES.map(tyre => block[`tpms_soft_warning_${tyre}`] === true || block[`tpms_hard_warning_${tyre}`] === true),
    version: carText(block.car_version, 40).split(' ')[0],
    inside: flag(block.is_user_present),
  };

  return body.locked == null && !body.known && body.odoKm == null && !body.tyres
    ? null
    : { at: timeOf(block, now), ...body };
}

function driveOf(block, now) {
  if (!block) return null;
  const gear = carText(block.shift_state, 1).toUpperCase();
  const lat = num(block.latitude, -90, 90);
  const lon = num(block.longitude, -180, 180);

  return {
    at: timeOf(block, now),
    gear: 'PRND'.includes(gear) && gear ? gear : 'P', // a parked car says none
    kmh: times(num(block.speed, 0, 500), KM) || 0,
    place: lat == null || lon == null ? null : { lat, lon },
    to: carText(block.active_route_destination, 60) || null,
    mins: num(block.active_route_minutes_to_arrival, 0, 10_000),
    pctThere: times(num(block.active_route_energy_at_arrival, 0, 100), 1),
  };
}

function unitsOf(block) {
  if (!block) return null;

  return {
    miles: /^mi/i.test(carText(block.gui_distance_units)),
    fahrenheit: /^f/i.test(carText(block.gui_temperature_units)),
    psi: /^psi/i.test(carText(block.gui_tirepressure_units)),
  };
}

const STAMPED = ['charge_state', 'climate_state', 'vehicle_state', 'drive_state'];

/** One answer of Tesla's, the car's own or the copy's, as the board keeps it; a part it lacks, or has no word in, null. */
export function readCar(answer, now = Date.now()) {
  const said = answer && typeof answer === 'object' && !Array.isArray(answer) ? answer : {};
  const block = name => (said[name] && typeof said[name] === 'object' ? said[name] : null);

  return {
    name: carText(block('vehicle_state')?.vehicle_name, 40) || carText(said.display_name, 40) || null,
    state: ['online', 'asleep', 'offline'].includes(said.state) ? said.state : null,
    charge: chargeOf(block('charge_state'), now),
    climate: climateOf(block('climate_state'), now),
    body: bodyOf(block('vehicle_state'), now),
    drive: driveOf(block('drive_state'), now),
    units: unitsOf(block('gui_settings')),
    toldAt: Math.max(0, ...STAMPED.map(name => (saysWhen(block(name)) == null ? 0 : timeOf(block(name), now)))),
    undated: { charge: saysWhen(block('charge_state')) == null, drive: saysWhen(block('drive_state')) == null },
  };
}

export const CAR_PARTS = ['charge', 'climate', 'body', 'drive'];

/** A reading over the one held: each part the newer of the two. A place stays till the car says another — an answer
 *  with no location (the scope not granted, a car that hides it) says nothing of where it is. So do the odometer, the windows
 *  and the tyres' pressures (2026-12-08): Tesla's copy of a real car has none of them. And the temperatures: a car just up
 *  measures none yet. What stayed has when it was read beside it (`odoAt`, `tempAt`…): the history does not take it again. */
export function mergeCar(held, read) {
  const merged = { ...held };

  for (const part of CAR_PARTS) {
    if (read[part] && (!held?.[part] || read[part].at >= held[part].at)) merged[part] = read[part];
  }

  if (merged.drive && !merged.drive.place && held?.drive?.place) {
    merged.drive = { ...merged.drive, place: held.drive.place, placeAt: held.drive.placeAt ?? held.drive.at };
  }

  if (merged.climate && merged.climate.inside == null && held?.climate?.inside != null) {
    const { inside, outside, at, tempAt = at } = held.climate;

    merged.climate = { ...merged.climate, inside, outside: merged.climate.outside ?? outside, tempAt };
  }

  if (merged.body && held?.body) {
    const { odoKm, tyres, windows, open, at, odoAt = at, tyresAt = at, windowsAt = at } = held.body;

    merged.body = {
      ...merged.body,
      ...(merged.body.odoKm == null && odoKm != null && { odoKm, odoAt }),
      ...(merged.body.tyres == null && tyres != null && { tyres, tyresAt }),
      ...(merged.body.windows == null &&
        windows != null && {
          windows,
          windowsAt,
          open: [...merged.body.open, ...open.filter(words => words.includes('window'))],
        }),
    };
  }

  if (read.drive?.place && merged.drive === read.drive && merged.body?.odoKm != null) {
    merged.placeOdoKm = merged.body.odoKm;
  } // where it stood there

  merged.name = read.name || held?.name || null;
  merged.units = read.units || held?.units || { miles: false, fahrenheit: false, psi: false };
  return merged;
}

/** A car without where it is or goes: the sign-in does not say it, or no longer. */
export function placeless(car) {
  if (!car?.drive) return car;
  const { placeOdoKm: _odo, ...rest } = car;
  const { placeAt: _at, ...drive } = car.drive;

  return { ...rest, drive: { ...drive, place: null, to: null } };
}

/** A car last seen on the road, and asleep since: it stands, nobody knows where. */
export const stood = car => ({
  ...car,
  drive: { ...car.drive, gear: 'P', kmh: 0, place: null, placeAt: undefined, to: null, mins: null, pctThere: null },
});

/** Metres between two places, on a sphere: near enough for "at home". */
export function metresApart(one, two) {
  const rad = Math.PI / 180;
  const half = (two.lat - one.lat) * rad;
  const across = (two.lon - one.lon) * rad;

  const chord = Math.sin(half / 2) ** 2 + Math.cos(one.lat * rad) * Math.cos(two.lat * rad) * Math.sin(across / 2) ** 2;

  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(chord)));
}

export const HOME_M = 150;

/** Where the car is, without saying where: `{at: home | away | road | null, km}`. Null once the odometer has moved past
 *  the place known (Tesla's copy says the one and never the other). */
export function whereIs(car, home) {
  const place = car?.drive?.place;

  if (isDriving(car)) {
    return { at: 'road', km: place && home ? Math.round(metresApart(place, home) / 100) / 10 : null };
  }

  if (!place || movedSince(car)) return { at: null, km: null };
  if (!home) return { at: null, km: null, known: true };
  const metres = metresApart(place, home);

  return { at: metres <= HOME_M ? 'home' : 'away', km: Math.round(metres / 100) / 10 };
}

/** The odometer went on after the place was last said: the car has been driven since. */
export const movedSince = car =>
  car?.placeOdoKm != null && car.body?.odoKm != null && car.body.odoKm - car.placeOdoKm > 0.3;

// ---- what calls you ----------------------------------------------------------------------------------------------------
const kmSays = (km, units) =>
  `${Number((units?.miles ? km / KM : km).toFixed(km < 10 ? 1 : 0))} ${units?.miles ? 'mi' : 'km'}`;

const pctKm = car => (car.charge.rangeKm == null ? '' : ` · ${kmSays(car.charge.rangeKm, car.units)}`);

/** What is open or unlocked on a parked car with nobody in it, in words; null when nothing is, or it is not known. */
export function leftOpen(car) {
  const body = car?.body;

  if (!body || body.inside || isDriving(car)) return null;
  const words = [...(body.locked === false ? ['unlocked'] : []), ...body.open.map(what => `${what} open`)];

  return words.length ? words : null;
}

/** The alerts a reading brings: `was` the car before it, `car` after, `rules` the setup's, `marks` what was said already
 *  (it is changed here, and kept), `home` the place, `stoppedHere` when the board itself stopped the charge. */
export function carAlerts({ was, car, rules, marks, home, now, stoppedHere = 0, minute = 60_000 }) {
  const said = [];
  const name = car.name || 'The car';
  const { charge } = car;
  const before = was?.charge;

  if (charge && before && charge.at > before.at) {
    const took = isCharging(was) || charge.pct > before.pct;

    if (rules.done && charge.state === 'complete' && before.state !== 'complete' && took) {
      said.push({
        what: 'done',
        heading: `${name} · charged`,
        title: `${charge.pct}%${pctKm(car)}`,
        snippet: charge.addedKwh ? `+${charge.addedKwh} kWh` : 'at its limit',
      });
    }

    const stopped = ['stopped', 'nopower'].includes(charge.state) && isCharging(was);

    if (
      rules.stopped &&
      stopped &&
      charge.limit != null &&
      charge.pct < charge.limit &&
      now - stoppedHere > 15 * minute
    ) {
      said.push({
        what: 'stopped',
        heading: `${name} · charging stopped`,
        title: `At ${charge.pct}%, below the ${charge.limit}% limit`,
        snippet: charge.state === 'nopower' ? 'still plugged in, no power at the charger' : 'still plugged in',
      });
    }
  }

  if (charge) {
    if (charge.pct >= rules.lowAt + 2) marks.low = false; // charged past it: the next crossing is news

    if (charge.pct < rules.lowAt && !marks.low) {
      marks.low = true; // known from before it was asked for, or while it charges: said once all the same, or not at all

      if (rules.low && before && !isCharging(car)) {
        said.push({
          what: 'low',
          heading: `${name} · ${charge.pct}%`,
          title: `Under your ${rules.lowAt}%`,
          snippet: pctKm(car) ? `${pctKm(car).slice(3)} left` : 'plug it in',
        });
      }
    }
  }

  const open = leftOpen(car);
  const where = whereIs(car, home);

  if (!open) marks.openSince = marks.openSaid = 0;
  else if (!marks.openSince) marks.openSince = car.body.at;

  if (open && rules.open && where.at === 'away' && !marks.openSaid) {
    const mins = Math.round((now - marks.openSince) / minute); // a car asleep says nothing new: it is as it was left

    if (mins >= rules.openFor) {
      marks.openSaid = 1;

      said.push({
        what: 'open',
        heading: `${name} · ${car.body.locked === false ? 'unlocked' : 'left open'}`,
        title: `For ${mins} min, ${kmSays(where.km, car.units)} from home`,
        snippet: open.join(' · '),
      });
    }
  }

  return said;
}

// ---- the month's money --------------------------------------------------------------------------------------------------
// Tesla's prices, 2026: 500 reads a dollar, 1 000 commands, 50 wakes; $10 a month taken off the bill. What its copy costs
// is nowhere said, so it is counted as a read: the board may think it spent more than it did, never less.
export const PRICES = { read: 1 / 500, command: 1 / 1000, wake: 1 / 50 };

export const monthOf = now => new Date(now).toISOString().slice(0, 7);

const monthSpan = now => {
  const day = new Date(now);
  const from = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1);

  return [from, Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1)];
};

export const spentOf = meter =>
  Object.entries(PRICES).reduce((total, [kind, price]) => total + (meter?.[kind] || 0) * price, 0);

/** How long to hold a read for the month's budget: none while what was spent is under the month's own line — the budget
 *  by the days gone, a tenth of it ahead —, then till the line is there; Infinity once the budget is spent. */
export function paceWait(meter, budget, now) {
  const [from, to] = monthSpan(now);
  const next = spentOf(meter) + PRICES.read;

  if (next > budget + 1e-9) return Infinity;
  const line = ((now - from) / (to - from)) * budget + budget / 10;

  return next <= line ? 0 : Math.ceil(((next - line) / budget) * (to - from));
}

/** What the month comes to at the pace since its first call; null before a day of it. */
export function monthAhead(meter, now) {
  const [, to] = monthSpan(now);

  if (!meter?.from || now - meter.from < DAY_MS) return null;
  return (spentOf(meter) / (now - meter.from)) * (to - meter.from);
}
