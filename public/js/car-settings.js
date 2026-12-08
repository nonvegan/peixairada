// ---- Settings › Car (2026-12-07) ---------------------------------------------------------------------------------------
// The way to a car on the board, a step a row, each with its mark once done: your own app at Tesla (its region, its ID, its
// secret — written, never read back), the key pair the board makes and you publish, the app registered, your account
// signed in. Then the car itself, how often it is read and what that costs, what calls you, and which controls the card
// has. Everything but the look is the server's: `setup.car` for what is yours to set, its own files for what is secret.
const carCfg = () => state.config?.car || null;

const CAR_KEY_PATH = '/.well-known/appspecific/com.tesla.3p.public-key.pem';

/** The setup's `car` with what is given changed: `{key: value}`, a part of one by its own keys — a PUT replaces the key
 *  whole. One at a time, each from what the one before left: a number typed and a switch clicked are two in a row. */
const putCar = (change, anchor) => {
  const put = () => {
    const car = { ...(carCfg() || {}) };

    for (const [key, value] of Object.entries(change)) {
      car[key] = value && typeof value === 'object' ? { ...car[key], ...value } : value;
    }

    return putConfig({ car }, anchor);
  };

  carPuts = carPuts.then(put, put);
  return carPuts;
};

let carPuts = Promise.resolve();

const carOut = url => (inApp ? post({ type: 'external', url }) : window.open(url, '_blank', 'noopener'));

/** The steps, in order: `[row, done]`. */
function carSteps() {
  const cfg = carCfg() || {};
  const { app } = state.car || {};

  return [
    ['#carRegionRow', !!cfg.region],
    ['#carIdRow', !!cfg.clientId],
    ['#carSecretRow', !!app?.secret],
    ['#carKeyRow', !!app?.key],
    ['#carDomainRow', !!cfg.domain && (app?.published?.is === 'match' || !!app?.registered)],
    ['#carRegRow', !!app?.registered],
    ['#carSignRow', !!app?.signedIn],
  ];
}

/** Where a click that wants the car goes: its switch while off, what Tesla's form wants with nothing given yet (the app
 *  comes first), else the first step not done. */
function carNextRow() {
  const cfg = carCfg() || {};

  if (cfg.off) return '#carOnRow';
  if (!cfg.region && !cfg.clientId && !state.car?.app?.signedIn) return '#carGrantRow';

  return carSteps().find(([, done]) => !done)?.[0] || (state.car?.state === 'nocar' ? '#carPickRow' : '#carOnRow');
}

/** A row greyed with its reason; its words else. */
function carRow(sel, off, words) {
  const row = $(sel);

  row.classList.toggle('off', !!off);
  for (const control of row.querySelectorAll('input, select, button')) control.disabled = !!off;
  if (words !== undefined) row.querySelector('small').textContent = off || words;
}

const carBox = (sel, value) => {
  if (document.activeElement !== $(sel)) $(sel).value = value;
};

const CAR_SCOPES = [
  ['data', 'the car’s state'],
  ['place', 'where it is'],
  ['cmds', 'its controls'],
  ['charging', 'its charging'],
];

const carForm = { open: null }; // as you left it, by its button

function carAppSync(cfg, said) {
  const { app } = said;
  const off = cfg.off ? 'The car is off — the switch above' : '';
  const id = !cfg.region || !cfg.clientId ? 'The region and the client ID first' : '';

  for (const [index, [sel, done]] of carSteps().entries()) {
    const mark = $(`${sel} .cmark`);

    mark.classList.toggle('ok', done);
    mark.textContent = done ? '✓' : String(index + 1);
    mark.setAttribute('aria-label', done ? 'done' : `step ${index + 1}`);
  }

  carBox('#carRegion', cfg.region || '');
  carBox('#carId', cfg.clientId || '');
  carBox('#carDomain', cfg.domain || '');
  $('#carSecret').placeholder = app.secret ? 'saved — type to replace it' : 'from your app’s page';

  carRow('#carRegionRow', off, 'Where your Tesla account is: the app is registered there');
  carRow('#carIdRow', off, 'Your app’s, from its page on developer.tesla.com');

  carRow(
    '#carSecretRow',
    off || (cfg.clientId ? '' : 'The client ID first'),
    app.secret ? 'Saved on this computer, and never shown again' : 'Kept on this computer, in a file only you can read',
  );

  carRow(
    '#carKeyRow',
    off,
    app.key
      ? `On this computer, fingerprint ${app.key.print}. Its public half goes at the address below; the private half stays here`
      : 'A pair: the public half for your address, the private one to sign commands with',
  );

  $('#carKeyMake').hidden = !!app.key;
  $('#carKeyCopy').hidden = !app.key;

  carRow(
    '#carDomainRow',
    off || (app.key ? '' : 'The key first'),
    app.published?.words ||
      (cfg.domain
        ? `https://${cfg.domain}${CAR_KEY_PATH}`
        : 'Your app’s allowed origin: Tesla reads the public half there'),
  );

  $('#carDomainRow small').classList.toggle('serr', !off && !!app.published && app.published.is !== 'match');
  $('#carKeyLook').hidden = !cfg.domain;

  carRow(
    '#carRegRow',
    off ||
      (id || !app.secret
        ? id || 'The client secret first'
        : cfg.domain && app.key
          ? ''
          : 'The key and its address first'),
    app.registered
      ? `${$(`#carRegion option[value="${cfg.region}"]`)?.textContent || cfg.region}, ${dayOf(app.registered.at).replace(/^(Today|Yesterday)$/, word => word.toLowerCase())}`
      : 'Once: it tells Tesla that address, and Tesla reads the key there',
  );

  $('#carReg').textContent = app.registered ? 'Register again' : 'Register';

  const { login } = app;
  const without = CAR_SCOPES.filter(([what]) => !app.scopes[what]).map(([, words]) => words);

  $('#carSignWord').textContent = login.waiting
    ? 'Waiting for Tesla’s page…'
    : app.signedIn
      ? 'Signed in to Tesla'
      : 'Sign in to Tesla';

  carRow(
    '#carSignRow',
    off || id || (app.secret ? '' : 'The client secret first'),
    login.waiting
      ? 'Say yes there, with what you want the board to do ticked; this row follows'
      : app.signedIn
        ? without.length
          ? `Not ticked: ${without.join(', ')} — sign in again to change it`
          : 'The board may read the car, see where it is and work its controls'
        : login.error || 'In your browser, on Tesla’s own page — the board never sees your password',
  );

  $('#carSignRow small').classList.toggle('serr', !off && !app.signedIn && !login.waiting && !!login.error);
  $('#carSign').textContent = app.signedIn || login.waiting ? 'Sign in again…' : 'Sign in…';
  $('#carOutBtn').hidden = !app.signedIn;
  if (login.redirect) $('#carRedirect').textContent = login.redirect;
  // what Tesla's form wants (2026-12-08): in front until there is a sign-in, and then behind a press
  $('#carForm').hidden = !(carForm.open ?? !app.signedIn);
  $('#carFormBtn').setAttribute('aria-expanded', String(!$('#carForm').hidden));
  $('#carOrigin').textContent = cfg.domain ? `https://${cfg.domain}` : 'A site of yours';
  $('#carOrigin').classList.toggle('none', !cfg.domain);
  $('#carOriginCopy').hidden = !cfg.domain;
  $('#carAppFoot').hidden = !app.signedIn;
}

function carCarSync(cfg, said) {
  const { app, car } = said;
  const off = cfg.off ? 'The car is off — the switch above' : app.signedIn ? '' : 'Sign in first';
  const cars = app.cars.length ? app.cars : app.picked ? [{ id: app.picked, name: said.name, model: said.model }] : [];

  const options = [
    ...(app.picked ? [] : ['<option value="">Pick one…</option>']),
    ...cars.map(
      one => `<option value="${esc(one.id)}">${esc([one.name, one.model].filter(Boolean).join(' · '))}</option>`,
    ),
  ].join('');

  if (document.activeElement !== $('#carPick')) {
    setHtml($('#carPick'), options);
    $('#carPick').value = app.picked || '';
  }

  const units = car?.units;

  carRow(
    '#carPickRow',
    off,
    units
      ? `In its own units: ${units.miles ? 'mi' : 'km'}, ${units.fahrenheit ? '°F' : '°C'}, ${units.psi ? 'psi' : 'bar'}`
      : 'Its units are the car’s own',
  );

  const { fleet } = app;
  const link = cfg.domain ? `https://tesla.com/_ak/${cfg.domain}` : '';

  $('#carPairWord').textContent =
    fleet?.signed === false
      ? 'This car takes its commands unsigned'
      : fleet?.paired
        ? 'The car knows the board’s key'
        : 'The board’s key, added to the car';

  carRow(
    '#carPairRow',
    off || (app.picked ? '' : 'Pick the car first') || (link ? '' : 'The key’s address first'),
    fleet?.signed === false
      ? 'Nothing to do here'
      : fleet?.paired
        ? 'Its controls work from the card'
        : `For the controls alone: open ${link.replace('https://', '')} on your phone, with the Tesla app on it, and say yes there`,
  );

  for (const sel of ['#carPairCopy', '#carPairLook']) $(sel).hidden = !!fleet?.paired || fleet?.signed === false;

  const noPlace = !app.scopes.place
    ? 'You did not tick where the car is when you signed in'
    : app.place || app.home
      ? ''
      : 'Once the car has said where it is: ↻ on the card while it is awake';

  carRow(
    '#carHomeRow',
    off || noPlace,
    app.home
      ? 'Set, and kept on this computer: the board says home, away and how far'
      : 'Where it stands now, taken as home: within 150 m of it',
  );

  $('#carHome').textContent = app.home ? 'Here, instead' : 'Here, now';
  if (app.home && !app.place) $('#carHome').disabled = true;
  $('#carHomeGone').hidden = !app.home;
}

const CAR_NUMBERS = [
  ['#carOpenMin', 'poll', 'open'],
  ['#carShutMin', 'poll', 'shut'],
  ['#carChargeMin', 'poll', 'charging'],
  ['#carDriveMin', 'poll', 'driving'],
  ['#carLowAt', 'alerts', 'lowAt'],
  ['#carOpenFor', 'alerts', 'openFor'],
  ['#carBudget', null, 'budget'],
];

const CAR_SWITCHES = [
  ['#carDone', 'alerts', 'done'],
  ['#carStopped', 'alerts', 'stopped'],
  ['#carLow', 'alerts', 'low'],
  ['#carLeftOpen', 'alerts', 'open'],
  ['#carCtlClimate', 'controls', 'climate'],
  ['#carCtlCharging', 'controls', 'charging'],
  ['#carCtlDoors', 'controls', 'doors'],
];

const carSet = (part, key) => {
  const { defaults } = state.car;

  return part ? (carCfg()?.[part]?.[key] ?? defaults[part][key]) : (carCfg()?.[key] ?? defaults[key]);
};

function carMonthSync({ month }) {
  const share = amount => `${Math.min(100, (amount / month.budget) * 100).toFixed(1)}%`;
  const ends = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 0));

  const day = `${String(ends.getUTCDate()).padStart(2, '0')}-${String(ends.getUTCMonth() + 1).padStart(2, '0')}`;

  const words =
    month.held === 'spent'
      ? `Spent: the board reads again on the 1st, or when you press ↻`
      : month.held
        ? 'Ahead of the month’s pace: it waits till the days catch up'
        : month.ahead == null
          ? 'What the month comes to is said after its first day of readings'
          : `At this pace $${month.ahead.toFixed(2)} by ${day}${month.ahead > month.budget ? ': past it, so the board slows itself' : ''}`;

  setHtml(
    $('#carMonth'),
    `<span class="sl"><b>This month</b><small>${esc(words)}</small></span><span class="cmsay"><b>${month.reads.toLocaleString('en').replace(/,/g, ' ')}</b> reads${month.commands ? ` · <b>${month.commands}</b> commands` : ''}${month.wakes ? ` · <b>${month.wakes}</b> wake${month.wakes > 1 ? 's' : ''}` : ''} · <b>$${month.spent.toFixed(2)}</b> of $${month.budget}</span>` +
      `<span class="cmeter" aria-hidden="true"><i style="width:${share(month.spent)}"></i>${month.ahead == null || month.ahead > month.budget ? '' : `<u style="left:${share(month.ahead)}"></u>`}</span>`,
  );
}

function carSetSync() {
  const said = state.car;

  if (!said?.defaults) return; // a server from before it
  const cfg = carCfg() || {};
  const off = cfg.off ? 'The car is off — the switch above' : '';

  const begun = !!cfg.clientId || !!cfg.off;

  $('#carOn').checked = begun && !cfg.off;

  carRow(
    '#carOnRow',
    begun ? '' : 'Once it is set up, below',
    cfg.off
      ? 'Off: nothing is read, nothing shows; what is set up stays'
      : 'Its battery on the status bar, its card, ⌥⌘H',
  );

  $('#carLook').value = Object.hasOwn(CAR_SEGS, prefs.carSeg) ? prefs.carSeg : 'battery';
  carRow('#carLookRow', off, 'On the status bar, beside the usage; a click opens its card');
  carAppSync(cfg, said);
  carCarSync(cfg, said);

  for (const [sel, part, key] of CAR_NUMBERS) carBox(sel, String(carSet(part, key)));
  for (const [sel, part, key] of CAR_SWITCHES) $(sel).checked = carSet(part, key);

  const left = carSet('alerts', 'open') ? '' : 'With the alert above on';

  for (const [sel, words] of [
    ['#carOpenMinRow', 'Tesla’s copy of what the car said last: it costs the car nothing'],
    ['#carShutMinRow', 'The same copy, for the alerts'],
    ['#carChargeMinRow', 'The car itself: it is awake anyway'],
    ['#carDriveMinRow', 'The car itself'],
    ['#carBudgetRow', 'Tesla takes $10 a month off your app’s bill; 500 reads are a dollar'],
    ['#carDoneRow', 'At its limit, once'],
    ['#carStoppedRow', 'Below its limit and still plugged in; not when you stop it from the board'],
    ['#carLowRow', 'Once, as it goes under'],
  ]) {
    carRow(sel, off, words);
  }

  carRow('#carLowAtRow', off, 'Under it the status bar has a !, whether or not it calls you');

  carRow(
    '#carLeftRow',
    off || (said.app.signedIn && !said.app.home ? 'Once home is set above: everywhere else is away' : ''),
    'Parked, nobody in it, and not at home',
  );

  carRow(
    '#carOpenForRow',
    off || left || (said.app.signedIn && !said.app.home ? 'Once home is set above' : ''),
    'Then once, till it is shut',
  );

  const why = { scope: 'Not ticked when you signed in to Tesla', pair: 'The car does not know the board’s key yet' };

  for (const [sel, group, words] of [
    ['#carCtlClimateRow', 'climate', 'On, off and its temperature'],
    ['#carCtlChargingRow', 'charging', 'Start, stop and the limit'],
    ['#carCtlDoorsRow', 'doors', 'Lock, the trunk (pressed twice) and a flash; unlocking stays on your phone'],
  ]) {
    carRow(sel, off, why[said.can[group]] ? `${words}. ${why[said.can[group]]}` : words);
  }

  carMonthSync(said);
}

/** The pane come in front: the account's cars, if this server has not asked for them yet. */
function loadCarSet() {
  carSetSync();
  if (state.car?.app.signedIn && !state.car.app.cars.length && !carCfg()?.off) carPost('cars', {}, null);
}

/** A step's press; what went wrong said at it. */
async function carPost(what, body, anchor) {
  if (anchor?.tagName === 'BUTTON') anchor.disabled = true;

  try {
    const said = await api('POST', `/api/car/${what}`, body);

    if (anchor?.tagName === 'BUTTON') anchor.disabled = false;
    if (!said.url) carTake(said);
    return said;
  } catch (error) {
    if (anchor) note(anchor, error.message, true);
    if (anchor?.tagName === 'BUTTON') anchor.disabled = false;
    carSetSync();
    return null;
  }
}

$('#carOn').addEventListener('change', event => putCar({ off: event.target.checked ? undefined : true }, event.target));

$('#carLook').addEventListener('change', event => {
  prefs.carSeg = event.target.value;
  savePrefs();
  renderBar();
});

$('#carRegion').addEventListener('change', event => putCar({ region: event.target.value || undefined }, event.target));

for (const [sel, key] of [
  ['#carId', 'clientId'],
  ['#carDomain', 'domain'],
]) {
  $(sel).addEventListener('change', async event => {
    const value = event.target.value.trim();

    if (value === (carCfg()?.[key] || '')) return;

    if ((await putCar({ [key]: value || undefined }, event.target)) && key === 'domain' && value) {
      carPost('key/look', {}, null);
    }
  });
}

$('#carSecret').addEventListener('change', async event => {
  const secret = event.target.value.trim();

  if (!secret) return;
  if (await carPost('secret', { secret }, event.target)) event.target.value = '';
});

for (const sel of ['#carId', '#carDomain', '#carSecret']) {
  $(sel).addEventListener('keydown', event => {
    if (event.key === 'Enter') event.target.blur();
  });
}

for (const [sel, part, key] of CAR_NUMBERS) {
  $(sel).addEventListener('change', event => {
    const { min, max } = event.target;
    const typed = Math.round(Number(event.target.value));

    const value =
      event.target.value.trim() && Number.isFinite(typed)
        ? Math.min(Number(max), Math.max(Number(min), typed))
        : carSet(part, key);

    event.target.value = String(value);
    putCar(part ? { [part]: { [key]: value } } : { [key]: value }, event.target);
  });

  $(sel).addEventListener('keydown', event => {
    if (event.key === 'Enter') event.target.blur();
  });
}

for (const [sel, part, key] of CAR_SWITCHES) {
  $(sel).addEventListener('change', event => putCar({ [part]: { [key]: event.target.checked } }, event.target));
}

$('#carPick').addEventListener('change', event => {
  event.target.blur(); // the list is drawn anew with the one picked
  if (event.target.value) carPost('pick', { id: event.target.value }, event.target);
});

const copySay = async (button, text, words) => {
  try {
    await navigator.clipboard.writeText(text);
    note(button, words);
  } catch {
    note(button, 'Not copied: the browser kept the clipboard', true);
  }
};

$('#spCar').addEventListener('click', async event => {
  const button = event.target.closest('button, a');

  if (!button || button.disabled) return;

  if (button.tagName === 'A') {
    event.preventDefault();
    return carOut(button.dataset.consent !== undefined ? state.car.app.consent : button.href);
  }

  const cfg = carCfg() || {};

  if (button.id === 'carKeyMake') carPost('key', {}, button);
  else if (button.id === 'carKeyCopy') {
    copySay(
      button,
      state.car.app.key.pem,
      `Copied: publish it at https://${cfg.domain || 'your address'}${CAR_KEY_PATH}`,
    );
  } else if (button.id === 'carKeyLook') carPost('key/look', {}, button);
  else if (button.id === 'carRedirCopy') copySay(button, $('#carRedirect').textContent, 'Copied');
  else if (button.id === 'carOriginCopy') copySay(button, $('#carOrigin').textContent, 'Copied');
  else if (button.id === 'carFormBtn') {
    carForm.open = $('#carForm').hidden;
    carSetSync();
    if (carForm.open) $('#carForm').scrollIntoView({ block: 'nearest' });
  } else if (button.id === 'carReg') carPost('register', {}, button);
  else if (button.id === 'carSign') {
    const said = await carPost('login', {}, button);

    if (said) carOut(said.url);
  } else if (button.id === 'carOutBtn') carPost('logout', {}, button);
  else if (button.id === 'carPairCopy') {
    copySay(button, `https://tesla.com/_ak/${cfg.domain}`, 'Copied: open it on your phone');
  } else if (button.id === 'carPairLook') {
    const said = await carPost('pair', {}, button);

    if (said && !said.app.fleet?.paired) note(button, 'Not yet: the car does not have it');
  } else if (button.id === 'carHome') carPost('home', {}, button);
  else if (button.id === 'carHomeGone') carPost('home', { gone: true }, button);
});
