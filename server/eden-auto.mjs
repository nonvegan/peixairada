// Book for me and Keep trying (2026-12-15): your desk booked without a press. Book for me (setup.eden.auto.on) books
// each office day the minute Eden opens it — `ahead` hours before the day (360: 15 days) — taking the first desk free
// of your ranked ones (setup.eden.auto.desks, else your usual ones), else any on your floor (`floor`). Keep trying
// (`watch`) watches a day none was free and books the first to free up, and on a day it had to settle switches you to a
// better one when it frees, by Eden's edit of the booking (`moveDesk`): never a day without a desk. A watch is also
// yours to start from the card, on any day shown, Book for me on or off. It is of the office it was started in, and waits
// while another is shown, or while its weekday is no office day; it ends with the desk it was to find, or was to better.
//
// A day is booked by the board once: any day that had a desk of yours — the board's, yours, here or in Eden's own app,
// cancelled since or not — is never booked again by it (`seen`), and a day off (`off`) never. What it did is its log,
// with Undo for a booking; all of it kept in AUTO_FILE beside the state, past days dropped. Before each booking your
// bookings ahead are read whole, in every office. Both are for the account they were switched on under (`mayAct`):
// another one signing in finds them off.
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
import { awayAll, awayFact, awayFresh, awayKnown, awayMark, awayOn, awayRead, awayTold, awayWho } from './bamboo.mjs';
import { STATE_FILE } from './env.mjs';
import { json } from './http.mjs';
import { privateDir } from './key.mjs';
import { dayKey } from './lunch.mjs';
import { nativeNotify } from './notify.mjs';
import { boardConfig, saveConfig, setSetup, setup } from './setup.mjs';
import { broadcast } from './sse.mjs';
import { notificationsOn } from './state.mjs';
import {
  DATE_RE,
  bookDesk,
  bookedMine,
  bookingsAhead,
  cancelDesk,
  dayAgain,
  dayDone,
  dropDesk,
  eden,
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
  sameDesk,
  shownDays,
} from './eden.mjs';

const AUTO_FILE = join(dirname(STATE_FILE), 'eden-auto.json');

export const AUTO_MS = Number(process.env.EDEN_AUTO_MS || 10 * 60_000); // Book for me's look, and a far watch's
const WINDOW_H = 14 * 24; // how far ahead Eden books, when it says nothing
const NEAR_DAYS = 2; // a watch this close is looked at every tick; further out, every AUTO_MS
const LOG_MAX = 40;
const DESKS_MAX = 12;

export const UNSAVED = 'Done, but the board could not write it down: it may be forgotten at its next start';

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
  stopped: new Set(), // days whose watch you stopped: none is booked on them unasked
  booked: {}, // date → {id, seat, office, at}: the reservation the board made, on the desk the board put it
  // date → {kind: 'desk' | 'better', by: 'you' | 'board', office, since, at, seat?: the desk to better, seen?: the day had
  // had a desk of yours when it began, had?: [reservation id]: those, id?: the reservation to better, with its seat}
  watch: {},
  log: [], // [{at, date, what: 'book' | 'switch' | 'none' | 'fail' | 'undone', desk?, from?, id?, by, why?}]
  noted: {}, // date → the last none or fail logged, so each is said once
  passAt: 0,
  opened: null, // the newest day open at the last pass: a newer one is a pass at once
  busy: null,
  for: null, // the account Book for me was switched on under
  go: null, // {me, who}: the Eden account and the BambooHR employee letting desks go unasked was switched on under
  unsaved: false, // the last save failed: nothing is done unasked till one works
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
  auto.for = 'for' in kept ? kept.for : auto.me;
  auto.stopped = new Set(dates(kept.stopped));
  auto.booked = kept.booked && typeof kept.booked === 'object' ? kept.booked : {};
  auto.watch = kept.watch && typeof kept.watch === 'object' ? kept.watch : {};
  auto.go = kept.go && typeof kept.go === 'object' ? kept.go : null;

  // kept before they said which office, booking and desk they are about (2026-12-16): not to be told from your own by now
  for (const [date, made] of Object.entries(auto.booked)) {
    if (!made?.id || !made.seat || !made.office) delete auto.booked[date];
  }

  for (const [date, entry] of Object.entries(auto.watch)) {
    if (!entry?.office || (entry.kind === 'better' && !(entry.id && entry.seat))) delete auto.watch[date];
  }

  auto.log = Array.isArray(kept.log) ? kept.log.slice(-LOG_MAX) : [];
  auto.noted = kept.noted && typeof kept.noted === 'object' ? kept.noted : {};
}

/** False when it could not be written. */
function saveAuto() {
  const kept = {
    for: auto.for,
    go: auto.go,
    stopped: [...auto.stopped],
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
    auto.unsaved = false;
  } catch (error) {
    auto.unsaved = true;
    console.error('[peixairada] eden: Book for me not kept —', error.message);
  }

  return !auto.unsaved;
}

/** Past days dropped: none of it is about them any more. The log keeps its last LOG_MAX. */
function prune(now) {
  const today = dayKey(now);

  for (const set of [auto.seen, auto.off, auto.going, auto.bare, auto.stopped]) {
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

  const before = auto.who;

  if (before) Object.assign(auto, { going: new Set(), bare: new Set(), kept: {}, freed: {}, known: {} });
  auto.who = who;
  if (auto.go && !auto.go.who) auto.go.who = who; // switched on before BambooHR had said who you are
  if (before) saveAuto();
  if (auto.go && auto.go.who !== who) askFirst({ desks: true }); // whose days off those are was not who said yes
}

/** Whose desks Eden now gives: another's, and what the board did and watches is not theirs. A new session of yours
 *  leaves it all as it is. */
export function autoMine(id) {
  loadAuto();
  if (auto.me && auto.me !== id) autoForget();

  if (auto.me !== id) {
    auto.me = id;
    saveAuto();
  }

  if (auto.for && auto.for !== id) askFirst({ book: true });
  if (auto.go?.me && auto.go.me !== id) askFirst({ desks: true });

  // switched on before Eden had said who you are
  if (autoSet().on) auto.for ||= id;

  if (setup.bamboo?.desks === 'go') {
    auto.go ||= { me: id, who: auto.who };
    auto.go.me ||= id;
  }
}

/** May the board book unasked: for the account that said so alone. */
const mayAct = () => !!auto.for && auto.for === eden.me?.id;

/** Letting desks go unasked was said for this account, on the days off of this employee. */
const goSaid = () => !!auto.go?.me && !!auto.go.who && auto.go.me === eden.me?.id && auto.go.who === auto.who;

/** May it: BambooHR has said, since the board started, that the days off it goes by are that one's. */
const mayFree = () => goSaid() && auto.who === awayWho();

/** What the board does unasked switched off in the setup, as someone else is there now: theirs to switch on. Not
 *  written, the setup stays as it is, and `mayAct` and `mayFree` hold it off. */
function askFirst({ desks = false, book = false }) {
  const before = /** @type {any} */ (setup);
  const next = { ...before };

  if (desks && next.bamboo?.desks === 'go') {
    next.bamboo = { ...next.bamboo };
    delete next.bamboo.desks;
  }

  if (book && next.eden?.auto?.on) {
    next.eden = { ...next.eden, auto: { ...next.eden.auto } };
    delete next.eden.auto.on;
  }

  if (JSON.stringify(next) === JSON.stringify(before)) return;
  setSetup(next);
  const failed = saveConfig();

  if (failed) {
    setSetup(before);
    console.error('[peixairada] eden: Book for me not switched off in the setup —', failed);
    return;
  }

  if (book) auto.for = null;
  if (desks) auto.go = null;
  saveAuto();
  broadcast('config', boardConfig());
}

/** Switched on, by whoever is signed in: Book for me (`book`), or letting desks go unasked (`go`) — off again, nobody's. */
export function autoClaim(what, on = true) {
  loadAuto();
  const me = eden.me?.id || null;

  if (what === 'book') auto.for = on ? me : null;
  else auto.go = on ? { me, who: auto.who } : null;
  saveAuto();
}

/** Why a page's press that switches either on is not to be taken, or null: it says whose desks and days off it showed
 *  (`who`, `away`), and someone else is there by now. */
export function claimWhy({ edenSet, bambooSet, who, away }) {
  const book = edenSet?.auto?.on === true;
  const go = bambooSet?.desks === 'go';

  if (!book && !go) return null;
  loadAuto();
  if (!eden.me) return 'Eden has not said who you are yet. Try again in a moment';

  if (go && (!auto.who || auto.who !== awayWho())) {
    return 'BambooHR has not said who you are yet. Try again in a moment';
  }

  if (who === eden.me.id && (!go || away === auto.who)) return null;
  return 'the account changed, in Eden or BambooHR. Look again';
}

/** Whose it is, written down before the setup says it is on: a setup that is on with nobody to say for whom would be
 *  the next one's. `{undo}` puts it back, should the setup not be saved after all; `{error}`, and it is not to be. */
export function claimFirst({ edenSet, bambooSet }) {
  const was = { for: auto.for, go: auto.go };

  const undo = () => {
    Object.assign(auto, was);
    saveAuto();
  };

  if (edenSet?.auto?.on === true) auto.for = eden.me.id;
  if (bambooSet?.desks === 'go') auto.go = { me: eden.me.id, who: auto.who };
  if (auto.for === was.for && auto.go === was.go) return { undo: () => {} };
  if (saveAuto()) return { undo };
  Object.assign(auto, was);
  return { error: 'not switched on: the board could not write down whose desks it is for' };
}

/** Is what is kept here the one's Eden says you are: another's is neither shown nor acted on (`autoMine` drops it). */
export function autoYours() {
  loadAuto();
  return !!eden.me && auto.me === eden.me.id;
}

/** Signed out, or someone else: what the board did and watches was the last one's. */
export function autoForget() {
  auto.me = null;
  Object.assign(auto, { seen: new Set(), off: new Set(), booked: {}, watch: {}, log: [], noted: {}, passAt: 0 });
  Object.assign(auto, { going: new Set(), bare: new Set(), kept: {}, freed: {}, known: {} });
  auto.stopped = new Set();
  auto.opened = null;
  auto.loaded = true;
  if (auto.for || auto.go || auto.who) saveAuto();
  else rmSync(AUTO_FILE, { force: true });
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
  shownDays(office, now).filter(date => date > dayKey(now) && opensAt(office, date) <= now);

/** The next office day to open, and when — none when Eden is open further than the card goes. */
function nextOpening(office, now) {
  const days = officeDays(officeDaysOf(office), now, shownDays(office, now).length + 1);
  const date = days.find(day => opensAt(office, day) > now);

  return date ? { date, at: opensAt(office, date) } : null;
}

const isOfficeDay = (office, date) => officeDaysOf(office).includes(new Date(`${date}T12:00:00`).getDay());

/** Why a watch waits, or null: its office is not the one shown, its weekday no office day any more, the day one off. */
function restWhy(date, office = edenOffice()) {
  const entry = auto.watch[date];

  if (!office || entry?.office !== office.id) return 'office';
  if (!isOfficeDay(office, date)) return 'day';
  return offWhy(date);
}

/** The watch on a day in the office shown, or undefined. */
const watchOn = (office, date) => {
  const entry = auto.watch[date];

  return entry?.office === office?.id ? entry : undefined;
};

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

/** Looked at right before Eden is asked, nothing waited for in between: a day off approved while the board looked for a
 *  desk books none (`awayRead` asked again just before), nor does what you switched off meanwhile, nor a desk that is not
 *  the one to take any more (`best`, your order being another by now). */
const stillGoing = (office, date, by, best = () => true) =>
  setup.eden?.on !== false &&
  edenOffice()?.id === office.id &&
  isOfficeDay(office, date) &&
  !offWhy(date) &&
  !auto.stop.has(date) &&
  (by === 'watch' ? !!watchOn(office, date) : mayAct() && !!autoSet().on && !auto.stopped.has(date)) &&
  best();

/** Your desks on days you are off, that could be let go and that you have not said to keep. */
const clashes = () =>
  eden.days.filter(day => day.mine?.canCancel && offWhy(day.date) === 'leave' && auto.kept[day.date] !== day.mine.id);

const deskRule = () => (setup.bamboo?.desks === 'go' && !mayFree() ? 'ask' : setup.bamboo?.desks || 'ask');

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
      if (auto.known[date] && auto.noted[date] === 'none') delete auto.noted[date];
      delete auto.known[date];
    } else auto.known[date] ||= Date.now();

    if (!away) auto.bare.delete(date);
    else if (!day.mine) {
      if (day.at > auto.known[date]) auto.bare.add(date); // a day read before it was off may have had one since
    } else if (auto.bare.delete(date) && auto.booked[date]?.id !== day.mine.id) auto.going.add(date); // not the board's own

    // another desk is asked about anew
    if (!awayFact(date) || day.mine?.id !== auto.kept[date]) delete auto.kept[date];
    if (day.mine) delete auto.freed[date]; // a desk there again, whoever booked it
  }

  return was !== now();
}

const MOVED = 'the BambooHR session changed meanwhile';

/** Are the days off still those of `on`: {who, mark}, the employee shown and the sign-in they were read with? Both: a new
 *  sign-in is there before it is known whose it is. */
const awayIs = on => auto.who === on.who && awayMark() === on.mark;

/** Your desk on a day off let go: the booking Eden has for that day now must still be the one shown, and the day off one
 *  still. Remembered, for a day off that is cancelled. Says why not, or null when it is let go; the board's own (`by`) is
 *  false when there is nothing to let go any more, or you kept it meanwhile. `on`: whose days off all of the press or
 *  the pass is about (`awayIs`) — another's by the time it is this desk's turn, and it is not let go. */
async function freeDesk(office, date, { id, seat }, by, on) {
  const mine = await myDeskOn(office, date);
  const fresh = await awayFresh(); // last: a day off cancelled while Eden was asked, or perhaps, is in it

  // nothing is waited for from here till Eden is asked
  if (by === 'board' && !(mayFree() && fresh && awayIs(on) && sameDesk(mine, id, seat) && toFree(date, id))) {
    return false;
  }

  if (!awayIs(on)) return MOVED;
  if (!mine) return dayAgain(date).then(() => null); // gone already: nothing to let go
  if (!sameDesk(mine, id, seat)) return dayAgain(date).then(() => `${mine.desk} is another booking now`);
  if (offWhy(date) !== 'leave') return 'not a day off any more';
  if (!mine.canCancel) return 'Eden does not let it go';
  const { who } = auto;
  const out = await cancelDesk(office, date, id);

  if (out.failure) return out.message || 'Eden did not cancel it';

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
const toFree = (date, id) =>
  setup.eden?.on !== false &&
  deskRule() === 'go' &&
  offWhy(date) === 'leave' &&
  awayAll(date) &&
  auto.kept[date] !== id;

/** The desks the board is to let go: the bookings as shown. One Eden kept once is the card's to ask about. */
const freeable = () =>
  clashes()
    .filter(day => auto.noted[day.date] !== 'kept' && toFree(day.date, day.mine.id))
    .map(day => ({ date: day.date, id: day.mine.id, seat: day.mine.seat, desk: day.mine.desk }));

/** The setup's `go`: every desk on a day off let go, once your days off are fresh from BambooHR. One Eden keeps is said
 *  once, and is then the card's to ask about. */
async function freePass(office) {
  const todo = freeable();

  const on = { who: auto.who, mark: awayMark() };

  if (!todo.length || !(await awayFresh())) return;
  const gone = [];

  for (const { date, id, seat, desk } of todo) {
    const why = await freeDesk(office, date, { id, seat }, 'board', on);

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

  // BambooHR first, as it may take a while; then your bookings, as close to this one as can be. Not known, as either does
  // not answer, is no: the next pass asks again
  if (!(await awayRead())) return null;
  if (pick && (await hadDesk(date, watchOn(office, date)))) return null;
  if (!stillGoing(office, date, by, () => choose(free)?.id === pick?.id)) return null;
  const watching = watchOn(office, date);

  if (!pick) {
    if (by === 'open' && noteOnce(date, 'none', { by })) {
      const watch = !!autoSet().watch;

      if (watch) watchFor(office, date);

      tell(
        true,
        `No desk for ${weekday(date)}`,
        watch ? 'None of yours free — watching for one' : 'None of yours free',
        date,
      );
    }

    return null;
  }

  const out = await bookDesk(office, pick, date);

  if (out.failure) {
    noteOnce(date, 'fail', { by, desk: pick.desk, why: out.message || 'Eden did not book it' });
    return null;
  }

  const id = booked(office, date, out, pick, by);

  delete auto.noted[date];

  if (rankOf(pick) > 0 && (watching?.by === 'you' || (mayAct() && autoSet().on && autoSet().watch))) {
    auto.watch[date] = {
      kind: 'better',
      by: watching?.by || 'board',
      office: office.id,
      id,
      seat: pick.id,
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
  await dayDone(date, bookedMine(id, pick));
  return pick;
}

/** A booking the board has just made, kept: as its own, with the desk it is on, and in the log. */
function booked(office, date, out, desk, by) {
  const { id } = out.returns.reservation;

  auto.seen.add(date);
  auto.booked[date] = { id, seat: desk.id, office: office.id, at: Date.now() };
  logIt({ date, what: 'book', desk: desk.desk, floor: desk.floor || null, id, by });
  return id;
}

/** A day with none of yours free, to be looked at again: the board's own watch, when there is none here yet. */
function watchFor(office, date) {
  if (watchOn(office, date)) return;
  auto.watch[date] = { kind: 'desk', by: 'board', office: office.id, since: Date.now(), at: Date.now() };
}

/** Has the day a desk of yours, or had it one since the board began to look: in any office, let go since or not. Then it
 *  is not for the board to book, and a watch for one is over. A watch you started on a day that had had one (`had`) is
 *  about what came after. */
async function hadDesk(date, watching) {
  const before = watching?.had || [];
  const rows = (await bookingsAhead()).filter(row => row.date === date && (row.on || !before.includes(row.id)));

  if (!rows.length) return false;
  auto.seen.add(date);
  if (watching) delete auto.watch[date];
  return true;
}

/** One day of a pass: what Eden refuses or garbles there is that day's alone, and the others go on. Eden not answering,
 *  or not you any more, ends the pass. */
async function eachDay(date, work) {
  try {
    await work();
  } catch (error) {
    if (error.signedOut || error.quiet || error.unanswered) throw error;
    console.error(`[peixairada] eden: Book for me, ${date} —`, error.message);
  }
}

/** Book for me: your bookings ahead, then each open office day that never had a desk of yours. One with none free is
 *  looked at once; more is Keep trying's. */
async function bookPass(office) {
  for (const { date } of await bookingsAhead()) auto.seen.add(date); // in any office, let go since or not
  for (const day of eden.days) if (day.mine) auto.seen.add(day.date);

  for (const date of openDays(office, Date.now())) {
    // a day watched is Keep trying's: it books it when one frees, and says so
    if (auto.seen.has(date) || auto.stopped.has(date) || offWhy(date) || watchOn(office, date)) continue;
    if (auto.noted[date] !== 'none') await eachDay(date, () => bookFor(office, date, 'open'));
    else if (autoSet().watch) watchFor(office, date);
  }
}

/** The watches that have nothing to look for any more: the board's own with Keep trying or Book for me off; one for a
 *  desk where there is one now, or was since it began; one for a better desk where you took another yourself. And what
 *  the board booked, no longer its own once you changed it. */
function settle() {
  const office = edenOffice();
  const was = JSON.stringify([auto.watch, auto.booked]);

  for (const [date, entry] of Object.entries(auto.watch)) {
    if (entry.by === 'board' && !(mayAct() && autoSet().on && autoSet().watch)) delete auto.watch[date];
    else if (entry.kind === 'desk' && !entry.seen && auto.seen.has(date)) delete auto.watch[date];
  }

  for (const day of eden.daysOf === office?.id ? eden.days : []) {
    const made = auto.booked[day.date];
    const entry = watchOn(office, day.date);

    if (day.mine && entry?.kind === 'desk' && day.at > entry.since) delete auto.watch[day.date];
    if (!made || made.office !== office.id || day.at <= made.at) continue;
    if (!sameDesk(day.mine, made.id, made.seat)) delete auto.booked[day.date];
  }

  return was !== JSON.stringify([auto.watch, auto.booked]);
}

/** Keep trying: each day watched, near ones every tick, far ones every AUTO_MS — the one looked at longest ago first. */
async function watchPass(office) {
  const now = Date.now();
  const near = dayKey(now + NEAR_DAYS * 86_400_000);

  const oldest = Object.entries(auto.watch).sort(([, left], [, right]) => (left.at || 0) - (right.at || 0));

  for (const [date, entry] of oldest) {
    if (date > near && now - (entry.at || 0) < AUTO_MS) continue;
    if (auto.watch[date] !== entry) continue; // stopped while this pass was on another day, or another by now
    if (date < dayKey(Date.now()) || restWhy(date, office)) continue; // it waits, should you come in after all
    entry.at = now;
    await eachDay(date, () => watchDay(office, date, entry));
  }
}

async function watchDay(office, date, entry) {
  const over = () => auto.watch[date] === entry && delete auto.watch[date];
  const mine = await myDeskOn(office, date);

  if (mine) auto.seen.add(date);

  if (entry.kind === 'desk') {
    // you found one yourself
    if (mine) over();
    else await bookFor(office, date, 'watch');
    return;
  }

  const rank = () => rankOf({ id: entry.seat, floor: mine.floor });

  // let go meanwhile, or another taken by you: nothing to better; your first, nothing better
  if (!sameDesk(mine, entry.id, entry.seat) || rank() === 0) return over();

  const free = await freeOn(office, date);
  const best = () => choose(free.filter(desk => rankOf(desk) < rank()));
  const better = best();

  if (!better || !(await awayRead())) return;
  if (!sameDesk(await myDeskOn(office, date), entry.id, entry.seat)) return over(); // yours to say, while it looked
  if (auto.watch[date] !== entry || !stillGoing(office, date, 'watch', () => best()?.id === better.id)) return;
  await switchTo(office, date, mine, better);
}

/** Your desk on a day watched moved to a better one, Eden's word for it enough when it cannot be read back. */
async function switchTo(office, date, mine, better) {
  const out = await moveDesk(office, date, mine.id, better);

  const after = out.failure
    ? mine
    : await myDeskOn(office, date).catch(error => {
        if (error.signedOut || error.quiet) throw error;
        return bookedMine(mine.id, better, mine.canCancel);
      });

  if (after?.seat !== better.id) {
    noteOnce(date, 'fail', { by: 'watch', desk: better.desk, why: out.message || 'Eden did not move it' });
    return;
  }

  const made = auto.booked[date];

  if (made?.id === mine.id) Object.assign(made, { seat: better.id, at: Date.now() });
  logIt({ date, what: 'switch', desk: better.desk, floor: better.floor || null, from: mine.desk, by: 'watch' });
  if (rankOf(better) === 0) delete auto.watch[date];
  else if (auto.watch[date]) auto.watch[date].seat = better.id; // the same booking
  saveAuto();
  tell(false, `${better.desk} is yours on ${weekday(date)}`, `It freed up — switched from ${mine.desk}`, date);
  await dayDone(date, after);
}

/** What a pass has to do now, as the work itself; null when nothing. */
function autoDue(now) {
  if (!autoYours() || eden.signedOut || !edenOffice()) return null;
  prune(now);
  if (setup.eden?.on === false) return null;
  if (auto.unsaved && !saveAuto()) return null; // what you said last may be lost at the next start: nothing unasked till then
  if (!awayKnown()) return null; // your days off first: a moment, at a start
  const moved = [noteAway(), settle()].some(Boolean);
  const newest = openDays(edenOffice(), now).at(-1) || null;
  const due = now - auto.passAt >= AUTO_MS;
  const pass = mayAct() && !!autoSet().on && (due || newest !== auto.opened);
  const free = due && freeable().length > 0;

  if (!pass && !free && !Object.keys(auto.watch).length) {
    if (moved) saveAuto();
    return null;
  }

  if (pass || free) auto.passAt = now;
  if (pass) auto.opened = newest;

  return async () => {
    const office = edenOffice(); // as it is once this is its turn

    if (!office || !eden.me || eden.signedOut || setup.eden?.on === false) return;

    try {
      if (free) await freePass(office);
      if (pass && mayAct() && autoSet().on) await bookPass(office);
      if (Object.keys(auto.watch).length) await watchPass(office);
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

/** A day's desk booked, switched (`moved`) or let go from the card: it had one of yours, and it is your choice — the board
 *  watches for nothing else, and has nothing of its own there to undo. Booked, you are going after all. False when that
 *  could not be written down. */
export function autoNote(date, { letGo = false, moved = false } = {}) {
  loadAuto();
  auto.seen.add(date);
  delete auto.freed[date]; // yours to say, whichever it was
  delete auto.watch[date];
  delete auto.booked[date];
  if (!letGo && !moved) coming(date);
  return saveAuto();
}

/** You are not going that day. On a day off you said you would come in on, this is only that taken back. */
function notGoing(date) {
  if (!auto.going.delete(date)) auto.off.add(date);
  delete auto.watch[date];
  delete auto.freed[date];
}

/** You are going that day after all: your Not going off it, and a day off in BambooHR no reason against a desk. */
function coming(date) {
  auto.off.delete(date);
  auto.stopped.delete(date);
  delete auto.kept[date];
  if (auto.noted[date] === 'none') delete auto.noted[date]; // worth another look
  if (awayOn(date)) auto.going.add(date);
}

/** The setup's auto changed: turned on, or other desks — a pass at the next tick. */
export function autoSetupChanged(before, now) {
  loadAuto();
  if (!!now?.on !== !!before?.on) autoClaim('book', !!now?.on);
  if (now?.on) auto.passAt = 0;

  // another order, or another floor after it: a day with none of yours free may have one now
  if (['desks', 'floor'].some(key => JSON.stringify(before?.[key]) !== JSON.stringify(now?.[key]))) {
    for (const [date, what] of Object.entries(auto.noted)) if (what === 'none') delete auto.noted[date];
  }

  settle();
  saveAuto();
}

// ---- what the page gets, and its acts -------------------------------------------------------------------------------

export function autoSummary() {
  loadAuto();
  const office = edenOffice();
  const set = autoSet();
  const known = deskBook();

  return {
    who: auto.who, // whose days off: a press says it back
    // the setup's `go` is theirs, and holds now or once BambooHR has said whose the days off are: else the board asks
    frees: goSaid() ? (mayFree() ? 'now' : 'wait') : null,
    on: !!set.on && (!eden.me || mayAct()),
    watch: !!set.watch,
    floor: !!set.floor,
    tell: set.tell || 'lack',
    mine: !!set.desks?.length, // your order, not the usual one
    desks: ranked().map(id => known.get(id) || { id, desk: 'a desk', floor: null }),
    floorName: fallbackFloor(),
    ahead: office ? aheadMs(office) / 3_600_000 : null,
    next: office ? nextOpening(office, Date.now()) : null,
    log: auto.log, // the panel lists them all, LOG_MAX at most
    watching: Object.fromEntries(
      Object.entries(auto.watch)
        .filter(([date]) => watchOn(office, date))
        .map(([date, entry]) => [date, entry.kind]),
    ),
    // all of them, for the panel: the ones that wait (`rests`: office, day, off, leave, holiday) go on should that change
    watches: Object.entries(auto.watch)
      .map(([date, entry]) => ({
        date,
        kind: entry.kind,
        rests: restWhy(date, office),
        office: eden.offices.find(one => one.id === entry.office)?.name || null,
      }))
      .sort((left, right) => left.date.localeCompare(right.date)),
    off: [...auto.off].sort(),
    // days off in BambooHR (2026-12-15): the days shown that are one, the ones you are coming in on, the desks you still
    // have on them (none of them asked about when the setup keeps them), the ones let go for a day off that is no more
    away: Object.fromEntries(eden.days.map(day => [day.date, awayOn(day.date)]).filter(([, why]) => why)),
    going: [...auto.going].filter(awayOn).sort(),
    kept: Object.keys(auto.kept).filter(awayOn).sort(),
    clash:
      deskRule() === 'keep'
        ? []
        : clashes().map(day => ({
            date: day.date,
            id: day.mine.id,
            seat: day.mine.seat,
            desk: day.mine.desk,
          })),
    back: daysBack(),
    booked: Object.fromEntries(Object.entries(auto.booked).map(([date, made]) => [date, made.id])),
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

  const out = desk && (await bookDesk(office, desk, date));

  if (!out || out.failure) {
    await dayAgain(date);
    return out?.message || 'no longer free. Pick another desk';
  }

  delete auto.freed[date];
  booked(office, date, out, desk, 'back');
  saveAuto();
  await dayDone(date, bookedMine(out.returns.reservation.id, desk));
  return null;
}

/** Your desks and your days off: `keep` them, let them go (`free`), find one again for a day off that is no more
 *  (`again`, the very desk offered), or leave those days without (`leave`). Each day on its own: one Eden refuses, or
 *  says nothing about, leaves the others done. */
async function awayRoute(res, body, office, on) {
  const days = daysIn(body);

  if (!office || !days.length) return json(res, 400, { error: 'expected {days: [{date, id?, desk?}]}' });
  const not = []; // [{date, desk, why}]

  for (const { date, id, seat: held, desk: seat } of days) {
    const day = eden.days.find(entry => entry.date === date);

    const desk = day?.mine?.desk || day?.free?.find(one => one.id === seat)?.desk || auto.freed[date]?.desk || null;

    let why = null;

    try {
      if (!awayIs(on)) why = MOVED;
      else if (body.act === 'keep') why = keepDesk(date, id) ? null : 'not yours any more';
      else if (body.act === 'leave') delete auto.freed[date];
      else if (body.act === 'again') why = await bookAgain(office, date, seat);
      else if (day?.mine?.id !== id) why = 'not a desk of yours the board shows';
      else why = await freeDesk(office, date, { id, seat: held }, 'you', on);
    } catch (error) {
      // asked, and not known whether it was done; signed out, the days after it are answered the same
      why = error.signedOut ? 'Eden signed the board out' : `${error.message}. Check it in Eden`;
    }

    if (why) not.push({ date, desk, why });
  }

  const kept = saveAuto();

  edenSay();
  const summary = edenSummary();

  if (!not.length) return json(res, kept ? 200 : 500, { ...summary, ...(!kept && { error: UNSAVED, eden: summary }) });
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
    const date = Object.keys(auto.booked).find(day => auto.booked[day].id === body.id);

    if (!date || typeof body.id !== 'string') return json(res, 404, { error: 'not a booking the board made' });
    const made = auto.booked[date];
    const where = eden.offices.find(one => one.id === made.office) || office;
    const mine = await myDeskOn(where, date);

    // cancelled, or on a desk you put it on since: yours, and not the board's to undo
    if (!sameDesk(mine, made.id, made.seat)) {
      delete auto.booked[date];
      saveAuto();
      await dayAgain(date);

      return json(res, 409, {
        error: mine ? `${mine.desk} is your own choice by now: cancel it on its day` : 'Not booked any more',
        eden: edenSummary(),
      });
    }

    const why = await dropDesk(where, date, made.id, made.seat);

    if (why) return json(res, 409, { error: why, eden: edenSummary() });
    delete auto.booked[date];
    delete auto.watch[date];
    logIt({ date, what: 'undone', by: 'you' });
    const kept = saveAuto();

    if (where.id === office?.id) await dayDone(date, null);
    return said(res, kept);
  }

  const date = body.date;
  const days = office ? officeDays(officeDaysOf(office), Date.now(), 40) : [];

  // a watch there is can always be stopped, whatever office or weekday it is on; Book for me leaves the day be then
  if (body.act === 'watch' && !body.on && auto.watch[date]) {
    delete auto.watch[date];
    auto.stopped.add(date);
    return said(res, saveAuto());
  }

  if (!DATE_RE.test(date || '') || !days.includes(date)) return json(res, 400, { error: 'not an office day ahead' });

  // Not going: the day off — and with `cancel`, your desk that day let go first (the card's, as Cancel's)
  if (body.act === 'off') {
    let mine = eden.days.find(day => day.date === date)?.mine;

    if (body.on && body.cancel != null) {
      if (!mine || mine.id !== body.cancel) return json(res, 404, { error: 'not a desk of yours the board shows' });
      const why = await dropDesk(office, date, mine.id, body.seat);

      if (why) return json(res, 409, { error: why, eden: edenSummary() });
      auto.seen.add(date);
      delete auto.booked[date];
    } else if (body.on && body.back) {
      if (!auto.going.has(date)) return said(res, true); // taken back already: not a Not going
    } else if (body.on) {
      // pressed on a day with no desk: one there by now is not left behind, nor let go without a word
      let unsure = null;

      mine ||= await myDeskOn(office, date).catch(error => {
        if (error.signedOut || error.quiet) throw error;
        unsure = error;
        return null;
      });

      if (unsure) {
        notGoing(date); // that much is yours to say, whatever Eden has
        saveAuto();
        edenSay();

        return json(res, 502, {
          error: `Nothing will be booked for it, but Eden did not say if a desk is yours that day: check it there (${unsure.message})`,
          eden: edenSummary(),
        });
      }

      if (mine) {
        await dayDone(date, mine);
        const error = `${mine.desk} is yours that day now. Press Not going again to let it go`;

        return json(res, 409, { error, eden: edenSummary() });
      }
    }

    if (body.on) notGoing(date);
    else coming(date);
    const kept = saveAuto();

    if (body.on && body.cancel != null) await dayDone(date, null);
    return said(res, kept);
  }

  // watch: your own, Book for me or not — a desk on a day with none, a better one on a day with one
  if (!body.on) return said(res, true); // none there

  if (body.office !== office.id || !['desk', 'better'].includes(body.kind)) {
    return json(res, 409, { error: 'another office is shown by now: look again', eden: edenSummary() });
  }

  const mine = await myDeskOn(office, date);

  // pressed for a better desk than the one it showed, or for one on a day that had none: not for what is there since
  if (body.kind === 'better' ? !sameDesk(mine, body.id, body.seat) : mine) {
    await dayDone(date, mine);
    const error = mine ? `${mine.desk} is yours that day now: look again` : 'no desk of yours that day any more';

    return json(res, 409, { error, eden: edenSummary() });
  }

  const had = mine ? [] : (await bookingsAhead()).filter(row => row.date === date).map(row => row.id);

  if (!mine && had.length) auto.seen.add(date);
  coming(date);

  auto.watch[date] = {
    kind: mine ? 'better' : 'desk',
    by: 'you',
    office: office.id,
    since: Date.now(),
    at: 0,
    ...(mine && { id: mine.id, seat: mine.seat }),
    ...(auto.seen.has(date) && { seen: true, had }),
  };

  const kept = saveAuto();

  if (kept) await autoDue(Date.now())?.(); // looked at now, this being its turn: what it finds is in the answer
  return said(res, kept);
}

/** A press done: what the card shows now, and that it may not last when it could not be written down. */
function said(res, kept) {
  edenSay();
  const summary = edenSummary();

  return kept ? json(res, 200, summary) : json(res, 500, { error: UNSAVED, eden: summary });
}
