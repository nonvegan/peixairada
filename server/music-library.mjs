// What there is to play, for the player (2026-12-06, later): what is next and where it comes from, a search, your library
// — Liked songs, albums, what you played lately, your playlists —, and an album, an artist or a playlist opened. Read
// only, and only when the page asks: nothing here is polled. Starting one is server/music.mjs's (`start`, `queue`,
// `skip`, `like`). Spotify's limits since 2026-02 for an app of one's own, and what is done about each: a search gives ten
// of a kind at most; an artist has no top tracks, so their songs are a search's by their name; a playlist's songs are its
// owner's and collaborators' alone, so another's is `closed` — it plays all the same, and its songs are then the queue's.
// Covers: Spotify's addresses stay here (`coverKey`); the page asks for a key's bytes (its CSP lets in no new host).
import { createHash, randomInt } from 'node:crypto';
import {
  ART_MAX,
  failure,
  imageOf,
  LIBRARY_WORDS,
  libraryAllowed,
  libraryStamp,
  likedLook,
  playingFrom,
  SET_URI,
  SONG_URI,
  spotifyAsk,
  trackOf,
  wants,
} from './music.mjs';
import { coverBytes, coverUrl, listOf, text, uriOf, whole } from './music-said.mjs';

const QUEUE_SHOWN = 12;
const FOUND = { songs: 8, artists: 3, albums: 5, playlists: 5 }; // a search's, of the ten of each Spotify gives
const PAGE = 50; // Spotify's most for a list; ten for an artist's albums
const PLAYLISTS_MAX = 200;
const MANY = 1_000_000; // songs: a count past it is none
const KEEP_MS = Number(process.env.MUSIC_KEEP_MS || 60_000); // your library as read, a name by its address, an album as yours
const THUMB = 64; // px: a row's 32 px square at twice the pixels
const NAMES_MAX = 500; // …each
const COVERS_MAX = 2000; // addresses kept
const COVERS_HELD = Number(process.env.MUSIC_COVERS || 300); // …and bytes
const LATER_PAGES = 5; // of long albums' songs, read for one start
const ALBUM_MAX = 2000; // songs: a count past it is none

let held = { stamp: -1 };

/** What is kept of the sign-in and your library as they are now: they move, and it is another — an answer still on its
 *  way to the old one is lost with it. */
function keep() {
  if (held.stamp !== libraryStamp()) {
    held = { stamp: libraryStamp(), at: 0, library: null, me: null, names: new Map(), saved: new Map(), since: 0 };
  }

  // renamed, or let go, in Spotify's own app
  if (Date.now() - held.since > KEEP_MS) Object.assign(held, { names: new Map(), saved: new Map(), since: Date.now() });

  return held;
}

const covers = new Map(); // key -> {url, art: {type, bytes} | undefined}

function coverKey(images, least = THUMB) {
  const url = imageOf(images, least);

  if (!coverUrl(url)) return null;
  const key = createHash('sha256').update(url).digest('hex').slice(0, 24);

  if (!covers.has(key)) covers.set(key, { url });
  if (covers.size > COVERS_MAX) covers.delete(covers.keys().next().value);
  return key;
}

/** A row's cover by its key; null for one the board never named. */
export async function musicCover(key) {
  const cover = covers.get(key);

  if (!cover) return null;
  const art = cover.art || (await coverBytes(cover.url, ART_MAX));

  if (!art) return null;
  cover.art = art;
  covers.delete(key);
  covers.set(key, cover); // the last asked for is the last let go
  const full = [...covers.values()].filter(one => one.art);

  if (full.length > COVERS_HELD) full[0].art = undefined;
  return art;
}

/** A song as a row: none for what Spotify cannot be asked to play (a file of your own, a song gone from a playlist). */
function songOf(item, album) {
  const from = album && item ? { ...item, album } : item;

  if (!uriOf(from?.uri, SONG_URI)) return null;
  const { artUrl, ...song } = trackOf(from);

  return { ...song, art: coverKey(from.type === 'episode' ? from.images || from.show?.images : from.album?.images) };
}

const names = artists =>
  text(
    listOf(artists)
      .map(artist => text(artist.name))
      .join(', '),
  );

const ALBUM_KIND = { __proto__: null, album: 'Album', single: 'Single', compilation: 'Compilation' };
const year = date => /^\d{4}/.exec(date)?.[0] || '';
const songs = count => (count === 1 ? '1 song' : `${count} songs`);

const thing = (item, kind, sub) =>
  uriOf(item?.uri, SET_URI) ? { kind, uri: item.uri, title: text(item.name), sub, art: coverKey(item.images) } : null;

const artistOf = item => thing(item, 'artist', 'Artist');

const albumOf = (item, by = true) =>
  thing(
    item,
    'album',
    [ALBUM_KIND[item?.album_type] || 'Album', year(item?.release_date), by && names(item?.artists)]
      .filter(Boolean)
      .join(' · '),
  );

/** A playlist: yours with how many songs, another's with whose. */
function playlistOf(item, me) {
  const mine = !!me && item?.owner?.id === me;
  const count = item?.items?.total ?? item?.tracks?.total; // `tracks` till 2026-02

  const row = thing(
    item,
    'playlist',
    mine ? songs(whole(count, MANY)) : `Playlist · ${text(item?.owner?.display_name) || 'Spotify'}`,
  );

  return row && { ...row, mine };
}

const some = list => (list || []).filter(Boolean);
const query = fields => new URLSearchParams(fields).toString();

/** Your Spotify id, once a sign-in: whose playlist one is. Null: not said, and none is called yours. */
async function meId() {
  const kept = keep();

  kept.me ||= await spotifyAsk('GET', '/v1/me').then(
    me => text(me?.id) || null,
    () => null,
  );

  return kept.me;
}

function browses() {
  wants('browse', 'picks its songs on its own page');
}

function reads() {
  browses();
  if (!libraryAllowed()) throw failure(409, 'scope', LIBRARY_WORDS);
}

// ---- what is next -----------------------------------------------------------------------------------------------------
/** The name of the set playing: your own words for the songs the board started, the song's for its album or artist,
 *  asked of Spotify for a playlist; none for one it does not say (its own mixes). */
async function fromName() {
  const { now, started } = playingFrom();
  const track = now?.track;
  const uri = now?.context;

  if (!track) return null;

  if (!uri) {
    return started?.uris.includes(track.uri) ? { name: started.name, uri: null } : null;
  }

  if (/^spotify:user:[^:]+:collection$/.test(uri) || uri === 'spotify:collection') {
    return { name: 'Liked songs', uri: 'liked' };
  }

  if (uri === track.albumUri) return { name: track.album, uri };
  if (!SET_URI.test(uri)) return null;
  const kept = keep().names;

  if (!kept.has(uri)) {
    const [, kind, id] = uri.split(':');

    const answer = await spotifyAsk('GET', `/v1/${kind}s/${id}${kind === 'playlist' ? '?fields=name' : ''}`).catch(
      error => {
        if (error.why === 'gone') return null;
        throw error;
      },
    );

    if (kept.size > NAMES_MAX) kept.clear();
    kept.set(uri, text(answer?.name) || null);
  }

  return kept.get(uri) ? { name: kept.get(uri), uri } : null;
}

/** Where it plays from, an album of yours with the shelf it is on (2026-12-08): Albums plays, whoever started it. */
async function fromWhere() {
  const from = await fromName();

  if (!from?.uri?.startsWith('spotify:album:') || !libraryAllowed()) return from;
  const { saved } = keep();

  if (!saved.has(from.uri)) {
    const answer = await spotifyAsk('GET', `/v1/me/library/contains?uris=${encodeURIComponent(from.uri)}`).catch(
      () => null,
    );

    if (!Array.isArray(answer)) return from;
    if (saved.size > NAMES_MAX) saved.clear();
    saved.set(from.uri, answer[0] === true);
  }

  return saved.get(from.uri) ? { ...from, shelf: 'albums' } : from;
}

/** `{queue, from}`: what plays after this, Spotify's queue's first (it pads the queue with the set's next, repeated), each
 *  with its place in it (`nth`: a file of your own is in the queue and no row), and what it plays from. The player asks as it opens: so is whether you like the song. */
export async function musicQueue() {
  wants('queue', 'does not say what plays next');
  likedLook();

  const [answer, from] = await Promise.all([
    spotifyAsk('GET', '/v1/me/player/queue'),
    fromWhere().catch(() => null), // what it plays from is an extra
  ]);

  const all = Array.isArray(answer?.queue) ? answer.queue : []; // a place in it is a place in Spotify's
  const now = playingFrom().now;
  // the song on repeat is no news of what comes next: it is left out till another one is
  const other = now?.repeat === 'track' ? all.findIndex(item => item?.uri !== now.track?.uri) : 0;
  const first = other < 0 ? all.length : other;
  const rows = all.slice(first, first + QUEUE_SHOWN).map((item, at) => ({ song: songOf(item), nth: first + at }));

  return { queue: rows.filter(row => row.song).map(({ song, nth }) => ({ ...song, nth })), from };
}

// ---- a search ---------------------------------------------------------------------------------------------------------
export async function musicSearch(words) {
  browses();
  const asked = String(words || '').trim();

  if (!asked || asked.length > 200) throw failure(400, 'bad', 'expected ?q= — what to look for, 200 letters at most');

  const answer = await spotifyAsk(
    'GET',
    `/v1/search?${query({ q: asked, type: 'track,artist,album,playlist', limit: 10 })}`,
  );

  return {
    songs: some(listOf(answer?.tracks?.items).map(item => songOf(item))).slice(0, FOUND.songs),
    artists: some(listOf(answer?.artists?.items).map(artistOf)).slice(0, FOUND.artists),
    albums: some(listOf(answer?.albums?.items).map(item => albumOf(item))).slice(0, FOUND.albums),
    playlists: some(listOf(answer?.playlists?.items).map(item => playlistOf(item, keep().me))).slice(
      0,
      FOUND.playlists,
    ),
  };
}

// ---- your library -----------------------------------------------------------------------------------------------------
/** `{liked, albums, playlists}`: how many Liked songs and albums, and every playlist of yours or that you follow. */
export async function musicLibrary() {
  reads();
  const kept = keep();

  if (kept.library && Date.now() - kept.at < KEEP_MS) return kept.library;

  const [me, liked, albums, first] = await Promise.all([
    meId(),
    spotifyAsk('GET', '/v1/me/tracks?limit=1'),
    spotifyAsk('GET', '/v1/me/albums?limit=1'),
    spotifyAsk('GET', `/v1/me/playlists?limit=${PAGE}`),
  ]);

  const lists = listOf(first?.items);

  for (let from = PAGE; from < Math.min(first?.total || 0, PLAYLISTS_MAX); from += PAGE) {
    lists.push(...listOf((await spotifyAsk('GET', `/v1/me/playlists?limit=${PAGE}&offset=${from}`))?.items));
  }

  const library = {
    liked: whole(liked?.total, MANY),
    albums: whole(albums?.total, MANY),
    playlists: some(lists.map(item => playlistOf(item, me))),
  };

  Object.assign(kept, { library, at: Date.now() });
  return library;
}

/** Your albums played as one (2026-12-08), as `start` takes it: one of them at random, from its first song; shuffled,
 *  songs of theirs at random — by name, no set of Spotify's being all of them —, out of fifty in a row of them, the most
 *  it lists at once. It lists an album with its first fifty songs: a later one that comes up is read for, a page of them
 *  at a time, LATER_PAGES at most. `{start: null}`: none saved. */
export async function musicAlbumsPick(shuffled) {
  reads();
  const total = whole((await spotifyAsk('GET', '/v1/me/albums?limit=1'))?.total, MANY);

  if (!total) return { start: null };
  const limit = shuffled ? PAGE : 1;
  const from = randomInt(Math.max(1, total - limit + 1));
  const answer = await spotifyAsk('GET', `/v1/me/albums?limit=${limit}&offset=${from}`);
  const albums = listOf(answer?.items).map(one => one.album);

  const uris = [];

  const left = (shuffled ? albums : []).flatMap(album => {
    const said = listOf(album?.tracks?.items).map(one => uriOf(one.uri, SONG_URI));
    const id = uriOf(album?.uri, SET_URI)?.split(':')[2];
    const all = id ? whole(album.total_tracks, ALBUM_MAX) : 0;

    return Array.from({ length: Math.max(said.length, all) }, (_, nth) => ({ id, nth, uri: said[nth] }));
  });

  const pages = new Map(); // `album page` -> its songs

  while (left.length && uris.length < PAGE) {
    const [{ id, nth, uri }] = left.splice(randomInt(left.length), 1);
    const start = Math.floor(nth / PAGE) * PAGE;
    const key = `${id} ${start}`;

    if (uri === undefined && !pages.has(key)) {
      if (pages.size === LATER_PAGES) continue;
      const page = await spotifyAsk('GET', `/v1/albums/${id}/tracks?limit=${PAGE}&offset=${start}`);

      pages.set(key, listOf(page?.items));
    }

    const song = uri === undefined ? uriOf(pages.get(key)[nth - start]?.uri, SONG_URI) : uri;

    if (song) uris.push(song);
  }

  if (uris.length) return { start: { uris, name: 'Albums' } };
  const sets = some(albums.map(album => uriOf(album?.uri, SET_URI)));

  return { start: sets.length ? { set: sets[randomInt(sets.length)] } : null };
}

// ---- one opened -------------------------------------------------------------------------------------------------------
/** A page of a list of Spotify's: its items, and where the next page starts (null: none). */
const paged = (answer, from) => {
  const all = Array.isArray(answer?.items) ? answer.items : [];
  const next = from + all.length;

  return { items: all.filter(Boolean), next: all.length && next < whole(answer?.total, MANY) ? next : null };
};

const YOURS = {
  async liked(from) {
    const answer = await spotifyAsk('GET', `/v1/me/tracks?limit=${PAGE}&offset=${from}`);
    const { items, next } = paged(answer, from);

    const total = whole(answer?.total, MANY);

    return {
      title: 'Liked songs',
      sub: songs(total),
      total,
      songs: some(items.map(one => songOf(one.track))),
      next,
    };
  },

  async albums(from) {
    const answer = await spotifyAsk('GET', `/v1/me/albums?limit=${PAGE}&offset=${from}`);
    const { items, next } = paged(answer, from);

    return {
      title: 'Albums',
      sub: `${whole(answer?.total, MANY)} saved`,
      things: some(items.map(one => albumOf(one.album))),
      next,
    };
  },

  /** The last fifty played, each song once, the newest first. */
  async recent() {
    const answer = await spotifyAsk('GET', `/v1/me/player/recently-played?limit=${PAGE}`);
    const seen = new Map();

    for (const song of some(listOf(answer?.items).map(one => songOf(one.track)))) {
      if (!seen.has(song.uri)) seen.set(song.uri, song);
    }

    return { title: 'Played lately', sub: 'the newest first', songs: [...seen.values()], next: null };
  },
};

const OPENS = {
  async album(uri, id, from) {
    if (from) {
      const [album, answer] = await Promise.all([
        spotifyAsk('GET', `/v1/albums/${id}`),
        spotifyAsk('GET', `/v1/albums/${id}/tracks?limit=${PAGE}&offset=${from}`),
      ]);

      const { items, next } = paged(answer, from);

      return { songs: some(items.map(item => songOf(item, album))), next };
    }

    const [album, saved] = await Promise.all([
      spotifyAsk('GET', `/v1/albums/${id}`),
      libraryAllowed()
        ? spotifyAsk('GET', `/v1/me/library/contains?uris=${encodeURIComponent(uri)}`).catch(() => null)
        : null,
    ]);

    const { items, next } = paged(album?.tracks, 0);

    return {
      title: text(album?.name),
      sub: [names(album?.artists), year(album?.release_date), songs(whole(album?.total_tracks ?? items.length, MANY))]
        .filter(Boolean)
        .join(' · '),
      art: coverKey(album?.images, 160),
      saved: Array.isArray(saved) ? saved[0] === true : null,
      songs: some(items.map(item => songOf(item, album))),
      next,
    };
  },

  async artist(uri, id, from) {
    const asked = spotifyAsk(
      'GET',
      `/v1/artists/${id}/albums?${query({ include_groups: 'album,single', limit: 10, offset: from })}`,
    );

    if (from) {
      const { items, next } = paged(await asked, from);

      return { things: some(items.map(item => albumOf(item, false))), next };
    }

    const [artist, albums] = await Promise.all([spotifyAsk('GET', `/v1/artists/${id}`), asked]);
    const by = `artist:"${text(artist?.name, 150).replaceAll('"', ' ')}"`;
    const found = await spotifyAsk('GET', `/v1/search?${query({ q: by, type: 'track', limit: 10 })}`);
    const { items, next } = paged(albums, 0);

    return {
      title: text(artist?.name),
      sub: 'Artist',
      art: coverKey(artist?.images, 160),
      songs: some(
        listOf(found?.tracks?.items)
          .filter(item => listOf(item.artists).some(one => one.uri === uri))
          .map(item => songOf(item)),
      ),
      things: some(items.map(item => albumOf(item, false))),
      next,
    };
  },

  /** Its songs, unless it is neither yours nor one you work on: Spotify then says no (403), and it is `closed`. */
  async playlist(uri, id, from) {
    const listed = spotifyAsk(
      'GET',
      `/v1/playlists/${id}/items?limit=${PAGE}&offset=${from}&additional_types=track,episode`,
    ).catch(error => {
      if (error.answered === 403 || error.why === 'scope') return null;
      throw error;
    });

    const rows = items => some(items.map(one => songOf(one?.item || one?.track))); // `track` till 2026-02

    if (from) {
      const { items, next } = paged(await listed, from);

      return { songs: rows(items), next };
    }

    const [list, answer, me] = await Promise.all([
      spotifyAsk('GET', `/v1/playlists/${id}?fields=name,images,owner(id,display_name)`),
      listed,
      meId(),
    ]);

    const { items, next } = paged(answer, 0);

    return {
      title: text(list?.name),
      sub: answer
        ? `${songs(whole(answer.total ?? items.length, MANY))}${list?.owner?.id === me ? ' · yours' : ''}`
        : `Playlist by ${text(list?.owner?.display_name) || 'Spotify'}`,
      art: coverKey(list?.images, 160),
      closed: !answer,
      songs: rows(items),
      next,
    };
  },
};

/** One opened: `liked`, `albums` or `recent` of your library, or an album's, artist's or playlist's address; from a place
 *  in it, its next page. `{what, title, sub, art, songs?, things?, next, closed?, saved?}`. */
export async function musicOpened(what, start = 0) {
  const from = Number.isInteger(start) && start > 0 && start <= 100_000 ? start : 0;

  if (Object.hasOwn(YOURS, what)) {
    reads();
    return { what, ...(await YOURS[what](from)) };
  }

  browses();
  if (!SET_URI.test(what)) throw failure(400, 'bad', 'expected ?what= — liked, albums, recent, or a Spotify address');
  const [, kind, id] = what.split(':');

  return { what, ...(await OPENS[kind](what, id, from)) };
}
