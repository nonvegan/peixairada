// The car's days (2026-12-07): each reading's battery and what the car was doing, in the board's own database, for the
// curve, the drives and the charges of ⌥⌘H, and what this board asked of the car (2026-12-08): each command that went out,
// and what came of it. Beside what ⌥⌘H shows, a reading keeps what has a history of its own: the range, the charger's
// power, the tyres, the software. Never where the car was. Kept KEEP_DAYS, gone with a sign-out or another car.
import { dbOpen, dropValue, migrate, scrubDb, stmt } from '../db.mjs';
import { isCharging, isDriving } from './said.mjs';

const DAY_MS = 86_400_000;
const KEEP_DAYS = 365;
const GAP_MS = 3 * 3600_000; // two readings further apart say nothing of what was between: a charge is not carried over it
const HOLE_MS = 2 * 3600_000; // and the curve is dashed
const ROAD_MS = 3600_000; // on the road at a reading, and at the next within this: one drive
const LEAST_KM = 0.2; // less is a car moved over
const LOG_MAX = 200; // commands a page is given, the newest
const POINTS = 400; // a week of readings every two minutes is thinned to what a curve can show

const STEPS = [
  `CREATE TABLE car_reads (
    at INTEGER PRIMARY KEY,
    pct INTEGER NOT NULL,
    doing TEXT NOT NULL,
    added REAL,
    odo REAL,
    inside REAL,
    outside REAL
  ) WITHOUT ROWID`,
  `CREATE TABLE car_acts (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    what TEXT NOT NULL,
    value REAL,
    came TEXT NOT NULL,
    words TEXT,
    woke INTEGER NOT NULL
  )`,
  `ALTER TABLE car_reads ADD COLUMN range_km REAL;
   ALTER TABLE car_reads ADD COLUMN added_km REAL;
   ALTER TABLE car_reads ADD COLUMN kw REAL;
   ALTER TABLE car_reads ADD COLUMN tyre_fl REAL;
   ALTER TABLE car_reads ADD COLUMN tyre_fr REAL;
   ALTER TABLE car_reads ADD COLUMN tyre_rl REAL;
   ALTER TABLE car_reads ADD COLUMN tyre_rr REAL;
   ALTER TABLE car_reads ADD COLUMN version TEXT`,
];

export const initCarStore = () => migrate('car', STEPS);

export const doingOf = car => (isDriving(car) ? 'drive' : isCharging(car) ? 'charge' : '');

/** A reading kept, under its battery's own time: Tesla's copy read again is the same one. What stayed from a reading before
 *  it (`mergeCar`) is not this one's. */
export function noteRead(car, now = Date.now()) {
  if (!dbOpen() || !car.charge) return;
  const { charge } = car;
  const climate = car.climate?.tempAt == null ? car.climate : null;
  const tyres = (car.body?.tyresAt == null && car.body?.tyres) || [];

  stmt(
    `INSERT INTO car_reads (at, pct, doing, added, odo, inside, outside, range_km, added_km, kw, tyre_fl, tyre_fr, tyre_rl, tyre_rr, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (at) DO NOTHING`,
  ).run(
    charge.at,
    charge.pct,
    doingOf(car),
    charge.addedKwh ?? null,
    (car.body?.odoAt == null ? car.body?.odoKm : null) ?? null,
    climate?.inside ?? null,
    climate?.outside ?? null,
    charge.rangeKm ?? null,
    charge.addedKm ?? null,
    isCharging(car) ? (charge.kw ?? null) : null,
    ...[0, 1, 2, 3].map(tyre => tyres[tyre] ?? null),
    car.body?.version || null,
  );

  stmt('DELETE FROM car_reads WHERE at < ?').run(now - KEEP_DAYS * DAY_MS);
}

/** What the car took between two readings on: `{from, to, pctFrom, pctTo, kwh, kw}` a charge, kwh null for one seen only by
 *  what it left, kw the most it was seen to take — pure. */
export function chargesIn(rows) {
  const charges = [];
  let open = null;

  for (const [index, row] of rows.entries()) {
    const last = rows[index - 1];
    const near = last && row.at - last.at <= GAP_MS;

    if (open && (!near || (row.doing !== 'charge' && last.doing !== 'charge'))) open = null;

    if (row.doing === 'charge' || (near && last.doing === 'charge' && row.pct > last.pct)) {
      if (!open) {
        open = { from: row.at, to: row.at, pctFrom: row.pct, pctTo: row.pct, kwh: row.added, kw: null };
        charges.push(open);
      }

      open.to = row.at;
      open.pctTo = Math.max(open.pctTo, row.pct);
      if (row.added != null) open.kwh = Math.max(open.kwh ?? 0, row.added); // the car counts from the plug in
      if (row.kw > 0) open.kw = Math.max(open.kw ?? 0, row.kw);
    } else if (last && row.doing === '' && row.pct > last.pct + 1 && last.doing !== 'charge') {
      charges.push({ from: last.at, to: row.at, pctFrom: last.pct, pctTo: row.pct, kwh: null, kw: null });
    }
  }

  return charges.filter(charge => charge.pctTo > charge.pctFrom || charge.kwh > 0.1);
}

/** Each reading's odometer, or null. A car that charges stands: what it says at a charge's end it said at its beginning,
 *  when Tesla's copy may not have known yet. */
function odosOf(rows) {
  const odos = rows.map(row => row.odo ?? null);

  for (let index = rows.length - 2; index >= 0; index--) {
    const [row, next] = [rows[index], rows[index + 1]];
    const plugged = row.doing === 'charge' && next.doing === 'charge' && next.at - row.at <= ROAD_MS;

    if (plugged && odos[index + 1] != null && (next.added ?? 0) >= (row.added ?? 0)) odos[index] = odos[index + 1];
  }

  return odos;
}

/** Of the readings from one odometer to the next, both known and none seen on the road, the two it was driven between: where
 *  the battery lost the most. Returns the later one's index. */
function lostMost(rows, first, last) {
  const lost = index => {
    const [before, row] = [rows[index - 1], rows[index]];

    return before.range_km != null && row.range_km != null
      ? before.range_km - row.range_km
      : (before.pct - row.pct) * 4; // a percent is some four km
  };

  let most = last;

  for (let index = last - 1; index > first; index--) if (lost(index) > lost(most)) most = index;
  return most;
}

/** What the car drove: `{from, to, seen, on, km, pctFrom, pctTo, kwh}` a drive, by the odometer. `seen` on the road, from the
 *  first reading that did to the first one parked again; else it was driven some time between the two, once or more. `on`
 *  is the one it is still at. `perKm` is the battery's kWh in a km of range (`kwhPerKm`); kwh is null without it, or when
 *  what the car lost standing would be in it — pure. */
export function drivesIn(rows, perKm = null) {
  const odos = odosOf(rows);
  const drives = [];
  let open = null;
  let before = null; // the last reading that knew the odometer, its index

  const begin = (base, from, seen) => {
    open = {
      from,
      to: from,
      seen,
      on: false,
      km: 0,
      pctFrom: base.pct,
      pctTo: base.pct,
      had: base.range_km,
      has: base.range_km,
    };

    drives.push(open);
  };

  /** Where it has come to; at a charger already, what it took there is not what it had left. */
  const reach = row => {
    const least = row.doing === 'charge' ? Math.min : (_, now) => now;

    open.to = row.at;
    open.pctTo = least(open.pctTo, row.pct);
    open.has = row.range_km == null || open.had == null ? null : least(open.has ?? open.had, row.range_km);
  };

  for (const [index, row] of rows.entries()) {
    if (odos[index] == null) continue;
    const last = before;

    before = index;
    if (last == null) continue;
    const km = odos[index] - odos[last];
    const going = rows[last].doing === 'drive' && row.at - rows[last].at <= ROAD_MS;
    let end = row;

    if (!going) open = null;

    if (km > 0 && !open) {
      if (going) begin(rows[last], rows[last].at, true);
      else if (row.doing === 'drive') begin(rows[index - 1], row.at, true);
      else {
        const came = lostMost(rows, last, index);

        end = rows[came];
        begin(rows[came - 1], rows[came - 1].at, false);
      }
    }

    if (!open) continue;
    if (km > 0) open.km += km;
    reach(end);
    if (row.doing !== 'drive') open = null;
  }

  if (open && open.to === rows.at(-1).at) open.on = true;

  return drives
    .filter(drive => drive.km >= LEAST_KM)
    .map(({ had, has, ...drive }) => {
      const used = had == null || has == null || (!drive.seen && drive.to - drive.from > ROAD_MS) ? null : had - has;

      return {
        ...drive,
        km: Math.round(drive.km * 10) / 10,
        kwh: perKm && used > 0 ? Math.round(used * perKm * 100) / 100 : null,
      };
    });
}

/** The kWh in a km of the car's own range, by its biggest charge: the car says what it took in both. Null before one of
 *  some size, or with numbers no car has. */
function kwhPerKm() {
  const most = stmt(
    'SELECT added, added_km FROM car_reads WHERE added >= 4 AND added_km > 0 ORDER BY added DESC LIMIT 1',
  ).get();

  const perKm = most ? most.added / most.added_km : 0;

  return perKm > 0.08 && perKm < 0.6 ? perKm : null;
}

/** The last `days` as the page draws them: the points, the drives, the charges. */
export function carHistory(days, now = Date.now()) {
  const span = Math.min(Math.max(Number(days) || 1, 1), KEEP_DAYS) * DAY_MS;
  const from = now - span;

  if (!dbOpen()) return { from, to: now, points: [], charges: [], drives: [], km: null };

  // from the one before the span, as the curve comes in from somewhere — and, for what it drove, from the last one before it
  // that knew the odometer, parked
  const start = Math.min(
    stmt('SELECT MAX(at) AS at FROM car_reads WHERE at < ?').get(from).at ?? from,
    stmt("SELECT MAX(at) AS at FROM car_reads WHERE at < ? AND odo IS NOT NULL AND doing <> 'drive'").get(from).at ??
      from,
  );

  const all = stmt(
    'SELECT at, pct, doing, added, odo, range_km, kw FROM car_reads WHERE at >= ? AND at <= ? ORDER BY at',
  ).all(start, now);

  const first = all.findIndex(row => row.at >= from);
  const rows = first < 0 ? all.slice(-1) : all.slice(Math.max(0, first - 1));
  const every = Math.ceil(rows.length / POINTS);
  const hole = index => index > 0 && index < rows.length && rows[index].at - rows[index - 1].at > HOLE_MS;

  // thinned, never of a change: the first and last of each stretch stay, and what is either side of a hole
  const points = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row, index }) =>
        index % every === 0 ||
        index === rows.length - 1 ||
        row.doing !== rows[index - 1].doing ||
        row.doing !== rows[index + 1].doing ||
        hole(index) ||
        hole(index + 1),
    )
    .map(({ row, index }) => ({
      at: row.at,
      pct: row.pct,
      doing: row.doing,
      ...(row.range_km != null && { km: Math.round(row.range_km) }),
      ...(hole(index) && { gap: true }),
    }));

  const inSpan = one => one.to >= from;
  const drives = drivesIn(all, kwhPerKm()).filter(inSpan);

  return {
    from,
    to: now,
    points,
    charges: chargesIn(all).filter(inSpan),
    drives,
    km: all.some(row => row.odo != null)
      ? Math.round(drives.reduce((sum, drive) => sum + drive.km, 0) * 10) / 10
      : null,
  };
}

/** A command that went out: `came` done · refused (`words` why) · unsure, `woke` whether the car was asked up for it. */
export function noteAct({ at, what, value = null, came, words = null, woke }) {
  if (!dbOpen()) return;

  stmt('INSERT INTO car_acts (at, what, value, came, words, woke) VALUES (?, ?, ?, ?, ?, ?)').run(
    at,
    what,
    value,
    came,
    words,
    woke ? 1 : 0,
  );

  stmt('DELETE FROM car_acts WHERE at < ?').run(at - KEEP_DAYS * DAY_MS);
}

const actOut = ({ woke, ...act }) => ({ ...act, woke: !!woke });

/** The commands, the newest first. */
export const carLog = () => ({
  days: KEEP_DAYS,
  acts: dbOpen()
    ? stmt('SELECT id, at, what, value, came, words, woke FROM car_acts ORDER BY id DESC LIMIT ?')
        .all(LOG_MAX)
        .map(actOut)
    : [],
});

export function lastAct() {
  const act =
    dbOpen() && stmt('SELECT id, at, what, value, came, words, woke FROM car_acts ORDER BY id DESC LIMIT 1').get();

  return act ? actOut(act) : null;
}

/** All of it, off the disk too. */
export function forgetReads() {
  dropValue('car');
  if (!dbOpen()) return;
  stmt('DELETE FROM car_reads').run();
  stmt('DELETE FROM car_acts').run();
  scrubDb();
}
