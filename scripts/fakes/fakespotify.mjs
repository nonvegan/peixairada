// A stand-in for Spotify (2026-12-06): its accounts service (the authorize page, the token call) and the Web API's player
// calls the board makes, on one loopback port, for the tests and the scenarios.
//   import { startFakeSpotify } from './fakespotify.mjs';
//   const spotify = await startFakeSpotify({ premium: true });
//   … SPOTIFY_API = SPOTIFY_ACCOUNTS = spotify.url, setup.music = { source: 'spotify', clientId: spotify.clientId } …
//   await spotify.close();
// `/authorize` answers as a signed-in user who says yes (`deny` says no): a 302 to the redirect with a code and the state.
// `/api/token` checks the code's PKCE verifier and redirect, and turns refresh tokens (the old one no longer works).
// The player is `player` (null: nothing anywhere, a 204), its tracks `tracks`; `devices` lists what can play. Knobs:
// `premium` (false: a player command is PREMIUM_REQUIRED), `expire()` (the next call's access token is refused, 401),
// `limit(s)` (the next call is a 429 with Retry-After), `revoke()` (every refresh token refused). `calls` counts
// `METHOD path`; `bodies` holds each JSON body by the same key. The queue is the tracks after the one playing, round.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { hostname } from 'node:os';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

export async function startFakeSpotify({ premium = true, deny = false, playing = true } = {}) {
  const clientId = randomBytes(16).toString('hex');
  const calls = {};
  const bodies = {};
  const codes = new Map(); // code -> {challenge, redirect}
  const refreshes = new Set();
  const access = new Set();
  let url = '';

  const tracks = ['Low Tide', 'Sardine Season', 'Kelp Forest'].map((name, index) => ({
    type: 'track',
    id: `track${index}`,
    uri: `spotify:track:track${index}`,
    name,
    duration_ms: 200_000 + index * 10_000,
    artists: [{ name: 'The Anchovies' }],
    album: { name: 'Brackish', images: [{ url: '', width: 300, height: 300 }] },
  }));

  const devices = [
    { id: 'dev-here', name: hostname().replace(/\.local$/, ''), type: 'Computer', volume_percent: 60, is_active: true },
    { id: 'dev-kitchen', name: 'Kitchen speaker', type: 'Speaker', volume_percent: 40, is_active: false },
  ];

  const fake = {
    clientId,
    calls,
    bodies,
    tracks,
    devices,
    premium,
    deny,
    index: 0,
    player: playing ? { is_playing: true, progress_ms: 30_000, shuffle_state: false, repeat_state: 'off' } : null,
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
      return [...refreshes];
    },
  };

  const playerNow = () => {
    if (!fake.player) return null;
    const item = { ...tracks[fake.index] };

    item.album = { ...item.album, images: [{ url: `${url}/image/${item.id}`, width: 300, height: 300 }] };
    return { ...fake.player, item, device: devices.find(device => device.is_active) || null };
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

    req.on('end', () => {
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

          codes.set(code, { challenge: ask.get('code_challenge'), redirect: ask.get('redirect_uri') });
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

        if (form.get('grant_type') === 'authorization_code') {
          const given = codes.get(form.get('code'));

          codes.delete(form.get('code'));

          ok =
            !!given &&
            given.redirect === form.get('redirect_uri') &&
            createHash('sha256')
              .update(form.get('code_verifier') || '')
              .digest('base64url') === given.challenge;
        } else if (form.get('grant_type') === 'refresh_token') {
          ok = refreshes.delete(form.get('refresh_token'));
        }

        if (!ok) return send(400, { error: 'invalid_grant', error_description: 'Invalid authorization code' });
        const token = randomBytes(12).toString('hex');
        const refresh = randomBytes(12).toString('hex');

        access.add(token);
        refreshes.add(refresh);

        return send(200, {
          access_token: token,
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: refresh,
          scope: 'user-read-playback-state user-modify-playback-state',
        });
      }

      if (where.pathname.startsWith('/image/')) {
        res.writeHead(200, { 'content-type': 'image/png' });
        return res.end(PNG);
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
        const after = [1, 2, 3, 4, 5, 6].map(step => tracks[(fake.index + step) % tracks.length]); // padded, as Spotify's is

        return send(200, {
          currently_playing: fake.player ? tracks[fake.index] : null,
          queue: fake.player ? after : [],
        });
      }

      const command = /^\/v1\/me\/player(\/(play|pause|next|previous|seek|volume))?$/.test(where.pathname);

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

      if (!fake.player || !devices.some(device => device.is_active)) {
        return send(404, {
          error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' },
        });
      }

      if (key === 'PUT /v1/me/player/play') fake.player.is_playing = true;
      if (key === 'PUT /v1/me/player/pause') fake.player.is_playing = false;
      if (key === 'POST /v1/me/player/next') fake.index = (fake.index + 1) % tracks.length;
      if (key === 'POST /v1/me/player/previous') fake.index = (fake.index + tracks.length - 1) % tracks.length;
      if (key === 'PUT /v1/me/player/seek') fake.player.progress_ms = Number(where.searchParams.get('position_ms'));

      if (key === 'PUT /v1/me/player/volume') {
        devices.find(device => device.is_active).volume_percent = Number(where.searchParams.get('volume_percent'));
      }

      if (/next|previous/.test(key)) fake.player.progress_ms = 0;
      return send(204);
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
  fake.url = url;

  fake.close = () =>
    new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });

  return fake;
}
