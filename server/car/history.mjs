// The car's days (2026-12-07): each reading's battery and what the car was doing, in the board's own database, for the
// curve and the sums of ⌥⌘H. Never where the car was. Kept KEEP_DAYS, gone with a sign-out or another car.
import { dbOpen, dropValue, migrate, scrubDb, stmt } from '../db.mjs';
import { isCharging, isDriving } from './said.mjs';

const DAY_MS = 86_400_000;
const KEEP_DAYS = 40;
const GAP_MS = 3 * 3600_000; // two readings further apart say nothing of what was between: a charge is not carried over it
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
];

export const initCarStore = () => migrate('car', STEPS);

export const doingOf = car => (isDriving(car) ? 'drive' : isCharging(car) ? 'charge' : '');

/** A reading kept, under its battery's own time: Tesla's copy read again is the same one. */
export function noteRead(car, now = Date.now()) {
  if (!dbOpen() || !car.charge) return;
  const { charge, climate, body } = car;

  stmt(
    'INSERT INTO car_reads (at, pct, doing, added, odo, inside, outside) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (at) DO NOTHING',
  ).run(
    charge.at,
    charge.pct,
    doingOf(car),
    charge.addedKwh ?? null,
    body?.odoKm ?? null,
    climate?.inside ?? null,
    climate?.outside ?? null,
  );

  stmt('DELETE FROM car_reads WHERE at < ?').run(now - KEEP_DAYS * DAY_MS);
}

/** What the car took and did between two readings on: `{from, to, pctFrom, pctTo, kwh}` a charge, kwh null for one seen
 *  only by what it left — pure. */
export function chargesIn(rows) {
  const charges = [];
  let open = null;

  for (const [index, row] of rows.entries()) {
    const last = rows[index - 1];
    const near = last && row.at - last.at <= GAP_MS;

    if (open && (!near || (row.doing !== 'charge' && last.doing !== 'charge'))) open = null;

    if (row.doing === 'charge' || (near && last.doing === 'charge' && row.pct > last.pct)) {
      if (!open) {
        open = { from: row.at, to: row.at, pctFrom: row.pct, pctTo: row.pct, kwh: row.added };
        charges.push(open);
      }

      open.to = row.at;
      open.pctTo = Math.max(open.pctTo, row.pct);
      if (row.added != null) open.kwh = Math.max(open.kwh ?? 0, row.added); // the car counts from the plug in
    } else if (last && row.doing === '' && row.pct > last.pct + 1 && last.doing !== 'charge') {
      charges.push({ from: last.at, to: row.at, pctFrom: last.pct, pctTo: row.pct, kwh: null });
    }
  }

  return charges.filter(charge => charge.pctTo > charge.pctFrom || charge.kwh > 0.1);
}

/** The last `days` as the page draws them: the points, the charges, the km driven. */
export function carHistory(days, now = Date.now()) {
  const span = Math.min(Math.max(Number(days) || 1, 1), KEEP_DAYS) * DAY_MS;
  const from = now - span;

  if (!dbOpen()) return { from, to: now, points: [], charges: [], km: null };

  const rows = stmt('SELECT at, pct, doing, added, odo FROM car_reads WHERE at >= ? AND at <= ? ORDER BY at').all(
    from,
    now,
  );

  // the one before the span: the curve comes in from somewhere
  const before = stmt('SELECT at, pct, doing, added, odo FROM car_reads WHERE at < ? ORDER BY at DESC LIMIT 1').get(
    from,
  );

  const every = Math.ceil(rows.length / POINTS);

  // thinned, never of a change: the first and last of each stretch stay
  const points = rows.filter(
    (row, index) => index % every === 0 || index === rows.length - 1 || row.doing !== rows[index - 1].doing,
  );

  const odos = rows.map(row => row.odo).filter(odo => odo != null);

  return {
    from,
    to: now,
    points: [...(before ? [before] : []), ...points].map(({ at, pct, doing }) => ({ at, pct, doing })),
    charges: chargesIn(rows),
    km: odos.length > 1 ? Math.max(0, Math.round(odos.at(-1) - odos[0])) : null,
  };
}

/** All of it, off the disk too. */
export function forgetReads() {
  dropValue('car');
  if (!dbOpen()) return;
  stmt('DELETE FROM car_reads').run();
  scrubDb();
}
