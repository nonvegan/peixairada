// A stand-in for Nectar's web backend (2026-12-10): the calls the board makes — you and your points, the company's values,
// the feed, a colleague by name, a shoutout sent and deleted, a token renewed — on a loopback port, for the tests and the
// scenarios. A request without one of its tokens in `a_nectar` is a 401, as Nectar's; one `expire()`d says `jwt expired`.
//   import { startFakeNectar } from './fakenectar.mjs';
//   const nectar = await startFakeNectar({ people: [{ username: 'adalopes', full_name: 'Ada Lopes' }],
//     received: [{ from: 'adalopes', points: 5, value: 'Craft', text: 'for the review', ago: 60 }] });
//   … env NECTAR_API = nectar.url, the token in <state dir>/nectar-token … nectar.give('adalopes', '+5 #Craft thanks') …
// `me`: {id, username, full_name, giveable, redeemable}; `values`: the company's, without #; `company`: fields over the
// defaults (points hidden, no approval); `suspicious`: words that make a shoutout come back with Nectar's doubts, sent
// only with `user_warned`. `calls` holds each request as `METHOD path status`; `sent` each shoutout's body Nectar took.
// Set on the returned fake: `silent` takes a shoutout and answers nothing, the connection dropped (a send that may
// have gone); `hideSent` leaves your own out of the feed (one waiting there, or not listed yet); `slow` has every answer
// wait that many ms; `uuids` has the feed say the uuid a send was answered with; `undated` takes one without a Date; `pageSize` is the feed's; `doubts` are what a suspicious one comes back with. `broken` is a Map of
// `METHOD path` → {status, text, after}: answered so instead, `after` doing it first. `hold('METHOD path')` keeps the next
// such request waiting: `await gate.reached`, then `gate.go()`. `join({id, username, full_name, …}, {values, company})` is
// another account, in this company or its own, and returns its token.
import { createServer } from 'node:http';

const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A token shaped as Nectar's: a JWT, made `iat` (seconds), not signed by anyone. */
export const fakeToken = (iat = Math.floor(Date.now() / 1000), nth = 0) =>
  `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ email: 'me@acme.test', action: 'login', sessionID: `s${nth}`, iat })}.c2lnbmVk${nth}`;

/** @typedef {{ id?: number, username: string, full_name: string, department?: string, giveable?: number,
 *    redeemable?: number }} FakePerson */
/** @param {{ me?: Partial<FakePerson>, people?: FakePerson[], values?: string[], company?: Record<string, unknown>,
 *    received?: { from: string, points?: number, value?: string, text?: string, ago?: number }[], iat?: number,
 *    suspicious?: string | null }} [knobs] */
export async function startFakeNectar({
  me = {},
  people = [],
  values = ['Ownership', 'Craft', 'Kindness'],
  received = [],
  company = {},
  iat,
  suspicious = null,
} = {}) {
  const calls = [];
  const sent = [];
  const tokens = new Set([fakeToken(iat)]);
  const accounts = new Map(); // token → {user, values, company}: the first one's otherwise
  const holds = [];
  const broken = new Map();
  const expired = new Set();
  let nextId = 9000;
  let tokenN = 1;

  const first = Object.assign(
    { id: 101, username: 'me', full_name: 'Me Myself', department: 'Platform', giveable: 50, redeemable: 120 },
    me,
  );

  const folk = people.map((person, index) => ({ id: 201 + index, department: 'Engineering', ...person }));
  const all = () => [first, ...[...accounts.values()].map(account => account.user), ...folk];
  const byName = name => all().find(person => person.username === name);

  const brief = person =>
    person && {
      id: person.id,
      username: person.username,
      full_name: person.full_name,
      email: `${person.username}@acme.test`,
      image: null,
    };

  const feed = [];

  const fake = {
    silent: false,
    hideSent: false,
    slow: 0,
    uuids: false,
    undated: false,
    pageSize: 10,
    doubts: /** @type {unknown} */ ([{ reason: 'This looks like a trade of points' }]),
  };

  const add = (sender, command, at = Date.now()) => {
    const mentioned = [...command.matchAll(/(?:^|\s)@([a-zA-Z0-9_]+)/g)].map(match => byName(match[1])).filter(Boolean);

    const item = {
      id: String(nextId++),
      user_id: sender.id,
      type: 'Shoutout',
      command,
      created: Math.floor(at / 1000),
      private: false,
      hidden_from_leaderboard: false,
      mentions_arr: mentioned.map(person => person.username),
      comments: [],
      sender: brief(sender),
      mentioned: mentioned.map(brief),
      recognition_activity_reactions: [],
    };

    feed.unshift(item);
    feed.sort((left, right) => right.created - left.created);
    return item;
  };

  for (const gift of received) {
    add(
      byName(gift.from),
      [`@${first.username}`, gift.points ? `+${gift.points}` : '', `#${gift.value || values[0]}`, gift.text || '']
        .filter(Boolean)
        .join(' '),
      Date.now() - (gift.ago ?? 60) * 60_000,
    );
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;
    const token = String(req.headers.a_nectar);

    const what = `${req.method} ${path}`;

    const send = (status, body) => {
      const bad = broken.get(what);

      calls.push(`${what} ${bad?.status ?? status}`);
      if (fake.undated && req.method === 'POST' && status === 200) res.sendDate = false;
      res.writeHead(bad?.status ?? status, { 'content-type': bad ? 'text/html' : 'application/json' });
      res.end(bad ? (bad.text ?? '') : JSON.stringify(body));
    };

    let raw = '';

    for await (const chunk of req) raw += chunk;
    const gate = holds.findIndex(hold => hold.what === what);

    if (gate >= 0) {
      const [hold] = holds.splice(gate, 1);

      hold.came();
      await hold.open;
    }

    if (broken.has(what) && !broken.get(what).after) return send(200, null);
    const account = accounts.get(token) || { user: first, values, company };
    const { user } = account;

    if (fake.slow) await new Promise(resolve => setTimeout(resolve, fake.slow));

    if (expired.has(token) && path !== '/authentication/refresh-token') return send(401, { message: 'jwt expired' });
    if (!tokens.has(token) && !expired.has(token)) return send(401, { message: 'Unauthorized' });

    if (req.method === 'GET' && path === '/user/initial') {
      return send(200, {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: `${user.username}@acme.test`,
        giveable_points: url.searchParams.get('points') === 'true' ? user.giveable : undefined,
        redeemable_points: url.searchParams.get('points') === 'true' ? user.redeemable : undefined,
        recognition_admin: false,
        company: {
          points_ratio: 10,
          require_points: false,
          shoutout_approval: 'DISABLED',
          hide_activity_points: true,
          core_values_name: 'Values',
          ...account.company,
        },
      });
    }

    if (req.method === 'GET' && path === '/company/core-values') {
      return send(
        200,
        account.values.map((name, index) => ({ id: 30 + index, label: `#${name}`, position: index, active: true })),
      );
    }

    if (req.method === 'GET' && path === '/recognition-activity/filter') {
      let users = [];

      try {
        users = JSON.parse(url.searchParams.get('filters')).users.map(String);
      } catch {
        // no filters: everyone's
      }

      return send(
        200,
        feed
          .filter(item => !fake.hideSent || item.sender.id !== user.id)
          .filter(
            item =>
              !users.length ||
              users.includes(String(item.sender.id)) ||
              item.mentioned.some(person => users.includes(String(person.id))),
          )
          .slice((Number(url.searchParams.get('page') || 1) - 1) * fake.pageSize)
          .slice(0, fake.pageSize),
      );
    }

    if (req.method === 'GET' && path === '/user/tribute-search') {
      const words = (url.searchParams.get('searchString') || '').toLowerCase();

      if (words.length < 3) return send(200, []);

      return send(
        200,
        all()
          .filter(person => `${person.full_name} ${person.username}`.toLowerCase().includes(words))
          .slice(0, Number(url.searchParams.get('limit')) || 8)
          .map(person => ({
            key: person.full_name,
            value: person.username,
            full_name: person.full_name,
            image: null,
            id: person.id,
            department: person.department,
            job_title: null,
            email: `${person.username}@acme.test`,
            username: person.username,
            uuid: `u-${person.id}`,
          })),
      );
    }

    if (req.method === 'POST' && path === '/recognition-activity') {
      let body = {};

      try {
        body = JSON.parse(raw);
      } catch {
        // not JSON: an empty shoutout, refused below
      }

      const command = String(body.command?.command || '');
      const points = Number(/(?:^|\s)\+(\d+)/.exec(command)?.[1] || 0);
      const to = [...command.matchAll(/(?:^|\s)@([a-zA-Z0-9_]+)/g)].map(match => byName(match[1]));

      if (!to.length || to.some(person => !person)) return send(200, { error: 'Mention someone in your company' });
      if (!/(?:^|\s)#[a-zA-Z0-9]+/.test(command)) return send(200, { error: 'Add a value' });
      if (points * to.length > user.giveable) return send(200, { error: 'Not enough points' });

      if (suspicious && command.includes(suspicious) && !body.user_warned) {
        return send(200, { suspicions: fake.doubts });
      }

      user.giveable -= points * to.length;
      sent.push(body);
      const item = add(user, command);

      item.points_each = points;
      if (fake.uuids) item.uuid = `a-${item.id}`;

      if (fake.silent) {
        calls.push(`${req.method} ${path} dropped`);
        return res.socket?.destroy();
      }

      return send(200, { activityUuid: `a-${item.id}`, pendingApproval: false });
    }

    let match;

    if (req.method === 'DELETE' && (match = /^\/recognition-activity\/(\d+)$/.exec(path))) {
      const index = feed.findIndex(item => item.id === match[1] && item.sender.id === user.id);

      if (index < 0) return send(404, { message: 'Not found' });
      const [item] = feed.splice(index, 1);

      user.giveable += (item.points_each || 0) * item.mentioned.length;
      return send(200, { ok: true });
    }

    if (req.method === 'GET' && path === '/authentication/refresh-token') {
      const fresh = fakeToken(Math.floor(Date.now() / 1000), tokenN++);

      tokens.add(fresh);
      if (accounts.has(token)) accounts.set(fresh, account);
      return send(200, { newToken: fresh });
    }

    return send(404, { message: `no ${req.method} ${path} here` });
  });

  await /** @type {Promise<void>} */ (new Promise(resolve => server.listen(0, '127.0.0.1', resolve)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());

  return Object.assign(fake, {
    url: `http://127.0.0.1:${port}`,
    token: [...tokens][0],
    calls,
    sent,
    feed,
    me: first,
    broken,
    folk,
    hold: what => {
      let came;
      let go;
      const reached = new Promise(resolve => (came = resolve));
      const open = new Promise(resolve => (go = resolve));

      holds.push({ what, came, open });
      return { reached, go };
    },
    join: (person, own = {}) => {
      const token = fakeToken(undefined, tokenN++);

      tokens.add(token);

      accounts.set(token, {
        user: { department: 'Platform', giveable: 50, redeemable: 0, ...person },
        values,
        company,
        ...own,
      });

      return token;
    },
    /** One of yours, sent from Nectar's own page so many minutes ago. */
    sendAs: (command, ago = 0) => add(first, command, Date.now() - ago * 60_000),
    /** A shoutout from someone, as their own Nectar would send it. */
    give: (from, command) => add(byName(from), command),
    /** Every token refused from now on, as a sign-out elsewhere. */
    signOut: () => {
      tokens.clear();
      expired.clear();
    },
    /** This token expired: refused with `jwt expired` but traded for a new one. */
    expire: token => {
      tokens.delete(token);
      expired.add(token);
    },
    tokens,
    close: () => new Promise(resolve => server.close(resolve)),
  });
}
