// A board with a car (2026-12-07), for the tests and the scenarios: the setup of Settings › Tesla gone through against a
// fake Tesla — the app, its secret, its key made and published, registered, signed in.
import { waitFor } from './testserver.mjs';

export const DOMAIN = 'car.example.dev';

/** Settings › Tesla up to the sign-in; `setup` goes into the config's `car`. */
export async function setUpApp(srv, tesla, setup = {}) {
  const put = await srv.api('/api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ car: { region: 'eu', clientId: tesla.clientId, domain: DOMAIN, ...setup } }),
  });

  if (!put.ok) throw new Error(`the setup: ${JSON.stringify(put.body)}`);
  await srv.post('/api/car/secret', { secret: tesla.secret });
  const { app } = (await srv.post('/api/car/key')).body;

  tesla.published = app.key.pem;
  const registered = await srv.post('/api/car/register');

  if (!registered.ok) throw new Error(`registering: ${JSON.stringify(registered.body)}`);
}

/** Through Tesla's page as a browser goes; the page it lands on. */
export async function signIn(srv) {
  const { url } = (await srv.post('/api/car/login')).body;

  return (await fetch(url)).text();
}

export const carNow = async srv => (await srv.api('/api/car')).body;

/** A control pressed, on the car the board has now, as the page presses it; `what` null for a wake alone. */
export async function press(srv, what, more = {}) {
  const { pick } = await carNow(srv);

  return srv.post(what === null ? '/api/car/wake' : '/api/car/act', {
    ...(what !== null && { do: what }),
    car: pick,
    at: Date.now(),
    ...more,
  });
}

/** All of it, and the first reading in. */
export async function withCar(srv, tesla, setup = {}) {
  await setUpApp(srv, tesla, setup);
  await signIn(srv);

  return waitFor(
    async () => {
      const car = await carNow(srv);

      return car.state === 'ok' && !car.reading && car.app.fleet ? car : null;
    },
    { what: 'the car read' },
  );
}
