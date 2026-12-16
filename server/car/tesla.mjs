// Tesla's side of the car (2026-12-07): your own app there — its ID and secret, its key pair, where the public half is
// published —, your account signed in to it, and every call to the Fleet API. The board talks to Tesla alone; nobody
// stands between. What is secret is in the state folder, 0600 each, never in the setup file and never said again:
// `tesla-app` the client secret, `tesla-token` the sign-in, `tesla-private.pem` the key a command is signed with.
// The sign-in is OAuth's code flow, its redirect a loopback listener made for it and closed after (`teslaLogin`), on a
// port of its own, 7334 — so the board's port keeps its rules; the address is registered whole with the app at Tesla,
// as `localhost` since its form takes no other http host. A refresh token is good for one use: the new one is on disk
// before the access token with it is used. What is under way is one sign-in's (`at`): signed out, switched off or signed
// in anew meanwhile, it goes no further. Every call Tesla bills (any it answers under 500) is counted before it leaves
// (`onSpend`), and uncounted where it did not.
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { STATE_FILE } from '../env.mjs';
import { privateDir } from '../key.mjs';
import { setup } from '../setup.mjs';
import { carText, reasonOf } from './said.mjs';

/** The tests' stand-ins, one server's each: this machine's alone, as your secrets go to them. */
const standIn = name => {
  const said = process.env[name] || '';

  if (!said || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(said)) return said;
  console.error(`[peixairada] Tesla: ${name} is not a loopback address: not used`);
  return '';
};

const TESLA_API = standIn('TESLA_API');
const TESLA_ACCOUNTS = standIn('TESLA_ACCOUNTS');
const TESLA_TOKENS = standIn('TESLA_TOKENS');
const TESLA_KEYS = standIn('TESLA_KEYS');

export const REGIONS = {
  eu: { name: 'Europe, Middle East, Africa', api: 'https://fleet-api.prd.eu.vn.cloud.tesla.com' },
  na: { name: 'North America, Asia-Pacific', api: 'https://fleet-api.prd.na.vn.cloud.tesla.com' },
};

const ACCOUNTS = TESLA_ACCOUNTS || 'https://auth.tesla.com';
const TOKENS = TESLA_TOKENS || 'https://fleet-auth.prd.vn.cloud.tesla.com';
const SIGN_IN = ['openid', 'offline_access'];

// what each scope lets the board do, asked for all at once: Tesla's page has a tick for each, yours to take off
export const SCOPES = {
  data: 'vehicle_device_data',
  place: 'vehicle_location',
  cmds: 'vehicle_cmds',
  charging: 'vehicle_charging_cmds',
};

const REDIRECT_PORT = Number(process.env.TESLA_REDIRECT_PORT ?? 7334) || 0;

export const REDIRECT = REDIRECT_PORT ? `http://localhost:${REDIRECT_PORT}/callback` : null;

const KEY_PATH = '/.well-known/appspecific/com.tesla.3p.public-key.pem';
const LOGIN_MS = 10 * 60_000;
const FOLDER = dirname(STATE_FILE);
const APP_FILE = join(FOLDER, 'tesla-app');
const TOKEN_FILE = join(FOLDER, 'tesla-token');

export const PEM_FILE = join(FOLDER, 'tesla-private.pem');

export const CLIENT_ID_RE = /^[\w-]{8,100}$/; // a UUID as its dashboard hands them out; its form is Tesla’s to change

const tesla = {
  token: null, // {access, refresh, expiresAt}
  refreshing: null, // the one refresh in flight: {refresh, done}
  login: null, // a sign-in under way: {state, redirect, app, server, timer, turn}
  turn: 0, // the last sign-in begun or let go of: an older one's answer is nobody's
  portTaken: false,
  loginError: null,
  onSpend: /** @type {(kind: string, auto?: boolean) => () => void} */ (() => () => {}), // a call Tesla bills; what it returns takes it back; it throws for one that is not to go
  mayRead: () => true, // whether the month has the money for one more by itself
  onChange: /** @type {(why: string, who?: string | null) => void} */ (() => {}), // the sign-in came or was renewed (`who`: the account's print), went or moved
};

/** For car.mjs: who counts the calls, and who hears of a sign-in. */
export const teslaHears = heard => Object.assign(tesla, heard);

const isOff = () => !!setup.car?.off;
const offNow = () => failure(409, 'off', 'the car is off on the board — Settings › Tesla');

export const failure = (status, why, words) => Object.assign(new Error(words), { status, why });

const same = (left, right) => {
  const one = Buffer.from(String(left || ''));
  const two = Buffer.from(String(right || ''));

  return one.length === two.length && timingSafeEqual(one, two);
};

/** Written beside itself and renamed over, this user's alone. */
function keepPrivate(file, text) {
  privateDir(FOLDER);
  const temp = `${file}.${process.pid}`;

  writeFileSync(temp, text, { mode: 0o600 });
  renameSync(temp, file);
}

const readJson = file => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

// ---- the app ------------------------------------------------------------------------------------------------------------
const regionOf = () => (REGIONS[setup.car?.region] ? setup.car.region : null);
const apiBase = region => TESLA_API || REGIONS[region].api;
const audience = region => REGIONS[region].api; // the name of the region's API, whatever stands in for it

/** The app the setup names, with the secret kept for it (another app's is not used); null without either. */
function appKept() {
  const clientId = setup.car?.clientId;
  const kept = clientId && readJson(APP_FILE);

  return kept?.secret && kept.clientId === clientId ? kept : null;
}

export const hasSecret = () => !!appKept();

export const forgetSecret = () => rmSync(APP_FILE, { force: true });

export function keepSecret(secret) {
  const clientId = setup.car?.clientId;
  const said = typeof secret === 'string' ? secret.trim() : '';

  if (!clientId) throw failure(409, 'clientId', 'the client ID first');
  if (!said) return forgetSecret();
  if (said.length > 300 || /[\s\p{Cc}]/u.test(said)) throw failure(400, 'secret', 'that is not a client secret');
  keepPrivate(APP_FILE, JSON.stringify({ clientId, secret: said }));
}

/** A public key's point as Tesla says it: 04, x and y in hex. Throws for what is no P-256 key. */
function pointOf(key) {
  const { crv, x, y } = key.export({ format: 'jwk' });

  if (crv !== 'P-256') throw new Error('another curve');
  return `04${Buffer.from(x, 'base64url').toString('hex')}${Buffer.from(y, 'base64url').toString('hex')}`;
}

/** The public half of the key here, as a PEM, its point as Tesla says it (04, x and y in hex) and a short print of it; or
 *  null with no key, or one that cannot be read. */
export function publicKey() {
  try {
    if (statSync(PEM_FILE).mode & 0o077) return null; // a key others can read is not used: the page says so
    const open = createPublicKey(readFileSync(PEM_FILE, 'utf8'));
    const point = pointOf(open);

    return {
      pem: open.export({ type: 'spki', format: 'pem' }),
      point,
      print: createHash('sha256').update(point).digest('hex').slice(0, 12),
    };
  } catch {
    return null;
  }
}

export const privateKey = () => readFileSync(PEM_FILE, 'utf8');

/** A key pair made here, the first time alone: one there already is never written over — a car may know it. */
export function makeKey() {
  if (existsSync(PEM_FILE)) {
    if (publicKey()) return;
    throw failure(409, 'key', `${PEM_FILE} is there and is no key the board can use`);
  }

  const { privateKey: made } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

  keepPrivate(PEM_FILE, made.export({ type: 'sec1', format: 'pem' }));
}

/** What is published at the app's address, held against the key here: `match` · `differs` · `missing` · `private`, with words. */
export async function lookAtKey() {
  const domain = setup.car?.domain;
  const here = publicKey();

  if (!here) throw failure(409, 'key', 'no key here yet');
  if (!domain) throw failure(409, 'domain', 'the key’s address first');
  let said;

  try {
    const response = await fetch(new URL(KEY_PATH, TESLA_KEYS || `https://${domain}`), {
      redirect: 'error', // Tesla follows none either
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) return { is: 'missing', words: `${domain} answers ${response.status} where the key should be` };
    said = (await response.text()).slice(0, 4000);
  } catch (error) {
    return { is: 'missing', words: `${domain} did not answer: ${error.cause?.code || error.message}` };
  }

  if (/PRIVATE KEY/.test(said)) {
    return {
      is: 'private',
      words: `${domain} serves a PRIVATE key, which lets anyone command the car. Take it down, remove that key from the car (Controls › Locks), delete ${PEM_FILE} and make another`,
    };
  }

  try {
    if (!/^\s*-----BEGIN PUBLIC KEY-----[^-]+-----END PUBLIC KEY-----\s*$/.test(said)) throw new Error('not one key');

    if (pointOf(createPublicKey(said)) === here.point) {
      return { is: 'match', words: 'Published, and it is this computer’s' };
    }

    return { is: 'differs', words: `${domain} has another key than this computer’s` };
  } catch {
    return { is: 'missing', words: `${domain} has something there that is no public key` };
  }
}

// ---- tokens -------------------------------------------------------------------------------------------------------------
/** One call to Tesla's token service: a form in, its JSON out, a throw with its own words. */
async function tokenCall(form) {
  let response;

  try {
    response = await fetch(new URL('/oauth2/v3/token', TOKENS), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
      redirect: 'error', // a secret goes to Tesla and nowhere on
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw failure(502, 'network', `Tesla did not answer: ${error.cause?.code || error.message}`);
  }

  const answer = await response.json().catch(() => ({}));

  if (response.ok && typeof answer?.access_token === 'string') return answer;

  const code = reasonOf(answer?.error);

  const words =
    code === 'invalid_client'
      ? 'the client ID or the client secret is not this app’s'
      : `Tesla answered ${response.status}${code ? ` (${code})` : ''}`;

  throw Object.assign(failure(502, 'tesla', words), {
    over: ['login_required', 'invalid_grant'].includes(answer?.error) || (response.status === 401 && !answer?.error),
  });
}

/** What an access token says of itself: its scopes (`scp`), and whose it is (`sub`), as a print of it. It came from Tesla
 *  over TLS; nothing here trusts it for more. */
function claimsOf(access) {
  try {
    const { scp, sub } = JSON.parse(Buffer.from(access.split('.')[1], 'base64url').toString('utf8'));
    const list = Array.isArray(scp) ? scp : String(scp || '').split(/\s+/);

    return {
      scopes: list.filter(scope => /^[a-z_]{1,40}$/.test(scope)).slice(0, 40),
      who: typeof sub === 'string' && sub ? createHash('sha256').update(sub).digest('hex').slice(0, 24) : null,
    };
  } catch {
    return { scopes: [], who: null };
  }
}

const lives = answer => Math.min(Math.max(Number(answer.expires_in) || 0, 60), 86_400) * 1000;

/** The sign-in kept, if it is for the app and the region the setup names now. */
export function signedIn() {
  const { clientId, region } = setup.car || {};
  const kept = clientId && region && readJson(TOKEN_FILE);

  return kept?.refresh && kept.clientId === clientId && kept.region === region ? kept : null;
}

/** Whether the sign-in kept lets the board do this: `data` · `place` · `cmds` · `charging`. */
export const allowed = what => !!signedIn()?.scopes?.includes(SCOPES[what]);

const keepToken = (kept, answer) => {
  const { scopes, who } = claimsOf(answer.access_token);

  const next = {
    ...kept,
    refresh: answer.refresh_token || kept.refresh,
    scopes: scopes.length ? scopes : kept.scopes,
    who: who || kept.who || null,
  };

  keepPrivate(TOKEN_FILE, JSON.stringify(next)); // before the access token is used: the refresh token before it is spent
  tesla.token = { access: answer.access_token, refresh: next.refresh, expiresAt: Date.now() + lives(answer) };
  return next;
};

/** The sign-in there is now, by when it was made; null without one. */
const loginNow = () => signedIn()?.at ?? null;

/** What that sign-in's refresh token is traded for. Spent as it is sent, so what comes back is written down for the app and
 *  the region it was of, whatever the setup says by now; a sign-in gone or made anew meanwhile has no use for it. A
 *  sign-in Tesla no longer takes (three months unused, the account's password changed, the app's access taken back) is
 *  forgotten. */
async function renew(kept) {
  const still = () => readJson(TOKEN_FILE)?.refresh === kept.refresh;
  let answer;

  try {
    answer = await tokenCall({
      grant_type: 'refresh_token',
      client_id: kept.clientId,
      refresh_token: kept.refresh,
    });
  } catch (error) {
    if (!error.over) throw error;

    if (still()) {
      rmSync(TOKEN_FILE, { force: true });
      tesla.token = null;
      tesla.onChange('over');
    }

    throw failure(409, 'signin', 'Tesla let the sign-in go — sign in again');
  }

  if (!still()) throw failure(409, 'signin', 'signed out meanwhile');
  const next = keepToken(kept, answer);

  tesla.onChange('who', next.who);
  if (signedIn()?.refresh !== next.refresh) throw failure(409, 'signin', 'another app or region meanwhile');
  if (String(next.scopes) !== String(kept.scopes)) tesla.onChange('scopes');
  return answer.access_token;
}

/** An access token, refreshed within five minutes of its end — one refresh at a time of a sign-in, whoever asks. */
async function accessToken() {
  const kept = signedIn();

  if (!kept) throw failure(409, 'signin', 'not signed in to Tesla');

  if (tesla.token?.refresh === kept.refresh && Date.now() < tesla.token.expiresAt - 5 * 60_000) {
    return tesla.token.access;
  }

  if (tesla.refreshing?.refresh !== kept.refresh) {
    const mine = { refresh: kept.refresh, done: null };

    mine.done = renew(kept).finally(() => {
      if (tesla.refreshing === mine) tesla.refreshing = null;
    });

    tesla.refreshing = mine;
  }

  return tesla.refreshing.done;
}

// ---- a call -------------------------------------------------------------------------------------------------------------
const SAID = {
  401: ['signin', 'Tesla no longer takes the sign-in'],
  402: ['billing', 'Tesla wants a payment method on the app: developer.tesla.com › your app › Billing'],
  405: ['tesla', 'Tesla does not take that for this car'],
};

/** Why a call came to nothing, as the page can say it. `maybe`: something between gave up, and the car may have done it
 *  (Tesla's own client reads an answer so: pkg/connector/inet/inet.go). */
function refused(status, answer, headers) {
  const raw = carText(answer?.error_description, 500) || carText(answer?.error, 500);
  const code = reasonOf(raw);
  const said = code ? `Tesla says no: ${code}` : '';

  if (status === 408 || (status === 503 && /offline|asleep/i.test(raw))) {
    return failure(409, 'asleep', 'the car is asleep or out of reach');
  }

  if (status === 429) {
    const wait = Math.min(
      Math.max(Number(headers.get('retry-after') || headers.get('ratelimit-reset')) || 60, 5),
      86_400,
    );

    return Object.assign(failure(503, 'rate', `Tesla asks the board to wait ${wait} s`), { wait });
  }

  if (status === 412 && /regist/i.test(raw)) {
    return failure(409, 'register', 'the app is not registered in this region yet — Settings › Tesla');
  }

  if (status === 412 || status === 404) return failure(404, 'none', said || 'Tesla has nothing of that for this car');

  if (status === 421) {
    return failure(409, 'region', 'your Tesla account is in the other region — Settings › Tesla');
  }

  if (status === 403 && /scope/i.test(raw)) {
    return failure(409, 'scope', 'your sign-in does not let the board do that — sign in again, with it ticked');
  }

  if (status === 403 && /billing|payment|suspend|disabled/i.test(raw)) return failure(409, ...SAID[402]);
  const [why, words] = SAID[status] || ['tesla', said || `Tesla answered ${status}`];

  return Object.assign(failure(502, why, words), {
    answered: status,
    maybe: status >= 500 && status !== 503,
    wantsSigned: /protocol required/i.test(raw), // a car that takes plain commands no more
  });
}

// what never reached Tesla: no name, no way there, nobody at home, or somebody else
const NEVER_LEFT =
  /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EADDRNOTAVAIL|UND_ERR_CONNECT_TIMEOUT|CERT_.*|ERR_TLS_.*|.*SELF_SIGNED.*|UNABLE_TO_.*)$/;

/** One call, its answer read. `kind` is what Tesla bills it as, counted before it goes: one whose answer is lost may be on
 *  the bill all the same. `goes` is asked last of all, and throws for one that is not to go any more. */
async function apiCall(base, method, path, access, { body = null, kind = null, auto = false, goes = () => {} } = {}) {
  let response;

  goes();
  const uncount = kind ? tesla.onSpend(kind, auto) : () => {};

  try {
    response = await fetch(new URL(path, base), {
      method,
      headers: { authorization: `Bearer ${access}`, ...(body && { 'content-type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const never = NEVER_LEFT.test(error.cause?.code || '');

    if (never) uncount();

    // gone out and not come back: a command may have been done all the same
    throw Object.assign(failure(502, 'network', `Tesla did not answer: ${error.cause?.code || error.name}`), {
      maybe: !never,
    });
  }

  if (response.status >= 500) uncount();
  const answer = await response.json().catch(() => null);

  return { response, answer };
}

/** One call to the Fleet API as you: its `response` out, a throw that says why — `maybe` where it may have been done. `kind`
 *  is what Tesla bills it as; `auto` one the board makes by itself, for which the month has to have the money; `check`
 *  throws when what it is for is over, and is asked again right before anything goes. */
export async function teslaAsk(method, path, { body = null, kind = 'read', auto = false, check = () => {} } = {}) {
  const login = loginNow();

  const goes = () => {
    if (isOff()) throw offNow();
    if (login !== loginNow()) throw failure(409, 'signin', 'signed out of Tesla meanwhile');
    if (auto && !tesla.mayRead()) throw failure(409, 'held', 'the month’s money is spent');
    check();
  };

  for (let again = true; ; again = false) {
    const region = regionOf();

    if (isOff()) throw offNow();
    if (!region) throw failure(409, 'region', 'no region yet — Settings › Tesla');
    const access = await accessToken();
    const { response, answer } = await apiCall(apiBase(region), method, path, access, { body, kind, auto, goes });

    if (response.ok) {
      if (answer && typeof answer === 'object' && 'response' in answer) return answer.response;
      throw Object.assign(failure(502, 'tesla', 'Tesla’s answer does not read'), { maybe: true });
    }

    if (response.status !== 401 || !again) throw refused(response.status, answer, response.headers);
    // one no longer taken before its time, or with the scopes of before: a fresh one, once
    if (tesla.token?.access === access) tesla.token = null;
  }
}

// ---- registering the app --------------------------------------------------------------------------------------------------
/** The app's address told to Tesla, once a region, and read back: the key Tesla took is this computer's. As often as you
 *  like. */
export async function register() {
  const region = regionOf();
  const app = appKept();
  const domain = setup.car?.domain;

  if (isOff()) throw offNow();
  if (!region || !app) throw failure(409, 'secret', 'the region, the client ID and the secret first');

  const goes = () => {
    const now = setup.car || {};

    if (isOff() || now.region !== region || now.domain !== domain || now.clientId !== app.clientId) {
      throw failure(409, 'late', 'the app, its region or its address changed meanwhile: register again');
    }
  };

  const look = await lookAtKey();

  if (look.is !== 'match') throw failure(409, 'key', look.words);
  goes();

  const { access_token: access } = await tokenCall({
    grant_type: 'client_credentials',
    client_id: app.clientId,
    client_secret: app.secret,
    scope: 'openid vehicle_device_data', // openid registers; reading the key back wants more
    audience: audience(region),
  });

  const told = await apiCall(apiBase(region), 'POST', '/api/1/partner_accounts', access, {
    body: { domain },
    goes,
  });

  if (!told.response.ok) throw refused(told.response.status, told.answer, told.response.headers);

  const back = await apiCall(
    apiBase(region),
    'GET',
    `/api/1/partner_accounts/public_key?domain=${encodeURIComponent(domain)}`,
    access,
    { goes },
  );

  goes();

  // registered, and not read back: Tesla may keep that from an app; the registration stands
  const point = carText(back.answer?.response?.public_key, 200).toLowerCase();

  if (back.response.ok && point && point !== publicKey().point) {
    throw failure(409, 'key', 'Tesla has another key for this address');
  }

  return { region, domain, print: publicKey().print };
}

// ---- signing in ---------------------------------------------------------------------------------------------------------
function endLogin() {
  const { login } = tesla;

  if (!login) return;
  tesla.login = null;
  clearTimeout(login.timer);
  login.server.close();
  setTimeout(() => login.server.closeAllConnections(), 2000).unref(); // the tab's own answer first
}

/** No sign-in under way is wanted any more: one whose code is being traded comes to nothing. */
export function teslaStop() {
  endLogin();
  tesla.turn++;
}

/** The page the browser lands on after Tesla's: plain words, nothing of the request's said back. */
function landing(res, code, words) {
  res.writeHead(code, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    'referrer-policy': 'no-referrer',
    connection: 'close',
  });

  res.end(
    `<!doctype html><meta charset="utf-8"><title>peixAIrada</title><body style="font:15px/1.5 -apple-system,system-ui,sans-serif;padding:48px;color:#21211e;background:#f1f0ec">${words}</body>`,
  );
}

async function callback(req, res) {
  const { login } = tesla;
  const url = new URL(req.url, 'http://localhost');

  if (
    !login ||
    req.method !== 'GET' ||
    url.pathname !== '/callback' ||
    !same(url.searchParams.get('state'), login.state)
  ) {
    return landing(res, 400, 'This is no sign-in the board is waiting for.');
  }

  endLogin(); // once: a second landing with the same state is no sign-in either
  const gone = () => login.turn !== tesla.turn;
  const code = url.searchParams.get('code');

  if (!code) {
    const no = url.searchParams.get('error') === 'access_denied';

    tesla.loginError = no ? 'you said no on Tesla’s page' : 'Tesla did not sign you in';
    tesla.onChange('refused');
    return landing(res, 200, 'Not signed in. You can close this tab.');
  }

  try {
    const { app, region, redirect } = login;

    const answer = await tokenCall({
      grant_type: 'authorization_code',
      client_id: app.clientId,
      client_secret: app.secret,
      code,
      audience: audience(region),
      redirect_uri: redirect,
    });

    if (gone()) return landing(res, 409, 'The board let go of this sign-in meanwhile. You can close this tab.');
    if (typeof answer.refresh_token !== 'string') throw new Error('it gave nothing to stay signed in with');
    const now = keepToken({ clientId: app.clientId, region, scopes: [], at: Date.now() }, answer);

    tesla.loginError = null;
    landing(res, 200, 'Signed in to Tesla. You can close this tab and go back to the board.');
    tesla.onChange('in', now.who);
  } catch (error) {
    if (gone()) return landing(res, 409, 'The board let go of this sign-in meanwhile. You can close this tab.');
    tesla.loginError = `Tesla refused the sign-in: ${error.message}`;
    landing(res, 502, 'Tesla refused the sign-in — the board says why.');
    tesla.onChange('refused');
  }
}

/** A sign-in begun: the listener its redirect lands on, and the address of Tesla's page for the browser. A second begun
 *  lets the first go. */
export async function teslaLogin() {
  const region = regionOf();
  const app = appKept();

  if (isOff()) throw offNow();
  if (!region || !app) throw failure(409, 'secret', 'the region, the client ID and the secret first');
  teslaStop();
  const { turn } = tesla;
  const state = randomBytes(24).toString('base64url');

  const server = createServer((req, res) =>
    callback(req, res).catch(() => res.headersSent || landing(res, 500, 'The board failed here.')),
  );

  server.on('clientError', (error, socket) => socket.destroy());

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(REDIRECT_PORT, '127.0.0.1', () => resolve(undefined));
  }).catch(error => {
    if (error.code !== 'EADDRINUSE') throw error;
    tesla.portTaken = true;
    tesla.onChange('port');

    throw failure(
      409,
      'port',
      `port ${REDIRECT_PORT} is taken on this computer, and Tesla sends you back there: free it, or set TESLA_REDIRECT_PORT to another and register that one`,
    );
  });

  server.on('error', error => console.error('[peixairada] the Tesla sign-in listener:', error.message));

  if (turn !== tesla.turn) {
    server.close();
    throw failure(409, 'late', 'another sign-in began meanwhile, or the car was switched off');
  }

  const redirect = `http://localhost:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/callback`;

  tesla.portTaken = false;
  tesla.loginError = null;

  tesla.login = {
    state,
    redirect,
    app,
    region,
    server,
    turn,
    timer: setTimeout(() => {
      endLogin();
      tesla.onChange('late');
    }, LOGIN_MS).unref(),
  };

  tesla.onChange('waiting');
  const url = new URL('/oauth2/v3/authorize', ACCOUNTS);

  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: app.clientId,
    redirect_uri: redirect,
    scope: [...SIGN_IN, ...Object.values(SCOPES)].join(' '),
    state,
    prompt_missing_scopes: 'true', // one left out the last time is asked for again
  }).toString();

  return { url: url.href };
}

/** Signed out here: the token goes. The app's own access to your account is Tesla's to end (`consentUrl`). */
export function teslaLogout() {
  teslaStop();
  rmSync(TOKEN_FILE, { force: true });
  tesla.token = null;
  tesla.loginError = null;
}

/** The app or the region is another: what was under way was the old one's. */
export function teslaReset() {
  teslaStop();
  tesla.token = null;
  tesla.loginError = null;
}

export const consentUrl = () =>
  `${ACCOUNTS}/user/revoke/consent?revoke_client_id=${encodeURIComponent(setup.car?.clientId || '')}`;

/** For Settings › Tesla: the sign-in's listener, and what the last one came to. */
export const loginState = () => ({
  waiting: !!tesla.login,
  taken: tesla.portTaken,
  error: tesla.loginError,
  redirect: tesla.login?.redirect || REDIRECT,
});
