// ---- the car (2026-12-07) ----------------------------------------------------------------------------------------------
// Your Tesla as the server knows it (server/car/car.mjs; `state.car`, the `car` event): a segment on the status bar, its
// parts yours to tick (`prefs.carParts`, 2026-12-08), a click on it the card over the bar (`#carp`, not modal), and ⌥⌘H the
// same card in a dialog of its own with the battery's last day or week beside it (`#carDlg`). The four tiles are always in
// the same place, each with its own controls (2026-12-08), and a colour that says how it stands; the battery has the charge
// and its limit. Asleep, everything greys and says when it was true. What wants a look is amber and a `!`, never red: red
// on the bar means a chat is asking you. The controls are there as Tesla and Settings › Car allow them: what opens the car,
// and what wakes it, wants a second press (`carUi.armed`). Nothing shows until a car is set up. Its settings are
// js/car-settings.js.
const carUi = {
  open: false,
  opener: null,
  err: null, // why the last press came to nothing
  armed: null, // a control waiting for its second press: {what, wake, args}
  armTimer: 0,
  temp: null, // the temperature being stepped, not sent yet
  tempTimer: 0,
  limit: null, // the charge limit being dragged, the same
  limitTimer: 0,
  sliding: false, // the pointer has it: nothing is drawn over it
  side: 'days', // the dialog's right half: its days, or the log
  log: null, // the commands, as the server gave them last
  days: null, // the history as loaded: {days, points, charges, km…}
  daysBusy: false,
  daysFor: 0,
};

// what the segment can say, in its order: each ticked in Settings › Car, or from a right-click on it
const CAR_PARTS = [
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
  { t: 'Car settings…', fn: () => carSettings('#carPartsRow') },
];

const CAR_ARM_MS = 5000;

const CAR_SVG =
  '<svg class="cglyph" viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M3 12.5l1.6-4.3A2 2 0 0 1 6.5 7h7a2 2 0 0 1 1.9 1.2l1.6 4.3v3H3zM5 15.5V17M15 15.5V17"/></svg>';

const BOLT_SVG =
  '<svg class="cbolt" viewBox="0 0 9 12" width="8" height="11" aria-hidden="true"><path d="M5.5 0 0 7h3.5L3 12l6-7.5H5.2z"/></svg>';

const batterySvg = pct =>
  `<svg class="cbat" viewBox="0 0 24 12" width="24" height="12" aria-hidden="true"><rect x=".75" y=".75" width="20" height="10.5" rx="2.5"/><path d="M22.5 4v4"/><rect class="f" x="2.5" y="2.5" width="${Math.max(1, (pct / 100) * 16.5).toFixed(1)}" height="7" rx="1"/></svg>`;

// ---- its numbers, in the car's own units -------------------------------------------------------------------------------
const carKm = (km, units, digits = 0) => {
  const said = (units?.miles ? km / 1.609344 : km).toFixed(digits);

  return `${Number(said).toLocaleString('en', { maximumFractionDigits: digits }).replace(/,/g, ' ')} ${units?.miles ? 'mi' : 'km'}`;
};

const carDeg = (celsius, units, digits = 0) => {
  const said = units?.fahrenheit ? (celsius * 9) / 5 + 32 : celsius;

  return `${Number(said.toFixed(units?.fahrenheit ? 0 : digits))}°`;
};

const carBar = (bar, units) => (bar == null ? '–' : units?.psi ? String(Math.round(bar * 14.5038)) : bar.toFixed(1));

/** The server's words as a sentence of the card's. */
const carSays = words => words[0].toUpperCase() + words.slice(1);

const carAsleep = said => said.awake === false;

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

const hoursMins = mins =>
  mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${String(mins % 60).padStart(2, '0')}` : ''}`;

// ---- the bar's segment -----------------------------------------------------------------------------------------------------
/** Nothing until a car was read once; signed out since, the way back in. */
function carSeg() {
  const said = state.car;

  if (!said || ['unset', 'off'].includes(said.state)) return [];
  const on = carUi.open ? ' on' : '';

  const quiet = (words, tip) => [
    `<button class="seg car none${on}" id="sbCar" title="${esc(tip)}">${CAR_SVG}<span>${words}</span><b>!</b></button>`,
  ];

  if (said.state === 'signin') {
    return said.name ? quiet('Tesla: sign in', 'Tesla let the sign-in go — a click goes to it') : [];
  }

  if (said.state === 'nocar') return quiet('pick a car', 'Your account has more than one car — a click picks it');
  const { car } = said;

  if (!car?.charge) {
    if (said.error) return quiet('not read', said.error.words);
    return [`<button class="seg car none${on}" id="sbCar" title="Not read yet">${CAR_SVG}<span>…</span></button>`];
  }

  const { charge, climate, units } = car;
  const asleep = carAsleep(said);
  const range = charge.rangeKm == null ? '' : carKm(charge.rangeKm, units);
  // asleep, the cabin's last temperature is last night's
  const deg = value => (value == null || asleep ? '' : carDeg(value, units));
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
    carHas('doing') && does,
  ].filter(Boolean);

  const wants = carWants(car);
  const figures = carHas('battery') || carHas('pct');

  const tip = [
    `${said.name || said.model}: ${charge.pct}%${range ? ` · ${range}` : ''}${cabin ? ` · ${cabin} in the cabin` : ''}`,
    carHead(said),
    ...(wants.length ? [`wants a look: ${wants.join(', ')}`] : []),
    `${said.src === 'car' ? 'from the car' : 'Tesla’s copy'}, ${hhmm(charge.at)}`,
    ...(said.error ? [said.error.words] : []),
    'Click for the card · right-click for what shows here · ⌥⌘H, with its last days',
  ].join('\n');

  // a narrow window keeps the figures alone (.krt goes); with none ticked, the words are what there is
  const inside = [
    car.charging && figures ? BOLT_SVG : '',
    carHas('battery') ? batterySvg(charge.pct) : '',
    carHas('pct') ? `<b>${rn('car', charge.pct)}%</b>` : '',
    going ? `<span${figures ? ' class="krt"' : ''}>${going}</span>` : '',
    words.length
      ? `<span${figures ? ' class="krt"' : ''}>${carHas('pct') || going ? '· ' : ''}${esc(words.join(' · '))}</span>`
      : '',
  ].join('');

  return [
    `<button class="seg car${on}${asleep ? ' zz' : car.charging ? ' chg' : car.isLow ? ' low' : ''}" id="sbCar" aria-haspopup="dialog" aria-expanded="${carUi.open}" title="${esc(tip)}">${inside || CAR_SVG}${wants.length ? '<b class="cbang">!</b><span class="vh"> wants a look</span>' : ''}</button>`,
  ];
}

// ---- the card ----------------------------------------------------------------------------------------------------------------
/** The headline: what it does now. */
function carHead(said) {
  const { car } = said;
  const { charge, climate, drive, units } = car;

  if (carAsleep(said)) return 'Asleep';
  if (car.driving) return drive.kmh ? `Driving · ${carKm(drive.kmh, units)}/h` : 'On the road';
  if (charge?.state === 'starting') return 'Starting to charge';
  if (car.charging) return charge.kw ? `Charging · ${charge.kw} kW` : 'Charging';
  const things = carWants(car).length;

  if (things) return `Parked · ${things} thing${things > 1 ? 's' : ''}`;
  if (climate?.on) return climate.set == null ? 'Climate on' : `Climate on · ${carDeg(climate.set, units, 1)}`;
  return 'Parked';
}

/** The two lines under the battery. */
function carLines(said) {
  const { car } = said;
  const { charge, drive } = car;
  const capped = carUi.limit ?? charge.limit;
  const limit = capped == null ? '' : `limit ${capped}%`;
  const added = charge.addedKwh ? `+${charge.addedKwh} kWh` : '';

  if (carAsleep(said)) return ['Not woken: Tesla’s last copy', limit];

  if (car.driving) {
    return drive.to
      ? [
          `To ${drive.to}${drive.mins == null ? '' : ` · ${hoursMins(Math.round(drive.mins))}`}`,
          drive.pctThere == null ? '' : `arrives with ${drive.pctThere}%`,
        ]
      : ['No route set', limit];
  }

  if (charge.state === 'starting') return ['The charger and the car are at it', limit];

  if (car.charging) {
    return [
      `${charge.limit == null ? 'Full' : `${charge.limit}%`}${charge.mins == null ? '' : ` at ${chargedAt(charge)} · ${hoursMins(charge.mins)}`}`,
      added,
    ];
  }

  if (charge.state === 'complete') return ['Charged to the limit', added || limit];
  if (charge.state === 'nopower') return ['Plugged in, no power at the charger', limit];
  if (charge.state === 'stopped') return ['Plugged in, not charging', limit];
  return [charge.state === 'unplugged' ? 'Not plugged in' : '', limit];
}

const CAR_ICON = {
  climate:
    '<path d="M6.2 9.3V3.6a1.8 1.8 0 0 1 3.6 0v5.7a3 3 0 1 1-3.6 0Z"/><path d="M8 6.2v5"/><circle cx="8" cy="11.7" r=".9"/>',
  locks: '<rect x="3.5" y="7.2" width="9" height="6.3" rx="1.6"/><path d="M5.5 7.2V5a2.5 2.5 0 0 1 5 0v2.2"/>',
  unlocked: '<rect x="3.5" y="7.2" width="9" height="6.3" rx="1.6"/><path d="M5.5 7.2V5a2.5 2.5 0 0 1 4.8-1"/>',
  where: '<path d="M8 14s4.5-4 4.5-7.4a4.5 4.5 0 0 0-9 0C3.5 10 8 14 8 14Z"/><circle cx="8" cy="6.6" r="1.6"/>',
  tyres:
    '<circle cx="8" cy="8" r="5.7"/><circle cx="8" cy="8" r="2.2"/><path d="M8 2.3v3.5M8 10.2v3.5M2.3 8h3.5M10.2 8h3.5"/>',
  trunk: '<path d="M2.5 8.5h11v4h-11zM2.5 8.5 4 3.8 12.6 2"/><path d="M6.5 10.5h3"/>',
  flash: '<path d="M9 4c3 0 4.5 1.7 4.5 4S12 12 9 12Z"/><path d="M2.5 5.2h3.7M2 8h4.2M2.5 10.8h3.7"/>',
  bolt: '<path d="M8.8 1.8 3.8 9h3.7l-.6 5.2L12 7H8.2z"/>',
};

const carIcon = name => `<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true">${CAR_ICON[name]}</svg>`;

/** A tile: its mark in the colour of how it stands (`tone`), its name, what is so, and at its foot what can be pressed. */
const carTile = (key, icon, tone, value, sub, { warn = false, lit = false, at = 0, side = '', foot = '' } = {}) =>
  `<div class="ctile ${warn ? 'warn' : tone}${lit ? ' lit' : ''}"><span class="k"><i class="cic">${carIcon(icon)}</i><span>${key}</span>${side}</span><b>${value}${warn ? ' !' : ''}</b><small>${at ? `as of <span data-at="${new Date(at).toISOString()}"></span> ago` : sub}</small>${foot ? `<span class="cgrp">${foot}</span>` : ''}</div>`;

function climateTile(said) {
  const { climate, units } = said.car;
  const asleep = carAsleep(said);
  const can = said.can.climate === 'on' && climate;
  const set = carUi.temp ?? climate?.set ?? null;
  let side = '';
  let foot = '';

  if (can) {
    const [least, most] = climate.range;
    const to = set == null ? '' : ` to ${carDeg(set, units, 1)}`;

    const word = climate.on
      ? 'Turn the climate off'
      : climate.inside == null || asleep || set == null || Math.abs(climate.inside - set) < 1
        ? `Turn the climate on${to && `, set${to}`}`
        : `${climate.inside < set ? 'Warm' : 'Cool'} it${to}`;

    const step = (by, sign, says) =>
      `<button type="button" class="btn cstep" data-step="${by}" aria-label="${says}" title="${says}"${said.doing || set == null || set + by < least || set + by > most ? ' disabled' : ''}>${sign}</button>`;

    side = `<button type="button" class="csw" role="switch" aria-checked="${climate.on}" aria-label="Climate" title="${esc(word)}" data-keep="climate" data-do="${climate.on ? 'climateOff' : 'climateOn'}"${said.doing ? ' disabled' : ''}></button>`;

    foot =
      ctlWait('climateOn') ||
      ctlWait('climateOff') ||
      ctlWait('temperature') ||
      `<span class="ctemp">${step(-0.5, '−', 'Half a degree less')}<b>${set == null ? '—' : carDeg(set, units, 1)}</b>${step(0.5, '+', 'Half a degree more')}</span>`;
  }

  if (!climate || climate.inside == null || asleep) {
    return carTile('CLIMATE', 'climate', 'none', '—', asleep ? 'not measured asleep' : 'not said', { side, foot });
  }

  const { inside, outside, on } = climate;
  const to = on && climate.set != null && Math.abs(climate.set - inside) >= 1;
  const goal = on && climate.set != null ? climate.set - inside : 0;
  const tone = goal >= 1 ? 'heat' : goal <= -1 ? 'cool' : inside < 14 ? 'cool' : inside > 27 ? 'heat' : 'mild';

  return carTile(
    'CLIMATE',
    'climate',
    tone,
    to ? `${carDeg(inside, units)} → ${carDeg(climate.set, units, 1)}` : carDeg(inside, units),
    `in${outside == null ? '' : ` · ${carDeg(outside, units)} out`} · ${on ? 'on' : 'off'}`,
    { lit: on, side, foot },
  );
}

function locksTile(said) {
  const { car } = said;
  const { body } = car;
  const open = body?.open || [];
  let foot = '';

  if (said.can.doors === 'on') {
    const trunk = open.includes('trunk');
    const sure = trunk ? 'Close it? Press again' : 'Open it? Press again';

    foot =
      ctlWait('trunk', sure) ||
      ctlWait('lock') ||
      ctlWait('flash') ||
      `${body?.locked === false ? ctlBtn('lock', 'Lock', { icon: 'locks', cls: ' go', tip: 'Lock the car' }) : ''}${car.driving ? '' : ctlBtn('trunk', 'Trunk', { icon: 'trunk', tip: `${trunk ? 'Close' : 'Open'} the trunk: pressed twice` })}${ctlBtn('flash', 'Flash', { icon: 'flash', tip: 'Flash the lights' })}`;
  }

  if (!body || body.locked == null) return carTile('LOCKS', 'locks', 'none', '—', 'not said', { foot });

  return carTile(
    'LOCKS',
    body.locked ? 'locks' : 'unlocked',
    body.locked ? 'fine' : 'mild',
    body.locked ? 'Locked' : 'Unlocked',
    open.length
      ? esc(`${open.slice(0, 2).join(', ')} open${open.length > 2 ? ` +${open.length - 2}` : ''}`)
      : 'all shut',
    { warn: !!carLeft(car), at: open.length || !carAsleep(said) ? 0 : body.at || 0, foot },
  );
}

function whereTile(said) {
  const { where, units, charge, body } = said.car;
  const far = where.km == null ? '' : `${carKm(where.km, units, where.km < 10 ? 1 : 0)} from home`;
  const plugged = charge && charge.state && charge.state !== 'unplugged';
  const since = said.parkedAt ? `since ${whenPast(said.parkedAt)}` : '';
  const old = carAsleep(said) ? body?.at || 0 : 0;

  if (where.at === 'home') {
    return carTile('WHERE', 'where', 'place', 'At home', plugged ? 'plugged in' : since || 'where it sleeps', {
      at: old,
    });
  }

  if (where.at === 'away') return carTile('WHERE', 'where', 'place', 'Away', far, { at: old });
  if (where.at === 'road') return carTile('WHERE', 'where', 'place', 'On the road', far || 'in gear');

  if (where.known) {
    const foot = said.app.place
      ? '<button type="button" class="btn cctl" data-car="home" title="Kept on this computer: the card then says home, away and how far">This is home</button>'
      : '';

    return carTile('WHERE', 'where', 'none', 'Parked', 'no home set yet', { foot });
  }

  return carTile(
    'WHERE',
    'where',
    'none',
    '—',
    said.app.scopes.place ? 'not said since it moved' : 'not shared with the board',
  );
}

/** The tyres as they are on the car: the front two over the back two, a low one marked. */
function tyresTile(said) {
  const { body, units } = said.car;
  const key = `TYRES · ${units?.psi ? 'PSI' : 'BAR'}`;
  const low = lowTyres(said.car);

  if (!body?.tyres) {
    return carTile(key, 'tyres', 'none', '—', low.length ? `${low.join(', ')} low` : 'said once it has driven', {
      warn: !!low.length,
    });
  }

  const tyre = index =>
    `<b${body.low?.[index] ? ' class="low"' : ''} title="${TYRE_NAMES[index]}${body.low?.[index] ? ': low' : ''}">${carBar(body.tyres[index], units)}${body.low?.[index] ? '!' : ''}</b>`;

  return `<div class="ctile ${low.length ? 'warn' : 'fine'}"><span class="k"><i class="cic">${carIcon('tyres')}</i><span>${key}</span></span><span class="cty">${tyre(0)}${tyre(1)}<small>front</small>${tyre(2)}${tyre(3)}<small>back</small></span></div>`;
}

const carTiles = said =>
  `<div class="ctiles">${climateTile(said)}${locksTile(said)}${whereTile(said)}${tyresTile(said)}</div>`;

/** A time gone by: the minute today, the day before it else. */
const whenPast = ts => (dayOf(ts) === 'Today' ? hhmm(ts) : `${dayOf(ts)} ${hhmm(ts)}`);

// ---- its controls --------------------------------------------------------------------------------------------------------------
const CAN_SAYS = {
  scope: 'Not ticked when you signed in to Tesla',
  pair: 'The car does not know the board’s key yet',
};

const ctlBtn = (what, label, { icon = '', cls = '', tip = '' } = {}) =>
  `<button type="button" class="btn cctl${cls}" data-do="${what}"${tip ? ` title="${esc(tip)}"` : ''}${state.car.doing ? ' disabled' : ''}>${icon ? carIcon(icon) : ''}${esc(label)}</button>`;

/** A control waiting for its second press, or at it: one button in its tile's whole foot, saying which. */
function ctlWait(what, sure = '') {
  const { armed } = carUi;
  const { doing } = state.car;

  if (doing?.what === what) return ctlBtn(what, doing.step === 'waking' ? 'Waking it…' : 'Asking…', { cls: ' wait' });
  if (armed?.what !== what) return '';

  return ctlBtn(what, armed.wake ? `${what === 'trunk' ? 'Wake it for the trunk' : 'Asleep: wake it'}? 2¢` : sure, {
    cls: ' wait armed',
  });
}

/** The charge, under the battery: start or stop while there is a plug in it. */
function chargeCtl(said) {
  const { car } = said;

  if (said.can.charging !== 'on') return '';

  const waits = ctlWait('chargeStart') || ctlWait('chargeStop') || ctlWait('chargeLimit');

  if (waits) return `<span class="cgrp">${waits}</span>`;
  if (car.charging) return `<span class="cgrp">${ctlBtn('chargeStop', 'Stop charging')}</span>`;

  return ['stopped', 'nopower'].includes(car.charge.state)
    ? `<span class="cgrp">${ctlBtn('chargeStart', 'Start charging', { icon: 'bolt', cls: ' go' })}</span>`
    : '';
}

/** The battery, its limit a mark on it — and where the charge is yours to set, the mark is what you drag. */
function carTrack(said) {
  const { charge } = said.car;
  const limit = carUi.limit ?? charge.limit;
  const full = `<i style="width:${charge.pct}%"></i>`;

  if (limit == null) return `<div class="ctrack" role="img" aria-label="${charge.pct}% full">${full}</div>`;

  if (said.can.charging !== 'on') {
    return `<div class="ctrack" role="img" aria-label="${charge.pct}% full, its limit ${limit}%">${full}<u style="left:${limit}%"></u></div>`;
  }

  const [least, most] = charge.limits;

  return `<div class="ctrack">${full}<input type="range" class="climit" data-do="chargeLimit" min="${least}" max="${most}" step="${limit % 5 ? 1 : 5}" value="${limit}" style="--from:${least}%;--span:${most - least}%" aria-label="Charge limit" aria-valuetext="${limit}%" title="The charge limit: drag it"${said.doing ? ' disabled' : ''}></div>`;
}

// ---- what was asked of it -----------------------------------------------------------------------------------------------------
// the log's rows (2026-12-08): a mark and a colour by its group, what it was, what came of it
const ACT_SAYS = {
  climateOn: ['climate', 'heat', () => 'Climate on'],
  climateOff: ['climate', 'heat', () => 'Climate off'],
  temperature: ['climate', 'heat', (value, units) => `Temperature to ${carDeg(value, units, 1)}`],
  chargeStart: ['bolt', 'mild', () => 'Start charging'],
  chargeStop: ['bolt', 'mild', () => 'Stop charging'],
  chargeLimit: ['bolt', 'mild', value => `Charge limit to ${value}%`],
  lock: ['locks', 'cool', () => 'Lock'],
  trunk: ['trunk', 'cool', value => (value == null ? 'The trunk' : value ? 'Close the trunk' : 'Open the trunk')],
  flash: ['flash', 'cool', () => 'Flash the lights'],
};

const ACT_CAME = { done: '✓ done', refused: '! refused', unsure: '? no answer' };

const actWords = (act, units) => ACT_SAYS[act.what]?.[2](act.value, units) || act.what;

const actMark = act => {
  const [icon, tone] = ACT_SAYS[act.what] || ['bolt', 'none'];

  return `<i class="cic ${act.came === 'done' ? tone : 'warn'}">${carIcon(icon)}</i>`;
};

/** The last one, on the card: the way to the rest. */
const carLastRow = ({ last, car }) =>
  last
    ? `<button type="button" class="clast" data-car="log" title="Every command this board sent it">${actMark(last)}<span><b>${esc(actWords(last, car.units))}</b> <small>${esc(whenPast(last.at))}</small></span><span class="cam ${last.came}">${ACT_CAME[last.came]}</span><b class="cgo" aria-hidden="true">›</b></button>`
    : '';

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

/** Every command this board sent, by day, the newest first; under one not done, why. */
function carLogHtml() {
  const { log } = carUi;
  const units = state.car?.car?.units;

  if (!log) return '<p class="krnone">Reading…</p>';

  if (!log.acts.length) {
    return '<p class="krnone">Nothing yet. What you press on the card is listed here, with what the car made of it.</p>';
  }

  const days = new Map();

  for (const act of log.acts) {
    const day = dayOf(act.at);

    if (!days.has(day)) days.set(day, []);
    days.get(day).push(act);
  }

  const row = act => {
    const under = [
      act.woke && 'The car was woken for it',
      act.came === 'unsure' && 'It may have been done all the same',
      act.words && carSays(act.words),
    ].filter(Boolean);

    return `<li>${actMark(act)}<span class="caw"><b>${esc(actWords(act, units))}</b>${under.length ? `<small>${esc(under.join('. '))}</small>` : ''}</span><span class="cam ${act.came}">${ACT_CAME[act.came]}</span><time>${hhmm(act.at)}</time></li>`;
  };

  return `<div class="clog" tabindex="0" role="region" aria-label="The commands this board sent">${[...days]
    .map(([day, acts]) => `<h5>${esc(day)}</h5><ol>${acts.map(row).join('')}</ol>`)
    .join(
      '',
    )}</div><p class="clogf">Sent from this board, not from your phone. Kept ${log.days} days on this computer.</p>`;
}

/** The card's inside, the dialog's too. */
function carBody(said) {
  const { car } = said;

  if (!car?.charge) {
    const words = said.error?.words || (said.reading ? 'Asking Tesla…' : 'Tesla has said nothing of it yet');

    return `<p class="krnone">${esc(words)}</p>`;
  }

  const { charge, units } = car;
  const asleep = carAsleep(said);
  const [one, two] = carLines(said);
  const { month } = said;

  const foot = [
    ...(car.body?.odoKm == null ? [] : [carKm(car.body.odoKm, units)]),
    ...(car.body?.version ? [`<span title="The car’s software">${esc(car.body.version)}</span>`] : []),
  ];

  const spent =
    month.held === 'spent'
      ? `the month’s $${month.budget} is spent: ↻ asks`
      : `${month.reads.toLocaleString('en').replace(/,/g, ' ')} reads · <b>$${month.spent.toFixed(2)}</b> of $${month.budget}${month.held ? ' · slowed' : ''}`;

  const wants = carWants(car).length && !asleep;

  // the state's colour: the same one its stretch has in the curve, and its tile
  const tone = asleep
    ? 'zz'
    : car.driving
      ? 'drive'
      : car.charging
        ? 'charge'
        : wants
          ? 'warn'
          : car.climate?.on
            ? 'clima'
            : '';

  const why = [...new Set(Object.values(said.can).filter(word => CAN_SAYS[word]))];

  return (
    `<div class="chero${asleep ? ' zz' : car.charging ? ' chg' : car.isLow ? ' low' : ''}"><div class="cnum"><b>${charge.pct}%</b>${charge.rangeKm == null ? '' : `<span>${carKm(charge.rangeKm, units)}</span>`}<span class="chead ${tone}">${esc(carHead(said))}${wants ? ' !' : ''}</span></div>` +
    `${carTrack(said)}<div class="clines"><span>${esc(one)}</span><span>${esc(two)}</span></div>${chargeCtl(said)}</div>${carTiles(said)}${
      why.length
        ? `<button type="button" class="krwhy" data-set="${why.includes('pair') ? '#carPairRow' : '#carSignRow'}"><span>${esc(why.map(word => CAN_SAYS[word]).join(' · '))}</span><b>Settings ›</b></button>`
        : ''
    }${
      carUi.err
        ? `<p class="cerr" role="alert">${esc(carSays(carUi.err))}</p>`
        : said.error
          ? `<p class="cerr">Not read: ${esc(said.error.words)}</p>`
          : ''
    }${carLastRow(said)}<div class="cfoot"><span>${foot.join(' · ')}</span><span title="Tesla takes $10 a month off your app’s bill; the board keeps to what you set">${spent}</span><i class="cbill" aria-hidden="true"><i style="width:${Math.min(100, (month.spent / month.budget) * 100).toFixed(1)}%"></i></i></div>`
  );
}

function carHeadBar(said, dialog) {
  const at = said.car?.charge?.at;

  const from = said.reading
    ? 'asking…'
    : at
      ? `${said.src === 'car' ? 'the car' : 'Tesla’s copy'} · <span data-at="${new Date(at).toISOString()}"></span> ago`
      : '';

  return (
    `<div class="krhd"><div class="cname"><b${dialog ? ' id="carTitle"' : ''}>${esc(said.name || said.model || 'The car')}</b>${said.name && said.model ? `<span>${esc(said.model)}</span>` : ''}</div><span class="krfrom">${from}</span>` +
    `<button type="button" class="cib" data-car="read" title="Ask the car now — asleep, it is left to sleep" aria-label="Ask the car now"${said.reading ? ' disabled' : ''}>${ICON.reload}</button>${
      dialog
        ? ''
        : `<button type="button" class="cib" data-car="more" title="Its last days · ⌥⌘H" aria-label="Its last days">${CAR_MORE}</button>`
    }<button type="button" class="cib" data-car="set" title="Settings › Car" aria-label="Settings › Car">${CAR_GEAR}</button>` +
    `${dialog ? '<button type="button" class="cib" data-car="close" title="Close · esc" aria-label="Close">×</button>' : ''}</div>`
  );
}

const CAR_MORE =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 12.5 6 8.5l2.5 2 5-6.5M13.5 7.5V4H10"/></svg>';

const CAR_GEAR =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h6M12 4.5h1.5M2.5 11.5H4M7.5 11.5h6"/><circle cx="10.2" cy="4.5" r="1.7"/><circle cx="5.8" cy="11.5" r="1.7"/></svg>';

// ---- drawing it --------------------------------------------------------------------------------------------------------------
/** A box drawn anew keeps the keys where they were: the same control, by what it does. */
function carPut(box, html) {
  const held = document.activeElement !== box && box.contains(document.activeElement) ? document.activeElement : null;

  const same =
    held &&
    ['keep', 'do', 'step', 'car', 'set', 'days', 'side']
      .filter(name => held.dataset[name])
      .map(name => `[data-${name}="${held.dataset[name]}"]`)[0];

  if (!setHtml(box, html)) return;
  fillAges(box);
  if (!held) return;

  const next =
    (same && box.querySelector(`${same}:not(:disabled)`)) || box.querySelector('[data-car="read"]:not(:disabled)');

  (next || box.closest('dialog, #carp'))?.focus({ preventScroll: true });
}

function carDraw() {
  const said = state.car;

  if (!said || carUi.sliding) return;

  if (carUi.open) {
    carPut($('#carp'), carHeadBar(said, false) + carBody(said));
    carPlace();
  }

  if ($('#carDlg').open) {
    carPut($('#carNow'), carHeadBar(said, true) + carBody(said));
    carDaysDraw();
  }
}

/** The server's word on the car: the bar, the card, the dialog, the settings. */
function carTake(said) {
  state.car = said;
  if (said?.car?.climate?.set === carUi.temp) carUi.temp = null; // done
  if (said?.car?.charge?.limit === carUi.limit && !carUi.sliding) carUi.limit = null;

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
  const width = panel.offsetWidth || 340;
  const left = rect?.width ? Math.max(8, Math.min(rect.left, innerWidth - width - 8)) : innerWidth - width - 8;

  panel.style.left = `${Math.round(left)}px`;
  panel.style.bottom = `${Math.round(innerHeight - barTop + 6)}px`;
  panel.style.maxHeight = `${Math.round(barTop - 14)}px`;
}

/** Whether there is a car to show; else Settings › Car, on what is left to do. */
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

/** ⌥⌘H: the car with its last days, or with the log (`side`); again closes it; not set up, where it is. */
function carToggle(side = 'days') {
  const dlg = $('#carDlg');

  if (dlg.open) return dlg.close();
  if (!carReady()) return;
  carUi.side = side;
  carClose();
  carUi.err = null;
  if (inApp) post({ type: 'focus' });
  setHtml($('#carNow'), carHeadBar(state.car, true) + carBody(state.car));
  carDaysDraw();
  dlg.showModal();
  repostPane();
  dlg.focus();
  fillAges(dlg);
  carDaysLoad();
  carLogLoad();
  carAskOld();
}

function carSide(side) {
  carUi.side = side;
  carDaysDraw();
}

$('#carDlg').addEventListener('close', carLetGo);

$('#carDlg').addEventListener('click', event => {
  if (event.target === event.currentTarget) event.currentTarget.close(); // the backdrop
});

// ---- a press ------------------------------------------------------------------------------------------------------------------
function carDisarm() {
  clearTimeout(carUi.armTimer);
  carUi.armed = null;
}

/** The card put away: what waited for a second press is not asked, nor is a step of a sleeping car's temperature. */
function carLetGo() {
  carDisarm();
  carUi.sliding = false;
  if (!state.car || !carAsleep(state.car)) return;
  clearTimeout(carUi.tempTimer);
  clearTimeout(carUi.limitTimer);
  carUi.temp = null;
  carUi.limit = null;
}

function carArm(what, wake, args = {}) {
  carDisarm();
  carUi.armed = { what, wake, args };

  carUi.armTimer = setTimeout(() => {
    carDisarm();
    carUi.temp = null; // never sent
    carUi.limit = null;
    carDraw();
  }, CAR_ARM_MS);

  carDraw();
}

const carShown = () => carUi.open || $('#carDlg').open;

/** One control, as it is pressed: what opens the car wants its second press, and so does waking it — asked on the button
 *  itself, or on the card for one asked from the launcher. */
async function carDo(what, args = {}) {
  const wake = carUi.armed?.what === what && carUi.armed.wake;
  const sure = carUi.armed?.what === what && !carUi.armed.wake;

  if (what === 'trunk' && !sure && !carAsleep(state.car)) return carArm(what, false);

  if (carAsleep(state.car) && !wake) {
    if (!carShown()) carOpen();
    return carArm(what, true, args);
  }

  carDisarm();
  carUi.err = null;

  try {
    carTake(await api('POST', '/api/car/act', { do: what, ...args, wake }));
  } catch (error) {
    if (error.body?.why === 'wake' && carShown()) return carArm(what, true, args);
    if (what === 'temperature') carUi.temp = null;
    if (what === 'chargeLimit') carUi.limit = null;
    if (carShown()) carUi.err = error.message;
    else note($('#sbCar'), carSays(error.message), true); // put away meanwhile: it does not come back over your keys
    carDraw();
  }
}

/** A step of the temperature: shown at once, sent once you stop. */
function carStep(by) {
  const climate = state.car?.car?.climate;

  if (!climate) return;
  carUi.temp = Math.min(climate.range[1], Math.max(climate.range[0], (carUi.temp ?? climate.set) + by));
  clearTimeout(carUi.tempTimer);
  carDraw();

  carUi.tempTimer = setTimeout(carStepped, 900);
}

/** Sent after what the car is at: *Warm to 22°* pressed right on the step is asked first. */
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
  carDisarm(); // another limit than the one waiting for its second press
  carUi.limit = Number(slider.value);
  slider.setAttribute('aria-valuetext', `${carUi.limit}%`);
  const said = slider.closest('.chero').querySelector('.clines span:last-child');

  if (/^limit/.test(said.textContent)) said.textContent = `limit ${carUi.limit}%`;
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

  if (what) carDo(what, carUi.armed?.what === what ? carUi.armed.args : {});
  else if (step) carStep(Number(step));
  else if (days) {
    prefs.carDays = Number(days);
    savePrefs();
    carDaysDraw();
    carDaysLoad();
  } else if (car === 'read') carAskNow();
  else if (car === 'home') carPost('home', {}, button);
  else if (side) carSide(side);
  else if (car === 'log') {
    if ($('#carDlg').open) carSide('log');
    else carToggle('log');
  } else if (car === 'more') carToggle();
  else if (car === 'close') $('#carDlg').close();
  else if (car === 'set' || set) {
    carClose();
    if ($('#carDlg').open) $('#carDlg').close();
    carSettings(set);
  }
}

for (const sel of ['#carp', '#carDlg']) {
  $(sel).addEventListener('click', carPress);

  $(sel).addEventListener('input', event => {
    if (event.target.matches('.climit')) carSlide(event.target);
  });

  $(sel).addEventListener('pointerdown', event => {
    if (event.target.matches('.climit:not(:disabled)')) carUi.sliding = true;
  });
}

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
    if (carUi.open) carClose(true);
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
async function carDaysLoad() {
  const days = prefs.carDays === 7 ? 7 : 1;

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
  if ((prefs.carDays === 7 ? 7 : 1) !== days) carDaysLoad(); // the other picked meanwhile
}

const CV = { w: 440, h: 168, x0: 4, x1: 408, y0: 10, y1: 142 };
const CAR_GAP_MS = 2 * 3600_000; // further apart, what was between is not known: the line is dashed

/** The battery over the span: charging in the watch colour, on the road in the ink, parked muted; the limit a line. */
function carCurve(history) {
  const { from, to, points } = history;
  const xAt = at => CV.x0 + ((Math.max(from, Math.min(to, at)) - from) / (to - from)) * (CV.x1 - CV.x0);
  const yAt = pct => CV.y1 - (pct / 100) * (CV.y1 - CV.y0);
  const limit = state.car?.car?.charge?.limit;
  const last = points.at(-1);

  const grid = [0, 50, 100]
    .map(
      pct =>
        `<line class="g${pct ? '' : ' ax'}" x1="${CV.x0}" x2="${CV.x1}" y1="${yAt(pct)}" y2="${yAt(pct)}"/><text x="${CV.w - 2}" y="${yAt(pct) + 3.5}" text-anchor="end">${pct}${pct === 100 ? '%' : ''}</text>`,
    )
    .join('');

  // a stretch is what the car was doing at its end: a charge shows from the reading before it
  const line = points
    .slice(1)
    .map((point, index) => {
      const before = points[index];

      const doing =
        point.at - before.at > CAR_GAP_MS
          ? 'gap'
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

  const week = history.days === 7;
  const marks = [];

  // the days' midnights, or every six hours — written where there is room
  for (const at = new Date(from); at < to; week ? at.setDate(at.getDate() + 1) : at.setHours(at.getHours() + 6)) {
    if (!marks.length) at.setHours(week ? 24 : Math.ceil((at.getHours() + 1) / 6) * 6, 0, 0, 0);
    marks.push(+at);
  }

  const ticks = marks
    .filter(at => at < to && xAt(at) < CV.x1 - 14 && xAt(at) > CV.x0 + 12)
    .map(
      at =>
        `<line class="t" x1="${xAt(at).toFixed(1)}" x2="${xAt(at).toFixed(1)}" y1="${CV.y1}" y2="${CV.y1 + 4}"/><text x="${xAt(at).toFixed(1)}" y="${CV.y1 + 16}" text-anchor="middle">${week ? WD3[new Date(at).getDay()] : hhmm(at)}</text>`,
    )
    .join('');

  const lim =
    limit == null
      ? ''
      : `<line class="lim" x1="${CV.x0}" x2="${CV.x1}" y1="${yAt(limit)}" y2="${yAt(limit)}"/>${[0, 50, 100].some(pct => Math.abs(pct - limit) < 9) ? '' : `<text class="liml" x="${CV.w - 2}" y="${yAt(limit) + 3.5}" text-anchor="end">${limit}</text>`}`;

  const words = `The battery over the last ${week ? 'week' : 'day'}: from ${points[0]?.pct}% to ${last?.pct}%, ${history.charges.length} charge${history.charges.length === 1 ? '' : 's'}`;

  return `<svg class="ccurve" viewBox="0 0 ${CV.w} ${CV.h}" role="img" aria-label="${esc(words)}">${grid}${lim}${line}${now}${ticks}<g class="chv"></g></svg>`;
}

function carDaysDraw() {
  const box = $('#carDays');
  const days = prefs.carDays === 7 ? 7 : 1;
  const history = carUi.days?.days === days ? carUi.days : null;
  const units = state.car?.car?.units;

  const tab = (count, words) =>
    `<button type="button" data-days="${count}" aria-pressed="${days === count}">${words}</button>`;

  const sideTab = (side, words) =>
    `<button type="button" data-side="${side}" aria-pressed="${carUi.side === side}">${words}</button>`;

  const log = carUi.side === 'log';

  const head = `<div class="cdh"><span class="cseg2">${sideTab('days', 'Battery')}${sideTab('log', 'Commands')}</span>${log ? '' : `<span class="krsay"></span><span class="cseg2">${tab(1, 'Day')}${tab(7, 'Week')}</span>`}</div>`;

  if (log) return carPut(box, head + carLogHtml());

  if (!history) return carPut(box, `${head}<p class="krnone">${carUi.daysBusy ? 'Reading…' : ''}</p>`);

  if (history.points.length < 2) {
    return carPut(
      box,
      `${head}<p class="krnone">The curve starts with the next readings: the board keeps them from today on.</p>`,
    );
  }

  const kwh = history.charges.reduce((sum, charge) => sum + (charge.kwh || 0), 0);
  const some = history.charges.some(charge => charge.kwh == null);

  const stat = (value, words) => `<div><b>${value}</b><span>${words}</span></div>`;

  const rows = history.charges
    .slice(-5)
    .reverse()
    .map(
      charge =>
        `<tr><td>${esc(whenPast(charge.from))}–${hhmm(charge.to)}</td><td>${charge.pctFrom} → ${charge.pctTo}%</td><td>${charge.kwh == null ? '—' : `${charge.kwh.toFixed(1)} kWh`}</td></tr>`,
    )
    .join('');

  carPut(
    box,
    `${head}${carCurve(history)}<div class="ckey" aria-hidden="true"><span><i class="charge"></i>charging</span><span><i class="drive"></i>driving</span><span><i></i>parked</span><span><i class="gap"></i>not read</span></div>` +
      `<div class="cstats">${stat(`${kwh.toFixed(1)} kWh${some ? ' +' : ''}`, `charged, ${history.charges.length === 1 ? 'once' : `${history.charges.length} times`}`)}${stat(history.km == null ? '—' : carKm(history.km, units), 'driven')}</div>${
        rows
          ? `<table class="cchs"><caption class="vh">The last charges</caption><thead class="vh"><tr><th>When</th><th>Battery</th><th>Energy</th></tr></thead><tbody>${rows}</tbody></table>`
          : ''
      }`,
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

  say.innerHTML = `<b>${point.pct}%</b> ${esc(whenPast(point.at))}${point.doing ? ` · ${point.doing === 'charge' ? 'charging' : 'driving'}` : ''}`;
}

$('#carDays').addEventListener('pointermove', carHover);
$('#carDays').addEventListener('pointerleave', carHover);

// ---- called --------------------------------------------------------------------------------------------------------------------
/** The launcher's rows: the car, and what can be pressed now. */
function carRows() {
  const said = state.car;

  if (!said || ['unset', 'off'].includes(said.state)) {
    return [{ name: 'Set up your Tesla', sub: ' — Settings › Car', fn: () => carSettings() }];
  }

  const { car, can } = said;
  const name = said.name || 'the car';

  const rows = [
    {
      name: `${said.name || 'The car'} — its battery and its last days`,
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

  if (can.doors === 'on' && car.body?.locked === false) does(`Lock ${name}`, 'lock');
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
