// What there is to play, in the player's card and the launcher (2026-12-06, later; server/music-library.mjs). Under what
// plays, which never moves, three tabs: Library, Up next — the queue and what it plays from, a song in it skipped to — and
// Search; it comes up on the one it was left on, on Library while nothing is queued (`mlibPlace`). A song in a list,
// clicked, plays, the list going on from it; its + adds it to the queue; ··· or a right-click is the rest. An artist, an
// album or a playlist, clicked, plays too; the arrow at its end opens it in the tab (`mlib.trail`), with a way back. Only
// for a source that says it can (`caps.browse`); your library wants a sign-in that allows it (`caps.library`), asked for in
// its tab alone. In the launcher the same search is behind a star: ⏎ plays, ⌥⏎ adds to the queue, → opens an artist, album
// or playlist here.
const MFIND_STILL_MS = 250; // the typing at rest: then Spotify is asked
const MASKED_MS = 10_000; // a song started plays by then, or is not known to
const MUSIC_START_MAX = 50; // songs a start takes by name, as the server's
const MCOVERS_KEPT = 400;

const mlib = {
  tab: 'next',
  coming: false, // the card has just come up: its tab is not settled till the queue is in, or you press something
  lent: null, // the tab Library stands in for, nothing being queued
  trail: [], // what is open in the tab: [{what, title, page, err, top: the scroll left behind, from: the row it was}]
  find: { words: '' }, // the search box's: {words, found: {words, songs, artists, albums, playlists}, err, timer}
  library: null,
  libErr: null,
  asks: 0,
  asked: null, // {song, was, till, as}: the one started last from a row here, over what, and the address it plays `as`: Spotify may have another copy of it
  added: new Set(), // the songs added to the queue from the rows in sight: a tick where their + was
  rows: [], // the rows drawn, by their `data-k`: {song, …how it starts} or {thing}
  shown: '', // which view the scroller holds: another starts at its top
};

const mlaunch = { words: '' }; // the launcher's search, as `mlib.find`; `go`: ⏎ came before the answer

/** Another's music: your library, what is open and what was found with it (which playlists are yours) go. */
function mlibNew() {
  clearTimeout(mlib.find.timer);
  clearTimeout(mlaunch.timer);
  Object.assign(mlib, { library: null, libErr: null, trail: [], shown: '', lent: null, find: { words: '' } });
  mlib.asked = null;
  mlib.added.clear();
  for (const key of Object.keys(mlaunch)) delete mlaunch[key];
  mlaunch.words = '';
  musicFinds.clear();
  $('#mfindq').value = '';
}

const MTABS = [
  ['library', 'Library', '<circle cx="8" cy="8" r="5.75"/><circle cx="8" cy="8" r="1.75"/>'],
  ['next', 'Up next', '<path d="M2.5 4h11M2.5 8h11M2.5 12h7"/>'],
  ['search', 'Search', '<circle cx="7" cy="7" r="4.25"/><path d="m10.2 10.2 3.3 3.3"/>'],
];

const mglyph = paths => `<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true">${paths}</svg>`;

const HEART = 'M8 13.4C4.4 10.9 2.2 8.8 2.2 6.3A3.1 3.1 0 0 1 8 4.8a3.1 3.1 0 0 1 5.8 1.5c0 2.5-2.2 4.6-5.8 7.1Z';

const ML = {
  heart: mglyph(`<path d="${HEART}"/>`),
  liked: mglyph(`<path fill="currentColor" d="${HEART}"/>`), // Liked songs' own: full, as the heart of one saved
  plus: mglyph('<path d="M8 3.25v9.5M3.25 8h9.5"/>'),
  tick: mglyph('<path d="m3.25 8.5 3 3 6.5-7"/>'),
  more: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.5" cy="8" r="1.25"/></svg>',
  into: mglyph('<path d="m6 3.5 4.5 4.5L6 12.5"/>'),
  back: mglyph('<path d="M10 3.5 5.5 8l4.5 4.5"/>'),
  disc: mglyph('<circle cx="8" cy="8" r="5.75"/><circle cx="8" cy="8" r="1.75"/>'),
  clock: mglyph('<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>'),
};

/** The source has songs to find and start from here; your own library with it. */
const musicBrowses = () => !musicUnset() && !musicIsOff() && state.music?.caps?.browse === true;
const musicLibraryOk = () => state.music?.caps?.library === true;

// ---- covers ------------------------------------------------------------------------------------------------------------
const mcovers = new Map(); // a row's cover key -> its blob:, or the promise of one

async function coverFetch(key) {
  try {
    await keySafe();
    const response = await fetch(`/api/music/cover?k=${encodeURIComponent(key)}`, { headers: keyHeaders() });

    if (!response.ok) throw new Error('no cover');
    const url = URL.createObjectURL(await response.blob());

    mcovers.set(key, url);

    if (mcovers.size > MCOVERS_KEPT) {
      const [oldest, was] = mcovers.entries().next().value;

      mcovers.delete(oldest);
      if (typeof was === 'string') URL.revokeObjectURL(was);
    }

    return url;
  } catch {
    mcovers.delete(key); // the note stands in; asked again when next drawn
    return null;
  }
}

function coverPut(slot, url) {
  const image = new Image();

  image.alt = '';
  image.src = url;
  slot.replaceChildren(image);
}

// asked for as a row comes into sight: a long list is not fifty fetches
const coverSeen = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    const key = target.dataset.art;

    coverSeen.unobserve(target);
    if (!mcovers.has(key)) mcovers.set(key, coverFetch(key));
    Promise.resolve(mcovers.get(key)).then(url => url && coverPut(target, url));
  }
});

const coversIn = new Map(); // a box -> the slots of its last draw not seen yet

/** The covers of a box just drawn: those known at once, the rest as they come into sight; those of the draw before, which
 *  are gone, no more. */
function musicCovers(box) {
  for (const slot of coversIn.get(box) || []) coverSeen.unobserve(slot);
  const waiting = [];

  coversIn.set(box, waiting);

  for (const slot of box.querySelectorAll('[data-art]')) {
    const url = mcovers.get(slot.dataset.art);

    if (typeof url === 'string') coverPut(slot, url);
    else {
      coverSeen.observe(slot);
      waiting.push(slot);
    }
  }
}

const coverSlot = (art, cls = 'mthumb', icon = NOTE_SVG) =>
  `<span class="${cls}"${art ? ` data-art="${esc(art)}"` : ''}>${icon}</span>`;

// ---- a search ----------------------------------------------------------------------------------------------------------
const musicFinds = new Map(); // the last few searches, by their words: the card and the launcher ask once

function musicFind(words) {
  if (!musicFinds.has(words)) {
    const asked = api('GET', `/api/music/search?q=${encodeURIComponent(words)}`);

    musicFinds.set(words, asked);
    asked.catch(() => musicFinds.get(words) === asked && musicFinds.delete(words));
    if (musicFinds.size > 12) musicFinds.delete(musicFinds.keys().next().value);
  }

  return musicFinds.get(words);
}

/** A box's search (`slot`) follows its words: asked once they have been at rest, what it found before shown till then, an
 *  answer to older words dropped. */
function findFollow(slot, typed, drawn) {
  const words = typed.trim().slice(0, 200);

  if (words === slot.words) return;
  clearTimeout(slot.timer);
  Object.assign(slot, { words, err: null, go: false });

  if (!words) {
    slot.found = null;
    return;
  }

  const mine = {}; // this search's: the same words typed again after others are another

  slot.asked = mine;

  slot.timer = setTimeout(async () => {
    let found = null;
    let err = null;

    try {
      found = { ...(await musicFind(words)), words };
    } catch (error) {
      err = error.message;
    }

    if (slot.asked !== mine) return;
    Object.assign(slot, { found, err });
    drawn();
  }, MFIND_STILL_MS);
}

const findWaits = slot => !!slot.words && !slot.err && slot.found?.words !== slot.words;

// ---- the rows ----------------------------------------------------------------------------------------------------------
const mlab = words => `<h6 class="mlab">${words}</h6>`;
const msay = (words, more = '') => `<p class="msay">${words}</p>${more}`;

/** The song playing: by its address, or by its name and whose it is — Spotify plays another copy of a song where the one
 *  asked for is not to be had, and no longer says which it was. */
const isPlaying = song => {
  const track = state.music?.track;

  return !!track?.uri && (song.uri === track.uri || (song.title === track.title && song.artist === track.artist));
};

/** …and the one a press on the row is for: not another recording of the same name, unless it is what Spotify plays of the
 *  one started here. */
const isIt = song =>
  isPlaying(song) &&
  (song.uri === state.music.track.uri ||
    (mlib.asked?.as === state.music.track.uri && mlib.asked.song.uri === song.uri));

/** What plays by now: the first of that name that is not what played before is what Spotify made of the song started here,
 *  till another does. Were it the very one before, it cannot be told from a start that did nothing: its row starts it. */
function mlibHeard(track) {
  const { asked } = mlib;

  if (!asked || (asked.as && asked.as === track?.uri)) return;

  if (asked.as || Date.now() > asked.till) mlib.asked = null;
  else if (track?.title === asked.song.title && track.artist === asked.song.artist && track.uri !== asked.was) {
    asked.as = track.uri;
  }
}

/** A press on what plays pauses it, or goes on with it; on anything else, starts it (2026-12-08). Your albums have no
 *  first song: one of them at random, or songs of theirs when shuffled. */
const pressWord = (on, word = 'Play it') => (on ? (state.music.state === 'playing' ? 'Pause' : 'Play') : word);

/** A row's picture, what a press does on it under the pointer (`.mpl`): the same in every list, an icon or a number in the
 *  picture's place giving way to it. */
const pressPic = (slot, on) =>
  `<span class="mpic">${slot}<span class="mpl">${pressWord(on) === 'Pause' ? MI.pause : MI.play}</span></span>`;

/** What plays, on its row in any list — a song, an album, a playlist, a shelf —: the bars, and the word for them. */
const playsHtml = (bars = true) => `<span class="vh">, playing</span>${bars ? musicEq(state.music) : ''}`;

/** A song's row: what starts it (the whole row), and at its end the bars if it is what plays, its length — ··· in its place under the pointer — and the +. `how` says how it starts: `{nth}` the queue skipped to it, `{set}` in its album or playlist, `{list, at, name}` the
 *  songs of the list from it on. `num` its place in an album, for its cover. */
function mlibSong(song, how, num = null) {
  const key = mlib.rows.push({ song, ...how }) - 1;
  const queued = how.nth !== undefined;
  const on = !queued && isPlaying(song);
  const it = on && isIt(song);
  const added = mlib.added.has(song.uri);

  const lead =
    num === null ? coverSlot(song.art) : `<span class="mthumb num"><span class="vh">Song </span>${num}</span>`;

  const add = queued
    ? ''
    : `<button type="button" class="madd${added ? ' ok' : ''}" data-m="add" data-k="${key}" title="${added ? 'Added to the queue' : 'Add to the queue'}" aria-label="${added ? `${esc(song.title)}, added to the queue` : `Add ${esc(song.title)} to the queue`}">${added ? ML.tick : ML.plus}</button>`;

  return `<li class="mrow${on ? ' on' : ''}"><button type="button" class="mgo" data-m="song" data-k="${key}" title="${queued ? 'Skip to it' : pressWord(it)}">${pressPic(lead, it)}<span class="mw"><span class="qt">${esc(song.title)}</span><span class="qa">${esc(song.artist)}</span></span>${on ? playsHtml() : ''}<span class="qd">${mmss(song.durationMs)}</span></button><button type="button" class="mmore" data-m="more" data-k="${key}" title="More" aria-haspopup="menu" aria-label="More for ${esc(song.title)}">${ML.more}</button>${add}</li>`;
}

const isSet = thing => /^spotify:/.test(thing.uri); // an artist, an album, a playlist: not a shelf of your library

/** What plays is from this one: by its address; a shelf of your library, whose songs the board started by name, by its own,
 *  Albums by any of yours that plays (`shelf`) too. */
const isFrom = thing => {
  const from = state.music?.track && mplay.from;

  if (!from) return false;
  if (from.uri === thing.uri || from.shelf === thing.uri) return true;
  return !isSet(thing) && !from.uri && from.name === thing.title;
};

const songsWord = count => `${count} ${count === 1 ? 'song' : 'songs'}`;
const isAlbums = thing => thing.uri === 'albums';

const albumsWord = () => (state.music?.shuffle ? 'Play songs from them at random' : 'Play one of them at random');

const mlibInto = (thing, key) =>
  `<button type="button" class="minto" data-m="open" data-k="${key}" title="Open" aria-label="Open ${esc(thing.title)}">${ML.into}</button>`;

/** An artist, an album or a playlist: the row plays it, the arrow at its end opens it. */
function mlibThing(thing) {
  const key = mlib.rows.push({ thing }) - 1;
  const on = isFrom(thing);

  return `<li class="mrow${on ? ' on' : ''}"><button type="button" class="mgo mthing" data-m="playset" data-k="${key}" title="${pressWord(on)}">${pressPic(coverSlot(thing.art), on)}<span class="mw"><span class="qt">${esc(thing.title)}</span><span class="qa">${esc(thing.sub)}</span></span>${on ? playsHtml() : ''}</button>${mlibInto(thing, key)}</li>`;
}

/** A shelf of your library, a third of a line: pressed it plays, its arrow opens it. */
function mlibShelf(thing, icon, count = '') {
  const key = mlib.rows.push({ thing }) - 1;
  const on = isFrom(thing);

  return `<li class="mtile${on ? ' on' : ''}"><button type="button" class="mgo mthing" data-m="playset" data-k="${key}" title="${pressWord(on, isAlbums(thing) ? albumsWord() : undefined)}" aria-label="${pressWord(on, 'Play')} ${esc(thing.title)}${thing.sub ? `, ${esc(thing.sub)}` : ''}${on ? ', playing' : ''}"><span class="mti">${pressPic(icon, on)}<span class="qa">${esc(count)}</span>${on ? musicEq(state.music) : ''}</span><span class="qt">${esc(thing.title)}</span></button>${mlibInto(thing, key)}</li>`;
}

const MLINES = '#mlist :is(li, .mphd)'; // what a press lights and ↑ ↓ walk: the rows, and the head of what is open

const mlist = (rows, name = '') =>
  rows.length ? `<ol class="mrows"${name ? ` aria-label="${name}"` : ''}>${rows.join('')}</ol>` : '';

const mlibSongs = (list, name) => mlist(list.map((song, at) => mlibSong(song, { list, at, name })));
const mlibThings = (list, name) => mlist(list.map(mlibThing), name);

// ---- the views ---------------------------------------------------------------------------------------------------------
function nextHtml() {
  if (!state.music?.track) return msay('Nothing playing. Search has Spotify’s songs, Library your own.');
  if (mplay.queue == null) return msay('…');
  const from = mplay.from;

  const name = from
    ? `<p class="mfrom">from ${from.uri ? `<button type="button" class="mlk" data-m="go" data-id="${esc(from.uri)}" data-name="${esc(from.name)}">${esc(from.name)}</button>` : `<b>${esc(from.name)}</b>`}</p>`
    : '';

  const rows = mplay.queue.map(song => mlibSong(song, { nth: song.nth }));

  return `${name}${mlist(rows) || msay('Nothing queued')}`;
}

function searchHtml() {
  const { words, found, err } = mlib.find;

  if (!words) return msay('Songs, artists, albums and playlists — type a name.');
  if (err) return `<p class="merr" role="status">${esc(err)}</p>`;
  if (!found) return msay('Searching…');

  const parts = [
    found.songs.length && mlab('Songs') + mlibSongs(found.songs, 'your search'),
    found.artists.length && mlab('Artists') + mlibThings(found.artists),
    found.albums.length && mlab('Albums') + mlibThings(found.albums),
    found.playlists.length && mlab('Playlists') + mlibThings(found.playlists),
  ].filter(Boolean);

  return (
    parts.join('') ||
    `<div class="mask"><b>Nothing for “${esc(found.words)}”</b><p>Spotify found no song, artist, album or playlist.</p></div>`
  );
}

function libraryHtml() {
  if (!musicLibraryOk()) {
    const waits = state.music?.signingIn;

    return `<div class="mask"><b>Spotify has to say yes once more</b><p>Your playlists, liked songs and what you played lately need permissions the first sign-in did not ask for.</p><button type="button" class="btn" data-m="signin">${waits ? 'Waiting for Spotify’s page… again' : 'Sign in again'}</button></div>`;
  }

  const library = mlib.library;

  if (mlib.libErr && !library) return `<p class="merr" role="status">${esc(mlib.libErr)}</p>`;
  if (!library) return msay('Reading your library…');

  const { liked, albums } = library;

  const shelves = [
    mlibShelf({ uri: 'liked', title: 'Liked songs', sub: songsWord(liked) }, ML.liked, liked),
    mlibShelf({ uri: 'recent', title: 'Played lately', sub: 'the newest first' }, ML.clock),
    mlibShelf({ uri: 'albums', title: 'Albums', sub: `${albums} saved` }, ML.disc, albums),
  ];

  const lists = library.playlists.map(list => ({ ...list, sub: list.mine ? `${list.sub} · yours` : list.sub }));

  return `<ul class="mtiles" aria-label="Yours">${shelves.join('')}</ul>${mlibThings(lists, 'Playlists')}`;
}

/** What is open in the tab, over its songs: its cover, name and line, a row that plays it as its own row in a list does —
 *  `plays` false while it is being read, or with nothing in it. `bars`: on it, none of the rows under it being what
 *  plays. `word`: what a press does, `end`: an album's heart.
 *  @param {{ art?: string | null, icon?: string, title: string, sub?: string, plays?: boolean, on?: boolean,
 *    bars?: boolean, word?: string, end?: string }} head */
function pageHead({ art = null, icon, title, sub = '', plays = false, on = false, bars = false, word, end = '' }) {
  const slot = coverSlot(art, 'mthumb', icon);
  const words = `<span class="mw"><b>${esc(title)}</b><span class="qa">${esc(sub)}</span></span>`;

  return `<div class="mphd${on ? ' on' : ''}">${plays ? `<button type="button" class="mgo" data-m="playall" title="${pressWord(on, word)}">${pressPic(slot, on)}${words}${on ? playsHtml(bars) : ''}</button>` : `<div class="mbare">${slot}${words}</div>`}${end}</div>`;
}

/** What is open in the tab: the way back, its head, and its songs or albums. */
function pageHtml(step) {
  const before = mlib.trail.at(-2)?.title || MTABS.find(([tab]) => tab === mlib.tab)[1];
  const back = `<button type="button" class="mback" data-m="back" title="Back to ${esc(before)}">${ML.back}${esc(before)}</button>`;
  const page = step.page;

  if (!page) {
    return `${back}${pageHead({ title: step.title })}${step.err ? `<p class="merr" role="status">${esc(step.err)}</p>` : msay('…')}`;
  }

  const set = /^spotify:/.test(step.what) ? step.what : null;
  const album = set?.startsWith('spotify:album:');
  const listed = set && !set.startsWith('spotify:artist:'); // Spotify starts an artist where it likes: their songs go by name
  const songs = page.songs || [];
  const how = at => (listed ? { set } : { list: songs, at, name: page.title });

  const save = album
    ? `<button type="button" class="mpbtn mheart" data-m="save" aria-pressed="${page.saved === true}" title="${page.saved ? 'Saved — take it out of your library' : 'Save the album'}" aria-label="Save the album">${ML.heart}</button>`
    : '';

  const things = page.things || [];
  const rows = songs.map((song, at) => mlibSong(song, how(at), album ? at + 1 : null));

  const body = page.closed
    ? msay(
        'Spotify lets the board list the songs of your own playlists only. This one still plays, and its songs then show in Up next.',
      )
    : songs.length + things.length
      ? `${songs.length && things.length ? mlab('Songs') : ''}${mlist(rows)}${songs.length && things.length ? mlab('Albums') : ''}${mlibThings(things)}`
      : msay('Nothing in it.');

  const more =
    page.next == null
      ? ''
      : `<button type="button" class="btn mnext" data-m="further">${step.more ? 'Reading…' : 'Show more'}</button>`;

  const albums = isAlbums({ uri: step.what });
  const plays = !!set || songs.length > 0 || (albums && things.length > 0);

  const head = pageHead({
    ...page,
    icon: { liked: ML.liked, recent: ML.clock, albums: ML.disc }[step.what],
    word: albums ? albumsWord() : undefined,
    bars: !songs.some(isPlaying) && !things.some(isFrom),
    plays,
    on: plays && isFrom({ uri: step.what, title: page.title }),
    end: save,
  });

  return `${back}${head}${body}${step.err ? `<p class="merr" role="status">${esc(step.err)}</p>` : ''}${more}`;
}

/** The card's lower part, drawn where it changed. The search box is never redrawn: its text and caret are its own. */
function mlibDraw() {
  const box = $('#musicp .mlow');
  const show = mplay.open && musicBrowses();

  box.hidden = !show;
  if (!show) return;
  const step = mlib.trail.at(-1);

  musicPut(
    box.querySelector('.mtabs'),
    MTABS.map(
      ([tab, name, paths]) =>
        `<button type="button" role="tab" data-m="tab" data-id="${tab}" id="mtab-${tab}" aria-controls="mlist" aria-selected="${mlib.tab === tab}" tabindex="${mlib.tab === tab ? 0 : -1}">${mglyph(paths)}${name}</button>`,
    ).join(''),
  );

  box.querySelector('.mfind').hidden = mlib.tab !== 'search' || !!step;
  const list = $('#mlist');
  const waits = !step && mlib.tab === 'search' && findWaits(mlib.find); // what is there is an older search's: not to be pressed
  const view = [mlib.tab, ...mlib.trail.map(one => one.what)].join(' ');

  mlib.rows = [];

  const html = step ? pageHtml(step) : { next: nextHtml, search: searchHtml, library: libraryHtml }[mlib.tab]();

  list.setAttribute('aria-labelledby', `mtab-${mlib.tab}`);
  list.classList.toggle('waits', waits);
  list.inert = waits;

  if (musicPut(list, html)) {
    musicCovers(list);
    musicPhase(); // the bars of what plays, on its row
  }

  if (mlib.shown !== view) {
    mlib.shown = view;
    list.scrollTop = step?.top || (step ? 0 : mlib.top || 0);
  }
}

// ---- going through it --------------------------------------------------------------------------------------------------
const trailTop = () => {
  const step = mlib.trail.at(-1);

  (step || mlib).top = $('#mlist').scrollTop;
};

function mlibGo(tab) {
  Object.assign(mlib, { tab, trail: [], top: 0, shown: '' });
  mlib.added.clear();
}

/** The card comes up on the tab it was left on — on your library while nothing is queued, and back once something is. Said
 *  by what is known as it opens, then by the queue as read (`mlibQueueIn`), unless you pressed something first. */
function mlibPlace() {
  const track = state.music?.track;

  if (!mlib.coming || !musicBrowses() || (track && mplay.queueOf !== track.id)) return;
  const bare = !track || !mplay.queue?.length;
  const to = bare ? 'library' : mlib.lent;

  if (!track) mlib.coming = false; // no queue to wait for
  if (!to || to === mlib.tab) return;
  mlib.lent = bare ? mlib.tab : null;
  mlibGo(to);
}

/** The card opens: its tab, before it is drawn. */
function mlibCome() {
  mlib.coming = true;
  mlibPlace();
}

/** The queue is in: the tab settled by it, the keys going along if they were on the tabs. */
function mlibQueueIn() {
  const was = mlib.tab;
  const onTab = !!document.activeElement?.matches('#musicp [role="tab"]');

  mlibPlace();
  mlib.coming = false;
  if (mlib.tab === was) return;
  mlibDraw();
  if (mlib.tab === 'library') libraryLoad();
  if (onTab) $(`#mtab-${mlib.tab}`).focus({ preventScroll: true });
}

/** A tab picked by hand: it is the one to come back to. */
function mlibTab(tab, focus = true) {
  Object.assign(mlib, { coming: false, lent: null });
  mlibGo(tab);
  mlibDraw();
  if (tab === 'library') libraryLoad();
  if (tab === 'search' && focus) $('#mfindq').focus({ preventScroll: true });
}

async function libraryLoad() {
  if (!musicBrowses() || !musicLibraryOk()) return;
  const nth = ++mlib.asks;
  const turn = musicTurn();
  let library = null;
  let libErr = null;

  try {
    library = await api('GET', '/api/music/library');
  } catch (error) {
    libErr = error.message;
  }

  if (nth !== mlib.asks || turn !== musicTurn()) return; // asked again since, or another's music
  if (library) mlib.library = library;
  mlib.libErr = libErr;

  mlibDraw();
  if ($('#pick').open && pick.mode === 'launch') pickRender(pick.sel > 0); // its playlists, behind a star
}

/** An artist, an album, a playlist or a shelf opened in the tab, the card brought up if it was away. */
function mlibOpen(what, title, from = null) {
  if (!mplay.open) musicOpen();
  Object.assign(mlib, { coming: false, lent: null });
  if (mlib.trail.at(-1)?.what === what) return;
  trailTop();
  mlib.trail.push({ what, title, from, page: null, err: null, top: 0 });
  mlib.added.clear();
  mlibDraw();
  $('#mlist .mback')?.focus({ preventScroll: true });
  pageLoad(mlib.trail.at(-1));
}

/** One of the rows opened, by whichever of its buttons: back from it, the keys are on the row again. */
function mlibOpenRow(button) {
  const key = +button.dataset.k;
  const { thing } = mlib.rows[key];

  mlibOpen(thing.uri, thing.title, key);
}

async function pageLoad(step) {
  const from = step.page?.next || 0;

  const mine = {}; // this reading's: one begun since has its place

  Object.assign(step, { more: mine, err: null });

  try {
    const page = await api(
      'GET',
      `/api/music/open?what=${encodeURIComponent(step.what)}${from ? `&from=${from}` : ''}`,
    );

    if (step.more !== mine) return;

    if (!from) step.page = page;
    else {
      step.page.songs = [...(step.page.songs || []), ...(page.songs || [])];
      step.page.things = [...(step.page.things || []), ...(page.things || [])];
      step.page.next = page.next;
    }

    step.title = step.page.title || step.title;
  } catch (error) {
    if (step.more !== mine) return;
    step.err = error.message;
  }

  step.more = null;
  mlibDraw();
}

function mlibBack() {
  const step = mlib.trail.pop();

  if (!step) return;
  mlib.added.clear();
  mlibDraw();
  const row = step.from === null ? null : $(`#mlist .mgo[data-k="${step.from}"]`);

  (row || $('#mlist .mgo') || $('#musicp [data-m="tab"][aria-selected="true"]'))?.focus({ preventScroll: true });
}

/** The list's end in sight, scrolled to or the card made taller: its next page. */
function mlibEnd() {
  const list = $('#mlist');
  const step = mlib.trail.at(-1);

  if (!step?.page || step.page.next == null || step.more || step.err) return;
  if (list.scrollTop + list.clientHeight > list.scrollHeight - 240) pageLoad(step);
}

$('#mlist').addEventListener('scroll', mlibEnd);

// ---- its height (2026-12-07) -------------------------------------------------------------------------------------------
// The card stands on the bar, so its top edge is the handle: dragged, or ↑ ↓ with the keys on it, the rows have more room
// or less, the remote the same. Kept in prefs.musicHeight; a double-click gives the card its own again.
const MLOW_MIN = 128; // the tabs, the search box and a row
const MLOW_KEY = 42; // a row a press

/** The most there is room for: the card up to the window's top (`musicPlaceCard`), less the remote. */
const mlowMax = () =>
  Math.floor(parseFloat($('#musicp').style.maxHeight) - ($('#musicp').offsetHeight - $('#musicp .mlow').offsetHeight));

const mlowShow = () => $('#musicp').style.setProperty('--mlow-h', prefs.musicHeight ? `${prefs.musicHeight}px` : '');

function mlowSize(height) {
  prefs.musicHeight = height && Math.round(Math.min(mlowMax(), Math.max(MLOW_MIN, height)));
  mlowShow();
  mlibEnd();
}

/** The handle's numbers, for whoever hears them: as the keys come to it, and as they move it. */
function mlowSay() {
  $('#musicp .msize').ariaValueMax = String(mlowMax());
  $('#musicp .msize').ariaValueNow = String($('#musicp .mlow').offsetHeight);
}

$('#musicp .msize').addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  const grip = event.currentTarget;
  const from = event.clientY;
  const height = $('#musicp .mlow').offsetHeight;
  const was = prefs.musicHeight;
  const drag = new AbortController();

  event.preventDefault();
  grip.setPointerCapture(event.pointerId);
  grip.classList.add('drag');
  document.body.classList.add('msizing');
  mplay.drag = 'size'; // let go over the board, it is no click elsewhere

  grip.addEventListener('pointermove', ev => mlowSize(height + from - ev.clientY), { signal: drag.signal });

  // let go, taken away, or the card closed under it
  grip.addEventListener(
    'lostpointercapture',
    () => {
      drag.abort();
      grip.classList.remove('drag');
      document.body.classList.remove('msizing');
      if (prefs.musicHeight !== was) savePrefs();
    },
    { signal: drag.signal },
  );
});

$('#musicp .msize').addEventListener('dblclick', () => {
  mlowSize(null);
  savePrefs();
});

$('#musicp .msize').addEventListener('focus', mlowSay);

$('#musicp .msize').addEventListener('keydown', event => {
  const by = { ArrowUp: MLOW_KEY, ArrowDown: -MLOW_KEY }[event.key];

  if (!by || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  event.stopPropagation(); // not the rows' ↑ ↓
  mlowSize($('#musicp .mlow').offsetHeight + by);
  savePrefs();
  mlowSay();
});

mlowShow();

// ---- playing -----------------------------------------------------------------------------------------------------------
/** What is next has moved though the song may not have: read again, and once more — Spotify's queue follows late. */
function musicQueueSoon() {
  for (const ms of [500, 1800]) {
    setTimeout(() => {
      mplay.queueFor = null;
      musicQueueLoad();
    }, ms);
  }
}

/** Songs from one on, by name: what Spotify has no set for; `name` is what Up next says they are from. */
const songsFrom = (list, at, name) => ({ uris: list.slice(at, at + MUSIC_START_MAX).map(song => song.uri), name });

async function musicStart(what) {
  const done = await musicDo('start', what);

  if (done) musicQueueSoon();
  return done;
}

async function songPlay(row) {
  const { song } = row;

  if (row.nth !== undefined) {
    if (await musicDo('skip', { uri: song.uri, nth: row.nth })) musicQueueSoon();
    return;
  }

  const how = row.set ? { set: row.set, uri: song.uri } : songsFrom(row.list, row.at, row.name);

  const was = state.music?.track?.uri;

  if (!(await musicStart(how))) return;
  mlib.asked = { song, was, till: Date.now() + MASKED_MS, as: null };
  mlibHeard(state.music?.track);
}

/** What is open in the tab, from its first song; your albums as their shelf does. */
const pagePlay = ({ what, page }) =>
  page.songs?.length && !/^spotify:/.test(what)
    ? musicStart(songsFrom(page.songs, 0, page.title))
    : thingPlay({ uri: what, title: page.title });

/** What a shelf of your library starts: your albums the server's pick, by shuffle as you see it; else its songs, by name. */
async function shelfStart(thing) {
  if (isAlbums(thing)) {
    return (await api('GET', `/api/music/albums/pick?shuffle=${state.music?.shuffle === true}`)).start;
  }

  const { songs, title } = await api('GET', `/api/music/open?what=${encodeURIComponent(thing.uri)}`);

  return songs?.length ? songsFrom(songs, 0, title) : null;
}

/** An artist, an album or a playlist started; a shelf of your library — none in it, it opens and says so. */
async function thingPlay(thing) {
  if (isSet(thing)) return musicStart({ set: thing.uri });

  try {
    const start = await shelfStart(thing);

    if (!start) return mlibOpen(thing.uri, thing.title);
    await musicStart(start);
  } catch (error) {
    mplay.err = error.message;
    musicChanged();
  }
}

/** Added to the queue: its + a tick, said to a screen reader too. */
async function songAdd(song) {
  if (!(await musicDo('queue', { uri: song.uri }))) return false;
  mlib.added.add(song.uri);
  $('#msaid').textContent = `${song.title}, added to the queue`;
  mlibDraw();
  musicQueueSoon();
  return true;
}

/** Your Liked songs, or your albums, open in the tab with one more or one less: a song taken out goes where it is, and the
 *  next page starts one sooner; else it is read anew. A page on its way is of the list as it was. */
function likedMoved(step, uri, on) {
  const page = step.page;

  if (on || !page?.songs) return void pageLoad(Object.assign(step, { page: null }));
  const left = page.songs.filter(song => song.uri !== uri);
  const gone = page.songs.length - left.length;

  page.total = Math.max(0, page.total - 1);
  Object.assign(page, { songs: left, sub: songsWord(page.total), next: page.next && page.next - gone });
  step.more = null;
}

/** A song in or out of your Liked songs; a sign-in that may not goes where another is asked for. */
async function songLike(uri, on) {
  if (!musicLibraryOk()) return mlibTab('library');
  if (!(await musicDo('like', { uri, on }))) return;

  for (const step of mlib.trail) {
    if (step.what === (/^spotify:album:/.test(uri) ? 'albums' : 'liked')) likedMoved(step, uri, on);
    if (step.page && step.what === uri) step.page.saved = on; // an album's heart
  }

  if (mplay.from?.uri === uri) musicQueueSoon(); // …and whether it is Albums that plays
  mlibDraw();
  if (mplay.open) mlibEnd();
  if (mlib.library) libraryLoad();
}

async function musicSignAgain() {
  try {
    musicOut((await api('POST', '/api/music/login', {})).url);
    mplay.err = null;
  } catch (error) {
    mplay.err = error.message;
  }

  musicChanged();
}

// ---- the rest of it: a menu --------------------------------------------------------------------------------------------
const spotifyPage = uri => {
  const [, kind, id] = uri.split(':');

  return `https://open.spotify.com/${kind}/${id}`;
};

/** A menu's rows, of the music there is: of another's by the time one is pressed, nothing (`musicAway` closes it too). */
const menuOf = rows => {
  const turn = musicTurn();

  return rows.map(row => (row.fn ? { ...row, music: true, fn: () => turn === musicTurn() && row.fn() } : row));
};

/** A song's menu; with no row of its own — the song playing — none of what starts it. */
function songMenu(song, row = null) {
  const liked = song.uri === state.music?.track?.uri ? state.music.liked === true : mlib.trail.at(-1)?.what === 'liked';
  const artists = (song.artists || []).filter(artist => artist.uri).slice(0, 3);

  const rows = [
    ...(row
      ? [
          { t: row.nth === undefined ? 'Play now' : 'Skip to it', fn: () => songPlay(row) },
          { t: 'Add to the queue', fn: () => songAdd(song) },
        ]
      : []),
    ...(song.kind === 'episode'
      ? []
      : [{ t: liked ? 'Remove from Liked songs' : 'Save to Liked songs', fn: () => songLike(song.uri, !liked) }]),
    { hr: true },
    ...artists.map(artist => ({
      t: artists.length > 1 ? `Go to ${artist.name}` : 'Go to the artist',
      fn: () => mlibOpen(artist.uri, artist.name),
    })),
    ...(song.albumUri ? [{ t: 'Go to the album', fn: () => mlibOpen(song.albumUri, song.album) }] : []),
    { t: 'Open in Spotify', fn: () => musicOut(spotifyPage(song.uri)) },
  ].filter((row, index, all) => !row.hr || index > 0 || !all[0].hr);

  return menuOf(rows);
}

const thingMenu = (thing, key) =>
  menuOf([
    { t: 'Play now', fn: () => thingPlay(thing) },
    { t: 'Open it here', fn: () => mlibOpen(thing.uri, thing.title, key) },
    ...(/^spotify:/.test(thing.uri) ? [{ t: 'Open in Spotify', fn: () => musicOut(spotifyPage(thing.uri)) }] : []),
  ]);

/** The card's right-click (`ctxRows`): a row's menu, or the playing song's on its cover and names; else none. */
function musicMenuAt(target) {
  if (!musicBrowses()) return null;
  const key = target.closest('#mlist li')?.querySelector('[data-k]')?.dataset.k;
  const row = key === undefined ? null : mlib.rows[+key];

  if (row) return row.song ? songMenu(row.song, row) : thingMenu(row.thing, +key);
  const track = state.music?.track;

  return track?.uri && target.closest('.mnow') ? songMenu(track) : null;
}

/** The summary moved: signed out, nothing of yours is kept; your library just allowed, its tab reads it. */
function mlibFollow() {
  if (musicUnset()) Object.assign(mlib, { library: null, libErr: null, trail: [] });
  else if (mplay.open && mlib.tab === 'library' && musicLibraryOk() && !mlib.library && !mlib.libErr) libraryLoad();
}

// ---- presses -----------------------------------------------------------------------------------------------------------
/** A press of the card's that is this file's; false: another's. */
function mlibPress(button) {
  const { m: what, id, k } = button.dataset;
  const row = k === undefined ? null : mlib.rows[+k];
  const step = mlib.trail.at(-1);

  if (what === 'tab') mlibTab(id);
  else if (what === 'back') mlibBack();
  else if (what === 'go') mlibOpen(id, button.dataset.name);
  else if (what === 'open' && row) mlibOpenRow(button);
  else if (what === 'further' && step && !step.more) pageLoad(step);
  else if (what === 'signin') musicSignAgain();
  else if (what === 'like') songLike(state.music.track.uri, state.music.liked !== true);
  else if (what === 'save') songLike(step.what, step.page.saved !== true);
  else if (what === 'add' && row) {
    if (!mlib.added.has(row.song.uri)) songAdd(row.song);
  } else if (what === 'more' && row) {
    const at = button.getBoundingClientRect();

    ctxShow(songMenu(row.song, row), at.left, at.bottom + 2, 'music');
  } else if (what === 'playall' || ((what === 'song' || what === 'playset') && row)) {
    const line = button.closest(MLINES);

    const start = () => {
      if (line.classList.contains('on') && (!row?.song || isIt(row.song))) return musicDo('toggle');
      if (what === 'playall') return pagePlay(step);
      return row.song ? songPlay(row) : thingPlay(row.thing);
    };

    line.classList.add('going'); // pressed: lit till Spotify has answered — several skips take a second
    start().finally(() => line.classList.remove('going'));
  } else return false;

  return true;
}

// anything pressed in the lower part: it is where you want it
for (const kind of ['click', 'keydown', 'input']) {
  $('#musicp .mlow').addEventListener(kind, () => (mlib.coming = false), true);
}

$('#mfindq').addEventListener('input', event => {
  findFollow(mlib.find, event.target.value, mlibDraw);
  mlib.added.clear();
  mlib.top = 0;
  $('#mlist').scrollTop = 0;
  mlibDraw();
});

/** The rows' keys: ↑ ↓ along them, up past the first to the search box or the tabs; → into one, ← back out;
 *  the tabs' ← →. */
$('#musicp .mlow').addEventListener('keydown', event => {
  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
  const at = event.target;
  const rows = [...$('#mlist').querySelectorAll('.mgo')];
  const index = rows.indexOf(at.closest(MLINES)?.querySelector('.mgo'));
  let to = null;

  if (at.matches('[role="tab"]')) {
    const tabs = MTABS.map(([tab]) => tab);
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];

    if (by) {
      const tab = tabs[(tabs.indexOf(mlib.tab) + by + tabs.length) % tabs.length];

      mlibTab(tab, false);
      to = $(`#mtab-${tab}`);
    } else if (event.key === 'ArrowDown') to = $('#musicp .mfind:not([hidden]) input') || rows[0];
  } else if (at.id === 'mfindq') {
    if (event.key === 'ArrowDown' || event.key === 'Enter') to = rows[0];
    else if (event.key === 'ArrowUp') to = $(`#mtab-${mlib.tab}`);
  } else if (event.key === 'ArrowDown') to = rows[index + 1];
  else if (event.key === 'ArrowUp') {
    to = rows[index - 1] || $('#musicp .mfind:not([hidden]) input, #mlist .mback') || $(`#mtab-${mlib.tab}`);
  } else if (event.key === 'ArrowRight' && at.matches('.mthing')) mlibOpenRow(at);
  else if (event.key === 'ArrowLeft' && mlib.trail.length) mlibBack();
  else return;

  if (at.id === 'mfindq' && !to) return; // the box's own ← → and the rest
  event.preventDefault();
  to?.focus();
});

/** Esc in the search box with words in it empties it; else it is the card's. */
function mlibEscape() {
  const box = $('#mfindq');

  if (document.activeElement !== box || !box.value) return false;
  box.value = '';
  box.dispatchEvent(new Event('input'));
  return true;
}

// anything typed there since, a ⏎ that waits for its answer is of something else
$('#pickq').addEventListener('input', () => (mlaunch.go = false));

// ---- in the launcher, behind a star ------------------------------------------------------------------------------------
/** The launcher's rows for `* words`: your own playlists by name, the songs found, the artists, albums and playlists; with
 *  no words, your playlists and what the player does. */
function musicLaunchRows(typed) {
  const words = typed.trim().toLowerCase();

  if (!musicBrowses()) return musicRows().map(action => ({ kind: 'action', id: `ac:${action.name}`, ...action }));

  if (musicLibraryOk() && !mlib.library && !mlaunch.library) {
    mlaunch.library = true; // once a page: the tab reads it anew
    libraryLoad();
  }

  findFollow(mlaunch, typed, () => {
    if (!$('#pick').open || pick.mode !== 'launch') return;
    pickRender(pick.sel > 0); // the first row stays the first, whatever it was
    const item = pick.list[pick.sel];

    if (mlaunch.go && MLAUNCH_KINDS.includes(item?.kind)) musicLaunchGo(item);
  });

  const mine = (mlib.library?.playlists || [])
    .filter(list => words.split(/\s+/).every(word => list.title.toLowerCase().includes(word)))
    .map(list => ({ kind: 'mine', id: `mi:${list.uri}`, thing: list }));

  // yours first: they are known at once, so nothing moves under the selection when the answer lands
  if (!words) return [...mine, ...musicRows().map(action => ({ kind: 'action', id: `ac:${action.name}`, ...action }))];
  const found = mlaunch.found;
  const own = new Set(mine.map(item => item.thing.uri));

  return [
    ...mine,
    ...(found?.songs || []).map((song, at, list) => ({ kind: 'song', id: `sg:${song.uri}`, song, list, at })),
    ...[...(found?.artists || []), ...(found?.albums || []), ...(found?.playlists || [])]
      .filter(thing => !own.has(thing.uri))
      .map(thing => ({ kind: 'set', id: `st:${thing.uri}`, thing })),
  ];
}

/** What the launcher says under a star with no row: the search on its way, its failure, or nothing found. */
const musicLaunchSay = () =>
  !musicBrowses()
    ? 'music is not set up — Settings › Music'
    : mlaunch.err || (findWaits(mlaunch) ? 'searching Spotify…' : `nothing for “${mlaunch.words}”`);

const MLAUNCH_KINDS = ['song', 'set', 'mine'];

const MLAUNCH_FOOT =
  '<kbd>⏎</kbd> play now <kbd>⌥⏎</kbd> add to the queue <kbd>→</kbd> open an artist, album or playlist';

/** What is found is an older search's: none of it to be pressed. */
const launchOld = item => findWaits(mlaunch) && item?.kind !== 'mine';

/** ⏎ on one of those rows — on none yet, or on the first of an older answer, the one on its way has it. */
function musicLaunchGo(item) {
  if (launchOld(item)) {
    if (pick.sel === 0) mlaunch.go = true;
    return;
  }

  if (!item) return;
  $('#pick').close();
  musicStart(item.kind === 'song' ? songsFrom(item.list, item.at, 'your search') : { set: item.thing.uri });
}

/** ⌥⏎: added to the queue, the launcher staying up for the next. */
async function musicLaunchAdd(item) {
  if (launchOld(item)) return;
  if (item.kind !== 'song') return note($('#pickq'), 'Spotify queues a song at a time — ⏎ plays it, → opens it', true);
  if (await songAdd(item.song)) $('#pick').open && pickRender(true);
}

/** →: an artist, album or playlist in the card, the search behind it. */
function musicLaunchInto(item) {
  if (launchOld(item)) return;
  $('#pick').close();

  if (item.kind === 'set') {
    mlib.find = { words: mlaunch.words, found: mlaunch.found };
    $('#mfindq').value = mlaunch.words;
  }

  if (!mplay.open) musicOpen();
  mlibTab(item.kind === 'set' ? 'search' : 'library', false);
  mlibOpen(item.thing.uri, item.thing.title);
}
