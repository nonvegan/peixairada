// Your Tesla on the board (2026-12-07), against a fake one (scripts/fakes/faketesla.mjs). What this checks: with no car
// set up, nothing on the bar, and ⌥⌘H is Settings › Tesla on the first step; its four steps gone through as a person would —
// the key made and published, Tesla's form with each field's words, the region, the ID, the secret (never read back), the
// app registered, the account signed in (the browser's hop done by hand) —, each folding as it is done and the next one
// opening; the fifth, the key on the car, skipped — the car only shown, its controls' switches barred — and done after all;
// the steps one row at the end; the segment left of the machine's meters, each of its parts ticked by itself, and what it
// says of a car parked, charging, driving, asleep, low and left open, as wide under the pointer as not; its card from a
// click, put away by a click elsewhere and by esc; *Asleep* pressed, on the card and on the bar, asking and waking it; the
// controls as Settings lets them, the limit dragged on the battery, the windows vented and shut, an unlock and a wake asked first; ⌥⌘H's dialog with the
// log of what was asked, the battery's day and its charges, no control in it, again closing it; the alerts' boxes and the
// month; a lapsed sign-in said on the bar; the switch off taking all of it away. Nothing of where the car is, nor its VIN,
// reaches the page.
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { waitFor } from '../../lib/testserver.mjs';
import { DOMAIN } from '../../lib/testcar.mjs';
import { startFakeTesla, VIN } from '../fakes/faketesla.mjs';

const tesla = await startFakeTesla();

tesla.paired = false; // the board's key is not on the car yet

const windows = is => ({ vehicle_state: { fd_window: is, fp_window: is, rd_window: is, rp_window: is } });

tesla.set(windows(undefined)); // nor has the car said its windows

export const meta = { server: true, fixture: 'auto', env: tesla.env };

const HOUR = 3600_000;

/** Ten days as a car has them — a night at the plug, a drive in, parked, a drive back —, into the database, as read. In the
 *  evening before the last it was somewhere and the board did not see it: Tesla's copy alone, which has no odometer. */
function theDays(file, end) {
  const db = new DatabaseSync(file);

  const add = db.prepare(
    'INSERT INTO car_reads (at, pct, doing, added, odo, range_km, added_km, kw) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );

  // from and to: hours of the day that ends `back` days ago
  const span = (back, from, to, every, pcts, doing, odos, kwh = 0) => {
    for (let hour = from; hour <= to; hour += every) {
      const part = (hour - from) / (to - from);
      const between = ([first, last]) => first + (last - first) * part;

      add.run(
        Math.round(end - (24 - hour + back * 24) * HOUR),
        Math.round(between(pcts)),
        doing,
        doing === 'charge' ? kwh * part : null,
        odos && between(odos),
        between(pcts) * 5.37,
        doing === 'charge' ? (kwh * part) / 0.14 : null,
        doing === 'charge' ? 11 : null,
      );
    }
  };

  db.exec('DELETE FROM car_reads');

  for (let back = 9; back >= 0; back--) {
    const odo = 41186 - back * 44 - (back ? 98 : 0);
    const low = back ? 71 : 46;

    span(back, 0.2, 6, 0.5, [low, low], '', [odo, odo]);
    span(back, 6.1, 6.1 + (80 - low) / 10, 0.1, [low, 80], 'charge', [odo, odo], (80 - low) * 0.75);
    span(back, 9.7, 12, 0.5, [80, 80], '', [odo, odo]);
    span(back, 15.5, 16.2, 0.05, [79.6, 75.2], 'drive', [odo, odo + 22]);
    span(back, 16.3, back === 1 ? 19 : 22, 0.5, [75.2, 75], '', [odo + 22, odo + 22]);

    if (back === 1) {
      span(back, 19.5, 21, 0.5, [74.9, 74.8], '', null);
      span(back, 22.1, 22.8, 0.2, [46.2, 46.1], '', null);
      span(back, 22.9, 23.9, 0.5, [46, 46], '', [odo + 142, odo + 142]);
    } else {
      span(back, 22.1, 22.8, 0.05, [75, 71], 'drive', [odo + 22, odo + 44]);
      span(back, 22.9, 23.9, 0.5, [71, 71], '', [odo + 44, odo + 44]);
    }
  }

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

  /** The steps: each one's mark, and which is open. */
  const steps = () =>
    ctx.evaluate(
      `[...document.querySelectorAll('#carSetup .cph')].map(el => el.querySelector('.cmark').textContent + (el.querySelector('.cphb').offsetHeight ? ' open' : '')).join(', ')`,
    );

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
  await ctx.waitFor(`${find('#settings')}.open && !${find('#spCar')}.hidden`, { what: 'Settings › Tesla' });
  assert.ok(await ctx.evaluate(`${find('#carKeyRow')}.classList.contains('sflash')`), 'on the first thing to do');
  assert.equal(await steps(), '1 open, 2, 3, 4, 5');
  await ctx.settle();
  await ctx.shot('01-unset', await rect('#settings'));

  // ---- the steps, as a person goes through them: a key, and an address for it
  await click('#carKeyMake');
  await ctx.waitFor(`!${find('#carKeyCopy')}.hidden`, { what: 'the key' });
  assert.match(await text('#carKeyRow small'), /^Made, and on this computer\. Its fingerprint is [0-9a-f]{12}$/);

  await ctx.evaluate(
    `Object.defineProperty(navigator, 'clipboard', { value: { writeText: async words => { window.copied = words; } } })`,
  );

  await click('#carWorkerCopy');
  const { pem } = (await ctx.server.api('/api/car')).body.app.key;

  // the code handed over is one that serves the key, at its path alone
  const worker = await waitFor(() => ctx.evaluate(`window.copied || ''`), { what: 'the Worker’s code' });
  const served = (await import(`data:text/javascript,${encodeURIComponent(worker)}`)).default;
  const keyAt = `https://${DOMAIN}/.well-known/appspecific/com.tesla.3p.public-key.pem`;

  assert.equal((await served.fetch(new Request(keyAt)).text()).trim(), pem.trim());
  assert.equal(served.fetch(new Request(`https://${DOMAIN}/`)).status, 404);
  await fill('#carDomain', `https://${DOMAIN}/`);

  await waitFor(() => ctx.evaluate(`${find('#carDomainRow small')}.classList.contains('serr')`), {
    what: 'no key there',
  });

  out.missing = await text('#carDomainRow small');
  assert.equal(await steps(), '1 open, 2, 3, 4, 5', 'not done before it is found');
  tesla.published = pem;
  await ctx.shot('02-key', await rect('#settings'));
  await click('#carKeyLook');
  await waitFor(async () => (await steps()) === '✓, 2 open, 3, 4, 5', { what: 'the key found, its step folded' });

  // the form: each field's words, and what goes in it
  assert.equal(await text('#carOrigin'), `https://${DOMAIN}`, 'the form’s origin is the key’s address');
  assert.ok((await ctx.evaluate(`${find('#carFormDesc')}.textContent.length`)) <= 150, 'Tesla takes 150 letters');
  await click('[data-copy="#carOrigin"]');
  assert.equal(await ctx.evaluate(`window.copied`), `https://${DOMAIN}`);
  await ctx.settle();
  await ctx.shot('02-form', await rect('#settings'));
  await ctx.evaluate(`${find('#carMade')}.scrollIntoView({ block: 'end' })`);
  await ctx.shot('02-form-end', await rect('#settings'));
  await click('#carMade');
  assert.equal(await steps(), '✓, 2, 3 open, 4, 5');
  assert.equal(await ctx.evaluate(`document.activeElement.id`), 'carRegion', 'the keys on its first box');

  // what Tesla gave
  await fill('#carRegion', 'eu');
  await waitFor(async () => (await config())?.region === 'eu', { what: 'the region' });
  await fill('#carId', tesla.clientId);
  await ctx.waitFor(`!${find('#carSecret')}.disabled`, { what: 'the ID' });
  assert.equal(await steps(), '✓, ✓, 3 open, 4, 5');
  await fill('#carSecret', tesla.secret);
  await waitFor(async () => (await steps()) === '✓, ✓, ✓, 4 open, 5', { what: 'the secret' });
  // emptied by its own answer, which the stream's word can be ahead of
  await ctx.waitFor(`${find('#carSecret')}.value === ''`, { what: 'the secret not kept in its box' });

  // registered, signed in
  await click('#carReg');
  await waitFor(async () => /^Done today/.test(await text('#carRegRow small')), { what: 'registered' });
  await ctx.settle();
  await ctx.shot('02-registered', await rect('#settings'));
  await ctx.evaluate(`window.open = url => { window.wentTo = url; }`);
  assert.equal(await text('#carListen'), 'Callback server: off — it opens when you sign in');
  await click('#carSign');
  const url = await waitFor(() => ctx.evaluate(`window.wentTo || ''`), { what: 'Tesla’s page' });

  await waitFor(async () => /Waiting/.test(await text('#carSignWord')), { what: 'the wait said' });
  const { host } = new URL(new URL(url).searchParams.get('redirect_uri'));

  assert.equal(await text('#carListen'), `Callback server: listening on ${host}`);
  await ctx.settle();
  await ctx.shot('02-listening', await rect('#carSignRow'));
  out.landed = (await (await fetch(url)).text()).match(/<body[^>]*>([^<]*)/)?.[1];
  await waitFor(async () => (await steps()) === '✓, ✓, ✓, ✓, 5 open', { what: 'signed in' });
  await ctx.waitFor(`${find('#sbCar b')}`, { what: 'the car on the bar' });
  assert.equal(await ctx.evaluate(`${find('#carListen')}.dataset.state`), 'off', 'the callback server is off again');

  // the key on the car is yours to skip: the car shows all the same, and its controls' switches stay off till it is there
  const controls = () =>
    ctx.evaluate(
      `[...document.querySelectorAll('#spCar .ctri')].map(el => el.querySelector('.ctw').textContent + (el.querySelector('[value="use"]').disabled ? ', no further' : '')).join(' · ') + ' · ' + (el => (el.checked ? 'on' : 'off') + (el.disabled ? ', barred' : ''))(document.querySelector('#carCtlUnlock'))`,
    );

  await ctx.waitFor(`${find('#carKeylessRow')}.hidden === false`, { what: 'the key said to be missing' });

  assert.equal(
    await controls(),
    'Shown, no further · Shown, no further · Shown, no further · Shown, no further · off, barred',
  );

  await ctx.settle();
  await ctx.shot('03-key', await rect('#settings'));
  await click('#carPairSkip');
  await ctx.waitFor(`${find('#carLinkedRow')}.offsetHeight > 0`, { what: 'the steps folded' });
  assert.match(await text('#carLinkedRow small'), /Its controls are off/);
  assert.equal(await text('#carCtlClimateRow small'), 'Once the car has the board’s key');
  await ctx.evaluate(`${find('#carKeylessRow')}.scrollIntoView({ block: 'center' })`);
  await ctx.settle();
  await ctx.shot('03-keyless', await rect('#settings'));
  await ctx.evaluate(`${find('#settings')}.close()`);
  await click('#sbCar');

  // only shown: its buttons say how things stand
  const pressable = () => ctx.evaluate(`[...document.querySelectorAll('#carp .cpress [data-do]')].length`);

  assert.equal(await ctx.evaluate(`!!${find('#carp .utrack')}`), false, 'nothing is missing');
  assert.equal(await ctx.evaluate(`document.querySelectorAll('#carp .cpress > .no').length`), 4);
  assert.equal(await pressable(), 0, 'only shown');
  await ctx.settle();
  await ctx.shot('03-only-shown', await rect('#carp'));
  await click('#carp [data-car="set"]');
  await click('#carKeyless');
  assert.equal(await steps(), '✓, ✓, ✓, ✓, 5 open');
  await click('#carPairLook');
  await ctx.waitFor(`/^Not yet/.test(document.querySelector('.note')?.textContent || '')`, { what: 'not there yet' });
  tesla.paired = true;
  await click('#carPairLook');
  await ctx.waitFor(`${find('#carKeylessRow')}.hidden`, { what: 'the key on the car' });
  assert.equal(await controls(), 'Usable · Usable · Shown · Usable · off');

  // all done: one row, the steps a press away, each a line
  const shown = () =>
    ctx.evaluate(`[...document.querySelectorAll('#carSetup .cph')].filter(el => el.offsetHeight).length`);

  assert.equal(await shown(), 0, 'the setup is out of the way');
  await ctx.settle();
  await ctx.shot('03-linked', await rect('#settings'));
  await click('#carSetupBtn');
  assert.equal(await shown(), 5);
  assert.equal(await steps(), '✓, ✓, ✓, ✓, ✓');
  await click('#carSetup [data-phase="pair"] .cphh button');
  assert.equal(await steps(), '✓, ✓, ✓, ✓, ✓ open');
  assert.equal(await ctx.evaluate(`${find('#carPairSkip')}.offsetHeight`), 0, 'done, there is nothing to skip');

  assert.deepEqual(
    await ctx.evaluate(
      `[...document.querySelectorAll('#spCar [hidden]')].filter(el => el.offsetHeight).map(el => el.id || el.className)`,
    ),
    [],
    'what is hidden is out of sight',
  );

  await ctx.settle();
  await ctx.shot('03-keyed', await rect('#settings'));
  // another pane, or Settings closed: the setup is one row again, by itself
  await click('#settings .stabs [data-tab="usage"]');
  await click('#stCar');
  assert.equal(await shown(), 0, 'the pane left');
  await click('#carLinkedRow .sl');
  assert.equal(await shown(), 5, 'its row opens it as its chevron does');
  await click('#settingsClose');
  await ctx.waitFor(`!${find('#carSetup')}.classList.contains('open')`, { what: 'folded with Settings closed' });
  await click('#sbCar');
  await click('#carp [data-car="set"]');
  await ctx.waitFor(`${find('#settings')}.open && !${find('#spCar')}.hidden`, { what: 'Settings › Tesla again' });

  // signed in again, from its step: the callback server for as long, and the setup folds as it is done
  await click('#carSetupBtn');
  await click('#carSetup [data-phase="link"] .cphh button');
  assert.equal(await steps(), '✓, ✓, ✓, ✓ open, ✓');
  await ctx.settle();
  await ctx.shot('03-again', await rect('#settings'));
  await ctx.evaluate(`window.wentTo = ''`);
  await click('#carSign');
  const again = await waitFor(() => ctx.evaluate(`window.wentTo`), { what: 'Tesla’s page again' });

  await ctx.waitFor(`${find('#carListen')}.dataset.state === 'on'`, { what: 'the callback server on' });
  await (await fetch(again)).text();
  await ctx.waitFor(`!${find('#carSetup')}.classList.contains('open')`, { what: 'the setup folded' });
  assert.equal(await shown(), 0);

  // the search finds what is folded

  await ctx.evaluate(
    `(el => { el.value = 'redirect'; el.dispatchEvent(new Event('input', { bubbles: true })); })(${find('#sq')})`,
  );

  await ctx.waitFor(`${find('#carRedirRow')}.offsetHeight > 0`, { what: 'the callback, found' });
  await ctx.settle();
  await ctx.shot('03-found', await rect('#settings'));

  await ctx.evaluate(
    `(el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); })(${find('#sq')})`,
  );

  await click('#stCar');
  assert.equal(await shown(), 0);
  assert.deepEqual(await config(), { region: 'eu', clientId: tesla.clientId, domain: DOMAIN });

  // the car: the only one is the one; home from where it stands
  await ctx.waitFor(`${find('#carPick')}.options[0]?.text.includes('Sardinha')`, { what: 'the car’s name' });
  assert.equal(await ctx.evaluate(`${find('#carPickRow')}.hidden`), true, 'one car: nothing to pick');
  await ctx.waitFor(`!${find('#carHome')}.disabled`, { what: 'where it is' });
  await click('#carHome');
  await ctx.waitFor(`!${find('#carHomeGone')}.hidden`, { what: 'home set' });

  // the switch for all of it is the pane's first row
  assert.equal(await ctx.evaluate(`document.querySelector('#settings [data-tab="car"].spane .srow').id`), 'carOnRow');

  // how often it is read is behind its row
  assert.equal(await ctx.evaluate(`${find('#carBudgetRow')}.offsetHeight`), 0);
  await ctx.evaluate(`${find('#carReadRow')}.scrollIntoView({ block: 'end' })`);
  await ctx.settle();
  await ctx.shot('03-settings-end', await rect('#settings'));
  await click('#carReadBtn');

  for (const [index, sel] of ['#carOnRow', '#carLeftRow', '#carBudgetRow'].entries()) {
    await ctx.evaluate(`${find(sel)}.scrollIntoView({ block: 'center' })`);
    await ctx.settle();
    await ctx.shot(`03-settings-${index}`, await rect('#settings'));
  }

  // what the intervals come to: 12 h open by 10 min, 10 h shut by 30, 1 h charging by 5, 1 h driving by 2 — as it is typed
  assert.equal(await text('#carEst'), '$8.00');
  assert.match(await text('#carEstRow small'), /^Tesla’s \$10 a month covers it\./);
  const gives = 'Tesla gives your app $10 a month for free; 500 reads are a dollar';

  assert.equal(await ctx.evaluate(`${find('#carBudgetRow small')}.textContent`), gives);

  const typed = async (sel, value) =>
    ctx.evaluate(
      `(() => { const el = ${find(sel)}; el.value = ${value}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );

  await typed('#carOpenMin', 5);
  assert.equal(await text('#carEst'), '$12.40');
  assert.match(await text('#carEstRow small'), /^Past your \$10, so the board would read it less often\./);
  await typed('#carBudget', 20);
  assert.match(await text('#carEstRow small'), /^\$2\.40 of it on your bill\./);
  await typed('#carBudget', 10);
  await typed('#carOpenMin', 10);

  // the numbers: yours, held to what the server takes, a default not written
  await fill('#carOpenMin', 7);
  await waitFor(async () => (await config()).poll?.open === 7, { what: 'the interval' });
  await fill('#carOpenMin', 10);
  await waitFor(async () => !(await config()).poll, { what: 'the default again' });
  await fill('#carLowAt', 2);
  await waitFor(async () => (await config()).alerts?.lowAt === 5, { what: 'held to the least' });
  await ctx.sleep(200); // the server has it a moment before the page is answered
  await fill('#carLowAt', '');
  assert.equal(await ctx.evaluate(`${find('#carLowAt')}.value`), '5', 'emptied, what it was');
  await fill('#carLowAt', 20);
  await click('#carLow');
  await waitFor(async () => (await config()).alerts?.low === false, { what: 'the alert off' });
  await click('#carLow');
  await waitFor(async () => !(await config()).alerts, { what: 'on again' });
  await click('#carLeftOpen');
  await ctx.waitFor(`${find('#carOpenFor')}.disabled`, { what: 'its minutes off with it' });
  await click('#carLeftOpen');
  await waitFor(async () => !(await config()).alerts, { what: 'both as they came' });

  // ---- the bar: each part ticked by itself, in the settings or from a right-click; no wider under the pointer
  await click('#settingsClose');
  await ctx.settle();

  const barSays = () =>
    ctx.evaluate(
      `[...document.querySelectorAll('#sbCar > :not(.vh)')].map(el => el.textContent.trim()).filter(Boolean).join(' ')`,
    );

  const tick = part => click(`#carParts [data-part="${part}"]`);
  const glyphs = () => ctx.evaluate(`[!!${find('#sbCar .cbat')}, !!${find('#sbCar .cglyph')}]`);

  const barBox = async () => ({ ...(await rect('#sbar')), x: 700, width: 900 });

  // all of it to begin with: the logo, its name, then the rest
  assert.equal(await barSays(), 'Sardinha 71% · 381 km · 14° in · 9° out');

  assert.equal(
    await ctx.evaluate(`${find('#sbCar .cglyph')}.nextElementSibling.className`),
    'cnm krt',
    'before its name',
  );

  await ctx.shot('04-bar-all', await barBox());
  await tick('logo');
  await tick('name');
  assert.equal(await barSays(), '71% · 381 km · 14° in · 9° out');
  await tick('outside');
  assert.equal(await barSays(), '71% · 381 km · 14°');
  await tick('battery');
  assert.deepEqual(await glyphs(), [false, false]);
  for (const part of ['pct', 'range', 'cabin', 'doing']) await tick(part);
  assert.equal(await barSays(), '');
  assert.deepEqual(await glyphs(), [false, true], 'nothing ticked: the logo, to be clicked');

  const menuRow = words =>
    ctx.evaluate(
      `(() => { const el = ${find('#sbCar')}; const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.top + 8 })); const rows = [...document.querySelectorAll('#ctxm button')]; rows.find(row => row.textContent.trim().endsWith(${JSON.stringify(words)})).click(); return rows.map(row => row.textContent.trim()); })()`,
    );

  out.menu = await menuRow('Battery');
  await menuRow('Percent');
  await menuRow('What it is doing');
  assert.equal(await barSays(), '71%');
  assert.deepEqual(await ctx.evaluate(`window.peix.prefs().carParts`), ['battery', 'pct', 'doing']);
  const still = await rect('#sbCar');

  await ctx.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: still.x + 10, y: still.y + 10 });
  await ctx.settle();
  assert.equal((await rect('#sbCar')).width, still.width, 'no wider under the pointer');

  // left of the machine's meters
  assert.ok(
    await ctx.evaluate(
      `(() => { document.querySelector('#sbarStats input')?.click(); const car = ${find('#sbCar')}; return !!car && car.nextElementSibling?.matches('.seg:not(.us)') && !!car.nextElementSibling.querySelector('.m'); })()`,
    ),
    'the meters follow it',
  );

  await ctx.evaluate(`document.querySelector('#sbarStats input').click()`);

  const states = {};

  // what is under the rule, locked doors too, which are no button
  const buttons = () =>
    ctx.evaluate(
      `[...document.querySelectorAll('#carp .ugraph button')].map(el => el.innerText.replace(/\\s+/g, ' ').trim())`,
    );

  const state = async (name, change, knobs) => {
    await now(change, knobs);

    const open = await ctx.evaluate(`!${find('#carp')}.hidden`);

    if (!open) await click('#sbCar');
    await ctx.settle();

    states[name] = {
      bar: await barSays(),
      says: await text('#carp .uverd'),
      rows: await ctx.evaluate(
        `[...document.querySelectorAll('#carp .uws .uw')].map(el => el.innerText.replace(/\\s+/g, ' ').trim())`,
      ),
      buttons: await buttons(),
      barred: await ctx.evaluate(
        `[...document.querySelectorAll('#carp .cpress > .no')].map(el => el.querySelector('b').textContent).join(', ')`,
      ),
      credits: await text('#carp .ccred'),
      // the battery's colour: the bar's battery and figure, the card's, and whether the bolt is after the %
      color: await ctx.evaluate(
        `(() => {
          const seg = ${find('#sbCar')}, row = ${find('#carp .cbatt')};
          const names = { idle: 'green', working: 'yellow', 'working-ink': 'yellow', needs: 'red', ink: 'ink' };
          const of = (el, said) => {
            const probe = document.createElement('i');
            el.append(probe);
            const hit = Object.keys(names).find(name => ((probe.style.color = 'var(--' + name + ')'), getComputedStyle(probe).color === said));
            probe.remove();
            return names[hit] || 'grey';
          };
          const fill = document.createElement('i');
          fill.style.color = row.querySelector('.ubar i').style.getPropertyValue('--u');
          row.append(fill);
          const drawn = getComputedStyle(fill).color;
          fill.remove();
          return [of(seg, getComputedStyle(seg.querySelector('.cbat .f')).fill), of(seg, getComputedStyle(seg.querySelector(':scope > b')).color), of(row, getComputedStyle(row.querySelector('.p')).color), of(row, drawn), seg.querySelector(':scope > b + .cbolt') ? 'bolt' : ''].join(' ').trim();
        })()`,
      ),
      temps: await ctx.evaluate(
        `[${find('#carp .cclim .ubar i')}?.style.width, ${find('#carp .cclim .ubar b')}?.style.left]`,
      ),
    };

    await ctx.shot(`05-${name}`, await cardBox());
    return states[name];
  };

  const cardBox = () =>
    ctx.evaluate(
      `((card, bar) => ({ x: card.left - 60, y: card.top - 12, width: card.width + 180, height: bar.bottom - card.top + 12 }))(${find('#carp')}.getBoundingClientRect(), ${find('#sbar')}.getBoundingClientRect())`,
    );

  const unplugged = { charge_state: { charging_state: 'Disconnected', charger_power: 0, minutes_to_full_charge: 0 } };

  await state('unsaid');
  await state('parked', windows(0));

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

  // asleep: Tesla's copy as it was, its last temperatures too, nothing woken
  await state('asleep', { ...unplugged, drive_state: { shift_state: null, speed: null } });
  tesla.asleep = true;
  const wakes = tesla.calls['POST wake_up'] || 0;

  await state('asleep');
  assert.equal(tesla.calls['POST wake_up'] || 0, wakes, 'a reading wakes nothing');
  await menuRow('Cabin temperature');
  assert.equal(await barSays(), '64% · 14° · asleep', 'on the bar too, once ticked');
  await menuRow('Cabin temperature');
  if (await ctx.evaluate(`${find('#carp')}.hidden`)) await click('#sbCar');

  // *Asleep* pressed: asked once, put away by *Not now*, and from the word on the bar too
  assert.equal(await text('#carp .uverd .czz'), 'Asleep', 'the word alone');
  assert.equal(await text('#carp .uverd b'), 'Asleep at home.');
  await click('#carp .uverd [data-car="wake"]');
  assert.equal(await text('#carp .ugraph span'), 'Wake it for fresh numbers? Up to a minute, and 2¢.');
  await ctx.shot('06-wake', await cardBox());
  await click('#carp [data-car="no"]');
  assert.ok((await buttons()).includes('Doors Locked'), 'the buttons back');
  await click('#sbCar');
  assert.equal(await ctx.evaluate(`${find('#carp')}.hidden`), true);

  // the card's own question to the server, answered late: what it says then is older than the car waking
  await ctx.evaluate(`(() => {
    const was = window.fetch;
    window.fetch = async (...args) => {
      const back = await was(...args);
      if (String(args[0]).includes('/api/car/open')) { window.fetch = was; await new Promise(done => setTimeout(done, 700)); window.lateCar = true; }
      return back;
    };
  })()`);

  await click('#sbCar .czz');
  assert.deepEqual(await buttons(), ['Wake it', 'Not now'], 'the bar’s word asks as the card’s');
  tesla.naps = 1000; // it wakes once it was seen waking
  tesla.set({ charge_state: { battery_level: 63 } });
  await click('#carp [data-car="yes"]');
  await ctx.waitFor(`/^Waking it/.test(${find('#carp .ugraph')}?.innerText || '')`, { what: 'it waking' });
  await ctx.waitFor('window.lateCar', { what: 'the late answer' });
  await ctx.sleep(100);
  assert.match(await text('#carp .ugraph'), /^Waking it/, 'an older word is not taken over a newer one');
  await ctx.shot('06-waking', await cardBox());
  Object.assign(tesla, { naps: 1, waking: 1 });

  // up, and what it says now
  await ctx.waitFor(
    `/^Parked/.test(${find('#carp .uverd')}.innerText) && /63%/.test(${find('#carp .cbatt')}.innerText)`,
    { what: 'the car up, and read' },
  );

  assert.equal(tesla.calls['POST wake_up'], wakes + 1);

  // a control on it: asked first, as it costs a wake
  tesla.asleep = true;
  tesla.did = [];
  await now();
  await click('#carp [data-do="climateOn"]');
  assert.equal(await text('#carp .ugraph span'), 'Wake it and turn the climate on? Up to a minute, and 2¢.');
  assert.equal(tesla.did.length, 0, 'nothing done yet');
  await click('#carp [data-car="yes"]');
  await waitFor(() => tesla.did.length === 1, { what: 'the climate on' });

  await ctx.waitFor(`${find('#carp [data-do="climateOff"]')}?.disabled === false`, {
    what: 'Climate off in its place',
  });

  await state('climate', { climate_state: { is_climate_on: true, inside_temp: 16 } });

  // its temperature: shown as it is stepped, sent once
  await click('#carp [data-step="1"]');
  await click('#carp [data-step="1"]');
  assert.equal(await text('#carp .cclim .ugt b'), '22°C');

  await waitFor(() => tesla.did.length === 2, { what: 'the temperature sent' });
  assert.equal(tesla.did.length, 2, 'two steps, one command');
  await now({ climate_state: { is_climate_on: false } });

  // unlocking: off to begin with, when locked is no button; on, asked first
  assert.equal(await ctx.evaluate(`!!${find('#carp [data-do="unlock"]')}`), false);

  assert.equal(
    await ctx.evaluate(`document.querySelectorAll('#carp .cpress > .no:enabled').length`),
    0,
    'off, no press',
  );

  // under the pointer its disc alone is lit
  const fan = await rect('#carp [data-do="climateOn"]');

  await ctx.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fan.x + fan.width - 12, y: fan.y + 12 });
  await ctx.settle();

  assert.deepEqual(
    await ctx.evaluate(
      `(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el.querySelector('i')).backgroundColor !== getComputedStyle(document.querySelector('#carp .cpress .no i')).backgroundColor])(${find('#carp [data-do="climateOn"]')})`,
    ),
    ['rgba(0, 0, 0, 0)', true],
  );

  await ctx.shot('06-hover', await cardBox());
  await click('#carp [data-car="set"]');
  await ctx.waitFor(`${find('#settings')}.open`, { what: 'its settings' });
  await ctx.evaluate(`${find('#carCtlWindowsRow')}.scrollIntoView({ block: 'center' })`);
  await ctx.settle();
  await ctx.shot('06-buttons', await rect('#settings'));

  // a stop is pressed, or the knob for the next one
  const stop = (group, value) => click(`#carCtl${group} [value="${value}"]`);

  const kept = async (what, want) =>
    waitFor(async () => JSON.stringify((await config()).controls || {}) === JSON.stringify(want), { what });

  await stop('Charging', 'hide');
  await stop('Windows', 'show');
  await kept('the charge hidden, the windows as they came: only shown', { charging: 'hide' });
  await stop('Doors', 'show');
  await ctx.waitFor(`${find('#carCtlUnlock')}.disabled`, { what: 'no unlocking of doors only shown' });
  await ctx.settle();
  await ctx.shot('06-stops', await rect('#settings'));
  const knob = await rect('#carCtlDoors .ctr i');

  for (const type of ['mousePressed', 'mouseReleased']) {
    await ctx.send('Input.dispatchMouseEvent', {
      type,
      x: knob.x + knob.width / 2,
      y: knob.y + knob.height / 2,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
    });
  }

  await kept('the knob pressed, the next stop', { charging: 'hide' });
  await ctx.evaluate(`${find('#settings')}.close()`);
  await click('#sbCar');

  await ctx.waitFor(
    `[...document.querySelectorAll('#carp .cpress > .no b')].map(el => el.textContent).join() === 'Windows,Doors'`,
    { what: 'the windows only shown' },
  );

  out.stops = await buttons();
  assert.deepEqual(out.stops, ['Climate Off', 'Windows Closed', 'Doors Locked'], 'the charge off the card');
  assert.equal((await ctx.server.post('/api/car/act', { do: 'chargeStart' })).status, 409, 'nor from anywhere else');
  await ctx.settle();
  await ctx.shot('06-three', await cardBox());
  await stop('Windows', 'use');
  await stop('Charging', 'use');
  await kept('all of them usable', { windows: 'use' });
  await click('#carCtlUnlock');
  await waitFor(async () => (await config()).controls?.unlock === true, { what: 'its switch' });
  if (await ctx.evaluate(`${find('#carp')}.hidden`)) await click('#sbCar'); // a click elsewhere put it away
  await ctx.waitFor(`${find('#carp [data-do="unlock"]')}?.disabled === false`, { what: 'locked, a button' });
  await click('#carp [data-do="unlock"]');
  assert.equal(await text('#carp .ugraph span'), 'Unlock it?');
  assert.equal(await ctx.evaluate(`document.activeElement.dataset.car`), 'yes', 'the keys on the answer');
  await ctx.shot('06-unlock', await cardBox());
  await click('#carp [data-car="yes"]');
  await waitFor(() => tesla.did.length === 3, { what: 'the car unlocked' });

  // the limit, dragged on the battery: said as it goes, sent once it is let go of
  await ctx.waitFor(`${find('#carp .climit')} && !${find('#carp .climit')}.disabled`, { what: 'the unlocking done' });
  await ctx.settle();
  const track = await rect('#carp .ubar');

  const mouse = (type, pct) =>
    ctx.send('Input.dispatchMouseEvent', {
      type,
      x: track.x + (track.width * pct) / 100,
      y: track.y + track.height / 2,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
    });

  await mouse('mousePressed', 80);
  await mouse('mouseMoved', 86);
  await mouse('mouseMoved', 90);
  assert.equal(await text('#carp .clim'), 'limit 90%');
  await ctx.shot('06-limit', await cardBox());
  await now(); // a word of the car's meanwhile is not drawn under the pointer
  assert.equal(await text('#carp .clim'), 'limit 90%');
  assert.equal(tesla.did.length, 3, 'nothing sent while it is held');
  await mouse('mouseReleased', 90);
  assert.equal(await ctx.evaluate(`${find('#carp')}.hidden`), false, 'the card stays');
  await waitFor(() => tesla.did.length === 4, { what: 'the limit' });
  out.did = tesla.did.map(one => one.what ?? one);

  // a word of the car's: no, and why
  tesla.refuse = { climateOn: 'too_cold' };
  await ctx.waitFor(`${find('#carp [data-do="climateOn"]')}?.disabled === false`, { what: 'the limit done' });
  await click('#carp [data-do="climateOn"]');
  await ctx.waitFor(`${find('#carp .uerr')}`, { what: 'why not' });
  out.refused = await text('#carp .uerr');
  tesla.refuse = {};

  // ---- the log: every command this board sent, and what came of one that was not just done
  await click('#carp [data-car="more"]');
  await click('#carDays [data-side="log"]');
  await ctx.waitFor(`${find('#carDlg')}.open && ${find('#carDays .clog')}`, { what: 'the log' });
  await ctx.settle();

  out.log = await ctx.evaluate(
    `[...document.querySelectorAll('#carDays .clog li')].map(el => el.innerText.replace(/\\s+/g, ' ').trim().replace(/^\\d\\d:\\d\\d /, ''))`,
  );

  assert.deepEqual(out.log, [
    '!Climate on Not done: the car said no: too_cold',
    'Charge limit to 90%',
    'Unlock',
    'Temperature to 22°C',
    'Climate on The car was woken for it',
    'Wake it',
  ]);

  assert.equal(await ctx.evaluate(`document.querySelectorAll('#carDlg [data-do]').length`), 0, 'nothing to press here');
  await ctx.shot('06-log', await rect('#carDlg'));
  // one more while it is open, from another page: in it at once
  await ctx.server.post('/api/car/act', { do: 'lock' });

  await ctx.waitFor(`document.querySelectorAll('#carDays .clog li').length === 7`, {
    what: 'the next one, in the log',
  });

  await click('#carDays [data-side="days"]');

  await ctx.waitFor(`${find('#carDays [data-days="1"]')} && !${find('#carDays .clog.acts')}`, {
    what: 'its days',
  });

  await ctx.evaluate(`${find('#carDlg')}.close()`);

  for (const [name, percent] of [
    ['above', 21],
    ['low', 20],
    ['ten', 10],
    ['empty', 9],
  ]) {
    await state(name, { charge_state: { battery_level: percent } });
  }

  await state('lowCharging', { charge_state: { charging_state: 'Charging', charger_power: 11 } });
  await now({ charge_state: { charging_state: 'Disconnected', charger_power: 0 } });
  await state('lowAsleep', null, { asleep: true });
  tesla.asleep = false;

  // away, unlocked, a window down, a tyre low, and not much left
  await state('wants', {
    charge_state: { battery_level: 14, battery_range: 46 },
    vehicle_state: { locked: false, fd_window: 2, tpms_pressure_rr: 2.1, tpms_soft_warning_rr: true },
    drive_state: { latitude: 10.1, longitude: 10.05 },
  });

  out.states = states;
  assert.equal(states.parked.bar, '71%');
  assert.equal(states.charging.bar, '64% → 80%');

  // Tesla's colours, on the bar and the card alike: green charging, none above 20%, yellow from there, red under 10%
  assert.equal(states.charging.color, 'green green green green bolt');
  assert.equal(states.parked.color, 'ink ink ink ink');
  assert.equal(states.driving.color, 'ink ink ink ink');

  assert.equal(
    states.asleep.color,
    'ink ink ink grey',
    'no colour; the bar’s own words are the ink under an open card',
  );

  assert.equal(states.wants.color, 'yellow yellow yellow yellow');
  assert.equal(states.above.color, 'ink ink ink ink', '21%');
  assert.equal(states.low.color, 'yellow yellow yellow yellow', '20%');
  assert.equal(states.ten.color, 'yellow yellow yellow yellow', '10%');
  assert.equal(states.empty.color, 'red red red red', '9%');
  assert.equal(states.lowCharging.color, 'green green green green bolt', '9% and charging');
  assert.equal(states.lowAsleep.color, 'red red red red', '9% and asleep');

  assert.equal(states.driving.bar, '64% · D');
  assert.equal(states.parked.says, 'Parked at home. Locked.');
  assert.match(states.charging.says, /^Charging to 80%\. Done at \d\d:\d\d, 11 kW\. Locked\.$/);
  assert.equal(states.driving.says, 'Driving, 87 km/h. To Work in 18 min, with 44% left.');

  assert.deepEqual(
    states.unsaid.buttons,
    ['Climate Off', 'Charge Unplugged', 'Windows Not known', 'Doors Locked'],
    'there all the same',
  );

  assert.deepEqual(states.parked.buttons, ['Climate Off', 'Charge Unplugged', 'Windows Closed', 'Doors Locked']);
  assert.deepEqual(states.charging.buttons, ['Climate Off', 'Charge On', 'Windows Closed', 'Doors Locked']);
  assert.equal(states.driving.barred, 'Charge, Windows, Doors', 'there, and not for the road');
  assert.match(states.parked.credits, /^usage credits \$\d\.\d\d of \$10$/);

  assert.match(
    await ctx.evaluate(`${find('#carp .ccred')}.title`),
    /^Tesla gives your app \$10 a month for free; 500 reads are a dollar\. This month: \d+ readings/,
    'the settings’ words, and its calls',
  );

  assert.ok(states.charging.buttons.includes('Charge On'));
  assert.equal(states.asleep.bar, '64% · asleep');
  assert.match(states.asleep.says, /^Asleep at home\. For \d+ min\. Locked\.$/);

  assert.match(
    states.asleep.rows[1],
    /^temperature 14°C last read \d\d:\d\d outside 9°C$/,
    'asleep, the last temperatures',
  );

  assert.equal(states.climate.rows[1], 'temperature 16°C → − 21°C + climate on outside 9°C');
  assert.equal(states.parked.rows[1], 'temperature 14°C climate off outside 9°C');

  assert.deepEqual(
    states.parked.temps,
    ['48.4%', '38%'],
    'filled to the one inside, the tick outside’s, on −10° to 40°',
  );

  assert.equal(states.wants.bar, '14% · unlocked');

  assert.equal(states.wants.says, 'Left unlocked, 12 km from home. Driver’s window open. The back right tyre is low.');

  assert.ok(states.wants.buttons.includes('Doors Unlocked'));
  assert.ok(states.wants.buttons.includes('Windows Open'));

  // the windows: one is open, so a press shuts them; shut, it vents them
  await click('#carp [data-do="windowsClose"]');
  await waitFor(() => tesla.did.at(-1) === 'windowsClose', { what: 'the windows shut' });
  await ctx.waitFor(`${find('#carp [data-do="windowsVent"]')}?.disabled === false`, { what: 'vent in its place' });
  assert.equal(await text('#carp .uverd'), 'Left unlocked, 12 km from home. The back right tyre is low.');
  await click('#carp [data-do="windowsVent"]');
  await waitFor(() => tesla.did.at(-1) === 'windowsVent', { what: 'the windows vented' });
  await ctx.waitFor(`/All four windows open/.test(${find('#carp .uverd')}.innerText)`, { what: 'said on the card' });
  await ctx.settle();
  await ctx.shot('06-vented', await cardBox());
  await now(windows(0));

  // the limit by its keys: they stay on it, and back where it was there is nothing to send
  const did = tesla.did.length;

  const arrow = async code => {
    for (const type of ['keyDown', 'keyUp']) {
      await ctx.send('Input.dispatchKeyEvent', {
        type,
        key: code,
        code,
        windowsVirtualKeyCode: code === 'ArrowLeft' ? 37 : 39,
      });
    }
  };

  await ctx.evaluate(`${find('#carp .climit')}.focus()`);
  await arrow('ArrowLeft');
  assert.equal(await text('#carp .clim'), 'limit 85%');
  assert.ok(await ctx.evaluate(`document.activeElement.matches('#carp .climit')`), 'the keys stay on it');
  await arrow('ArrowRight');
  await ctx.sleep(1000);
  assert.equal(await text('#carp .clim'), 'limit 90%');
  assert.equal(tesla.did.length, did, 'nothing sent');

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

  theDays(join(dirname(ctx.server.env.STATE_FILE), 'db', 'board.db'), Date.now());
  await ctx.key('KeyH');
  await ctx.waitFor(`${find('#carDlg')}.open && ${find('#carDays .ccurve')}`, { what: 'the dialog and its curve' });
  await ctx.settle();

  const runs = name =>
    ctx.evaluate(
      `[...document.querySelectorAll('#carDays .clog.${name} :is(h4, li)')].map(el => el.innerText.replace(/\\s+/g, ' ').trim())`,
    );

  const size = await rect('#carDlg');

  const clock = /^\d\d:\d\d–\d\d:\d\d /;

  const totals = () =>
    ctx.evaluate(
      `[...document.querySelectorAll('#carDays .cruns .l1')].map(el => el.innerText.replace(/\\s+/g, ' ').trim())`,
    );

  out.day = { totals: await totals(), drives: await runs('drives1'), charges: await runs('charges1') };
  assert.deepEqual(out.day.totals, ['driven 144 Wh/km 44 km', 'charged 25.5 kWh']);
  const trips = out.day.drives.filter(words => clock.test(words)).map(words => words.replace(clock, ''));

  assert.deepEqual(trips, ['22 km 75 → 71% 137 Wh/km', '22 km 80 → 75% 150 Wh/km'], 'the newest first');
  assert.match(out.day.charges.at(-1), /^\d\d:\d\d–\d\d:\d\d 25\.5 kWh 46 → 80% 11 kW$/);
  await ctx.shot('07-day', size);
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
  out.week = { totals: await totals(), unseen: (await runs('drives7')).filter(words => words.startsWith('by ')) };
  assert.equal(out.week.unseen.length, 1, 'told by what it left');
  assert.match(out.week.unseen[0], /^by \d\d:\d\d 120 km 75 → 46%$/);
  assert.deepEqual(await rect('#carDlg'), size, 'one size, whatever it shows');
  await ctx.shot('09-week', size);

  // scrolled, it stays there over the next reading; another span starts at its top
  await ctx.evaluate(`${find('#carDays .clog.drives7')}.scrollTop = 60`);
  await now({ charge_state: { battery_level: 70 } });
  await ctx.sleep(300);
  assert.equal(await ctx.evaluate(`${find('#carDays .clog.drives7')}.scrollTop`), 60);
  await click('#carDays [data-days="30"]');

  await ctx.waitFor(`/month/.test(${find('#carDays .ccurve')}?.getAttribute('aria-label') || '')`, {
    what: 'the month',
  });

  assert.equal(await ctx.evaluate(`${find('#carDays .clog.drives30')}.scrollTop`), 0);
  assert.equal((await runs('drives30')).filter(words => / km /.test(words)).length, 20, 'ten days of two');
  await ctx.settle();
  await ctx.shot('09-month', size);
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
  const level = tesla.car.charge_state.battery_level;

  await state('darkLow', { charge_state: { battery_level: 15 } });
  await state('darkEmpty', { charge_state: { battery_level: 6 } });
  assert.equal(states.darkLow.color, 'yellow yellow yellow yellow');
  assert.equal(states.darkEmpty.color, 'red red red red');
  await now({ charge_state: { battery_level: level } });
  await click('#sbCar');
  await ctx.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

  // ---- the units: the ones of the car's own screen, everywhere
  await state('imperial', {
    gui_settings: { gui_distance_units: 'mi/hr', gui_temperature_units: 'F' },
    climate_state: { is_climate_on: true, inside_temp: 16, outside_temp: 9, driver_temp_setting: 21 },
  });

  assert.match(states.imperial.rows[0], /\d mi/);
  await menuRow('Range');
  assert.match(await barSays(), /% · \d+ mi\b/, 'the range on the bar too');
  await menuRow('Range');
  if (await ctx.evaluate(`${find('#carp')}.hidden`)) await click('#sbCar');
  assert.ok(!states.imperial.rows.some(row => /km|°C/.test(row)), JSON.stringify(states.imperial.rows));
  assert.equal(states.imperial.rows[1], 'temperature 61°F → − 70°F + climate on outside 48°F');

  // a step is one degree of those, each a half the car takes
  tesla.did = [];
  await click('#carp [data-step="1"]');
  assert.equal(await text('#carp .cclim .ugt b'), '71°F');
  await click('#carp [data-step="1"]');
  assert.equal(await text('#carp .cclim .ugt b'), '72°F');
  await waitFor(() => tesla.did.length === 1, { what: 'the temperature sent, in °C' });
  out.stepped = tesla.did;
  await ctx.key('KeyH');
  await ctx.waitFor(`${find('#carDlg')}.open && ${find('#carDays .ccurve')}`, { what: 'the history, in miles' });
  await ctx.settle();
  await ctx.shot('09-miles', await rect('#carDlg'));
  assert.ok(!/ km|\/km/.test(await text('#carDays')), 'no km left in it');
  await ctx.key('KeyH');

  await now({
    gui_settings: { gui_distance_units: 'km/hr', gui_temperature_units: 'C' },
    climate_state: { is_climate_on: false, inside_temp: 14, driver_temp_setting: 21 },
  });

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
      ...['car', 'car/history?days=7', 'car/log', 'config'].map(path => fetch('/api/' + path, { headers: { 'x-peix-key': window.PEIX_KEY } }).then(answer => answer.text())),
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

  assert.equal(await steps(), '✓, ✓, ✓, 4 open, 5', 'its step open again, the rest as they were');

  // ---- off: all of it away, what is set up kept
  await click('#carOn');
  await waitFor(async () => (await config()).off === true, { what: 'the switch off' });
  await ctx.waitFor(`!${find('#sbCar')}`, { what: 'the bar without it' });
  assert.equal(await ctx.evaluate(`${find('#carId')}.disabled`), true);
  await click('#carOn');
  await waitFor(async () => !(await config()).off, { what: 'on again' });

  return out;
}
