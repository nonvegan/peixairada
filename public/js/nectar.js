// ---- Nectar (2026-12-10): shoutouts — on the bar, in a card over it, and in Settings › Nectar ----------------------
// The server speaks to Nectar (server/nectar.mjs) and hands the page what it would draw — never the token. The bar says
// the points you have left to give this month: amber in the month's last days (Nectar takes back what is left on the
// 1st), green a minute when someone shouts you out, a dot till you look. The card gives: who (the people on your PRs,
// matched to Nectar by their GitHub names, or anyone found by name), the points, one of the company's values, a line of
// why — drafted by Claude from what they did, yours to change — and what Nectar will read; sent, it can be undone a day.

/** A shoutout not begun: what the card holds of one, gone once it is sent or the account is another. */
const nectarBlank = () => ({
  to: [], // [{id, name, username, login?}]
  points: null,
  ptsTyped: null, // the points box as typed (2026-12-11), kept over a redraw while it has the keys: '' and '05' too
  values: null, // the values picked (2026-12-11: one or more); null, the usual one
  why: '',
  edited: false, // the why typed by you: no draft writes over it
  written: null, // the draft or rewrite Claude gave back: while the box still says that, Undo puts `before` back
  before: null, // the why as it was, before Claude wrote…
  beforeMine: false, // …and whether those words were yours
  key: null, // {of, key, again}: the name this very shoutout is sent under, so the same pressed again is never a second
  warn: null, // {of, says: [reason]}: Nectar's doubts about that one (`nectarMade`), and no other
  again: null, // {of, key, says}: that one went already, or may have: sent again only at your word
  q: '',
  found: [],
  finding: false,
  pickFor: null, // the GitHub login whose Nectar self is being picked
  mention: null, // an @ or # typed in the why (2026-12-11): {kind, at, q, list, sel} — who or which value it could be
});

const nectarUi = {
  ...nectarBlank(),
  open: false,
  tab: 'give',
  who: null, // whose Nectar the card was on last
  drafting: false,
  improving: false, // Claude rewriting the why (2026-12-11), in Settings › Nectar's style
  busy: null, // 'send' | 'undo' | 'look'
  err: null,
  findAsk: 0,
  opener: null,
  shout: null, // {at, words}: the last one to you, green on the bar a minute
  unseen: false,
  asked: new Map(), // login → when it was sent to be matched
  allHelped: false, // every one who helped, not the first few
};

const NECTAR_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75c2.6 3.1 4.25 5.35 4.25 7.6a4.25 4.25 0 0 1-8.5 0c0-2.25 1.65-4.5 4.25-7.6ZM6 9.6a2 2 0 0 0 2 2"/></svg>';

const NECTAR_URL = 'https://app.nectarhr.com';
const NECTAR_SHOUT_MS = 60_000;
const NECTAR_HELPED = 8; // who helped you lately, at most…
const NECTAR_HELPED_FIRST = 3; // …the first few shown till asked for more (2026-12-11)
const NECTAR_VALUES_MAX = 5; // the server's VALUES_MAX
const NECTAR_OPEN_LOOK_MS = 15 * 60_000; // the card opened on an older look asks again (2026-12-11; the server's an hour)
const NECTAR_PRESETS = [5, 10, 25];
const NECTAR_WHY_MAX = 500; // the server's WHY_MAX
const NECTAR_MATCH_AGAIN_MS = 60_000; // a match not answered is asked for again, so far apart at least
const NECTAR_NONE_AGAIN_MS = 7 * 86_400_000; // and one not found then, this old: the server's

/** How Claude writes the why (2026-12-11): Settings › Nectar's Style, the server's NECTAR_STYLES and `own`. */
const NECTAR_STYLES = [
  ['warm', 'Warm'],
  ['short', 'Short'],
  ['formal', 'Formal'],
  ['playful', 'Playful'],
  ['own', 'Your own…'],
];

/** The style picked, as words: `warm`, or `your own` while yours has words. */
const nectarStyleName = () => {
  const { style, styleOwn } = nectarCfg();

  if (style === 'own' && styleOwn) return 'your own';
  return (NECTAR_STYLES.find(([id]) => id === style && id !== 'own') || NECTAR_STYLES[0])[1].toLowerCase();
};

/** Whether the why has enough of yours for Claude to improve. */
const nectarCanImprove = () => nectarUi.why.trim().length >= 3 && !nectarUi.improving && !nectarUi.drafting;

const nectarSaid = () => state.nectar || {};
const nectarOn = () => !!nectarSaid().set && nectarSaid().on !== false;
const nectarCfg = () => state.config.nectar || {};
const nectarFirst = name => String(name || '').split(' ')[0];

/** Names said as a person would: Ada, Ada and Joel, Ada, Joel and Mia. */
const nectarNames = names =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || 'no one';

const nectarInitials = name =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .map(part => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** The 1st of next month, and how many days are left till it. */
function nectarMonthEnd() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  return {
    day: next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
    days: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1, // today one of them
  };
}

// ---- the bar ------------------------------------------------------------------------------------------------------

function nectarSeg() {
  if (!nectarOn()) return [];
  const says = nectarBarSays(nectarSaid());

  return [
    `<button class="seg nectar${says.cls}${nectarUi.open ? ' on' : ''}" id="sbNectar" title="${esc(says.tip)}">${NECTAR_SVG}<span>${esc(says.words)}</span>${says.dot ? '<i class="ndot"></i>' : ''}</button>`,
  ];
}

/** What the segment says: `{cls, words, tip, dot}` — only what needs saying. */
function nectarBarSays(said) {
  const seg = (cls, words, tip, dot = false) => ({ cls, words, tip, dot });

  if (said.signedOut) {
    return seg(' quiet out', 'sign in', 'Nectar signed the board out — a click goes to Settings › Nectar');
  }

  if (nectarUi.busy === 'send') return seg(' quiet', 'sending…', 'Sending your shoutout to Nectar');
  if (!said.me) return seg(' quiet', said.error ? 'not read' : '…', said.error || 'Asking Nectar…');

  const left = said.me.giveable;
  const end = nectarMonthEnd();

  if (nectarUi.shout && Date.now() - nectarUi.shout.at < NECTAR_SHOUT_MS) {
    return seg(' got', nectarUi.shout.words, `${nectarUi.shout.tip} — a click for what came to you`);
  }

  const dot = nectarUi.unseen;
  const tip = `${left} point${left === 1 ? '' : 's'} to give this month${dot ? ' — and a shoutout to you since you looked' : ''}`;

  if (!left) return seg(' quiet', `0 · ${end.day}`, `All given this month — more on ${end.day}`, dot);

  if (end.days <= 3) {
    return seg(
      ' lacks',
      `${left} left · ${end.days} day${end.days === 1 ? '' : 's'}`,
      `${tip} — Nectar takes back what is left on ${end.day}`,
      dot,
    );
  }

  return seg('', String(left), `${tip} — a click to give some`, dot);
}

// ---- who helped you: the people on your chats' PRs ------------------------------------------------------------------

/** Everyone on the PRs of the board's chats, the newest first, with what they did on which (up to three PRs each). */
function nectarHelped() {
  const by = new Map();

  for (const session of state.sessions.values()) {
    for (const pr of session.prs || []) {
      for (const person of pr.people || []) {
        const had = by.get(person.login) || { login: person.login, avatar: person.avatar, at: '', prs: [] };

        if (String(person.at) > had.at) had.at = String(person.at);

        if (!had.prs.some(one => one.url === pr.url)) {
          had.prs.push({
            url: pr.url,
            label: pr.label,
            title: pr.title || '',
            did: person.did || [],
            at: String(person.at),
          });
        }

        by.set(person.login, had);
      }
    }
  }

  for (const person of by.values()) person.prs.sort((left, right) => right.at.localeCompare(left.at));
  return [...by.values()].sort((left, right) => right.at.localeCompare(left.at));
}

/** A login's Nectar self as the server matched it: `{how, id?, name?, username?, cands?}`, or null not asked yet. */
const nectarMatch = login => nectarSaid().people?.[login] || null;

/** The logins the card shows that the server has not matched yet, or not found a while back: asked, not answered asked
 *  again later. */
function nectarAskMatches(people) {
  const now = Date.now();

  const logins = people
    .map(person => person.login)
    .filter(login => {
      const match = nectarMatch(login);
      const wants = !match || (match.how === 'none' && now - (match.at || 0) > NECTAR_NONE_AGAIN_MS);

      return wants && now - (nectarUi.asked.get(login) || 0) > NECTAR_MATCH_AGAIN_MS;
    });

  if (!logins.length) return;
  for (const login of logins) nectarUi.asked.set(login, now);
  api('POST', '/api/nectar', { act: 'match', logins }).then(nectarTake, () => {});
}

// ---- the card -----------------------------------------------------------------------------------------------------

const nectarPoints = () => nectarUi.points ?? nectarCfg().points ?? 5;

/** The points box holds something that is no number of points: kept as typed and said, never made into one. */
const nectarPtsBad = () => nectarUi.ptsTyped != null && !/^\d{0,4}$/.test(nectarUi.ptsTyped.trim());

/** The values picked, the company's alone: one or more (2026-12-11) — none picked yet, the usual one. */
function nectarValues() {
  const all = nectarSaid().values || [];

  if (nectarUi.values) return nectarUi.values.filter(name => all.includes(name));
  const first = all.includes(nectarCfg().value) ? nectarCfg().value : all[0];

  return first ? [first] : [];
}

/** What the card would send, as one string: what is known of one (its key, Nectar's doubts) is of no other. */
const nectarMade = () =>
  JSON.stringify([
    nectarSaid().me?.id,
    nectarUi.to.map(person => person.id),
    nectarPoints(),
    nectarValues(),
    nectarUi.why,
  ]);

/** What Claude's words are written from: changed meanwhile, they are let go. */
const nectarAbout = () => JSON.stringify([nectarUi.to.map(person => person.id), nectarValues(), nectarUi.why]);

/** Who it is for changed: words of Claude's for the others are not for these, a draft or yours rewritten. Yours are. */
function nectarToChanged() {
  const claudes = nectarUi.written != null && nectarUi.why === nectarUi.written;

  if (claudes) nectarUi.edited = nectarUi.beforeMine;
  if (claudes || !nectarUi.edited) nectarUi.why = (claudes && nectarUi.beforeMine && nectarUi.before) || '';
  Object.assign(nectarUi, { written: null, before: null, beforeMine: false });
}

/** What Nectar will read, as the server will write it (commandOf): the people, the points, the why, the values last. */
const nectarCommand = () =>
  [
    ...(nectarUi.to.length ? nectarUi.to.map(person => `@${person.username}`) : ['@…']),
    nectarPtsBad() ? '+…' : nectarPoints() ? `+${nectarPoints()}` : '',
    nectarUi.why.trim().replace(/\s+/g, ' ') || '…',
    ...(nectarValues().length ? nectarValues().map(name => `#${name}`) : ['#…']),
  ]
    .filter(Boolean)
    .join(' ');

/** Why Send cannot go yet, in a few words — '' when it can. */
function nectarWhyNot(said = nectarSaid()) {
  const left = said.me?.giveable ?? 0;
  const cost = nectarPoints() * nectarUi.to.length;

  if (!nectarUi.to.length) return 'Pick who it is for';
  if (nectarPtsBad()) return 'Points: a whole number';
  if (cost > left) return `${cost} points — you have ${left}`;
  if (!nectarPoints() && said.company?.requirePoints) return 'Your company wants points in each';
  if (!nectarValues().length) return `Pick a value`;
  if (!nectarUi.why.trim()) return 'Say why';
  if (nectarUi.why.trim().length > NECTAR_WHY_MAX) return `The why: ${NECTAR_WHY_MAX} characters at most`;
  return '';
}

/** The head, as the car's (2026-12-11): its name and tabs, then when it was read and ↻. */
function nectarHeadHtml(said) {
  const got = said.received?.length || 0;

  const tab = (key, words) =>
    `<button type="button" role="tab" data-nxtab="${key}" aria-selected="${nectarUi.tab === key}">${words}</button>`;

  return `<div class="nxhd"><b>Nectar</b><span class="nxtabs" role="tablist" aria-label="Give or received">${tab('give', 'Give')}${tab('got', `Received${got ? ` <i>${got}</i>` : ''}`)}</span><span class="nxat">${said.busy ? 'asking…' : said.at ? `as of ${esc(whenPast(said.at))}` : ''}<button type="button" class="cib" data-nx="look" title="Ask Nectar again" aria-label="Ask Nectar again"${said.busy || nectarUi.busy ? ' disabled' : ''}>${ICON.reload}</button></span></div>`;
}

/** The foot, as the car's: what you have to redeem, then Nectar's own page and Settings › Nectar. */
function nectarFootHtml(said) {
  const redeem = said.me?.redeemable ?? 0;
  const ratio = said.company?.ratio || 10;

  return `<div class="nxfoot"><span title="Points given to you, yours to spend in Nectar’s shop"><b>${redeem}</b> to redeem · about $${(redeem / ratio).toFixed(2)}</span><button type="button" class="cib" data-nx="site" title="Open Nectar in the browser" aria-label="Open Nectar">${ICON.external}</button><button type="button" class="cib" data-nx="set" title="Settings › Nectar" aria-label="Settings">${ICON.tune}</button></div>`;
}

function nectarHelpedHtml(people) {
  if (!people.length) return '';

  const row = person => {
    const match = nectarMatch(person.login);
    const pr = person.prs[0];
    const name = match?.name || person.login;
    const chosen = match?.id && nectarUi.to.some(one => one.id === match.id);
    const what = `${pr.did[0] || 'on'} ${pr.label} · ${rel(pr.at) || 'now'}`;

    let act;

    if (!match) act = '<span class="nxwait">…</span>';
    else if (match.id) {
      act = `<button type="button" class="nxtip" data-nxtip="${esc(person.login)}" aria-pressed="${!!chosen}">${chosen ? 'In ✓' : 'Tip'}</button>`;
    } else if (match.how === 'guess') {
      act = `<button type="button" class="nxtip" data-pick="${esc(person.login)}" aria-expanded="${nectarUi.pickFor === person.login}">Pick…</button>`;
    } else {
      act = `<button type="button" class="nxtip off" data-find="${esc(person.login)}" title="${esc(`Not found on Nectar${match.gh ? ` as ${match.gh}` : ''} — find them by name`)}">Find…</button>`;
    }

    const picks =
      nectarUi.pickFor === person.login && match?.cands?.length
        ? `<div class="nxcands" role="group" aria-label="${esc(`Which one is ${person.login}?`)}">${match.cands
            .map(
              cand =>
                `<button type="button" data-cand="${esc(cand.id)}" data-for="${esc(person.login)}">${esc(cand.name)}${cand.team ? ` <small>${esc(cand.team)}</small>` : ''}</button>`,
            )
            .join('')}<button type="button" data-cand="" data-for="${esc(person.login)}">Not on Nectar</button></div>`
        : '';

    return `<div class="nxp${chosen ? ' on' : ''}">${faceHtml(person)}<span class="nxwho"><b>${esc(name)}</b><small title="${esc(pr.title)}">${esc(what)}</small></span>${act}</div>${picks}`;
  };

  const shown = nectarUi.allHelped ? people : people.slice(0, NECTAR_HELPED_FIRST);
  const more = people.length - shown.length;

  return `<section class="nxhelped" aria-label="Helped you lately"><h6>Helped you lately · on your PRs</h6>${shown.map(row).join('')}${
    more > 0 || nectarUi.allHelped
      ? `<button type="button" class="nxmore" data-nx="more">${more > 0 ? `${more} more` : 'Fewer'}</button>`
      : ''
  }</section>`;
}

function nectarGiveHtml(said) {
  const left = said.me?.giveable ?? 0;
  const end = nectarMonthEnd();
  const points = nectarPoints();
  const count = nectarUi.to.length;
  const cost = points * count;
  const short = cost > left;
  const picked = nectarValues();
  const sent = said.sent;
  const helped = nectarHelped().slice(0, NECTAR_HELPED);

  nectarAskMatches(helped);

  // what is left this month, as the car says its state: the number, then when the rest goes (2026-12-11)
  const line = `<div class="nxleft"><b>${left} point${left === 1 ? '' : 's'} to give</b><span>Nectar takes back what is left on ${esc(end.day)} — in ${end.days} day${end.days === 1 ? '' : 's'}</span></div>`;

  const sentValues = sent ? sent.values || (sent.value ? [sent.value] : []) : [];

  const done = sent
    ? `<div class="nxsent" role="status"><span>✓ ${esc(nectarNames(sent.to.map(nectarFirst)))} ${sent.to.length > 1 ? 'each got' : 'got'} ${sent.points ? `${sent.points} · ` : ''}${esc(sentValues.map(name => `#${name}`).join(' '))} — ${sent.pending ? 'waiting for approval' : 'on Nectar now'}</span>${sent.undo ? `<button type="button" class="btn sm" data-nx="undo" data-key="${esc(sent.key)}"${nectarUi.busy ? ' disabled' : ''}>Undo</button>` : ''}</div>`
    : '';

  const chips = nectarUi.to
    .map(
      person =>
        `<span class="nxto"><i>${esc(nectarInitials(person.name))}</i>${esc(person.name)}<button type="button" data-drop="${esc(person.id)}" aria-label="${esc(`Not to ${person.name}`)}">×</button></span>`,
    )
    .join('');

  const found =
    nectarUi.q.replace(/^@/, '').trim().length >= 3
      ? `<div class="nxfound" role="listbox" aria-label="Found on Nectar">${
          nectarUi.found.length
            ? nectarUi.found
                .map(
                  person =>
                    `<button type="button" role="option" data-add="${esc(person.id)}"${nectarUi.to.some(one => one.id === person.id) ? ' aria-selected="true"' : ''}><i>${esc(nectarInitials(person.name))}</i>${esc(person.name)}${person.team ? ` <small>${esc(person.team)}</small>` : ''}</button>`,
                )
                .join('')
            : `<span class="nxnone">${nectarUi.finding ? 'Asking Nectar…' : 'Nobody by that name'}</span>`
        }</div>`
      : nectarUi.q.trim()
        ? '<div class="nxfound"><span class="nxnone">Three letters at least</span></div>'
        : '';

  // who first (2026-12-11): the box, then those who helped you, to bring in with a click
  const toRow = `<div class="nxrow to"><span class="nxl">To</span><span class="nxchips nxbox">${chips}<input type="search" class="nxfind" id="nxFind" placeholder="${count ? '+ someone else' : 'Search Nectar by name'}" value="${esc(nectarUi.q)}" autocomplete="off" spellcheck="false" aria-label="Find someone on Nectar by name"></span></div>${found}${nectarHelpedHtml(helped)}`;

  const presets = [...new Set([...NECTAR_PRESETS, nectarCfg().points].filter(Boolean))].sort((one, two) => one - two);

  const costSays = nectarPtsBad()
    ? 'A whole number'
    : count > 1
      ? `${count} × ${points} = ${cost}${short ? ` — you have ${left}` : ` · ${left - cost} left after`}`
      : short
        ? `You have ${left}`
        : count
          ? `${left - cost} left after`
          : 'each person gets them all';

  const pointsRow = `<div class="nxrow"><span class="nxl">Points</span><span class="nxchips">${presets
    .map(
      each =>
        `<button type="button" class="nxpick" data-pts="${each}" aria-pressed="${points === each && !nectarPtsBad()}">+${each}</button>`,
    )
    .join(
      '',
    )}<input type="text" inputmode="numeric" class="nxpts" id="nxPts" role="spinbutton" aria-valuemin="0" aria-valuemax="${left}" aria-valuenow="${points}" value="${esc(nectarUi.ptsTyped ?? String(points))}" autocomplete="off" spellcheck="false" aria-label="Points each"${nectarPtsBad() ? ' aria-invalid="true"' : ''}></span><small class="nxcost${short || nectarPtsBad() ? ' short' : ''}">${esc(costSays)}</small></div>`;

  const values = said.values || [];
  const full = picked.length >= NECTAR_VALUES_MAX;

  // denser (2026-12-11): smaller chips, closer, and what more than one means in their line, not under it
  const valueRow = `<div class="nxrow vals"><span class="nxl" title="One or more: each at the end of the text">${esc(said.company?.valuesName || 'Values')}</span><span class="nxchips">${values
    .map(name => {
      const on = picked.includes(name);

      return `<button type="button" class="nxpick" data-val="${esc(name)}" aria-pressed="${on}"${full && !on ? ' disabled' : ''}>#${esc(name)}</button>`;
    })
    .join('')}${picked.length > 1 ? `<small class="nxmany">${picked.length} · at the end</small>` : ''}</span></div>`;

  const drafts = nectarCfg().drafts !== false;
  const from = nectarFrom();

  const written = nectarUi.why === nectarUi.written;
  const improved = written && nectarUi.edited;

  const whySaid = nectarUi.drafting
    ? 'Claude is drafting…'
    : nectarUi.improving
      ? 'Claude is rewriting it…'
      : improved
        ? `rewritten by Claude · ${esc(nectarStyleName())}`
        : drafts && from.length && nectarUi.why && !nectarUi.edited
          ? `drafted by Claude from ${esc(from.map(person => person.prs[0].label).join(', '))} — yours to change`
          : '';

  // Draft (from the PRs), Undo (Claude's rewrite, while the box still has it), Improve (yours, in your style)
  const whyBtns = [
    drafts && count
      ? `<button type="button" class="btn sm" data-nx="draft"${nectarUi.drafting || nectarUi.improving ? ' disabled' : ''}>${nectarUi.drafting ? 'Drafting…' : nectarUi.why ? 'Draft again' : 'Draft'}</button>`
      : '',
    written && nectarUi.before != null
      ? '<button type="button" class="btn sm" data-nx="unimprove" title="What you wrote, back">Undo</button>'
      : '',
    `<button type="button" class="btn sm" data-nx="improve" title="${esc(`Claude rewrites it, ${nectarStyleName()} — Settings › Nectar`)}"${nectarCanImprove() ? '' : ' disabled'}>${nectarUi.improving ? 'Improving…' : improved ? 'Again' : 'Improve'}</button>`,
  ].join('');

  // on the form's grid (2026-12-11): the label left, the box right, under it what Claude did and its buttons, as the
  // send row under it says what goes and has Send
  const whyRow = `<div class="nxrow why"><label class="nxl" for="nxWhy">Why</label><textarea id="nxWhy" rows="2" maxlength="500" placeholder="${count ? `What ${esc(nectarNames(nectarUi.to.map(person => nectarFirst(person.name))))} did, and why it mattered` : 'What they did, and why it mattered — @ someone, # a value'}" spellcheck="true" aria-autocomplete="list" aria-controls="nxMention">${esc(nectarUi.why)}</textarea>${nectarMentionHtml()}<div class="nxwhyb"><small class="nxsaid">${whySaid}</small>${whyBtns}</div></div>`;

  // of this very shoutout alone: another word in it, and it is another
  const made = nectarMade();
  const still = nectarUi.busy ? ' disabled' : '';

  const warn =
    nectarUi.again?.of === made
      ? `<div class="nxwarn" role="alert"><b>${esc(nectarUi.again.says)}</b><button type="button" class="btn sm" data-nx="again"${still}>Send it again</button></div>`
      : nectarUi.warn?.of === made
        ? `<div class="nxwarn" role="alert"><b>Nectar’s check has doubts about it</b>${nectarUi.warn.says.map(reason => `<span>${esc(reason)}</span>`).join('')}<button type="button" class="btn sm" data-nx="anyway"${still}>Send anyway</button></div>`
        : '';

  const whyNot = nectarWhyNot(said);
  const ready = !whyNot && !nectarUi.busy;

  // the button says what it sends (2026-12-11: no ⏎ on it; ⏎ in the why still sends); beside it, condensed into one row,
  // what Nectar will read and what Send still wants
  const sendWords = count
    ? `Send ${points && !nectarPtsBad() ? `${points}${count > 1 ? ' each' : ''} ` : ''}to ${nectarNames(nectarUi.to.map(person => nectarFirst(person.name)))}`
    : 'Send';

  const goes = said.company?.approval ? 'Goes to approval first · undo for 24 h' : 'Public at once · undo for 24 h';

  return `${line}${done}${toRow}${pointsRow}${valueRow}${whyRow}${warn}<div class="nxgo"><div class="nxsum"><p class="nxgets" title="${esc(`Nectar gets: ${nectarCommand()}`)}"><code>${esc(nectarCommand())}</code></p><small class="nxnot${whyNot ? ' wants' : ''}">${esc(whyNot || goes)}</small></div><button type="button" class="btn go" data-nx="send" title="Send it · ⏎ in the why"${ready ? '' : ' disabled'}>${nectarUi.busy === 'send' ? 'Sending…' : esc(sendWords)}</button></div>${nectarFootHtml(said)}`;
}

function nectarGotHtml(said) {
  const got = said.received || [];

  const rows = got.length
    ? got
        .map(
          item =>
            `<div class="nxg"><i class="nxface">${esc(nectarInitials(item.from?.name))}</i><div><p><b>${esc(item.from?.name || 'Someone')}</b>${item.points ? ` <span class="nxpt">+${esc(item.points)}</span>` : ''}${item.values.map(name => ` <span class="nxval">#${esc(name)}</span>`).join('')}<time>${esc(dayOf(item.at) === 'Today' ? hhmm(item.at) : dayOf(item.at))}</time></p><p class="nxtext">${esc(item.text)}</p></div>${item.from?.id ? `<button type="button" class="btn sm" data-back="${esc(item.from.id)}" title="${esc(`Give ${nectarFirst(item.from.name)} a shoutout back`)}">Thank back</button>` : ''}</div>`,
        )
        .join('')
    : '<p class="nxempty">Nothing has come to you lately.</p>';

  return `<div class="nxgot">${rows}</div>${nectarFootHtml(said)}`;
}

function nectarCard() {
  const said = nectarSaid();
  const err = nectarUi.err || said.error;

  return `${nectarHeadHtml(said)}${err ? `<div class="nxerr" role="alert">${esc(err)}</div>` : ''}${
    !said.me
      ? `<p class="nxempty">${said.busy ? 'Asking Nectar…' : 'Nectar has said nothing yet.'}</p>`
      : nectarUi.tab === 'got'
        ? nectarGotHtml(said)
        : nectarGiveHtml(said)
  }`;
}

// ---- @ and # in the why (2026-12-11): the people or the values it could be, picked by a click, ↑↓ and ⏎ or ⇥ ----------
// A person picked is someone it goes to, and the why reads their first name; a value picked is one of the shoutout's,
// and leaves the why: Nectar reads the board's @s and #s alone, at the text's ends, never the why's (whyText).

/** Everyone the board knows on Nectar: those it goes to, those matched to your PRs, who shouted you out, who was found. */
function nectarKnown() {
  const said = nectarSaid();
  const out = new Map();
  const add = person => person?.id && person.username && person.id !== said.me?.id && out.set(person.id, person);

  nectarUi.to.forEach(add);
  for (const match of Object.values(said.people || {})) add(match?.id && { ...match, name: match.name || match.gh });
  for (const item of said.received || []) add(item.from);
  nectarUi.found.forEach(add);
  (nectarUi.mention?.found || []).forEach(add);
  return [...out.values()];
}

/** Those known whose name or username has a word starting with what was typed, the closest first. */
function nectarMentionList(typed) {
  const words = typed.toLowerCase();

  const score = person => {
    const name = String(person.name || '').toLowerCase();
    const user = String(person.username || '').toLowerCase();

    if (!words) return 1;
    if (name.startsWith(words) || user.startsWith(words)) return 3;
    if (name.split(/\s+/).some(part => part.startsWith(words))) return 2;
    return name.includes(words) || user.includes(words) ? 1 : 0;
  };

  return nectarKnown()
    .map(person => [score(person), person])
    .filter(([points]) => points)
    .sort((one, two) => two[0] - one[0] || String(one[1].name).localeCompare(String(two[1].name)))
    .slice(0, 6)
    .map(([, person]) => person);
}

/** The company's values a # could be: those starting with what was typed first, then those holding it. */
function nectarValueList(typed) {
  const words = typed.toLowerCase();
  const all = nectarSaid().values || [];
  const starts = all.filter(name => name.toLowerCase().startsWith(words));

  return [...starts, ...all.filter(name => !starts.includes(name) && name.toLowerCase().includes(words))]
    .slice(0, 8)
    .map(name => ({ id: name, name }));
}

function nectarMentionHtml() {
  const mention = nectarUi.mention;

  if (!mention) return '<div class="nxment" id="nxMention" hidden></div>';
  const picked = nectarValues();

  const row = (item, at) =>
    mention.kind === '#'
      ? `<button type="button" role="option" id="nxm-${at}" data-ment="${esc(item.id)}" aria-selected="${at === mention.sel}" tabindex="-1"><i class="nxhash">#</i><b>${esc(item.name)}</b><small>${picked.includes(item.name) ? 'picked' : ''}</small></button>`
      : `<button type="button" role="option" id="nxm-${at}" data-ment="${esc(item.id)}" aria-selected="${at === mention.sel}" tabindex="-1"><i>${esc(nectarInitials(item.name))}</i><b>${esc(item.name || item.username)}</b><small>@${esc(item.username)}${item.team ? ` · ${esc(item.team)}` : ''}</small></button>`;

  const empty =
    mention.kind === '#'
      ? 'No value by that name'
      : mention.asking
        ? 'Asking Nectar…'
        : mention.q.length < 3
          ? 'Type a name — Nectar is asked from three letters'
          : 'Nobody by that name';

  return `<div class="nxment" id="nxMention" role="listbox" aria-label="${mention.kind === '#' ? 'The company’s values' : 'People on Nectar'}">${mention.list.map(row).join('') || `<span class="nxnone">${esc(empty)}</span>`}</div>`;
}

/** The list redrawn where it is, the why's box untouched (the card's markup memo forgotten: setHtml). */
function nectarMentionDraw() {
  const box = $('#nxMention');

  if (!box) return;
  box.outerHTML = nectarMentionHtml();
  $('#nectarp')._drawn = null;
  const why = $('#nxWhy');
  const sel = nectarUi.mention?.list.length ? `nxm-${nectarUi.mention.sel}` : '';

  if (why) {
    if (sel) why.setAttribute('aria-activedescendant', sel);
    else why.removeAttribute('aria-activedescendant');
  }
}

/** The @ or # the caret is in, if any: which, where, and what follows it up to the caret. */
function nectarMentionAt(field) {
  const before = field.value.slice(0, field.selectionStart);
  const match = /(^|\s)([@#])([\p{L}\p{N}_.-]{0,30})$/u.exec(before);

  return match ? { kind: match[2], at: before.length - match[3].length - 1, q: match[3] } : null;
}

function nectarMentionSeek(field) {
  const found = nectarMentionAt(field);
  const was = nectarUi.mention;

  if (!found) {
    // a value typed whole, then a space: taken as if picked (2026-12-11)
    const typed = was?.kind === '#' && /^#(\S+)\s$/u.exec(field.value.slice(was.at, field.selectionStart));
    const whole = typed && (nectarSaid().values || []).find(name => name.toLowerCase() === typed[1].toLowerCase());

    if (whole) {
      was.q = typed[1];
      was.list = [{ id: whole, name: whole }];
      if (nectarMentionPick(whole, 1)) return;
    }

    if (was) {
      nectarUi.mention = null;
      nectarMentionDraw();
    }

    return;
  }

  const same = was && was.at === found.at && was.kind === found.kind;

  if (same && was.q === found.q) return; // the caret back where it was
  const mention = { ...found, found: same ? was.found : [], asking: false, sel: 0, list: [] };

  nectarUi.mention = mention; // the list of now: an answer for another is let go
  mention.list = found.kind === '#' ? nectarValueList(found.q) : nectarMentionList(found.q);
  mention.asking = found.kind === '@' && found.q.length >= 3 && !mention.list.length;
  nectarMentionDraw();
  if (found.kind === '#' || found.q.length < 3) return;

  setTimeout(async () => {
    if (nectarUi.mention !== mention) return;
    let answer = [];

    try {
      answer = await api('GET', `/api/nectar/people?q=${encodeURIComponent(found.q)}`);
    } catch {
      // not asked: the list says nobody, and the next letter asks again
    }

    if (nectarUi.mention !== mention) return;
    const on = mention.list[mention.sel]; // who ⏎ would pick stays who it picks, wherever they are in the list now

    mention.found = Array.isArray(answer) ? answer : [];
    mention.asking = false;
    mention.list = nectarMentionList(mention.q);

    if (on && !mention.list.some(person => person.id === on.id)) mention.list.splice(-1, 1, on);

    mention.sel = Math.max(
      0,
      mention.list.findIndex(person => person.id === on?.id),
    );

    nectarMentionDraw();
  }, 250);
}

/** One picked. A person: theirs is the @ and what was typed after it — their first name now — and the shoutout goes to
 *  them. A value: one of the shoutout's, the # and what was typed after it gone from the why (`more`: the space typed
 *  after a value typed whole, gone too). False when it does not fit: said, the why as it was. */
function nectarMentionPick(id, more = 0) {
  const mention = nectarUi.mention;
  const person = mention?.list.find(one => one.id === id);
  const field = $('#nxWhy');

  if (!person || !field) return false;

  const no = words => {
    nectarUi.mention = null;
    nectarMentionDraw();
    note(field, words, true);
    return false;
  };

  if (mention.kind === '#') {
    const head = field.value.slice(0, mention.at);
    const tail = field.value.slice(mention.at + 1 + mention.q.length + more);
    const now = nectarValues();

    if (!now.includes(id) && now.length >= NECTAR_VALUES_MAX) return no(`${NECTAR_VALUES_MAX} values at most`);
    nectarUi.why = head + (head === '' || /\s$/.test(head) ? tail.replace(/^\s/, '') : tail);
    nectarUi.edited = !!nectarUi.why.trim();
    nectarUi.mention = null;
    if (!now.includes(id)) nectarUi.values = [...now, id];
    nectarDraw();
    const box = $('#nxWhy');

    box?.focus({ preventScroll: true });
    box?.setSelectionRange(head.length, head.length);
    return true;
  }

  const name = nectarFirst(person.name || person.username);
  const end = mention.at + 1 + mention.q.length;
  const after = field.value.slice(end);
  const glue = /^\s/.test(after) ? '' : ' ';

  const why = `${field.value.slice(0, mention.at)}${name}${glue}${after}`;

  if (why.length > NECTAR_WHY_MAX) return no(`Too long with their name: ${NECTAR_WHY_MAX} characters at most`);
  Object.assign(nectarUi, { why, edited: true, mention: null });

  if (!nectarUi.to.some(one => one.id === person.id)) {
    nectarUi.to.push({ id: person.id, name: person.name || person.username, username: person.username });
  }

  const caret = mention.at + name.length + glue.length;

  nectarDraw();
  const box = $('#nxWhy');

  box?.focus({ preventScroll: true });
  box?.setSelectionRange(caret, caret);
  return true;
}

/** Those chosen who came from the PRs: the draft's facts. */
const nectarFrom = () =>
  nectarUi.to.map(person => person.login && nectarHelped().find(one => one.login === person.login)).filter(Boolean);

function nectarDraw() {
  if (!nectarUi.open) return;
  const box = $('#nectarp');

  const had = /** @type {HTMLInputElement | null} */ (
    box.contains(document.activeElement) ? document.activeElement : null
  );

  const caret = had?.id === 'nxFind' || had?.id === 'nxWhy' || had?.id === 'nxPts' ? had.selectionStart : null;

  const same =
    had &&
    (had.id
      ? `#${had.id}`
      : ['nx', 'nxtab', 'nxtip', 'pick', 'find', 'cand', 'add', 'drop', 'pts', 'val', 'back']
          .map(name => had.dataset[name] != null && `[data-${name}="${CSS.escape(had.dataset[name])}"]`)
          .find(Boolean));

  if (!setHtml(box, nectarCard())) return;
  nectarPlace();

  if (had) {
    const back = (same && box.querySelector(`${same}:not(:disabled)`)) || box;

    back.focus({ preventScroll: true });
    if (caret != null && back.setSelectionRange && back.type !== 'number') back.setSelectionRange(caret, caret);
  }
}

/** Over the bar, beside its segment: read, then written. */
function nectarPlace() {
  const panel = $('#nectarp');
  const rect = $('#sbNectar')?.getBoundingClientRect();
  const barTop = $('#sbar').getBoundingClientRect().top;
  const width = panel.offsetWidth || 380;
  const left = rect?.width ? Math.max(8, Math.min(rect.left, innerWidth - width - 8)) : innerWidth - width - 8;

  panel.style.left = `${Math.round(left)}px`;
  panel.style.bottom = `${Math.round(innerHeight - barTop + 6)}px`;
  panel.style.maxHeight = `${Math.round(barTop - 14)}px`;
}

/** `tab`: give or got; `to`: someone to give to as it opens — {id, name, username, login?}. */
function nectarOpen(tab = null, to = null) {
  const said = nectarSaid();

  if (!said.set || said.signedOut) return settingsAt('nectar', '#nectarTokenRow');

  if (to && !nectarUi.to.some(person => person.id === to.id)) {
    nectarUi.to.push(to);
    nectarToChanged();
  }

  if (tab) nectarUi.tab = tab;
  if (nectarUi.tab === 'got') nectarUi.unseen = false;

  if (nectarUi.open) {
    nectarDraw();
    renderBar();
    return;
  }

  barCardsClose('nectar'); // one card over the bar at a time (2026-12-11)
  nectarUi.open = true;
  nectarUi.err = null;
  nectarUi.opener = document.activeElement !== document.body ? document.activeElement : null;
  $('#nectarp').hidden = false;
  renderBar();
  nectarDraw();
  repostPane(); // the app's pages go down under it, as under a dialog
  if (inApp) post({ type: 'focus' });
  (to ? $('#nxWhy') : $('#nectarp')).focus({ preventScroll: true });
  if (to && !nectarUi.why && nectarFrom().length && nectarCfg().drafts !== false) nectarDraft();
  if (!said.busy && Date.now() - (said.at || 0) > NECTAR_OPEN_LOOK_MS) nectarAct({ act: 'look' }, 'look');
}

function nectarClose(back = false) {
  if (!nectarUi.open) return;
  const had = $('#nectarp').contains(document.activeElement);

  nectarUi.open = false;
  nectarUi.pickFor = null;
  $('#nectarp').hidden = true;
  setHtml($('#nectarp'), '');
  renderBar();
  repostPane();
  if (back && had) ($('#sbNectar') || nectarUi.opener)?.focus({ preventScroll: true });
  nectarUi.opener = null;
}

/** The server's word: the bar, the card, the settings. */
function nectarTake(said) {
  if (!said || typeof said !== 'object') return;
  if (said.rev < state.nectar?.rev) return; // an answer later than the stream's word after it

  // signed out, or in as someone else: what was being written was for the other's colleagues, with the other's points
  const gone = !said.set || said.signedOut || (said.me && nectarUi.who && said.me.id !== nectarUi.who);

  if (gone && nectarUi.who) {
    Object.assign(nectarUi, nectarBlank(), { err: null, shout: null, unseen: false });
    nectarUi.asked.clear();
  }

  if (gone) nectarUi.who = null;
  if (said.me) nectarUi.who = said.me.id;
  state.nectar = said;
  if (nectarUi.open && (!said.set || said.signedOut || said.on === false)) nectarClose();
  renderBar();
  nectarDraw();
  renderNectarSet();
}

/** Sent, undone or asked again: real, in Nectar, so the card says what it does while it does it, one at a time. `made`:
 *  what is sent (`nectarMade`): the form is cleared of that alone, not of what was typed since. */
async function nectarAct(body, busy, made = null) {
  if (nectarUi.busy) return;
  nectarUi.busy = busy;
  nectarUi.err = null;
  renderBar();
  nectarDraw();

  try {
    const said = await api('POST', '/api/nectar', body);

    if (made && made === nectarMade()) Object.assign(nectarUi, nectarBlank());
    nectarTake(said);
  } catch (error) {
    if (error.body?.warn) nectarUi.warn = { of: made, says: (error.body.suspicions || []).map(nectarDoubt) };
    else if (error.body?.again) nectarUi.again = { of: made, key: error.body.again, says: error.message };
    else if (made && !error.status) nectarUi.err = await nectarLost();
    else nectarUi.err = error.message;
  } finally {
    nectarUi.busy = null;
    renderBar();
    nectarDraw();
  }
}

/** The board's answer to a send lost on its way: Nectar may have it. Pressed again as it is, it is the same one (`key`). */
async function nectarLost() {
  await api('GET', '/api/nectar').then(nectarTake, () => {});
  return 'The board did not answer: it may have been sent. Send it again as it is, and the board looks before it does';
}

/** One of Nectar's doubts, in words: its own, as it gives them. */
const nectarDoubt = doubt =>
  typeof doubt === 'string'
    ? doubt
    : String(doubt?.reason || doubt?.message || doubt?.description || doubt?.type || 'It looks unusual to Nectar');

/** `warned`: said yes to over Nectar's doubts; `again`: to one like it that went, or may have. Both only of the one they
 *  were said of. */
function nectarSend({ warned = false, again = false } = {}) {
  const made = nectarMade();

  if (nectarWhyNot() || nectarUi.busy) return;
  if ((warned && nectarUi.warn?.of !== made) || (again && nectarUi.again?.of !== made)) return nectarDraw();

  // the same shoutout is sent under the same name till it is another; one said to go again is another
  if (nectarUi.key?.of !== made) nectarUi.key = { of: made, key: crypto.randomUUID(), again: null };
  if (again) nectarUi.key = { of: made, key: crypto.randomUUID(), again: nectarUi.again.key };
  nectarUi.again = null;

  nectarAct(
    {
      act: 'send',
      who: nectarSaid().me.id,
      key: nectarUi.key.key,
      ...(nectarUi.key.again && { again: nectarUi.key.again }),
      to: nectarUi.to.map(({ id, username }) => ({ id, username })),
      points: nectarPoints(),
      values: nectarValues(),
      why: nectarUi.why,
      ...(warned && { warned: true }),
    },
    'send',
    made,
  );
}

/** A line of thanks from Claude, from what each of those chosen did on your PRs — into the box, never sent. */
async function nectarDraft() {
  const about = nectarAbout();
  const why = nectarUi.why;
  const helped = nectarHelped();

  if (!nectarUi.to.length || nectarUi.drafting || nectarUi.improving) return;

  // each with their own PRs: whose work is whose is not for Claude to guess
  const people = nectarUi.to.map(person => ({
    name: person.name,
    prs: (person.login && helped.find(one => one.login === person.login)?.prs.slice(0, 2)) || [],
  }));

  nectarUi.err = null;
  nectarUi.drafting = true;
  nectarDraw();

  try {
    const out = await api('POST', '/api/nectar', {
      act: 'draft',
      people,
      values: nectarValues(),
    });

    // Draft may replace text already there at the click, never edits made while Claude was writing.
    if (nectarAbout() === about) {
      if (nectarUi.written !== why || nectarUi.before == null) {
        Object.assign(nectarUi, { before: why || null, beforeMine: nectarUi.edited });
      }

      nectarUi.why = out.why;
      nectarUi.written = out.why;
      nectarUi.edited = false;
    }
  } catch (error) {
    if (nectarAbout() === about) nectarUi.err = `No draft: ${error.message}`;
  } finally {
    nectarUi.drafting = false;
    nectarDraw();
  }

  // for others by now, and nothing of yours in the box: drafted for these, as it would have been
  if (nectarAbout() !== about && nectarUi.to.length && !nectarUi.why && nectarCfg().drafts !== false) nectarDraft();
}

/** Your why, rewritten by Claude in the style Settings › Nectar says (2026-12-11) — into the box, never sent; Undo
 *  puts yours back. Typed over meanwhile, the answer is let go. */
async function nectarImprove() {
  const why = nectarUi.why;
  const about = nectarAbout();

  if (!nectarCanImprove()) return;
  nectarUi.improving = true;
  nectarUi.err = null;
  nectarDraw();

  try {
    const out = await api('POST', '/api/nectar', { act: 'improve', why });

    if (nectarAbout() === about) {
      // again on a rewrite keeps the words you wrote first, for Undo
      if (nectarUi.written !== why || nectarUi.before == null) {
        Object.assign(nectarUi, { before: why, beforeMine: nectarUi.edited });
      }

      nectarUi.why = out.why;
      nectarUi.written = out.why;
      nectarUi.edited = true;
    }
  } catch (error) {
    if (nectarAbout() === about) nectarUi.err = `Not improved: ${error.message}`;
  } finally {
    nectarUi.improving = false;
    nectarDraw();
  }
}

let nectarFindTimer = 0;

/** Nectar's people by name, a breath after the last key. */
function nectarFind(typed) {
  const words = typed.replace(/^@/, ''); // @ada finds Ada (2026-12-11)

  const asked = ++nectarUi.findAsk; // whatever is on its way was for other words

  // those found for the words before go at once: ⏎ would bring in the first of them
  Object.assign(nectarUi, { q: typed, found: [], finding: words.trim().length >= 3 });
  clearTimeout(nectarFindTimer);
  if (!nectarUi.finding) return nectarDraw();

  nectarFindTimer = setTimeout(async () => {
    let found = [];
    let failed = null;

    try {
      found = await api('GET', `/api/nectar/people?q=${encodeURIComponent(words.trim())}`);
    } catch (error) {
      failed = error.message;
    }

    if (asked !== nectarUi.findAsk || nectarUi.q !== typed) return;
    Object.assign(nectarUi, { found, finding: false, ...(failed && { err: failed }) });
    nectarDraw();
  }, 250);

  nectarDraw();
}

/** Someone from the PRs into To, or out: by their match. */
function nectarTip(login) {
  const match = nectarMatch(login);

  if (!match?.id) return;
  const at = nectarUi.to.findIndex(person => person.id === match.id);

  if (at >= 0) nectarUi.to.splice(at, 1);
  else nectarUi.to.push({ id: match.id, name: match.name || login, username: match.username, login });

  nectarToChanged();
  nectarDraw();
  if (at < 0 && !nectarUi.edited && nectarCfg().drafts !== false) nectarDraft();
}

/** A GitHub login's Nectar self set by hand: someone found, or nobody. */
async function nectarPickFor(login, id, anchor) {
  try {
    nectarTake(await api('PUT', '/api/nectar/people', { who: nectarSaid().me?.id, login, id: id || null }));
  } catch (error) {
    note(anchor, error.message, true);
  }

  nectarUi.pickFor = null;
  nectarDraw();
}

$('#nectarp').addEventListener('click', event => {
  const target = event.target;
  const tab = target.closest('[data-nxtab]');

  if (tab) {
    nectarUi.tab = tab.dataset.nxtab;
    if (nectarUi.tab === 'got') nectarUi.unseen = false;
    renderBar();
    return nectarDraw();
  }

  const ment = target.closest('[data-ment]');

  if (ment) return nectarMentionPick(ment.dataset.ment);

  const pts = target.closest('[data-pts]');

  if (pts) {
    nectarUi.points = Number(pts.dataset.pts);
    nectarUi.ptsTyped = null;
    return nectarDraw();
  }

  const val = target.closest('[data-val]');

  if (val) {
    // a value in or out: one or more (2026-12-11)
    const now = nectarValues();
    const name = val.dataset.val;

    nectarUi.values = now.includes(name) ? now.filter(one => one !== name) : [...now, name].slice(0, NECTAR_VALUES_MAX);
    return nectarDraw();
  }

  const drop = target.closest('[data-drop]');

  if (drop) {
    nectarUi.to = nectarUi.to.filter(person => person.id !== drop.dataset.drop);
    nectarToChanged();
    return nectarDraw();
  }

  const add = target.closest('[data-add]');

  if (add) {
    const person = nectarUi.found.find(one => one.id === add.dataset.add);

    if (nectarUi.pickFor && person) return nectarPickFor(nectarUi.pickFor, person.id, add);

    if (person && !nectarUi.to.some(one => one.id === person.id)) {
      nectarUi.to.push(person);
      nectarToChanged();
    }

    Object.assign(nectarUi, { q: '', found: [], finding: false });
    nectarDraw();
    return $('#nxFind')?.focus();
  }

  // data-tip belongs to the board tooltip while the pointer is over any titled control.
  const tip = target.closest('[data-nxtip]');

  if (tip) return nectarTip(tip.dataset.nxtip);

  const pick = target.closest('[data-pick]');

  if (pick) {
    nectarUi.pickFor = nectarUi.pickFor === pick.dataset.pick ? null : pick.dataset.pick;
    return nectarDraw();
  }

  const cand = target.closest('[data-cand]');

  if (cand) return nectarPickFor(cand.dataset.for, cand.dataset.cand, cand);

  const find = target.closest('[data-find]');

  if (find) {
    // find them by name: what is picked then is theirs, kept (Settings › Nectar's table)
    const match = nectarMatch(find.dataset.find);

    nectarUi.pickFor = find.dataset.find;
    nectarFind(match?.gh || find.dataset.find);
    return $('#nxFind')?.focus();
  }

  const back = target.closest('[data-back]');

  if (back) {
    const item = (nectarSaid().received || []).find(one => one.from?.id === back.dataset.back);

    if (item && !nectarUi.to.some(one => one.id === item.from.id)) {
      nectarUi.to.push({ id: item.from.id, name: item.from.name, username: item.from.username });
      nectarToChanged();
    }

    nectarUi.tab = 'give';
    nectarDraw();
    return $('#nxWhy')?.focus();
  }

  const act = target.closest('[data-nx]')?.dataset.nx;

  if (act === 'look') return nectarAct({ act: 'look' }, 'look');
  if (act === 'send') return nectarSend();
  if (act === 'anyway') return nectarSend({ warned: true });
  if (act === 'again') return nectarSend({ again: true });

  if (act === 'undo') {
    // the one that button is of, whatever was sent since
    return nectarAct({ act: 'undo', who: nectarSaid().me?.id, key: target.closest('[data-key]').dataset.key }, 'undo');
  }

  if (act === 'draft') return nectarDraft();
  if (act === 'improve') return nectarImprove();

  if (act === 'unimprove') {
    Object.assign(nectarUi, {
      why: nectarUi.before ?? nectarUi.why,
      edited: nectarUi.beforeMine,
      before: null,
      beforeMine: false,
      written: null,
    });

    nectarDraw();
    return $('#nxWhy')?.focus();
  }

  if (act === 'site') return openExternal(NECTAR_URL);

  if (act === 'set') {
    nectarClose();
    return settingsAt('nectar');
  }

  if (act === 'more') {
    nectarUi.allHelped = !nectarUi.allHelped;
    return nectarDraw();
  }
});

// the list follows the caret, and goes with the box's keys; a press on a row keeps them, so the click picks
$('#nectarp').addEventListener('keyup', event => {
  if (event.target.id === 'nxWhy' && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    nectarMentionSeek(event.target);
  }
});

$('#nectarp').addEventListener('focusout', event => {
  if (event.target.id === 'nxWhy' && nectarUi.mention && !event.relatedTarget?.closest?.('#nxMention')) {
    nectarUi.mention = null;
    nectarMentionDraw();
  }

  // the points box left: it says the points again, not what was typed (after a redraw it has the keys back at once)
  if (event.target.id === 'nxPts' && nectarUi.ptsTyped != null) {
    setTimeout(() => {
      if (document.activeElement?.id === 'nxPts' || nectarUi.ptsTyped == null || nectarPtsBad()) return;
      nectarUi.ptsTyped = null;
      // A redraw here replaces the button being pressed before its click reaches the card.
      const points = $('#nxPts');

      if (points) points.value = String(nectarPoints());
      delete $('#nectarp')._drawn;
    });
  }
});

$('#nectarp').addEventListener('pointerdown', event => {
  if (event.target.closest('[data-ment]')) event.preventDefault();
});

$('#nectarp').addEventListener('input', event => {
  const field = event.target;

  if (field.id === 'nxFind') return nectarFind(field.value);

  if (field.id === 'nxWhy') {
    nectarUi.why = field.value;
    nectarUi.edited = !!field.value.trim();
    nectarMentionSeek(field);
    if (nectarUi.why !== field.value) return; // a value typed whole went into the values, and the card was drawn
    $('#nectarp .nxwarn')?.remove(); // what was said of it was said of other words
    $('#nectarp')._drawn = null;
    // what Nectar gets and whether Send can go, without drawing the box under the caret
    const gets = $('#nectarp .nxgets code');

    if (gets) {
      gets.textContent = nectarCommand();
      gets.parentElement.title = `Nectar gets: ${nectarCommand()}`;
    }

    const send = $('#nectarp [data-nx="send"]');
    const not = $('#nectarp .nxnot');
    const better = $('#nectarp [data-nx="improve"]');
    const undo = $('#nectarp [data-nx="unimprove"]');

    if (better) {
      better.disabled = !nectarCanImprove();

      if (!nectarUi.improving) {
        better.textContent = nectarUi.edited && nectarUi.why === nectarUi.written ? 'Again' : 'Improve';
      }
    }

    const said = $('#nectarp .nxsaid');

    if (said && !nectarUi.drafting && !nectarUi.improving && nectarUi.why !== nectarUi.written) said.textContent = '';

    if (undo) undo.hidden = nectarUi.why !== nectarUi.written; // typed over: Claude's is not what Undo would undo
    const whyNot = nectarWhyNot();

    if (send) send.disabled = !!whyNot || !!nectarUi.busy;

    if (not) {
      const said = nectarSaid();

      not.textContent =
        whyNot ||
        (said.company?.approval ? 'Goes to approval first · undo for 24 h' : 'Public at once · undo for 24 h');

      not.classList.toggle('wants', !!whyNot);
    }

    return;
  }

  // the points: kept as typed while the box has the keys — the card drawn round it, its caret put back (2026-12-11: a
  // number box redrawn took its caret to the start, and 25 typed read 52). 1.5 is no 15: not a number of points, it says so
  if (field.id === 'nxPts') {
    nectarUi.ptsTyped = field.value;
    if (!nectarPtsBad()) nectarUi.points = Number(field.value.trim() || 0);
    nectarDraw();
  }
});

$('#nectarp').addEventListener('keydown', event => {
  // an @'s list up: ↑↓ walk it, ⏎ or ⇥ pick (2026-12-11)
  const mention = event.target.id === 'nxWhy' && nectarUi.mention;

  if (mention && mention.list.length && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(event.key)) {
    if (event.isComposing || event.shiftKey) return;
    event.preventDefault();

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1;

      mention.sel = (mention.sel + step + mention.list.length) % mention.list.length;
      return nectarMentionDraw();
    }

    if (event.repeat) return;
    nectarMentionPick(mention.list[mention.sel].id);
    return;
  }

  if (mention && event.key === 'Enter') return event.preventDefault(); // nothing to pick yet: not a send

  if (event.target.id === 'nxPts' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault();
    const left = nectarSaid().me?.giveable ?? 0;
    const step = event.key === 'ArrowUp' ? 1 : -1;

    nectarUi.points = Math.max(0, Math.min(left, nectarPoints() + step));
    nectarUi.ptsTyped = String(nectarUi.points);
    nectarDraw();
    const box = $('#nxPts');

    return box?.setSelectionRange(box.value.length, box.value.length);
  }

  // ⏎ in the why sends (it is one line); in the finder, the first found comes in
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.target.id === 'nxWhy') {
    event.preventDefault();
    if (event.repeat) return; // held: one press
    return nectarSend();
  }

  if (event.key === 'Enter' && !event.isComposing && event.target.id === 'nxFind') {
    event.preventDefault();
    if (!event.repeat) $('#nectarp [data-add]')?.click();
  }
});

// the card put away by a click anywhere else, or esc — before the board's own esc (window's capture runs first). By id:
// the segment clicked is drawn anew under the click, and the path holds the node that was
barCard('nectar', nectarClose, ['nectarp', 'sbNectar']); // the other cards close it, and it them (2026-12-11)

document.addEventListener('click', event => {
  const path = event.composedPath();

  if (path.some(el => el instanceof Element && el.id === 'sbNectar')) {
    if (nectarSaid().signedOut) return settingsAt('nectar', '#nectarTokenRow');
    if (nectarUi.open) nectarClose(true);
    else nectarOpen(nectarUi.unseen ? 'got' : null);
    return;
  }

  if (nectarUi.open && !path.some(el => el instanceof Element && ['nectarp', 'ctxm'].includes(el.id))) nectarClose();
});

addEventListener(
  'keydown',
  event => {
    if (event.key !== 'Escape' || !nectarUi.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();

    if (nectarUi.mention) {
      nectarUi.mention = null;
      return nectarMentionDraw();
    }

    if (nectarUi.pickFor) {
      nectarUi.pickFor = null;
      return nectarDraw();
    }

    nectarClose(true);
  },
  true,
);

addEventListener('resize', () => nectarUi.open && nectarPlace());

/** A shoutout to you, or the month's end: a notification of the page's own where the server sends none (lunch's way),
 *  a click opening the card. A shoutout's is green on the bar a minute, a dot till you look. */
function nectarAlert(alert) {
  if (!alert.monthEnd) {
    const first = nectarFirst(alert.from?.name || alert.title);
    const points = /^\+(\d+)/.exec(alert.snippet || '')?.[1];

    nectarUi.shout = { at: Date.now(), words: points ? `+${points} ${first}` : first, tip: alert.title };
    nectarUi.unseen = !(nectarUi.open && nectarUi.tab === 'got');
    renderBar();
    setTimeout(renderBar, NECTAR_SHOUT_MS + 50);
  }

  if (document.visibilityState === 'visible' && document.hasFocus()) chime('reply');

  if (inApp) {
    post({
      type: 'alert',
      kind: 'nectar',
      heading: alert.heading || 'Nectar',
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

  const notification = new Notification(alert.heading || 'Nectar', {
    body: `${alert.title}\n${alert.snippet || ''}`,
    tag: 'nectar',
  });

  notification.onclick = () => {
    window.focus();
    nectarOpen(alert.monthEnd ? 'give' : 'got');
    notification.close();
  };
}

/** The people row's face, right-clicked: a shoutout to them, when Nectar knows who they are. */
function nectarFaceRows(login) {
  if (!nectarOn()) return [];
  const match = nectarMatch(login);
  const person = nectarHelped().find(one => one.login === login);

  if (!match) nectarAskMatches([{ login }]);

  return [
    match?.id
      ? {
          t: `Shout out ${match.name || login}…`,
          sub: person ? `${person.prs[0].did[0] || 'on'} ${person.prs[0].label}` : '',
          fn: () => nectarOpen('give', { id: match.id, name: match.name || login, username: match.username, login }),
        }
      : {
          t: `Shout out ${login}…`,
          off: true,
          sub: !match
            ? 'Asking Nectar who they are'
            : match.how === 'guess'
              ? 'Pick who they are in the card'
              : 'Not found on Nectar',
        },
  ];
}

// ---- Settings › Nectar ------------------------------------------------------------------------------------------

const NECTAR_HOW = {
  name: 'by name',
  you: 'you picked',
  guess: 'a guess',
  none: 'not found',
  nobody: 'not on Nectar',
};

function nectarSetHtml() {
  const said = nectarSaid();
  const config = nectarCfg();

  const group = (title, kw, rows, foot) =>
    `<section class="sgrp" data-kw="${kw}">${title ? `<h6 class="sgh">${title}</h6>` : ''}<div class="slist">${rows}</div>${foot ? `<p class="sgf">${foot}</p>` : ''}</section>`;

  const flip = (id, label, small, on, reason = '') =>
    `<div class="srow set${reason ? ' off' : ''}" id="${id}Row" data-kw="nectar ${label.toLowerCase()}"><label class="sl" for="${id}"><b>${label}</b><small>${reason || small}</small></label><input type="checkbox" class="sw" role="switch" id="${id}"${on ? ' checked' : ''}${reason ? ' disabled' : ''}></div>`;

  const outBtn = '<button type="button" class="btn danger" data-nxs="out">Sign out</button>';

  const token =
    said.set && !said.signedOut
      ? `<div class="srow set nxin" id="nectarTokenRow" data-kw="nectar token cookie sign in login a_nectar"><i class="nxmark" role="img" aria-label="done">✓</i><span class="sl"><b>Signed in</b><small>${said.me ? `as ${esc(said.me.name)} · @${esc(said.me.username)}` : 'asking Nectar who you are…'}</small></span>${outBtn}</div>`
      : `<div class="srow set" id="nectarTokenRow" data-kw="nectar token cookie sign in login a_nectar"><label class="sl" for="nectarToken"><b>Token</b><small>${said.signedOut ? '<span class="serr">Nectar signed the board out: paste a new token</span>' : 'Not signed in'}</small></label><span class="nxsess"><input type="password" id="nectarToken" autocomplete="off" spellcheck="false" placeholder="a_nectar" aria-label="Your Nectar token"><button type="button" class="btn" data-nxs="save">Save</button>${said.set ? outBtn : ''}</span></div>`;

  const how =
    'Signed in at app.nectarhr.com, the browser’s developer tools › Application › Cookies › <code>a_nectar</code>: its value. It is kept in the board’s state folder, readable by you alone, and goes to Nectar only; the board renews it now and then, as Nectar’s own page does.';

  const onRow = flip(
    'nectarOn',
    'On the bar',
    'Your points left to give this month, and the card',
    config.on !== false,
  );

  if (!said.set || said.signedOut) return group('', 'nectar shoutout points', onRow + token, how);

  const off = config.on === false ? 'Nectar is off' : '';
  const values = said.values || [];

  const usual = group(
    'A shoutout',
    'nectar points value usual default draft claude',
    `<div class="srow set${off ? ' off' : ''}" data-kw="points usual default"><label class="sl" for="nectarPoints"><b>Points</b><small>${off || 'What a new one starts with — each person gets the full amount'}</small></label><input type="number" id="nectarPoints" class="nxnum" min="1" max="100" value="${config.points || 5}"${off ? ' disabled' : ''}></div>` +
      `<div class="srow set${off ? ' off' : ''}" data-kw="value usual default ${esc(values.join(' ').toLowerCase())}"><label class="sl" for="nectarValue"><b>${esc(said.company?.valuesName || 'Value')}</b><small>${off || 'The one a new shoutout starts with'}</small></label><span class="ssel"><select id="nectarValue"${off ? ' disabled' : ''}>${values
        .map(
          name =>
            `<option value="${esc(name)}"${name === (config.value || values[0]) ? ' selected' : ''}>#${esc(name)}</option>`,
        )
        .join('')}</select></span></div>${flip(
        'nectarDrafts',
        'Claude drafts the why',
        'From what they did on your PRs — never sent till you send it',
        config.drafts !== false,
        off,
      )}`,
  );

  // how Claude writes (2026-12-11): a style of the board's or your own words, for its drafts and for Improve
  const style = config.style || 'warm';

  const writing = group(
    'Claude’s writing',
    'nectar style tone writing improve rewrite claude draft pr',
    `<div class="srow set${off ? ' off' : ''}" id="nectarStyleRow" data-kw="style tone writing improve rewrite"><label class="sl" for="nectarStyle"><b>Style</b><small>${off || 'How Claude writes the why: its drafts, and the card’s Improve on yours'}</small></label><span class="ssel"><select id="nectarStyle"${off ? ' disabled' : ''}>${NECTAR_STYLES.map(
      ([id, name]) => `<option value="${id}"${id === style ? ' selected' : ''}>${name}</option>`,
    ).join('')}</select></span></div>${
      style === 'own'
        ? `<div class="srow set${off ? ' off' : ''}" id="nectarStyleOwnRow" data-kw="style own words"><label class="sl" for="nectarStyleOwn"><b>In your words</b><small>${off || (config.styleOwn ? 'Claude writes so, keeping what you said' : 'None yet: Claude writes warm till you say how')}</small></label><input type="text" id="nectarStyleOwn" maxlength="200" autocomplete="off" placeholder="like a sports commentator, two sentences at most" value="${esc(config.styleOwn || '')}"${off ? ' disabled' : ''}></div>`
        : ''
    }${flip(
      'nectarNamePrs',
      'Drafts name the PR',
      'Its ref, like widgets#12. Off: only what the work was, whatever the style',
      config.namePrs !== false,
      off || (config.drafts === false ? 'Claude’s drafts are off' : ''),
    )}`,
  );

  const alerts = group(
    'Tell me',
    'nectar alert notification',
    flip(
      'nectarReceived',
      'When someone shouts me out',
      'A notification, and the bar green a minute',
      config.received !== false,
      off,
    ) +
      flip(
        'nectarMonthEnd',
        'Before my points go',
        'Three days before the 1st, if any are left to give — once a month',
        config.monthEnd !== false,
        off,
      ),
  );

  const people = Object.entries(said.people || {}).sort(([one], [two]) => one.localeCompare(two));

  const row = ([login, match]) => {
    const choices = [
      ...(match.id ? [{ id: match.id, name: match.name }] : []),
      ...(match.cands || []).filter(cand => cand.id !== match.id),
    ];

    return `<tr><td>${esc(login)}${match.gh ? `<small>${esc(match.gh)}</small>` : ''}</td><td><span class="ssel"><select data-login="${esc(login)}" aria-label="${esc(`${login} on Nectar`)}">${choices
      .map(
        cand => `<option value="${esc(cand.id)}"${cand.id === match.id ? ' selected' : ''}>${esc(cand.name)}</option>`,
      )
      .join(
        '',
      )}${match.id ? '' : '<option value="" selected disabled>—</option>'}<option value="-">Not on Nectar</option></select></span></td><td class="nxhow" data-how="${esc(match.how)}">${esc(NECTAR_HOW[match.how] || match.how)}</td></tr>`;
  };

  const table = people.length
    ? `<div class="srow set nxtable" data-kw="people github match colleagues"><table class="pt"><thead><tr><th>On GitHub</th><th>On Nectar</th><th>How</th></tr></thead><tbody>${people.map(row).join('')}</tbody></table></div>`
    : '<div class="srow set" data-kw="people github match"><span class="sl"><b>Nobody yet</b><small>The people on your PRs are matched as the card shows them</small></span></div>';

  return (
    group('', 'nectar shoutout points', onRow + token) +
    usual +
    writing +
    alerts +
    group(
      'People',
      'nectar people github match colleagues',
      table,
      'Matched by the name on their GitHub profile. A guess is never sent to till you pick; the card’s Find… looks for anyone else by name.',
    )
  );
}

function renderNectarSet(force = false) {
  drawSetup($('#nectarSet'), nectarSetHtml(), force);
}

/** Drawn at once, the keys in it or not, and left on the same control. */
function nectarSetAnew() {
  const had = document.activeElement?.closest('#nectarSet') && document.activeElement.id;

  renderNectarSet(true);
  if (had) $(`#${had}`)?.focus({ preventScroll: true });
}

function loadNectarSet() {
  api('GET', '/api/nectar').then(nectarTake, () => {});
}

/** Settings of Nectar's changed, `undefined` for the default: those alone, as the server has the rest — another page may
 *  have changed some since this one heard. */
const nectarPut = (patch, anchor) => putConfig({ nectarSet: edenNulls(patch) }, anchor);

$('#nectarSet').addEventListener('focusout', event => {
  if ($('#nectarSet')._stale && !$('#nectarSet').contains(event.relatedTarget)) renderNectarSet();
});

$('#nectarSet').addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'nectarToken') $('#nectarSet [data-nxs="save"]')?.click();
});

$('#nectarSet').addEventListener('change', async event => {
  const field = event.target;

  const flips = {
    nectarOn: 'on',
    nectarDrafts: 'drafts',
    nectarNamePrs: 'namePrs',
    nectarReceived: 'received',
    nectarMonthEnd: 'monthEnd',
  };

  if (flips[field.id]) return nectarPut({ [flips[field.id]]: field.checked ? undefined : false }, field);

  if (field.id === 'nectarPoints') {
    const points = Number(field.value);

    return Number.isInteger(points) && points >= 1 && points <= 100
      ? nectarPut({ points }, field)
      : note(field, '1 to 100', true);
  }

  if (field.id === 'nectarValue') return nectarPut({ value: field.value }, field);

  if (field.id === 'nectarStyle') {
    await nectarPut({ style: field.value === 'warm' ? undefined : field.value }, field);
    return nectarSetAnew(); // the box for yours comes and goes with it
  }

  if (field.id === 'nectarStyleOwn') {
    await nectarPut({ styleOwn: field.value.trim() || undefined }, field);
    return nectarSetAnew();
  }

  if (field.dataset.login) return nectarPickFor(field.dataset.login, field.value === '-' ? null : field.value, field);
});

$('#nectarSet').addEventListener('click', async event => {
  const button = event.target.closest('[data-nxs]');

  if (!button) return;

  if (button.dataset.nxs === 'out') {
    try {
      nectarTake(await api('DELETE', '/api/nectar/token'));
      renderNectarSet(true);
    } catch (error) {
      note(button, error.message, true);
    }

    return;
  }

  const box = $('#nectarToken');

  if (!box.value.trim()) return note(button, 'Paste the token first', true);
  button.disabled = true;

  try {
    nectarTake(await api('PUT', '/api/nectar/token', { token: box.value }));
    box.value = '';
    renderNectarSet(true); // signed in, the keys in the box or not
  } catch (error) {
    note(button, error.message, true);
    if (error.body?.set != null) nectarTake(error.body);
  }

  button.disabled = false;
});
