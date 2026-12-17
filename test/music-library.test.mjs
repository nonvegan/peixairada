// What there is to play, and playing it from the board (2026-12-06, later; server/music-library.mjs, server/music.mjs's
// `start` · `queue` · `skip` · `like`), end to end against the fake Spotify and its catalogue: the queue with where it
// plays from, skipped along to a song in it; a search; your library, its playlists — one that is not yours closed, and
// playing all the same —, a list past a page; your albums played as one; an album's and an artist's songs; a song liked; the covers by a key and none
// the board never named. Shuffle and repeat. A sign-in from before the board asked for your library: what plays and a search as ever, your
// library and a like refused by why. What is Spotify's no to one press is not said of what plays. YouTube Music: none.
import './env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, waitFor } from '../lib/testserver.mjs';
import { startFakeSpotify } from '../scripts/fakes/fakespotify.mjs';

const OLD = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';

async function board(knobs = {}) {
  const spotify = await startFakeSpotify(knobs);

  const srv = await startTestServer({
    env: {
      SPOTIFY_API: spotify.url,
      SPOTIFY_ACCOUNTS: spotify.url,
      MUSIC_POLL_MS: '250',
      MUSIC_SKIP_GAP_MS: '5',
    },
  });

  await srv.api('api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
  });

  const signIn = async () => {
    const page = await fetch((await srv.post('api/music/login', {})).body.url, { redirect: 'manual' });

    await fetch(page.headers.get('location'));
  };

  await signIn();
  const now = async () => (await srv.api('api/music')).body;

  await waitFor(async () => (await now()).state !== 'unknown', { what: 'what plays' });

  return {
    spotify,
    srv,
    signIn,
    now,
    get: async path => (await srv.api(path)).body,
    act: (what, more = {}) => srv.post('api/music', { do: what, ...more }),
    plays: title => waitFor(async () => (await now()).track?.title === title, { what: `${title} playing` }),
    cover: key => fetch(new URL(`api/music/cover?k=${key}`, srv.url), { headers: { 'x-peix-key': srv.key } }),
    async stop() {
      await srv.stop();
      await spotify.close();
    },
  };
}

const titles = rows => rows.map(row => row.title);
const uriOf = (spotify, name) => spotify.catalog.song(name).uri;

test('the queue, where it plays from, and a song in it skipped to', { timeout: 60_000 }, async () => {
  const { spotify, now, get, act, plays, cover, stop } = await board();

  try {
    const track = (await now()).track;

    assert.equal(track.uri, 'spotify:track:track0');
    assert.deepEqual(track.artists, [{ name: 'The Anchovies', uri: 'spotify:artist:anchovies' }]);
    assert.equal(track.albumUri, 'spotify:album:brackish');

    const { queue, from } = await get('api/music/queue');

    assert.deepEqual(
      from,
      { name: 'Friday deploys', uri: 'spotify:playlist:friday' },
      "the playlist's name, asked for",
    );

    assert.deepEqual(titles(queue.slice(0, 4)), ['Sardine Season', 'Kelp Forest', 'Tidepool', 'Night Trawler']);
    assert.doesNotMatch(JSON.stringify(queue), /image\/|127\.0\.0\.1/, "a cover's address stays the server's");

    // a cover by the key its row carries; none by a key the board never gave
    const art = await cover(queue[2].art);

    assert.equal(art.status, 200);
    assert.equal(art.headers.get('content-type'), 'image/png');
    assert.equal((await cover('0'.repeat(24))).status, 404);

    // skipped to: the songs before it passed over, and it is still the playlist that plays
    assert.equal((await act('skip', { uri: queue[3].uri, nth: 3 })).status, 200);
    await plays('Night Trawler');
    assert.equal(spotify.calls['POST /v1/me/player/next'], 4);
    assert.equal(spotify.context, 'spotify:playlist:friday');

    // the page's queue a song behind: found by its address, not its old place
    await act('next');
    await act('skip', { uri: uriOf(spotify, 'Cold Water'), nth: 2 });
    await plays('Cold Water');
    const gone = await act('skip', { uri: uriOf(spotify, 'Day 9'), nth: 0 });

    assert.equal(gone.status, 409);
    assert.match(gone.body.error, /moved on/);
    assert.equal((await now()).error, null, 'a press on a song no longer there is no failure of what plays');

    // paused, the one skipped to plays
    await act('pause');
    await act('skip', { uri: uriOf(spotify, 'Harbour Lights'), nth: 0 });
    await waitFor(() => spotify.player.is_playing, { what: 'playing again' });

    // added: next, before the playlist's own
    await act('queue', { uri: uriOf(spotify, 'Day 9') });
    assert.equal((await get('api/music/queue')).queue[0].title, 'Day 9');
    await act('next');
    await plays('Day 9');
    await act('next');
    await plays('Low Tide');
  } finally {
    await stop();
  }
});

test(
  'shuffle and repeat: turned, kept over a late look, refused where Spotify does not let them',
  { timeout: 60_000 },
  async () => {
    const { spotify, now, get, act, stop } = await board();

    try {
      const first = await now();

      assert.deepEqual([first.shuffle, first.repeat, first.cannot, first.caps.modes], [false, 'off', [], true]);

      const shuffled = await act('shuffle', { on: true });

      assert.equal(shuffled.status, 200);
      assert.equal(shuffled.body.shuffle, true);
      assert.equal(spotify.player.shuffle_state, true);
      assert.equal((await get('api/music/queue')).queue[0].title, 'Harbour Lights', 'the queue is the shuffled one');

      // Spotify's word comes late: what was pressed holds over it, then Spotify's is the truth
      spotify.player.shuffle_state = false;
      assert.equal((await act('repeat', { mode: 'context' })).body.repeat, 'context');
      assert.equal((await now()).shuffle, true);
      await waitFor(async () => (await now()).shuffle === false, { what: 'what Spotify says, in the end' });
      assert.equal((await now()).repeat, 'context');

      // the song on repeat is all the queue says: none of it is what comes next
      assert.equal((await act('repeat', { mode: 'track' })).body.repeat, 'track');
      assert.equal(spotify.player.repeat_state, 'track');
      assert.deepEqual((await get('api/music/queue')).queue, []);
      assert.equal((await act('repeat', { mode: 'off' })).body.repeat, 'off');
      assert.equal((await get('api/music/queue')).queue.length, 12);

      for (const more of [{ on: 'true' }, {}]) assert.equal((await act('shuffle', more)).status, 400);

      for (const more of [{ mode: 'all' }, { mode: 'off&device_id=x' }, {}]) {
        assert.equal((await act('repeat', more)).status, 400);
      }

      // what cannot be turned for what plays is said, and refused in words; what plays is as it was
      spotify.player.actions = { disallows: { toggling_shuffle: true, toggling_repeat_context: true } };
      await waitFor(async () => (await now()).cannot.length === 2, { what: 'what cannot be turned' });
      assert.deepEqual((await now()).cannot, ['shuffle', 'context']);
      const refused = await act('shuffle', { on: true });

      assert.equal(refused.status, 502);
      assert.equal(refused.body.error, 'Spotify does not allow that for what plays');
      assert.deepEqual([(await now()).shuffle, (await now()).error, (await now()).state], [false, null, 'playing']);
    } finally {
      await stop();
    }
  },
);

test('a search, an artist, an album and a playlist opened, and started', { timeout: 60_000 }, async () => {
  const { spotify, now, srv, get, act, plays, stop } = await board();

  try {
    const found = await get('api/music/search?q=tide');

    assert.deepEqual(titles(found.songs), ['Low Tide', 'Tide Table', 'Tidepool', 'Riptide Lullaby']);
    assert.deepEqual([found.artists, found.albums, found.playlists], [[], [], []], 'a playlist gone is no row');
    const anchovies = await get('api/music/search?q=anchovies');

    assert.deepEqual(titles(anchovies.artists), ['The Anchovies']);

    assert.deepEqual(
      anchovies.albums.map(album => [album.title, album.sub]),
      [
        ['Brackish', 'Album · 2024 · The Anchovies'],
        ['Night Nets', 'Album · 2021 · The Anchovies'],
      ],
    );

    assert.equal((await srv.api('api/music/search?q=%20')).status, 400);
    assert.equal((await srv.api(`api/music/search?q=${'a'.repeat(201)}`)).status, 400);

    // an artist: songs by a search of their name (their top ones are no call any more), then albums
    const artist = await get('api/music/open?what=spotify:artist:anchovies');

    assert.equal(artist.title, 'The Anchovies');
    assert.equal(artist.songs.length, 6);
    assert.deepEqual(titles(artist.things), ['Brackish', 'Night Nets']);

    // an album: its songs with its cover; saved or not; a long one by pages
    const album = await get('api/music/open?what=spotify:album:nets');

    assert.equal(album.sub, 'The Anchovies · 2021 · 3 songs');
    assert.equal(album.saved, true);
    assert.ok(album.songs.every(song => song.art && song.albumUri === 'spotify:album:nets'));
    const long = await get('api/music/open?what=spotify:album:logbook');

    assert.deepEqual([long.songs.length, long.next], [50, 50]);
    const rest = await get('api/music/open?what=spotify:album:logbook&from=50');

    assert.deepEqual([rest.songs.length, rest.songs[0].title, rest.next], [10, 'Day 51', null]);

    // a song in its album, the album going on from it
    await act('start', { set: 'spotify:album:nets', uri: album.songs[1].uri });

    assert.deepEqual(spotify.bodies['PUT /v1/me/player/play'], {
      context_uri: 'spotify:album:nets',
      offset: { uri: album.songs[1].uri },
    });

    await plays('Tide Table');
    const nets = await get('api/music/queue');

    assert.deepEqual(
      nets.from,
      { name: 'Night Nets', uri: 'spotify:album:nets', shelf: 'albums' },
      "the song's own album: not asked",
    );

    assert.equal(spotify.calls['GET /v1/playlists/friday'] ?? 0, 0);

    // an artist starts where Spotify starts them: it takes no song to start from
    await act('start', { set: 'spotify:artist:brisa', uri: uriOf(spotify, 'Riptide Lullaby') });
    assert.deepEqual(spotify.bodies['PUT /v1/me/player/play'], { context_uri: 'spotify:artist:brisa' });
    await plays('Riptide Lullaby');

    // songs by name: what Spotify has no set for says the board's word for it, while it is one of those that plays
    await act('start', { uris: found.songs.slice(1).map(song => song.uri), name: 'your search' });
    await plays('Tide Table');
    assert.deepEqual((await get('api/music/queue')).from, { name: 'your search', uri: null });

    // refused as asked, before Spotify hears of it
    const plain = spotify.calls['PUT /v1/me/player/play'];

    for (const bad of [
      {},
      { set: 'spotify:track:track1' },
      { set: 'spotify:album:nets/../../me' },
      { uris: [] },
      { uris: ['spotify:album:nets'] },
      { uris: Array(51).fill('spotify:track:track1') },
      { set: 'spotify:album:nets', uri: 'x' },
    ]) {
      assert.equal((await act('start', bad)).status, 400, JSON.stringify(bad));
    }

    assert.equal((await act('queue', { uri: 'spotify:playlist:friday' })).status, 400);
    assert.equal(spotify.calls['PUT /v1/me/player/play'], plain);

    // Spotify's own no to a press: said there, what plays as it was
    assert.equal((await act('start', { set: 'spotify:album:sunk' })).status, 502);
    assert.equal((await now()).error, null);
    const sunk = await srv.api('api/music/open?what=spotify:album:sunk');

    assert.equal(sunk.status, 404);
    assert.match(sunk.body.error, /no longer has it/);
    assert.equal((await srv.api('api/music/open?what=__proto__')).status, 400);
  } finally {
    await stop();
  }
});

test('your library: Liked songs, albums, played lately, playlists; a song liked', { timeout: 60_000 }, async () => {
  const { spotify, now, get, act, plays, stop } = await board();

  try {
    assert.equal((await now()).caps.library, true);
    const library = await get('api/music/library');

    assert.deepEqual([library.liked, library.albums], [3, 2]);

    assert.deepEqual(
      library.playlists.map(list => [list.title, list.sub, list.mine]),
      [
        ['Friday deploys', '8 songs', true],
        ['Deep work', '5 songs', true],
        ['Lisbon at night', 'Playlist · Spotify', false],
      ],
    );

    // kept a minute
    const asked = spotify.calls['GET /v1/me/playlists'];

    await get('api/music/library');
    assert.equal(spotify.calls['GET /v1/me/playlists'], asked);

    assert.deepEqual(titles((await get('api/music/open?what=albums')).things), ['Night Nets', 'The Long Logbook']);

    assert.deepEqual(
      titles((await get('api/music/open?what=recent')).songs),
      ['Cold Water', 'Tidepool', 'Day 1'],
      'each once, the newest first',
    );

    // a playlist of yours: a file of your own and a song gone are no rows
    const deep = await get('api/music/open?what=spotify:playlist:deep');

    assert.deepEqual([deep.sub, deep.closed], ['5 songs · yours', false]);
    assert.deepEqual(titles(deep.songs), ['Cold Water', 'Tide Table', 'Tidepool']);

    // one that is not: closed, and it plays; its songs are then the queue's
    const lisbon = await get('api/music/open?what=spotify:playlist:lisbon');

    assert.deepEqual([lisbon.sub, lisbon.closed, lisbon.songs], ['Playlist by Spotify', true, []]);
    await act('start', { set: 'spotify:playlist:lisbon' });
    await plays('Day 1');
    const { queue, from } = await get('api/music/queue');

    assert.deepEqual([from.name, queue[0].title], ['Lisbon at night', 'Day 2']);

    // the heart: asked with the queue, said as pressed, and your library read anew
    await waitFor(async () => (await now()).liked === false, { what: 'not liked yet' });
    assert.equal((await act('like', { uri: 'spotify:track:track9', on: true })).body.liked, true);
    assert.equal(spotify.catalog.liked[0], 'spotify:track:track9');
    assert.equal((await get('api/music/library')).liked, 4);
    assert.deepEqual(titles((await get('api/music/open?what=liked')).songs).slice(0, 2), ['Day 1', 'Tidepool']);
    assert.equal((await act('like', { uri: 'spotify:track:track9', on: false })).body.liked, false);
    assert.equal(spotify.catalog.liked.length, 3);
    await act('like', { uri: 'spotify:album:brackish', on: true });
    assert.equal((await get('api/music/open?what=spotify:album:brackish')).saved, true);
    assert.equal((await act('like', { uri: 'spotify:playlist:lisbon', on: true })).status, 400);
    assert.equal((await act('like', { uri: 'spotify:track:track9' })).status, 400);
  } finally {
    await stop();
  }
});

test('your albums played as one: one at random, or songs of theirs', { timeout: 60_000 }, async () => {
  const { spotify, get, act, plays, stop } = await board();
  const pick = async shuffle => (await get(`api/music/albums/pick?shuffle=${shuffle}`)).start;
  const from = async () => (await get('api/music/queue')).from;

  try {
    // not shuffled: an album of yours, whole — now one, now another
    const sets = [];

    for (let turn = 0; turn < 40; turn++) sets.push(await pick(false));
    assert.ok(sets.every(start => Object.keys(start).join() === 'set'));

    assert.deepEqual([...new Set(sets.map(start => start.set))].sort(), [
      'spotify:album:logbook',
      'spotify:album:nets',
    ]);

    // shuffled: songs of theirs, as many as a start takes, each once, another order each time
    const songs = await pick(true);
    const theirs = spotify.catalog.songs.filter(song => ['nets', 'logbook'].includes(song.of)).map(song => song.uri);

    assert.deepEqual([songs.name, songs.uris.length, new Set(songs.uris).size], ['Albums', 50, 50]);
    assert.ok(songs.uris.every(uri => theirs.includes(uri)));
    assert.notDeepEqual((await pick(true)).uris, songs.uris);
    // …the first of them not the one played next: its playing would be no sign of that
    const [first, second, ...more] = songs.uris;
    const uris = first === uriOf(spotify, 'Night Trawler') ? [second, first, ...more] : songs.uris;

    await act('start', { ...songs, uris });
    await plays(spotify.catalog.songs.find(song => song.uri === uris[0]).name);
    assert.deepEqual(await from(), { name: 'Albums', uri: null });

    // an album's later songs, past the fifty it is listed with, as much as the first
    const days = spotify.catalog.songs.filter(song => song.of === 'logbook').map(song => song.uri);

    spotify.catalog.albums = ['spotify:album:logbook'];
    const some = await pick(true);

    assert.equal(new Set(some.uris).size, 50);
    assert.ok(some.uris.some(uri => days.indexOf(uri) >= 50));
    spotify.catalog.albums = ['spotify:album:nets', 'spotify:album:logbook'];

    // an album of yours that plays is the shelf's, started wherever; one that is not is none's; one let go no more
    await act('start', { set: 'spotify:album:nets' });
    await plays('Night Trawler');
    assert.deepEqual(await from(), { name: 'Night Nets', uri: 'spotify:album:nets', shelf: 'albums' });
    const asked = spotify.calls['GET /v1/me/library/contains'];

    await from();
    assert.equal(spotify.calls['GET /v1/me/library/contains'], asked + 1, 'the song’s heart alone: the album is known');
    await act('like', { uri: 'spotify:album:nets', on: false });
    assert.deepEqual(await from(), { name: 'Night Nets', uri: 'spotify:album:nets' });
    await act('start', { set: 'spotify:album:brackish' });
    await plays('Low Tide');
    assert.deepEqual(await from(), { name: 'Brackish', uri: 'spotify:album:brackish' });

    // one left, then none
    assert.deepEqual(await pick(false), { set: 'spotify:album:logbook' });
    await act('like', { uri: 'spotify:album:logbook', on: false });
    assert.deepEqual([await pick(false), await pick(true)], [null, null]);
  } finally {
    await stop();
  }
});

test('a sign-in from before your library was asked for; another, and it is there', { timeout: 60_000 }, async () => {
  const { spotify, srv, signIn, now, get, act, plays, stop } = await board({ grant: OLD });

  try {
    assert.equal((await now()).caps.library, false);
    assert.equal((await now()).liked, null);

    for (const path of ['api/music/library', 'api/music/open?what=liked', 'api/music/albums/pick']) {
      const refused = await srv.api(path);

      assert.deepEqual([refused.status, refused.body.why], [409, 'scope'], path);
    }

    const liked = await act('like', { uri: 'spotify:track:track0', on: true });

    assert.deepEqual([liked.status, liked.body.why], [409, 'scope']);
    assert.equal((await now()).error, null);

    // what plays, a search and what it finds, as ever
    assert.equal((await get('api/music/queue')).from.name, 'Friday deploys');
    assert.equal((await get('api/music/search?q=tidepool')).songs.length, 1);
    assert.equal((await get('api/music/open?what=spotify:album:nets')).saved, null, 'saved or not: not known');
    await act('start', { set: 'spotify:album:nets' });
    await plays('Night Trawler');
    assert.equal(spotify.calls['GET /v1/me/library/contains'] ?? 0, 0, 'nothing asked that would be refused');

    spotify.grant = null;
    await signIn();
    assert.equal((await now()).caps.library, true);
    assert.equal((await get('api/music/library')).liked, 3);
  } finally {
    await stop();
  }
});

test(
  'no device active: started on this computer; a free account refused; YouTube Music has none of it',
  { timeout: 60_000 },
  async () => {
    const { spotify, srv, act, plays, stop } = await board();

    try {
      for (const device of spotify.devices) device.is_active = false;
      spotify.player = null;
      assert.equal((await act('start', { set: 'spotify:album:rocks' })).status, 200);
      assert.equal(spotify.devices[0].is_active, true);
      await plays('Tidepool');

      spotify.premium = false;
      const free = await act('start', { set: 'spotify:album:nets' });

      assert.deepEqual([free.status, free.body.why], [403, 'premium']);
      assert.equal((await srv.api('api/music/search?q=tide')).status, 200, 'a search is anyone’s');

      await srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ music: { source: 'youtube' } }),
      });

      for (const path of ['queue', 'search?q=tide', 'library', 'open?what=liked']) {
        assert.equal((await srv.api(`api/music/${path}`)).body.why, 'cap', path);
      }

      assert.equal((await act('start', { set: 'spotify:album:nets' })).body.why, 'cap');
    } finally {
      await stop();
    }
  },
);
