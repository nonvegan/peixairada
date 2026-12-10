// Eden (2026-12-10): your desk at the office, from Eden Workplace — the next office days, the desk you have on each, how
// full the office is, and a desk booked or cancelled from the board.
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { STATE_FILE } from './env.mjs';
import { json, jsonBody } from './http.mjs';
import { nativeNotify } from './notify.mjs';
import { dayKey } from './lunch.mjs';
import { setup } from './setup.mjs';
import { broadcast } from './sse.mjs';
import { edenAlerted, notificationsOn, saveState, setEdenAlerted } from './state.mjs';

// Eden's public API (public-api.eden.io, a token an admin makes) reads bookings and makes none, so the board speaks
// what Eden's own web app does: GraphQL at gapi.eden.io/customer, signed in by your session — the cookie
// `_eden_session_production` (httponly, on .eden.io, good for 62 days), pasted once in Settings › Eden or written into
// EDEN_FILE by hand; a file changed under it is read again. Every answer hands back a fresh cookie with the 62 days
// started over, and the old one still works: the newest goes back into the file now and then (RENEW_MS), so a board
// in use stays signed in. Signed out, Eden does not refuse: it answers with its public schema, where `me` is no field
// (`signedOutIn`) — then nothing more is asked until a new cookie comes. The operations carry the names Eden's client
// gives them, their fields trimmed to what the board reads. What the page gets has no cookie in it: names, desks,
// counts. The cookie goes to EDEN_API alone (the tests' stand-in, scripts/fakes/fakeeden.mjs).
const API = process.env.EDEN_API || 'https://gapi.eden.io/customer';
const ORIGIN = 'https://customers.eden.io'; // the web app's, as its requests carry it
const COOKIE = '_eden_session_production';
const COOKIE_RE = /^[\w%+/=.-]{16,4096}$/;

export const EDEN_FILE = join(dirname(STATE_FILE), 'eden-session');
export const EDEN_TICK_MS = Number(process.env.EDEN_TICK_MS || 60_000);

const LOOK_MS = 30 * 60_000; // the days asked again
const HISTORY_MS = 6 * 3_600_000; // your bookings, for the usual desks and the office you go to
const RENEW_MS = 15 * 60_000; // a renewed cookie written back at most this often
const DAYS_SHOWN = 5;
const USUAL_MAX = 5;

const OPS = {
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
  free: `query AvailableDesksQuery($locationId: ID!, $date: Date!) {
  cola { available_desks(location_id: $locationId, date: $date, ignore_assigned: true) {
    id title parent_floor_location { id title } } } }`,
  history: `query CustomerColaReservationsHistoryQuery($offset: Int, $limit: Int, $past: Boolean!, $upcoming: Boolean!) {
  cola { reservation_history(offset: $offset, limit: $limit, past: $past, upcoming: $upcoming) {
    edges { node { id start_at is_cancelled location { id title location_type root_location { id } } } } } } }`,
  book: `mutation CustomerColaReservationsBookDeskMutation($input: ColaReservations_CreateInput!) {
  cola_reservations_create(input: $input) { message failure returns { reservation { id title } } } }`,
  cancel: `mutation CustomerColaReservationsCancelDeskMutation($input: ColaReservations_CancelInput!) {
  cola_reservations_cancel(input: $input) { failure message } }`,
};

const eden = {
  cookie: null,
  cookieAt: 0, // the file's mtime when read: another is read again
  renewedAt: 0,
  me: null, // {id, name}
  offices: [], // [{id, name, days, ahead}]
  home: null, // the office most of your bookings are in
  rules: null, // {checkIn, release, hourly}
  days: [], // the next office days, as dayLook made them
  usual: [], // [{desk, count}], most booked first
  signedOut: false,
  error: null,
  at: 0, // the last look that went through
  lookedOn: null, // the day it was
  lookedAt: 0,
  historyAt: 0,
  busy: null, // the look in flight
  said: '',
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

/** Your usual desks in an office: the desks your bookings there name, most booked first, the newest breaking a tie. */
export function usualDesks(rows, officeId) {
  const desks = new Map();

  for (const row of rows) {
    if (row?.is_cancelled || row?.location?.location_type !== 'desk') continue;
    if (officeId && row.location.root_location?.id !== officeId) continue;
    const desk = String(row.location.title || '').trim();

    if (!desk) continue;
    const seen = desks.get(desk) || { desk, count: 0, last: '' };

    seen.count++;
    if (String(row.start_at || '') > seen.last) seen.last = String(row.start_at);
    desks.set(desk, seen);
  }

  return [...desks.values()]
    .sort((left, right) => right.count - left.count || right.last.localeCompare(left.last))
    .slice(0, USUAL_MAX)
    .map(({ desk, count }) => ({ desk, count }));
}

/** The setup's eden, shaped: {on?: false, office?: name, days?: [0–6], remind?: 'HH:MM'} — or why not. */
export function cleanEden(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'expected {office?, days?, remind?}' };
  }

  const out = {};

  if (input.on === false) out.on = false;
  if (typeof input.office === 'string' && input.office.trim()) out.office = input.office.trim().slice(0, 120);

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

  return { eden: out };
}

// ---- the session ----------------------------------------------------------------------------------------------------

/** The cookie as the file has it now — read again when the file changed (a new one pasted, or written by hand). */
function readCookie() {
  let stat;

  try {
    stat = statSync(EDEN_FILE);
  } catch {
    eden.cookie = null;
    eden.cookieAt = 0;
    return null;
  }

  if (stat.mtimeMs !== eden.cookieAt) {
    eden.cookieAt = stat.mtimeMs;

    const raw = readFileSync(EDEN_FILE, 'utf8')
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

function forget() {
  Object.assign(eden, { me: null, offices: [], home: null, rules: null, days: [], usual: [], error: null, at: 0 });
  Object.assign(eden, { lookedAt: 0, lookedOn: null, historyAt: 0 });
}

async function edenAsk(op, query, variables = {}) {
  const cookie = readCookie();

  if (!cookie) throw Object.assign(new Error('not signed in to Eden'), { quiet: true });

  const response = await fetch(API, {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      origin: ORIGIN,
      'x-gql-operation': op,
      cookie: `${COOKIE}=${cookie}`,
    },
    body: JSON.stringify({ operationName: op, query, variables }),
  });

  const data = await response.json().catch(() => null);

  if (!response.ok || !data) throw new Error(`Eden: HTTP ${response.status}`);

  if (signedOutIn(data)) {
    eden.signedOut = true;
    throw Object.assign(new Error('Eden answered as to someone signed out'), { signedOut: true });
  }

  // the session's 62 days started over — only from an answer to you: signed out, the cookie Eden sets is nobody's
  const fresh = cookieFrom(response.headers.getSetCookie?.() || []);

  if (fresh && fresh !== cookie && Date.now() - eden.renewedAt > RENEW_MS && readCookie() === cookie) {
    eden.renewedAt = Date.now();
    writeCookie(fresh);
  }

  if (!data.data) throw new Error(`Eden: ${data.errors?.[0]?.message || 'no answer'}`);
  return data.data;
}

// ---- the look -------------------------------------------------------------------------------------------------------

/** The office the board shows: the setup's by name, else the one most of your bookings are in, else the first. */
function edenOffice() {
  const named = setup.eden?.office;

  return (
    (named && eden.offices.find(office => office.name === named)) ||
    eden.offices.find(office => office.id === eden.home) ||
    eden.offices[0] ||
    null
  );
}

const officeDaysOf = office => setup.eden?.days || office?.days || [1, 2, 3, 4, 5];

async function freeOn(office, date) {
  const data = await edenAsk('AvailableDesksQuery', OPS.free, { locationId: office.id, date });

  return (data.cola?.available_desks || []).map(desk => ({
    id: desk.id,
    desk: String(desk.title || '').trim(),
    title: desk.title, // as Eden has it: what a booking is named
    floor: desk.parent_floor_location?.title || null,
  }));
}

/** One day: your desk on it, how full the office is, the desks free — and the first of your usual ones among them. */
async function dayLook(office, date) {
  const vars = { locationId: office.id, date };

  const [mine, full, free] = await Promise.all([
    edenAsk('CustomerColaBrowseMyDesksQuery', OPS.mine, { ...vars, customerId: eden.me.id }),
    edenAsk('ColaDayInfoQuery', OPS.full, vars),
    freeOn(office, date),
  ]);

  const booking = mine.cola?.my_reservations?.[0];
  const metrics = full.location?.address?.team_safety_metrics;
  const usual = eden.usual.map(entry => entry.desk);
  const pick = usual.map(desk => free.find(entry => entry.desk === desk)).find(Boolean) || null;

  return {
    date,
    mine: booking
      ? {
          id: booking.id,
          desk: String(booking.location?.title || '').trim(),
          floor: booking.location?.parent_floor_location?.title || null,
          canCancel: booking.can_cancel !== false,
        }
      : null,
    booked: metrics?.reserved ?? null,
    total: metrics?.total_capacity ?? null,
    free: free.map(({ id, desk, floor }) => ({ id, desk, floor })),
    pick: pick && { id: pick.id, desk: pick.desk, floor: pick.floor },
  };
}

/** Everything again: you, your offices and the rules, your usual desks (now and then), the next office days. */
export function edenLook({ history = false } = {}) {
  if (eden.busy) return eden.busy;

  eden.busy = (async () => {
    try {
      const data = await edenAsk('CustomerColaBrowseLocationsQuery', OPS.locations);

      eden.me = { id: data.me.id, name: data.me.name || '' };

      eden.offices = (data.me.locations?.edges || []).map(({ node }) => {
        const setting = node.computed_employee_visitor_type?.setting;
        const days = (setting?.ts_days_of_week || []).filter(day => Number.isInteger(day)).map(day => day % 7);

        return {
          id: node.id,
          name: node.address?.customer_display_name || 'Office',
          days: days.length ? days : null,
          ahead: setting?.ts_reservation_window ?? null,
        };
      });

      const rules = (await edenAsk('CustomerBusinessDeskSettingsQuery', OPS.rules)).business?.cola_reservable_setting;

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
            limit: 50,
            past: true,
            upcoming: true,
          })
        ).cola?.reservation_history?.edges?.map(edge => edge.node);

        const where = new Map();

        for (const row of rows || []) {
          const id = row.location?.root_location?.id;

          if (id && !row.is_cancelled) where.set(id, (where.get(id) || 0) + 1);
        }

        eden.home = [...where.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] || null;
        eden.usual = usualDesks(rows || [], edenOffice()?.id);
        eden.historyAt = Date.now();
      }

      const office = edenOffice();

      eden.days = office ? await Promise.all(officeDays(officeDaysOf(office)).map(date => dayLook(office, date))) : [];
      eden.error = null;
      eden.at = Date.now();
      eden.lookedOn = dayKey(eden.at);
    } catch (error) {
      eden.error = error.signedOut || error.quiet ? null : error.message;
      if (!error.quiet && !error.signedOut) console.error('[peixairada] eden:', error.message);
    } finally {
      eden.busy = null;
      eden.lookedAt = Date.now();
      edenSay();
    }
  })();

  edenSay(); // asking…
  return eden.busy;
}

// ---- what the page gets ---------------------------------------------------------------------------------------------

export function edenSummary() {
  const office = edenOffice();

  return {
    set: !!readCookie(),
    on: setup.eden?.on !== false,
    signedOut: eden.signedOut,
    name: eden.me?.name || null,
    office: office && { id: office.id, name: office.name, days: officeDaysOf(office), ahead: office.ahead },
    offices: eden.offices.map(({ id, name }) => ({ id, name })),
    rules: eden.rules,
    usual: eden.usual,
    days: eden.days,
    error: eden.error,
    at: eden.at,
    busy: !!eden.busy,
    remind: setup.eden?.remind || null,
  };
}

/** Every page told, when what it would draw changed. */
function edenSay() {
  const summary = edenSummary();
  const text = JSON.stringify(summary);

  if (text === eden.said) return;
  eden.said = text;
  broadcast('eden', summary);
}

/** The setup moved: another office, other days — the days asked again. */
export function edenSetupChanged() {
  eden.lookedAt = 0;
  if (setup.eden?.on !== false && readCookie()) edenLook({ history: true });
  else edenSay();
}

// ---- the clock ------------------------------------------------------------------------------------------------------

/** Every EDEN_TICK_MS: the days asked again when due, the reminder when it is time. */
export function edenTick(now = Date.now()) {
  if (setup.eden?.on === false || !readCookie() || eden.signedOut) return edenSay();
  // past midnight the days start from another one
  const due = now - eden.lookedAt >= LOOK_MS || (eden.lookedOn && eden.lookedOn !== dayKey(now));

  if (!eden.busy && due) edenLook({ history: now - eden.historyAt >= HISTORY_MS });
  edenRemind(now);
}

/** At the setup's hour, the next office day after today with no desk of yours: an alert, once for that day. */
function edenRemind(now) {
  const at = setup.eden?.remind;

  if (!at || !eden.at) return;
  const due = new Date(now);

  due.setHours(Number(at.slice(0, 2)), Number(at.slice(3, 5)), 0, 0);
  if (now < due.getTime()) return;
  const next = eden.days.find(day => day.date > dayKey(now));

  if (!next || next.mine || edenAlerted === next.date) return;
  setEdenAlerted(next.date);
  saveState();

  const weekday = new Date(`${next.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
  const left = `${next.free.length} desk${next.free.length === 1 ? '' : 's'} free`;

  const evt = {
    kind: 'desk',
    sessionId: null,
    heading: 'Desk',
    title: `No desk for ${weekday}`,
    snippet: [left, next.pick && `${next.pick.desk}, one of yours, is free`].filter(Boolean).join(' — '),
    ts: new Date(now).toISOString(),
    quiet: !notificationsOn,
    date: next.date,
  };

  broadcast('alert', evt);
  if (notificationsOn) nativeNotify(evt.heading, evt.title, evt.snippet);
}

// ---- the routes -----------------------------------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const hhmm = (time = new Date()) =>
  `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;

/** A day of the days shown asked again after a booking or a cancel, in its place. */
async function dayAgain(date) {
  const office = edenOffice();
  const fresh = await dayLook(office, date);

  eden.days = eden.days.map(day => (day.date === date ? fresh : day));
  edenSay();
}

async function book(res, body) {
  const day = eden.days.find(entry => entry.date === body.date);

  if (!DATE_RE.test(body.date || '') || !day) return json(res, 400, { error: 'not one of the days shown' });

  if (typeof body.desk !== 'string' || body.desk.length > 300) {
    return json(res, 400, { error: 'expected {date, desk}' });
  }

  if (day.mine) return json(res, 409, { error: `${day.mine.desk} is yours that day already — cancel it first` });

  const office = edenOffice();
  const desk = (await freeOn(office, body.date)).find(entry => entry.id === body.desk);

  if (!desk) {
    await dayAgain(body.date);
    return json(res, 409, { error: 'that desk is not free any more', eden: edenSummary() });
  }

  // as Eden's client sends it: a day ahead from 00:00, today from now; a desk is the whole day
  const made = await edenAsk('CustomerColaReservationsBookDeskMutation', OPS.book, {
    input: {
      location_id: desk.id,
      owner_id: eden.me.id,
      title: desk.title,
      start_at_parts: { date: body.date, time: body.date === dayKey(Date.now()) ? hhmm() : '00:00' },
      end_at_parts: { date: body.date, time: '23:59' },
    },
  });

  const out = made.cola_reservations_create;

  await dayAgain(body.date);

  if (!out || out.failure) {
    return json(res, 409, { error: out?.message || 'Eden did not book it', eden: edenSummary() });
  }

  return json(res, 200, edenSummary());
}

async function cancel(res, body) {
  const day = typeof body.id === 'string' && eden.days.find(entry => entry.mine?.id === body.id);

  if (!day) return json(res, 404, { error: 'not a desk of yours the board shows' });

  const out = (
    await edenAsk('CustomerColaReservationsCancelDeskMutation', OPS.cancel, { input: { reservation_id: body.id } })
  ).cola_reservations_cancel;

  await dayAgain(day.date);

  if (!out || out.failure) {
    return json(res, 409, { error: out?.message || 'Eden did not cancel it', eden: edenSummary() });
  }

  return json(res, 200, edenSummary());
}

/** `/api/eden`: GET the summary; POST {act: look | book {date, desk} | cancel {id}}. `/api/eden/session`: PUT {cookie},
 *  write-only; DELETE signs the board out. */
export async function edenRoute(req, res, url, path) {
  if (path === '/api/eden/session') {
    if (req.method === 'DELETE') {
      rmSync(EDEN_FILE, { force: true });
      readCookie();
      forget();
      edenSay();
      return json(res, 200, edenSummary());
    }

    if (req.method !== 'PUT') return json(res, 405, { error: 'PUT or DELETE' });
    const body = await jsonBody(req);

    const value = String(typeof body.cookie === 'string' ? body.cookie : '')
      .trim()
      .replace(new RegExp(`^${COOKIE}=`), '');

    if (!COOKIE_RE.test(value)) return json(res, 400, { error: `expected {cookie} — the value of ${COOKIE}` });
    writeCookie(value);
    eden.signedOut = false;
    forget();
    await edenLook({ history: true });
    return json(res, eden.signedOut ? 401 : 200, {
      ...edenSummary(),
      ...(eden.signedOut && { error: 'Eden did not take that cookie' }),
    });
  }

  if (req.method === 'GET') return json(res, 200, edenSummary());
  if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST' });
  const body = await jsonBody(req);

  if (!readCookie() || eden.signedOut) return json(res, 409, { error: 'not signed in to Eden — Settings › Eden' });
  if (eden.busy) await eden.busy; // a look in flight would put back the days as they were

  try {
    if (body.act === 'look') {
      await edenLook({ history: true });
      return json(res, 200, edenSummary());
    }

    if (!eden.me || !eden.days.length) await edenLook();
    if (body.act === 'book') return await book(res, body);
    if (body.act === 'cancel') return await cancel(res, body);
    return json(res, 400, { error: 'expected {act: look | book | cancel}' });
  } catch (error) {
    return json(res, error.signedOut ? 401 : 502, {
      error: error.signedOut ? 'Eden signed the board out' : error.message,
    });
  } finally {
    edenSay();
  }
}
