// Your Tesla on the board (2026-12-07), against a fake one (scripts/fakes/faketesla.mjs). What this checks: with no car
// set up, nothing on the bar, and ⌥⌘H is Settings › Car on the first step; the steps gone through as a person would — the
// region, the ID, the secret (never read back), the key made and published, the app registered, the account signed in (the
// browser's hop done by hand) —, each marked as it is done; the segment in its three looks, and what it says of a car
// parked, charging, driving, asleep, low and left open; its card from a click, put away by a click elsewhere and by esc;
// the controls as Settings lets them, the trunk and a sleeping car wanting a second press; ⌥⌘H's dialog with the battery's
// day and its charges, again closing it; the alerts' boxes and the month; a lapsed sign-in said on the bar; the switch off
// taking all of it away. Nothing of where the car is, nor its VIN, reaches the page.
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { waitFor } from '../../lib/testserver.mjs';
import { DOMAIN } from '../../lib/testcar.mjs';
import { startFakeTesla, VIN } from '../fakes/faketesla.mjs';

const tesla = await startFakeTesla();

export const meta = { server: true, fixture: 'auto', env: tesla.env };

const HOUR = 3600_000;

/** A day as a car has one: a night at the plug, a drive in, parked, a drive back — into the database, as read. */
function aDay(file, end) {
  const db = new DatabaseSync(file);
  const add = db.prepare('INSERT INTO car_reads (at, pct, doing, added, odo) VALUES (?, ?, ?, ?, ?)');

  // from and to: hours of the day that ends now
  const span = (from, to, every, pcts, doing, odos, kwh = 0) => {
    for (let hour = from; hour <= to; hour += every) {
      const part = (hour - from) / (to - from);
      const between = ([first, last]) => first + (last - first) * part;

      add.run(
        Math.round(end - (24 - hour) * HOUR),
        Math.round(between(pcts)),
        doing,
        doing === 'charge' ? kwh * part : null,
        between(odos),
      );
    }
  };

  db.exec('DELETE FROM car_reads');
  span(0.2, 6, 0.5, [46, 45], '', [41168, 41168]);
  span(6.1, 9.6, 0.1, [45, 80], 'charge', [41168, 41168], 26.2);
  span(9.7, 12, 0.5, [80, 80], '', [41168, 41168]);
  span(15.5, 16.2, 0.05, [79, 75], 'drive', [41168, 41199]);
  span(16.3, 22, 0.5, [75, 74], '', [41199, 41199]);
  span(22.1, 22.8, 0.05, [74, 71], 'drive', [41199, 41230]);
  span(22.9, 23.9, 0.5, [71, 71], '', [41230, 41230]);
  db.close();
}

export default async function (ctx) {
  const out = {};
  const { assert } = ctx;
  const find = css => `document.querySelector(${JSON.stringify(css)})`;
  const click = sel => ctx.evaluate(`${find(sel)}.click()`);
  const text = sel => ctx.evaluate(`${find(sel)}?.innerText.replace(/\\s+/g, ' ').trim() ?? null`);

  const fill = (sel, value) =>
    ctx.evaluate(
      `(() => { const el = ${find(sel)}; el.focus(); el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event('change', { bubbles: true })); el.blur(); })()`,
    );

  const rect = sel =>
    ctx.evaluate(
      `(r => ({ x: r.left, y: r.top, width: r.width, height: r.height }))(${find(sel)}.getBoundingClientRect())`,
    );

  const config = async () => (await ctx.server.api('/api/config')).body.car;

  const marks = () =>
    ctx.evaluate(`[...document.querySelectorAll('#spCar .cmark')].map(el => el.textContent).join('')`);

  /** The car said something else, and the board asked it. */
  const now = async (change, knobs = {}) => {
    if (change) tesla.set(change);
    Object.assign(tesla, knobs);
    await ctx.server.post('/api/car/read');
    await ctx.settle();
  };

  // ---- nothing set up
  assert.equal(await ctx.evaluate(`!!${find('#sbCar')}`), false, 'no car, nothing on the bar');
  await ctx.key('KeyH');
  await ctx.waitFor(`${find('#settings')}.open && !${find('#spCar')}.hidden`, { what: 'Settings › Car' });
  assert.ok(await ctx.evaluate(`${find('#carGrantRow')}.classList.contains('sflash')`), 'on what Tesla’s form wants');
  assert.equal(await text('#carOrigin'), 'A site of yours');
  assert.equal(await ctx.evaluate(`${find('#carOriginCopy')}.hidden`), true, 'none to copy yet');
  await ctx.settle();
  assert.equal(await marks(), '1234567');
  await ctx.shot('01-unset', await rect('#settings'));

  // ---- the steps, as a person goes through them
  await fill('#carRegion', 'eu');
  await waitFor(async () => (await marks())[0] === '✓', { what: 'the region' });
  await fill('#carId', tesla.clientId);
  await waitFor(async () => (await marks())[1] === '✓', { what: 'the ID' });
  await fill('#carSecret', tesla.secret);
  await waitFor(async () => (await marks())[2] === '✓', { what: 'the secret' });
  // emptied by its own answer, which the stream's word can be ahead of
  await ctx.waitFor(`${find('#carSecret')}.value === ''`, { what: 'the secret not kept in its box' });
  await click('#carKeyMake');
  await waitFor(async () => (await marks())[3] === '✓', { what: 'the key' });
  await fill('#carDomain', `https://${DOMAIN}/`);

  await waitFor(() => ctx.evaluate(`${find('#carDomainRow small')}.classList.contains('serr')`), {
    what: 'no key there',
  });

  out.missing = await text('#carDomainRow small');
  tesla.published = (await ctx.server.api('/api/car')).body.app.key.pem;
  await click('#carKeyLook');
  await waitFor(async () => (await marks())[4] === '✓', { what: 'the key found at its address' });
  await click('#carReg');
  await waitFor(async () => (await marks())[5] === '✓', { what: 'registered' });
  assert.equal(await text('#carOrigin'), `https://${DOMAIN}`, 'the form’s origin is the key’s address');
  assert.match(await text('#carKeyRow small'), /^On this computer, fingerprint [0-9a-f]{12}\. /);
  await ctx.settle();
  await ctx.shot('02-registered', await rect('#settings'));
  await ctx.evaluate(`window.open = url => { window.wentTo = url; }`);
  await click('#carSign');
  const url = await waitFor(() => ctx.evaluate(`window.wentTo || ''`), { what: 'Tesla’s page' });

  await waitFor(async () => /Waiting/.test(await text('#carSignWord')), { what: 'the wait said' });
  out.landed = (await (await fetch(url)).text()).match(/<h1>([^<]*)/)?.[1];
  await waitFor(async () => (await marks()) === '✓✓✓✓✓✓✓', { what: 'signed in' });
  await ctx.waitFor(`${find('#sbCar b')}`, { what: 'the car on the bar' });
  // what Tesla's form wants is out of the way once signed in, and a press away
  assert.equal(await ctx.evaluate(`${find('#carForm')}.hidden`), true, 'the form is done with');
  await click('#carFormBtn');
  assert.equal(await ctx.evaluate(`${find('#carForm')}.hidden`), false, 'and here again');
  await click('#carFormBtn');
  assert.equal(await ctx.evaluate(`${find('#carForm')}.hidden`), true);
  assert.deepEqual(await config(), { region: 'eu', clientId: tesla.clientId, domain: DOMAIN });

  // the car: the only one is the one; home from where it stands
  await ctx.waitFor(`${find('#carPick')}.options[0]?.text.includes('Sardinha')`, { what: 'the car’s name' });
  await ctx.waitFor(`!${find('#carHome')}.disabled`, { what: 'where it is' });
  await click('#carHome');
  await ctx.waitFor(`!${find('#carHomeGone')}.hidden`, { what: 'home set' });

  for (const [index, sel] of ['#carOnRow', '#carPickRow', '#carBudgetRow', '#carLeftRow', '#carPairRow'].entries()) {
    await ctx.evaluate(`${find(sel)}.scrollIntoView({ block: 'center' })`);
    await ctx.settle();
    await ctx.shot(`03-settings-${index}`, await rect('#settings'));
  }

  // the numbers: yours, held to what the server takes, a default not written
  await fill('#carOpenMin', 7);
  await waitFor(async () => (await config()).poll?.open === 7, { what: 'the interval' });
  await fill('#carOpenMin', 10);
  await waitFor(async () => !(await config()).poll, { what: 'the default again' });
  await fill('#carLowAt', 2);
  await waitFor(async () => (await config()).alerts?.lowAt === 5, { what: 'held to the least' });
  await fill('#carLowAt', '');
  assert.equal(await ctx.evaluate(`${find('#carLowAt')}.value`), '5', 'emptied, what it was');
  await fill('#carLowAt', 20);
  await click('#carLow');
  await waitFor(async () => (await config()).alerts?.low === true, { what: 'the alert on' });
  await click('#carLow');
  await waitFor(async () => !(await config()).alerts, { what: 'off again' });
  await click('#carLeftOpen');
  await ctx.waitFor(`${find('#carOpenFor')}.disabled`, { what: 'its minutes off with it' });
  await click('#carLeftOpen');
  await waitFor(async () => !(await config()).alerts, { what: 'both as they came' });

  // ---- the bar, in its three looks
  await click('#settingsClose');
  const looks = {};

  for (const look of ['battery', 'range', 'cabin']) {
    await fill('#carLook', look);

    looks[look] = await ctx.evaluate(
      `[...document.querySelectorAll('#sbCar > :not(.cmore, .vh)')].map(el => el.textContent).join(' ').trim()`,
    );
  }

  out.looks = looks;
  assert.deepEqual(looks, { battery: '71%', range: '71% · 381 km', cabin: '71% · 14°' });
  await fill('#carLook', 'battery');

  const states = {};

  const state = async (name, change, knobs) => {
    await now(change, knobs);

    const shown = `[...document.querySelectorAll('#sbCar > :not(.cmore, .vh)')].map(el => el.textContent).join(' ').trim()`;

    const open = await ctx.evaluate(`!${find('#carp')}.hidden`);

    if (!open) await click('#sbCar');
    await ctx.settle();

    states[name] = {
      bar: await ctx.evaluate(shown),
      head: await text('#carp .chead'),
      lines: await text('#carp .clines'),
      tiles: await ctx.evaluate(
        `[...document.querySelectorAll('#carp .ctile')].map(el => el.innerText.replace(/\\s+/g, ' ').trim())`,
      ),
      buttons: await ctx.evaluate(`[...document.querySelectorAll('#carp .cctl')].map(el => el.innerText)`),
    };

    await ctx.shot(`05-${name}`, await cardBox());
    return states[name];
  };

  const cardBox = () =>
    ctx.evaluate(
      `((card, bar) => ({ x: card.left - 60, y: card.top - 12, width: card.width + 180, height: bar.bottom - card.top + 12 }))(${find('#carp')}.getBoundingClientRect(), ${find('#sbar')}.getBoundingClientRect())`,
    );

  const unplugged = { charge_state: { charging_state: 'Disconnected', charger_power: 0, minutes_to_full_charge: 0 } };

  await state('parked');

  await state('charging', {
    charge_state: {
      battery_level: 64,
      charging_state: 'Charging',
      charger_power: 11,
      minutes_to_full_charge: 38,
      charge_energy_added: 12.4,
    },
  });

  await state('driving', {
    ...unplugged,
    drive_state: {
      shift_state: 'D',
      speed: 54,
      active_route_destination: 'Work',
      active_route_minutes_to_arrival: 18,
      active_route_energy_at_arrival: 44,
    },
  });

  // asleep: Tesla's copy as it was, nothing measured, nothing woken
  await state('asleep', { ...unplugged, drive_state: { shift_state: null, speed: null } });
  tesla.asleep = true;
  const wakes = tesla.calls['POST wake_up'] || 0;

  await state('asleep');
  assert.equal(tesla.calls['POST wake_up'] || 0, wakes, 'a reading wakes nothing');

  // a control on it: asked twice, as it costs a wake
  const buttons = () => ctx.evaluate(`[...document.querySelectorAll('#carp .cctl')].map(el => el.innerText)`);

  await click('#carp [data-do="climateOn"]');
  assert.ok((await buttons()).includes('Asleep: wake it? 2¢'), 'the second press asked for');
  await ctx.shot('06-wake', await cardBox());
  assert.equal(tesla.did.length, 0, 'nothing done yet');
  await click('#carp [data-do="climateOn"]');
  await waitFor(() => tesla.did.length === 1, { what: 'the climate on' });
  await ctx.waitFor(`${find('#carp [data-do="climateOff"]')}`, { what: 'Climate off in its place' });
  await state('climate', { climate_state: { is_climate_on: true, inside_temp: 16 } });

  // its temperature: shown as it is stepped, sent once
  await click('#carp [data-step="0.5"]');
  await click('#carp [data-step="0.5"]');
  assert.equal(await text('#carp .ctemp b'), '22°');
  await waitFor(() => tesla.did.length === 2, { what: 'the temperature sent' });
  assert.equal(tesla.did.length, 2, 'two steps, one command');
  await now({ climate_state: { is_climate_on: false } });

  // the trunk: a second press, and let go of by itself or with the card
  await click('#carp [data-do="trunk"]');
  assert.ok((await buttons()).includes('Open it? Press again'));
  await click('#carp [data-do="trunk"]');
  await waitFor(() => tesla.did.length === 3, { what: 'the trunk' });

  // the limit, from its list
  await ctx.waitFor(`!${find('#carp select')}.disabled`, { what: 'the trunk done' });
  await fill('#carp select', 90);
  await waitFor(() => tesla.did.length === 4, { what: 'the limit' });
  out.did = tesla.did.map(one => one.what ?? one);

  // a word of the car's: no, and why
  tesla.refuse = { flash: 'the lights are off limits' };
  await ctx.waitFor(`!${find('#carp [data-do="flash"]')}.disabled`, { what: 'the limit done' });
  await click('#carp [data-do="flash"]');
  await ctx.waitFor(`${find('#carp .cerr')}`, { what: 'why not' });
  out.refused = await text('#carp .cerr');
  tesla.refuse = {};

  // away, unlocked, a window down, a tyre low, and not much left
  await state('wants', {
    charge_state: { battery_level: 14, battery_range: 46 },
    vehicle_state: { locked: false, fd_window: 2, tpms_pressure_rr: 2.1, tpms_soft_warning_rr: true },
    drive_state: { latitude: 10.1, longitude: 10.05 },
  });

  out.states = states;
  assert.equal(states.parked.bar, '71%');
  assert.equal(states.charging.bar, '64% → 80%');
  assert.equal(states.driving.bar, '64% · D');
  assert.equal(states.driving.head, 'Driving · 87 km/h');
  assert.ok(!states.driving.buttons.includes('Open the trunk'), 'no trunk on the road');
  assert.equal(states.asleep.bar, '64% · asleep');
  assert.equal(states.asleep.tiles[0], 'CLIMATE — not measured asleep');
  assert.equal(states.climate.head, 'Climate on · 21°');
  assert.equal(states.wants.bar, '14% · unlocked !');
  assert.ok(states.wants.buttons.includes('Lock'));

  // ---- the card put away: a click elsewhere, esc, its own segment
  await click('#shead');
  assert.equal(await ctx.evaluate(`${find('#carp')}.hidden`), true, 'a click elsewhere');
  await click('#sbCar');
  assert.equal(await ctx.evaluate(`document.activeElement.id`), 'carp', 'the card has the keys');

  await ctx.evaluate(
    `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`,
  );

  assert.equal(await ctx.evaluate(`${find('#carp')}.hidden`), true, 'esc');
  assert.equal(await ctx.evaluate(`document.activeElement.id`), 'sbCar', 'the keys back to where they were');
  await click('#sbCar');
  await click('#sbCar');
  assert.equal(await ctx.evaluate(`${find('#carp')}.hidden`), true, 'its segment again');

  // ---- ⌥⌘H: the car with its day
  await now({
    charge_state: { battery_level: 71, battery_range: 381 / 1.609344, charge_limit_soc: 80 },
    vehicle_state: { locked: true, fd_window: 0, rt: 0, tpms_pressure_rr: 2.8, tpms_soft_warning_rr: false },
    drive_state: { latitude: 10, longitude: 10 },
  });

  aDay(join(dirname(ctx.server.env.STATE_FILE), 'db', 'board.db'), Date.now());
  await ctx.key('KeyH');
  await ctx.waitFor(`${find('#carDlg')}.open && ${find('#carDays .ccurve')}`, { what: 'the dialog and its curve' });
  await ctx.settle();
  out.day = { stats: await text('#carDays .cstats'), charges: await text('#carDays .cchs tbody') };
  assert.match(out.day.stats, /^2[56]\.\d kWh charged, once 6\d km driven$/);
  await ctx.shot('07-day', await rect('#carDlg'));
  const svg = await rect('#carDays .ccurve');

  await ctx.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: svg.x + svg.width * 0.36,
    y: svg.y + svg.height / 2,
  });

  await ctx.waitFor(`${find('#carDays .krsay')}.textContent.includes('charging')`, { what: 'the reading said' });
  out.said = await text('#carDays .krsay');
  await ctx.shot('08-hover', await rect('#carDlg'));
  await click('#carDays [data-days="7"]');
  await ctx.waitFor(`/week/.test(${find('#carDays .ccurve')}?.getAttribute('aria-label') || '')`, { what: 'the week' });
  await ctx.settle();
  await ctx.shot('09-week', await rect('#carDlg'));
  await click('#carDays [data-days="1"]');
  await ctx.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await ctx.waitFor(`document.documentElement.dataset.theme === 'dark'`, { what: 'the dark theme' });
  await ctx.settle();
  await ctx.shot('09-dark', await rect('#carDlg'));
  await ctx.key('KeyH');
  assert.equal(await ctx.evaluate(`${find('#carDlg')}.open`), false, 'again closes it');
  await click('#sbCar');
  await ctx.settle();
  await ctx.shot('09-dark-card', await cardBox());
  await click('#sbCar');
  await ctx.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

  // ---- charged: a notification, and a click on it the card
  await ctx.evaluate(
    `(() => { window.rang = []; window.Notification = class { static permission = 'granted'; constructor(title, { body }) { window.rang.push([title, body]); window.rung = this; } close() {} }; })()`,
  );

  await now({ charge_state: { battery_level: 79, charging_state: 'Charging', charger_power: 11 } });
  await now({ charge_state: { battery_level: 80, charging_state: 'Complete', charger_power: 0 } });
  await ctx.waitFor(`window.rang.length`, { what: 'the alert' });
  out.alert = await ctx.evaluate(`window.rang`);
  assert.equal(out.alert.length, 1, 'once');
  await ctx.evaluate(`window.rung.onclick()`);
  await ctx.waitFor(`!${find('#carp')}.hidden`, { what: 'the card, from the notification' });
  await ctx.settle();
  await ctx.shot('09-charged', await cardBox());

  // ---- the launcher: the car by its name, and what it can be told
  await click('#shead');
  await ctx.key('KeyL');
  await ctx.waitFor(`${find('#pick')}.open`, { what: 'the launcher' });

  await ctx.evaluate(
    `(el => { el.value = '>sardinha'; el.dispatchEvent(new Event('input', { bubbles: true })); })(${find('#pickq')})`,
  );

  out.launcher = await ctx.evaluate(
    `[...document.querySelectorAll('#picklist .pkrow')].map(el => el.innerText.replace(/\\s+/g, ' ').trim())`,
  );

  assert.ok(out.launcher.length >= 2 && out.launcher.every(row => /Sardinha/.test(row)), JSON.stringify(out.launcher));
  await ctx.evaluate(`${find('#pick')}.close()`);

  // ---- nothing of where it is, nor its VIN, nor what is secret, in all the stream and the routes say
  const told = await ctx.evaluate(
    `Promise.all([
      ...['car', 'car/history?days=7', 'config'].map(path => fetch('/api/' + path, { headers: { 'x-peix-key': window.PEIX_KEY } }).then(answer => answer.text())),
      new Promise(done => { const es = new EventSource('/events?key=' + window.PEIX_KEY); es.addEventListener('snapshot', event => { es.close(); done(event.data); }); }),
    ]).then(all => all.join(''))`,
  );

  assert.ok(told.includes('Sardinha'), 'the car is in it');

  for (const [what, words] of [
    ['its VIN', VIN],
    ['where it is', 'latitude'],
    ['the client secret', tesla.secret],
    ['the private key', 'PRIVATE KEY'],
  ]) {
    assert.ok(!told.includes(words), `${what} stays on the server`);
  }

  // ---- the sign-in let go by Tesla: said on the bar, a click goes to it
  tesla.revoke();
  await ctx.server.post('/api/car/read').catch(() => {});
  await ctx.waitFor(`/sign in/.test(${find('#sbCar')}?.textContent || '')`, { what: 'the sign-in said on the bar' });
  await ctx.settle();
  const bar = await rect('#sbar');

  await ctx.shot('10-signin', { ...bar, x: bar.width - 520, width: 520 });
  await click('#sbCar');

  await ctx.waitFor(`${find('#settings')}.open && ${find('#carSignRow')}.classList.contains('sflash')`, {
    what: 'its row',
  });

  // ---- off: all of it away, what is set up kept
  await click('#carOn');
  await waitFor(async () => (await config()).off === true, { what: 'the switch off' });
  await ctx.waitFor(`!${find('#sbCar')}`, { what: 'the bar without it' });
  assert.equal(await ctx.evaluate(`${find('#carId')}.disabled`), true);
  await click('#carOn');
  await waitFor(async () => !(await config()).off, { what: 'on again' });

  return out;
}
