// ---- your desk at the office (2026-12-10): Eden's, on the bar, in a card over it, and in Settings › Eden ----
// The server asks Eden (server/eden.mjs) and hands the page what it would draw — never the session. The bar says the
// desk you have today, or the next office day you have none for, in amber (red on the bar is a question's); the card is
// the next office days, each one's desk or the desks free, booked and cancelled with a click. With the floors' plans
// (the map, 2026-12-10), a day is a floor's plan: who sits where, their faces, and the desks free to pick.
const edenUi = {
  open: false,
  sel: null,
  busy: null,
  err: null,
  opener: null,
  floor: null,
  seat: null,
  says: new Map(),
};

const BIG_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg>';

const SMALL_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 6.5h-4v-4M9.5 6.5l4.5-4.5M2.5 9.5h4v4M6.5 9.5 2 14"/></svg>';

const DESK_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 6.5h13M3 6.5v7M13 6.5v7M5.5 6.5V4.25c0-.97.78-1.75 1.75-1.75h1.5c.97 0 1.75.78 1.75 1.75V6.5"/></svg>';

const edenSaid = () => state.eden || {};
const edenToday = () => dayKeyOf(Date.now());
const edenFree = day => (day.free ? day.free.length : 0);

/** Today, Tomorrow, or the weekday and the day of the month. */
function edenDayName(date, long = false) {
  const at = new Date(`${date}T12:00:00`);
  const today = new Date(`${edenToday()}T12:00:00`);
  const ahead = Math.round((at - today) / 86_400_000);

  if (ahead === 0) return 'Today';
  if (ahead === 1) return 'Tomorrow';
  return at.toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric' } : { weekday: 'short' });
}

/** The day the bar and the card start from: the first office day after today without a desk of yours, else none. */
const edenWanting = said => (said.days || []).find(day => day.date > edenToday() && !day.mine) || null;

/** The bar's segment: today's desk, else the next office day's, else that it has none — and how few are left. What it
 *  says is Settings › Eden's (2026-12-10; `prefs.edenShow`, `edenDay`, `edenFloorOn`, `edenLeft`, `edenWarn`). */
function edenSeg() {
  const said = edenSaid();

  if (!said.set || !said.on) return [];
  const on = edenUi.open ? ' on' : '';
  const says = edenBarSays(said);

  return [
    `<button class="seg desk${says.cls}${on}" id="sbDesk" title="${esc(says.tip)}"${says.words ? '' : ` aria-label="${esc(says.tip)}"`}>${DESK_SVG}${says.words ? `<span>${says.words}</span>` : ''}</button>`,
  ];
}

/** What the segment says: `{cls, words (markup, '' for the icon alone), tip}`. */
function edenBarSays(said) {
  const seg = (cls, words, tip) => ({ cls, words, tip });

  if (said.signedOut) {
    return seg(' quiet', 'Eden: sign in', 'Eden signed the board out — a click goes to Settings › Eden');
  }

  if (!said.days?.length) return seg(' quiet', said.error ? 'Desk: not read' : 'Desk…', said.error || 'Asking Eden…');

  const today = said.days.find(day => day.date === edenToday());
  const next = said.days.find(day => day.date > edenToday());
  const want = prefs.edenWarn ? edenWanting(said) : null;
  const count = day => edenFree(day);

  const left = day =>
    prefs.edenLeft === 'always' || (prefs.edenLeft === 'few' && count(day) <= 5) ? ` · ${count(day)} left` : '';

  const lack = want && `${edenDayName(want.date)}: no desk${left(want)}`;
  const named = day => prefs.edenDay === 'always' || (prefs.edenDay === 'other' && day.date !== edenToday());
  const yours = day => `${day.mine.desk}${day.mine.floor ? `, ${day.mine.floor}` : ''}`;

  const tip = [
    today?.mine && `Your desk today: ${yours(today)}`,
    next?.mine && `Your desk ${edenDayName(next.date, true).toLowerCase()}: ${yours(next)}`,
    want ? `No desk for ${edenDayName(want.date, true)} yet — a click to book one` : 'A click for the next days',
  ]
    .filter(Boolean)
    .join('\n');

  const shown =
    prefs.edenShow === 'icon' ? null : prefs.edenShow !== 'next' && today?.mine ? today : next?.mine ? next : null;

  if (shown) {
    const floor = prefs.edenFloorOn && shown.mine.floor ? ` · ${esc(shown.mine.floor)}` : '';
    const day = named(shown) ? `${esc(edenDayName(shown.date))}: ` : '';

    return seg(
      want ? ' lacks' : '',
      `${day}<b>${esc(shown.mine.desk)}</b>${floor}${want ? '<i class="ddot"></i>' : ''}`,
      tip,
    );
  }

  if (want && prefs.edenShow !== 'icon') return seg(' lacks', esc(lack), tip);

  // the icon alone: amber while a day wants a desk
  return seg(want ? ' lacks' : '', '', tip);
}

// ---- the card -------------------------------------------------------------------------------------------------------

function edenDayHtml(day) {
  const sel = day.date === edenUi.sel;
  const full = day.total ? Math.min(1, (day.booked || 0) / day.total) : 0;
  const words = day.mine ? esc(day.mine.desk) : 'no desk';

  return `<button type="button" class="edday${day.mine ? ' mine' : day.date === edenToday() ? ' today' : ''}" data-date="${day.date}" aria-pressed="${sel}" title="${esc(`${edenDayName(day.date, true)}: ${day.mine ? `${day.mine.desk} is yours` : 'no desk of yours'}${day.total ? ` — ${day.booked} of ${day.total} booked` : ''}`)}"><i>${esc(edenDayName(day.date))}</i><span>${words}</span><s style="--p:${full.toFixed(2)}"></s></button>`;
}

// ---- the map --------------------------------------------------------------------------------------------------------
// Its pictures come from the server (`/api/eden/pic/…`, `/api/eden/plan/…`), keyed: fetched once each, kept as blob
// URLs, and the card drawn again when they are in — the markup names a picture only once it has one.

const edenPics = new Map(); // 'pic/<hash>' or 'plan/<key>' → its blob URL, or the promise of it, or {err, at}
const edenPicQ = [];
let edenPicRun = 0;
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

function edenPicPump() {
  while (edenPicRun < 4 && edenPicQ.length) {
    const { id, done } = edenPicQ.shift();

    edenPicRun++;

    (async () => {
      await keySafe();
      const response = await fetch(`/api/eden/${id}`, { headers: keyHeaders() });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      edenPics.set(id, URL.createObjectURL(await response.blob()));
    })()
      .catch(error => edenPics.set(id, { err: error.message, at: Date.now() }))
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
 *  free — and under it the seat the pointer is on, else the one picked, with Book or Cancel. */
function edenMapHtml(day, said) {
  const floors = said.floors;
  const floor = edenFloor(day, said);
  const free = new Set((day.free || []).map(desk => desk.id));
  const usual = (said.usual || []).map(entry => entry.id); // by id: each floor has its own Spot 2
  const busy = !!edenUi.busy;
  const name = edenDayName(day.date, true);

  if (!free.has(edenUi.seat)) edenUi.seat = null;
  const picked = day.mine ? null : edenUi.seat || day.pick?.id || null;

  const seatOf = id =>
    floors.flatMap(each => each.seats.map(seat => ({ ...seat, floor: each }))).find(seat => seat.id === id);

  edenUi.says.clear();

  const say = (seat, how) => {
    const words = `${seat.desk} · ${how}`;

    edenUi.says.set(seat.id, words);
    return words;
  };

  const seats = floor.seats
    .map(seat => {
      const at = `style="left:${(seat.x * 100).toFixed(2)}%;top:${(seat.y * 100).toFixed(2)}%" data-seat="${esc(seat.id)}"`;

      if (day.mine?.seat === seat.id) {
        return `<span class="seat me" ${at} role="img" aria-label="${esc(say(seat, 'yours'))}">${edenFace(said, day.taken?.[seat.id])}</span>`;
      }

      if (free.has(seat.id)) {
        const mine = usual.indexOf(seat.id);
        const how = `free${mine === 0 ? ' · your most booked' : mine > 0 ? ' · one of yours' : ''}`;

        return `<button type="button" class="seat free${mine >= 0 ? ' usual' : ''}" ${at} aria-pressed="${picked === seat.id}" aria-label="${esc(say(seat, how))}"${day.mine ? ' disabled' : ''}></button>`;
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
  const chosen = seatOf(day.mine?.seat || picked);
  const elsewhere = chosen && chosen.floor !== floor ? ` · ${chosen.floor.name}` : '';

  const rest = chosen
    ? `${edenUi.says.get(chosen.id) || `${chosen.desk} · ${day.mine ? 'yours' : 'free'}`}${elsewhere}`
    : floor.seats.some(seat => free.has(seat.id))
      ? 'Pick a free desk'
      : 'Nothing free here — another floor?';

  const act = day.mine
    ? day.mine.canCancel
      ? `<button type="button" class="btn edcancel" data-cancel="${esc(day.mine.id)}"${busy ? ' disabled' : ''} title="Cancel your booking of ${esc(day.mine.desk)} ${esc(name === 'Today' ? 'today' : `on ${name}`)}">${edenUi.busy === day.mine.id ? 'Cancelling…' : 'Cancel'}</button>`
      : ''
    : chosen
      ? `<button type="button" class="btn go" data-book="${esc(chosen.id)}"${busy ? ' disabled' : ''}>${edenUi.busy === chosen.id ? 'Booking…' : `Book ${esc(chosen.desk)}`}</button>`
      : '';

  return `${tabs}<div class="edmap" style="--ar:${floor.ar}">${ground}${seats}</div><div class="edseat"><span class="edsay" data-rest="${esc(rest)}">${esc(rest)}</span>${act}</div>`;
}

/** The day picked: your desk on it and how to let it go, or the desks free and how to take one. */
function edenSelHtml(day, said) {
  const name = edenDayName(day.date, true);
  const busy = !!edenUi.busy;

  if (said.floors?.length) return `<div class="edsel">${edenMapHtml(day, said)}</div>`;

  if (day.mine) {
    return `<div class="edsel"><div class="edmine"><b>${esc(day.mine.desk)}</b><span>${esc(day.mine.floor || '')}</span>${
      day.mine.canCancel
        ? `<button type="button" class="btn edcancel" data-cancel="${esc(day.mine.id)}"${busy ? ' disabled' : ''} title="Cancel your booking of ${esc(day.mine.desk)} ${esc(name.toLowerCase() === 'today' ? 'today' : `on ${name}`)}">${edenUi.busy === day.mine.id ? 'Cancelling…' : 'Cancel'}</button>`
        : ''
    }</div></div>`;
  }

  const floors = new Map();

  for (const desk of day.free || []) {
    if (!floors.has(desk.floor || '')) floors.set(desk.floor || '', []);
    floors.get(desk.floor || '').push(desk);
  }

  const chips = [...floors.entries()]
    .sort(([left], [right]) => (right === said.office?.floor) - (left === said.office?.floor))
    .map(
      ([floor, desks]) =>
        `<div class="edfloor">${floor ? `<span>${esc(floor)}</span>` : ''}${desks
          .map(
            desk =>
              `<button type="button" class="edchip${said.usual?.some(entry => entry.id === desk.id) ? ' usual' : ''}" data-book="${esc(desk.id)}"${busy ? ' disabled' : ''} title="Book ${esc(desk.desk)} for ${esc(name)}">${esc(edenUi.busy === desk.id ? 'Booking…' : desk.desk)}</button>`,
          )
          .join('')}</div>`,
    )
    .join('');

  const pick = day.pick
    ? `<div class="edpick"><button type="button" class="btn go" data-book="${esc(day.pick.id)}"${busy ? ' disabled' : ''}>${edenUi.busy === day.pick.id ? 'Booking…' : `Book ${esc(day.pick.desk)}`}</button><span>${said.usual?.[0]?.id === day.pick.id ? 'your most booked' : 'one of yours'}, free${day.pick.floor ? ` · ${esc(day.pick.floor)}` : ''}</span></div>`
    : '';

  return `<div class="edsel">${pick}${chips ? `<div class="edfree">${chips}</div>` : '<p class="ednone">Nothing free that day.</p>'}</div>`;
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

  // today, else the first office day ahead (2026-12-10: it opened on the first day wanting a desk before)
  if (!days.some(day => day.date === edenUi.sel)) edenUi.sel = days[0]?.date || null;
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

  const head = `<div class="edhd"><b>Desk</b>${offices}<span class="edat">${said.busy ? 'asking…' : said.at ? `read ${esc(hhmm(said.at))}` : ''}<button type="button" class="edre" data-eden="look" title="Ask Eden again" aria-label="Ask Eden again"${said.busy ? ' disabled' : ''}>${ICON.reload}</button></span></div>`;

  const err = edenUi.err || said.error;

  return `${head}${err ? `<div class="ederr" role="alert">${esc(err)}</div>` : ''}${
    days.length
      ? `<p class="edline">${esc(edenLine(said))}</p><div class="eddays">${days.map(edenDayHtml).join('')}</div>${day ? edenSelHtml(day, said) : ''}`
      : `<p class="ednone">${said.busy ? 'Asking Eden…' : 'Eden has said nothing yet.'}</p>`
  }<div class="edfoot">${
    day?.total != null ? `<span class="edfull">${day.booked} of ${day.total} booked</span>` : '' // the foot, a row saved
  }<button type="button" data-set>Settings › Eden</button></div>`;
}

function edenDraw() {
  if (!edenUi.open) return;
  const box = $('#edenp');
  const had = box.contains(document.activeElement) ? document.activeElement : null;

  const same =
    had &&
    ['date', 'book', 'cancel', 'eden', 'seat', 'floor', 'big']
      .map(name => had.dataset[name] && `[data-${name}="${CSS.escape(had.dataset[name])}"]`)
      .find(Boolean);

  const wide = !!edenSaid().floors?.length && !!edenSaid().days?.length;

  box.classList.toggle('wide', wide);
  box.classList.toggle('big', wide && !!prefs.edenBig);
  if (!setHtml(box, edenCard())) return;
  edenPlace();
  if (had) ((same && box.querySelector(`${same}:not(:disabled)`)) || box).focus({ preventScroll: true });
}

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
  if (edenUi.open) return;
  edenUi.open = true;
  edenUi.err = null;
  edenUi.sel = date;
  edenUi.floor = edenUi.seat = null; // it opens on your floor, as every time (2026-12-10)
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
  state.eden = said;
  if (edenUi.open && (!said?.set || said.signedOut)) edenClose();
  renderBar();
  edenDraw();
  renderEdenSet();
}

/** Booked, cancelled or asked again — a real booking in Eden, so the card says what it does while it does it. */
async function edenAct(body, busy) {
  edenUi.busy = busy;
  edenUi.err = null;
  edenDraw();

  try {
    edenTake(await api('POST', '/api/eden', body));
  } catch (error) {
    edenUi.err = error.message;
    if (error.body?.eden) state.eden = error.body.eden;
  }

  edenUi.busy = null;
  renderBar();
  edenDraw();
}

$('#edenp').addEventListener('click', event => {
  const day = event.target.closest('[data-date]');

  if (day) {
    if (edenUi.sel !== day.dataset.date) Object.assign(edenUi, { floor: null, seat: null });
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

  const seat = event.target.closest('.seat.free');

  if (seat && !seat.disabled) {
    edenUi.seat = seat.dataset.seat;
    edenUi.err = null;
    return edenDraw();
  }

  const book = event.target.closest('[data-book]');

  if (book && !book.disabled) {
    return edenAct({ act: 'book', date: edenUi.sel, desk: book.dataset.book }, book.dataset.book);
  }

  const cancel = event.target.closest('[data-cancel]');

  if (cancel && !cancel.disabled) return edenAct({ act: 'cancel', id: cancel.dataset.cancel }, cancel.dataset.cancel);
  if (event.target.closest('[data-eden="look"]')) return edenAct({ act: 'look' }, 'look');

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
document.addEventListener('click', event => {
  const path = event.composedPath();

  if (path.some(el => el.id === 'sbDesk')) {
    if (edenUi.open) edenClose(true);
    else edenOpen();
    return;
  }

  if (edenUi.open && !path.some(el => ['edenp', 'ctxm'].includes(el.id))) edenClose();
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

  const offices = (said.offices || [])
    .map(
      office =>
        `<option value="${esc(office.name)}"${config.office === office.name ? ' selected' : ''}>${esc(office.name)}</option>`,
    )
    .join('');

  const days = said.office?.days || [1, 2, 3, 4, 5];

  const dayButtons = EDEN_DAYS.map(
    ([day, label]) => `<button type="button" data-day="${day}" aria-pressed="${days.includes(day)}">${label}</button>`,
  ).join('');

  const usual = (said.usual || []).length
    ? said.usual
        .map(
          entry =>
            `<span class="edu"><b>${esc(entry.desk)}</b>${entry.floor ? ` · ${esc(entry.floor)}` : ''} <i>${entry.count}×</i></span>`,
        )
        .join('')
    : '<span class="edu">none yet</span>';

  // your floor (2026-12-10): the map opens on it, unless your desk that day is on another
  const floors = said.office?.floors || [];
  const floorOff = floors.length < 2;

  const floorRow = `<div class="srow set${floorOff ? ' off' : ''}" id="edenFloorRow" data-kw="floor level storey map plan"><label class="sl" for="edenFloor"><b>Floor</b><small>${floorOff ? 'The office has one floor' : 'The map opens on it — on another only for your desk there that day'}</small></label><span class="ssel"><select id="edenFloor"${floorOff ? ' disabled' : ''}><option value=""${said.office?.floor ? '' : ' selected'}>Your usual desk’s</option>${floors
    .map(name => `<option value="${esc(name)}"${name === said.office?.floor ? ' selected' : ''}>${esc(name)}</option>`)
    .join('')}</select></span></div>`;

  // the words on the bar (2026-12-10): the page's own, per browser, as the bar's other parts are
  const icon = prefs.edenShow === 'icon';
  const why = off ? 'The desk is off the bar' : icon ? 'Only the icon shows' : '';

  const pick = (key, label, small, kw, options, dim = why) =>
    `<div class="srow set${dim ? ' off' : ''}" data-kw="${kw}"><label class="sl" for="eb-${key}"><b>${label}</b><small>${dim || small}</small></label><span class="ssel"><select id="eb-${key}" data-pref="${key}"${dim ? ' disabled' : ''}>${options
      .map(([value, words]) => `<option value="${value}"${prefs[key] === value ? ' selected' : ''}>${words}</option>`)
      .join('')}</select></span></div>`;

  const flip = (key, label, small, kw, dim = why) =>
    `<div class="srow set${dim ? ' off' : ''}" data-kw="${kw}"><label class="sl" for="eb-${key}"><b>${label}</b><small>${dim || small}</small></label><input type="checkbox" class="sw" role="switch" id="eb-${key}" data-pref="${key}"${prefs[key] ? ' checked' : ''}${dim ? ' disabled' : ''}></div>`;

  const says = edenBarSays(said);

  const bar = group(
    'On the bar',
    'eden bar status words text show',
    pick(
      'edenShow',
      'Shows',
      'What the desk’s place on the bar says',
      'show what text words icon',
      [
        ['today', 'Today’s desk, else the next'],
        ['next', 'The next office day’s'],
        ['icon', 'The icon alone'],
      ],
      off ? why : '',
    ) +
      pick('edenDay', 'The day', 'Its name before the desk: Tomorrow: Spot 2', 'day name weekday tomorrow', [
        ['other', 'Unless it is today'],
        ['always', 'Always'],
        ['never', 'Never'],
      ]) +
      flip('edenFloorOn', 'The floor', 'After the desk: Spot 2 · 2nd Floor', 'floor level after desk') +
      flip(
        'edenWarn',
        'A day with no desk',
        'In amber, with its day; off, only your desks',
        'warn amber lacks no desk missing',
        off ? why : '',
      ) +
      pick(
        'edenLeft',
        'Desks left',
        'With a day that has no desk: · 3 left',
        'left free count how many',
        [
          ['few', 'When five or fewer'],
          ['always', 'Always'],
          ['never', 'Never'],
        ],
        why || (prefs.edenWarn ? '' : 'Only with a day that has no desk'),
      ),
    off ? '' : `As it reads now: ${says.words ? `<b class="edbarnow">${says.words}</b>` : 'the icon alone'}.`,
  );

  return (
    group('', 'eden desk office', session) + // logged in: how to is not needed
    group(
      'Office',
      'eden office days reminder',
      `<div class="srow set" data-kw="office building location"><label class="sl" for="edenOffice"><b>Office</b><small>The one the bar and the card show</small></label><span class="ssel"><select id="edenOffice"><option value=""${config.office ? '' : ' selected'}>The one you book most</option>${offices}</select></span></div>` +
        `<div class="srow set" data-kw="days weekdays week office"><span class="sl" id="slEdenDays"><b>Office days</b><small>The days shown, and the ones the reminder looks at</small></span><span class="sseg ldays" role="group" aria-labelledby="slEdenDays">${dayButtons}</span></div>` +
        `<div class="srow set" data-kw="reminder notification remind evening"><label class="sl" for="edenRemind"><b>Remind me</b><small>The day before an office day you have no desk for — a notification, once</small></label><span class="edrem"><input type="checkbox" class="sw" role="switch" id="edenRemindOn"${config.remind ? ' checked' : ''} aria-label="Remind me"><input type="time" id="edenRemind" value="${esc(config.remind || '17:00')}"${config.remind ? '' : ' disabled'}></span></div>${
          floorRow
        }<div class="srow set" data-kw="usual desks most booked history"><span class="sl"><b>Your usual desks</b><small>From your bookings: the card offers the first one free${said.office?.floor ? ` on ${esc(said.office.floor)}` : ''}</small></span><span class="edus">${usual}</span></div>`,
      said.rules
        ? `Your office books whole days${said.rules.checkIn ? ' and asks for a check-in' : ', with no check-in'}${said.office?.ahead ? `, up to ${Math.round(said.office.ahead / 24)} days ahead` : ''}.`
        : '',
    ) +
    bar
  );
}

/** A choice of the bar's words: kept in the prefs, the bar and the pane drawn again, the keys where they were. */
function edenBarPref(field) {
  prefs[field.dataset.pref] = field.type === 'checkbox' ? field.checked : field.value;
  savePrefs();
  renderBar();
  renderEdenSet(true);
  $(`#${field.id}`)?.focus();
}

function renderEdenSet(force = false) {
  drawSetup($('#edenSet'), edenSetHtml(), force);
}

function loadEdenSet() {
  api('GET', '/api/eden').then(edenTake, () => {});
}

/** The setup's eden as it would be with `patch`: the whole of it, as a PUT replaces it. */
const edenPut = (patch, anchor) => putConfig({ eden: { ...(state.config.eden || {}), ...patch } }, anchor);

$('#edenSet').addEventListener('focusout', event => {
  if ($('#edenSet')._stale && !$('#edenSet').contains(event.relatedTarget)) renderEdenSet();
});

$('#edenSet').addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'edenCookie') $('#edenSet [data-eden="save"]')?.click();
});

$('#edenSet').addEventListener('change', event => {
  const field = event.target;

  if (field.id === 'edenOn') return edenPut({ on: field.checked ? undefined : false }, field);
  if (field.id === 'edenOffice') return edenPut({ office: field.value || undefined, floor: undefined }, field);
  if (field.id === 'edenFloor') return edenPut({ floor: field.value || undefined }, field);
  if (field.dataset.pref) return edenBarPref(field);

  if (field.id === 'edenRemindOn') {
    return edenPut({ remind: field.checked ? $('#edenRemind').value || '17:00' : undefined }, field);
  }

  if (field.id === 'edenRemind' && field.value) return edenPut({ remind: field.value }, field);
});

$('#edenSet').addEventListener('click', async event => {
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
