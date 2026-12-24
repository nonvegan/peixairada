// ---- plan usage: the status bar's pies and their rows ------------------------------------
// What `/usage` shows, always in view (2026-09-24; under the chat list until the status bar had it). Asked for on load, at
// the interval Settings › Usage says while the page is in view (2 minutes unless another, 2026-12-01) — the server keeps
// an answer as long, so any number of pages cost one call an interval at most —, as soon as a window's reset has passed,
// and on the way back to a hidden page.
// A failure keeps the last numbers, dimmed, the error on hover; with no numbers yet it is a sentence, not a blank:
// the first ask on a Mac is a keychain prompt, and an API-key login has none. Failures back off (twice as long
// each, to half an hour), so a keychain prompt you refused is not put back up every two minutes. USAGE=off on the
// server hides the bar's segment.
// how often (2026-12-01): the server's setting, Settings › Usage — the server keeps an answer as long, for every page
const uEvery = () => (state.usagePoll === 60 ? 'hour' : `${state.usagePoll || 2} min`);

const usageEveryMs = () => (state.usagePoll || 2) * 60e3;
const usage = { data: null, err: '', retryAt: null, off: false, at: 0, busy: false, refreshing: false };

// A reset to the minute (2026-12-01): the endpoint gives a window's reset a fraction of a second either side of the
// hour — 21:59:59.930 in one answer, 22:00:00.232 in the next —, which cut to the minute read 21:59 where Claude says
// 10:00 PM. To the nearest minute, as Claude has it, as the page takes each answer (`uTidy`) and a past window; the
// server and the samples keep what was given.
const uMinute = at => Math.round(new Date(at).getTime() / 60e3) * 60e3;
const uMinuteIso = at => (at && Number.isFinite(uMinute(at)) ? new Date(uMinute(at)).toISOString() : at);

const uTidy = win => ({
  ...win,
  ...(win.resetsAt ? { resetsAt: uMinuteIso(win.resetsAt) } : {}),
  ...(win.startsAt ? { startsAt: uMinuteIso(win.startsAt) } : {}),
});

// Each window's name on the bar, spelled (2026-12-14, the proposal's named windows; a letter each before — 5H, W, F, $):
// the session's length, the week, a model's own week by the model's name (Fable), a cap in money by what it is, any
// other by its label's last word.
const U_BAR_NAME = { five_hour: '5h', seven_day: 'week', extra_usage: 'extra' };

const uBarName = win =>
  U_BAR_NAME[win.key] ||
  (/^spend:/.test(win.key || '') ? 'spend' : String(win.label).split(' · ').pop().trim() || 'usage');

/** An amount in the window's currency — whole units from 100 up, cents under. */
const uMoney = (amount, cur = 'USD', whole = amount >= 100) => {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: cur,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount} ${cur}`;
  }
};

const uSpent = win =>
  win.limit != null
    ? `${win.used != null ? `${uMoney(win.used, win.currency)} of ` : ''}${uMoney(win.limit, win.currency)}`
    : '';

// a credit grant runs out rather than resets — and says no time; a cap in money says its amounts whether or not
// — but a session or a week with no reset is one not started (2026-12-02, the review: an idle session's resets_at is null)
const uNamed = win => /^(five_hour|seven_day)/.test(win.key || '');
const uGrant = win => !win.resetsAt && win.limit == null && !uNamed(win);

// Orange for what is spent, red once a window is nearly gone (2026-09-24 — it was green, amber from 70 %, red from 90
// %; amber under orange would have read as a step down).
// The usage's colour steps (2026-12-02, one table): the spend's orange, red from 90 % (2026-12-19; the ink and a ! from
// 2026-11-01). A row's bar and a meter by their percent, the graph's line by each its height.
/** @type {[number, string][]} from what percent, the colour */
const U_STEPS = [
  [0, 'var(--spend)'],
  [90, 'var(--needs)'],
];

const uColor = percent => (U_STEPS.filter(([from]) => percent >= from).at(-1) || U_STEPS[0])[1];

// The same day a month before, or the month's last when it has no such day: a cap resetting on 31 March began on 28
// February, not 3 March (2026-12-01, the review — setUTCMonth alone runs over into the next month).
const uMonthBefore = ms => {
  const at = new Date(ms);
  const day = at.getUTCDate();

  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() - 1);
  at.setUTCDate(Math.min(day, new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate()));
  return at.getTime();
};

// How far through its window the clock is, 0–1 — for the windows whose length is known; a credit grant has none. A
// month is the calendar month before its reset.
const uSpan = (key, win = {}) =>
  key === 'five_hour'
    ? 5 * 3600e3
    : /^seven_day|^limits:weekly/.test(key) || win.period === 'weekly'
      ? 7 * 86400e3
      : win.period === 'daily'
        ? 86400e3
        : win.period === 'monthly' && win.resetsAt
          ? (resetAt => resetAt - uMonthBefore(resetAt))(new Date(win.resetsAt).getTime())
          : 0;

const uPace = win => {
  // from the window's own start (2026-12-02): the server's startsAt where it says one, as the graph's, else its reset
  // less its length — a month's start counted back from its reset was a day off a month of another length
  const start = uStart(win);
  const end = win.resetsAt ? new Date(win.resetsAt).getTime() : 0;

  if (!start || !end || end <= start) return null;
  const gone = (Date.now() - start) / (end - start);

  return gone >= 0 && gone <= 1 ? gone : null;
};

/** When a window began: the week's from the answer (seven_day_breakdown), else its reset less its length. */
const uStart = win => {
  const len = uSpan(win.key, win);
  const said = Date.parse(win.startsAt);

  return Number.isFinite(said) ? said : len && win.resetsAt ? new Date(win.resetsAt).getTime() - len : null;
};

const untilReset = iso => {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));

  return minutes >= 1440
    ? `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`
    : minutes >= 60
      ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
      : `${minutes}m`;
};

const uTip = win => {
  const gone = uPace(win);

  return `${win.label}: ${win.percent}% used${win.limit != null ? ` — ${uSpent(win)}` : ''}${uLeftOn(win) ? ` · ${uLeft()} of those bought` : ''}${win.off ? ' · off now' : ''}${gone != null ? ` · even pace ${Math.round(gone * 100)}% by now` : ''}${win.resetsAt ? ` · resets ${whenSay(win.resetsAt)}` : ''}`;
};

// ---- the bar's meters and the panel (2026-11-29): every number the endpoint's or the clock's ---------------------------
// The bar (2026-12-14): a meter per window, each named (`usageSeg`; the session a pie inside the fullest other window's
// ring, their two numbers after it, on a plan with no model's own week, from 2026-11-29). The panel (round one's B1):
// what is so, said first — a limit reached and when it is back, else the window furthest ahead of its clock, else the
// one in force —, a row per window, the window's polled samples against its clock, the week by product, this machine's
// chats' token counts by project, the usage credits. Nothing is forecast: "ahead of pace" is used past an even pace —
// where a window would be now, spent evenly: the share of its time gone, as a share of the limit (each row's "even
// pace", its bar's tick, the graph's diagonal) —, both known now.

/** The bar's segment: a meter per window — its name, a pie, its percent —, the session first; a credit grant, which
 *  runs out rather than resets, in the tooltip. Every plan alike (2026-12-14): a glyph's two numbers said neither which
 *  window was which nor a model's own week. */
function usageSeg(ws) {
  return [...ws]
    .filter(win => !uGrant(win))
    .sort((one, two) => +(two.key === 'five_hour') - +(one.key === 'five_hour'))
    .map(win =>
      sbMeter(
        uBarName(win),
        win.percent,
        `${win.percent}%`,
        uColor(win.percent),
        uTip(win),
        `${rn(`bu:${win.key}`, win.percent)}%`,
      ),
    )
    .join('')
    .concat(uRzMark(ws));
}

const uWhenAt = ts => {
  const said = whenSay(uMinute(ts)); // a stopped card's "back at" too: the polled window's reset, as given

  return /^\d/.test(said) ? `at ${said}` : said;
};

const uCap = text => text.charAt(0).toUpperCase() + text.slice(1);

const uName = win =>
  win.key === 'five_hour'
    ? 'the session'
    : win.key === 'seven_day'
      ? 'the week'
      : win.period === 'monthly'
        ? 'this month'
        : win.period === 'daily'
          ? 'today'
          : win.period === 'weekly'
            ? 'this week'
            : win.label.replace(/^week · (.+)$/, '$1’s week');

const uLimitName = win =>
  win.key === 'five_hour'
    ? 'session limit'
    : win.key === 'seven_day'
      ? 'week limit'
      : win.limit != null
        ? 'spend cap'
        : `${win.label.replace(/^week · (.+)$/, '$1’s week')} limit`;

/** What is so, in a sentence: a limit reached, else the window furthest ahead of its clock, else the one in force. Usage
 *  credits that are off (2026-12-07) keep their row till the month is over, and are what is so only with no other
 *  window: the session and the week are what Claude goes by. */
function uVerdict(ws) {
  const on = ws.filter(win => !win.off);
  const timed = (on.length ? on : ws).filter(win => uPace(win) != null);

  if (!timed.length) return null;
  const full = timed.find(win => win.percent >= 100);

  if (full) {
    return {
      kind: 'out',
      win: full,
      head: `${uCap(uLimitName(full))} reached.`,
      say: `Back ${uWhenAt(full.resetsAt)}.`,
    };
  }

  const lead = win => win.percent - uPace(win) * 100;
  const ahead = timed.filter(win => lead(win) > 0).sort((one, two) => lead(two) - lead(one))[0];
  const win = ahead || timed.find(found => found.active) || [...timed].sort((one, two) => two.percent - one.percent)[0];

  return {
    kind: ahead ? 'ahead' : 'pace',
    win,
    head: ahead ? 'Ahead of pace.' : 'On pace.',
    say:
      win.limit != null && win.used != null
        ? `${uCap(uName(win))} is at ${uMoney(win.used, win.currency)} of ${uMoney(win.limit, win.currency)}. It resets ${uWhenAt(win.resetsAt)}.`
        : `${uCap(uName(win))} is at ${win.percent}%. It resets ${uWhenAt(win.resetsAt)}.`, // its even pace the rows' (2026-12-01)
  };
}

/** A row's reset: when, and in how long. A week off or more, the day and the days alone (2026-12-06): a month's cap has its
 *  dollars before it, and with the hours the line broke in two; the tooltip has the time. No year: a reset is at most a
 *  month off, and with it the line broke in two again beside its even pace. */
const uResets = iso => {
  const days = Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000);

  return days >= 7
    ? `resets ${fmtDate(new Date(iso), true)} · in ${days}d`
    : `resets ${whenSay(iso)} · in ${untilReset(iso)}`;
};

const uRow = win => {
  const gone = uPace(win);

  return `<div class="uw" title="${esc(uTip(win))}"><div class="l1"><span class="n">${esc(uLeftOn(win) ? `usage credits · ${uLeft()}` : win.label)}</span><span class="p">${win.percent}%</span></div><span class="ubar"><i style="width:${Math.min(100, win.percent)}%;--u:${uColor(win.percent)}"></i>${gone != null ? `<b style="left:${(gone * 100).toFixed(1)}%"></b>` : ''}</span><div class="l3"><span>${win.limit != null ? `${esc(uSpent(win))} · ` : ''}${win.resetsAt ? esc(uResets(win.resetsAt)) : uNamed(win) ? 'not started' : 'runs out, no reset'}</span><span>${gone != null ? `<i class="upk"></i>even pace <span class="upn">${Math.round(gone * 100)}%</span>` : ''}</span></div></div>`;
};

/** A round top for a graph: 1, 2 or 5 of a power of ten, at or over `most`. */
const uRound = most => {
  const step = 10 ** Math.floor(Math.log10(most));

  return [1, 2, 5, 10].map(times => times * step).find(top => top >= most);
};

/** A window's view, yours (2026-12-02): its time — `far`, from its start to now, or `whole`, to its reset — and its
 *  height — `fit` to what is drawn, or to its cap; each window kind's own (prefs.usageView), kept past the panel. */
const uView = key => prefs.usageView?.[key] || {};

/** A view flipped by its click and kept: the time so far or whole; the height the other way from how it is drawn. */
function uFlip(what) {
  const key = uGraphs.viewKey;

  if (!key) return;
  const view = { ...uView(key) };

  if (what === 'span') view.span = uGraphs.far ? 'whole' : 'far';
  else view.fit = !uGraphs.fit;
  prefs.usageView = { ...prefs.usageView, [key]: view };
  savePrefs();
}

/** The whole of a window, said: its period's word. */
const uWhole = win =>
  `whole ${win.key === 'five_hour' ? 'session' : win.period === 'monthly' ? 'month' : win.period === 'daily' ? 'day' : 'week'}`;

/** A window's polled samples against its clock: the even pace a diagonal, a gap in the polling a gap in the line. Its
 *  view (2026-12-02, `uView`): a window in force with a pace is drawn so far — its start to now — unless you chose its
 *  whole; the height fitted to what is drawn — the polls, the pace where the clock stands — so far or with no pace, to
 *  the cap for a whole window, unless you chose. `live`: the window in force, not one over. */
function uGraph(win, points = [], { live = false } = {}) {
  // a window with no reset given (extra usage with no spend row) runs from its first poll to now, no pace to keep
  const ends = !!win.resetsAt;
  const start = ends ? uStart(win) : points[0]?.[0];
  const reset = ends ? new Date(win.resetsAt).getTime() : Date.now();
  const view = uView(win.key);
  const last = points.at(-1);
  const far = ends && live && view.span !== 'whole' && start < Date.now() && Date.now() < reset;
  const end = far ? Math.min(reset, Math.max(Date.now(), last?.[0] ?? 0)) : reset;
  // so far, the time from the first poll (2026-12-02): 22 minutes polled of a month's first day and a half were a dot at
  // the right edge — a twentieth of room before it, ten minutes at the least, never before the window's start
  const first = points.find(point => point[0] >= start)?.[0];

  const from =
    far && first > start ? Math.max(start, Math.min(first - 0.05 * (end - first), end - 10 * 60_000)) : start;

  Object.assign(uGraphs, { pts: [], viewKey: win.key, far, paced: ends && live, fit: false });
  if (!start || !end || end <= start) return '';
  const [x0, x1, y0, y1] = [4, 316, 8, 84];
  const xAt = ts => x0 + ((Math.min(Math.max(ts, from), end) - from) / (end - from)) * (x1 - x0);
  const pace = ts => ((Math.min(Math.max(ts, start), reset) - start) / (reset - start)) * 100;
  // a cap in money (2026-12-01): a point's height its dollars of its cap, as the answer gave them, else its percent
  const share = point => (point[4] && point[3] != null ? (point[3] / point[4]) * 100 : point[1]); // a grant with no spend: its percent
  const money = win.limit != null || points.some(point => point[4] != null);
  const cap = last?.[4] ?? win.limit;
  // The height (2026-12-01): $2.85 of a $500 cap was a line on the floor. Fitted, the top is a round number over what
  // is drawn — the polls, and the pace where the clock stands —, a tenth's room above it, from 0; plain, the cap. A
  // percent of the cap in what the graph says: dollars, else points.
  const unit = money && cap ? cap / 100 : 1;
  const paceNow = ends ? pace(Math.min(Date.now(), end)) : 0;
  const most = Math.max(0, paceNow, ...points.map(share).filter(Number.isFinite)) * unit;
  const round = most > 0 ? uRound(most * 1.1) : null;
  const fitTop = round != null && round / unit < 100 ? round / unit : 100;
  const fit = view.fit ?? (far || !ends);
  const top = fit ? fitTop : 100;
  const yAt = pct => y1 - (Math.min(Math.max(pct, 0), top) / top) * (y1 - y0);
  const fitSaid = fitTop < 100 ? (money ? uMoney(round, win.currency, Number.isInteger(round)) : `${round}%`) : null;
  const topSaid = top < 100 ? fitSaid : null;
  const plainSaid = money && cap != null ? `${uMoney(cap, win.currency)} cap` : '100%';
  const num = value => +value.toFixed(1);

  uGraphs.fit = fit;
  let line = '';
  let gaps = ''; // a gap in the polls dotted from the poll before it to the one after (2026-12-01): no value claimed
  const dots = [];

  points.forEach((point, index) => {
    const next = points[index + 1];

    line += `${point[2] && index ? 'L' : 'M'}${xAt(point[0]).toFixed(1)} ${yAt(share(point)).toFixed(1)}`;
    if (!(point[2] && index) && !next?.[2]) dots.push(point); // a poll joined to nothing: a dot, not a line

    if (index && !point[2]) {
      const before = points[index - 1];

      gaps += `M${xAt(before[0]).toFixed(1)} ${yAt(share(before)).toFixed(1)}L${xAt(point[0]).toFixed(1)} ${yAt(share(point)).toFixed(1)}`;
    }
  });

  // before the first poll (2026-12-02): the window began at 0, so a gap from there to it, dotted as one — so far, from
  // where that line crosses the axis' left end
  const head = points[0];
  const fromZero = ends && head && head[0] > start && Number.isFinite(share(head));
  // the start itself a point, 0, hovered as the polls are — where the axis reaches it
  const zero = fromZero && from === start;
  const zeroSaid = money ? uMoney(0, win.currency, true) : '0%';

  // how high the line starts at the left edge, for the floor's word (2026-12-02): the lead-in's start, else the first poll's
  let leftY = head && xAt(head[0]) < x0 + 16 ? yAt(share(head)) : y0;

  if (fromZero) {
    const atFrom = (share(head) * (from - start)) / (head[0] - start);

    leftY = yAt(atFrom);

    gaps = `M${x0} ${yAt(atFrom).toFixed(1)}L${xAt(head[0]).toFixed(1)} ${yAt(share(head)).toFixed(1)}${gaps}`;
  }

  const now = Math.round(xAt(Date.now())); // a whole pixel: the panel's markup moves only when the line does
  // the line's colour by its height, as a row's bar by its percent (2026-12-02): a gradient up the graph, stepping where
  // each step's height is, so a week that went past 90 % is orange to there and red after; a dot, its own
  const ink = point => `--u:${uColor(share(point))}`;
  const steps = U_STEPS.map(([from]) => from).filter(from => from > 0 && from < top);
  const stop = (at, percent) => `<stop offset="${at}" style="stop-color:${uColor(percent)}"/>`;

  const stops = `${stop(0, top)}${steps
    .sort((one, two) => two - one)
    .map(from => `${stop((1 - from / top).toFixed(4), from)}${stop((1 - from / top).toFixed(4), from - 1e-3)}`)
    .join('')}${stop(1, 0)}`;

  const inkDefs = `<defs><linearGradient id="ugk" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y0}" y2="${y1}">${stops}</linearGradient></defs>`;

  // each poll where it is drawn, for the pointer to find (`uHover`): its time and its number, as polled; `run` the end
  // of a run of polls alike, whose polls between were not kept (2026-12-01): each read the same
  const alike = (one, two) => one[1] === two[1] && one[3] === two[3] && one[4] === two[4];

  Object.assign(uGraphs, {
    pts: (zero
      ? [{ x: x0, y: y1, at: start, said: `${zeroSaid}, its start`, run: false, ink: `--u:${uColor(0)}` }]
      : []
    ).concat(
      points.map((point, index) => ({
        x: xAt(point[0]),
        y: yAt(share(point)),
        at: point[0],
        said: money && point[3] != null ? uMoney(point[3], win.currency) : `${point[1]}%`,
        run: !!(index && point[2] && alike(points[index - 1], point)),
        ink: ink(point),
      })),
    ),
    ys: [y0, y1],
  });

  const say = ts =>
    win.key === 'five_hour'
      ? hhmm(ts)
      : win.period === 'monthly'
        ? `${fmtDate(new Date(ts))}`
        : `${WD3[new Date(ts).getDay()]} ${hhmm(ts)}`;

  // the axis' left end: the window's start, else the poll it starts at — a time, today's bare
  const sayFrom = ts =>
    ts === start ? say(ts) : dayOf(ts) === 'Today' ? hhmm(ts) : `${WD3[new Date(ts).getDay()]} ${hhmm(ts)}`;

  // the even pace from the start: to its reset's corner, to where it leaves the top, or to the right edge so far; its
  // word in the corner when it runs corner to corner, else beside its line
  let even = '';

  if (ends) {
    const lineEnd = Math.min(end, start + (top / 100) * (reset - start));
    const corner = lineEnd >= reset && top === 100;
    const at = from + 0.62 * (lineEnd - from);
    // its word on the side of the line the usage is not (2026-12-02): below when the polls run above it there
    const near = points.findLast(point => point[0] <= at) || head;
    const under = !!near && share(near) >= pace(at) && yAt(pace(at)) + 10 <= y1 - 2;
    const evenY = yAt(pace(at)) + (under ? 10 : -5);

    even = `<line x1="${x0}" y1="${num(yAt(pace(from)))}" x2="${num(xAt(lineEnd))}" y2="${num(yAt(pace(lineEnd)))}" class="even"/>${corner ? `<text x="${x1}" y="${y0 - 2}" text-anchor="end" class="ev">even pace</text>` : `<text x="${num(xAt(at))}" y="${num(evenY)}" text-anchor="end" class="ev">even pace</text>`}`;
  }

  // the floor's word, bottom left (2026-12-02): the height is from 0, and says so
  // the height's word, top left: a click where fitting draws another height (2026-12-02) — the fitted top or the cap —,
  // else the cap said; the cap named above when fitted; what was spent at the last poll beside it
  const lastX = last ? xAt(last[0]) : 0;

  const heightWord = fitSaid
    ? `<button type="button" class="ugtop" data-ugfit title="${esc(top < 100 ? `Draw it to its ${plainSaid}` : `Draw it to what is in it: ${fitSaid}`)}">${esc(top < 100 ? fitSaid : plainSaid)}</button>`
    : '';

  const dollars =
    money && cap != null
      ? `${fitSaid ? '' : `<text x="${x0}" y="${y0 - 2}" class="ev">${esc(plainSaid)}</text>`}${topSaid ? `<text x="${x1}" y="${y0 - 2}" text-anchor="end" class="ev">${esc(uMoney(cap, win.currency))} cap, above</text>` : ''}${last?.[3] != null ? `<text x="${(lastX > x1 - 44 ? lastX - 5 : lastX + 5).toFixed(1)}" y="${Math.max(y0 + 8, yAt(share(last)) - 5).toFixed(1)}" text-anchor="${lastX > x1 - 44 ? 'end' : 'start'}" class="vl">${esc(uMoney(last[3], win.currency))}</text>` : ''}`
      : '';

  // the floor's word bottom left, unless the line starts down there — then bottom right, unless the last poll is there
  // too (2026-12-02): the zero point says it then
  const lowRight = last && lastX > x1 - 40 && yAt(share(last)) > y1 - 12;
  const floorAt = leftY <= y1 - 12 ? [x0, 'start'] : lowRight ? null : [x1, 'end'];

  const floorWord = floorAt
    ? `<text x="${floorAt[0]}" y="${y1 - 2}" text-anchor="${floorAt[1]}" class="ev">${esc(zeroSaid)}</text>`
    : '';

  return `<div class="ugbox"><svg class="ugr" viewBox="0 0 320 100" role="img" aria-label="${esc(`${win.label}: ${points.length} polled samples since ${sayFrom(from)}${far ? ', up to now' : ''}${money && last?.[3] != null ? `, ${uMoney(last[3], win.currency)} of ${uMoney(cap, win.currency)} at the last` : ''}${topSaid ? `, drawn to ${topSaid}` : ''}`)}">${inkDefs}<line x1="${x0}" x2="${x1}" y1="${y0}" y2="${y0}" class="g"/><line x1="${x0}" x2="${x1}" y1="${(y0 + y1) / 2}" y2="${(y0 + y1) / 2}" class="g"/><line x1="${x0}" x2="${x1}" y1="${y1}" y2="${y1}" class="ax"/>${even}${live && ends && !far && Date.now() <= end ? `<line x1="${now.toFixed(1)}" x2="${now.toFixed(1)}" y1="${y0 - 4}" y2="${y1}" class="now"/>` : ''}${gaps ? `<path d="${gaps}" class="gap" style="--u:url(#ugk)"/>` : ''}${line ? `<path d="${line}" class="ln" style="--u:url(#ugk)"/>` : ''}${zero ? `<circle cx="${x0}" cy="${y1}" r="1.6" class="dt zero" style="--u:${uColor(0)}"/>` : ''}${dots.map(point => `<circle cx="${xAt(point[0]).toFixed(1)}" cy="${yAt(share(point)).toFixed(1)}" r="1.6" class="dt" style="${ink(point)}"/>`).join('')}${last ? `<circle cx="${lastX.toFixed(1)}" cy="${yAt(share(last)).toFixed(1)}" r="3" class="end" style="${ink(last)}"/>` : ''}${floorWord}<text x="${x0}" y="97">${esc(sayFrom(from))}</text><text x="${x1}" y="97" text-anchor="end">${esc(ends && !far ? say(end) : 'now')}</text>${dollars}</svg>${heightWord}</div>`;
}

// Which window the graph shows (2026-12-01): a tab per window in force, and ‹ › through that key's windows that are over,
// kept in the board's database — GET /api/usage/history, asked when a key's are first wanted and again each 10 min.
const uGraphs = {
  key: null,
  back: 0,
  pts: [],
  ys: [0, 0],
  lit: false,
  viewKey: null,
  far: false,
  paced: false,
  fit: false,
};

const uHist = {}; // key → { at, windows: [{ resetsAt, points }], asking }

// one window, a second's jitter apart; windows reset hours apart (the server's ROLL_MS)
const U_SAME_MS = 10 * 60_000;
const uSameReset = (one, two) => Math.abs(Date.parse(one) - Date.parse(two)) <= U_SAME_MS;

/** A key's windows that are over — asked again each 10 min, and at once when the window in force is another than at
 *  the last ask: a limit reset begins a new one and the one it cut short is over (2026-12-05). */
async function loadHistory(key, current) {
  const kept = (uHist[key] ||= { at: 0, windows: [] });
  const moved = !!kept.for && !!current && !uSameReset(kept.for, current);

  if (kept.asking || (Date.now() - kept.at < 10 * 60_000 && !moved)) return;
  Object.assign(kept, { asking: true, for: current });

  try {
    Object.assign(kept, {
      windows: ((await api('GET', `/api/usage/history?key=${encodeURIComponent(key)}`)).windows || []).map(uTidy),
    });
  } catch {
    // the window in force still shows
  }

  Object.assign(kept, { at: Date.now(), asking: false });
  if (bar.panel === 'usage') renderBar();
}

/** The poll nearest the pointer on the panel's graph, said (2026-12-01): its day and minute and its number, a ring on
 *  it and a line down to the axis — a sample as polled, nothing made up between two. Drawn into the graph in place: a
 *  redraw with new markup takes it away, the next move puts it back. */
function uHover(event) {
  const svg = event.target.closest?.('.upan .ugr');

  if (!svg || !uGraphs.pts.length) return uUnhover();
  const graph = svg.closest('.ugraph');
  const box = svg.getBoundingClientRect();
  const frame = graph.getBoundingClientRect();
  const scale = box.width / 320; // the viewBox's units to the page's pixels, the same both ways
  const at = (event.clientX - box.left) / scale;
  const pts = uGraphs.pts;
  // on a run of polls alike, away from its ends (2026-12-01): the polls between were not kept and each read the same,
  // so the run is said — its span, its number —, never a poll's time made up
  const end = pts.findIndex((point, index) => point.run && at > pts[index - 1].x + 3 && at < point.x - 3);

  const near =
    end < 0 ? pts.reduce((best, point) => (Math.abs(point.x - at) < Math.abs(best.x - at) ? point : best)) : null;

  const ring =
    svg.querySelector('.uhv') || svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'));

  const said = graph.querySelector('.uhov') || graph.appendChild(document.createElement('div'));
  const [from, to] = end < 0 ? [] : [pts[end - 1], pts[end]];
  const spot = near || { x: at, y: to.y };
  const [cx, cy] = [spot.x.toFixed(1), spot.y.toFixed(1)];
  const guide = `<line x1="${cx}" x2="${cx}" y1="${uGraphs.ys[0]}" y2="${uGraphs.ys[1]}"/>`;

  ring.setAttribute('class', 'uhv');
  ring.setAttribute('style', (near || to).ink); // the poll's own colour, by its height (2026-12-02)

  ring.innerHTML = near
    ? `${guide}<circle cx="${cx}" cy="${cy}" r="3.5"/>`
    : `${guide}<line class="span" x1="${from.x.toFixed(1)}" x2="${to.x.toFixed(1)}" y1="${cy}" y2="${cy}"/>`;

  said.className = 'uhov';

  said.textContent = near
    ? `${dayOf(near.at)} ${hhmm(near.at)} · ${near.said}`
    : `${uRunSpan(from.at, to.at)} · ${to.said}`;

  said.dataset.side = spot.x < 80 ? 'l' : spot.x > 240 ? 'r' : 'm'; // kept inside the graph at its ends
  said.dataset.under = spot.y < 30 ? 'y' : 'n'; // under a point near the top, not over the tabs
  said.style.left = `${(box.left - frame.left + spot.x * scale).toFixed(1)}px`;
  said.style.top = `${(box.top - frame.top + spot.y * scale).toFixed(1)}px`;
  uGraphs.lit = true;
}

/** From one time to another, as the hover says them: the day once when it is the same. */
const uRunSpan = (from, to) =>
  dayOf(from) === dayOf(to)
    ? `${dayOf(from)} ${hhmm(from)}–${hhmm(to)}`
    : `${dayOf(from)} ${hhmm(from)} – ${dayOf(to)} ${hhmm(to)}`;

/** The kept usage this page holds, dropped (2026-12-02): a switch turned off, or Forget…, deleted it on the server —
 *  the graph's points, the windows that are over (‹ ›, kept here ten minutes), where ‹ › stood, the hover's points;
 *  asked for again (`trackingMoved`), never drawn from a copy the server no longer has. */
function usageDropped() {
  for (const key of Object.keys(uHist)) delete uHist[key];
  uGraphs.back = 0;
  if (usage.data?.samples) usage.data = { ...usage.data, samples: {} };
  uUnhover();
  uGraphs.pts = [];
}

function uUnhover() {
  if (!uGraphs.lit) return;
  for (const el of document.querySelectorAll('#sbar .upan :is(.uhv, .uhov)')) el.remove();
  uGraphs.lit = false;
}

$('#sbar').addEventListener('pointermove', uHover);
$('#sbar').addEventListener('pointerleave', uUnhover);

function uGraphHtml(ws, lead) {
  // a window whose start is known, or a cap in money with no reset, drawn from its first poll; one that resets on a
  // clock the board does not know (a spend cap of an unknown period) has no graph (2026-12-01, the review)
  const timed = ws.filter(win => (uStart(win) && win.resetsAt) || (win.limit != null && !win.resetsAt));

  if (!timed.length || !state.tracking?.usage) return ''; // not kept, nothing to draw (2026-12-01)

  if (!timed.some(win => win.key === uGraphs.key)) {
    uGraphs.key = (lead || timed[0]).key;
    uGraphs.back = 0;
  }

  const win = timed.find(found => found.key === uGraphs.key);

  loadHistory(win.key, win.resetsAt);

  // never the window in force among them: asked while another was (2026-12-05)
  const past = (uHist[win.key]?.windows || []).filter(
    over => !win.resetsAt || !over.resetsAt || !uSameReset(over.resetsAt, win.resetsAt),
  );

  uGraphs.back = Math.min(uGraphs.back, past.length);
  const old = uGraphs.back ? past[uGraphs.back - 1] : null;
  const ended = old?.points.at(-1);

  const shown = old
    ? {
        ...win,
        resetsAt: old.resetsAt,
        startsAt: null,
        percent: ended?.[1] ?? 0,
        used: ended?.[3] ?? null,
        limit: ended?.[4] ?? null,
        currency: old.currency || win.currency,
      }
    : win;

  const points = old ? old.points : usage.data?.samples?.[win.key] || [];
  const end = new Date(shown.resetsAt).getTime();
  const from = new Date(uStart(shown));
  const to = new Date(end);

  const span = !old
    ? 'now'
    : win.key === 'five_hour'
      ? `${WD3[from.getDay()]} ${hhmm(from)}–${hhmm(to)}`
      : `${WD3[from.getDay()]} ${from.getDate()} – ${WD3[to.getDay()]} ${to.getDate()}`;

  // the graph first: whether it is drawn so far is its own to say, and the head's "now" says it (2026-12-02) — a click
  // on a paced window in force, now or its whole
  const graph = uGraph(shown, points, { live: !old });

  const when = uGraphs.paced
    ? `<button type="button" class="ugw" data-ugspan title="${esc(uGraphs.far ? `Show the ${uWhole(shown).slice(6)} whole, to its reset` : 'Show it up to now')}">${esc(uGraphs.far ? 'now' : uWhole(shown))}</button>`
    : `<b class="ugw">${esc(span)}</b>`;

  return `<div class="ugraph"><div class="ugt">${timed.map(found => `<button type="button" data-ug="${esc(found.key)}" aria-pressed="${found === win}">${esc(found.label)}</button>`).join('')}<span class="ugn"><button type="button" data-ugs="1" title="The window before" aria-label="The window before"${uGraphs.back >= past.length ? ' disabled' : ''}>‹</button>${when}<button type="button" data-ugs="-1" title="The window after" aria-label="The window after"${uGraphs.back ? '' : ' disabled'}>›</button></span></div>${graph}<div class="ugc">${points.length ? `${points.length} point${points.length === 1 ? '' : 's'} · a poll every ${uEvery()}, a run kept as its ends` : `polled every ${uEvery()}`}${old ? ` · ${old.cut ? 'cut short' : 'ended'} at ${esc(shown.used != null && shown.limit != null ? `${uMoney(shown.used, shown.currency)} of ${uMoney(shown.limit, shown.currency)}` : `${shown.percent}%`)}` : ''}</div></div>`;
}

function uProductsHtml() {
  const products = usage.data?.products;

  if (!products?.rows?.length) return '';
  const used = products.rows.reduce((total, row) => total + row.points, 0);
  const hue = key => (key === 'claude_code' ? 'cc' : key === 'cowork' ? 'cw' : key === 'chat' ? 'ch' : 'ot');

  return `<div class="usplit"><div class="h"><span>this week by product</span><span>${Math.max(0, 100 - used)}% left</span></div><div class="sbarx">${products.rows
    .filter(row => row.points > 0)
    .map(
      row =>
        `<i style="width:${row.points}%;background:var(--p-${hue(row.key)})" title="${esc(`${row.name}: ${row.points} points of the week's limit${row.share != null ? `, ${row.share}% of your use` : ''}`)}"></i>`,
    )
    .join('')}<i class="free"></i></div><div class="legend">${products.rows
    .map(row =>
      row.points > 0
        ? `<span><i style="background:var(--p-${hue(row.key)})"></i>${esc(row.name)} ${row.points}%</span>`
        : `<span class="z">${esc(row.name)} 0</span>`,
    )
    .join('')}</div></div>`;
}

// ---- a chat's tokens (2026-11-29): four exact counts, GET /api/tokens — since the week's start, and in all ------------
const tokens = { data: null };

const tokN = count =>
  count >= 1e6
    ? `${(count / 1e6).toFixed(count >= 1e8 ? 0 : 1)}M`
    : count >= 1e3
      ? `${Math.round(count / 1e3)}k`
      : String(count);

const tokSince = () => {
  const ws = usage.data?.windows || [];
  const week = ws.find(win => win.key === 'seven_day');

  return (week && uStart(week)) || Date.now() - 7 * 86_400_000;
};

const tokSinceSay = () => {
  const since = new Date(tokens.data?.since || tokSince());

  return `${WD3[since.getDay()]} ${hhmm(since)}`;
};

/** A card's tooltip: its four counts in all, then the week's, the span the panel counts (2026-12-08). */
const tokTip = (total, week) =>
  `In all, this machine's transcripts: ${uTok(total).toLocaleString()} tokens, in + out — input ${total[0].toLocaleString()} · output ${total[3].toLocaleString()} · cache writes ${total[1].toLocaleString()} · cache reads ${total[2].toLocaleString()}\nSince ${tokSinceSay()}: ${week && uTok(week) ? uTok(week).toLocaleString() : 'none'}`;

/** A card's tokens in all (2026-12-08; the week's alone before), in + out as the panel's, written after the render (as
 *  its age is): the count's change keeps the card's node. */
function fillTokens(root = document) {
  const data = tokens.data?.ready ? tokens.data : null;

  for (const el of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.card[data-id] .otk'))) {
    const { id } = el.closest('.card').dataset;
    const total = data?.total?.[id];
    const shown = total && uTok(total) > 0;
    const text = shown ? `${tokN(uTok(total))} tokens` : '';

    if (el.textContent !== text) el.textContent = text;
    const tip = shown ? tokTip(total, data.chats[id]) : '';

    if (el.title !== tip) el.title = tip;
  }
}

async function loadTokens() {
  if (!state.tracking?.tokens) {
    tokens.data = null; // not tracked (2026-12-01): no counts, on the cards, in the panel or in the open table
  } else {
    try {
      tokens.data = await api('GET', `/api/tokens?since=${Math.round(tokSince())}`);
    } catch {
      // the cards keep what they showed
    }
  }

  fillTokens();
  if (bar.panel === 'usage') renderBar();
  if ($('#utable').open) uTableDraw(); // turned off from another page too: nothing the server deleted left in it (2026-12-02)
}

/** This machine's chats by project (2026-12-01): a chat's project as the board shows it — the chat on the board, else
 *  what the database kept of it (a chat gone from the board still counts for its project) —, grouped by its project
 *  folder as the list groups; the projects and each one's chats by their tokens, in + out, most first. A project's
 *  colour is the setup's (`repoColor`), none the board's grey. The panel's lines and the whole table read it. */
const uTok = counts => counts[0] + counts[3]; // a chat's or a project's tokens, in + out (2026-12-01)

function uGroups() {
  const data = tokens.data;

  if (!data?.ready) return [];
  const groups = new Map();

  for (const [id, counts] of Object.entries(data.chats)) {
    const session = state.sessions.get(id);
    const kept = data.about?.[id];
    const dir = session ? projDir(session.cwd) : kept?.dir;
    const key = dir || '?';

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        name: dir ? folderName(dir) : 'no folder known',
        color: dir ? repoColor(dir) : null,
        sum: [0, 0, 0, 0],
        chats: [],
      });
    }

    const group = groups.get(key);

    counts.forEach((count, index) => (group.sum[index] += count));
    group.chats.push({ title: session?.title || kept?.title || id.slice(0, 8), counts });
  }

  const rows = [...groups.values()].sort((one, two) => uTok(two.sum) - uTok(one.sum));

  for (const group of rows) group.chats.sort((one, two) => uTok(two.counts) - uTok(one.counts));
  return rows;
}

const chatsSaid = count => `${count} chat${count === 1 ? '' : 's'}`;
const projectsSaid = count => `${count} project${count === 1 ? '' : 's'}`; // "+1 project", not "+1 projects" (2026-12-02)

/** A share of the tokens, a bar in its project's colour (2026-12-01): a project's of the top project's, a chat's of its
 *  own project's — the same reading in the panel and the table. None set, the board's grey: never the open chat's. */
const uShare = (count, of, color) =>
  `<span class="ushr"><i style="width:${of ? Math.min(100, (count / of) * 100).toFixed(1) : 0}%;--repo:${color || 'var(--nocolor)'}"></i></span>`;

/** The panel's projects (2026-12-01, A of the design: forty were three screens of panel): a line each — its name, its
 *  share of the tokens, its tokens (in + out) —, the top `U_PROJECTS`; a click opens one, one at a time: its four
 *  counts and every chat. The last line is the rest, summed, and opens the whole table (`uTableOpen`). */
const U_PROJECTS = 8;
const uProj = { open: null }; // the project opened, by its folder

function uProjectsHtml() {
  const data = tokens.data;

  if (!data) return '';

  if (!data.ready) {
    return '<div class="uproj"><div class="h"><span>this week by project</span><span>counting…</span></div></div>';
  }

  const rows = uGroups();

  if (!rows.length) return '';
  const most = uTok(rows[0].sum);
  const rest = rows.slice(U_PROJECTS);
  const chats = rows.reduce((total, group) => total + group.chats.length, 0);
  const chev = '<svg class="chev" viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 2 7 5 3.5 8"/></svg>';

  // the four counts on the amount's hover (2026-12-01): a line of them under an opened project read as another project
  const amount = counts =>
    `<span class="v" title="${esc(`in ${tokN(counts[0])} · out ${tokN(counts[3])} · write ${tokN(counts[1])} · read ${tokN(counts[2])}`)}">${tokN(uTok(counts))}</span>`;

  const line = group => {
    const open = uProj.open === group.key;
    const all = uTok(group.sum);

    const chatLine = chat =>
      `<div class="uch" title="${esc(chat.title)}"><span class="n">${esc(chat.title)}</span>${uShare(uTok(chat.counts), all, group.color)}${amount(chat.counts)}</div>`;

    return `<button type="button" class="upr" data-uopen="${esc(group.key)}" aria-expanded="${open}" title="${esc(`${group.name} · ${chatsSaid(group.chats.length)}`)}">${chev}<span class="n">${esc(group.name)}</span>${uShare(all, most, group.color)}${amount(group.sum)}</button>${open ? `<div class="uopen">${group.chats.map(chatLine).join('')}</div>` : ''}`;
  };

  const restTok = rest.reduce((total, group) => total + uTok(group.sum), 0);

  return `<div class="uproj"><div class="h"><span>since ${esc(tokSinceSay())}</span><span title="in + out: the input and output tokens, the cache's writes and reads aside">tokens</span></div>${rows
    .slice(0, U_PROJECTS)
    .map(line)
    .join(
      '',
    )}<button type="button" class="upr more" data-utable aria-haspopup="dialog" title="Every project and chat: a filter, the columns to sort by"><span></span><span class="n">${rest.length ? `+${projectsSaid(rest.length)}` : `all ${chatsSaid(chats)}`}</span><span></span><span class="v">${rest.length ? `${tokN(restTok)} ` : ''}›</span></button></div>`;
}

/** The whole table (2026-12-01, D of the design; the panel's last line): every project and its chats, the four counts
 *  then the tokens (in + out, the panel's) and the share bar, filtered by a word — a project's name keeps all its chats,
 *  a chat's title just it —, sorted by any column, most first, a name a to z; its head stays while the rows scroll.
 *  Drawn again as the counts come. */
const uTable = { key: 'tokens', dir: -1 };

const U_COLS = [
  ['name', 'Project · chat'],
  ['in', 'In'],
  ['write', 'Write'],
  ['read', 'Read'],
  ['out', 'Out'],
  ['tokens', 'Tokens'],
];

function uTableOpen() {
  const dlg = $('#utable');

  if (dlg.open) return;
  if (inApp) post({ type: 'focus' });
  $('#utq').value = '';
  uTableDraw();
  dlg.showModal();
  repostPane();
  $('#utq').focus();
}

function uTableDraw() {
  const groups = uGroups();
  const words = $('#utq').value.trim().toLowerCase();
  const at = U_COLS.findIndex(([key]) => key === uTable.key) - 1; // which count: -1 the name, 4 the tokens
  const value = counts => (at === 4 ? uTok(counts) : counts[at]);

  const by = (one, two) =>
    at < 0 ? uTable.dir * one.name.localeCompare(two.name) : uTable.dir * (value(one.counts) - value(two.counts));

  const most = groups[0] ? uTok(groups[0].sum) : 0;
  const cells = counts => [...counts, uTok(counts)].map(count => `<span>${tokN(count)}</span>`).join('');
  const all = groups.reduce((total, group) => total + group.chats.length, 0);

  const shown = groups
    .map(group => {
      const whole = !words || group.name.toLowerCase().includes(words);
      const chats = whole ? group.chats : group.chats.filter(chat => chat.title.toLowerCase().includes(words));

      return whole || chats.length ? { ...group, name: group.name, counts: group.sum, chats } : null;
    })
    .filter(Boolean)
    .sort(by);

  const head = `<div class="utr uth">${U_COLS.map(([key, label]) => {
    const on = key === uTable.key;
    const way = on ? (uTable.dir < 0 ? ' ↓' : ' ↑') : '';

    return `<button type="button" data-usort="${key}" aria-pressed="${on}" aria-label="${esc(`Sort by ${label}${on ? (uTable.dir < 0 ? ', descending' : ', ascending') : ''}`)}">${label}${way}</button>`;
  }).join('')}<span></span></div>`;

  const chatRow = group => chat =>
    `<div class="utr c" title="${esc(chat.title)}"><span>${esc(chat.title)}</span>${cells(chat.counts)}${uShare(uTok(chat.counts), uTok(group.sum), group.color)}</div>`;

  const body = shown
    .map(
      group =>
        `<div class="utr p"><span><i class="usw" style="--repo:${group.color || 'var(--nocolor)'}"></i>${esc(group.name)}</span>${cells(group.sum)}${uShare(uTok(group.sum), most, group.color)}</div>${group.chats
          .map(chat => ({ ...chat, name: chat.title }))
          .sort(by)
          .map(chatRow(group))
          .join('')}`,
    )
    .join('');

  const chats = shown.reduce((total, group) => total + group.chats.length, 0);

  $('#utsum').textContent =
    `${projectsSaid(groups.length)} · ${chatsSaid(all)} · since ${tokSinceSay()}${words ? ` · ${projectsSaid(shown.length)} and ${chatsSaid(chats)} match` : ''}`;

  setHtml(
    $('#utbody'),
    !state.tracking?.tokens
      ? '<p class="none">not kept: Tokens per chat is off</p>'
      : !tokens.data?.ready
        ? '<p class="none">counting…</p>'
        : `${head}${body || '<p class="none">no project or chat matches</p>'}`,
  );
}

$('#utq').addEventListener('input', uTableDraw);

$('#utable').addEventListener('click', event => {
  const sort = event.target.closest('[data-usort]');

  if (sort) {
    const key = sort.dataset.usort;

    Object.assign(uTable, { dir: key === uTable.key ? -uTable.dir : key === 'name' ? 1 : -1, key });
    uTableDraw();
    $(`#utable [data-usort="${key}"]`)?.focus(); // the redraw made it anew
    return;
  }

  if (event.target.closest('#utClose')) $('#utable').close();
});

// ---- the plan's free limit reset (2026-12-05): claude.ai's "Reset for free", read by the server (`resets`) ----------------
// Quiet most of the month: a line at the panel's foot, above the credits, where claude.ai puts it. Loud when it would
// help — a window at the ink's 90 % or past, or the reset about to go unused —: in the verdict, the sentence about your
// limits going on to the way out, and a mark on the bar's usage. Pressed, it asks in its own place, in Claude Code's
// terms — each window it clears, now and after; your week's reset day staying —, Keep it the way back; then what
// Anthropic said, in that place, for a while.
const RZ_LOUD_PCT = 90;
const RZ_LOUD_MS = 2 * 86_400_000;
const RZ_SAID_MS = 30_000;
const RZ_WEB = 'https://claude.ai/settings/usage';
const RZ_KIND = { full: 'full reset', session: 'session reset', weekly: 'week reset' };
const uRz = { confirm: null, busy: false, said: null }; // confirm: the grant asked about; said: {result, …, at}

const RZ_ICON =
  '<svg class="rzi" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 8.6A5.2 5.2 0 1 1 11.6 4"/><path d="M12.2 1.6v2.9H9.3"/></svg>';

/** The reset to offer: Anthropic's next, else the first that can be used now — none ended, paused or used up. */
function uResetGrant() {
  const rz = usage.data?.resets;

  if (!rz?.eligible || !Array.isArray(rz.grants)) return null;
  const now = Date.now();
  const usable = grant => grant.left > 0 && !grant.paused && grant.usableNow && !(Date.parse(grant.endsAt) <= now);

  return rz.grants.find(grant => grant.id === rz.next && usable(grant)) || rz.grants.find(usable) || null;
}

const uRzKind = grant => RZ_KIND[grant.type] || 'limit reset';

/** A window this full, or the reset this close to its end. */
const uRzLoud = (ws, grant) =>
  ws.some(win => !uGrant(win) && win.percent >= RZ_LOUD_PCT) ||
  (Number.isFinite(Date.parse(grant.endsAt)) && Date.parse(grant.endsAt) - Date.now() < RZ_LOUD_MS);

/** The windows it clears that the panel shows, in its order. */
const uRzClears = (grant, ws) => ws.filter(win => grant.clears.includes(win.key));

const uRzBy = grant => (grant.endsAt ? whenSay(grant.endsAt) : '');

/** The bar's mark: while loud. */
function uRzMark(ws) {
  const grant = uResetGrant();

  return grant && uRzLoud(ws, grant)
    ? `<span class="urzm">${RZ_ICON}${grant.left}<span class="vh">, a free ${esc(uRzKind(grant))} to use</span></span>`
    : '';
}

/** The bar's tooltip line. */
function uRzTip() {
  const grant = uResetGrant();

  return grant ? `\n${uCap(uRzKind(grant))}: ${grant.left} left${grant.endsAt ? `, use by ${uRzBy(grant)}` : ''}` : '';
}

/** What Anthropic said of a use, in words; ok, or nothing used. */
function uRzSaid(said) {
  const week =
    (said.weekResetsAt || usage.data?.resets?.weekResetsAt) &&
    whenSay(said.weekResetsAt || usage.data.resets.weekResetsAt);

  const nothing = 'nothing was used';

  const words = {
    reset: `Limits reset${week ? ` · your week still resets ${week}` : ''}${said.left != null ? ` · ${said.left} left` : ''}`,
    already_used: 'That reset was already used',
    not_limited: `Not at a limit, so ${nothing}`,
    cooldown: `Not yet: a reset was used a moment ago · ${nothing}`,
    ineligible: `This account can't use it from here · ${nothing}`,
    unavailable: `Couldn't reset your limits · ${nothing} · try again in a moment`,
    rate_limited: `Anthropic is busy · ${nothing} · try again in a moment`,
    auth_error: `Claude Code's login was refused · ${nothing}`,
    unconfirmed:
      "Couldn't confirm it went through · if the numbers don't refill in a moment, try again: it is the same claim, never a second reset",
  };

  return { ok: said.result === 'reset', text: words[said.result] || `${said.error || 'It failed'} · ${nothing}` };
}

/** The reset's place in the panel: the confirm, what was said, else the offer — `loud`, the verdict's callout; else the
 *  foot's line. Empty when there is nothing to say. */
function uResetHtml(ws, grant, loud) {
  const said = uRz.said && Date.now() - uRz.said.at < RZ_SAID_MS ? uRzSaid(uRz.said) : null;

  if (said) {
    return `<div class="urz said${said.ok ? ' ok' : ''}" role="status">${RZ_ICON}<span>${esc(said.text)}</span>${said.ok ? '' : `<button type="button" class="ubtn ln" data-urz="web">claude.ai</button>`}</div>`;
  }

  if (!grant) return '';
  const kind = uRzKind(grant);

  if (uRz.confirm === grant.id) {
    const clears = uRzClears(grant, ws);
    const week = usage.data.resets.weekResetsAt || ws.find(win => win.key === 'seven_day')?.resetsAt;
    const early = !ws.some(win => !uGrant(win) && win.percent >= 100);
    const after = grant.left - 1;

    return `<div class="urzf" role="group" aria-label="Use your ${esc(kind)}"><b>Use your ${esc(kind)} now?</b>${clears.length ? `<div class="gv">${clears.map(win => `<span>${esc(win.label)}</span><span>${win.percent}%</span><em>→ 0%</em>`).join('')}</div>` : ''}<span>${early ? "You haven't reached a limit yet. " : ''}${week ? `Your week still resets ${esc(whenSay(week))}. ` : ''}${after ? `${after} left after this.` : 'None left after this.'}</span><div class="acts"><button type="button" class="ubtn ln" data-urz="web">On claude.ai</button><button type="button" class="ubtn" data-urz="keep"${uRz.busy ? ' disabled' : ''}>Keep it</button><button type="button" class="ubtn go" data-urz="go"${uRz.busy ? ' disabled' : ''}>${uRz.busy ? 'Using…' : 'Use my reset'}</button></div></div>`;
  }

  const clears = uRzClears(grant, ws).map(uName);
  const what = clears.length ? ` It clears ${clears.join(' and ')}.` : '';
  const by = uRzBy(grant);

  return loud
    ? `<div class="urzb">${RZ_ICON}<span>You have a ${esc(kind)}.${esc(what)}${by ? `<small>Use it by ${esc(by)} · ${esc(untilReset(grant.endsAt))} left</small>` : ''}</span><button type="button" class="ubtn go" data-urz="use">Use it</button></div>`
    : `<div class="urz">${RZ_ICON}<span><b>${esc(uCap(kind))}</b> · ${grant.left} left${by ? ` · use by ${esc(by)}` : ''}</span><button type="button" class="ubtn" data-urz="use">Use…</button></div>`;
}

/** A press in the reset's place. */
async function uRzAct(what) {
  if (what === 'web') {
    openExternal(RZ_WEB);
    return;
  }

  if (what === 'keep' || what === 'use') {
    const grant = uResetGrant();

    Object.assign(uRz, { confirm: what === 'use' && grant ? grant.id : null, said: null });
    renderBar();
    return;
  }

  if (what !== 'go' || uRz.busy || !uRz.confirm) return;
  uRz.busy = true;
  renderBar();
  let said;

  try {
    said = await api('POST', '/api/usage/reset', { grant: uRz.confirm });
  } catch (error) {
    said = { result: 'refused', error: error.message };
  }

  Object.assign(uRz, { busy: false, confirm: null, said: { ...said, at: Date.now() } });
  usage.at = 0; // the server read them again: the panel too
  await loadUsage();
}

// The usage credits bought (2026-12-06): what is left of them, where the server could read it — they can run out before
// the month's cap does, and are no share of it: the bar and the pace are the cap's. On the cap's own row, in its name; with
// no cap, a row of their own.
const uLeft = () => {
  const credits = usage.data?.credits;

  return credits?.enabled && credits.balance != null ? `${uMoney(credits.balance, credits.currency)} left` : '';
};

const uLeftOn = win => win.key === 'extra_usage' && !!uLeft();
const uLeftAlone = () => !!uLeft() && !usage.data.windows.some(uLeftOn);

function uLeftRow() {
  const { used, limit, currency } = usage.data.credits;

  return `<div class="uw uleft" title="What is left of the usage credits you bought: Claude goes on with them past a plan limit"><div class="l1"><span class="n">usage credits · ${esc(uLeft())}</span></div>${limit == null && used != null ? `<div class="l3"><span>${esc(uMoney(used, currency))} used · no monthly cap</span></div>` : ''}</div>`;
}

/** The panel's rows: the session first, a grant last, then the credits with no cap to be on. */
function uRows(ws) {
  const order = [...ws].sort(
    (one, two) => (one.key === 'five_hour' ? -1 : two.key === 'five_hour' ? 1 : 0) || +uGrant(one) - +uGrant(two),
  );

  return order.map(uRow).join('') + (uLeftAlone() ? uLeftRow() : '');
}

function uCreditsHtml() {
  const credits = usage.data?.credits;

  const row = usage.data?.windows.some(win => win.key === 'extra_usage');

  // said in the rows (2026-12-06): what is left, or the month's cap and what was spent of it — that they are off here
  if (!credits || uLeft() || (credits.enabled && row)) return '';
  const spent = !row && credits.used > 0 ? `${esc(uMoney(credits.used, credits.currency))} used · ` : ''; // off, no cap to have a row (2026-12-07)

  return `<div class="ucred"><span>Usage credits ${credits.enabled ? '<b>on</b>' : 'off'}</span><span>${credits.enabled ? (credits.used != null ? `${esc(uMoney(credits.used, credits.currency))} used${credits.limit != null ? ` of ${esc(uMoney(credits.limit, credits.currency))}` : ''}` : '') : `${spent}Claude waits at a limit`}</span></div>`;
}

/** Ask now (2026-12-10): past the interval, the server's wait after a failure — a Retry-After too — and a login it
 *  holds back; aria-disabled while it asks, so the keys stay on it. */
const uRefresh = () =>
  `<button type="button" class="cib uref${usage.refreshing ? ' busy' : ''}" data-uref title="Ask for the numbers now, past any wait" aria-label="Ask for the plan usage now"${usage.refreshing ? ' aria-disabled="true"' : ''}>${ICON.reload}</button>`;

const uErrHtml = () =>
  usage.err
    ? `<div class="uerr">${esc(usage.err)}${usage.retryAt ? ` · asking again ${esc(uWhenAt(usage.retryAt))}` : ''}</div>`
    : '';

/** The status bar's panel; with no numbers yet, why, and the ↻ (2026-12-10). */
function usagePanel() {
  const ws = usage.data?.windows || [];

  if (!ws.length) {
    return usage.err && !usage.off
      ? `<div class="sbpanel upan" role="dialog" aria-label="Plan usage" tabindex="-1"><div class="uhd"><span>plan usage</span><span>${usage.refreshing ? 'asking…' : 'no numbers yet'}${uRefresh()}</span></div>${uErrHtml()}</div>`
      : '';
  }

  const verdict = uVerdict(ws.filter(win => !uGrant(win)));

  // the free limit reset: in the verdict while loud, and what was said of a use; else over the foot
  const grant = uResetGrant();
  const saying = !!uRz.said && Date.now() - uRz.said.at < RZ_SAID_MS;
  const top = !!verdict && (saying || (!!grant && uRzLoud(ws, grant)));
  const reset = uResetHtml(ws, grant, top);

  const asked = usage.data.fetchedAt ? whenPast(usage.data.fetchedAt) : ''; // as a card over the bar says it (2026-12-11)

  return `<div class="sbpanel upan" role="dialog" aria-label="Plan usage" tabindex="-1"><div class="uhd"><span>plan usage</span><span>${usage.refreshing ? 'asking…' : usage.err ? `kept from ${esc(asked)}` : `as of ${esc(asked)}`}${uRefresh()}</span></div>${uErrHtml()}${verdict ? `<div class="uverd"><b>${esc(verdict.head)}</b><span>${esc(verdict.say)}</span>${top ? reset : ''}</div>` : ''}<div class="uws">${uRows(ws)}</div>${uTrackHtml()}${uGraphHtml(
    ws.filter(win => !uGrant(win)),
    verdict?.win,
  )}${uProductsHtml()}${uProjectsHtml()}${top ? '' : reset}<div class="ufoot">${uCreditsHtml()}<button type="button" class="cib" data-uset title="Settings › Usage" aria-label="Settings">${ICON.tune}</button></div></div>`;
}

/** What is not tracked, said once, with the way there (2026-12-01): each kind is off until turned on. */
function uTrackHtml() {
  const not = [!state.tracking?.usage && 'plan usage over time', !state.tracking?.tokens && 'tokens per chat'].filter(
    Boolean,
  );

  return not.length
    ? `<div class="utrack">Not tracked: ${not.join(', ')}. <button type="button" data-track>Settings › Usage</button></div>`
    : '';
}

/** `force` (2026-12-10, the panel's ↻): the server asks now, whatever it waits on. */
async function loadUsage(force = false) {
  if (force ? usage.refreshing : usage.busy) return;
  usage.busy = true;

  if (force) {
    usage.refreshing = true;
    renderBar();
  }

  try {
    const data = await api(force ? 'POST' : 'GET', force ? '/api/usage/refresh' : '/api/usage');

    // a failure with numbers kept (2026-12-01, rate limited): the server's last numbers, its error, when it asks again
    if (Array.isArray(data.windows)) {
      Object.assign(usage, {
        data: { ...data, windows: data.windows.map(uTidy) },
        err: data.error || '',
        retryAt: data.retryAt || null,
        off: false,
      });
    } else Object.assign(usage, { err: 'no windows in the answer', retryAt: null });
  } catch (error) {
    Object.assign(usage, { err: error.message, retryAt: error.body?.retryAt || null, off: !!error.body?.off });
  }

  Object.assign(usage, { busy: false, at: Date.now() });
  if (force) usage.refreshing = false;
  renderBar();
  loadTokens(); // the week's start comes with the usage: the chats' counts from it
}

// Due: the interval is up, the server's wait after a failure is over, or a window has reset since the last answer — its
// numbers are old. No back-off of the page's own (2026-12-01, rate limited): the server holds every ask through a
// failure's wait and answers what it has, so asking it costs no call — and a page that waited longer kept saying the
// error after the server had numbers again.
const usageDue = () =>
  Date.now() - usage.at > usageEveryMs() ||
  (!!usage.retryAt && Date.now() >= Date.parse(usage.retryAt) && usage.at < Date.parse(usage.retryAt)) ||
  !!usage.data?.windows.some(win => {
    const resetAt = win.resetsAt ? new Date(win.resetsAt).getTime() : 0;

    return resetAt > usage.at && resetAt <= Date.now();
  });

setInterval(() => {
  if (!document.hidden) usageDue() ? loadUsage() : renderBar();
}, 30e3);

// the cards' token counts on a clock of their own (2026-12-01, the review): local sums, not held to the usage's interval
// nor its failures; and at once when the server's scan is done (the `tokens` event)
setInterval(() => {
  if (!document.hidden && state.tracking?.tokens) loadTokens();
}, 60e3);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && usageDue()) loadUsage();
});

loadUsage();
