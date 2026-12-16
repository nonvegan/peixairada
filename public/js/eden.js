// ---- your desk at the office (2026-12-10): Eden's, on the bar, in a card over it, and in Settings › Eden ----
// The server asks Eden (server/eden.mjs) and hands the page what it would draw — never the session. The bar says the
// desk you have today, or the next office day you have none for, in amber (red on the bar is a question's); the card is
// the next office days, each one's desk or the desks free, booked and cancelled with a click. With the floors' plans
// (the map, 2026-12-10), a day is a floor's plan: who sits where, their faces, and the desks free to pick. A day with
// your desk on it still lets you pick a free one: Switch moves the booking there in one step (Eden's edit), never a
// cancel and a book, so the day is never without a desk. Book for me and Keep trying (2026-12-15; server/eden-auto.mjs):
// the board books each office day as Eden opens it and watches the days it could not, or did below your first desk —
// the card says which days it booked and what it is watching, and lets you watch a day, or take one off, yourself.
const edenUi = {
  open: false,
  sel: null,
  busy: null,
  err: null,
  opener: null,
  floor: null,
  seat: null,
  says: new Map(),
  sure: null, // the booking whose Cancel was pressed once: a second press cancels it (2026-12-10)
  sureTimer: 0,
};

const BIG_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg>';

const SMALL_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 6.5h-4v-4M9.5 6.5l4.5-4.5M2.5 9.5h4v4M6.5 9.5 2 14"/></svg>';

const DESK_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 6.5h13M3 6.5v7M13 6.5v7M5.5 6.5V4.25c0-.97.78-1.75 1.75-1.75h1.5c.97 0 1.75.78 1.75 1.75V6.5"/></svg>';

// Eden not read (2026-12-15): the desk struck through, and no words — the tip says what went wrong
const DESK_OFF_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 6.5h13M3 6.5v7M13 6.5v7M5.5 6.5V4.25c0-.97.78-1.75 1.75-1.75h1.5c.97 0 1.75.78 1.75 1.75V6.5M1.5 1.5l13 13"/></svg>';

const edenSaid = () => state.eden || {};
const edenToday = () => dayKeyOf(Date.now());
const edenFree = day => (day.free ? day.free.length : 0);

/** Today, Tomorrow, or the weekday and the day of the month. */
function edenDayName(date, long = false) {
  const at = new Date(`${date}T12:00:00`);
  const today = new Date(`${edenToday()}T12:00:00`);
  const ahead = Math.round((at.getTime() - today.getTime()) / 86_400_000);

  if (ahead === 0) return 'Today';
  if (ahead === 1) return 'Tomorrow';
  return at.toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric' } : { weekday: 'short' });
}

/** A day's date, short: Fri 11 Dec (2026-12-10: what Book and Cancel act on, said on them). */
const edenDate = date =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** A day's date of the month and its month, short: 11 Dec (2026-12-10). */
const edenDayOf = date => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** The day the bar and the card are on (2026-12-11): today, a desk of yours or not, till Settings › Eden's hour
 *  (`prefs.edenUntil`, 18:00) — then the next office day. */
function edenFocus(said) {
  const [hours, minutes] = String(prefs.edenUntil || '18:00')
    .split(':')
    .map(Number);

  const now = new Date();
  const past = now.getHours() * 60 + now.getMinutes() >= (hours || 0) * 60 + (minutes || 0);
  const today = edenToday();

  return (said.days || []).find(day => (past ? day.date > today : day.date >= today)) || null;
}

/** The first office day from the one the bar is on without a desk of yours, else none. */
function edenWanting(said) {
  const from = edenFocus(said)?.date || edenToday();

  return (said.days || []).find(day => day.date >= from && !day.mine && !edenNotGoing(said, day.date)) || null;
}

/** Why a day wants no desk — no amber, no reminder (2026-12-15): `off`, you said you are not going; `leave` or `holiday`,
 *  BambooHR's, unless you are coming in all the same — else null. */
function edenWhyNot(said, date) {
  if (said.auto?.off?.includes(date)) return 'off';
  return said.auto?.going?.includes(date) ? null : said.auto?.away?.[date] || null;
}

const edenNotGoing = (said, date) => !!edenWhyNot(said, date);
/** A day off in BambooHR: no desk is offered on it — one you pick yourself is yours to book. */
const edenAwayDay = day => ['leave', 'holiday'].includes(edenWhyNot(edenSaid(), day.date));
const EDEN_WHY = { off: 'not going', leave: 'day off', holiday: 'holiday' };

// What the bar shows of it (2026-12-10; `prefs.edenParts`): each part a control of its kind — a choice of two, a pair,
// a switch — in Settings › Eden's *On the bar*, and the same from a right-click on it. `desk` off: the icon alone, amber
// while a day has none (`lack`).
const EDEN_PARTS = ['desk', 'day', 'floor', 'lack', 'left']; // which day: an hour, not a part (2026-12-11)

const edenHas = part => Array.isArray(prefs.edenParts) && prefs.edenParts.includes(part);

function setEdenPart(part, on) {
  const now = new Set(prefs.edenParts || []);

  if (on) now.add(part);
  else now.delete(part);
  prefs.edenParts = EDEN_PARTS.filter(one => now.has(one));
  savePrefs();
  renderBar();
  renderEdenSet(true);
}

/** Its rows in a right-click's menu: each choice of two a pair of radios, the rest ticks; a row that does nothing now
 *  says why. */
const edenPartRows = () => {
  const desk = edenHas('desk');

  const radio = (label, part, on, off) => ({
    t: label,
    on: edenHas(part) === on,
    off,
    fn: () => setEdenPart(part, on),
  });

  const check = (label, part, off) => ({
    t: label,
    on: edenHas(part),
    check: true,
    off,
    fn: () => setEdenPart(part, !edenHas(part)),
  });

  return [
    radio('Your desk', 'desk', true),
    radio('The icon alone', 'desk', false),
    { hr: true },
    check('Its day', 'day', !desk),
    check('Its floor', 'floor', !desk),
    { hr: true },
    check('Amber for a day without one', 'lack'),
    check('How many are left', 'left', !edenHas('lack')),
    { hr: true },
    { t: `Today’s till ${prefs.edenUntil || '18:00'}…`, fn: () => settingsAt('eden', '#edenUntilRow') },
    { t: 'Eden settings…', fn: () => settingsAt('eden', '#edenBarRow') },
  ];
};

/** The bar's segment: today's desk, else the next office day's, else that it has none — and how few are left: as
 *  much of it as its parts say. */
function edenSeg() {
  const said = edenSaid();

  if (!said.set || !said.on) return [];
  const on = edenUi.open ? ' on' : '';
  const says = edenBarSays(said);

  return [
    `<button class="seg desk${says.cls}${on}" id="sbDesk" title="${esc(says.tip)}"${says.words ? '' : ` aria-label="${esc(says.tip)}"`}>${says.icon || DESK_SVG}${says.words ? `<span>${says.words}</span>` : ''}</button>`,
  ];
}

/** A floor as the bar says it, short (2026-12-15): 2nd Floor 2F, Floor 3 3F, Ground GF — any other name as it is. */
function edenFloorShort(name) {
  const text = String(name || '').trim();
  const level = text.match(/^(\d+)(?:st|nd|rd|th)?\s*(?:floor|fl\.?)$/i) || text.match(/^(?:floor|level)\s*(\d+)$/i);

  if (level) return `${level[1]}F`;
  return /^ground(\s*floor)?$/i.test(text) ? 'GF' : text;
}

/** A desk as the bar says it, short (2026-12-15): Spot 23 is 23 — its number alone; any other name as it is. The tip
 *  and the card keep the whole name. */
function edenDeskShort(name) {
  const text = String(name || '').trim();

  return text.match(/^[A-Za-z]+\.?\s*(\d+[A-Za-z]?)$/)?.[1] || text;
}

/** What the segment says: `{cls, words (markup, '' for the icon alone), tip, icon?}`. */
function edenBarSays(said) {
  const seg = (cls, words, tip, icon = null) => ({ cls, words, tip, icon });

  if (said.signedOut) {
    return seg(' quiet', 'Eden: sign in', 'Eden signed the board out — a click goes to Settings › Eden');
  }

  if (!said.days?.length && said.error) return seg(' quiet', '', `Eden not read: ${said.error}`, DESK_OFF_SVG);
  if (!said.days?.length) return seg(' quiet', 'Desk…', 'Asking Eden…');

  const today = said.days.find(day => day.date === edenToday());
  const next = said.days.find(day => day.date > edenToday());
  const focus = edenFocus(said);
  const want = edenHas('lack') ? edenWanting(said) : null;
  const left = day => (edenHas('left') && edenFree(day) <= 5 ? ` · ${edenFree(day)} left` : '');
  const named = day => edenHas('day') && day.date !== edenToday();
  const yours = day => `${day.mine.desk}${day.mine.floor ? `, ${day.mine.floor}` : ''}`;

  // a desk on a day off, or a day off no more (2026-12-15): the card asks
  const asks = !!(said.auto?.clash?.length || said.auto?.back?.length);

  const tip = [
    said.auto?.clash?.length &&
      `${said.auto.clash.length === 1 ? 'A desk' : `${said.auto.clash.length} desks`} booked while you’re off`,
    today?.mine && `Your desk today: ${yours(today)}`,
    next?.mine && `Your desk ${edenDayName(next.date, true).toLowerCase()}: ${yours(next)}`,
    want ? `No desk for ${edenDayName(want.date, true)} yet — a click to book one` : 'A click for the next days',
  ]
    .filter(Boolean)
    .join('\n');

  // the day it is on, a desk of yours or not (2026-12-11): today till Settings › Eden's hour, then the next office day
  if (focus && edenHas('desk') && focus.mine) {
    const floor = edenHas('floor') && focus.mine.floor ? ` · ${esc(edenFloorShort(focus.mine.floor))}` : '';
    const day = named(focus) ? `${esc(edenDayName(focus.date))}: ` : '';

    return seg(
      want ? ' lacks' : '',
      `${day}<b>${esc(edenDeskShort(focus.mine.desk))}</b>${floor}${want || asks ? '<i class="ddot"></i>' : ''}`,
      tip,
    );
  }

  // a day you are not going: said, never amber for itself (2026-12-15)
  if (focus && edenHas('desk') && edenNotGoing(said, focus.date)) {
    return seg(
      want ? ' lacks' : ' quiet',
      esc(`${edenDayName(focus.date)}: ${EDEN_WHY[edenWhyNot(said, focus.date)]}`) +
        (asks ? '<i class="ddot"></i>' : ''),
      tip,
    );
  }

  if (focus && edenHas('desk')) {
    const lacks = want?.date === focus.date;

    return seg(lacks ? ' lacks' : '', esc(`${edenDayName(focus.date)}: no desk${lacks ? left(focus) : ''}`), tip);
  }

  // the icon alone: amber while a day wants a desk
  return seg(want ? ' lacks' : '', '', tip);
}

// ---- the card -------------------------------------------------------------------------------------------------------

function edenDayHtml(day) {
  const sel = day.date === edenUi.sel;
  const full = day.total ? Math.min(1, (day.booked || 0) / day.total) : 0;
  const auto = edenSaid().auto || {};
  const off = !day.mine && edenWhyNot(edenSaid(), day.date);
  const watching = auto.watching?.[day.date];
  const leave = bambooDay(day.date); // BambooHR's word on the day (2026-12-15)

  // the board's booking, a watch, a day off: a word after the desk (2026-12-15)
  const mark =
    day.mine && auto.booked?.[day.date] === day.mine.id
      ? '<em class="edby">auto</em>'
      : watching
        ? '<em class="edby">watching</em>'
        : '';

  // …or your day off, when the desk is there all the same: whole, half, or waiting for an answer
  const away = auto.going?.includes(day.date)
    ? 'coming in'
    : leave === 'half'
      ? `${bambooPart(day.date)} day off`
      : leave === 'asked'
        ? 'off, asked'
        : day.mine && edenWhyNot(edenSaid(), day.date) === 'leave'
          ? 'day off'
          : '';

  const words = day.mine ? esc(day.mine.desk) : off ? EDEN_WHY[off] : 'no desk';
  // today without a desk is amber as any day wanting one, till Settings › Eden's hour; past it, nothing to do (2026-12-11)
  const over = day.date === edenToday() && edenFocus(edenSaid())?.date !== day.date;

  return `<button type="button" class="edday${day.mine ? ' mine' : off ? ' off' : over ? ' today' : ''}" data-date="${day.date}" aria-pressed="${sel}" title="${esc(`${edenDayName(day.date, true)}: ${day.mine ? `${day.mine.desk} is yours` : off ? EDEN_WHY[off] : 'no desk of yours'}${away ? `, ${away}` : ''}${day.total ? ` — ${day.booked} of ${day.total} booked` : ''}`)}"><i>${esc(edenDayName(day.date))} <b>${esc(edenDayOf(day.date))}</b></i><span>${words}</span>${away ? `<em class="edby">${away}</em>` : mark}<s style="--p:${full.toFixed(2)}"></s></button>`;
}

// ---- the map --------------------------------------------------------------------------------------------------------
// Its pictures come from the server (`/api/eden/pic/…`, `/api/eden/plan/…`), keyed: fetched once each, kept as blob
// URLs, and the card drawn again when they are in — the markup names a picture only once it has one.

const edenPics = new Map(); // 'pic/<hash>' or 'plan/<key>' → its blob URL, or the promise of it, or {err, at}
const edenPicQ = [];
let edenPicRun = 0;
let edenPicWho = 0; // one more each time they are another account's: one fetched for the last is not kept
let edenDrawTimer = 0;

/** A picture's URL if it is in, else null — and asked for, once (a failure again a minute on). */
function edenPic(kind, name) {
  const id = `${kind}/${name}`;
  const got = edenPics.get(id);

  if (typeof got === 'string') return got;
  if (got && !(got.err && Date.now() - got.at > 60_000)) return null;

  edenPics.set(
    id,
    new Promise(done => {
      edenPicQ.push({ id, done });
      edenPicPump();
    }),
  );

  return null;
}

/** Another account, or none: the pictures of the last one's office let go. */
function edenPicsDrop() {
  edenPicWho++;
  for (const { done } of edenPicQ.splice(0)) done();
  for (const got of edenPics.values()) if (typeof got === 'string') URL.revokeObjectURL(got);
  edenPics.clear();
}

function edenPicPump() {
  while (edenPicRun < 4 && edenPicQ.length) {
    const { id, done } = edenPicQ.shift();
    const whose = edenPicWho;

    edenPicRun++;

    (async () => {
      await keySafe();
      const response = await fetch(`/api/eden/${id}`, { headers: keyHeaders() });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();

      if (whose === edenPicWho) edenPics.set(id, URL.createObjectURL(blob));
    })()
      .catch(error => {
        if (whose === edenPicWho) edenPics.set(id, { err: error.message, at: Date.now() });
      })
      .finally(() => {
        edenPicRun--;
        done();
        edenPicPump();
        clearTimeout(edenDrawTimer);
        edenDrawTimer = setTimeout(edenDraw, 60); // the pictures that came together, drawn once
      });
  }
}

const edenInitials = name =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word[0])
    .filter((letter, at, all) => at === 0 || at === all.length - 1)
    .join('')
    .toUpperCase();

/** Someone's face: their picture, else their initials. */
function edenFace(said, id) {
  const who = said.people?.[id];
  const src = who?.pic && edenPic('pic', who.pic);

  return src ? `<img src="${esc(src)}" alt="" draggable="false">` : `<b>${esc(edenInitials(who?.name))}</b>`;
}

/** The floor the map shows that day: the one picked, else the one your desk is on, else the picked desk's, else the one
 *  with the most free. */
function edenFloor(day, said) {
  const floors = said.floors || [];
  const free = new Set((day.free || []).map(desk => desk.id));
  const holding = id => id && floors.find(floor => floor.seats.some(seat => seat.id === id));
  const freeOn = floor => floor.seats.filter(seat => free.has(seat.id)).length;

  // the one clicked, the one with your desk that day, your floor (Settings › Eden, 2026-12-10), the desk picked's…
  return (
    floors.find(floor => floor.id === edenUi.floor) ||
    holding(day.mine?.seat) ||
    floors.find(floor => floor.name === said.office?.floor) ||
    holding(edenUi.seat) ||
    holding(day.pick?.id) ||
    [...floors].sort((left, right) => freeOn(right) - freeOn(left))[0]
  );
}

/** The day on the map: its floors, the plan, a seat each desk — a face where someone sits, a dot to pick where it is
 *  free — and under it the seat the pointer is on, else the one picked, with Book, Cancel, or Switch to the one picked
 *  when the day has your desk. */
function edenMapHtml(day, said) {
  const floors = said.floors;
  const floor = edenFloor(day, said);
  const free = new Set((day.free || []).map(desk => desk.id));
  const usual = (said.usual || []).map(entry => entry.id); // by id: each floor has its own Spot 2
  const busy = !!edenUi.busy;

  if (!free.has(edenUi.seat)) edenUi.seat = null;
  // a desk of yours that day: none picked for you, one you pick is the one to switch to
  const picked = day.mine ? edenUi.seat : edenUi.seat || (edenAwayDay(day) ? null : day.pick?.id) || null;

  const known = new Map(
    floors.flatMap(each => each.seats.map(seat => [seat.id, { id: seat.id, desk: seat.desk, floor: each.name }])),
  );

  const off = (day.free || []).filter(desk => !known.has(desk.id)); // free, and on no plan: listed under it

  for (const desk of off) known.set(desk.id, desk);
  if (day.mine && !known.has(day.mine.seat)) known.set(day.mine.seat, { ...day.mine, id: day.mine.seat });

  edenUi.says.clear();

  const say = (seat, how) => {
    const words = `${seat.desk} · ${how}`;

    edenUi.says.set(seat.id, words);
    return words;
  };

  const seats = floor.seats
    .map(seat => {
      const at = `style="left:${(seat.x * 100).toFixed(2)}%;top:${(seat.y * 100).toFixed(2)}%" data-seat="${esc(seat.id)}"`;

      // a button: pressed, it puts back the one picked to switch to
      if (day.mine?.seat === seat.id) {
        return `<button type="button" class="seat me" ${at} aria-pressed="${!picked}" aria-label="${esc(say(seat, 'yours'))}">${edenFace(said, said.who)}</button>`;
      }

      if (free.has(seat.id)) {
        const mine = usual.indexOf(seat.id);
        const how = `free${mine === 0 ? ' · your most booked' : mine > 0 ? ' · one of yours' : ''}`;

        return `<button type="button" class="seat free${mine >= 0 ? ' usual' : ''}" ${at} aria-pressed="${picked === seat.id}" aria-label="${esc(say(seat, how))}"></button>`;
      }

      const person = day.taken?.[seat.id] || seat.owner;

      if (person) {
        const who = said.people?.[person]?.name || 'someone';
        const how = day.taken?.[seat.id] ? who : `${who}'s, assigned`;

        return `<span class="seat who${day.taken?.[seat.id] ? '' : ' own'}" ${at} role="img" aria-label="${esc(say(seat, how))}">${edenFace(said, person)}</span>`;
      }

      return `<span class="seat off" ${at} role="img" aria-label="${esc(say(seat, 'not to be booked'))}"></span>`;
    })
    .join('');

  const tabs = `<div class="edfloors">${
    floors.length > 1
      ? `<span role="group" aria-label="Floor">${floors
          .map(
            each =>
              `<button type="button" data-floor="${esc(each.id)}" aria-pressed="${each === floor}">${esc(each.name)}<i>${each.seats.filter(seat => free.has(seat.id)).length} free</i></button>`,
          )
          .join('')}</span>`
      : `<b>${esc(floor.name)}</b>`
  }<button type="button" class="edre edbig" data-big aria-pressed="${!!prefs.edenBig}" title="${prefs.edenBig ? 'A smaller map' : 'A larger map'}" aria-label="A larger map">${prefs.edenBig ? SMALL_SVG : BIG_SVG}</button></div>`;

  const plan = floor.plan && edenPic('plan', floor.plan);
  const ground = plan ? `<i class="edplan" style="--plan:url(${esc(plan)})"></i>` : '';
  const chosen = known.get(picked || day.mine?.seat);
  const elsewhere = chosen?.floor && chosen.floor !== floor.name ? ` · ${chosen.floor}` : '';

  const more = off.length
    ? `<div class="edfree edunmapped"><div class="edfloor"><span>Not on the map</span>${off
        .map(
          desk =>
            `<button type="button" class="edchip${usual.includes(desk.id) ? ' usual' : ''}" data-seat="${esc(desk.id)}" aria-pressed="${picked === desk.id}" title="${esc(`${desk.desk}${desk.floor ? `, ${desk.floor}` : ''}: free`)}">${esc(desk.desk)}</button>`,
        )
        .join('')}</div></div>`
    : '';

  const rest = chosen
    ? `${edenUi.says.get(chosen.id) || `${chosen.desk} · ${chosen.id === day.mine?.seat ? 'yours' : 'free'}`}${elsewhere}`
    : floor.seats.some(seat => free.has(seat.id))
      ? edenAwayDay(day) && !day.mine
        ? 'Pick a desk only if you’re coming in'
        : 'Pick a free desk'
      : 'Nothing free here — another floor?';

  const act =
    day.mine && picked
      ? edenSwitchHtml(day, chosen)
      : day.mine
        ? edenCancelHtml(day)
        : chosen
          ? `<button type="button" class="btn go" data-book="${esc(chosen.id)}"${busy ? ' disabled' : ''}>${edenUi.busy === chosen.id ? 'Booking…' : `Book ${esc(chosen.desk)} · ${esc(edenDate(day.date))}`}</button>`
          : '';

  return `${tabs}<div class="edmap" style="--ar:${floor.ar}">${ground}${seats}</div><div class="edseat"><span class="edsay" data-rest="${esc(rest)}">${esc(rest)}</span>${edenGoingHtml(day, said)}${act}</div>${more}`;
}

/** Your desk that day for the one picked: Keep puts it back, Switch moves the booking — one press, as a desk is still
 *  yours after it. */
function edenSwitchHtml(day, chosen) {
  const busy = edenUi.busy ? ' disabled' : '';
  const keep = `<button type="button" class="btn" data-keep${busy} title="Keep ${esc(day.mine.desk)}">Keep</button>`;

  return `${keep}<button type="button" class="btn go" data-move="${esc(chosen.id)}"${busy} title="${esc(`${day.mine.desk} is let go in the same step`)}">${edenUi.busy === chosen.id ? 'Switching…' : `Switch to ${esc(chosen.desk)} · ${esc(edenDate(day.date))}`}</button>`;
}

/** Cancel, with the day it lets go of; pressed once, it asks again — a booking let go may not come back. */
function edenCancelHtml(day) {
  if (!day.mine.canCancel || edenWhyNot(edenSaid(), day.date) === 'leave') return ''; // a day off's row has it
  const sure = edenUi.sure === day.mine.id;
  const when = edenDate(day.date);

  return `<button type="button" class="btn edcancel${sure ? ' danger sure' : ''}" data-cancel="${esc(day.mine.id)}"${edenUi.busy ? ' disabled' : ''} title="${sure ? 'Press again to let it go in Eden' : `Cancel your booking of ${esc(day.mine.desk)} on ${esc(when)}`}">${edenUi.busy === day.mine.id ? 'Cancelling…' : sure ? `Let ${esc(day.mine.desk)} go?` : `Cancel · ${esc(when)}`}</button>`;
}

/** Not going, on any day (2026-12-15), in the line of the day's other buttons: with a desk of yours it lets it go (asked
 *  twice, as Cancel), and either way nothing books, watches or asks for that day till I'm going. A day off says so in
 *  its own row (`edenAutoHtml`). */
function edenGoingHtml(day, said) {
  if (!said.auto || edenNotGoing(said, day.date)) return '';
  const busy = edenUi.busy ? ' disabled' : '';

  if (!day.mine) {
    return `<button type="button" class="btn" data-off="on"${busy} title="Nothing is booked, watched or asked for ${esc(edenDate(day.date))}">Not going</button>`;
  }

  if (!day.mine.canCancel) return '';
  const key = `off:${day.mine.id}`;
  const sure = edenUi.sure === key;

  return `<button type="button" class="btn${sure ? ' danger sure' : ''}" data-notgoing="${esc(day.mine.id)}"${busy} title="${sure ? 'Press again to let it go in Eden' : `Let ${esc(day.mine.desk)} go, and book nothing for ${esc(edenDate(day.date))}`}">${edenUi.busy === key ? 'Letting it go…' : sure ? `Let ${esc(day.mine.desk)} go?` : 'Not going'}</button>`;
}

/** Book for me and Keep trying on the day picked (2026-12-15): who booked it, what is watched, a watch to press; none
 *  when there is nothing to say. Your first desk is Book for me's first, else your most booked. */
function edenAutoHtml(day, said) {
  const auto = said.auto;

  if (!auto) return '';
  const busy = edenUi.busy ? ' disabled' : '';
  const watching = auto.watching?.[day.date];
  const first = auto.desks?.[0];
  const names = (auto.desks || []).slice(0, 3).map(desk => desk.desk);
  const button = (data, on, words) => `<button type="button" class="btn" ${data}="${on}"${busy}>${words}</button>`;
  const row = (words, act) => (words || act ? `<div class="edauto"><span>${words}</span>${act}</div>` : '');
  const why = edenWhyNot(said, day.date);
  const leave = bambooDay(day.date);

  // your days off (2026-12-15): whole, with a desk still or none; half, or only asked for — those keep the desk
  if (why === 'leave' && day.mine) {
    if (auto.kept?.includes(day.date)) {
      return row(
        `<b>You’re off</b> — ${esc(day.mine.desk)} is kept`,
        `${day.mine.canCancel ? edenFreeHtml([{ date: day.date, ...day.mine }]) : ''}${button('data-off', 'off', 'I’m coming in')}`,
      );
    }

    return row(
      `<b>You’re off</b>, and ${esc(day.mine.desk)} is still yours`,
      `<button type="button" class="btn" data-away="keep" data-days="${day.date}" data-ids="${esc(day.mine.id)}"${busy}>Keep it</button>${day.mine.canCancel ? edenFreeHtml([{ date: day.date, ...day.mine }]) : ''}`,
    );
  }

  if (why === 'leave') {
    return row('<b>You’re off</b> — no desk is booked or watched', button('data-off', 'off', 'I’m coming in'));
  }

  if (why === 'holiday' && !day.mine) {
    return row(
      `<b>${esc(bambooHoliday(bambooSaid(), day.date) || 'A holiday')}</b> — no desk is booked or watched`,
      button('data-off', 'off', 'I’m coming in'),
    );
  }

  if (auto.going?.includes(day.date)) {
    return row('<b>Coming in</b>, though it’s a day off', button('data-off', 'back', 'Undo'));
  }

  if (leave === 'asked' && day.mine) return row('<b>Waiting for approval</b> — your desk is still yours', '');

  if (leave === 'half' && day.mine) {
    return row(
      `<b>${bambooPart(day.date) === 'half' ? 'Half a day' : 'Part of the day'} off</b> — your desk stays booked`,
      '',
    );
  }

  if (day.mine) {
    const who = auto.booked?.[day.date] === day.mine.id ? 'Booked by the board' : '';

    if (watching) {
      return row(`${who ? `${who} · ` : ''}<b>Watching for a better desk</b>`, button('data-watch', 'off', 'Stop'));
    }

    if (!first || first.id === day.mine.seat) return row(who, '');
    return row(
      who || `Not your first desk (${esc(first.desk)})`,
      button('data-watch', 'on', 'Switch me when a better one frees'),
    );
  }

  if (edenNotGoing(said, day.date)) {
    return row('<b>Not going</b> — nothing is booked for it, watched or asked', button('data-off', 'off', 'I’m going'));
  }

  if (watching) {
    return row(
      `<b>Watching for a desk</b>${names.length ? ` — the first of ${esc(names.join(', '))} to free up` : ''}`,
      button('data-watch', 'off', 'Stop'),
    );
  }

  return row('None of yours free? The board can wait for one', button('data-watch', 'on', 'Watch for a desk'));
}

// ---- what the board did (2026-12-15): a panel of its own, as the car's history, off the card's foot ----------------------

const EDEN_LOG_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8a5.5 5.5 0 1 0 1.7-4M2.5 2.5V5H5M8 5v3l2 1.5"/></svg>';

/** An entry of the board's log, in words. */
function edenLogWords(entry) {
  const day = esc(edenDate(entry.date));

  if (entry.what === 'book') {
    return `Booked <b>${esc(entry.desk)}</b> for ${day}${entry.by === 'watch' ? ' — it freed up' : entry.by === 'back' ? ' — no longer a day off' : ''}`;
  }

  if (entry.what === 'switch') return `Switched ${esc(entry.from)} for <b>${esc(entry.desk)}</b> on ${day}`;
  if (entry.what === 'none') return `None of yours free for ${day}`;
  if (entry.what === 'undone') return `Undone: ${day}`;
  if (entry.what === 'freed') return `Let <b>${esc(entry.desk)}</b> go on ${day}: a day off`;
  if (entry.what === 'kept') return `${esc(entry.desk)} on ${day}, a day off, was not let go: ${esc(entry.why)}`;
  return `${day}: ${esc(entry.why || 'Eden said no')}`;
}

/** The panel: what it is doing now — the next day Eden opens, the days watched — then everything it did, by day, the
 *  newest first, a booking with Undo while it is still the board's. */
function edenLogHtml() {
  const said = edenSaid();
  const auto = said.auto || {};
  const today = edenToday();
  const busy = edenUi.busy ? ' disabled' : '';
  const head = `<div class="uhd"><span id="edenLogTitle">What the board did</span><span><button type="button" class="cib" data-edlog="close" title="Close · esc" aria-label="Close">×</button></span></div>`;

  const now = [
    auto.on && auto.next
      ? `<li><time>next</time><span>Book for me books ${esc(edenDate(auto.next.date))} as Eden opens it, ${esc(edenDate(dayKeyOf(auto.next.at)))} at ${esc(hhmm(auto.next.at))}</span><span></span></li>`
      : '',
    ...(auto.watches || []).map(
      ({ date, kind, rests, office }) =>
        `<li><time>${rests ? 'paused' : 'watching'}</time><span>${kind === 'better' ? 'A better desk' : 'A desk'} for <b>${esc(edenDate(date))}</b>${rests === 'office' ? ` at ${esc(office || 'another office')}` : rests === 'day' ? ', not an office day now' : rests ? ', a day off' : ''}</span><button type="button" class="btn" data-watchoff="${date}"${busy}>Stop</button></li>`,
    ),
  ].join('');

  const undo = entry =>
    entry.what === 'book' && entry.id && entry.date >= today && auto.booked?.[entry.date] === entry.id
      ? `<button type="button" class="btn" data-undo="${esc(entry.id)}"${busy}>${edenUi.busy === entry.id ? 'Undoing…' : 'Undo'}</button>`
      : '<span></span>';

  const log = [...(auto.log || [])].reverse();

  const list = log.length
    ? carByDay(
        'edacts',
        'What the board did',
        log,
        entry => entry.at,
        entry => `<li><time>${esc(hhmm(entry.at))}</time><span>${edenLogWords(entry)}</span>${undo(entry)}</li>`,
      )
    : `<p class="krnone">Nothing yet. ${auto.on ? 'What Book for me books' : 'Turn on Book for me in Settings › Eden: what it books'}, and what Keep trying finds, is listed here.</p>`;

  const err = edenUi.err ? `<div class="ederr" role="alert">${esc(edenUi.err)}</div>` : '';

  return `${head}${err}${now ? `<ol class="ednow">${now}</ol>` : ''}${list}`;
}

function edenLogDraw() {
  if ($('#edenDlg').open) setHtml($('#edenLog'), edenLogHtml());
}

/** The panel, from the card's foot: the card put away under it, as the car's. */
function edenLogOpen() {
  const dlg = $('#edenDlg');

  if (dlg.open) return;
  edenClose();
  edenUi.err = null;
  if (inApp) post({ type: 'focus' });
  setHtml($('#edenLog'), edenLogHtml());
  dlg.showModal();
  repostPane();
  dlg.focus();
}

$('#edenDlg').addEventListener('click', event => {
  if (event.target === event.currentTarget) return event.currentTarget.close(); // the backdrop
  const button = event.target.closest('button');

  if (!button || button.disabled) return;
  const { edlog, undo, watchoff } = button.dataset;

  if (edlog === 'close') return $('#edenDlg').close();
  if (undo) return edenAct({ act: 'undo', id: undo }, undo);
  if (watchoff) return edenAct({ act: 'watch', date: watchoff, on: false }, `watch:${watchoff}`);
});

$('#edenDlg').addEventListener('close', () => repostPane());

/** A press to let desks go, by the bookings it is about: another booking on the same day is another question. */
const edenFreeKey = days => `free:${days.map(day => `${day.id}@${day.seat}`).join()}`;

/** Your desk on a day off, or several, let go: asked once more, since it may not come back. */
function edenFreeHtml(days) {
  const key = edenFreeKey(days);
  const which = JSON.stringify(days.map(({ date, id, seat }) => ({ date, id, seat })));
  const sure = edenUi.sure === key;
  const what = days.length === 1 ? days[0].desk : `${days.length} desks`;

  return `<button type="button" class="btn${sure ? ' danger sure' : ''}" data-free="${esc(which)}"${edenUi.busy ? ' disabled' : ''} title="${sure ? 'You may not get it back' : esc(`Let ${what} go in Eden`)}">${edenUi.busy === key ? 'Letting go…' : sure ? `Let ${esc(what)} go?` : days.length === 1 ? `Let ${esc(what)} go` : `Let all ${days.length} go`}</button>`;
}

/** Days with their desks, in words: Spot 3 on 21, 22 and 23 Dec; the desks told apart when they are not the same. */
function edenDesksWords(days) {
  const by = new Map();

  for (const day of days) by.set(day.desk, [...(by.get(day.desk) || []), day.date]);
  return [...by].map(([desk, dates]) => `${desk} on ${bambooList(dates)}`).join(' · ');
}

/** Your desks and your days off (2026-12-15), over the days: the desks still booked on days you are off, to keep or let
 *  go; then the days whose desk was let go for a day off that is no more, to find one again. Both wait for a press. */
function edenAwayHtml(said) {
  const { clash = [], back = [] } = said.auto || {};
  const busy = edenUi.busy ? ' disabled' : '';
  const dates = days => days.map(day => day.date).join();

  const off = clash.length
    ? `<div class="edaway"><p><b>${clash.length === 1 ? 'A desk' : `${clash.length} desks`} booked while you’re off</b><br>${esc(edenDesksWords(clash))}</p><div>${edenUi.sure === edenFreeKey(clash) ? '<span>You may not get them back.</span>' : ''}<button type="button" class="btn" data-away="keep" data-days="${dates(clash)}" data-ids="${esc(clash.map(day => day.id).join())}"${busy}>${clash.length === 1 ? 'Keep it' : 'Keep all'}</button>${edenFreeHtml(clash)}</div></div>`
    : '';

  const found = back.filter(day => day.again);

  const now = !found.length
    ? 'None of yours is free now.'
    : `Free now: ${edenDesksWords(found.map(day => ({ date: day.date, desk: day.again.desk })))}.`;

  const again = back.length
    ? `<div class="edaway"><p><b>You’re no longer off on ${esc(bambooList(back.map(day => day.date)))}</b><br>${back.length === 1 ? `${esc(back[0].desk)} was let go` : 'Your desks were let go'}. ${esc(now)}</p><div><button type="button" class="btn" data-away="leave" data-days="${dates(back)}"${busy}>Leave unbooked</button>${
        found.length
          ? `<button type="button" class="btn go" data-away="again" data-days="${dates(found)}" data-desks="${esc(found.map(day => day.again.id).join())}"${busy}>${edenUi.busy === 'again' ? 'Booking…' : found.length === 1 ? `Book ${esc(found[0].again.desk)}` : `Book ${found.length} desks`}</button>`
          : ''
      }</div></div>`
    : '';

  return off + again;
}

/** The day picked: your desk on it and how to let it go, or the desks free and how to take one. */
function edenSelHtml(day, said) {
  const name = edenDayName(day.date, true);
  const busy = !!edenUi.busy;

  if (said.floors?.length) return `<div class="edsel">${edenMapHtml(day, said)}${edenAutoHtml(day, said)}</div>`;
  const floors = new Map();

  for (const desk of day.free || []) {
    if (!floors.has(desk.floor || '')) floors.set(desk.floor || '', []);
    floors.get(desk.floor || '').push(desk);
  }

  const chips = [...floors.entries()]
    .sort(([left], [right]) => Number(right === said.office?.floor) - Number(left === said.office?.floor))
    .map(
      ([floor, desks]) =>
        `<div class="edfloor">${floor ? `<span>${esc(floor)}</span>` : ''}${desks
          .map(
            desk =>
              `<button type="button" class="edchip${said.usual?.some(entry => entry.id === desk.id) ? ' usual' : ''}" ${day.mine ? 'data-move' : 'data-book'}="${esc(desk.id)}"${busy ? ' disabled' : ''} title="${day.mine ? `Switch to ${esc(desk.desk)} for ${esc(name)}` : `Book ${esc(desk.desk)} for ${esc(name)}`}">${esc(edenUi.busy === desk.id ? (day.mine ? 'Switching…' : 'Booking…') : desk.desk)}</button>`,
          )
          .join('')}</div>`,
    )
    .join('');

  // yours that day: it, Cancel, and the desks free to switch to
  if (day.mine) {
    return `<div class="edsel"><div class="edmine"><b>${esc(day.mine.desk)}</b><span>${esc(day.mine.floor || '')}</span>${edenGoingHtml(day, said)}${edenCancelHtml(day)}</div>${chips ? `<p class="edfull">Or switch to one free:</p><div class="edfree">${chips}</div>` : ''}${edenAutoHtml(day, said)}</div>`;
  }

  const going = edenGoingHtml(day, said); // a desk to offer or not

  const pick =
    day.pick && !edenAwayDay(day)
      ? `<div class="edpick">${going}<button type="button" class="btn go" data-book="${esc(day.pick.id)}"${busy ? ' disabled' : ''}>${edenUi.busy === day.pick.id ? 'Booking…' : `Book ${esc(day.pick.desk)} · ${esc(edenDate(day.date))}`}</button><span>${said.usual?.[0]?.id === day.pick.id ? 'your most booked' : 'one of yours'}, free${day.pick.floor ? ` · ${esc(day.pick.floor)}` : ''}</span></div>`
      : going && `<div class="edpick">${going}</div>`;

  return `<div class="edsel">${pick}${chips ? `<div class="edfree">${chips}</div>` : '<p class="ednone">Nothing free that day.</p>'}${edenAutoHtml(day, said)}</div>`;
}

/** The card's first line: what the days add up to. */
function edenLine(said) {
  const want = edenWanting(said);

  if (!want) return 'A desk on every office day ahead.';
  const usual = said.usual?.[0];
  const free = edenFree(want);
  const pick = want.pick && want.pick.id === usual?.id ? `, and ${usual.desk}, your most booked, is one` : '';

  return `No desk for ${edenDayName(want.date, true).replace(/^T/, 't')} — ${free} left${pick}.`;
}

function edenCard() {
  const said = edenSaid();
  const days = said.days || [];

  // today, else the first office day ahead (2026-12-10: it opened on the first day wanting a desk before); no days yet
  // keeps the one picked, for when they are back
  if (days.length && !days.some(day => day.date === edenUi.sel)) edenUi.sel = (edenFocus(said) || days[0]).date;
  const day = days.find(entry => entry.date === edenUi.sel);
  const office = said.office;

  const offices =
    said.offices?.length > 1
      ? `<span class="ssel edoffice"><select data-office aria-label="The office">${said.offices
          .map(
            entry =>
              `<option value="${esc(entry.name)}"${entry.id === office?.id ? ' selected' : ''}>${esc(entry.name)}</option>`,
          )
          .join('')}</select></span>`
      : `<span>${esc(office?.name || '')}</span>`;

  const head = `<div class="edhd"><b>Desk</b>${offices}<span class="edat">${said.busy ? 'asking…' : said.at ? `as of ${esc(whenPast(said.at))}` : ''}<button type="button" class="cib" data-eden="look" title="Ask Eden again" aria-label="Ask Eden again"${said.busy ? ' disabled' : ''}>${ICON.reload}</button></span></div>`;

  const err = edenUi.err || said.error;

  return `${head}${err ? `<div class="ederr" role="alert">${esc(err)}</div>` : ''}${
    days.length
      ? `${edenAwayHtml(said)}<p class="edline">${esc(edenLine(said))}</p><div class="eddays">${days.map(edenDayHtml).join('')}</div>${day ? edenSelHtml(day, said) : ''}`
      : `<p class="ednone">${said.busy ? 'Asking Eden…' : 'Eden has said nothing yet.'}</p>`
  }<div class="edfoot">${
    day?.total != null ? `<span class="edfull">${day.booked} of ${day.total} booked</span>` : '' // the foot, a row saved
  }${
    said.auto
      ? `<button type="button" class="cib" data-edlog="open" title="What the board did" aria-label="What the board did">${EDEN_LOG_SVG}</button>`
      : ''
  }<button type="button" class="cib" data-set title="Settings › Eden" aria-label="Settings">${ICON.tune}</button></div>`;
}

function edenDraw() {
  if (!edenUi.open) return;
  const box = $('#edenp');
  const had = box.contains(document.activeElement) ? document.activeElement : null;

  const same =
    had &&
    [
      'date',
      'book',
      'move',
      'cancel',
      'eden',
      'seat',
      'floor',
      'big',
      'watch',
      'off',
      'notgoing',
      'away',
      'free',
      'edlog',
    ]
      .map(name => had.dataset[name] && `[data-${name}="${CSS.escape(had.dataset[name])}"]`)
      .find(Boolean);

  const wide = !!edenSaid().floors?.length && !!edenSaid().days?.length;

  box.classList.toggle('wide', wide);
  box.classList.toggle('big', wide && !!prefs.edenBig);
  const scrolled = $('#edenp .eddays')?.scrollLeft ?? null;

  if (!setHtml(box, edenCard())) return;
  edenPlace();
  edenDaysAt(scrolled);
  if (had) ((same && box.querySelector(`${same}:not(:disabled)`)) || box).focus({ preventScroll: true });
}

/** The days' strip (2026-12-15): where it was scrolled to, else the day picked in view; its faded edges say there is
 *  more. */
function edenDaysAt(scrolled) {
  const strip = $('#edenp .eddays');

  if (!strip) return;

  const sel = /** @type {HTMLElement | null} */ (strip.querySelector('[aria-pressed="true"]'));
  const moved = sel && sel.dataset.date !== edenUi.stripDay; // another day picked than at the last draw

  if (scrolled != null) strip.scrollLeft = scrolled;
  edenUi.stripDay = sel?.dataset.date;

  if (sel && (scrolled == null || moved)) {
    const left = sel.getBoundingClientRect().left - strip.getBoundingClientRect().left;

    if (left < 0 || left + sel.offsetWidth > strip.clientWidth) strip.scrollLeft += left - 24;
  }

  edenDaysEdges(strip);
}

function edenDaysEdges(strip) {
  strip.classList.toggle('less', strip.scrollLeft > 1);
  strip.classList.toggle('more', strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
}

// a wheel turned over the days scrolls them sideways; the strip's edges follow its scroll
$('#edenp').addEventListener(
  'wheel',
  event => {
    const strip = event.target.closest?.('.eddays');

    if (!strip || Math.abs(event.deltaX) >= Math.abs(event.deltaY) || strip.scrollWidth <= strip.clientWidth) return;
    event.preventDefault();
    strip.scrollBy({ left: event.deltaY, behavior: 'instant' });
  },
  { passive: false },
);

$('#edenp').addEventListener(
  'scroll',
  event => {
    if (event.target.classList?.contains('eddays')) edenDaysEdges(event.target);
  },
  true,
);

/** Over the bar, beside its segment: read, then written. */
function edenPlace() {
  const panel = $('#edenp');
  const rect = $('#sbDesk')?.getBoundingClientRect();
  const barTop = $('#sbar').getBoundingClientRect().top;
  const width = panel.offsetWidth || 320;
  const left = rect?.width ? Math.max(8, Math.min(rect.left, innerWidth - width - 8)) : innerWidth - width - 8;

  panel.style.left = `${Math.round(left)}px`;
  panel.style.bottom = `${Math.round(innerHeight - barTop + 6)}px`;
  panel.style.maxHeight = `${Math.round(barTop - 14)}px`;
}

/** `date`: the day picked as it opens (the reminder's) — else today. */
function edenOpen(date = null) {
  const said = edenSaid();

  if (!said.set || said.signedOut) return settingsAt('eden', '#edenSessionRow');

  if (edenUi.open) {
    // the reminder's day, over the one it is on
    if (!date || date === edenUi.sel || !said.days?.some(day => day.date === date)) return;
    Object.assign(edenUi, { sel: date, floor: null, seat: null, sure: null, err: null });
    return edenDraw();
  }

  barCardsClose('eden'); // one card over the bar at a time (2026-12-08)
  edenUi.open = true;
  edenUi.err = null;
  edenUi.sel = date;
  edenUi.floor = edenUi.seat = edenUi.sure = null; // it opens on your floor, as every time (2026-12-10)
  edenUi.opener = document.activeElement !== document.body ? document.activeElement : null;
  $('#edenp').hidden = false;
  renderBar();
  edenDraw();
  repostPane(); // the app's pages go down under it, as under a dialog
  if (inApp) post({ type: 'focus' });
  $('#edenp').focus({ preventScroll: true });
}

function edenClose(back = false) {
  if (!edenUi.open) return;
  const had = $('#edenp').contains(document.activeElement);

  edenUi.open = false;
  $('#edenp').hidden = true;
  setHtml($('#edenp'), '');
  renderBar();
  repostPane();
  if (back && had) ($('#sbDesk') || edenUi.opener)?.focus({ preventScroll: true });
  edenUi.opener = null;
}

/** The server's word: the bar, the card, the settings. */
function edenTake(said) {
  if (said?.n < state.eden?.n) return; // asked before what the stream has since said

  // another's desks, or another's days off: what was half pressed, picked or refused was not about these
  const other = said?.who !== state.eden?.who;
  const moved = other || said?.auto?.who !== state.eden?.auto?.who;
  const frees = said?.auto?.frees !== state.eden?.auto?.frees;

  if (moved) {
    Object.assign(edenUi, { floor: null, seat: null, sure: null, err: null });
  }

  if (state.eden?.who && other) edenPicsDrop();
  state.eden = said;
  if (edenUi.open && (!said?.set || said.signedOut)) edenClose();
  renderBar();
  edenDraw();
  edenLogDraw();
  bambooDraw(); // the calendar shows your desks
  renderEdenSet(other); // another account's, the keys in it or not

  // nor is a question BambooHR's settings have up about desks let go
  if (moved) bambooUi.sureGo = null;
  if (moved || frees) renderBambooSet(true);
}

/** Your desk on the day picked, as the card shows it. */
const edenMine = () => edenSaid().days?.find(day => day.date === edenUi.sel)?.mine;

/** Booked, cancelled or asked again — a real booking in Eden, so the card says what it does while it does it. */
async function edenAct(body, busy) {
  const { who, auto } = state.eden;

  edenUi.busy = busy;
  edenUi.err = null;
  edenDraw();
  edenLogDraw();

  try {
    // whose desks and days off the press was on: the server does nothing on another's
    edenTake(await api('POST', '/api/eden', { who, away: auto?.who ?? null, ...body }));
  } catch (error) {
    if (error.body?.eden) edenTake(error.body.eden);
    edenUi.err = state.eden?.who === who ? error.message : 'Eden is another account now. Check your desks again';
  }

  edenUi.busy = null;
  renderBar();
  edenDraw();
  edenLogDraw();
}

$('#edenp').addEventListener('click', event => {
  const day = event.target.closest('[data-date]');

  if (day) {
    if (edenUi.sel !== day.dataset.date) Object.assign(edenUi, { floor: null, seat: null, sure: null });
    edenUi.sel = day.dataset.date;
    edenUi.err = null;
    return edenDraw();
  }

  if (event.target.closest('[data-big]')) {
    prefs.edenBig = !prefs.edenBig;
    savePrefs();
    return edenDraw();
  }

  const floor = event.target.closest('[data-floor]');

  if (floor) {
    edenUi.floor = floor.dataset.floor;
    return edenDraw();
  }

  const seat = event.target.closest('.seat.free, .edchip[data-seat]');

  if (seat && !seat.disabled) {
    edenUi.seat = seat.dataset.seat;
    edenUi.err = null;
    edenUi.sure = null;
    return edenDraw();
  }

  // your own seat, or Keep: the one picked to switch to put back
  if (event.target.closest('.seat.me, [data-keep]')) {
    edenUi.seat = null;
    edenUi.err = null;
    return edenDraw();
  }

  const book = event.target.closest('[data-book]');

  if (book && !book.disabled) {
    return edenAct({ act: 'book', date: edenUi.sel, desk: book.dataset.book }, book.dataset.book);
  }

  const move = event.target.closest('[data-move]');

  if (move && !move.disabled) {
    const mine = edenMine(); // the booking the press is on: switched on another page since, it is not done

    return edenAct(
      { act: 'move', date: edenUi.sel, desk: move.dataset.move, id: mine?.id, seat: mine?.seat },
      move.dataset.move,
    );
  }

  // Not going on a day with your desk: asked once more, as Cancel — then let go, and the day off (2026-12-15)
  const notGoing = event.target.closest('[data-notgoing]');

  if (notGoing && !notGoing.disabled) {
    const id = notGoing.dataset.notgoing;

    if (edenUi.sure !== `off:${id}`) {
      edenUi.sure = `off:${id}`;
      clearTimeout(edenUi.sureTimer);

      edenUi.sureTimer = setTimeout(() => {
        edenUi.sure = null;
        edenDraw();
      }, 4000);

      return edenDraw();
    }

    edenUi.sure = null;
    return edenAct({ act: 'off', date: edenUi.sel, on: true, cancel: id, seat: edenMine()?.seat }, `off:${id}`);
  }

  // your desks and your days off (2026-12-15)
  const free = event.target.closest('[data-free]');

  if (free && !free.disabled) {
    const days = JSON.parse(free.dataset.free); // the bookings on the button pressed, whatever came since
    const key = edenFreeKey(days);

    if (edenUi.sure !== key) {
      edenUi.sure = key;
      clearTimeout(edenUi.sureTimer);

      edenUi.sureTimer = setTimeout(() => {
        edenUi.sure = null;
        edenDraw();
      }, 6000);

      return edenDraw();
    }

    edenUi.sure = null;
    return edenAct({ act: 'free', days }, key);
  }

  const away = event.target.closest('[data-away]');

  if (away && !away.disabled) {
    return edenAct(
      {
        act: away.dataset.away,
        days: away.dataset.days.split(',').map((date, at) => ({
          date,
          id: away.dataset.ids?.split(',')[at],
          desk: away.dataset.desks?.split(',')[at],
        })),
      },
      away.dataset.away,
    );
  }

  // Keep trying and Not going on the day picked (2026-12-15)
  const press = event.target.closest('[data-watch], [data-off]');

  if (press && !press.disabled) {
    const { watch, off } = press.dataset;

    const mine = edenMine();

    // a watch says what it is for: a better desk than this one, or any, in this office
    const on = { office: edenSaid().office?.id, kind: mine ? 'better' : 'desk', id: mine?.id, seat: mine?.seat };

    const said = watch
      ? { act: 'watch', ...on, on: watch === 'on' }
      : { act: 'off', on: off !== 'off', ...(off === 'back' && { back: true }) }; // only "I'm coming in" taken back

    return edenAct({ ...said, date: edenUi.sel }, watch ? 'watch' : 'off');
  }

  const cancel = event.target.closest('[data-cancel]');

  if (cancel && !cancel.disabled) {
    if (edenUi.sure !== cancel.dataset.cancel) {
      edenUi.sure = cancel.dataset.cancel;
      clearTimeout(edenUi.sureTimer);

      // asked, not answered: back to Cancel
      edenUi.sureTimer = setTimeout(() => {
        edenUi.sure = null;
        edenDraw();
      }, 4000);

      return edenDraw();
    }

    edenUi.sure = null;
    return edenAct({ act: 'cancel', id: cancel.dataset.cancel, seat: edenMine()?.seat }, cancel.dataset.cancel);
  }

  if (event.target.closest('[data-eden="look"]')) return edenAct({ act: 'look' }, 'look');

  if (event.target.closest('[data-edlog="open"]')) return edenLogOpen();

  if (event.target.closest('[data-set]')) {
    edenClose();
    settingsAt('eden');
  }
});

// the line under the map: the seat the pointer or the keys are on, else the one picked — written in place, so the card's
// markup (and its next draw) stays the picked one's
const edenSayAt = target => {
  const line = $('#edenp .edsay');
  const seat = target?.closest?.('#edenp .seat');

  if (line) line.textContent = (seat && edenUi.says.get(seat.dataset.seat)) || line.dataset.rest;
};

$('#edenp').addEventListener('mouseover', event => edenSayAt(event.target));
$('#edenp').addEventListener('mouseleave', () => edenSayAt(null));
$('#edenp').addEventListener('focusin', event => edenSayAt(event.target));

$('#edenp').addEventListener('change', event => {
  // a floor is an office's: another office, none of yours (2026-12-10)
  if (event.target.matches('[data-office]')) edenPut({ office: event.target.value, floor: undefined }, event.target);
});

// the card put away by a click anywhere else, or esc — before the board's own esc (window's capture runs first). By id:
// the segment clicked is drawn anew under the click, and the path holds the node that was
barCard('eden', edenClose, ['edenp', 'sbDesk']); // the other cards close it, and it them (2026-12-11)

document.addEventListener('click', event => {
  const path = event.composedPath();

  if (path.some(el => el instanceof Element && el.id === 'sbDesk')) {
    if (edenUi.open) edenClose(true);
    else edenOpen();
    return;
  }

  if (edenUi.open && !path.some(el => el instanceof Element && ['edenp', 'ctxm'].includes(el.id))) edenClose();
});

addEventListener(
  'keydown',
  event => {
    if (event.key !== 'Escape' || !edenUi.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    edenClose(true);
  },
  true,
);

addEventListener('resize', () => edenUi.open && edenPlace());

// ← → walk the days in the card (2026-12-10), the keys on the day come to — not in its office's picker
$('#edenp').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.target.closest('select, input')) return;
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  const days = edenSaid().days || [];
  const at = days.findIndex(day => day.date === edenUi.sel) + (event.key === 'ArrowLeft' ? -1 : 1);

  if (!days[at]) return;
  event.preventDefault();
  Object.assign(edenUi, { sel: days[at].date, floor: null, seat: null, sure: null, err: null });
  edenDraw();
  $(`#edenp .edday[data-date="${days[at].date}"]`)?.focus();
});

/** The reminder: a notification of the page's own where the server sends none (lunch's way), a click opening the card. */
function edenAlert(alert) {
  if (document.visibilityState === 'visible' && document.hasFocus()) chime('reply');

  if (inApp) {
    post({
      type: 'alert',
      kind: 'desk',
      heading: alert.heading || 'Desk',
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

  const notification = new Notification(alert.heading || 'Desk', {
    body: `${alert.title}\n${alert.snippet || ''}`,
    tag: 'desk',
  });

  notification.onclick = () => {
    window.focus();
    edenOpen(alert.date || null);
    notification.close();
  };
}

// ---- Settings › Eden ------------------------------------------------------------------------------------------------

const EDEN_DAYS = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [0, 'Sun'],
];

function edenSetHtml() {
  const said = edenSaid();
  const config = state.config.eden || {};

  const group = (title, kw, rows, foot) =>
    `<section class="sgrp" data-kw="${kw}">${title ? `<h6 class="sgh">${title}</h6>` : ''}<div class="slist">${rows}</div>${foot ? `<p class="sgf">${foot}</p>` : ''}</section>`;

  const off = config.on === false;

  // on or off first (2026-12-10), then the session: logged in, a mark and who as, else the box to paste one into
  const onRow = `<div class="srow set" id="edenOnRow" data-kw="eden desk bar show"><label class="sl" for="edenOn"><b>On the bar</b><small>Your desk today, or the next office day without one</small></label><input type="checkbox" class="sw" role="switch" id="edenOn"${off ? '' : ' checked'}></div>`;
  const outBtn = '<button type="button" class="btn danger" data-eden="out">Sign out</button>';

  const session =
    onRow +
    (said.set && !said.signedOut
      ? `<div class="srow set edin" id="edenSessionRow" data-kw="eden session cookie sign in login logged out token"><i class="edmark" role="img" aria-label="done">✓</i><span class="sl"><b>Logged in</b><small>${said.name ? `as ${esc(said.name)}` : 'asking Eden who you are…'}</small></span>${outBtn}</div>`
      : `<div class="srow set" id="edenSessionRow" data-kw="eden session cookie sign in login token"><label class="sl" for="edenCookie"><b>Session</b><small>${said.signedOut ? '<span class="serr">Eden signed the board out: paste a new session</span>' : 'Not signed in'}</small></label><span class="edsess"><input type="password" id="edenCookie" autocomplete="off" spellcheck="false" placeholder="_eden_session_production" aria-label="Your Eden session"><button type="button" class="btn" data-eden="save">Save</button>${said.set ? outBtn : ''}</span></div>`);

  const how =
    "Signed in at customers.eden.io, the browser's developer tools › Application › Cookies › <code>_eden_session_production</code>: its value. It is kept in the board's state folder, readable by you alone, and goes to Eden only; Eden renews it as the board asks, for 62 days at a time.";

  if (!said.set || said.signedOut) return group('', 'eden desk office', session, how);

  // one office, yours to pick (2026-12-10): no "the one you book most" — till you pick, the one shown is selected
  const offices = (said.offices || [])
    .map(
      office =>
        `<option value="${esc(office.name)}"${office.id === said.office?.id ? ' selected' : ''}>${esc(office.name)}</option>`,
    )
    .join('');

  const days = said.office?.days || [1, 2, 3, 4, 5];

  const dayButtons = EDEN_DAYS.map(
    ([day, label]) => `<button type="button" data-day="${day}" aria-pressed="${days.includes(day)}">${label}</button>`,
  ).join('');

  // your floor (2026-12-10): the map opens on it, unless your desk that day is on another
  const floors = said.office?.floors || [];
  const floorOff = floors.length < 2;

  const floorRow = `<div class="srow set${floorOff ? ' off' : ''}" id="edenFloorRow" data-kw="floor level storey map plan"><label class="sl" for="edenFloor"><b>Floor</b><small>${floorOff ? 'The office has one floor' : 'The map opens on it — on another only for your desk there that day'}</small></label><span class="ssel"><select id="edenFloor"${floorOff ? ' disabled' : ''}><option value=""${said.office?.floor ? '' : ' selected'}>Your usual desk’s</option>${floors
    .map(name => `<option value="${esc(name)}"${name === said.office?.floor ? ' selected' : ''}>${esc(name)}</option>`)
    .join('')}</select></span></div>`;

  // what the bar shows (2026-12-10): each part by its kind (how it reads, shown here, gone 2026-12-11)
  const desk = edenHas('desk');
  const why = off ? 'The desk is off the bar' : '';
  const dim = reason => (reason ? ' off' : '');

  const pair = (id, label, small, part, yes, no, reason) =>
    `<div class="srow set${dim(reason)}"${id === 'edenShowsWhat' ? ' id="edenBarRow"' : ''} data-kw="eden bar ${label.toLowerCase()} ${yes.toLowerCase()} ${no.toLowerCase()}"><span class="sl" id="sl-${id}"><b>${label}</b><small>${reason || small}</small></span><span class="sseg" role="radiogroup" aria-labelledby="sl-${id}">${[
      [yes, true],
      [no, false],
    ]
      .map(
        ([words, on]) =>
          `<button type="button" role="radio" data-part="${part}" data-on="${on}" aria-checked="${edenHas(part) === on}"${reason ? ' disabled' : ''}>${words}</button>`,
      )
      .join('')}</span></div>`;

  const flip = (id, label, small, part, reason, sub = false) =>
    `<div class="srow set${sub ? ' sub' : ''}${dim(reason)}" data-kw="eden bar ${label.toLowerCase()}"><label class="sl" for="eb-${id}"><b>${label}</b><small>${reason || small}</small></label><input type="checkbox" class="sw" role="switch" id="eb-${id}" data-part="${part}"${edenHas(part) ? ' checked' : ''}${reason ? ' disabled' : ''}></div>`;

  const bar = group(
    'On the bar',
    'eden bar status words text show desk day floor left amber icon',
    `${pair(
      'edenShowsWhat',
      'It shows',
      why || 'Or only the icon — amber while a day has no desk · a right-click on the bar sets the same',
      'desk',
      'Your desk',
      'The icon alone',
      why,
    )}<div class="srow set${dim(why)}" id="edenUntilRow" data-kw="eden bar which day today next until hour evening time"><label class="sl" for="edenUntil"><b>Today’s till</b><small>${why || 'The bar and the card are on today, a desk or not, till then — then on the next office day'}</small></label><input type="time" id="edenUntil" value="${esc(prefs.edenUntil || '18:00')}"${why ? ' disabled' : ''}></div><div class="srow set${dim(why || !desk)}" data-kw="eden bar day name floor with"><span class="sl"><b>With it</b><small>${why || (desk ? 'Tomorrow: 23 · 2F' : 'With your desk shown')}</small></span><span class="schecks">${[
      ['day', 'Its day'],
      ['floor', 'Its floor'],
    ]
      .map(
        ([part, words]) =>
          `<label><input type="checkbox" data-part="${part}"${edenHas(part) ? ' checked' : ''}${why || !desk ? ' disabled' : ''}> ${words}</label>`,
      )
      .join('')}</span></div>${flip(
      'edenLack',
      'A day without a desk',
      'Amber, and which day it is',
      'lack',
      why,
    )}${flip(
      'edenLeft',
      'How many are left',
      'When five or fewer are free',
      'left',
      why || (edenHas('lack') ? '' : 'With a day without a desk shown'),
      true,
    )}`,
  );

  return (
    group('', 'eden desk office', session) + // logged in: how to is not needed
    group(
      'Office',
      'eden office days reminder',
      `<div class="srow set" id="edenOfficeRow" data-kw="office building location"><label class="sl" for="edenOffice"><b>Office</b><small>The one the bar and the card show</small></label><span class="ssel"><select id="edenOffice">${offices}</select></span></div>${floorRow}` + // your floor under the office (2026-12-11)
        `<div class="srow set" data-kw="days weekdays week office"><span class="sl" id="slEdenDays"><b>Office days</b><small>The days shown, and the ones the reminder looks at</small></span><span class="sseg ldays" role="group" aria-labelledby="slEdenDays">${dayButtons}</span></div>` +
        `<div class="srow set" data-kw="reminder notification remind evening"><label class="sl" for="edenRemind"><b>Remind me</b><small>The day before an office day you have no desk for — a notification, once</small></label><span class="edrem"><input type="checkbox" class="sw" role="switch" id="edenRemindOn"${config.remind ? ' checked' : ''} aria-label="Remind me"><input type="time" id="edenRemind" value="${esc(config.remind || '17:00')}"${config.remind ? '' : ' disabled'}></span></div>`,
      said.rules
        ? `Your office books whole days${said.rules.checkIn ? ' and asks for a check-in' : ', with no check-in'}${said.office?.ahead ? `, up to ${Math.round(said.office.ahead / 24)} days ahead` : ''}.`
        : '',
    ) + // the office first, then what the bar shows of it (2026-12-11)
    edenAutoSetHtml(said, group) + // then what the board books by itself (2026-12-15)
    bar
  );
}

/** Settings › Eden › Book for me (2026-12-15): on or off, your desks in order (your usual ones till you change it),
 *  your floor after them, Keep trying, and what it tells you. */
function edenAutoSetHtml(said, group) {
  const auto = said.auto;

  if (!auto) return '';
  const desks = auto.desks || [];
  const days = auto.ahead ? Math.round(auto.ahead / 24) : null;

  const sw = (id, label, small, on, kw) =>
    `<div class="srow set" data-kw="${kw}"><label class="sl" for="${id}"><b>${label}</b><small>${small}</small></label><input type="checkbox" class="sw" role="switch" id="${id}"${on ? ' checked' : ''}></div>`;

  const rows = desks
    .map(
      (desk, at) =>
        `<li class="edrank"><b>${at + 1}</b><span>${esc(desk.desk)}${desk.floor ? ` <small>· ${esc(desk.floor)}</small>` : ''}</span><button type="button" class="cib" data-desk-up="${esc(desk.id)}" aria-label="${esc(`${desk.desk} up`)}"${at ? '' : ' disabled'}>↑</button><button type="button" class="cib" data-desk-down="${esc(desk.id)}" aria-label="${esc(`${desk.desk} down`)}"${at < desks.length - 1 ? '' : ' disabled'}>↓</button><button type="button" class="cib" data-desk-del="${esc(desk.id)}" aria-label="${esc(`${desk.desk} off the list`)}">×</button></li>`,
    )
    .join('');

  // every desk the map knows, else every one seen free, by floor: those not on the list yet
  const listed = new Set(desks.map(desk => desk.id));
  const all = new Map();

  for (const floor of said.floors || []) {
    for (const seat of floor.seats) all.set(seat.id, { ...seat, floor: floor.name });
  }

  for (const day of said.days || []) for (const desk of day.free || []) if (!all.has(desk.id)) all.set(desk.id, desk);
  const byFloor = new Map();

  for (const desk of [...all.values()].filter(desk => !listed.has(desk.id))) {
    if (!byFloor.has(desk.floor || '')) byFloor.set(desk.floor || '', []);
    byFloor.get(desk.floor || '').push(desk);
  }

  const add = byFloor.size
    ? `<span class="ssel"><select id="edenAutoAdd" aria-label="Add a desk"><option value="">Add a desk…</option>${[
        ...byFloor.entries(),
      ]
        .map(
          ([floor, list]) =>
            `<optgroup label="${esc(floor || 'Desks')}">${list
              .sort((left, right) => left.desk.localeCompare(right.desk, 'en', { numeric: true }))
              .map(desk => `<option value="${esc(desk.id)}">${esc(desk.desk)}</option>`)
              .join('')}</optgroup>`,
        )
        .join('')}</select></span>`
    : '';

  const deskRow = `<div class="srow set eddesks" id="edenAutoDesks" data-kw="desks order rank first usual book"><span class="sl"><b>Your desks, in order</b><small>${auto.mine ? 'The first one free is booked' : 'Your usual ones, most booked first — change them to make the order yours'}</small></span>${add}</div>${rows ? `<ol class="edranks">${rows}</ol>` : ''}`;

  const tell = `<div class="srow set" data-kw="tell notify notification each"><span class="sl" id="slEdenTell"><b>Tell me</b><small>A notification, quiet when notifications are off</small></span><span class="sseg" role="radiogroup" aria-labelledby="slEdenTell">${[
    ['each', 'Each booking'],
    ['lack', 'Only if none free'],
  ]
    .map(
      ([value, words]) =>
        `<button type="button" role="radio" data-tell="${value}" aria-checked="${auto.tell === value}">${words}</button>`,
    )
    .join('')}</span></div>`;

  const next = auto.next
    ? `Next: ${esc(edenDate(auto.next.date))}, which Eden opens ${esc(edenDate(dayKeyOf(auto.next.at)))} at ${esc(hhmm(auto.next.at))}. `
    : '';

  return group(
    'Book for me',
    'eden auto book automatic watch keep trying better desk',
    sw(
      'edenAutoOn',
      'Book my office days',
      `Each one the minute Eden opens it${days ? ` — ${days} days ahead` : ''}: a real booking in Eden each time`,
      auto.on,
      'auto book automatic office days',
    ) +
      deskRow +
      sw(
        'edenAutoFloor',
        `Then any desk on ${esc(auto.floorName || 'your floor')}`,
        'When none of yours is free',
        auto.floor,
        'floor fallback any desk',
      ) +
      sw(
        'edenAutoWatch',
        'Keep trying',
        'Watch a day none was free, and switch you to a better desk as one frees — never a day without one',
        auto.watch,
        'watch keep trying better upgrade switch',
      ) +
      tell,
    `${next}A day that had a desk of yours — booked by the board or by you, here or in Eden — is never booked again by it.`,
  );
}

/** Book for me's setup changed, then its summary asked for: the stream's may come after the PUT's answer, and a row
 *  drawn again by force in between would show the old order, kept while the focus stays in the box. */
async function edenAutoPut(patch, anchor) {
  if (await edenPut({ auto: edenNulls(patch) }, anchor)) {
    await api('GET', '/api/eden').then(edenTake, () => {}); // the stream's copy comes all the same
  } else renderEdenSet(true); // the switch as it still is
}

function renderEdenSet(force = false) {
  drawSetup($('#edenSet'), edenSetHtml(), force);
}

function loadEdenSet() {
  api('GET', '/api/eden').then(edenTake, () => {});
}

const edenNulls = patch => Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? null]));

/** Settings of Eden's changed, `undefined` for the default: those alone, as the server has the rest — another page may
 *  have switched Book for me off since this one heard. */
const edenPut = (patch, anchor) => putConfig({ edenSet: edenNulls(patch), ...edenWhose() }, anchor);

/** Whose desks and days off the page shows: nothing is switched on to act unasked for anyone else. */
const edenWhose = () => ({ who: edenSaid().who ?? null, away: edenSaid().auto?.who ?? null });

$('#edenSet').addEventListener('focusout', event => {
  if ($('#edenSet')._stale && !$('#edenSet').contains(event.relatedTarget)) renderEdenSet();
});

$('#edenSet').addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'edenCookie') $('#edenSet [data-eden="save"]')?.click();
});

$('#edenSet').addEventListener('change', event => {
  const field = event.target;

  if (field.id === 'edenOn') return edenPut({ on: field.checked ? undefined : false }, field);
  if (field.id === 'edenOffice') return edenPut({ office: field.value, floor: undefined }, field);
  if (field.id === 'edenFloor') return edenPut({ floor: field.value || undefined }, field);

  if (field.id === 'edenUntil') {
    prefs.edenUntil = /^\d\d:\d\d$/.test(field.value) ? field.value : '18:00';
    savePrefs();
    renderBar();
    edenDraw();
    return;
  } // which day the bar and the card are on (2026-12-11)

  if (field.dataset.part) return setEdenPart(field.dataset.part, field.checked);
  if (field.id === 'edenAutoOn') return edenAutoPut({ on: field.checked || undefined }, field);
  if (field.id === 'edenAutoFloor') return edenAutoPut({ floor: field.checked || undefined }, field);
  if (field.id === 'edenAutoWatch') return edenAutoPut({ watch: field.checked || undefined }, field);

  if (field.id === 'edenAutoAdd' && field.value) {
    const desks = (edenSaid().auto?.desks || []).map(desk => desk.id);

    return edenAutoPut({ desks: [...desks, field.value] }, field).then(() => renderEdenSet(true));
  }

  if (field.id === 'edenRemindOn') {
    return edenPut({ remind: field.checked ? $('#edenRemind').value || '17:00' : undefined }, field);
  }

  if (field.id === 'edenRemind' && field.value) return edenPut({ remind: field.value }, field);
});

$('#edenSet').addEventListener('click', async event => {
  const choice = event.target.closest('.sseg [data-part]'); // a choice of two of what the bar shows

  if (choice && !choice.disabled) {
    setEdenPart(choice.dataset.part, choice.dataset.on === 'true');
    return $(`#edenSet .sseg [data-part="${choice.dataset.part}"][data-on="${choice.dataset.on}"]`)?.focus();
  }

  // Book for me's desks, in order, and what it tells (2026-12-15): the row drawn again, the key on the same button
  const order = event.target.closest('[data-desk-up], [data-desk-down], [data-desk-del]');

  if (order && !order.disabled) {
    const desks = (edenSaid().auto?.desks || []).map(desk => desk.id);

    const shown = [...document.querySelectorAll('#edenSet [data-desk-del]')].map(
      button => /** @type {HTMLElement} */ (button).dataset.deskDel,
    );

    const { deskUp, deskDown, deskDel } = order.dataset;
    const id = deskUp || deskDown || deskDel;
    const at = desks.indexOf(id);

    // changed elsewhere while the keys were in this box: the order it is in now first
    if (desks.join() !== shown.join()) return renderEdenSet(true);
    const kind = deskUp ? 'up' : deskDown ? 'down' : 'del';

    if (deskDel) desks.splice(at, 1);
    else desks.splice(at + (deskUp ? -1 : 1), 0, ...desks.splice(at, 1));
    await edenAutoPut({ desks }, order);
    renderEdenSet(true);
    return ($(`#edenSet [data-desk-${kind}="${CSS.escape(id)}"]:not(:disabled)`) || $('#edenAutoAdd'))?.focus();
  }

  const tell = event.target.closest('[data-tell]');

  if (tell) {
    await edenAutoPut({ tell: tell.dataset.tell === 'each' ? 'each' : undefined }, tell);
    renderEdenSet(true);
    return $(`#edenSet [data-tell="${tell.dataset.tell}"]`)?.focus();
  }

  const dayButton = event.target.closest('[data-day]');

  if (dayButton) {
    const days = new Set(edenSaid().office?.days || [1, 2, 3, 4, 5]);
    const day = Number(dayButton.dataset.day);

    if (days.has(day)) days.delete(day);
    else days.add(day);
    return days.size ? edenPut({ days: [...days] }, dayButton) : note(dayButton, 'One office day at least', true);
  }

  const button = event.target.closest('[data-eden]');

  if (!button) return;

  if (button.dataset.eden === 'out') {
    try {
      edenTake(await api('DELETE', '/api/eden/session'));
    } catch (error) {
      note(button, error.message, true);
    }

    return;
  }

  if (button.dataset.eden !== 'save') return;
  const box = $('#edenCookie');

  if (!box.value.trim()) return note(button, 'Paste the session first', true);
  button.disabled = true;

  try {
    edenTake(await api('PUT', '/api/eden/session', { cookie: box.value }));
    box.value = '';
  } catch (error) {
    note(button, error.message, true);
    if (error.body?.set != null) edenTake(error.body);
  }

  button.disabled = false;
});
