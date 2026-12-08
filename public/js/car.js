// ---- the car (2026-12-07) ----------------------------------------------------------------------------------------------
// Your Tesla as the server knows it (server/car/car.mjs; `state.car`, the `car` event): a segment on the status bar, its
// parts yours to tick (`prefs.carParts`, 2026-12-08), a click on it the card over the bar (`#carp`, not modal), and ⌥⌘H a
// dialog with its last day, week or month — the battery, the drives, the charges —, or the commands sent (`#carDlg`): nothing
// to press on the car there. Both are
// made of the plan usage's panel (2026-12-08; its classes, css/status-bar.css): a head, a line that says what is so, a row
// with a bar for the battery and one for the climate, and what can be pressed under a rule. What is as it should be is not
// said. What wants a look has a `!`, never red: red on the bar means a chat is asking you. The controls are there as Tesla
// and Settings › Tesla allow them; what opens the car, and what wakes it, is asked first in their place (`carUi.ask`).
// Nothing shows until a car is set up. Its settings are js/car-settings.js.
const carUi = {
  open: false,
  opener: null,
  err: null, // why the last press came to nothing
  ask: null, // what is asked first, on the card: {what, args, wake}
  temp: null, // the temperature being stepped, not sent yet
  tempTimer: 0,
  limit: null, // the charge limit being dragged, the same
  limitTimer: 0,
  sliding: false, // the pointer has it: nothing is drawn over it
  side: 'days', // what the dialog shows: its days, or the log
  log: null, // the commands, as the server gave them last
  days: null, // the history as loaded: {days, points, drives, charges, km…}
  daysBusy: false,
  daysFor: 0,
};

// what the segment can say, in its order: each ticked in Settings › Tesla, or from a right-click on it
const CAR_PARTS = [
  ['logo', 'Tesla logo'],
  ['name', 'Name'],
  ['battery', 'Battery'],
  ['pct', 'Percent'],
  ['range', 'Range'],
  ['cabin', 'Cabin temperature'],
  ['outside', 'Outside temperature'],
  ['doing', 'What it is doing'],
];

const carHas = part => Array.isArray(prefs.carParts) && prefs.carParts.includes(part);

function setCarParts(on) {
  prefs.carParts = CAR_PARTS.map(([part]) => part).filter(part => on.includes(part));
  savePrefs();
  renderBar();
  carSetSync();
}

/** Its rows in a right-click's menu: a part each, ticked as it shows. */
const carPartRows = () => [
  ...CAR_PARTS.map(([part, label]) => ({
    t: label,
    on: carHas(part),
    check: true,
    fn: () =>
      setCarParts(carHas(part) ? prefs.carParts.filter(one => one !== part) : [...(prefs.carParts || []), part]),
  })),
  { hr: true },
  { t: 'Tesla settings…', fn: () => carSettings('#carPartsRow') },
];

// Tesla's own mark (2026-12-08): the section's in Settings, and on the bar
const TESLA_SVG =
  '<svg class="cglyph" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M12 5.362l2.475-3.026s4.245.09 8.471 2.054c-1.082 1.636-3.231 2.438-3.231 2.438-.146-1.439-1.154-1.79-4.354-1.79L12 24 8.619 5.034c-3.18 0-4.188.354-4.335 1.792 0 0-2.146-.795-3.229-2.43C5.28 2.431 9.525 2.34 9.525 2.34L12 5.362l-.004.002H12v-.002zm0-3.899c3.415-.03 7.326.528 11.328 2.28.535-.968.672-1.395.672-1.395C19.625.612 15.528.015 12 0 8.472.015 4.375.61 0 2.349c0 0 .195.525.672 1.396C4.674 1.989 8.585 1.435 12 1.46v.003z"/></svg>';

const BOLT_SVG =
  '<svg class="cbolt" viewBox="0 0 9 12" width="8" height="11" aria-hidden="true"><path d="M5.5 0 0 7h3.5L3 12l6-7.5H5.2z"/></svg>';

const batterySvg = pct =>
  `<svg class="cbat" viewBox="0 0 24 12" width="24" height="12" aria-hidden="true"><rect x=".75" y=".75" width="20" height="10.5" rx="2.5"/><path d="M22.5 4v4"/><rect class="f" x="2.5" y="2.5" width="${Math.max(1, (pct / 100) * 16.5).toFixed(1)}" height="7" rx="1"/></svg>`;

// ---- its numbers, in the car's own units or the settings' (`units`), each with its unit ----------------------------------
const carKm = (km, units, digits = 0) => {
  const said = (units?.miles ? km / 1.609344 : km).toFixed(digits);

  return `${Number(said).toLocaleString('en', { maximumFractionDigits: digits }).replace(/,/g, ' ')} ${units?.miles ? 'mi' : 'km'}`;
};

const carSpeed = (kmh, units) => (units?.miles ? `${Math.round(kmh / 1.609344)} mph` : `${kmh} km/h`);

const carDeg = (celsius, units, digits = 0) => {
  const said = units?.fahrenheit ? (celsius * 9) / 5 + 32 : celsius;

  return `${Number(said.toFixed(units?.fahrenheit ? 0 : digits))}°${units?.fahrenheit ? 'F' : 'C'}`;
};

/** A step of what the climate is set to, in °C: half a degree, or one of Fahrenheit's — to the half the car takes, which is
 *  never another one of those. */
const degStep = (celsius, by, units) =>
  units?.fahrenheit ? Math.round(((Math.round((celsius * 9) / 5 + 32) + by - 32) / 1.8) * 2) / 2 : celsius + by / 2;

/** The server's words as a sentence of the card's. */
const carSays = words => words[0].toUpperCase() + words.slice(1);

const carAsleep = said => said.awake === false;

/** Asleep, and yours to wake: Tesla's tick for the commands is enough, the key is not asked for. */
const carWakes = said => carAsleep(said) && !!said.car?.charge && said.app.scopes.cmds;

/** Left open or unlocked where it matters: not at home. */
const carLeft = car => (car?.left && car.where?.at !== 'home' ? car.left : null);

const TYRE_NAMES = ['front left', 'front right', 'back left', 'back right'];
const lowTyres = car => TYRE_NAMES.filter((name, index) => car.body?.low?.[index]);

/** What wants a look, a word each. */
const carWants = car => [
  ...(carLeft(car) ? [car.body.locked === false ? 'unlocked' : 'open'] : []),
  ...(lowTyres(car).length ? ['a tyre low'] : []),
  ...(car.isLow ? ['low'] : []),
];

/** When it is charged, as far as it goes. */
const chargedAt = charge => (charge.mins == null ? null : hhmm(charge.at + charge.mins * 60_000));

/** How long, in one unit: what it is said of is known to the board's look, not to the minute. */
const howLong = ms => {
  const mins = Math.max(1, Math.round(ms / 60_000));

  return mins < 60 ? `${mins} min` : mins < 48 * 60 ? `${Math.floor(mins / 60)} h` : `${Math.floor(mins / 1440)} days`;
};

const hoursMins = mins =>
  mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${String(mins % 60).padStart(2, '0')}` : ''}`;

// ---- the bar's segment -----------------------------------------------------------------------------------------------------
/** Nothing until a car was read once; signed out since, the way back in. */
function carSeg() {
  const said = state.car;

  if (!said || ['unset', 'off'].includes(said.state)) return [];
  const on = carUi.open ? ' on' : '';

  const quiet = (words, tip) => [
    `<button class="seg car none${on}" id="sbCar" title="${esc(tip)}">${TESLA_SVG}<span>${words}</span><b>!</b></button>`,
  ];

  if (said.state === 'signin') {
    return said.name ? quiet('Tesla: sign in', 'Tesla let the sign-in go — a click goes to it') : [];
  }

  if (said.state === 'nocar') return quiet('pick a car', 'Your account has more than one car — a click picks it');
  const { car } = said;

  if (!car?.charge) {
    if (said.error) return quiet('not read', said.error.words);
    return [`<button class="seg car none${on}" id="sbCar" title="Not read yet">${TESLA_SVG}<span>…</span></button>`];
  }

  const { charge, climate, units } = car;
  const asleep = carAsleep(said);
  const range = charge.rangeKm == null ? '' : carKm(charge.rangeKm, units);
  const deg = value => (value == null ? '' : carDeg(value, units)); // asleep, the last one: the bar says it sleeps
  const cabin = deg(climate?.inside);
  const outside = deg(climate?.outside);
  const left = carLeft(car);

  // what the car does; over it, what wants a look
  const does = asleep
    ? 'asleep'
    : left
      ? car.body.locked === false
        ? 'unlocked'
        : 'open'
      : car.driving
        ? car.drive.gear
        : '';

  const going = car.charging && charge.limit != null && carHas('doing') ? `→ ${charge.limit}%` : '';

  const words = [
    carHas('range') && range,
    carHas('cabin') && cabin && (carHas('outside') && outside ? `${cabin} in` : cabin),
    carHas('outside') && outside && `${outside} out`,
    carHas('doing') && (asleep && carWakes(said) ? `<span class="czz">${does}</span>` : does), // a press on it asks
  ].filter(Boolean);

  const wants = carWants(car);
  const figures = carHas('battery') || carHas('pct');

  const tip = [
    `${said.name || said.model}: ${charge.pct}%${range ? ` · ${range}` : ''}${cabin ? ` · ${cabin} in the cabin` : ''}`,
    carHead(said),
    ...(wants.length ? [`wants a look: ${wants.join(', ')}`] : []),
    `as of ${whenPast(charge.at)}`,
    ...(said.error ? [said.error.words] : []),
    ...(carWakes(said) && carHas('doing') ? ['Click on asleep to wake it'] : []),
    'Click for the card · right-click for what shows here · ⌥⌘H for its last days',
  ].join('\n');

  // a narrow window keeps the figures alone (.krt goes); with none ticked, the words are what there is
  const inside = [
    carHas('logo') ? TESLA_SVG : '',
    carHas('name') ? `<span class="cnm${figures ? ' krt' : ''}">${esc(said.name || said.model)}</span>` : '',
    carHas('battery') ? batterySvg(charge.pct) : '',
    carHas('pct')
      ? `<b${wants.length ? ' class="cwant"' : ''}>${wants.length ? '!' : ''}${rn('car', charge.pct)}%</b>`
      : '',
    car.charging && figures ? BOLT_SVG : '',
    going ? `<span${figures ? ' class="krt"' : ''}>${going}</span>` : '',
    words.length
      ? `<span${figures ? ' class="krt"' : ''}>${carHas('pct') || going || (carHas('name') && !figures) ? '· ' : ''}${words.join(' · ')}</span>`
      : '',
  ].join('');

  return [
    `<button class="seg car${on}${asleep ? ' zz' : car.charging ? ' chg' : ''}" id="sbCar" aria-haspopup="dialog" aria-expanded="${carUi.open}" title="${esc(tip)}">${inside || TESLA_SVG}${wants.length ? `${carHas('pct') ? '' : '<b class="cbang">!</b>'}<span class="vh"> wants a look</span>` : ''}</button>`,
  ];
}

// ---- the card ----------------------------------------------------------------------------------------------------------------
/** A time gone by: the minute today, the day before it else. */
const whenPast = ts => (dayOf(ts) === 'Today' ? hhmm(ts) : `${dayOf(ts)} ${hhmm(ts)}`);

// the marks of what can be pressed and of the log, in no colour: lit is the ink (2026-12-08)
const CAR_ICON = {
  moon: '<path d="M13 9.5A5.5 5.5 0 0 1 6.5 3 5.5 5.5 0 1 0 13 9.5Z"/>',
  bolt: '<path d="M8.8 1.8 3.8 9h3.7l-.6 5.2L12 7H8.2z"/>',
  heat: '<path d="M6.2 9.3V3.6a1.8 1.8 0 0 1 3.6 0v5.7a3 3 0 1 1-3.6 0Z"/><path d="M8 6.2v5"/>',
  fan: '<path d="M8 8.2c-.9-2.6-.6-5.2 1.3-6 1.6-.6 2.7 1 1.9 2.7-.6 1.3-2 2.3-3.2 3.3Zm0 0c2.6-.9 5.2-.6 6 1.3.6 1.6-1 2.7-2.7 1.9C10 10.8 9 9.4 8 8.2Zm0 0c.9 2.6.6 5.2-1.3 6-1.6.6-2.7-1-1.9-2.7.6-1.3 2-2.3 3.2-3.3Zm0 0c-2.6.9-5.2.6-6-1.3-.6-1.6 1-2.7 2.7-1.9C6 5.6 7 7 8 8.2Z"/>',
  locked: '<rect x="3.5" y="7.2" width="9" height="6.3" rx="1.6"/><path d="M5.5 7.2V5a2.5 2.5 0 0 1 5 0v2.2"/>',
  unlocked: '<rect x="3.5" y="7.2" width="9" height="6.3" rx="1.6"/><path d="M5.5 7.2V5a2.5 2.5 0 0 1 4.8-1"/>',
  window: '<path d="M2 12.5V9l4-5.2a1.5 1.5 0 0 1 1.2-.6H14v9.3z"/>',
  windowOpen: '<path d="M2 12.5V9l4-5.2a1.5 1.5 0 0 1 1.2-.6H14v9.3zM2.4 8.6H14"/>',
  days: '<path d="M2.5 12.5 6 8.5l2.5 2 5-6.5M13.5 7.5V4H10"/>',
  set: '<path d="M2.5 4.5h6M12 4.5h1.5M2.5 11.5H4M7.5 11.5h6"/><circle cx="10.2" cy="4.5" r="1.7"/><circle cx="5.8" cy="11.5" r="1.7"/>',
};

const carIcon = name => `<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true">${CAR_ICON[name] || ''}</svg>`;

/** Where it stands, as far as it is known and you set a home. */
const carAt = ({ where, units }) =>
  where?.at === 'home'
    ? 'at home'
    : where?.at === 'away' && where.km != null
      ? `${carKm(where.km, units, where.km < 10 ? 1 : 0)} from home`
      : where?.at === 'away'
        ? 'away from home'
        : '';

/** What is so, in a few words: the card's first line, the bar's tooltip, the launcher's row. */
function carHead(said) {
  const { car } = said;
  const { charge, drive, units } = car;
  const at = carAt(car);

  if (carAsleep(said)) return `Asleep${at && ` ${at}`}`;
  if (car.driving) return drive.kmh ? `Driving, ${carSpeed(drive.kmh, units)}` : 'On the road';
  if (charge.state === 'starting') return 'Starting to charge';
  if (car.charging) return charge.limit == null ? 'Charging' : `Charging to ${charge.limit}%`;
  if (carLeft(car)) return `Left ${car.body.locked === false ? 'unlocked' : 'open'}${at && `, ${at}`}`;
  return `Parked${at && ` ${at}`}`;
}

const PLUG_SAYS = {
  complete: 'Charged to its limit',
  nopower: 'Plugged in, no power at the charger',
  stopped: 'Plugged in, not charging',
};

/** The line under it: what else there is to know, and nothing that is as it should be but the lock. */
function carSub(said) {
  const { car } = said;
  const { body, charge, drive } = car;
  const open = body?.open || [];
  const low = lowTyres(car);

  const road =
    car.driving && drive.to
      ? `To ${drive.to}${drive.mins == null ? '' : ` in ${hoursMins(Math.round(drive.mins))}`}${drive.pctThere == null ? '' : `, with ${drive.pctThere}% left`}`
      : '';

  const power =
    car.charging && charge.state !== 'starting'
      ? [charge.mins == null ? '' : `Done at ${chargedAt(charge)}`, charge.kw ? `${charge.kw} kW` : '']
          .filter(Boolean)
          .join(', ')
      : '';

  return [
    carAsleep(said) && said.asleepAt ? `For ${howLong(Date.now() - said.asleepAt)}` : '',
    road,
    power,
    car.driving || body?.locked == null ? '' : body.locked ? 'Locked' : carLeft(car) ? '' : 'Unlocked', // left so, said above
    open.length
      ? carSays(`${open.slice(0, 2).join(', ')}${open.length > 2 ? ` and ${open.length - 2} more` : ''} open`)
      : '',
    low.length ? `The ${low.join(' and ')} tyre${low.length > 1 ? 's are' : ' is'} low` : '',
    carAsleep(said) ? '' : PLUG_SAYS[charge.state] || '',
  ]
    .filter(Boolean)
    .map(words => `${words}.`)
    .join(' ');
}

/** The battery: the usage's row, its tick the charge limit — where the charge is yours to set, the tick is what you drag. */
function batteryRow(said) {
  const { car } = said;
  const { charge, units } = car;
  const limit = carUi.limit ?? charge.limit;
  const [least, most] = charge.limits || [50, 100];
  const charging = car.charging && !carAsleep(said);
  const color = carAsleep(said) ? 'muted' : charging ? 'idle' : 'ink';

  const tick =
    limit == null
      ? ''
      : said.can.charging === 'on'
        ? `<input type="range" class="climit" data-do="chargeLimit" min="${least}" max="${most}" step="${limit % 5 ? 1 : 5}" value="${limit}" style="--from:${least}%;--span:${most - least}%" aria-label="Charge limit" aria-valuetext="${limit}%" title="The charge limit: drag it"${said.doing ? ' disabled' : ''}>`
        : `<b style="left:${limit}%"></b>`;

  const under = [
    charge.rangeKm == null ? '' : carKm(charge.rangeKm, units),
    car.charging && charge.addedKwh ? `+${charge.addedKwh} kWh` : '',
  ];

  return `<div class="uw cbatt${charging ? ' chg' : ''}"><div class="l1"><span class="n">battery</span><span class="p">${car.isLow ? '!' : ''}${charge.pct}%</span></div><span class="ubar"><i style="width:${charge.pct}%;--u:var(--${color})"></i>${tick}</span><div class="l3"><span>${under.filter(Boolean).join(' · ')}</span><span class="clim">${limit == null ? '' : `<i class="upk"></i>limit <span class="upn">${limit}%</span>`}</span></div></div>`;
}

// the temperatures' bar: one scale whatever the day, so a degree is always at its place
const [COLDEST, HOTTEST] = [-10, 40];
const tempAt = celsius => Math.max(0, Math.min(100, ((celsius - COLDEST) / (HOTTEST - COLDEST)) * 100)).toFixed(1);
const tempColor = celsius => (celsius < 15 ? 'tk-doing' : celsius <= 26 ? 'idle' : 'spend'); // cold, mild, hot

/** The temperatures, the battery's way (2026-12-08): filled to the one inside, outside's the tick. Asleep nothing is
 *  measured: they are the last ones, in grey, and when they were read. With the climate on, what it is set to is stepped here. */
function climateRow(said) {
  const { climate, units } = said.car;

  const asleep = carAsleep(said);
  const on = !!climate?.on && !asleep;

  if (!climate || (climate.inside == null && !on)) return '';
  const { inside, outside } = climate;
  const old = inside != null && (asleep || climate.tempAt != null);
  const set = carUi.temp ?? climate.set;
  const [least, most] = climate.range;

  const step = (by, sign, word) => {
    const to = degStep(set, by, units);
    const says = `${units?.fahrenheit ? 'A' : 'Half a'} degree ${word}`;

    return `<button type="button" data-step="${by}" aria-label="${says}" title="${says}"${said.doing || to < least || to > most ? ' disabled' : ''}>${sign}</button>`;
  };

  const aim =
    !on || set == null
      ? ''
      : said.can.climate === 'on'
        ? `<span class="ugt">${step(-1, '−', 'less')}<b>${carDeg(set, units, 1)}</b>${step(1, '+', 'more')}</span>`
        : carDeg(set, units, 1);

  const now = inside == null ? '' : carDeg(inside, units);

  const bar =
    inside == null
      ? ''
      : `<span class="ubar"><i style="width:${tempAt(inside)}%;--u:var(--${old ? 'muted' : tempColor(inside)})"></i>${outside == null ? '' : `<b style="left:${tempAt(outside)}%"></b>`}</span>`;

  const under = [
    asleep ? '' : `climate ${on ? 'on' : 'off'}`,
    old ? `last read ${whenPast(climate.tempAt ?? climate.at)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return `<div class="uw cclim"><div class="l1"><span class="n">inside</span><span class="p">${[now, aim].filter(Boolean).join('<span aria-label="to"> → </span>')}</span></div>${bar}<div class="l3"><span>${esc(under)}</span><span>${outside == null ? '' : `${bar && '<i class="upk"></i>'}outside ${carDeg(outside, units)}`}</span></div></div>`;
}

// ---- its controls --------------------------------------------------------------------------------------------------------------
const CAN_SAYS = {
  scope: 'Not all its controls were ticked when you signed in.',
  pair: 'Its controls want the board’s key on the car.',
};

// what a question says it would do
const ASK_SAYS = {
  climateOn: () => 'turn the climate on',
  climateOff: () => 'turn the climate off',
  temperature: ({ celsius }, units) => `set ${carDeg(celsius, units, 1)}`,
  chargeStart: () => 'start charging',
  chargeStop: () => 'stop charging',
  chargeLimit: ({ percent }) => `set the limit to ${percent}%`,
  windowsVent: () => 'vent the windows',
  windowsClose: () => 'close the windows',
  lock: () => 'lock it',
  unlock: () => 'unlock it',
};

// each command's mark in the log
const ACT_ICON = {
  wake: 'moon',
  climateOn: 'fan',
  climateOff: 'fan',
  temperature: 'heat',
  chargeStart: 'bolt',
  chargeStop: 'bolt',
  chargeLimit: 'bolt',
  windowsVent: 'windowOpen',
  windowsClose: 'window',
  lock: 'locked',
  unlock: 'unlocked',
};

// its buttons (2026-12-08): each hidden, shown or usable by its switch in Settings (`can`)
const CAR_BUTTONS = ['climate', 'charging', 'windows', 'doors'];

// why a button does nothing yet: its press is the way to its row in Settings
const CAN_NOT = {
  off: 'Only shown',
  signin: 'Not signed in to Tesla',
  scope: 'Not ticked when you signed in to Tesla',
  pair: 'The car does not have the board’s key',
};

const CHARGE_STANDS = {
  charging: 'On',
  starting: 'Starting',
  stopped: 'Stopped',
  nopower: 'No power',
  complete: 'At its limit',
  unplugged: 'Unplugged',
};

const NOT_DRIVING = 'Not while it drives';
const carStands = (is, yes, no) => (is == null ? 'Not known' : is ? yes : no);

/** Each as the car has it now: its mark, lit while on, open or unlocked; how it stands; what a press does, whose switch
 *  lets it (`by`), and why there is nothing to press just now (`not`). */
const BUTTON_OF = {
  climate: ({ climate }) => ({
    name: 'Climate',
    icon: 'fan',
    lit: climate?.on,
    says: carStands(climate?.on, 'On', 'Off'),
    what: climate?.on ? 'climateOff' : 'climateOn',
  }),
  charging: ({ charge, charging }) => ({
    name: 'Charge',
    icon: 'bolt',
    lit: charging,
    says: CHARGE_STANDS[charge.state] || 'Not known',
    what: charging ? 'chargeStop' : 'chargeStart',
    not: { complete: 'Raise its limit to charge on', unplugged: 'Plug it in first' }[charge.state],
  }),
  windows: ({ body, driving }) => ({
    name: 'Windows',
    icon: body?.windows ? 'windowOpen' : 'window',
    lit: body?.windows,
    says: carStands(body?.windows, 'Open', 'Closed'),
    what: body?.windows ? 'windowsClose' : 'windowsVent',
    not: driving && NOT_DRIVING,
  }),
  doors: ({ body, driving }, can) => ({
    name: 'Doors',
    icon: body?.locked === false ? 'unlocked' : 'locked',
    lit: body?.locked === false,
    says: carStands(body?.locked, 'Locked', 'Unlocked'),
    what: body?.locked ? 'unlock' : 'lock',
    by: body?.locked && can.doors === 'on' ? 'unlock' : 'doors',
    not: body?.locked && driving && NOT_DRIVING,
  }),
};

const CTL_ROW = {
  climate: '#carCtlClimateRow',
  charging: '#carCtlChargingRow',
  windows: '#carCtlWindowsRow',
  doors: '#carCtlDoorsRow',
  unlock: '#carCtlUnlockRow',
};

/** The buttons the card has, always in the same places. One with nothing to press says how things stand, with no disc. */
const carButtons = ({ car, can, doing }) =>
  CAR_BUTTONS.filter(button => can[button] !== 'hidden').map(button => {
    const { name, icon, lit, says, what, by = button, not } = BUTTON_OF[button](car, can);
    const asking = doing?.what === what;
    const inside = `<i>${carIcon(icon)}</i><b>${name}</b><small>${asking ? 'Asking…' : says}</small>`;
    const look = lit ? ' lit' : '';

    if (can[by] !== 'on') {
      const why = `${CAN_NOT[can[by]] || CAN_NOT.off}: Settings › Tesla`;

      return `<button type="button" class="no${look}" data-set="${CTL_ROW[by]}" title="${why}">${inside}</button>`;
    }

    return not
      ? `<button type="button" class="no${look}" disabled title="${not}">${inside}</button>`
      : `<button type="button" class="${asking ? 'asking' : ''}${look}" data-do="${what}" title="${carSays(ASK_SAYS[what]({}))}"${doing ? ' disabled' : ''}>${inside}</button>`;
  });

/** The card's foot: what can be pressed — in its place, what is being asked of you, or how far the car is with waking. */
function carPressable(said) {
  const { doing } = said;
  const { ask } = carUi;

  if (['waking', 'reading'].includes(doing?.step)) {
    return `<div class="ugraph" role="status"><span><b>${doing.step === 'waking' ? 'Waking it…' : 'It is up. Reading it…'}</b> Most cars take half a minute.</span></div>`;
  }

  if (ask) {
    const does = ASK_SAYS[ask.what]?.(ask.args, said.car.units);

    const [words, yes] = ask.wake
      ? [`<b>Wake it${does ? ` and ${does}` : ' for fresh numbers'}?</b> Up to a minute, and 2¢.`, 'Wake it']
      : [`<b>${carSays(does)}?</b>`, 'Unlock'];

    return `<div class="ugraph" role="group" aria-label="Asked first"><span>${words}</span><div class="ugt"><button type="button" aria-pressed="true" data-car="yes">${yes}</button><button type="button" data-car="no">Not now</button></div></div>`;
  }

  const buttons = carButtons(said);

  return buttons.length
    ? `<div class="ugraph"><div class="cpress${buttons.length > 3 ? ' two' : ''}">${buttons.join('')}</div></div>`
    : '';
}

// ---- what was asked of it -----------------------------------------------------------------------------------------------------
// the log's words (2026-12-08)
const ACT_SAYS = {
  wake: () => 'Wake it',
  climateOn: () => 'Climate on',
  climateOff: () => 'Climate off',
  temperature: (value, units) => `Temperature to ${carDeg(value, units, 1)}`,
  chargeStart: () => 'Start charging',
  chargeStop: () => 'Stop charging',
  chargeLimit: value => `Charge limit to ${value}%`,
  windowsVent: () => 'Vent the windows',
  windowsClose: () => 'Close the windows',
  lock: () => 'Lock',
  unlock: () => 'Unlock',
  trunk: () => 'The trunk', // no longer sent (2026-12-08), nor the lights: what was is in the log for its year
  flash: () => 'Flash the lights',
};

const actWords = (act, units) => ACT_SAYS[act.what]?.(act.value, units) || act.what;

async function carLogLoad() {
  const id = state.car?.last?.id ?? 0;

  if (carUi.logFor === id) return;
  carUi.logFor = id;

  try {
    carUi.log = await api('GET', '/api/car/log');
  } catch {
    carUi.logFor = null; // asked again with the next word of the car
  }

  if ($('#carDlg').open) carDaysDraw();
}

/** Every command this board sent, by day, the newest first; under one that was not just done, what became of it. */
function carLogHtml() {
  const { log } = carUi;
  const units = state.car?.car?.units;

  if (!log) return '<p class="krnone">Reading…</p>';

  if (!log.acts.length) {
    return '<p class="krnone">Nothing yet. What you press on the card is listed here, with what came of it.</p>';
  }

  const row = act => {
    const under = [
      act.came === 'refused' && `Not done: ${act.words || 'no reason given'}`,
      act.came === 'unsure' && 'No answer came back: it may have been done all the same',
      act.woke && 'The car was woken for it',
    ].filter(Boolean);

    return `<li><time>${hhmm(act.at)}</time><span class="n">${carIcon(ACT_ICON[act.what])}${act.came === 'done' ? '' : '!'}${esc(actWords(act, units))}</span><span>${esc(under.join('. '))}</span></li>`;
  };

  return `${carByDay('acts', 'The commands this board sent', log.acts, act => act.at, row)}<p class="ugc">Sent from this board, not from your phone. Kept a year.</p>`;
}

/** A list by its days, the newest first, as it is given; it scrolls by itself. */
function carByDay(name, says, list, atOf, rowOf) {
  const days = new Map();

  for (const one of list) {
    const day = dayOf(atOf(one));

    if (!days.has(day)) days.set(day, []);
    days.get(day).push(one);
  }

  return `<div class="clog ${name}" data-list="${name}" tabindex="0" role="region" aria-label="${says}">${[...days]
    .map(([day, ones]) => `<h4>${esc(day)}</h4><ol>${ones.map(rowOf).join('')}</ol>`)
    .join('')}</div>`;
}

// what Tesla gives (2026-12-08): the card's tooltip and Settings say it alike
const TESLA_GIVES = 10; // dollars a month off the bill
const GIVES_SAYS = `Tesla gives your app $${TESLA_GIVES} a month for free; 500 reads are a dollar`;

/** The card's last line: what the month's calls came to, of the dollars Tesla takes off the bill or as many as Settings says,
 *  then the days and the settings, a mark each. */
function footRow(month) {
  const percent = Math.min(100, Math.round((month.spent / month.budget) * 100));

  const calls = [
    [month.reads, 'reading'],
    [month.commands, 'command'],
    [month.wakes, 'wake'],
  ]
    .filter(([count]) => count)
    .map(([count, what]) => `${count} ${what}${count > 1 ? 's' : ''}`)
    .join(', ');

  const mark = (what, icon, says, tip) =>
    `<button type="button" class="cib" data-car="${what}" aria-label="${says}" title="${tip}">${carIcon(icon)}</button>`;

  return `<div class="cfoot"><span class="ccred" title="${esc(`${GIVES_SAYS}. This month: ${calls || 'nothing asked yet'}. It starts over on the 1st`)}"><span>usage credits</span><span class="ubar"><i style="width:max(${percent}%, ${month.spent ? 2 : 0}px);--u:var(--spend)"></i></span><span>${hotMark(percent)}<b>$${month.spent.toFixed(2)}</b> of $${month.budget}</span></span>${mark('more', 'days', 'History', 'History: its battery’s last days, the commands sent · ⌥⌘H')}${mark('set', 'set', 'Settings', 'Settings › Tesla')}</div>`;
}

// ---- the card's inside: the plan usage's panel (2026-12-08), its head, its first line, its rows, its foot --------------------
function carCard(said) {
  const { car, month } = said;
  const at = car?.charge?.at;

  const head = `<div class="uhd"><span>${esc(said.name || said.model || 'The car')}</span><span>${said.reading ? 'asking…' : at ? `as of ${esc(whenPast(at))}` : ''}<button type="button" class="cib" data-car="read" title="Ask the car again. Asleep, it is left to sleep" aria-label="Ask the car again"${said.reading ? ' disabled' : ''}>${ICON.reload}</button></span></div>`;

  const foot = footRow(month);

  if (!car?.charge) {
    const words = said.error?.words || (said.reading ? 'Asking Tesla…' : 'Tesla has said nothing of it yet');

    return `${head}<p class="krnone">${esc(words)}</p>${foot}`;
  }

  const wrong =
    (carUi.err && carSays(carUi.err)) ||
    (said.error && `Not read: ${said.error.words}`) ||
    (month.held === 'spent' && `This month’s $${month.budget} is spent: it is read only when you ask`) ||
    '';

  const words = `${esc(carHead(said))}.`;

  // *Asleep* alone is what is pressed, not where it is (2026-12-08)
  const first = `<b>${
    carWakes(said) && !said.doing
      ? words.replace(
          'Asleep',
          '<button type="button" class="czz" data-car="wake" title="Wake it, and read it again" aria-label="Asleep: wake it, and read it again">Asleep</button>',
        )
      : words
  }</b>`;

  // a car you chose only to show has nothing missing
  const why = [...new Set(Object.values(said.can))].filter(
    word => CAN_SAYS[word] && !(word === 'pair' && prefs.carNoKey),
  );

  return `${head}${wrong ? `<div class="uerr" role="alert">${esc(wrong)}</div>` : ''}<div class="uverd">${first}<span>${esc(carSub(said))}</span></div><div class="uws">${batteryRow(said)}${climateRow(said)}</div>${carPressable(said)}${
    why.length
      ? `<div class="utrack">${esc(why.map(word => CAN_SAYS[word]).join(' '))} <button type="button" data-set="${why.includes('pair') ? '#carPairRow' : '#carSignRow'}">Settings › Tesla</button></div>`
      : ''
  }${foot}`;
}

// ---- drawing it --------------------------------------------------------------------------------------------------------------
/** A box drawn anew keeps the keys where they were: the same control, by what it does. */
function carPut(box, html) {
  const held = document.activeElement !== box && box.contains(document.activeElement) ? document.activeElement : null;

  const same =
    held &&
    ['keep', 'do', 'step', 'car', 'set', 'days', 'side']
      .filter(name => held.dataset[name])
      .map(name => `[data-${name}="${held.dataset[name]}"]`)[0];

  const tops = [...box.querySelectorAll('.clog')].map(list => [list.dataset.list, list.scrollTop]);

  if (!setHtml(box, html)) return;
  fillAges(box);
  for (const [name, top] of tops) if (top) box.querySelector(`.clog[data-list="${name}"]`)?.scrollTo(0, top);
  if (!held) return;

  const next =
    (same && box.querySelector(`${same}:not(:disabled)`)) || box.querySelector('[data-car="read"]:not(:disabled)');

  (next || box.closest('dialog, #carp'))?.focus({ preventScroll: true });
}

function carDraw() {
  const said = state.car;

  if (!said || carUi.sliding) return;

  if (carUi.open) {
    carPut($('#carp'), carCard(said));
    carPlace();
  }

  if ($('#carDlg').open) carDaysDraw();
}

/** The server's word on the car: the bar, the card, the dialog, the settings. */
function carTake(said) {
  if (said?.turn < state.car?.turn) return; // said before what is shown, and late
  state.car = said;
  if (said?.car?.climate?.set === carUi.temp) carUi.temp = null; // done
  if (said?.car?.charge?.limit === carUi.limit && !carUi.sliding) carUi.limit = null;
  if (carUi.ask?.wake && said?.awake !== false) carAnswered(); // up by itself

  if (!said || !['ok', 'unknown'].includes(said.state)) {
    carClose();
    if ($('#carDlg').open) $('#carDlg').close();
  }

  renderBar();
  carDraw();
  carSetSync();
  if (!$('#carDlg').open) return;
  if (said.readAt !== carUi.daysFor) carDaysLoad();
  carLogLoad();
}

/** Over the bar, beside its segment: read, then written. */
function carPlace() {
  const panel = $('#carp');
  const rect = $('#sbCar')?.getBoundingClientRect();
  const barTop = $('#sbar').getBoundingClientRect().top;
  const width = panel.offsetWidth || 300;
  const left = rect?.width ? Math.max(8, Math.min(rect.left, innerWidth - width - 8)) : innerWidth - width - 8;

  panel.style.left = `${Math.round(left)}px`;
  panel.style.bottom = `${Math.round(innerHeight - barTop + 6)}px`;
  panel.style.maxHeight = `${Math.round(barTop - 14)}px`;
}

/** Whether there is a car to show; else Settings › Tesla, on what is left to do. */
function carReady() {
  if (['ok', 'unknown'].includes(state.car?.state)) return true;
  carClose();
  carSettings();
  return false;
}

function carOpen() {
  if (carUi.open || !carReady()) return;
  carUi.open = true;
  carUi.err = null;
  carUi.opener = document.activeElement !== document.body ? document.activeElement : null;
  $('#carp').hidden = false;
  renderBar();
  carDraw();
  repostPane(); // the app's pages go down under it, as under a dialog
  if (inApp) post({ type: 'focus' });
  $('#carp').focus({ preventScroll: true });
  carAskOld();
}

function carClose(back = false) {
  if (!carUi.open) return;
  const had = $('#carp').contains(document.activeElement);

  carUi.open = false;
  $('#carp').hidden = true;
  setHtml($('#carp'), '');
  carLetGo();
  renderBar();
  repostPane();
  if (back && had) ($('#sbCar') || carUi.opener)?.focus({ preventScroll: true });
  carUi.opener = null;
}

/** What is old is asked again as it is looked at; the server holds it to the car's sleep and the month's money. */
const carAskOld = () => api('POST', '/api/car/open', {}).then(carTake, () => {});

/** ⌥⌘H: the car's last days, or the log (`side`); again closes it; not set up, where it is. */
function carToggle(side = 'days') {
  const dlg = $('#carDlg');

  if (dlg.open) return dlg.close();
  if (!carReady()) return;
  carUi.side = side;
  carClose();
  if (inApp) post({ type: 'focus' });
  carDaysDraw();
  dlg.showModal();
  repostPane();
  dlg.focus();
  carDaysLoad();
  carLogLoad();
  carAskOld();
}

function carSide(side) {
  carUi.side = side;
  carDaysDraw();
}

$('#carDlg').addEventListener('click', event => {
  if (event.target === event.currentTarget) event.currentTarget.close(); // the backdrop
});

// ---- a press ------------------------------------------------------------------------------------------------------------------
/** The card put away: what was asked first is not done, nor is a limit set on a sleeping car, which would ask. */
function carLetGo() {
  carUi.sliding = false;
  if (carUi.ask || (state.car && carAsleep(state.car))) carAnswered();
}

/** The question gone, and with it a limit or a temperature that waited for its answer. */
function carAnswered() {
  carUi.ask = null;
  clearTimeout(carUi.tempTimer);
  clearTimeout(carUi.limitTimer);
  carUi.temp = null;
  carUi.limit = null;
}

/** Asked first, on the card in its buttons' place: what opens the car, and what wakes it — with nothing else to do (`wake`)
 *  when *Asleep* itself was pressed, on the card or the bar. */
function carAskFirst(what, args = {}) {
  carOpen();
  if (!carUi.open) return;
  carUi.err = null;
  carUi.ask = { what, args, wake: carAsleep(state.car) };
  carDraw();
  if (what !== 'chargeLimit') $('#carp [data-car="yes"]')?.focus({ preventScroll: true }); // its slider keeps the keys
}

const carWakeAsk = () => carWakes(state.car) && !state.car.doing && carAskFirst('wake');

function carYes() {
  const { what, args, wake } = carUi.ask;

  carUi.ask = null;
  $('#carp').focus({ preventScroll: true }); // the question goes with its buttons
  if (what === 'wake') carSend('/api/car/wake', {});
  else carSend('/api/car/act', { do: what, ...args, wake });
}

function carNo() {
  carAnswered();
  carDraw();
  $('#carp').focus({ preventScroll: true });
}

/** One control, as it is pressed. */
function carDo(what, args = {}) {
  if (what === 'unlock' || carAsleep(state.car)) carAskFirst(what, args);
  else carSend('/api/car/act', { do: what, ...args, wake: false });
}

/** Sent. Why not is said on the card; that put away meanwhile, at the bar: it does not come back over your keys. */
async function carSend(path, body) {
  carUi.err = null;
  carDraw();

  try {
    carTake(await api('POST', path, body));
  } catch (error) {
    const { do: what, wake: _wake, ...args } = body;

    if (error.body?.why === 'wake' && carUi.open) {
      state.car.awake = false; // asleep since it was read
      return carAskFirst(what, args);
    }

    if (what === 'temperature') carUi.temp = null;
    if (what === 'chargeLimit') carUi.limit = null;
    if (carUi.open) carUi.err = error.message;
    else note($('#sbCar'), carSays(error.message), true);
    carDraw();
  }
}

/** A step of the temperature: shown at once, sent once you stop. */
function carStep(by) {
  const { climate, units } = state.car?.car || {};

  if (!climate) return;
  const to = degStep(carUi.temp ?? climate.set, by, units);

  carUi.temp = Math.min(climate.range[1], Math.max(climate.range[0], to));
  clearTimeout(carUi.tempTimer);
  carDraw();

  carUi.tempTimer = setTimeout(carStepped, 900);
}

/** Sent after what the car is at: *Warm to 22°C* pressed right on the step is asked first. */
function carStepped() {
  const celsius = carUi.temp;

  if (celsius == null) return;

  if (state.car?.doing) {
    carUi.tempTimer = setTimeout(carStepped, 900);
    return;
  }

  if (celsius === state.car?.car?.climate?.set) carUi.temp = null;
  else carDo('temperature', { celsius });
}

/** The limit dragged, or stepped by the arrows: said as it goes, sent once you let go of it. */
function carSlide(slider) {
  carUi.ask = null; // of another limit
  carUi.limit = Number(slider.value);
  slider.setAttribute('aria-valuetext', `${carUi.limit}%`);
  slider.closest('.uw').querySelector('.clim .upn').textContent = `${carUi.limit}%`;
  if (!carUi.sliding) carDraw(); // by its keys
  clearTimeout(carUi.limitTimer);
  carUi.limitTimer = setTimeout(carSlid, 700);
}

function carSlid() {
  const percent = carUi.limit;

  if (percent == null) return;

  if (carUi.sliding || state.car?.doing) {
    carUi.limitTimer = setTimeout(carSlid, 700);
    return;
  }

  if (percent !== state.car?.car?.charge?.limit) return carDo('chargeLimit', { percent });
  carUi.limit = null;
  carDraw();
}

async function carAskNow() {
  carUi.err = null;

  try {
    carTake(await api('POST', '/api/car/read', {}));
  } catch (error) {
    carUi.err = error.message;
    carDraw();
  }
}

function carPress(event) {
  const button = event.target.closest('button');

  if (!button || button.disabled) return;
  const { do: what, step, car, set, days, side } = button.dataset;

  if (what) carDo(what);
  else if (step) carStep(Number(step));
  else if (days) {
    prefs.carDays = Number(days);
    savePrefs();
    carDaysDraw();
    carDaysLoad();
  } else if (car === 'read') carAskNow();
  else if (car === 'wake') carWakeAsk();
  else if (car === 'yes') carYes();
  else if (car === 'no') carNo();
  else if (side) carSide(side);
  else if (car === 'more') carToggle();
  else if (car === 'close') $('#carDlg').close();
  else if (car === 'set' || set) {
    carClose();
    if ($('#carDlg').open) $('#carDlg').close();
    carSettings(set);
  }
}

$('#carp').addEventListener('click', carPress);
$('#carDlg').addEventListener('click', carPress);

$('#carp').addEventListener('input', event => {
  if (event.target.matches('.climit')) carSlide(event.target);
});

$('#carp').addEventListener('pointerdown', event => {
  if (event.target.matches('.climit:not(:disabled)')) carUi.sliding = true;
});

for (const gone of ['pointerup', 'pointercancel']) {
  addEventListener(gone, () => {
    if (!carUi.sliding) return;
    carUi.sliding = false;
    setTimeout(carDraw); // what came meanwhile — after the press's click, which the card has to hear
  });
}

// the card put away by a click anywhere else, or esc — before the board's own esc (window's capture runs first). By id:
// the segment clicked is drawn anew under the click, and the path holds the node that was
document.addEventListener('click', event => {
  const path = event.composedPath();

  if (path.some(el => el.id === 'sbCar')) {
    if (path.some(el => el.classList?.contains('czz')) && !carUi.ask && !state.car?.doing) carWakeAsk();
    else if (carUi.open) carClose(true);
    else carOpen();
    return;
  }

  if (carUi.open && !path.some(el => ['carp', 'ctxm'].includes(el.id))) carClose();
});

addEventListener(
  'keydown',
  event => {
    if (event.key !== 'Escape' || !carUi.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    carClose(true);
  },
  true,
);

addEventListener('resize', () => carUi.open && carPlace());

// ---- its last days --------------------------------------------------------------------------------------------------------------
const CAR_SPANS = { 1: 'day', 7: 'week', 30: 'month' };
const carSpan = () => (Object.hasOwn(CAR_SPANS, prefs.carDays) ? prefs.carDays : 1);

async function carDaysLoad() {
  const days = carSpan();

  if (carUi.daysBusy) return;
  carUi.daysBusy = true;
  carUi.daysFor = state.car?.readAt || 0;

  try {
    carUi.days = { days, ...(await api('GET', `/api/car/history?days=${days}`)) };
  } catch {
    // the curve is what it was; the card beside it says what is wrong
  } finally {
    carUi.daysBusy = false;
  }

  carDaysDraw();
  if (carSpan() !== days) carDaysLoad(); // the other picked meanwhile
}

const CV = { w: 736, h: 206, x0: 4, x1: 704, y0: 10, y1: 180 };

/** The battery over the span: charging green, on the road in what is spent's orange, parked grey; the limit a line. */
function carCurve(history) {
  const { from, to, points, drives } = history;
  const xAt = at => CV.x0 + ((Math.max(from, Math.min(to, at)) - from) / (to - from)) * (CV.x1 - CV.x0);
  const yAt = pct => CV.y1 - (pct / 100) * (CV.y1 - CV.y0);
  const limit = state.car?.car?.charge?.limit;
  const last = points.at(-1);

  const grid = [0, 50, 100]
    .map(
      pct =>
        `<line class="g${pct ? '' : ' ax'}" x1="${CV.x0}" x2="${CV.x1}" y1="${yAt(pct)}" y2="${yAt(pct)}"/><text x="${CV.w - 2}" y="${yAt(pct) + 3.5}" text-anchor="end">${pct}%</text>`,
    )
    .join('');

  // a stretch is what the car was doing at its end: a charge shows from the reading before it
  const line = points
    .slice(1)
    .map((point, index) => {
      const before = points[index];

      // driven between the two, the first one parked again already on its charger at times
      const unseen =
        point.pct < before.pct && drives.some(drive => !drive.seen && drive.from < point.at && drive.to > before.at);

      // what was between two readings far apart is not known
      const doing = point.gap
        ? 'gap'
        : unseen
          ? 'drive'
          : point.doing || (before.doing === 'charge' && point.pct > before.pct ? 'charge' : '');

      const [x1, y1, x2, y2] = [xAt(before.at), yAt(before.pct), xAt(point.at), yAt(point.pct)].map(value =>
        value.toFixed(1),
      );

      return `<path class="ln${doing ? ` ${doing}` : ''}" d="M${x1} ${y1}L${x2} ${y2}"/>`;
    })
    .join('');

  const now = last
    ? `<path class="ln gap" d="M${xAt(last.at).toFixed(1)} ${yAt(last.pct).toFixed(1)}H${CV.x1}"/><circle class="end${last.doing === 'charge' ? ' charge' : ''}" cx="${xAt(last.at).toFixed(1)}" cy="${yAt(last.pct).toFixed(1)}" r="4"/>`
    : '';

  const { days } = history;
  const marks = [];

  // every three hours, the days' midnights, or every fifth one's — written where there is room
  for (
    const at = new Date(from);
    at < to;
    days > 1 ? at.setDate(at.getDate() + (days > 7 ? 5 : 1)) : at.setHours(at.getHours() + 3)
  ) {
    if (!marks.length) at.setHours(days > 1 ? 24 : Math.ceil((at.getHours() + 1) / 3) * 3, 0, 0, 0);
    marks.push(+at);
  }

  const markSays = at =>
    days > 7
      ? new Date(at).toLocaleDateString('en', { day: 'numeric', month: 'short' })
      : days > 1
        ? WD3[new Date(at).getDay()]
        : hhmm(at);

  const ticks = marks
    .filter(at => at < to && xAt(at) < CV.x1 - 14 && xAt(at) > CV.x0 + 12)
    .map(
      at =>
        `<line class="t" x1="${xAt(at).toFixed(1)}" x2="${xAt(at).toFixed(1)}" y1="${CV.y1}" y2="${CV.y1 + 4}"/><text x="${xAt(at).toFixed(1)}" y="${CV.y1 + 16}" text-anchor="middle">${markSays(at)}</text>`,
    )
    .join('');

  const lim =
    limit == null
      ? ''
      : `<line class="lim" x1="${CV.x0}" x2="${CV.x1}" y1="${yAt(limit)}" y2="${yAt(limit)}"/>${[0, 50, 100].some(pct => Math.abs(pct - limit) < 9) ? '' : `<text class="liml" x="${CV.w - 2}" y="${yAt(limit) + 3.5}" text-anchor="end">${limit}%</text>`}`;

  const words = `The battery over the last ${CAR_SPANS[days]}: from ${points[0]?.pct}% to ${last?.pct}%, ${history.charges.length} charge${history.charges.length === 1 ? '' : 's'}`;

  return `<svg class="ccurve" viewBox="0 0 ${CV.w} ${CV.h}" role="img" aria-label="${esc(words)}">${grid}${lim}${line}${now}${ticks}<g class="chv"></g></svg>`;
}

/** What a km took, in the car's own units; nothing of a drive too short to say. */
const carPerKm = (kwh, km, units) =>
  kwh == null || km < 2
    ? ''
    : `${Math.round((kwh * 1000) / (units?.miles ? km / 1.609344 : km))} Wh/${units?.miles ? 'mi' : 'km'}`;

/** A drive: when, how far, what it took of the battery. One not seen on the road is told by what it left (2026-12-08). */
function driveRow(drive, units) {
  const when = drive.on
    ? `since ${hhmm(drive.from)}`
    : drive.seen
      ? `${hhmm(drive.from)}–${hhmm(drive.to)}`
      : `by ${hhmm(drive.to)}`;

  const tip = drive.seen
    ? ''
    : ` title="${esc(`The board did not see it on the road: some time between ${whenPast(drive.from)} and ${whenPast(drive.to)}, in one drive or more`)}"`;

  return `<li${tip}><time>${when}</time><b>${carKm(drive.km, units, 1)}</b><span>${drive.pctFrom} → ${drive.pctTo}%</span><span>${carPerKm(drive.kwh, drive.km, units)}</span></li>`;
}

/** A charge: when, how much, from where to where, and the most it was seen to take. */
const chargeRow = charge =>
  `<li><time>${charge.kwh == null ? `by ${hhmm(charge.to)}` : `${hhmm(charge.from)}–${hhmm(charge.to)}`}</time><b>${charge.kwh == null ? '—' : `${charge.kwh.toFixed(1)} kWh`}</b><span>${charge.pctFrom} → ${charge.pctTo}%</span><span>${charge.kw ? `${charge.kw} kW` : ''}</span></li>`;

function carDaysDraw() {
  const box = $('#carDays');
  const days = carSpan();
  const history = carUi.days?.days === days ? carUi.days : null;
  const units = state.car?.car?.units;

  const tab = (count, words) =>
    `<button type="button" data-days="${count}" aria-pressed="${days === count}">${words}</button>`;

  const sideTab = (side, words) =>
    `<button type="button" data-side="${side}" aria-pressed="${carUi.side === side}">${words}</button>`;

  const log = carUi.side === 'log';

  const head = `<div class="uhd"><span id="carTitle">${esc(state.car?.name || state.car?.model || 'The car')}</span><span><button type="button" class="cib" data-car="close" title="Close · esc" aria-label="Close">×</button></span></div><div class="ugt">${sideTab('days', 'History')}${sideTab('log', 'Commands')}${log ? '' : `<span class="ugn">${tab(1, 'Day')}${tab(7, 'Week')}${tab(30, 'Month')}</span>`}</div>`;

  if (log) return carPut(box, head + carLogHtml());

  if (!history) return carPut(box, `${head}<p class="krnone">${carUi.daysBusy ? 'Reading…' : ''}</p>`);

  if (history.points.length < 2) {
    return carPut(
      box,
      `${head}<p class="krnone">The curve starts with the next readings: the board keeps them from today on.</p>`,
    );
  }

  const { drives, charges } = history;
  const kwh = charges.reduce((sum, charge) => sum + (charge.kwh || 0), 0);
  const told = drives.filter(drive => drive.kwh != null);
  const sum = (list, what) => list.reduce((total, one) => total + one[what], 0);
  const perKm = told.length ? carPerKm(sum(told, 'kwh'), sum(told, 'km'), units) : '';

  const side = (name, value, more, list) =>
    `<section><div class="uw"><div class="l1"><span class="n">${name}</span><span class="p">${more ? `<small>${more}</small> ` : ''}${value}</span></div></div>${list}</section>`;

  const none = what => `<p class="krnone">No ${what} this ${CAR_SPANS[days]}.</p>`;

  const driven = drives.length
    ? carByDay(
        `drives${days}`,
        'The drives',
        [...drives].reverse(),
        drive => drive.to,
        drive => driveRow(drive, units),
      )
    : none('drive');

  const charged = charges.length
    ? carByDay(`charges${days}`, 'The charges', [...charges].reverse(), charge => charge.to, chargeRow)
    : none('charge');

  carPut(
    box,
    `${head}<div class="cgraph">${carCurve(history)}<div class="ckey" aria-hidden="true"><span><i class="charge"></i>charging</span><span><i class="drive"></i>driving</span><span><i></i>parked</span><span class="krsay"></span></div></div>` +
      `<div class="cruns">${side('driven', history.km == null ? '—' : carKm(history.km, units, history.km < 100 ? 1 : 0), perKm, driven)}${side('charged', `${kwh.toFixed(1)} kWh${charges.some(charge => charge.kwh == null) ? ' +' : ''}`, '', charged)}</div>`,
  );
}

/** The reading nearest the pointer, said beside the switch; a ring on it. */
function carHover(event) {
  const svg = event.target.closest?.('.ccurve');
  const history = carUi.days;
  const say = $('#carDays .krsay');

  if (!svg || !history?.points.length) {
    const ring = $('#carDays .chv');

    if (ring?.firstChild) ring.replaceChildren();
    if (say?.textContent) say.textContent = '';
    return;
  }

  const box = svg.getBoundingClientRect();
  const under = ((event.clientX - box.left) / box.width) * CV.w;
  const span = history.to - history.from;
  const at = history.from + ((under - CV.x0) / (CV.x1 - CV.x0)) * span;

  const point = history.points
    .filter(one => one.at >= history.from)
    .reduce((best, one) => (!best || Math.abs(one.at - at) < Math.abs(best.at - at) ? one : best), null);

  if (!point) return;
  const cx = CV.x0 + ((point.at - history.from) / span) * (CV.x1 - CV.x0);
  const cy = CV.y1 - (point.pct / 100) * (CV.y1 - CV.y0);

  svg.querySelector('.chv').innerHTML =
    `<line x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${CV.y0}" y2="${CV.y1}"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4"/>`;

  say.innerHTML = `<b>${point.pct}%</b> ${point.km == null ? '' : `${carKm(point.km, state.car?.car?.units)} · `}${esc(whenPast(point.at))}${point.doing ? ` · ${point.doing === 'charge' ? 'charging' : 'driving'}` : ''}`;
}

$('#carDays').addEventListener('pointermove', carHover);
$('#carDays').addEventListener('pointerleave', carHover);

// ---- called --------------------------------------------------------------------------------------------------------------------
/** The launcher's rows: the car, and what can be pressed now. */
function carRows() {
  const said = state.car;

  if (!said || ['unset', 'off'].includes(said.state)) {
    return [{ name: 'Set up your Tesla', sub: ' — Settings › Tesla', fn: () => carSettings() }];
  }

  const { car, can } = said;
  const name = said.name || 'the car';

  const rows = [
    {
      name: `${said.name || 'The car'} — its battery’s last days`,
      sub: car?.charge ? ` — ${car.charge.pct}% · ${carHead(said).toLowerCase()}` : '',
      hint: '⌥⌘H',
      fn: () => carToggle(),
    },
  ];

  if (said.last) {
    rows.push({
      name: `${said.name || 'The car'} — the commands sent to it`,
      sub: ` — ${actWords(said.last, car?.units).toLowerCase()}, ${whenPast(said.last.at)}`,
      fn: () => ($('#carDlg').open ? carSide('log') : carToggle('log')),
    });
  }

  if (!car?.charge) return rows;
  if (carWakes(said)) rows.push({ name: `Wake ${name}`, sub: ' — and read it again', fn: () => carWakeAsk() });
  const does = (words, what) => rows.push({ name: words, fn: () => carDo(what) });

  if (can.climate === 'on' && car.climate) {
    does(
      car.climate.on ? `Climate off in ${name}` : `Climate on in ${name}`,
      car.climate.on ? 'climateOff' : 'climateOn',
    );
  }

  if (can.charging === 'on' && ['charging', 'stopped', 'starting'].includes(car.charge.state)) {
    does(car.charging ? `Stop charging ${name}` : `Charge ${name}`, car.charging ? 'chargeStop' : 'chargeStart');
  }

  if (can.windows === 'on' && car.body && !car.driving) {
    does(
      car.body.windows ? `Close the windows of ${name}` : `Vent the windows of ${name}`,
      car.body.windows ? 'windowsClose' : 'windowsVent',
    );
  }

  if (can.doors === 'on' && car.body?.locked === false) does(`Lock ${name}`, 'lock');
  if (can.unlock === 'on' && car.body?.locked && !car.driving) does(`Unlock ${name}`, 'unlock');
  return rows;
}

/** An alert of the car's (`carAlerts`): the app's or the browser's, a click the card. */
function carAlert(alert) {
  if (document.visibilityState === 'visible' && document.hasFocus()) chime('reply');

  if (inApp) {
    post({
      type: 'alert',
      kind: 'car',
      heading: alert.heading || 'The car',
      project: '',
      title: alert.title || '',
      snippet: alert.snippet || '',
      sessionId: '',
      hash: '',
      serverNotify: !!state.serverNotify,
      quiet: !!alert.quiet,
      drawer: false,
    });
  }

  if (alert.quiet || !('Notification' in window) || Notification.permission !== 'granted') return;

  const notification = new Notification(alert.heading || 'The car', {
    body: `${alert.title}\n${alert.snippet || ''}`,
    tag: 'car',
  });

  notification.onclick = () => {
    window.focus();
    window.peixCar();
    notification.close();
  };
}

window.peixCar = () => setTimeout(carOpen); // the app's notification, clicked — past this click, which would put it away
