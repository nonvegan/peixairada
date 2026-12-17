// YouTube Music as the board's source of music (2026-12-06): it has no API of its own to be a remote for, so the board
// drives the player that is already playing it — two of them, the first there is (server/music.mjs asks, as of Spotify):
//
// * **Its tab in the Mac app** (`ytTab`): the board's page, in the app, hears the tab through the shell and tells the
//   server (POST /api/music/tab); a command goes back as a `music-do` event to the app's page alone, and on to the tab.
//   It counts while an app's page listens (`appHere`): the app quit, its tab is gone too.
// * **Linux's media controls, MPRIS**, over the session bus by `busctl --user`: each player is a name on it
//   (`org.mpris.MediaPlayer2.…`), and which of them is YouTube Music is `playerRank`'s to say.
//
// Nothing is kept and nothing signed in to. No queue and no devices: neither says them.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants as fsc, fstatSync, openSync, readlinkSync, readSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findBin } from './bins.mjs';
import { failure } from './music.mjs';
import { DAY_MS, imageType, listOf, text, whole } from './music-said.mjs';
import { sseClients } from './sse.mjs';

const run = promisify(execFile);
const MPRIS = 'org.mpris.MediaPlayer2';
const PLAYER = `${MPRIS}.Player`;
const OBJECT = '/org/mpris/MediaPlayer2';
const onLinux = process.platform === 'linux' || !!process.env.BUSCTL_BIN; // …or a busctl named outright, the tests' anywhere
const YT_APP = /youtube[ ._-]?music|ytm(?:desktop|usic)/i; // its desktop apps, by the name they go by
const BROWSER = /chrom(?:e|ium)|firefox|librewolf|brave|vivaldi|opera|edge|epiphany/i;

const TAB_MS = Number(process.env.MUSIC_TAB_MS || 20_000); // a tab that plays speaks every five seconds, and after each command

const yt = {
  tab: null, // the app's tab as last heard: {track, state, volume, progressMs, at, due}: `due`, when it is to have spoken again
  player: null, // the player on the bus at the last look: its name, kept while another is no better
  names: new Map(), // bus name -> Identity: asked once, a name is one process's
  deaf: new Set(), // players that took a volume and did not move
};

/** A track as the page draws it. Its id is what it says, its cover's address too: a browser gives the cover a moment
 *  after the title, and the page asks for a cover once per id. */
function trackFrom({ title, artist, album, durationMs, artUrl, ref = '' }) {
  if (!title) return null;

  const id = createHash('sha256')
    .update(JSON.stringify([ref, title, artist, album, artUrl]))
    .digest('hex')
    .slice(0, 20);

  return { id, title, artist, album, durationMs, kind: 'track', artUrl: artUrl || null };
}

// ---- the app's tab ---------------------------------------------------------------------------------------------------
/** An app's page listens (its stream says so, `?app=1`): the tab, if there is one, can be heard and told. */
const appHere = () => [...sseClients].some(res => res.app);

/** What the tab says, through the app's page: `{title, artist, album, art, playing, ms, durationMs, volume}`, or
 *  `{gone: true}` once it is closed. Everything a page said: cut and clamped. */
export function ytTab(body) {
  if (body.gone === true) {
    yt.tab = null;
    return;
  }

  const art = text(body.art, 2000);

  const track = trackFrom({
    title: text(body.title),
    artist: text(body.artist),
    album: text(body.album),
    durationMs: whole(body.durationMs, DAY_MS),
    artUrl: /^https:\/\//i.test(art) ? art : null,
  });

  const playing = !!track && body.playing === true;

  yt.tab = {
    track,
    state: !track ? 'idle' : playing ? 'playing' : 'paused',
    volume: whole(body.volume, 100),
    progressMs: whole(body.ms, DAY_MS),
    at: Date.now(),
    due: playing ? Date.now() + TAB_MS : Infinity, // paused, it has nothing to say
  };
}

function tellTab(what, value) {
  const payload = `event: music-do\ndata: ${JSON.stringify({ do: what, value })}\n\n`;

  for (const res of sseClients) if (res.app) res.write(payload);
}

/** The tab as a command leaves it, till it says itself what it does — and it does, or it is there no more: gone on to
 *  another page, or stopped. */
function tabMoved(what, { ms, pct }) {
  const at = Date.now();
  const tab = { ...yt.tab, due: Math.min(yt.tab.due, at + TAB_MS) };

  const progressMs = tab.state === 'playing' ? tab.progressMs + at - tab.at : tab.progressMs;

  yt.tab = tab;
  if (what === 'volume') yt.tab = { ...tab, volume: pct };
  else if (what === 'seek') yt.tab = { ...tab, progressMs: ms, at };
  else if (tab.track && what === 'play') yt.tab = { ...tab, state: 'playing', progressMs, at };
  else if (tab.track && what === 'pause') yt.tab = { ...tab, state: 'paused', progressMs, at };
}

// ---- Linux's media controls --------------------------------------------------------------------------------------------
async function busctl(...args) {
  const bin = findBin('busctl', 'YouTube Music’s player cannot be found');

  if (!bin) throw failure(502, 'bus', 'busctl is not on this computer — it comes with systemd');

  try {
    return (await run(bin, ['--user', '--json=short', ...args], { timeout: 5000, maxBuffer: 1024 * 1024 })).stdout;
  } catch (error) {
    const said = text(
      String(error.stderr || error.message)
        .trim()
        .split('\n')[0],
      200,
    );

    throw failure(502, 'bus', `the media controls did not answer: ${said}`);
  }
}

/** busctl's JSON as plain values: each `{type, data}` its data, all the way down. */
function plain(value) {
  if (Array.isArray(value)) return value.map(plain);
  if (!value || typeof value !== 'object') return value;
  if ('type' in value && 'data' in value) return plain(value.data);
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plain(inner)]));
}

/** What busctl said, read; not JSON, it did not answer. */
function read(said) {
  try {
    return plain(JSON.parse(said));
  } catch {
    throw failure(502, 'bus', 'the media controls did not answer: no sense in what came back');
  }
}

const ask = async (...args) => read(await busctl('call', ...args))?.[0];
const allOf = (name, face) => ask(name, OBJECT, 'org.freedesktop.DBus.Properties', 'GetAll', 's', face);
const tell = (name, method, ...args) => busctl('call', name, OBJECT, PLAYER, method, ...args);

/** An address is one of YouTube Music's pages: its host, not only how it begins. */
function ytPage(address) {
  const url = URL.canParse(address) ? new URL(address) : null;

  return !!url && /^https?:$/.test(url.protocol) && url.hostname === 'music.youtube.com';
}

/** How surely a player is YouTube Music: 3 its page's address is, 2 its desktop app by name, 1 a browser that names no
 *  page — Chromium and Chrome say neither an address nor a site (measured, 2026-12-06), so what one plays is taken for it
 *  when nothing surer is there —, 0 not: a player that names another page, or anything else. */
export function playerRank(name, identity, url) {
  if (url) return ytPage(url) ? 3 : 0;
  if (YT_APP.test(`${name} ${identity}`)) return 2;
  return BROWSER.test(`${name.slice(MPRIS.length)} ${identity}`) ? 1 : 0;
}

async function players() {
  const all = await ask('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames');

  const names = listOf(all).filter(
    // playerctl's daemon stands for another player, which is here too
    name => /^org\.mpris\.MediaPlayer2\.[\w.-]+$/.test(name) && name !== `${MPRIS}.playerctld`,
  );

  for (const gone of [...yt.names.keys()].filter(name => !names.includes(name))) {
    yt.names.delete(gone);
    yt.deaf.delete(gone);
  }

  const found = await Promise.all(
    names.map(async name => {
      try {
        if (!yt.names.has(name)) yt.names.set(name, text((await allOf(name, MPRIS)).Identity, 60));
        const props = await allOf(name, PLAYER);
        const meta = props.Metadata || {};
        const identity = yt.names.get(name) || name.slice(MPRIS.length + 1);
        const rank = playerRank(name, identity, text(meta['xesam:url'], 2000));

        return { name, identity, props, meta, rank };
      } catch (error) {
        if (name === yt.player) throw error; // the one there was: not seen is not gone
        return null; // gone between the two asks, or not one to answer: the others still are
      }
    }),
  );

  return found.filter(player => player?.rank);
}

/** The player to drive: the surest, then one that plays, then the one it was. */
async function findPlayer() {
  const score = player =>
    player.rank * 4 + (player.props.PlaybackStatus === 'Playing' ? 2 : 0) + (player.name === yt.player ? 1 : 0);

  const best = (await players()).sort((left, right) => score(right) - score(left))[0] || null;

  yt.player = best?.name || null;
  return best;
}

async function setVolume(player, pct) {
  await busctl('set-property', player.name, OBJECT, PLAYER, 'Volume', 'd', String(pct / 100));
  // a player may take it and not move, with no word of it (Chromium does): read back
  await new Promise(resolve => setTimeout(resolve, 150));
  const now = read(await busctl('get-property', player.name, OBJECT, PLAYER, 'Volume'));

  if (Math.abs(now - pct / 100) < 0.02) return;
  yt.deaf.add(player.name);
  throw failure(409, 'volume', `${player.identity} takes no volume from here`);
}

// ---- the source, as server/music.mjs asks it ---------------------------------------------------------------------------
/** What to do when there is no player: on Linux any will do; elsewhere the app's tab is the one there is. */
export const noPlayerWords = (linux, app) =>
  app
    ? 'Open YouTube Music: it plays in a tab here'
    : linux
      ? 'Play YouTube Music in a browser or its app on this computer'
      : 'YouTube Music needs the Mac app, which plays it in a tab, or Linux';

export const ytHint = () => noPlayerWords(onLinux, appHere());

const nothing = () => ({ state: 'idle', track: null, device: null, at: Date.now() });

/** What plays now, as music.mjs keeps it; `player` the one on the bus, for the commands after. */
export async function ytLook() {
  if (!appHere() || Date.now() > yt.tab?.due) yt.tab = null;

  if (yt.tab) {
    const { volume, due: _due, ...tab } = yt.tab;

    return {
      ...tab,
      device: { id: null, name: 'the board’s tab', kind: 'Tab', volume, active: true, here: true, canVolume: true },
      canSeek: !!tab.track?.durationMs,
    };
  }

  if (!onLinux) return nothing();
  const player = await findPlayer();

  if (!player) return nothing();
  const { name, identity, props, meta } = player;
  const ref = text(meta['mpris:trackid']);
  const canVolume = Number.isFinite(props.Volume) && !BROWSER.test(`${name} ${identity}`) && !yt.deaf.has(name);

  const track =
    props.PlaybackStatus === 'Stopped'
      ? null
      : trackFrom({
          title: text(meta['xesam:title']),
          artist: text([meta['xesam:artist'] || []].flat().join(', ')),
          album: text(meta['xesam:album']),
          durationMs: whole((meta['mpris:length'] || 0) / 1000, DAY_MS),
          artUrl: text(meta['mpris:artUrl'], 2000),
          ref,
        });

  return {
    state: !track ? 'idle' : props.PlaybackStatus === 'Playing' ? 'playing' : 'paused',
    track,
    device: {
      id: createHash('sha256').update(name).digest('hex').slice(0, 12), // two windows of one browser are two
      name: identity,
      kind: 'Computer',
      volume: canVolume ? whole(props.Volume * 100, 100) : null,
      active: true,
      here: true, // the session bus is this computer's
      canVolume,
    },
    progressMs: whole((props.Position || 0) / 1000, DAY_MS),
    canSeek: props.CanSeek === true && /^\/[\w/]+$/.test(ref),
    player: { name, identity, ref },
    at: Date.now(),
  };
}

/** One command, to the tab if it is there, else to the player of the last look (`now`). */
const act = (what, onBus) => async (args, now) => {
  if (yt.tab && appHere()) {
    tellTab(what, args.ms ?? args.pct ?? null);
    tabMoved(what, args); // it says so itself only a moment later: a second press before that is on this
    return;
  }

  if (!now?.player) throw failure(409, 'device', ytHint());
  await onBus(now.player, args);
};

export const YT_ACTS = {
  play: act('play', player => tell(player.name, 'Play')),
  pause: act('pause', player => tell(player.name, 'Pause')),
  next: act('next', player => tell(player.name, 'Next')),
  prev: act('prev', player => tell(player.name, 'Previous')),
  seek: act('seek', (player, { ms }) => tell(player.name, 'SetPosition', 'ox', player.ref, String(ms * 1000))),
  volume: act('volume', (player, { pct }) => setVolume(player, pct)),
};

// ---- the cover -------------------------------------------------------------------------------------------------------
/** A cover a player left on disk (`file:`): only under the system's temp folder, where a browser puts it — the real path,
 *  a link out of it followed first, and the file opened the one that is there —, a file, at most `max` bytes, an image
 *  by its own bytes. Null: none of that. */
export function coverFile(url, max) {
  let fd = null;

  try {
    const inTemp = path => path.startsWith(realpathSync(tmpdir()) + sep);
    const path = realpathSync(fileURLToPath(url));

    if (!inTemp(path)) return null;
    fd = openSync(path, fsc.O_RDONLY | fsc.O_NOFOLLOW | fsc.O_NONBLOCK); // a pipe left there must not hold the server
    const stat = fstatSync(fd);

    if (!stat.isFile() || stat.size > max) return null;
    // a folder on the way to it can be another by the time it is opened: where what was opened is, on Linux, whose
    // players these are
    if (process.platform === 'linux' && !inTemp(readlinkSync(`/proc/self/fd/${fd}`))) return null;
    const room = Buffer.alloc(stat.size + 1);
    let size = 0;

    for (let got = 1; got && size < room.length; size += got) got = readSync(fd, room, size, room.length - size, null);
    if (size > stat.size) return null; // being written
    const bytes = room.subarray(0, size);
    const type = imageType(bytes);

    return type && { type, bytes };
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}
