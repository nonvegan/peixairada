// Music on the board (2026-12-06): what plays, and a remote for it, from the one source the setup names (setup.music).
// Spotify first. Its Web API drives whatever device plays — the app on this computer, a speaker, a phone — so the board
// is a remote, never a speaker: Spotify's player in a page wants DRM the app's WebKit view may not have. The sign-in is
// OAuth's code flow with PKCE under your own app's client ID (Spotify gives each developer one: Premium, five users,
// 2026-02), its redirect a loopback listener made for the sign-in and closed after it (`spotifyLogin`), on a port of its
// own — so the board's port keeps its rules: no route there answers a page not the board's, nor a request without its
// key. That port is fixed, 7333 (`REDIRECT_PORT`): Spotify's documentation takes any port on a loopback address
// registered without one, but its dashboard refuses `http://127.0.0.1/callback` as not secure (2026-12-06), and a
// redirect registered with a port is matched whole — so the app is registered with `http://127.0.0.1:7333/callback`,
// the address the summary says (`redirect`); SPOTIFY_REDIRECT_PORT moves it (0, the tests': any free port). The refresh
// token is kept in the state folder, 0600, as the board's key is (`spotify-token`, with the client ID it is for); never
// in the setup file. Looked at only while a page listens (`musicTick`), slower when nothing plays; a change is a `music`
// event. Nothing is asked of Spotify until the setup names it and a sign-in is kept, nor while Settings › Music's
// switch has it off (setup.music.off, 2026-12-06): the source, the app and the sign-in kept for when it is on again.
// YouTube Music second (2026-12-06, night; server/youtube.mjs): the player already playing it, the app's tab or Linux's
// media controls. What a source is and can do is `SOURCES`, and the summary's `caps` says it: the page shows no more.
// The board as the speaker too (2026-12-06, the SDK version): Spotify's Web Playback SDK plays in a page, so a page can be
// one of your devices — but its script never runs in the board's own page, which holds the board's key and can type into
// your drawers. It runs in a frame of the music origin's own (the listener above, kept up while a page plays: `/player`,
// its script `/player.js`), framed by the board's origins alone; the frame asks this server for an access token
// (`/token`: a POST from its own origin, same-origin by the browser's word, with the secret the board handed it in the
// frame's fragment) and talks to the board's page by postMessage, each side checking the other's origin. The token never
// reaches the board's page. Playing it wants the `streaming` scope: a sign-in from before it is asked again.
// Songs picked from the board (2026-12-06, later): a song, an album, an artist or a playlist started (`start`), one added
// to the queue, the queue skipped along to one, a song liked; what there is to pick — the queue, a search, your library —
// is server/music-library.mjs. Your library wants permissions the first sign-ins did not ask for (LIBRARY_SCOPES): one
// kept from before plays on, and the page asks for another there alone (`caps.library`).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { PORT, ROOT, STATE_FILE } from './env.mjs';
import { privateDir } from './key.mjs';
import { coverBytes, DAY_MS, listOf, text, uriOf, whole } from './music-said.mjs';
import { setup } from './setup.mjs';
import { broadcast, sseClients } from './sse.mjs';
import { coverFile, YT_ACTS, ytHint, ytLook, ytTab } from './youtube.mjs';

export const MUSIC_SOURCES = ['spotify', 'youtube']; // the ones built; Apple Music to come
const SPOTIFY_API = process.env.SPOTIFY_API || 'https://api.spotify.com';
const SPOTIFY_ACCOUNTS = process.env.SPOTIFY_ACCOUNTS || 'https://accounts.spotify.com';
// what the remote asks, your library, and what the player in the frame wants on top (the Web Playback SDK's own list)
const PLAYER_ASKS = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing'];

const LIBRARY_SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-library-modify',
  'user-read-recently-played',
];

const PLAYER_SCOPES = ['streaming', 'user-read-email', 'user-read-private'];
const SPOTIFY_SCOPES = [...PLAYER_ASKS, ...LIBRARY_SCOPES, ...PLAYER_SCOPES].join(' ');
const SPOTIFY_SDK_URL = process.env.SPOTIFY_SDK_URL || 'https://sdk.scdn.co/spotify-player.js';
const SDK_ORIGIN = new URL(SPOTIFY_SDK_URL).origin;
const CLIENT_ID_RE = /^[0-9a-f]{32}$/i; // what Spotify's dashboard hands out
const TOKEN_FILE = join(dirname(STATE_FILE), 'spotify-token');
const LOGIN_MS = 10 * 60_000; // a sign-in not finished by then is let go, its listener with it
const REDIRECT_PORT = Number(process.env.SPOTIFY_REDIRECT_PORT ?? 7333) || 0;
const REDIRECT = REDIRECT_PORT ? `http://127.0.0.1:${REDIRECT_PORT}/callback` : null; // as the app is registered

export const MUSIC_POLL_MS = Number(process.env.MUSIC_POLL_MS || 5000); // while it plays; four times that while it does not
export const MUSIC_TICK_MS = Math.min(1000, MUSIC_POLL_MS);
export const ART_MAX = 2 * 1024 * 1024;
const ARTS_KEPT = 8;
const SKIP_GAP_MS = Number(process.env.MUSIC_SKIP_GAP_MS || 150); // between the skips to a song down the queue: each is a command to a device
const REPEATS = ['off', 'context', 'track']; // none, the album or playlist, the song: Spotify's words
const MODE_FLAGS = { shuffle: 'toggling_shuffle', context: 'toggling_repeat_context', track: 'toggling_repeat_track' };
const MODES_HOLD_MS = 1200; // a shuffle or repeat just pressed, kept over a look that does not know of it yet
const START_MAX = 50; // songs a start takes by name

export const SONG_URI = /^spotify:(track|episode):[A-Za-z0-9]{1,64}$/;
const ALBUM_URI = /^spotify:album:[A-Za-z0-9]{1,64}$/;
const ARTIST_URI = /^spotify:artist:[A-Za-z0-9]{1,64}$/;

export const SET_URI = /^spotify:(album|artist|playlist):[A-Za-z0-9]{1,64}$/;

// A chat asking you (2026-12-06, Settings › Music; three ways that evening): do nothing (the default), lower the volume
// to `lowerTo` % of what it was (33 unless set) and back, or pause — and play again once no chat asks, unless `resume`
// is off. The morning's four are read as these (`resume` a pause, `stay` a pause that stays).
export const ON_ASK = ['keep', 'lower', 'pause'];
const ON_ASK_WAS = { resume: 'pause', stay: 'pause' };

export const LOWER_TO = 33; // % of the volume it was at
const OFF_WORDS = 'music is off on the board — Settings › Music turns it on';

/** The setup's `music`: `{source, clientId?, off?, onAsk?, lowerTo?, resume?}` — a source built (none only while off),
 *  and for Spotify your app's client ID (it may come after the source: the board then asks for it); each default left
 *  unwritten. `{error}` for what is neither; not `strict` (a file read), what a question does falls back to its default. */
export function cleanMusic(input, strict = true) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'expected {source, clientId?}' };
  const source = typeof input.source === 'string' ? input.source.trim() : '';
  const off = input.off === true;

  if (!MUSIC_SOURCES.includes(source) && !(off && !source)) {
    return { error: `"${input.source ?? ''}" is not a source — ${MUSIC_SOURCES.join(', ')}` };
  }

  const clientId = typeof input.clientId === 'string' ? input.clientId.trim() : '';

  if (clientId && !CLIENT_ID_RE.test(clientId)) {
    return { error: `"${clientId}" is not a Spotify client ID — 32 letters and digits, from developer.spotify.com` };
  }

  let onAsk = ON_ASK_WAS[input.onAsk] || input.onAsk || 'keep';

  if (!ON_ASK.includes(onAsk)) {
    if (strict) return { error: `"${input.onAsk}" is not what a question does — ${ON_ASK.join(', ')}` };
    onAsk = 'keep';
  }

  let lowerTo = LOWER_TO;

  if (input.lowerTo != null) {
    const number = Number(input.lowerTo);

    if (Number.isFinite(number)) lowerTo = Math.min(95, Math.max(5, Math.round(number)));
    else if (strict) return { error: `"${input.lowerTo}" is not a percent — 5 to 95` };
  }

  const resume = input.resume !== false && input.onAsk !== 'stay';

  return {
    music: {
      ...(source && { source }),
      ...(clientId && { clientId }),
      ...(off && { off: true }),
      ...(onAsk !== 'keep' && { onAsk }),
      ...(lowerTo !== LOWER_TO && { lowerTo }),
      ...(!resume && { resume: false }),
    },
  };
}

/** Music is on: a source named, and Settings › Music's switch not off. */
const musicOn = () => !!setup.music?.source && !setup.music.off;

const music = {
  now: null, // the last look: {state: playing | paused | idle, track, device, shuffle, repeat, cannot, progressMs, at}; YouTube's player and canSeek too
  error: null, // {why: signin | premium | device | rate | network | spotify | bus | volume, words}
  login: null, // a sign-in under way: {state, verifier, redirect, clientId, timer}
  player: null, // the board as the speaker: {secret} — what the frame asks for its token with
  token: null, // {access, refresh, expiresAt}: the access token in hand, for the refresh token kept
  refreshing: null, // the one refresh in flight
  looking: null, // the one look in flight
  lookedAt: 0,
  pauseUntil: 0, // after a 429, or a failure as a whole (doubling, `fails`)
  fails: 0,
  saidRest: '',
  saidStart: null,
  asked: false, // a chat asked you at the last look (musicHeard)
  ducked: null, // what a question did, to undo once none asks: {how: pause | lower, back, volume, low}
  ducking: null, // the one doing or undoing in flight
  portTaken: false, // a sign-in found its port taken; till one starts there
  liked: null, // the song playing, in your Liked songs: {uri, on: true | false | null (asked)}; a new object each ask
  modes: null, // a shuffle or repeat pressed: {shuffle?, repeat?, at} (`modesHeld`)
  started: null, // songs started by name, which Spotify has no word for: {name, uris}
  library: 0, // moves when your library may have: a sign-in or out, a like (server/music-library.mjs keeps by it)
};

// ---- the sign-in kept ------------------------------------------------------------------------------------------------
/** The refresh token kept, if it is for the client ID the setup names now (another app's is not used). */
function spotifyKept() {
  const clientId = setup.music?.clientId;

  if (setup.music?.source !== 'spotify' || !clientId) return null;

  try {
    const kept = JSON.parse(readFileSync(TOKEN_FILE, 'utf8'));

    return kept?.refresh && kept.clientId === clientId ? kept : null;
  } catch {
    return null;
  }
}

/** The sign-in kept lets the frame play: its scope has the Web Playback SDK's. */
function streamingKept() {
  const scopes = String(spotifyKept()?.scope || '').split(/\s+/);

  return PLAYER_SCOPES.every(scope => scopes.includes(scope));
}

/** The sign-in kept may read your library: one from before the board asked for that may not. */
export function libraryAllowed() {
  const scopes = String(spotifyKept()?.scope || '').split(/\s+/);

  return LIBRARY_SCOPES.every(scope => scopes.includes(scope));
}

export const LIBRARY_WORDS = 'Spotify wants you to sign in again for your library';
export const libraryStamp = () => music.library;

function keepToken(kept) {
  privateDir(dirname(TOKEN_FILE));
  const temp = `${TOKEN_FILE}.${process.pid}`;

  writeFileSync(temp, JSON.stringify(kept), { mode: 0o600 });
  renameSync(temp, TOKEN_FILE);
}

export const failure = (status, why, words) => Object.assign(new Error(words), { status, why });

/** One call to Spotify's accounts service: a form in, its JSON out, a throw with its own words. */
async function tokenCall(form) {
  const response = await fetch(new URL('/api/token', SPOTIFY_ACCOUNTS), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
    redirect: 'error', // a sign-in goes to Spotify and nowhere on
    signal: AbortSignal.timeout(15_000),
  });

  const answer = await response.json().catch(() => ({}));

  if (!response.ok || !answer.access_token) {
    throw Object.assign(
      new Error(text(answer.error_description) || text(answer.error) || `Spotify answered ${response.status}`),
      { grant: answer.error === 'invalid_grant' },
    );
  }

  return answer;
}

/** An access token, refreshed when it is within a minute of its end — one refresh at a time. A refresh token Spotify
 *  no longer takes (revoked, or the app's users changed) is forgotten: the board asks for a sign-in again. */
async function spotifyToken(fresh = false) {
  if (setup.music?.off) throw failure(409, 'off', OFF_WORDS); // nothing asked of Spotify while music is off
  const kept = spotifyKept();

  if (!kept) throw failure(409, 'signin', 'not signed in to Spotify');

  if (!fresh && music.token?.refresh === kept.refresh && Date.now() < music.token.expiresAt - 60_000) {
    return music.token.access;
  }

  if (music.refreshing) return music.refreshing;

  music.refreshing = (async () => {
    try {
      const answer = await tokenCall({
        grant_type: 'refresh_token',
        refresh_token: kept.refresh,
        client_id: kept.clientId,
      });

      const refresh = answer.refresh_token || kept.refresh; // PKCE's refresh tokens turn: the new one is the one kept

      if (refresh !== kept.refresh) keepToken({ ...kept, refresh });
      music.token = { access: answer.access_token, refresh, expiresAt: Date.now() + answer.expires_in * 1000 };
      return music.token.access;
    } catch (error) {
      if (error.grant) {
        rmSync(TOKEN_FILE, { force: true });
        music.token = null;
        throw failure(409, 'signin', 'Spotify let the sign-in go — sign in again');
      }

      throw failure(502, 'network', `Spotify's sign-in did not answer: ${error.message}`);
    } finally {
      music.refreshing = null;
    }
  })();

  return music.refreshing;
}

/** One call to the Web API, as you: JSON in and out (none for a 204), a throw that says why — `premium` for a player
 *  command a free account may not give, `device` when nothing is playing anywhere, `rate` with its wait. */
export async function spotifyAsk(method, path, body, again = true) {
  const access = await spotifyToken();
  let response;

  try {
    response = await fetch(new URL(path, SPOTIFY_API), {
      method,
      headers: { authorization: `Bearer ${access}`, ...(body && { 'content-type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw failure(502, 'network', `Spotify did not answer: ${error.cause?.code || error.message}`);
  }

  if (response.status === 401 && again) {
    music.token = null; // an access token Spotify no longer takes before its time: one refresh, one more try
    return spotifyAsk(method, path, body, false);
  }

  const raw = await response.text();
  let answer = null;

  try {
    answer = raw ? JSON.parse(raw) : null;
  } catch {
    // not JSON: no answer, its status says the rest
  }

  if (response.ok) return answer;
  const said = text(answer?.error?.message) || `Spotify answered ${response.status}`;

  if (response.status === 429) {
    const wait = Number(response.headers.get('retry-after')) || 30;

    throw Object.assign(failure(503, 'rate', `Spotify asks the board to wait ${wait} s`), { wait });
  }

  if (answer?.error?.reason === 'PREMIUM_REQUIRED') {
    throw failure(403, 'premium', 'Spotify lets Premium accounts alone play, pause and skip');
  }

  if (answer?.error?.reason === 'NO_ACTIVE_DEVICE') throw failure(409, 'device', said);
  if (response.status === 404 && path.startsWith('/v1/me/player')) throw failure(409, 'device', said);
  if (response.status === 404) throw failure(404, 'gone', 'Spotify no longer has it');

  if (response.status === 403 && /scope/i.test(said)) {
    throw failure(409, 'scope', 'Spotify wants you to sign in again for this');
  }

  const words = /restriction violated/i.test(said) ? 'Spotify does not allow that for what plays' : said;

  throw Object.assign(failure(502, 'spotify', words), { answered: response.status });
}

// ---- what plays -------------------------------------------------------------------------------------------------------
const HOST_NAME = hostname()
  .replace(/\.(local|lan|home)$/i, '')
  .toLowerCase();

const DEVICE_ID = /^[\w-]{1,100}$/;

/** A device as the page draws it; `here` when it is this computer's app, which Spotify names after the computer. */
export const deviceOf = device =>
  device && {
    id: uriOf(device.id, DEVICE_ID),
    name: text(device.name, 100),
    kind: text(device.type, 40),
    volume: device.volume_percent == null ? null : whole(device.volume_percent, 100),
    active: !!device.is_active,
    here: device.type === 'Computer' && text(device.name).toLowerCase() === HOST_NAME,
    canVolume: device.supports_volume !== false,
  };

/** The smallest of Spotify's images of at least `least` px, else the largest; one whose address is no text is none. */
export function imageOf(images, least) {
  const list = listOf(images)
    .filter(({ url }) => typeof url === 'string' && url.length < 2000)
    .sort((left, right) => (left.width || 0) - (right.width || 0));

  return (list.find(image => (image.width || 0) >= least) || list.at(-1))?.url || null;
}

/** A track or an episode, its cover of at least `least` px (160: the card's 72 px square at twice the pixels). A file of
 *  your own has no address (Spotify's for it is its name, its artist's and its album's, in whoever's words) and no id of
 *  Spotify's: one made of them. */
export function trackOf(item, least = 160) {
  if (!item) return null;
  const episode = item.type === 'episode';
  const uri = uriOf(item.uri, SONG_URI);

  const artists = episode
    ? []
    : listOf(item.artists).map(artist => ({ name: text(artist.name), uri: uriOf(artist.uri, ARTIST_URI) }));

  return {
    id: uri
      ? uri.split(':')[2]
      : createHash('sha256')
          .update(`${text(item.uri, 2000)} ${text(item.name)}`)
          .digest('hex')
          .slice(0, 20),
    uri,
    title: text(item.name),
    artist: episode
      ? text(item.show?.name)
      : text(
          artists
            .map(artist => artist.name)
            .filter(Boolean)
            .join(', '),
        ),
    artists,
    album: text(episode ? item.show?.publisher : item.album?.name),
    albumUri: episode ? null : uriOf(item.album?.uri, ALBUM_URI),
    durationMs: whole(item.duration_ms, DAY_MS),
    kind: episode ? 'episode' : 'track',
    artUrl: imageOf(episode ? item.images || item.show?.images : item.album?.images, least),
  };
}

/** What the page and every event get: never the cover's address (the page's CSP lets in no new host: `/api/music/art`
 *  hands its bytes), never a token. `state`: off (no source), signin, playing, paused, idle (nothing on any device),
 *  unknown (not looked at yet). */
export function musicSummary() {
  const cfg = setup.music;
  // the callback server, for Settings › Music's mark: on while a sign-in waits or this board plays, `taken` once its port was
  const listener = origin.server ? 'on' : music.portTaken ? 'taken' : 'off';

  if (cfg?.off) return { source: cfg.source || null, state: 'off', off: true, redirect: REDIRECT, listener };
  if (!cfg?.source) return { source: null, state: 'off', redirect: REDIRECT, listener };
  const source = sourceNow();
  const ready = source.ready();
  const now = ready ? music.now : null;
  const { artUrl, ...track } = now?.track || {};

  return {
    source: cfg.source,
    caps: source.caps(now), // what the page may show of it
    hint: source.hint && now?.state === 'idle' ? source.hint() : null, // nothing to play on: what to do about it
    needs: ready ? null : cfg.clientId ? 'signin' : 'clientId',
    signingIn: !!music.login,
    redirect: REDIRECT, // the redirect URI to register: Settings › Music says it
    listener,
    streaming: cfg.source === 'spotify' && ready && streamingKept(), // the sign-in lets this board play (the SDK version), else sign in again
    state: !ready ? 'signin' : now?.state || 'unknown',
    track: now?.track ? { ...track, art: !!artUrl } : null,
    liked: track.uri && music.liked?.uri === track.uri ? music.liked.on : null, // null: not known, or not asked
    device: now?.device || null,
    shuffle: !!now?.shuffle,
    repeat: now?.repeat || 'off',
    cannot: now?.cannot || [], // shuffle, context, track: what Spotify does not let be turned for what plays
    progressMs: now?.progressMs ?? 0,
    at: now?.at || 0,
    error: music.error,
    onAsk: cfg.onAsk || 'keep',
    ducked: music.ducked?.how || null, // paused or lowered for a chat asking you, till none does
  };
}

/** A `music` event when the summary moved — not for the progress a page counts on its own: playing, a seek is a start
 *  more than two seconds from the one said; paused, any change of place. */
function say() {
  const summary = musicSummary();
  const start = summary.state === 'playing' ? summary.at - summary.progressMs : null;
  const rest = JSON.stringify({ ...summary, at: 0, progressMs: start === null ? summary.progressMs : 0 });

  if (rest === music.saidRest && (start === null || Math.abs(start - (music.saidStart ?? start)) < 2000)) return;
  music.saidRest = rest;
  music.saidStart = start;
  broadcast('music', summary);
}

function failed(error) {
  const why = error.why || 'spotify';

  if (why === 'rate') music.pauseUntil = Date.now() + error.wait * 1000;
  else if (['network', 'spotify', 'bus'].includes(why)) {
    music.fails++;
    music.pauseUntil = Date.now() + Math.min(5 * 60_000, MUSIC_POLL_MS * 2 ** music.fails);
  }

  if (why === 'signin') music.now = null;
  music.error = { why, words: error.message };
}

const modesHeld = () => {
  if (!music.modes || Date.now() - music.modes.at > MODES_HOLD_MS) return {};
  const { at: _at, ...modes } = music.modes;

  return modes;
};

async function spotifyLook() {
  const player = await spotifyAsk('GET', '/v1/me/player?additional_types=episode');

  return player
    ? {
        state: player.is_playing ? 'playing' : 'paused',
        track: trackOf(player.item),
        context: text(player.context?.uri) || null,
        device: deviceOf(player.device),
        shuffle: !!player.shuffle_state,
        repeat: REPEATS.includes(player.repeat_state) ? player.repeat_state : 'off',
        cannot: Object.keys(MODE_FLAGS).filter(mode => player.actions?.disallows?.[MODE_FLAGS[mode]] === true),
        ...modesHeld(),
        progressMs: whole(player.progress_ms, DAY_MS),
        at: Date.now(),
      }
    : { state: 'idle', track: null, device: null, at: Date.now() };
}

/** Look at what plays now, one look at a time: asked again meanwhile, it is the one in flight. A failure keeps the last
 *  look (said stale by its `error`). */
export function musicLook() {
  if (music.looking) return music.looking;
  if (!musicOn() || !sourceNow().ready() || Date.now() < music.pauseUntil) return Promise.resolve();
  const source = sourceNow();

  music.looking = (async () => {
    try {
      const now = await source.look();

      if (source !== sourceNow()) return; // another picked meanwhile: what this one plays is no news
      music.now = now;
      music.error = null;
      music.fails = 0;
    } catch (error) {
      if (source === sourceNow()) failed(error);
    } finally {
      music.looking = null;
      music.lookedAt = Date.now();
      say();
      if (source !== sourceNow()) musicLook(); // the one picked while this was asked
    }
  })();

  return music.looking;
}

/** The poll: only while a page listens and the source can be asked — every MUSIC_POLL_MS while it plays and when a track
 *  should have ended, four times slower when nothing plays. */
export function musicTick() {
  if (!sseClients.size || !musicOn() || music.looking) return;
  const now = Date.now();
  const playing = music.now?.state === 'playing';
  const every = playing ? MUSIC_POLL_MS : MUSIC_POLL_MS * 4;
  const length = playing && music.now.track?.durationMs; // none said (a live stream): no end to look at
  const ends = length ? music.now.at + length - music.now.progressMs : Infinity;

  if (now - music.lookedAt >= every || now > ends + 500) musicLook();
}

const lookSoon = () => {
  for (const ms of [400, 1500]) setTimeout(musicLook, ms).unref(); // Spotify's own state follows a command late
};

/** Whether the song playing is in your Liked songs, asked with the queue (the player opened, or its next song) — only of
 *  a sign-in that may. One you like meanwhile is as you said. */
export async function likedLook() {
  const uri = music.now?.track?.uri;

  if (!uri || !libraryAllowed()) return;
  const asked = { uri, on: music.liked?.uri === uri ? music.liked.on : null };

  music.liked = asked;

  try {
    const [on] = await spotifyAsk('GET', `/v1/me/library/contains?uris=${encodeURIComponent(uri)}`);

    if (music.liked !== asked || asked.on === (on === true)) return;
    asked.on = on === true;
    say();
  } catch {
    // not known: the player's heart is as it was
  }
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Along the queue to a song in it (2026-12-06, later: no call of Spotify's goes to one): skipped to, one at a time, the
 *  songs before it passed over — by the queue as it is now, the page's may be a song behind. */
async function skipTo({ uri, nth }, now) {
  const queue = (await spotifyAsk('GET', '/v1/me/player/queue'))?.queue || [];
  const at = queue[nth]?.uri === uri ? nth : queue.findIndex(item => item?.uri === uri);

  if (at < 0) throw failure(409, 'moved', 'the queue has moved on — it is no longer there');

  for (let left = at; left >= 0; left--) {
    await spotifyAsk('POST', '/v1/me/player/next');
    if (left) await pause(SKIP_GAP_MS);
  }

  if (now?.state !== 'playing') await spotifyAsk('PUT', '/v1/me/player/play').catch(() => {}); // a skip may have done it
}

// ---- the remote -------------------------------------------------------------------------------------------------------
const SPOTIFY_ACTS = {
  play: () => spotifyAsk('PUT', '/v1/me/player/play'),
  pause: () => spotifyAsk('PUT', '/v1/me/player/pause'),
  next: () => spotifyAsk('POST', '/v1/me/player/next'),
  prev: () => spotifyAsk('POST', '/v1/me/player/previous'),
  seek: ({ ms }) => spotifyAsk('PUT', `/v1/me/player/seek?position_ms=${ms}`),
  volume: ({ pct }) => spotifyAsk('PUT', `/v1/me/player/volume?volume_percent=${pct}`),
  device: ({ id }) => spotifyAsk('PUT', '/v1/me/player', { device_ids: [id], play: music.now?.state === 'playing' }),
  start: ({ what }) => spotifyAsk('PUT', '/v1/me/player/play', what),
  queue: ({ uri }) => spotifyAsk('POST', `/v1/me/player/queue?uri=${encodeURIComponent(uri)}`),
  skip: skipTo,
  shuffle: ({ on }) => spotifyAsk('PUT', `/v1/me/player/shuffle?state=${on}`),
  repeat: ({ mode }) => spotifyAsk('PUT', `/v1/me/player/repeat?state=${mode}`),
  // its reference takes the address in the query, its migration guide in the body: both are given
  like: ({ uri, on }) =>
    spotifyAsk(on ? 'PUT' : 'DELETE', `/v1/me/library?uris=${encodeURIComponent(uri)}`, { uris: [uri] }),
};

export const MUSIC_ACTS = [...Object.keys(SPOTIFY_ACTS), 'toggle'];

const bad = words => {
  throw failure(400, 'bad', words);
};

const PRESS_OWN = ['bad', 'moved', 'gone', 'scope']; // a press Spotify (or the board) says no to: what plays is as it was

/** What a command takes from its body, checked; those not here take nothing. */
const ACT_ARGS = {
  seek: ({ ms }) => (Number.isInteger(ms) && ms >= 0 && ms <= DAY_MS ? { ms } : bad('expected {ms}')),
  volume: ({ pct }) => (Number.isInteger(pct) && pct >= 0 && pct <= 100 ? { pct } : bad('expected {pct: 0–100}')),
  device: ({ id }) => (uriOf(id, DEVICE_ID) ? { id } : bad('expected {id}')),
  queue: ({ uri }) => (SONG_URI.test(uri) ? { uri } : bad('expected {uri} of a song')),
  shuffle: ({ on }) => (typeof on === 'boolean' ? { on } : bad('expected {on}')),
  repeat: ({ mode }) => (REPEATS.includes(mode) ? { mode } : bad(`expected {mode: ${REPEATS.join(' | ')}}`)),
  skip: ({ uri, nth }) =>
    SONG_URI.test(uri)
      ? { uri, nth: Number.isInteger(nth) && nth >= 0 ? nth : 0 }
      : bad('expected {uri, nth} of a song'),
  like: ({ uri, on }) =>
    (SONG_URI.test(uri) || ALBUM_URI.test(uri)) && typeof on === 'boolean'
      ? { uri, on }
      : bad('expected {uri, on} of a song or an album'),

  /** `{set, uri?}`: an album, an artist or a playlist, from that song on (an artist starts where Spotify starts it);
   *  `{uris, name?}`: songs, in that order — what Spotify has no set for, `name` what the board calls it. */
  start({ set, uri, uris, name }) {
    if (set !== undefined) {
      if (!SET_URI.test(set)) bad('expected {set} — an album, an artist or a playlist');
      if (uri !== undefined && !SONG_URI.test(uri)) bad('expected {set, uri} — the song to start from');

      return {
        what: { context_uri: set, ...(uri && !set.startsWith('spotify:artist:') && { offset: { uri } }) },
        started: null,
      };
    }

    if (!Array.isArray(uris) || !uris.length || uris.length > START_MAX || !uris.every(one => SONG_URI.test(one))) {
      bad(`expected {uris} — 1 to ${START_MAX} songs`);
    }

    return { what: { uris }, started: name ? { name: text(name, 100), uris } : null };
  },
};

// ---- the sources ------------------------------------------------------------------------------------------------------
// Each: whether it can be asked (`ready`), what plays (`look`, in `music.now`'s shape), its commands (`acts`, each given
// its arguments and the last look), what the page may show (`caps`: the queue, the devices, a place to seek to, a volume,
// a sign-in), and what to do when nothing plays anywhere (`hint`; Spotify wakes a device instead, `wake`). `local`: this
// computer's own player, quick to ask and moved by its own buttons.
const SOURCES = {
  spotify: {
    name: 'Spotify',
    ready: () => !!spotifyKept(),
    look: spotifyLook,
    acts: () => SPOTIFY_ACTS,
    caps: () => ({
      queue: true,
      devices: true,
      seek: true,
      volume: true,
      signin: true,
      modes: true, // shuffle and repeat
      browse: true, // songs found and started from here
      library: libraryAllowed(), // your own: false, the sign-in kept did not ask for it
    }),
    wake: wakeDevice,
  },
  youtube: {
    name: 'YouTube Music',
    local: true,
    ready: () => true,
    look: () => ytLook(),
    acts: () => YT_ACTS,
    caps: now => ({
      queue: false,
      devices: false,
      seek: !!now?.canSeek,
      volume: !!now?.device?.canVolume,
      signin: false,
      modes: false,
      browse: false,
      library: false,
    }),
    hint: () => ytHint(),
  },
};

const sourceNow = () => SOURCES[setup.music?.source] || null;

/** What only some sources have, asked of one that has not. */
export function wants(cap, words) {
  const source = sourceNow();

  if (source && !setup.music.off && !source.caps(music.now)[cap]) throw failure(409, 'cap', `${source.name} ${words}`);
}

/** A play, or songs started, with no device active: on this computer's app, else the first Spotify lists. */
async function wakeDevice(what, args) {
  const devices = ((await spotifyAsk('GET', '/v1/me/player/devices'))?.devices || []).map(deviceOf);
  const pick = devices.find(device => device.here && device.id) || devices.find(device => device.id);

  if (!pick) throw failure(409, 'device', 'no Spotify app is open — start one, here or on another device');

  if (what === 'start') {
    return spotifyAsk('PUT', `/v1/me/player/play?device_id=${encodeURIComponent(pick.id)}`, args.what);
  }

  await spotifyAsk('PUT', '/v1/me/player', { device_ids: [pick.id], play: true });
}

/** `{do, …}` (its arguments: ACT_ARGS): one command to the source; the summary after it, as it is expected to be (a look
 *  follows). A play, or songs started, with no device active wakes one, where the source can; a `local` one is looked at
 *  first, so a toggle turns what it does now. */
export async function musicAct(body) {
  if (setup.music?.off) throw failure(409, 'off', OFF_WORDS);
  if (!setup.music?.source) throw failure(409, 'off', 'no music source in the setup');
  const source = sourceNow();
  let what = body.do;

  if (!MUSIC_ACTS.includes(what)) throw failure(400, 'bad', `expected {do: ${MUSIC_ACTS.join(' | ')}}`);
  if (source.local) await musicLook();
  if (what === 'toggle') what = music.now?.state === 'playing' ? 'pause' : 'play';
  if (what === 'device') wants('devices', 'plays on this computer alone');
  if (what === 'seek') wants('seek', 'cannot be moved along from here');
  if (what === 'volume') wants('volume', 'takes no volume from here');
  if (what === 'shuffle' || what === 'repeat') wants('modes', 'is shuffled and repeated on its own page');
  if (['start', 'queue', 'skip', 'like'].includes(what)) wants('browse', 'picks its songs on its own page');
  if (what === 'like' && !libraryAllowed()) throw failure(409, 'scope', LIBRARY_WORDS);
  const args = ACT_ARGS[what]?.(body) || {};

  try {
    await source.acts()[what](args, music.now);
  } catch (error) {
    if (error.why !== 'device' || !['play', 'start'].includes(what) || !source.wake) {
      if (!PRESS_OWN.includes(error.why) && !(error.answered < 500)) failed(error);
      say();
      throw error;
    }

    await source.wake(what, args);
  }

  const now = music.now;

  if (what === 'start') music.started = args.started;

  if (what === 'like') {
    music.library++;
    if (now?.track?.uri === args.uri) music.liked = { uri: args.uri, on: args.on };
  }

  if (now && (what === 'play' || what === 'pause')) {
    const progressMs = now.state === 'playing' ? now.progressMs + Date.now() - now.at : now.progressMs;

    music.now = { ...now, state: what === 'play' ? 'playing' : 'paused', progressMs, at: Date.now() };
  } else if (now && what === 'seek') music.now = { ...now, progressMs: args.ms, at: Date.now() };
  else if (now?.device && what === 'volume') music.now = { ...now, device: { ...now.device, volume: args.pct } };
  else if (what === 'shuffle' || what === 'repeat') {
    const said = what === 'shuffle' ? { shuffle: args.on } : { repeat: args.mode };

    music.modes = { ...modesHeld(), ...said, at: Date.now() };
    if (now) music.now = { ...now, ...said };
  }

  music.error = null;
  say();
  lookSoon();
  return musicSummary();
}

/** Where what plays comes from, for the library's module: the set Spotify names, else the songs the board started. */
export const playingFrom = () => ({ now: music.now, started: music.started });

/** The devices Spotify can play on, for the player's “Play on”. */
export async function musicDevices() {
  wants('devices', 'plays on this computer alone');
  return ((await spotifyAsk('GET', '/v1/me/player/devices'))?.devices || []).map(deviceOf);
}

const arts = new Map(); // track id -> {type, bytes}: the covers fetched last

const keepArt = (id, art) => {
  if (!art) return null;
  arts.set(id, art);
  if (arts.size > ARTS_KEPT) arts.delete(arts.keys().next().value);
  return art;
};

/** The cover of what plays now, fetched by the server (the page's CSP lets no new host in) — only the address the source
 *  gave for it, and that at its own hosts (`coverUrl`), an image, at most ART_MAX; for YouTube Music, whose browser leaves it
 *  on disk, a file too (`coverFile`: under the temp folder alone). Null: none. */
export async function musicArt(id) {
  const track = music.now?.track;

  if (!track?.artUrl || (id && id !== track.id)) return null; // another's: the page asks again for the one it shows
  if (arts.has(track.id)) return arts.get(track.id);

  if (/^file:/i.test(track.artUrl)) {
    return setup.music?.source === 'youtube' ? keepArt(track.id, coverFile(track.artUrl, ART_MAX)) : null;
  }

  return keepArt(track.id, await coverBytes(track.artUrl, ART_MAX));
}

/** The app's tab of YouTube Music, as the app's page hears it: what plays, at once. Another source, or off: no one's. */
export async function musicTab(body) {
  if (!musicOn() || setup.music.source !== 'youtube') return;
  ytTab(body);
  await music.looking; // one begun before it spoke
  await musicLook();
}

// ---- signing in -------------------------------------------------------------------------------------------------------
const base64url = bytes => bytes.toString('base64url');

const same = (left, right) => {
  const one = Buffer.from(String(left || ''));
  const two = Buffer.from(String(right || ''));

  return one.length === two.length && timingSafeEqual(one, two);
};

// ---- the music origin --------------------------------------------------------------------------------------------------
// One listener on REDIRECT_PORT for whatever needs it now: a sign-in under way (`login`), a page's player (`player`). Up
// while either does, closed after the last.
const origin = { server: null, opening: null, users: new Set() };

function openOrigin() {
  const server = createServer((req, res) =>
    originRequest(req, res).catch(() => res.headersSent || landing(res, 500, 'The board failed here.')),
  );

  server.on('clientError', (error, socket) => socket.destroy());

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(REDIRECT_PORT, '127.0.0.1', () => resolve(server));
  }).then(
    up => {
      up.on('error', error => console.error('[peixairada] the music listener:', error.message));
      return up;
    },
    error => {
      if (error.code !== 'EADDRINUSE') throw error;

      throw failure(
        409,
        'port',
        `port ${REDIRECT_PORT} is taken on this computer, and Spotify sends you back there: free it, or set SPOTIFY_REDIRECT_PORT to another and register that one`,
      );
    },
  );
}

/** The listener up for `user` (`login`, `player`): the one there, else one made. */
async function originUp(user) {
  origin.users.add(user);

  if (!origin.server) {
    origin.opening ||= openOrigin().finally(() => {
      origin.opening = null;
    });

    try {
      origin.server = await origin.opening;
      music.portTaken = false;
    } catch (error) {
      origin.users.delete(user);

      if (error.why === 'port') {
        music.portTaken = true;
        say();
      }

      throw error;
    }
  }

  return origin.server;
}

/** `user` is done with it; the last one closes it — a tab's own answer first. */
function originDown(user) {
  origin.users.delete(user);
  if (origin.users.size || !origin.server) return;
  const server = origin.server;

  origin.server = null;
  server.close();
  setTimeout(() => server.closeAllConnections(), 2000).unref();
}

function endLogin() {
  const login = music.login;

  if (!login) return;
  music.login = null;
  clearTimeout(login.timer);
  originDown('login');
}

function playerDown() {
  if (!music.player) return;
  music.player = null;
  originDown('player');
}

/** What the music origin answers: Spotify's landing, the player's frame, its script, its token. Its own address only —
 *  a name rebound to loopback is not it. */
async function originRequest(req, res) {
  const port = req.socket.localPort;
  const own = `http://127.0.0.1:${port}`;
  const path = new URL(req.url, own).pathname;

  if (req.headers.host !== `127.0.0.1:${port}`) return landing(res, 421, 'This is the board’s music address alone.');
  if (path === '/callback') return callback(req, res);
  if (path === '/token') return tokenAnswer(req, res, own);
  if (req.method === 'GET' && music.player && path === '/player') return framePage(res);
  if (req.method === 'GET' && music.player && path === '/player.js') return frameScript(res);
  return landing(res, 400, 'This is no sign-in the board is waiting for.');
}

const attr = text => String(text).replace(/[&"<>]/g, char => `&#${char.charCodeAt(0)};`);

/** The board's own addresses: the only pages that may frame the player. */
const boardOrigins = () => [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]; // a policy takes no [::1]

/** The player's frame: the SDK's script and the board's frame script, nothing else — no style, no picture, no form; its
 *  connections its own origin's (the token) and the SDK's host (which plays in a frame of its own, under its own rules). */
function framePage(res) {
  const boards = boardOrigins();

  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': [
      "default-src 'none'",
      `script-src 'self' ${SDK_ORIGIN}`,
      `frame-src ${SDK_ORIGIN}`,
      `connect-src 'self' ${SDK_ORIGIN}`,
      "base-uri 'none'",
      "form-action 'none'",
      `frame-ancestors ${boards.join(' ')}`,
    ].join('; '),
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  });

  res.end(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>peixAIrada — the player</title><meta name="peix-boards" content="${attr(boards.join(' '))}"><meta name="peix-sdk" content="${attr(SPOTIFY_SDK_URL)}"><body><script src="/player.js"></script></body></html>`,
  );
}

function frameScript(res) {
  const body = readFileSync(join(ROOT, 'lib', 'musicframe.js')); // read as served, as the page is

  res.writeHead(200, {
    'content-type': 'text/javascript; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });

  res.end(body);
}

/** The frame's token: a POST from the frame's own origin — the browser says same-origin, the Origin is this listener's
 *  — with the secret the board handed the frame. Nothing else gets one: not another site (the browser's headers, which
 *  a page cannot set), not the board's own page (it never asks), not another user's process (the secret). */
async function tokenAnswer(req, res, own) {
  await new Promise(resolve => {
    req.on('end', resolve).on('error', resolve).resume(); // the body in hand (none is read) before the head goes out
  });

  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const asked =
    req.method === 'POST' &&
    req.headers['sec-fetch-site'] === 'same-origin' &&
    req.headers.origin === own &&
    !!music.player &&
    same(req.headers['x-peix-player'], music.player.secret);

  if (!asked) return send(403, { error: 'only the board’s player asks here', why: 'refused' });

  if (!streamingKept()) {
    return send(409, { error: 'sign in again: playing here wants Spotify’s streaming permission', why: 'scope' });
  }

  try {
    // a new one each time: the SDK asks only for another, and refuses the same one twice
    const token = await spotifyToken(true);

    return send(200, { token, expiresAt: music.token?.expiresAt || 0 });
  } catch (error) {
    return send(error.status || 502, { error: error.message, why: error.why || 'spotify' });
  }
}

/** The page's frame-src: the music origin, when its port is fixed (a page's policy is set when it loads). */
export const musicFrameOrigin = () => (REDIRECT_PORT ? `http://127.0.0.1:${REDIRECT_PORT}` : null);

/** The board as the speaker: the music origin kept up for a page's frame, and what that page needs to make it — the
 *  frame's address and the secret its token is asked with, never the token. `failed`: the frame before it went wrong, and
 *  how — in the log alone. */
export async function musicPlayerUp(failed = null) {
  if (failed) console.error('[peixairada] the music player in a page failed, made again:', failed);
  if (setup.music?.off) throw failure(409, 'off', OFF_WORDS);
  if (setup.music?.source !== 'spotify') throw failure(409, 'off', 'Spotify is not the source in the setup');
  if (!spotifyKept()) throw failure(409, 'signin', 'sign in to Spotify first');

  if (!streamingKept()) {
    throw failure(
      409,
      'scope',
      'sign in again: playing here wants Spotify’s streaming permission, new since you signed in',
    );
  }

  if (!REDIRECT_PORT) throw failure(409, 'port', 'playing here wants the music listener on a fixed port');
  const server = await originUp('player');

  music.player ||= { secret: base64url(randomBytes(24)) };
  say(); // the callback server's mark goes on

  return { url: `http://127.0.0.1:${server.address().port}/player`, secret: music.player.secret };
}

/** The page the browser lands on after Spotify's: plain words, nothing of the request's said back. */
function landing(res, code, words) {
  res.writeHead(code, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    connection: 'close', // the listener goes after it: no kept-alive socket to land on again
  });

  res.end(
    `<!doctype html><meta charset="utf-8"><title>peixAIrada</title><body style="font:15px/1.5 -apple-system,system-ui,sans-serif;padding:48px;color:#21211e;background:#f1f0ec">${words}</body>`,
  );
}

async function callback(req, res) {
  const login = music.login;
  const url = new URL(req.url, 'http://127.0.0.1');

  if (
    !login ||
    req.method !== 'GET' ||
    url.pathname !== '/callback' ||
    !same(url.searchParams.get('state'), login.state)
  ) {
    return landing(res, 400, 'This is no sign-in the board is waiting for.');
  }

  endLogin(); // once: a second landing with the same state is no sign-in either
  const code = url.searchParams.get('code');

  if (!code) {
    music.error = {
      why: 'signin',
      words:
        url.searchParams.get('error') === 'access_denied'
          ? 'you said no on Spotify’s page'
          : 'Spotify did not sign you in',
    };

    say();
    return landing(res, 200, 'Not signed in. You can close this tab.');
  }

  try {
    const answer = await tokenCall({
      grant_type: 'authorization_code',
      code,
      redirect_uri: login.redirect,
      client_id: login.clientId,
      code_verifier: login.verifier,
    });

    keepToken({ refresh: answer.refresh_token, clientId: login.clientId, scope: answer.scope || SPOTIFY_SCOPES });

    music.token = {
      access: answer.access_token,
      refresh: answer.refresh_token,
      expiresAt: Date.now() + answer.expires_in * 1000,
    };

    music.error = null;
    music.pauseUntil = 0;
    music.liked = null;
    music.library++;
    landing(res, 200, 'Signed in to Spotify. You can close this tab and go back to the board.');
  } catch (error) {
    music.error = { why: 'signin', words: `Spotify refused the sign-in: ${error.message}` };
    landing(res, 502, 'Spotify refused the sign-in — the board says why.');
  }

  say();
  musicLook();
}

/** A sign-in begun: the listener its redirect lands on, and the address of Spotify's page for the browser. A second
 *  begun lets the first go. On REDIRECT_PORT, the registered one; taken by something else, a 409 that says so. */
export async function spotifyLogin() {
  const cfg = setup.music;

  if (cfg?.off) throw failure(409, 'off', OFF_WORDS);
  if (cfg?.source !== 'spotify') throw failure(409, 'off', 'Spotify is not the source in the setup');
  if (!cfg.clientId) throw failure(409, 'clientId', 'paste your Spotify app’s client ID first');
  endLogin();
  const verifier = base64url(randomBytes(48));
  const state = base64url(randomBytes(24));
  const server = await originUp('login');
  const redirect = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/callback`;

  music.login = {
    state,
    verifier,
    redirect,
    clientId: cfg.clientId,
    timer: setTimeout(() => {
      endLogin();
      say(); // the callback server's mark goes off
    }, LOGIN_MS).unref(),
  };

  say();
  const url = new URL('/authorize', SPOTIFY_ACCOUNTS);

  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: redirect,
    code_challenge_method: 'S256',
    code_challenge: base64url(createHash('sha256').update(verifier).digest()),
    state,
    scope: SPOTIFY_SCOPES,
  }).toString();

  return { url: url.href };
}

/** Signed out: the token kept goes, and what was looked at with it. */
export function musicLogout() {
  rmSync(TOKEN_FILE, { force: true });
  endLogin();
  playerDown();
  Object.assign(music, { token: null, now: null, error: null, pauseUntil: 0, fails: 0, ducked: null, liked: null });
  music.library++;
  say();
}

// ---- a chat asking you -------------------------------------------------------------------------------------------------
/** Each tick, whether any chat asks you (`anyAsking()`, a muted one not): on the first that asks, what Settings › Music
 *  says — nothing, lower to its percent, pause —; once none does, undone, but only what is still as it was left (a
 *  track you played again, a volume you moved, are yours) and a pause only if it is to play again. Asked only when the
 *  setting does something, or is undoing; never while music is off. */
export function musicHeard(anyAsking) {
  const how = setup.music?.onAsk || 'keep';

  if (music.ducking || !musicOn() || (how === 'keep' && !music.ducked && !music.asked)) return;
  const asking = !!anyAsking();

  if (asking === music.asked) return;
  music.asked = asking;
  if (!sourceNow().ready()) return;

  music.ducking = (asking ? duck(how) : unduck())
    .catch(error => {
      if (error.why !== 'bad') failed(error);
    })
    .finally(() => {
      music.ducking = null;
      say();
    });
}

async function duck(how) {
  if (how === 'keep' || music.ducked) return;
  await musicLook(); // what plays now, not at the last look: a page may not be listening
  const now = music.now;

  if (now?.state !== 'playing') return;

  if (how === 'lower') {
    if (!now.device?.canVolume || now.device.volume == null) return;
    const low = Math.round((now.device.volume * (setup.music?.lowerTo ?? LOWER_TO)) / 100);

    await sourceNow().acts().volume({ pct: low }, now);
    music.ducked = { how: 'lower', volume: now.device.volume, low };
    music.now = { ...now, device: { ...now.device, volume: low } };
    return;
  }

  await sourceNow().acts().pause({}, now);
  music.ducked = { how: 'pause', back: setup.music?.resume !== false };
  music.now = { ...now, state: 'paused', progressMs: now.progressMs + Date.now() - now.at, at: Date.now() };
}

async function unduck() {
  const ducked = music.ducked;

  if (!ducked) return;
  music.ducked = null;
  if (ducked.how === 'pause' && !ducked.back) return; // paused it stays, as asked
  await musicLook();
  const now = music.now;

  if (ducked.how === 'pause' && now?.state === 'paused') {
    await sourceNow().acts().play({}, now);
    music.now = { ...now, state: 'playing', at: Date.now() };
  } else if (ducked.how === 'lower' && now?.device?.volume === ducked.low) {
    await sourceNow().acts().volume({ pct: ducked.volume }, now);
    music.now = { ...now, device: { ...now.device, volume: ducked.volume } };
  }

  lookSoon();
}

/** The setup's music changed (`was` its JSON before): a source or an app of another, and what was looked at was the old
 *  one's; turned off or on, what was looked at is stale and a question's doing is let go (nothing is undone: off asks
 *  Spotify nothing); only what a question does, and only the summary says it. */
export function musicSetupChanged(was = 'null') {
  let before = null;

  try {
    before = JSON.parse(was);
  } catch {
    // none before
  }

  const now = setup.music;
  const sameApp = !!before && before.source === now?.source && before.clientId === now?.clientId;

  if (sameApp && !!before.off === !!now?.off) return say();
  endLogin();
  playerDown();
  Object.assign(music, { now: null, error: null, pauseUntil: 0, fails: 0, ducked: null, asked: false, liked: null });
  music.library++;
  if (!sameApp) music.token = null;
  say();
  musicLook();
}
