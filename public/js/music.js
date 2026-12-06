// Music on the board (2026-12-06): what plays, from the source Settings › Music names (Spotify first), and its remote.
// The server is the remote's hand (server/music.mjs): the page draws what it says — the snapshot's `music`, each
// `music` event — counts the progress itself between them, and asks `/api/music` for each press. Where it lives is
// yours (prefs.musicPlace): the status bar's right, before the usage (the default), its left, a strip at the chat
// list's foot, or nowhere till called (⌥⌘Q, the launcher). Its segment in three looks (prefs.musicSeg): bars and
// title · artist, the cover and the title, the note alone with the title on hover. A press opens the player — the
// compact card: the cover, title, artist, album, the seek bar, back · play · next, the volume, the device, Up next —;
// with no source or no sign-in yet, Settings › Music. ⌥⌘Q opens it, and pressed again plays or pauses.
const mplay = {
  open: false,
  art: null, // {id, url}: the cover shown, a blob: of the server's bytes (the CSP lets in no new host)
  artFor: null, // the track whose cover was asked for
  queue: null,
  queueFor: null,
  devices: null,
  devOpen: false,
  err: null, // the last press's failure, in the source's words
  drag: null, // the range being moved by hand: its value is left alone
  opener: null,
};

const MUSIC_NAMES = { spotify: 'Spotify' };

const NOTE_SVG =
  '<svg class="ic mnote" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.25 3.6 13.75 1.8v8.4h-1.5V4.95L6.75 6.2v5.7h-1.5Z"/><ellipse cx="4.3" cy="11.9" rx="2.05" ry="1.6"/><ellipse cx="11.3" cy="10.3" rx="2.05" ry="1.6"/></svg>';

const MI = {
  prev: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3h1.6v10H3Zm10 .2v9.6L5.4 8Z"/></svg>',
  next: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M13 3h-1.6v10H13ZM3 3.2v9.6L10.6 8Z"/></svg>',
  play: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.6v10.8L13.2 8Z"/></svg>',
  pause:
    '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.75h2.75v10.5H4Zm5.25 0H12v10.5H9.25Z"/></svg>',
  vol: '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6.25h2.25L8 3.5v9L4.75 9.75H2.5Z"/><path d="M10.5 5.75a3.2 3.2 0 0 1 0 4.5M12.4 4a5.6 5.6 0 0 1 0 8"/></svg>',
  device:
    '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="1.75" width="8" height="12.5" rx="1.75"/><circle cx="8" cy="9.75" r="2"/><path d="M8 4.5v.01"/></svg>',
};

/** 3:07, or 1:02:03 past the hour (an episode). */
function mmss(ms) {
  const all = Math.max(0, Math.floor((ms || 0) / 1000));
  const hours = Math.floor(all / 3600);
  const mins = Math.floor((all % 3600) / 60);
  const secs = String(all % 60).padStart(2, '0');

  return hours ? `${hours}:${String(mins).padStart(2, '0')}:${secs}` : `${mins}:${secs}`;
}

/** Where the track is now: the server's place, and the time since it was said while it plays. */
function musicAt(music = state.music) {
  if (!music?.track) return 0;
  const at = music.state === 'playing' ? music.progressMs + Date.now() - music.at : music.progressMs;

  return Math.max(0, Math.min(music.track.durationMs || at, at));
}

/** Nothing to play yet: no source, its app's ID or a sign-in missing — a press goes to Settings › Music. */
const musicUnset = (music = state.music) => !music || music.state === 'off' || !!music.needs;

/** The words a segment's tooltip and the strip say for what plays. */
function musicWords(music) {
  const name = MUSIC_NAMES[music?.source] || 'Music';

  if (!music || music.state === 'off') return 'Music — set it up in Settings › Music';
  if (music.needs === 'clientId') return `${name} — your app’s client ID, in Settings › Music`;
  if (music.needs === 'signin') return `${name} — sign in, in Settings › Music`;
  const track = music.track;

  if (!track) {
    return `${name} — nothing playing${music.error ? ` (${music.error.words})` : ''}. Click for the player (⌥⌘Q)`;
  }

  const how =
    music.ducked === 'pause'
      ? ', paused while a chat asks you'
      : music.ducked === 'lower'
        ? ', lowered while a chat asks you'
        : music.state === 'paused'
          ? ', paused'
          : '';

  return `${track.title} — ${track.artist}${how}${music.device ? ` · on ${music.device.name}` : ''}. Click for the player (⌥⌘Q)`;
}

/** What the segment shows, in the look picked: bars and title · artist, the cover and the title, or the note alone. */
function musicInner(music, look) {
  const track = music?.track;

  if (musicUnset(music) || !track) return NOTE_SVG;
  const paused = music.state !== 'playing';

  if (look === 'note') return `${NOTE_SVG}<span class="vh">${esc(track.title)}</span>`;

  if (look === 'cover') {
    const cover =
      mplay.art?.id === track.id
        ? `<img class="mcov" src="${esc(mplay.art.url)}" alt="">`
        : `<span class="mcov none">${NOTE_SVG}</span>`;

    return `${cover}<span class="mt"><b>${esc(track.title)}</b></span>`;
  }

  return `<span class="meq${paused ? ' still' : ''}" aria-hidden="true"><i></i><i></i><i></i></span><span class="mt"><b>${esc(track.title)}</b> · ${esc(track.artist)}</span>`;
}

/** The status bar's segment, in its place (`right` or `left`), else none. */
function musicSeg(place) {
  const music = state.music;

  if (prefs.musicPlace !== place || !music) return [];
  const quiet = musicUnset(music) || !music.track;

  return [
    `<button class="seg mus${quiet ? ' quiet' : ''}${music.state === 'playing' ? ' playing' : ''}${mplay.open ? ' on' : ''}" id="sbMusic" data-look="${prefs.musicSeg}" aria-haspopup="dialog" aria-expanded="${mplay.open}" title="${esc(musicWords(music))}">${musicInner(music, prefs.musicSeg)}</button>`,
  ];
}

/** The strip at the chat list's foot: the segment's look, and play · pause beside it. */
function musicStrip() {
  const strip = $('#mstrip');
  const music = state.music;
  const show = prefs.musicPlace === 'list' && !!music;

  strip.hidden = !show;
  if (!show) return setHtml(strip, '');
  const track = !musicUnset(music) && music.track;
  const playing = music.state === 'playing';

  setHtml(
    strip,
    `<button type="button" class="msopen${track ? '' : ' quiet'}${mplay.open ? ' open' : ''}" data-look="${prefs.musicSeg}" aria-haspopup="dialog" aria-expanded="${mplay.open}" title="${esc(musicWords(music))}">${musicInner(music, prefs.musicSeg === 'note' ? 'bars' : prefs.musicSeg)}${track ? '' : `<span class="mt">${musicUnset(music) ? 'Music' : 'Nothing playing'}</span>`}</button>${
      track
        ? `<button type="button" class="mpbtn mspp" data-m="toggle" title="${playing ? 'Pause' : 'Play'} · ⌥⌘Q" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? MI.pause : MI.play}</button>`
        : ''
    }`,
  );
}

/** The player's card. */
function musicPanelHtml() {
  const music = state.music || { state: 'off' };
  const name = MUSIC_NAMES[music.source] || 'Music';

  const head = `<div class="mhd"><b>${esc(name)}</b><span class="mon">${music.device ? `on ${esc(music.device.name)}` : ''}</span><button type="button" class="mpbtn mx" data-m="close" title="Close · esc" aria-label="Close">×</button></div>`;

  if (musicUnset(music)) {
    return `${head}<div class="mnone"><p>${esc(musicWords(music).replace(/^[^—]+— /, ''))}.</p><button type="button" class="btn" data-m="settings">Settings › Music</button></div>`;
  }

  const said = mplay.err || (music.error && music.error.why !== 'signin' ? music.error.words : null);
  const err = said ? `<p class="merr" role="status">${esc(said)}</p>` : '';

  const ducked = music.ducked
    ? `<p class="mducked">${music.ducked === 'pause' ? 'Paused while a chat asks you' : 'Lowered while a chat asks you'} — Settings › Music</p>`
    : '';

  const device = music.device;
  const volOff = !device || device.canVolume === false || device.volume == null;

  const devices = !mplay.devOpen
    ? ''
    : `<ul class="mdevs" aria-label="Play on">${
        mplay.devices == null
          ? '<li class="mqnone">Asking Spotify…</li>'
          : !mplay.devices.length
            ? '<li class="mqnone">No Spotify app is open — start one, here or on another device</li>'
            : mplay.devices
                .map(
                  one =>
                    `<li><button type="button" class="mdv${one.active ? ' on' : ''}" data-m="device" data-id="${esc(one.id)}" aria-pressed="${one.active}">${esc(one.name)}<small>${esc(one.here ? 'this computer' : one.kind || '')}</small></button></li>`,
                )
                .join('')
      }</ul>`;

  const track = music.track;
  const playing = music.state === 'playing';

  const controls = `<div class="mctl"><button type="button" class="mpbtn" data-m="prev" title="Back" aria-label="Back"${track ? '' : ' disabled'}>${MI.prev}</button><button type="button" class="mpbtn mpp" data-m="toggle" title="${playing ? 'Pause' : 'Play'} · ⌥⌘Q" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? MI.pause : MI.play}</button><button type="button" class="mpbtn" data-m="next" title="Next" aria-label="Next"${track ? '' : ' disabled'}>${MI.next}</button><span class="mvol${volOff ? ' off' : ''}" title="${volOff ? 'This device takes no volume from here' : 'Volume'}">${MI.vol}<input type="range" data-m="volume" min="0" max="100" step="1" aria-label="Volume"${volOff ? ' disabled' : ''}></span><button type="button" class="mpbtn mdev${mplay.devOpen ? ' on' : ''}" data-m="devices" aria-expanded="${mplay.devOpen}" title="Play on another device" aria-label="Play on another device">${MI.device}</button></div>`;

  if (!track) {
    return `${head}<div class="mnone"><p>Nothing playing${device ? '' : ' on any device'}.</p></div>${controls}${devices}${err}`;
  }

  const cover =
    mplay.art?.id === track.id
      ? `<img src="${esc(mplay.art.url)}" alt="The cover of ${esc(track.album || track.title)}">`
      : NOTE_SVG;

  const queue = `<div class="mq"><h6>Up next</h6>${
    mplay.queue == null
      ? '<p class="mqnone">…</p>'
      : !mplay.queue.length
        ? '<p class="mqnone">Nothing queued</p>'
        : `<ol>${mplay.queue.map(one => `<li><span class="qt">${esc(one.title)}</span><span class="qa">${esc(one.artist)}</span><span class="qd">${mmss(one.durationMs)}</span></li>`).join('')}</ol>`
  }</div>`;

  return `${head}<div class="mnow"><div class="mcover">${cover}</div><div class="mmeta"><b class="mtt" title="${esc(track.title)}">${esc(track.title)}</b><span class="mar">${esc(track.artist)}</span><span class="mal">${esc(track.album)}</span></div></div><div class="mseek"><span class="mpos">${mmss(0)}</span><input type="range" data-m="seek" min="0" max="${track.durationMs}" step="1000" aria-label="Position in the track"><span class="mdur">${mmss(track.durationMs)}</span></div>${controls}${devices}${ducked}${err}${queue}`;
}

/** The card drawn, the keys kept where they were, its ranges set (their values are never markup: a draw on each second
 *  would rebuild it under a drag). */
function musicDraw() {
  const panel = $('#musicp');

  if (!mplay.open) return;
  const had = panel.contains(document.activeElement) ? document.activeElement : null;

  const which = had?.dataset.m
    ? `[data-m="${had.dataset.m}"]${had.dataset.id ? `[data-id="${CSS.escape(had.dataset.id)}"]` : ''}`
    : null;

  setHtml(panel, musicPanelHtml());
  if (which && !panel.contains(had)) panel.querySelector(which)?.focus();
  musicTickUi(true);
}

/** Each second while the card shows: the place in the track, and the volume as said (neither under a drag). */
function musicTickUi(all = false) {
  if (!mplay.open) return;
  const panel = $('#musicp');
  const music = state.music;
  const seek = panel.querySelector('[data-m="seek"]');

  if (seek && mplay.drag !== 'seek') {
    const at = musicAt(music);

    seek.value = String(at);
    seek.style.setProperty('--p', String(music.track?.durationMs ? at / music.track.durationMs : 0));
    panel.querySelector('.mpos').textContent = mmss(at);
  }

  const vol = panel.querySelector('[data-m="volume"]');

  if (all && vol && mplay.drag !== 'volume') {
    vol.value = String(music?.device?.volume ?? 0);
    vol.style.setProperty('--p', String((music?.device?.volume ?? 0) / 100));
  }
}

setInterval(() => {
  if (mplay.open && state.music?.state === 'playing') musicTickUi();
}, 1000);

/** The card over the bar, beside what opened it: its segment, the strip, else the bar's right end. Read, then write. */
function musicPlaceCard() {
  const panel = $('#musicp');
  const anchor = $('#sbMusic') || ($('#mstrip').hidden ? null : $('#mstrip'));
  const seen = anchor?.getBoundingClientRect();
  const rect = seen?.height ? seen : null; // the strip out of the layout with the list (⌥⌘B, Space): the bar's end
  const width = panel.offsetWidth || 340;
  const barTop = $('#sbar').getBoundingClientRect().top;
  const left = rect ? Math.max(8, Math.min(rect.left, innerWidth - width - 8)) : innerWidth - width - 8;
  const bottom = innerHeight - Math.min(rect ? rect.top : barTop, barTop) + 6;

  panel.style.left = `${Math.round(left)}px`;
  panel.style.bottom = `${Math.round(bottom)}px`;
}

function musicOpen() {
  if (musicUnset()) return settingsAt('music', '#musicSrcRow');
  if (mplay.open) return;
  mplay.open = true;
  mplay.err = null;
  mplay.opener = document.activeElement !== document.body ? document.activeElement : null;
  const panel = $('#musicp');

  panel.hidden = false;
  musicDraw();
  musicPlaceCard();
  renderBar();
  musicStrip();
  repostPane(); // the app's pages go down under it, as under a dialog
  if (inApp) post({ type: 'focus' });
  panel.querySelector('[data-m="toggle"]')?.focus({ preventScroll: true });
  mplay.queueFor = null;
  musicQueueLoad();
}

function musicClose(back = false) {
  if (!mplay.open) return;
  mplay.open = false;
  mplay.devOpen = false;
  mplay.drag = null;
  const panel = $('#musicp');
  const had = panel.contains(document.activeElement);

  panel.hidden = true;
  setHtml(panel, '');
  renderBar();
  musicStrip();
  repostPane();
  if (back && had && mplay.opener?.isConnected) mplay.opener.focus({ preventScroll: true });
  mplay.opener = null;
}

/** ⌥⌘Q: the player, and pressed again from it, play or pause; not set up, Settings › Music. */
function musicKey() {
  if (musicUnset()) return settingsAt('music', '#musicSrcRow');
  if (mplay.open) musicDo('toggle');
  else musicOpen();
}

/** A press on the remote: the summary after it, said at once; a failure in the card, in the source's words. */
async function musicDo(what, extra = {}) {
  try {
    state.music = await api('POST', '/api/music', { do: what, ...extra });
    mplay.err = null;
  } catch (error) {
    mplay.err = error.message;
    if (!mplay.open && !musicUnset()) note($('#sbMusic') || $('#mstrip') || $('#sbar'), error.message, true);
  }

  musicChanged();
}

async function musicQueueLoad() {
  const id = state.music?.track?.id || null;

  if (!mplay.open || !id || mplay.queueFor === id) return;
  mplay.queueFor = id;

  try {
    const queue = (await api('GET', '/api/music/queue')).queue;

    if (mplay.queueFor === id) mplay.queue = queue;
  } catch {
    if (mplay.queueFor === id) mplay.queue = [];
  }

  musicDraw();
}

async function musicDevicesLoad() {
  mplay.devOpen = !mplay.devOpen;
  mplay.devices = null;
  musicDraw();
  if (!mplay.devOpen) return;

  try {
    mplay.devices = (await api('GET', '/api/music/devices')).devices;
  } catch (error) {
    mplay.devOpen = false;
    mplay.err = error.message;
  }

  musicDraw();
}

/** The cover of what plays, as a blob: of the server's bytes — once per track. */
async function musicArtLoad() {
  const track = state.music?.track;
  const id = track?.art ? track.id : null;

  if (id === mplay.artFor) return;
  mplay.artFor = id;
  if (!id) return;

  try {
    await keySafe();
    const response = await fetch(`/api/music/art?id=${encodeURIComponent(id)}`, { headers: keyHeaders() });

    if (!response.ok) return;
    const blob = await response.blob();

    if (mplay.artFor !== id) return;
    if (mplay.art) URL.revokeObjectURL(mplay.art.url);
    mplay.art = { id, url: URL.createObjectURL(blob) };
    renderBar();
    musicStrip();
    musicDraw();
  } catch {} // no cover: the note stands in
}

/** What plays moved, or the setup: every place it shows follows. */
function musicChanged() {
  renderBar();
  musicStrip();
  musicDraw();
  musicSetSync();
  musicArtLoad();
  musicQueueLoad();
}

/** The launcher's rows: the player, and while something plays, play · pause and the next track. */
function musicRows() {
  const music = state.music;
  const set = () => settingsAt('music', '#musicSrcRow');

  if (musicUnset(music)) {
    return [{ name: 'Music — set it up', sub: ` — ${musicWords(music).replace(/^[^—]+— /, '')}`, fn: set }];
  }

  const track = music.track;

  return [
    { name: 'Music — the player', sub: track ? ` — ${track.title}` : ' — nothing playing', hint: '⌥⌘Q', fn: musicOpen },
    ...(track
      ? [
          {
            name: music.state === 'playing' ? 'Pause the music' : 'Play the music',
            sub: ` — ${track.title}, ${track.artist}`,
            fn: () => musicDo('toggle'),
          },
          { name: 'Next track', sub: ` — after ${track.title}`, fn: () => musicDo('next') },
        ]
      : []),
  ];
}

// ---- presses -----------------------------------------------------------------------------------------------------------
function musicPress(button) {
  const what = button.dataset.m;

  if (what === 'close') return musicClose(true);

  if (what === 'settings') {
    musicClose();
    return settingsAt('music', '#musicSrcRow');
  }

  if (what === 'devices') return musicDevicesLoad();

  if (what === 'device') {
    mplay.devOpen = false;
    return musicDo('device', { id: button.dataset.id });
  }

  if (['toggle', 'play', 'prev', 'next'].includes(what)) musicDo(what);
}

$('#musicp').addEventListener('click', event => {
  const button = event.target.closest('button[data-m]');

  if (button && !button.disabled) musicPress(button);
});

for (const kind of ['pointerdown', 'input']) {
  $('#musicp').addEventListener(kind, event => {
    const range = event.target.closest('input[type="range"]');

    if (!range) return;
    mplay.drag = range.dataset.m;
    range.style.setProperty('--p', String(range.value / (Number(range.max) || 1)));
    if (range.dataset.m === 'seek') $('#musicp .mpos').textContent = mmss(Number(range.value));
  });
}

$('#musicp').addEventListener('change', event => {
  const range = event.target.closest('input[type="range"]');

  if (!range) return;
  mplay.drag = null;
  if (range.dataset.m === 'seek') musicDo('seek', { ms: Math.round(Number(range.value)) });
  if (range.dataset.m === 'volume') musicDo('volume', { pct: Math.round(Number(range.value)) });
});

$('#sbar').addEventListener('click', event => {
  if (!event.target.closest('#sbMusic')) return;
  if (mplay.open) musicClose();
  else musicOpen(); // not set up: Settings › Music (2026-12-06, the first press's pick)
});

$('#mstrip').addEventListener('click', event => {
  const toggle = event.target.closest('[data-m="toggle"]');

  if (toggle) return musicDo('toggle');
  if (!event.target.closest('.msopen')) return;
  if (mplay.open) musicClose();
  else musicOpen();
});

// put away by a click anywhere else, or esc in it — before the board's own esc (window's capture runs first). By id: the
// segment clicked is drawn anew under the click (its `on`), and the path holds the node that was
document.addEventListener('click', event => {
  if (!mplay.open) return;
  if (!event.composedPath().some(el => ['musicp', 'mstrip', 'sbMusic'].includes(el.id))) musicClose();
});

addEventListener(
  'keydown',
  event => {
    if (event.key !== 'Escape' || !mplay.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    musicClose(true);
  },
  true,
);

addEventListener('resize', () => mplay.open && musicPlaceCard());

// ---- Settings › Music --------------------------------------------------------------------------------------------------
const musicOut = url => (inApp ? post({ type: 'external', url }) : window.open(url, '_blank', 'noopener'));

/** A row greyed with its reason (`data-off`), else its own words (`data-d`). */
function musicRowOff(sel, off, why) {
  const row = $(sel);
  const say = row.querySelector('small[data-d]');

  row.classList.toggle('off', off);
  for (const control of row.querySelectorAll('input, select, button')) control.disabled = off;
  if (say) say.textContent = off ? why || say.dataset.off : say.dataset.d;
}

function musicSetSync() {
  const cfg = state.config?.music || null;
  const music = state.music || { state: 'off' };
  const idBox = $('#musicId');

  $('#musicSrc').value = cfg?.source || '';
  if (music.redirect) $('#musicRedirect').textContent = music.redirect; // the server's port, as it listens
  if (document.activeElement !== idBox) idBox.value = cfg?.clientId || '';
  musicRowOff('#musicIdRow', !cfg);
  musicRowOff('#musicSignRow', !cfg?.clientId, cfg ? 'Your app’s client ID first' : 'Pick a source above');
  const signed = cfg?.clientId && !music.needs;

  $('#musicSignWord').textContent = !cfg?.clientId
    ? 'Not signed in'
    : music.signingIn
      ? 'Waiting for Spotify’s page…'
      : signed
        ? 'Signed in to Spotify'
        : 'Not signed in';

  if (cfg?.clientId) {
    const why = music.error?.words;

    $('#musicSignSay').textContent = music.signingIn
      ? 'Say yes there; this row follows'
      : signed
        ? why ||
          (music.state === 'unknown'
            ? 'Asking Spotify what plays…'
            : music.device
              ? `${music.state === 'playing' ? 'Playing' : 'Ready'} on ${music.device.name}`
              : 'Nothing playing on any device')
        : why || 'In your browser, on Spotify’s own page — the board never sees your password';
  }

  $('#musicSign').textContent = signed ? 'Sign out' : music.signingIn ? 'Sign in again…' : 'Sign in…';
  $('#musicSign').classList.toggle('danger', !!signed);
  $('#musicPlace').value = prefs.musicPlace;
  $('#musicSeg').value = prefs.musicSeg;
  musicRowOff('#musicSegRow', prefs.musicPlace === 'called');
  $('#musicAsk').value = cfg?.onAsk || 'keep';
  musicRowOff('#musicAskRow', !cfg);
}

/** The setup's `music`, with what is given changed — a PUT replaces the key whole. */
const putMusic = (part, anchor) =>
  putConfig({ music: part === null ? null : { ...(state.config?.music || {}), ...part } }, anchor);

$('#musicSrc').addEventListener('change', event => {
  const source = event.target.value;

  putMusic(source ? { source } : null, event.target);
});

$('#musicId').addEventListener('change', event => {
  const clientId = event.target.value.trim();

  if (clientId === (state.config?.music?.clientId || '')) return;
  putMusic({ clientId: clientId || undefined }, event.target);
});

$('#musicId').addEventListener('keydown', event => {
  if (event.key === 'Enter') event.target.blur();
});

$('#musicSign').addEventListener('click', async event => {
  const button = event.target;

  try {
    if (state.config?.music?.clientId && !state.music?.needs) {
      state.music = await api('POST', '/api/music/logout', {});
    } else {
      musicOut((await api('POST', '/api/music/login', {})).url);
    }
  } catch (error) {
    note(button, error.message, true);
  }

  musicChanged();
});

$('#musicDash').addEventListener('click', event => {
  event.preventDefault();
  musicOut(event.currentTarget.href);
});

$('#musicPlace').addEventListener('change', event => {
  prefs.musicPlace = event.target.value;
  savePrefs();
  musicClose();
  musicChanged();
});

$('#musicSeg').addEventListener('change', event => {
  prefs.musicSeg = event.target.value;
  savePrefs();
  musicChanged();
});

$('#musicAsk').addEventListener('change', event => putMusic({ onAsk: event.target.value }, event.target));
