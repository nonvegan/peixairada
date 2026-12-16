// A stand-in for BambooHR's API (2026-12-15): the calls the board makes, answered from a made-up employee, on a loopback
// port, for the tests and the scenarios; the shapes are its documentation's.
//   import { startFakeBamboo } from './fakebamboo.mjs';
//   const bamboo = await startFakeBamboo({ kinds, requests, holidays, out });
//   … env BAMBOO_API = bamboo.url, `<state dir>/bamboo-session` = `acme ${bamboo.cookie}` … bamboo.decide(id, 'approved') …
// `kinds`: [{id, name, units?, balance, policy?}], the balance today; a later date's has the approved days till then
// taken off, unless `takes` is false. `requests`: [{start, end, status?, kind?, half?, days?}], yours: each weekday in
// it a day (8 hours, in hours), `days` {date: amount} instead when given. `holidays`: [{start, end?, name}]; `out`:
// [{name, start, end}]; `country` yours. A request without the session is a 401; `login` sends it to the sign-in page
// instead; `rotate` is the session the next answer sets in its place. `shut` (a Set of parts: employee,
// types, calculator, requests, whos_out) answers 403. `limit` (seconds) answers everything 429; `lose` takes the next
// write and drops the line before its answer; `blank` lists no request; `reach` is the last day who is out can start at.
// `down` answers everything 500; `garbled` lists rows that are no requests, `'days'` yours with no days in them; `twist` is put over the next one made; `bodyless` answers a write done with nothing (204); `id` is your employee number.
// `hold(text)` keeps the next request whose `METHOD path` has the text waiting: `await gate.reached`, then `gate.go()`.
// `calls` holds each request as `METHOD path status`, `sent` each body written.
import { createServer } from 'node:http';

const two = number => String(number).padStart(2, '0');
const keyOf = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const todayKey = () => keyOf(new Date());

/** The weekdays from a date to another, both in. */
function weekdays(from, to) {
  const out = [];
  const date = new Date(`${from}T12:00:00`);

  for (; keyOf(date) <= to; date.setDate(date.getDate() + 1)) {
    if (![0, 6].includes(date.getDay())) out.push(keyOf(date));
  }

  return out;
}

export async function startFakeBamboo({
  kinds = [
    { id: '78', name: 'Vacation', units: 'days', balance: 10, policy: 'manual' },
    { id: '79', name: 'Sick', units: 'days', balance: 0, policy: 'discretionary' },
  ],
  requests = [],
  holidays = [],
  out = [],
  takes = true,
  name = 'Max',
  country = 'Portugal',
} = {}) {
  const key = 'f'.repeat(40);
  const calls = [];
  const sent = [];
  let nextId = 1000;

  const fake = {
    limit: 0,
    lose: false,
    blank: false,
    refuse: false,
    shut: new Set(),
    takes,
    reach: '9999',
    session: key,
    rotate: null,
    country,
    login: false,
    down: false,
    garbled: /** @type {boolean | 'days'} */ (false),
    twist: null,
    bodyless: false,
    id: '7',
  };

  const gates = [];

  const kindOf = id => kinds.find(kind => kind.id === String(id));

  const make = ({
    start,
    end = start,
    status = 'requested',
    kind = kinds[0].id,
    half = false,
    days = null,
    note = '',
  }) => {
    const unit = kindOf(kind)?.units === 'hours' ? 8 : 1;
    const dates = days || Object.fromEntries(weekdays(start, end).map(date => [date, half ? unit / 2 : unit]));

    return { id: String(nextId++), start, end, status, kind: String(kind), dates, note, manager: '' };
  };

  const list = requests.map(make);
  const amountOf = request => Object.values(request.dates).reduce((sum, amount) => sum + amount, 0);

  const shown = request => ({
    id: request.id,
    employeeId: 'employeeId' in request ? request.employeeId : fake.id,
    name: `${name} Doe`,
    start: request.start,
    end: request.end,
    created: todayKey(),
    status: { status: request.status, lastChanged: todayKey(), lastChangedByUserId: '9' },
    type: { id: request.kind, name: kindOf(request.kind)?.name || 'Gone', icon: 'palm-trees' },
    amount: { unit: kindOf(request.kind)?.units || 'days', amount: amountOf(request) },
    dates: request.dates,
    notes: { ...(request.note && { employee: request.note }), ...(request.manager && { manager: request.manager }) },
    actions: {
      view: true,
      cancel: request.status === 'requested' || (request.status === 'approved' && request.start > todayKey()),
      edit: false,
      approve: false,
      deny: false,
    },
  });

  const balances = end =>
    kinds.map(kind => {
      const used = list
        .filter(request => request.status === 'approved' && request.kind === kind.id)
        .flatMap(request => Object.entries(request.dates))
        .filter(([date]) => fake.takes && date > todayKey() && date <= end)
        .reduce((sum, [, amount]) => sum + amount, 0);

      return {
        timeOffType: kind.id,
        name: kind.name,
        units: kind.units || 'days',
        balance: (kind.balance - used).toFixed(2),
        end,
        policyType: kind.policy || 'manual',
        usedYearToDate: used.toFixed(2),
      };
    });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fake');
    const path = url.pathname.replace(/^\/api\/v1/, '');
    let raw = '';

    for await (const chunk of req) raw += chunk;

    const gate = gates.find(entry => `${req.method} ${path}`.includes(entry.text));

    if (gate) {
      gates.splice(gates.indexOf(gate), 1);
      gate.arrive();
      await gate.open;
    }

    const send = (status, body, headers = {}) => {
      calls.push(`${req.method} ${path} ${status}`);
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };

    const no = (status, words) => send(status, undefined, { 'x-bamboohr-error-message': words });

    if (fake.login) {
      calls.push(`${req.method} ${path} 302`);
      res.writeHead(302, { location: '/login.php?r=%2Fhome' });
      return res.end();
    }

    if (fake.refuse || !String(req.headers.cookie).split('; ').includes(`PHPSESSID=${fake.session}`)) {
      return no(401, 'Not signed in');
    }

    if (fake.rotate) {
      fake.session = fake.rotate;
      fake.rotate = null;
      res.setHeader('set-cookie', [`PHPSESSID=${fake.session}; path=/; secure; HttpOnly`, 'seen=1; path=/']);
    }

    if (fake.down) return no(500, 'Something broke');
    if (fake.limit) return send(429, undefined, { 'retry-after': String(fake.limit) });
    const part = ['employees/0', 'types', 'calculator', 'requests', 'whos_out'].find(word => path.includes(word));

    if (fake.shut.has(part === 'employees/0' ? 'employee' : part)) return no(403, 'You do not have access');
    if (path === '/employees/0') return send(200, { id: fake.id, firstName: name, country: fake.country });
    if (path === `/employees/${fake.id}/time_off/calculator`) return send(200, balances(url.searchParams.get('end')));
    if (/^\/employees\/\d+\/time_off\/calculator$/.test(path)) return no(404, 'Employee not found');

    if (path === '/meta/time_off/types') {
      return send(200, {
        timeOffTypes: kinds
          .filter(kind => kind.ask !== false)
          .map(({ id, name: label, units = 'days' }) => ({ id, name: label, units, color: null, icon: null })),
        defaultHours: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day, at) => ({
          name: day,
          amount: at < 5 ? '8' : '0',
        })),
      });
    }

    if (path === '/time_off/requests') {
      const from = url.searchParams.get('start');
      const to = url.searchParams.get('end');

      if (url.searchParams.get('action') !== 'myRequests' || fake.blank) return send(200, []);
      if (fake.garbled === true) return send(200, [{}]);
      const rows = list.filter(request => request.end >= from && request.start <= to).map(shown);

      return send(200, fake.garbled ? rows.map(row => ({ ...row, dates: undefined })) : rows);
    }

    if (path === '/time_off/whos_out') {
      const from = url.searchParams.get('start');
      const to = url.searchParams.get('end');

      if (from > fake.reach) return no(400, 'The range is too far ahead');

      const rows = [
        ...holidays.map((day, at) => ({
          id: at + 1,
          type: 'holiday',
          name: day.name,
          start: day.start,
          end: day.end || day.start,
        })),
        ...out.map((entry, at) => ({ id: at + 50, type: 'timeOff', employeeId: at + 20, ...entry })),
      ];

      return send(
        200,
        rows.filter(row => row.end >= from && row.start <= to),
      );
    }

    const dropped = () => {
      fake.lose = false;
      calls.push(`${req.method} ${path} dropped`);
      res.socket?.destroy();
    };

    if (path === '/time-off/requests' && req.method === 'POST') {
      const body = JSON.parse(raw);
      const dates = Object.fromEntries(body.dailyAmounts.map(day => [day.date, day.amount]));
      const held = list.filter(request => ['approved', 'requested'].includes(request.status));

      sent.push(body);
      if (String(body.employeeId) !== fake.id) return send(403, { title: 'Forbidden', status: 403 });

      if (held.some(request => Object.keys(request.dates).some(date => date in dates))) {
        return send(422, { title: 'Unprocessable', status: 422, detail: 'This overlaps another request.' });
      }

      const request = make({
        start: body.startDate,
        end: body.endDate,
        kind: String(body.categoryId),
        days: dates,
        note: body.employeeNote,
      });

      list.push(Object.assign(request, fake.twist));
      fake.twist = null;
      if (fake.lose) return dropped();
      if (fake.bodyless) return send(204);
      return send(201, { id: Number(request.id), status: 'REQUESTED' });
    }

    const cancel = /^\/time-off\/requests\/(\d+)\/cancellations$/.exec(path);

    if (cancel && req.method === 'POST') {
      const request = list.find(entry => entry.id === cancel[1]);

      if (!request) return send(404, { title: 'Not found', status: 404 });
      if (!shown(request).actions.cancel) return send(409, { title: 'It has already started.', status: 409 });
      request.status = 'canceled';
      if (fake.lose) return dropped();
      if (fake.bodyless) return send(204);
      return send(200, { id: Number(request.id), status: 'CANCELED' });
    }

    return send(404, { title: `no ${req.method} ${path} here` });
  });

  await /** @type {Promise<void>} */ (new Promise(resolve => server.listen(0, '127.0.0.1', resolve)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

  return Object.assign(fake, {
    url: `http://127.0.0.1:${port}`,
    cookie: `PHPSESSID=${key}`,
    calls,
    sent,
    list,
    kinds,
    hold: text => {
      const gate = { text, arrive: null, go: null, reached: null, open: null };

      gate.reached = new Promise(resolve => (gate.arrive = resolve));
      gate.open = new Promise(resolve => (gate.go = resolve));
      gates.push(gate);
      return gate;
    },
    /** A request of yours made in BambooHR itself; its id. */
    add: request => list[list.push(make(request)) - 1].id,
    /** Your manager's word on one — approved, denied — or it cancelled (`canceled`); `note` theirs. */
    decide: (id, status, note = '') =>
      Object.assign(
        list.find(request => request.id === id),
        { status, manager: note },
      ),
    close: () =>
      new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  });
}
