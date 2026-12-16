// Routes: the car (2026-12-07) — how it is, its controls, its days, and Settings › Tesla's steps: the app's secret and key,
// registering, signing in, which car, home.
import {
  carAsk,
  carLogout,
  carOpened,
  carSummary,
  chooseCar,
  homeGone,
  homeHere,
  keptIsYours,
  loadCars,
  lookAtPublished,
  registerApp,
  sayCar,
} from '../car/car.mjs';
import { carAct, carWake, lookAtPairing } from '../car/control.mjs';
import { carHistory, carLog } from '../car/history.mjs';
import { keepSecret, makeKey, teslaLogin } from '../car/tesla.mjs';
import { json, jsonBody, NEXT } from '../http.mjs';

// each a POST, its answer the car as it stands after (a sign-in's, the address of Tesla's page)
const POSTS = {
  '/api/car/open': () => carOpened(), // the card opened: what is old is asked again
  '/api/car/read': () => carAsk(), // ↻: the car itself, never by waking it
  '/api/car/wake': body => carWake(body), // {car, at}: a sleeping car woken, then read: 2¢ and up to a minute
  '/api/car/act': body => carAct(body), // {car: the `pick` it was pressed on, at: when, do: climateOn | climateOff | temperature {celsius} | chargeStart | chargeStop | chargeLimit {percent} | windowsVent | windowsClose | lock | unlock, wake}
  '/api/car/secret': body => keepSecret(body.secret), // kept in the state folder, never said again
  '/api/car/key': () => makeKey(), // a key pair, once
  '/api/car/key/look': () => lookAtPublished(), // what the key's address serves
  '/api/car/register': () => registerApp(),
  '/api/car/login': () => teslaLogin(), // {url}
  '/api/car/logout': () => carLogout(),
  '/api/car/cars': () => loadCars(),
  '/api/car/pair': () => lookAtPairing(),
  '/api/car/pick': body => chooseCar(String(body.id || '')),
  '/api/car/home': body => (body.gone === true ? homeGone() : homeHere()),
};

export async function carRoutes(req, res, url, path) {
  if (path !== '/api/car' && !path.startsWith('/api/car/')) return NEXT;
  if (req.method === 'GET' && path === '/api/car') return json(res, 200, carSummary());

  if (req.method === 'GET' && path === '/api/car/history') {
    return json(res, 200, carHistory(url.searchParams.get('days'), keptIsYours()));
  }

  if (req.method === 'GET' && path === '/api/car/log') return json(res, 200, carLog(keptIsYours())); // the commands, and what came of each
  if (req.method !== 'POST' || !Object.hasOwn(POSTS, path)) return NEXT;

  try {
    const answer = await POSTS[path](await jsonBody(req));

    sayCar();
    return json(res, 200, answer?.url ? answer : carSummary());
  } catch (error) {
    if (!error.why) throw error;
    return json(res, error.status || 502, { error: error.message, why: error.why });
  }
}
