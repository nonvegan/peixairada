// What a music source says is made what it should be (2026-12-06, the review; server/music-said.mjs), end to end against the
// fake Spotify: names made to harm — markup as it is (the page escapes it: music-hostile.mjs), control characters and what
// turns a line round gone, one too long cut, one that is no text none —, a length and a volume always numbers, an address
// of Spotify's own form or none, a file of one's own with none at all; a look that holds through an answer of odd shapes;
// Spotify's words for a failure the same. A cover is asked for at the sources' own hosts alone: not where an address or a
// redirect would have the server ask, not a page or an SVG called a picture, not past its size.
import './env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startTestServer, waitFor } from '../lib/testserver.mjs';
import { startFakeSpotify } from '../scripts/fakes/fakespotify.mjs';

const { coverUrl, text, uriOf, whole } = await import('../server/music-said.mjs');
const TAG = '<img src=x onerror=alert(1)>';

async function board() {
  const spotify = await startFakeSpotify();

  const srv = await startTestServer({
    env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '250' },
  });

  await srv.api('api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ music: { source: 'spotify', clientId: spotify.clientId } }),
  });

  const page = await fetch((await srv.post('api/music/login', {})).body.url, { redirect: 'manual' });

  await fetch(page.headers.get('location'));
  const now = async () => (await srv.api('api/music')).body;

  await waitFor(async () => (await now()).state !== 'unknown', { what: 'what plays' });
  const events = await fetch(new URL(`events?key=${srv.key}`, srv.url)); // a page that listens: what plays is looked at

  return {
    spotify,
    srv,
    now,
    /** What plays is this, as the fake says it; the summary once the board has it. */
    async plays(item, title) {
      Object.assign(spotify, { tracks: [item, ...spotify.catalog.songs.slice(1, 4)], index: 0, context: null });
      return waitFor(async () => ((await now()).track?.title === title ? now() : null), { what: title });
    },
    read: path => fetch(new URL(path, srv.url), { headers: { 'x-peix-key': srv.key } }),
    async stop() {
      await events.body.cancel();
      await srv.stop();
      await spotify.close();
    },
  };
}

test('a name is a line of text, a number a number, an address one of Spotify’s or none', () => {
  assert.equal(text(`Tide ${TAG}`), `Tide ${TAG}`, 'its letters as they are: the page escapes');
  assert.equal(text('a‮gnp.exe⁦b⁩'), 'agnp.exeb');

  assert.equal(text('one\r\ntwo\x1b]0;x\x07 three'), 'one two ]0;x three');

  assert.equal(text('مرحبا‏ !'), 'مرحبا‏ !', 'a script that runs the other way is itself');
  assert.equal(text('x'.repeat(5000)).length, 300);
  for (const odd of [null, undefined, 7, {}, ['a'], { toString: 'x' }]) assert.equal(text(odd), '');

  assert.deepEqual(
    ['9" onfocus="x', {}, null, -4, 1e12, '5000', NaN].map(one => whole(one, 9000)),
    [0, 0, 0, 0, 9000, 5000, 0],
  );

  for (const odd of ['spotify:track:a/../b', 'spotify:track:a\n', ['spotify:track:a'], 'javascript:1', null]) {
    assert.equal(uriOf(odd, /^spotify:track:[A-Za-z0-9]{1,64}$/), null, String(odd));
  }
});

test('a cover’s address: the sources’ own hosts, https, and no other', () => {
  for (const yes of [
    'https://i.scdn.co/image/ab67616d',
    'https://mosaic.scdn.co/640/ab67',
    'https://image-cdn-ak.spotifycdn.com/image/ab67',
    'https://lh3.googleusercontent.com/abc=w544-h544',
    'https://i.ytimg.com/vi/x/hqdefault.jpg',
  ]) {
    assert.ok(coverUrl(yes), yes);
  }

  for (const no of [
    'http://i.scdn.co/image/ab67',
    'http://127.0.0.1:7331/api/alive',
    'http://169.254.169.254/latest/meta-data/',
    'https://localhost/x',
    'https://i.scdn.co:8443/x',
    'https://i.scdn.co.example.com/x',
    'https://evilscdn.co/x',
    'https://i.scdn.co@example.com/x',
    'file:///etc/hostname',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    '',
    null,
    { href: 'https://i.scdn.co/x' },
  ]) {
    assert.equal(coverUrl(no), null, String(no));
  }
});

test(
  'what plays, the queue and a search, said to harm: every field what it should be',
  { timeout: 60_000 },
  async () => {
    const { spotify, srv, now, plays, read, stop } = await board();

    try {
      Object.assign(spotify.devices[0], { name: `Speaker‮\n${TAG}`, volume_percent: '60" onfocus="x' });

      const odd = {
        type: 'track',
        id: '../../me',
        uri: 'spotify:track:odd1',
        name: `Tide\x1b[31m ${TAG}`,
        duration_ms: '1000" onfocus="alert(1)',
        artists: [
          null,
          { name: { evil: 1 } },
          { name: 'The Cod', uri: 'javascript:alert(1)' },
          { name: 'Hake', uri: 'spotify:artist:hake' },
        ],
        album: { name: 12, uri: 'spotify:album:../../me', images: [null, { url: { evil: 1 }, width: 640 }] },
      };

      const { track, device } = await plays(odd, `Tide [31m ${TAG}`);

      assert.equal(track.id, 'odd1');
      assert.equal(track.durationMs, 0);
      assert.equal(track.album, '');
      assert.equal(track.albumUri, null);
      assert.equal(track.art, false);

      assert.deepEqual(track.artists, [
        { name: '', uri: null },
        { name: 'The Cod', uri: null },
        { name: 'Hake', uri: 'spotify:artist:hake' },
      ]);

      assert.deepEqual([device.name, device.volume], [`Speaker ${TAG}`, 0]);

      // a file of one's own: words for an address, so none
      const file = {
        type: 'track',
        id: null,
        uri: `spotify:local:${TAG}:x:y:9`,
        name: 'A tape',
        is_local: true,
        artists: [],
        duration_ms: 9000,
      };

      const own = (await plays(file, 'A tape')).track;

      assert.equal(own.uri, null);
      assert.match(own.id, /^[0-9a-f]{20}$/);
      assert.equal((await srv.post('api/music', { do: 'like', uri: file.uri, on: true })).status, 400);

      // the queue and a search: the same, and what is of no shape at all left out
      Object.assign(spotify, {
        tracks: [spotify.catalog.songs[0], odd, null, file, { uri: {} }, 'x', spotify.catalog.songs[2]],
        index: 0,
      });

      const { queue } = await (await read('api/music/queue')).json();

      assert.deepEqual([queue[0].uri, queue[0].durationMs, queue[0].nth], ['spotify:track:odd1', 0, 0]);
      assert.deepEqual([queue[1].title, queue[1].nth], ['Kelp Forest', 5], 'its place is Spotify’s');
      spotify.catalog.songs[0].name = `Low‮ Tide ${TAG}`;
      spotify.catalog.named.artists.anchovies = `The\n"Cod" ${TAG}`;
      const found = await (await read('api/music/search?q=low')).json();

      assert.equal(found.songs[0].title, `Low Tide ${TAG}`);
      const artist = await (await read('api/music/open?what=spotify:artist:anchovies')).json();

      assert.equal(artist.title, `The "Cod" ${TAG}`);

      for (const what of [
        'spotify:artist:../me',
        'spotify:playlist:a?x=1',
        '__proto__',
        'constructor',
        'spotify:user:a',
      ]) {
        assert.equal((await read(`api/music/open?what=${encodeURIComponent(what)}`)).status, 400, what);
      }

      assert.equal((await now()).error, null);
    } finally {
      await stop();
    }
  },
);

test(
  'a cover is fetched from the sources’ hosts alone, as a picture, up to its size',
  { timeout: 60_000 },
  async () => {
    const { spotify, plays, read, stop } = await board();
    let asked = 0;

    const inside = createServer((req, res) => {
      asked++;
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(Buffer.from('89504e470d0a1a0a', 'hex'));
    });

    await /** @type {Promise<void>} */ (new Promise(resolve => inside.listen(0, '127.0.0.1', resolve)));
    const within = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (inside.address()).port}/secret.png`;
    let sent = 0;

    spotify.image = (id, res) => {
      if (id === 'moved') res.writeHead(302, { location: within }).end();
      else if (id === 'page') res.writeHead(200, { 'content-type': 'image/png' }).end('<script>alert(1)</script>');
      else if (id === 'drawn') res.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<svg onload="alert(1)"/>');
      else if (id === 'huge') {
        res.writeHead(200, { 'content-type': 'image/png' });
        const part = Buffer.alloc(256 * 1024, 1);

        const more = () => {
          while (!res.destroyed && sent < 400 * part.length) {
            sent += part.length;
            if (!res.write(part)) return res.once('drain', more);
          }

          res.end();
        };

        more();
      } else return false;

      return true;
    };

    const shows = async (url, name) => {
      const song = { ...spotify.catalog.plain(spotify.catalog.songs[0]), id: name, uri: `spotify:track:${name}`, name };

      const { track } = await plays({ ...song, album: { name, images: [{ url, width: 640 }] } }, name);

      return read(`api/music/art?id=${track.id}`);
    };

    try {
      const good = await shows(`${spotify.url}/image/brackish`, 'good');

      assert.equal(good.status, 200);
      assert.equal(good.headers.get('content-type'), 'image/png');
      assert.equal(good.headers.get('x-content-type-options'), 'nosniff');

      assert.equal((await shows(within, 'within')).status, 404, 'another address of this computer’s');
      assert.equal((await shows(`${spotify.url}/image/moved`, 'moved')).status, 404, 'a redirect to one');
      assert.equal(asked, 0, 'never asked');
      assert.equal((await shows(`${spotify.url}/image/page`, 'page')).status, 404, 'a page called a picture');
      assert.equal((await shows(`${spotify.url}/image/drawn`, 'drawn')).status, 404, 'an SVG');
      assert.equal((await shows(`${spotify.url}/image/huge`, 'huge')).status, 404, 'past its size');
      assert.ok(sent < 50 * 1024 * 1024, `given up long before its end: ${sent}`);

      // a row's the same: one whose address is none of theirs has no cover to ask for
      const row = {
        ...spotify.catalog.plain(spotify.catalog.songs[1]),
        album: { name: 'x', images: [{ url: within }] },
      };

      Object.assign(spotify, { tracks: [spotify.catalog.songs[0], row], index: 0 });
      assert.equal((await (await read('api/music/queue')).json()).queue[0].art, null);
    } finally {
      await stop();
      inside.close();
    }
  },
);
