// Music on the board (2026-12-06): what plays, from the source Settings › Music names (Spotify, YouTube Music), and its remote.
// The server is the remote's hand (server/music.mjs): the page draws what it says — the snapshot's `music`, each
// `music` event — counts the progress itself between them, and asks `/api/music` for each press. Where it lives is
// yours (prefs.musicPlace): the status bar's right, left of the machine's meters (the default), its left, the chat
// list's foot, or nowhere till called (⌥⌘Q, the launcher). It shows the parts you tick, a set for the bar
// (prefs.musicParts, 2026-12-06, evening; three looks till then) and one for the list's foot (prefs.musicListParts,
// that night: a small player there, all of it unless unticked — the room is there): the album image, bars, title,
// artist, where it plays, the track's progress, the time, back · play · next, shuffle · repeat; under the list the album,
// the volume and what is next too — and the card opened there has none of those twice (`stripHas`). None, the note alone with the title on hover. A press opens the player — the compact card: the cover,
// title, artist, album, the seek bar, back · play · next, the volume, the device, and under it what there is to play
// (Up next, Search, Library: js/music-library.js, 2026-12-06, later) —; with no source or no
// sign-in yet, Settings › Music. ⌥⌘Q opens it, and pressed again plays or pauses. Settings › Music's switch off (the
// setup's `off`): none of it, anywhere, and the server asks nothing. What a source cannot do is not drawn (the summary's
// `caps`, that night): YouTube Music has no queue to say, no devices, no sign-in, and a volume only where its player has
// one. In the app it plays in a tab of the pane (`musicTabOpen`), the board's and no chat's, heard and told through the
// shell (`window.peixMusic`, the `music` post; mac/Sources/Music.swift).
// The board as the speaker too (2026-12-06, the SDK version; Settings › Music › Play on, prefs.musicHere): Spotify's Web
// Playback SDK plays in a frame of the music listener's own origin (lib/musicframe.js) — never in this page, which holds
// the board's key — so this window is one of your Spotify devices. The frame is spoken to by postMessage alone, its
// messages taken from it at its origin alone; while it is the device playing, the remote's presses go to it.
const mhere = {
  frame: null,
  origin: '', // the frame's, as the server named it
  asking: false,
  device: null, // the SDK's device id, once it is ready
  err: null, // what the frame said went wrong, in its words
  transfer: false, // play here once ready: Play on was set to this board
  tries: 0, // the frame made again after Spotify refused it, since it last held
  readyAt: 0,
  againTimer: 0,
  lookTimer: 0,
};

const mplay = {
  open: false,
  art: null, // {id, url}: the cover shown, a blob: of the server's bytes (the CSP lets in no new host)
  artFor: null, // the track whose cover was asked for
  queue: null,
  queueFor: null, // what the queue was asked for: the track, and shuffle and repeat as they were (`queueKey`)
  queueAsks: 0,
  queueOf: null, // the track `queue` follows: the strip's *Next* never names the one playing
  from: null, // what it plays from: {name, uri}
  pressed: {}, // shuffle and repeat as pressed, each till its press is answered: {shuffle: {to}, repeat: {to}}
  devices: null,
  devOpen: false,
  err: null, // the last press's failure, in the source's words
  drag: null, // the range being moved by hand: its value is left alone — or `size`, the card's top edge
  opener: null,
  strip: false, // the player under the list is in sight
};

const MUSIC_NAMES = { spotify: 'Spotify', youtube: 'YouTube Music' };

// the parts, in the order Settings lists them (on the bar the bars come first, and the controls last, a segment of their
// own)
const MUSIC_PARTS = 'cover bars title artist album device progress time controls modes volume next'.split(' ');

const MUSIC_LIST_ONLY = ['album', 'volume', 'next']; // what only the list's foot has the room for

/** Which set the place in use shows: the list's foot has its own. */
const musicPartsKey = () => (prefs.musicPlace === 'list' ? 'musicListParts' : 'musicParts');

/** A set as ticked: the parts known, in their order, whatever the browser kept. */
const musicPartsOf = key => MUSIC_PARTS.filter(part => Array.isArray(prefs[key]) && prefs[key].includes(part));
const MUSIC_OFF_WHY = 'Music is off on the board — the switch above';

const NOTE_SVG =
  '<svg class="ic mnote" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.25 3.6 13.75 1.8v8.4h-1.5V4.95L6.75 6.2v5.7h-1.5Z"/><ellipse cx="4.3" cy="11.9" rx="2.05" ry="1.6"/><ellipse cx="11.3" cy="10.3" rx="2.05" ry="1.6"/></svg>';

const MI = {
  prev: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3h1.6v10H3Zm10 .2v9.6L5.4 8Z"/></svg>',
  next: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M13 3h-1.6v10H13ZM3 3.2v9.6L10.6 8Z"/></svg>',
  play: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.6v10.8L13.2 8Z"/></svg>',
  pause:
    '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.75h2.75v10.5H4Zm5.25 0H12v10.5H9.25Z"/></svg>',
  shuffle:
    '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 11.5h1.9c1.1 0 1.9-.5 2.5-1.4l2.9-4.2c.6-.9 1.4-1.4 2.5-1.4H14M2 4.5h1.9c1 0 1.7.4 2.3 1.1M9.6 10.3c.6.8 1.3 1.2 2.2 1.2H14M12.2 2.6 14.1 4.5l-1.9 1.9M12.2 9.6l1.9 1.9-1.9 1.9"/></svg>',
  repeat:
    '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 7.75V6.5A2.25 2.25 0 0 1 5 4.25h8M11.1 2.35 13 4.25l-1.9 1.9M13.25 8.25V9.5A2.25 2.25 0 0 1 11 11.75H3M4.9 9.85 3 11.75l1.9 1.9"/></svg>',
  repeat1:
    '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 7.75V6.5A2.25 2.25 0 0 1 5 4.25h8M11.1 2.35 13 4.25l-1.9 1.9M13.25 8.25V9.5A2.25 2.25 0 0 1 11 11.75H3M4.9 9.85 3 11.75l1.9 1.9M7.2 7l1.05-.75v3.5"/></svg>',
  vol: '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6.25h2.25L8 3.5v9L4.75 9.75H2.5Z"/><path d="M10.5 5.75a3.2 3.2 0 0 1 0 4.5M12.4 4a5.6 5.6 0 0 1 0 8"/></svg>',
  device:
    '<svg class="ic st" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="1.75" width="8" height="12.5" rx="1.75"/><circle cx="8" cy="9.75" r="2"/><path d="M8 4.5v.01"/></svg>',
};

/** A number put into markup bare, whatever the server said (2026-12-06): a whole one, else 0; every text is esc()'s. */
const musicWhole = value => (Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0);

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

/** Settings › Music's switch off: nothing of music anywhere. */
const musicIsOff = (music = state.music) => !!music?.off;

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

  return `${track.title} — ${track.artist}${how}${music.device ? ` · on ${musicDeviceName(music.device)}` : ''}. Click for the player (⌥⌘Q)`;
}

/** The bars, still unless it plays. */
const musicEq = music =>
  `<span class="meq${music.state === 'playing' ? '' : ' still'}" aria-hidden="true"><i></i><i></i><i></i></span>`;

/** Bars made anew go on where the old ones were (2026-12-06): the status bar is redrawn whenever one of its numbers moves,
 *  every 3 s with the CPU's, and they started over each time. After a draw; once for each made. */
function musicPhase() {
  const fresh = [...document.querySelectorAll('.meq:not(.still)')].filter(bars => !bars._phased);

  for (const bars of fresh) bars._phased = true;
  if (fresh.length) phaseAnims();
}

/** Where it plays: this board and this computer said so, any other device — or the player here, whose id is none — by its name. */
const musicWhere = ({ device }) =>
  device
    ? `<span class="mwhere">${MI.device}<span>${device.id && device.id === mhere.device ? 'This board' : device.here && device.id ? 'This computer' : esc(device.name)}</span></span>`
    : '';

/** What the bar's segment shows: the parts ticked — the bars (still when paused), the cover at their right, title · artist
 *  (paused, the title steps back and says so in the artist's place: `held` for a question), where it plays, the time and
 *  the track's progress, a line along its foot (slots `musicFill` writes: never markup, or each second would redraw
 *  them). None ticked, or nothing to show: the note, the title out of sight; signed out, its name. */
function musicInner(music, parts) {
  const track = music?.track;
  const has = part => parts.includes(part);

  if (music?.needs === 'signin' && (has('title') || has('artist'))) {
    return `${NOTE_SVG}<span class="mt"><b>${esc(MUSIC_NAMES[music.source] || 'Music')}</b> sign in</span><b class="mbang">!</b>`;
  }

  if (musicUnset(music) || !track) return NOTE_SVG;
  const out = has('bars') ? [musicEq(music)] : []; // first: at the cover's left

  if (has('cover')) {
    out.push(
      mplay.art?.id === track.id
        ? `<img class="mcov" src="${esc(mplay.art.url)}" alt="">`
        : `<span class="mcov none">${NOTE_SVG}</span>`,
    );
  }

  const still = music.state === 'playing' ? '' : music.ducked === 'pause' ? 'held' : 'paused';

  const words = [has('title') && `<b>${esc(track.title)}</b>`, has('artist') && (still || esc(track.artist))].filter(
    Boolean,
  );

  if (words.length && !has('cover') && !has('bars')) out.push(`<span class="mnar">${NOTE_SVG}</span>`); // narrow: below
  if (words.length) out.push(`<span class="mt${still ? ' still' : ''}">${words.join(' · ')}</span>`);
  if (has('device')) out.push(musicWhere(music));
  if (has('time')) out.push('<span class="mtm"></span>');
  const line = has('progress') ? `<span class="mln${still ? ' still' : ''}" aria-hidden="true"><i></i></span>` : '';

  return (out.join('') || `${NOTE_SVG}<span class="vh">${esc(track.title)}</span>`) + line;
}

// repeat, as Spotify's own button turns: none, the album or playlist, the song
const REPEATS = ['off', 'context', 'track'];
const REPEAT_SAYS = { off: 'off', context: 'the whole list', track: 'this song' };

/** What a press on repeat makes it: the next of what Spotify lets be turned on for what plays (`cannot`). */
function repeatNext({ repeat, cannot = [] }) {
  const may = REPEATS.filter(mode => mode === 'off' || mode === repeat || !cannot.includes(mode));

  return may[(may.indexOf(repeat) + 1) % may.length];
}

/** The remote's buttons, as Spotify's app has them: shuffle · back · play or pause · next · repeat, of `cls` (the toggle
 *  `toggleCls` too) — back · play · next where `controls`, the two outer ones where `modes` and the source has them. A mode
 *  that is on has a dot under it, not its colour alone. */
function musicBtns(music, cls, { toggleCls = '', controls = true, modes = true } = {}) {
  const playing = music.state === 'playing';
  const toggle = playing ? 'Pause' : 'Play';
  const none = music.track ? '' : ' disabled';
  const has = modes && music.caps?.modes === true;
  const stuck = !music.track || repeatNext(music) === music.repeat;

  const shuffle = has
    ? `<button type="button" class="${cls} mmode" data-m="shuffle" aria-pressed="${!!music.shuffle}" title="Shuffle: ${music.shuffle ? 'on' : 'off'}" aria-label="Shuffle"${!music.track || music.cannot?.includes('shuffle') ? ' disabled' : ''}>${MI.shuffle}</button>`
    : '';

  const repeat = has
    ? `<button type="button" class="${cls} mmode${music.repeat === 'off' ? '' : ' lit'}" data-m="repeat" title="Repeat: ${REPEAT_SAYS[music.repeat]}" aria-label="Repeat: ${REPEAT_SAYS[music.repeat]}"${stuck ? ' disabled' : ''}>${music.repeat === 'track' ? MI.repeat1 : MI.repeat}</button>`
    : '';

  const middle = controls
    ? `<button type="button" class="${cls}" data-m="prev" title="Back" aria-label="Back"${none}>${MI.prev}</button><button type="button" class="${cls}${toggleCls ? ` ${toggleCls}` : ''}" data-m="toggle" title="${toggle} · ⌥⌘Q" aria-label="${toggle}">${playing ? MI.pause : MI.play}</button><button type="button" class="${cls}" data-m="next" title="Next" aria-label="Next"${none}>${MI.next}</button>`
    : '';

  return shuffle + middle + repeat;
}

/** The status bar's segment, in its place (`right` or `left`), else none — and its controls after it, a segment of
 *  their own (a button holds no buttons), when ticked and something is there to play. */
function musicSeg(place) {
  const music = state.music;

  if (prefs.musicPlace !== place || !music || musicIsOff(music)) return [];
  const quiet = musicUnset(music) || !music.track;
  const parts = musicPartsOf('musicParts').filter(part => !MUSIC_LIST_ONLY.includes(part));
  const playing = music.state === 'playing';

  const buttons = quiet
    ? ''
    : musicBtns(music, 'mbc', { controls: parts.includes('controls'), modes: parts.includes('modes') });

  return [
    `<button class="seg mus${quiet ? ' quiet' : ''}${playing ? ' playing' : ''}${mplay.open ? ' on' : ''}" id="sbMusic" data-parts="${parts.join(' ')}" aria-haspopup="dialog" aria-expanded="${mplay.open}" title="${esc(musicWords(music))}">${musicInner(music, parts)}</button>`,
    ...(buttons ? [`<span class="seg mbtns" id="sbMusicCtl">${buttons}</span>`] : []),
  ];
}

/** What the source can do (its `caps`; one that says none can): a queue to say, devices, a place to seek to, a volume. */
const musicCan = (cap, music = state.music) => music?.caps?.[cap] !== false;

/** The volume cannot be set from here: no device, or one that takes none. */
const musicVolOff = music => !music.device || music.device.canVolume === false || music.device.volume == null;

/** The volume's glyph and its range (its value set by `musicTickUi`, never markup). */
const musicVol = music =>
  `<span class="mvol${musicVolOff(music) ? ' off' : ''}" title="${musicVolOff(music) ? 'This device takes no volume from here' : 'Volume'}">${MI.vol}<input type="range" data-m="volume" min="0" max="100" step="1" aria-label="Volume"${musicVolOff(music) ? ' disabled' : ''}></span>`;

/** The list's foot, with something to play: the cover; title over artist · album, a button that opens the card; back ·
 *  play · next and the volume beside the cover; the seek bar between its times; what is next and where it plays. Each a
 *  part you tick. With no words ticked the cover is the button; with neither, the title is there all the same. */
function musicStripHtml(music, track, parts) {
  const cap = { volume: 'volume', next: 'queue', modes: 'modes' }; // a part the source has nothing for is as one not ticked
  const has = part => parts.includes(part) && (!cap[part] || musicCan(cap[part], music));
  const still = music.state !== 'playing';
  const opens = `aria-haspopup="dialog" aria-expanded="${mplay.open}" title="${esc(musicWords(music))}"`;
  const on = mplay.open ? ' open' : '';
  const by = [has('artist') && track.artist, has('album') && track.album].filter(Boolean).map(esc).join(' · ');
  const title = has('title') || (!by && !has('cover')) ? `<b>${esc(track.title)}</b>` : '';
  const words = !!(title || by);
  const image = mplay.art?.id === track.id ? `<img src="${esc(mplay.art.url)}" alt="">` : NOTE_SVG;

  const cover = !has('cover')
    ? ''
    : words
      ? `<span class="mscov">${image}</span>`
      : `<button type="button" class="mscov msopen${on}" ${opens} aria-label="${esc(track.title)} — the player">${image}</button>`;

  const top = title || has('bars') ? `<span class="mst">${title}${has('bars') ? musicEq(music) : ''}</span>` : '';

  const meta = words
    ? `<button type="button" class="msopen mswords${still ? ' still' : ''}${on}" ${opens}>${top}${by ? `<span class="msby">${by}</span>` : ''}</button>`
    : '';

  const buttons = musicBtns(music, 'mpbtn', { toggleCls: 'mpp', controls: has('controls'), modes: has('modes') });

  const controls =
    buttons || has('volume') ? `<div class="msctl">${buttons}${has('volume') ? musicVol(music) : ''}</div>` : '';

  const seek = has('progress')
    ? `<div class="mseek">${has('time') ? '<span class="mpos"></span>' : ''}<input type="range" data-m="seek" min="0" max="${musicWhole(track.durationMs)}" step="1000" aria-label="Position in the track"${musicCan('seek', music) ? '' : ' disabled'}>${has('time') ? `<span class="mdur">${track.durationMs ? mmss(track.durationMs) : ''}</span>` : ''}</div>`
    : has('time')
      ? '<div class="mseek"><span class="mtm"></span></div>'
      : '';

  const after = mplay.queueOf === track.id ? mplay.queue?.[0] : null;

  const next = music.ducked
    ? `<span class="msnext">${music.ducked === 'pause' ? 'Paused' : 'Lowered'} while a chat asks you</span>`
    : has('next')
      ? `<span class="msnext">${music.repeat === 'track' ? 'Next · <b>this song</b>, on repeat' : after ? `Next · <b>${esc(after.title)}</b> · ${esc(after.artist)}` : ''}</span>`
      : '';

  // …and a press on it is the devices to play on, where the source has any
  const where = !has('device')
    ? ''
    : musicCan('devices', music) && music.device
      ? `<button type="button" class="mswhere" data-m="where" aria-haspopup="dialog" title="On ${esc(musicDeviceName(music.device))} — play on another device">${musicWhere(music)}</button>`
      : musicWhere(music);

  return `${cover}${meta}${controls}${seek}${next || where ? `<div class="msfoot">${next}${where}</div>` : ''}`;
}

/** The list's foot (2026-12-06; a small player since that night): nothing to play, one quiet line. */
function musicStrip() {
  const strip = $('#mstrip');
  const music = state.music;
  const show = prefs.musicPlace === 'list' && !!music && !musicIsOff(music);

  strip.hidden = !show;
  if (!show) return setHtml(strip, '');
  const track = !musicUnset(music) && music.track;
  const parts = musicPartsOf('musicListParts');

  strip.classList.toggle('full', !!track);
  strip.classList.toggle('nocov', !!track && !parts.includes('cover'));

  musicPut(
    strip,
    track
      ? musicStripHtml(music, track, parts)
      : `<button type="button" class="msopen quiet${mplay.open ? ' open' : ''}" aria-haspopup="dialog" aria-expanded="${mplay.open}" title="${esc(musicWords(music))}">${NOTE_SVG}<span class="mt">${music.needs === 'signin' ? `${esc(MUSIC_NAMES[music.source] || 'Music')} — sign in` : musicUnset(music) ? 'Music' : 'Nothing playing'}</span></button>`,
  );

  musicFill();
  musicTickUi(true);
}

/** The time and the progress line, written where they show — after each draw, and each second while it plays. A step a
 *  second moves the line a pixel or so: no animation runs for it. */
function musicFill() {
  musicPhase();
  const music = state.music;
  const length = music?.track?.durationMs; // none: a live stream
  const said = music?.track ? `${mmss(musicAt(music))}${length ? ` / ${mmss(length)}` : ''}` : '';
  const part = length ? musicAt(music) / music.track.durationMs : 0;

  for (const slot of document.querySelectorAll('#sbMusic .mtm, #mstrip .mtm')) {
    if (slot.textContent !== said) slot.textContent = said;
  }

  for (const line of document.querySelectorAll('#sbMusic .mln i')) line.style.transform = `scaleX(${part.toFixed(4)})`;
}

/** A part the player under the list shows, the card over it then having no second one (2026-12-06, later still): none with
 *  that player out of sight (⌥⌘B, Space), or one line with nothing to play. */
const stripHas = part =>
  mplay.strip &&
  prefs.musicPlace === 'list' &&
  !musicUnset() &&
  !!state.music.track &&
  musicPartsOf('musicListParts').includes(part);

new ResizeObserver(([entry]) => {
  mplay.strip = entry.contentRect.height > 0;
  if (!mplay.open) return;
  musicDraw();
  musicPlaceCard();
}).observe($('#mstrip'));

/** The player's card: all of the remote, or under the list what the player there has not. */
function musicPanelHtml() {
  const music = state.music || { state: 'off' };
  const name = MUSIC_NAMES[music.source] || 'Music';

  const head = `<div class="mhd"><b>${esc(name)}</b><span class="mon">${music.device ? `on ${esc(musicDeviceName(music.device))}` : ''}</span><button type="button" class="cib" data-m="settings" title="Settings › Music" aria-label="Settings">${ICON.tune}</button></div>`;

  if (musicUnset(music)) {
    return `${head}<div class="mnone"><p>${esc(musicWords(music).replace(/^[^—]+— /, ''))}.</p><button type="button" class="btn" data-m="settings">Settings › Music</button></div>`;
  }

  if (music.source === 'youtube' && !music.device) return head + musicNoPlayerHtml(music);
  const said = mplay.err || (music.error && music.error.why !== 'signin' ? music.error.words : null);
  const err = said ? `<p class="merr" role="status">${esc(said)}</p>` : '';

  const ducked = music.ducked
    ? `<p class="mducked">${music.ducked === 'pause' ? 'Paused while a chat asks you' : 'Lowered while a chat asks you'} — Settings › Music</p>`
    : '';

  const device = music.device;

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
                    `<li><button type="button" class="mdv${one.active ? ' on' : ''}" data-m="device" data-id="${esc(one.id)}" aria-pressed="${one.active}">${esc(one.name)}<small>${esc(one.id === mhere.device ? 'this board' : one.here ? 'this computer' : one.kind || '')}</small></button></li>`,
                )
                .join('')
      }</ul>`;

  const track = music.track;

  const row = [
    musicBtns(music, 'mpbtn', { toggleCls: 'mpp', controls: !stripHas('controls'), modes: !stripHas('modes') }),
    stripHas('volume') ? '' : musicVol(music),
    stripHas('device')
      ? ''
      : `<button type="button" class="mpbtn mdev${mplay.devOpen ? ' on' : ''}" data-m="devices" aria-expanded="${mplay.devOpen}" title="Play on another device" aria-label="Play on another device">${MI.device}</button>`,
  ].join('');

  const controls = row && `<div class="mctl">${row}</div>`;

  if (!track) {
    return `${head}<div class="mnone"><p>Nothing playing${device ? '' : ' on any device'}.</p></div>${controls}${devices}${err}`;
  }

  const cover =
    mplay.art?.id === track.id
      ? `<img src="${esc(mplay.art.url)}" alt="The cover of ${esc(track.album || track.title)}">`
      : NOTE_SVG;

  // the artists and the album are links to their pages, where the source has them; the heart, your Liked songs
  const link = (uri, name) =>
    uri && musicBrowses()
      ? `<button type="button" class="mlk" data-m="go" data-id="${esc(uri)}" data-name="${esc(name)}">${esc(name)}</button>`
      : esc(name);

  const by = track.artists?.length
    ? track.artists.map(artist => link(artist.uri, artist.name)).join(', ')
    : esc(track.artist);

  const heart =
    musicBrowses() && track.kind === 'track' && track.uri
      ? `<button type="button" class="mpbtn mheart" data-m="like" aria-pressed="${music.liked === true}" title="${music.liked ? 'In your Liked songs — take it out' : 'Save to Liked songs'}" aria-label="Save to Liked songs">${ML.heart}</button>`
      : '';

  const image = stripHas('cover') && musicBrowses() ? '' : `<div class="mcover">${cover}</div>`;

  const seek = stripHas('progress')
    ? ''
    : `<div class="mseek"><span class="mpos">${mmss(0)}</span><input type="range" data-m="seek" min="0" max="${musicWhole(track.durationMs)}" step="1000" aria-label="Position in the track"${musicCan('seek', music) ? '' : ' disabled'}><span class="mdur">${track.durationMs ? mmss(track.durationMs) : ''}</span></div>`;

  return `${head}<div class="mnow${image ? '' : ' bare'}">${image}<div class="mmeta"><b class="mtt" title="${esc(track.title)}">${esc(track.title)}</b><span class="mar">${by}</span><span class="mal">${link(track.albumUri, track.album)}</span></div>${heart}</div>${seek}${controls}${devices}${ducked}${err}`;
}

/** A box drawn when its markup changed (true), the keys kept on the control they were on. */
function musicPut(box, html) {
  const had = box.contains(document.activeElement) ? document.activeElement : null;

  const which = had?.dataset.m
    ? `[data-m="${had.dataset.m}"]${had.dataset.id ? `[data-id="${CSS.escape(had.dataset.id)}"]` : ''}${had.dataset.k ? `[data-k="${had.dataset.k}"]` : ''}`
    : had?.matches('.msopen')
      ? '.msopen'
      : null;

  const drawn = setHtml(box, html);

  if (which && !box.contains(had)) box.querySelector(which)?.focus({ preventScroll: true });
  return drawn;
}

/** The card drawn, its ranges set (their values are never markup: a draw on each second would rebuild it under a drag). */
function musicDraw() {
  if (!mplay.open) return;
  musicPut($('#musicp .mtop'), musicPanelHtml());
  musicTickUi(true);
  mlibDraw();
}

/** Each second, in the card and at the list's foot, whichever shows: the place in the track, and with `all` the volume
 *  as said (neither under a drag). */
function musicTickUi(all = false) {
  const music = state.music;

  for (const box of [$('#musicp'), $('#mstrip')]) {
    if (box.hidden) continue;
    const seek = box.querySelector('[data-m="seek"]');

    if (seek && mplay.drag !== 'seek') {
      const at = musicAt(music);
      const pos = box.querySelector('.mpos');

      seek.value = String(at);
      seek.style.setProperty('--p', String(music?.track?.durationMs ? at / music.track.durationMs : 0));
      if (pos) pos.textContent = mmss(at);
    }

    const vol = box.querySelector('[data-m="volume"]');

    if (all && vol && mplay.drag !== 'volume') {
      vol.value = String(music?.device?.volume ?? 0);
      vol.style.setProperty('--p', String((music?.device?.volume ?? 0) / 100));
    }
  }
}

setInterval(() => {
  if (state.music?.state !== 'playing') return;
  musicFill();
  musicTickUi();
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
  panel.style.maxHeight = `${Math.round(innerHeight - bottom - 8)}px`; // a low window: the rows give way
}

function musicOpen() {
  if (musicIsOff()) return settingsAt('music', '#musicOnRow');
  if (musicUnset()) return settingsAt('music', '#musicSrcRow');
  if (mplay.open) return;
  barCardsClose('music'); // one card over the bar at a time (2026-12-08)
  mplay.open = true;
  mplay.err = null;
  mplay.opener = document.activeElement !== document.body ? document.activeElement : null;
  const panel = $('#musicp');

  panel.hidden = false;
  mlibCome();
  musicDraw();
  musicPlaceCard();
  renderBar();
  musicStrip();
  repostPane(); // the app's pages go down under it, as under a dialog
  if (inApp) post({ type: 'focus' });

  (panel.querySelector('[data-m="toggle"]') || panel.querySelector('[role="tab"][aria-selected="true"]'))?.focus({
    preventScroll: true,
  });

  mplay.queueFor = null;
  musicQueueLoad();
  if (mlib.tab === 'library') libraryLoad();
}

function musicClose(back = false) {
  if (!mplay.open) return;
  mplay.open = false;
  mplay.devOpen = false;
  mplay.drag = null;
  const panel = $('#musicp');
  const had = panel.contains(document.activeElement);

  panel.hidden = true;
  setHtml(panel.querySelector('.mtop'), '');
  renderBar();
  musicStrip();
  repostPane();
  if (back && had && mplay.opener?.isConnected) mplay.opener.focus({ preventScroll: true });
  mplay.opener = null;
}

/** ⌥⌘Q: the player, and pressed again from it, play or pause; not set up, Settings › Music — on its switch if off. */
function musicKey() {
  if (musicIsOff()) return settingsAt('music', '#musicOnRow');
  if (musicUnset()) return settingsAt('music', '#musicSrcRow');
  if (mplay.open) musicDo('toggle');
  else musicOpen();
}

/** The server's word on what plays — a mode just pressed over it: the answer to the press before knows nothing of it. */
function musicTake(said) {
  const held = Object.entries(mplay.pressed).map(([mode, { to }]) => [mode, to]);

  state.music = said && { ...said, ...Object.fromEntries(held) };
}

/** A press on the remote: the summary after it, said at once; a failure (false) in the card, in the source's words. While
 *  this board is the device playing, the frame's player takes it, and its state comes back from there. */
async function musicDo(what, extra = {}) {
  let done = false;

  if (musicHereNow() && HERE_DOES.includes(what)) {
    mplay.err = null;
    musicHerePost(what, extra);
    return true;
  }

  try {
    musicTake(await api('POST', '/api/music', { do: what, ...extra }));
    mplay.err = null;
    done = true;
  } catch (error) {
    mplay.err = error.message;
    if (!mplay.open && !musicUnset()) note($('#sbMusic') || $('#mstrip') || $('#sbar'), error.message, true);
  }

  musicChanged();
  return done;
}

/** Shuffle turned, or repeat to its next (or `mode`): shown at once, so two quick presses are two; put back if refused. */
async function musicMode(what, mode = null) {
  const was = state.music;
  const press = { to: what === 'shuffle' ? !was.shuffle : mode || repeatNext(was) };

  mplay.pressed[what] = press;
  musicTake(was);
  mplay.queueFor = queueKey(state.music); // read a little later: Spotify's queue follows late
  musicChanged();
  const done = await musicDo(what, what === 'shuffle' ? { on: press.to } : { mode: press.to });

  if (mplay.pressed[what] === press) {
    delete mplay.pressed[what];

    if (!done) {
      state.music = { ...state.music, [what]: was[what] };
      musicChanged();
    }
  }

  if (done) musicQueueSoon();
}

/** A press on one of the remote's buttons, wherever it is. */
const musicRemote = what => (what === 'shuffle' || what === 'repeat' ? musicMode(what) : musicDo(what));

/** What is next moves with the song, and with shuffle and repeat. */
const queueKey = music => (music?.track ? `${music.track.id} ${music.shuffle} ${music.repeat}` : null);

/** What is next, once a track: for the card, and for the list's foot when it says it. */
async function musicQueueLoad() {
  const id = state.music?.track?.id || null;
  const asked = queueKey(state.music);
  const foot = prefs.musicPlace === 'list' && !musicIsOff() && musicPartsOf('musicListParts').includes('next');

  if (!(mplay.open || foot) || !id || mplay.queueFor === asked || !musicCan('queue')) return;
  mplay.queueFor = asked;
  const nth = ++mplay.queueAsks;
  let queue = [];
  let from = null;

  try {
    ({ queue, from } = await api('GET', '/api/music/queue'));
  } catch {
    // none said: the card says nothing is queued
  }

  if (mplay.queueFor !== asked || mplay.queueAsks !== nth) return; // of a card closed since too: the newest ask's answer
  Object.assign(mplay, { queue, from });
  mplay.queueOf = id;
  if (mplay.open) mlibQueueIn();
  musicDraw();
  musicStrip();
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

/** Where it plays, pressed under the list: the card with its devices; pressed again, put away. */
function musicWherePress() {
  if (mplay.open && mplay.devOpen) return musicClose();
  musicOpen();
  if (!mplay.devOpen) musicDevicesLoad();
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
  } catch {
    // no cover: the note stands in
  }
}

/** What plays moved, or the setup: every place it shows follows (turned off, the card goes). */
function musicChanged() {
  if (musicIsOff()) musicClose();
  if (state.paneMusic && state.music && (musicIsOff() || state.music.source !== 'youtube')) musicTabShut();
  musicCapsMark();
  mlibFollow();
  renderBar();
  musicStrip();
  musicDraw();
  musicSetSync();
  musicArtLoad();
  musicQueueLoad();
  homeSoon(); // its line among Home's facts
  musicHereSync();
}

// ---- this board as the speaker (2026-12-06, the SDK version) -----------------------------------------------------------
const HERE_DOES = ['toggle', 'play', 'pause', 'next', 'prev', 'seek', 'volume'];

/** A device as the page names it: this board's own is *this board*. */
const musicDeviceName = device => (device?.id && device.id === mhere.device ? 'this board' : device?.name || '');

/** This board is the device playing. */
const musicHereNow = (music = state.music) => !!mhere.device && music?.device?.id === mhere.device;

const musicHereWanted = () =>
  !!prefs.musicHere && state.music?.source === 'spotify' && !musicUnset() && !!state.music?.streaming;

/** The frame made or let go, as Play on and the sign-in say. Its address and secret are the server's; the token is
 *  never this page's. */
async function musicHereSync(failed) {
  const want = musicHereWanted();

  if (!want && mhere.frame) return musicHereDrop();
  if (!want || mhere.frame || mhere.asking) return;
  mhere.asking = true;

  try {
    const { url, secret } = await api('POST', '/api/music/player', { failed });

    if (musicHereWanted() && !mhere.frame) {
      const frame = document.createElement('iframe');

      frame.id = 'mframe';
      frame.title = 'Spotify’s player';
      frame.allow = 'encrypted-media; autoplay';
      frame.tabIndex = -1;
      frame.setAttribute('aria-hidden', 'true');
      mhere.origin = new URL(url).origin;
      frame.src = `${url}#${new URLSearchParams({ s: secret, board: location.origin })}`;
      mhere.frame = frame;
      mhere.err = null;
      document.body.append(frame);
    }
  } catch (error) {
    mhere.err = error.message;
  } finally {
    mhere.asking = false;
  }

  musicSetSync();
}

/** The frame gone, and with it this board as a device: what played here stops. */
function musicHereDrop() {
  clearTimeout(mhere.againTimer);
  mhere.frame?.remove();

  Object.assign(mhere, {
    frame: null,
    origin: '',
    device: null,
    transfer: false,
    err: null,
    tries: 0,
    againTimer: 0,
  });

  musicSetSync();
}

/** The frame made anew, with what it was to do: after Spotify refused it, or by Try again. */
function musicHereRemake(failed) {
  clearTimeout(mhere.againTimer);
  mhere.frame?.remove();
  Object.assign(mhere, { frame: null, origin: '', device: null, againTimer: 0 });
  return musicHereSync(failed);
}

/** What the SDK says went wrong, in words that say what to do; its own for the rest. */
const HERE_WORDS = {
  authentication_error:
    'Spotify refused this board’s player. Check that Web Playback SDK is ticked for your app in Spotify’s dashboard, then try again',
  account_error: 'Playing here wants Spotify Premium',
  initialization_error:
    'This browser cannot play Spotify’s protected audio (no Widevine): Chrome, Edge and Firefox can',
  autoplay_failed: 'The browser wants a press first: press play',
};

const HERE_AGAIN = ['authentication_error', 'refused']; // a token refused, by Spotify or by a server started since
const HERE_WAITS = [1500, 6000];
const HERE_HELD_MS = 60_000; // a player up this long starts its tries over

/** The frame's word on a failure. A refusal is tried again, twice, with a frame and a token anew; then it is said. */
function musicHereFailed({ why, words }) {
  if (mhere.againTimer || (why === 'connect' && mhere.err)) return; // the rest of the same failure
  if (mhere.readyAt && Date.now() - mhere.readyAt > HERE_HELD_MS) mhere.tries = 0;

  if (HERE_AGAIN.includes(why) && mhere.tries < HERE_WAITS.length) {
    mhere.transfer ||= musicHereNow(); // what played here is to play here
    mhere.device = null;
    mhere.err = 'Spotify refused this board’s player: trying again…';
    mhere.againTimer = setTimeout(() => musicHereRemake(why), HERE_WAITS[mhere.tries++]);
    return;
  }

  mhere.err = HERE_WORDS[why] || String(words || why || 'Spotify’s player failed');
}

function musicHerePost(what, extra = {}) {
  mhere.frame?.contentWindow?.postMessage({ peixPlayer: 1, do: what, ...extra }, mhere.origin);
}

/** Play here: the frame let play by a press, then Spotify told to move what plays to this board. */
function musicHerePlay() {
  if (!mhere.device) {
    mhere.transfer = true;
    return musicHereSync();
  }

  musicHerePost('activate');
  musicDo('device', { id: mhere.device });
}

const HERE_CTL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g;
const HERE_TURNS = /[\u202a-\u202e\u2066-\u2069]/g;

/** The frame's word on a track made what it should be, as the server makes Spotify's (server/music-said.mjs): Spotify's own
 *  script runs in there, and nothing stands between it and this page but this. */
function hereTrack(track) {
  if (!track || typeof track !== 'object') return null;

  const words = value =>
    typeof value === 'string' ? value.slice(0, 300).replace(HERE_CTL, ' ').replace(HERE_TURNS, '') : '';

  const uriOf = (value, kinds) =>
    typeof value === 'string' && new RegExp(`^spotify:(?:${kinds}):[A-Za-z0-9]{1,64}$`).test(value) ? value : null;

  const uri = uriOf(track.uri, 'track|episode');

  return {
    id: uri ? uri.split(':')[2] : words(track.id),
    uri,
    title: words(track.title),
    artist: words(track.artist),
    artists: (Array.isArray(track.artists) ? track.artists : []).map(artist => ({
      name: words(artist?.name),
      uri: uriOf(artist?.uri, 'artist'),
    })),
    album: words(track.album),
    albumUri: uriOf(track.albumUri, 'album'),
    durationMs: musicWhole(track.durationMs),
    kind: uri?.startsWith('spotify:episode:') ? 'episode' : 'track',
  };
}

/** The SDK's own word on what plays here, drawn at once; the server asked to look, so every page follows. */
function musicHereState(now) {
  const music = state.music;

  if (!now || !music || musicUnset(music)) return;
  if (!now.paused) mhere.err = null; // it plays: whatever was wrong is over
  const said = hereTrack(now.track);
  const same = !!said && music.track?.id === said.id;
  const track = said && { ...said, art: same && !!music.track.art };

  state.music = {
    ...music,
    state: now.paused ? 'paused' : 'playing',
    progressMs: Math.max(0, Number(now.position) || 0),
    at: Date.now(),
    track: track || music.track,
    liked: !track || same ? music.liked : null, // another song: not known till the server looks
    device: musicHereNow(music)
      ? music.device
      : { id: mhere.device, name: 'peixAIrada', kind: 'Computer', volume: null, active: true, canVolume: true },
  };

  musicChanged();
  clearTimeout(mhere.lookTimer);

  mhere.lookTimer = setTimeout(async () => {
    try {
      musicTake(await api('POST', '/api/music/look', {}));
      musicChanged();
    } catch {
      // the poll follows anyway
    }
  }, 300);
}

// what the frame says — from that frame, at its origin, alone
addEventListener('message', event => {
  if (!mhere.frame || event.source !== mhere.frame.contentWindow || event.origin !== mhere.origin) return;
  const said = event.data;

  if (!said?.peixPlayer) return;

  if (said.type === 'ready') {
    clearTimeout(mhere.againTimer);
    mhere.againTimer = 0;
    mhere.device = String(said.device || '') || null;
    mhere.readyAt = Date.now();
    mhere.err = null;

    if (mhere.transfer && mhere.device) {
      mhere.transfer = false;
      musicHerePlay();
    }
  } else if (said.type === 'gone') mhere.device = null;
  else if (said.type === 'error') musicHereFailed(said);
  else if (said.type === 'state') return musicHereState(said.now);

  musicSetSync();
  musicDraw();
});

/** Shuffle and repeat, as the launcher says them: what a press would do, none Spotify does not let for what plays. */
function musicModeRows(music) {
  if (music.caps?.modes !== true) return [];
  const names = { off: 'Stop repeating the music', context: 'Repeat the whole list', track: 'Repeat this song' };

  return [
    ...(music.cannot?.includes('shuffle')
      ? []
      : [
          {
            name: music.shuffle ? 'Stop shuffling the music' : 'Shuffle the music',
            sub: ` — it is ${music.shuffle ? 'on' : 'off'}`,
            fn: () => musicMode('shuffle'),
          },
        ]),
    ...REPEATS.filter(mode => mode !== music.repeat && !music.cannot?.includes(mode)).map(mode => ({
      name: names[mode],
      sub: ` — repeat is ${music.repeat === 'off' ? 'off' : `on, ${REPEAT_SAYS[music.repeat]}`}`,
      fn: () => musicMode('repeat', mode),
    })),
  ];
}

/** The launcher's rows: the player, and while something plays, play · pause and the next track. */
function musicRows() {
  const music = state.music;
  const set = () => settingsAt('music', '#musicSrcRow');

  if (musicIsOff(music)) return [];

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
          ...musicModeRows(music),
        ]
      : []),
    ...(music.source === 'youtube'
      ? [{ name: 'Open YouTube Music', sub: inApp ? ' — its tab' : ' — in this browser', fn: musicTabOpen }]
      : []),
  ];
}

// ---- what a source cannot do -------------------------------------------------------------------------------------------
/** On the boxes that show what plays, what its source cannot do (`data-no`, from the summary's `caps`: queue, devices,
 *  seek, volume, signin): the CSS takes it out of them, whatever their markup. */
function musicCapsMark() {
  const caps = state.music?.caps || {};

  const not = Object.keys(caps)
    .filter(cap => !caps[cap])
    .join(' ');

  for (const box of [$('#musicp'), $('#mstrip')]) if (box.dataset.no !== not) box.dataset.no = not;
}

/** The card with no player of YouTube Music's to press: how to have one, and its page. */
function musicNoPlayerHtml(music) {
  const said = mplay.err || music.error?.words;

  return `<div class="mnone"><p>${esc(music.hint || 'Nothing playing')}.</p><button type="button" class="btn" data-m="home">Open YouTube Music</button></div>${said && said !== music.hint ? `<p class="merr" role="status">${esc(said)}</p>` : ''}`;
}

// ---- YouTube Music's tab -----------------------------------------------------------------------------------------------
/** Where it plays, brought up: in the app its tab, beside the chat the first time, in every chat's strip after — and no
 *  second one; in a browser a tab of the browser's, which Linux's media controls then say to the server. */
function musicTabOpen() {
  if (!inApp) return musicOut(pageUrl(MUSIC_TAB));
  const session = state.sessions.get(state.current);

  $('#settings').close();
  musicClose();
  if (!session) return note($('#sbMusic') || $('#sbar'), 'Open a chat first: YouTube Music is a tab beside it', true);
  if (state.paneMusic) return openTab(session, MUSIC_TAB);
  state.paneMusic = true;
  openNewTab(session, MUSIC_TAB);
  syncTerm(session);
}

/** Its tab closed, or another source picked: out of every strip, and the shell lets its view go — a page only hidden
 *  would play on. */
function musicTabShut() {
  if (!state.paneMusic) return;
  state.paneMusic = false;
  for (const halves of homes.values()) halves.delete(MUSIC_TAB);
  const session = state.sessions.get(state.current);

  if (session) syncTerm(session);
  post({ type: 'music', do: 'close' });
  api('POST', '/api/music/tab', { gone: true }).catch(() => {});
}

/** The shell's word on what its tab plays, a JSON string as the script in that page wrote it: the server's to keep, so a
 *  question pauses it too and every page shows it. */
window.peixMusic = said => {
  if (!state.paneMusic) return;

  try {
    api('POST', '/api/music/tab', JSON.parse(said)).catch(() => {}); // the server away: it is asked again on the next snapshot
  } catch {
    // not JSON: nothing the tab's script would write
  }
};

// ---- presses -----------------------------------------------------------------------------------------------------------
function musicPress(button) {
  const what = button.dataset.m;

  if (mlibPress(button)) return;

  if (what === 'settings') {
    musicClose();
    return settingsAt('music', '#musicSrcRow');
  }

  if (what === 'home') return musicTabOpen();
  if (what === 'devices') return musicDevicesLoad();

  if (what === 'device') {
    mplay.devOpen = false;
    if (button.dataset.id === mhere.device) musicHerePost('activate'); // a press: the browser lets this window play
    return musicDo('device', { id: button.dataset.id });
  }

  if (['toggle', 'play', 'prev', 'next', 'shuffle', 'repeat'].includes(what)) musicRemote(what);
}

$('#musicp').addEventListener('click', event => {
  const button = event.target.closest('button[data-m]');

  if (event.detail > 1 && button?.matches('.mgo')) return; // a row double-clicked is pressed once: not started, then paused
  if (button && !button.disabled) musicPress(button);
});

// the ranges, the card's and the list's foot's: held by hand, the tick leaves them alone; let go, the press is asked
for (const box of [$('#musicp'), $('#mstrip')]) {
  for (const kind of ['pointerdown', 'input']) {
    box.addEventListener(kind, event => {
      const range = event.target.closest('input[type="range"]');

      if (!range || range.disabled) return;
      mplay.drag = range.dataset.m;
      range.style.setProperty('--p', String(range.value / (Number(range.max) || 1)));
      const pos = range.dataset.m === 'seek' && box.querySelector('.mpos');

      if (pos) pos.textContent = mmss(Number(range.value));
    });
  }

  box.addEventListener('change', event => {
    const range = event.target.closest('input[type="range"]');

    if (!range) return;
    mplay.drag = null;
    if (range.dataset.m === 'seek') musicDo('seek', { ms: Math.round(Number(range.value)) });
    if (range.dataset.m === 'volume') musicDo('volume', { pct: Math.round(Number(range.value)) });
  });
}

// let go where it was taken, a range says no `change`: the tick has it back all the same (after the change, if one comes)
for (const kind of ['pointerup', 'pointercancel']) {
  addEventListener(kind, () => mplay.drag && setTimeout(() => (mplay.drag = null)), true);
}

$('#sbar').addEventListener('click', event => {
  const button = event.target.closest('#sbMusicCtl [data-m]');

  if (button) return musicRemote(button.dataset.m); // the bar's own buttons: no card
  if (!event.target.closest('#sbMusic')) return;
  if (mplay.open) musicClose();
  else musicOpen(); // not set up: Settings › Music (2026-12-06, the first press's pick)
});

$('#mstrip').addEventListener('click', event => {
  const button = event.target.closest('[data-m]');

  if (button?.dataset.m === 'where') return musicWherePress();
  if (button?.matches('button')) return musicRemote(button.dataset.m);
  if (!event.target.closest('.msopen, .mscov')) return;
  if (mplay.open) musicClose();
  else musicOpen();
});

// put away by a click anywhere else, or esc in it — before the board's own esc (window's capture runs first). By id: the
// segment clicked is drawn anew under the click (its `on`), and the path holds the node that was
const MUSIC_OWN = ['musicp', 'mstrip', 'sbMusic', 'sbMusicCtl', 'ctxm']; // …its rows' menu too

// one of the cards over the bar: the others close it, and it them — never while its size is being dragged (2026-12-11)
barCard('music', () => mplay.drag !== 'size' && musicClose(), MUSIC_OWN.slice(0, -1));

document.addEventListener('click', event => {
  if (!mplay.open || mplay.drag === 'size') return;
  if (!event.composedPath().some(el => el instanceof Element && MUSIC_OWN.includes(el.id))) musicClose();
});

addEventListener(
  'keydown',
  event => {
    if (event.key !== 'Escape' || !mplay.open || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!mlibEscape()) musicClose(true);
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

/** The callback server's mark (2026-12-06): on while a sign-in waits for Spotify to send you back, off else, or its port
 *  taken by something else — the dot's colour said in its words too. */
function musicListenSync(music, off) {
  const mark = $('#musicListen');
  const where = music.redirect ? new URL(music.redirect).host : 'its port';
  const now = music.listener || 'off';

  mark.hidden = off;
  mark.dataset.state = now;

  mark.querySelector('span').textContent =
    now === 'on'
      ? `Callback server: listening on ${where}`
      : now === 'taken'
        ? `Callback server: ${where} is taken by something else`
        : 'Callback server: off — it opens when you sign in';
}

/** YouTube Music's row: the player the board found, or how to have one. */
function musicYtSync(music, off) {
  const device = music.device;

  musicRowOff('#musicYtRow', off, MUSIC_OFF_WHY);

  $('#musicYtWord').textContent = !device
    ? 'No player yet'
    : `${music.state === 'playing' ? 'Playing' : 'Ready'} in ${device.name}`;

  if (off) return;
  $('#musicYtSay').textContent = music.error?.words || music.hint || music.track?.title || 'Nothing playing';
}

function musicSetSync() {
  const cfg = state.config?.music || null;
  const music = state.music || { state: 'off' };
  const idBox = $('#musicId');
  const off = !!cfg?.off;
  const onAsk = cfg?.onAsk || 'keep';
  const lowerBox = $('#musicLower');

  $('#musicOn').checked = !off;
  $('#musicSrc').value = cfg?.source || '';
  if (music.redirect) $('#musicRedirect').textContent = music.redirect; // the server's port, as it listens
  if (document.activeElement !== idBox) idBox.value = cfg?.clientId || '';
  musicRowOff('#musicSrcRow', off, MUSIC_OFF_WHY);
  const youtube = cfg?.source === 'youtube';

  // YouTube Music has no app's ID, no sign-in and no callback of the board's: its own row in their place
  for (const sel of ['#musicIdRow', '#musicSignRow', '#musicHereRow', '#musicHow']) $(sel).hidden = youtube;
  for (const sel of ['#musicYtRow', '#musicYtHow']) $(sel).hidden = !youtube;
  if (youtube) musicYtSync(music, off);
  musicRowOff('#musicIdRow', off || !cfg?.source, off ? MUSIC_OFF_WHY : undefined);

  musicRowOff(
    '#musicSignRow',
    off || !cfg?.clientId,
    off ? MUSIC_OFF_WHY : cfg?.source ? 'Your app’s client ID first' : 'Pick a source above',
  );

  musicListenSync(music, off);
  const signed = cfg?.clientId && !music.needs;

  $('#musicSignWord').textContent = !cfg?.clientId
    ? 'Not signed in'
    : music.signingIn
      ? 'Waiting for Spotify’s page…'
      : signed
        ? 'Signed in to Spotify'
        : 'Not signed in';

  if (cfg?.clientId && !off) {
    const why = music.error?.words;

    $('#musicSignSay').textContent = music.signingIn
      ? 'Say yes there; this row follows'
      : signed
        ? why ||
          (music.state === 'unknown'
            ? 'Asking Spotify what plays…'
            : music.device
              ? `${music.state === 'playing' ? 'Playing' : 'Ready'} on ${musicDeviceName(music.device)}`
              : 'Nothing playing on any device')
        : why || 'In your browser, on Spotify’s own page — the board never sees your password';
  }

  $('#musicHere').value = prefs.musicHere ? 'board' : 'devices';
  musicRowOff('#musicHereRow', off || !signed, off ? MUSIC_OFF_WHY : undefined);

  $('#musicHereAgain').hidden = !(signed && !off && prefs.musicHere && mhere.err && !mhere.againTimer && !mhere.device);

  if (signed && !off && prefs.musicHere) {
    $('#musicHereSay').textContent = !music.streaming
      ? 'Sign in again: playing here wants Spotify’s streaming permission, new since you signed in'
      : mhere.err ||
        (musicHereNow(music)
          ? 'Playing here — a reload or closing the window stops it'
          : mhere.device
            ? 'Ready: “peixAIrada” is one of your Spotify devices'
            : 'Starting Spotify’s player…');
  }

  $('#musicSign').textContent = signed ? 'Sign out' : music.signingIn ? 'Sign in again…' : 'Sign in…';
  $('#musicSign').classList.toggle('danger', !!signed);
  $('#musicPlace').value = prefs.musicPlace;
  musicRowOff('#musicPlaceRow', off, MUSIC_OFF_WHY);

  const parts = musicPartsOf(musicPartsKey());

  musicRowOff('#musicPartsRow', off || prefs.musicPlace === 'called', off ? MUSIC_OFF_WHY : undefined);

  // the place's own set: what only the list's foot has the room for is greyed on the bar
  for (const box of $('#musicParts').querySelectorAll('input')) {
    const not = prefs.musicPlace !== 'list' && MUSIC_LIST_ONLY.includes(box.dataset.part);

    box.checked = !not && parts.includes(box.dataset.part);
    box.disabled ||= not;
    box.parentElement.classList.toggle('not', not);
    box.parentElement.title = not ? 'Only under the chat list: the bar has no room for it' : '';
  }

  $('#musicAsk').value = onAsk;
  musicRowOff('#musicAskRow', off || !cfg?.source, off ? MUSIC_OFF_WHY : undefined);
  if (document.activeElement !== lowerBox) lowerBox.value = String(cfg?.lowerTo ?? 33);

  // a player with no volume to give cannot be lowered: said here, not found out at the next question
  const deaf = youtube && music.device && !music.caps?.volume ? `${music.device.name} takes no volume from here` : null;

  $('#musicAsk option[value="lower"]').disabled = !!deaf;

  musicRowOff(
    '#musicLowerRow',
    off || !cfg?.source || onAsk !== 'lower' || !!deaf,
    off ? MUSIC_OFF_WHY : !cfg?.source ? 'Once a source is set' : deaf || undefined,
  );

  $('#musicResume').checked = cfg?.resume !== false;

  musicRowOff(
    '#musicResumeRow',
    off || !cfg?.source || onAsk !== 'pause',
    off ? MUSIC_OFF_WHY : !cfg?.source ? 'Once a source is set' : undefined,
  );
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

$('#musicYtOpen').addEventListener('click', musicTabOpen);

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

// the switch: off keeps the source, the app and the sign-in for when it is on again; on with no source is no setup
$('#musicOn').addEventListener('change', event => {
  const { off, ...rest } = state.config?.music || {};

  if (event.target.checked) putConfig({ music: rest.source ? rest : null }, event.target);
  else putConfig({ music: { ...rest, off: true } }, event.target);
});

$('#musicParts').addEventListener('change', () => {
  const ticked = [...$('#musicParts').querySelectorAll('input:checked')].map(box => box.dataset.part);

  prefs[musicPartsKey()] = MUSIC_PARTS.filter(part => ticked.includes(part));
  savePrefs();
  musicChanged();
});

$('#musicAsk').addEventListener('change', event => putMusic({ onAsk: event.target.value }, event.target));

// the percent, 5 to 95 — clamped as typed, saved on change
$('#musicLower').addEventListener('change', event => {
  const pct = Math.min(95, Math.max(5, Math.round(Number(event.target.value)) || 33));

  event.target.value = String(pct);
  putMusic({ lowerTo: pct }, event.target);
});

$('#musicResume').addEventListener('change', event => putMusic({ resume: event.target.checked }, event.target));

$('#musicHereAgain').addEventListener('click', () => {
  Object.assign(mhere, { tries: 0, err: null, transfer: true }); // a press: what Play on does
  musicHereRemake();
  musicSetSync();
});

$('#musicHere').addEventListener('change', event => {
  prefs.musicHere = event.target.value === 'board';
  savePrefs();
  if (prefs.musicHere) musicHerePlay();
  else musicHereDrop();
  musicSetSync();
});
