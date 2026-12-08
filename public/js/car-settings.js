// ---- Settings › Tesla (2026-12-07) ---------------------------------------------------------------------------------------
// The way to a car on the board in four steps (2026-12-08; `carPhases`), each opening as the one before is done and
// folding to what it came to: the key pair the board makes and an address of yours for its public half; the app you make
// at Tesla, its form field by field; what Tesla gave you (the region, the ID, the secret — written, never read back); the
// app registered and your account signed in. A fifth is yours to skip (`prefs.carNoKey`): the board's key on the car, which
// its controls want and showing it does not — till it is there their switches are off and cannot be turned. All done, they
// are one row, and a press away. Then what the bar shows, which buttons the card has and which may be used, what
// calls you, home, the units, and behind a press how often it is read and what that costs. Everything but the bar's parts
// and the skip is the server's: `setup.car` for what is yours to set, its own files for what is secret.
const carCfg = () => state.config?.car || null;

const CAR_KEY_PATH = '/.well-known/appspecific/com.tesla.3p.public-key.pem';

/** The setup's `car` with what is given changed: `{key: value}`, a part of one by its own keys — a PUT replaces the key
 *  whole. One at a time, each from what the one before left: a number typed and a switch clicked are two in a row, and
 *  the boxes stay as you left them till the last of them is in (`carPutting`). */
const putCar = (change, anchor) => {
  const put = async () => {
    const car = { ...(carCfg() || {}) };

    for (const [key, value] of Object.entries(change)) {
      car[key] = value && typeof value === 'object' ? { ...car[key], ...value } : value;
    }

    const saved = await putConfig({ car }, anchor);

    carPutting--;
    if (!carPutting) carSetSync();
    return saved;
  };

  carPutting++;
  carPuts = carPuts.then(put, put);
  return carPuts;
};

let carPuts = Promise.resolve();
let carPutting = 0;

const carOut = url => (inApp ? post({ type: 'external', url }) : window.open(url, '_blank', 'noopener'));

const CAR_REGIONS = { eu: 'Europe', na: 'North America' };

/** Whether the car takes the board's commands: it knows the key, or is of those that want none. */
const carKeyed = app => !!app?.fleet?.paired || app?.fleet?.signed === false;

/** The steps: their rows as `[row, done, what it is]`, and in a line what came of one that is done. The last is `extra`:
 *  skipped, or with no control ticked at Tesla, it is not waited for. */
function carPhases() {
  const cfg = carCfg() || {};
  const { app } = state.car || {};

  return [
    {
      id: 'key',
      rows: [
        ['#carKeyRow', !!app?.key, 'the key'],
        [
          '#carDomainRow',
          !!cfg.domain && (app?.published?.is === 'match' || !!app?.registered),
          'its public half online',
        ],
      ],
      did: `Public at ${cfg.domain}`,
    },
    { id: 'app', rows: [['#carNameRow', !!cfg.clientId, 'its form, field by field']], did: 'Made' },
    {
      id: 'ids',
      rows: [
        ['#carRegionRow', !!cfg.region, 'the region'],
        ['#carIdRow', !!cfg.clientId, 'the client ID'],
        ['#carSecretRow', !!app?.secret, 'the secret'],
      ],
      did: `${CAR_REGIONS[cfg.region]}, client ${String(cfg.clientId).slice(0, 8)}…, its secret saved`,
    },
    {
      id: 'link',
      rows: [
        ['#carRegRow', !!app?.registered, 'registering'],
        ['#carSignRow', !!app?.signedIn, 'signing in'],
      ],
      did: 'Registered, and signed in',
    },
    {
      id: 'pair',
      extra: true,
      skipped: !carKeyed(app) && (!!prefs.carNoKey || (!!app?.signedIn && !app.scopes.cmds && !app.scopes.charging)),
      rows: [['#carPairRow', !!app?.signedIn && carKeyed(app), 'the key on the car']],
      did: app?.fleet?.signed === false ? 'This car wants no key' : 'The car knows the board’s key',
    },
  ].map(phase => ({ ...phase, done: phase.rows.every(([, done]) => done) }));
}

// as you left them: the setup once it is done, and each step opened or folded by hand — till it is done (`was`: which were)
const carFold = { setup: false, phase: {}, was: null, ready: false, read: false, waiting: false };

/** Done and looked at: it is one row again, by itself (2026-12-08) — the pane left, or Settings closed. */
function carSetupFold() {
  if (!carFold.ready || !carFold.setup) return;
  Object.assign(carFold, { setup: false, phase: {} });
  carSetSync();
}

$('#settings').addEventListener('close', () => $('#settings').open || carSetupFold());

/** Where a click that wants the car goes: its switch while off, else the first thing not done. */
function carNextRow() {
  if (carCfg()?.off) return '#carOnRow';

  return (
    carPhases()
      .filter(({ extra }) => !extra)
      .flatMap(phase => phase.rows)
      .find(([, done]) => !done)?.[0] || (state.car?.state === 'nocar' ? '#carPickRow' : '#carOnRow')
  );
}

/** Settings › Tesla on a row, its step open. */
function carSettings(sel = carNextRow()) {
  const phase = carPhases().find(({ rows }) => rows.some(([row]) => row === sel));

  if (phase) Object.assign(carFold, { setup: true, phase: { ...carFold.phase, [phase.id]: true } });
  if ($(sel)?.closest('#carReads')) carFold.read = true;
  carSetSync();
  settingsAt('car', sel);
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

/** The steps as they stand: the first not done is open, the rest folded to a line; all done, one row for them. */
function carPhasesSync(cfg, said) {
  const phases = carPhases();
  const ready = phases.every(({ done, skipped }) => done || skipped);
  const next = phases.find(({ done, skipped }) => !done && !skipped);
  const box = $('#carSetup');
  const keys = box.contains(document.activeElement) ? document.activeElement : null;
  const { was } = carFold;

  const more = !!was && phases.some(({ id, done }) => done && !was.has(id));
  const { waiting, error } = said.app.login;
  const back = carFold.waiting && !waiting && !error; // signed in again
  const folds = !!was && ready && (more || back || !carFold.ready);

  // a step just done folds, whoever had opened it; the last of them folds them all
  for (const { id, done } of phases) if (was && done && !was.has(id)) delete carFold.phase[id];
  if (folds) Object.assign(carFold, { setup: false, phase: {} });
  Object.assign(carFold, { ready, waiting });
  carFold.was = new Set(phases.filter(({ done }) => done).map(({ id }) => id));
  box.classList.toggle('done', ready);
  box.classList.toggle('open', carFold.setup);
  $('#carSetupBtn').title = carFold.setup ? 'Hide the setup' : 'Show the setup';
  $('#carSetupBtn').setAttribute('aria-expanded', String(carFold.setup));

  for (const [index, { id, rows, done, did, extra, skipped }] of phases.entries()) {
    const el = box.querySelector(`[data-phase="${id}"]`);
    const open = carFold.phase[id] ?? id === next?.id;
    const mark = el.querySelector('.cmark');
    const left = rows.filter(([, ok]) => !ok).map(([, , words]) => words);

    el.classList.toggle('shut', !open);
    el.classList.toggle('now', id === next?.id);
    el.querySelector('.cphh button').setAttribute('aria-expanded', String(open));
    mark.classList.toggle('ok', done);
    mark.textContent = done ? '✓' : String(index + 1);
    mark.setAttribute('aria-label', done ? `step ${index + 1}, done` : `step ${index + 1}`);

    el.querySelector('.cpht small').textContent = done
      ? did
      : skipped
        ? 'Skipped: the board only shows the car'
        : `${extra ? 'Yours to skip' : 'To do'}: ${left.join(', ')}`;
  }

  // a step folded with the keys in it: they go on to the next one
  if (keys && !keys.getClientRects().length) box.querySelector('.cph.now .cphh button')?.focus({ preventScroll: true });

  // what folded was above what is read: the next step is in sight, or the one row there is now
  if (folds || more) {
    (ready ? box : box.querySelector('.cph.now'))?.scrollIntoView({ block: 'nearest' });
  }

  if (!ready) return;
  const { app } = said;
  const without = CAR_SCOPES.filter(([what]) => !app.scopes[what]).map(([, words]) => words);

  $('#carLinkedRow small').textContent = without.length
    ? `The board may not use ${without.join(', ')}: sign in again, in step 4, to change it`
    : carKeyed(app)
      ? 'The board shows the car and works its controls'
      : 'The board shows the car. Its controls are off: step 5';

  $('#carOutBtn').disabled = !!cfg.off;
}

function carAppSync(cfg, said) {
  const { app } = said;
  const off = cfg.off ? 'The car is off — the switch above' : '';
  const id = !cfg.region || !cfg.clientId ? 'The region and the client ID first' : '';

  // what is typed
  carBox('#carRegion', cfg.region || '');
  carBox('#carId', cfg.clientId || '');
  carBox('#carDomain', cfg.domain || '');
  $('#carSecret').placeholder = app.secret ? 'saved — type to replace it' : 'from your app’s page';

  // 1: the key and its address
  carRow(
    '#carKeyRow',
    off,
    app.key
      ? `Made, and on this computer. Its fingerprint is ${app.key.print}`
      : 'The board makes the pair and keeps the private half in a file only you can read',
  );

  $('#carKeyMake').hidden = !!app.key;
  $('#carKeyCopy').hidden = !app.key;
  $('#carWorkerCopy').disabled = !app.key;

  carRow(
    '#carDomainRow',
    off || (app.key ? '' : 'The key first'),
    app.published?.words ||
      (cfg.domain
        ? `The public half goes at https://${cfg.domain}${CAR_KEY_PATH}`
        : 'Over https, and without “tesla” in it. The board then looks whether the key is there'),
  );

  $('#carDomainRow small').classList.toggle('serr', !off && !!app.published && app.published.is !== 'match');
  $('#carKeyLook').hidden = !cfg.domain;

  // 2: the form at Tesla
  const { login } = app;

  if (login.redirect) $('#carRedirect').textContent = login.redirect;
  $('#carOrigin').textContent = cfg.domain ? `https://${cfg.domain}` : 'Your address, from step 1';
  $('#carOrigin').classList.toggle('none', !cfg.domain);
  $('[data-copy="#carOrigin"]').hidden = !cfg.domain;
  $('#carMade').closest('.sgf').hidden = !!cfg.clientId;

  // 3: what it gave you
  carRow('#carRegionRow', off, 'Where your Tesla account is');
  carRow('#carIdRow', off, 'It is like a user name: no secret');

  carRow(
    '#carSecretRow',
    off || (cfg.clientId ? '' : 'The client ID first'),
    app.secret ? 'Saved on this computer, and never shown again' : 'Kept on this computer, in a file only you can read',
  );

  // 4: registered, signed in
  carRow(
    '#carRegRow',
    off ||
      (id || !app.secret
        ? id || 'The client secret first'
        : cfg.domain && app.key
          ? ''
          : 'The key and its address first'),
    app.registered
      ? `Done ${dayOf(app.registered.at).replace(/^(Today|Yesterday)$/, word => word.toLowerCase())}. Pressed again, it does no harm`
      : 'Once. Tesla reads the key from your web address, which has to be the app’s allowed origin',
  );

  $('#carReg').textContent = app.registered ? 'Register again' : 'Register';

  $('#carSignWord').textContent = login.waiting
    ? 'Waiting for Tesla’s page…'
    : app.signedIn
      ? 'Signed in to Tesla'
      : 'Sign in to Tesla';

  carRow(
    '#carSignRow',
    off || id || (app.secret ? '' : 'The client secret first'),
    login.waiting
      ? 'Say yes there, with what you want the board to do ticked. This row follows'
      : app.signedIn
        ? 'Again, to change what the board may do'
        : login.error || 'It opens in your browser, which has to be on this computer',
  );

  $('#carSignRow small').classList.toggle('serr', !off && !app.signedIn && !login.waiting && !!login.error);
  $('#carSign').textContent = app.signedIn || login.waiting ? 'Sign in again…' : 'Sign in…';
  carListenSync(login, off);
  carPhasesSync(cfg, said);
}

/** The callback server's mark (2026-12-08), as Settings › Music has it: on while a sign-in waits for Tesla's page to send you
 *  back, off else, or its port taken by something else — the dot's colour said in its words too. */
function carListenSync({ waiting, taken, redirect }, off) {
  const mark = $('#carListen');
  const where = redirect ? new URL(redirect).host : 'its port';

  mark.hidden = !!off;
  mark.dataset.state = waiting ? 'on' : taken ? 'taken' : 'off';

  mark.querySelector('span').textContent = waiting
    ? `Callback server: listening on ${where}`
    : taken
      ? `Callback server: ${where} is taken by something else`
      : 'Callback server: off — it opens when you sign in';
}

/** A Cloudflare Worker that serves the public half and nothing else, whole: pasted as it is. */
const carWorker = pem => `// Serves the public half of my board's key, for Tesla to read. It is no secret.
const KEY = \`${pem.trim()}
\`;

export default {
  fetch(request) {
    if (new URL(request.url).pathname !== "${CAR_KEY_PATH}") return new Response('', { status: 404 });
    return new Response(KEY, { headers: { 'content-type': 'application/x-pem-file' } });
  },
};
`;

function carCarSync(cfg, said) {
  const { app } = said;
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

  $('#carPickRow').hidden = cars.length === 1 && !!app.picked; // nothing to pick

  carRow('#carPickRow', off, 'Another one starts its history over');
  carUnitsSync(said, cfg.off ? off : '');

  const { fleet } = app;
  const link = cfg.domain ? `https://tesla.com/_ak/${cfg.domain}` : '';

  $('#carPairWord').textContent =
    fleet?.signed === false
      ? 'This car takes its commands unsigned'
      : fleet?.paired
        ? 'The car knows the board’s key'
        : 'The board’s key, on the car';

  const noCmds = app.signedIn && !app.scopes.cmds && !app.scopes.charging;

  carRow(
    '#carPairRow',
    off ||
      (app.signedIn ? '' : 'Once you are signed in') ||
      (app.picked ? '' : 'Pick the car first') ||
      (link ? '' : 'The key’s address first') ||
      (noCmds ? 'None of its controls was ticked when you signed in to Tesla' : ''),
    fleet?.signed === false
      ? 'Nothing to do here'
      : fleet?.paired
        ? 'Its controls work from the card'
        : `Open ${link.replace('https://', '')} on the phone with your Tesla app, say yes there, then look again`,
  );

  for (const sel of ['#carPairCopy', '#carPairLook']) $(sel).hidden = carKeyed(app);
  $('#carPairSkip').closest('.sgf').hidden = carKeyed(app) || !!prefs.carNoKey;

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

// what the numbers are said in (2026-12-08): the car's own, or yours
const CAR_UNITS = [
  ['#carDistance', 'distance', own => (own.miles ? 'mi' : 'km'), 'Its range, its drives, how far from home'],
  [
    '#carTemperature',
    'temperature',
    own => (own.fahrenheit ? '°F' : '°C'),
    'Inside, outside, what the climate is set to',
  ],
];

function carUnitsSync({ car, defaults }, off) {
  if (!defaults.units) return; // a server from before it

  for (const [sel, key, ownOf, words] of CAR_UNITS) {
    const own = car?.ownUnits;

    $(sel).options[0].textContent = own ? `As in the car (${ownOf(own)})` : 'As in the car';
    if (!carPutting) $(sel).value = carSet('units', key);
    carRow(`${sel}Row`, off, words);
  }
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
  ['#carCtlUnlock', 'controls', 'unlock'],
];

const carSet = (part, key) => {
  const { defaults } = state.car;

  return part ? (carCfg()?.[part]?.[key] ?? defaults[part][key]) : (carCfg()?.[key] ?? defaults[key]);
};

const CAR_KEYLESS = 'Once the car has the board’s key';

// a button's switch has three stops (2026-12-08), a radio each: the stop itself is pressed, or the knob for the next one
const CAR_STOPS = { hide: 'Hidden', show: 'Shown', use: 'Usable' };

const CAR_TRI = [
  ['#carCtlClimate', 'climate'],
  ['#carCtlCharging', 'charging'],
  ['#carCtlWindows', 'windows'],
  ['#carCtlDoors', 'doors'],
];

function carStop(sel, stop) {
  const box = $(sel);

  box.dataset.at = stop;
  box.querySelector('.ctw').textContent = CAR_STOPS[stop];
  box.querySelector(`[value="${stop}"]`).checked = true;
}

/** Why a group of controls cannot be turned on yet, or nothing. */
function carBars({ app }, group) {
  if (!['climate', 'charging', 'windows', 'doors', 'unlock'].includes(group)) return '';
  if (!app.signedIn) return 'Once you are signed in to Tesla';

  if (!app.scopes.cmds && !(group === 'charging' && app.scopes.charging)) {
    return 'Not ticked when you signed in to Tesla';
  }

  if (app.fleet?.signed === false) return '';
  return app.fleet?.paired === false || !app.key ? CAR_KEYLESS : '';
}

// a day to reckon by (2026-12-08): the board does not count its hours, nor has it seen the car's yet
const CAR_DAY = { open: 12, shut: 10, charging: 1, driving: 1 }; // hours

/** A month of readings at the intervals in the boxes, as they are typed, in dollars. */
function carEstimate({ month }) {
  const reads = CAR_NUMBERS.filter(([, part]) => part === 'poll').reduce((sum, [sel, part, key]) => {
    const typed = Number($(sel).value);

    return sum + (CAR_DAY[key] * 60) / (typed >= 1 ? typed : carSet(part, key));
  }, 0);

  const cost = reads * 30 * month.perRead;

  return cost < 1 ? cost : Math.round(cost * 10) / 10; // not known closer than that
}

function carEstSync() {
  const said = state.car;

  if (!said?.month.perRead) return; // a server from before it
  const cost = carEstimate(said);
  const budget = Number($('#carBudget').value) || said.month.budget;

  const words =
    cost > budget
      ? `Past your $${budget}, so the board would read it less often`
      : cost > TESLA_GIVES
        ? `$${(cost - TESLA_GIVES).toFixed(2)} of it on your bill`
        : `Tesla’s $${TESLA_GIVES} a month covers it`;

  $('#carEst').textContent = `$${cost.toFixed(2)}`;

  $('#carEstRow small').textContent =
    `${words}. For a day with the board open ${CAR_DAY.open} h, ${CAR_DAY.driving} h of driving and ${CAR_DAY.charging} h of charging; what you press is extra`;

  $('#carReadRow small').textContent =
    `Every ${carSet('poll', 'open')} min, about $${cost.toFixed(2)} a month. $${said.month.spent.toFixed(2)} so far in this one`;
}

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
  const { app, can } = said;
  const begun = !!cfg.clientId || !!cfg.off;

  if (!carPutting) $('#carOn').checked = begun && !cfg.off;

  carRow(
    '#carOnRow',
    begun ? '' : 'Once it is set up, below',
    cfg.off
      ? 'Off: nothing shows and nothing is asked of Tesla. What is set up below is kept'
      : 'Its battery on the status bar, its card, ⌥⌘H',
  );

  for (const box of $('#carParts').querySelectorAll('input')) box.checked = carHas(box.dataset.part);
  carRow('#carPartsRow', off, 'What its place there shows. Also from a right-click on it');
  carAppSync(cfg, said);
  carCarSync(cfg, said);

  if (!carPutting) {
    for (const [sel, part, key] of CAR_NUMBERS) carBox(sel, String(carSet(part, key)));
    for (const [sel, part, key] of CAR_SWITCHES) $(sel).checked = carSet(part, key) && !carBars(said, key);

    for (const [sel, group] of CAR_TRI) {
      const stop = carSet('controls', group);

      carStop(sel, stop === 'use' && carBars(said, group) ? 'show' : stop);
    }
  }

  const left = carSet('alerts', 'open') ? '' : 'With the alert above on';

  for (const [sel, words] of [
    ['#carOpenMinRow', 'What the car last told Tesla. The car itself is asked while it charges or drives'],
    ['#carShutMinRow', 'The same, for the alerts'],
    ['#carChargeMinRow', 'The car itself'],
    ['#carDriveMinRow', 'The car itself'],
    ['#carBudgetRow', GIVES_SAYS],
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

  for (const [group, words] of [
    ['climate', 'On, off and its temperature'],
    ['charging', 'Start, stop and the limit'],
    ['windows', 'Vent them, and close them. Never on the road'],
    ['doors', 'Lock them, when it was left unlocked'],
  ]) {
    const bars = carBars(said, group);

    carRow(CTL_ROW[group], off, bars || words);
    $(`${CTL_ROW[group]} [value="use"]`).disabled = !!(off || bars); // shown it can be all the same
  }

  carRow(
    '#carCtlUnlockRow',
    off || carBars(said, 'unlock') || (carSet('controls', 'doors') === 'use' ? '' : 'With the doors usable'),
    'It asks you first, and never on the road',
  );

  $('#carKeylessRow').hidden = !app.signedIn || !Object.keys(can).some(group => carBars(said, group) === CAR_KEYLESS);

  $('#carReads').classList.toggle('shut', !carFold.read);
  $('#carReadBtn').textContent = carFold.read ? 'Done' : 'Change';
  $('#carReadBtn').setAttribute('aria-expanded', String(carFold.read));

  carEstSync();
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

$('#carParts').innerHTML = CAR_PARTS.map(
  ([part, label]) => `<label><input type="checkbox" data-part="${part}"> ${label}</label>`,
).join('');

$('#carParts').addEventListener('change', () =>
  setCarParts([...$('#carParts').querySelectorAll('input:checked')].map(box => box.dataset.part)),
);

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

for (const [sel, part] of CAR_NUMBERS) {
  if (part !== 'alerts') $(sel).addEventListener('input', carEstSync);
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

for (const [sel, group] of CAR_TRI) {
  const box = $(sel);
  let was = null;

  const to = stop => {
    carStop(sel, stop);
    putCar({ controls: { [group]: stop } }, box);
  };

  box.addEventListener('change', event => to(event.target.value));

  box.addEventListener('pointerdown', () => {
    was = box.dataset.at;
  });

  // pressed where it stands: the next stop there is
  box.addEventListener('click', event => {
    if (!event.detail || (event.target.value ?? was) !== was) return;
    const stops = [...box.querySelectorAll('input:enabled')].map(input => input.value);

    if (stops.length) to(stops[(stops.indexOf(was) + 1) % stops.length]);
  });
}

for (const [sel, key] of CAR_UNITS) {
  $(sel).addEventListener('change', event => putCar({ units: { [key]: event.target.value } }, event.target));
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
  // the row with the setup under it is the chevron's, but for its own buttons
  const button = event.target.closest('button, a') || (event.target.closest('#carLinkedRow') && $('#carSetupBtn'));

  if (!button || button.disabled) return;

  if (button.tagName === 'A') {
    event.preventDefault();
    return carOut(button.dataset.consent !== undefined ? state.car.app.consent : button.href);
  }

  const cfg = carCfg() || {};

  const { phase } = button.closest('.cphh')?.parentElement.dataset || {};

  if (phase) {
    carFold.phase[phase] = button.getAttribute('aria-expanded') !== 'true';
    carSetSync();
  } else if (button.dataset.copy) copySay(button, $(button.dataset.copy).textContent, 'Copied');
  else if (button.id === 'carSetupBtn') {
    Object.assign(carFold, { setup: !carFold.setup, phase: {} });
    carSetSync();
  } else if (button.id === 'carMade') {
    Object.assign(carFold.phase, { app: false, ids: true });
    carSetSync();
    $('#carRegion').focus();
  } else if (button.id === 'carKeyMake') carPost('key', {}, button);
  else if (button.id === 'carKeyCopy') {
    copySay(
      button,
      state.car.app.key.pem,
      `Copied: publish it at https://${cfg.domain || 'your address'}${CAR_KEY_PATH}`,
    );
  } else if (button.id === 'carWorkerCopy') {
    copySay(button, carWorker(state.car.app.key.pem), 'Copied: your key is in it. Paste it over the Worker’s own code');
  } else if (button.id === 'carKeyLook') carPost('key/look', {}, button);
  else if (button.id === 'carReg') carPost('register', {}, button);
  else if (button.id === 'carSign') {
    const said = await carPost('login', {}, button);

    if (said) carOut(said.url);
  } else if (button.id === 'carOutBtn') carPost('logout', {}, button);
  else if (button.id === 'carPairCopy') {
    copySay(button, `https://tesla.com/_ak/${cfg.domain}`, 'Copied: open it on your phone');
  } else if (button.id === 'carPairLook') {
    const said = await carPost('pair', {}, button);

    if (said && !said.app.fleet?.paired) note(button, 'Not yet: the car does not have it');
  } else if (button.id === 'carPairSkip') {
    prefs.carNoKey = true;
    savePrefs();
    carSetSync();
    carDraw();
  } else if (button.id === 'carKeyless') carSettings('#carPairRow');
  else if (button.id === 'carReadBtn') {
    carFold.read = !carFold.read;
    carSetSync();
  } else if (button.id === 'carHome') carPost('home', {}, button);
  else if (button.id === 'carHomeGone') carPost('home', { gone: true }, button);
});
