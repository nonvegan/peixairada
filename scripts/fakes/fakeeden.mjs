// A stand-in for Eden Workplace's client GraphQL (2026-12-10): the operations the board asks, answered by name (the
// `x-gql-operation` header, as Eden's client sends it) from a made-up office, on a loopback port, for the tests and the
// scenarios. Nothing here is parsed as GraphQL: each operation gets the shape server/eden.mjs reads.
//   import { startFakeEden } from './fakeeden.mjs';
//   const eden = await startFakeEden({ offices, taken, past });
//   … EDEN_API = eden.url, `<state dir>/eden-session` = eden.cookie … await eden.close();
// `offices`: [{id, name, days?, desks: [{id, title, floor, x?, y?, assignee?}], plans?: {floor: {ppm, width, height}}}]
// — HQ and Harbour by default; BIG_HQ a floor of ten desks and one of four, for the map. A desk with `x`, `y` (metres
// from its floor plan's middle, y up, as Eden's) is on the map; a floor in `plans` has a plan, a palette PNG drawn
// here (walls, a box per desk) and served at /plan/…, as Eden's CDN serves its own. `taken`: {date: [desk id]}, the
// desks others have that day: each its stand-in (PEOPLE, by the desk's place in the office), every other one with a
// picture at /pic/…. `past`: [{desk: title, date, office?}], bookings of yours for the history. `window`: how many
// hours ahead a day can be booked (Eden's `ts_reservation_window`); one further out is refused, as Eden refuses it.
// A request whose cookie is not one the fake handed out gets Eden's public schema (`me` no field); `signOut()` forgets
// them all. Every answer sets a fresh cookie, as Eden's: the old ones still work. `calls` counts each operation,
// `made` holds every booking, edit and cancel asked, `cookies` the cookie each request came with; `slow(ms)` has each
// GraphQL answer wait that long, as Eden's own take a moment; `hold(op, date?)` keeps the next one of an operation
// waiting — `await gate.reached`, then `gate.go()`; a date in `fixed` (a Set) has a booking Eden does not let go.
// `lose(op)` does the next one of an operation and answers nothing; `broken` (a Map of operation, or `<operation> <date>`
// → how) has each of them fail: 'error' no answer to speak of, 'null' the part asked for null beside an error, 'part' a
// list with a hole, 'mute' a mutation not done and nothing said of it, 'again' the first page whatever the offset, 'short' twenty a page however many were asked for, 'less' a
// list with one that says nothing of itself. The
// cookie such an answer sets begins `broken-`.
// `zone` is the office's, as `start_at` carries it ('+01:00'; by default this machine's).
import { createServer } from 'node:http';
import { pngWrite } from '../../lib/png.mjs';

const HQ = {
  id: 'loc-hq',
  name: 'HQ',
  desks: [
    { id: 'desk-hq-1', title: 'Spot 1', floor: '2nd Floor', x: -1, y: 0.8 },
    { id: 'desk-hq-2', title: 'Spot 2 ', floor: '2nd Floor', x: 1, y: 0.8 }, // Eden's titles carry spaces now and then
    { id: 'desk-hq-3', title: 'Spot 3', floor: '3rd Floor', x: -1, y: 0.8 },
    { id: 'desk-hq-4', title: 'Spot 4', floor: '3rd Floor', x: 1, y: 0.8 },
  ],
  plans: { '2nd Floor': { ppm: 50, width: 400, height: 300 }, '3rd Floor': { ppm: 50, width: 400, height: 300 } },
};

const HARBOUR = { id: 'loc-harbour', name: 'Harbour', desks: [{ id: 'desk-hb-1', title: 'Desk A', floor: 'Ground' }] };

/** HQ with a floor of ten desks round a long table and one of four: Spot 1–10, 11–14; Spot 14 is Kim Poe's for good. */
export const BIG_HQ = {
  id: 'loc-hq',
  name: 'HQ',
  desks: [
    ...Array.from({ length: 10 }, (_, at) => ({
      id: `desk-hq-${at + 1}`,
      title: `Spot ${at + 1}${at === 1 ? ' ' : ''}`,
      floor: '2nd Floor',
      x: -4.8 + (at % 5) * 2.4,
      y: at < 5 ? 1.5 : -1.5,
    })),
    ...Array.from({ length: 4 }, (_, at) => ({
      id: `desk-hq-${at + 11}`,
      title: `Spot ${at + 11}`,
      floor: '3rd Floor',
      x: -1.2 + (at % 2) * 2.4,
      y: at < 2 ? 1.4 : -1.4,
      ...(at === 3 && { assignee: 2 }),
    })),
  ],
  plans: { '2nd Floor': { ppm: 60, width: 1080, height: 600 }, '3rd Floor': { ppm: 60, width: 600, height: 480 } },
};

/** The people at the desks of others: stand-ins, never anyone's name. */
export const PEOPLE = [
  'Alex Doe',
  'Sam Roe',
  'Kim Poe',
  'Lee Moe',
  'Ana Coe',
  'Rui Loe',
  'Eva Noe',
  'Tom Hoe',
  'Ida Zoe',
];

/** A floor's plan, as Eden's are: a palette PNG, white, the walls dark, a box drawn round each desk's place. */
function planPng(desks, { ppm, width, height }) {
  const rows = Array.from({ length: height }, () => new Uint8Array(width));
  const put = (px, py, ink) => px >= 0 && py >= 0 && px < width && py < height && (rows[py][px] = ink);

  const frame = (left, top, right, bottom, thick, ink) => {
    for (let py = top; py <= bottom; py++) {
      for (let px = left; px <= right; px++) {
        if (px - left < thick || right - px < thick || py - top < thick || bottom - py < thick) put(px, py, ink);
      }
    }
  };

  frame(0, 0, width - 1, height - 1, 8, 1);

  for (const desk of desks) {
    const across = Math.round(width / 2 + desk.x * ppm);
    const down = Math.round(height / 2 - desk.y * ppm);
    const half = Math.round(0.35 * ppm);

    frame(across - half, down - half, across + half, down + half, 2, 2);
  }

  const raw = Buffer.alloc(height * (width + 1));

  rows.forEach((row, at) => raw.set(row, at * (width + 1) + 1));

  return pngWrite({
    width,
    height,
    type: 3,
    raw,
    palette: [
      [255, 255, 255],
      [68, 68, 68],
      [96, 96, 96],
    ],
  });
}

/** A face: a square of one colour, its hue the person's. */
function picPng(index) {
  const hue = (index * 67) % 360;

  const [red, green, blue] = [0, 8, 4].map(shift => {
    const at = (shift + hue / 30) % 12;

    return Math.round(255 * (0.55 - 0.3 * Math.max(-1, Math.min(at - 3, 9 - at, 1))));
  });

  const raw = Buffer.alloc(48 * (1 + 48 * 3));

  for (let py = 0; py < 48; py++) {
    for (let px = 0; px < 48; px++) raw.set([red, green, blue], py * (1 + 48 * 3) + 1 + px * 3);
  }

  return pngWrite({ width: 48, height: 48, type: 2, raw });
}

/** Today's date, local, as the board keys a day. */
const todayKey = () => {
  const now = new Date();

  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export async function startFakeEden({
  offices = [HQ, HARBOUR],
  taken = {},
  past = [],
  me = { id: 'cust-me', name: 'Me Myself' },
  cookie = 'fake-eden-session-0001',
  rules = { checkIn: false, release: true, hourly: false },
  window = 360, // hours ahead a day can be booked
  zone = null,
} = {}) {
  const calls = {};
  const made = [];
  let delay = 0;
  const fixed = new Set();
  const gates = [];
  const lost = [];
  const broken = new Map();
  const cookies = [];
  const valid = new Set([cookie]);
  let handed = 0;
  let seq = 0;

  // a day's first moment at the office, its zone said
  const startOf = date => {
    const late = -new Date(`${date}T00:00:00`).getTimezoneOffset();
    const two = number => String(Math.floor(Math.abs(number))).padStart(2, '0');

    return `${date}T00:00:00${zone ?? `${late < 0 ? '-' : '+'}${two(late / 60)}:${two(late % 60)}`}`;
  };

  const deskOf = id => {
    for (const office of offices) {
      const desk = office.desks.find(entry => entry.id === id);

      if (desk) return { desk, office };
    }

    return null;
  };

  const byTitle = (title, officeId) =>
    offices
      .filter(office => !officeId || office.id === officeId)
      .flatMap(office => office.desks.map(desk => ({ desk, office })))
      .find(entry => entry.desk.title.trim() === title);

  // yours: [{id, deskId, date, cancelled}], the past ones first
  const bookings = past.map(row => ({
    id: `res-${++seq}`,
    deskId: row.deskId || byTitle(row.desk, row.office)?.desk.id, // by id where a name is on two floors
    date: row.date,
    cancelled: false,
  }));

  const floorOf = desk => ({ id: `floor-${desk.floor}`, title: desk.floor });
  let base = '';

  // someone else's: a stand-in by the desk's place in its office, a picture for every other one
  const personAt = id => {
    const found = deskOf(id);
    const index = found ? found.office.desks.indexOf(found.desk) : 0;

    return personNamed(index % PEOPLE.length);
  };

  const personNamed = index => ({
    id: `cust-${index}`,
    name: PEOPLE[index],
    profile_image_url: index % 2 ? null : `${base}/pic/${index}.png`,
  });

  const mineOn = (officeId, date) =>
    bookings.filter(row => !row.cancelled && row.date === date && deskOf(row.deskId)?.office.id === officeId);

  const freeOn = (office, date) =>
    office.desks.filter(
      desk =>
        desk.assignee == null &&
        !(taken[date] || []).includes(desk.id) &&
        !mineOn(office.id, date).some(row => row.deskId === desk.id),
    );

  const answer = (op, vars) => {
    switch (op) {
      case 'CustomerColaBrowseLocationsQuery':
        return {
          me: {
            ...me,
            locations: {
              edges: offices.map(office => ({
                node: {
                  id: office.id,
                  address: { id: `addr-${office.id}`, customer_display_name: office.name },
                  computed_employee_visitor_type: {
                    id: 'evt',
                    setting: {
                      id: 'knox',
                      ts_reservation_window: window,
                      ts_days_of_week: office.days || [1, 2, 3, 4, 5],
                    },
                  },
                },
              })),
            },
          },
        };

      case 'CustomerBusinessDeskSettingsQuery':
        return {
          business: {
            id: 'biz',
            cola_reservable_setting: {
              id: 'crs',
              desk_check_in_required: rules.checkIn,
              allow_desk_release: rules.release,
              allow_hourly_desk_bookings: rules.hourly,
            },
          },
        };

      case 'CustomerColaBrowseMyDesksQuery':
        return {
          cola: {
            my_reservations: mineOn(vars.locationId, vars.date).map(row => {
              const { desk } = deskOf(row.deskId);

              return {
                id: row.id,
                can_cancel: !fixed.has(row.date),
                start_at: startOf(row.date),
                location: { id: desk.id, title: desk.title, parent_floor_location: floorOf(desk) },
              };
            }),
          },
        };

      case 'ColaDayInfoQuery': {
        const office = offices.find(entry => entry.id === vars.locationId);

        return {
          location: office && {
            id: office.id,
            address: {
              id: `addr-${office.id}`,
              team_safety_metrics: {
                reserved:
                  (taken[vars.date] || []).filter(id => deskOf(id)?.office === office).length +
                  mineOn(office.id, vars.date).length,
                total_capacity: office.desks.length,
              },
            },
          },
        };
      }

      case 'CustomerColaBrowseFloorsQuery': {
        const office = offices.find(entry => entry.id === vars.locationId);
        const floors = [...new Set((office?.desks || []).map(desk => desk.floor))];

        return {
          location: office && {
            id: office.id,
            floors: floors.map(floor => ({
              id: `floor-${floor}`,
              title: floor,
              cola_floor_plan: office.plans?.[floor]
                ? {
                    id: `plan-${floor}`,
                    pixels_per_m: office.plans[floor].ppm,
                    rotation: 0,
                    image: {
                      id: `img-${floor}`,
                      image_url: `${base}/plan/${office.id}/${encodeURIComponent(floor)}.png`,
                    },
                  }
                : null,
            })),
            desks: office.desks.map(desk => ({
              id: desk.id,
              title: desk.title,
              parent_floor_location: { id: `floor-${desk.floor}` },
              cola_floor_plan_element:
                desk.x == null ? null : { id: `el-${desk.id}`, position_x: desk.x, position_y: desk.y },
              cola_seat_assignment:
                desk.assignee == null ? null : { id: `seat-${desk.id}`, assignee: personNamed(desk.assignee) },
            })),
          },
        };
      }

      case 'CustomerColaBrowseMapQuery': {
        const office = offices.find(entry => entry.id === vars.locationId);

        return {
          cola: {
            desk_reservations: office
              ? [
                  ...(taken[vars.date] || [])
                    .filter(id => deskOf(id)?.office === office)
                    .map(id => ({ id: `theirs-${id}`, owner: personAt(id), location: { id } })),
                  ...mineOn(office.id, vars.date).map(row => ({
                    id: row.id,
                    owner: { ...me, profile_image_url: `${base}/pic/me.png` },
                    location: { id: row.deskId },
                  })),
                ]
              : [],
          },
        };
      }

      case 'AvailableDesksQuery': {
        const office = offices.find(entry => entry.id === vars.locationId);

        return {
          cola: {
            available_desks: office
              ? freeOn(office, vars.date).map(desk => ({
                  id: desk.id,
                  title: desk.title,
                  parent_floor_location: floorOf(desk),
                }))
              : [],
          },
        };
      }

      case 'CustomerColaReservationsHistoryQuery':
        return {
          cola: {
            reservation_history: {
              edges: bookings
                .filter(
                  row =>
                    (vars.past !== false || row.date >= todayKey()) &&
                    (vars.upcoming !== false || row.date < todayKey()),
                )
                .sort((left, right) => right.date.localeCompare(left.date))
                .slice(vars.offset || 0, (vars.offset || 0) + (vars.limit || 20))
                .map(row => {
                  const { desk, office } = deskOf(row.deskId);

                  return {
                    node: {
                      id: row.id,
                      start_at: startOf(row.date),
                      is_cancelled: row.cancelled,
                      location: {
                        id: desk.id,
                        title: desk.title,
                        location_type: 'desk',
                        root_location: { id: office.id },
                        parent_floor_location: desk.floor ? floorOf(desk) : null,
                      },
                    },
                  };
                }),
            },
          },
        };

      case 'CustomerColaReservationsBookDeskMutation': {
        const input = vars.input || {};
        const found = deskOf(input.location_id);

        made.push({ op: 'book', input });

        const date = input.start_at_parts?.date;
        const fail = message => ({ cola_reservations_create: { message, failure: true, returns: null } });

        if (!found || input.owner_id !== me.id) return fail('Location not found');

        if (new Date(`${date}T00:00:00`).getTime() - Date.now() > window * 3_600_000) {
          return fail('This date is outside of the reservation window');
        }

        if (!freeOn(found.office, date).includes(found.desk)) return fail('This desk is not available');
        if (mineOn(found.office.id, date).length) return fail('You already have a desk reservation on this day');
        const row = { id: `res-${++seq}`, deskId: found.desk.id, date, cancelled: false };

        bookings.push(row);

        return {
          cola_reservations_create: {
            message: 'Reservation created',
            failure: false,
            returns: { reservation: { id: row.id, title: found.desk.title } },
          },
        };
      }

      // the same booking on another desk: its day as it was, the desk only one free that day
      case 'CustomerColaReservationsEditDeskMutation': {
        const input = vars.input || {};
        const row = bookings.find(entry => entry.id === input.reservation_id && !entry.cancelled);
        const fail = message => ({ cola_reservations_edit: { message, failure: true, returns: null } });

        made.push({ op: 'edit', input });
        if (!row) return fail('Reservation not found');
        const found = input.location_id ? deskOf(input.location_id) : deskOf(row.deskId);

        if (!found) return fail('Location not found');

        if (found.desk.id !== row.deskId && !freeOn(found.office, row.date).includes(found.desk)) {
          return fail('This desk is not available');
        }

        row.deskId = found.desk.id;

        return {
          cola_reservations_edit: {
            message: 'Reservation updated',
            failure: false,
            returns: { reservation: { id: row.id, title: input.title ?? found.desk.title } },
          },
        };
      }

      case 'CustomerColaReservationsCancelDeskMutation': {
        const id = vars.input?.reservation_id;
        const row = bookings.find(entry => entry.id === id && !entry.cancelled);

        made.push({ op: 'cancel', id });
        if (!row) return { cola_reservations_cancel: { failure: true, message: 'Reservation not found' } };

        if (fixed.has(row.date)) {
          return { cola_reservations_cancel: { failure: true, message: 'This reservation cannot be cancelled' } };
        }

        row.cancelled = true;
        return { cola_reservations_cancel: { failure: false, message: 'Reservation cancelled' } };
      }

      default:
        return null;
    }
  };

  const server = createServer((req, res) => {
    // the CDN's: a plan, a face — public, no cookie
    const image = req.method === 'GET' && req.url.match(/^\/(plan|pic)\/(.+)\.png$/);

    if (image) {
      calls[`GET /${image[1]}`] = (calls[`GET /${image[1]}`] || 0) + 1;
      let body = null;

      if (image[1] === 'pic') {
        body = image[2] === 'me' ? picPng(5) : /^\d+$/.test(image[2]) ? picPng(Number(image[2])) : null;
      } else {
        const [officeId, floor] = image[2].split('/').map(decodeURIComponent);
        const office = offices.find(entry => entry.id === officeId);

        if (office?.plans?.[floor]) {
          body = planPng(
            office.desks.filter(desk => desk.floor === floor && desk.x != null),
            office.plans[floor],
          );
        }
      }

      res.writeHead(body ? 200 : 404, { 'content-type': body ? 'image/png' : 'text/plain' });
      return res.end(body || 'not found');
    }

    let raw = '';

    req.on('data', chunk => {
      raw += chunk;
    });

    req.on('end', () => setTimeout(respond, delay));

    function respond() {
      const op = String(req.headers['x-gql-operation'] || '');
      const sent = (req.headers.cookie || '').match(/(?:^|;\s*)_eden_session_production=([^;]*)/)?.[1] || null;
      const known = !!sent && valid.has(sent);
      let fresh = known ? `${cookie}-r${++handed}` : `anonymous-session-${++handed}`; // signed out, a session of no one's

      calls[op] = (calls[op] || 0) + 1;
      cookies.push(sent);
      if (known) valid.add(fresh);

      const send = body => {
        res.writeHead(200, {
          'content-type': 'application/json',
          'set-cookie': `_eden_session_production=${fresh}; domain=.eden.io; path=/; expires=${new Date(Date.now() + 62 * 86_400_000).toUTCString()}; secure; HttpOnly; SameSite=Lax`,
        });

        res.end(JSON.stringify(body));
      };

      let body = {};

      try {
        body = JSON.parse(raw || '{}');
      } catch {
        // not JSON: an empty ask, which Eden's GraphQL refuses below
      }

      if (req.method !== 'POST' || body.operationName !== op) {
        return send({ errors: [{ message: 'expected a POST naming its operation' }] });
      }

      // signed out: Eden's public schema, where nothing the board asks for is a field
      if (!known) {
        const type = /mutation/.test(body.query || '') ? 'CustomerPublic_RootMutation' : 'CustomerPublic_RootQuery';

        return send({
          errors: [
            {
              message: `Field '${/mutation/.test(body.query || '') ? 'cola_reservations_create' : 'me'}' doesn't exist on type '${type}'`,
              extensions: { code: 'undefinedField', typeName: type },
            },
          ],
        });
      }

      const vars = body.variables || {};
      const about = vars.date || vars.input?.start_at_parts?.date;

      const say = () => {
        const how = broken.get(`${op} ${about}`) ?? broken.get(op);

        if (how === 'again') return send({ data: answer(op, { ...vars, offset: 0 }) });
        if (how === 'short') return send({ data: answer(op, { ...vars, limit: 20 }) });

        if (how === 'less') {
          const data = answer(op, vars);
          const [top] = Object.values(data);

          Object.values(top)[0].edges.push({ node: {} });
          return send({ data });
        }

        if (how) {
          fresh = `broken-session-${++handed}`;
          valid.add(fresh);
        }

        if (how === 'mute') {
          const field = { Book: 'create', Edit: 'edit', Cancel: 'cancel' }[op.match(/Book|Edit|Cancel/)[0]];
          const data = { [`cola_reservations_${field}`]: { failure: null, message: null, returns: null } };

          return send({ data, errors: [{ message: 'Timeout' }] });
        }

        if (how === 'error') return send({ errors: [{ message: 'Internal server error' }] });
        const data = answer(op, vars);

        if (how) {
          const [top] = Object.keys(data);
          const [field] = Object.keys(data[top]);

          if (how === 'null') return send({ data: { [top]: { [field]: null } }, errors: [{ message: 'Timeout' }] });
          const list = data[top][field].edges || data[top][field];

          list.push(null);
          return send({ data, errors: [{ message: 'Timeout' }] });
        }

        if (lost.includes(op)) {
          lost.splice(lost.indexOf(op), 1);
          return req.socket.destroy();
        }

        send(data ? { data } : { errors: [{ message: `no such operation: ${op}` }] });
      };

      const gate = gates.find(entry => entry.op === op && (!entry.date || entry.date === about));

      if (!gate) return say();
      gates.splice(gates.indexOf(gate), 1);
      gate.arrive();
      gate.open.then(say);
    }
  });

  await /** @type {Promise<void>} */ (new Promise(resolve => server.listen(0, '127.0.0.1', resolve)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

  base = `http://127.0.0.1:${port}`;
  return {
    url: `http://127.0.0.1:${port}/customer`,
    cookie,
    calls,
    made,
    cookies,
    slow: ms => {
      delay = ms;
    },
    bookings,
    taken,
    fixed,
    broken,
    lose: op => lost.push(op),
    hold: (op, date = null) => {
      const gate = { op, date, arrive: null, go: null, reached: null, open: null };

      gate.reached = new Promise(resolve => (gate.arrive = resolve));
      gate.open = new Promise(resolve => (gate.go = resolve));
      gates.push(gate);
      return gate;
    },
    signOut: () => valid.clear(),
    close: () => new Promise(resolve => server.close(resolve)),
  };
}
