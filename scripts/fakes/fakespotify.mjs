// A stand-in for Spotify (2026-12-06): its accounts service (the authorize page, the token call) and the Web API's player
// calls the board makes, on one loopback port, for the tests and the scenarios; what there is to play and the reads of it
// are spotifycatalog.mjs's (`catalog`).
//   import { startFakeSpotify } from './fakespotify.mjs';
//   const spotify = await startFakeSpotify({ premium: true });
//   … SPOTIFY_API = SPOTIFY_ACCOUNTS = spotify.url, setup.music = { source: 'spotify', clientId: spotify.clientId } …
//   await spotify.close();
// `/authorize` answers as a signed-in user who says yes (`deny` says no): a 302 to the redirect with a code and the state.
// `/api/token` checks the code's PKCE verifier and redirect, and turns refresh tokens (the old one no longer works).
// The player is `player` (null: nothing anywhere, a 204), `tracks` what it goes through and `index` where it is, `context`
// the set they are (null: songs started by name), `queued` what was added; `devices` lists what can play. Knobs:
// `grant` (the scopes given whatever was asked: a sign-in from before the board asked for your library),
// `premium` (false: a player command is PREMIUM_REQUIRED), `expire()` (the next call's access token is refused, 401),
// `player.actions = {disallows: {toggling_shuffle: true, …}}` (what cannot be turned for what plays: a 403),
// `limit(s)` (the next call is a 429 with Retry-After), `revoke()` (every refresh token refused), `bare` (nothing is
// queued), `hold('GET /v1/me/player')` (the next such call waits: `{reached, go()}`; `go(what)` with an answer of
// yours, `{status, body, headers}`, in its place), `image(id, res)` (true: it answered for that cover itself — another type, a redirect, too much of it). `calls`
// counts `METHOD path`; `bodies` holds each JSON body by the same key. The queue is what was added, then the tracks after
// the one playing, round.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { cover, makeCatalog } from './spotifycatalog.mjs';

export async function startFakeSpotify({ premium = true, deny = false, playing = true, grant = null } = {}) {
  const clientId = randomBytes(16).toString('hex');
  const calls = {};
  const bodies = {};
  const codes = new Map(); // code -> {challenge, redirect, scope}
  const refreshes = new Map(); // token -> the scopes it carries, as `access`
  const access = new Map();
  let url = '';
  const catalog = makeCatalog(() => url);

  const devices = [
    { id: 'dev-here', name: hostname().replace(/\.local$/, ''), type: 'Computer', volume_percent: 60, is_active: true },
    { id: 'dev-kitchen', name: 'Kitchen speaker', type: 'Speaker', volume_percent: 40, is_active: false },
  ];

  const held = new Map(); // `METHOD path` -> {reach, gone}: calls held back

  const fake = {
    clientId,
    /** @type {(key: string) => {reached: Promise<void>, go: (what?: {status: number, body?: any, headers?: any}) => void}} */
    hold(key) {
      let reach;
      let go;
      const reached = /** @type {Promise<void>} */ (new Promise(resolve => (reach = resolve)));
      const gone = new Promise(resolve => (go = resolve));

      held.set(key, { reach, gone });
      return { reached, go };
    },
    calls,
    bodies,
    catalog,
    tracks: catalog.lists.friday.songs,
    context: 'spotify:playlist:friday',
    index: 0,
    queued: [],
    over: null, // one of `queued`, playing
    devices,
    premium,
    deny,
    grant,
    player: playing ? { is_playing: true, progress_ms: 30_000, shuffle_state: false, repeat_state: 'off' } : null,
    image: null,
    bare: false,
    expireNext: false,
    limitNext: 0,
    expire() {
      fake.expireNext = true;
    },
    limit(seconds) {
      fake.limitNext = seconds;
    },
    revoke() {
      refreshes.clear();
      access.clear();
    },
    get refreshes() {
      return [...refreshes.keys()];
    },
  };

  const current = () => catalog.plain(fake.over || fake.tracks[fake.index]);

  const playerNow = () =>
    fake.player && {
      ...fake.player,
      item: current(),
      context: fake.context && { type: fake.context.split(':')[1], uri: fake.context },
      device: devices.find(device => device.is_active) || null,
    };

  /** The set's songs after the one playing, round: as they are, or shuffled — the same way each time, backwards. */
  const rest = () => {
    const after = fake.tracks.map((_, at) => (fake.index + at + 1) % fake.tracks.length);

    return fake.player?.shuffle_state ? [...after.slice(0, -1).reverse(), ...after.slice(-1)] : after;
  };

  const step = by => {
    if (by > 0 && fake.queued.length) fake.over = fake.queued.shift();
    else {
      if (by > 0) fake.index = rest()[0];
      else if (!fake.over) fake.index = (fake.index - 1 + fake.tracks.length) % fake.tracks.length;
      fake.over = null;
    }

    fake.player.progress_ms = 0;
  };

  /** A play with something to play: a set, from a song of it on, or songs by name. False: not here. */
  const startAt = ({ context_uri: set, offset, uris }) => {
    const songs = set ? catalog.of(set) : uris.map(uri => catalog.songs.find(one => one.uri === uri));

    if (!songs?.length || songs.includes(undefined)) return false;
    Object.assign(fake, { tracks: songs, context: set || null, over: null });
    fake.index = Math.max(0, offset?.uri ? songs.findIndex(one => one.uri === offset.uri) : 0);
    fake.player.progress_ms = 0;
    return true;
  };

  const server = createServer((req, res) => {
    const where = new URL(req.url, 'http://x');
    const key = `${req.method} ${where.pathname}`;

    calls[key] = (calls[key] || 0) + 1;

    const send = (code, body, headers = {}) => {
      res.writeHead(code, { 'content-type': 'application/json', ...headers });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };

    let raw = '';

    req.on('data', chunk => {
      raw += chunk;
    });

    req.on('end', async () => {
      const wait = held.get(key);

      if (wait) {
        held.delete(key);
        wait.reach();
        const own = await wait.gone;

        if (own) return send(own.status, own.body, own.headers);
      }

      if (raw && req.headers['content-type']?.includes('json')) bodies[key] = JSON.parse(raw);

      if (key === 'GET /authorize') {
        const ask = where.searchParams;
        const back = new URL(ask.get('redirect_uri'));

        if (ask.get('client_id') !== clientId || ask.get('code_challenge_method') !== 'S256') {
          return send(400, { error: 'invalid_request' });
        }

        if (fake.deny) back.searchParams.set('error', 'access_denied');
        else {
          const code = randomBytes(12).toString('hex');

          codes.set(code, {
            challenge: ask.get('code_challenge'),
            redirect: ask.get('redirect_uri'),
            scope: fake.grant ?? ask.get('scope'),
          });

          back.searchParams.set('code', code);
        }

        back.searchParams.set('state', ask.get('state'));
        res.writeHead(302, { location: back.href });
        return res.end();
      }

      if (key === 'POST /api/token') {
        const form = new URLSearchParams(raw);

        if (form.get('client_id') !== clientId) return send(400, { error: 'invalid_client' });
        let ok = false;
        let scope = '';

        if (form.get('grant_type') === 'authorization_code') {
          const given = codes.get(form.get('code'));

          codes.delete(form.get('code'));

          ok =
            !!given &&
            given.redirect === form.get('redirect_uri') &&
            createHash('sha256')
              .update(form.get('code_verifier') || '')
              .digest('base64url') === given.challenge;

          scope = given?.scope;
        } else if (form.get('grant_type') === 'refresh_token') {
          scope = refreshes.get(form.get('refresh_token'));
          ok = refreshes.delete(form.get('refresh_token'));
        }

        if (!ok) return send(400, { error: 'invalid_grant', error_description: 'Invalid authorization code' });
        const token = randomBytes(12).toString('hex');
        const refresh = randomBytes(12).toString('hex');

        access.set(token, scope);
        refreshes.set(refresh, scope);

        return send(200, {
          access_token: token,
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: refresh,
          scope,
        });
      }

      if (where.pathname.startsWith('/image/')) {
        if (fake.image?.(where.pathname.split('/')[2], res)) return;
        res.writeHead(200, { 'content-type': 'image/png' });
        return res.end(cover(where.pathname.split('/')[2]));
      }

      const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');

      if (fake.expireNext) {
        fake.expireNext = false;
        access.delete(bearer);
      }

      if (!access.has(bearer)) return send(401, { error: { status: 401, message: 'The access token expired' } });

      if (fake.limitNext) {
        const wait = fake.limitNext;

        fake.limitNext = 0;
        return send(429, undefined, { 'retry-after': String(wait) });
      }

      if (key === 'GET /v1/me/player') return fake.player ? send(200, playerNow()) : send(204);
      if (key === 'GET /v1/me/player/devices') return send(200, { devices });

      if (key === 'GET /v1/me/player/queue') {
        const order = rest();

        const after = Array.from(
          { length: 20 }, // padded, as Spotify's is; a song on repeat is all there is
          (_, at) => (fake.player?.repeat_state === 'track' ? current() : fake.tracks[order[at % order.length]]),
        );

        return send(200, {
          currently_playing: fake.player ? current() : null,
          queue: fake.player && !fake.bare ? [...fake.queued, ...after].slice(0, 20).map(catalog.plain) : [],
        });
      }

      const read = catalog.read(key, where, access.get(bearer) || '');

      if (read) return send(read.status, read.body);

      const command = /^\/v1\/me\/player(\/(play|pause|next|previous|seek|volume|queue|shuffle|repeat))?$/.test(
        where.pathname,
      );

      if (!command) return send(404, { error: { status: 404, message: 'Service not found' } });

      if (!fake.premium) {
        return send(403, {
          error: { status: 403, message: 'Player command failed: Premium required', reason: 'PREMIUM_REQUIRED' },
        });
      }

      if (key === 'PUT /v1/me/player') {
        const wanted = bodies[key]?.device_ids?.[0];

        for (const device of devices) device.is_active = device.id === wanted;
        fake.player ||= { is_playing: false, progress_ms: 0, shuffle_state: false, repeat_state: 'off' };
        if (bodies[key]?.play) fake.player.is_playing = true;
        return send(204);
      }

      const onto = devices.find(device => device.id === where.searchParams.get('device_id'));

      if (onto && key === 'PUT /v1/me/player/play') {
        for (const device of devices) device.is_active = device === onto;
        fake.player ||= { is_playing: false, progress_ms: 0, shuffle_state: false, repeat_state: 'off' };
      }

      if (!fake.player || !devices.some(device => device.is_active)) {
        return send(404, {
          error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' },
        });
      }

      if (key === 'PUT /v1/me/player/play') {
        if (raw && !startAt(bodies[key])) return send(400, { error: { status: 400, message: 'Invalid context uri' } });
        fake.player.is_playing = true;
      }

      if (key === 'POST /v1/me/player/queue') {
        const song = catalog.songs.find(one => one.uri === where.searchParams.get('uri'));

        if (!song) return send(400, { error: { status: 400, message: 'Invalid track uri' } });
        fake.queued.push(song);
      }

      const turned = { shuffle: 'toggling_shuffle', repeat: `toggling_repeat_${where.searchParams.get('state')}` };
      const mode = /^PUT \/v1\/me\/player\/(shuffle|repeat)$/.exec(key)?.[1];

      if (mode) {
        if (fake.player.actions?.disallows?.[turned[mode]]) {
          return send(403, {
            error: { status: 403, message: 'Player command failed: Restriction violated', reason: 'UNKNOWN' },
          });
        }

        if (mode === 'shuffle') fake.player.shuffle_state = where.searchParams.get('state') === 'true';
        else fake.player.repeat_state = where.searchParams.get('state');
      }

      // a pause or a place meant for a device that is not the one: nothing of that one's
      if (onto && !onto.is_active && /\/(pause|seek)$/.test(key)) {
        return send(404, { error: { status: 404, message: 'Device not found' } });
      }

      if (key === 'PUT /v1/me/player/pause') fake.player.is_playing = false;
      if (key === 'POST /v1/me/player/next') step(1);
      if (key === 'POST /v1/me/player/previous') step(-1);
      if (key === 'PUT /v1/me/player/seek') fake.player.progress_ms = Number(where.searchParams.get('position_ms'));

      if (key === 'PUT /v1/me/player/volume') {
        (onto || devices.find(device => device.is_active)).volume_percent = Number(
          where.searchParams.get('volume_percent'),
        );
      }

      return send(204);
    });
  });

  await /** @type {Promise<void>} */ (new Promise(resolve => server.listen(0, '127.0.0.1', resolve)));
  url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  fake.url = url;

  fake.close = () =>
    new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });

  return fake;
}
