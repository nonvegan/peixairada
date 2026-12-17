// What the fake Spotify has to play (fakespotify.mjs; 2026-12-06, later): four artists, their albums — one of sixty songs,
// past a page —, your playlists and one that is Spotify's own, a cover each (a PNG drawn here), and the Web API's reads of
// them in its shapes since 2026-02: a search gives ten of a kind at most, a playlist's songs are its owner's alone (403), a
// page is fifty. `read(key, where, scopes)` answers `{status, body}`, or null for a call that is not one of these.
//   liked · albums   your Liked songs and albums, uris, the newest first (the library calls change them)
//   played           what you played lately, songs, the newest first
//   named            the artists and the albums by id, to be renamed
import { deflateSync } from 'node:zlib';

export const ME = 'angler';

const ARTISTS = {
  anchovies: 'The Anchovies',
  percebes: 'Os Percebes',
  viva: 'Maré Viva',
  brisa: 'Ana Brisa',
};

const ALBUMS = {
  brackish: { name: 'Brackish', artist: 'anchovies', year: 2024, songs: ['Low Tide', 'Sardine Season', 'Kelp Forest'] },
  nets: {
    name: 'Night Nets',
    artist: 'anchovies',
    year: 2021,
    songs: ['Night Trawler', 'Tide Table', 'Harbour Lights'],
  },
  rocks: { name: 'Low Rocks', artist: 'percebes', year: 2022, songs: ['Tidepool', 'Cold Water'] },
  undertow: { name: 'Undertow', artist: 'brisa', year: 2023, kind: 'single', songs: ['Riptide Lullaby'] },
  logbook: {
    name: 'The Long Logbook',
    artist: 'viva',
    year: 2019,
    songs: Array.from({ length: 60 }, (_, day) => `Day ${day + 1}`),
  },
};

const INKS = {
  brackish: ['2c6a73', 'ead9a0'],
  nets: ['35305f', '8f88d8'],
  rocks: ['5d2a3a', 'd8909a'],
  undertow: ['2d4a2a', '9cbf7a'],
  logbook: ['8f4a2a', 'f0c060'],
  anchovies: ['24545c', 'cfe8e4'],
  percebes: ['46303a', 'e0b0b8'],
  viva: ['a0522d', 'f4d79a'],
  brisa: ['37563a', 'dfe9c0'],
  friday: ['b2512e', 'e2a24a'],
  deep: ['22343c', '3f6f78'],
  lisbon: ['2a3868', '141a38'],
};

// ---- the covers -------------------------------------------------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, start) => {
  let value = start;

  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const ends = Buffer.alloc(8);
  let crc = 0xffffffff;

  for (const byte of body) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  ends.writeUInt32BE(data.length, 0);
  ends.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 4);
  return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
}

/** A cover 64 px square: the first ink a sky, the second the sea under a slope. */
export function cover(id) {
  const [sky, sea] = (INKS[id] || ['5c5b54', 'd6d5cd']).map(ink => Buffer.from(ink, 'hex'));
  const size = 64;
  const rows = [];

  for (let top = 0; top < size; top++) {
    rows.push(Buffer.from([0]));
    for (let left = 0; left < size; left++) rows.push(top > 44 - left / 4 ? sea : sky);
  }

  const head = Buffer.alloc(13);

  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- the catalogue ----------------------------------------------------------------------------------------------------
/** `host()`: where the covers are served from, known once the fake listens. */
export function makeCatalog(host) {
  const images = id => [64, 300, 640].map(width => ({ url: `${host()}/image/${id}?w=${width}`, width, height: width }));
  const artist = id => ({ type: 'artist', id, uri: `spotify:artist:${id}`, name: ARTISTS[id] });

  const album = id => ({
    type: 'album',
    id,
    uri: `spotify:album:${id}`,
    name: ALBUMS[id].name,
    album_type: ALBUMS[id].kind || 'album',
    release_date: `${ALBUMS[id].year}-03-01`,
    total_tracks: ALBUMS[id].songs.length,
    artists: [artist(ALBUMS[id].artist)],
    images: images(id),
  });

  const songs = [];

  for (const id of Object.keys(ALBUMS)) {
    for (const name of ALBUMS[id].songs) {
      const track = `track${songs.length}`;

      songs.push({
        type: 'track',
        id: track,
        uri: `spotify:track:${track}`,
        name,
        duration_ms: 200_000 + songs.length * 10_000,
        artists: [artist(ALBUMS[id].artist)],
        get album() {
          return album(id);
        },
        of: id,
      });
    }
  }

  const song = name => songs.find(one => one.name === name);
  const plain = one => (one ? { ...one, of: undefined } : one); // the getter read: as it goes on the wire
  const bare = one => ({ ...plain(one), album: undefined }); // an album's own songs do not name it

  /** An album asked for by itself, or one of those saved: with its first fifty songs. */
  const whole = id => {
    const inIt = songs.filter(one => one.of === id);

    return { ...album(id), tracks: { total: inIt.length, items: inIt.slice(0, 50).map(bare) } };
  };

  const file = {
    type: 'track',
    id: null,
    uri: 'spotify:local:::A+tape:90',
    name: 'A tape',
    is_local: true,
    artists: [],
  };

  const lists = {
    friday: {
      name: 'Friday deploys',
      owner: ME,
      songs: [
        ...songs.slice(0, 3),
        ...['Tidepool', 'Night Trawler', 'Riptide Lullaby', 'Cold Water', 'Harbour Lights'].map(song),
      ],
    },
    deep: {
      name: 'Deep work',
      owner: ME,
      songs: [song('Cold Water'), null, file, song('Tide Table'), song('Tidepool')],
    },
    lisbon: { name: 'Lisbon at night', owner: 'spotify', songs: ['Day 1', 'Day 2', 'Day 3'].map(song) },
  };

  const list = id => ({
    type: 'playlist',
    id,
    uri: `spotify:playlist:${id}`,
    name: lists[id].name,
    owner: {
      id: lists[id].owner,
      display_name: lists[id].by ?? (lists[id].owner === 'spotify' ? 'Spotify' : 'An angler'),
    },
    images: images(id),
    items: { total: lists[id].songs.length },
  });

  const catalog = {
    songs,
    lists,
    song,
    plain,
    named: { artists: ARTISTS, albums: ALBUMS },
    liked: ['Tidepool', 'Riptide Lullaby', 'Night Trawler'].map(name => song(name).uri),
    albums: ['spotify:album:nets', 'spotify:album:logbook'],
    played: ['Cold Water', 'Tidepool', 'Cold Water', 'Day 1'].map(song),

    /** The songs of an album, an artist or a playlist; null for one that is not here. */
    of(uri) {
      const [, kind, id] = String(uri).split(':');

      if (kind === 'album' && ALBUMS[id]) return songs.filter(one => one.of === id);
      if (kind === 'artist' && ARTISTS[id]) return songs.filter(one => one.artists[0].id === id);
      return kind === 'playlist' && lists[id] ? lists[id].songs.filter(one => one && !one.is_local) : null;
    },

    read(key, where, scopes) {
      const ask = where.searchParams;
      const limit = Number(ask.get('limit') || 20);
      const from = Number(ask.get('offset') || 0);
      const ok = body => ({ status: 200, body });
      const no = (status, message) => ({ status, body: { error: { status, message } } });

      const page = (all, shape) => ({
        total: all.length,
        limit,
        offset: from,
        items: all.slice(from, from + limit).map(shape),
      });

      const wants = scope => (scopes.includes(scope) ? null : no(403, 'Insufficient client scope'));
      const [method, path] = key.split(' ');
      const [, , what, id, part] = path.split('/');

      if (limit > 50 || (limit > 10 && (what === 'search' || part === 'albums'))) return no(400, 'Invalid limit');

      if (key === 'GET /v1/me') return ok({ id: ME, display_name: 'An angler' });
      if (key === 'GET /v1/me/playlists') return wants('playlist-read-private') || ok(page(Object.keys(lists), list));

      if (key === 'GET /v1/me/tracks') {
        const saved = uri => ({ added_at: '2026-12-01T10:00:00Z', track: plain(songs.find(one => one.uri === uri)) });

        return wants('user-library-read') || ok(page(catalog.liked, saved));
      }

      if (key === 'GET /v1/me/albums') {
        return wants('user-library-read') || ok(page(catalog.albums, uri => ({ album: whole(uri.split(':')[2]) })));
      }

      if (key === 'GET /v1/me/player/recently-played') {
        return (
          wants('user-read-recently-played') ||
          ok({ items: catalog.played.slice(0, limit).map(one => ({ track: plain(one) })) })
        );
      }

      if (what === 'me' && id === 'library') {
        const uris = (ask.get('uris') || '').split(',').filter(Boolean);
        const shelf = uri => (uri.startsWith('spotify:album:') ? 'albums' : 'liked');

        if (key === 'GET /v1/me/library/contains') {
          return wants('user-library-read') || ok(uris.map(uri => catalog[shelf(uri)].includes(uri)));
        }

        for (const uri of scopes.includes('user-library-modify') ? uris : []) {
          catalog[shelf(uri)] = catalog[shelf(uri)].filter(one => one !== uri);
          if (method === 'PUT') catalog[shelf(uri)].unshift(uri);
        }

        return wants('user-library-modify') || ok(undefined);
      }

      if (key === 'GET /v1/search') return ok(find(ask.get('q') || '', limit));
      const found = { artists: ARTISTS, albums: ALBUMS, playlists: lists }[what];

      if (method !== 'GET' || !found) return null;
      if (!Object.hasOwn(found, id)) return no(404, 'Resource not found');
      if (what === 'artists' && !part) return ok({ ...artist(id), images: images(id) });

      if (what === 'artists' && part === 'albums') {
        return ok(
          page(
            Object.keys(ALBUMS).filter(one => ALBUMS[one].artist === id),
            album,
          ),
        );
      }

      const inIt = songs.filter(one => one.of === id);

      if (what === 'albums' && !part) return ok(whole(id));
      if (what === 'albums' && part === 'tracks') return ok(page(inIt, bare));
      if (what === 'playlists' && !part) return ok(list(id));

      if (what === 'playlists' && part === 'items') {
        if (lists[id].owner !== ME) return no(403, 'Forbidden');
        return wants('playlist-read-private') || ok(page(lists[id].songs, one => ({ item: plain(one) })));
      }

      return null;
    },
  };

  /** A search: `artist:"…"` by the name alone, else every word somewhere in a song's title or its artist's. */
  function find(query, limit) {
    const by = /^artist:"(.+)"$/.exec(query)?.[1];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = text => words.every(word => text.toLowerCase().includes(word));
    const some = (all, shape) => ({ total: all.length, items: all.slice(0, limit).map(shape) });
    const heard = one => (by ? one.artists[0].name === by : hit(`${one.name} ${one.artists[0].name}`));

    return {
      tracks: some(songs.filter(heard), plain),
      artists: some(
        Object.keys(ARTISTS).filter(id => hit(ARTISTS[id])),
        id => ({ ...artist(id), images: images(id) }),
      ),
      albums: some(
        Object.keys(ALBUMS).filter(id => hit(`${ALBUMS[id].name} ${ARTISTS[ALBUMS[id].artist]}`)),
        album,
      ),
      // a playlist no longer there is a null in Spotify's list, its place kept
      playlists: some([null, ...Object.keys(lists).filter(id => hit(lists[id].name))], id => id && list(id)),
    };
  }

  return catalog;
}
