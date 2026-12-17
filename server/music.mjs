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
// Songs picked from the board (2026-12-06, later): a song, an album, an artist or a playlist started (`start`), one added
// to the queue, the queue skipped along to one, a song liked; what there is to pick — the queue, a search, your library —
// is server/music-library.mjs. Your library wants permissions the first sign-ins did not ask for (LIBRARY_SCOPES): one
// kept from before plays on, and the page asks for another there alone (`caps.library`).
// Whose and which it is has a number (`music.turn`): another source, app or sign-in, signed out, off or on again are
// each another, and what was asked before comes to nothing (`late`). Presses go one at a time (`inLine`).
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { STATE_FILE } from './env.mjs';
import { privateDir } from './key.mjs';
import { coverBytes, DAY_MS, listOf, standIn, text, uriOf, whole } from './music-said.mjs';
import { setup } from './setup.mjs';
import { broadcast, sseClients } from './sse.mjs';
import { coverFile, YT_ACTS, ytHint, ytLook, ytTab } from './youtube.mjs';

export const MUSIC_SOURCES = ['spotify', 'youtube']; // the ones built; Apple Music to come
const SPOTIFY_API = standIn('SPOTIFY_API') || 'https://api.spotify.com';
const SPOTIFY_ACCOUNTS = standIn('SPOTIFY_ACCOUNTS') || 'https://accounts.spotify.com';
// what the remote asks, and your library
const PLAYER_ASKS = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing'];

const LIBRARY_SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-library-modify',
  'user-read-recently-played',
];

const SPOTIFY_SCOPES = [...PLAYER_ASKS, ...LIBRARY_SCOPES].join(' ');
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
const PRESS_MS = 10_000; // a press that waited longer behind another is not made: it is of a moment gone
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
  pressed: 0, // moves with each command done: a look begun before it does not know of it
  turn: Date.now(), // whose and which music this is (above); over a restart another too
  said: Date.now(), // the last summary's number: an answer can come after an event said later
  login: null, // a sign-in under way: {state, verifier, redirect, clientId, server, timer}
  trading: null, // …the one whose code is being traded, till another is begun or it is let go
  token: null, // {access, refresh, expiresAt}: the access token in hand, for the refresh token kept
  refreshing: null, // the one refresh in flight: {refresh, done}
  looking: null, // the one look in flight
  lookedAt: 0,
  pauseUntil: 0, // after a failure as a whole (doubling, `fails`): no look till then
  restUntil: 0, // after a 429: nothing at all is asked of Spotify till then
  tokenRest: 0, // …and after one of its sign-in's: no token is asked for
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

const late = () => failure(409, 'late', 'the music on the board is another since: look again');

const asks = new AsyncLocalStorage(); // the turn a question to the source, however many calls, began in

const mays = new AsyncLocalStorage(); // whether what a question asks for is to be done still, asked as each call goes

/** A question to the source that is one music's from its first call to its last: never half of one, half of another's. */
export async function ofOne(job) {
  const { turn } = music;
  const said = await asks.run(turn, job);

  if (turn !== music.turn) throw late();
  return said;
}

/** Another's from now on: what is under way for the one before comes to nothing. */
function moved() {
  music.turn++;
  music.library++;
}

/** Spotify's words with nothing of the sign-in's in them (`more`: what was sent with the question). */
function wordsOf(value, more = []) {
  const mine = [music.token?.access, music.token?.refresh, ...more].filter(Boolean);

  return text(mine.reduce((words, secret) => words.split(secret).join('…'), text(value, 2000)));
}

/** Until when a 429 asks to wait — a day at most —, never sooner than one before it did. */
const waitOf = (response, was) =>
  Math.max(was, Date.now() + Math.min(86_400, Math.max(1, Number(response.headers.get('retry-after')) || 30)) * 1000);

/** Spotify asked the board to wait, till `until`: nothing is asked of it. */
function heed(until) {
  const wait = Math.ceil((until - Date.now()) / 1000);

  if (wait > 0) throw Object.assign(failure(503, 'rate', `Spotify asks the board to wait ${wait} s`), { wait });
}

/** One call to Spotify's accounts service: a form in, its JSON out, a throw with its own words. */
async function tokenCall(form) {
  heed(music.tokenRest);

  const response = await fetch(new URL('/api/token', SPOTIFY_ACCOUNTS), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
    redirect: 'error', // a sign-in goes to Spotify and nowhere on
    signal: AbortSignal.timeout(15_000),
  });

  const answer = (await response.json().catch(() => null)) || {};

  if (response.status === 429) {
    music.tokenRest = waitOf(response, music.tokenRest);
    heed(music.tokenRest);
  }

  if (!response.ok || typeof answer.access_token !== 'string' || !answer.access_token) {
    const sent = [form.code, form.code_verifier, form.refresh_token, answer.refresh_token].filter(
      one => typeof one === 'string',
    );

    throw Object.assign(
      new Error(
        wordsOf(answer.error_description, sent) || wordsOf(answer.error, sent) || `Spotify answered ${response.status}`,
      ),
      { grant: answer.error === 'invalid_grant' },
    );
  }

  return answer;
}

const tokenOf = (answer, refresh) => ({
  access: answer.access_token,
  refresh,
  expiresAt: Date.now() + (Number(answer.expires_in) > 0 ? Number(answer.expires_in) : 3600) * 1000,
});

/** What a refresh token is traded for. Spotify's turn, so the new one is written down for the app it is of, whatever the
 *  setup says by now; a sign-in gone or made anew meanwhile has no use for it. One Spotify no longer takes (revoked, or
 *  the app's users changed) is forgotten, with what was looked at by it, and every page told at once: nothing is asked
 *  any more that would. */
async function renew(kept) {
  const still = () => {
    try {
      return JSON.parse(readFileSync(TOKEN_FILE, 'utf8'))?.refresh === kept.refresh;
    } catch {
      return false; // signed out
    }
  };

  let answer;

  try {
    answer = await tokenCall({ grant_type: 'refresh_token', refresh_token: kept.refresh, client_id: kept.clientId });
  } catch (error) {
    if (error.why) throw error;
    if (!error.grant) throw failure(502, 'network', `Spotify's sign-in did not answer: ${error.message}`);
    if (!still()) throw late();
    rmSync(TOKEN_FILE, { force: true });
    music.token = null;
    moved();
    clearLook();
    const gone = failure(409, 'signin', 'Spotify let the sign-in go — sign in again');

    music.error = { why: gone.why, words: gone.message };
    say();
    throw gone;
  }

  if (!still()) throw late();
  const refresh = (typeof answer.refresh_token === 'string' && answer.refresh_token) || kept.refresh;

  const scope = text(answer.scope, 2000) || kept.scope; // what it may do now, if it says

  if (refresh !== kept.refresh || scope !== kept.scope) keepToken({ ...kept, refresh, scope });
  music.token = tokenOf(answer, refresh);
  return music.token.access;
}

/** An access token, refreshed when it is within a minute of its end — one refresh at a time of a sign-in. */
async function spotifyToken() {
  const kept = spotifyKept();

  if (!kept) throw failure(409, 'signin', 'not signed in to Spotify');
  if (music.token?.refresh === kept.refresh && Date.now() < music.token.expiresAt - 60_000) return music.token.access;

  if (music.refreshing?.refresh !== kept.refresh) {
    const mine = { refresh: kept.refresh, done: null };

    mine.done = renew(kept).finally(() => {
      if (music.refreshing === mine) music.refreshing = null;
    });

    music.refreshing = mine;
  }

  return music.refreshing.done;
}

/** One call to the Web API, as you: JSON in and out (none for a 204), a throw that says why — `premium` for a player
 *  command a free account may not give, `device` when nothing is playing anywhere, `rate` with its wait, `late` when the
 *  music is another by the time it would go or is answered. */
export async function spotifyAsk(method, path, body) {
  const turn = asks.getStore() ?? music.turn;

  const goes = () => {
    if (setup.music?.off) throw failure(409, 'off', OFF_WORDS); // nothing asked of Spotify while music is off
    if (turn !== music.turn || mays.getStore()?.() === false) throw late();
    heed(music.restUntil);
  };

  for (let again = true; ; again = false) {
    goes();
    const access = await spotifyToken();

    goes();
    let response;
    let raw;

    try {
      response = await fetch(new URL(path, SPOTIFY_API), {
        method,
        headers: { authorization: `Bearer ${access}`, ...(body && { 'content-type': 'application/json' }) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });

      raw = await response.text();
    } catch (error) {
      throw failure(502, 'network', `Spotify did not answer: ${error.cause?.code || error.name}`);
    }

    if (response.status === 401 && again) {
      // an access token Spotify no longer takes before its time: one refresh, one more try
      if (music.token?.access === access) music.token = null;
      continue;
    }

    let answer = null;

    try {
      answer = raw ? JSON.parse(raw) : null;
    } catch {
      // not JSON: no answer, its status says the rest
    }

    if (response.status === 429) {
      music.restUntil = waitOf(response, music.restUntil);
      heed(music.restUntil);
    }

    if (turn !== music.turn) throw late();
    if (response.ok) return answer;
    throw refused(response.status, answer, path);
  }
}

/** Why Spotify said no, as the page can say it. */
function refused(status, answer, path) {
  const said = wordsOf(answer?.error?.message) || `Spotify answered ${status}`;

  if (answer?.error?.reason === 'PREMIUM_REQUIRED') {
    return failure(403, 'premium', 'Spotify lets Premium accounts alone play, pause and skip');
  }

  if (answer?.error?.reason === 'NO_ACTIVE_DEVICE') return failure(409, 'device', said);
  if (status === 404 && path.startsWith('/v1/me/player')) return failure(409, 'device', said);
  if (status === 404) return failure(404, 'gone', 'Spotify no longer has it');

  if (status === 403 && /scope/i.test(said)) {
    return failure(409, 'scope', 'Spotify wants you to sign in again for this');
  }

  const words = /restriction violated/i.test(said) ? 'Spotify does not allow that for what plays' : said;

  return Object.assign(failure(502, 'spotify', words), { answered: status });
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
/** What it plays from as a key, no address of anyone's: the same song from another playlist is other music. */
const placeOf = now => {
  const from = now?.context || (music.started?.uris.includes(now?.track?.uri) && music.started.name) || '';

  return from && createHash('sha256').update(from).digest('hex').slice(0, 12);
};

export function musicSummary() {
  const cfg = setup.music;
  // the sign-in's callback server, for Settings › Music's mark: on while a sign-in waits, `taken` once its port was
  const listener = music.login ? 'on' : music.portTaken ? 'taken' : 'off';

  const which = { said: ++music.said, turn: music.turn }; // which word is the later one, and of which music

  if (cfg?.off) return { ...which, source: cfg.source || null, state: 'off', off: true, redirect: REDIRECT, listener };
  if (!cfg?.source) return { ...which, source: null, state: 'off', redirect: REDIRECT, listener };
  const source = sourceNow();
  const ready = source.ready();
  const now = ready ? music.now : null;
  const { artUrl, ...track } = now?.track || {};

  return {
    ...which,
    source: cfg.source,
    caps: source.caps(now), // what the page may show of it
    hint: source.hint && now?.state === 'idle' ? source.hint() : null, // nothing to play on: what to do about it
    needs: ready ? null : cfg.clientId ? 'signin' : 'clientId',
    signingIn: !!music.login,
    redirect: REDIRECT, // the redirect URI to register: Settings › Music says it
    listener,
    state: !ready ? 'signin' : now?.state || 'unknown',
    track: now?.track ? { ...track, art: !!artUrl } : null,
    place: placeOf(now),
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
  const summary = /** @type {any} */ (musicSummary());
  const start = summary.state === 'playing' ? summary.at - summary.progressMs : null;
  const rest = JSON.stringify({ ...summary, said: 0, at: 0, progressMs: start === null ? summary.progressMs : 0 });

  if (rest === music.saidRest && (start === null || Math.abs(start - (music.saidStart ?? start)) < 2000)) return;
  music.saidRest = rest;
  music.saidStart = start;
  broadcast('music', summary);
}

function failed(error) {
  const why = error.why || 'spotify';

  if (why === 'late' || why === 'off') return; // nothing went wrong: it was not to be asked any more

  if (['network', 'spotify', 'bus'].includes(why)) {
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

/** Look at what plays now, one look at a time: asked again meanwhile, it is the one in flight. True once seen; a failure
 *  keeps the last look (said stale by its `error`). Spotify's wait is Spotify's alone.
 *  @returns {Promise<boolean>} */
export function musicLook() {
  if (music.looking) return music.looking;
  const source = musicOn() ? sourceNow() : null;
  const till = source?.local ? music.pauseUntil : Math.max(music.pauseUntil, music.restUntil, music.tokenRest);

  if (!source?.ready() || Date.now() < till) return Promise.resolve(false);
  const { turn, pressed } = music;

  music.looking = (async () => {
    try {
      const now = await asks.run(turn, source.look);

      // another's meanwhile, or a command done: what this one says is no news (a look follows each)
      if (turn !== music.turn || pressed !== music.pressed) return false;
      music.now = now;
      music.error = null;
      music.fails = 0;
      return true;
    } catch (error) {
      if (turn === music.turn) failed(error);
      return false;
    } finally {
      music.looking = null;
      music.lookedAt = Date.now();
      say();
      if (turn !== music.turn) musicLook(); // the one there is since this was asked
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
  // one that stands at its end was looked at there already
  const left = length ? length - music.now.progressMs : 0;
  const ends = left > 1000 ? music.now.at + left : Infinity;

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
    const answer = await spotifyAsk('GET', `/v1/me/library/contains?uris=${encodeURIComponent(uri)}`);

    if (!Array.isArray(answer)) return;
    const [on] = answer;

    if (music.liked !== asked || asked.on === (on === true)) return;
    asked.on = on === true;
    say();
  } catch {
    // not known: the player's heart is as it was
  }
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Along the queue to a song in it (2026-12-06, later: no call of Spotify's goes to one): skipped to, one at a time, the
 *  songs before it passed over — by the queue as it is now, the page's may be a song behind. Spotify pads the queue with
 *  the set's songs over again, so of one that is there twice it is the last up to where it was. Not looked at again
 *  between the skips: what Spotify says is behind a command for a second or more, and would be the queue before it. */
async function skipTo({ uri, nth }, now) {
  const said = await spotifyAsk('GET', '/v1/me/player/queue');
  const queue = Array.isArray(said?.queue) ? said.queue : [];
  const before = queue.slice(0, nth + 1).findLastIndex(item => item?.uri === uri);
  const at = before < 0 ? queue.findIndex(item => item?.uri === uri) : before;

  if (at < 0) throw failure(409, 'moved', 'the queue has moved on — it is no longer there');

  for (let left = at; left >= 0; left--) {
    await spotifyAsk('POST', '/v1/me/player/next');
    if (left) await pause(SKIP_GAP_MS);
  }

  if (now?.state === 'playing') return;

  await spotifyAsk('PUT', '/v1/me/player/play').catch(async error => {
    if (error.answered !== 403) throw error;

    // a skip may have done it, and what plays already is not started: seen, or it is Spotify's no — a moment behind
    for (const gaps of [2, 5, 7]) {
      await pause(gaps * SKIP_GAP_MS);
      const player = await spotifyAsk('GET', '/v1/me/player');

      if (player?.is_playing === true && player.item?.uri === uri) return;
    }

    throw error;
  });
}

/** The device a command is for, as the last look has it: not whichever is the active one by the time it lands. */
const onto = now => (now?.device?.id ? `&device_id=${encodeURIComponent(now.device.id)}` : '');

/** …a play or a pause for a question: yours is for whichever is the active one. */
const there = at => (at ? `?device_id=${encodeURIComponent(at)}` : '');

// ---- the remote -------------------------------------------------------------------------------------------------------
const SPOTIFY_ACTS = {
  play: ({ at }) => spotifyAsk('PUT', `/v1/me/player/play${there(at)}`),
  pause: ({ at }) => spotifyAsk('PUT', `/v1/me/player/pause${there(at)}`),
  next: () => spotifyAsk('POST', '/v1/me/player/next'),
  prev: () => spotifyAsk('POST', '/v1/me/player/previous'),
  seek: ({ ms }, now) => spotifyAsk('PUT', `/v1/me/player/seek?position_ms=${ms}${onto(now)}`),
  volume: ({ pct }, now) => spotifyAsk('PUT', `/v1/me/player/volume?volume_percent=${pct}${onto(now)}`),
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

const PRESS_OWN = ['bad', 'moved', 'gone', 'scope', 'late', 'off', 'slow']; // a press Spotify (or the board) says no to: what plays is as it was

/** What a command takes from its body, checked; those not here take nothing. */
const ACT_ARGS = {
  seek: ({ ms }) => (Number.isInteger(ms) && ms >= 0 && ms <= DAY_MS ? { ms } : bad('expected {ms}')),
  volume: ({ pct }) => (Number.isInteger(pct) && pct >= 0 && pct <= 100 ? { pct } : bad('expected {pct: 0–100}')),
  device: ({ id }) => (uriOf(id, DEVICE_ID) ? { id } : bad('expected {id}')),
  queue: ({ uri }) => (uriOf(uri, SONG_URI) ? { uri } : bad('expected {uri} of a song')),
  shuffle: ({ on }) => (typeof on === 'boolean' ? { on } : bad('expected {on}')),
  repeat: ({ mode }) => (REPEATS.includes(mode) ? { mode } : bad(`expected {mode: ${REPEATS.join(' | ')}}`)),
  skip: ({ uri, nth }) =>
    uriOf(uri, SONG_URI)
      ? { uri, nth: Number.isInteger(nth) && nth >= 0 ? nth : 0 }
      : bad('expected {uri, nth} of a song'),
  like: ({ uri, on }) =>
    (uriOf(uri, SONG_URI) || uriOf(uri, ALBUM_URI)) && typeof on === 'boolean'
      ? { uri, on }
      : bad('expected {uri, on} of a song or an album'),

  /** `{set, uri?}`: an album, an artist or a playlist, from that song on (an artist starts where Spotify starts it);
   *  `{uris, name?}`: songs, in that order — what Spotify has no set for, `name` what the board calls it. */
  start({ set, uri, uris, name }) {
    if (set !== undefined) {
      if (!uriOf(set, SET_URI)) bad('expected {set} — an album, an artist or a playlist');
      if (uri !== undefined && !uriOf(uri, SONG_URI)) bad('expected {set, uri} — the song to start from');

      return {
        what: { context_uri: set, ...(uri && !set.startsWith('spotify:artist:') && { offset: { uri } }) },
        started: null,
      };
    }

    if (!Array.isArray(uris) || !uris.length || uris.length > START_MAX || !uris.every(one => uriOf(one, SONG_URI))) {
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
  const devices = listOf((await spotifyAsk('GET', '/v1/me/player/devices'))?.devices).map(deviceOf);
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
export const musicAct = body => {
  const { turn } = music;
  const at = Date.now();

  return inLine(() => {
    if (turn !== music.turn) throw late();

    if (Date.now() - at > PRESS_MS) {
      throw failure(
        503,
        'slow',
        `${sourceNow()?.name || 'The source'} was still on the press before: nothing was sent`,
      );
    }

    return asks.run(turn, () => act(body));
  });
};

/** The device what plays is on, as the page knows it too. */
const deviceKey = now => now?.device?.id ?? now?.device?.name;

// what of a question's doing a command of yours makes yours: it is not undone after one
const TAKES_BACK = { lower: ['volume', 'device'], pause: ['play', 'pause', 'next', 'prev', 'start', 'skip', 'device'] };

let line = Promise.resolve();

/** One press at a time, a question's too: each is made of what the one before it came to (two quick ones on play and
 *  pause are two, not one twice). */
function inLine(job) {
  const done = line.then(job);

  line = done.then(
    () => {},
    () => {},
  );

  return done;
}

async function act(body) {
  if (setup.music?.off) throw failure(409, 'off', OFF_WORDS);
  if (!setup.music?.source) throw failure(409, 'off', 'no music source in the setup');
  const source = sourceNow();
  let what = body.do;

  // pressed on music that is no longer the board's
  if (body.turn !== undefined && body.turn !== music.turn) throw late();

  if (!MUSIC_ACTS.includes(what)) throw failure(400, 'bad', `expected {do: ${MUSIC_ACTS.join(' | ')}}`);
  const { turn } = music;

  // what a slider was held over, as the page that sent it knew it
  const held = ['seek', 'volume'].includes(what)
    ? ['track', 'device'].filter(one => body[one] !== undefined && (what === 'seek' || one === 'device'))
    : [];

  if (source.local) music.pauseUntil = 0; // a press is worth a look, whatever the last one came to
  const seen = (source.local || held.length > 0) && !!(await seenNow());

  if (what === 'toggle') what = music.now?.state === 'playing' ? 'pause' : 'play';
  if (what === 'device') wants('devices', 'plays on this computer alone');
  if (what === 'seek') wants('seek', 'cannot be moved along from here');
  if (what === 'volume') wants('volume', 'takes no volume from here');
  if (what === 'shuffle' || what === 'repeat') wants('modes', 'is shuffled and repeated on its own page');
  if (['start', 'queue', 'skip', 'like'].includes(what)) wants('browse', 'picks its songs on its own page');
  if (what === 'like' && !libraryAllowed()) throw failure(409, 'scope', LIBRARY_WORDS);
  const args = ACT_ARGS[what]?.(body) || {};

  // another song plays, or another device plays it, since the slider was taken hold of — or it cannot be told
  if ((source.local || held.length) && !seen) {
    const { why = 'slow', words = 'what plays could not be seen: nothing was sent' } = music.error || {};

    throw failure(503, why, words);
  }

  if (held.includes('track') && body.track !== music.now?.track?.id) {
    throw failure(409, 'moved', 'another song plays by now');
  }

  if (held.includes('device') && body.device !== deviceKey(music.now)) {
    throw failure(409, 'moved', 'it plays on another device by now');
  }

  try {
    await source.acts()[what](args, music.now);
  } catch (error) {
    if (error.why !== 'device' || !['play', 'start'].includes(what) || !source.wake) {
      if (turn === music.turn && !PRESS_OWN.includes(error.why) && !(error.answered < 500)) failed(error);
      say();
      throw error;
    }

    await source.wake(what, args);
  }

  if (turn !== music.turn) return musicSummary(); // done, of what was there: nothing of the one there is now
  music.pressed++;
  const now = music.now;

  if (TAKES_BACK[music.ducked?.how]?.includes(what)) music.ducked = null;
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
  const all = listOf((await spotifyAsk('GET', '/v1/me/player/devices'))?.devices).map(deviceOf);

  return all.filter(device => device.id); // one Spotify gives no id of cannot be sent the music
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

/** The app's tab of YouTube Music, as the app's page hears it: what plays, at once. Another source, or off: no one's,
 *  but for its being closed. */
export async function musicTab(body) {
  if (body.gone === true) ytTab(body);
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

/** The sign-in under way let go, and one whose code is being traded: what Spotify answers it is no one's. */
function endLogin() {
  const login = music.login;

  music.trading = null;

  if (!login) return;
  music.login = null;
  clearTimeout(login.timer);
  login.server.close();
  // the tab waits for its answer as long as the code may take to be traded (tokenCall)
  setTimeout(() => login.server.closeAllConnections(), 20_000).unref();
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
  music.trading = login;
  const gone = () => music.trading !== login;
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

    if (gone()) return landing(res, 409, 'The board let go of this sign-in meanwhile. You can close this tab.');
    const refresh = answer.refresh_token;

    if (typeof refresh !== 'string' || !refresh) throw new Error('it gave nothing to stay signed in with');
    music.trading = null;
    keepToken({ refresh, clientId: login.clientId, scope: text(answer.scope, 2000) || SPOTIFY_SCOPES });
    moved(); // maybe another account
    clearLook();
    music.token = tokenOf(answer, refresh);
    landing(res, 200, 'Signed in to Spotify. You can close this tab and go back to the board.');
  } catch (error) {
    if (gone()) return landing(res, 409, 'The board let go of this sign-in meanwhile. You can close this tab.');
    music.trading = null;
    music.error = { why: 'signin', words: `Spotify refused the sign-in: ${error.message}` };
    landing(res, 502, 'Spotify refused the sign-in — the board says why.');
  }

  say();
  musicLook();
}

/** A sign-in begun: the listener its redirect lands on, and the address of Spotify's page for the browser. A second
 *  begun lets the first go. On REDIRECT_PORT, the registered one; taken by something else, a 409 that says so. */
export function spotifyLogin() {
  logins = logins.then(login, login);
  return logins;
}

let logins = Promise.resolve(/** @type {any} */ (null)); // one begun at a time: the port is one

async function login() {
  const cfg = setup.music;
  const { turn } = music;

  if (cfg?.off) throw failure(409, 'off', OFF_WORDS);
  if (cfg?.source !== 'spotify') throw failure(409, 'off', 'Spotify is not the source in the setup');
  if (!cfg.clientId) throw failure(409, 'clientId', 'paste your Spotify app’s client ID first');
  endLogin();
  const verifier = base64url(randomBytes(48));
  const state = base64url(randomBytes(24));

  const server = createServer((req, res) =>
    callback(req, res).catch(() => res.headersSent || landing(res, 500, 'The board failed here.')),
  );

  server.on('clientError', (error, socket) => socket.destroy());

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(REDIRECT_PORT, '127.0.0.1', () => resolve(undefined));
  }).catch(error => {
    if (error.code !== 'EADDRINUSE') throw error;
    music.portTaken = true;
    say();

    throw failure(
      409,
      'port',
      `port ${REDIRECT_PORT} is taken on this computer, and Spotify sends you back there: free it, or set SPOTIFY_REDIRECT_PORT to another and register that one`,
    );
  });

  server.on('error', error => console.error('[peixairada] the Spotify sign-in listener:', error.message));

  if (turn !== music.turn) {
    server.close();
    throw late();
  }

  music.portTaken = false;
  const redirect = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/callback`;

  music.login = {
    state,
    verifier,
    redirect,
    clientId: cfg.clientId,
    server,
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
  moved();
  clearLook();
  music.token = null;
  say();
}

/** What was looked at goes: it was another's. */
const clearLook = () =>
  Object.assign(music, {
    now: null,
    error: null,
    pauseUntil: 0,
    fails: 0,
    ducked: null,
    liked: null,
    modes: null,
    started: null,
  });

// ---- a chat asking you -------------------------------------------------------------------------------------------------
/** Each tick, whether any chat asks you (`anyAsking()`, a muted one not): on the first that asks, what Settings › Music
 *  says — nothing, lower to its percent, pause —; once none does, undone, but only what is still as it was left (a
 *  track you played again, a volume you moved, are yours) and a pause only if it is to play again. Asked only when the
 *  setting does something, or is undoing; never while music is off. It waits its turn behind a press: by then it is of
 *  the music and the setting there are, if the question still is one. What did not get through is tried again at a later
 *  tick (`passes`), and what is there looked at anew. */
export function musicHeard(anyAsking) {
  const how = setup.music?.onAsk || 'keep';

  if (music.ducking || !musicOn() || (how === 'keep' && !music.ducked && !music.asked)) return;
  const asking = !!anyAsking();

  if (asking === music.asked) return;
  music.asked = asking;
  if (!sourceNow().ready()) return;

  const { turn } = music;

  /** Asked still, or answered still, as it was when this was begun; else the next tick has it. */
  const yet = () => {
    if (!!anyAsking() === asking) return true;
    music.asked = !asking;
    return false;
  };

  const job = () => {
    if (turn !== music.turn || !yet()) return;
    return asks.run(turn, () => (asking ? duck(yet) : unduck(yet)));
  };

  music.ducking = inLine(job)
    .catch(error => {
      if (turn !== music.turn) return;
      failed(error);
      if (passes(error) || (asking && error.why === 'late')) {
        music.asked = !asking;
      } // late: set otherwise meanwhile
      else if (!asking && error.why !== 'late') music.ducked = null; // Spotify will not have it undone
    })
    .finally(() => {
      music.ducking = null;
      say();
    });
}

/** A failure that says nothing of the command: it may go through another time. */
const passes = error =>
  ['network', 'bus', 'rate'].includes(error.why) || (error.why === 'spotify' && !(error.answered < 500));

/** What plays now, not at the last look: a page may not be listening. Null when it could not be seen. */
async function seenNow() {
  await music.looking; // one begun before
  return (await musicLook()) ? music.now : null;
}

async function duck(yet) {
  if (music.ducked) return;
  const { turn } = music;
  const now = await seenNow();

  if (turn !== music.turn) return;

  if (!now) {
    music.asked = false; // not seen: what is done is done once it is, if it still asks, at a later tick
    return;
  }

  const how = setup.music?.onAsk || 'keep'; // as it is set by now

  if (how === 'keep' || now.state !== 'playing' || !yet()) return;
  const to = setup.music?.lowerTo ?? LOWER_TO;
  const may = () => yet() && (setup.music?.onAsk || 'keep') === how && (setup.music?.lowerTo ?? LOWER_TO) === to;
  const of = { device: deviceKey(now), track: now.track?.id };

  if (how === 'lower') {
    if (!now.device?.canVolume || now.device.volume == null) return;
    const low = Math.round((now.device.volume * to) / 100);

    await mays.run(may, () => sourceNow().acts().volume({ pct: low }, now));
    if (turn !== music.turn) return;
    music.pressed++;
    music.ducked = { how: 'lower', volume: now.device.volume, low, ...of };
    music.now = { ...now, device: { ...now.device, volume: low } };
    return;
  }

  await mays.run(may, () => sourceNow().acts().pause({ at: now.device?.id }, now));
  if (turn !== music.turn) return;
  music.pressed++;
  music.ducked = { how: 'pause', back: setup.music?.resume !== false, ...of };
  music.now = { ...now, state: 'paused', progressMs: now.progressMs + Date.now() - now.at, at: Date.now() };
}

async function unduck(yet) {
  const { ducked, turn } = music;

  if (!ducked) return;

  if (ducked.how === 'pause' && !ducked.back) {
    music.ducked = null; // paused it stays, as asked
    return;
  }

  const now = await seenNow();

  if (turn !== music.turn) return;

  if (!now) {
    music.asked = true; // not seen: what was done is undone once it is, at a later tick
    return;
  }

  // on another device, or another song paused: yours since. Else it is kept till it is undone
  const still =
    deviceKey(now) === ducked.device &&
    (ducked.how === 'pause'
      ? now.state === 'paused' && now.track?.id === ducked.track
      : now.device?.volume === ducked.low);

  if (!still) {
    music.ducked = null;
    return;
  }

  if (!yet()) return; // another asks by now: it stays as it is

  if (ducked.how === 'pause') {
    await mays.run(yet, () => sourceNow().acts().play({ at: now.device?.id }, now));
    if (turn !== music.turn) return;
    music.pressed++;
    music.now = { ...now, state: 'playing', at: Date.now() };
  } else {
    await mays.run(yet, () => sourceNow().acts().volume({ pct: ducked.volume }, now));
    if (turn !== music.turn) return;
    music.pressed++;
    music.now = { ...now, device: { ...now.device, volume: ducked.volume } };
  }

  music.ducked = null;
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
  moved();
  clearLook();
  ytTab({ gone: true }); // the app closes it; it says so itself when it plays again
  music.asked = false;
  if (!sameApp) music.token = null;
  say();
  musicLook();
}
