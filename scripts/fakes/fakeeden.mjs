// A stand-in for Eden Workplace's client GraphQL (2026-12-10): the operations the board asks, answered by name (the
// `x-gql-operation` header, as Eden's client sends it) from a made-up office, on a loopback port, for the tests and the
// scenarios. Nothing here is parsed as GraphQL: each operation gets the shape server/eden.mjs reads.
//   import { startFakeEden } from './fakeeden.mjs';
//   const eden = await startFakeEden({ offices, taken, past });
//   … EDEN_API = eden.url, `<state dir>/eden-session` = eden.cookie … await eden.close();
// `offices`: [{id, name, days?, desks: [{id, title, floor}]}] — HQ and Harbour by default. `taken`: {date: [desk id]},
// the desks others have that day. `past`: [{desk: title, date, office?}], bookings of yours for the history.
// A request whose cookie is not one the fake handed out gets Eden's public schema (`me` no field); `signOut()` forgets
// them all. Every answer sets a fresh cookie, as Eden's: the old ones still work. `calls` counts each operation,
// `made` holds every booking and cancel asked, `cookies` the cookie each request came with.
import { createServer } from 'node:http';

const HQ = {
  id: 'loc-hq',
  name: 'HQ',
  desks: [
    { id: 'desk-hq-1', title: 'Spot 1', floor: '2nd Floor' },
    { id: 'desk-hq-2', title: 'Spot 2 ', floor: '2nd Floor' }, // Eden's titles carry spaces now and then
    { id: 'desk-hq-3', title: 'Spot 3', floor: '3rd Floor' },
    { id: 'desk-hq-4', title: 'Spot 4', floor: '3rd Floor' },
  ],
};

const HARBOUR = { id: 'loc-harbour', name: 'Harbour', desks: [{ id: 'desk-hb-1', title: 'Desk A', floor: 'Ground' }] };

export async function startFakeEden({
  offices = [HQ, HARBOUR],
  taken = {},
  past = [],
  me = { id: 'cust-me', name: 'Me Myself' },
  cookie = 'fake-eden-session-0001',
  rules = { checkIn: false, release: true, hourly: false },
} = {}) {
  const calls = {};
  const made = [];
  const cookies = [];
  const valid = new Set([cookie]);
  let handed = 0;
  let seq = 0;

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
    deskId: byTitle(row.desk, row.office)?.desk.id,
    date: row.date,
    cancelled: false,
  }));

  const floorOf = desk => ({ id: `floor-${desk.floor}`, title: desk.floor });

  const mineOn = (officeId, date) =>
    bookings.filter(row => !row.cancelled && row.date === date && deskOf(row.deskId)?.office.id === officeId);

  const freeOn = (office, date) =>
    office.desks.filter(
      desk => !(taken[date] || []).includes(desk.id) && !mineOn(office.id, date).some(row => row.deskId === desk.id),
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
                      ts_reservation_window: 360,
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
                can_cancel: true,
                start_at: `${row.date}T00:00:00+00:00`,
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
              edges: [...bookings]
                .sort((left, right) => right.date.localeCompare(left.date))
                .slice(vars.offset || 0, (vars.offset || 0) + (vars.limit || 20))
                .map(row => {
                  const { desk, office } = deskOf(row.deskId);

                  return {
                    node: {
                      id: row.id,
                      start_at: `${row.date}T00:00:00+00:00`,
                      is_cancelled: row.cancelled,
                      location: {
                        id: desk.id,
                        title: desk.title,
                        location_type: 'desk',
                        root_location: { id: office.id },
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

      case 'CustomerColaReservationsCancelDeskMutation': {
        const id = vars.input?.reservation_id;
        const row = bookings.find(entry => entry.id === id && !entry.cancelled);

        made.push({ op: 'cancel', id });
        if (!row) return { cola_reservations_cancel: { failure: true, message: 'Reservation not found' } };
        row.cancelled = true;
        return { cola_reservations_cancel: { failure: false, message: 'Reservation cancelled' } };
      }

      default:
        return null;
    }
  };

  const server = createServer((req, res) => {
    let raw = '';

    req.on('data', chunk => {
      raw += chunk;
    });

    req.on('end', () => {
      const op = req.headers['x-gql-operation'] || '';
      const sent = (req.headers.cookie || '').match(/(?:^|;\s*)_eden_session_production=([^;]*)/)?.[1] || null;
      const known = !!sent && valid.has(sent);
      const fresh = known ? `${cookie}-r${++handed}` : `anonymous-session-${++handed}`; // signed out, a session of no one's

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
      } catch {}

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

      const data = answer(op, body.variables || {});

      send(data ? { data } : { errors: [{ message: `no such operation: ${op}` }] });
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/customer`,
    cookie,
    calls,
    made,
    cookies,
    bookings,
    taken,
    signOut: () => valid.clear(),
    close: () => new Promise(resolve => server.close(resolve)),
  };
}
