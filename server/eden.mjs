// Eden (2026-12-10): your desk at the office, from Eden Workplace — the next office days, the desk you have on each, how
// full the office is, and a desk booked, swapped or cancelled from the board.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { planInk, pngHeader } from '../lib/png.mjs';
import { STATE_FILE } from './env.mjs';
import { json, jsonBody } from './http.mjs';
import { privateDir } from './key.mjs';
import { nativeNotify } from './notify.mjs';
import { dayKey } from './lunch.mjs';
import { setup } from './setup.mjs';
import { broadcast } from './sse.mjs';
import { edenAlerted, notificationsOn, saveState, setEdenAlerted } from './state.mjs';
import {
  autoForget,
  autoMine,
  autoNote,
  autoRoute,
  autoSetupChanged,
  autoSummary,
  autoYours,
  autoSaid,
  autoHeard,
  autoTick,
  cleanAuto,
  offWhy,
  UNSAVED,
} from './eden-auto.mjs';
import { awayMark, awaySettled } from './bamboo.mjs';

// Eden's public API (public-api.eden.io, a token an admin makes) reads bookings and makes none, so the board speaks
// what Eden's own web app does: GraphQL at gapi.eden.io/customer, signed in by your session — the cookie
// `_eden_session_production` (httponly, on .eden.io, good for 62 days), pasted once in Settings › Eden or written into
// EDEN_FILE by hand; a file changed under it is read again. Every answer hands back a fresh cookie with the 62 days
// started over, and the old one still works: the newest goes back into the file now and then (RENEW_MS), so a board
// in use stays signed in. Signed out, Eden does not refuse: it answers with its public schema, where `me` is no field
// (`signedOutIn`) — then nothing more is asked until a new cookie comes. The operations carry the names Eden's client
// gives them, their fields trimmed to what the board reads. What the page gets has no cookie in it: names, desks,
// counts. The cookie goes to EDEN_API alone (the tests' stand-in, scripts/fakes/fakeeden.mjs).
//
// The map (2026-12-10): each floor's plan, where its desks are on it, and who sits at each that day. A plan is a PNG on
// Eden's CDN, public, up to 16384 px wide; the board fetches it once, crops it round the desks and shrinks it
// (lib/png.mjs) into PLANS_DIR, and the page paints it in its own ink. People's pictures are fetched by the server too,
// asked by a hash of their address (only addresses Eden's answers gave): the page loads nothing from elsewhere.
const FAKE = process.env.EDEN_API || ''; // the tests' stand-in: this machine's alone, as your session goes to it
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/;
const faked = LOOPBACK.test(FAKE);

if (FAKE && !faked) console.error('[peixairada] eden: EDEN_API is not a loopback address: not used');
const API = faked ? FAKE : 'https://gapi.eden.io/customer';
const IMAGE_HOST = /(^|\.)(cloudfront\.net|eden\.io)$/; // where Eden keeps its plans and faces
const ORIGIN = 'https://customers.eden.io'; // the web app's, as its requests carry it
const COOKIE = '_eden_session_production';
const COOKIE_RE = /^[\w%+/=.-]{16,4096}$/;

export const EDEN_FILE = join(dirname(STATE_FILE), 'eden-session');
const PLANS_DIR = join(dirname(STATE_FILE), 'eden-plans');
const LOOK_FILE = join(dirname(STATE_FILE), 'eden-look.json'); // the last look, for the next start (`keepLook`)

export const EDEN_TICK_MS = Number(process.env.EDEN_TICK_MS || 60_000);

const LOOK_MS = 30 * 60_000; // the days asked again
const RETRY_MS = 5 * 60_000; // …and after a look that failed
const HISTORY_MS = 6 * 3_600_000; // your bookings, for the usual desks and the office you go to
const RENEW_MS = Number(process.env.EDEN_RENEW_MS || 15 * 60_000); // a renewed cookie written back at most this often
const DAYS_SHOWN = 5; // at least: then every office day Eden takes bookings for (`shownDays`)
const DAYS_MAX = 25;
const DAYS_AT_ONCE = 4; // days asked of Eden together, four questions each
const USUAL_MAX = 5;
const MARGIN_M = 2; // round a floor's desks, metres: the walls and the rooms beside them
const PLAN_MAX = 1400; // a plan's long side, pixels, made small
const PLAN_BYTES = 64 * 1024 * 1024;
const PIC_BYTES = 2 * 1024 * 1024;
const PICS_KEPT = 400;
const HISTORY_PAGE = 50;
const HISTORY_MAX = 1000; // bookings ahead read at most: past that nothing is booked unasked
const PIC_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

export const OPS = {
  locations: `query CustomerColaBrowseLocationsQuery {
  me { id name locations(with_floor_plan: true) { edges { node { id address { id customer_display_name }
    computed_employee_visitor_type { id setting { id ts_reservation_window ts_days_of_week } } } } } } }`,
  rules: `query CustomerBusinessDeskSettingsQuery {
  business { id cola_reservable_setting { id desk_check_in_required allow_desk_release allow_hourly_desk_bookings } } }`,
  mine: `query CustomerColaBrowseMyDesksQuery($locationId: ID!, $date: Date!, $customerId: ID!) {
  cola { my_reservations: all_reservations(location_id: $locationId, date: $date, customer_id: $customerId, type: "desk", skip_checked_out: false) {
    id can_cancel start_at location { id title parent_floor_location { id title } } } } }`,
  full: `query ColaDayInfoQuery($locationId: ID!, $date: Date!) {
  location: node(id: $locationId) { ... on Location { id address { id team_safety_metrics(date: $date) { reserved total_capacity } } } } }`,
  floors: `query CustomerColaBrowseFloorsQuery($locationId: ID!) {
  location: node(id: $locationId) { ... on Location { id
    floors: all_sublocations(type: "floor", sublocation_types: ["room", "desk"]) {
      id title cola_floor_plan { id pixels_per_m rotation image { id image_url } } }
    desks: all_sublocations(type: "desk", reservable: true, mapped: true) {
      id title parent_floor_location { id } cola_floor_plan_element { id position_x position_y }
      cola_seat_assignment { id assignee { id name profile_image_url(size: 96) } } } } } }`,
  people: `query CustomerColaBrowseMapQuery($locationId: ID!, $date: Date!) {
  cola { desk_reservations: all_reservations(location_id: $locationId, date: $date, type: "desk", skip_checked_out: false) {
    id owner { id name profile_image_url(size: 96) } location { id } } } }`,
  free: `query AvailableDesksQuery($locationId: ID!, $date: Date!) {
  cola { available_desks(location_id: $locationId, date: $date, ignore_assigned: true) {
    id title parent_floor_location { id title } } } }`,
  history: `query CustomerColaReservationsHistoryQuery($offset: Int, $limit: Int, $past: Boolean!, $upcoming: Boolean!) {
  cola { reservation_history(offset: $offset, limit: $limit, past: $past, upcoming: $upcoming) {
    edges { node { id start_at is_cancelled location { id title location_type root_location { id } parent_floor_location { id title } } } } } } }`,
  book: `mutation CustomerColaReservationsBookDeskMutation($input: ColaReservations_CreateInput!) {
  cola_reservations_create(input: $input) { message failure returns { reservation { id title } } } }`,
  cancel: `mutation CustomerColaReservationsCancelDeskMutation($input: ColaReservations_CancelInput!) {
  cola_reservations_cancel(input: $input) { failure message } }`,
  // the same booking on another desk, in one step: the day is never without one (`move`)
  edit: `mutation CustomerColaReservationsEditDeskMutation($input: ColaReservations_EditInput!) {
  cola_reservations_edit(input: $input) { message failure returns { reservation { id title } } } }`,
};

export const eden = {
  cookie: null,
  cookieAt: 0, // the file's mtime when read: another is read again
  pasted: 0, // one more each time the cookie came from elsewhere, or went
  placed: 0, // one more each time another office, or other days of it, were picked
  daysOf: null, // the office `days` are of
  working: 0, // `pasted` as what is under way began
  whose: null, // who the cookie before was, till a look says who this one is
  renewedAt: 0,
  me: null, // {id, name}
  offices: [], // [{id, name, days, ahead}]
  home: null, // the office most of your bookings are in
  rules: null, // {checkIn, release, hourly}
  days: [], // the next office days, as dayLook made them
  usual: [], // [{desk, count}], most booked first
  floors: [], // the office's, as floorOf made them
  floorsOf: null, // whose
  people: new Map(), // id → {name, pic}: whoever sits on a desk shown, you too
  pics: new Map(), // a picture's hash → its address, as Eden gave it
  signedOut: false,
  error: null,
  at: 0, // the last look that went through
  checked: false, // one has, since this start: a look kept from before is shown, and nothing is told on it
  reminding: null, // the reminder's own look at its day
  lookedOn: null, // the day it was
  lookedAt: 0,
  historyAt: 0,
  busy: null, // the look in flight
  said: '',
  saidN: Date.now(), // each summary said a number past the one before — past a restart's too (2026-12-10)
};

/** The next `count` office days from `from` (today counts), as dates: `days` the weekdays, 0 Sunday. */
export function officeDays(days, from = Date.now(), count = DAYS_SHOWN) {
  const out = [];
  const date = new Date(from);

  for (let step = 0; out.length < count && step < 60; step++, date.setDate(date.getDate() + 1)) {
    if (days.includes(date.getDay())) out.push(dayKey(date.getTime()));
  }

  return out;
}

/** The days the card shows (2026-12-15): the next office days through the last one Eden takes bookings for — its
 *  window, `ahead` hours from now, a day open from its 00:00 less that — and DAYS_SHOWN at least, the window unknown. */
export function shownDays(office, now = Date.now()) {
  const days = officeDays(officeDaysOf(office), now, DAYS_MAX);
  const last = office?.ahead ? dayKey(now + office.ahead * 3_600_000) : '';

  return days.filter((date, at) => at < DAYS_SHOWN || date <= last);
}

/** `each` over `list`, `size` at a time, in order. */
async function inTurns(list, size, each) {
  const out = [];

  for (let at = 0; at < list.length; at += size) out.push(...(await allOf(list.slice(at, at + size).map(each))));
  return out;
}

/** Every answer, or the first failure once all of them are in: what comes after is not beside a request still out. */
async function allOf(asks) {
  const got = await Promise.allSettled(asks);
  const failed = got.find(one => one.status === 'rejected');

  if (failed) throw failed.reason;
  return got.map(one => /** @type {PromiseFulfilledResult<any>} */ (one).value);
}

/** The session cookie a response set, or null: its `Set-Cookie` headers as `getSetCookie()` lists them. */
export function cookieFrom(headers = []) {
  for (const line of headers) {
    if (!line.startsWith(`${COOKIE}=`)) continue;
    const value = line.slice(COOKIE.length + 1).split(';')[0];

    if (COOKIE_RE.test(value)) return value;
  }

  return null;
}

/** Whether Eden answered as to someone signed out: its public schema, which has no `me`. */
export const signedOutIn = data =>
  (data?.errors || []).some(
    error =>
      /^CustomerPublic/.test(error?.extensions?.typeName || '') ||
      /doesn't exist on type 'CustomerPublic/.test(error?.message || ''),
  );

/** Your usual desks in an office: the desks your bookings there name, most booked first, the newest breaking a tie —
 *  each by its id, with its floor: every floor of an office can have its own Spot 2 (2026-12-10). */
export function usualDesks(rows, officeId) {
  const desks = new Map();

  for (const row of rows) {
    if (row?.is_cancelled || row?.location?.location_type !== 'desk') continue;
    if (officeId && row.location.root_location?.id !== officeId) continue;
    const desk = String(row.location.title || '').trim();

    if (!desk || !row.location.id) continue;
    const floor = row.location.parent_floor_location?.title || null;
    const seen = desks.get(row.location.id) || { id: row.location.id, desk, floor, count: 0, last: '' };

    seen.count++;
    if (String(row.start_at || '') > seen.last) seen.last = String(row.start_at);
    desks.set(row.location.id, seen);
  }

  return [...desks.values()]
    .sort((left, right) => right.count - left.count || right.last.localeCompare(left.last))
    .slice(0, USUAL_MAX)
    .map(({ id, desk, floor, count }) => ({ id, desk, floor, count }));
}

/** The setup's eden, shaped: {on?: false, office?: name, floor?: name, days?: [0–6], remind?: 'HH:MM', auto?: {…}
 *  (`cleanAuto`)} — or why not. */
export function cleanEden(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'expected {office?, floor?, days?, remind?}' };
  }

  const out = {};

  if (input.on === false) out.on = false;
  if (typeof input.office === 'string' && input.office.trim()) out.office = input.office.trim().slice(0, 120);
  if (typeof input.floor === 'string' && input.floor.trim()) out.floor = input.floor.trim().slice(0, 120);

  if (Array.isArray(input.days)) {
    const days = [...new Set(input.days.filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort();

    if (!days.length) return { error: 'pick at least one office day' };
    out.days = days;
  }

  if (input.remind != null && input.remind !== '') {
    if (typeof input.remind !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.remind)) {
      return { error: 'remind: a time of day, HH:MM' };
    }

    out.remind = input.remind;
  }

  if (input.auto != null) {
    const auto = cleanAuto(input.auto);

    if (auto.error) return auto;
    if (auto.auto) out.auto = auto.auto;
  }

  return { eden: out };
}

// ---- the session ----------------------------------------------------------------------------------------------------

/** The cookie as the file has it now — read again when the file changed (a new one pasted, or written by hand). */
function readCookie() {
  let at;
  let text = null;

  try {
    at = statSync(EDEN_FILE).mtimeMs;
    if (at !== eden.cookieAt) text = readFileSync(EDEN_FILE, 'utf8');
  } catch {
    if (eden.cookieAt) eden.pasted++;
    eden.cookie = null;
    eden.cookieAt = 0;
    return null;
  }

  if (text !== null) {
    eden.cookieAt = at;
    eden.pasted++;
    eden.whose = eden.me?.id || eden.whose;
    Object.assign(eden, { me: null, lookedAt: 0 }); // a look first: nothing is booked for who it was

    const raw = text
      .trim()
      .replace(new RegExp(`^${COOKIE}=`), '')
      .replace(/;[^]*$/, '');

    eden.cookie = COOKIE_RE.test(raw) ? raw : null;
    eden.signedOut = false; // a new one is worth a try
  }

  return eden.cookie;
}

/** Into the file beside the state, 0600, by a rename — never the setup file. */
function writeCookie(value) {
  const tmp = `${EDEN_FILE}.tmp`;

  writeFileSync(tmp, value, { mode: 0o600 });
  renameSync(tmp, EDEN_FILE);
  eden.cookie = value;
  eden.cookieAt = statSync(EDEN_FILE).mtimeMs;
}

/** What was read with the session before: a look puts it back, or another's in its place. */
function forgetLook() {
  eden.whose = eden.me?.id || eden.whose;
  Object.assign(eden, { me: null, offices: [], home: null, rules: null, days: [], usual: [], error: null, at: 0 });
  Object.assign(eden, { floors: [], floorsOf: null });
  eden.people.clear();
  eden.pics.clear();
  pics.clear();
  Object.assign(eden, { lookedAt: 0, lookedOn: null, historyAt: 0, checked: false });
  rmSync(LOOK_FILE, { force: true });
}

/** Signed out: and what the board booked and watches with it. */
function forget() {
  forgetLook();
  eden.whose = null;
  autoForget();

  // the plans too, after any still being made
  planChain = planChain
    .then(() => rmSync(PLANS_DIR, { recursive: true, force: true }))
    .catch(error => console.error('[peixairada] eden: the plans not removed —', error.message));
}

/** A session said without saying it: what is kept beside it is known to be its own. */
const markOf = cookie => (cookie ? createHash('sha256').update(cookie).digest('hex').slice(0, 24) : null);

/** The last look, kept beside the state (2026-12-10): a restart starts from it, not from nothing — the card and the bar
 *  stay as they were till the first look after it is in. Who you are, the offices, the days, the floors, the faces;
 *  never the cookie. */
function keepLook() {
  const look = {
    session: markOf(eden.cookie), // whose it is: another session in the file by the next start, and it is nobody's
    me: eden.me,
    offices: eden.offices,
    home: eden.home,
    rules: eden.rules,
    usual: eden.usual,
    daysOf: eden.daysOf,
    days: eden.days,
    floors: eden.floors,
    floorsOf: eden.floorsOf,
    people: [...eden.people],
    pics: [...eden.pics],
    at: eden.at,
    historyAt: eden.historyAt,
  };

  try {
    privateDir(dirname(LOOK_FILE));
    writeFileSync(`${LOOK_FILE}.tmp`, JSON.stringify(look), { mode: 0o600 });
    renameSync(`${LOOK_FILE}.tmp`, LOOK_FILE);
  } catch (error) {
    console.error('[peixairada] eden: the look not kept —', error.message);
  }
}

/** At boot, before the first page asks: the look kept, its days past dropped. The first tick asks Eden again all the
 *  same (`lookedAt` 0); your bookings and the floors only when they are due, as before the restart. */
export function edenRestore(now = Date.now()) {
  if (eden.at || !readCookie()) return;
  let look = null;

  try {
    look = JSON.parse(readFileSync(LOOK_FILE, 'utf8'));
  } catch {
    // none kept, or not readable: the first tick asks Eden
  }

  if (!look || typeof look !== 'object' || !Array.isArray(look.days)) return;
  if (look.session !== markOf(eden.cookie)) return; // another session since, maybe another's
  const list = value => (Array.isArray(value) ? value : []);
  const today = dayKey(now);

  Object.assign(eden, {
    me: look.me || null,
    offices: list(look.offices),
    home: look.home || null,
    rules: look.rules || null,
    usual: list(look.usual),
    days: look.days.filter(day => typeof day?.date === 'string' && day.date >= today),
    floors: list(look.floors),
    floorsOf: look.floorsOf || null,
    at: Number(look.at) || 0,
    historyAt: Number(look.historyAt) || 0,
  });

  eden.daysOf = look.daysOf || null;
  if (eden.daysOf !== edenOffice()?.id) eden.days = []; // another office picked since, and not looked at yet
  for (const [id, person] of list(look.people)) eden.people.set(id, person);
  for (const [hash, url] of list(look.pics)) eden.pics.set(hash, url);

  // a plan gone from its folder is made again by the first look
  for (const floor of eden.floors) {
    floor.plan = floor.source && existsSync(planFile(floor.source.key)) ? floor.source.key : null;
    if (floor.source && !floor.plan) eden.floorsOf = null;
  }
}

let line = Promise.resolve();

/** After whatever is under way with Eden, and before anything else: a look, a press, a pass of the board's. Two at once
 *  would book, or let go, on days the other has since changed. */
export function edenInLine(work) {
  const mine = line.then(() => {
    readCookie();
    eden.working = eden.pasted;
    return work();
  });

  line = mine.then(
    () => {},
    () => {}, // whoever asked for it is told
  );

  return mine;
}

const another = () => Object.assign(new Error('the Eden session changed'), { quiet: true });
const rowsOk = (rows, ok) => Array.isArray(rows) && rows.every(ok);

/** What an answer must have to be one: GraphQL leaves out what failed and answers the rest, and a list that is not there
 *  is not an empty one. */
const done = out => typeof out?.failure === 'boolean'; // whether it was done is said, or it is looked for (`surely`)
const made = out => done(out) && (out.failure || out.returns?.reservation?.id);

const WHOLE = {
  CustomerColaBrowseLocationsQuery: data => data.me?.id && Array.isArray(data.me.locations?.edges),
  CustomerColaBrowseMyDesksQuery: data =>
    rowsOk(data.cola?.my_reservations, row => row?.id && row.location?.id && row.location.title != null),
  AvailableDesksQuery: data => rowsOk(data.cola?.available_desks, desk => desk?.id && desk.title != null),
  CustomerColaReservationsHistoryQuery: data => Array.isArray(data.cola?.reservation_history?.edges),
  CustomerColaBrowseFloorsQuery: data =>
    rowsOk(data.location?.floors, floor => floor?.id) && rowsOk(data.location.desks, desk => desk?.id),
  CustomerColaBrowseMapQuery: data => rowsOk(data.cola?.desk_reservations, row => row?.id),
  ColaDayInfoQuery: data => data.location?.id,
  CustomerBusinessDeskSettingsQuery: data => data.business?.id,
  CustomerColaReservationsBookDeskMutation: data => made(data.cola_reservations_create),
  CustomerColaReservationsEditDeskMutation: data => done(data.cola_reservations_edit),
  CustomerColaReservationsCancelDeskMutation: data => done(data.cola_reservations_cancel),
};

/** One call, as you, from inside `edenInLine`: what is under way stops here once the session is another, and what comes
 *  back to another is not taken. */
export async function edenAsk(op, query, variables = {}) {
  const cookie = readCookie();

  if (!cookie) throw Object.assign(new Error('not signed in to Eden'), { quiet: true });
  if (eden.pasted !== eden.working) throw another();

  const asked = eden.pasted;

  const response = await fetch(API, {
    method: 'POST',
    redirect: 'error', // the session goes to Eden's address alone
    signal: AbortSignal.timeout(20_000),
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      origin: ORIGIN,
      'x-gql-operation': op,
      cookie: `${COOKIE}=${cookie}`,
    },
    body: JSON.stringify({ operationName: op, query, variables }),
  }).catch(error => {
    throw Object.assign(new Error(`Eden did not answer (${error.cause?.code || error.name})`, { cause: error }), {
      unanswered: true,
    });
  });

  const data = await response.json().catch(() => null);

  readCookie();
  if (eden.pasted !== asked) throw another();
  if (!response.ok || !data) throw new Error(`Eden: HTTP ${response.status}`);

  if (signedOutIn(data)) {
    eden.signedOut = true;
    throw Object.assign(new Error('Eden answered as to someone signed out'), { signedOut: true });
  }

  if (!data.data) throw new Error(`Eden: ${data.errors?.[0]?.message || 'no answer'}`);

  if (WHOLE[op] && !WHOLE[op](data.data)) {
    throw new Error(`Eden: ${data.errors?.[0]?.message || 'only part of an answer'}`);
  }

  // the session's 62 days started over — only from an answer to you: signed out, the cookie Eden sets is nobody's
  const fresh = cookieFrom(response.headers.getSetCookie?.() || []);

  if (fresh && fresh !== cookie && Date.now() - eden.renewedAt > RENEW_MS && readCookie() === cookie) {
    eden.renewedAt = Date.now();

    try {
      writeCookie(fresh);
      if (eden.at && eden.me) keepLook(); // it is this session's by its mark
    } catch (error) {
      console.error('[peixairada] eden: the renewed session not kept —', error.message);
    }
  }

  return data.data;
}

// ---- the look -------------------------------------------------------------------------------------------------------

/** The office the board shows: the setup's by name, else the one most of your bookings are in, else the first. */
export function edenOffice() {
  const named = setup.eden?.office;

  return (
    (named && eden.offices.find(office => office.name === named)) ||
    eden.offices.find(office => office.id === eden.home) ||
    eden.offices[0] ||
    null
  );
}

export const officeDaysOf = office => setup.eden?.days || office?.days || [1, 2, 3, 4, 5];

/** The office's floors by name: its plans' when the map is read, else the floors of the desks seen free or yours. */
function floorNames(office) {
  if (office && eden.floorsOf === office.id && eden.floors.length) return eden.floors.map(floor => floor.name);

  const names = eden.days.flatMap(day => [...day.free.map(desk => desk.floor), day.mine?.floor]);

  return [...new Set(names.filter(Boolean))].sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
}

/** Your floor (2026-12-10): the setup's, while the office has one by that name. */
function yourFloor(office) {
  const named = setup.eden?.floor;

  return named && floorNames(office).includes(named) ? named : null;
}

/** The desk a day offers: the first of your usual ones free — on your floor, when you have one. */
export function pickOf(day, floor) {
  const free = floor ? day.free.filter(desk => desk.floor === floor) : day.free;
  const pick = eden.usual.map(entry => free.find(desk => desk.id === entry.id)).find(Boolean);

  return pick ? { id: pick.id, desk: pick.desk, floor: pick.floor } : null;
}

export async function freeOn(office, date) {
  const data = await edenAsk('AvailableDesksQuery', OPS.free, { locationId: office.id, date });

  return data.cola.available_desks.map(desk => ({
    id: desk.id,
    desk: String(desk.title || '').trim(),
    title: desk.title, // as Eden has it: what a booking is named
    floor: desk.parent_floor_location?.title || null,
  }));
}

/** A booking of yours as the board says it: its id, the desk (by id: `seat`), its name and floor. */
const mineOf = booking =>
  booking
    ? {
        id: booking.id,
        seat: booking.location?.id || null,
        desk: String(booking.location?.title || '').trim(),
        floor: booking.location?.parent_floor_location?.title || null,
        canCancel: booking.can_cancel !== false,
      }
    : null;

/** Your desk in an office on a day, or null. */
export async function myDeskOn(office, date) {
  const data = await edenAsk('CustomerColaBrowseMyDesksQuery', OPS.mine, {
    locationId: office.id,
    date,
    customerId: eden.me.id,
  });

  return mineOf(data.cola.my_reservations[0]);
}

/** Every booking of yours ahead, in any office, let go since or not: page by page till one is empty. Throws
 *  when they do not all come: a day not known to be without a desk is not one without. */
export async function bookingsAhead() {
  const rows = new Map();

  let offset = 0; // by what came, which may be fewer than asked for

  while (offset < HISTORY_MAX) {
    const had = rows.size;

    const data = await edenAsk('CustomerColaReservationsHistoryQuery', OPS.history, {
      offset,
      limit: HISTORY_PAGE,
      past: false,
      upcoming: true,
    });

    for (const edge of data.cola.reservation_history.edges) {
      if (!edge?.node?.id || !edge.node.start_at) throw new Error('Eden: a booking ahead not read whole');
      rows.set(edge.node.id, edge.node);
    }

    const page = data.cola.reservation_history.edges.length;

    if (!page) return [...rows.values()].filter(deskRow).map(rowOf);
    offset += page;
    if (rows.size === had) throw new Error('Eden: the same bookings ahead twice, so maybe not all'); // no further than before
  }

  throw new Error('Eden: more bookings ahead than the board reads');
}

// a room is no desk; what Eden does not say the kind of may be one
const deskRow = row => !row.location?.location_type || row.location.location_type === 'desk';
const rowOf = row => ({ id: row.id, date: dateOfStart(row.start_at), on: !row.is_cancelled });

/** The day a booking starts on: the one written in it when it says its own zone, as that is the office's; said in UTC,
 *  the day it is here. */
export function dateOfStart(start) {
  const text = String(start || '');
  const at = Date.parse(text);

  if (DATE_RE.test(text)) return text;
  if (!Number.isFinite(at)) return '';
  return /[+-](?!00:?00$)\d\d:?\d\d$/.test(text.slice(10)) ? text.slice(0, 10) : dayKey(at);
}

/** Something asked of Eden that may have been done though its answer was lost: `look` says whether it was — its answer
 *  then, else null. Not to be known either, it says so. */
async function surely(ask, look) {
  try {
    return await ask();
  } catch (error) {
    if (error.signedOut || error.quiet) throw error;
    let done;

    try {
      done = await look();
    } catch {
      throw Object.assign(
        new Error(`${error.message}. It may have gone through: check the day in Eden`, { cause: error }),
        {
          unanswered: true,
        },
      );
    }

    if (done) return done;
    throw error;
  }
}

const OVER = { failure: true, message: 'that day is over', returns: null };

/** A desk ({id, title}) of an office booked for a day as Eden's client books it — a day ahead from 00:00, today from now, the
 *  whole day: Eden's answer, `{failure, message, returns}`. */
export async function bookDesk(office, desk, date) {
  const today = dayKey(Date.now());

  if (date < today) return OVER;

  const input = {
    location_id: desk.id,
    owner_id: eden.me.id,
    title: desk.title,
    start_at_parts: { date, time: date === today ? hhmm() : '00:00' },
    end_at_parts: { date, time: '23:59' },
  };

  return surely(
    async () =>
      (await edenAsk('CustomerColaReservationsBookDeskMutation', OPS.book, { input })).cola_reservations_create,
    async () => {
      const mine = await myDeskOn(office, date);

      return mine?.seat === desk.id ? { failure: false, message: '', returns: { reservation: { id: mine.id } } } : null;
    },
  );
}

/** A booking moved to another desk ({id, title}), its day and hours as they were: Eden's answer. */
export async function moveDesk(office, date, reservationId, desk) {
  if (date < dayKey(Date.now())) return OVER;
  const input = { reservation_id: reservationId, location_id: desk.id, title: desk.title };

  return surely(
    async () => (await edenAsk('CustomerColaReservationsEditDeskMutation', OPS.edit, { input })).cola_reservations_edit,
    async () => {
      const mine = await myDeskOn(office, date);

      return mine?.id === reservationId && mine.seat === desk.id ? { failure: false, message: '' } : null;
    },
  );
}

/** A booking let go: Eden's answer. */
export async function cancelDesk(office, date, reservationId) {
  const input = { reservation_id: reservationId };

  return surely(
    async () =>
      (await edenAsk('CustomerColaReservationsCancelDeskMutation', OPS.cancel, { input })).cola_reservations_cancel,
    async () => ((await myDeskOn(office, date))?.id === reservationId ? null : { failure: false, message: '' }),
  );
}

/** A booking pressed on is the one Eden has for that day now: the same one, on the same desk. */
export const sameDesk = (mine, id, seat) => !!mine && !!id && mine.id === id && mine.seat === seat;

/** A desk of yours let go by a press on it as it was shown: why not, or null when it is gone. */
export async function dropDesk(office, date, id, seat) {
  const mine = await myDeskOn(office, date);

  if (mine && !sameDesk(mine, id, seat)) {
    await dayAgain(date);
    return `${mine.desk} is yours that day now. Press again if it is the one`;
  }

  if (mine && !mine.canCancel) return 'Eden does not let it go';
  const out = mine && (await cancelDesk(office, date, id)); // gone already, there is nothing to ask

  return out?.failure ? out.message || 'Eden did not cancel it' : null;
}

/** An answer the rest can do without: null when Eden does not give it. */
const ifSaid = error => {
  if (error.signedOut || error.quiet) throw error;
  return null;
};

/** One day: your desk on it, how full the office is, the desks free, who sits where. */
async function dayLook(office, date) {
  const vars = { locationId: office.id, date };
  const at = Date.now();

  // how full it is and who sits where: the card's bar and faces, and nothing else hangs on them
  const [mine, full, free, seated] = await allOf([
    myDeskOn(office, date),
    edenAsk('ColaDayInfoQuery', OPS.full, vars).catch(ifSaid),
    freeOn(office, date),
    edenAsk('CustomerColaBrowseMapQuery', OPS.people, vars).catch(ifSaid),
  ]);

  const taken = {};

  for (const row of seated?.cola?.desk_reservations || []) {
    const person = personOf(row.owner);

    if (row.location?.id && person && person !== eden.me.id) taken[row.location.id] = person;
  }

  if (mine) taken[mine.seat] = eden.me.id; // two questions, and someone may have moved between them: yours is yours

  const metrics = full?.location?.address?.team_safety_metrics;
  const count = value => (Number.isFinite(value) ? value : null);

  return {
    date,
    mine,
    booked: count(metrics?.reserved),
    total: count(metrics?.total_capacity),
    free: free.map(({ id, desk, floor }) => ({ id, desk, floor })),
    taken, // desk id → the person on it
    at, // when it was asked for
  };
}

// ---- the map --------------------------------------------------------------------------------------------------------

/** An address the board fetches a picture from: Eden's own, over https — or the tests' stand-in. */
export function imageUrl(text) {
  let url;

  try {
    url = new URL(text);
  } catch {
    return false; // not an address
  }

  if (faked) return url.origin === new URL(API).origin;
  return url.protocol === 'https:' && !url.port && !url.username && IMAGE_HOST.test(url.hostname);
}

const hashOf = (text, size) => createHash('sha1').update(text).digest('hex').slice(0, size);

/** Someone on a desk, kept by id: their name, and their picture by a hash of its address — the id, or null. */
function personOf(owner) {
  if (!owner?.id) return null;
  const url = typeof owner.profile_image_url === 'string' ? owner.profile_image_url : '';
  const pic = imageUrl(url) ? hashOf(url, 16) : null;

  if (pic) eden.pics.set(pic, url);
  eden.people.set(owner.id, { name: String(owner.name || '').trim(), pic });
  return owner.id;
}

/**
 * A floor as the page draws it: the box round its desks, MARGIN_M to spare, its width over its height (`ar`); each desk
 * a seat at its place in that box, 0–1 from the top left, and whose it is if it is someone's for good. Eden keeps a desk's
 * place in metres from the plan's middle, y up, and turns the plan's image by −rotation: so a place is turned back by
 * it, into the image's own frame, y down.
 */
export function floorOf(floor, desks) {
  const plan = floor?.cola_floor_plan;
  const turn = ((Number(plan?.rotation) || 0) * Math.PI) / 180;

  const places = desks.map(desk => {
    const east = Number(desk.cola_floor_plan_element?.position_x) || 0;
    const north = Number(desk.cola_floor_plan_element?.position_y) || 0;

    return {
      desk,
      x: east * Math.cos(turn) - north * Math.sin(turn),
      y: -(east * Math.sin(turn) + north * Math.cos(turn)),
    };
  });

  const box = {
    x0: Math.min(...places.map(place => place.x)) - MARGIN_M,
    y0: Math.min(...places.map(place => place.y)) - MARGIN_M,
    x1: Math.max(...places.map(place => place.x)) + MARGIN_M,
    y1: Math.max(...places.map(place => place.y)) + MARGIN_M,
  };

  const width = box.x1 - box.x0;
  const height = box.y1 - box.y0;
  const url = plan?.image?.image_url;
  const ppm = Number(plan?.pixels_per_m);

  return {
    id: floor.id,
    name: String(floor.title || '').trim() || 'Floor',
    ar: Number((width / height).toFixed(4)),
    seats: places
      .map(({ desk, x, y }) => {
        const owner = personOf(desk.cola_seat_assignment?.assignee);

        return {
          id: desk.id,
          desk: String(desk.title || '').trim(),
          x: Number(((x - box.x0) / width).toFixed(4)),
          y: Number(((y - box.y0) / height).toFixed(4)),
          ...(owner && { owner }),
        };
      })
      .sort((left, right) => left.desk.localeCompare(right.desk, 'en', { numeric: true })),
    plan: null, // its key once made
    source:
      typeof url === 'string' && imageUrl(url) && ppm > 0
        ? { url, ppm, box, key: hashOf(`${url}|${ppm}|${Object.values(box).map(value => value.toFixed(2))}|1`, 24) }
        : null,
  };
}

const planFile = key => join(PLANS_DIR, `${key}.png`);
let planChain = Promise.resolve();

/** The office's floors, and each one's plan made small in the background, one at a time — a plan made once, ever. */
async function mapLook(office) {
  const data = await edenAsk('CustomerColaBrowseFloorsQuery', OPS.floors, { locationId: office.id });
  const desks = data.location.desks.filter(desk => desk.cola_floor_plan_element);

  eden.floors = data.location.floors
    .map(floor => [floor, desks.filter(desk => desk.parent_floor_location?.id === floor.id)])
    .filter(([, here]) => here.length)
    .map(([floor, here]) => floorOf(floor, here));

  eden.floorsOf = office.id;

  for (const floor of eden.floors) {
    const { source } = floor;

    if (!source) continue;

    if (existsSync(planFile(source.key))) {
      floor.plan = source.key;
      continue;
    }

    planChain = planChain
      .then(() => makePlan(source))
      .then(
        () => {
          for (const each of eden.floors) if (each.source?.key === source.key) each.plan = source.key;
          edenSay();
        },
        error => console.error(`[peixairada] eden: the plan of ${floor.name} — ${error.message}`),
      );
  }

  const keep = new Set(eden.floors.map(floor => floor.source?.key).filter(Boolean));

  planChain = planChain
    .then(() => {
      for (const name of existsSync(PLANS_DIR) ? readdirSync(PLANS_DIR) : []) {
        if (!keep.has(name.replace(/\.png(\.tmp)?$/, ''))) rmSync(join(PLANS_DIR, name), { force: true });
      }
    })
    .catch(error => console.error('[peixairada] eden: the old plans not removed —', error.message));
}

async function fetchCapped(url, cap, ms) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(ms) });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const parts = [];
  let size = 0;

  // counted as it comes: how large it is said to be is not how large it is
  for await (const part of response.body || []) {
    size += part.length;
    if (size > cap) throw new Error('too large');
    parts.push(part);
  }

  return {
    body: Buffer.concat(parts),
    type: String(response.headers.get('content-type') || '')
      .split(';')[0]
      .trim(),
  };
}

/** A plan fetched, cropped to its box (metres from its middle, so pixels from the image's) and shrunk, into its file. */
async function makePlan({ url, ppm, box, key }) {
  const { body } = await fetchCapped(url, PLAN_BYTES, 120_000);
  const head = pngHeader(body);

  if (!head) throw new Error('not a PNG');

  const { png } = await planInk(
    body,
    {
      x0: head.width / 2 + box.x0 * ppm,
      y0: head.height / 2 + box.y0 * ppm,
      x1: head.width / 2 + box.x1 * ppm,
      y1: head.height / 2 + box.y1 * ppm,
    },
    PLAN_MAX,
  );

  privateDir(PLANS_DIR);
  writeFileSync(`${planFile(key)}.tmp`, png, { mode: 0o600 });
  renameSync(`${planFile(key)}.tmp`, planFile(key));
}

const pics = new Map(); // hash → a promise of {type, body}, the newest last

/** A picture's bytes, fetched once and kept in memory (PICS_KEPT): an image, never an SVG nor anything else. */
function picOf(hash) {
  let got = pics.get(hash);

  if (got) {
    pics.delete(hash);
    pics.set(hash, got);
    return got;
  }

  got = fetchCapped(eden.pics.get(hash), PIC_BYTES, 20_000).then(({ body, type }) => {
    if (!PIC_TYPES.includes(type)) throw new Error(`not a picture: ${type || 'no type'}`);
    return { body, type };
  });

  got.catch(() => pics.delete(hash));
  pics.set(hash, got);
  if (pics.size > PICS_KEPT) pics.delete(pics.keys().next().value);
  return got;
}

/** `/api/eden/pic/<hash>` and `/api/eden/plan/<key>`: a face, a floor's plan. */
async function imageRoute(res, path) {
  const [, kind, name] = path.match(/^\/api\/eden\/(pic|plan)\/([0-9a-f]+)$/) || [];
  let image = null;

  if (kind === 'plan' && eden.floors.some(floor => floor.plan === name) && existsSync(planFile(name))) {
    image = { type: 'image/png', body: readFileSync(planFile(name)) };
  }

  if (kind === 'pic' && eden.pics.has(name)) {
    try {
      image = await picOf(name);
    } catch (error) {
      return json(res, 502, { error: `Eden's picture: ${error.message}` });
    }
  }

  if (!image) return json(res, 404, { error: 'no such picture' });

  res.writeHead(200, {
    'content-type': image.type,
    'content-length': image.body.length,
    'cache-control': 'private, max-age=86400',
    'x-content-type-options': 'nosniff',
  });

  res.end(image.body);
}

/** Everything again: you, your offices and the rules, your usual desks (now and then), the next office days. */
export function edenLook(how = {}) {
  if (eden.busy) return eden.busy;

  eden.busy = edenInLine(() => lookNow(how)).finally(() => {
    eden.busy = null;
    edenSay();
  });

  edenSay(); // asking…
  return eden.busy;
}

/** The office and the days the setup asks for, and how many times that changed: there and back is another too. And the
 *  day it is: the days a look began on are not the ones it ends on past midnight. */
const placeAsked = () => JSON.stringify([eden.placed, setup.eden?.office, setup.eden?.days, dayKey(Date.now())]);

/** The days shown are of the office shown: another one now, and they are none of its. */
function placeDays() {
  if (eden.daysOf && eden.daysOf !== edenOffice()?.id) Object.assign(eden, { days: [], daysOf: null });
}

/** Everyone and every picture no longer on a desk shown, dropped. */
function prunePeople(days) {
  const here = new Set([eden.me.id, ...days.flatMap(day => Object.values(day.taken))]);

  for (const floor of eden.floors) for (const seat of floor.seats) here.add(seat.owner);
  for (const id of eden.people.keys()) if (!here.has(id)) eden.people.delete(id);
  const shown = new Set([...eden.people.values()].map(person => person.pic));

  for (const hash of eden.pics.keys()) if (!shown.has(hash)) eden.pics.delete(hash);
  for (const hash of pics.keys()) if (!shown.has(hash)) pics.delete(hash);
}

/** The look itself, from inside `edenInLine`: once more when another office was picked while it was on its way. */
async function lookNow(how = {}) {
  for (let place = null; place !== placeAsked() && eden.pasted === eden.working && !eden.signedOut;) {
    const again = place !== null;

    place = placeAsked();
    await lookOnce(again ? { history: true } : how, place);
  }
}

async function lookOnce({ history = false }, place) {
  try {
    const data = await edenAsk('CustomerColaBrowseLocationsQuery', OPS.locations);
    const was = eden.me?.id || eden.whose;

    if (was && was !== data.me.id) forgetLook(); // someone else's session now: their desks, not yours
    eden.whose = null;
    autoMine(data.me.id);
    eden.me = { id: data.me.id, name: data.me.name || '' };
    if (!eden.people.has(eden.me.id)) eden.people.set(eden.me.id, { name: eden.me.name, pic: null });

    const offices = data.me.locations.edges.map(edge => edge?.node).filter(node => node?.id);

    eden.offices = offices.map(node => {
      const setting = node.computed_employee_visitor_type?.setting;
      const days = (setting?.ts_days_of_week || []).filter(day => Number.isInteger(day)).map(day => day % 7);

      return {
        id: node.id,
        name: node.address?.customer_display_name || 'Office',
        days: days.length ? days : null,
        ahead: Number.isFinite(setting?.ts_reservation_window) ? setting.ts_reservation_window : null,
      };
    });

    placeDays();

    const business = await edenAsk('CustomerBusinessDeskSettingsQuery', OPS.rules).catch(ifSaid);
    const rules = business?.business.cola_reservable_setting;

    eden.rules = rules
      ? {
          checkIn: !!rules.desk_check_in_required,
          release: !!rules.allow_desk_release,
          hourly: !!rules.allow_hourly_desk_bookings,
        }
      : null;

    if (history || !eden.historyAt) {
      const rows = (
        await edenAsk('CustomerColaReservationsHistoryQuery', OPS.history, {
          offset: 0,
          limit: HISTORY_PAGE,
          past: true,
          upcoming: true,
        })
      ).cola.reservation_history.edges
        .map(edge => edge?.node)
        .filter(Boolean);

      const where = new Map();

      for (const row of rows) {
        const id = row.location?.root_location?.id;

        if (id && !row.is_cancelled) where.set(id, (where.get(id) || 0) + 1);
      }

      eden.home = [...where.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] || null;
      eden.usual = usualDesks(rows, edenOffice()?.id);
      eden.historyAt = Date.now();
      placeDays();
    }

    const office = edenOffice();

    if (office && (history || eden.floorsOf !== office.id)) {
      await mapLook(office).catch(error => {
        if (error.signedOut || error.quiet) throw error;
        console.error('[peixairada] eden: the floors —', error.message);
      });
    }

    const days = office ? await inTurns(shownDays(office), DAYS_AT_ONCE, date => dayLook(office, date)) : [];

    if (place !== placeAsked()) return; // the desks of an office no longer shown, or of yesterday's days
    Object.assign(eden, { days, daysOf: office?.id || null, checked: true });
    prunePeople(days);
    eden.error = null;
    eden.at = Date.now();
    eden.lookedOn = dayKey(eden.at);
    keepLook();
  } catch (error) {
    eden.error = error.signedOut || error.quiet ? null : error.message;
    if (!error.quiet && !error.signedOut) console.error('[peixairada] eden:', error.message);
  } finally {
    eden.lookedAt = eden.pasted === eden.working ? Date.now() : 0;
  }
}

// ---- what the page gets ---------------------------------------------------------------------------------------------

export function edenSummary() {
  const set = !!readCookie();
  const yours = set && !!eden.me; // the session gone, or another not looked at yet: what is here is nobody's to see
  const office = yours ? edenOffice() : null;
  const days = yours ? eden.days : [];
  const floors = office && eden.floorsOf === office.id ? eden.floors : [];
  const floor = yourFloor(office);

  const who = new Set([
    ...days.flatMap(day => Object.values(day.taken || {})),
    ...floors.flatMap(floor => floor.seats.map(seat => seat.owner).filter(Boolean)),
  ]);

  if (yours) who.add(eden.me.id);

  return {
    set,
    on: setup.eden?.on !== false,
    signedOut: eden.signedOut,
    who: yours ? eden.me.id : null, // a press says it back
    name: yours ? eden.me.name || null : null,
    office: office && {
      id: office.id,
      name: office.name,
      days: officeDaysOf(office),
      ahead: office.ahead,
      floors: floorNames(office),
      floor, // yours: the map opens on it, unless your desk that day is on another
    },
    offices: (yours ? eden.offices : []).map(({ id, name }) => ({ id, name })),
    rules: eden.rules,
    usual: yours ? eden.usual : [],
    days: days.map(day => ({ ...day, pick: pickOf(day, floor) })),
    floors: floors.map(({ id, name, ar, seats, plan }) => ({ id, name, ar, seats, plan })),
    people: Object.fromEntries([...who].filter(id => eden.people.has(id)).map(id => [id, eden.people.get(id)])),
    error: eden.error,
    at: eden.at,
    busy: !!eden.busy,
    remind: setup.eden?.remind || null,
    auto: yours && autoYours() ? autoSummary() : null, // what it did and watches is an account's
    n: eden.saidN, // the page takes no answer older than what it has: a GET in flight across a change (2026-12-10)
  };
}

/** Every page told, when what it would draw changed. */
export function edenSay() {
  const { n, ...summary } = edenSummary();
  const text = JSON.stringify(summary);

  if (text === eden.said) return;
  eden.said = text;
  eden.saidN = Math.max(n + 1, Date.now());
  broadcast('eden', { ...summary, n: eden.saidN });
}

/** The setup moved: another office, other days, on again — the days asked again; your floor or the reminder, only
 *  said (`was`: the setup's eden before, as JSON). */
export function edenSetupChanged(was = 'null') {
  const before = JSON.parse(was) || {};
  const now = setup.eden || {};

  if (JSON.stringify(before.auto) !== JSON.stringify(now.auto)) autoSetupChanged(before.auto, now.auto);

  if (['on', 'office', 'days'].every(key => JSON.stringify(before[key]) === JSON.stringify(now[key]))) {
    edenSay();
    return;
  }

  eden.placed++;
  if (before.office !== now.office) Object.assign(eden, { days: [], daysOf: null }); // the last one's desks are none of this one's
  eden.lookedAt = 0;
  if (setup.eden?.on !== false && readCookie()) edenLook({ history: true });
  else edenSay();
}

// ---- the clock ------------------------------------------------------------------------------------------------------

/** Every EDEN_TICK_MS: the days asked again when due, the reminder when it is time. */
export function edenTick(now = Date.now()) {
  if (setup.eden?.on === false || !readCookie() || eden.signedOut) return edenSay();
  const since = now - eden.lookedAt;
  // past midnight the days start from another one; one that failed is asked again sooner, and nothing else waits for it
  const stale = eden.error || (eden.lookedOn && eden.lookedOn !== dayKey(now));

  if (eden.busy) return;

  if (since >= (stale ? RETRY_MS : LOOK_MS) || (stale && !eden.error)) {
    edenLook({ history: now - eden.historyAt >= HISTORY_MS });
  } else {
    autoTick(now); // Book for me and Keep trying, never beside a look (it puts the days back)
    edenRemind(now);
  }
}

/** The day to remind you of now, or null: at the setup's hour, the next office day after today, when it has no desk of
 *  yours and was not told yet to you, in this office. `mark` is what is kept of that. */
function toRemind(now) {
  const at = setup.eden?.remind;

  // a look kept from before a start, or a day off not read yet, is no day to ask about
  if (!at || !eden.me || !eden.checked || eden.lookedOn !== dayKey(now) || !awaySettled()) return null;
  const due = new Date(now);

  due.setHours(Number(at.slice(0, 2)), Number(at.slice(3, 5)), 0, 0);
  if (now < due.getTime()) return null;
  const next = eden.days.find(day => day.date > dayKey(now) && !offWhy(day.date)); // a day you are not going: none
  const mark = next && [next.date, hashOf(`${eden.me.id} ${eden.daysOf}`, 12)].join(' ');

  return !next || next.mine || edenAlerted.includes(mark) ? null : { next, mark };
}

/** The reminder: once for a day, and on that day as Eden has it now — a desk booked elsewhere since the last look is one.
 *  Not read, it is asked again at the next tick. */
function edenRemind(now) {
  if (eden.reminding || !toRemind(now)) return;

  eden.reminding = edenInLine(async () => {
    const first = toRemind(Date.now());

    if (!first) return;
    await dayAgain(first.next.date);
    const still = toRemind(Date.now());

    if (still?.mark === first.mark) remindOf(still, Date.now());
  })
    .catch(error => {
      if (!error.signedOut && !error.quiet) console.error('[peixairada] eden: the reminder —', error.message);
    })
    .finally(() => {
      eden.reminding = null;
    });
}

function remindOf({ next, mark }, now) {
  const pick = pickOf(next, yourFloor(edenOffice()));
  const today = dayKey(now);

  setEdenAlerted([...edenAlerted.filter(one => one.slice(0, 10) >= today), mark]);
  saveState();

  const weekday = new Date(`${next.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
  const left = `${next.free.length} desk${next.free.length === 1 ? '' : 's'} free`;

  const evt = {
    kind: 'desk',
    sessionId: null,
    heading: 'Desk',
    title: `No desk for ${weekday}`,
    snippet: [left, pick && `${pick.desk}, one of yours, is free`].filter(Boolean).join(' — '),
    ts: new Date(now).toISOString(),
    quiet: !notificationsOn,
    date: next.date,
  };

  broadcast('alert', evt);
  if (notificationsOn) nativeNotify(evt.heading, evt.title, evt.snippet);
}

// ---- the routes -----------------------------------------------------------------------------------------------------

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const hhmm = (time = new Date()) =>
  `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;

/** A day of the days shown asked again after a booking or a cancel, in its place. */
export async function dayAgain(date) {
  const office = edenOffice();
  const fresh = await dayLook(office, date);

  eden.days = eden.days.map(day => (day.date === date ? fresh : day));
  keepLook();
  edenSay();
}

/** The floor and all of a desk booked, as a day shows yours. */
export const bookedMine = (id, desk, canCancel = true) => ({
  id: id || null,
  seat: desk.id,
  desk: desk.desk,
  floor: desk.floor || null,
  canCancel,
});

/** A booking made or let go, put in its day at once — Eden did it, whether or not the day can be read again after. */
export async function dayDone(date, mine) {
  eden.days = eden.days.map(day => (day.date === date ? { ...day, mine, at: Date.now() } : day));

  await dayAgain(date).catch(error => {
    keepLook();
    edenSay();
    if (!error.quiet) console.error('[peixairada] eden: the day not read again —', error.message);
  });
}

/** A day of the days shown that is not over, by a press on it. */
const dayShown = date =>
  DATE_RE.test(date || '') && date >= dayKey(Date.now()) ? eden.days.find(entry => entry.date === date) : undefined;

async function book(res, body) {
  const day = dayShown(body.date);

  if (!day) return json(res, 400, { error: 'not one of the days shown' });

  if (typeof body.desk !== 'string' || body.desk.length > 300) {
    return json(res, 400, { error: 'expected {date, desk}' });
  }

  const office = edenOffice();
  const mine = await myDeskOn(office, body.date); // as it is now: the same press may have gone through, its answer lost

  if (mine) {
    if (!sameDesk(day.mine, mine.id, mine.seat)) await dayDone(body.date, mine);

    return json(res, 409, {
      error: `${mine.desk} is yours that day already — swap it or cancel it`,
      eden: edenSummary(),
    });
  }

  const desk = (await freeOn(office, body.date)).find(entry => entry.id === body.desk);

  if (!desk) {
    await dayAgain(body.date);
    return json(res, 409, { error: 'that desk is not free any more', eden: edenSummary() });
  }

  const out = await bookDesk(office, desk, body.date);

  if (out.failure) {
    await dayAgain(body.date);
    return json(res, 409, { error: out.message || 'Eden did not book it', eden: edenSummary() });
  }

  const kept = autoNote(body.date); // a day that had a desk of yours: never booked again by the board

  await dayDone(body.date, bookedMine(out.returns.reservation.id, desk));
  return ended(res, kept);
}

/** What was pressed is done in Eden. What the board keeps of it may not be: said, as it would not hold past a start. */
const ended = (res, kept) =>
  kept ? json(res, 200, edenSummary()) : json(res, 500, { error: UNSAVED, eden: edenSummary() });

async function cancel(res, body) {
  const day = typeof body.id === 'string' && eden.days.find(entry => entry.mine?.id === body.id);

  if (!day) return json(res, 404, { error: 'not a desk of yours the board shows' });

  const why = await dropDesk(edenOffice(), day.date, body.id, body.seat);

  if (why) return json(res, 409, { error: why, eden: edenSummary() });
  const kept = autoNote(day.date, { letGo: true }); // let go: not booked again, nor watched

  await dayDone(day.date, null);
  return ended(res, kept);
}

/** Your desk that day swapped for a free one: Eden's edit of the booking, its days and hours as they were — never a
 *  cancel then a book, which could leave the day with no desk. Read back after: the desk Eden says is yours is what
 *  is said. */
async function move(res, body) {
  const day = dayShown(body.date);

  if (!day) return json(res, 400, { error: 'not one of the days shown' });

  if ([body.desk, body.id, body.seat].some(id => typeof id !== 'string' || id.length > 300)) {
    return json(res, 400, { error: 'expected {date, desk, id, seat}' });
  }

  const office = edenOffice();
  const mine = await myDeskOn(office, body.date); // not the one switched on another page meanwhile

  if (!sameDesk(mine, body.id, body.seat) || mine.seat === body.desk) {
    await dayDone(body.date, mine);

    const why = !mine
      ? 'no desk of yours that day — book one'
      : mine.seat === body.desk
        ? `${mine.desk} is yours already`
        : `${mine.desk} is yours that day now. Pick again`;

    return json(res, 409, { error: why, eden: edenSummary() });
  }

  const desk = (await freeOn(office, body.date)).find(entry => entry.id === body.desk);

  if (!desk) {
    await dayAgain(body.date);
    return json(res, 409, { error: 'that desk is not free any more', eden: edenSummary() });
  }

  const out = await moveDesk(office, body.date, mine.id, desk);

  await dayDone(body.date, out.failure ? mine : bookedMine(mine.id, desk, mine.canCancel));
  const now = eden.days.find(entry => entry.date === body.date)?.mine;

  if (out.failure || now?.seat !== desk.id) {
    const still = now ? ` — ${now.desk} is still yours` : '';

    return json(res, 409, { error: `${out.message || 'Eden did not move it'}${still}`, eden: edenSummary() });
  }

  return ended(res, autoNote(body.date, { moved: true })); // your own choice: nothing better is watched for
}

/** `/api/eden`: GET the summary; POST {who, away} — whose desks and days off the page shows — and {act: look | book {date, desk} | move {date, desk, id, seat} |
 *  cancel {id, seat} | undo {id} | off {date, on} | watch {date, on} | keep, free, again, leave {days}} (from undo on: eden-auto.mjs). `/api/eden/session`: PUT {cookie},
 *  write-only; DELETE signs the board out. `/api/eden/pic/<hash>`, `/api/eden/plan/<key>`: the map's pictures. */
export async function edenRoute(req, res, url, path) {
  if (/^\/api\/eden\/(pic|plan)\//.test(path)) {
    return req.method === 'GET' ? imageRoute(res, path) : json(res, 405, { error: 'GET' });
  }

  if (path === '/api/eden/session') {
    if (req.method === 'DELETE') {
      rmSync(EDEN_FILE, { force: true });
      readCookie();

      // what is under way ends at its next call, the cookie gone; what it had already is forgotten after it, never before:
      // its days and its eden-look.json would come back
      await edenInLine(() => {
        rmSync(EDEN_FILE, { force: true }); // one pasted just before had still been waiting its turn
        readCookie();
        forget();
      });

      edenSay();
      return json(res, 200, edenSummary());
    }

    if (req.method !== 'PUT') return json(res, 405, { error: 'PUT or DELETE' });
    const body = await jsonBody(req);

    const value = String(typeof body.cookie === 'string' ? body.cookie : '')
      .trim()
      .replace(new RegExp(`^${COOKIE}=`), '');

    if (!COOKIE_RE.test(value)) return json(res, 400, { error: `expected {cookie} — the value of ${COOKIE}` });
    eden.pasted++; // what is under way with the old session ends at its next call

    await edenInLine(async () => {
      writeCookie(value);
      eden.working = ++eden.pasted; // a press made while this waited was on the other's desks
      eden.signedOut = false;
      forgetLook(); // what you said of your days stays, if this is you again (`autoMine`)
      await lookNow({ history: true });
    });

    edenSay();
    return json(res, eden.signedOut ? 401 : 200, {
      ...edenSummary(),
      ...(eden.signedOut ? { error: 'Eden did not take that cookie' } : {}),
    });
  }

  if (path !== '/api/eden') return json(res, 404, { error: 'no such route' });
  if (req.method === 'GET') return json(res, 200, edenSummary());
  if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST' });
  const body = await jsonBody(req);

  if (!readCookie() || eden.signedOut) return json(res, 409, { error: 'not signed in to Eden — Settings › Eden' });

  if (body.act === 'look') {
    await eden.busy;
    await edenLook({ history: true });
    return json(res, 200, edenSummary());
  }

  // a page that has not heard yet of another account shows the other's desks and days off: nothing it says is for these
  const theirs = () => body.who !== eden.me?.id || (body.away ?? null) !== (edenSummary().auto?.who ?? null);

  const another = () =>
    json(res, 409, { error: 'The account changed, in Eden or BambooHR. Check the day again', eden: edenSummary() });

  if (eden.me && theirs()) return another();
  if (eden.me) autoSaid(body); // what you say of a day: a pass under way is to know it now, not after
  const { pasted } = eden;
  const on = { who: body.away ?? null, mark: awayMark() }; // as it was pressed, not as it is once this is its turn

  try {
    return await edenInLine(async () => {
      if (eden.pasted !== pasted) return another();
      if (!eden.me || !eden.days.length) await lookNow();
      if (!eden.me) return json(res, 502, { error: eden.error || 'Eden has not said who you are yet' });
      if (theirs()) return another();
      if (body.act === 'book') return book(res, body);
      if (body.act === 'move') return move(res, body);
      if (body.act === 'cancel') return cancel(res, body);

      if (['undo', 'off', 'watch', 'keep', 'free', 'again', 'leave'].includes(body.act)) {
        return autoRoute(res, body, on);
      }

      return json(res, 400, {
        error: 'expected {act: look | book | move | cancel | undo | off | watch | keep | free | again | leave}',
      });
    });
  } catch (error) {
    return json(res, error.signedOut ? 401 : 502, {
      error: error.signedOut ? 'Eden signed the board out' : error.message,
      eden: edenSummary(),
    });
  } finally {
    autoHeard(body);
    edenSay();
  }
}
