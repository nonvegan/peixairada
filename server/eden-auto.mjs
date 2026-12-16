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
//
// A day off in BambooHR (2026-12-15; server/bamboo.mjs) wants no desk either: none booked, watched or asked for
// (`offWhy`). It is never mixed with `off`, which is yours: one gone leaves the other. "I'm coming in" (`going`) puts a
// desk back on such a day. A desk you have on one is asked about — Keep, or let go — or let go by itself when the
// setup's bamboo.desks says `go`; let go that way it is remembered (`freed`), so a day off that is cancelled can say so
// and find you a desk again, with a press: `seen` still holds, and Eden's history would fill it again anyway.
//
// A pass, a press and a look go one after another (`edenInLine`). What you say about a day is put down before the wait
// (`autoSaid`), and every booking or letting go of the board's own is checked against it, and BambooHR, right before.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { awayAll, awayFact, awayFresh, awayKnown, awayMark, awayOn, awayRead, awayTold } from './bamboo.mjs';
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
  dayDone,
  eden,
  edenAsk,
  edenInLine,
  edenOffice,
  edenSay,
  edenSummary,
  freeOn,
  pickOf,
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
  going: new Set(), // days off in BambooHR you are coming in on
  bare: new Set(), // days off seen without a desk of yours: one there later is yours on purpose
  kept: {}, // date → the reservation id of a desk kept on a day off: still off, the desk asked about no more
  freed: {}, // date → {id, seat, desk, floor, at}: the desk let go for a day off
  known: {}, // date → when the board first had it as a day off: a day read before says nothing of it
  who: null, // whose days off those five are about
  me: null, // whose desks all of this is about, as Eden knows you
  stop: new Set(), // days a press says no desk for, still waiting its turn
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
  auto.going = new Set(dates(kept.going));
  auto.bare = new Set(dates(kept.bare));
  auto.kept = kept.kept && typeof kept.kept === 'object' ? kept.kept : {};
  auto.freed = kept.freed && typeof kept.freed === 'object' ? kept.freed : {};
  auto.known = kept.known && typeof kept.known === 'object' ? kept.known : {};
  auto.who = typeof kept.who === 'string' ? kept.who : null;
  auto.me = typeof kept.me === 'string' ? kept.me : null;
  auto.booked = kept.booked && typeof kept.booked === 'object' ? kept.booked : {};
  auto.watch = kept.watch && typeof kept.watch === 'object' ? kept.watch : {};
  auto.log = Array.isArray(kept.log) ? kept.log.slice(-LOG_MAX) : [];
  auto.noted = kept.noted && typeof kept.noted === 'object' ? kept.noted : {};
}

function saveAuto() {
  const kept = {
    seen: [...auto.seen],
    off: [...auto.off],
    going: [...auto.going],
    bare: [...auto.bare],
    kept: auto.kept,
    freed: auto.freed,
    known: auto.known,
    who: auto.who,
    me: auto.me,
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

  for (const set of [auto.seen, auto.off, auto.going, auto.bare]) {
    for (const date of set) if (date < today) set.delete(date);
  }

  for (const map of [auto.booked, auto.watch, auto.noted, auto.kept, auto.freed, auto.known]) {
    for (const date of Object.keys(map)) if (date < today) delete map[date];
  }
}

/** Whose days off BambooHR now gives: what you said about the last one's is nothing to these. */
export function autoAway(who) {
  loadAuto();
  if (auto.who === who) return;

  if (auto.who) {
    Object.assign(auto, { going: new Set(), bare: new Set(), kept: {}, freed: {}, known: {}, who });
    saveAuto();
  }

  auto.who = who;
}

/** Whose desks Eden now gives: another's, and what the board did and watches is not theirs. A new session of yours
 *  leaves it all as it is. */
export function autoMine(id) {
  loadAuto();
  if (auto.me && auto.me !== id) autoForget();
  auto.me = id;
}

/** Signed out, or someone else: what the board did and watches was the last one's. */
export function autoForget() {
  auto.me = null;
  Object.assign(auto, { seen: new Set(), off: new Set(), booked: {}, watch: {}, log: [], noted: {}, passAt: 0 });
  Object.assign(auto, { going: new Set(), bare: new Set(), kept: {}, freed: {}, known: {} });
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

// ---- days off --------------------------------------------------------------------------------------------------------

/** Why a day wants no desk: `off`, you are not going; `leave` or `holiday`, BambooHR's, unless you said you are coming
 *  in — else null. */
export function offWhy(date) {
  loadAuto();
  if (auto.off.has(date)) return 'off';
  return auto.going.has(date) ? null : awayOn(date);
}

/** Asked again right before Eden is: a day off approved while the board looked for a desk books none, nor does what you
 *  switched off meanwhile. Not known, as BambooHR does not answer, is no: the next pass asks again. */
const stillGoing = async (office, date, by) =>
  (await awayRead()) &&
  edenOffice()?.id === office.id &&
  !offWhy(date) &&
  !auto.stop.has(date) &&
  (by === 'watch' ? !!auto.watch[date] : !!autoSet().on);

/** Your desks on days you are off, that could be let go and that you have not said to keep. */
const clashes = () =>
  eden.days.filter(day => day.mine?.canCancel && offWhy(day.date) === 'leave' && auto.kept[day.date] !== day.mine.id);

const deskRule = () => setup.bamboo?.desks || 'ask';

/** What the days shown say of your days off: a desk that came to a day off after the board saw none there is yours on
 *  purpose; a day off no more has nothing to remember, but the desk let go for it. A day off the setup does nothing about
 *  is one still, and what you said of it holds. */
function noteAway() {
  if (!awayTold()) return false; // not known which are: nothing to conclude
  const now = () => JSON.stringify([[...auto.going], [...auto.bare], auto.kept, Object.keys(auto.freed), auto.known]);
  const was = now();

  for (const day of eden.days) {
    const { date } = day;
    const away = !!awayOn(date);

    if (!awayFact(date)) {
      auto.going.delete(date);
      auto.bare.delete(date);
      delete auto.known[date];
    } else auto.known[date] ||= Date.now();

    if (!away) auto.bare.delete(date);
    else if (!day.mine) {
      if (day.at > auto.known[date]) auto.bare.add(date); // a day read before it was off may have had one since
    } else if (auto.bare.delete(date)) auto.going.add(date);

    // another desk is asked about anew
    if (!awayFact(date) || day.mine?.id !== auto.kept[date]) delete auto.kept[date];
    if (day.mine) delete auto.freed[date]; // a desk there again, whoever booked it
  }

  return was !== now();
}

/** A booking let go, for sure: an answer lost on the way is looked for among your desks. Eden's answer. */
async function letGo(office, date, id) {
  try {
    return await cancelDesk(id);
  } catch (error) {
    if (error.signedOut || error.quiet || (await myDeskOn(office, date))?.id === id) throw error;
    return { failure: false };
  }
}

const MOVED = 'the BambooHR session changed meanwhile';

/** Are the days off still those of `on`: {who, mark}, the employee shown and the sign-in they were read with? Both: a new
 *  sign-in is there before it is known whose it is. */
const awayIs = on => auto.who === on.who && awayMark() === on.mark;

/** Your desk on a day off let go: the booking Eden has for that day now must still be the one shown, and the day off one
 *  still. Remembered, for a day off that is cancelled. Says why not, or null when it is let go; the board's own (`by`) is
 *  false when there is nothing to let go any more, or you kept it meanwhile. `on`: whose days off all of the press or
 *  the pass is about (`awayIs`) — another's by the time it is this desk's turn, and it is not let go. */
async function freeDesk(office, date, id, by, on) {
  const mine = await myDeskOn(office, date);
  const fresh = await awayFresh(); // last: a day off cancelled while Eden was asked, or perhaps, is in it

  // nothing is waited for from here till Eden is asked
  if (by === 'board' && !(fresh && awayIs(on) && mine?.id === id && toFree(date, id))) return false;
  if (!awayIs(on)) return MOVED;
  if (!mine) return dayAgain(date).then(() => null); // gone already: nothing to let go
  if (mine.id !== id) return dayAgain(date).then(() => `${mine.desk} is another booking now`);
  if (offWhy(date) !== 'leave') return 'not a day off any more';
  if (!mine.canCancel) return 'Eden does not let it go';
  const { who } = auto;
  const out = await letGo(office, date, id);

  if (!out || out.failure) return out?.message || 'Eden did not cancel it';

  if (auto.who === who) {
    auto.freed[date] = { id, seat: mine.seat, desk: mine.desk, floor: mine.floor, at: Date.now() };
    auto.bare.add(date);
  }

  auto.seen.add(date);
  delete auto.booked[date];
  delete auto.watch[date];
  logIt({ date, what: 'freed', desk: mine.desk, by });
  saveAuto();
  await dayDone(date, null);
  return null;
}

/** May the board let this desk go unasked: the setup still says so, the day is off to its last hour, you kept neither. */
const toFree = (date, id) => deskRule() === 'go' && offWhy(date) === 'leave' && awayAll(date) && auto.kept[date] !== id;

/** The desks the board is to let go: the bookings as shown. One Eden kept once is the card's to ask about. */
const freeable = () =>
  clashes()
    .filter(day => auto.noted[day.date] !== 'kept' && toFree(day.date, day.mine.id))
    .map(day => ({ date: day.date, id: day.mine.id, desk: day.mine.desk }));

/** The setup's `go`: every desk on a day off let go, once your days off are fresh from BambooHR. One Eden keeps is said
 *  once, and is then the card's to ask about. */
async function freePass(office) {
  const todo = freeable();

  const on = { who: auto.who, mark: awayMark() };

  if (!todo.length || !(await awayFresh())) return;
  const gone = [];

  for (const { date, id, desk } of todo) {
    const why = await freeDesk(office, date, id, 'board', on);

    if (why) noteOnce(date, 'kept', { desk, why });
    else if (why === null) gone.push(`${desk}, ${weekday(date)}`);
  }

  if (gone.length) {
    tell(
      true,
      gone.length === 1 ? 'A desk let go' : `${gone.length} desks let go`,
      `You’re off: ${gone.join(' · ')}`,
      null,
    );
  }
}

/** The desk a day could have again: the one let go if it is free, else the best of yours, else your usual. */
function deskAgain(date, free) {
  const usual = pickOf({ free }, null)?.id;

  return free.find(desk => desk.id === auto.freed[date]?.seat) || choose(free) || free.find(desk => desk.id === usual);
}

/** The days whose desk was let go for a day off that is no more: which desk each could have. */
const daysBack = () =>
  eden.days
    .filter(day => awayTold() && auto.freed[day.date] && !day.mine && !awayFact(day.date) && !auto.off.has(day.date))
    .map(day => {
      const again = deskAgain(day.date, day.free || []);

      return { date: day.date, desk: auto.freed[day.date].desk, again: again && { id: again.id, desk: again.desk } };
    });

/** Your days off changed: Book for me looks again at the next tick. */
export function autoAgain() {
  auto.passAt = 0;
}

// ---- the passes -----------------------------------------------------------------------------------------------------

/** A day the board books — Book for me's (`open`) or a watch's: the best desk free, else nothing (said once; with
 *  Keep trying, watched). On a desk below your first, Keep trying (or your own watch) looks for a better one. */
async function bookFor(office, date, by) {
  const free = await freeOn(office, date);
  const pick = choose(free);

  if (!(await stillGoing(office, date, by))) return null;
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

  saveAuto();
  await dayDone(date, bookedMine(out, pick));
  return pick;
}

/** A booking just made, as a day shows yours. */
const bookedMine = (out, desk) => ({
  id: out.returns?.reservation?.id || null,
  seat: desk.id,
  desk: desk.desk,
  floor: desk.floor || null,
  canCancel: true,
});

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
    if (!auto.seen.has(date) && !offWhy(date) && !auto.watch[date]) await bookFor(office, date, 'open');
  }
}

/** Keep trying: each day watched, near ones every tick, far ones every AUTO_MS. */
async function watchPass(office, now) {
  const near = dayKey(now + NEAR_DAYS * 86_400_000);

  for (const [date, entry] of Object.entries(auto.watch)) {
    if (date > near && now - (entry.at || 0) < AUTO_MS) continue;
    if (!auto.watch[date]) continue; // stopped while this pass was on another day
    if (offWhy(date)) continue; // a day off: the watch waits, should you come in after all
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

    if (!better || !(await stillGoing(office, date, 'watch'))) continue;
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

/** What a pass has to do now, as the work itself; null when nothing. */
function autoDue(now) {
  if (!eden.me || eden.signedOut || !edenOffice()) return null;
  loadAuto();
  prune(now);
  if (!awayKnown()) return null; // your days off first: a moment, at a start
  const moved = noteAway();
  const newest = openDays(edenOffice(), now).at(-1) || null;
  const due = now - auto.passAt >= AUTO_MS;
  const pass = !!autoSet().on && (due || newest !== auto.opened);
  const free = due && freeable().length > 0;

  if (!pass && !free && !Object.keys(auto.watch).length) {
    if (moved) saveAuto();
    return null;
  }

  if (pass || free) auto.passAt = now;
  if (pass) auto.opened = newest;

  return async () => {
    const office = edenOffice(); // as it is once this is its turn

    if (!office || !eden.me || eden.signedOut) return;

    try {
      if (free) await freePass(office);
      if (pass) await bookPass(office, openDays(office, now));
      if (Object.keys(auto.watch).length) await watchPass(office, now);
    } catch (error) {
      if (!error.signedOut && !error.quiet) console.error('[peixairada] eden: Book for me —', error.message);
    } finally {
      saveAuto();
    }
  };
}

/** On edenTick, never beside a look: Book for me when due — every AUTO_MS, and at once when Eden opens another day —
 *  and the watches. */
export function autoTick(now = Date.now()) {
  if (auto.busy) return auto.busy;
  const work = autoDue(now);

  if (!work) return null;

  auto.busy = edenInLine(work).finally(() => {
    auto.busy = null;
    edenSay();
  });

  return auto.busy;
}

/** A day booked or let go from the card: it had a desk of yours. Let go, no watch keeps it either; booked, you are
 *  going after all. */
export function autoNote(date, { letGo = false } = {}) {
  loadAuto();
  auto.seen.add(date);
  delete auto.freed[date]; // yours to say, whichever it was

  if (letGo) delete auto.watch[date];
  else coming(date);
  saveAuto();
}

/** You are going that day after all: your Not going off it, and a day off in BambooHR no reason against a desk. */
function coming(date) {
  auto.off.delete(date);
  delete auto.kept[date];
  if (awayOn(date)) auto.going.add(date);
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
    who: auto.who, // whose days off: a press says it back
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
    resting: Object.keys(auto.watch).filter(offWhy), // watched again should you come in
    off: [...auto.off].sort(),
    // days off in BambooHR (2026-12-15): the days shown that are one, the ones you are coming in on, the desks you still
    // have on them (none of them asked about when the setup keeps them), the ones let go for a day off that is no more
    away: Object.fromEntries(eden.days.map(day => [day.date, awayOn(day.date)]).filter(([, why]) => why)),
    going: [...auto.going].filter(awayOn).sort(),
    kept: Object.keys(auto.kept).filter(awayOn).sort(),
    clash:
      deskRule() === 'keep' ? [] : clashes().map(day => ({ date: day.date, id: day.mine.id, desk: day.mine.desk })),
    back: daysBack(),
    booked: auto.booked,
    busy: !!auto.busy,
  };
}

const daysIn = body =>
  Array.isArray(body.days)
    ? body.days.filter(entry => typeof entry?.date === 'string' && DATE_RE.test(entry.date)).slice(0, 40)
    : [];

/** What a press says of a day, put down before it waits its turn: a pass under way looks here right before it lets a desk
 *  go or books one. */
export function autoSaid(body) {
  loadAuto();

  const shown = eden.days.some(day => day.date === body.date);

  if (shown && (body.act === 'off' ? body.on : body.act === 'watch' && !body.on)) auto.stop.add(body.date);

  if (body.act === 'off' && body.on === false && shown) coming(body.date);
  else if (body.act === 'keep') for (const { date, id } of daysIn(body)) keepDesk(date, id);
  else return;
  saveAuto();
}

/** The press had its turn: what it says is in the rest by now. */
export const autoHeard = body => auto.stop.delete(body.date);

/** The desk you have on a day off kept, you still off; false when it is there no more. */
function keepDesk(date, id) {
  const mine = eden.days.find(day => day.date === date)?.mine;

  if (!mine || (id && id !== mine.id)) return false;
  if (awayOn(date)) auto.kept[date] = mine.id;
  return true;
}

/** The desk the card offered, booked again for a day off that is no more: why not, or null. */
async function bookAgain(office, date, seat) {
  const day = eden.days.find(entry => entry.date === date);

  const offer = auto.freed[date];

  if (!offer || day?.mine) return 'booked already, or no longer offered';
  const desk = (await freeOn(office, date)).find(one => one.id === seat); // not another that happens to be free now

  await awayFresh();
  if (auto.freed[date] !== offer || !awayTold()) return 'no longer offered'; // another's days off by now, or none known
  if (offWhy(date)) return 'a day off again';

  const out = desk && (await bookDesk(desk, date));

  if (!out || out.failure) {
    await dayAgain(date);
    return out?.message || 'no longer free. Pick another desk';
  }

  delete auto.freed[date];
  auto.booked[date] = out.returns?.reservation?.id || null;
  logIt({ date, what: 'book', desk: desk.desk, floor: desk.floor || null, id: auto.booked[date], by: 'back' });
  saveAuto();
  await dayDone(date, bookedMine(out, desk));
  return null;
}

/** Your desks and your days off: `keep` them, let them go (`free`), find one again for a day off that is no more
 *  (`again`, the very desk offered), or leave those days without (`leave`). Each day on its own: one Eden refuses, or
 *  says nothing about, leaves the others done. */
async function awayRoute(res, body, office, on) {
  const days = daysIn(body);

  if (!office || !days.length) return json(res, 400, { error: 'expected {days: [{date, id?, desk?}]}' });
  const not = []; // [{date, desk, why}]

  for (const { date, id, desk: seat } of days) {
    const day = eden.days.find(entry => entry.date === date);

    const desk = day?.mine?.desk || day?.free?.find(one => one.id === seat)?.desk || auto.freed[date]?.desk || null;

    let why = null;

    try {
      if (!awayIs(on)) why = MOVED;
      else if (body.act === 'keep') why = keepDesk(date, id) ? null : 'not yours any more';
      else if (body.act === 'leave') delete auto.freed[date];
      else if (body.act === 'again') why = await bookAgain(office, date, seat);
      else if (day?.mine?.id !== id) why = 'not a desk of yours the board shows';
      else why = await freeDesk(office, date, id, 'you', on);
    } catch (error) {
      // asked, and not known whether it was done; signed out, the days after it are answered the same
      why = error.signedOut ? 'Eden signed the board out' : `${error.message}. Check it in Eden`;
    }

    if (why) not.push({ date, desk, why });
  }

  saveAuto();
  edenSay();
  const summary = edenSummary();

  if (!not.length) return json(res, 200, summary);
  const said = not.map(entry => `${entry.desk || 'The desk'} on ${weekday(entry.date)}: ${entry.why}`).join(' · ');

  return json(res, 409, { error: said, eden: summary });
}

/** POST /api/eden {act: undo {id} | off {date, on} | watch {date, on} | keep, free, again, leave {days}}; `on`, whose
 *  days off it was pressed on (`awayIs`). */
export async function autoRoute(res, body, on) {
  loadAuto();
  const office = edenOffice();

  if (['keep', 'free', 'again', 'leave'].includes(body.act)) return awayRoute(res, body, office, on);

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
      // on a day off you said you would come in on, this is only that taken back
      if (!auto.going.delete(date)) auto.off.add(date);
      delete auto.watch[date];
      delete auto.freed[date];
    } else coming(date);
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

    coming(date);
    auto.watch[date] = { kind: mine ? 'better' : 'desk', by: 'you', since: Date.now(), at: 0 };
  }

  saveAuto();
  edenSay();
  if (body.on) await autoDue(Date.now())?.(); // looked at now, this being its turn: what it finds is in the answer
  return json(res, 200, edenSummary());
}
