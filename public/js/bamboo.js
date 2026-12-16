// ---- your days off (2026-12-15): BambooHR's, on the bar, in a card over it, and in Settings › BambooHR ----
// The server asks BambooHR (server/bamboo.mjs) and hands the page what it would draw — never the session. The bar and the
// card answer two things: how much is left, and when you are next off. Days are picked on a calendar that opens in the
// card (Plan days off), with what they leave, the desks you have then and who else is out; asking for them from here is
// Settings › BambooHR's to allow, off at first — till then it opens BambooHR. Desks are the desk's card (eden.js): it
// reads `bambooDay` here. What a balance cannot say — what carries over, a yearly allowance — is never said.
const bambooUi = {
  open: false,
  plan: false, // the calendar, in place of the days coming up
  month: null, // YYYY-MM
  from: null,
  to: null,
  half: false,
  note: '',
  at: null, // the day the keys are on
  row: null, // the request opened
  all: false, // every request, not the first three
  sure: null, // the request whose cancel was pressed once
  busy: null,
  err: null,
  done: null, // what just went through
  opener: null,
};

// a bamboo stalk and its two leaves, filled: at the bar's size an outline closes up
const BAMBOO_SVG =
  '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><rect x="6.3" y="1" width="3.4" height="4.2" rx=".8"/><rect x="6.3" y="5.9" width="3.4" height="4.2" rx=".8"/><rect x="6.3" y="10.8" width="3.4" height="4.2" rx=".8"/><path d="M9.7 5.6c.5-2.4 2.5-3.9 5.3-3.85-.3 2.75-2.3 4.35-5.3 3.85ZM6.3 10.3C5.8 7.9 3.8 6.4 1 6.45c.3 2.75 2.3 4.35 5.3 3.85Z"/></svg>';

const bambooSaid = () => state.bamboo || {};
const bambooOn = () => !!bambooSaid().set && bambooSaid().on !== false;

// ---- days and amounts, in words -------------------------------------------------------------------------------------

const bambooAt = date => new Date(`${date}T12:00:00`);
const bambooNext = (date, days = 1) => dayKeyOf(bambooAt(date).getTime() + days * 86_400_000);

const bambooLong = date =>
  bambooAt(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

const bambooShort = date => bambooAt(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** 21–23 Dec, 28 Dec – 4 Jan, 8 Jan. */
const bambooSpan = (start, end) =>
  start === end
    ? bambooShort(start)
    : start.slice(0, 7) === end.slice(0, 7)
      ? `${Number(start.slice(8))}–${bambooShort(end)}`
      : `${bambooShort(start)} – ${bambooShort(end)}`;

const bambooNum = amount => String(Math.round(amount * 100) / 100);

/** 5 days, 1 day, half a day, 37.5 hours. */
const bambooAmount = (amount, units = 'days') =>
  units === 'days' && amount === 0.5
    ? 'half a day'
    : `${bambooNum(amount)} ${amount === 1 ? units.slice(0, -1) : units}`;

/** Days by name: 24 Dec, 28 Dec and 2 more. */
const bambooList = dates =>
  dates.length > 3
    ? `${dates.slice(0, 2).map(bambooShort).join(', ')} and ${dates.length - 2} more`
    : dates.map(bambooShort).join(dates.length === 2 ? ' and ' : ', ');

const bambooKind = said => (said.kinds || []).find(kind => kind.id === said.kind) || null;

const bambooHoliday = (said, date) =>
  (said.holidays || []).find(holiday => holiday.start <= date && date <= holiday.end)?.name || null;

const bambooWorks = (said, date) => (said.hours || [])[bambooAt(date).getDay()] > 0 && !bambooHoliday(said, date);
const BAMBOO_FULL = 0.9; // the server's: this much of a day off is the day off

/** What BambooHR has for a day: `off`, all of it approved; `half`, some of it; `asked`, waiting for an answer; else
 *  `holiday`, or null. The desk's card reads it too. */
function bambooDay(date) {
  const said = bambooSaid();

  if (!said.set) return null;
  const day = said.days?.[date];

  if (day?.approved >= BAMBOO_FULL) return 'off';
  if (day?.requested) return 'asked';
  if (day?.approved) return 'half';
  return bambooHoliday(said, date) ? 'holiday' : null;
}

/** Some of a day off, in words: half of it, or a part that is neither half nor whole. */
const bambooPart = date => (bambooSaid().days?.[date]?.approved === 0.5 ? 'half' : 'part');

/** The last day the board knows your days off for, and so the calendar's: the end of next year. */
const bambooEnd = () => `${Number(dayKeyOf(Date.now()).slice(0, 4)) + 1}-12-31`;

/** The time off the bar and the card speak of: `{now}` when today is off, `next` the first day off from tomorrow, `back`
 *  the day you are in again after whichever it is. */
function bambooAhead(said) {
  const today = dayKeyOf(Date.now());
  const off = date => (said.days?.[date]?.approved || 0) >= BAMBOO_FULL;
  const now = off(today);

  const next = Object.keys(said.days || {})
    .filter(date => date > today && said.days[date].approved)
    .sort()[0];

  let back = now ? today : next && off(next) ? next : null;

  for (let step = 0; back && step < 200 && (off(back) || !bambooWorks(said, back)); step++) back = bambooNext(back);
  return {
    now,
    next: next || null,
    whole: !!next && off(next),
    back,
    inDays: next ? Math.round((bambooAt(next).getTime() - bambooAt(today).getTime()) / 86_400_000) : 0,
  };
}

/** The balance reminder's month (Settings › BambooHR): from its day on, the card says to look at what carries over. */
function bambooChecks(said) {
  if (!said.check) return false;
  const today = dayKeyOf(Date.now());

  // this year's day, or last year's still
  return [0, 1].some(back => {
    const from = `${Number(today.slice(0, 4)) - back}-${said.check}`;

    return today >= from && today <= bambooNext(from, 31);
  });
}

// ---- the bar --------------------------------------------------------------------------------------------------------

/** What the segment says: `{cls, words, tip}`. */
function bambooBarSays(said) {
  const kind = bambooKind(said);

  if (said.refused) {
    return {
      cls: ' quiet',
      words: 'BambooHR: sign in',
      tip: 'BambooHR signed the board out — a click goes to Settings › BambooHR',
    };
  }

  if (!said.at) {
    return said.error
      ? { cls: ' quiet', words: '', tip: `BambooHR not read: ${said.error}` }
      : { cls: ' quiet', words: 'Time off…', tip: 'Asking BambooHR…' };
  }

  const { now, next, whole, back, inDays } = bambooAhead(said);
  const part = next && !whole ? `${bambooPart(next)} day` : '';
  const waiting = (said.requests || []).filter(request => request.status === 'requested').length;
  const left = kind?.left != null && kind.policy !== 'discretionary' ? kind : null;
  const unit = left?.units === 'hours' ? ' h' : left?.left === 1 ? ' day' : ' days';
  const held = left && !left.sure && left.ahead; // the days ahead may still come off it: not "left"

  const words = now
    ? `<b>Off</b>${back ? ` · back ${esc(bambooShort(back))}` : ''}`
    : inDays === 1
      ? `<b>${part ? `${part === 'half day' ? 'Half' : 'Part'} day off tomorrow` : 'Off tomorrow'}</b>`
      : !left
        ? next
          ? `Off ${esc(bambooShort(next))}`
          : 'Time off'
        : inDays && inDays <= 14
          ? `<b>${bambooNum(left.left)}</b>${unit}${held ? ' balance' : ''} · ${part || 'off'} in ${inDays}`
          : `<b>${bambooNum(left.left)}</b>${unit} ${held ? 'balance' : 'left'}`;

  const tip = [
    left && bambooLeftWords(left),
    held && `${bambooAmount(left.ahead, left.units)} booked ahead may still come off it`,
    left?.later && bambooLaterWords(left),
    next && !now && `Next off ${bambooLong(next)}${part ? `, ${part}` : ''}`,
    waiting && `${waiting} ${waiting === 1 ? 'request' : 'requests'} waiting for approval`,
    bambooStale(said) && `Last checked ${whenPast(said.at)}`,
    'A click for your days off',
  ]
    .filter(Boolean)
    .join('\n');

  const check = bambooChecks(said) && left?.left > 0;

  return {
    cls: check ? ' lacks' : bambooStale(said) ? ' quiet' : '',
    words: `${words}${waiting ? '<i class="bring"></i>' : ''}`,
    tip,
  };
}

const bambooStale = said => !!said.failed && Date.now() - said.at > 2 * 3_600_000;

/** A balance, in words: what is left once the days booked are off it, or the balance as it is when the board cannot
 *  tell whether they are. */
const bambooLeftWords = kind =>
  kind.sure || !kind.ahead
    ? `${bambooAmount(kind.left, kind.units)} left${kind.later ? ' this year' : ''}`
    : `${bambooAmount(kind.left, kind.units)} in your balance`;

/** Days booked for next year: not taken off what is left, as they may come out of next year's. */
const bambooLaterWords = kind =>
  `${bambooAmount(kind.later, kind.units)} booked for ${Number(dayKeyOf(Date.now()).slice(0, 4)) + 1}`;

/** What you are waiting for of a kind, on one year's days, in its unit. */
const bambooWaiting = (said, kind, year) =>
  (said.requests || [])
    .filter(request => request.status === 'requested' && request.kind === kind.id)
    .reduce((sum, request) => {
      const whole = Object.values(request.amounts).reduce((all, amount) => all + amount, 0) || 1;
      const days = Object.entries(request.amounts).filter(([date]) => date.startsWith(year));

      return sum + (request.amount * days.reduce((all, [, amount]) => all + amount, 0)) / whole;
    }, 0);

/** The kinds with an allowance to count down: the others BambooHR lists have none, and would say 0 for ever. */
const bambooHeld = said => {
  const held = (said.kinds || []).filter(kind => kind.balance != null);
  const counted = held.filter(kind => kind.policy !== 'discretionary');

  return counted.length ? counted : held;
};

/** A kind's name where there is room for a word or two: companies write whole sentences there. */
const bambooCut = name => (name.length > 22 ? `${name.slice(0, 21).replace(/\s+\S*$/, '')}…` : name);

/** The kinds you can ask for from here, and the one the calendar is on: its balance is the one the card shows then. */
const bambooAskKinds = said => (said.ask ? (said.kinds || []).filter(kind => kind.ask) : []);

function bambooPlanKind(said) {
  const kinds = bambooAskKinds(said);

  if (!bambooUi.plan || !kinds.length) return bambooKind(said);
  return kinds.find(kind => kind.id === (bambooUi.kind || said.kind)) || kinds[0];
}

function bambooSeg() {
  const said = bambooSaid();

  if (!bambooOn()) return [];
  const { cls, words, tip } = bambooBarSays(said);

  return [
    `<button class="seg bmb${cls}${bambooUi.open ? ' on' : ''}" id="sbBamboo" title="${esc(tip)}"${words ? '' : ` aria-label="${esc(tip)}"`}>${BAMBOO_SVG}${words ? `<span>${words}</span>` : ''}</button>`,
  ];
}

/** A right-click on it. */
const bambooRows = () => [
  { t: 'Plan days off', fn: () => bambooOpen({ plan: true }) },
  { t: 'Check again', fn: () => bambooAct({ act: 'look' }, 'look') },
  { t: 'Open BambooHR', off: !bambooSaid().url, fn: () => openExternal(bambooSaid().url) },
  { hr: true },
  { t: 'BambooHR settings…', fn: () => settingsAt('bamboo') },
];

// ---- the card -------------------------------------------------------------------------------------------------------

/** The card's two lines: the answer, and what goes with it. */
function bambooLines(said) {
  const kind = bambooPlanKind(said);
  const { now, next, whole, back } = bambooAhead(said);
  const waiting = (said.requests || []).filter(request => request.status === 'requested');

  const left = !kind
    ? null
    : kind.policy === 'discretionary'
      ? 'No fixed allowance'
      : kind.left == null
        ? null
        : kind.left < 0
          ? `${bambooAmount(-kind.left, kind.units)} over`
          : bambooLeftWords(kind);

  const pending = waiting.reduce(
    (sum, request) => sum + Object.values(request.days).reduce((all, day) => all + day, 0),
    0,
  );

  const small = [];

  if (bambooStale(said)) small.push(`As of ${whenPast(said.at)}: BambooHR isn’t answering`);
  else if (kind?.left != null && Date.now() - said.balanceAt > 2 * 3_600_000) {
    small.push(`Balance last checked ${whenPast(said.balanceAt)}`);
  }

  if (now || (next && bambooNext(dayKeyOf(Date.now())) === next && back)) {
    if (back) small.push(`Back ${bambooLong(back)}`);
    if (left) small.push(left);
    return { big: now ? 'You’re off today' : 'Off from tomorrow', small: small.join(' · ') };
  }

  if (kind?.ahead && !kind.sure && kind.policy !== 'discretionary') {
    small.push(`${bambooAmount(kind.ahead, kind.units)} booked ahead may still come off it`);
  }

  if (kind?.later && kind.policy !== 'discretionary') small.push(bambooLaterWords(kind));
  if (next) small.push(`Next off ${bambooLong(next)}${whole ? '' : `, ${bambooPart(next)} day`}`);
  else if (!waiting.length) small.push('Nothing booked yet');
  if (pending && !next) small.push(`${bambooAmount(pending)} waiting for approval`);
  if (bambooChecks(said) && kind?.left > 0) small.push('check what carries over');

  if (left) return { big: left, small: small.join(' · ') };
  return {
    big: said.why?.balance === 'failed' ? 'Your balance wasn’t read' : 'Your balance isn’t available',
    small: ['You can still see your requests', ...(next ? [`next off ${bambooLong(next)}`] : [])].join(' · '),
  };
}

const BAMBOO_STATUS = { requested: 'Awaiting approval', approved: 'Approved', denied: 'Not approved' };

/** Your desks on some days, as Eden has them — null when there is no Eden to say. */
function bambooDesks(dates) {
  const said = edenSaid();

  if (!said.set || !said.on || !said.days?.length) return null;
  return said.days.filter(day => day.mine && dates.includes(day.date));
}

/** Who else is out on some days, by name and days. */
function bambooOthers(said, from, to) {
  const seen = new Set(); // someone out twice in those days is one person

  return (said.out || []).filter(
    entry => entry.start <= to && entry.end >= from && !seen.has(entry.name) && seen.add(entry.name),
  );
}

/** A cancel pressed once: what it would do. */
const bambooCancelAsks = request =>
  request.status === 'approved'
    ? `Give back ${bambooSpan(request.start, request.end)}?`
    : `Cancel your request for ${bambooSpan(request.start, request.end)}?`;

function bambooRowHtml(said, request) {
  const open = bambooUi.row === request.id;
  const shares = Object.values(request.days);
  const whole = shares.reduce((sum, share) => sum + share, 0);
  const desks = bambooDesks(Object.keys(request.days)) || [];
  const words = bambooAmount(request.units === 'days' ? request.amount : whole);

  const head = `<button type="button" class="bmrow ${request.status}" data-row="${esc(request.id)}" aria-expanded="${open}"><i></i><b>${esc(bambooSpan(request.start, request.end))}</b><span>${esc(words)}</span><em>${BAMBOO_STATUS[request.status]}</em></button>`;

  if (!open) return head;
  const sure = bambooUi.sure === request.id;
  const busy = bambooUi.busy ? ' disabled' : '';

  const says = [
    !sure && request.name,
    !sure && request.units === 'hours' && bambooAmount(request.amount, 'hours'),
    desks.length &&
      (request.status === 'requested'
        ? `your ${desks.length === 1 ? 'desk stays' : `${desks.length} desks stay`} booked`
        : `${desks.length === 1 ? 'a desk' : `${desks.length} desks`} booked then`),
  ].filter(Boolean);

  const act =
    !said.ask || !request.canCancel
      ? ''
      : sure
        ? `<button type="button" class="btn" data-keepreq${busy}>${request.status === 'approved' ? 'Keep them' : 'Keep request'}</button><button type="button" class="btn danger sure" data-cancel="${esc(request.id)}"${busy}>${bambooUi.busy === request.id ? 'Cancelling…' : request.status === 'approved' ? 'Cancel them' : 'Cancel request'}</button>`
        : `<button type="button" class="btn" data-cancel="${esc(request.id)}"${busy}>${request.status === 'approved' ? 'Cancel these days' : 'Cancel request'}</button>`;

  const asks = sure ? `<b>${esc(bambooCancelAsks(request))}</b>${says.length ? '<br>' : ''}` : '';

  return `${head}<div class="bmmore${sure ? ' sure' : ''}"><span>${asks}${esc(says.join(' · '))}${request.note ? `<q>${esc(request.note)}</q>` : ''}</span>${act}</div>`;
}

function bambooComingHtml(said) {
  const rows = (said.requests || []).filter(request => BAMBOO_STATUS[request.status]);

  if (!rows.length) return '';
  const shown = bambooUi.all ? rows : rows.slice(0, 3);

  return `<div class="bmrows" role="group" aria-label="Coming up">${shown.map(request => bambooRowHtml(said, request)).join('')}${
    rows.length > shown.length ? `<button type="button" class="bmall" data-all>Show all ${rows.length}</button>` : ''
  }</div>`;
}

// ---- picking days ---------------------------------------------------------------------------------------------------

/** What the days picked come to: the working days in them, the ones off already, how many fall in each year. */
function bambooPick(said) {
  if (!bambooUi.from) return null;
  const to = bambooUi.to || bambooUi.from;
  const all = [];

  for (let date = bambooUi.from; date <= to && all.length < 400; date = bambooNext(date)) all.push(date);
  const work = all.filter(date => bambooWorks(said, date));
  const half = bambooUi.half && work.length === 1;

  return {
    all,
    work,
    half,
    clash: work.filter(date => said.days?.[date]),
    count: half ? 0.5 : work.length,
    years: [...new Set(work.map(date => date.slice(0, 4)))].map(year => [
      year,
      work.filter(date => date.startsWith(year)).length,
    ]),
  };
}

function bambooCalHtml(said) {
  const today = dayKeyOf(Date.now());
  const month = bambooUi.month;
  const first = `${month}-01`;
  const lead = (bambooAt(first).getDay() + 6) % 7;
  const start = bambooNext(first, -lead);
  const last = dayKeyOf(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0, 12).getTime());
  const weeks = Math.ceil((lead + Number(last.slice(8))) / 7);
  const pick = bambooPick(said);

  const desks = new Map(
    (bambooDesks((edenSaid().days || []).map(day => day.date)) || []).map(day => [day.date, day.mine.desk]),
  );

  const cells = [];

  for (let index = 0, date = start; index < weeks * 7; index++, date = bambooNext(date)) {
    const day = bambooDay(date);
    const works = bambooWorks(said, date);
    const desk = desks.get(date);
    const picked = !!pick?.all.includes(date) && works;
    const past = date < today || date > bambooEnd();

    const small =
      day === 'off'
        ? 'off'
        : day === 'asked'
          ? 'asked'
          : day === 'half'
            ? bambooPart(date)
            : day === 'holiday'
              ? 'holiday'
              : desk
                ? edenDeskShort(desk).replace(/^(?=\d)/, 'desk ')
                : '';

    const label = [
      bambooLong(date),
      day === 'off' && 'off',
      day === 'asked' && 'waiting for approval',
      day === 'half' && 'part of the day off',
      day === 'holiday' && bambooHoliday(said, date),
      desk && `${desk} booked`,
      picked && 'selected',
    ]
      .filter(Boolean)
      .join(', ');

    const cls = [
      'bmday',
      day,
      !works && 'shut',
      past && 'past',
      date.slice(0, 7) !== month && 'other',
      picked && 'picked',
      date === today && 'today',
    ]
      .filter(Boolean)
      .join(' ');

    cells.push(
      `<button type="button" class="${cls}" data-day="${date}" aria-label="${esc(label)}" aria-pressed="${picked}" tabindex="${date === bambooUi.at ? 0 : -1}"${past ? ' aria-disabled="true"' : ''}>${Number(date.slice(8))}<small>${esc(small)}</small>${desk && day && day !== 'holiday' ? DESK_SVG : ''}</button>`,
    );
  }

  const name = bambooAt(first).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const hint = !bambooUi.from ? 'Pick the first day' : bambooUi.to ? '' : 'Pick the last day, or keep just this one';

  return `<div class="bmmonth"><b>${esc(name)}</b><span>${hint}</span><button type="button" class="cib" data-month="-1" aria-label="Earlier month" title="Earlier month · ⇞"${month <= today.slice(0, 7) ? ' disabled' : ''}>‹</button><button type="button" class="cib" data-month="1" aria-label="Later month" title="Later month · ⇟"${month >= bambooEnd().slice(0, 7) ? ' disabled' : ''}>›</button></div><div class="bmcal" role="group" aria-label="${esc(name)}">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => `<i aria-hidden="true">${day}</i>`).join('')}${cells.join('')}</div>`;
}

/** What the days picked do: to the balance, to your desks, and who is out then; then asking for them. */
function bambooPickHtml(said) {
  const pick = bambooPick(said);

  if (!pick) return '';
  const kind = bambooPlanKind(said);
  const span = bambooUi.to ? bambooSpan(bambooUi.from, bambooUi.to) : bambooLong(bambooUi.from);

  if (!pick.work.length) {
    return `<div class="bmpick"><p><b>${esc(span)}</b><span>No working day in that.</span><button type="button" class="btn" data-clear>Clear</button></p></div>`;
  }

  const rows = [];

  const unit =
    kind?.units === 'hours'
      ? pick.work.reduce((sum, date) => sum + said.hours[bambooAt(date).getDay()], 0) * (pick.half ? 0.5 : 1)
      : pick.count;

  let wrong = false;

  if (pick.clash.length) {
    const held = pick.clash.map(date => bambooDay(date));
    const how = held.every(day => day === 'asked') ? 'Already asked for' : 'Already off';

    wrong = true;
    rows.push(['Days', `${how} on ${bambooList(pick.clash)}. Change your dates.`, 'warn']);
  } else if (pick.years.length > 1) {
    rows.push(['Balance', pick.years.map(([year, days]) => `${bambooAmount(days)} in ${year}`).join(' · '), '']);

    if (kind?.next != null && kind.policy !== 'discretionary') {
      rows.push(['', `${bambooAmount(kind.next, kind.units)} expected on 1 January, by BambooHR`, '']);
    }
  } else if (kind?.left != null && kind.policy !== 'discretionary') {
    const waiting = bambooWaiting(said, kind, pick.years[0][0]);
    const left = kind.left - waiting - unit;
    const with_ = waiting ? `, with the ${bambooAmount(waiting, kind.units)} you’re waiting for` : '';

    if (pick.years[0][0] !== dayKeyOf(Date.now()).slice(0, 4)) {
      rows.push([
        'Balance',
        kind.next == null
          ? `${bambooAmount(kind.left, kind.units)} now`
          : `${bambooAmount(kind.next, kind.units)} expected on 1 January, by BambooHR${kind.later ? ` · ${bambooLaterWords(kind)}` : ''}`,
        '',
      ]);
    } else if (!kind.sure && kind.ahead) rows.push(['Balance', `${bambooAmount(kind.left, kind.units)} now`, '']);
    else if (left < 0) {
      rows.push([
        'Balance',
        `You’re asking for ${bambooAmount(unit, kind.units)}${with_}. Your balance is ${bambooAmount(kind.left, kind.units)}.`,
        'warn',
      ]);
    } else {
      rows.push([
        'Balance',
        `You’d have ${bambooAmount(left, kind.units)} left${kind.later ? ' this year' : ''}${with_}`,
        '',
      ]);
    }
  }

  // holidays and who is out, read as far as BambooHR says them
  const till = said.outTill || '';
  const known = till >= pick.work.at(-1);
  const some = !known && till >= pick.work[0];

  if (!known) {
    rows.push([
      'Holidays',
      `Not checked ${some ? `after ${bambooShort(till)}` : 'for these days'}: one would count as a working day.`,
      '',
    ]);
  }

  const desks = bambooDesks(pick.work);

  if (desks) {
    const far = pick.work.at(-1) > (edenSaid().days?.at(-1)?.date || '');
    const many = desks.length === 1 ? `${desks[0].mine.desk}, ${bambooShort(desks[0].date)}` : `${desks.length} booked`;

    const then =
      said.desks === 'keep' || !said.skip
        ? 'Yours to keep.'
        : said.desks === 'go'
          ? 'Let go if approved.'
          : 'You’ll decide if it’s approved.';

    rows.push([
      'Desks',
      pick.half
        ? desks.length
          ? 'Half a day keeps your desk.'
          : 'None booked.'
        : desks.length
          ? `${many}. ${then}`
          : far
            ? 'Eden doesn’t show those days yet.'
            : 'None booked.',
      '',
    ]);
  }

  const others = bambooOthers(said, pick.work[0], pick.work.at(-1));

  if (!said.why?.out && said.outTill >= pick.work[0]) {
    // a whole company's: past a few, who is first in the list says nothing
    const names =
      others.length > 3
        ? [`${others.length} people`]
        : others.map(entry => `${entry.name} ${bambooSpan(entry.start, entry.end)}`);

    if (some) names.push(`checked to ${bambooShort(till)}`);
    rows.push(['Also out', names.join(' · ') || 'No one shown', '']);
  }

  const asks = bambooAskKinds(said).length > 0;
  const busy = !!bambooUi.busy;

  const half =
    pick.work.length === 1
      ? `<span class="bmhalf" role="radiogroup" aria-label="How much of the day"><button type="button" role="radio" data-half="no" aria-checked="${!pick.half}" tabindex="${pick.half ? -1 : 0}">Full day</button><button type="button" role="radio" data-half="yes" aria-checked="${pick.half}" tabindex="${pick.half ? 0 : -1}">Half day</button></span>`
      : '';

  const skipped = pick.all.length > pick.work.length ? ` · weekends${known ? ' and holidays' : ''} left out` : '';

  const form = asks
    ? `<div class="bmform"><input type="text" id="bambooNote" maxlength="500" placeholder="Note, if you want one" aria-label="A note with your request" autocomplete="off"></div>`
    : '';

  const act = asks
    ? `<span>${wrong && pick.clash.length ? '' : 'Goes to BambooHR for approval'}</span><button type="button" class="btn" data-clear${busy ? ' disabled' : ''}>Clear</button><button type="button" class="btn go" data-ask="${esc(kind.id)}"${busy || wrong ? ' disabled' : ''}>${bambooUi.busy === 'ask' ? 'Sending…' : `Ask for ${esc(bambooAmount(pick.count))} of ${esc(bambooCut(kind.name))}`}</button>`
    : `${said.ask ? '<span>BambooHR shows the board no kind to ask for</span>' : '<button type="button" class="bmlink" data-allow>Ask from here…</button>'}<button type="button" class="btn" data-clear>Clear</button><button type="button" class="btn go" data-web>Open BambooHR</button>`;

  return `<div class="bmpick"><p><b>${esc(span)}</b><span>${esc(bambooAmount(pick.count))}${skipped}</span>${half}</p><dl>${rows
    .map(([label, words, cls]) => `<dt>${label}</dt><dd${cls ? ` class="${cls}"` : ''}>${esc(words)}</dd>`)
    .join('')}</dl>${form}<div class="bmact">${act}</div></div>`;
}

function bambooCard() {
  const said = bambooSaid();
  const asking = bambooUi.plan && bambooAskKinds(said).length > 0; // one select: what is asked for is what is counted
  const kinds = asking ? bambooAskKinds(said) : bambooHeld(said);
  const kind = bambooPlanKind(said);

  const which =
    kinds.length > 1
      ? `<span class="bmsel"><select ${asking ? 'data-askkind aria-label="The kind of time off to ask for"' : 'data-kind aria-label="The balance shown"'}>${kinds.map(entry => `<option value="${esc(entry.id)}"${entry === kind ? ' selected' : ''}>${esc(entry.name)}</option>`).join('')}</select></span>`
      : `<span class="bmkind">${esc(kind?.name || '')}</span>`;

  const head = `<div class="edhd"><b>Time off</b>${which}<span class="edat">${said.busy ? 'asking…' : said.at ? `as of ${esc(whenPast(said.at))}` : ''}<button type="button" class="cib" data-look title="Check again" aria-label="Check again"${said.busy ? ' disabled' : ''}>${ICON.reload}</button></span></div>`;
  const err = bambooUi.err || said.error;
  const lines = said.at ? bambooLines(said) : null;

  return `${head}${err ? `<div class="ederr" role="alert">${esc(err)}</div>` : ''}${bambooUi.done ? `<p class="bmdone">${esc(bambooUi.done)}</p>` : ''}${
    lines
      ? `<p class="bmbig">${esc(lines.big)}</p>${lines.small ? `<p class="bmsmall">${esc(lines.small)}</p>` : ''}`
      : `<p class="bmsmall">${said.busy ? 'Asking BambooHR…' : 'BambooHR has said nothing yet.'}</p>`
  }${bambooUi.plan ? `${bambooCalHtml(said)}${bambooPickHtml(said)}` : bambooComingHtml(said)}<div class="bmfoot">${
    bambooUi.plan
      ? '<button type="button" class="btn" data-plan="off">Done</button>'
      : `<button type="button" class="btn" data-plan="on"${said.at ? '' : ' disabled'}>Plan days off</button>`
  }${bambooUi.plan && bambooUi.from && !asking ? '' : '<button type="button" class="bmlink" data-web>Open BambooHR</button>'}<button type="button" class="cib" data-set title="Settings › BambooHR" aria-label="Settings">${ICON.tune}</button></div>`;
}

function bambooDraw() {
  if (!bambooUi.open) return;
  const box = $('#bamboop');
  const had = box.contains(document.activeElement) ? document.activeElement : null;
  const typing = /** @type {HTMLInputElement | null} */ (had?.id === 'bambooNote' ? had : null);
  const caret = typing && [typing.selectionStart, typing.selectionEnd];

  // the same control by what it does: a redraw leaves the keys where they were
  const same = !had
    ? null
    : had.id === 'bambooNote'
      ? '#bambooNote'
      : [
          'day',
          'row',
          'cancel',
          'month',
          'half',
          'kind',
          'askkind',
          'ask',
          'plan',
          'look',
          'all',
          'clear',
          'web',
          'set',
        ]
          .filter(name => name in had.dataset)
          .map(name => (had.dataset[name] ? `[data-${name}="${CSS.escape(had.dataset[name])}"]` : `[data-${name}]`))[0];

  box.classList.toggle('plan', bambooUi.plan);
  if (!setHtml(box, bambooCard())) return;
  const note = /** @type {HTMLInputElement} */ ($('#bambooNote'));

  if (note) note.value = bambooUi.note;
  bambooPlace();
  if (!had) return;
  const to = (same && box.querySelector(`${same}:not(:disabled)`)) || box;

  to.focus({ preventScroll: true });
  if (caret && to === note) note.setSelectionRange(caret[0], caret[1]);
}

/** Over the bar, beside its segment: read, then written. */
function bambooPlace() {
  const panel = $('#bamboop');
  const rect = $('#sbBamboo')?.getBoundingClientRect();
  const barTop = $('#sbar').getBoundingClientRect().top;
  const width = panel.offsetWidth || 400;
  const left = rect?.width ? Math.max(8, Math.min(rect.left, innerWidth - width - 8)) : innerWidth - width - 8;

  panel.style.left = `${Math.round(left)}px`;
  panel.style.bottom = `${Math.round(innerHeight - barTop + 6)}px`;
  panel.style.maxHeight = `${Math.round(barTop - 14)}px`;
}

/** Said to a screen reader: the card is drawn anew, so its words live beside it. */
const bambooTell = words => {
  $('#bambooSay').textContent = words;
};

/** @param {{ plan?: boolean }} [how] */
function bambooOpen({ plan = false } = {}) {
  const said = bambooSaid();

  if (!said.set || said.refused) return settingsAt('bamboo', '#bambooSessionRow');
  if (bambooUi.open) return plan && !bambooUi.plan ? bambooPlan(true) : undefined;
  barCardsClose('bamboo'); // one card over the bar at a time
  Object.assign(bambooUi, { open: true, err: null, done: null, sure: null, row: null, all: false, plan: false });
  bambooUi.opener = document.activeElement !== document.body ? document.activeElement : null;
  $('#bamboop').hidden = false;
  renderBar();
  if (plan) bambooPlan(true);
  else bambooDraw();
  repostPane(); // the app's pages go down under it, as under a dialog
  if (inApp) post({ type: 'focus' });
  if (!plan) $('#bamboop').focus({ preventScroll: true });
}

function bambooClose(back = false) {
  if (!bambooUi.open) return;
  const had = $('#bamboop').contains(document.activeElement);

  bambooUi.open = false;
  $('#bamboop').hidden = true;
  setHtml($('#bamboop'), '');
  renderBar();
  repostPane();
  if (back && had) ($('#sbBamboo') || bambooUi.opener)?.focus({ preventScroll: true });
  bambooUi.opener = null;
}

/** The calendar up, on the month of the days picked, else this one; or put away, the days picked forgotten. */
function bambooPlan(on) {
  const today = dayKeyOf(Date.now());

  Object.assign(bambooUi, { plan: on, from: null, to: null, half: false, note: '', kind: null, err: null, done: null });
  bambooUi.month = today.slice(0, 7);
  bambooUi.at = today;
  bambooDraw();
  if (on) $('#bamboop [data-day][tabindex="0"]')?.focus({ preventScroll: true });
}

/** The days picked put back, and what was written to go with them. */
function bambooClear() {
  Object.assign(bambooUi, { from: null, to: null, half: false, note: '', err: null });
  bambooDraw();
  $('#bamboop [data-day][tabindex="0"]')?.focus({ preventScroll: true });
}

/** A day pressed: the first, then the last — a day before the first starts again, and so does a third press. */
function bambooPress(date) {
  if (date < dayKeyOf(Date.now()) || date > bambooEnd()) return;
  const { from, to } = bambooUi;

  bambooUi.err = null;
  bambooUi.done = null;
  bambooUi.at = date;

  if (from && !to && date > from) bambooUi.to = date;
  else Object.assign(bambooUi, { from: date, to: null, half: false });
  if (date.slice(0, 7) !== bambooUi.month) bambooUi.month = date.slice(0, 7);
  bambooDraw();
  $(`#bamboop [data-day="${date}"]`)?.focus({ preventScroll: true });
  const pick = bambooPick(bambooSaid());

  bambooTell(
    [
      `${bambooSpan(bambooUi.from, bambooUi.to || bambooUi.from)}, ${pick.work.length ? bambooAmount(pick.count) : 'no working day'}`,
      ...[...document.querySelectorAll('#bamboop .bmpick dd')].map(row => row.textContent),
    ].join('. '),
  );
}

/** The keys moved to another day, its month shown. */
function bambooWalk(date) {
  const today = dayKeyOf(Date.now());

  bambooUi.at = date < today ? today : date > bambooEnd() ? bambooEnd() : date;
  bambooUi.month = bambooUi.at.slice(0, 7);
  bambooDraw();
  $(`#bamboop [data-day="${bambooUi.at}"]`)?.focus({ preventScroll: true });
}

/** The same day of another month, or its last. */
function bambooMonthOn(date, step) {
  const at = bambooAt(date);
  const last = new Date(at.getFullYear(), at.getMonth() + step + 1, 0, 12).getDate();

  return dayKeyOf(new Date(at.getFullYear(), at.getMonth() + step, Math.min(at.getDate(), last), 12).getTime());
}

/** The server's word: the bar, the card, the settings — and the desk's card, whose days it tells of. */
function bambooTake(said) {
  if (said?.n < state.bamboo?.n) return; // asked before what the stream has since said

  // another account's: what was picked, written or pressed once was about the last one's days
  const other = !!state.bamboo?.who && said?.who !== state.bamboo.who;

  if (other) {
    Object.assign(bambooUi, { plan: false, from: null, to: null, half: false, note: '', kind: null });
    Object.assign(bambooUi, { row: null, all: false, sure: null, err: null, done: null });
  }

  state.bamboo = said;
  if (bambooUi.open && (!said?.set || said.refused)) bambooClose();
  renderBar();
  bambooDraw();
  edenDraw();
  if (other) bambooUi.sureGo = null;
  renderBambooSet(other); // theirs, the keys in it or not
}

/** Asked again, days asked for, a request cancelled — the last two real, so the card says what it does while it does it.
 *  The server's answer when it went through, else null. */
async function bambooAct(body, busy) {
  const { who } = bambooSaid();

  Object.assign(bambooUi, { busy, err: null, done: null });
  bambooDraw();
  let ok = null;

  try {
    ok = await api('POST', '/api/bamboo', body);
    bambooTake(ok);
  } catch (error) {
    if (!who || bambooSaid().who === who) bambooUi.err = error.message;
    if (error.body?.bamboo) bambooTake(error.body.bamboo);
    bambooTell(error.message);
  }

  bambooUi.busy = null;
  renderBar();
  bambooDraw();
  return !who || bambooSaid().who === who ? ok : null; // another's card by now: nothing of this is theirs
}

async function bambooSend(kind) {
  const { from, to, note } = bambooUi;
  const { who } = bambooSaid();
  const { work, half } = bambooPick(bambooSaid());
  const unit = bambooSaid().kinds.find(entry => entry.id === kind)?.units;
  const hours = unit === 'hours' && bambooSaid().hours;

  // the days and how much of each, as shown: the server sends these or none
  const days = Object.fromEntries(
    work.map(date => [date, Math.round((hours ? hours[bambooAt(date).getDay()] : 1) * (half ? 0.5 : 1) * 100) / 100]),
  );

  const ok = await bambooAct({ act: 'ask', who, kind, unit, from, to: to || from, days, half, note }, 'ask');

  if (!ok) return;
  const made = ok.requests.find(request => request.id === ok.made);

  bambooPlan(false);

  bambooUi.done = made
    ? `Requested ${bambooSpan(made.start, made.end)}. ${made.status === 'approved' ? 'Approved already.' : 'Awaiting approval.'}`
    : 'Request sent. BambooHR doesn’t list it yet: check again in a moment.';

  bambooTell(bambooUi.done);
  bambooDraw();
}

$('#bamboop').addEventListener('click', event => {
  const button = event.target.closest('button');

  if (!button || button.disabled) return;
  const data = button.dataset;

  if (data.day) return bambooPress(data.day);

  if (data.month) {
    const month = bambooMonthOn(`${bambooUi.month}-01`, Number(data.month));
    const today = dayKeyOf(Date.now());

    bambooUi.month = month.slice(0, 7);
    bambooUi.at = month < today ? today : month;
    return bambooDraw();
  }

  if ('plan' in data) {
    bambooPlan(data.plan === 'on');
    if (data.plan !== 'on') $('#bamboop [data-plan]')?.focus({ preventScroll: true });
    return;
  }

  if ('clear' in data) {
    bambooClear();
    return;
  }

  if (data.half) {
    bambooUi.half = data.half === 'yes';
    return bambooDraw();
  }

  if (data.ask) return bambooSend(data.ask);

  if ('allow' in data) {
    bambooClose();
    return settingsAt('bamboo', '#bambooAskRow');
  }

  if ('web' in data) return openExternal(bambooSaid().url);

  if (data.row) {
    bambooUi.row = bambooUi.row === data.row ? null : data.row;
    bambooUi.sure = null;
    return bambooDraw();
  }

  if ('all' in data) {
    bambooUi.all = true;
    return bambooDraw();
  }

  if ('keepreq' in data) {
    bambooUi.sure = null;
    bambooDraw();
    return $('#bamboop [data-cancel]')?.focus({ preventScroll: true });
  }

  if (data.cancel) {
    // pressed once it asks, with a way out beside it: an approved day given up may not be approved again
    if (bambooUi.sure !== data.cancel) {
      bambooUi.sure = data.cancel;
      bambooDraw();
      const request = bambooSaid().requests?.find(entry => entry.id === data.cancel);

      if (request) bambooTell(bambooCancelAsks(request));
      return $('#bamboop [data-keepreq]')?.focus({ preventScroll: true });
    }

    const request = bambooSaid().requests?.find(entry => entry.id === data.cancel);

    bambooUi.sure = null;
    return bambooAct({ act: 'cancel', who: bambooSaid().who, id: data.cancel }, data.cancel).then(ok => {
      if (!ok || !request) return;
      bambooUi.done = `${bambooSpan(request.start, request.end)} cancelled.`;
      bambooUi.row = null;
      bambooTell(bambooUi.done);
      bambooDraw();
    });
  }

  if ('look' in data) return bambooAct({ act: 'look' }, 'look');

  if ('set' in data) {
    bambooClose();
    settingsAt('bamboo');
  }
});

$('#bamboop').addEventListener('input', event => {
  if (event.target.id === 'bambooNote') bambooUi.note = event.target.value;
});

$('#bamboop').addEventListener('change', event => {
  if (event.target.matches('[data-kind]')) bambooPut({ kind: event.target.value }, event.target);

  if (event.target.matches('[data-askkind]')) {
    bambooUi.kind = event.target.value;
    bambooDraw();
  }
});

// the calendar's keys: a day, a week, a month; and the arrows between a whole day and half
$('#bamboop').addEventListener('keydown', event => {
  if (event.target.closest?.('[data-half]') && event.key.startsWith('Arrow')) {
    event.preventDefault();
    bambooUi.half = !bambooUi.half;
    bambooDraw();
    return $(`#bamboop [data-half="${bambooUi.half ? 'yes' : 'no'}"]`)?.focus({ preventScroll: true });
  }

  const day = event.target.closest?.('[data-day]');

  if (!day || event.altKey || event.metaKey || event.ctrlKey) return;
  const date = day.dataset.day;
  const weekday = (bambooAt(date).getDay() + 6) % 7;

  const to = {
    ArrowLeft: () => bambooNext(date, -1),
    ArrowRight: () => bambooNext(date, 1),
    ArrowUp: () => bambooNext(date, -7),
    ArrowDown: () => bambooNext(date, 7),
    Home: () => bambooNext(date, -weekday),
    End: () => bambooNext(date, 6 - weekday),
    PageUp: () => bambooMonthOn(date, -1),
    PageDown: () => bambooMonthOn(date, 1),
  }[event.key];

  if (!to) return;
  event.preventDefault();
  bambooWalk(to());
});

barCard('bamboo', bambooClose, ['bamboop', 'sbBamboo']);

document.addEventListener('click', event => {
  const path = event.composedPath();

  if (path.some(el => el instanceof Element && el.id === 'sbBamboo')) {
    if (bambooUi.open) bambooClose(true);
    else bambooOpen();
    return;
  }

  if (bambooUi.open && !path.some(el => el instanceof Element && ['bamboop', 'ctxm'].includes(el.id))) bambooClose();
});

// esc, before the board's own: the days picked first, then the card
addEventListener(
  'keydown',
  event => {
    if (event.key !== 'Escape' || !bambooUi.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();

    if (bambooUi.plan && bambooUi.from) {
      return bambooClear();
    }

    bambooClose(true);
  },
  true,
);

addEventListener('resize', () => bambooUi.open && bambooPlace());

/** An answer to a request, or the balance reminder: a notification of the page's own where the server sends none, a
 *  click opening the card. */
function bambooAlert(alert) {
  if (document.visibilityState === 'visible' && document.hasFocus()) chime('reply');

  if (inApp) {
    post({
      type: 'alert',
      kind: 'bamboo',
      heading: alert.heading || 'Time off',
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

  const notification = new Notification(alert.heading || 'Time off', {
    body: `${alert.title}\n${alert.snippet || ''}`,
    tag: 'bamboo',
  });

  notification.onclick = () => {
    window.focus();
    bambooOpen();
    notification.close();
  };
}

// ---- Settings › BambooHR --------------------------------------------------------------------------------------------

function bambooSetHtml() {
  const said = bambooSaid();
  const config = state.config.bamboo || {};
  const on = said.set && !said.refused;

  const group = (title, kw, rows, foot) =>
    `<section class="sgrp" data-kw="${kw}">${title ? `<h6 class="sgh">${title}</h6>` : ''}<div class="slist">${rows}</div>${foot ? `<p class="sgf">${foot}</p>` : ''}</section>`;

  const flip = (id, label, small, checked, kw, off = '') =>
    `<div class="srow set${off ? ' off' : ''}" id="${id}Row" data-kw="bamboohr ${kw}"><label class="sl" for="${id}"><b>${label}</b><small>${off || small}</small></label><input type="checkbox" class="sw" role="switch" id="${id}"${checked ? ' checked' : ''}${off ? ' disabled' : ''}></div>`;

  const outBtn = '<button type="button" class="btn danger" data-bamboo="out">Sign out</button>';

  const session = on
    ? `<div class="srow set bmin" id="bambooSessionRow" data-kw="bamboohr session connect sign in account"><i class="edmark" role="img" aria-label="done">✓</i><span class="sl"><b>Connected</b><small>${said.name ? `as ${esc(said.name)} · ` : ''}${esc(said.company)}.bamboohr.com</small></span>${outBtn}</div>`
    : `<div class="srow set" id="bambooSessionRow" data-kw="bamboohr company address"><label class="sl" for="bambooCompany"><b>Company</b><small>Its address at BambooHR</small></label><span class="bmco"><input type="text" id="bambooCompany" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="acme" value="${esc(said.company || '')}"><span>.bamboohr.com</span></span></div><div class="srow set" data-kw="bamboohr session cookie connect sign in"><label class="sl" for="bambooCookie"><b>Session</b><small>${said.refused ? '<span class="serr">BambooHR signed the board out: paste a new session</span>' : said.half ? 'One is kept already: the company is all that is missing' : 'The Cookie line of your own sign-in'}</small></label><span class="bmkey"><input type="password" id="bambooCookie" autocomplete="off" spellcheck="false" aria-label="Your BambooHR session"><button type="button" class="btn" data-bamboo="save">Connect</button>${said.refused ? outBtn : ''}</span></div>`;

  const how =
    'Signed in to BambooHR in your browser: press F12 › Network, reload the page, click the first request, and under Request Headers copy the whole value of Cookie. It is kept in the board’s state folder, readable by you alone, and goes to your company’s address only. When BambooHR signs it out, paste a new one.';

  if (!on) return group('', 'bamboohr time off vacation holiday', session, how);
  const held = bambooHeld(said);
  const shown = config.on !== false;

  const kind = `<div class="srow set${held.length < 2 ? ' off' : ''}" id="bambooKindRow" data-kw="bamboohr balance kind vacation type"><label class="sl" for="bambooKind"><b>Balance to show</b><small>${held.length ? (held.length < 2 ? `${esc(held[0].name)}, the only one that counts down` : 'On the bar and the card') : 'BambooHR does not show you your balances'}</small></label>${held.length > 1 ? `<span class="ssel"><select id="bambooKind">${held.map(entry => `<option value="${esc(entry.id)}"${entry.id === said.kind ? ' selected' : ''}>${esc(entry.name)}</option>`).join('')}</select></span>` : ''}</div>`;

  const [month, day] = (config.check || '12-01').split('-').map(Number);

  const months = Array.from({ length: 12 }, (_, at) =>
    new Date(2026, at, 1, 12).toLocaleDateString('en-GB', { month: 'long' }),
  );

  const check = `<div class="srow set" id="bambooCheckRow" data-kw="bamboohr remind balance carry over expire year end"><label class="sl" for="bambooCheckOn"><b>Remind me to check my balance</b><small>Once a year, from this day. BambooHR does not tell the board what carries over</small></label><span class="bmcheck"><input type="checkbox" class="sw" role="switch" id="bambooCheckOn"${config.check ? ' checked' : ''}><input type="number" id="bambooCheckDay" min="1" max="31" value="${day}" aria-label="Day"${config.check ? '' : ' disabled'}><span class="ssel"><select id="bambooCheckMonth" aria-label="Month"${config.check ? '' : ' disabled'}>${months.map((name, at) => `<option value="${at + 1}"${at + 1 === month ? ' selected' : ''}>${name}</option>`).join('')}</select></span></span></div>`;

  const eden = edenSaid().set ? '' : 'Connect Eden first, in Settings › Eden';
  const skip = config.skip !== false;
  const rule = bambooRule();
  const why = eden || (skip ? '' : 'With days off skipped');
  // not yours to say till both have said who you are, and of the same days off
  const whose = !!said.who && !!edenSaid().who && edenSaid().auto?.who === said.who;

  const desks = `<div class="srow set${why ? ' off' : ''}" id="bambooDesksRow" data-kw="bamboohr eden desk booked let go cancel keep"><span class="sl" id="slBambooDesks"><b>Desks already booked</b><small>${why || (rule === 'go' && edenSaid().auto?.frees === 'wait' ? 'None is let go till BambooHR says who you are again' : rule === 'go' ? 'Let go in Eden as soon as a day off is approved. You may not get them back' : rule === 'keep' ? 'Kept, and nothing is asked' : 'The desk’s card asks, once a day off is approved')}</small></span><span class="sseg" role="radiogroup" aria-labelledby="slBambooDesks">${[
    ['ask', 'Ask me'],
    ['go', 'Let them go'],
    ['keep', 'Keep them'],
  ]
    .map(
      ([value, words]) =>
        `<button type="button" role="radio" data-desks="${value}" aria-checked="${rule === value}"${why || (value === 'go' && !whose) ? ' disabled' : ''}>${words}</button>`,
    )
    .join('')}</span></div>`;

  // letting desks go by itself is said yes to first: it takes in the ones booked already
  const sureGo =
    bambooUi.sureGo && !why
      ? `<div class="srow set" id="bambooGoRow" role="alert"><span class="sl"><b>Let desks go automatically?</b><small>This includes desks already booked on approved days off. You may not get them back</small></span><span class="bmcheck"><button type="button" class="btn" data-go="no">Keep asking</button><button type="button" class="btn danger" data-go="yes">Let desks go</button></span></div>`
      : '';

  return (
    group('', 'bamboohr time off vacation holiday', session) +
    group(
      'Time off',
      'bamboohr bar balance reminder notify',
      flip('bambooOn', 'On the bar', 'What is left, and when you are next off', shown, 'bar show') +
        kind +
        check +
        flip(
          'bambooAlerts',
          'Tell me when a request is answered',
          'A notification: the days and the answer, nothing else',
          config.alerts !== false,
          'notify notification approved denied',
        ),
    ) +
    group(
      'Your desk',
      'bamboohr eden desk day off holiday',
      flip(
        'bambooSkip',
        'No desk on a day off',
        'An approved day is never booked, watched or reminded of. Half a day keeps its desk',
        skip,
        'eden desk skip',
        eden,
      ) +
        desks +
        sureGo +
        flip(
          'bambooHolidays',
          'Nor on a company holiday',
          said.country
            ? `The ones for ${esc(said.country)}, and for everyone, in BambooHR’s calendar`
            : 'The ones in BambooHR’s calendar',
          config.holidays !== false,
          'eden desk holiday public',
          eden,
        ),
      'Your own “Not going” stays as it is, whatever BambooHR says. A day off you cancel is yours to book again.',
    ) +
    group(
      'Asking',
      'bamboohr request cancel approve colleagues',
      flip(
        'bambooAsk',
        'Ask for and cancel days here',
        'Each one is a real request in BambooHR, sent when you press it',
        config.ask === true,
        'request ask cancel approval',
      ) +
        flip(
          'bambooOut',
          'Show who else is out',
          'On the days you pick: the colleagues BambooHR shows you',
          config.out !== false,
          'colleagues team out',
        ),
    )
  );
}

function renderBambooSet(force = false) {
  drawSetup($('#bambooSet'), bambooSetHtml(), force);
}

function loadBambooSet() {
  api('GET', '/api/bamboo').then(bambooTake, () => {});
}

/** What becomes of a desk booked on a day off. `go` said for someone else is not on for you (the board asks), whatever
 *  the setup still says. */
function bambooRule() {
  const said = state.config.bamboo?.desks || 'ask';
  const auto = edenSaid().auto;

  return said === 'go' && auto && !auto.frees ? 'ask' : said;
}

/** Whose desks and whose days off the settings show: the employee is BambooHR's own word, not Eden's copy of it. */
const bambooWhose = () => ({ who: edenSaid().who ?? null, away: bambooSaid().who ?? null });

/** Settings of BambooHR's changed, `undefined` for the default: those alone, as the server has the rest. */
const bambooPut = (patch, anchor, whose = bambooWhose()) =>
  putConfig(
    {
      bambooSet: Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? null])),
      ...whose,
    },
    anchor,
  );

$('#bambooSet').addEventListener('focusout', event => {
  if ($('#bambooSet')._stale && !$('#bambooSet').contains(event.relatedTarget)) renderBambooSet();
});

$('#bambooSet').addEventListener('keydown', event => {
  if (event.key === 'Enter' && ['bambooCookie', 'bambooCompany'].includes(event.target.id)) {
    $('#bambooSet [data-bamboo="save"]')?.click();
  }
});

$('#bambooSet').addEventListener('change', async event => {
  const field = event.target;

  const unless = {
    bambooOn: 'on',
    bambooAlerts: 'alerts',
    bambooSkip: 'skip',
    bambooHolidays: 'holidays',
    bambooOut: 'out',
  }[field.id];

  if (unless) {
    await bambooPut({ [unless]: field.checked ? undefined : false }, field);
    renderBambooSet(true);
    return $(`#${field.id}`)?.focus();
  }

  if (field.id === 'bambooAsk') return bambooPut({ ask: field.checked || undefined }, field);
  if (field.id === 'bambooKind') return bambooPut({ kind: field.value }, field);

  if (['bambooCheckOn', 'bambooCheckDay', 'bambooCheckMonth'].includes(field.id)) {
    const month = Number($('#bambooCheckMonth').value);
    const day = Math.min(Number($('#bambooCheckDay').value) || 1, new Date(2026, month, 0).getDate());

    const check = $('#bambooCheckOn').checked
      ? `${String(month).padStart(2, '0')}-${String(Math.max(1, day)).padStart(2, '0')}`
      : undefined;

    await bambooPut({ check }, field);
    renderBambooSet(true);
    return $(`#${field.id}`)?.focus();
  }
});

$('#bambooSet').addEventListener('click', async event => {
  const rule = event.target.closest('[data-desks]');

  if (rule?.dataset.desks === 'go') {
    if (rule.disabled || bambooRule() === 'go') return; // on already
    bambooUi.sureGo = bambooWhose(); // whose desks, on whose days off: the second press is about those
    renderBambooSet(true);
    return $('#bambooSet [data-go="no"]')?.focus();
  }

  const go = event.target.closest('[data-go]');

  if (go) {
    const whose = bambooUi.sureGo;

    if (go.dataset.go === 'yes' && whose) {
      await bambooPut({ desks: 'go' }, go, whose);
      await api('GET', '/api/eden').then(edenTake, () => {}); // whose word it is now: the row below says so
    }

    bambooUi.sureGo = null;
    renderBambooSet(true);
    return $('#bambooSet [data-desks][aria-checked="true"]')?.focus();
  }

  if (rule && !rule.disabled) {
    bambooUi.sureGo = null;
    await bambooPut({ desks: rule.dataset.desks === 'ask' ? undefined : rule.dataset.desks }, rule);
    renderBambooSet(true);
    return $(`#bambooSet [data-desks="${rule.dataset.desks}"]`)?.focus();
  }

  const button = event.target.closest('[data-bamboo]');

  if (!button) return;

  if (button.dataset.bamboo === 'out') {
    try {
      bambooTake(await api('DELETE', '/api/bamboo/session'));
      renderBambooSet(true);
    } catch (error) {
      note(button, error.message, true);
    }

    return;
  }

  const company = $('#bambooCompany').value.trim();
  const cookie = $('#bambooCookie').value.trim();

  if (!company) return note(button, 'Your company’s address first', true);
  if (!cookie && !bambooSaid().half) return note(button, 'Paste the session first', true);
  button.disabled = true;

  try {
    bambooTake(await api('PUT', '/api/bamboo/session', { company, cookie }));
    document.querySelectorAll('#settings .note').forEach(stale => stale.remove()); // the last session's refusal
    renderBambooSet(true);
  } catch (error) {
    if (error.body?.set != null) bambooTake(error.body);
    renderBambooSet(true);
    note($('#bambooSet [data-bamboo="save"]') || $('#bambooSet'), error.message, true);
  }
});
