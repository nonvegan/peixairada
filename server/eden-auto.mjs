// Book for me and Keep trying (2026-12-15): your desk booked without a press. Book for me (setup.eden.auto.on) books
// each office day the minute Eden opens it — `ahead` hours before the day (360: 15 days) — taking the first desk free
// of your ranked ones (setup.eden.auto.desks, else your usual ones), else any on your floor (`floor`). Keep trying
// (`watch`) watches a day none was free and books the first to free up, and on a day it had to settle switches you to a
// better one when it frees, by Eden's edit of the booking (`moveDesk`): never a day without a desk. A watch is also
// yours to start from the card, on any day shown, Book for me on or off.
//
// A day is booked by the board once: any day that had a desk of yours — the board's, yours, here or in Eden's own app,
// cancelled since or not — is never booked again by it (`seen`), and a day off (`off`) never. What it did is its log,
// with Undo for a booking; all of it kept in AUTO_FILE beside the state, past days dropped.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { STATE_FILE } from './env.mjs';
import { json } from './http.mjs';
import { privateDir } from './key.mjs';
import { dayKey } from './lunch.mjs';
import { nativeNotify } from './notify.mjs';
import { setup } from './setup.mjs';
import { broadcast } from './sse.mjs';
import { notificationsOn } from './state.mjs';
import {
  DATE_RE,
  OPS,
  bookDesk,
  cancelDesk,
  dayAgain,
  eden,
  edenAsk,
  edenOffice,
  edenSay,
  edenSummary,
  freeOn,
  moveDesk,
  myDeskOn,
  officeDays,
  officeDaysOf,
} from './eden.mjs';

const AUTO_FILE = join(dirname(STATE_FILE), 'eden-auto.json');

export const AUTO_MS = Number(process.env.EDEN_AUTO_MS || 10 * 60_000); // Book for me's look, and a far watch's
const WINDOW_H = 14 * 24; // how far ahead Eden books, when it says nothing
const NEAR_DAYS = 2; // a watch this close is looked at every tick; further out, every AUTO_MS
const LOG_MAX = 40;
const DESKS_MAX = 12;

const auto = {
  loaded: false,
  seen: new Set(), // days that had a desk of yours
  off: new Set(), // days you are not going
  booked: {}, // date → the reservation id the board made
  watch: {}, // date → {kind: 'desk' | 'better', by: 'you' | 'board', since, at}
  log: [], // [{at, date, what: 'book' | 'switch' | 'none' | 'fail' | 'undone', desk?, from?, id?, by, why?}]
  noted: {}, // date → the last none or fail logged, so each is said once
  passAt: 0,
  opened: null, // the newest day open at the last pass: a newer one is a pass at once
  busy: null,
};

/** The setup's auto, shaped: {on?: true, desks?: [id], floor?: true, watch?: true, tell?: 'each'} — or why not. */
export function cleanAuto(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'auto: expected {on?, desks?, floor?, watch?, tell?}' };
  }

  const out = {};

  if (input.on === true) out.on = true;

  if (Array.isArray(input.desks)) {
    const desks = [...new Set(input.desks.filter(id => typeof id === 'string' && id && id.length <= 300))];

    if (desks.length) out.desks = desks.slice(0, DESKS_MAX);
  }

  if (input.floor === true) out.floor = true;
  if (input.watch === true) out.watch = true;
  if (input.tell === 'each') out.tell = 'each';
  return { auto: Object.keys(out).length ? out : null };
}

const autoSet = () => setup.eden?.auto || {};

// ---- what it keeps --------------------------------------------------------------------------------------------------

function loadAuto() {
  if (auto.loaded) return;
  auto.loaded = true;
  let kept = null;

  try {
    kept = JSON.parse(readFileSync(AUTO_FILE, 'utf8'));
  } catch {
    // none kept, or not readable: nothing booked by the board yet
  }

  if (!kept || typeof kept !== 'object') return;
  const dates = value => (Array.isArray(value) ? value.filter(date => DATE_RE.test(date)) : []);

  auto.seen = new Set(dates(kept.seen));
  auto.off = new Set(dates(kept.off));
  auto.booked = kept.booked && typeof kept.booked === 'object' ? kept.booked : {};
  auto.watch = kept.watch && typeof kept.watch === 'object' ? kept.watch : {};
  auto.log = Array.isArray(kept.log) ? kept.log.slice(-LOG_MAX) : [];
  auto.noted = kept.noted && typeof kept.noted === 'object' ? kept.noted : {};
}

function saveAuto() {
  const kept = {
    seen: [...auto.seen],
    off: [...auto.off],
    booked: auto.booked,
    watch: auto.watch,
    log: auto.log,
    noted: auto.noted,
  };

  try {
    privateDir(dirname(AUTO_FILE));
    writeFileSync(`${AUTO_FILE}.tmp`, JSON.stringify(kept), { mode: 0o600 });
    renameSync(`${AUTO_FILE}.tmp`, AUTO_FILE);
  } catch (error) {
    console.error('[peixairada] eden: Book for me not kept —', error.message);
  }
}

/** Past days dropped: none of it is about them any more. The log keeps its last LOG_MAX. */
function prune(now) {
  const today = dayKey(now);

  for (const set of [auto.seen, auto.off]) for (const date of set) if (date < today) set.delete(date);

  for (const map of [auto.booked, auto.watch, auto.noted]) {
    for (const date of Object.keys(map)) if (date < today) delete map[date];
  }
}

/** Signed out, or another session: what the board did and watches was the last one's. */
export function autoForget() {
  Object.assign(auto, { seen: new Set(), off: new Set(), booked: {}, watch: {}, log: [], noted: {}, passAt: 0 });
  auto.opened = null;
  auto.loaded = true;
  rmSync(AUTO_FILE, { force: true });
}

// ---- which desk -----------------------------------------------------------------------------------------------------

/** Your desks by id, best first: the setup's, else your usual ones. */
const ranked = () => (autoSet().desks?.length ? autoSet().desks : eden.usual.map(entry => entry.id));

/** Every desk the board knows by id, with its name and floor: the map's, your usual ones', the free ones'. */
function deskBook() {
  const known = new Map();

  for (const floor of eden.floors) {
    for (const seat of floor.seats) known.set(seat.id, { id: seat.id, desk: seat.desk, floor: floor.name });
  }

  for (const entry of eden.usual) if (!known.has(entry.id)) known.set(entry.id, entry);

  for (const day of eden.days) {
    for (const desk of day.free) if (!known.has(desk.id)) known.set(desk.id, desk);
  }

  return known;
}

/** The floor whose desks follow yours (`floor`): your floor in Settings › Eden, else your first desk's. */
function fallbackFloor() {
  return setup.eden?.floor || deskBook().get(ranked()[0])?.floor || null;
}

/** A desk's place in your order: its index, past them all for one on your floor (`floor` on), else none (Infinity). */
function rankOf(desk) {
  const list = ranked();
  const at = list.indexOf(desk?.id);

  if (at >= 0) return at;
  return autoSet().floor && desk?.floor && desk.floor === fallbackFloor() ? list.length : Infinity;
}

/** The best of the desks free, or null. */
function choose(free) {
  const best = free
    .map(desk => ({ desk, rank: rankOf(desk) }))
    .filter(entry => Number.isFinite(entry.rank))
    .sort((left, right) => left.rank - right.rank)[0];

  return best?.desk || null;
}

// ---- when -----------------------------------------------------------------------------------------------------------

const aheadMs = office => (office.ahead ?? WINDOW_H) * 3_600_000;
const opensAt = (office, date) => new Date(`${date}T00:00:00`).getTime() - aheadMs(office);

/** The office days Eden has opened, from tomorrow: today is yours to book or not — Book for me turned on at noon
 *  books no desk for a day you may be at home. */
const openDays = (office, now) =>
  officeDays(officeDaysOf(office), now, 40).filter(date => date > dayKey(now) && opensAt(office, date) <= now);

/** The next office day to open, and when. */
function nextOpening(office, now) {
  const date = officeDays(officeDaysOf(office), now, 40).find(day => opensAt(office, day) > now);

  return date ? { date, at: opensAt(office, date) } : null;
}

// ---- what it says ---------------------------------------------------------------------------------------------------

function logIt(entry) {
  auto.log.push({ at: Date.now(), ...entry });
  if (auto.log.length > LOG_MAX) auto.log.splice(0, auto.log.length - LOG_MAX);
}

/** Said once a day, whatever it is: none free, Eden's refusal. */
function noteOnce(date, what, entry) {
  if (auto.noted[date] === what) return false;
  auto.noted[date] = what;
  logIt({ date, what, ...entry });
  return true;
}

const weekday = date => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric' });

/** A notification: each booking and switch when the setup says `tell: 'each'`; a day with none free always. */
function tell(lack, title, snippet, date) {
  if (!lack && autoSet().tell !== 'each') return;

  const evt = {
    kind: 'desk',
    sessionId: null,
    heading: 'Desk',
    title,
    snippet,
    ts: new Date().toISOString(),
    quiet: !notificationsOn,
    date,
  };

  broadcast('alert', evt);
  if (notificationsOn) nativeNotify(evt.heading, evt.title, evt.snippet);
}

// ---- the passes -----------------------------------------------------------------------------------------------------

/** A day the board books — Book for me's (`open`) or a watch's: the best desk free, else nothing (said once; with
 *  Keep trying, watched). On a desk below your first, Keep trying (or your own watch) looks for a better one. */
async function bookFor(office, date, by) {
  const free = await freeOn(office, date);
  const pick = choose(free);
  const watching = auto.watch[date];

  if (!pick) {
    if (by === 'open' && noteOnce(date, 'none', { by })) {
      const watch = !!autoSet().watch;

      if (watch && !watching) auto.watch[date] = { kind: 'desk', by: 'board', since: Date.now(), at: Date.now() };

      tell(
        true,
        `No desk for ${weekday(date)}`,
        watch ? 'None of yours free — watching for one' : 'None of yours free',
        date,
      );
    }

    return null;
  }

  const out = await bookDesk(pick, date);

  if (!out || out.failure) {
    noteOnce(date, 'fail', { by, desk: pick.desk, why: out?.message || 'Eden did not book it' });
    return null;
  }

  auto.seen.add(date);
  auto.booked[date] = out.returns?.reservation?.id || null;
  delete auto.noted[date];
  logIt({ date, what: 'book', desk: pick.desk, floor: pick.floor || null, id: auto.booked[date], by });

  if (rankOf(pick) > 0 && (autoSet().watch || watching?.by === 'you')) {
    auto.watch[date] = {
      kind: 'better',
      by: watching?.by || 'board',
      since: watching?.since || Date.now(),
      at: Date.now(),
    };
  } else delete auto.watch[date];

  tell(
    false,
    `${pick.desk} is yours on ${weekday(date)}`,
    by === 'watch' ? 'It freed up — booked' : 'Booked as Eden opened the day',
    date,
  );

  await dayAgain(date);
  return pick;
}

/** Book for me: your bookings ahead (one ask), then each open office day that never had a desk of yours. */
async function bookPass(office, open) {
  const rows =
    (
      await edenAsk('CustomerColaReservationsHistoryQuery', OPS.history, {
        offset: 0,
        limit: 50,
        past: false,
        upcoming: true,
      })
    ).cola?.reservation_history?.edges?.map(edge => edge.node) || [];

  // a desk of yours that day, in any office, let go since or not
  for (const row of rows) {
    const at = Date.parse(String(row?.start_at || '')); // its offset kept: the day here, not UTC's
    const date = Number.isFinite(at) ? dayKey(at) : '';

    if (row?.location?.location_type === 'desk' && DATE_RE.test(date)) auto.seen.add(date);
  }

  for (const day of eden.days) if (day.mine) auto.seen.add(day.date);

  // a day watched is Keep trying's: it books it when one frees, and says so
  for (const date of open) {
    if (!auto.seen.has(date) && !auto.off.has(date) && !auto.watch[date]) await bookFor(office, date, 'open');
  }
}

/** Keep trying: each day watched, near ones every tick, far ones every AUTO_MS. */
async function watchPass(office, now) {
  const near = dayKey(now + NEAR_DAYS * 86_400_000);

  for (const [date, entry] of Object.entries(auto.watch)) {
    if (date > near && now - (entry.at || 0) < AUTO_MS) continue;
    entry.at = now;
    const mine = await myDeskOn(office, date);

    if (!mine) {
      if (entry.kind === 'better') {
        delete auto.watch[date];
      } // let go meanwhile: nothing to better
      else await bookFor(office, date, 'watch');
      continue;
    }

    auto.seen.add(date);
    const have = rankOf({ id: mine.seat, floor: mine.floor });

    if (have === 0) {
      delete auto.watch[date];
      continue;
    }

    entry.kind = 'better';
    const better = choose((await freeOn(office, date)).filter(desk => rankOf(desk) < have));

    if (!better) continue;
    const out = await moveDesk(mine.id, better);
    const after = await myDeskOn(office, date);

    if (!out || out.failure || after?.seat !== better.id) {
      noteOnce(date, 'fail', { by: 'watch', desk: better.desk, why: out?.message || 'Eden did not move it' });
      continue;
    }

    logIt({ date, what: 'switch', desk: better.desk, floor: better.floor || null, from: mine.desk, by: 'watch' });
    if (rankOf(better) === 0) delete auto.watch[date];
    tell(false, `${better.desk} is yours on ${weekday(date)}`, `It freed up — switched from ${mine.desk}`, date);
    await dayAgain(date);
  }
}

/** On edenTick, never beside a look: Book for me when due — every AUTO_MS, and at once when Eden opens another day —
 *  and the watches. */
export function autoTick(now = Date.now()) {
  if (auto.busy || !eden.me || eden.signedOut) return auto.busy;
  const office = edenOffice();

  if (!office) return null;
  loadAuto();
  prune(now);

  const open = openDays(office, now);
  const newest = open.at(-1) || null;
  const pass = !!autoSet().on && (now - auto.passAt >= AUTO_MS || newest !== auto.opened);

  if (!pass && !Object.keys(auto.watch).length) return null;

  auto.busy = (async () => {
    try {
      if (pass) {
        auto.passAt = now;
        auto.opened = newest;
        await bookPass(office, open);
      }

      if (Object.keys(auto.watch).length) await watchPass(office, now);
    } catch (error) {
      if (!error.signedOut && !error.quiet) console.error('[peixairada] eden: Book for me —', error.message);
    } finally {
      auto.busy = null;
      saveAuto();
      edenSay();
    }
  })();

  return auto.busy;
}

/** What a route waits for: a booking of the board's under way. */
export const autoIdle = () => auto.busy;

/** A day booked or let go from the card: it had a desk of yours. Let go, no watch keeps it either; booked, you are
 *  going after all. */
export function autoNote(date, { letGo = false } = {}) {
  loadAuto();
  auto.seen.add(date);
  if (letGo) delete auto.watch[date];
  else auto.off.delete(date);
  saveAuto();
}

/** A day you said you are not going: no reminder for it either. */
export function notGoing(date) {
  loadAuto();
  return auto.off.has(date);
}

/** The setup's auto changed: turned on, or other desks — a pass at the next tick. */
export function autoSetupChanged(before, now) {
  if (now?.on) auto.passAt = 0;

  if (before?.watch && !now?.watch) {
    for (const [date, entry] of Object.entries(auto.watch)) if (entry.by === 'board') delete auto.watch[date];
  }
}

// ---- what the page gets, and its acts -------------------------------------------------------------------------------

export function autoSummary() {
  loadAuto();
  const office = edenOffice();
  const set = autoSet();
  const known = deskBook();

  return {
    on: !!set.on,
    watch: !!set.watch,
    floor: !!set.floor,
    tell: set.tell || 'lack',
    mine: !!set.desks?.length, // your order, not the usual one
    desks: ranked().map(id => known.get(id) || { id, desk: 'a desk', floor: null }),
    floorName: fallbackFloor(),
    ahead: office ? aheadMs(office) / 3_600_000 : null,
    next: office ? nextOpening(office, Date.now()) : null,
    log: auto.log, // the panel lists them all, LOG_MAX at most
    watching: Object.fromEntries(Object.entries(auto.watch).map(([date, entry]) => [date, entry.kind])),
    off: [...auto.off].sort(),
    booked: auto.booked,
    busy: !!auto.busy,
  };
}

/** POST /api/eden {act: undo {id} | off {date, on} | watch {date, on}}. */
export async function autoRoute(res, body) {
  loadAuto();
  const office = edenOffice();

  if (body.act === 'undo') {
    const date = Object.keys(auto.booked).find(day => auto.booked[day] && auto.booked[day] === body.id);

    if (!date || typeof body.id !== 'string') return json(res, 404, { error: 'not a booking the board made' });
    const out = await cancelDesk(body.id);

    if (!out || out.failure) return json(res, 409, { error: out?.message || 'Eden did not cancel it' });
    delete auto.booked[date];
    delete auto.watch[date];
    logIt({ date, what: 'undone', by: 'you' });
    saveAuto();
    await dayAgain(date);
    return json(res, 200, edenSummary());
  }

  const date = body.date;
  const days = office ? officeDays(officeDaysOf(office), Date.now(), 40) : [];

  if (!DATE_RE.test(date || '') || !days.includes(date)) return json(res, 400, { error: 'not an office day ahead' });

  // Not going: the day off — and with `cancel`, your desk that day let go first (the card's, as Cancel's)
  if (body.act === 'off') {
    if (body.on && body.cancel != null) {
      const mine = eden.days.find(day => day.date === date)?.mine;

      if (!mine || mine.id !== body.cancel) return json(res, 404, { error: 'not a desk of yours the board shows' });
      const out = await cancelDesk(mine.id);

      if (!out || out.failure) return json(res, 409, { error: out?.message || 'Eden did not cancel it' });
      auto.seen.add(date);
      delete auto.booked[date];
    }

    if (body.on) {
      auto.off.add(date);
      delete auto.watch[date];
    } else auto.off.delete(date);
    saveAuto();
    if (body.cancel != null) await dayAgain(date);
    edenSay();
    return json(res, 200, edenSummary());
  }

  // watch: your own, Book for me or not — a desk on a day with none, a better one on a day with one
  if (!body.on) {
    delete auto.watch[date];
  } else {
    const mine = eden.days.find(day => day.date === date)?.mine;

    auto.off.delete(date);
    auto.watch[date] = { kind: mine ? 'better' : 'desk', by: 'you', since: Date.now(), at: 0 };
  }

  saveAuto();
  edenSay();
  if (body.on) await autoTick(); // looked at now: what it finds is in the answer
  return json(res, 200, edenSummary());
}
