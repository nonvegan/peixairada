// ---- Nectar (2026-12-10): shoutouts — on the bar, in a card over it, and in Settings › Nectar ----------------------
// The server speaks to Nectar (server/nectar.mjs) and hands the page what it would draw — never the token. The bar says
// the points you have left to give this month: amber in the month's last days (Nectar takes back what is left on the
// 1st), green a minute when someone shouts you out, a dot till you look. The card gives: who (the people on your PRs,
// matched to Nectar by their GitHub names, or anyone found by name), the points, one of the company's values, a line of
// why — drafted by Claude from what they did, yours to change — and what Nectar will read; sent, it can be undone a day.
const nectarUi = {
  open: false,
  tab: 'give',
  to: [], // [{id, name, username, login?}]
  points: null,
  value: null,
  why: '',
  edited: false, // the why typed by you: no draft writes over it
  drafting: false,
  busy: null, // 'send' | 'undo' | 'look'
  err: null,
  warn: null, // Nectar's doubts about the one about to go: [reason]
  q: '',
  found: [],
  finding: 0,
  pickFor: null, // the GitHub login whose Nectar self is being picked
  opener: null,
  shout: null, // {at, words}: the last one to you, green on the bar a minute
  unseen: false,
  asked: new Set(), // the logins sent to be matched, once a load
};

const NECTAR_SVG =
  '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75c2.6 3.1 4.25 5.35 4.25 7.6a4.25 4.25 0 0 1-8.5 0c0-2.25 1.65-4.5 4.25-7.6ZM6 9.6a2 2 0 0 0 2 2"/></svg>';

const NECTAR_URL = 'https://app.nectarhr.com';
const NECTAR_SHOUT_MS = 60_000;
const NECTAR_HELPED = 6;
const NECTAR_PRESETS = [5, 10, 25];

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
    days: Math.ceil((next - now) / 86_400_000),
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

/** The logins the card shows that the server has not matched yet: asked, once a load. */
function nectarAskMatches(people) {
  const logins = people.map(person => person.login).filter(login => !nectarMatch(login) && !nectarUi.asked.has(login));

  if (!logins.length) return;
  for (const login of logins) nectarUi.asked.add(login);
  api('POST', '/api/nectar', { act: 'match', logins }).then(nectarTake, () => {});
}

// ---- the card -----------------------------------------------------------------------------------------------------

const nectarPoints = () => nectarUi.points ?? nectarCfg().points ?? 5;

function nectarValue() {
  const values = nectarSaid().values || [];

  if (values.includes(nectarUi.value)) return nectarUi.value;
  return values.includes(nectarCfg().value) ? nectarCfg().value : values[0] || null;
}

/** What Nectar will read, as the server will write it (commandOf): the people, the points, the value, the why. */
const nectarCommand = () =>
  [
    ...(nectarUi.to.length ? nectarUi.to.map(person => `@${person.username}`) : ['@…']),
    nectarPoints() ? `+${nectarPoints()}` : '',
    `#${nectarValue() || '…'}`,
    nectarUi.why.trim().replace(/\s+/g, ' '),
  ]
    .filter(Boolean)
    .join(' ');

function nectarHeadHtml(said) {
  const got = said.received?.length || 0;

  const tab = (key, words) =>
    `<button type="button" role="tab" data-nxtab="${key}" aria-selected="${nectarUi.tab === key}">${words}</button>`;

  return `<div class="nxhd"><b>Nectar</b><span class="nxtabs" role="tablist" aria-label="Give or received">${tab('give', 'Give')}${tab('got', `Received${got ? ` <i>${got}</i>` : ''}`)}</span><span class="nxat">${said.busy ? 'asking…' : said.at ? `read ${esc(hhmm(said.at))}` : ''}<button type="button" class="nxre" data-nx="look" title="Ask Nectar again" aria-label="Ask Nectar again"${said.busy ? ' disabled' : ''}>${ICON.reload}</button></span></div>`;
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
      act = `<button type="button" class="nxtip" data-tip="${esc(person.login)}" aria-pressed="${!!chosen}">${chosen ? 'In ✓' : 'Tip'}</button>`;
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

  return `<section class="nxhelped"><h6>Helped you lately · from your PRs</h6>${people.map(row).join('')}</section>`;
}

function nectarGiveHtml(said) {
  const left = said.me?.giveable ?? 0;
  const end = nectarMonthEnd();
  const points = nectarPoints();
  const count = nectarUi.to.length;
  const cost = points * count;
  const short = cost > left;
  const value = nectarValue();
  const sent = said.sent;
  const helped = nectarHelped().slice(0, NECTAR_HELPED);

  nectarAskMatches(helped);

  const line = `<p class="nxline"><b>${left}</b> left to give · Nectar takes back what is left on ${esc(end.day)}, in ${end.days} day${end.days === 1 ? '' : 's'}</p>`;

  const done = sent
    ? `<div class="nxsent" role="status">✓ ${esc(nectarNames(sent.to.map(nectarFirst)))} ${sent.to.length > 1 ? 'each got' : 'got'} ${sent.points ? `${sent.points} · ` : ''}#${esc(sent.value)} — ${sent.pending ? 'waiting for approval' : 'on Nectar now'}${sent.undo ? `<button type="button" class="btn sm" data-nx="undo"${nectarUi.busy ? ' disabled' : ''}>Undo</button>` : ''}</div>`
    : '';

  const chips = nectarUi.to
    .map(
      person =>
        `<span class="nxto"><i>${esc(nectarInitials(person.name))}</i>${esc(person.name)}<button type="button" data-drop="${esc(person.id)}" aria-label="${esc(`Not to ${person.name}`)}">×</button></span>`,
    )
    .join('');

  const found =
    nectarUi.q.trim().length >= 3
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
      : '';

  const presets = [...new Set([...NECTAR_PRESETS, nectarCfg().points].filter(Boolean))].sort((one, two) => one - two);

  const pointsRow = `<div class="nxrow"><span class="nxl">Points</span><span class="nxchips">${presets
    .map(
      each =>
        `<button type="button" class="nxpick" data-pts="${each}" aria-pressed="${points === each}">+${each}</button>`,
    )
    .join(
      '',
    )}<input type="number" class="nxpts" id="nxPts" min="0" max="${left}" value="${points}" aria-label="Points each"></span><small class="nxcost${short ? ' short' : ''}">${
    count > 1
      ? `${short ? `You have ${left} — ` : 'each gets the full amount · '}${count} × ${points} = ${cost}`
      : short
        ? `You have ${left}`
        : count
          ? `${left - cost} left after`
          : ''
  }</small></div>`;

  const values = said.values || [];

  const valueRow = `<div class="nxrow"><span class="nxl">${esc(said.company?.valuesName || 'Value')}</span><span class="nxchips">${values
    .map(
      name =>
        `<button type="button" class="nxpick" data-val="${esc(name)}" aria-pressed="${name === value}">#${esc(name)}</button>`,
    )
    .join('')}</span></div>`;

  const drafts = nectarCfg().drafts !== false;
  const from = nectarFrom();

  const whySaid = nectarUi.drafting
    ? 'Claude is drafting…'
    : drafts && from.length && nectarUi.why && !nectarUi.edited
      ? `drafted by Claude from ${esc(from.map(person => person.prs[0].label).join(', '))} — yours to change`
      : '';

  const whyRow = `<div class="nxrow why"><label class="nxl" for="nxWhy">Why${whySaid ? `<small> · ${whySaid}</small>` : ''}</label>${drafts && count ? `<button type="button" class="btn sm" data-nx="draft"${nectarUi.drafting ? ' disabled' : ''}>${nectarUi.why ? 'Draft again' : 'Draft'}</button>` : ''}<textarea id="nxWhy" rows="2" maxlength="500" placeholder="What they did, and why it mattered" spellcheck="true">${esc(nectarUi.why)}</textarea></div>`;

  const warn = nectarUi.warn
    ? `<div class="nxwarn" role="alert"><b>Nectar’s check has doubts about it</b>${nectarUi.warn.map(reason => `<span>${esc(reason)}</span>`).join('')}<button type="button" class="btn sm" data-nx="anyway">Send anyway</button></div>`
    : '';

  const ready = count && !short && value && nectarUi.why.trim() && !nectarUi.busy;

  const sendWords = count
    ? count > 1
      ? `Send ${count} × ${points} to ${nectarNames(nectarUi.to.map(person => nectarFirst(person.name)))}`
      : `Send ${points} to ${nectarFirst(nectarUi.to[0].name)}`
    : 'Send';

  const goes = said.company?.approval
    ? 'Goes to approval first · you can undo for 24 h'
    : 'Public at once · you can undo for 24 h';

  return `${line}${done}<div class="nxrow to"><span class="nxl">To</span><span class="nxchips">${chips}<input type="search" class="nxfind" id="nxFind" placeholder="+ someone" value="${esc(nectarUi.q)}" autocomplete="off" spellcheck="false" aria-label="Find someone on Nectar by name"></span></div>${found}${pointsRow}${valueRow}${whyRow}<p class="nxgets">Nectar gets · <code>${esc(nectarCommand())}</code></p>${warn}<div class="nxgo"><button type="button" class="btn go" data-nx="send"${ready ? '' : ' disabled'}>${nectarUi.busy === 'send' ? 'Sending…' : esc(sendWords)} <kbd>⏎</kbd></button><small>${goes}</small></div>${nectarHelpedHtml(helped)}`;
}

function nectarGotHtml(said) {
  const got = said.received || [];
  const ratio = said.company?.ratio || 10;
  const redeem = said.me?.redeemable ?? 0;

  const rows = got.length
    ? got
        .map(
          item =>
            `<div class="nxg"><i class="nxface">${esc(nectarInitials(item.from?.name))}</i><div><p><b>${esc(item.from?.name || 'Someone')}</b>${item.points ? ` <span class="nxpt">+${item.points}</span>` : ''}${item.values.map(name => ` <span class="nxval">#${esc(name)}</span>`).join('')}<time>${esc(dayOf(item.at) === 'Today' ? hhmm(item.at) : dayOf(item.at))}</time></p><p class="nxtext">${esc(item.text)}</p></div>${item.from?.id ? `<button type="button" class="btn sm" data-back="${esc(item.from.id)}" title="${esc(`Give ${nectarFirst(item.from.name)} a shoutout back`)}">Thank back</button>` : ''}</div>`,
        )
        .join('')
    : '<p class="nxempty">Nothing has come to you lately.</p>';

  return `<div class="nxgot">${rows}</div><div class="nxfoot"><span><b>${redeem}</b> to redeem · about $${(redeem / ratio).toFixed(2)}</span><button type="button" class="btn sm" data-nx="site">Open Nectar ↗</button></div>`;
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

/** Those chosen who came from the PRs: the draft's facts. */
const nectarFrom = () =>
  nectarUi.to.map(person => person.login && nectarHelped().find(one => one.login === person.login)).filter(Boolean);

function nectarDraw() {
  if (!nectarUi.open) return;
  const box = $('#nectarp');
  const had = box.contains(document.activeElement) ? document.activeElement : null;
  const caret = had?.id === 'nxFind' || had?.id === 'nxWhy' || had?.id === 'nxPts' ? had.selectionStart : null;

  const same =
    had &&
    (had.id
      ? `#${had.id}`
      : ['nx', 'nxtab', 'tip', 'pick', 'find', 'cand', 'add', 'drop', 'pts', 'val', 'back']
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
    nectarUi.warn = null;
    if (!nectarUi.edited) nectarUi.why = '';
  }

  if (tab) nectarUi.tab = tab;
  if (nectarUi.tab === 'got') nectarUi.unseen = false;

  if (nectarUi.open) {
    nectarDraw();
    renderBar();
    return;
  }

  nectarUi.open = true;
  nectarUi.err = null;
  nectarUi.opener = document.activeElement !== document.body ? document.activeElement : null;
  $('#nectarp').hidden = false;
  renderBar();
  nectarDraw();
  repostPane(); // the app's pages go down under it, as under a dialog
  if (inApp) post({ type: 'focus' });
  (to ? $('#nxWhy') : $('#nectarp')).focus({ preventScroll: true });
  if (to && !nectarUi.why && nectarFrom().length) nectarDraft();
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
  state.nectar = said;
  if (nectarUi.open && (!said.set || said.signedOut || said.on === false)) nectarClose();
  renderBar();
  nectarDraw();
  renderNectarSet();
}

/** Sent, undone or asked again: real, in Nectar, so the card says what it does while it does it. */
async function nectarAct(body, busy) {
  nectarUi.busy = busy;
  nectarUi.err = null;
  renderBar();
  nectarDraw();

  try {
    nectarTake(await api('POST', '/api/nectar', body));

    if (busy === 'send') {
      Object.assign(nectarUi, { to: [], why: '', edited: false, warn: null, q: '', found: [], points: null });
    }
  } catch (error) {
    if (error.body?.warn) nectarUi.warn = (error.body.suspicions || []).map(nectarDoubt);
    else nectarUi.err = error.message;
  }

  nectarUi.busy = null;
  renderBar();
  nectarDraw();
}

/** One of Nectar's doubts, in words: its own, as it gives them. */
const nectarDoubt = doubt =>
  typeof doubt === 'string'
    ? doubt
    : String(doubt?.reason || doubt?.message || doubt?.description || doubt?.type || 'It looks unusual to Nectar');

function nectarSend(warned = false) {
  const value = nectarValue();

  if (!nectarUi.to.length || !value || !nectarUi.why.trim()) return;

  nectarAct(
    {
      act: 'send',
      to: nectarUi.to.map(person => person.id),
      points: nectarPoints(),
      value,
      why: nectarUi.why,
      ...(warned && { warned: true }),
    },
    'send',
  );
}

/** A line of thanks from Claude, from what those chosen did on your PRs — into the box, never sent. */
async function nectarDraft() {
  const from = nectarFrom();
  const names = nectarUi.to.map(person => person.name);

  if (!names.length || nectarUi.drafting) return;
  nectarUi.drafting = true;
  nectarDraw();

  try {
    const out = await api('POST', '/api/nectar', {
      act: 'draft',
      name: nectarNames(names),
      prs: from.flatMap(person => person.prs.slice(0, 2)).slice(0, 3),
      value: nectarValue(),
    });

    if (!nectarUi.edited || !nectarUi.why.trim()) {
      nectarUi.why = out.why;
      nectarUi.edited = false;
    }
  } catch (error) {
    nectarUi.err = `No draft: ${error.message}`;
  }

  nectarUi.drafting = false;
  nectarDraw();
}

let nectarFindTimer = 0;

/** Nectar's people by name, a breath after the last key. */
function nectarFind(words) {
  nectarUi.q = words;
  clearTimeout(nectarFindTimer);

  if (words.trim().length < 3) {
    nectarUi.found = [];
    return nectarDraw();
  }

  nectarFindTimer = setTimeout(async () => {
    const asked = ++nectarUi.finding;

    try {
      const found = await api('GET', `/api/nectar/people?q=${encodeURIComponent(words.trim())}`);

      if (asked === nectarUi.finding && nectarUi.q === words) nectarUi.found = found;
    } catch (error) {
      nectarUi.err = error.message;
    }

    if (asked === nectarUi.finding) nectarUi.finding = 0;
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

  nectarUi.warn = null;
  if (!nectarUi.edited) nectarUi.why = '';
  nectarDraw();
  if (at < 0 && !nectarUi.edited && nectarCfg().drafts !== false) nectarDraft();
}

/** A GitHub login's Nectar self set by hand: someone found, or nobody. */
async function nectarPickFor(login, id, anchor) {
  try {
    nectarTake(await api('PUT', '/api/nectar/people', { login, id: id || null }));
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

  const pts = target.closest('[data-pts]');

  if (pts) {
    nectarUi.points = Number(pts.dataset.pts);
    nectarUi.warn = null;
    return nectarDraw();
  }

  const val = target.closest('[data-val]');

  if (val) {
    nectarUi.value = val.dataset.val;
    nectarUi.warn = null;
    return nectarDraw();
  }

  const drop = target.closest('[data-drop]');

  if (drop) {
    nectarUi.to = nectarUi.to.filter(person => person.id !== drop.dataset.drop);
    nectarUi.warn = null;
    if (!nectarUi.edited) nectarUi.why = '';
    return nectarDraw();
  }

  const add = target.closest('[data-add]');

  if (add) {
    const person = nectarUi.found.find(one => one.id === add.dataset.add);

    if (nectarUi.pickFor && person) return nectarPickFor(nectarUi.pickFor, person.id, add);
    if (person && !nectarUi.to.some(one => one.id === person.id)) nectarUi.to.push(person);
    Object.assign(nectarUi, { q: '', found: [], warn: null });
    nectarDraw();
    return $('#nxFind')?.focus();
  }

  const tip = target.closest('[data-tip]');

  if (tip) return nectarTip(tip.dataset.tip);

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
    }

    nectarUi.tab = 'give';
    nectarDraw();
    return $('#nxWhy')?.focus();
  }

  const act = target.closest('[data-nx]')?.dataset.nx;

  if (act === 'look') return nectarAct({ act: 'look' }, 'look');
  if (act === 'send') return nectarSend();
  if (act === 'anyway') return nectarSend(true);
  if (act === 'undo') return nectarAct({ act: 'undo' }, 'undo');
  if (act === 'draft') return nectarDraft();
  if (act === 'site') return openExternal(NECTAR_URL);
});

$('#nectarp').addEventListener('input', event => {
  const field = event.target;

  if (field.id === 'nxFind') return nectarFind(field.value);

  if (field.id === 'nxWhy') {
    nectarUi.why = field.value;
    nectarUi.edited = !!field.value.trim();
    nectarUi.warn = null;
    // what Nectar gets and whether Send can go, without drawing the box under the caret
    const gets = $('#nectarp .nxgets code');

    if (gets) gets.textContent = nectarCommand();
    const send = $('#nectarp [data-nx="send"]');
    const said = nectarSaid();

    if (send) {
      send.disabled = !(
        nectarUi.to.length &&
        nectarPoints() * nectarUi.to.length <= (said.me?.giveable ?? 0) &&
        nectarValue() &&
        nectarUi.why.trim() &&
        !nectarUi.busy
      );
    }

    return;
  }

  if (field.id === 'nxPts') {
    const points = Number(field.value);

    if (Number.isInteger(points) && points >= 0) {
      nectarUi.points = points;
      nectarDraw();
    }
  }
});

$('#nectarp').addEventListener('keydown', event => {
  // ⏎ in the why sends (it is one line); in the finder, the first found comes in
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.target.id === 'nxWhy') {
    event.preventDefault();
    return nectarSend();
  }

  if (event.key === 'Enter' && event.target.id === 'nxFind') {
    event.preventDefault();
    $('#nectarp [data-add]')?.click();
  }
});

// the card put away by a click anywhere else, or esc — before the board's own esc (window's capture runs first). By id:
// the segment clicked is drawn anew under the click, and the path holds the node that was
document.addEventListener('click', event => {
  const path = event.composedPath();

  if (path.some(el => el.id === 'sbNectar')) {
    if (nectarSaid().signedOut) return settingsAt('nectar', '#nectarTokenRow');
    if (nectarUi.open) nectarClose(true);
    else nectarOpen(nectarUi.unseen ? 'got' : null);
    return;
  }

  if (nectarUi.open && !path.some(el => ['nectarp', 'ctxm'].includes(el.id))) nectarClose();
});

addEventListener(
  'keydown',
  event => {
    if (event.key !== 'Escape' || !nectarUi.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();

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

function loadNectarSet() {
  api('GET', '/api/nectar').then(nectarTake, () => {});
}

/** The setup's nectar as it would be with `patch`: the whole of it, as a PUT replaces it. */
const nectarPut = (patch, anchor) => putConfig({ nectar: { ...nectarCfg(), ...patch } }, anchor);

$('#nectarSet').addEventListener('focusout', event => {
  if ($('#nectarSet')._stale && !$('#nectarSet').contains(event.relatedTarget)) renderNectarSet();
});

$('#nectarSet').addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'nectarToken') $('#nectarSet [data-nxs="save"]')?.click();
});

$('#nectarSet').addEventListener('change', event => {
  const field = event.target;
  const flips = { nectarOn: 'on', nectarDrafts: 'drafts', nectarReceived: 'received', nectarMonthEnd: 'monthEnd' };

  if (flips[field.id]) return nectarPut({ [flips[field.id]]: field.checked ? undefined : false }, field);

  if (field.id === 'nectarPoints') {
    const points = Number(field.value);

    return Number.isInteger(points) && points >= 1 && points <= 100
      ? nectarPut({ points }, field)
      : note(field, '1 to 100', true);
  }

  if (field.id === 'nectarValue') return nectarPut({ value: field.value }, field);
  if (field.dataset.login) return nectarPickFor(field.dataset.login, field.value === '-' ? null : field.value, field);
});

$('#nectarSet').addEventListener('click', async event => {
  const button = event.target.closest('[data-nxs]');

  if (!button) return;

  if (button.dataset.nxs === 'out') {
    try {
      nectarTake(await api('DELETE', '/api/nectar/token'));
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
  } catch (error) {
    note(button, error.message, true);
    if (error.body?.set != null) nectarTake(error.body);
  }

  button.disabled = false;
});
