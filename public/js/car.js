// ---- the car (2026-12-07) ----------------------------------------------------------------------------------------------
// Your Tesla as the server knows it (server/car/car.mjs; `state.car`, the `car` event): a segment on the status bar, in one
// of three looks (`prefs.carSeg`), a click on it the card over the bar (`#carp`, not modal), and ⌥⌘H the same card in a
// dialog of its own with the battery's last day or week beside it (`#carDlg`). The four tiles are always in the same
// place; what changes is the headline, the battery's colour and the two lines under it. Asleep, everything greys and says
// when it was true. What wants a look is the ink or amber and a `!`, never red: red on the bar means a chat is asking you.
// The controls are there as Tesla and Settings › Car allow them: what opens the car, and what wakes it, wants a second
// press (`carUi.armed`). Nothing shows until a car is set up. Its settings are js/car-settings.js.
const carUi = {
  open: false,
  opener: null,
  err: null, // why the last press came to nothing
  armed: null, // a control waiting for its second press: {what, wake, args}
  armTimer: 0,
  temp: null, // the temperature being stepped, not sent yet
  tempTimer: 0,
  days: null, // the history as loaded: {days, points, charges, km…}
  daysBusy: false,
  daysFor: 0,
};

const CAR_SEGS = { battery: 'The battery and its %', range: 'The % and the range', cabin: 'The % and the cabin' };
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
  const cabin = climate?.inside == null ? '' : carDeg(climate.inside, units);
  const look = Object.hasOwn(CAR_SEGS, prefs.carSeg) ? prefs.carSeg : 'battery';
  const left = carLeft(car);

  // what the car does first, what wants a look over it, then the look's own
  const does = asleep
    ? 'asleep'
    : left
      ? car.body.locked === false
        ? 'unlocked'
        : 'open'
      : car.driving
        ? car.drive.gear
        : '';

  const own = look === 'range' ? range : look === 'cabin' ? cabin : '';
  const going = car.charging && look === 'battery' && charge.limit != null ? `→ ${charge.limit}%` : '';
  const tail = [own, does].filter(Boolean);

  // under the pointer, what the look leaves out — in the bar's own room, nothing else moving
  const more = look === 'battery' ? [range, cabin] : look === 'range' ? [cabin] : [range];
  const wants = carWants(car);

  const tip = [
    `${said.name || said.model}: ${charge.pct}%${range ? ` · ${range}` : ''}`,
    carHead(said),
    ...(wants.length ? [`wants a look: ${wants.join(', ')}`] : []),
    `${said.src === 'car' ? 'from the car' : 'Tesla’s copy'}, ${hhmm(charge.at)}`,
    ...(said.error ? [said.error.words] : []),
    'Click for the card · ⌥⌘H, with its last days',
  ].join('\n');

  return [
    `<button class="seg car${on}${asleep ? ' zz' : ''}${car.charging ? ' chg' : ''}" id="sbCar" aria-haspopup="dialog" aria-expanded="${carUi.open}" title="${esc(tip)}">${car.charging ? BOLT_SVG : ''}${batterySvg(charge.pct)}<b>${rn('car', charge.pct)}%</b>${going ? `<span class="krt">${going}</span>` : ''}${tail.length ? `<span class="krt">· ${esc(tail.join(' · '))}</span>` : ''}<span class="cmore" aria-hidden="true">${more
      .filter(Boolean)
      .map(word => `· ${esc(word)}`)
      .join(
        ' ',
      )}</span>${wants.length ? '<b class="cbang">!</b>' : ''}${wants.length ? '<span class="vh"> wants a look</span>' : ''}</button>`,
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
  const limit = charge.limit == null ? '' : `limit ${charge.limit}%`;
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

const carTile = (key, value, sub, { warn = false, at = 0 } = {}) =>
  `<div class="ctile${warn ? ' warn' : ''}"><span class="k">${key}</span><b>${value}${warn ? ' !' : ''}</b><small>${at ? `as of <span data-at="${new Date(at).toISOString()}"></span> ago` : sub}</small></div>`;

function carTiles(said) {
  const { car } = said;
  const { climate, body, where, units, charge } = car;
  const asleep = carAsleep(said);
  const old = asleep ? body?.at || 0 : 0;
  const tiles = [];

  if (!climate || climate.inside == null || asleep) {
    tiles.push(carTile('CLIMATE', '—', asleep ? 'not measured asleep' : 'not said'));
  } else {
    const inside = carDeg(climate.inside, units);
    const to = climate.on && climate.set != null && Math.abs(climate.set - climate.inside) >= 1;

    tiles.push(
      carTile(
        'CLIMATE',
        to ? `${inside} → ${carDeg(climate.set, units, 1)}` : inside,
        `in${climate.outside == null ? '' : ` · ${carDeg(climate.outside, units)} out`} · ${climate.on ? 'on' : 'off'}`,
      ),
    );
  }

  const open = body?.open || [];

  tiles.push(
    !body || body.locked == null
      ? carTile('LOCKS', '—', 'not said')
      : carTile(
          'LOCKS',
          body.locked ? 'Locked' : 'Unlocked',
          open.length
            ? esc(`${open.slice(0, 2).join(', ')} open${open.length > 2 ? ` +${open.length - 2}` : ''}`)
            : 'all shut',
          { warn: !!carLeft(car), at: open.length ? 0 : old },
        ),
  );

  const far = where.km == null ? '' : `${carKm(where.km, units, where.km < 10 ? 1 : 0)} from home`;
  const plugged = charge && charge.state && charge.state !== 'unplugged';
  const since = said.parkedAt ? `since ${whenPast(said.parkedAt)}` : '';

  const [place, about] =
    where.at === 'home'
      ? ['At home', plugged ? 'plugged in' : since || 'where it sleeps']
      : where.at === 'away'
        ? ['Away', far]
        : where.at === 'road'
          ? ['On the road', far || 'in gear']
          : [
              '—',
              !said.app.scopes.place
                ? 'not shared with the board'
                : where.known
                  ? 'no home set yet'
                  : 'not said since it moved',
            ];

  tiles.push(carTile('WHERE', place, about, { at: place === '—' ? 0 : old }));
  const low = lowTyres(car);

  tiles.push(
    carTile(
      `TYRES · ${units?.psi ? 'PSI' : 'BAR'}`,
      body?.tyres ? body.tyres.map(bar => carBar(bar, units)).join(' ') : '—',
      low.length ? `${low.join(', ')} low` : body?.tyres ? 'front · back' : 'not said',
      { warn: !!low.length, at: low.length || !body?.tyres ? 0 : old },
    ),
  );

  return `<div class="ctiles">${tiles.join('')}</div>`;
}

/** A time gone by: the minute today, the day before it else. */
const whenPast = ts => (dayOf(ts) === 'Today' ? hhmm(ts) : `${dayOf(ts)} ${hhmm(ts)}`);

// ---- its controls --------------------------------------------------------------------------------------------------------------
const CAN_SAYS = {
  scope: 'Not ticked when you signed in to Tesla',
  pair: 'The car does not know the board’s key yet',
};

const ctlBtn = (what, label, sure = '') => {
  const said = state.car;
  const armed = carUi.armed?.what === what;
  const doing = said.doing?.what === what;

  const words = doing
    ? said.doing.step === 'waking'
      ? 'Waking it…'
      : 'Asking…'
    : armed
      ? carUi.armed.wake
        ? `${what === 'trunk' ? 'Wake it for the trunk' : 'Asleep: wake it'}? 2¢`
        : sure
      : label;

  return `<button type="button" class="btn cctl${armed ? ' armed' : ''}" data-do="${what}"${said.doing ? ' disabled' : ''}>${esc(words)}</button>`;
};

/** A temperature or a limit has no button of its own: one for its second press, while it waits for it. */
const ctlWake = (what, label) =>
  carUi.armed?.what === what || state.car.doing?.what === what ? ctlBtn(what, label) : '';

/** A group as it stands: its buttons, or why it has none. */
function carCtls(said) {
  const { car, can } = said;
  const { charge, climate, body, units } = car;
  const rows = [];
  const why = [...new Set(Object.values(can).filter(word => CAN_SAYS[word]))];

  if (can.climate === 'on' && climate) {
    const set = carUi.temp ?? climate.set;
    const [least, most] = climate.range;
    const to = set == null ? '' : ` to ${carDeg(set, units, 1)}`;

    const word =
      climate.inside == null || set == null || Math.abs(climate.inside - set) < 1
        ? 'Climate on'
        : `${climate.inside < set ? 'Warm' : 'Cool'}${to}`;

    const step = (by, sign, says) =>
      `<button type="button" class="btn cstep" data-step="${by}" aria-label="${says}" title="${says}"${said.doing || set == null || set + by < least || set + by > most ? ' disabled' : ''}>${sign}</button>`;

    rows.push(
      `<span class="cgrp">${climate.on ? ctlBtn('climateOff', 'Climate off') : ctlBtn('climateOn', word)}<span class="ctemp">${step(-0.5, '−', 'Half a degree less')}<b>${set == null ? '—' : carDeg(set, units, 1)}</b>${step(0.5, '+', 'Half a degree more')}</span>${ctlWake('temperature', 'Set it')}</span>`,
    );
  }

  if (can.charging === 'on' && charge) {
    const plugged = charge.state && charge.state !== 'unplugged';
    const [least, most] = charge.limits;
    const steps = [];
    const shown = carUi.armed?.what === 'chargeLimit' ? carUi.armed.args.percent : charge.limit;

    for (let pct = least; pct <= most; pct += 5) steps.push(pct);
    if (charge.limit != null && !steps.includes(charge.limit)) steps.push(charge.limit);
    steps.sort((left, right) => left - right);

    const press = !plugged
      ? ''
      : car.charging
        ? ctlBtn('chargeStop', 'Stop charging')
        : charge.state === 'complete'
          ? ''
          : ctlBtn('chargeStart', 'Start charging');

    rows.push(
      `<span class="cgrp">${press}<label class="climit">Limit <select data-do="chargeLimit" aria-label="Charge limit"${said.doing ? ' disabled' : ''}>${steps
        .map(pct => `<option value="${pct}"${pct === shown ? ' selected' : ''}>${pct}%</option>`)
        .join('')}</select></label>${ctlWake('chargeLimit', 'Set it')}</span>`,
    );
  }

  if (can.doors === 'on') {
    const trunk = body?.open.includes('trunk');

    rows.push(
      `<span class="cgrp">${body?.locked ? '' : ctlBtn('lock', 'Lock')}${car.driving ? '' : ctlBtn('trunk', trunk ? 'Close the trunk' : 'Open the trunk', trunk ? 'Close it? Press again' : 'Open it? Press again')}${ctlBtn('flash', 'Flash')}</span>`,
    );
  }

  if (why.length) {
    rows.push(
      `<button type="button" class="krwhy" data-set="${why.includes('pair') ? '#carPairRow' : '#carSignRow'}">${esc(why.map(word => CAN_SAYS[word]).join(' · '))} — Settings › Car</button>`,
    );
  }

  return rows.length ? `<div class="cctls">${rows.join('')}</div>` : '';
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

  const tone = asleep
    ? ' zz'
    : car.charging || (car.climate?.on && !car.driving)
      ? ' lit'
      : carWants(car).length
        ? ' warn'
        : '';

  return (
    `<div class="chero${asleep ? ' zz' : ''}${car.charging ? ' chg' : ''}"><div class="cnum"><b>${charge.pct}%</b>${charge.rangeKm == null ? '' : `<span>${carKm(charge.rangeKm, units)}</span>`}<span class="chead${tone}">${esc(carHead(said))}${carWants(car).length && !asleep ? ' !' : ''}</span></div>` +
    `<div class="ctrack" role="img" aria-label="${charge.pct}% full${charge.limit == null ? '' : `, its limit ${charge.limit}%`}"><i style="width:${charge.pct}%"></i>${charge.limit == null ? '' : `<u style="left:${charge.limit}%"></u>`}</div>` +
    `<div class="clines"><span>${esc(one)}</span><span>${esc(two)}</span></div></div>${carTiles(said)}${carCtls(
      said,
    )}${carUi.err ? `<p class="cerr" role="alert">${esc(carSays(carUi.err))}</p>` : said.error ? `<p class="cerr">Not read: ${esc(said.error.words)}</p>` : ''}` +
    `<div class="cfoot"><span>${foot.join(' · ')}</span><span title="Tesla takes $10 a month off your app’s bill; the board keeps to what you set">${spent}</span></div>`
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
    ['do', 'step', 'car', 'set', 'days']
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

  if (!said) return;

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

  if (!said || !['ok', 'unknown'].includes(said.state)) {
    carClose();
    if ($('#carDlg').open) $('#carDlg').close();
  }

  renderBar();
  carDraw();
  carSetSync();
  if ($('#carDlg').open && said.readAt !== carUi.daysFor) carDaysLoad();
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
  settingsAt('car', carNextRow());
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

/** ⌥⌘H: the car with its last days; again closes it; not set up, where it is. */
function carToggle() {
  const dlg = $('#carDlg');

  if (dlg.open) return dlg.close();
  if (!carReady()) return;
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
  carAskOld();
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
  if (!state.car || !carAsleep(state.car)) return;
  clearTimeout(carUi.tempTimer);
  carUi.temp = null;
}

function carArm(what, wake, args = {}) {
  carDisarm();
  carUi.armed = { what, wake, args };

  carUi.armTimer = setTimeout(() => {
    carDisarm();
    carUi.temp = null; // never sent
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
  const { do: what, step, car, set, days } = button.dataset;

  if (what) carDo(what, carUi.armed?.what === what ? carUi.armed.args : {});
  else if (step) carStep(Number(step));
  else if (days) {
    prefs.carDays = Number(days);
    savePrefs();
    carDaysDraw();
    carDaysLoad();
  } else if (car === 'read') carAskNow();
  else if (car === 'more') carToggle();
  else if (car === 'close') $('#carDlg').close();
  else if (car === 'set' || set) {
    carClose();
    if ($('#carDlg').open) $('#carDlg').close();
    settingsAt('car', set || carNextRow());
  }
}

for (const sel of ['#carp', '#carDlg']) {
  $(sel).addEventListener('click', carPress);

  $(sel).addEventListener('change', event => {
    if (event.target.dataset.do !== 'chargeLimit') return;
    carDisarm(); // another limit than the one waiting for its second press
    carDo('chargeLimit', { percent: Number(event.target.value) });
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

  const head = `<div class="cdh"><h4>Battery</h4><span class="cseg2">${tab(1, 'Day')}${tab(7, 'Week')}</span><span class="krsay"></span></div>`;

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
    return [{ name: 'Set up your Tesla', sub: ' — Settings › Car', fn: () => settingsAt('car', carNextRow()) }];
  }

  const { car, can } = said;
  const name = said.name || 'the car';

  const rows = [
    {
      name: `${said.name || 'The car'} — its battery and its last days`,
      sub: car?.charge ? ` — ${car.charge.pct}% · ${carHead(said).toLowerCase()}` : '',
      hint: '⌥⌘H',
      fn: carToggle,
    },
  ];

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
