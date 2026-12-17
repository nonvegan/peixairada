// Spotify on the board, when things cross (2026-12-16): a sign-in, an app or the switch changed while a question or a
// command is on its way — what comes back is no one's, and nothing more goes —, refreshes that meet a new sign-in, a 429
// heeded by every call, presses one at a time, a look overtaken by a press, a question that lowers or pauses on one device
// and finds another, answers of no shape, and stand-ins that are not this machine's.
import './env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { startTestServer, tmpDir, waitFor } from '../lib/testserver.mjs';
import { defaultFixture } from '../scripts/fixture.mjs';
import { fakeBus } from '../scripts/fakes/fakebusctl.mjs';
import { startFakeSpotify } from '../scripts/fakes/fakespotify.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const now = async srv => (await srv.api('api/music')).body;
const act = (srv, what, more = {}) => srv.post('api/music', { do: what, ...more });
const kept = srv => JSON.parse(readFileSync(join(srv.dir, 'spotify-token'), 'utf8'));
const PLAYER = 'GET /v1/me/player';

const put = async (srv, music) => {
  const answer = await srv.api('api/config', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ music }),
  });

  assert.equal(answer.status, 200, JSON.stringify(answer.body));
};

/** Spotify's page said yes to: the address it sends you back to. */
async function sayYes(srv) {
  const login = await srv.post('api/music/login', {});

  assert.equal(login.status, 200, JSON.stringify(login.body));
  return (await fetch(login.body.url, { redirect: 'manual' })).headers.get('location');
}

const signIn = async srv => fetch(await sayYes(srv));

/** @param {(has: any) => Promise<void>} job
 *  @param {any} [how]
 *  A board signed in to a Spotify that plays, and both put away after `job`. */
async function board(job, { env = {}, music = {}, signedIn = true, ...more } = /** @type {any} */ ({})) {
  const spotify = await startFakeSpotify();

  const srv = await startTestServer({
    env: { SPOTIFY_API: spotify.url, SPOTIFY_ACCOUNTS: spotify.url, MUSIC_POLL_MS: '200', ...env },
    ...more,
  });

  const app = { source: 'spotify', clientId: spotify.clientId, ...music };

  try {
    await put(srv, app);

    if (signedIn) {
      await signIn(srv);
      await waitFor(async () => (await now(srv)).state === 'playing', { what: 'signed in' });
    }

    await job({ srv, spotify, app });
  } finally {
    await srv.stop();
    await spotify.close();
  }
}

/** A `~/.claude` with a chat of this process's in it, and the hand that has it ask you something, or be answered. */
function asker() {
  const fx = defaultFixture(tmpDir('peix-fx-'));
  const chat = fx.chats[1];
  const reg = join(fx.dir, 'sessions', `${process.pid}.json`);

  const ask = on =>
    writeFileSync(
      reg,
      JSON.stringify({
        pid: process.pid,
        sessionId: chat.id,
        cwd: chat.cwd,
        startedAt: Date.now(),
        version: 'fixture',
        kind: 'interactive',
        entrypoint: 'cli',
        status: on ? 'waiting' : 'idle',
        ...(on && { waitingFor: 'input needed' }),
        statusUpdatedAt: Date.now(),
      }),
    );

  ask(false);
  return { dir: fx.dir, ask };
}

const opts = { timeout: 60_000 };

test('signed out while the sign-in was being traded: it stays signed out', opts, () =>
  board(
    async ({ srv, spotify }) => {
      const back = await sayYes(srv);
      const gate = spotify.hold('POST /api/token');
      const landing = fetch(back);

      await gate.reached;
      await srv.post('api/music/logout', {});
      gate.go();
      assert.equal((await landing).status, 409);
      assert.equal(existsSync(join(srv.dir, 'spotify-token')), false);
      assert.equal((await now(srv)).needs, 'signin');

      // an answer with nothing to stay signed in with is no sign-in
      const again = await sayYes(srv);
      const bare = spotify.hold('POST /api/token');
      const poor = fetch(again);

      await bare.reached;
      bare.go({ status: 200, body: { access_token: 'only-this', expires_in: 3600 } });
      assert.equal((await poor).status, 502);
      assert.equal(existsSync(join(srv.dir, 'spotify-token')), false);
      assert.match((await now(srv)).error.words, /refused the sign-in/);
    },
    { signedIn: false },
  ),
);

test('another sign-in begun while the first was being traded: the first is no one’s', opts, () =>
  board(
    async ({ srv, spotify }) => {
      const back = await sayYes(srv);
      const gate = spotify.hold('POST /api/token');
      const first = fetch(back);

      await gate.reached;
      const other = await sayYes(srv);

      gate.go();
      assert.equal((await first).status, 409);
      assert.equal(existsSync(join(srv.dir, 'spotify-token')), false);
      assert.equal((await now(srv)).signingIn, true, 'the one begun since still waits');
      assert.equal((await fetch(other)).status, 200);
      assert.ok(spotify.refreshes.includes(kept(srv).refresh));
    },
    { signedIn: false },
  ),
);

test('a code Spotify takes its time to trade: the tab waits for its answer', opts, () =>
  board(
    async ({ srv, spotify }) => {
      const back = await sayYes(srv);
      const gate = spotify.hold('POST /api/token');
      const landing = fetch(back);

      await gate.reached;
      await sleep(2600);
      gate.go();
      assert.equal((await landing).status, 200);
    },
    { signedIn: false },
  ),
);

test('two sign-ins begun at once: one listener, the last one’s', opts, () =>
  board(
    async ({ srv }) => {
      const [first, second] = await Promise.all([srv.post('api/music/login', {}), srv.post('api/music/login', {})]);

      const backs = await Promise.all(
        [first, second].map(async one => (await fetch(one.body.url, { redirect: 'manual' })).headers.get('location')),
      );

      const landed = await Promise.all(
        backs.map(back =>
          fetch(back).then(
            answer => answer.status,
            () => 0, // its listener is gone
          ),
        ),
      );

      assert.deepEqual(landed.filter(status => status === 200).length, 1);
      assert.equal((await now(srv)).needs ?? null, null);
      assert.equal((await now(srv)).listener, 'off');
    },
    { signedIn: false },
  ),
);

test('a refresh that meets a sign-out, a new sign-in or a refusal touches its own alone', opts, () =>
  board(async ({ srv, spotify }) => {
    // signed out while it was refreshed: the new token is not written
    spotify.expire();
    const gate = spotify.hold('POST /api/token');
    const asked = srv.api('api/music/devices');

    await gate.reached;
    await srv.post('api/music/logout', {});
    gate.go();
    assert.equal((await asked).body.why, 'late');
    assert.equal(existsSync(join(srv.dir, 'spotify-token')), false);

    // another signed in while the old one's was being refused: the new one stays
    await signIn(srv);
    await waitFor(async () => (await now(srv)).state === 'playing', { what: 'in again' });
    const back = await sayYes(srv);

    spotify.expire();
    const old = spotify.hold('POST /api/token');
    const older = srv.api('api/music/devices');

    await old.reached;
    await fetch(back);
    const mine = kept(srv).refresh;

    old.go({ status: 400, body: { error: 'invalid_grant' } });
    assert.equal((await older).body.why, 'late');
    assert.equal(kept(srv).refresh, mine);
    assert.equal((await srv.api('api/music/devices')).status, 200);
  }),
);

test('what played for the one before is not said of the one there is', opts, () =>
  board(async ({ srv, spotify, app }) => {
    const { turn } = await now(srv);
    const gate = spotify.hold(PLAYER);
    const events = srv.api('api/music/queue'); // one that asks beside it

    await events;
    const look = act(srv, 'volume', { pct: 50 }); // a look follows it

    await look;
    await gate.reached;
    await srv.post('api/music/logout', {});
    gate.go();
    await sleep(100);
    assert.deepEqual([(await now(srv)).state, (await now(srv)).track ?? null], ['signin', null]);
    assert.ok((await now(srv)).turn > turn);

    // a press on what is gone is not made, whoever is signed in by then
    await signIn(srv);
    await waitFor(async () => (await now(srv)).state === 'playing', { what: 'in again' });
    const before = spotify.calls['PUT /v1/me/player/pause'] || 0;
    const stale = await act(srv, 'pause', { turn });

    assert.deepEqual([stale.status, stale.body.why], [409, 'late']);
    assert.equal(spotify.calls['PUT /v1/me/player/pause'] || 0, before);

    // a library half read when the app changes is not half of each
    const half = spotify.hold('GET /v1/me/tracks');
    const library = srv.api('api/music/library');

    await half.reached;
    await srv.post('api/music/logout', {});
    half.go();
    assert.deepEqual([(await library).status, (await library).body.why], [409, 'late']);
    await put(srv, app);
  }),
);

test('switched off in the middle of several skips: no more of them', opts, () =>
  board(
    async ({ srv, spotify, app }) => {
      const { queue } = (await srv.api('api/music/queue')).body;
      const gate = spotify.hold('POST /v1/me/player/next');
      const skipping = act(srv, 'skip', { uri: queue[3].uri, nth: 3 });

      await gate.reached;
      await put(srv, { ...app, off: true });
      const asked = { ...spotify.calls };

      gate.go();
      assert.equal((await skipping).status, 409);
      await sleep(400);
      assert.equal(spotify.calls['POST /v1/me/player/next'], asked['POST /v1/me/player/next']);
      assert.deepEqual(spotify.calls, asked, 'nothing at all is asked while off');
      assert.equal((await now(srv)).error, undefined);
    },
    { env: { MUSIC_SKIP_GAP_MS: '20' } },
  ),
);

test('Spotify’s wait is everyone’s: no press, no read, whatever it says to wait', opts, () =>
  board(async ({ srv, spotify }) => {
    spotify.limit(1e12);
    assert.equal((await act(srv, 'next')).body.why, 'rate');
    const asked = { ...spotify.calls };

    const song = 'spotify:track:track1';

    /** @type {[string, any?][]} */
    const presses = [
      ['play'],
      ['pause'],
      ['next'],
      ['prev'],
      ['seek', { ms: 1 }],
      ['volume', { pct: 1 }],
      ['device', { id: 'dev-kitchen' }],
      ['start', { uris: [song] }],
      ['queue', { uri: song }],
      ['skip', { uri: song, nth: 0 }],
      ['shuffle', { on: true }],
      ['repeat', { mode: 'track' }],
      ['like', { uri: song, on: true }],
    ];

    const reads = [
      'devices',
      'queue',
      'library',
      'search?q=tide',
      'albums/pick?shuffle=true',
      'open?what=liked',
      'open?what=spotify:playlist:friday',
    ];

    for (const [what, more] of presses) {
      const said = await act(srv, what, more);

      assert.deepEqual([said.status, said.body.why], [503, 'rate'], what);
    }

    for (const path of reads) {
      const said = await srv.api(`api/music/${path}`);

      assert.deepEqual([said.status, said.body.why], [503, 'rate'], path);
    }

    const wait = Number(/wait (\d+) s/.exec((await act(srv, 'play')).body.error)[1]);

    assert.ok(wait > 86_000 && wait <= 86_400, 'a day at most');
    assert.deepEqual(spotify.calls, asked);
  }),
);

test('…and once it is over all goes again', opts, () =>
  board(async ({ srv, spotify }) => {
    spotify.limit(1);
    assert.equal((await act(srv, 'next')).body.why, 'rate');
    assert.equal((await srv.api('api/music/devices')).body.why, 'rate');
    await sleep(1100);
    assert.equal((await srv.api('api/music/devices')).status, 200);
    assert.equal((await act(srv, 'next')).status, 200);
  }),
);

test(
  'the longest wait of several is the one kept; its sign-in’s own wait is kept too; none of it is YouTube’s',
  opts,
  () =>
    board(async ({ srv, spotify }) => {
      // the token first: nothing is asked for one till then
      spotify.expire();
      const token = spotify.hold('POST /api/token');
      const asked = srv.api('api/music/devices');

      await token.reached;
      token.go({ status: 429, body: {}, headers: { 'retry-after': '2' } });
      assert.equal((await asked).body.why, 'rate');
      const traded = spotify.calls['POST /api/token'];

      assert.equal((await srv.api('api/music/devices')).body.why, 'rate');
      assert.equal((await act(srv, 'next')).body.why, 'rate');
      assert.equal(spotify.calls['POST /api/token'], traded);
      await sleep(2100);
      assert.equal((await srv.api('api/music/devices')).status, 200);

      const [long, short] = [spotify.hold('GET /v1/me/tracks'), spotify.hold('GET /v1/me/albums')];
      const library = srv.api('api/music/library');

      await Promise.all([long.reached, short.reached]);
      long.go({ status: 429, body: {}, headers: { 'retry-after': '120' } });
      await library;
      short.go({ status: 429, body: {}, headers: { 'retry-after': '3' } });
      await sleep(150);
      const wait = Number(/wait (\d+) s/.exec((await act(srv, 'next')).body.error)[1]);

      assert.ok(wait > 100, `${wait} s`);

      const bus = fakeBus(srv.env);

      bus.set('org.mpris.MediaPlayer2.chromium.instance42', {
        Identity: 'Chromium',
        tracks: [{ title: 'Low Tide', artist: 'The Sardines', lengthMs: 187_000 }],
      });

      await put(srv, { source: 'youtube' });
      await waitFor(async () => (await now(srv)).track?.title === 'Low Tide', { what: 'YouTube Music', timeout: 4000 });
    }),
);

test('a token that ended under several at once is refreshed once', opts, () =>
  board(async ({ srv, spotify }) => {
    const traded = spotify.calls['POST /api/token'];

    spotify.expire();
    const gate = spotify.hold('POST /api/token');
    const asked = ['devices', 'queue', 'library', 'open?what=liked'].map(path => srv.api(`api/music/${path}`));

    await gate.reached;
    await sleep(200); // the others are at it too
    gate.go();

    assert.deepEqual(
      (await Promise.all(asked)).map(said => said.status),
      [200, 200, 200, 200],
    );

    assert.equal(spotify.calls['POST /api/token'], traded + 1);
    assert.deepEqual(spotify.refreshes, [kept(srv).refresh]);
  }),
);

test('a slider let go over another song, or another device, moves neither', opts, () =>
  board(
    async ({ srv, spotify }) => {
      const { track, device } = await now(srv);
      const [here, kitchen] = spotify.devices;

      assert.equal((await act(srv, 'seek', { ms: 5000, track: track.id })).status, 200);
      assert.equal(spotify.player.progress_ms, 5000);
      assert.equal((await act(srv, 'volume', { pct: 55, device: device.id })).status, 200);
      assert.equal(here.volume_percent, 55);

      // moved on in Spotify's own app since the board last looked
      spotify.index++;
      Object.assign(spotify.player, { progress_ms: 0 });
      const late = await act(srv, 'seek', { ms: 90_000, track: track.id });

      assert.deepEqual([late.status, late.body.why], [409, 'moved']);
      assert.equal(spotify.player.progress_ms, 0);
      here.is_active = false;
      kitchen.is_active = true;
      assert.equal((await act(srv, 'volume', { pct: 90, device: here.id })).body.why, 'moved');
      const playing = (await now(srv)).track.id;

      assert.equal(
        (await act(srv, 'seek', { ms: 1, track: playing, device: here.id })).body.why,
        'moved',
        'that song there',
      );

      // a look begun before it was let go is no news of now
      const early = spotify.hold(PLAYER);

      await act(srv, 'shuffle', { on: false }); // a look follows
      await early.reached;
      const old = { ...spotify.player, item: spotify.catalog.plain(spotify.tracks[spotify.index]), device: kitchen };

      spotify.index++;
      const behind = act(srv, 'seek', { ms: 90_000, track: playing, device: kitchen.id });

      await sleep(100);
      early.go({ status: 200, body: old });
      assert.equal((await behind).body.why, 'moved');
      assert.equal(spotify.player.progress_ms, 0);
      spotify.index--;
      await sleep(1600);

      // what plays not seen: nothing to hold it against
      const blind = spotify.hold(PLAYER);
      const unseen = act(srv, 'seek', { ms: 1, track: playing, device: kitchen.id });

      await blind.reached;
      blind.go({ status: 404, body: {} });
      assert.ok((await unseen).status >= 400);
      assert.equal(spotify.player.progress_ms, 0);
      assert.equal((await act(srv, 'next')).status, 200); // any press has it looked at again
      assert.deepEqual([here.volume_percent, kitchen.volume_percent], [55, 40]);

      // …and on while it is on its way: it is still that device's
      const gate = spotify.hold('PUT /v1/me/player/volume');
      const loud = act(srv, 'volume', { pct: 70, device: kitchen.id });

      await gate.reached;
      here.is_active = true;
      kitchen.is_active = false;
      gate.go();
      assert.equal((await loud).status, 200);
      assert.deepEqual([here.volume_percent, kitchen.volume_percent], [55, 70]);
    },
    { env: { MUSIC_POLL_MS: '60000' } },
  ),
);

test('a song twice in the queue is the one it was; a player that will not start says so', opts, () =>
  board(
    async ({ srv, spotify }) => {
      const { queue } = (await srv.api('api/music/queue')).body;
      const size = spotify.tracks.length;
      const nexts = () => spotify.calls['POST /v1/me/player/next'] || 0;

      assert.equal(queue[size + 1].uri, queue[1].uri, 'padded with the list again');
      spotify.index++; // the queue a song on since the page read it
      assert.equal((await act(srv, 'skip', { uri: queue[size + 1].uri, nth: size + 1 })).status, 200);
      assert.equal(nexts(), size + 1);

      // paused: started after the skip; Spotify's no to starting what plays is none, any other is said
      const before = nexts();
      const next = (await srv.api('api/music/queue')).body.queue[0];

      await act(srv, 'pause');
      const plays = spotify.hold('PUT /v1/me/player/play');
      const skipping = act(srv, 'skip', { uri: next.uri, nth: 0 });

      await plays.reached;
      plays.go({ status: 502, body: { error: { status: 502, message: 'Bad gateway' } } });
      assert.equal((await skipping).status, 502);
      assert.equal(nexts(), before + 1);

      for (const on of [true, false, 'another song']) {
        const after = (await srv.api('api/music/queue')).body.queue[0];

        spotify.player.is_playing = false;
        await act(srv, 'pause');
        const same = spotify.hold('PUT /v1/me/player/play');
        const again = act(srv, 'skip', { uri: after.uri, nth: 0 });

        await same.reached;
        spotify.player.is_playing = !!on;
        if (on === 'another song') spotify.index++;
        same.go({ status: 403, body: { error: { status: 403, message: 'Restriction violated' } } });
        assert.equal((await again).status, on === true ? 200 : 502, String(on));
      }
    },
    { env: { MUSIC_SKIP_GAP_MS: '5' } },
  ),
);

test(
  'the same song from another list is other music; its name, and an album let go, are read again in time',
  opts,
  () =>
    board(
      async ({ srv, spotify }) => {
        const from = async () => (await srv.api('api/music/queue')).body.from;

        await act(srv, 'start', { set: 'spotify:playlist:friday', uri: spotify.catalog.song('Tidepool').uri });
        await waitFor(async () => (await now(srv)).track.title === 'Tidepool', { what: 'Tidepool' });
        const { place, track } = await now(srv);

        assert.match(place, /^[0-9a-f]{12}$/);
        assert.equal((await from()).name, 'Friday deploys');
        spotify.context = 'spotify:playlist:deep';
        await act(srv, 'shuffle', { on: false }); // a look follows
        await waitFor(async () => (await now(srv)).place !== place, { what: 'another place' });
        assert.equal((await now(srv)).track.id, track.id);
        assert.equal((await from()).name, 'Deep work');
        spotify.catalog.lists.deep.name = 'Deeper work';
        assert.equal((await from()).name, 'Deep work', 'kept a while');
        await sleep(1000);
        assert.equal((await from()).name, 'Deeper work');

        await act(srv, 'start', { set: 'spotify:album:nets' });
        await waitFor(async () => (await from())?.shelf === 'albums', { what: 'an album of yours' });
        spotify.catalog.albums = [];
        await sleep(1000);
        assert.equal((await from()).shelf, undefined);
      },
      { env: { MUSIC_KEEP_MS: '800' } },
    ),
);

test('a cover let go for others is there when it is asked for again', opts, () =>
  board(
    async ({ srv }) => {
      const { songs } = (await srv.api('api/music/open?what=spotify:playlist:friday')).body;
      const keys = [...new Set(songs.map(song => song.art))];

      const status = async key =>
        (await fetch(new URL(`api/music/cover?k=${key}`, srv.url), { headers: { 'x-peix-key': srv.key } })).status;

      assert.ok(keys.length >= 3);
      for (const key of [...keys, ...keys]) assert.equal(await status(key), 200);
    },
    { env: { MUSIC_COVERS: '1' } },
  ),
);

test('a device with no id is none to send it to; an address in a list is none', opts, () =>
  board(async ({ srv, spotify }) => {
    const song = spotify.catalog.song('Tidepool').uri;

    spotify.devices.push({ id: null, name: 'A car', type: 'Automobile', is_active: false }, null);

    assert.deepEqual(
      (await srv.api('api/music/devices')).body.devices.map(device => device.id),
      ['dev-here', 'dev-kitchen'],
    );

    spotify.devices.length = 2;

    for (const [what, more] of [
      ['queue', { uri: [song] }],
      ['skip', { uri: [song], nth: 0 }],
      ['like', { uri: [song], on: true }],
      ['start', { set: ['spotify:album:nets'] }],
      ['start', { set: 'spotify:album:nets', uri: [song] }],
      ['start', { uris: [[song]] }],
    ]) {
      assert.equal((await act(srv, what, more)).status, 400, JSON.stringify([what, more]));
    }
  }),
);

test('settings changed one by one, whatever each was said over', opts, () =>
  board(async ({ srv, app }) => {
    const set = musicSet =>
      srv.api('api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ musicSet }),
      });

    const all = await Promise.all([set({ onAsk: 'lower' }), set({ lowerTo: 50 }), set({ resume: false })]);

    assert.deepEqual(
      all.map(said => said.status),
      [200, 200, 200],
    );

    const music = async () => (await srv.api('api/config')).body.music;

    assert.deepEqual(await music(), { ...app, onAsk: 'lower', lowerTo: 50, resume: false });
    await set({ off: true });
    await set({ onAsk: 'keep' });
    assert.deepEqual(await music(), { ...app, off: true, lowerTo: 50, resume: false });
    assert.equal((await set({ source: 'tape' })).status, 400);
  }),
);

test('two quick presses on play and pause are two; a look begun before a press does not undo it', opts, () =>
  board(async ({ srv, spotify }) => {
    const gate = spotify.hold('PUT /v1/me/player/pause');
    const first = act(srv, 'toggle');

    await gate.reached;
    const second = act(srv, 'toggle');

    gate.go();
    assert.deepEqual([(await first).body.state, (await second).body.state], ['paused', 'playing']);
    assert.equal(spotify.player.is_playing, true);

    await sleep(1700); // the looks that follow them
    const look = spotify.hold(PLAYER);
    const volume = await act(srv, 'volume', { pct: 41 });

    assert.equal(volume.status, 200);
    await look.reached;
    const paused = await act(srv, 'pause');

    assert.equal(paused.body.state, 'paused');
    const { is_playing: _was, ...player } = spotify.player;

    look.go({ status: 200, body: { ...player, is_playing: true, item: null, device: null } });
    await sleep(60);
    assert.equal((await now(srv)).state, 'paused');
    assert.ok((await now(srv)).track);
  }),
);

test('answers of no shape are none, and no secret is said back', opts, () =>
  board(async ({ srv, spotify }) => {
    for (const body of [{ queue: { length: 3 } }, [], 'x', { queue: [null, 7, { uri: {} }] }]) {
      const gate = spotify.hold('GET /v1/me/player/queue');
      const queue = srv.api('api/music/queue');

      await gate.reached;
      gate.go({ status: 200, body });
      assert.deepEqual([(await queue).status, (await queue).body.queue], [200, []]);
    }

    const gate = spotify.hold('GET /v1/me/player/devices');
    const devices = srv.api('api/music/devices');

    await gate.reached;
    gate.go({ status: 200, body: { devices: { map: 1 } } });
    assert.deepEqual((await devices).body, { devices: [] });

    const { refresh } = kept(srv);

    spotify.expire();
    const token = spotify.hold('POST /api/token');
    const asked = srv.api('api/music/devices');

    await token.reached;
    token.go({ status: 400, body: { error: 'odd', error_description: `no use for ${refresh} here` } });
    const said = await asked;

    assert.equal(said.status, 502);
    assert.ok(!JSON.stringify([said.body, await now(srv)]).includes(refresh));
    assert.match(said.body.error, /no use for … here/);
  }),
);

test(
  'a question on one device, and the music on another once answered: left as it is',
  { timeout: 90_000 },
  async () => {
    const { dir, ask } = asker();

    await board(
      async ({ srv, spotify, app }) => {
        const [here, kitchen] = spotify.devices;

        // not seen when it asks: done once it is
        await sleep(1700); // the looks after the sign-in
        const dark = spotify.hold(PLAYER);

        ask(true);
        await dark.reached;
        dark.go({ status: 500, body: {} });
        await waitFor(() => here.volume_percent === 20, { what: 'lowered' });
        here.is_active = false;
        Object.assign(kitchen, { is_active: true, volume_percent: 20 });
        ask(false);
        await waitFor(async () => !(await now(srv)).ducked, { what: 'answered' });
        await sleep(600);
        assert.equal(kitchen.volume_percent, 20, 'the kitchen’s own, as it was');

        // not seen when it is answered: undone once it is
        await put(srv, { ...app, onAsk: 'pause' });
        ask(true);
        await waitFor(() => !spotify.player.is_playing, { what: 'paused' });
        await waitFor(async () => (await now(srv)).ducked === 'pause', { what: 'said' });
        const blind = spotify.hold(PLAYER);

        ask(false);
        await blind.reached;
        blind.go({ status: 500, body: {} });
        await waitFor(() => spotify.player.is_playing, { what: 'played again', timeout: 15_000 });
      },
      { music: { onAsk: 'lower' }, claudeDir: dir },
    );
  },
);

test('what a question did, and you took in hand since, is yours', { timeout: 90_000 }, () => {
  const { dir, ask } = asker();

  return board(
    async ({ srv, spotify, app }) => {
      const [here, kitchen] = spotify.devices;

      ask(true);
      await waitFor(async () => (await now(srv)).ducked === 'pause', { what: 'paused' });
      assert.equal((await act(srv, 'play')).body.ducked, null);
      await act(srv, 'pause');
      ask(false);
      await sleep(1500);
      assert.equal(spotify.player.is_playing, false, 'paused by you');
      await act(srv, 'play');

      // its pause is for the device it was seen on, not the one there is when it lands
      await sleep(1600);
      const gate = spotify.hold('PUT /v1/me/player/pause');

      ask(true);
      await gate.reached;
      here.is_active = false;
      kitchen.is_active = true;
      gate.go();
      await sleep(600);
      assert.equal(spotify.player.is_playing, true);
      ask(false);
      await sleep(1200);

      // answered, or set to nothing, while what plays was being seen: nothing done
      for (const put0 of [() => ask(false), () => put(srv, { ...app, onAsk: 'keep' })]) {
        const look = spotify.hold(PLAYER);

        ask(true);
        await look.reached;
        await put0();
        await sleep(700);
        look.go();
        await sleep(500);
        assert.deepEqual([spotify.player.is_playing, (await now(srv)).ducked], [true, null]);
        ask(false);
        await sleep(800);
        await put(srv, app);
      }

      // …nor while its token is had anew: the pause that goes again is asked of the question too
      const token = spotify.hold('POST /api/token');
      const first = spotify.hold('PUT /v1/me/player/pause');

      ask(true);
      await first.reached;
      first.go({ status: 401, body: {} });
      await token.reached;
      ask(false);
      await sleep(700);
      const pauses = spotify.calls['PUT /v1/me/player/pause'];

      token.go();
      await sleep(500);
      assert.deepEqual([spotify.player.is_playing, spotify.calls['PUT /v1/me/player/pause']], [true, pauses]);

      // answered, and another asks while what plays is being seen: paused it stays
      ask(true);
      await waitFor(async () => (await now(srv)).ducked === 'pause', { what: 'paused again' });
      const plays = spotify.calls['PUT /v1/me/player/play'];
      const look = spotify.hold(PLAYER);

      ask(false);
      await look.reached;
      ask(true);
      await sleep(700);
      look.go();
      await sleep(500);
      assert.equal(spotify.calls['PUT /v1/me/player/play'], plays);
      assert.equal((await now(srv)).ducked, 'pause');
      ask(false);
      await waitFor(() => spotify.player.is_playing, { what: 'on again' });

      // lowered to what is set by the time it goes, not to what was
      await put(srv, { ...app, onAsk: 'lower', lowerTo: 25 });
      const anew = spotify.hold('POST /api/token');
      const lowers = spotify.hold('PUT /v1/me/player/volume');

      ask(true);
      await lowers.reached;
      lowers.go({ status: 401, body: {} });
      await anew.reached;
      await put(srv, { ...app, onAsk: 'lower', lowerTo: 50 });
      anew.go();
      await waitFor(async () => (await now(srv)).ducked === 'lower', { what: 'lowered' });
      const low = kitchen.volume_percent;

      assert.equal(low, 20);

      // Spotify fails as it is put back: again, till it is
      const back = spotify.hold('PUT /v1/me/player/volume');

      ask(false);
      await back.reached;
      back.go({ status: 503, body: {} });
      await waitFor(() => kitchen.volume_percent === 40, { what: 'put back', timeout: 15_000 });
      assert.ok(low < 40);
      await waitFor(async () => !(await now(srv)).ducked, { what: 'over' });

      // it waited behind a press, and by then a question is to do nothing
      const slow = spotify.hold('POST /v1/me/player/next');
      const press = act(srv, 'next');

      await slow.reached;
      ask(true);
      await sleep(900);
      await put(srv, app);
      await put(srv, { ...app, onAsk: 'keep' });
      slow.go();
      await press;
      await sleep(500);
      assert.deepEqual([kitchen.volume_percent, spotify.player.is_playing], [40, true]);
    },
    { music: { onAsk: 'pause' }, claudeDir: dir },
  );
});

test('a question, and the app’s tab of YouTube Music: paused, and on again', { timeout: 60_000 }, () => {
  const { dir, ask } = asker();

  return board(
    async ({ srv }) => {
      await put(srv, { source: 'youtube', onAsk: 'pause' });
      const app = (await fetch(`${srv.url}events?key=${srv.key}&app=1`)).body.getReader(); // the app's page listens
      const tab = { title: 'Sardine Season', artist: 'The Sardines', ms: 0, durationMs: 187_000 };

      await srv.post('api/music/tab', { ...tab, playing: true });
      await sleep(400); // what it said is of a moment ago by then
      ask(true);
      await waitFor(async () => (await now(srv)).ducked === 'pause', { what: 'paused' });
      await srv.post('api/music/tab', { ...tab, playing: false });
      await sleep(400);
      ask(false);
      await waitFor(async () => (await now(srv)).state === 'playing', { what: 'on again' });
      await app.cancel();
    },
    { claudeDir: dir, signedIn: false },
  );
});

test('two windows of one browser are two players', opts, () =>
  board(
    async ({ srv }) => {
      const bus = fakeBus(srv.env);
      const name = nth => `org.mpris.MediaPlayer2.chromium.instance${nth}`;

      const player = {
        Identity: 'Chromium',
        tracks: [{ title: 'Low Tide', artist: 'The Sardines', lengthMs: 187_000 }],
      };

      bus.set(name(1), player);
      await put(srv, { source: 'youtube' });
      await waitFor(async () => (await now(srv)).track, { what: 'the first' });
      const { track, device } = await now(srv);

      assert.match(device.id, /^[0-9a-f]{12}$/);
      bus.drop(name(1));
      bus.set(name(2), player);
      const late = await act(srv, 'seek', { ms: 5000, track: track.id, device: device.id });

      assert.deepEqual([late.status, late.body.why], [409, 'moved']);
      assert.ok(!bus.log().some(line => line.includes('SetPosition')));

      // one that does not say what it plays by now is told nothing: it may be another page's
      bus.edit(name(2), { mute: true });
      const blind = await act(srv, 'next');

      assert.deepEqual([blind.status, blind.body.why], [503, 'bus']);
      bus.edit(name(2), { mute: false, tracks: [{ ...player.tracks[0], url: 'https://video.test/' }] });
      assert.equal((await act(srv, 'next')).body.why, 'device');
      assert.ok(!bus.log().some(line => / Next\b/.test(line)));
    },
    { signedIn: false },
  ),
);

test('a stand-in that is not this machine’s is none', opts, async () => {
  const seen = [];

  const server = createServer((req, res) => {
    seen.push(req.url);
    res.end('{}');
  });

  await /** @type {Promise<void>} */ (new Promise(resolve => server.listen(0, '127.0.0.1', resolve)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const env = { SPOTIFY_API: `http://127.0.0.1.nip.test:${port}`, SPOTIFY_ACCOUNTS: `http://me@127.0.0.1:${port}` };
  const srv = await startTestServer({ env });

  try {
    await put(srv, { source: 'spotify', clientId: '0123456789abcdef0123456789abcdef' });
    const login = await srv.post('api/music/login', {});

    assert.equal(new URL(login.body.url).origin, 'https://accounts.spotify.com');
    assert.deepEqual(seen, []);
  } finally {
    await srv.stop();
    server.close();
  }
});
